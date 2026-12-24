// Supabase Edge Function: frame-notes
//
// The notes on a video's Frame.io versions, for signed-in staff. A client link has no key and gets nothing here.
//   POST { action: "asked", link }                                    header X-Syncview-Key: a staff role key
//     -> { ok, versions, current: { version, file_id, comments }, previous: the same or null, ticks: { [comment id]: { state, reason, by, at } }, can_tick }
//   POST { action: "tick", member_id, comment_id, state: "done" | "not_done" | "", reason }   "" takes the tick back
//     -> { ok, tick: { state, reason, by, at } | null }
//   POST { action: "post", member_id, link, file_id, notes: [{ text, seconds | null }] }      writes them on Frame.io
//     -> { ok, posted, already }
// Ticks are ours (frame_note_ticks): Frame.io's API has no replies and lets only a comment's own author change it.
// Keys are shared per role: the key proves the role, and the name is the one the person signed in as.
//
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, the staff role keys, FRAMEIO_BROKER_KEY and FRAMEIO_CLIENT_ID (as
// frameio-view). Logs only step names and codes: never a link, a note or a name.

import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { matchingRoleForKey } from "../_shared/staff-role-auth.ts";
import { tokenSource, ViewError } from "../frameio-view/logic.mjs";
import { keyFitsMember } from "../note-reactions/logic.mjs";
import { askedNotes, MAX_BODY, postNotes, shapeRequest } from "./logic.mjs";
import { withStaffPass } from "../_shared/staff-pass.ts";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Max-Age": "7200",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, x-syncview-key",
  "Cache-Control": "no-store",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const env = (k: string) => String(Deno.env.get(k) || "").trim();

let tokens: ReturnType<typeof tokenSource> | null = null;
const resolved = new Map();
type Tick = { state: string; reason: string; by: string; at: string };
type Note = { id: string };

Deno.serve(withStaffPass(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  const role = matchingRoleForKey(req.headers.get("x-syncview-key") || "");
  if (!role) return json({ ok: false, error: "key_not_valid" }, 401);
  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY) return json({ ok: false, error: "too_large" }, 413);
    let body: unknown = null;
    try { body = JSON.parse(raw); } catch (_e) { /* answered below */ }
    const ask = shapeRequest(body);
    if (!ask) return json({ ok: false, error: "bad_request" }, 400);

    const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
    const url = env("SUPABASE_URL").replace(/\/+$/, ""), brokerKey = env("FRAMEIO_BROKER_KEY");
    if (!tokens) tokens = tokenSource({ fetchFn: fetch, brokerUrl: url + "/functions/v1/frameio-token", brokerKey });
    const deps = { fetchFn: fetch, getToken: () => tokens!.get(), dropToken: () => tokens!.drop(), clientId: env("FRAMEIO_CLIENT_ID"), now: Date.now, cache: resolved };

    if (ask.action === "asked") {
      const out = await askedNotes(ask.link, deps);
      const ids = [out.current, out.previous].flatMap((v) => (v ? v.comments.map((c: Note) => c.id) : []));
      const ticks: Record<string, Tick> = {};
      // No answer from the table (not made yet): the notes still show, without ticks.
      const got = ids.length ? await db.from("frame_note_ticks").select("comment_id,state,reason,by_name,at").in("comment_id", ids) : { data: [], error: null };
      for (const t of got.data || []) ticks[t.comment_id] = { state: t.state, reason: t.reason, by: t.by_name, at: t.at };
      return json({ ...out, ticks, can_tick: !got.error });
    }

    const { data: member, error } = await db.from("team_members").select("id,name,role").eq("id", ask.member).eq("active", true).maybeSingle();
    if (error) throw error;
    if (!member || !keyFitsMember(role, member.role)) return json({ ok: false, error: "key_not_valid" }, 401);

    if (ask.action === "post") return json(await postNotes(ask, member.name, deps));

    if (!ask.state) {
      const gone = await db.from("frame_note_ticks").delete().eq("comment_id", ask.comment);
      if (gone.error) throw gone.error;
      return json({ ok: true, tick: null });
    }
    const row = { comment_id: ask.comment, state: ask.state, reason: ask.reason, by_member: member.id, by_name: member.name, at: new Date().toISOString() };
    const saved = await db.from("frame_note_ticks").upsert(row);
    if (saved.error) throw saved.error;
    return json({ ok: true, tick: { state: row.state, reason: row.reason, by: row.by_name, at: row.at } });
  } catch (e) {
    if (e instanceof ViewError) {
      console.warn("frame-notes refused", e.code);
      return json({ ok: false, error: e.code, message: e.message }, e.status);
    }
    console.error("frame-notes failed", (e as { code?: string })?.code || (e as Error)?.name);
    return json({ ok: false, error: "unavailable" }, 503);
  }
}));
