'use strict';
// scripts/crm-hubspot-import.js: the pure planner and the source wiring. Offline,
// made-up people only (example.invalid).
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
let passed = 0;
function ok(cond, msg) { assert.ok(cond, msg); passed++; }

(async () => {
  const core = await import(pathToFileURL(path.join(ROOT, 'supabase/functions/_shared/crm-leads-core.mjs')).href);
  const { planHubspotImport, gateValue } = require('../scripts/crm-hubspot-import.js');

  ok(gateValue('true') === 'flag' && gateValue('') === '' && gateValue('false') === '', 'a plain yes is a flag, blank and no are nothing');
  ok(gateValue('2026-11-03') === '2026-11-03T00:00:00.000Z' && gateValue('1788000000000').startsWith('2026'), 'dates and epoch milliseconds become ISO timestamps');

  const data = {
    pipeline: { stages: [{ id: 'a', label: 'Call Scheduled' }, { id: 'cw', label: 'Contract Signed' }, { id: 'won', label: 'Closed Won' }] },
    contacts: [
      { id: 'h1', email: 'One@Example.invalid', phone: '', firstname: 'Pat', lastname: 'One', contract_signed: '2026-10-01', first_invoice_paid: 'true', is_ai_client: 'true' },
      { id: 'h2', email: '', phone: '+1 (555) 010-0002', firstname: 'Sam', lastname: 'Two' },
      { id: 'h3', email: 'three@example.invalid', phone: '', firstname: 'Kim', lastname: 'Three', ad_attribution: '{"utm_source":"facebook"}', hs_analytics_source: 'PAID_SOCIAL' },
      { id: 'h4', email: 'four@example.invalid', firstname: 'Lee', lastname: 'Four' },
      { id: 'h5', email: 'x@example.invalid', firstname: 'Test', lastname: 'Nope' },
      { id: 'h6', email: '', phone: '', firstname: 'No', lastname: 'Contact' },
      { id: 'h7', email: 'seven@example.invalid', firstname: 'Dana', lastname: 'Seven' },
      { id: 'h8', email: 'eight@example.invalid', firstname: 'Dana', lastname: 'Seven' },
    ],
    deals: [
      { id: 'd1', contact_ids: ['h1'], dealstage: 'won', amount: '3000' },
      { id: 'd1b', contact_ids: ['h1'], dealstage: 'a', amount: '1' },
      { id: 'd3', contact_ids: ['h3'], dealstage: 'won', amount: '2500' },
      { id: 'd4', contact_ids: ['h4'], dealstage: 'cw', amount: '999' },
      { id: 'd7', contact_ids: ['h7', 'h8'], dealstage: 'won' },
      { id: 'dx', contact_ids: [], dealstage: 'a' },
    ],
  };
  const person = (id, name, email, phone, stage, extra) => Object.assign({ id, display_name: name, email, phone, instagram_handle: null, lead_type: 'ad_lead', stage, tags: [], state_version: 1, external_ids: {}, deal_value: null }, extra || {});
  const existing = [
    person('p1', 'Pat One', 'one@example.invalid', null, 'call2_done'),
    person('p2', 'Sam Two', null, '15550100002', 'won', { deal_value: '1200.00' }),
    person('p4', 'Lee Four', 'four@example.invalid', null, 'won', { client_slug: 'taken-client' }),
  ];
  const clients = [{ slug: 'pat-co', display_name: 'Pat One', kind: 'client' }, { slug: 'kim-co', display_name: 'Kim Three', kind: 'client' }, { slug: 'dup-a', display_name: 'Dana Seven', kind: 'client' }, { slug: 'dup-b', display_name: 'Dana Seven', kind: 'client' }, { slug: 'test-x', display_name: 'Sam Two', kind: 'test' }];
  const plan = planHubspotImport(core, { existing, clients, profiles: [{ slug: 'pat-co', email: 'ONE@example.invalid' }], data, hasNew: true });
  const c = plan.counts;
  ok(c.contacts === 8 && c.deals === 6 && c.deals_without_contact === 1, 'counts contacts and deals');
  ok(c.matched_by_email === 2 && c.matched_by_phone === 1 && c.matched_by_stored_id === 0, 'matched by email (case-insensitive) then by phone');
  ok(c.would_create === 3 && c.would_create_ad_lead === 1 && c.would_create_referral === 2, 'new people: ad_lead only with ad source data, otherwise referral');
  ok(c.skipped_test === 1 && c.skipped_no_contact === 1, 'a test contact and one with no email or phone are skipped');
  ok(c.stage_won_to_set === 4, 'Closed Won sets won for a match not won, and for new people (' + c.stage_won_to_set + ')');
  ok(c.deal_value_to_fill === 3 && c.contract_signed_to_fill === 1 && c.first_paid_to_fill === 0 && c.gates_yes_without_date === 1 && c.funnel_to_set === 1, 'blanks filled, a plain yes with no date is counted not guessed (' + JSON.stringify(c) + ')');
  const act = (id) => plan.actions.find((a) => a.row && a.row.id === id);
  ok(act('p1').patch.stage === 'won' && act('p1').patch.deal_value === 3000 && act('p1').patch.funnel === 'ai' && act('p1').patch.contract_signed_at === '2026-10-01T00:00:00.000Z', 'a match gets stage, the won deal amount (not the lower stage deal), funnel and date');
  ok(act('p1').external.hubspot_contact_id === 'h1' && act('p1').external.hubspot_deal_id === 'd1', 'the HubSpot contact and the best deal ids are kept');
  ok(!('deal_value' in act('p2').patch) && !('stage' in act('p2').patch), 'a value or stage already there is never overwritten');
  ok(act('p4').patch.stage === undefined && !('client_slug' in act('p4').patch), 'a person already linked keeps their link');
  ok(c.client_links_exact === 2 && act('p1').patch.client_slug === 'pat-co', 'an exact email match links a won person to a client');
  ok(c.client_links_ambiguous === 2, 'two clients with the same name are ambiguous and not linked');
  ok(c.client_links_already === 1 && c.client_links_not_won === 0, 'already linked people are counted, not relinked');
  const made = plan.actions.filter((a) => a.kind === 'create');
  ok(made.length === 3 && made.every((m) => m.person.display_name && m.external.hubspot_contact_id), 'created people carry a name and the HubSpot id');
  ok(made.some((m) => m.patch.client_slug === 'kim-co' && m.patch.stage === 'won'), 'a new won person can be linked by exact name');

  // Re-running after an apply changes nothing.
  const after = existing.map((p) => Object.assign({}, p));
  for (const a of plan.actions.filter((x) => x.kind === 'update')) Object.assign(after.find((p) => p.id === a.row.id), a.patch, { external_ids: Object.assign({}, a.row.external_ids, a.external) });
  const again = planHubspotImport(core, { existing: after, clients, profiles: [], data: { pipeline: data.pipeline, contacts: [data.contacts[0], data.contacts[1]], deals: data.deals }, hasNew: true });
  ok(again.counts.matched_by_stored_id === 2 && again.counts.already_up_to_date === 2 && again.actions.length === 0, 'a second run finds people by the stored id and has nothing left to do');
  // Before the migration the dry run still works.
  const old = planHubspotImport(core, { existing, clients, profiles: [], data, hasNew: false });
  ok(old.counts.new_columns === false && old.counts.contract_signed_to_fill === 0 + (old.actions.filter((a) => a.kind === 'create' && a.patch.contract_signed_at).length), 'without the new columns existing people get no date or funnel fills');

  const src = fs.readFileSync(path.join(ROOT, 'scripts/crm-hubspot-import.js'), 'utf8');
  ok(/rpc\/crm_apply_change/.test(src) && /mode: opt\.apply \? 'apply' : 'dry-run'/.test(src), 'writes go through crm_apply_change and the default is a dry run');
  ok(!/console\.(log|error)\([^)]*\b(email|display_name|phone)\b/.test(src), 'the script never prints a name, email or phone');
  console.log('crm-hubspot-import: ' + passed + ' checks passed');
})().catch((e) => { console.error('FAIL ' + e.message); process.exit(1); });
