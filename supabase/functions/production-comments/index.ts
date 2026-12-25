// Protected reader for native Production comment threads.
//
// The underlying table intentionally has no anon/authenticated SELECT policy.
// This gateway verifies either a shared staff role key plus active compatible
// roster identity, or an exact active-client token plus the verified SXR
// card/component/deliverable crosswalk, before a bounded service-role read.

import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2.49.8";
import {
  authorizeStaffKey,
  staffAuthFailureStatus,
  type StaffRoleKey,
} from "../_shared/staff-role-auth.ts";
import { timingSafeEqual } from "../_shared/staff-role-auth.ts";
import { chunkIds } from "./chunks.mjs";
import { readLegacyFeedback } from "./feedback.mjs";
import { makePictureCache, picturePlan, resolvePictures } from "./pictures.mjs";
import { buildConversation, clientKey, collectMessages, inboxScope, inboxView, isClosedPost, rosterEntryFor, unreadMark, visibleMessages } from "./inbox.mjs";
import { coverToday, loadCoverGrants } from "../_shared/time-off-cover.mjs";
import {
  audienceAllowed,
  clean,
  clientSurfaceTargetAllowed,
  clientTargetAllowed,
  credentialMode,
  normalizeTeam,
  publicComment,
  roleCompatible,
  staffTargetAllowed,
} from "./policy.mjs";
import { withStaffPass } from "../_shared/staff-pass.ts";

type JsonMap = Record<string, unknown>;
type Member = {
  id: string;
  name: string;
  email?: string | null;
  role: "admin" | "smm" | "editor" | "designer";
  team: "video" | "graphics" | null;
  active: boolean;
};
type Principal = {
  kind: "staff" | "client";
  keyRole: StaffRoleKey | "client";
  member: Member | null;
  clientSlug: string;
  actorKey: string;
};

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  // Browsers may reuse a preflight answer for 2 hours (Chrome's cap) instead of re-asking every 5 s.
  "Access-Control-Max-Age": "7200",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-syncview-key, x-syncview-actor, x-syncview-role, x-syncview-client-token",
  "Cache-Control": "no-store",
};

const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 30;
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/;
const SAFE_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const COMMENT_SELECT = [
  "id", "native_comment_id", "deliverable_id", "batch_id", "client_slug", "team",
  "linear_issue_uuid", "linear_identifier", "linear_comment_id",
  "parent_id", "thread_root_id", "linear_parent_comment_id", "linear_thread_root_id",
  "author_key", "author_member_id", "linear_author_id", "author_name", "role",
  "transport_actor", "transport_role", "transport_linear_user_id",
  "body", "body_format", "attachments",
  "audience", "component", "is_tweak", "round", "origin", "source",
  "source_created_at", "source_updated_at", "edited_at", "deleted_at",
  "deleted_by_key", "deleted_by_name", "resolved_at", "resolved_by_key",
  "resolved_by_name", "version", "created_at", "updated_at", "ingested_at",
].join(",");

function norm(value: unknown): string {
  let text = clean(value).toLowerCase();
  try {
    text = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  } catch (_error) {
    // Exact ASCII names remain usable if normalization is unavailable.
  }
  return text.replace(/[^a-z0-9@.]+/g, "");
}

async function opaqueBucket(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value || "edge-unknown"),
  );
  return Array.from(new Uint8Array(digest))
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function clientPreauthActor(req: Request): Promise<string> {
  // These forwarding headers are set by the serving edge, not accepted by the
  // browser CORS contract. Hash before storage so the budget key is stable but
  // never records a network address or presented client token.
  const forwarded = clean(
    req.headers.get("cf-connecting-ip")
      || req.headers.get("x-real-ip")
      || clean(req.headers.get("x-forwarded-for")).split(",")[0]
      || "edge-unknown",
  );
  return `preauth:client:${await opaqueBucket(forwarded)}`;
}

function json(body: JsonMap, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

// The active roster is the same for every caller and changes rarely, but every
// read used to fetch all of it before doing anything else (one of six round trips
// in a row, measured on the live function). A successful read is kept for 30
// seconds per function instance. A failed read is never kept, and a member who is
// deactivated loses access within the same 30 seconds. Nothing else about the
// order of work changes: the read budget, target lookup and allow audit still
// come before any comment is read.
const MEMBER_CACHE_MS = 30_000;
let memberCache: { at: number; rows: Member[] } | null = null;

async function loadActiveMembers(supabase: SupabaseClient): Promise<Member[]> {
  const now = Date.now();
  if (memberCache && now - memberCache.at >= 0 && now - memberCache.at < MEMBER_CACHE_MS) {
    return memberCache.rows;
  }
  const { data, error } = await supabase
    .from("team_members")
    .select("id,name,email,role,team,active")
    .eq("active", true);
  if (error) throw new Error("member_lookup_failed");
  const rows = (data || []) as Member[];
  memberCache = { at: now, rows };
  return rows;
}

async function resolveActiveMember(
  supabase: SupabaseClient,
  actorHeader: string,
  keyRole: StaffRoleKey,
): Promise<Member | null> {
  const actor = norm(actorHeader);
  if (!actor) return null;

  const members = await loadActiveMembers(supabase);

  // Caller-supplied role headers never authorize access. The secret determines
  // the key family; the actor must resolve to exactly one compatible live row.
  const matches = members.filter((member) =>
    norm(member.name) === actor && roleCompatible(keyRole, member.role)
  );
  return matches.length === 1 ? matches[0] : null;
}

async function resolvePrincipal(
  supabase: SupabaseClient,
  req: Request,
): Promise<Principal | { status: number; error: string }> {
  const key = clean(req.headers.get("x-syncview-key"));
  const token = clean(req.headers.get("x-syncview-client-token"));
  const mode = credentialMode(key, token);
  if (mode === "ambiguous") return { status: 401, error: "ambiguous_credentials" };

  if (mode === "staff") {
    const auth = authorizeStaffKey(key, ["admin", "smm", "creative"]);
    if (!auth.ok || !auth.role) {
      return { status: staffAuthFailureStatus(auth), error: "unauthorized" };
    }
    const member = await resolveActiveMember(
      supabase,
      clean(req.headers.get("x-syncview-actor")),
      auth.role,
    );
    if (!member) return { status: 403, error: "forbidden" };
    return {
      kind: "staff",
      keyRole: auth.role,
      member,
      clientSlug: "",
      actorKey: `member:${clean(member.id)}`,
    };
  }

  if (mode === "client") {
    const preauthBudget = await takeReadBudget(supabase, await clientPreauthActor(req));
    if (preauthBudget === "unavailable") {
      return { status: 503, error: "read_authorization_unavailable" };
    }
    if (preauthBudget === "rate_limited") {
      return { status: 429, error: "rate_limited" };
    }
    const { data, error } = await supabase.from("client_access").select("slug,review_token");
    if (error) throw new Error("client_auth_failed");
    const matches = ((data || []) as JsonMap[]).filter((row) => {
      const stored = clean(row.review_token);
      return !!stored && timingSafeEqual(token, stored);
    });
    if (matches.length !== 1) {
      return { status: matches.length ? 403 : 401, error: matches.length ? "forbidden" : "unauthorized" };
    }
    const clientSlug = clean(matches[0].slug);
    const { data: client, error: clientError } = await supabase.from("clients")
      .select("slug,active")
      .eq("slug", clientSlug)
      .maybeSingle();
    if (clientError) throw new Error("client_lookup_failed");
    if (!client || client.active !== true) return { status: 403, error: "forbidden" };
    return {
      kind: "client",
      keyRole: "client",
      member: null,
      clientSlug,
      actorKey: `client:${clientSlug}`,
    };
  }

  return { status: 401, error: "unauthorized" };
}

async function auditRead(
  supabase: SupabaseClient,
  principal: Principal | null,
  deliverableId: string,
  decision: "allow" | "deny",
  reason: string,
): Promise<boolean> {
  try {
    const { error } = await supabase.from("production_comment_read_audit").insert({
      actor_key: principal?.actorKey || "anonymous",
      auth_kind: principal?.kind || "none",
      deliverable_id: deliverableId || null,
      decision,
      reason,
    });
    if (error) {
      // Denial audit is best effort, but authenticated principal-wide budget
      // bounds this diagnostic lane before any target lookup.
      console.warn("production_comment_denial_audit_failed");
      return false;
    }
    return true;
  } catch (_error) {
    // Audit storage is source-gated with the migration. A logging failure must
    // never widen access or leak whether the requested target exists.
    console.warn("production_comment_denial_audit_failed");
    return false;
  }
}

async function takeReadBudget(
  supabase: SupabaseClient,
  actorKey: string,
): Promise<"allow" | "rate_limited" | "unavailable"> {
  const { data, error } = await supabase.rpc("production_comment_read_budget_take", {
    p_actor_key: actorKey,
  });
  if (error || !data || typeof data !== "object" || Array.isArray(data)) return "unavailable";
  const result = data as JsonMap;
  if (result.ok !== true) return "unavailable";
  return result.allowed === true ? "allow" : "rate_limited";
}

async function authorizeAllowedRead(
  supabase: SupabaseClient,
  principal: Principal,
  deliverableId: string,
): Promise<boolean> {
  const { data, error } = await supabase.rpc("production_comment_read_authorize", {
    p_actor_key: principal.actorKey,
    p_auth_kind: principal.kind,
    p_deliverable_id: deliverableId,
  });
  if (error || !data || typeof data !== "object" || Array.isArray(data)) return false;
  const result = data as JsonMap;
  return result.ok === true && result.authorized === true;
}

// One database call instead of several in a row. `production_comment_read_open`
// takes the read budget and, only when it is allowed, looks up the card.
// `production_comment_read_page` writes the allow audit row and THEN reads the
// page in the same transaction, so no comment can be returned without its audit.
// Both come from migration 20261203120000. While they are missing (the function
// can deploy before the migration runs) every caller falls back to the old step
// by step calls, which keep the same order.
function rpcMissing(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = clean(error.code);
  const message = clean(error.message);
  return code === "PGRST202" || code === "42883" || /could not find the function/i.test(message);
}

type OpenedRead = {
  budget: "allow" | "rate_limited" | "unavailable";
  target: JsonMap | null;
};

async function openRead(
  supabase: SupabaseClient,
  actorKey: string,
  deliverableId: string,
): Promise<OpenedRead> {
  const { data, error } = await supabase.rpc("production_comment_read_open", {
    p_actor_key: actorKey,
    p_deliverable_id: deliverableId,
  });
  if (rpcMissing(error)) {
    const budget = await takeReadBudget(supabase, actorKey);
    if (budget !== "allow") return { budget, target: null };
    const { data: target, error: targetError } = await supabase.from("deliverables")
      .select("id,client_slug,team,origin,card_id")
      .eq("id", deliverableId)
      .maybeSingle();
    if (targetError) throw new Error("target_lookup_failed");
    return { budget, target: (target as JsonMap | null) || null };
  }
  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    return { budget: "unavailable", target: null };
  }
  const result = data as JsonMap;
  if (result.ok !== true) return { budget: "unavailable", target: null };
  if (result.allowed !== true) return { budget: "rate_limited", target: null };
  if (result.target_error === true) throw new Error("target_lookup_failed");
  const target = result.target && typeof result.target === "object" && !Array.isArray(result.target)
    ? result.target as JsonMap
    : null;
  return { budget: "allow", target };
}

// Resolves to the raw rows (at most limit + 1), or null when the allow audit is
// missing (no comment is read then). Throws when the page cannot be read.
async function readAuditedPage(
  supabase: SupabaseClient,
  principal: Principal,
  deliverableId: string,
  limit: number,
  before: { created_at: string; id: string } | null,
): Promise<unknown[] | null> {
  const { data, error } = await supabase.rpc("production_comment_read_page", {
    p_actor_key: principal.actorKey,
    p_auth_kind: principal.kind,
    p_deliverable_id: deliverableId,
    p_limit: limit,
    p_before_created_at: before ? before.created_at : null,
    p_before_id: before ? before.id : null,
    p_client_only: principal.kind === "client",
  });
  if (!rpcMissing(error)) {
    if (error) throw new Error("comment_read_failed");
    const result = data && typeof data === "object" && !Array.isArray(data) ? data as JsonMap : null;
    if (result && result.ok === false && result.error === "audit_unavailable") return null;
    if (!result || result.ok !== true || !Array.isArray(result.rows)) throw new Error("comment_read_failed");
    return result.rows as unknown[];
  }
  if (!await authorizeAllowedRead(supabase, principal, deliverableId)) return null;
  let pageQuery = supabase
    .from("production_comments")
    .select(COMMENT_SELECT)
    .eq("deliverable_id", deliverableId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);
  if (principal.kind === "client") pageQuery = pageQuery.eq("audience", "client");
  if (before) {
    pageQuery = pageQuery.or(
      `created_at.lt.${before.created_at},and(created_at.eq.${before.created_at},id.lt.${before.id})`,
    );
  }
  const pageResult = await pageQuery;
  if (pageResult.error) throw new Error("comment_read_failed");
  return Array.isArray(pageResult.data) ? pageResult.data : [];
}

function parseLimit(value: unknown): number | null {
  if (value == null || value === "") return DEFAULT_LIMIT;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_LIMIT) return null;
  return parsed;
}

function parseCursor(value: unknown): { created_at: string; id: string } | null | false {
  if (value == null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const cursor = value as JsonMap;
  const createdAt = clean(cursor.created_at);
  const id = clean(cursor.id);
  if (!SAFE_TIMESTAMP.test(createdAt) || !Number.isFinite(Date.parse(createdAt)) || !SAFE_ID.test(id)) {
    return false;
  }
  return { created_at: createdAt, id };
}


Deno.serve(withStaffPass(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  // The inbox list is a read, so the page asks for it with GET ?action=inbox (owner, 2026-10-23: the
  // Messages badge is read at page load, and every page treats a POST it did not ask for as a write).
  // Nothing else is served over GET: marks and thread reads stay POST.
  const inboxGet = req.method === "GET" && new URL(req.url).searchParams.get("action") === "inbox";
  if (req.method !== "POST" && !inboxGet) return json({ ok: false, error: "method_not_allowed" }, 405);

  const url = clean(Deno.env.get("SUPABASE_URL"));
  const serviceKey = clean(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  if (!url || !serviceKey) return json({ ok: false, error: "service_unavailable" }, 503);

  let body: JsonMap;
  if (inboxGet) {
    // The round-5 badges ask for people's pictures on the same read (pictures.mjs).
    body = new URL(req.url).searchParams.get("pictures") === "1" ? { action: "inbox", pictures: 1 } : { action: "inbox" };
  } else {
    try {
      body = await req.json() as JsonMap;
    } catch (_error) {
      return json({ ok: false, error: "invalid_json" }, 400);
    }
  }

  const inboxAction = clean(body.action).toLowerCase();
  if (inboxAction === "inbox" || inboxAction === "inbox_mark") {
    const inboxDb = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    try {
      const resolved = await resolvePrincipal(inboxDb, req);
      if ("status" in resolved) return json({ ok: false, error: resolved.error }, resolved.status);
      if (resolved.kind !== "staff" || !resolved.member) return json({ ok: false, error: "forbidden" }, 403);
      const budget = await takeReadBudget(inboxDb, resolved.actorKey);
      if (budget === "unavailable") return json({ ok: false, error: "read_authorization_unavailable" }, 503);
      if (budget === "rate_limited") return json({ ok: false, error: "rate_limited", retry_after_seconds: 300 }, 429);
      return await handleInbox(inboxDb, resolved, body);
    } catch (_error) {
      return json({ ok: false, error: "inbox_unavailable" }, 503);
    }
  }

  const deliverableId = clean(body.deliverable_id);
  const clientSurface = {
    source_surface: clean(body.source_surface).toLowerCase(),
    card_id: clean(body.card_id),
    component: clean(body.component).toLowerCase(),
  };
  const limit = parseLimit(body.limit);
  const before = parseCursor(body.before);
  if (!deliverableId || !SAFE_ID.test(deliverableId)) {
    return json({ ok: false, error: "invalid_deliverable_id" }, 400);
  }
  if (limit == null) return json({ ok: false, error: "invalid_limit" }, 400);
  if (before === false) return json({ ok: false, error: "invalid_cursor" }, 400);

  const supabase = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const tStart = Date.now();
    const resolved = await resolvePrincipal(supabase, req);
    const tPrincipal = Date.now();
    if ("status" in resolved) {
      return json({ ok: false, error: resolved.error }, resolved.status);
    }
    const principal = resolved;
    const opened = await openRead(supabase, principal.actorKey, deliverableId);
    if (opened.budget === "unavailable") {
      return json({ ok: false, error: "read_authorization_unavailable" }, 503);
    }
    if (opened.budget === "rate_limited") {
      return json({ ok: false, error: "rate_limited", retry_after_seconds: 300 }, 429);
    }
    const tOpen = Date.now();
    const target = opened.target;
    const targetAllowed = !!target && (
      principal.kind === "client"
        ? clientTargetAllowed(principal.clientSlug, target.client_slug)
          && clientSurfaceTargetAllowed(clientSurface, target)
        : staffTargetAllowed(
          principal.keyRole,
          principal.member && principal.member.team,
          target.team,
        )
    );
    if (!targetAllowed || !normalizeTeam(target && target.team)) {
      await auditRead(supabase, principal, deliverableId, "deny", "target_forbidden");
      // Missing and out-of-scope targets intentionally share one response.
      return json({ ok: false, error: "forbidden" }, 403);
    }
    // The allow audit row is written inside the same database call that reads
    // the page, and BEFORE it, so no comment is returned without its audit.
    const pageRows = await readAuditedPage(supabase, principal, deliverableId, limit, before || null);
    if (pageRows === null) {
      // Never release comment bodies when the durable allow audit is missing.
      return json({ ok: false, error: "read_authorization_unavailable" }, 503);
    }

    const tPage = Date.now();
    let totalQuery = supabase
      .from("production_comments")
      .select("id", { count: "exact", head: true })
      .eq("deliverable_id", deliverableId);
    if (principal.kind === "client") totalQuery = totalQuery.eq("audience", "client");

    // The count scans every comment row on this deliverable; the page reads a
    // bounded `limit + 1`. So the count is the half that grows without bound and
    // can hit a statement timeout, and it used to take the page down with it:
    // either error threw the same failure, the gateway answered 500
    // `read_failed`, and the browser replaced the entire feed with "Comments
    // could not load." on a thread whose rows had in fact been read fine.
    //
    // The count now fails OPEN. It is settled on its own, so neither a rejection
    // nor an error result can fail the request; all it can cost the caller is
    // `total`, which becomes null. The page read stays fatal, because comments
    // that genuinely cannot be read must say so rather than render as an empty
    // thread.
    //
    // Whether this endpoint should compute an exact count at all is an open
    // owner decision (OPEN_REPAIRS 172). Nothing here forecloses it: the field
    // and its `has_more` / `next_cursor` neighbours are unchanged.
    // ORDER MATTERS, and it is not an optimisation. These are two independent
    // PostgREST requests in two transactions, so run concurrently they observe
    // two different database states. A reader that validates a page against this
    // count is then checking it against a number that may have been taken
    // BEFORE the page: delete an older row in that window and the count comes
    // back one too high for a page that is perfectly current, and the reader
    // refuses a thread nothing is wrong with.
    //
    // Reading the page first and the count strictly after it makes the count
    // observe a state at or after the page it certifies, which is what a caller
    // paging to `has_more === false` needs in order to treat the final count as
    // a statement about the walk it just finished. It costs the page's own
    // latency, which is bounded at `limit + 1` rows and small beside the count's
    // unbounded scan, and it saves the scan entirely when the page read fails.
    //
    // This does NOT make a multi-page walk exact, and no ordering here could:
    // the caller's rows come from several requests at several moments, so the
    // count can only ever be current with the LAST of them. Rows served early
    // and deleted later still leave a legitimate mismatch. The check is a strong
    // consistency test, not a transaction.
    const totalCount = await Promise.resolve(totalQuery).then(
      (result) => (result.error ? null : Number(result.count || 0)),
      () => null,
    );

    const tCount = Date.now();
    // Step timing (3 Dec 2026, temporary): milliseconds only, no ids or names.
    console.log(`pc-timing principal=${tPrincipal - tStart} open=${tOpen - tPrincipal} page=${tPage - tOpen} count=${tCount - tPage}`);
    const fetched = pageRows;
    const hasMore = fetched.length > limit;
    const comments = fetched.slice(0, limit)
      .filter((row) => audienceAllowed(principal.kind, (row as JsonMap).audience))
      .map((row) => publicComment(row, {
        kind: principal.kind,
        keyRole: principal.keyRole,
        memberId: principal.member && principal.member.id,
        actorKey: principal.actorKey,
      }))
      .filter(Boolean);
    const tail = comments.length ? comments[comments.length - 1] as JsonMap : null;
    let feedback = null;
    if (body.include_feedback === true && principal.kind === "staff") {
      // Existing authorization and durable allow audit precede every source read.
      feedback = await readLegacyFeedback(supabase, target, principal);
      const { data: latest, error: latestError } = await supabase.from("deliverables")
        .select("id,client_slug,team,origin,card_id").eq("id", deliverableId).maybeSingle();
      if (latestError) throw new Error("target_recheck_failed");
      if (!latest || (["id", "client_slug", "team", "origin", "card_id"] as const).some(
        key => clean(latest[key]) !== clean(target[key]),
      )) return json({ ok: false, error: "forbidden" }, 403);
    }
    return json({
      ok: true,
      canonical_thread: true,
      audience_scope: principal.kind === "client" ? "client" : "all",
      total: totalCount,
      has_more: hasMore,
      next_cursor: hasMore && tail
        ? { created_at: clean(tail.created_at), id: clean(tail.id) }
        : null,
      comments,
      ...(feedback ? { feedback } : {}),
    });
  } catch (_error) {
    return json({ ok: false, error: "read_failed" }, 500);
  }
}));

// ── Messages inbox (Notes Step 2) ────────────────────────────────────────
// Staff only. `inbox` lists the conversations this member may see (inbox.mjs
// decides who sees what); `inbox_mark` sets their read mark on one post
// ("read" = now, "unread" = just before the newest message someone else wrote).
const INBOX_POST_SELECT = [
  "id", "client", "name", "status", "posted_at", "thumbnail_url", "asset_url",
  "video_tweaks", "graphic_tweaks", "caption_tweaks", "title_tweaks",
  "video_deliverable_id", "graphic_deliverable_id", "note_reactions", "updated_at",
].join(",");

async function inboxPosts(supabase: SupabaseClient, scope: "all" | Set<string>, postId = ""): Promise<JsonMap[]> {
  if (scope !== "all" && scope.size === 0) return [];
  let q = supabase.from("calendar_posts").select(INBOX_POST_SELECT)
    .or("status.is.null,and(status.neq.Posted,status.neq.Archived)");
  if (scope !== "all") q = q.in("client", [...scope]);
  if (postId) q = q.eq("id", postId);
  const { data, error } = await q.limit(5000);
  if (error) throw new Error("inbox_posts_failed");
  return ((data || []) as unknown as JsonMap[]).filter((p) => !isClosedPost(p));
}

async function inboxCanonical(supabase: SupabaseClient, posts: JsonMap[]): Promise<Map<string, JsonMap[]>> {
  const owner = new Map<string, string>();
  for (const p of posts) {
    for (const k of ["video_deliverable_id", "graphic_deliverable_id"]) {
      const id = clean(p[k]);
      if (id) owner.set(id, clean(p.id));
    }
  }
  // A card's deliverable link can be stale or wrong, so a deliverable only
  // counts when it is that card's: same client, the matching team, and (when
  // set) the same card. Otherwise another client's notes could reach a member
  // scoped only to this card's client.
  const postById = new Map(posts.map((p) => [clean(p.id), p]));
  const all = [...owner.keys()];
  // One request per part (at most 200 ids and about 6 kB of URL, chunks.mjs), all sent together: the database work
  // is a few milliseconds, the time was the requests waiting for each other.
  const found = await Promise.all(chunkIds(all).map((part) => supabase.from("deliverables")
    .select("id,client_slug,team,card_id")
    .in("id", part)));
  const ids: string[] = [];
  for (const { data, error } of found) {
    if (error) throw new Error("inbox_deliverables_failed");
    for (const d of (data || []) as unknown as JsonMap[]) {
      const id = clean(d.id);
      const post = postById.get(owner.get(id) || "");
      if (!post) continue;
      const wantTeam = clean(post.video_deliverable_id) === id ? "video" : "graphics";
      if (clientKey(d.client_slug) !== clientKey(post.client)) continue;
      if (normalizeTeam(d.team) !== wantTeam) continue;
      if (clean(d.card_id) && clean(d.card_id) !== clean(post.id)) continue;
      ids.push(id);
    }
  }
  const out = new Map<string, JsonMap[]>();
  const fetched = await Promise.all(chunkIds(ids).map((part) => supabase.from("production_comments")
    .select("id,native_comment_id,deliverable_id,team,parent_id,thread_root_id,author_name,author_member_id,role,body,attachments,audience,component,is_tweak,source_created_at,created_at,deleted_at")
    .in("deliverable_id", part)));   // deleted ones too: they keep the card's own copy out (collectMessages)
  for (const { data, error } of fetched) {
    if (error) throw new Error("inbox_comments_failed");
    for (const row of (data || []) as unknown as JsonMap[]) {
      const pid = owner.get(clean(row.deliverable_id));
      if (!pid) continue;
      if (!out.has(pid)) out.set(pid, []);
      out.get(pid)!.push(row);
    }
  }
  return out;
}

async function inboxScopeFor(
  supabase: SupabaseClient,
  member: Member,
): Promise<{ scope: "all" | Set<string>; names: Map<string, string>; smmIds: Set<string> }> {
  const role = clean(member.role).toLowerCase();
  if (role !== "admin" && role !== "smm") return { scope: new Set(), names: new Map(), smmIds: new Set() };
  const [managers, also, clients, staff] = await Promise.all([
    supabase.from("social_media_managers").select("slug,name,email,active,source_clients").eq("active", true),
    supabase.from("smm_also_sees").select("viewer_member_id,manager_slug,client_name").eq("viewer_member_id", member.id),
    supabase.from("clients").select("slug,display_name,active"),
    supabase.from("team_members").select("id,name,email,role,active"),
  ]);
  if (managers.error || clients.error || staff.error) throw new Error("inbox_scope_failed");
  // SMM writers, for the reviewer view: an SMM by role, or anyone on the roster.
  const smmIds = new Set<string>();
  for (const s of (staff.data || []) as unknown as JsonMap[]) {
    if (s.active === false) continue;
    if (clean(s.role).toLowerCase() === "smm" || rosterEntryFor(managers.data || [], s)) smmIds.add(clean(s.id));
  }
  const names = new Map<string, string>();
  for (const c of (clients.data || []) as unknown as JsonMap[]) names.set(clean(c.slug), clean(c.display_name));
  // smm_also_sees is optional: a missing grant list narrows, never widens. So are the covers of today.
  const today = coverToday();
  const grants = [...(also.error ? [] : (also.data || [])), ...await loadCoverGrants(supabase, managers.data || [], today, today)];
  return { scope: inboxScope(member, managers.data || [], grants, clients.data || []), names, smmIds };
}

async function handleInbox(supabase: SupabaseClient, principal: Principal, body: JsonMap): Promise<Response> {
  const member = principal.member as Member;
  const action = clean(body.action).toLowerCase();
  // Durable allow audit before any note body is read, as the thread reader does.
  if (!(await auditRead(supabase, principal, "", "allow", action === "inbox" ? "inbox" : "inbox_mark"))) {
    return json({ ok: false, error: "read_authorization_unavailable" }, 503);
  }
  const { scope, names, smmIds } = await inboxScopeFor(supabase, member);
  const view = inboxView(scope);
  if (action === "inbox_mark") {
    const postId = clean(body.post_id);
    const state = clean(body.state).toLowerCase();
    if (!SAFE_ID.test(postId) || (state !== "read" && state !== "unread")) {
      return json({ ok: false, error: "invalid_inbox_mark" }, 400);
    }
    const posts = await inboxPosts(supabase, scope, postId);
    if (posts.length !== 1) return json({ ok: false, error: "forbidden" }, 403);
    const canonical = await inboxCanonical(supabase, posts);
    const messages = visibleMessages(collectMessages(posts[0], canonical.get(postId) || []), view, smmIds, member);
    const mark = state === "read" ? new Date().toISOString() : unreadMark(messages, member, view);
    if (!mark) return json({ ok: true, post_id: postId, last_read_at: null });
    const { error } = await supabase.from("message_reads").upsert(
      { reader_id: member.id, post_id: postId, last_read_at: mark, updated_at: new Date().toISOString() },
      { onConflict: "reader_id,post_id" },
    );
    if (error) return json({ ok: false, error: "inbox_mark_failed" }, 503);
    return json({ ok: true, post_id: postId, last_read_at: mark });
  }
  const posts = await inboxPosts(supabase, scope);
  const ids = posts.map((p) => clean(p.id));
  // This reader's own read marks, fetched while the notes are being fetched.
  const readsOf = async (): Promise<Map<string, string> | null> => {
    // Split like the other reads (chunks.mjs): 500 ids per part made a URL over the gateway's limit for an admin
    // with every client in scope, so the read failed and the whole inbox answered 503 (OPEN_REPAIRS 484).
    const answers = await Promise.all(chunkIds(ids).map((part) => supabase.from("message_reads")
      .select("post_id,last_read_at").eq("reader_id", member.id).in("post_id", part)));
    const marks = new Map<string, string>();
    for (const { data, error } of answers) {
      if (error) return null;
      for (const r of (data || []) as unknown as JsonMap[]) marks.set(clean(r.post_id), clean(r.last_read_at));
    }
    return marks;
  };
  // Pictures only when the page asks (the round-5 badges, switch unread_badges_v2): every other inbox read is unchanged.
  const wantPictures = body.pictures === true || body.pictures === 1 || body.pictures === "1";
  const [canonical, reads, pictures] = await Promise.all([inboxCanonical(supabase, posts), readsOf(), wantPictures ? peoplePictures(supabase) : Promise.resolve(null)]);
  if (!reads) return json({ ok: false, error: "inbox_reads_unavailable" }, 503);
  const now = Date.now();
  const conversations = posts
    .map((p) => {
      const messages = visibleMessages(collectMessages(p, canonical.get(clean(p.id)) || []), view, smmIds, member);
      if (!messages.length) return null;
      const conversation = buildConversation(p, messages, member, reads.get(clean(p.id)) || "", now, view);
      return { ...conversation, client_name: names.get(clean(p.client)) || "" };
    })
    .filter(Boolean)
    .sort((a, b) => String((b as JsonMap).last_at).localeCompare(String((a as JsonMap).last_at)));
  return json({ ok: true, scope: scope === "all" ? "all" : "own", conversations, ...(pictures ? { pictures } : {}) });
}

// Slack profile photos for staff and client contacts (pictures.mjs), cached per instance. Any failure: no pictures.
const pictureCache = makePictureCache();
async function peoplePictures(supabase: SupabaseClient): Promise<JsonMap | null> {
  const token = clean(Deno.env.get("SLACK_BOT_TOKEN"));
  if (!token) return null;
  try {
    return await pictureCache.get(async () => {
      const [staff, contacts] = await Promise.all([
        supabase.from("team_members").select("id,name,slack_user_id,active"),
        supabase.from("client_profiles").select("slug,slack_mention_user_id,archived_at"),
      ]);
      if (staff.error) throw new Error("pictures_staff_failed");
      return await resolvePictures(picturePlan(staff.data || [], contacts.error ? [] : (contacts.data || [])), token, fetch);
    }) as JsonMap | null;
  } catch (_e) {
    return null;
  }
}

