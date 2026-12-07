'use strict';
/*
 * HubSpot to Leads import (HubSpot exit, step 1; docs/features/CRM_LEADS.md,
 * "Money fields and the Clients tab"). Run by a person, never by CI. Reads one
 * JSON file with the HubSpot contacts and deals (a read-only export), and
 * lines each contact up with the people already in Leads.
 *
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
 *   node scripts/crm-hubspot-import.js [--apply] hubspot-export.json
 *
 * Dry run unless --apply. Prints counts only, never a name, email or id.
 * The dry run only READS the database (service role) and works before the
 * money-fields migration is applied: if the new columns are missing it reads
 * the older ones and says so ("new_columns": false). --apply refuses to run
 * until the migration is in.
 *
 * File shape: { pipeline: { stages: [{ id, label }] }, contacts: [{ id, email,
 * phone, firstname, lastname, lifecyclestage, contract_signed,
 * first_invoice_paid, onboarding_sent, is_ai_client, ad_attribution,
 * hs_analytics_source, createdate }], deals: [{ id, contact_ids, dealstage,
 * amount, closedate, createdate }] }. Stage names come from the file's own
 * stage list (HubSpot stage ids are renamed in places), and only the stage
 * labelled "Closed Won" makes someone a client.
 *
 * Rules, per contact:
 *   - matched to a person by the HubSpot contact id already stored, else by
 *     normalised email (or an alternate email), else by normalised phone (the
 *     same rules as scripts/crm-import.js and the database);
 *   - a match gets hubspot_contact_id and hubspot_deal_id stored in
 *     external_ids, and only BLANKS filled: deal value (the deal amount),
 *     contract signed, first payment, onboarding sent (only when HubSpot holds
 *     a date; a plain yes with no date is counted, not guessed) and funnel
 *     (is_ai_client). Stage is set to won for a Closed Won deal if the person is
 *     not won already; nothing else about the stage is touched;
 *   - no match: a new person, lead type referral (ad_lead when the contact has
 *     ad source data), one "imported" timeline row; Closed Won makes them won.
 *     A contact with no email and no phone, or a test contact, is skipped;
 *   - a won person is linked to a client (client_slug) only on an exact,
 *     unique match of email (client profile email) or full name against real
 *     clients; ambiguous matches are counted and left alone.
 * Writes go through crm_apply_change (one timeline row per change, in the same
 * transaction), plus a version-checked update for external_ids.
 */
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { parseRestBody } = require('./crm-import.js');

const OLD_COLUMNS = 'id,display_name,email,phone,instagram_handle,lead_type,source_id,stage,tags,state_version,external_ids,deal_value';
const NEW_COLUMNS = OLD_COLUMNS + ',client_slug,contract_signed_at,first_paid_at,onboarding_sent_at,funnel';
const GATES = [['contract_signed', 'contract_signed_at'], ['first_invoice_paid', 'first_paid_at'], ['onboarding_sent', 'onboarding_sent_at']];
const PAID_SOURCES = ['PAID_SOCIAL', 'PAID_SEARCH'];

function args(argv) {
  const out = { files: [], apply: false };
  for (const a of argv) {
    if (a === '--apply') out.apply = true;
    else if (a.startsWith('--')) throw new Error('unknown option ' + a.split('=')[0]);
    else out.files.push(a);
  }
  return out;
}

/** A HubSpot date-ish value as an ISO timestamp; 'flag' for a plain yes; '' for nothing. */
function gateValue(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s || /^(false|no|0)$/i.test(s)) return '';
  if (/^(true|yes|1)$/i.test(s)) return 'flag';
  if (/^\d{12,13}$/.test(s)) { const d = new Date(Number(s)); return isNaN(d.getTime()) ? '' : d.toISOString(); }
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) { const d = new Date(s.length === 10 ? s + 'T00:00:00Z' : s); return isNaN(d.getTime()) ? '' : d.toISOString(); }
  return '';
}

function adData(c) {
  let utm = '';
  try { const o = JSON.parse(c.ad_attribution || '{}'); utm = String(o && o.utm_source || '').trim().toLowerCase(); } catch (e) { utm = ''; }
  return { utm, paid: PAID_SOURCES.includes(String(c.hs_analytics_source || '').toUpperCase()) };
}
// Owner test addresses: a regex in CRM_TEST_EMAIL_RE (kept out of this public file).
const TEST_EMAIL_RE = process.env.CRM_TEST_EMAIL_RE ? new RegExp(process.env.CRM_TEST_EMAIL_RE, 'i') : null;
function isTest(c, ad) {
  return ad.utm === 'test' || (TEST_EMAIL_RE ? TEST_EMAIL_RE.test(String(c.email || '')) : false) || /^test\b/i.test(String(c.firstname || ''));
}
function fullName(c) { return [c.firstname, c.lastname].map((x) => String(x || '').trim()).filter(Boolean).join(' ').slice(0, 200); }

/** Plans the import. Pure: no I/O. Returns counts and the actions to write. */
function planHubspotImport(core, { existing, clients, profiles, data, hasNew }) {
  const stages = new Map(((data.pipeline && data.pipeline.stages) || []).map((s) => [String(s.id), String(s.label || '').trim().toLowerCase()]));
  const wonStage = (d) => stages.get(String(d.dealstage)) === 'closed won';
  const order = (d) => { const i = ((data.pipeline && data.pipeline.stages) || []).findIndex((s) => String(s.id) === String(d.dealstage)); return i; };
  const dealsByContact = new Map();
  for (const d of data.deals || []) for (const cid of d.contact_ids || []) {
    const l = dealsByContact.get(String(cid)) || []; l.push(d); dealsByContact.set(String(cid), l);
  }
  const people = existing.map((p) => Object.assign({}, p));
  const byHs = new Map(), byKey = new Map(), byAlt = new Map();
  const index = (p) => {
    const hs = p.external_ids && p.external_ids.hubspot_contact_id; if (hs) byHs.set(String(hs), p);
    for (const k of core.dedupeKeys(p)) if (!byKey.has(k)) byKey.set(k, p);
    for (const e of core.altEmails(p.external_ids)) if (!byAlt.has(e)) byAlt.set(e, p);
  };
  people.forEach(index);
  const counts = {
    contacts: 0, deals: (data.deals || []).length, deals_without_contact: (data.deals || []).filter((d) => !(d.contact_ids || []).length).length,
    matched_by_stored_id: 0, matched_by_email: 0, matched_by_phone: 0, would_create: 0, would_create_referral: 0, would_create_ad_lead: 0,
    skipped_no_contact: 0, skipped_test: 0, duplicate_in_file: 0, already_up_to_date: 0,
    external_ids_to_store: 0, stage_won_to_set: 0, deal_value_to_fill: 0, funnel_to_set: 0,
    contract_signed_to_fill: 0, first_paid_to_fill: 0, onboarding_sent_to_fill: 0, gates_yes_without_date: 0,
    client_links_exact: 0, client_links_ambiguous: 0, client_links_none: 0, client_links_not_won: 0, client_links_already: 0,
    new_columns: !!hasNew,
  };
  const actions = [];
  const touched = new Map();   // person key -> action
  const gateField = { contract_signed: 'contract_signed_to_fill', first_invoice_paid: 'first_paid_to_fill', onboarding_sent: 'onboarding_sent_to_fill' };

  for (const c of data.contacts || []) {
    counts.contacts++;
    const ad = adData(c);
    if (isTest(c, ad)) { counts.skipped_test++; continue; }
    const person = { email: c.email || null, phone: c.phone || null };
    const keys = core.dedupeKeys(person);
    if (!keys.length) { counts.skipped_no_contact++; continue; }
    let hit = byHs.get(String(c.id)), via = hit ? 'stored_id' : '';
    if (!hit) { const e = core.normalizeEmail(c.email); hit = e && (byKey.get('e:' + e) || byAlt.get(e)); if (hit) via = 'email'; }
    if (!hit) { const ph = core.normalizePhone(c.phone); hit = ph && byKey.get('p:' + ph); if (hit) via = 'phone'; }
    const deals = (dealsByContact.get(String(c.id)) || []).slice().sort((a, b) => order(b) - order(a));
    const best = deals.find(wonStage) || deals[0] || null;
    const won = deals.some(wonStage);
    let act;
    if (!hit) {
      act = { kind: 'create', person: { display_name: fullName(c), email: c.email || null, phone: c.phone || null, lead_type: ad.utm || ad.paid ? 'ad_lead' : 'referral', tags: [] }, patch: {}, external: {} };
      counts.would_create++; counts[ad.utm || ad.paid ? 'would_create_ad_lead' : 'would_create_referral']++;
      const p = Object.assign({ _new: true, id: null, stage: 'to_contact', external_ids: {} }, act.person);
      act.row = p; index(p);
    } else if (hit._new) {
      counts.duplicate_in_file++;
      act = touched.get(hit) || null;
      if (!act) continue;
    } else {
      counts['matched_by_' + via]++;
      act = touched.get(hit) || { kind: 'update', row: hit, person: null, patch: {}, external: {} };
    }
    touched.set(act.row, act);
    const row = act.row;
    const ext = Object.assign({}, row.external_ids || {});
    if (!ext.hubspot_contact_id) act.external.hubspot_contact_id = String(c.id); else if (String(ext.hubspot_contact_id) !== String(c.id)) counts.hubspot_id_mismatch = (counts.hubspot_id_mismatch || 0) + 1;
    if (best && !ext.hubspot_deal_id) act.external.hubspot_deal_id = String(best.id); else if (best && String(ext.hubspot_deal_id) !== String(best.id)) counts.hubspot_id_mismatch = (counts.hubspot_id_mismatch || 0) + 1;
    const cur = (k) => (k in act.patch ? act.patch[k] : row[k]);
    if (won && cur('stage') !== 'won') { act.patch.stage = 'won'; counts.stage_won_to_set++; }
    const amount = best && best.amount != null && best.amount !== '' && isFinite(Number(best.amount)) && Number(best.amount) >= 0 ? Number(best.amount) : null;
    if (amount != null && cur('deal_value') == null) { act.patch.deal_value = amount; counts.deal_value_to_fill++; }
    for (const [hsKey, col] of GATES) {
      const v = gateValue(c[hsKey]);
      if (v === 'flag') { counts.gates_yes_without_date++; continue; }
      if (v && !cur(col) && (hasNew || act.kind === 'create')) { act.patch[col] = v; counts[gateField[hsKey]]++; }
    }
    const ai = String(c.is_ai_client == null ? '' : c.is_ai_client).trim().toLowerCase();
    if ((ai === 'true' || ai === 'false') && !cur('funnel') && (hasNew || act.kind === 'create')) { act.patch.funnel = ai === 'true' ? 'ai' : 'normal'; counts.funnel_to_set++; }
    act.contact = c;
  }

  // Client links: exact, unique matches only, for people who end up won.
  const real = (clients || []).filter((c) => c && c.kind === 'client' && c.slug);
  const byName = new Map(), byEmail = new Map();
  for (const c of real) { const k = core.nameKey(c.display_name); if (k) (byName.get(k) || byName.set(k, new Set()).get(k)).add(c.slug); }
  for (const p of profiles || []) {
    const e = core.normalizeEmail(p.email); if (!e || !real.some((c) => c.slug === p.slug)) continue;
    (byEmail.get(e) || byEmail.set(e, new Set()).get(e)).add(p.slug);
  }
  const claims = new Map();
  const wanted = [];
  for (const act of touched.values()) {
    const row = act.row, stage = 'stage' in act.patch ? act.patch.stage : row.stage;
    if (act.kind === 'update' && row.client_slug) { counts.client_links_already++; continue; }
    if (stage !== 'won') { counts.client_links_not_won++; continue; }
    const cand = new Set();
    const e = core.normalizeEmail(row.email); if (e && byEmail.has(e)) byEmail.get(e).forEach((s) => cand.add(s));
    const n = core.nameKey(row.display_name); if (n && byName.has(n)) byName.get(n).forEach((s) => cand.add(s));
    if (!cand.size) { counts.client_links_none++; continue; }
    if (cand.size > 1) { counts.client_links_ambiguous++; continue; }
    const slug = [...cand][0];
    wanted.push([act, slug]);
    claims.set(slug, (claims.get(slug) || 0) + 1);
  }
  const taken = new Set((existing || []).map((p) => p.client_slug).filter(Boolean));
  for (const [act, slug] of wanted) {
    if (claims.get(slug) > 1 || taken.has(slug)) { counts.client_links_ambiguous++; continue; }
    act.patch.client_slug = slug; counts.client_links_exact++;
  }

  for (const act of touched.values()) {
    const changes = Object.keys(act.patch).length + Object.keys(act.external).length;
    if (act.kind === 'update' && !changes) { counts.already_up_to_date++; continue; }
    if (act.external.hubspot_contact_id || act.external.hubspot_deal_id) counts.external_ids_to_store++;
    actions.push(act);
  }
  return { counts, actions };
}

async function rest(url, key, method, pathAndQuery, body, prefer) {
  const res = await fetch(url + '/rest/v1/' + pathAndQuery, {
    method,
    headers: Object.assign({ apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, prefer ? { Prefer: prefer } : {}),
    body: body == null ? undefined : JSON.stringify(body),
  });
  if (!res.ok) { const e = new Error(method + ' ' + pathAndQuery.split('?')[0] + ' HTTP ' + res.status); e.status = res.status; throw e; }
  return parseRestBody(await res.text());
}
async function readAll(url, key, table, columns, extra) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const page = await rest(url, key, 'GET', table + '?select=' + columns + (extra || '') + '&order=' + (table === 'clients' ? 'slug' : table === 'client_profiles' ? 'slug' : 'id') + '&offset=' + from + '&limit=1000');
    out.push(...page);
    if (page.length < 1000) break;
  }
  return out;
}

async function main() {
  const opt = args(process.argv.slice(2));
  if (opt.files.length !== 1) { console.error('usage: node scripts/crm-hubspot-import.js [--apply] hubspot-export.json'); process.exit(2); }
  const core = await import(pathToFileURL(path.join(__dirname, '..', 'supabase/functions/_shared/crm-leads-core.mjs')).href);
  const url = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '');
  if (!url || !key) throw new Error('set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
  const data = JSON.parse(fs.readFileSync(opt.files[0], 'utf8'));

  let existing, hasNew = true;
  try { existing = await readAll(url, key, 'crm_people', NEW_COLUMNS); } catch (e) {
    if (e.status !== 400) throw e;
    hasNew = false;
    existing = await readAll(url, key, 'crm_people', OLD_COLUMNS);
  }
  const clients = await readAll(url, key, 'clients', 'slug,display_name,kind');
  let profiles = [];
  try { profiles = await readAll(url, key, 'client_profiles', 'slug,email'); } catch (e) { profiles = []; }
  const plan = planHubspotImport(core, { existing, clients, profiles, data, hasNew });
  console.log(JSON.stringify(Object.assign({ mode: opt.apply ? 'apply' : 'dry-run', existing_people: existing.length }, plan.counts)));
  if (!opt.apply) { console.log('dry run: nothing written. Add --apply to write.' + (hasNew ? '' : ' (The money-fields migration is not applied yet, so --apply will refuse.)')); return; }
  if (!hasNew) throw new Error('apply needs the money-fields migration (20261207010000) applied first');

  let source = (await rest(url, key, 'GET', 'crm_sources?select=id&name=eq.' + encodeURIComponent('HubSpot import')))[0];
  if (!source) source = (await rest(url, key, 'POST', 'crm_sources', { name: 'HubSpot import', kind: 'other' }, 'return=representation'))[0];
  let created = 0, updated = 0, conflicts = 0;
  for (const act of plan.actions) {
    let id, version, before;
    if (act.kind === 'create') {
      const made = await rest(url, key, 'POST', 'crm_people?select=' + NEW_COLUMNS, Object.assign({}, act.person, { source_id: source.id, external_ids: act.external }), 'return=representation');
      before = made[0]; id = before.id; version = before.state_version; created++;
    } else {
      before = act.row; id = before.id; version = before.state_version;
      if (Object.keys(act.external).length) {
        const done = await rest(url, key, 'PATCH', 'crm_people?select=state_version&id=eq.' + id + '&state_version=eq.' + version,
          { external_ids: Object.assign({}, before.external_ids || {}, act.external), state_version: version + 1, updated_at: new Date().toISOString() }, 'return=representation');
        if (!done.length) { conflicts++; continue; }
        version = done[0].state_version;
      }
    }
    const patch = core.effectivePatch(before, act.patch);
    const events = [{ kind: 'imported', channel: 'system', detail: { event: 'hubspot_import', created: act.kind === 'create', filled: Object.keys(patch).concat(Object.keys(act.external)) } }, ...core.changeEvents(before, patch, '')];
    const res = await rest(url, key, 'POST', 'rpc/crm_apply_change', { p_id: id, p_expected_version: version, p_patch: patch, p_actor: 'hubspot import', p_events: events });
    if (!Array.isArray(res) || !res.length) { conflicts++; continue; }
    if (act.kind !== 'create') updated++;
  }
  console.log(JSON.stringify({ written_created: created, written_updated: updated, skipped_changed_meanwhile: conflicts }));
  if (conflicts) console.log('Some people changed while this ran: run it again; it only fills blanks, so a second run is safe.');
}

module.exports = { planHubspotImport, gateValue, adData };
if (require.main === module) main().catch((e) => { console.error('crm-hubspot-import: ' + (e && e.message || e)); process.exit(1); });
