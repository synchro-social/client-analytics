'use strict';
// Leads CRM step 1 (docs/features/CRM_LEADS.md): the pure rules shared by the
// crm-leads Edge Function and the import script, the import planner, and the
// source wiring of the migration, the function and the page. Offline.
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
  const { planImport, parseCsv } = require('../scripts/crm-import.js');

  // ── our own test people ──
  ok(c.isTestPerson({ tags: ['test'] }) && c.isTestPerson({ email: 'Someone@synchrosocial.com' }) && !c.isTestPerson({ tags: ['ad-static'], email: 'a@example.com' }), 'test people are the tagged ones and our own addresses');
  ok((read('supabase/functions/crm-leads/index.ts').match(/people\.push\(\.\.\.page\.filter\(\(p: any\) => !isTestPerson\(p\)\)\)/g) || []).length === 2, 'the Report and "Same person twice?" both leave test people out');

  // ── access ──
  ok(c.leadsAllowed('admin', ''), 'admin may use Leads');
  ok(c.leadsAllowed('ADMIN ', 'anyone'), 'role match is case and space tolerant');
  ok(!c.leadsAllowed('smm', 'someone'), 'smm may not, with no per-person grant');
  ok(!c.leadsAllowed('creative', ''), 'creative may not');
  ok(!c.leadsAllowed('', 'someone'), 'no role, no access');
  ok(Array.isArray(c.LEADS_MEMBER_GRANTS) && c.LEADS_MEMBER_GRANTS.length === 0, 'no per-person grants ship');
  c.LEADS_MEMBER_GRANTS.push({ role: 'smm', actor: 'Example Person' });
  ok(c.leadsAllowed('smm', 'example person'), 'a one-line grant admits that member in that role');
  ok(!c.leadsAllowed('creative', 'Example Person'), 'the grant is tied to its role');
  ok(!c.leadsAllowed('smm', 'Other Person'), 'and to its member');
  c.LEADS_MEMBER_GRANTS.length = 0;
  c.LEADS_MEMBER_GRANT_HASHES.push(require('crypto').createHash('sha256').update('smm:example person').digest('hex'));
  ok(await c.leadsAllowedAsync('smm', ' Example  Person ') && !(await c.leadsAllowedAsync('smm', 'Other Person')) && !(await c.leadsAllowedAsync('creative', 'Example Person')) && !(await c.leadsAllowedAsync('smm', '')), 'a hashed grant admits only that member in that role');
  c.LEADS_MEMBER_GRANT_HASHES.pop();

  // ── normalisers (mirror the SQL) ──
  ok(c.normalizeEmail('  A@Example.INVALID ') === 'a@example.invalid', 'email trimmed and lowered');
  ok(c.normalizeEmail('  ') === null, 'blank email is null');
  ok(c.normalizePhone('+1 (555) 010-0000') === '15550100000', 'phone keeps digits');
  ok(c.normalizePhone('12-34') === null, 'short phone is null');
  ok(c.cleanHandle('@Example.Shop [NEAR-MISS: 1 follower short]') === 'Example.Shop', 'near-miss tag and @ removed');
  ok(c.normalizeHandle('@@Foo [x] ') === 'foo', 'handle normalised');
  ok(c.normalizeHandle('[only a tag]') === null, 'tag-only handle is null');

  // ── filters ──
  const now = Date.parse('2026-10-28T10:00:00Z'); // a Wednesday
  ok(JSON.stringify(c.weekRange(now)) === JSON.stringify({ from: '2026-10-26', to: '2026-11-01' }), 'week runs Monday to Sunday');
  const f = c.parseListFilters({ lead_type: 'dream100', stage: 'nope', niche: ' fitness ', owner: '', source_id: 'not-a-uuid', due_this_week: true, extra: 1 }, now);
  ok(f.lead_type === 'dream100' && f.niche === 'fitness' && !('stage' in f) && !('owner' in f) && !('source_id' in f) && !('extra' in f), 'unknown filter values are dropped, not refused');
  ok(f.due && f.due.from === '2026-10-26', 'due this week becomes a date range');
  ok(Object.keys(c.parseListFilters(null)).length === 0, 'no filters is fine');

  // ── patch validation ──
  ok(c.validatePatch({ stage: 'won' }).ok, 'valid stage');
  ok(c.validatePatch({ stage: 'maybe' }).error === 'bad_stage', 'bad stage refused');
  ok(c.validatePatch({ email: 'x' }).error === 'unknown_field', 'contact details are not editable through update');
  ok(c.validatePatch({ next_step_due: '2026-02-30' }).error === 'bad_next_step_due', 'impossible date refused');
  ok(c.validatePatch({ next_step_due: null }).patch.next_step_due === '', 'due can be cleared');
  ok(c.validatePatch({ lost_reason: 'price' }).ok && c.validatePatch({ lost_reason: 'bored' }).error === 'bad_lost_reason', 'lost reasons are the five');
  ok(JSON.stringify(c.validatePatch({ tags: ['Bench', 'bench', ' hot '] }).patch.tags) === '["bench","hot"]', 'tags deduped and lowered');
  ok(c.validatePatch({ tags: 'bench' }).error === 'bad_tags', 'tags must be a list');
  // ── booked-call tracking ──
  ok(c.validatePatch({ source_ad: ' Spring Static ' }).patch.source_ad === 'Spring Static' && c.validatePatch({ source_ad: 'x'.repeat(201) }).error === 'bad_source_ad' && c.validatePatch({ source_ad: 5 }).error === 'bad_source_ad', 'source ad is trimmed text up to 200');
  ok(c.validatePatch({ call_showed: true }).patch.call_showed === true && c.validatePatch({ call_showed: null }).patch.call_showed === null && c.validatePatch({ call_showed: 'yes' }).error === 'bad_call_showed', 'showed is yes, no or not known');
  ok(c.validatePatch({ call_outcome: 'follow_up' }).ok && c.validatePatch({ call_outcome: '' }).patch.call_outcome === '' && c.validatePatch({ call_outcome: 'maybe' }).error === 'bad_call_outcome', 'outcome is one of a short fixed list');
  ok(c.validatePatch({ cash_collected: 1500.456 }).patch.cash_collected === 1500.46 && c.validatePatch({ cash_collected: null }).patch.cash_collected === null && c.validatePatch({ cash_collected: -1 }).error === 'bad_cash_collected' && c.validatePatch({ cash_collected: '5' }).error === 'bad_cash_collected', 'cash is a non-negative number, cents kept');
  const was = { source_ad: '', call_showed: null, call_outcome: '', cash_collected: null };
  ok(c.changeEvents(was, { call_showed: null, cash_collected: null, call_outcome: '', source_ad: '' }).length === 0, 'tracking fields that did not move write nothing');
  const tev = c.changeEvents(was, { call_showed: false, cash_collected: 250 });
  ok(tev.length === 1 && tev[0].kind === 'call_tracking_set' && tev[0].detail.changes.call_showed.to === false && tev[0].detail.changes.cash_collected.to === 250, 'tracking changes log one timeline row');
  const eff = c.effectivePatch({ call_showed: false, cash_collected: '250.00', call_outcome: 'won', source_ad: 'A' }, { call_showed: false, cash_collected: 250, call_outcome: 'won', source_ad: 'A' });
  ok(Object.keys(eff).length === 0, 'unchanged tracking values are dropped from the write');
  const tcard = c.cardOf({ id: 'x', lead_type: 'ad_lead', stage: 'won', source_ad: 'A', call_showed: true, call_outcome: 'won', cash_collected: '99.50', state_version: 1 }, '2026-11-02');
  ok(tcard.source_ad === 'A' && tcard.call_showed === true && tcard.call_outcome === 'won' && tcard.cash_collected === 99.5, 'the list card carries the four fields');
  const pageSrc = read('src/index/328-crm-leads.js.part');
  const exportBlock = (pageSrc.match(/Object\.assign\(window, \{([^}]*)\}\)/g) || []).join(' ');
  for (const fn of ['_crmSetShowed', '_crmSetOutcome', '_crmSetReason']) {
    ok(new RegExp('onclick=\\"' + fn + '\\(|\\' + "'" + fn + '\\(').test(pageSrc) || pageSrc.includes(fn + '(true)'), fn + ' is used from a handler');
    ok(new RegExp('\\b' + fn + '\\b').test(exportBlock), fn + ' is exported on window for its inline onclick');
  }
  ok(/source_ad: person\.source_ad/.test(pageSrc) && /cash_collected: person\.cash_collected/.test(pageSrc), 'a saved person repaints the list with the four tracking fields');
  ok(/crmPAd: \['source_ad'/.test(pageSrc) && /crmPCash: \['cash_collected'/.test(pageSrc) && /root\.addEventListener\('input', _crmPanelTyped\)/.test(pageSrc), 'Source ad and Cash are kept as they are typed, so they survive a repaint and a refresh');
  const trackMig = fs.readdirSync(path.join(ROOT, 'supabase/migrations')).find((f) => /_crm_booked_call_tracking\.sql$/.test(f));
  const tm = trackMig ? read('supabase/migrations/' + trackMig) : '';
  ok(/^-- ef-auto-deploy-applied-when: select count\(\*\) = 4 from information_schema\.columns/.test(tm) && /call_outcome in \('won', 'lost', 'follow_up', 'pending'\)/.test(tm) && /'call_tracking_set'/.test(tm), 'tracking migration: probe, outcome check, event kind');
  ok(/revoke all on function public\.crm_apply_change\(uuid, integer, jsonb, text, jsonb\) from public, anon, authenticated, service_role;\s*grant execute on function public\.crm_apply_change\(uuid, integer, jsonb, text, jsonb\) to service_role;/.test(tm), 'tracking migration keeps the four-role revoke and service_role grant');
  ok(/source_ad = case when p_patch \? 'source_ad'/.test(tm) && /cash_collected = case when p_patch \? 'cash_collected'/.test(tm), 'apply change sets the new columns');
  ok(/call_at,source_ad,call_showed,call_outcome,cash_collected,/.test(read('supabase/functions/crm-leads/index.ts')), 'the function reads the new columns');
  const todayFn = read('supabase/functions/crm-leads/index.ts').split('async function todayView')[1];
  ok(/askFrom = new Date\(Date\.now\(\) - ASK_AFTER_MS\)/.test(todayFn) && todayFn.includes('.lt("call_at", askFrom)') && todayFn.includes('.gte("call_at", askFrom)'), 'a call on now is coming up until 90 minutes after its start, and only then asked about: never in both lists');
  ok(c.validatePatch([]).error === 'patch_required' && c.validatePatch(null).error === 'patch_required', 'patch must be an object');
  ok(c.validatePatch({ owner: 'x'.repeat(81) }).error === 'bad_owner', 'owner length bounded');
  ok(c.validateNote('  ').error === 'note_required' && c.validateNote('x'.repeat(4001)).error === 'note_too_long' && c.validateNote(' hi ').note === 'hi', 'notes validated');

  // ── events: every change appends a row, no change appends none ──
  const before = { stage: 'to_contact', owner: null, next_step: null, next_step_due: null, lost_reason: null, tags: ['bench'] };
  const p1 = c.effectivePatch(before, { stage: 'contacted', owner: '', next_step: 'DM', next_step_due: '2026-11-02', tags: ['bench'] });
  ok(JSON.stringify(p1) === JSON.stringify({ stage: 'contacted', next_step: 'DM', next_step_due: '2026-11-02' }), 'effective patch keeps only what moved');
  const ev = c.changeEvents(before, p1, 'Said hello');
  ok(ev.map((e) => e.kind).join(',') === 'stage_changed,next_step_set,note', 'stage, next step and note events');
  ok(ev[0].detail.from === 'to_contact' && ev[0].detail.to === 'contacted', 'stage event records from and to');
  ok(ev[1].detail.next_step === 'DM' && ev[1].detail.due === '2026-11-02', 'next step event records both fields');
  ok(c.changeEvents(before, c.effectivePatch(before, { stage: 'to_contact' }), '').length === 0, 'a save that changes nothing writes no event');
  ok(c.changeEvents(before, { lost_reason: 'price', owner: 'A', tags: ['x'] }).map((e) => e.kind).join(',') === 'owner_changed,lost_reason_set,tags_changed', 'owner, lost reason and tag events');

  // ── cards ──
  const card = c.cardOf({ id: 'i', display_name: 'N', email: 'secret@example.invalid', phone: '5550100000', lead_type: 'email', stage: 'contacted', next_step_due: '2026-10-01', state_version: 3 }, '2026-10-26');
  ok(card.overdue === true && !('email' in card) && !('phone' in card), 'cards mark overdue and leave contact details out of the list');
  ok(card.is_test === false && c.cardOf({ tags: ['test'] }).is_test === true && c.cardOf({ email: 'Somebody@SynchroSocial.com' }).is_test === true, 'a card says when it is a test: tagged, or an address at our own domain');
  const when = c.lastCancelled([{ person_id: 'a', occurred_at: '2026-12-10T00:00:00Z', detail: { occurred_at: '2026-12-01T00:00:00Z' } }, { person_id: 'a', occurred_at: '2026-12-05T00:00:00Z' }, { person_id: 'b', occurred_at: '2026-12-02T00:00:00Z', detail: { occurred_at: 'soon' } }]);
  ok(when.a === '2026-12-05T00:00:00Z' && when.b === '2026-12-02T00:00:00Z', 'the last cancelled call counts, on the day it happened');
  const again = (callAt, stage) => c.ingestPlan({ stage }, { event: 'booked', kind: 'booked', channel: 'call', key: 'k', person: {}, detail: {}, callAt }, '2026-12-26T00:00:00Z').patch.stage;
  ok(again('2026-12-29T00:00:00Z', 'lost') === 'call1_booked' && !again('2026-11-01T00:00:00Z', 'lost') && !again('2026-12-29T00:00:00Z', 'won'), 'a lead marked Lost who books a coming call is back; an old booking that arrives late changes nothing');
  const mail = c.contactQuery('a_b%@Example'), tel = c.contactQuery('(555) 010-12');
  ok(mail.field === 'email' && mail.pattern === '%a\\_b\\%@Example%', 'a typed email is searched as it is written, wildcards included');
  ok(tel.field === 'phone' && tel.fits({ phone: '+1 (555) 010-1299' }) && !tel.fits({ phone: '+15550910128' }), 'a typed phone matches only its digits in a row');
  ok(c.contactQuery('12') === null && c.contactQuery('Room 1234') === null && c.contactQuery('') === null, 'a name or a short number is not a contact search');
  ok(c.cardOf({ stage: 'won', next_step_due: '2026-10-01' }, '2026-10-26').overdue === false, 'won is never overdue');

  // ── import ──
  const csv = parseCsv('﻿Name,Email,Instagram,Phone,Niche,Bench,Excluded\r\n'
    + 'One,one@example.invalid,@one.example [NEAR-MISS: close],,Fitness,yes,\n'
    + 'Two,,"two.example",555 010 0002,"Food, drink",,\n'
    + 'Three,three@example.invalid,,,,,yes\n'
    + 'Four,,,,,,\n'
    + 'One again,ONE@example.invalid,,555 010 0001,,,\n'
    + 'Five,five@example.invalid,@two.example,,,,\n');
  ok(csv.length === 6 && csv[1].Niche === 'Food, drink', 'CSV parser handles BOM, CRLF and quoted commas');
  const existing = [{ id: 'e1', display_name: '', email: 'five@example.invalid', phone: null, instagram_handle: null, niche: 'Retail', tags: [], state_version: 2 }];
  const plan = planImport(c, existing, csv, { lead_type: 'dream100', tags: [] });
  ok(plan.counts.rows === 6 && plan.counts.excluded === 1 && plan.counts.no_contact === 1, 'excluded and contactless rows skipped');
  ok(plan.counts.created === 2 && plan.counts.duplicate_in_file === 1, 'one person per email/handle within the file');
  ok(plan.counts.updated === 1 && plan.updates.get('e1').display_name === 'Five' && !('niche' in plan.updates.get('e1')), 'an existing person only has blanks filled');
  const one = plan.creates.find((p) => p.email === 'one@example.invalid');
  ok(one.instagram_handle === 'one.example' && one.tags.includes('bench') && one.tags.includes('near-miss') && one.phone === '555 010 0001', 'handle cleaned, bench and near-miss tagged, duplicate row fills the blank phone');
  ok(planImport(c, [], csv, {}).counts.no_lead_type === 4, 'no lead type, no import');
  ok(plan.creates.every((p) => !('stage' in p) && !('owner' in p)), 'import never sets stage or owner');
  const { parseRestBody } = require('../scripts/crm-import.js');
  ok(parseRestBody('') === null && parseRestBody('  \n') === null, 'an empty REST body (204, or 201 with return=minimal) is null, not a parse error');
  ok(Array.isArray(parseRestBody('[{"id":"x"}]')) && parseRestBody('{"a":1}').a === 1, 'a JSON REST body still parses');
  const importSrc = read('scripts/crm-import.js');
  ok(!/console\.log\([^)]*(email|display_name|instagram_handle|phone)\b/.test(importSrc), 'import prints counts, never row values');
  ok(/--apply/.test(importSrc) && /dry run/.test(importSrc), 'import is a dry run unless --apply');

  // ── migration ──
  const migFile = fs.readdirSync(path.join(ROOT, 'supabase/migrations')).find((f) => /_crm_leads\.sql$/.test(f));
  ok(!!migFile, 'migration exists');
  const mig = read('supabase/migrations/' + migFile);
  ok(/^-- ef-auto-deploy-applied-when: select to_regclass\('public\.crm_people'\) is not null/.test(mig), 'applied-when header is the first line');
  for (const t of ['crm_people', 'crm_events', 'crm_sources', 'crm_sequences', 'crm_sequence_steps', 'crm_enrolments']) {
    ok(new RegExp('alter table public\\.' + t + ' enable row level security').test(mig), t + ' has RLS on');
    ok(new RegExp('public\\.' + t + '[\\s\\S]*?from public, anon, authenticated, service_role').test(mig.slice(mig.indexOf('revoke all on table'))), t + ' revoked from all four roles');
  }
  ok(/revoke all on sequence public\.crm_events_id_seq from public, anon, authenticated, service_role/.test(mig), 'events sequence revoked from all four');
  ok(/grant select, insert on table public\.crm_events to service_role;/.test(mig) && !/grant[^;]*update[^;]*crm_events/.test(mig.replace(/^--.*$/gm, '').replace(/grant select, insert, update on table[^;]*;/, '')), 'events are append-only for service_role');
  ok(/before update or delete on public\.crm_events/.test(mig), 'append-only trigger');
  ok(!/to (anon|authenticated)\b/.test(mig.replace(/^--.*$/gm, '')), 'no grant to a browser role');
  ok(/'dream100', 'ad_lead', 'past_call', 'email'/.test(mig) && /'price', 'trust', 'timing', 'budget', 'no_show'/.test(mig), 'enums match');
  ok(c.STAGES.every((s) => mig.includes("'" + s + "'")), 'every stage is allowed by the table');
  ok(/unique index if not exists crm_people_email_norm_uq/.test(mig) && /crm_people_phone_norm_uq/.test(mig) && /crm_people_handle_norm_uq/.test(mig), 'unique normalised email, phone and handle');
  ok(/where id = p_id and state_version = p_expected_version/.test(mig), 'apply function swaps on state_version');

  // ── Edge Function ──
  const ef = read('supabase/functions/crm-leads/index.ts');
  ok(/authorizeStaffKey\(/.test(ef) && /leadsAllowedAsync\(role, actor\)/.test(ef), 'function checks the staff key, then the leads grant');
  ok(ef.indexOf('leadsAllowed(role, actor)') < ef.indexOf('createClient(', ef.indexOf('authorizeStaffKey(key')), 'access is decided before any database client exists');
  ok(ef.indexOf('serverKeyOk(req)') < ef.indexOf('createClient(') && ef.indexOf('createClient(') < ef.indexOf('authorizeStaffKey(key'), 'the server actions decide access before their database client too');
  ok(/auth\.via !== "role"/.test(ef), 'only a role key, never a legacy secret');
  ok(/rpc\("crm_apply_change"/.test(ef) && !/\.from\("crm_people"\)\.update/.test(ef) && !/\.from\("crm_events"\)\.insert/.test(ef), 'every change goes through the one transactional apply');
  ok(/"conflict", current/.test(ef) && /409/.test(ef), 'a lost race answers 409 with the current row');
  ok(/\[functions\.crm-leads\]\s*\nverify_jwt = false/.test(read('supabase/config.toml')), 'config registers the function');
  ok(!/﻿/.test(ef) && !/﻿/.test(read('supabase/functions/_shared/crm-leads-core.mjs')), 'no byte-order mark');

  // ── page wiring ──
  const frag = read('src/index/328-crm-leads.js.part');
  ok(/_writeUiRecordFailure\('leads'/.test(frag), 'refused writes are reported');
  ok(/functions\/v1\/crm-leads/.test(frag) && /_syncviewEfHeaders\(/.test(frag), 'page calls crm-leads with the staff headers');
  ok(!/\/rest\/v1\//.test(frag), 'page never reads the tables directly');
  ok(/svLayerOpen\(\{ key: 'crm-person'/.test(frag), 'person panel joins the layer list');
  ok(/CRM_LEADS_MEMBER_GRANTS = \[\]/.test(frag), 'browser grant list ships empty');
  ok(["'today'", "'pipeline'"].every((k) => frag.includes('[' + k)) && /'n8n:' \+ s\.key/.test(frag) && /'own:' \+ s\.id/.test(frag) && !/CRM_COMING|crm-soon/.test(frag), 'side menu has Today, Pipeline and one entry per sequence (n8n and ours), with no "soon" left');
  ok(/_crmCall\('today'/.test(frag) && /_crmCall\('sequences'/.test(frag) && /d\.n8n/.test(frag), 'each view reads its own action (the n8n sequences come with sequences)');
  ok(!/_crmCall\('due'|_crmCall\('log_send'/.test(frag), 'the page never calls the sender-only actions');
  ok(/svLayerOpen\(\{ key: 'crm-step-edit'/.test(frag), 'the step editor joins the layer list');
  // identity change (review finding): purge and re-render are wired into 100
  const staff = read('src/index/100-onboarding-staff-controls.js.part');
  const purge = staff.slice(staff.indexOf('function _syncviewStaffPurgeSensitiveState'));
  ok(/window\._crmPurgeSensitiveState\(\)/.test(purge.slice(0, 4000)), 'the staff purge clears Leads');
  const chrome = staff.slice(staff.indexOf('function _syncviewStaffRefreshChrome'));
  ok(/window\._crmOnIdentity\(\)/.test(chrome.slice(0, 3000)), 'the staff chrome refresh re-renders Leads');
  ok(/_crmState\.gen\+\+/.test(frag) && /gen !== _crmState\.gen/.test(frag), 'reads still in flight at an identity change are ignored');
  ok(/if \(_crmState\.openId === p\.id && _crmState\.person && _crmState\.person\.id === p\.id\)/.test(frag), 'a note answer only touches the panel if it still shows that person');
  ok(/body\.retry === true\) \{\s*const same = must\(await db\.from\("crm_events"\)[\s\S]{0,120}\.eq\("kind", "note"\)\.eq\("actor", actor\)\s*\.eq\("detail->>text"/.test(read('supabase/functions/crm-leads/index.ts')), 'a second try of a note looks for the first one before saving');
  ok(/function _crmColChoices\(key\)[^]*?_crmShown\(\)\.forEach/.test(frag) && /_crmPaintBoard\(\); _crmPaintHome\(\); _crmPaintToday\(\); _crmPaintResults\(\);/.test(frag), 'column filter choices come from the list just loaded');
  ok(!/\bconfirm\(|\balert\(/.test(frag), 'no native dialogs');
  ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(frag.slice(frag.indexOf('_crmInjectStyles'))), 'styles use theme tokens only');
  ok(/'leads': 'leads'/.test(read('src/index/003-sv-route.html.part')), 'clean route /leads');
  ok(fs.existsSync(path.join(ROOT, 'leads.html')), 'route stub exists');
  ok(/page === 'leads'[\s\S]{0,400}_crmMountPage/.test(read('src/index/092-core-submit-form-navigation.js.part')), 'navTo mounts the page');
  ok(/if\(hash==='leads'\)\{navTo\('leads',false\);return;\}/.test(read('src/index/260-production-refresh-boot.js.part')), 'boot opens /leads');
  ok(/if \(capability === 'leads'\) return role === 'admin';/.test(read('src/index/100-onboarding-staff-controls.js.part')), 'leads capability is admin');
  const k = read('src/index/321-kasper-dashboard-replies.js.part');
  ok(/tab === 'leads'[\s\S]{0,200}navTo\('leads'\)/.test(k), 'Kasper More item opens the page');

  // ── other emails one person uses ──
  {
    const per = { id: 'p1', email: 'a@x.test' };
    ok(c.altEmailPatch(per, {}, 'A@x.test', null) === null, 'the same email in another case needs nothing saved');
    ok(c.altEmailPatch({ id: 'p1', email: '' }, {}, 'b@x.test', null) === null, 'a person with no email just gets it filled, no alternate');
    ok(c.altEmailPatch(per, {}, 'b@x.test', 'p2') === null, 'an email someone else holds is never taken');
    let ext = c.altEmailPatch(per, { hubspot: '9' }, ' B@x.test ', null);
    ok(ext && ext.alt_emails.length === 1 && ext.alt_emails[0] === 'b@x.test' && ext.hubspot === '9', 'a new spelling is kept, other ids stay');
    ok(c.altEmailPatch(per, ext, 'b@x.test', 'p1') === null, 'a spelling already kept is not added twice');
    for (const e of ['c', 'd', 'e', 'f', 'g']) ext = c.altEmailPatch(per, ext, e + '@x.test', null);
    ok(ext.alt_emails.length === c.ALT_EMAIL_MAX && ext.alt_emails[c.ALT_EMAIL_MAX - 1] === 'g@x.test', 'at most five are kept, newest last');
    ok(c.altEmails({ alt_emails: ['A@x.test', 3, ''] }).join() === 'a@x.test', 'readers tolerate odd stored values');
  }

  {
    const m = c.mergeAltEmails({ email: 'a@x.test' }, { alt_emails: ['b@x.test'] }, { email: 'c@x.test' }, { alt_emails: ['d@x.test'] });
    ok(m && m.alt_emails.join() === 'd@x.test,c@x.test,b@x.test', 'a merge keeps both people\'s alternates and the dropped primary');
    ok(c.mergeAltEmails({ email: 'a@x.test' }, { alt_emails: ['b@x.test'] }, { email: 'b@x.test' }, {}) === null, 'nothing to save when it is already kept');
    const own = c.mergeAltEmails({ email: 'a@x.test' }, {}, { email: 'A@x.test' }, { alt_emails: ['a@x.test'] });
    ok(own === null, 'the kept person\'s own email is never listed as an alternate');
    const cap = c.mergeAltEmails({ email: 'a@x.test' }, { alt_emails: ['1@x.test', '2@x.test', '3@x.test'] }, { email: 'c@x.test' }, { alt_emails: ['4@x.test', '5@x.test', '6@x.test'] });
    ok(cap.alt_emails.length === c.ALT_EMAIL_MAX, 'a merge still caps at five');
  }
  // ── ingest (n8n, server key) ──
  {
    const base = { event: 'booked', idempotency_key: 'k1', call_at: '2026-11-02T15:00:00Z',
      person: { name: 'Test Lead', email: 'Lead@Example.INVALID', phone: '', instagram: '', timezone: 'America/Chicago' },
      source: { name: 'example-ad', kind: 'ad' }, actor: 'n8n:Booking Handler',
      detail: { utm_campaign: 'c1', body: 'Hi there', api_key: 'x', access_token: 'y', nested: { a: 1 } } };
    const v = c.validateIngest(base);
    ok(v.ok && v.kind === 'booked' && v.channel === 'call', 'booked maps to the booked kind');
    ok(v.detail.utm_campaign === 'c1' && !('body' in v.detail) && !('api_key' in v.detail) && !('access_token' in v.detail) && !('nested' in v.detail), 'detail drops bodies, secrets and nesting');
    ok(!v.isTest, 'a normal lead is not a test');
    ok(v.matchOnly === false && c.validateIngest(Object.assign({}, base, { match_only: true })).matchOnly === true, 'match_only is read, and only from true');
    ok(c.validateIngest(Object.assign({}, base, { match_only: 'yes' })).matchOnly === false, 'match_only needs a real true');
    ok(c.validateIngest(Object.assign({}, base, { event: 'nope' })).error === 'bad_event', 'unknown event refused');
    ok(c.validateIngest(Object.assign({}, base, { idempotency_key: '' })).error === 'bad_idempotency_key', 'key required');
    ok(c.validateIngest(Object.assign({}, base, { person: { name: 'x' } })).error === 'no_contact', 'a contact is required');
    ok(c.validateIngest(Object.assign({}, base, { call_at: '' })).error === 'call_at_required', 'booked needs call_at');
    ok(c.validateIngest(Object.assign({}, base, { event: 'rescheduled', call_at: 'soon' })).error === 'bad_call_at', 'bad call_at refused');
    ok(c.validateIngest(Object.assign({}, base, { channel: 'fax' })).error === 'bad_channel', 'bad channel refused');
    ok(c.validateIngest(Object.assign({}, base, { source: { name: 's', kind: 'weird' } })).source.kind === 'other', 'unknown source kind becomes other');
    ok(c.validateIngest(Object.assign({}, base, { person: { email: 'sidney.laruel+t1@gmail.com' } })).isTest, 'plus-address test email is tagged test');
    ok(c.validateIngest(Object.assign({}, base, { detail: { utm_source: 'TEST' } })).isTest, 'utm_source test is tagged test');
    for (const ev of Object.keys(c.INGEST_EVENTS)) ok(['imported', 'booked', 'call', 'message_sent', 'reply'].concat(['contract_signed', 'invoice_paid', 'onboarding_sent', 'onboarding_form'].includes(ev) ? ['deal_set'] : []).includes(c.INGEST_EVENTS[ev].kind), ev + ' maps to an allowed kind');

    let plan = c.ingestPlan({ stage: 'contacted', tags: [], call_at: null, timezone: null }, v);
    ok(plan.patch.stage === 'call1_booked' && plan.patch.call_at === '2026-11-02T15:00:00.000Z' && plan.patch.timezone === 'America/Chicago', 'booked moves forward and sets call_at and timezone');
    ok(plan.events[0].kind === 'booked' && plan.events[0].detail.idempotency_key === 'k1' && plan.events[0].detail.event === 'booked', 'the ingest row carries the key and event');
    ok(plan.events.some((e) => e.kind === 'stage_changed') && plan.events.some((e) => e.kind === 'call_at_set'), 'stage and call time changes are on the timeline');
    plan = c.ingestPlan({ stage: 'call1_done', tags: [] }, v);
    ok(!('stage' in plan.patch), 'booked never moves a later stage back');
    plan = c.ingestPlan({ stage: 'no_show', tags: [] }, v);
    ok(plan.patch.stage === 'call1_booked', 'a no-show who rebooks is booked again');
    plan = c.ingestPlan({ stage: 'call1_booked', call_at: '2026-11-02T15:00:00.000Z', tags: [] }, Object.assign({}, v, { event: 'cancelled', kind: 'call' }));
    ok(plan.patch.call_at === '' && !('stage' in plan.patch) && plan.events[0].detail.call_at === '2026-11-02T15:00:00.000Z', 'cancelled clears call_at, keeps stage, records the old slot');
    plan = c.ingestPlan({ stage: 'call1_booked', call_at: '2026-11-02T15:00:00.000Z', tags: [] }, Object.assign({}, v, { event: 'rescheduled', kind: 'call', callAt: '2026-11-03T15:00:00.000Z' }));
    ok(plan.patch.call_at === '2026-11-03T15:00:00.000Z' && !('stage' in plan.patch), 'rescheduled moves call_at only');
    const reply = c.validateIngest(Object.assign({}, base, { event: 'sms_reply', call_at: null }));
    plan = c.ingestPlan({ stage: 'to_contact', tags: [] }, reply);
    ok(plan.patch.stage === 'replied' && plan.stopEnrolments && plan.events[0].kind === 'reply', 'sms_reply moves to replied and stops sequences');
    plan = c.ingestPlan({ stage: 'call2_done', tags: [] }, reply);
    ok(!('stage' in plan.patch) && plan.stopEnrolments, 'a later-stage reply keeps stage but still stops sequences');
    const sent = c.validateIngest(Object.assign({}, base, { event: 'email_sent', call_at: null, person: { email: 'sidney.laruel+x@gmail.com' } }));
    plan = c.ingestPlan({ stage: 'contacted', tags: ['a'] }, sent);
    ok(plan.events[0].kind === 'message_sent' && plan.events[0].channel === 'email' && plan.patch.tags.join() === 'a,test' && plan.events[0].detail.test === true, 'a send is logged and a test lead tagged test');
    ok(!plan.stopEnrolments && !('stage' in plan.patch), 'a send changes no stage');
  }
  const fnSrc = read('supabase/functions/crm-leads/index.ts');
  ok(/SERVER_ACTIONS = \["due", "log_send", "ingest", "booking_check", "onboarding_check", "returning_check"\]/.test(fnSrc), 'ingest, booking_check and onboarding_check take only the server key');
  ok(/detail->>idempotency_key/.test(fnSrc), 'ingest dedupes on the idempotency key');
  ok(!/console\.(log|error|warn)\([^)]*v\.person/.test(fnSrc), 'ingest never logs contact details');
  ok(/if \(v\.matchOnly\) \{[\s\S]{0,200}matched: false/.test(fnSrc), 'match_only never creates a person');
  ok(/b4_service_role_probe/.test(fnSrc) && /await serverKeyOk\(req\)/.test(fnSrc), 'a newer secret key is checked against the database, not refused');
  console.log('crm-leads: ' + passed + ' checks passed');
})().catch((e) => { console.error('FAIL ' + e.message); process.exit(1); });
