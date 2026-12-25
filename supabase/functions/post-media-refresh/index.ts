// Supabase Edge Function: post-media-refresh
//
// Keeps far-ahead scheduled posts publishable. Post For Me's stored copy of a video goes bad after about 4 to 5
// days, so posts scheduled further ahead than that failed with "Media failed to process". Once an hour (pg_cron,
// migrations/2026-12-02-post-media-refresh-schedule.sql) this finds scheduled posts whose copy is 2+ days old,
// copies each file into fresh Post For Me storage and swaps it into the SAME Post For Me post (Update Post), then
// checks it. No cancel and re-create, so no double posts. Logic and rules: ./logic.mjs.
//
//   POST { action: "tick" }  caller: X-Pfm-Link-Key (the hourly timer, checked by the database against Vault)
//                            or an admin staff key (x-syncview-key)         { ok, results: [...] }
//
// Required env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, POST_FOR_ME_API_KEY.

import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { authorizeStaffKey } from "../_shared/staff-role-auth.ts";
import { MIN_LEAD_MS, isDue, postIdOf, refreshPost, rowPatch, triedPatch } from "./logic.mjs";
import { withStaffPass } from "../_shared/staff-pass.ts";

const PFM = "https://api.postforme.dev/v1";
const MAX_ROWS_PER_TICK = 4;
const BUDGET_MS = 30000;            // stop starting new rows after this; one row can take a minute, the timer waits 150s
const MAX_BYTES = 150 * 1024 * 1024; // held in memory once, like post-source does
const clean = (v: unknown): string => String(v == null ? "" : v).trim();

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

async function pfm(key: string, method: string, path: string, body?: unknown) {
  try {
    const resp = await fetch(PFM + path, {
      method,
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json", Accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(25000),
    });
    return { ok: resp.ok, status: resp.status, data: await resp.json().catch(() => ({})) };
  } catch {
    return { ok: false, status: 0, data: {} };
  }
}

// Copies one stored file into a fresh Post For Me storage slot. The file is streamed straight from the old
// address into the new slot with its known length (a 100MB+ video held whole ran the function out of memory on
// the first live run). A small file that the stream upload refuses is retried once from memory.
async function copyMedia(key: string, url: string): Promise<string> {
  const BUFFER_MAX = 60 * 1024 * 1024;
  const slotFor = async () => {
    const slot = await pfm(key, "POST", "/media/create-upload-url");
    return { uploadUrl: clean(slot.data?.upload_url), mediaUrl: clean(slot.data?.media_url), ok: slot.ok };
  };
  try {
    const src = await fetch(url, { signal: AbortSignal.timeout(120000) });
    const len = Number(src.headers.get("content-length") || 0);
    const type = src.headers.get("content-type") || "application/octet-stream";
    if (!src.ok || !src.body || !len || len > MAX_BYTES) { await src.body?.cancel().catch(() => {}); return ""; }
    const slot = await slotFor();
    if (!slot.ok || !slot.uploadUrl || !slot.mediaUrl) { await src.body.cancel().catch(() => {}); return ""; }
    try {
      const put = await fetch(slot.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": type, "Content-Length": String(len) },
        body: src.body,
        // @ts-ignore: needed for a streamed request body
        duplex: "half",
        signal: AbortSignal.timeout(120000),
      });
      await put.body?.cancel().catch(() => {});
      if (put.ok) return slot.mediaUrl;
    } catch (_e) { /* fall through to the in-memory retry for small files */ }
    if (len > BUFFER_MAX) return "";
    const again = await fetch(url, { signal: AbortSignal.timeout(60000) });
    if (!again.ok) { await again.body?.cancel().catch(() => {}); return ""; }
    const bytes = new Uint8Array(await again.arrayBuffer());
    const slot2 = await slotFor();
    if (!slot2.ok || !slot2.uploadUrl || !slot2.mediaUrl) return "";
    const put2 = await fetch(slot2.uploadUrl, { method: "PUT", headers: { "Content-Type": type }, body: bytes, signal: AbortSignal.timeout(60000) });
    await put2.body?.cancel().catch(() => {});
    return put2.ok ? slot2.mediaUrl : "";
  } catch {
    return "";
  }
}

Deno.serve(withStaffPass(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "method not allowed" }, 405);
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const pfmKey = Deno.env.get("POST_FOR_ME_API_KEY") || "";
  if (!supabaseUrl || !serviceKey) return json({ ok: false, error: "server not configured" }, 500);
  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  // Caller: the hourly timer (key checked by the database against Vault) or an admin staff key.
  const timerKey = clean(req.headers.get("x-pfm-link-key"));
  let allowed = false;
  if (timerKey) {
    const { data, error } = await db.rpc("pfm_account_link_key_ok", { p_key: timerKey });
    allowed = !error && data === true;
  }
  if (!allowed) allowed = authorizeStaffKey(clean(req.headers.get("x-syncview-key")), ["admin"]).ok;
  if (!allowed) return json({ ok: false, error: "unauthorized" }, 401);
  if (!pfmKey) return json({ ok: false, error: "Post For Me key is not set on the server (POST_FOR_ME_API_KEY)" }, 500);

  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  if (clean(body.action) !== "tick") return json({ ok: false, error: "unknown action" }, 400);

  const started = Date.now();
  const horizon = new Date(started + MIN_LEAD_MS).toISOString();
  const results: unknown[] = [];
  try {
    const [ig, tt] = await Promise.all([
      db.from("instagram_uploads").select("*").eq("status", "scheduled").not("post_id", "is", null).gt("scheduled_for", horizon).order("scheduled_for", { ascending: true }).limit(200),
      db.from("tiktok_uploads").select("*").eq("status", "scheduled").gt("scheduled_for", horizon).order("scheduled_for", { ascending: true }).limit(200),
    ]);
    if (ig.error) throw ig.error;
    if (tt.error) throw tt.error;
    const due = [
      ...(ig.data || []).map((r: any) => ({ kind: "instagram", row: r })),
      ...(tt.data || []).map((r: any) => ({ kind: "tiktok", row: r })),
    ].filter((x) => isDue(x.row, x.kind, started))
      .sort((a, b) => Date.parse(a.row.scheduled_for) - Date.parse(b.row.scheduled_for))
      .slice(0, MAX_ROWS_PER_TICK);

    for (const { kind, row } of due) {
      if (Date.now() - started > BUDGET_MS) { results.push({ id: row.id, result: "deferred" }); continue; }
      // The attempt is written BEFORE the work, so a run that dies part-way (memory, time) cannot be first in
      // line again every hour and starve the other posts.
      const table = kind === "tiktok" ? "tiktok_uploads" : "instagram_uploads";
      const { data: pre } = await db.from(table).select("*").eq("id", row.id).maybeSingle();
      await db.from(table).update(triedPatch(pre || row, kind, new Date().toISOString(), "attempt started and did not finish")).eq("id", row.id);
      const out: any = await refreshPost({ row, kind, pfm: (m: string, p: string, b?: unknown) => pfm(pfmKey, m, p, b), copyMedia: (u: string) => copyMedia(pfmKey, u), nowMs: Date.now() });
      // Re-read the row just before writing, so a change made while the files were copying is never undone.
      const { data: fresh } = await db.from(table).select("*").eq("id", row.id).maybeSingle();
      const base = fresh || row;
      const nowIso = new Date().toISOString();
      const refreshed = out.result === "refreshed";
      const patch = refreshed ? rowPatch(base, kind, out, nowIso) : triedPatch(base, kind, nowIso, String(out.reason || out.result));
      const { error } = await db.from(table).update(patch).eq("id", row.id);
      results.push({ id: row.id, client: row.client, kind, post_id: postIdOf(row, kind), result: out.result, reason: out.reason, saved: !error });
    }
    return json({ ok: true, checked: (ig.data || []).length + (tt.data || []).length, due: due.length, results });
  } catch (e) {
    return json({ ok: false, error: e instanceof Error ? e.message : String(e), results }, 500);
  }
}));
