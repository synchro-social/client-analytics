'use strict';
// Leads CRM money fields, ingest of the three money events and the Clients tab
// split (docs/features/CRM_LEADS.md, "Money fields and the Clients tab").
// Pure rules plus source wiring of the migration, function and page. Offline.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let passed = 0;
function ok(cond, msg) { assert.ok(cond, msg); passed++; }

(async () => {
  const c = await import(pathToFileURL(path.join(ROOT, 'supabase/functions/_shared/crm-leads-core.mjs')).href);
  const rn = await import(pathToFileURL(path.join(ROOT, 'supabase/functions/_shared/roster-native.mjs')).href);

  // ── validation ──
  let v = c.validatePatch({ contract_signed_at: '2026-11-03', first_paid_at: '2026-11-04T10:00:00Z', onboarding_sent_at: '', funnel: 'ai', deal_value: 3000.456, client_slug: 'example-co' });
  ok(v.ok && v.patch.contract_signed_at === '2026-11-03T00:00:00.000Z', 'a plain date becomes midnight UTC');
  ok(v.patch.first_paid_at === '2026-11-04T10:00:00.000Z' && v.patch.onboarding_sent_at === '', 'a date-time is kept, empty clears');
  ok(v.patch.funnel === 'ai' && v.patch.deal_value === 3000.46 && v.patch.client_slug === 'example-co', 'funnel, value (2 decimals) and client link pass');
  ok(c.validatePatch({ funnel: '' }).patch.funnel === '' && c.validatePatch({ funnel: null }).patch.funnel === '', 'funnel can be cleared');
  ok(c.validatePatch({ deal_value: null }).patch.deal_value === null && c.validatePatch({ deal_value: '' }).patch.deal_value === null, 'deal value can be cleared');
  ok(c.validatePatch({ client_slug: '' }).patch.client_slug === '', 'the client link can be removed');
  for (const [k, bad, err] of [
    ['contract_signed_at', '2026-13-45', 'bad_contract_signed_at'], ['contract_signed_at', 'yesterday', 'bad_contract_signed_at'], ['contract_signed_at', 5, 'bad_contract_signed_at'],
    ['first_paid_at', '03/11/2026', 'bad_first_paid_at'], ['onboarding_sent_at', '2026-02-30', 'bad_onboarding_sent_at'],
    ['funnel', 'mixed', 'bad_funnel'], ['deal_value', -1, 'bad_deal_value'], ['deal_value', '300', 'bad_deal_value'], ['deal_value', 1e9, 'bad_deal_value'],
    ['client_slug', 'Has Space', 'bad_client_slug'], ['client_slug', 7, 'bad_client_slug'],
  ]) {
    const r = c.validatePatch({ [k]: bad });
    ok(!r.ok && r.error === err, k + ' ' + JSON.stringify(bad) + ' is refused as ' + err);
  }

  // ── timeline and effective patch ──
  const before = { contract_signed_at: '2026-11-03T00:00:00.000Z', funnel: null, deal_value: '2500.00', client_slug: null, first_paid_at: null };
  let patch = c.effectivePatch(before, c.validatePatch({ contract_signed_at: '2026-11-03T00:00:00Z', deal_value: 2500, funnel: 'normal', client_slug: 'example-co' }).patch);
  ok(!('contract_signed_at' in patch) && !('deal_value' in patch) && patch.funnel === 'normal' && patch.client_slug === 'example-co', 'unchanged money fields drop out of the patch');
  let ev = c.changeEvents(before, patch, '');
  ok(ev.length === 1 && ev[0].kind === 'deal_set' && ev[0].detail.changes.funnel.to === 'normal' && ev[0].detail.changes.client_slug.to === 'example-co', 'one deal_set row names only what moved');
  ok(c.changeEvents(before, c.effectivePatch(before, { deal_value: 2500, contract_signed_at: '2026-11-03T00:00:00.000Z' }), '').length === 0, 'a save that changes nothing writes nothing');
  ev = c.changeEvents(before, { first_paid_at: '2026-11-05T00:00:00.000Z', deal_value: null }, '');
  ok(ev[0].detail.changes.first_paid_at.from === null && ev[0].detail.changes.deal_value.from === 2500 && ev[0].detail.changes.deal_value.to === null, 'from and to are recorded, clearing a value too');

  const DEAL_DATES_TOUCHED = (patch) => ['contract_signed_at', 'first_paid_at', 'onboarding_sent_at'].some((f) => f in patch);
  // ── ingest of the three money events ──
  const base = { idempotency_key: 'k', person: { email: 'a@example.invalid' }, occurred_at: '2026-11-10T12:00:00Z' };
  const cases = [['contract_signed', 'contract_signed_at'], ['invoice_paid', 'first_paid_at'], ['onboarding_sent', 'onboarding_sent_at']];
  for (const [event, field] of cases) {
    const iv = c.validateIngest(Object.assign({ event }, base));
    ok(iv.ok && iv.kind === 'deal_set', event + ' is accepted');
    let plan = c.ingestPlan({ stage: 'call2_done', tags: [], [field]: null }, iv, '2026-12-01T00:00:00.000Z');
    ok(plan.patch[field] === '2026-11-10T12:00:00.000Z', event + ' sets ' + field + ' from occurred_at');
    ok(plan.events.length === 1 && plan.events[0].kind === 'deal_set' && plan.events[0].detail.field === field && plan.events[0].detail.idempotency_key === 'k', event + ' writes exactly one timeline row with the key');
    ok(!plan.stopEnrolments && !('stage' in plan.patch), event + ' moves no stage');
    plan = c.ingestPlan({ stage: 'call2_done', tags: [], [field]: '2026-10-01T00:00:00.000Z' }, iv);
    ok(!(field in plan.patch) && plan.events.length === 1 && plan.events[0].detail.already_set === true, event + ' never overwrites a date already set');
    const noTime = c.validateIngest({ event, idempotency_key: 'k2', person: { email: 'a@example.invalid' } });
    ok(c.ingestPlan({ tags: [] }, noTime, '2026-12-01T00:00:00.000Z').patch[field] === '2026-12-01T00:00:00.000Z', event + ' without a time uses now');
  }
  ok(!c.validateIngest({ event: 'contract_signed', idempotency_key: 'k', person: {} }).ok, 'a money event still needs a contact');

  // ── ingest of the onboarding form (the client is won) ──
  const fv = c.validateIngest(Object.assign({ event: 'onboarding_form' }, base));
  ok(fv.ok && fv.kind === 'deal_set', 'onboarding_form is accepted');
  for (const st of ['call2_done', 'lost', 'to_contact']) {
    const fp = c.ingestPlan({ stage: st, tags: [] }, fv);
    ok(fp.patch.stage === 'won' && fp.events[0].kind === 'deal_set' && fp.events[0].detail.event === 'onboarding_form' && fp.events.some((e) => e.kind === 'stage_changed' && e.detail.from === st && e.detail.to === 'won'), 'onboarding_form moves ' + st + ' to Won, with the stage change on the timeline');
  }
  const fw = c.ingestPlan({ stage: 'won', tags: [] }, fv);
  ok(!('stage' in fw.patch) && fw.events.length === 1, 'onboarding_form on a Won lead changes nothing but its own timeline row');
  ok(!DEAL_DATES_TOUCHED(c.ingestPlan({ stage: 'call2_done', tags: [] }, fv).patch), 'onboarding_form sets no money date');

  // ── booking check (Booking Recovery Dispatch's "did they book?") ──
  const bv = (people, booked) => c.bookingVerdict({ email: 'Asked@Example.invalid', phone: '+15550001111', people, bookedIds: booked || [] });
  ok(bv([]).found === false && bv(null).found === false, 'booking check: nobody matched means not found (safe to chase)');
  let r = bv([{ id: 'a', stage: 'contacted' }]);
  ok(r.found && r.iclosed_status === '' && r.lifecyclestage === 'lead' && r.deal_id === '', 'booking check: a lead who never booked is not booked');
  ok(r.email === 'Asked@Example.invalid' && r.phone === '+15550001111', 'booking check: echoes the asked email and phone so the gate pairs it with the right lead');
  for (const st of ['call1_booked', 'no_show', 'call1_done', 'call2_done', 'won']) ok(bv([{ id: 'a', stage: st }]).iclosed_status === 'booked', 'booking check: stage ' + st + ' counts as booked');
  ok(bv([{ id: 'a', stage: 'lost' }], ['a']).iclosed_status === 'booked', 'booking check: a booked event counts even after the lead was lost');
  ok(bv([{ id: 'a', stage: 'nurture', call_at: '2026-12-01T10:00:00Z' }]).iclosed_status === 'booked', 'booking check: a call time counts as booked');
  ok(bv([{ id: 'a', stage: 'lost', call_showed: false }]).iclosed_status === 'booked' && bv([{ id: 'a', stage: 'nurture', call_outcome: 'not a fit' }]).iclosed_status === 'booked', 'booking check: a recorded call result (showed or not, or an outcome) counts as booked');
  ok(bv([{ id: 'a', stage: 'contacted' }, { id: 'b', stage: 'call1_booked' }]).iclosed_status === 'booked', 'booking check: a booking under the phone identity counts when the email identity has none');
  ok(bv([{ id: 'a', stage: 'won' }]).lifecyclestage === 'customer' && bv([{ id: 'a', stage: 'replied', client_slug: 'x' }]).lifecyclestage === 'customer', 'booking check: a won lead or a linked client is a customer');
  const bcSrc = read('supabase/functions/crm-leads/index.ts').split('async function bookingCheck')[1].split('\nasync function ')[0];
  ok(/\.like\("phone_norm", "%" \+ phoneNorm\.slice\(-9\)\)/.test(bcSrc), 'booking check: a phone also matches on its last 9 digits, like the dispatcher pairs it');
  ok(/alt_emails: \[emailNorm\]/.test(bcSrc) && !/alt_emails[^\n]*limit\(1\)/.test(bcSrc), 'booking check: every person who used the email before is checked, not just the first');
  ok(/\.eq\("kind", "booked"\)\)/.test(bcSrc), 'booking check: booked events are read without a row cap that could hide one');

  // ── onboarding check (contract and payment workflows: what is already true?) ──
  const ov = (people, ai) => c.onboardingVerdict({ people, aiIds: ai });
  ok(ov([]).found === false && ov([]).onboarding_sent === false && ov(null).contract_signed === false, 'onboarding check: nobody matched means nothing is known (HubSpot decides alone)');
  let o = ov([{ id: 'a', contract_signed_at: '2026-12-01T00:00:00Z' }]);
  ok(o.found && o.contract_signed && !o.first_invoice_paid && !o.onboarding_sent && !o.is_ai_client, 'onboarding check: a signed contract alone is signed, not paid, not sent');
  o = ov([{ id: 'a', first_paid_at: '2026-12-01T00:00:00Z' }, { id: 'b', contract_signed_at: '2026-12-01T00:00:00Z' }]);
  ok(o.first_invoice_paid && !o.contract_signed && o.person_id === 'a', 'onboarding check: contract and payment come from the first (email) person only, never a phone match');
  ok(ov([{ id: 'a' }, { id: 'b', onboarding_sent_at: '2026-12-01T00:00:00Z' }]).onboarding_sent === true, 'onboarding check: onboarding sent to ANY matched person holds the email back');
  ok(ov([{ id: 'a' }], ['a']).is_ai_client === true && ov([{ id: 'a' }], ['b']).is_ai_client === false, 'onboarding check: an AI intro booking marks the person an AI client');
  o = c.onboardingVerdict({ people: [{ id: 'p', contract_signed_at: 'x', first_paid_at: 'x' }], aiIds: [], factsTrusted: false });
  ok(o.found && !o.contract_signed && !o.first_invoice_paid, 'onboarding check: when the email found nobody, a phone match cannot say signed or paid');
  ok(/factsTrusted = !emailNorm \|\| !!found\.owners\.email_norm/.test(read('supabase/functions/crm-leads/index.ts')), 'onboarding check: contract and payment are trusted only from the email person (or when no email was given)');
  const ocSrc = read('supabase/functions/crm-leads/index.ts').split('async function onboardingCheck')[1].split('\nasync function ')[0];
  ok(/found\.owners\.email_norm \|\| found\.owners\.phone_norm/.test(ocSrc), 'onboarding check: the email decides who it is, the phone only when the email finds nobody');

  // ── returning check (booking workflows: has this caller been here before?) ──
  const RN = Date.parse('2026-12-17T12:00:00Z');
  const rv = (people, bookedAt) => c.returningVerdict({ people, bookedAt, now: RN });
  ok(rv([]).found === false && rv([]).returning === false && rv(null).returning === false, 'returning check: nobody matched is not returning (full welcome)');
  ok(rv([{ id: 'a', stage: 'call1_booked' }], ['2026-12-17T11:59:00Z']).returning === false, 'returning check: this booking alone (logged a moment ago) is not returning');
  ok(rv([{ id: 'a', stage: 'call1_booked' }], ['2026-12-17T11:59:00Z', '2026-12-10T00:00:00Z']).earlier_booking === true, 'returning check: a booking a day or more old makes the caller returning');
  ok(rv([{ id: 'a', stage: 'no_show' }], []).returning && rv([{ id: 'a', call_showed: false }], []).returning && rv([{ id: 'a', call_outcome: 'x' }], []).returning, 'returning check: a past call (no-show, showed flag, outcome) is returning');
  ok(rv([{ id: 'a', external_ids: { hubspot_deal_id: '1' } }], []).returning && rv([{ id: 'a', first_paid_at: 'x' }], []).returning, 'returning check: an imported HubSpot deal or a payment is returning');
  ok(rv([{ id: 'a', stage: 'to_contact', external_ids: { alt_emails: ['x@y.z'] } }], ['bad date']).returning === false, 'returning check: a plain lead with no earlier call is not returning');
  const rcSrc = read('supabase/functions/crm-leads/index.ts').split('async function returningCheck')[1].split('\nasync function ')[0];
  ok(/\.eq\("kind", "booked"\)/.test(rcSrc) && /external_ids/.test(rcSrc), 'returning check: reads booked events and the HubSpot ids');
  ok(/if \(!ids\.size && phoneNorm/.test(rcSrc), 'returning check: the phone counts only when the email finds nobody');

  // ── the Clients split ──
  const NOW = Date.parse('2026-12-07T00:00:00Z');
  const clients = [
    { slug: 'client-a', display_name: 'Alpha Studio', active: true, kind: 'client', created_at: '2026-06-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
    { slug: 'client-b', display_name: 'Beta Works', active: true, kind: 'client', created_at: '2026-10-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
    { slug: 'client-c', display_name: 'Gamma Group', active: false, kind: 'client', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-07-05T00:00:00Z' },
    { slug: 'test-x', display_name: 'Test Client', active: true, kind: 'test', created_at: '2026-01-01T00:00:00Z' },
    { slug: 'internal-x', display_name: 'Internal', active: true, kind: 'internal', created_at: '2026-01-01T00:00:00Z' },
  ];
  const people = [
    { id: 'p1', client_slug: 'client-a', contract_signed_at: '2026-08-07T00:00:00Z', deal_value: '4000.00', source_id: 's1', lead_type: 'ad_lead', stage: 'won', tags: [] },
    { id: 'p2', client_slug: 'client-c', contract_signed_at: null, deal_value: null, source_id: null, lead_type: 'referral', stage: 'won', tags: [] },
    { id: 'p3', client_slug: null, display_name: 'Won Person', stage: 'won', tags: [] },
    { id: 'p4', client_slug: null, display_name: 'Not A Lead', stage: 'won', tags: ['not-a-lead'] },
    { id: 'p5', client_slug: null, display_name: 'Still Talking', stage: 'call1_done', tags: [] },
  ];
  const smm = rn.managerRows([{ name: 'Manager One', active: true, source_clients: ['alpha  studio', 'Gamma Group'] }, { name: 'Gone', active: false, source_clients: ['Beta Works'] }]);
  const view = c.buildClients({ clients, smmRows: smm, people, sources: new Map([['s1', 'doctors-batch']]), now: NOW });
  ok(view.current.length === 2 && view.past.length === 1, 'active clients are Current, the rest Past; test and internal rows are left out');
  const a = view.current.find((r) => r.slug === 'client-a');
  ok(a.signed_kind === 'signed' && a.signed_at === '2026-08-07T00:00:00Z' && a.deal_value === 4000 && a.source === 'doctors-batch' && a.lead_type === 'ad_lead' && a.smm === 'Manager One' && a.months === 4 && a.person_id === 'p1', 'a linked client carries signed date, value, source, SMM, months and the lead');
  const b = view.current.find((r) => r.slug === 'client-b');
  ok(b.signed_kind === 'added' && b.signed_at === '2026-10-01T00:00:00Z' && b.smm === '' && b.person_id === null && b.deal_value === null && b.months === 2, 'an unlinked client shows the added date, no SMM from an inactive manager, no lead');
  const g = view.past[0];
  ok(g.slug === 'client-c' && g.status === 'past' && g.signed_kind === 'added' && g.months === 6 && g.lead_type === 'referral' && g.smm === 'Manager One', 'a past client counts months to when it was last updated');
  ok(view.unlinked_won.length === 1 && view.unlinked_won[0].id === 'p3' && view.unlinked_won[0].name === 'Won Person', 'only real won leads with no client link are offered for linking');
  ok(a.started_at === a.signed_at && a.started_kind === 'started' && b.started_kind === 'added' && g.started_at === '2026-01-01T00:00:00Z', 'without the timeline\u2019s days the start is the signed or added day, as before');
  const spanned = c.buildClients({ clients, smmRows: smm, people, sources: {}, now: NOW, spans: new Map([['client-a', { start: '2025-12-01', kind: 'around', end: null }], ['client-c', { start: '2025-01-10', kind: 'started', end: '2025-04-20' }]]) });
  const sa = spanned.current.find((r) => r.slug === 'client-a'), sc = spanned.past[0], sb = spanned.current.find((r) => r.slug === 'client-b');
  ok(sa.started_at === '2025-12-01' && sa.started_kind === 'around' && sa.months === 12 && sa.signed_at === '2026-08-07T00:00:00Z' && sa.signed_kind === 'signed', 'the start and the months are the timeline\u2019s, and the signed day is still in the answer');
  ok(sc.months === 3 && sc.started_at === '2025-01-10', 'a past client\u2019s months run to the day they left, not to the last edit of their row');
  ok(sb.started_at === '2026-10-01T00:00:00Z' && sb.started_kind === 'added', 'a client the timeline does not know keeps the day they were added');
  ok(c.buildClients({ clients: [], smmRows: [], people: [], sources: {}, now: NOW }).current.length === 0, 'empty inputs give empty lists');
  ok(c.monthsBetween(null, '2026-12-01') === null && c.monthsBetween('2026-12-05', '2026-12-01') === 0, 'months never go negative or invent a value');

  // ── wiring ──
  const mig = read('supabase/migrations/20261207010000_crm_money_and_clients.sql');
  ok(/^-- ef-auto-deploy-applied-when: /.test(mig), 'the migration starts with the applied-when probe');
  ok(/create or replace function public.crm_merge_people[\s\S]*client_slug = null where id = p_drop[\s\S]*client_slug = coalesce\(client_slug, d.client_slug\)[\s\S]*contract_signed_at = coalesce[\s\S]*funnel = coalesce/.test(mig), 'merging keeps the dropped person\'s client link and money dates');
  ok(/revoke all on function public.crm_merge_people\(uuid, uuid, text\) from public, anon, authenticated, service_role/.test(mig), 'the merge function revoke names all four roles');
  ok(/revoke all on function public\.crm_apply_change\(uuid, integer, jsonb, text, jsonb\) from public, anon, authenticated, service_role;/.test(mig) && /grant execute on function public\.crm_apply_change\(uuid, integer, jsonb, text, jsonb\) to service_role;/.test(mig), 'crm_apply_change keeps its grants, naming all four roles');
  for (const col of ['client_slug', 'contract_signed_at', 'first_paid_at', 'onboarding_sent_at', 'funnel', 'deal_value']) {
    ok(new RegExp("p_patch \\? '" + col + "'").test(mig), 'crm_apply_change takes ' + col);
  }
  ok(/create unique index if not exists crm_people_client_slug_uq on public\.crm_people \(client_slug\) where client_slug is not null/.test(mig), 'one person per client');
  ok(/'deal_set'/.test(mig) && /^-- Rollback:/m.test(mig), 'the new kind is allowed and rollback lines are at the top');
  const fn = read('supabase/functions/crm-leads/index.ts');
  ok(/action === "clients"\) return await clientsView/.test(fn) && /eq\("kind", "client"\)/.test(fn), 'clients is a staff action that lists real clients only');
  ok(!/SERVER_ACTIONS = \[[^\]]*clients/.test(fn), 'clients is not a server-key action');
  ok(/bad_client_slug/.test(fn) && /client_already_linked/.test(fn), 'a link to a missing or already linked client is refused');
  console.log('crm-clients: ' + passed + ' checks passed');
})().catch((e) => { console.error('FAIL ' + e.message); process.exit(1); });
