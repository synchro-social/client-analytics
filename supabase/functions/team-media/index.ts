// team-media: hands the staff-only /team page short-lived links to its files in the private bucket
// syncview-team-media: the onboarding video and the app screenshots (2026-12-11). Any staff role key
// (admin, smm, creative) is accepted; anything else gets 401/403 and no link. Body: { pictures: ["v3/cal.jpg", ...] }.
// Answer: { ok, video, pictures: { path: url } }. Rules: logic.mjs. Reads only; writes nothing.
// Required env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and the staff role key secrets.

import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { authorizeStaffKey, staffAuthFailureStatus, type StaffRoleKey } from "../_shared/staff-role-auth.ts";
import { ALLOWED_ROLES, BUCKET, picturePaths, SIGN_SECONDS, VIDEO } from "./logic.mjs";
import { withStaffPass } from "../_shared/staff-pass.ts";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Max-Age": "7200",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-syncview-key, x-syncview-actor",
  "Cache-Control": "no-store",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(withStaffPass(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  const auth = authorizeStaffKey(String(req.headers.get("x-syncview-key") || "").trim(), ALLOWED_ROLES as StaffRoleKey[]);
  if (!auth.ok) return json({ ok: false, error: "key_not_valid" }, staffAuthFailureStatus(auth));
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch (_e) { /* no body: the video only */ }
  const url = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return json({ ok: false, error: "server_not_configured" }, 500);
  const db = createClient(url, key, { auth: { persistSession: false } });
  const paths = [VIDEO, ...picturePaths(body.pictures)];
  const { data, error } = await db.storage.from(BUCKET).createSignedUrls(paths, SIGN_SECONDS);
  if (error || !Array.isArray(data)) {
    console.error(JSON.stringify({ fn: "team-media", event: "sign_failed", error: error?.message || "no_urls" }));
    return json({ ok: false, error: "sign_failed" }, 500);
  }
  const links: Record<string, string> = {};
  for (const row of data) if (row && row.path && row.signedUrl && !row.error) links[row.path] = row.signedUrl;
  const video = links[VIDEO] || null;
  delete links[VIDEO];
  return json({ ok: true, video, pictures: links, expires_in: SIGN_SECONDS });
}));
