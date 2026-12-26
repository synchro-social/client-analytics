// Pure rules for the Leads CRM (crm-leads Edge Function, the Leads page and
// scripts/crm-import.js). No I/O, so test/crm-leads.js runs every branch
// offline. Model: docs/features/CRM_LEADS.md.

export const LEAD_TYPES = ['dream100', 'ad_lead', 'past_call', 'email', 'referral'];
export const STAGES = ['to_contact', 'contacted', 'replied', 'call1_booked', 'no_show', 'call1_done', 'call2_done', 'nurture', 'won', 'lost'];
export const LOST_REASONS = ['price', 'trust', 'timing', 'budget', 'no_show'];
export const CALL_OUTCOMES = ['won', 'lost', 'follow_up', 'pending'];
export const FUNNELS = ['ai', 'normal'];
export const DEAL_MAX = 10000000;
export const DEAL_DATE_FIELDS = ['contract_signed_at', 'first_paid_at', 'onboarding_sent_at'];
export const SOURCE_AD_MAX = 200;
export const CASH_MAX = 10000000;
export const NOTE_MAX = 4000;
export const LIST_MAX = 500;

/* WHO MAY USE LEADS.
   Authorisation comes from the staff role key (X-Syncview-Key), never from a
   header the browser chooses. LEADS_ROLES is the role matrix: admin today.

   A per-person grant is one line: add { role, actor } to LEADS_MEMBER_GRANTS
   (and the same pair to CRM_LEADS_MEMBER_GRANTS in the page's Leads fragment,
   so the link shows). Example, commented out on purpose:
     { role: 'smm', actor: '<member display name>' },
   Limit, said plainly: the role key is shared by everyone in that role, and
   the actor header is attribution the browser sends, so such a grant keeps
   Leads out of the menus of the role's other members but cannot stop one of
   them who forges the header. It is a grant inside an already-trusted role.
   Real per-person isolation needs per-person keys, which SyncView does not
   have yet; docs/features/CRM_LEADS.md says what that would take. */
export const LEADS_ROLES = ['admin'];
export const LEADS_MEMBER_GRANTS = [];
/* Grants written as SHA-256 of "role:member name" in lower case, so a
   member's name never sits in this public file. */
export const LEADS_MEMBER_GRANT_HASHES = ['ff18b6f18da6b7127f0f6012784f53764b68f6b45d9e55766340f46f98589e30'];

export async function leadsAllowedAsync(role, actor) {
  if (leadsAllowed(role, actor)) return true;
  const key = String(role || '').trim().toLowerCase() + ':' + String(actor || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!String(actor || '').trim()) return false;
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  const hex = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  return LEADS_MEMBER_GRANT_HASHES.includes(hex);
}
export function leadsAllowed(role, actor) {
  const r = String(role || '').trim().toLowerCase();
  if (!r) return false;
  if (LEADS_ROLES.includes(r)) return true;
  const a = String(actor || '').trim().toLowerCase();
  return !!a && LEADS_MEMBER_GRANTS.some((g) => g.role === r && String(g.actor || '').trim().toLowerCase() === a);
}

// ── Normalisers: the same rules as the SQL crm_normalize_* functions. ──
export function normalizeEmail(v) {
  const s = String(v == null ? '' : v).trim().toLowerCase();
  return s || null;
}
export function normalizePhone(v) {
  const d = String(v == null ? '' : v).replace(/[^0-9]/g, '');
  return d.length >= 7 ? d : null;
}
/** Strips bracketed tags such as "[NEAR-MISS: ...]" and leading @. */
export function cleanHandle(v) {
  return String(v == null ? '' : v).replace(/\[[^\]]*\]/g, '').trim().replace(/^@+/, '').trim();
}
export function normalizeHandle(v) {
  const s = cleanHandle(v).toLowerCase();
  return s || null;
}

function validZone(tz) {
  if (typeof tz !== 'string' || !tz.trim() || tz.length > 64) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch (e) { return false; }
}
function sameInstant(a, b) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return Date.parse(String(a)) === Date.parse(String(b));
}
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(v) { return UUID.test(String(v || '')); }
function validDate(v) {
  if (!ISO_DATE.test(String(v))) return false;
  const d = new Date(String(v) + 'T00:00:00Z');
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Monday..Sunday (UTC dates) of the week that holds `now`. */
export function weekRange(now) {
  const d = new Date(now);
  const day = (d.getUTCDay() + 6) % 7;
  const mon = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day));
  const sun = new Date(mon.getTime() + 6 * 86400000);
  return { from: mon.toISOString().slice(0, 10), to: sun.toISOString().slice(0, 10) };
}

/** List filters from the request body. Unknown or empty values are dropped,
 *  never refused: the server answers with fewer filters, not an error. */
export function parseListFilters(input, now = Date.now()) {
  const src = input && typeof input === 'object' ? input : {};
  const f = {};
  if (LEAD_TYPES.includes(src.lead_type)) f.lead_type = src.lead_type;
  if (STAGES.includes(src.stage)) f.stage = src.stage;
  if (typeof src.niche === 'string' && src.niche.trim()) f.niche = src.niche.trim().slice(0, 120);
  if (typeof src.owner === 'string' && src.owner.trim()) f.owner = src.owner.trim().slice(0, 80);
  if (isUuid(src.source_id)) f.source_id = String(src.source_id).toLowerCase();
  if (src.due_this_week === true) f.due = weekRange(now);
  return f;
}

/** Validates a change. Returns { ok, patch } or { ok: false, error }. */
export function validatePatch(input) {
  const src = input && typeof input === 'object' && !Array.isArray(input) ? input : null;
  if (!src) return { ok: false, error: 'patch_required' };
  const patch = {};
  for (const key of Object.keys(src)) {
    const v = src[key];
    if (key === 'stage') {
      if (!STAGES.includes(v)) return { ok: false, error: 'bad_stage' };
      patch.stage = v;
    } else if (key === 'owner') {
      if (v !== null && typeof v !== 'string') return { ok: false, error: 'bad_owner' };
      const s = String(v || '').trim();
      if (s.length > 80) return { ok: false, error: 'bad_owner' };
      patch.owner = s;
    } else if (key === 'next_step') {
      if (v !== null && typeof v !== 'string') return { ok: false, error: 'bad_next_step' };
      const s = String(v || '').trim();
      if (s.length > 500) return { ok: false, error: 'bad_next_step' };
      patch.next_step = s;
    } else if (key === 'next_step_due') {
      if (v === null || v === '') patch.next_step_due = '';
      else if (validDate(v)) patch.next_step_due = v;
      else return { ok: false, error: 'bad_next_step_due' };
    } else if (key === 'lost_reason') {
      if (v === null || v === '') patch.lost_reason = '';
      else if (LOST_REASONS.includes(v)) patch.lost_reason = v;
      else return { ok: false, error: 'bad_lost_reason' };
    } else if (key === 'call_at') {
      if (v === null || v === '') patch.call_at = '';
      else if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) && !isNaN(Date.parse(v))) patch.call_at = new Date(v).toISOString();
      else return { ok: false, error: 'bad_call_at' };
    } else if (key === 'timezone') {
      if (v === null || v === '') patch.timezone = '';
      else if (validZone(v)) patch.timezone = v;
      else return { ok: false, error: 'bad_timezone' };
    } else if (key === 'opted_out') {
      if (typeof v !== 'boolean') return { ok: false, error: 'bad_opted_out' };
      patch.opted_out = v;
    } else if (key === 'source_ad') {
      if (v !== null && typeof v !== 'string') return { ok: false, error: 'bad_source_ad' };
      const s = String(v || '').trim();
      if (s.length > SOURCE_AD_MAX) return { ok: false, error: 'bad_source_ad' };
      patch.source_ad = s;
    } else if (key === 'call_showed') {
      if (v !== null && typeof v !== 'boolean') return { ok: false, error: 'bad_call_showed' };
      patch.call_showed = v;
    } else if (key === 'call_outcome') {
      if (v === null || v === '') patch.call_outcome = '';
      else if (CALL_OUTCOMES.includes(v)) patch.call_outcome = v;
      else return { ok: false, error: 'bad_call_outcome' };
    } else if (key === 'cash_collected') {
      if (v === null || v === '') patch.cash_collected = null;
      else if (typeof v === 'number' && isFinite(v) && v >= 0 && v <= CASH_MAX) patch.cash_collected = Math.round(v * 100) / 100;
      else return { ok: false, error: 'bad_cash_collected' };
    } else if (DEAL_DATE_FIELDS.includes(key)) {
      if (v === null || v === '') patch[key] = '';
      else {
        const iso = dealDateIso(v);
        if (!iso) return { ok: false, error: 'bad_' + key };
        patch[key] = iso;
      }
    } else if (key === 'funnel') {
      if (v === null || v === '') patch.funnel = '';
      else if (FUNNELS.includes(v)) patch.funnel = v;
      else return { ok: false, error: 'bad_funnel' };
    } else if (key === 'deal_value') {
      if (v === null || v === '') patch.deal_value = null;
      else if (typeof v === 'number' && isFinite(v) && v >= 0 && v <= DEAL_MAX) patch.deal_value = Math.round(v * 100) / 100;
      else return { ok: false, error: 'bad_deal_value' };
    } else if (key === 'client_slug') {
      // Format only here; the function checks the slug exists in public.clients.
      if (v === null || v === '') patch.client_slug = '';
      else if (typeof v === 'string' && /^[a-z0-9][a-z0-9_-]{0,119}$/.test(v.trim())) patch.client_slug = v.trim();
      else return { ok: false, error: 'bad_client_slug' };
    } else if (key === 'tags') {
      if (!Array.isArray(v) || v.length > 30 || v.some((t) => typeof t !== 'string' || !t.trim() || t.length > 40)) return { ok: false, error: 'bad_tags' };
      patch.tags = Array.from(new Set(v.map((t) => t.trim().toLowerCase())));
    } else {
      return { ok: false, error: 'unknown_field' };
    }
  }
  return { ok: true, patch };
}

/** A date (YYYY-MM-DD) or a date-time, as an ISO timestamp; null when not valid. */
export function dealDateIso(v) {
  if (typeof v !== 'string') return null;
  if (validDate(v)) return v + 'T00:00:00.000Z';
  if (/^\d{4}-\d{2}-\d{2}T/.test(v) && !isNaN(Date.parse(v))) return new Date(v).toISOString();
  return null;
}

export function validateNote(v) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) return { ok: false, error: 'note_required' };
  if (s.length > NOTE_MAX) return { ok: false, error: 'note_too_long' };
  return { ok: true, note: s };
}

function norm(v) { return v == null ? '' : String(v); }
function sameCash(a, b) {
  const x = a == null ? null : Number(a), y = b == null ? null : Number(b);
  return x === y;
}

/** The timeline rows one change writes. A field that did not change writes
 *  nothing, so a save that changes nothing writes no events (and the
 *  function does not call the database). */
export function changeEvents(before, patch, note) {
  const b = before || {};
  const out = [];
  const p = patch || {};
  if ('stage' in p && p.stage !== b.stage) out.push({ kind: 'stage_changed', channel: 'system', detail: { from: b.stage || null, to: p.stage } });
  if ('owner' in p && p.owner !== norm(b.owner)) out.push({ kind: 'owner_changed', channel: 'system', detail: { from: b.owner || null, to: p.owner || null } });
  const stepChanged = 'next_step' in p && p.next_step !== norm(b.next_step);
  const dueChanged = 'next_step_due' in p && p.next_step_due !== norm(b.next_step_due);
  if (stepChanged || dueChanged) {
    out.push({ kind: 'next_step_set', channel: 'task', detail: {
      next_step: 'next_step' in p ? (p.next_step || null) : (b.next_step || null),
      due: 'next_step_due' in p ? (p.next_step_due || null) : (b.next_step_due || null),
    } });
  }
  if ('lost_reason' in p && p.lost_reason !== norm(b.lost_reason)) out.push({ kind: 'lost_reason_set', channel: 'system', detail: { from: b.lost_reason || null, to: p.lost_reason || null } });
  if ('tags' in p) {
    const was = Array.isArray(b.tags) ? b.tags : [];
    if (JSON.stringify([...was].sort()) !== JSON.stringify([...p.tags].sort())) out.push({ kind: 'tags_changed', channel: 'system', detail: { from: was, to: p.tags } });
  }
  if ('call_at' in p && !sameInstant(p.call_at, b.call_at)) out.push({ kind: 'call_at_set', channel: 'call', detail: { from: b.call_at || null, to: p.call_at || null } });
  if ('timezone' in p && p.timezone !== norm(b.timezone)) out.push({ kind: 'timezone_set', channel: 'system', detail: { from: b.timezone || null, to: p.timezone || null } });
  if ('opted_out' in p && p.opted_out !== !!b.opted_out_at) out.push({ kind: 'opted_out', channel: 'system', detail: { opted_out: p.opted_out } });
  /* One timeline row for the booked-call tracking fields, only for what moved. */
  const track = {};
  if ('source_ad' in p && p.source_ad !== norm(b.source_ad)) track.source_ad = { from: b.source_ad || null, to: p.source_ad || null };
  if ('call_showed' in p && p.call_showed !== (b.call_showed == null ? null : b.call_showed)) track.call_showed = { from: b.call_showed == null ? null : b.call_showed, to: p.call_showed };
  if ('call_outcome' in p && p.call_outcome !== norm(b.call_outcome)) track.call_outcome = { from: b.call_outcome || null, to: p.call_outcome || null };
  if ('cash_collected' in p && !sameCash(p.cash_collected, b.cash_collected)) track.cash_collected = { from: b.cash_collected == null ? null : Number(b.cash_collected), to: p.cash_collected };
  if (Object.keys(track).length) out.push({ kind: 'call_tracking_set', channel: 'system', detail: { changes: track } });
  /* One timeline row for the money fields and the client link. */
  const deal = {};
  for (const f of DEAL_DATE_FIELDS) {
    if (f in p && !sameInstant(p[f], b[f])) deal[f] = { from: b[f] || null, to: p[f] || null };
  }
  if ('funnel' in p && p.funnel !== norm(b.funnel)) deal.funnel = { from: b.funnel || null, to: p.funnel || null };
  if ('deal_value' in p && !sameCash(p.deal_value, b.deal_value)) deal.deal_value = { from: b.deal_value == null ? null : Number(b.deal_value), to: p.deal_value };
  if ('client_slug' in p && p.client_slug !== norm(b.client_slug)) deal.client_slug = { from: b.client_slug || null, to: p.client_slug || null };
  if (Object.keys(deal).length) out.push({ kind: 'deal_set', channel: 'system', detail: { changes: deal } });
  if (note) out.push({ kind: 'note', channel: null, detail: { text: note } });
  return out;
}

/** Only the fields that change, so the database writes exactly what moved. */
export function effectivePatch(before, patch) {
  const b = before || {};
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const [k, v] of Object.entries(patch || {})) {
    if (k === 'tags') {
      const was = Array.isArray(b.tags) ? b.tags : [];
      if (JSON.stringify([...was].sort()) !== JSON.stringify([...v].sort())) out.tags = v;
    } else if (k === 'call_at') {
      if (!sameInstant(v, b.call_at)) out.call_at = v;
    } else if (k === 'opted_out') {
      if (v !== !!b.opted_out_at) out.opted_out = v;
    } else if (k === 'call_showed') {
      if (v !== (b.call_showed == null ? null : b.call_showed)) out.call_showed = v;
    } else if (k === 'cash_collected') {
      if (!sameCash(v, b.cash_collected)) out.cash_collected = v;
    } else if (k === 'deal_value') {
      if (!sameCash(v, b.deal_value)) out.deal_value = v;
    } else if (DEAL_DATE_FIELDS.includes(k)) {
      if (!sameInstant(v, b[k])) out[k] = v;
    } else if (v !== norm(b[k])) out[k] = v;
  }
  return out;
}

// An address at our own domain is somebody on the team trying the booking page, tagged `test` or not.
const OWN_EMAIL = /@synchrosocial\.com$/i;
/** A made-up person of ours: never in the lists, the Report's counts or "Same person twice?". */
export function isTestPerson(row) {
  return (Array.isArray(row.tags) && row.tags.includes('test')) || OWN_EMAIL.test(normalizeEmail(row.email));
}
/** Row → what the Pipeline card needs. Contact details stay on the person
 *  read, not the list. */
export function cardOf(row, today) {
  const due = row.next_step_due || null;
  return {
    id: row.id,
    display_name: row.display_name || '',
    instagram_handle: row.instagram_handle || '',
    lead_type: row.lead_type,
    niche: row.niche || '',
    stage: row.stage,
    owner: row.owner || '',
    next_step: row.next_step || '',
    next_step_due: due,
    overdue: !!(due && today && due < today && row.stage !== 'won' && row.stage !== 'lost'),
    source_id: row.source_id || null,
    tags: Array.isArray(row.tags) ? row.tags : [],
    call_at: row.call_at || null,
    source_ad: row.source_ad || '',
    call_showed: row.call_showed == null ? null : !!row.call_showed,
    call_outcome: row.call_outcome || '',
    cash_collected: row.cash_collected == null ? null : Number(row.cash_collected),
    client_slug: row.client_slug || '',
    is_test: isTestPerson(row),
    opted_out: !!row.opted_out_at,
    state_version: row.state_version,
    updated_at: row.updated_at || null,
  };
}

/** When each person last cancelled a call: { person_id: iso }. A report can
 *  arrive days late, so the day it happened wins over the day we were told. */
export function lastCancelled(events) {
  const out = {};
  for (const e of events || []) {
    const said = e.detail && e.detail.occurred_at;
    const at = said && !isNaN(Date.parse(said)) ? said : e.occurred_at;
    if (at && (!out[e.person_id] || Date.parse(at) > Date.parse(out[e.person_id]))) out[e.person_id] = at;
  }
  return out;
}

/** A typed email or phone as one safe database pattern, or null. A stored
 *  phone can hold spaces and brackets, so the pattern allows them and `fits`
 *  keeps only the numbers that really hold those digits in a row. */
export function contactQuery(v) {
  const q = String(v == null ? '' : v).trim().slice(0, 200);
  if (q.includes('@')) return q.length < 3 ? null : { field: 'email', pattern: '%' + q.replace(/[\\%_]/g, '\\$&') + '%', fits: () => true };
  const digits = q.replace(/[^0-9]/g, '');
  if (digits.length < 4 || /[^0-9+()\-. ]/.test(q)) return null;
  return { field: 'phone', pattern: '%' + digits.split('').join('%') + '%', fits: (p) => String((p && p.phone) || '').replace(/[^0-9]/g, '').includes(digits) };
}

// ── Import (scripts/crm-import.js) ──────────────────────────────────────
function pick(row, names) {
  for (const n of names) {
    for (const k of Object.keys(row)) {
      if (k.trim().toLowerCase() === n && String(row[k] || '').trim()) return String(row[k]).trim();
    }
  }
  return '';
}
const TRUTHY = /^(y|yes|true|1|x)$/i;

/** One CSV row → { skip } or { person }. defaults: { lead_type, tags }. */
export function importRow(row, defaults = {}) {
  const excluded = pick(row, ['excluded', 'exclude', 'status']);
  if (TRUTHY.test(excluded) || /^excluded$/i.test(excluded)) return { skip: 'excluded' };
  const rawHandle = pick(row, ['instagram_handle', 'instagram', 'handle', 'ig']);
  const handle = cleanHandle(rawHandle);
  const email = pick(row, ['email', 'email address', 'e-mail']);
  const phone = pick(row, ['phone', 'phone number', 'mobile']);
  if (!normalizeEmail(email) && !normalizePhone(phone) && !normalizeHandle(handle)) return { skip: 'no_contact' };
  const typeIn = pick(row, ['lead_type', 'type']).toLowerCase().replace(/[\s-]+/g, '_');
  const lead_type = LEAD_TYPES.includes(typeIn) ? typeIn : (LEAD_TYPES.includes(defaults.lead_type) ? defaults.lead_type : null);
  if (!lead_type) return { skip: 'no_lead_type' };
  const tags = new Set((defaults.tags || []).map((t) => String(t).trim().toLowerCase()).filter(Boolean));
  for (const t of pick(row, ['tags']).split(/[,;|]/)) if (t.trim()) tags.add(t.trim().toLowerCase());
  if (TRUTHY.test(pick(row, ['bench'])) || /\[bench\]/i.test(rawHandle)) tags.add('bench');
  const nearMiss = /\[near-miss[^\]]*\]/i.test(rawHandle);
  if (nearMiss) tags.add('near-miss');
  return { person: {
    display_name: pick(row, ['display_name', 'name', 'full name']).slice(0, 200),
    email: email || null,
    phone: phone || null,
    instagram_handle: handle || null,
    lead_type,
    niche: pick(row, ['niche', 'industry']).slice(0, 120) || null,
    tags: [...tags],
  } };
}

/** Keys a person is deduped on, in order of trust. */
export function dedupeKeys(p) {
  const out = [];
  const e = normalizeEmail(p.email); if (e) out.push('e:' + e);
  const ph = normalizePhone(p.phone); if (ph) out.push('p:' + ph);
  const h = normalizeHandle(p.instagram_handle); if (h) out.push('h:' + h);
  return out;
}

/** Fills blanks on an existing person from an incoming row; never overwrites
 *  a value someone already has, never touches stage or owner. */
export function mergeForImport(existing, incoming) {
  const patch = {};
  for (const k of ['display_name', 'email', 'phone', 'instagram_handle', 'niche']) {
    if (!String(existing[k] || '').trim() && incoming[k]) patch[k] = incoming[k];
  }
  const tags = new Set([...(existing.tags || []), ...(incoming.tags || [])]);
  if (tags.size !== (existing.tags || []).length) patch.tags = [...tags];
  return patch;
}

// ── Other emails one person uses ────────────────────────────────────────
// A person holds one email, but the form and the booking calendar can carry
// different spellings of it. When a booking matches by phone or handle and
// brings an email nobody holds, that email is kept in external_ids.alt_emails
// so a later email-only fact (a nurture send) finds the same person instead
// of creating a second one. Normalised, newest last, at most ALT_EMAIL_MAX.
export const ALT_EMAIL_MAX = 5;
export function altEmails(externalIds) {
  const a = externalIds && Array.isArray(externalIds.alt_emails) ? externalIds.alt_emails : [];
  return a.filter((x) => typeof x === 'string').map(normalizeEmail).filter(Boolean);
}
/** The external_ids to save so `incomingEmail` finds this person next time, or
 *  null when nothing needs saving. `emailOwnerId` is whoever already holds the
 *  incoming email (by email or by alt email), `person` the one that matched. */
export function altEmailPatch(person, externalIds, incomingEmail, emailOwnerId) {
  const inc = normalizeEmail(incomingEmail);
  if (!inc || !person || !person.email) return null;
  if (normalizeEmail(person.email) === inc) return null;
  if (emailOwnerId && emailOwnerId !== person.id) return null;
  const have = altEmails(externalIds);
  if (have.includes(inc)) return null;
  const next = have.concat(inc).slice(-ALT_EMAIL_MAX);
  return Object.assign({}, externalIds || {}, { alt_emails: next });
}

/** The external_ids to save on the kept person after a merge: every other
 *  email either person used (their alternates and the dropped primary), minus
 *  the kept person's own, newest last, capped. `keptExternalIds` is what the
 *  kept person holds now; null when nothing needs saving. */
export function mergeAltEmails(kept, keptExternalIds, dropped, droppedExternalIds) {
  const own = normalizeEmail(kept && kept.email);
  const want = [];
  for (const e of [...altEmails(droppedExternalIds), normalizeEmail(dropped && dropped.email), ...altEmails(keptExternalIds)]) {
    if (e && e !== own && !want.includes(e)) want.push(e);
  }
  const next = want.slice(-ALT_EMAIL_MAX);
  const have = altEmails(keptExternalIds);
  if (next.length === have.length && next.every((e, i) => e === have[i])) return null;
  return Object.assign({}, keptExternalIds || {}, { alt_emails: next });
}

// ── Ingest (n8n, server key only; crm-leads `ingest`) ───────────────────
// n8n logs what happened to a lead outside SyncView. One request = one fact.
// No migration: each event maps onto a crm_events kind the table already
// allows, and the n8n name is kept in detail.event. The `reply` and `booked`
// kinds are the ones the sequence stop rule (crm-sequences-core stopReason)
// already reads.
export const INGEST_EVENTS = {
  form_capture: { kind: 'imported', channel: 'system' },
  form_submit: { kind: 'imported', channel: 'system' },
  booked: { kind: 'booked', channel: 'call' },
  cancelled: { kind: 'call', channel: 'call' },
  rescheduled: { kind: 'call', channel: 'call' },
  no_show_marked: { kind: 'call', channel: 'call' },
  sms_sent: { kind: 'message_sent', channel: 'sms' },
  email_sent: { kind: 'message_sent', channel: 'email' },
  sms_reply: { kind: 'reply', channel: 'sms' },
  recovery_email_sent: { kind: 'message_sent', channel: 'email' },
  recovery_sms_sent: { kind: 'message_sent', channel: 'sms' },
  confirmation_sent: { kind: 'message_sent', channel: 'email' },
  nurture_sent: { kind: 'message_sent', channel: 'email' },
  // The money gates. Each sets one date on the person, only if it is blank.
  contract_signed: { kind: 'deal_set', channel: 'system', sets: 'contract_signed_at' },
  invoice_paid: { kind: 'deal_set', channel: 'system', sets: 'first_paid_at' },
  onboarding_sent: { kind: 'deal_set', channel: 'system', sets: 'onboarding_sent_at' },
  // The client sent back the onboarding form (n8n Onboarding Provisioning, where
  // HubSpot marks the deal Closed Won): the lead moves to Won, from any stage.
  onboarding_form: { kind: 'deal_set', channel: 'system', won: true },
};
export const SOURCE_KINDS = ['csv_import', 'quiz', 'ad', 'referral', 'manual', 'other'];
const INGEST_CHANNELS = ['instagram_dm', 'email', 'sms', 'call', 'task', 'system'];
/** detail keys never stored: message bodies and anything secret-shaped. */
const DROP_DETAIL = /^(body|text|html|message|content|transcript|password|secret|token|api_?key|key|authorization|auth|cookie|signature)$|token|secret|password/i;
const TEST_EMAIL = /^sidney\.laruel\+[^@\s]*@gmail\.com$/;

function isoOrNull(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(v) || isNaN(Date.parse(v))) return null;
  return new Date(v).toISOString();
}

/** Flat, small, no bodies, no secrets. */
export function cleanDetail(input) {
  const out = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  let n = 0;
  for (const [k, v] of Object.entries(input)) {
    if (n >= 30) break;
    if (!/^[a-z0-9_]{1,40}$/i.test(k) || DROP_DETAIL.test(k)) continue;
    if (typeof v === 'string') out[k] = v.slice(0, 300);
    else if (typeof v === 'number' && isFinite(v)) out[k] = v;
    else if (typeof v === 'boolean' || v === null) out[k] = v;
    else continue;
    n++;
  }
  return out;
}

/** Validates an ingest body. Returns { ok, ... } or { ok: false, error }. */
export function validateIngest(body) {
  const b = body && typeof body === 'object' ? body : {};
  const event = String(b.event || '');
  const map = INGEST_EVENTS[event];
  if (!map) return { ok: false, error: 'bad_event' };
  const key = typeof b.idempotency_key === 'string' ? b.idempotency_key.trim() : '';
  if (!key || key.length > 200) return { ok: false, error: 'bad_idempotency_key' };
  const p = b.person && typeof b.person === 'object' ? b.person : {};
  const person = {
    display_name: typeof p.name === 'string' ? p.name.trim().slice(0, 200) : '',
    email: normalizeEmail(p.email) && String(p.email).trim().length <= 320 ? String(p.email).trim() : null,
    phone: normalizePhone(p.phone) && String(p.phone).trim().length <= 40 ? String(p.phone).trim() : null,
    instagram_handle: normalizeHandle(p.instagram) && cleanHandle(p.instagram).length <= 100 ? cleanHandle(p.instagram) : null,
    timezone: validZone(p.timezone) ? p.timezone : null,
  };
  if (!person.email && !person.phone && !person.instagram_handle) return { ok: false, error: 'no_contact' };
  const s = b.source && typeof b.source === 'object' ? b.source : {};
  const sourceName = typeof s.name === 'string' ? s.name.trim().slice(0, 120) : '';
  const source = sourceName ? { name: sourceName, kind: SOURCE_KINDS.includes(s.kind) ? s.kind : 'other' } : null;
  const occurredAt = b.occurred_at == null || b.occurred_at === '' ? null : isoOrNull(b.occurred_at);
  if (b.occurred_at != null && b.occurred_at !== '' && !occurredAt) return { ok: false, error: 'bad_occurred_at' };
  const callAt = b.call_at == null || b.call_at === '' ? null : isoOrNull(b.call_at);
  if (b.call_at != null && b.call_at !== '' && !callAt) return { ok: false, error: 'bad_call_at' };
  if ((event === 'booked' || event === 'rescheduled') && !callAt) return { ok: false, error: 'call_at_required' };
  let channel = map.channel;
  if (b.channel != null && b.channel !== '') {
    if (!INGEST_CHANNELS.includes(b.channel)) return { ok: false, error: 'bad_channel' };
    channel = b.channel;
  }
  const actor = typeof b.actor === 'string' && b.actor.trim() ? b.actor.trim().slice(0, 80) : 'n8n';
  const detail = cleanDetail(b.detail);
  const isTest = !!(person.email && TEST_EMAIL.test(normalizeEmail(person.email)))
    || String(detail.utm_source || '').trim().toLowerCase() === 'test';
  // match_only: log only for someone already in the CRM; never create a person.
  const matchOnly = b.match_only === true;
  return { ok: true, event, kind: map.kind, channel, key, person, source, occurredAt, callAt, actor, detail, isTest, matchOnly };
}

/** Stage moves an ingest may make: forward only, from the listed stages. */
function forwardTo(current, target, from) {
  return from.includes(current) && current !== target ? target : null;
}

/** The person-level change one validated ingest makes. Pure.
 *  Returns { patch, events } for crm_apply_change (events include the ingest
 *  row itself), and stopEnrolments when active sequences must stop. */
export function ingestPlan(before, v, now = new Date().toISOString()) {
  const b = before || {};
  const patch = {};
  if (v.event === 'booked') {
    // Someone we had given up on who books a call still to come is back; an old booking that arrives late is not.
    const back = v.callAt && Date.parse(v.callAt) > Date.parse(now) ? ['lost'] : [];
    const to = forwardTo(b.stage, 'call1_booked', ['to_contact', 'contacted', 'replied', 'no_show', ...back]);
    if (to) patch.stage = to;
    patch.call_at = v.callAt;
  } else if (v.event === 'rescheduled') {
    patch.call_at = v.callAt;
  } else if (v.event === 'cancelled') {
    patch.call_at = '';
  } else if (v.event === 'sms_reply') {
    const to = forwardTo(b.stage, 'replied', ['to_contact', 'contacted']);
    if (to) patch.stage = to;
  }
  if (INGEST_EVENTS[v.event] && INGEST_EVENTS[v.event].won && b.stage !== 'won') patch.stage = 'won';
  const gate = INGEST_EVENTS[v.event] && INGEST_EVENTS[v.event].sets;
  if (gate && !b[gate]) patch[gate] = v.occurredAt || now;
  if (v.person.timezone && !b.timezone) patch.timezone = v.person.timezone;
  if (v.isTest) {
    const tags = Array.isArray(b.tags) ? b.tags : [];
    if (!tags.includes('test')) patch.tags = [...tags, 'test'];
  }
  const eff = effectivePatch(b, patch);
  const detail = Object.assign({}, v.detail, {
    event: v.event, idempotency_key: v.key,
    source: v.source ? v.source.name : null,
    occurred_at: v.occurredAt,
    call_at: v.callAt || (v.event === 'cancelled' ? (b.call_at || null) : null),
    test: v.isTest || undefined,
  });
  if (!detail.test) delete detail.test;
  if (gate) detail.field = gate;
  if (gate) detail.already_set = !!b[gate] || undefined;
  if (!detail.already_set) delete detail.already_set;
  // A gate event's own row is the timeline entry for its date; no second deal_set row.
  const extra = changeEvents(b, eff, '').filter((e) => !(gate && e.kind === 'deal_set'));
  const events = [{ kind: v.kind, channel: v.channel, detail }, ...extra];
  return { patch: eff, events, stopEnrolments: v.event === 'sms_reply' };
}

// ── Clients tab (crm-leads `clients`) ───────────────────────────────────
function nameKey(v) {
  return String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
export { nameKey };

/** Whole months from `from` to `to` (never negative); null when `from` is blank. */
export function monthsBetween(from, to) {
  const a = Date.parse(String(from || '')), z = Date.parse(String(to || ''));
  if (isNaN(a) || isNaN(z)) return null;
  return Math.max(0, Math.floor((z - a) / (30.4375 * 86400000)));
}

/** The Clients tab. Reads SyncView's own client list, the way Kasper's Clients
 *  tab does: real clients only (kind "client", so test and internal rows are
 *  left out); active ones are Current, the rest are Past.
 *  clients: public.clients rows. smmRows: roster managerRows() output.
 *  people: crm_people rows (any with client_slug, plus won people).
 *  sources: id -> name map. */
export function buildClients({ clients, smmRows, people, sources, spans, now }) {
  const nowIso = new Date(now == null ? Date.now() : now).toISOString();
  const smmByName = new Map();
  for (const r of Array.isArray(smmRows) ? smmRows : []) {
    const k = nameKey(r.client_name);
    if (k && r.social_media_manager && !smmByName.has(k)) smmByName.set(k, String(r.social_media_manager));
  }
  const bySlug = new Map();
  for (const p of Array.isArray(people) ? people : []) if (p.client_slug) bySlug.set(String(p.client_slug), p);
  const srcName = sources instanceof Map ? sources : new Map(Object.entries(sources || {}));
  const current = [], past = [];
  for (const c of Array.isArray(clients) ? clients : []) {
    if (!c || c.kind !== 'client' || !c.slug) continue;
    const person = bySlug.get(c.slug) || null;
    const isCurrent = c.active === true;
    const signedAt = person && person.contract_signed_at ? person.contract_signed_at : null;
    const from = signedAt || c.created_at || null;
    /* The day they started and left as the client timeline knows them (clientSpans). Without one: the signed or added
       day, as before. Those two stay in the answer, so the old dates are never lost. */
    const span = (spans && spans.get(c.slug)) || null;
    const started = span ? span.start : from;
    const row = {
      slug: c.slug,
      name: c.display_name || c.slug,
      status: isCurrent ? 'current' : 'past',
      signed_at: from,
      signed_kind: signedAt ? 'signed' : 'added',
      started_at: started,
      started_kind: span ? span.kind : signedAt ? 'started' : 'added',
      deal_value: person && person.deal_value != null ? Number(person.deal_value) : null,
      source: person ? (srcName.get(person.source_id) || '') : '',
      lead_type: person ? person.lead_type || '' : '',
      smm: smmByName.get(nameKey(c.display_name)) || '',
      months: monthsBetween(started, isCurrent ? nowIso : ((span && span.end) || c.updated_at || nowIso)),
      person_id: person ? person.id : null,
    };
    (isCurrent ? current : past).push(row);
  }
  const byName = (a, b) => String(a.name).localeCompare(String(b.name));
  current.sort(byName); past.sort(byName);
  const unlinked_won = (Array.isArray(people) ? people : [])
    .filter((p) => p.stage === 'won' && !p.client_slug && !(Array.isArray(p.tags) && p.tags.includes('not-a-lead')))
    .map((p) => ({ id: p.id, name: p.display_name || '', state_version: p.state_version }))
    .sort(byName);
  return { current, past, unlinked_won };
}

// ── Booking check (crm-leads `booking_check`, server key) ──────────────
// n8n Booking Recovery Dispatch asks "did this person already book?" before
// every recovery email or text. It used to ask HubSpot; Leads answers now.
// The answer keeps the shape the dispatcher's Safety Gate already reads
// (email, phone, deal_id, iclosed_status, lifecyclestage), and echoes the
// email and phone that were asked, so the gate pairs it with the right lead.
// people: every person matched by the email or the phone (both are checked,
// so a booking under either identity counts). bookedIds: those with a
// `booked` event on their timeline.
const BOOKED_STAGES = ['call1_booked', 'no_show', 'call1_done', 'call2_done', 'won'];
export function bookingVerdict({ email, phone, people, bookedIds }) {
  const list = (Array.isArray(people) ? people : []).filter(Boolean);
  if (!list.length) return { found: false };
  const has = bookedIds instanceof Set ? bookedIds : new Set(bookedIds || []);
  const booked = list.some((p) => has.has(p.id) || BOOKED_STAGES.includes(p.stage) || !!p.call_at
    || p.call_showed === true || p.call_showed === false || !!p.call_outcome);
  const customer = list.some((p) => p.stage === 'won' || !!p.client_slug);
  return {
    found: true,
    email: typeof email === 'string' ? email : '',
    phone: typeof phone === 'string' ? phone : '',
    deal_id: '',
    iclosed_status: booked ? 'booked' : '',
    lifecyclestage: customer ? 'customer' : 'lead',
    person_ids: list.map((p) => p.id),
  };
}

/* Contract Signed, Invoice Paid (Stripe) and Payment Received (Commas) ask Leads,
   as well as HubSpot, what is already true for the signer or payer before they
   decide on the onboarding email (HubSpot exit step 4). Booleans, read from the
   person the email (else the phone) points at. onboarding_sent is true if ANY
   matched person has it, so a shared phone can only hold an email back, never
   send one twice. factsTrusted false (an email was given but only the phone
   matched): contract and payment read as false, so a phone match can't send. is_ai_client: a booking on the AI intro calendar. */
/* The booking workflows (Call Booked, Normal Booking Handler) ask Leads, as well
   as HubSpot, whether a caller has been in the pipeline before (HubSpot exit
   step 4). Returning means an earlier booking, not this one: a booked event at
   least a day old (this booking's own event is logged at the same moment), a
   HubSpot deal Leads imported, a past call (showed, no-show, outcome, a later
   stage) or a contract or payment. The workflows use it only to send the full
   welcome when Leads does NOT know the caller, so a miss here can only make the
   email warmer, never shorter. */
const PAST_CALL_STAGES = ['no_show', 'call1_done', 'call2_done', 'won'];
export function returningVerdict({ people, bookedAt, now = Date.now() }) {
  const list = (Array.isArray(people) ? people : []).filter(Boolean);
  if (!list.length) return { found: false, returning: false };
  const DAY = 86400000;
  const times = (Array.isArray(bookedAt) ? bookedAt : []).map((t) => Date.parse(t)).filter((t) => Number.isFinite(t));
  const earlierBooking = times.some((t) => now - t >= DAY);
  const pastCall = list.some((p) => PAST_CALL_STAGES.includes(p.stage) || p.call_showed === true || p.call_showed === false
    || !!p.call_outcome || !!p.contract_signed_at || !!p.first_paid_at
    || !!(p.external_ids && (p.external_ids.hubspot_deal_id || p.external_ids.hubspot_deal)));
  return { found: true, returning: earlierBooking || pastCall, earlier_booking: earlierBooking, past_call: pastCall };
}

export function onboardingVerdict({ people, aiIds, factsTrusted = true }) {
  const list = (Array.isArray(people) ? people : []).filter(Boolean);
  if (!list.length) return { found: false, contract_signed: false, first_invoice_paid: false, onboarding_sent: false, is_ai_client: false };
  const main = list[0];
  const ai = aiIds instanceof Set ? aiIds : new Set(aiIds || []);
  return {
    found: true,
    person_id: main.id,
    contract_signed: factsTrusted && !!main.contract_signed_at,
    first_invoice_paid: factsTrusted && !!main.first_paid_at,
    onboarding_sent: list.some((p) => !!p.onboarding_sent_at),
    is_ai_client: ai.has(main.id),
  };
}

