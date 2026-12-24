// Onboarding forms a client started and has not sent (24 Dec 2026). The form keeps a copy of a half filled form in
// onboarding_fallback while it is being typed; the Onboarding page lists those, so a client who got stuck is seen.
// Only the names of the answered questions leave here, never an answer: a half filled form may hold a login.

export const DRAFT_DAYS = 90;
const LOGINS = ["instagram", "instagram_backup", "tiktok", "facebook", "linkedin", "youtube"];
// Filled in before anybody touches the form, so they say nothing about how far a client came.
const PRESET = ["thumbnail_font", "thumbnail_text_style"];
const text = (value) => (typeof value === "string" ? value.trim() : "");
const answered = (value) => (Array.isArray(value) ? value.length > 0 : text(value) !== "");

export function draftSince(now = Date.now()) {
  return new Date(now - DRAFT_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

// rows: onboarding_fallback, newest first. forms: every form received, by id and email.
export function onboardingDrafts(rows, forms) {
  const ids = new Set((forms || []).map((form) => String(form?.id || "")).filter(Boolean));
  const seen = new Set((forms || []).map((form) => text(form?.email).toLowerCase()).filter(Boolean));
  const out = [];
  for (const row of rows || []) {
    if (!row || !row.id || ids.has(String(row.id))) continue;
    const payload = row.payload && typeof row.payload === "object" ? row.payload : {};
    const answers = payload.answers && typeof payload.answers === "object" ? payload.answers : payload;
    const name = text(row.client_name);
    const email = text(row.email);
    if (!name && !email) continue;
    const key = email.toLowerCase();
    if (key && seen.has(key)) continue;   // sent since, or a newer start on another device
    if (key) seen.add(key);
    out.push({
      id: String(row.id),
      name,
      email,
      funnel: row.funnel === "ai" ? "ai" : "standard",
      sent: row.kind === "submit-pending",   // pressed Submit, and the form never arrived
      updated_at: row.updated_at || "",
      answered: Object.keys(answers).filter((k) => !LOGINS.includes(k) && !PRESET.includes(k) && answered(answers[k])),
    });
  }
  return out;
}

// Never fails the list it goes with: no drafts is the answer when they cannot be read.
export async function readOnboardingDrafts(supabase) {
  const [rows, std, ai, legacy] = await Promise.all([
    supabase.from("onboarding_fallback").select("id,kind,funnel,client_name,email,payload,updated_at")
      .in("kind", ["draft", "submit-pending"]).gte("updated_at", draftSince()).order("updated_at", { ascending: false }),
    supabase.from("client_onboarding").select("id,email"),
    supabase.from("ai_client_onboarding").select("id,email"),
    supabase.from("legacy_onboarding").select("id,email"),
  ]);
  if (rows.error || std.error || ai.error || legacy.error) return [];
  return onboardingDrafts(rows.data, [...(std.data || []), ...(ai.data || []), ...(legacy.data || [])]);
}
