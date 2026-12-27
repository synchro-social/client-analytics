// Supabase Edge Function: calendar-card-write
//
// The native writer for a Calendar card's own fields, replacing the frozen
// calendar-upsert (docs/ops/CALENDAR_UPSERT_RETIREMENT_PLAN.md, step 1). Same
// request ({ client, post, comments_base_at }) and same answers ({ ok, post } or
// { ok:false, conflict?, error }) as calendar-upsert, so no caller changes shape.
// The guards and the event ledger are in logic.mjs, ported from the live writer.
//
// What is different from calendar-upsert:
//   * A staff key is required (authorizeBrowserWrite). A client review-link
//     token is refused for now: client links move last, with calendar-upsert
//     kept as their fallback (owner decision, 2026-10-16). One exception since
//     2026-12-27: a client may take back their own approval of a caption or
//     title for ten minutes (take_back, _shared/client-take-back.mjs), and
//     that request can carry nothing else.
//   * The function reads its own roster switch, calendar_card_write_clients,
//     and refuses a client it does not list. A page that routes wrongly is
//     refused out loud instead of writing.
//   * Its log line says fn: calendar-card-write, so the two writers' traffic
//     can be told apart while both run.
//   * A save that carries a caption tells the caption history trigger how the
//     caption changed (typed, redo with its note, restored), as a header on its
//     own write (captionOriginHeader in logic.mjs).
//   * A save lands whole or not at all: fields, notes and history in one
//     transaction, on the card it was decided on (calendar_card_save_v1).
//
// Required env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and the staff role
// key secrets the shared write auth reads.

import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2.49.8";
import {
  authorizeBrowserWrite,
  browserWriteAuthResponse,
  normalizeBrowserWriteClient,
} from "../_shared/browser-write-auth.ts";
import {
  captureGraphicTweakBaseline,
  scanGraphicTweakResolution,
  shouldScanGraphicTweakResolution,
  thumbnailRevisionV2AllowsClient,
  thumbnailRevisionV2Config,
} from "../_shared/thumbnail-revisions.ts";
import {
  applyGuards,
  buildEvents,
  buildIncoming,
  CAPTION_ORIGIN_HEADER,
  captionOriginHeader,
  clean,
  commentRpcArgs,
  FLAG_KEY,
  has,
  ledgerSource,
  mintThumbRev,
  pastWriteDeadline,
  responsePayload,
  rosterAllows,
  SAVE_TRIES,
  saveTime,
  scalarPayloadForExisting,
  stripPrivate,
} from "./logic.mjs";
import { withStaffPass } from "../_shared/staff-pass.ts";
import { cardStatusAfter, cardTakeBackAsk, cardTakeBackRefusal, cardTakenBackAlready } from "../_shared/client-take-back.mjs";

const FN = "calendar-card-write";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-syncview-key, x-syncview-actor, x-syncview-role, x-syncview-source, x-syncview-client-token",
  "Access-Control-Max-Age": "7200",
  "Cache-Control": "no-store",
};

type JsonMap = Record<string, unknown>;
type Row = Record<string, string | null>;
type ExistingRow = Record<string, unknown>;
type Actor = { actor: string | null; role: string | null; source: string };

class Refusal extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

/* A client's approval that can no longer be taken back, and why. */
class TakeBackRefused extends Refusal {
  reason = "";
}
const takeBackRefused = (reason: string) => Object.assign(new TakeBackRefused(409, "take_back_refused"), { reason });

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

function isoNow(): string {
  return new Date().toISOString();
}

function waitUntil(p: Promise<unknown>): void {
  const edge = (globalThis as unknown as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  try {
    if (edge && typeof edge.waitUntil === "function") edge.waitUntil(p.catch(() => null));
    else p.catch(() => null);
  } catch (_e) {
    p.catch(() => null);
  }
}

/* The ledger keeps the live writer's attribution: the display name and role the
   page sends, which the staff key has just vouched for. */
function ledgerActor(req: Request): Actor {
  return {
    actor: clean(req.headers.get("x-syncview-actor")) || null,
    role: clean(req.headers.get("x-syncview-role")) || null,
    source: ledgerSource(req.headers.get("x-syncview-source")),
  };
}

async function assertRosterAllows(supabase: SupabaseClient, client: string): Promise<void> {
  const { data, error } = await supabase.from("syncview_runtime_flags")
    .select("value")
    .eq("key", FLAG_KEY)
    .maybeSingle();
  if (error) throw new Refusal(503, "switch_unreadable");
  if (!rosterAllows(data && (data as JsonMap).value, client)) throw new Refusal(403, "client_not_enabled");
}

async function readExisting(supabase: SupabaseClient, client: string, id: string): Promise<{ row: ExistingRow; failed: boolean }> {
  const { data, error } = await supabase.from("calendar_posts")
    .select("*")
    .eq("client", client)
    .eq("id", id)
    .maybeSingle();
  if (error) return { row: {}, failed: true };
  return { row: (data || {}) as ExistingRow, failed: false };
}

async function readPartHistory(supabase: SupabaseClient, client: string, id: string, part: string): Promise<JsonMap[]> {
  const { data, error } = await supabase.from("calendar_post_events")
    .select("action, role, from_status, to_status, ts")
    .eq("client", client).eq("post_id", id).eq("component", part)
    .order("ts", { ascending: false }).order("id", { ascending: false }).limit(50);
  if (error || !Array.isArray(data)) throw new Refusal(503, "card_unreadable");
  return data as JsonMap[];
}

async function readLinkTwins(supabase: SupabaseClient, client: string, incomingLink: string): Promise<ExistingRow[]> {
  const link = incomingLink.trim() || "__no_link__";
  const { data, error } = await supabase.from("calendar_posts")
    .select("*")
    .eq("client", client)
    .eq("linear_issue_id", link);
  if (error || !Array.isArray(data)) return [];
  return data as ExistingRow[];
}

/* The whole save in one database transaction (calendar_card_save_v1): the card's fields, its notes joined with the ones there, and
   the history lines. False: the card is not the one `existing` shows any more, and nothing was written. */
async function saveCard(supabase: SupabaseClient, client: string, row: Row, existing: ExistingRow | null, events: JsonMap[]): Promise<boolean> {
  const { data, error } = await supabase.rpc("calendar_card_save_v1", {
    ...(existing && commentRpcArgs(client, row)),
    p_client: client,
    p_id: row.id,
    p_seen: existing,
    p_fields: existing ? scalarPayloadForExisting(row) : row,
    p_events: events,
  });
  const answer = (data || {}) as JsonMap;
  if (error || (answer.saved !== true && answer.moved !== true)) {
    console.error("calendar-card-write save failed", error?.code, error?.message);
    throw new Error(existing ? "calendar update failed" : "calendar create failed");
  }
  if (answer.saved === true && answer.history !== true) console.error("calendar-card-write history lines not saved", client, row.id);
  return answer.saved === true;
}

Deno.serve(withStaffPass(async (req: Request) => {
  const started = Date.now();
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);

  let body: JsonMap;
  try { body = JSON.parse(await req.text()) as JsonMap; }
  catch (_e) { return json({ ok: false, error: "invalid body" }, 400); }

  const actor = ledgerActor(req);
  let client = "";
  let id = "";
  let outcome = "error";
  let tries = 0;

  // Caption history: how this save changed the caption rides on this function's own writes (logic.mjs).
  const captionOrigin = captionOriginHeader(body, actor);
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    {
      auth: { persistSession: false, autoRefreshToken: false },
      ...(captionOrigin ? { global: { headers: { [CAPTION_ORIGIN_HEADER]: captionOrigin } } } : {}),
    },
  );

  try {
    const built = buildIncoming(body, isoNow(), normalizeBrowserWriteClient) as { client: string; row: JsonMap };
    client = built.client;
    id = clean(built.row.id);
    const principal = await authorizeBrowserWrite(supabase, req, client, FN);
    // A client's link opens one door here: taking back their own approval of a caption or title.
    const takeBack = principal.kind === "client" ? clean(body.take_back) : "";
    if (principal.kind !== "staff" && !takeBack) throw new Refusal(403, "client_path_not_enabled");
    if (takeBack) actor.role = "client";
    if (takeBack && cardTakeBackAsk(takeBack, built.row)) throw takeBackRefused("invalid_take_back");
    await assertRosterAllows(supabase, client);

    /* What to write is decided on the card as it is read here. When somebody else saves it before this save lands, the database
       writes nothing, and the card is read and decided on again (SAVE_TRIES). */
    let existing: ExistingRow = {};
    let post: Row = {};
    for (tries = 1; ; tries += 1) {
      const existingRead = await readExisting(supabase, client, id);
      existing = existingRead.row;
      if (takeBack) {
        if (existingRead.failed) throw new Refusal(503, "card_unreadable");
        // Sent again after a lost answer: it is done, nothing is written, and the page hears what the card holds.
        const done = cardTakenBackAlready(takeBack, existing);
        if (done) { post = done as Row; break; }
        const reason = cardTakeBackRefusal(takeBack, existing, await readPartHistory(supabase, client, id, takeBack), Date.now());
        if (reason) throw takeBackRefused(reason);
        // The card's own status is worked out here, never taken from the request.
        const status = cardStatusAfter(takeBack, existing);
        if (status) built.row.status = status; else delete built.row.status;
      }
      const now = saveTime(existing.updated_at, Date.now());
      built.row.updated_at = now;
      const incomingLink = has(built.row, "linear_issue_id") ? clean(built.row.linear_issue_id) : "";
      const twins = await readLinkTwins(supabase, client, incomingLink);
      const guarded = applyGuards(built.row, existing, twins, existingRead.failed, Date.now()) as JsonMap;
      if (guarded._conflict === true) {
        outcome = guarded.conflict ? "conflict" : "read_failure";
        return json(guarded);
      }
      // Presence is intentional: rewriting the same Drive link is the signal used
      // when the file behind it changed. Do not reduce this to a value comparison.
      const mints = has(built.row, "thumbnail_url") || has(built.row, "asset_url") ||
        shouldScanGraphicTweakResolution(built.row, guarded, existing);
      if (mints) {
        let v2Enabled = false;
        try {
          v2Enabled = thumbnailRevisionV2AllowsClient(await thumbnailRevisionV2Config(supabase), client);
        } catch (error) {
          console.warn("calendar-card-write thumbnail_revision_v2 flag unavailable", error);
        }
        if (v2Enabled) guarded.thumb_rev = mintThumbRev(existing.thumb_rev, now);
      }
      post = stripPrivate(guarded) as Row;
      const events = buildEvents(client, post, built.row, existing, actor, isoNow());
      // Too slow to still be wanted: the page has given up or is about to. Nothing is written (logic.mjs).
      if (pastWriteDeadline(started, Date.now())) throw new Refusal(503, "too_late");
      if (await saveCard(supabase, client, post, existing.id ? existing : null, events)) break;
      if (tries >= SAVE_TRIES) throw new Refusal(503, "card_busy");
    }

    if (takeBack) {
      outcome = "ok";
      return json({ ok: true, post: responsePayload(post) });
    }
    const shared = {
      supabase,
      surface: "calendar" as const,
      client,
      sourceId: id,
      incoming: post,
      patch: built.row,
      existing,
      actor,
      now: isoNow(),
    };
    waitUntil(captureGraphicTweakBaseline(shared));
    waitUntil(scanGraphicTweakResolution({ ...shared, now: isoNow() }));

    outcome = "ok";
    return json({ ok: true, post: responsePayload(post) });
  } catch (e) {
    outcome = "error";
    if (e instanceof Refusal) {
      outcome = "refused";
      return json({ ok: false, error: e.code, ...(e instanceof TakeBackRefused ? { reason: e.reason } : {}) }, e.status);
    }
    const auth = browserWriteAuthResponse(e);
    if (auth) {
      outcome = "denied";
      return json({ ok: false, error: auth.code }, auth.status);
    }
    const msg = e instanceof Error ? e.message : "request failed";
    const status = msg.indexOf("phantom-row guard") === 0 ? 400 : 500;
    return json({ ok: false, error: msg }, status);
  } finally {
    console.log(JSON.stringify({
      fn: FN,
      action: "upsert",
      client,
      id,
      actor: actor.actor,
      role: actor.role,
      source: actor.source,
      outcome,
      tries,
      ms: Date.now() - started,
    }));
  }
}));
