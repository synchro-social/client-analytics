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

// ── The Ads page: one row per person, built from everything we stored about them ──
// People reach us three ways: an ad form capture or submit from n8n (name, email and the
// ad tags), an iClosed booking synced above (phone, Instagram and the form answers), and
// n8n call events (booked, cancelled). The page merges all of them so a row never shows
// only an email when we know the name, and the ad shows whenever any event carried it.
const HIRING = /application|interview/i;
const NICHES = [[/doctor/i, 'Doctors'], [/educator|expert/i, 'Educators'], [/relationship/i, 'Relationships'], [/spiritual/i, 'Spiritual']];

export function cleanAd(v) {
  let t = String(v || '');
  try { t = decodeURIComponent(t.replace(/\+/g, ' ')); } catch { t = t.replace(/\+/g, ' '); }
  return t.replace(/\s+/g, ' ').trim();
}
export function nicheOf(...texts) {
  for (const t of texts) { const s = String(t || ''); for (const [re, name] of NICHES) if (re.test(s)) return name; }
  return '';
}
export function nameOf(p, answers) {
  const n = String(p.display_name || '').trim();
  if (n) return n;
  const a = answers.find(x => /^(full|first) name$/i.test(x.q));
  if (a && a.a) return a.a;
  const local = String(p.email || '').split('@')[0].replace(/[._+\d]+/g, ' ').trim();
  return local ? local.replace(/\b\w/g, c => c.toUpperCase()) : '';
}
export function splitName(n) {
  const t = String(n || '').trim().split(/\s+/);
  return [t[0] || '', t.slice(1).join(' ')];
}
const LABELS = {
  form_capture: 'Started the form', form_submit: 'Sent the form', booked: 'Booked a call', cancelled: 'Cancelled the call',
  rescheduled: 'Rescheduled the call', recovery_email_sent: 'Reminder email sent', nurture_sent: 'Follow-up sent',
  call_done: 'Call happened', no_show: 'Did not show up', won: 'Signed',
};
function label(e) {
  const d = e.detail || {};
  const key = d.status && d.source === 'iclosed-ads' ? d.status : d.event;
  if (key && LABELS[key]) return LABELS[key];
  if (e.kind === 'note') return 'Note added';
  return '';
}
const STATUS_KEYS = new Set(['booked', 'cancelled', 'rescheduled', 'call_done', 'no_show', 'won']);
const STAGE_STATUS = { no_show: 'no_show', call1_done: 'call_done', call2_done: 'call_done', won: 'won' };

/** Rows for the Ads page from what is stored: people, all their events, and the source names. */
export function tabRows(people, events, sources = [], contacts = {}) {
  const srcName = new Map(sources.map(s => [s.id, String(s.name || '')]));
  const byPerson = new Map();
  for (const e of events) { if (!byPerson.has(e.person_id)) byPerson.set(e.person_id, []); byPerson.get(e.person_id).push(e); }
  const rows = [];
  for (const p of people) {
    const evs = (byPerson.get(p.id) || []).slice().sort((a, b) => String(a.occurred_at).localeCompare(String(b.occurred_at)));
    const sname = srcName.get(p.source_id) || '';
    let ad = '', campaign = '', calendar = '', callAt = null, status = '', statusAt = '', utmSource = '', iclosed = false, testFlag = false;
    const ans = new Map();
    for (const e of evs) {
      const d = e.detail || {};
      if (d.utm_content) ad = cleanAd(d.utm_content);
      if (d.utm_campaign) campaign = cleanAd(d.utm_campaign);
      if (d.utm_source) utmSource = String(d.utm_source);
      if (d.calendar) calendar = String(d.calendar);
      if (d.source === 'iclosed-ads') iclosed = true;
      if (d.test) testFlag = true;
      for (let i = 1; i <= 8; i++) if (d['q' + i]) ans.set(String(d['q' + i]), String(d['a' + i] || ''));
      const key = d.source === 'iclosed-ads' ? d.status : d.event;
      if (STATUS_KEYS.has(key)) {
        status = key; statusAt = String(e.occurred_at);
        callAt = d.iclosed_call_at || d.call_at || d.old_call_at || callAt;
      }
    }
    const answers = Array.from(ans, ([q, a]) => ({ q, a })).filter(x => x.a);
    if (!ad && p.source_ad) ad = cleanAd(p.source_ad);
    const hiring = HIRING.test(calendar);
    const signal = !!(ad || campaign || iclosed || /(^|[^a-z])ads?([^a-z]|$)/i.test(sname));
    if (hiring || !signal || /^hubspot$/i.test(sname)) continue;
    if (!status) status = STAGE_STATUS[p.stage] || (p.call_at ? 'booked' : 'form_only');
    if (!callAt && status !== 'form_only') callAt = p.call_at || null;
    if (status === 'form_only') callAt = null;
    const email = String(p.email || '').trim().toLowerCase();
    const ct = contacts[String(p.email || '').trim().toLowerCase()] || null;   // iClosed's own contact: exact first and last name, creation date
    const first = ct && ct.createdAt ? String(ct.createdAt) : evs.length ? String(evs[0].occurred_at) : p.created_at;
    const ig = p.instagram_handle || instagramOf(answers);
    const phone = p.phone || ((answers.find(x => /phone/i.test(x.q)) || {}).a || '');
    const timeline = evs.map(e => ({ at: e.occurred_at, label: label(e), detail: (e.detail && e.detail.source === 'iclosed-ads' && e.detail.iclosed_call_at) ? e.detail.iclosed_call_at : '' }))
      .filter(x => x.label).filter((x, i, a) => !(i && a[i - 1].label === x.label && a[i - 1].detail === x.detail && Math.abs(Date.parse(x.at) - Date.parse(a[i - 1].at)) < 600000));
    rows.push({
      id: p.id, name: ct && (ct.firstName || ct.lastName) ? [ct.firstName, ct.lastName].filter(Boolean).join(' ') : nameOf(p, answers), first_name: ct ? ct.firstName : splitName(nameOf(p, answers))[0], last_name: ct ? ct.lastName : splitName(nameOf(p, answers))[1], email, phone, instagram: ig || '', ad, campaign,
      niche: p.niche || nicheOf(calendar, sname, campaign), calendar: calendar.replace(/-/g, ' ').replace(/\s*strategy call\s*/i, '').replace(/^./, c => c.toUpperCase()),
      booked_at: first, call_at: callAt, status, answers, timeline,
      test: (Array.isArray(p.tags) && p.tags.includes('test')) || testFlag || /^sidney\.laruel\+/i.test(email) || /test/i.test(utmSource) || /^test\b/i.test(String(p.display_name || '')),
    });
  }
  return rows.sort((a, b) => String(b.booked_at).localeCompare(String(a.booked_at)));
}
