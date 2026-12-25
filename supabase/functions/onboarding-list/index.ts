// Supabase Edge Function: onboarding-list
//
// Read API for the dashboard's onboarding inbox (STANDARD funnel). Reads
// public.client_onboarding (service role; the table has no anon access) and
// returns submissions with the account-credential fields STRIPPED. Contact and
// questionnaire data remains private behind the same admin-key gate as
// onboarding-full. Replaces the n8n `onboarding-list` webhook.
//
// Deploy: supabase functions deploy onboarding-list --project-ref uzltbbrjidmjwwfakwve --no-verify-jwt
// (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are auto-injected; no secrets needed.)

import { createClient } from "npm:@supabase/supabase-js@2";
import { authorizeStaffKey, staffAuthFailureStatus } from "../_shared/staff-role-auth.ts";
import { readOnboardingDrafts } from "../_shared/onboarding-drafts.mjs";
import { withStaffPass } from "../_shared/staff-pass.ts";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-syncview-key",
  "Cache-Control": "no-store",
};

// Account-login keys inside `answers` that must never reach the public dashboard.
const STRIP = ["instagram", "instagram_backup", "tiktok", "facebook", "linkedin", "youtube"];

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

function stripAnswers(a: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = (a && typeof a === "object") ? { ...(a as Record<string, unknown>) } : {};
  for (const k of STRIP) delete out[k];
  return out;
}

Deno.serve(withStaffPass(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  // Credential fields are stripped below, so admin, SMM, and creative staff
  // can all read this list — only onboarding-full (unredacted, with
  // passwords) stays admin-only. The service-role client must never exist
  // on an unauthenticated request path.
  const legacyKey = (Deno.env.get("ONBOARDING_STAFF_KEY") || Deno.env.get("CREDENTIALS_STAFF_KEY") || "").trim();
  const given = (req.headers.get("x-syncview-key") || "").trim();
  const auth = authorizeStaffKey(given, ["admin", "smm", "creative"], [legacyKey]);
  if (!auth.ok) return json({ ok: false, error: auth.role ? "forbidden" : "unauthorized" }, staffAuthFailureStatus(auth));

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const [{ data, error }, drafts] = await Promise.all([
    supabase.from("client_onboarding").select("*").order("created_at", { ascending: false }),
    readOnboardingDrafts(supabase),
  ]);
  if (error) return json({ ok: false, error: error.message }, 500);
  const submissions = (data || []).filter((r) => r && r.id).map((r) => ({
    id: r.id,
    slug: r.slug || "",
    first_name: r.first_name || "",
    last_name: r.last_name || "",
    email: r.email || "",
    ai_avatar: r.ai_avatar || "",
    status: r.status || "",
    created_at: r.created_at || "",
    answers: stripAnswers(r.answers),
  }));
  return json({ ok: true, count: submissions.length, submissions, drafts });
}));
