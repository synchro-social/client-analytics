// The live links and numbers of one client's cards, for the Calendar: a staff sign-in, or that client's own link.
//
// It reads the record robot-posts-live keeps and changes nothing. authorizeBrowserWrite is the shared door: exactly one
// credential, and a client's link opens only its own, active client. What may leave is decided in _shared/posts-live-read.mjs.

import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { authorizeBrowserWrite, browserWriteAuthResponse, normalizeBrowserWriteClient } from "../_shared/browser-write-auth.ts";
import { publicResults, READ_COLUMNS } from "../_shared/posts-live-read.mjs";
import { withStaffPass } from "../_shared/staff-pass.ts";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Max-Age": "7200",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-syncview-key, x-syncview-actor, x-syncview-role, x-syncview-source, x-syncview-client-token",
  "Cache-Control": "no-store",
};
const json = (body: Record<string, unknown>, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(withStaffPass(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  try {
    const text = await req.text();
    if (text.length > 1024) return json({ ok: false, error: "too_large" }, 413);
    let client: unknown = null;
    try {
      client = JSON.parse(text)?.client;
    } catch (_error) {
      return json({ ok: false, error: "invalid_json" }, 400);
    }
    const db = createClient(Deno.env.get("SUPABASE_URL") || "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "", { auth: { persistSession: false } });
    await authorizeBrowserWrite(db, req, client, "posts-live-read");
    // The newest thousand: more than a year of posts on both networks.
    const { data, error } = await db.from("post_live_checks").select(READ_COLUMNS)
      .eq("client_slug", normalizeBrowserWriteClient(client)).eq("state", "found").is("reason", null)
      .order("card_day", { ascending: false }).order("card_id").limit(1000);
    if (error) {
      console.error("posts live read failed", error.code);
      return json({ ok: false, error: "read_failed" }, 503);
    }
    return json({ ok: true, ...publicResults(data) });
  } catch (error) {
    const refused = browserWriteAuthResponse(error);
    if (refused) return json({ ok: false, error: refused.code }, refused.status);
    console.error("posts live read failed");
    return json({ ok: false, error: "read_failed" }, 500);
  }
}));
