// Supabase Edge Function: client-token-verify
//
// Track B B0 verifier for SyncView client review links. Legacy/non-strict
// callers retain the permissive-window behavior, while strict browser-entry
// preflights always require one active client and its current token. The global
// rollback/enforcement flag remains syncview_runtime_flags auth_enforcement:
// {"mode":"permissive"|"enforced"}; this function never changes it.

import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2.49.8";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-syncview-client-token",
  "Cache-Control": "no-store",
};

const TEXT = new TextEncoder();
const CLIENT_ENTRY_VIEWS = new Set(["analytics", "calendar", "brief", "samples", "sample-reviews"]);
const CLIENT_ENTRY_PROTOCOL = "syncview-client-entry-v1";

type JsonMap = Record<string, unknown>;

// Every database call has its own time limit (OPEN_REPAIRS, session Ledgerproof, 2026-11-10). On 2026-11-10 at
// 16:36:13 UTC one call's audit insert stalled inside a warm worker and never reached the database. The flag read
// and the token lookup had both answered in 50 ms. Nothing here had a time limit, so the request hung until the
// platform cut it at 150 s with a 504, while the browser had already given up at 8 s and shown the client "We could
// not verify this link". The reads are now bounded, so a stall answers 503 (the browser shows Try again) well inside
// the browser's 8 s. The audit insert is best-effort: when it is slow, the answer is sent anyway and a warning is
// logged. Budgets: 2.5 s + 2.5 s + 1.5 s = 6.5 s, under the 8 s the browser preflight waits (src/index/260-production-refresh-boot.js.part).
const READ_TIMEOUT_MS = 2500;
const AUDIT_TIMEOUT_MS = 1500;
const SLOW_STAGE_MS = 1000;

class StageTimeout extends Error {
  constructor(readonly stage: string, readonly ms: number) {
    super(`client-token-verify ${stage} timed out after ${ms} ms`);
  }
}

async function bounded<T>(stage: string, ms: number, run: (signal: AbortSignal) => PromiseLike<T>): Promise<T> {
  const ctl = new AbortController();
  let timer: number | undefined;
  const t0 = Date.now();
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => { ctl.abort(); reject(new StageTimeout(stage, ms)); }, ms);
  });
  try {
    return await Promise.race([Promise.resolve(run(ctl.signal)), limit]);
  } finally {
    clearTimeout(timer);
    const elapsed = Date.now() - t0;
    // Stage name and time only: never a slug, a token or a header.
    if (elapsed >= SLOW_STAGE_MS) console.warn(`client-token-verify slow stage=${stage} ms=${elapsed}`);
  }
}

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

function clean(v: unknown): string {
  return String(v == null ? "" : v).trim();
}

function normalizeClient(s: unknown): string {
  let t = clean(s).toLowerCase();
  try { t = t.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (_e) {}
  t = t.replace(/^dr\.?\s+/, "");
  t = t.replace(/\s+(?:and|&)\s+/g, "&");
  return t.replace(/[^a-z0-9&]+/g, "");
}

function timingSafeEqual(a: string, b: string): boolean {
  const aa = TEXT.encode(a || "");
  const bb = TEXT.encode(b || "");
  let diff = aa.length ^ bb.length;
  const max = Math.max(aa.length, bb.length);
  for (let i = 0; i < max; i++) diff |= (aa[i] || 0) ^ (bb[i] || 0);
  return diff === 0;
}

// One client_access row with its client, both from the same statement, and
// whether `token` proves that client.
function accessOf(row: unknown, token: string) {
  const access = (row || {}) as JsonMap;
  const rawClient = access.client;
  const client = (Array.isArray(rawClient) ? rawClient[0] : rawClient) as JsonMap | null | undefined;
  const slug = clean(access.slug);
  const stored = clean(access.review_token);
  const active = !!client && client.active === true && clean(client.slug) === slug;
  const valid = active && !!stored && !!token && timingSafeEqual(token, stored);
  return { slug, name: clean(client?.display_name), stored, active, valid };
}

function ipFrom(req: Request): string | null {
  const h = req.headers;
  const chain = h.get("x-forwarded-for") || h.get("x-real-ip") || h.get("cf-connecting-ip") || "";
  const first = chain.split(",")[0]?.trim();
  return first || null;
}

function userAgentFrom(req: Request): string | null {
  const ua = clean(req.headers.get("user-agent"));
  return ua ? ua.slice(0, 500) : null;
}

async function authMode(supabase: SupabaseClient): Promise<"permissive" | "enforced"> {
  const { data } = await bounded("auth_mode", READ_TIMEOUT_MS, (signal) => supabase
    .from("syncview_runtime_flags")
    .select("value")
    .eq("key", "auth_enforcement")
    .abortSignal(signal)
    .maybeSingle());
  const raw = data && typeof data.value === "object" ? data.value as JsonMap : {};
  return clean(raw.mode).toLowerCase() === "enforced" ? "enforced" : "permissive";
}

async function logAttempt(
  supabase: SupabaseClient,
  req: Request,
  slug: string,
  ok: boolean,
  mode: string,
  reason: string,
): Promise<void> {
  // Best-effort: a slow or failed audit row never holds or changes the verdict.
  try {
    await bounded("audit_insert", AUDIT_TIMEOUT_MS, (signal) => supabase.from("client_access_events").insert({
      slug: slug || null,
      ok,
      mode,
      reason,
      source: "client-token-verify",
      ip: ipFrom(req),
      user_agent: userAgentFrom(req),
    }).abortSignal(signal));
  } catch (e) {
    console.warn(`client-token-verify audit row skipped: ${e instanceof StageTimeout ? "timeout" : "error"}`);
  }
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) return json({ ok: false, error: "server_not_configured" }, 500);

    const body = await req.json().catch(() => ({})) as JsonMap;
    let slug = normalizeClient(body.slug || body.client_slug || body.client);
    const token = clean(body.token || req.headers.get("x-syncview-client-token"));
    const view = clean(body.view || "analytics").toLowerCase();
    const strict = body.strict === true;
    const supabase = createClient(url, key, { auth: { persistSession: false } });
    const mode = await authMode(supabase);

    if (!CLIENT_ENTRY_VIEWS.has(view)) {
      await logAttempt(supabase, req, slug, false, mode, "unsupported_view");
      return json({ ok: false, valid: false, mode, reason: "invalid_link" }, 410);
    }

    if (!slug) {
      const allowed = !strict && mode !== "enforced";
      await logAttempt(supabase, req, "", allowed, mode, "missing_slug");
      return json({
        ok: allowed,
        valid: false,
        mode,
        view,
        reason: allowed ? "missing_slug" : "invalid_link",
      }, allowed ? 200 : 410);
    }

    // Resolve the current token and active client in one PostgREST statement so
    // a concurrent deactivation/rotation cannot be split across two snapshots.
    const access = await bounded("token_lookup", READ_TIMEOUT_MS, async (signal) => {
      const read = () => supabase
        .from("client_access")
        .select("slug,review_token,client:clients!inner(slug,display_name,active)")
        .abortSignal(signal);
      const own = await read().eq("slug", slug).maybeSingle();
      if (own.error) throw own.error;
      const named = accessOf(own.data, token);
      if (named.valid || !token) return named;
      // A renamed client keeps their id, and a link carries the client's name,
      // which then spells something else. Such a link is good when its token is
      // one active client's own AND the name on it is that client's name now.
      const all = await read();
      if (all.error) throw all.error;
      const renamed = (all.data || []).map((row) => accessOf(row, token))
        .filter((owner) => owner.valid && normalizeClient(owner.name) === slug);
      return renamed.length === 1 ? renamed[0] : named;
    });
    const { active, stored, valid } = access;
    // From here on the client is their id: what the page and the log go by.
    if (valid) slug = access.slug;
    const reason = valid
      ? "valid"
      : (!active ? "unknown_or_inactive_client" : (!stored ? "no_token_row" : (!token ? "missing_token" : "invalid_token")));
    const allowed = valid || (!strict && mode !== "enforced");
    await logAttempt(supabase, req, slug, allowed, mode, reason);

    return json({
      ok: allowed,
      valid,
      mode,
      slug: valid || !strict ? slug : undefined,
      view,
      strict,
      protocol: strict ? CLIENT_ENTRY_PROTOCOL : undefined,
      active: valid ? true : undefined,
      display_name: valid ? access.name : undefined,
      reason: !allowed && strict ? "invalid_link" : reason,
      error: allowed ? undefined : "fresh_link_required",
    }, allowed ? 200 : 410);
  } catch (e) {
    if (e instanceof StageTimeout) {
      console.error(`client-token-verify timed out stage=${e.stage} ms=${e.ms}`);
      // 503: the browser's preflight treats any 5xx as "retry", never as an invalid link.
      return json({ ok: false, error: "verify_timeout" }, 503);
    }
    console.error("client-token-verify failed", e);
    return json({ ok: false, error: "verify_failed" }, 500);
  }
});
