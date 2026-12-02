// Ads tab (Leads > Ads): turns iClosed booked calls into the rows the page shows.
// Pure functions, no network, so test/ads-leads.js can run them in Node.
// Data source: iClosed public API GET /v1/eventCalls (read only), fetched by the
// crm-leads function's `ads` action. Nothing here writes anywhere.

const SKIP_QUESTIONS = /^(call outcome|no sale reason)$/i;

export function isAdCall(c) {
  const name = String((c && c.event && c.event.name) || "");
  return /strategy call/i.test(name);
}

function utmValue(c, key) {
  const list = Array.isArray(c && c.utm) ? c.utm : [];
  let v = "";
  for (const u of list) if (u && String(u.utmKey || "").toLowerCase() === key && u.utmValue) v = String(u.utmValue);
  return v; // last one wins: iClosed keeps the contact's newest value last
}

function answerText(a) {
  if (Array.isArray(a)) return a.map(x => (x && (x.answer ?? x.number ?? x.date ?? x.boolean)) ?? "").filter(x => x !== "").join(", ");
  return a == null ? "" : String(a);
}

export function answersOf(c) {
  const out = [];
  for (const q of Array.isArray(c && c.questions) ? c.questions : []) {
    if (!q || /^(full|first|last) name$/i.test(String(q.statement || "").trim())) continue;
    const t = answerText(q.answer); if (t) out.push({ q: String(q.statement || ""), a: t });
  }
  for (const q of Array.isArray(c && c.secondaryAnswers) ? c.secondaryAnswers : []) {
    if (!q || SKIP_QUESTIONS.test(String(q.statement || "").trim())) continue;
    const t = answerText(q.answer); if (t) out.push({ q: String(q.statement || ""), a: t });
  }
  return out;
}

export function instagramOf(answers) {
  const hit = answers.find(x => /instagram/i.test(x.q));
  if (!hit) return "";
  const m = String(hit.a).trim().match(/(?:instagram\.com\/)?@?([A-Za-z0-9._]{1,30})/);
  return m ? m[1] : "";
}

export function statusOf(c, now = Date.now()) {
  if (c && c.cancelledBy) return "cancelled";
  const t = c && c.task && c.task[0];
  const outcome = String((t && t.outcome) || "").toUpperCase();
  const when = Date.parse((c && c.dateTimeUTC) || "");
  if (outcome === "NO_SHOW" || /NO_SHOW/.test(String((t && t.noSaleReason) || "").toUpperCase())) return "no_show";
  if (outcome === "SALE" || outcome === "WON") return "won";
  if (!isNaN(when) && when > now) return c && c.rescheduledBy ? "rescheduled" : "booked";
  return "call_done";
}

export function isTest(row) {
  return /^sidney\.laruel\+/i.test(row.email) || /test/i.test(row.utm_source);
}

export function adRow(c, now = Date.now()) {
  const answers = answersOf(c);
  const row = {
    id: String(c.id),
    name: String(c.inviteeName || "").trim(),
    email: String(c.inviteeEmail || "").trim().toLowerCase(),
    calendar: String((c.event && c.event.name) || ""),
    ad: utmValue(c, "utm_content"),
    campaign: utmValue(c, "utm_campaign"),
    utm_source: utmValue(c, "utm_source"),
    booked_at: c.createdAt || null,
    call_at: c.dateTimeUTC || null,
    status: statusOf(c, now),
    instagram: instagramOf(answers),
    answers,
  };
  row.test = isTest(row);
  return row;
}

export function adRows(calls, now = Date.now()) {
  return (Array.isArray(calls) ? calls : []).filter(isAdCall).map(c => adRow(c, now))
    .sort((a, b) => String(b.booked_at).localeCompare(String(a.booked_at)));
}
