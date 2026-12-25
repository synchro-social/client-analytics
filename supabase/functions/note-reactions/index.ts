// Supabase Edge Function: note-reactions
//
// A staff member puts an emoji on a note, or takes their own back. The reactions live on the card (note_reactions), so
// the pages read them with the card. Staff only: a client link has no key and cannot react. Keys are shared per role: the
// key proves the role, and the name is the one the person signed in as.

import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { matchingRoleForKey } from "../_shared/staff-role-auth.ts";
import { keyFitsMember, MAX_BODY, shapeRequest } from "./logic.mjs";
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
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const { data: member, error } = await db.from("team_members").select("id,name,role").eq("id", ask.member).eq("active", true).maybeSingle();
    if (error) throw error;
    if (!member || !keyFitsMember(role, member.role)) return json({ ok: false, error: "key_not_valid" }, 401);
    // A note is known by its saved row's id on some pages and by the id it was typed under on others: keep both.
    const ids = new Set(ask.ids);
    for (const column of ["id", "native_comment_id"]) {
      const { data, error } = await db.from("production_comments").select("id,native_comment_id").in(column, ask.ids).limit(4);
      if (error) throw error;
      for (const row of data || []) for (const id of [row.id, row.native_comment_id]) if (id && ids.size < 4) ids.add(String(id));
    }
    const saved = await db.rpc("note_reaction_set", {
      p_surface: ask.surface, p_client: ask.client, p_card: ask.card, p_ids: [...ids],
      p_emoji: ask.emoji, p_member: member.id, p_name: member.name, p_on: ask.on,
    });
    if (saved.error) throw saved.error;
    if (!Array.isArray(saved.data)) return json({ ok: false, error: "card_not_found" }, 404);
    return json({ ok: true, reactions: saved.data });
  } catch (e) {
    console.error("note-reactions failed", (e as { code?: string })?.code || (e as Error)?.message);
    return json({ ok: false, error: "unavailable" }, 503);
  }
}));
