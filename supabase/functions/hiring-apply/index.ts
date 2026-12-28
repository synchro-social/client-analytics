// Supabase Edge Function: hiring-apply
//
// Public door for the hiring application form on synchrosocial.com
// (Account Manager, Community Manager and Video Editor pages). It replaces the iClosed
// application events. The website cannot hold a database key, so it posts the
// form here; this function checks it and saves it into the same
// public.hiring_applications table that Kasper's Hiring Process tab already
// reads (through hiring_capture_application_v1). It never reads stored rows
// and never returns applicant data. After a NEW application, or one from someone
// marked "not moving forward" who applies again, it pings an n8n
// alert webhook (HIRING_ALERT_WEBHOOK) so Kasper gets his Slack/Telegram alert.
//
// Deploy: supabase functions deploy hiring-apply --project-ref uzltbbrjidmjwwfakwve --no-verify-jwt

import { createClient } from "npm:@supabase/supabase-js@2.49.8";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Cache-Control": "no-store",
};

const ROLES: Record<string, { slug: string; label: string }> = {
  "account-manager": { slug: "client-success-content-manager-application", label: "Account Manager" },
  "community-manager": { slug: "community-manager-application", label: "Community Manager" },
  "video-editor": { slug: "video-editor-application", label: "Video Editor" },
};
// n8n alert workflow "Hiring - Website Application Alert" (Sidney chose to keep this address in the repo, 2 Dec).
// The HIRING_ALERT_WEBHOOK secret wins if it is ever set.
const ALERT_HOOK_DEFAULT =
  "https://synchrosocial.app.n8n.cloud/webhook/hiring-website-alert-ee817f94e211215956fb95805ec43fcb66c70c99feabdf1e";
const MAX_BODY = 64 * 1024;
const MAX_PER_HOUR = 40;

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}
const clean = (v: unknown, max: number) => String(v == null ? "" : v).trim().slice(0, max);

async function sha(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Same forgiving rule the old n8n gate used: a bare link becomes https, anything else is "no video".
function videoUrlOf(raw: string): string {
  const v = /^https:\/\//i.test(raw) ? raw : /^http:\/\/\S+$/i.test(raw) ? "https://" + raw.slice(7)
    : (!/^[a-z][a-z0-9+.-]*:/i.test(raw) && /^[^\s\/]+\.[^\s\/]+(\/\S*)?$/.test(raw)) ? "https://" + raw : "";
  try {
    const u = new URL(v);
    return u.protocol === "https:" && u.hostname.includes(".") ? u.href : "";
  } catch (_e) {
    return "";
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);
  const raw = await req.text();
  if (!raw || raw.length > MAX_BODY) return json({ ok: false, error: "invalid_body" }, 400);
  let b: Record<string, unknown>;
  try {
    b = JSON.parse(raw);
  } catch (_e) {
    return json({ ok: false, error: "invalid_body" }, 400);
  }
  if (!b || typeof b !== "object" || Array.isArray(b)) return json({ ok: false, error: "invalid_body" }, 400);

  // Bots fill the hidden field; pretend it worked and store nothing.
  if (clean(b.website, 200)) return json({ ok: true });

  const role = ROLES[clean(b.role, 40)];
  const name = clean(b.name, 200);
  const email = clean(b.email, 320).toLowerCase();
  const location = clean(b.location, 300);
  const whenCanStart = clean(b.whenCanStart, 300);
  if (!role) return json({ ok: false, error: "invalid_role" }, 400);
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !location || !whenCanStart) {
    return json({ ok: false, error: "missing_fields" }, 400);
  }
  if (!Array.isArray(b.answers) || b.answers.length < 3 || b.answers.length > 12) {
    return json({ ok: false, error: "invalid_answers" }, 400);
  }
  const answers: Array<{ question: string; answer: string }> = [];
  for (const a of b.answers as unknown[]) {
    const e = (a && typeof a === "object" ? a : {}) as Record<string, unknown>;
    const question = clean(e.question, 600);
    if (!question) return json({ ok: false, error: "invalid_answers" }, 400);
    answers.push({ question, answer: clean(e.answer, 4000) });
  }
  const videoUrl = videoUrlOf(clean(b.videoUrl, 2000));

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // Flood guard: count only, no stored data read.
  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await supabase.from("hiring_applications").select("id", { count: "exact", head: true })
    .like("source_contact_id", "web:%").gte("created_at", since);
  if ((count ?? 0) >= MAX_PER_HOUR) return json({ ok: false, error: "busy" }, 429);

  // One person + role = one application; re-sending updates it (until Kasper has acted on it).
  const contact = "web:" + (await sha(role.slug + "|" + email)).slice(0, 32);
  const nowIso = new Date().toISOString();
  const { data, error } = await supabase.rpc("hiring_capture_application_v1", {
    p_source_event_slug: role.slug,
    p_source_contact_id: contact,
    p_source_submission_key: contact + ":" + nowIso,
    p_name: name,
    p_email: email,
    p_location: location,
    p_when_can_start: whenCanStart,
    p_answers: answers,
    p_video_url: videoUrl || null,
    p_iclosed_preview_url: null,
    p_submitted_at: nowIso,
    p_source_updated_at: nowIso,
  });
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row) return json({ ok: false, error: "unavailable" }, 502);

  // Someone already marked "not moving forward" stays that way, so say they are back.
  // At most once a day, remembered as a history entry: the stored row can be frozen (invite or test sent).
  let again = false;
  if (row.created !== true && row.application_status === "rejected") {
    const dayAgo = new Date(Date.now() - 86_400_000).toISOString();
    const { count: told } = await supabase.from("hiring_application_events").select("id", { count: "exact", head: true })
      .eq("application_id", row.application_id).eq("actor", "hiring-apply-again").gte("created_at", dayAgo);
    if (!told) {
      again = true;
      await supabase.from("hiring_application_events")
        .insert({ application_id: row.application_id, event_type: "refreshed", actor: "hiring-apply-again" });
    }
  }
  if (row.created === true || again) {
    const hook = Deno.env.get("HIRING_ALERT_WEBHOOK") || ALERT_HOOK_DEFAULT;
    if (hook) {
      try {
        await fetch(hook, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ roleLabel: again ? role.label + ' (applied again after "not moving forward")' : role.label, name, email, location, whenCanStart, hasVideo: !!videoUrl }),
          signal: AbortSignal.timeout(4000),
        });
      } catch (_e) { /* alert is best effort; the application is already saved */ }
    }
  }
  return json({ ok: true });
});
