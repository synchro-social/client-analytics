// Supabase Edge Function: staff-usage
//
// Keeps which pages and tabs each staff member opens, how long they took to show, and which tab an SMM approval or
// change request was made from (docs/ops/STAFF_USAGE.md). Write only: nothing is read back through it. A valid staff
// role key that fits an active team member is required. Keys are shared per role: the key proves the role, and the name
// is the one the person signed in as.

import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { matchingRoleForKey } from "../_shared/staff-role-auth.ts";
import { keyFitsMember, MAX_BODY, shapeEvents } from "./logic.mjs";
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
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

Deno.serve(withStaffPass(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  const role = matchingRoleForKey(req.headers.get("x-syncview-key") || "");
  if (!role) return json({ ok: false, error: "key_not_valid" }, 401);
  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY) return json({ ok: false, error: "too_large" }, 413);
    // deno-lint-ignore no-explicit-any
    let body: any = null;
    try { body = JSON.parse(raw); } catch (_e) { /* answered below */ }
    const memberId = String(body?.member_id || "");
    if (!UUID.test(memberId)) return json({ ok: false, error: "bad_request" }, 400);
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const { data: member, error } = await db.from("team_members").select("id,name,role").eq("id", memberId).eq("active", true).maybeSingle();
    if (error) throw error;
    if (!member || !keyFitsMember(role, member.role)) return json({ ok: false, error: "key_not_valid" }, 401);
    const rows = shapeEvents(body, member);
    if (rows.length) {
      const saved = await db.from("staff_usage_events").insert(rows);
      if (saved.error) throw saved.error;
    }
    return json({ ok: true, saved: rows.length });
  } catch (e) {
    console.error("staff-usage failed", (e as { code?: string })?.code || (e as Error)?.message);
    return json({ ok: false, error: "unavailable" }, 503);
  }
}));
