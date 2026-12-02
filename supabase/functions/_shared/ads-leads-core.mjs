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

// ── Stored in Supabase (Sidney, 2 Dec 2026: the data lives in our database) ──
// Each iClosed booking is written once per status as a crm-leads `form_submit`
// ingest (no stage change), idempotency key iclosed-<id>-<status>. The event's
// detail carries the ad, calendar, status, call time and up to 8 answers as
// q1..q8 / a1..a8 (cleanDetail keeps 30 keys of 300 characters).
export const SYNC_KEY_PREFIX = 'iclosed-';
export function syncKey(row) { return SYNC_KEY_PREFIX + row.id + '-' + row.status; }

export function ingestBodyFor(row) {
  const detail = {
    iclosed_id: row.id, calendar: row.calendar, utm_content: row.ad || null, utm_campaign: row.campaign || null,
    utm_source: row.utm_source || null, status: row.status, booked_at: row.booked_at, iclosed_call_at: row.call_at,
  };
  row.answers.slice(0, 8).forEach((x, i) => { detail['q' + (i + 1)] = x.q; detail['a' + (i + 1)] = x.a; });
  return {
    event: 'form_submit', idempotency_key: syncKey(row), actor: 'SyncView: iClosed sync',
    person: { name: row.name, email: row.email, instagram: row.instagram || undefined },
    source: { name: 'iclosed-ads', kind: 'ad' }, occurred_at: row.booked_at, detail,
  };
}

/** Rows for the Ads tab from what is stored: people plus their iClosed sync events. */
export function tabRows(people, events) {
  const latest = new Map();
  for (const e of events) {
    const d = e.detail || {};
    const cur = latest.get(e.person_id);
    if (!cur || String(e.occurred_at) > String(cur.occurred_at)) latest.set(e.person_id, e);
  }
  return people.map(p => {
    const e = latest.get(p.id), d = (e && e.detail) || {};
    const answers = [];
    for (let i = 1; i <= 8; i++) if (d['q' + i]) answers.push({ q: d['q' + i], a: d['a' + i] || '' });
    return {
      id: p.id, name: p.display_name || '', email: p.email || '', calendar: d.calendar || '', ad: d.utm_content || p.source_ad || '',
      booked_at: d.booked_at || p.created_at, call_at: d.iclosed_call_at || p.call_at || null,
      status: d.status || (p.call_at ? 'booked' : 'form_only'), instagram: p.instagram_handle || instagramOf(answers),
      test: Array.isArray(p.tags) && p.tags.includes('test') || !!d.test, answers,
    };
  }).sort((a, b) => String(b.booked_at).localeCompare(String(a.booked_at)));
}
