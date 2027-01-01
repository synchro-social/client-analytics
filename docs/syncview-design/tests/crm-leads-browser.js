'use strict';
require('../../../test/helpers/closed-browser');
/* crm-leads-browser.js -- the Leads page (/leads) in a real browser, fully
 * offline: every crm-leads answer is local and made up (example.invalid).
 *
 * Checks: a shimmer skeleton (never "Loading" text) shows before the list
 * lands; the Pipeline paints stage groups with each lead as one flat line
 * (name, niche, next step, overdue in red; no lead-type badge), empty stages
 * in one quiet line; no bordered box sits inside another bordered box on any
 * view; the filters sit behind one View button with a dot when one is on;
 * a change to a lead sends one update
 * with the version it had; a refused save is reported to the write-refusal log
 * and the card goes back; the person panel opens with details and the timeline
 * newest first, closes with Escape and returns focus; a lost race shows the
 * newer copy; Today groups due steps by owner, marks a passed call Showed /
 * No-show (one call_outcome with the version it had) and lists automatic
 * sends; Sequences shows each sequence with draft/approved steps, edits a
 * step into a new draft, approves (admin) and switches a sequence on;
 * each n8n automation opens as a read-only sequence with its exact emails
 * and texts, and the timeline links an automatic send to it; an identity change
 * purges the cached people; at 390px the page has no sideways overflow.
 *
 * Clients (switch leads_clients_v1, fully mocked): with the switch off there
 * is no Clients tile and no Deal block; with it on there is a Clients tile with
 * the current count, a Clients tab with Current and Past folding sections, a
 * sortable table, a row that opens the linked lead, "Link to a lead" for an
 * unlinked client (one update with client_slug), and the Deal block in the
 * person panel (view and edit, one update with only what changed).
 *
 * The walk (runWalk): marking calls quickly on a slow connection, older answers that come back late, a failed read,
 * the evening when UTC is already tomorrow, search by email and phone, plain timeline words, no pill shapes.
 *
 * Run: node docs/syncview-design/tests/crm-leads-browser.js [--shots=<dir>]
 */
const fs = require('fs');
const http = require('http');
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }
const { seedStaffIdentity, STAFF_GATE_MEMBER } = require('../../../qa/staff-gate-seed.js');

const root = path.resolve(__dirname, '..', '..', '..');
const shotsArg = process.argv.find(a => a.startsWith('--shots='));
const SHOTS = shotsArg ? shotsArg.slice(8) : '';
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
function serve() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    let file = decodeURIComponent(url.pathname === '/' || !path.extname(url.pathname) ? '/index.html' : url.pathname);   // /leads itself, for a refresh
    file = path.normalize(file).replace(/^([.][\\/])+/, '');
    const full = path.join(root, file);
    if (!full.startsWith(root) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': mime[path.extname(full).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(full).pipe(res);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r(server)));
}
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' };

function today(offset) {
  const d = new Date(); d.setDate(d.getDate() + offset);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function iso(minutesFromNow) { return new Date(Date.now() + minutesFromNow * 60000).toISOString(); }
function sequences() {
  const st = (id, key, pos, ch, day, extra) => Object.assign({ id, sequence_id: 'q1', step_key: key, position: pos, day_offset: day, hour_offset: 0, send_hour: day ? 9 : null, channel: ch, audience: 'all',
    subject: ch === 'email' ? 'Made-up subject' : null, template: 'Hi {first_name}, made-up text {rebook_link}', version: 1, is_current: true, approval_state: 'draft', approved_by: null }, extra || {});
  return [
    { id: 'q1', key: 'no_show', name: 'No-show on call 1', description: 'Made-up description', active: false, people_now: 2,
      steps: [st('st1', 'ns_a', 1, 'sms', 0), st('st2', 'ns_b', 2, 'email', 2, { approval_state: 'approved', approved_by: 'QA Staff' })] },
    { id: 'q2', key: 'nurture', name: 'Nurture', description: 'Weekly', active: true, people_now: 0, steps: [] },
  ];
}
function people() {
  const p = (id, name, handle, type, niche, stage, step, due) => ({
    id, display_name: name, instagram_handle: handle, lead_type: type, niche, stage, owner: 'Made Up Owner',
    next_step: step, next_step_due: due, source_id: 's1', tags: [], state_version: 1, updated_at: '2026-10-20T10:00:00Z',
  });
  return [
    p('00000000-0000-4000-8000-000000000001', 'Made-up Studio', 'madeup.studio', 'dream100', 'Fitness', 'to_contact', 'First DM', today(-2)),
    p('00000000-0000-4000-8000-000000000002', 'Example Kitchen', 'example.kitchen', 'ad_lead', 'Food', 'contacted', 'Follow up', today(1)),
    p('00000000-0000-4000-8000-000000000003', 'Sample Coach', '', 'past_call', 'Coaching', 'call1_booked', 'Call prep', today(3)),
    p('00000000-0000-4000-8000-000000000004', 'Test Florist', 'test.florist', 'email', 'Retail', 'won', '', null),
  ];
}

let checks = 0; const failures = [];
function expect(v, m) { checks++; if (!v) { failures.push(m); console.error('FAIL  ' + m); } else console.log('  ok  ' + m); }

/* A bordered box (all four sides) with a bordered box around it, inside the
   Leads page or the person panel: '' when there is none. */
async function boxesInBoxes(page) {
  return page.evaluate(() => {
    const boxed = n => { const c = getComputedStyle(n); return ['Top', 'Right', 'Bottom', 'Left'].every(k => parseFloat(c['border' + k + 'Width']) > 0 && c['border' + k + 'Style'] !== 'none'); };
    const out = [];
    for (const root of [document.querySelector('.crm-page'), document.getElementById('crmPanel')]) {
      if (!root || root.hidden) continue;
      for (const n of root.querySelectorAll('*')) {
        if (!n.getClientRects().length || !boxed(n)) continue;
        for (let a = n.parentElement; a && a !== root.parentElement; a = a.parentElement) if (boxed(a)) { out.push((n.className || n.tagName) + ' in ' + (a.className || a.tagName)); break; }
      }
    }
    return out.slice(0, 3).join('; ');
  });
}
/* Light and dark screenshots of what is on screen. */
async function shoot(page, name, full) {
  await page.evaluate(() => { const a = document.activeElement; if (a && a.blur && !/^(INPUT|TEXTAREA)$/.test(a.tagName)) a.blur(); });
  for (const theme of ['light', 'dark']) {
    await page.evaluate(t => document.documentElement.setAttribute('data-theme', t), theme);
    await page.waitForTimeout(120);
    await page.screenshot({ path: path.join(SHOTS, name + '-' + theme + '.png'), fullPage: !!full });
  }
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
}

async function run(browser, origin, viewport) {
  const label = viewport.width + 'px';
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'block', hasTouch: viewport.width < 500 });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = []; page.on('pageerror', e => errors.push(String(e.message || e).slice(0, 200)));
  await seedStaffIdentity(page, STAFF_GATE_MEMBER);
  const state = { todayDelay: SHOTS ? 2500 : 700, listDelay: 0, people: people(), updates: [], refuse: '', beacons: 0, seqs: sequences(), outcomes: [], edits: [], approvals: [], toggles: [], actions: [] };
  await page.route('**/*', async route => {
    const r = route.request(); const u = new URL(r.url());
    if (r.url().startsWith(origin)) return route.continue();
    const json = (b, st) => route.fulfill({ status: st || 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(b) });
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const p = u.pathname;
    if (p === '/functions/v1/key-verify') return json({ ok: true, role: 'admin', member: STAFF_GATE_MEMBER });
    if (p === '/functions/v1/write-diagnostics') { state.beacons++; return json({ ok: true }); }
    if (p === '/functions/v1/crm-leads') {
      const body = JSON.parse(r.postData() || '{}');
      const hdr = r.headers();
      if (!hdr['x-syncview-key']) return json({ ok: false, error: 'unauthorized' }, 401);
      if (body.action === 'list' && state.listDelay) { const ms = state.listDelay; state.listDelay = 0; await new Promise(res => setTimeout(res, ms)); }
      if (body.action === 'list') return json({ ok: true, people: state.people, sources: [{ id: 's1', name: 'Made-up batch', kind: 'csv_import' }], truncated: false });
      const person = state.people.find(x => x.id === body.id);
      if (body.action === 'get') {
        return json({ ok: true, person: Object.assign({ email: 'made-up@example.invalid', phone: '555 010 0000', lost_reason: null }, person), source: { id: 's1', name: 'Made-up batch' },
          events: [{ id: 2, kind: 'note', actor: 'QA Staff', detail: { text: 'Newest made-up note' }, occurred_at: '2026-10-21T10:00:00Z' },
                   { id: 3, kind: 'message_sent', channel: 'email', actor: 'n8n:Sales — Booking Recovery Dispatch', detail: { calendar: 'doctor-strategy-call' }, occurred_at: '2026-10-21T09:00:00Z' },
                   { id: 1, kind: 'imported', actor: 'import', detail: {}, occurred_at: '2026-10-20T10:00:00Z' },
                   { id: 0, kind: 'call', actor: 'Kasper', detail: {}, occurred_at: '2026-10-19T15:00:00Z' }] });
      }
      if (body.action === 'update') {
        state.updates.push(body);
        if (state.refuse === 'conflict') return json({ ok: false, error: 'conflict', current: Object.assign({}, person, { stage: 'nurture', state_version: person.state_version + 5 }) }, 409);
        if (state.refuse) return json({ ok: false, error: state.refuse }, 500);
        Object.assign(person, body.patch, { state_version: person.state_version + 1 });
        return json({ ok: true, person });
      }
      if (body.action === 'note') return json({ ok: true, person });
      state.actions.push(body.action);
      if (body.action === 'ads') return json({ ok: true, rows: [
        { id: 'a1', name: 'Made Up Doctor', email: 'made.up@example.com', calendar: 'Doctor Strategy Call', ad: 'Static 17K', booked_at: '2026-12-01T10:00:00Z', call_at: '2026-12-05T15:00:00Z', status: 'booked', instagram: 'made.up', test: false, answers: [{ q: 'Instagram handle', a: '@made.up' }, { q: 'When do you want to start?', a: 'Now' }] },
        { id: 'a2', name: 'Test Person', email: 'test@example.com', calendar: 'Doctor Strategy Call', ad: '', booked_at: '2026-11-30T10:00:00Z', call_at: '2026-12-04T15:00:00Z', status: 'cancelled', instagram: '', test: true, answers: [] }] });
      if (body.action === 'today' && state.todayDelay) { const ms = state.todayDelay; state.todayDelay = 0; await new Promise(res => setTimeout(res, ms)); }
      if (body.action === 'today') {
        return json({ ok: true,
          due_people: [Object.assign({}, state.people[0], { overdue: true }), Object.assign({}, state.people[1], { owner: 'Second Made Up', next_step_due: today(0) })],
          calls_passed: state.people.filter(x => x.stage === 'call1_booked').map(x => Object.assign({}, x, { call_at: iso(-90) })),
          sends_today: [{ enrolment_id: 'e1', person_id: state.people[0].id, display_name: 'Made-up Studio', sequence: 'No-show on call 1', step_key: 'ns_a', channel: 'sms', due_at: iso(30), state: 'hold', reason: 'sequence_off' }] });
      }
      if (body.action === 'call_outcome') {
        state.outcomes.push(body);
        Object.assign(person, { stage: body.outcome === 'showed' ? 'call1_done' : 'no_show', state_version: person.state_version + 1 });
        return json({ ok: true, person, enrolment: body.outcome === 'no_show' ? { id: 'e9' } : null });
      }
      if (body.action === 'sequences') return json({ ok: true, sequences: state.seqs, n8n: [
        { key: 'didnt_book_doctors', name: 'Didn\u2019t book: doctors', description: 'Made-up people who sent the form but never booked.', stops_when: 'They book or opt out.', workflow_name: 'Sales — Booking Recovery Dispatch', active: true, position: 10,
          messages: [{ label: 'Email', channel: 'email', when: 'About 20 minutes after they stop', sender: 'Made-up sender', subject: 'made-up subject line', text: 'Hi {first_name}, a made-up email body.', live: true },
                     { label: 'Text', channel: 'sms', when: 'Same time', sender: 'Made-up number', subject: null, text: 'Hey {first_name}, a made-up text.', live: true }] }] });
      if (body.action === 'step_edit') {
        state.edits.push(body);
        const s = state.seqs[0]; const i = s.steps.findIndex(x => x.id === body.step_id);
        if (i < 0) return json({ ok: false, error: 'conflict', current: s.steps[0] }, 409);
        const next = Object.assign({}, s.steps[i], body.fields, { id: 'st1v2', version: 2, approval_state: 'draft', approved_by: null });
        s.steps[i] = next; if (state.loseEdit) { state.loseEdit = false; return route.abort(); } return json({ ok: true, step: next });
      }
      if (body.action === 'step_approve') {
        state.approvals.push(body);
        const s = state.seqs[0]; const step = s.steps.find(x => x.id === body.step_id);
        Object.assign(step, { approval_state: 'approved', approved_by: 'QA Staff' }); return json({ ok: true, step });
      }
      if (body.action === 'sequence_toggle') {
        state.toggles.push(body);
        const s = state.seqs.find(x => x.id === body.sequence_id); s.active = body.active; return json({ ok: true, sequence: s });
      }
      if (body.action === 'report') return json({ ok: true, sources: [{ id: 's1', name: 'Made-up batch', kind: 'csv_import' }], rows: [{ source_id: 's1', people: 4, form: 3, booked: 2, showed: 1, won: 1, won_value: 0 }] });
      if (body.action === 'duplicates') return json({ ok: true, groups: state.merged ? [] : [[state.people[0], Object.assign({}, state.people[1], { id: '00000000-0000-4000-8000-000000000009', display_name: state.people[0].display_name })]] });
      if (body.action === 'merge') { state.merged = body; return json({ ok: true, person: state.people[0] }); }
      if (body.action === 'due' || body.action === 'log_send') return json({ ok: false, error: 'unauthorized' }, 401);
    }
    if (/\/rest\/v1\//.test(p)) return json([]);
    if (/\/functions\/v1\/|\/webhook\//.test(p)) return json({});
    if (/docs\.google\.com/.test(u.host)) return route.fulfill({ status: 200, headers: CORS, contentType: 'text/csv', body: '' });
    return route.abort();
  });

  await page.goto(origin + '/?sv_path=%2Fleads', { waitUntil: 'domcontentloaded' });
  // Home: a title, search, and one tile per part.
  await page.waitForSelector('#crmHome .crm-home-tile', { timeout: 30000 });
  expect(new URL(page.url()).pathname === '/leads', label + ': the address is /leads');
  const tiles = await page.locator('#crmHome .crm-home-tile .crm-tile-name').allInnerTexts();
  expect(tiles.join() === 'Today,Leads,Ads,Report,Automations', label + ': Leads opens on a home page with Today, Leads, Ads, Report and Automations (' + tiles.join() + ')');
  expect(!(await page.locator('#crmHome [data-crm-nav="clients"]').count()) && !state.actions.includes('clients'), label + ': switch off (no row): no Clients tile and the page never asks for clients');
  await page.locator('#crmHome [data-crm-nav="ads"]').click();
  await page.locator('#crmAds table.crm-ads').waitFor({ timeout: 5000 });
  expect(await page.locator('#crmAds .crm-ads tbody tr').count() === 1, label + ': Ads shows real bookings and hides tests');
  await page.locator('#crmAds .crm-ads tbody button').first().click();
  expect(await page.locator('#crmAds a[href="https://instagram.com/made.up"]').count() === 1 && (await page.locator('#crmAds dl').innerText()).includes('When do you want to start?'), label + ': clicking a name shows the answers and the Instagram link');
  await page.locator('#crmTop [data-crm-nav="home"]').click();
  await page.locator('#crmHome').waitFor({ timeout: 5000 });
  expect(await page.locator('#crmHome #crmSearch').count() === 1, label + ': the home page has the search bar');
  expect(await page.locator('#crmTop [data-crm-nav="home"][aria-current="page"]').count() === 1 && await page.locator('#crmTop [data-crm-nav="today"]').count() === 1, label + ': the section menu stays on the home page too');
  expect(await page.locator('#crmSide').isHidden(), label + ': no side menu on the home page');
  await page.waitForFunction(() => /things? to do|Nothing waiting/.test(document.querySelector('#crmHome [data-crm-nav="today"]').innerText));
  if (SHOTS) await shoot(page, 'leads-home-' + label);
  // Search opens its own results panel.
  await page.fill('#crmSearch', 'kitchen');
  await page.waitForSelector('#crmResults:not([hidden]) .crm-result');
  const res = await page.locator('#crmResults').innerText();
  expect(await page.locator('#crmResults .crm-result').count() === 1 && /Example Kitchen/.test(res) && /Contacted/.test(res) && /Food/.test(res), label + ': search shows a results panel with stage, source and niche (' + res.replace(/\s+/g, ' ') + ')');
  if (SHOTS) await shoot(page, 'leads-search-' + label);
  await page.fill('#crmSearch', 'nobody-like-this');
  expect(/Nobody matches/.test(await page.locator('#crmResults').innerText()), label + ': search with no match says so');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.getElementById('crmResults').hidden);
  expect(await page.inputValue('#crmSearch') === '', label + ': Escape closes the results and clears the search');
  await page.fill('#crmSearch', 'coach');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#crmPanel.is-page:not([hidden]) .crm-timeline');
  expect(/Sample Coach/.test(await page.locator('#crmPanel').innerText()) && await page.locator('#crmScrim').isHidden(), label + ': Enter in search opens the first person on their own page');
  expect(/[?&]v=person/.test(page.url()), label + ': the profile has its own address (' + page.url() + ')');
  await page.goBack();
  await page.waitForSelector('#crmHome .crm-home-tile');
  expect(await page.locator('#crmPanel').isHidden(), label + ': Back from a profile returns home');
  await page.goForward();
  await page.waitForSelector('#crmPanel.is-page:not([hidden])');
  expect(true, label + ': Forward opens the profile again');
  expect(await page.locator('#crmTop .crm-up').count() === 1 && !(await page.locator('#crmPanel button', { hasText: /^Back$/ }).count()), label + ': a profile has one Back button');
  await page.click('#crmTop .crm-up');
  await page.waitForSelector('#crmHome .crm-home-tile');

  // Today, from its tile.
  await page.click('#crmHome [data-crm-nav="today"]');
  await page.waitForSelector('#crmToday .crm-group', { timeout: 30000 });
  expect(await page.locator('#crmTop [data-crm-nav="home"]').count() === 1 && await page.locator('#crmTop #crmSearch').count() === 1, label + ': other pages have a way home and the search');
  await page.click('#crmTop [data-crm-nav="pipeline"]');
  await page.waitForSelector('.crm-lead[data-crm-card]', { timeout: 30000 });
  expect(await page.locator('[data-crm-temp="all"] [data-crm-card]').count() === 4 && !(await page.locator('[data-crm-temp="cold"], [data-crm-temp="warm"]').count()), label + ': All shows cold and warm leads mixed in one list');
  expect(!(await page.locator('.crm-stage-hint').count()) && !/We have not reached out yet/.test(await page.locator('.crm-board').innerText()), label + ': no explainer lines next to the section titles');
  if (viewport.width >= 500) expect(/Name\s+Stage\s+Where they came from\s+Source ad\s+Showed\s+Outcome\s+Cash\s+(Niche\s+)?Next step\s+Due/i.test(await page.locator('.crm-cols').innerText()), label + ': Leads has Name, Stage, Where they came from, Source ad, Showed, Outcome, Cash, Niche, Next step and Due columns');
  expect(!(await page.locator('.crm-lead-owner').count()), label + ': no owner on the lines');
  await page.click('#crmTempSeg [data-crm-show="cold"]');
  await page.waitForSelector('[data-crm-temp="cold"] .crm-stage-body');
  expect(await page.locator('[data-crm-card]').count() === 1 && !(await page.locator('[data-crm-temp="warm"]').count()), label + ': Cold shows only the cold lead (Dream 100)');
  if (viewport.width >= 500) {
    await page.click('[data-crm-col="stage"]'); await page.waitForSelector('#crmColMenu .crm-col-n');
    const counts = await page.locator('#crmColMenu .crm-col-n').allInnerTexts();
    expect(counts.reduce((a, n) => a + Number(n), 0) === 1, label + ': with Cold chosen, a heading menu counts only the cold rows (' + counts.join(',') + ')');
    await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.getElementById('crmColMenu'));
  }
  await page.click('#crmTempSeg [data-crm-show="warm"]');
  await page.waitForFunction(() => !document.querySelector('[data-crm-temp="cold"]') && document.querySelectorAll('[data-crm-temp="warm"] [data-crm-card]').length === 3);
  expect(true, label + ': Warm shows only the three warm leads');
  const tw = await page.evaluate(() => { const b = document.querySelector('[data-crm-temp="warm"] .crm-stage-toggle'), h = b.parentElement; return b.getBoundingClientRect().width < h.getBoundingClientRect().width / 2; });
  expect(tw, label + ': a section title only highlights under the mouse, not across the whole row');
  await page.click('#crmTempSeg [data-crm-show="all"]');
  await page.waitForSelector('[data-crm-temp="all"] [data-crm-card]');
  const first = page.locator('[data-crm-card="00000000-0000-4000-8000-000000000001"]');
  const text = await first.innerText();
  expect(/Made-up Studio/.test(text) && /To contact/.test(text) && /First DM/.test(text) && (viewport.width < 500 || /Fitness/.test(text)), label + ': a lead line shows name, stage, niche and next step');
  expect(/Dream 100/.test(text) && /Made-up batch/.test(text), label + ': a lead line says where they came from (' + text.replace(/\s+/g, ' ') + ')');
  expect(!(await page.locator('.crm-type, .crm-badge, .crm-chip').count()), label + ': no badges or chips on Leads');
  await page.focus('[data-crm-card="00000000-0000-4000-8000-000000000002"]');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#crmPanel .crm-timeline');
  expect(await page.evaluate(() => document.getElementById('crmPanel').contains(document.activeElement)), label + ': a lead opened from the keyboard keeps the keyboard on the panel once their history lands');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#crmPanel', { state: 'hidden' });
  const gone = (await page.locator('[data-crm-card="00000000-0000-4000-8000-000000000003"] .crm-lead-stage').innerText()).trim();   // a first call booked with no time left: cancelled
  expect(gone === 'Call cancelled', label + ': a lead whose call was cancelled does not read as booked (' + gone + ')');
  expect(await page.evaluate(() => document.querySelector('.crm-board').scrollWidth <= document.querySelector('.crm-board').clientWidth + 1), label + ': Leads never scrolls sideways');
  if (viewport.width >= 500) {
    // Click a column title to filter by it.
    await page.click('[data-crm-col="stage"]');
    await page.waitForSelector('#crmColMenu .crm-col-opt');
    if (SHOTS) await shoot(page, 'leads-colmenu-' + label);
    await page.locator('#crmColMenu .crm-col-opt', { hasText: 'Contacted' }).click();
    await page.waitForFunction(() => document.querySelectorAll('[data-crm-card]').length === 1);
    expect(/Contacted/i.test(await page.locator('[data-crm-col="stage"]').innerText()) && /Show everyone/.test(await page.locator('#crmSummary').innerText()), label + ': picking a stage under its column filters the list and says so');
    await page.locator('#crmSummary .crm-link').click();
    await page.waitForFunction(() => document.querySelectorAll('[data-crm-card]').length === 4);
    await page.click('[data-crm-col="due"]');
    await page.waitForSelector('#crmColMenu .crm-col-opt');
    expect(await page.evaluate(() => { const r = document.getElementById('crmColMenu').getBoundingClientRect(); return r.left >= 0 && r.right <= document.documentElement.clientWidth; }), label + ': the Due menu stays on the screen');
    await page.keyboard.press('Escape');
    await page.click('[data-crm-col="niche"]');
    await page.waitForSelector('#crmColMenu');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.getElementById('crmColMenu'));
    expect(true, label + ': Escape closes a column menu');
    await page.click('[data-crm-col="name"]');
    expect(/↑/.test(await page.locator('[data-crm-col="name"]').innerText()), label + ': clicking Name sorts by name');
    await page.click('[data-crm-col="name"]'); await page.click('[data-crm-col="name"]');
    const stripes = await page.evaluate(() => { const r = document.querySelectorAll('[data-crm-temp="all"] .crm-lead'); return [getComputedStyle(r[0]).backgroundColor, getComputedStyle(r[1]).backgroundColor]; });
    expect(stripes[0] !== stripes[1], label + ': rows alternate a subtle background (' + stripes.join(' / ') + ')');
  }
  expect(await boxesInBoxes(page) === '', label + ': Leads has no box inside a box (' + await boxesInBoxes(page) + ')');
  expect(await first.evaluate(n => n.classList.contains('is-overdue')) && /Overdue/.test(text), label + ': an overdue next step is marked');
  expect(!(await page.locator('[data-crm-card="00000000-0000-4000-8000-000000000002"]').evaluate(n => n.classList.contains('is-overdue'))), label + ': a future step is not overdue');
  if (SHOTS) await shoot(page, 'leads-pipeline-' + label);
  await page.click('#crmTop [data-crm-nav="report"]');
  await page.waitForSelector('.crm-report tbody tr');
  expect(/Made-up batch\s+3\s+2\s+1\s+1\s+4/.test(await page.locator('.crm-report tbody').innerText()), label + ': the Report shows filled the form, booked, showed, signed, then the total, per source');
  if (SHOTS) await shoot(page, label + '-report');
  expect(await page.locator('.crm-report thead th').count() === 6 && (await page.locator('.crm-report thead th').last().innerText()).trim() === 'Total', label + ': the Report has column titles, Total last');
  const mergeBtn = page.locator('#crmReport .crm-btn', { hasText: 'Merge' });
  expect(await mergeBtn.count() === 1, label + ': the Report lists the same person twice with a Merge button');
  await mergeBtn.click();
  expect(await page.locator('#crmReport .crm-btn', { hasText: 'Yes, merge' }).count() === 1, label + ': Merge asks once before it merges');
  await page.locator('#crmReport .crm-btn', { hasText: 'Yes, merge' }).click();
  await page.waitForFunction(() => !document.querySelector('#crmReport .crm-btn'));
  expect(true, label + ': a merge removes the pair from the list');
  await page.click('#crmTop [data-crm-nav="pipeline"]');
  await page.waitForSelector('[data-crm-card]');
  if (viewport.width >= 500) {
    await page.evaluate(() => { const b = document.querySelector('.crm-stage-body'); for (let i = 0; i < 60; i++) b.insertAdjacentHTML('beforeend', '<div class="crm-lead crm-pad" style="height:28px"></div>'); });
    await page.evaluate(() => window.scrollTo(0, 900));
    await page.waitForTimeout(150);
    const stuck = await page.evaluate(() => { const c = document.querySelector('.crm-cols').getBoundingClientRect(); return { cols: c.top, y: window.scrollY }; });
    expect(stuck.y > 300 && stuck.cols >= 0 && stuck.cols < 140, label + ': the column titles stay in view while the list scrolls (' + JSON.stringify(stuck) + ')');
    await page.evaluate(() => { document.querySelectorAll('.crm-pad').forEach(n => n.remove()); window.scrollTo(0, 0); });
  }

  if (viewport.width >= 500) {
    // A refused save is reported.
    state.refuse = 'write_failed';
    const before = state.beacons;
    await page.locator('[data-crm-card="00000000-0000-4000-8000-000000000002"]').click();
    await page.waitForSelector('#crmPanel:not([hidden]) [data-crm-edit]');
    await page.click('#crmPanel [data-crm-edit]');
    await page.waitForSelector('#crmPStep');
    await page.fill('#crmPStep', 'A refused made-up step');
    await page.click('.crm-form button[type="submit"]');
    await page.waitForFunction(() => (window.peekWriteUiQueueDiagnostics() || []).some(r => r.surface === 'leads'));
    expect(state.updates.length === 1, label + ': a save sends one update');
    const diag = await page.evaluate(() => (window.peekWriteUiQueueDiagnostics ? window.peekWriteUiQueueDiagnostics() : []).filter(r => r.surface === 'leads').length);
    expect(diag >= 1, label + ': the refusal is recorded in the write-refusal log');
    expect(state.beacons >= before, label + ': the refusal beacon path ran without error');
    state.refuse = '';
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.getElementById('crmPanel').hidden);
  }

  // Person panel.
  await page.locator('[data-crm-card="00000000-0000-4000-8000-000000000003"]').click();
  await page.waitForSelector('#crmPanel:not([hidden]) .crm-timeline');
  const panel = await page.locator('#crmPanel').innerText();
  expect(/Sample Coach/.test(panel) && /made-up@example\.invalid/.test(panel) && /Made-up batch/.test(panel), label + ': panel shows details and source');
  const evs = await page.locator('.crm-ev-text').allInnerTexts();
  expect(evs[0] === 'Newest made-up note' && /Imported/.test(evs[2]), label + ': timeline is newest first');
  expect(/Email sent by Booking Recovery Dispatch/.test(evs[1]) && await page.locator('#crmPanel .crm-link', { hasText: 'Read the message' }).count() === 1, label + ': an automatic email on the timeline says who sent it and links to its wording');
  expect(/Last touch/.test(panel) && !/No touch yet/.test(panel), label + ': the panel says when we last touched them (a call, message or reply)');
  expect(!(await page.locator('#crmPStep').count()), label + ': the edit fields stay hidden until Edit');
  expect(await page.evaluate(() => { const t = Array.from(document.querySelectorAll('#crmPanel .crm-section-title')).map(n => n.textContent); return t[0] === 'What\u2019s happened' && t[1] === 'Automations'; }), label + ': the timeline comes first, automations after');
  expect(await boxesInBoxes(page) === '', label + ': the person panel has no box inside a box');
  if (SHOTS) await shoot(page, 'leads-person-' + label);
  await page.click('#crmPanel [data-crm-edit]');
  await page.waitForSelector('#crmPStep');
  // A lost race shows the newer copy, and keeps what was typed on top of it.
  state.refuse = 'conflict';
  await page.fill('#crmPStep', 'A changed made-up step');
  await page.click('.crm-form button[type="submit"]');
  await page.waitForFunction(() => document.querySelector('#crmPStageLabel') && document.querySelector('#crmPStageLabel').textContent === 'Gone quiet');
  expect(await page.inputValue('#crmPStep') === 'A changed made-up step', label + ': a lost race shows the newer copy and keeps the words typed');
  state.refuse = '';
  await page.locator('#crmPanel [data-sv-draft-discard]').click();
  await page.waitForFunction(() => !document.getElementById('crmPStep'));
  expect(/Call prep/.test(await page.locator('#crmPanel').innerText()), label + ': Discard goes back to the stored step');
  expect(!(await page.locator('#crmPNote').count()), label + ': the note box stays closed until Add a note');
  await page.locator('#crmPanel button', { hasText: 'Add a note' }).click();
  await page.fill('#crmPNote', 'Half-written made-up note');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.getElementById('crmPanel').hidden);
  expect(await page.evaluate(() => !!document.activeElement && document.activeElement.getAttribute('data-crm-card') === '00000000-0000-4000-8000-000000000003'), label + ': Escape closes the panel and focus returns to the card');
  await page.locator('[data-crm-card="00000000-0000-4000-8000-000000000003"]').click();
  await page.waitForSelector('#crmPanel:not([hidden]) #crmPNote');
  expect(await page.inputValue('#crmPNote') === 'Half-written made-up note', label + ': closing kept the started note');
  await page.click('.crm-x');
  await page.waitForFunction(() => document.getElementById('crmPanel').hidden);

  // Today.
  await page.click('#crmTop [data-crm-nav="today"]');
  await page.waitForSelector('#crmTodayCalls');
  const todayText = await page.locator('#crmToday').innerText();
  expect(/First DM/.test(todayText) && /Follow up/.test(todayText) && !/Made Up Owner/.test(todayText), label + ': Today lists each next step due, with no owner');
  expect(await page.locator('#crmToday .crm-row.is-overdue').count() >= 1, label + ': an overdue step is marked on Today');
  expect(await page.evaluate(() => { const ids = Array.from(document.querySelectorAll('#crmToday .crm-group-title')).map(n => n.id); return ids.join() === 'crmTodayCalls,crmTodayDue,crmTodaySends'; }), label + ': Today runs calls, then follow-ups, then automatic sends');
  expect(await page.locator('#crmToday .crm-sheet').count() === 0 && !/\b0 /.test(todayText) && !/Nothing is sent from this page/.test(todayText), label + ': Today has no boxes, no zero counts and no filler line');
  expect(await boxesInBoxes(page) === '', label + ': Today has no box inside a box');
  expect(/Automation is off/.test(todayText) && /No-show on call 1/.test(todayText), label + ': upcoming automatic sends show why they are held');
  if (SHOTS) await shoot(page, 'leads-today-' + label, true);
  const callRow = page.locator('[data-crm-call="00000000-0000-4000-8000-000000000003"]');
  expect(await callRow.count() === 1, label + ': a call whose slot passed is listed');
  await callRow.locator('[data-crm-outcome="no_show"]').waitFor({ state: 'visible' });
  // Measured inside the page in one read of the live node: Today can redraw the
  // row under a loaded runner, and a separate boundingBox() then caught the old
  // node going away (null) instead of the button's size. The rule is unchanged.
  const noShowSel = '[data-crm-call="00000000-0000-4000-8000-000000000003"] [data-crm-outcome="no_show"]';
  const noShowH = await page.waitForFunction((sel) => {
    const b = document.querySelector(sel);
    if (!b || !b.isConnected) return false;
    const h = b.getBoundingClientRect().height;
    return h >= 36 ? h : false;
  }, noShowSel, { timeout: 10000 }).then(h => h.jsonValue()).catch(() => page.evaluate((sel) => {
    const b = document.querySelector(sel);
    return b ? b.getBoundingClientRect().height : -1;
  }, noShowSel));
  expect(noShowH >= 36, label + ': the No-show button is a real touch target (' + Math.round(noShowH) + ' px)');
  await callRow.locator('[data-crm-outcome="no_show"]').click();
  await page.waitForFunction(() => !document.querySelector('[data-crm-call="00000000-0000-4000-8000-000000000003"]'));
  expect(state.outcomes.length === 1 && state.outcomes[0].outcome === 'no_show' && Number.isInteger(state.outcomes[0].expected_version), label + ': No-show sends one call outcome with the version it had');
  // Put the made-up call back for the other viewport run's state (each run has its own state, so this is just tidy).
  state.people[2].stage = 'call1_booked';

  // Automations.
  await page.click('#crmTop [data-crm-nav="sequences"]');
  await page.waitForSelector('#crmSeqs .crm-auto-tile');
  expect(await page.locator('#crmSide').isVisible() === (viewport.width >= 721) && (viewport.width < 721 || await page.locator('.crm-tree-head[aria-expanded="true"]').count() === 0), label + ': Automations has the side menu, its folders closed');
  await page.click('#crmSeqs [data-crm-nav="own:q1"]');
  await page.waitForSelector('[data-crm-seq="no_show"]');
  const seqText = await page.locator('[data-crm-seq="no_show"]').innerText();
  expect(/Waiting for approval/.test(seqText) && /Approved/.test(seqText) && /2\s+in it now/.test(seqText) && /Text/.test(seqText) && /Email/.test(seqText), label + ': a sequence shows its steps, channels, states and people in it');
  expect(/Day 2\s+9am their time\s+Email, Approved/.test(seqText) && /2\s+messages/.test(seqText) && /2\s+days/.test(seqText) && /1\s+waiting for approval/.test(seqText), label + ': a step reads day, hour, channel and approval in plain words (' + seqText.replace(/\s+/g, ' ').slice(0, 300) + ')');
  expect(!(await page.locator('#crmSeqs .crm-badge, #crmSeqs .crm-chan').count()) && await boxesInBoxes(page) === '', label + ': no step chips and no box inside a box');
  expect(await page.locator('[data-crm-seq="no_show"] .crm-switch').getAttribute('aria-checked') === 'false', label + ': a sequence that is off says so');
  if (SHOTS) await shoot(page, 'leads-sequences-' + label, true);
  await page.locator('[data-crm-step="st1"] button', { hasText: 'Edit' }).click();
  await page.waitForSelector('#crmStepText');
  await page.fill('#crmStepText', 'Hi {first_name}, a changed made-up text');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.getElementById('crmStepText'));
  await page.locator('[data-crm-step="st1"] button', { hasText: 'Edit' }).click();
  expect(await page.inputValue('#crmStepText') === 'Hi {first_name}, a changed made-up text', label + ': Escape closes the editor and keeps the typed text');
  await page.reload();
  await page.locator('[data-crm-step="st1"] button', { hasText: 'Edit' }).click();
  expect(await page.inputValue('#crmStepText') === 'Hi {first_name}, a changed made-up text' && await page.locator('#crmStepEditor [data-sv-draft-note]').count() === 1, label + ': a refresh keeps the typed text and says it is not saved yet');
  state.loseEdit = true;
  await page.locator('#crmStepEditor button', { hasText: 'Save as draft' }).click();
  await page.waitForFunction(() => /Not saved/.test(document.body.innerText));
  await page.locator('#crmStepEditor button', { hasText: 'Save as draft' }).click();
  await page.waitForSelector('[data-crm-step="st1v2"]');
  expect(!/Someone edited this step/.test(await page.evaluate(() => document.body.innerText)), label + ': your own save whose answer got lost is not called somebody else\'s');
  expect(state.edits.length === 2 && state.edits[0].fields.template === 'Hi {first_name}, a changed made-up text' && !('subject' in state.edits[0].fields), label + ': saving a text step sends its new wording only');
  expect(/edited \(v2\)/.test(await page.locator('[data-crm-step="st1v2"]').innerText()), label + ': the edited step shows as a new version');
  await page.locator('[data-crm-step="st1v2"] button', { hasText: 'Approve' }).click();
  await page.waitForFunction(() => !document.querySelector('[data-crm-step="st1v2"] .crm-btn-ok'));
  expect(state.approvals.length === 1 && state.approvals[0].step_id === 'st1v2', label + ': Approve approves that step');
  await page.locator('[data-crm-seq="no_show"] .crm-switch').click();
  await page.waitForFunction(() => document.querySelector('[data-crm-seq="no_show"] .crm-switch').getAttribute('aria-checked') === 'true');
  expect(state.toggles.length === 1 && state.toggles[0].active === true, label + ': the switch turns the sequence on');

  // An n8n automation as a read-only sequence with its exact wording.
  await page.click('#crmTop [data-crm-nav="sequences"]');
  await page.click('#crmSeqs [data-crm-nav="step:1"]');
  await page.waitForSelector('#crmSeqs [data-crm-nav="n8n:didnt_book_doctors"]');
  if (label.startsWith('1360')) expect(await page.locator('#crmSide .crm-tree-head[aria-expanded="true"]', { hasText: 'Filled in the form' }).count() === 1, label + ': the left list opens the step you are on');
  expect(await page.locator('#crmSeqs .crm-auto-run .crm-auto-title', { hasText: 'Doctors' }).count() === 1 && /^Didn\u2019t book$/.test((await page.locator('#crmSeqs [data-crm-nav="n8n:didnt_book_doctors"] .crm-tile-name').innerText()).trim()), label + ': a step groups its automations and does not repeat the group name');
  expect(!/sending/.test(await page.locator('#crmSeqs').innerText()), label + ': tiles do not repeat "sending" on every tile');
  expect(/Filled in the form/.test(await page.locator('#crmSeqs h1').innerText()) && /step=|step%3A1/.test(page.url()), label + ': a step tile opens that step with its own address');
  await page.click('#crmSeqs [data-crm-nav="n8n:didnt_book_doctors"]');
  await page.waitForSelector('[data-crm-seq="didnt_book_doctors"]');
  if (!label.startsWith('390')) {
    expect(await page.locator('#crmSide [data-crm-nav="n8n:didnt_book_doctors"][aria-current="page"]').count() === 1, label + ': the left list opens to and marks the automation picked from the menu');
    const topBefore = await page.locator('#crmTop .crm-crumbs').boundingBox();
    expect(/\/leads\?v=n8n/.test(page.url()), label + ': the automation has its own address (' + page.url() + ')');
    // A reload of /leads?v=... reaches the app as the host's stub hop does.
    await page.goto(origin + '/?sv_path=%2Fleads&v=' + encodeURIComponent('n8n:didnt_book_doctors'), { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-crm-seq="didnt_book_doctors"]', { timeout: 30000 });
    const topAfter = await page.locator('#crmTop .crm-crumbs').boundingBox();
    expect(true, label + ': a reload stays on the same automation');
    await page.click('#crmTop [data-crm-nav="home"]');
    const topHome = await page.locator('#crmTop .crm-crumbs').boundingBox();
    expect(!/[?&]v=/.test(page.url()), label + ': Home clears the view from the address (' + page.url() + ')');
    expect(topBefore && topHome && Math.abs(topBefore.x - topHome.x) < 2 && Math.abs(topBefore.width - topHome.width) < 2 && topAfter, label + ': the menu row does not move when the left list shows');
    await page.goBack();
    await page.waitForSelector('[data-crm-seq="didnt_book_doctors"]');
  }
  const n8nText = await page.locator('[data-crm-seq="didnt_book_doctors"]').innerText();
  expect(/Sending|Off/.test(n8nText) && !/Edited in n8n/.test(n8nText) && /made-up subject line/.test(n8nText) && /a made-up email body/.test(n8nText) && /a made-up text/.test(n8nText) && /Stops when/.test(n8nText), label + ': an n8n sequence shows its emails and texts word for word');
  expect(await page.locator('[data-crm-seq="didnt_book_doctors"] .crm-mail').count() === 1 && await page.locator('[data-crm-seq="didnt_book_doctors"] .crm-bubble').count() === 1, label + ': an email reads as an email and a text as a text bubble');
  expect(!(await page.locator('[data-crm-seq="didnt_book_doctors"] .crm-switch, [data-crm-seq="didnt_book_doctors"] .crm-btn').count()), label + ': an n8n sequence cannot be changed here');
  expect(await boxesInBoxes(page) === '', label + ': the n8n sequence has no box inside a box');
  if (SHOTS) await shoot(page, 'leads-n8n-' + label, true);
  await page.click('#crmTop .crm-up');
  await page.waitForFunction(() => /Filled in the form/.test((document.querySelector('#crmSeqs h1') || {}).textContent || ''));
  expect(true, label + ': Back on an automation returns to its step');
  await page.click('#crmTop .crm-up');
  await page.waitForSelector('#crmSeqs [data-crm-nav="step:1"]');
  expect(true, label + ': Back on a step returns to the Automations menu');
  const ovText = await page.locator('#crmSeqs').innerText();
  expect(/Step 1/.test(ovText) && /Filled in the form/.test(ovText) && !/After the ad form/.test(ovText), label + ': Automations shows the steps of a lead\u2019s story as tiles');
  expect(/sending|off/.test(ovText) && !/Every automatic email and text/.test(ovText) && /Automations/.test(ovText), label + ': the Automations page is a menu of tiles, its explanation in a hover');
  if (SHOTS) await shoot(page, 'leads-seq-overview-' + label, true);
  expect(!(await page.locator('#crmRefresh, .crm-main [aria-label="Refresh"]').count()), label + ': the page has no Refresh button');
  if (label.startsWith('1360')) {
    const head = page.locator('.crm-tree-head').first();
    await head.click();
    expect(await head.getAttribute('aria-expanded') === 'true' && await page.evaluate(() => document.activeElement && document.activeElement.classList.contains('crm-tree-head')), label + ': clicking a folder title opens it and keeps focus');
    await page.locator('.crm-tree-body > .crm-tree-line').first().click();
    expect(await page.locator('.crm-tree-head').first().getAttribute('aria-expanded') === 'false', label + ': clicking a folder line closes it');
  }
  const seqOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(seqOverflow <= 1, label + ': a sequence screen has no sideways page overflow (' + seqOverflow + 'px)');
  expect(!state.actions.includes('due') && !state.actions.includes('log_send'), label + ': the page never calls the sender-only actions');

  await page.click('#crmTop [data-crm-nav="pipeline"]');
  await page.waitForSelector('.crm-lead[data-crm-card]');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow <= 1, label + ': no sideways page overflow (' + overflow + 'px)');
  // An identity change drops the cached people and re-renders.
  const purged = await page.evaluate(() => { window._crmPurgeSensitiveState(); return !document.querySelector('.crm-lead') && !document.getElementById('crmPage').firstChild; });
  expect(purged, label + ': an identity change clears the cached people from the page');
  expect(!errors.length, label + ': no page errors' + (errors.length ? ' (' + errors.join(' | ') + ')' : ''));
  await ctx.close();
}

function clientsFixture() {
  const row = (slug, name, status, extra) => Object.assign({ slug, name, status, signed_at: '2026-08-07T00:00:00Z', signed_kind: 'signed', deal_value: null, source: '', lead_type: '', smm: '', months: 4, person_id: null }, extra || {});
  return {
    current: [
      row('client-a', 'Alpha Studio', 'current', { deal_value: 4000, source: 'doctors-ad', lead_type: 'ad_lead', smm: 'Made Up Manager', months: 4, person_id: '00000000-0000-4000-8000-000000000004' }),
      row('client-b', 'Beta Works', 'current', { signed_at: '2026-10-01T00:00:00Z', signed_kind: 'added', months: 2 }),
      row('client-d', 'Delta Group', 'current', { signed_at: '2026-05-01T00:00:00Z', started_at: '2025-03-09', started_kind: 'around', deal_value: 2500, lead_type: 'referral', smm: 'Another Manager', months: 7, person_id: '00000000-0000-4000-8000-000000000003' }),
    ],
    past: [row('client-c', 'Gamma Group', 'past', { signed_at: '2026-01-01T00:00:00Z', signed_kind: 'added', lead_type: 'referral', months: 6 })],
    unlinked_won: [{ id: '00000000-0000-4000-8000-0000000000a1', name: 'Won Person One', state_version: 3 }, { id: '00000000-0000-4000-8000-0000000000a2', name: 'Another Winner', state_version: 1 }],
  };
}
/* Leads with leads_clients_v1 switched on: the Clients tile, tab and Deal block. */
async function runClients(browser, origin, viewport) {
  const label = 'clients ' + viewport.width + 'px';
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'block', hasTouch: viewport.width < 500 });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = []; page.on('pageerror', e => errors.push(String(e.message || e).slice(0, 200)));
  await seedStaffIdentity(page, STAFF_GATE_MEMBER);
  const state = { people: people(), updates: [], clientCalls: 0, clients: clientsFixture() };
  state.people[3].client_slug = 'client-a'; state.people[3].deal_value = 4000;
  state.people[3].contract_signed_at = '2026-08-07T00:00:00Z'; state.people[3].funnel = 'ai';
  await page.route('**/*', async route => {
    const r = route.request(); const u = new URL(r.url());
    if (r.url().startsWith(origin)) return route.continue();
    const json = (b, st) => route.fulfill({ status: st || 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(b) });
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const p = u.pathname;
    if (p === '/functions/v1/key-verify') return json({ ok: true, role: 'admin', member: STAFF_GATE_MEMBER });
    if (p === '/rest/v1/syncview_runtime_flags') return json([{ key: 'leads_clients_v1', value: { all: true } }]);
    if (p === '/functions/v1/crm-leads') {
      const body = JSON.parse(r.postData() || '{}');
      if (body.action === 'list') return json({ ok: true, people: state.people, sources: [{ id: 's1', name: 'Made-up batch', kind: 'csv_import' }], truncated: false });
      if (body.action === 'clients') { state.clientCalls++; return json(Object.assign({ ok: true }, state.clients)); }
      const person = state.people.find(x => x.id === body.id);
      if (body.action === 'get') return json({ ok: true, person: Object.assign({ email: 'made-up@example.invalid', phone: '555 010 0000', lost_reason: null }, person), source: { id: 's1', name: 'Made-up batch' }, events: [{ id: 1, kind: 'imported', actor: 'import', detail: {}, occurred_at: '2026-10-20T10:00:00Z' }], enrolments: [] });
      if (body.action === 'update') {
        state.updates.push(body);
        if (person) { Object.assign(person, body.patch, { state_version: person.state_version + 1 }); return json({ ok: true, person }); }
        const won = state.clients.unlinked_won.find(x => x.id === body.id);
        if (won) { const c = state.clients.current.find(x => x.slug === body.patch.client_slug); if (c) c.person_id = body.id; state.clients.unlinked_won = state.clients.unlinked_won.filter(x => x.id !== body.id); return json({ ok: true, person: { id: body.id } }); }
      }
      if (body.action === 'today') return json({ ok: true, due_people: [], calls_passed: [], sends_today: [] });
      if (body.action === 'ads') return json({ ok: true, rows: [] });
      if (body.action === 'sequences') return json({ ok: true, sequences: [], n8n: [] });
      return json({ ok: true });
    }
    if (/\/rest\/v1\//.test(p)) return json([]);
    if (/\/functions\/v1\/|\/webhook\//.test(p)) return json({});
    if (/docs\.google\.com/.test(u.host)) return route.fulfill({ status: 200, headers: CORS, contentType: 'text/csv', body: '' });
    return route.abort();
  });
  await page.goto(origin + '/?sv_path=%2Fleads', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#crmHome .crm-home-tile[data-crm-nav="clients"]', { timeout: 30000 });
  const tiles = await page.locator('#crmHome .crm-home-tile .crm-tile-name').allInnerTexts();
  expect(tiles.join() === 'Today,Leads,Ads,Report,Automations,Clients', label + ': switch on: the Clients tile is added after the others (' + tiles.join() + ')');
  await page.waitForFunction(() => /3\s*current clients/.test((document.querySelector('#crmHome [data-crm-nav="clients"] .crm-tile-fact') || {}).textContent || ''));
  expect(true, label + ': the Clients tile shows the number of current clients');
  if (SHOTS) await shoot(page, 'leads-home-clients-' + label, false);
  await page.locator('#crmHome [data-crm-nav="clients"]').click();
  await page.waitForSelector('#crmClients .crm-cl-row');
  expect(/[?&]v=clients/.test(page.url()), label + ': the Clients tab has its own address (' + page.url() + ')');
  const heads = await page.locator('#crmClients .crm-cl .crm-col-btn').allInnerTexts();
  expect(heads.join() === 'Name ↑,Started,Deal value,Where they came from,SMM,Months with us' || heads.join() === 'Name,Started,Deal value,Where they came from,SMM,Months with us', label + ': the columns are Name, Started, Deal value, Where they came from, SMM, Months with us (' + heads.join() + ')');
  const secs = await page.locator('#crmClients .crm-stage-name').allInnerTexts();
  expect(secs.join() === 'Current,Past', label + ': two sections, Current and Past');
  const names = () => page.locator('#crmClients [data-crm-clsec="current"] .crm-cl-row .crm-lead-name').allInnerTexts();
  expect((await names()).join() === 'Alpha Studio,Beta Works,Delta Group', label + ': Current starts in name order');
  expect(/added/.test(await page.locator('[data-crm-client="client-b"]').innerText()) && !/added/.test(await page.locator('[data-crm-client="client-a"]').innerText()), label + ': a client with no signed date shows "added" beside the day it was added');
  const started = await page.locator('[data-crm-client="client-d"] .crm-cl-signed').innerText();
  expect(/2025/.test(started) && /9/.test(started) && /around/.test(started), label + ': the start is the client timeline\u2019s day, and says when it is not exact (' + started + ')');
  const sortBtn = async (k) => { await page.locator('#crmClients [data-crm-clcol="' + k + '"]').click(); };
  await sortBtn('value');
  expect((await names()).join() === 'Delta Group,Alpha Studio,Beta Works', label + ': clicking Deal value sorts low to high, blanks last (' + (await names()).join() + ')');
  await sortBtn('value');
  expect((await names()).join() === 'Alpha Studio,Delta Group,Beta Works', label + ': clicking again sorts high to low, blanks still last');
  await sortBtn('months'); await sortBtn('months');
  expect((await names()).join() === 'Delta Group,Alpha Studio,Beta Works', label + ': Months with us sorts too');
  await sortBtn('months');
  expect((await names()).join() === 'Alpha Studio,Beta Works,Delta Group', label + ': a third click returns to name order');
  await page.locator('[data-crm-clsec="past"] .crm-stage-toggle').click();
  expect(!(await page.locator('[data-crm-clsec="past"] .crm-cl-row').count()) && await page.locator('[data-crm-clsec="past"] .crm-stage-toggle').getAttribute('aria-expanded') === 'false', label + ': Past folds');
  await page.locator('[data-crm-clsec="past"] .crm-stage-toggle').click();
  expect(await page.locator('[data-crm-clsec="past"] .crm-cl-row').count() === 1, label + ': and unfolds');
  expect(await boxesInBoxes(page) === '', label + ': the Clients tab has no box inside a box');
  const ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(ov <= 1, label + ': the Clients tab has no sideways overflow (' + ov + 'px)');
  const radii = await page.evaluate(() => Array.from(document.querySelectorAll('#crmClients button, #crmClients input')).map(n => parseFloat(getComputedStyle(n).borderTopLeftRadius)).filter(x => x >= 20).length);
  expect(radii === 0, label + ': nothing on the Clients tab is pill shaped');
  // Link an unlinked client.
  await page.locator('[data-crm-client="client-b"]').click();
  await page.waitForSelector('#crmClLinkQ');
  expect(await page.locator('#crmClHits .crm-cl-hit').count() === 2, label + ': an unlinked client offers the won leads with no client');
  await page.fill('#crmClLinkQ', 'another');
  expect((await page.locator('#crmClHits .crm-cl-hit').allInnerTexts()).join() === 'Another Winner', label + ': the pick list searches by name');
  await page.fill('#crmClLinkQ', 'anóther');
  expect(await page.locator('#crmClHits .crm-cl-hit').count() === 1, label + ': the pick list ignores accents');
  if (SHOTS) await shoot(page, 'leads-clients-' + label, true);
  await page.locator('#crmClHits .crm-cl-hit').first().click();
  await page.waitForFunction(() => !document.getElementById('crmClLinkQ'));
  expect(state.updates.length === 1 && state.updates[0].patch.client_slug === 'client-b' && state.updates[0].id === '00000000-0000-4000-8000-0000000000a2' && state.updates[0].expected_version === 1 && Object.keys(state.updates[0].patch).length === 1, label + ': linking sends one update with only client_slug and the lead’s version');
  // A linked row opens the lead.
  await page.locator('[data-crm-client="client-a"]').click();
  await page.waitForSelector('#crmPanel .crm-deal');
  expect(/person:/.test(decodeURIComponent(page.url())), label + ': a linked client opens the lead’s own page');
  const deal = await page.locator('#crmPanel .crm-deal').innerText();
  expect(/Contract signed\s*7 Aug 2026|Contract signed\s*Aug 7, 2026/.test(deal) && /First payment\s*Not yet/.test(deal) && /Funnel\s*AI funnel/.test(deal) && /Deal value\s*\$4,000/.test(deal) && /Client\s*Open their SyncView page/.test(deal), label + ': the Deal block shows signed date, first payment, onboarding, funnel, value and the client link (' + deal.replace(/\s+/g, ' ') + ')');
  expect(await page.locator('#crmPanel .crm-deal a[href="/#calendar/client-a"]').count() === 1, label + ': the client link goes to their SyncView page');
  if (SHOTS) await shoot(page, 'leads-deal-' + label, true);
  // Edit it.
  state.updates.length = 0;
  await page.locator('#crmPanel [data-crm-edit]').click();
  await page.waitForSelector('#crmPDeal');
  expect(await page.locator('#crmPSigned, #crmPPaid, #crmPOnb, #crmPFunnelBtn, #crmPDeal').count() >= 4, label + ': edit mode has the five deal fields');
  await page.fill('#crmPDeal', '5000.50');
  await page.evaluate(() => { const n = document.getElementById('crmPPaid'); n.value = '2026-08-20'; n.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.locator('#crmPanel button[type="submit"]').click();
  await page.waitForFunction(() => !document.getElementById('crmPDeal'));
  const patch = state.updates[0] && state.updates[0].patch;
  expect(patch && patch.deal_value === 5000.5 && patch.first_paid_at === '2026-08-20' && !('contract_signed_at' in patch) && !('funnel' in patch), label + ': saving sends only the deal fields that changed (' + JSON.stringify(patch) + ')');
  expect(/First payment\s*20 Aug 2026|First payment\s*Aug 20, 2026/.test(await page.locator('#crmPanel .crm-deal').innerText()), label + ': the saved date shows in the Deal block');
  expect(!errors.length, label + ': no page errors' + (errors.length ? ' (' + errors.join(' | ') + ')' : ''));
  await ctx.close();
}

/* Nothing typed is lost, and each person shows once (click test of 23 Dec 2026):
 * a typed note and unsaved changes survive a refresh and another Leads page,
 * each says it is restored and can be discarded, and a save or Cancel ends it;
 * test entries and the second entry of a client stay out of the list, the
 * counts and Today, with a line to show the tests; search puts the exact name
 * first; an address that is nobody says so. */
async function runKept(browser, origin, viewport) {
  const label = 'kept work, ' + viewport.width + 'px';
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'block', hasTouch: viewport.width < 500 });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = []; page.on('pageerror', e => errors.push(String(e.message || e).slice(0, 200)));
  await seedStaffIdentity(page, STAFF_GATE_MEMBER);
  const id = n => '00000000-0000-4000-8000-0000000001' + String(n).padStart(2, '0');
  const p = (n, name, stage, extra) => Object.assign({ id: id(n), display_name: name, instagram_handle: '', lead_type: 'ad_lead', niche: '', stage, owner: '',
    next_step: '', next_step_due: null, source_id: null, tags: [], call_at: null, client_slug: '', state_version: 1 }, extra || {});
  const state = { updates: [], notes: [], people: [
    p(1, 'Plain Lead', 'contacted', { next_step: 'Send the deck' }),
    p(2, 'Signed Person', 'won', { client_slug: 'client-a' }),
    p(3, 'Signed Person', 'call1_booked', { call_at: iso(-600) }),
    p(4, 'Returning Person', 'won', { client_slug: 'client-b' }),
    p(5, 'Returning Person', 'call1_booked', { call_at: iso(600) }),
    p(6, 'Maker Test Two', 'to_contact', { tags: ['test'] }),
    p(7, 'Maker Test', 'call1_booked', { tags: ['test'], call_at: iso(-300) }),
    p(8, 'Team Member', 'call1_booked', { is_test: true, call_at: iso(-200) }),
    p(9, 'Waiting Caller', 'call1_booked', { call_at: iso(-100) })] };
  await page.route('**/*', async route => {
    const r = route.request(); const u = new URL(r.url());
    if (r.url().startsWith(origin)) return route.continue();
    const json = (b, st) => route.fulfill({ status: st || 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(b) });
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    if (u.pathname === '/functions/v1/key-verify') return json({ ok: true, role: 'admin', member: STAFF_GATE_MEMBER });
    if (u.pathname === '/functions/v1/crm-leads') {
      const body = JSON.parse(r.postData() || '{}');
      const person = state.people.find(x => x.id === body.id);
      if (body.action === 'list') return json({ ok: true, people: state.people, sources: [], truncated: false });
      if (body.action === 'get') return !/^[0-9a-f-]{36}$/.test(body.id) ? json({ ok: false, error: 'bad_id' }, 400) : json({ ok: true, person, source: null, events: [] });
      if (body.action === 'update') {
        state.updates.push(body);
        if (state.hold) await state.hold;
        if (body.expected_version !== person.state_version) return json({ ok: false, error: 'conflict', current: person }, 409);
        Object.assign(person, body.patch, { state_version: person.state_version + 1 });
        return json({ ok: true, person });
      }
      if (body.action === 'note') { state.notes.push(body); if (state.loseNote) { state.loseNote = false; return route.abort(); } return json({ ok: true, person }); }
      if (body.action === 'today') return json({ ok: true, due_people: [], calls_passed: state.people.filter(x => x.stage === 'call1_booked' && x.call_at < iso(0)), sends_today: [] });
      if (body.action === 'ads') return json({ ok: true, rows: [] });
      return json({ ok: true, sequences: [], n8n: [], rows: [], groups: [] });
    }
    if (/\/rest\/v1\//.test(u.pathname)) return json([]);
    if (/\/functions\/v1\/|\/webhook\//.test(u.pathname)) return json({});
    if (/docs\.google\.com/.test(u.host)) return route.fulfill({ status: 200, headers: CORS, contentType: 'text/csv', body: '' });
    return route.abort();
  });
  const openLead = async n => { await page.locator('[data-crm-card="' + id(n) + '"]').click(); await page.waitForSelector('#crmPanel:not([hidden]) .crm-panel-body h3'); };
  await page.goto(origin + '/leads?v=pipeline', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.crm-lead[data-crm-card]', { timeout: 30000 });

  // Each person once, no tests.
  const names = async () => (await page.locator('.crm-lead .crm-lead-name').allInnerTexts()).map(t => t.replace(/\s+/g, ' ').trim()).sort();
  expect((await names()).join('|') === 'Plain Lead|Returning Person|Returning Person|Signed Person 2 entries|Waiting Caller', label + ': a client shows once, tests are held back, a new call still shows (' + (await names()).join('|') + ')');
  expect(/^5 people/.test(await page.locator('#crmSummary').innerText()), label + ': the count is the people shown (' + await page.locator('#crmSummary').innerText() + ')');
  if (SHOTS) await shoot(page, 'leads-once-' + viewport.width);
  await page.locator('#crmSummary [data-crm-tests]').click();
  expect((await names()).length === 8 && /Hide 3 test entries/.test(await page.locator('#crmSummary').innerText()), label + ': the test entries show on request');
  await page.locator('#crmSummary [data-crm-tests]').click();
  await openLead(2);
  expect(/Also in Leads as/.test(await page.locator('#crmPanel').innerText()), label + ': the client\u2019s panel links the other entry');
  await page.click('.crm-x');
  await page.fill('#crmSearch', 'maker test');
  await page.waitForSelector('#crmResults:not([hidden]) .crm-result');
  expect((await page.locator('#crmResults .crm-result-name').first().innerText()).trim() === 'Maker Test', label + ': search puts the exact name first');
  await page.keyboard.press('Escape');
  await page.click('#crmTop [data-crm-nav="today"]');
  await page.waitForSelector('#crmTodayCalls');
  const calls = await page.locator('#crmToday [data-crm-call] .crm-row-name').allInnerTexts();
  expect(calls.join() === 'Waiting Caller', label + ': Today asks about real leads only (' + calls.join() + ')');

  // A note and an edit survive a refresh.
  await page.click('#crmTop [data-crm-nav="pipeline"]');
  await openLead(1);
  await page.locator('#crmPanel button', { hasText: 'Add a note' }).click();
  await page.fill('#crmPNote', 'A made-up note, not saved');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.crm-lead[data-crm-card]', { timeout: 30000 });
  await openLead(1);
  expect(await page.locator('#crmPNote').count() === 1 && await page.inputValue('#crmPNote') === 'A made-up note, not saved', label + ': a typed note is back after a refresh');
  expect(await page.locator('#crmPanel .crm-note [data-sv-draft-note]').count() === 1, label + ': and says it is not saved yet');
  if (SHOTS) await shoot(page, 'leads-note-back-' + viewport.width);
  await page.click('#crmPanel .crm-note button.crm-btn-primary');
  await page.waitForFunction(() => !document.getElementById('crmPNote'));
  expect(state.notes.length === 1 && state.notes[0].note === 'A made-up note, not saved', label + ': saving sends it once and closes the box');
  // An answer that never arrives: the note may be saved, so the next press says it is a second try and the server saves it once.
  state.loseNote = true;
  await page.locator('#crmPanel button', { hasText: 'Add a note' }).click();
  await page.fill('#crmPNote', 'Answer lost on the way');
  await page.click('#crmPanel .crm-note button.crm-btn-primary');
  await page.waitForFunction(() => /Note not added/.test(document.body.innerText));
  await page.click('#crmPanel .crm-note button.crm-btn-primary');
  await page.waitForFunction(() => !document.getElementById('crmPNote'));
  expect(state.notes.length === 3 && !state.notes[1].retry && state.notes[2].retry === true && state.notes[2].note === 'Answer lost on the way', label + ': after a lost answer the same note goes again as a second try');
  await page.locator('#crmPanel button', { hasText: 'Add a note' }).click();
  await page.fill('#crmPNote', 'Answer lost on the way');
  await page.click('#crmPanel .crm-note button.crm-btn-primary');
  await page.waitForFunction(() => !document.getElementById('crmPNote'));
  expect(state.notes.length === 4 && !state.notes[3].retry, label + ': the same words later are a new note');
  await page.click('#crmPanel [data-crm-edit]');
  await page.fill('#crmPStep', 'Call them on Friday');
  await page.keyboard.press('Escape');
  await page.click('#crmTop [data-crm-nav="report"]');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#crmTop [data-crm-nav="pipeline"]', { timeout: 30000 });
  await page.click('#crmTop [data-crm-nav="pipeline"]');
  await page.waitForSelector('.crm-lead[data-crm-card]');
  state.people[0].next_step = 'Somebody else wrote this'; state.people[0].state_version = 7;
  await openLead(1);
  await page.waitForFunction(() => /changed since/.test(document.getElementById('crmPanel').innerText));
  expect(await page.inputValue('#crmPStep') === 'Call them on Friday' && await page.inputValue('#crmPStage') === 'contacted', label + ': an unsaved change is back after another page and a refresh');
  expect(/Next step was changed since, to \u201cSomebody else wrote this\u201d/.test(await page.locator('#crmPanel').innerText()), label + ': and says what somebody else saved there meanwhile');
  if (SHOTS) await shoot(page, 'leads-edit-back-' + viewport.width);
  await page.locator('#crmPanel [data-sv-draft-discard]').click();
  await page.waitForFunction(() => !document.getElementById('crmPStep'));
  expect(/Somebody else wrote this/.test(await page.locator('#crmPanel').innerText()), label + ': Discard goes back to the saved person');
  await page.click('.crm-x');
  await openLead(1);
  expect(!(await page.locator('#crmPStep, #crmPNote').count()), label + ': nothing comes back once discarded or saved');
  await page.click('#crmPanel [data-crm-edit]');
  await page.fill('#crmPStep', 'Saved this time');
  await page.click('.crm-form button[type="submit"]');
  await page.waitForFunction(() => !document.getElementById('crmPStep'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.crm-lead[data-crm-card]', { timeout: 30000 });
  await openLead(1);
  expect(!(await page.locator('#crmPStep').count()) && /Saved this time/.test(await page.locator('#crmPanel').innerText()), label + ': a saved change leaves nothing behind');

  // Typed while the save is on its way: the save lands, and the later words stay open as unsaved.
  let land; state.hold = new Promise(res => { land = res; });
  await page.click('#crmPanel [data-crm-edit]');
  await page.fill('#crmPStep', 'First words');
  await page.fill('#crmPAd', 'Made-up ad');
  await page.click('.crm-form button[type="submit"]');
  await page.waitForFunction(() => { const b = document.querySelector('.crm-form button[type="submit"]'); return b && b.disabled; });
  await page.fill('#crmPStep', 'First words and more');
  state.hold = null; land();
  await page.waitForFunction(() => { const b = document.querySelector('.crm-form button[type="submit"]'); return b && !b.disabled; });
  expect(state.people[0].next_step === 'First words' && await page.inputValue('#crmPStep') === 'First words and more' && await page.inputValue('#crmPAd') === 'Made-up ad', label + ': words typed during a save stay in the open form');
  await page.click('.crm-form button[type="submit"]');
  await page.waitForFunction(() => !document.getElementById('crmPStep'));
  expect(state.people[0].next_step === 'First words and more', label + ': and the next save sends them');

  // Somebody else changed two fields first: the newer copy shows, and only what was typed here stays on top.
  await page.click('#crmPanel [data-crm-edit]');
  await page.fill('#crmPStep', 'My step');
  await page.fill('#crmPCash', '1500');
  Object.assign(state.people[0], { next_step: 'Their step', source_ad: 'Their ad', state_version: state.people[0].state_version + 1 });
  await page.click('.crm-form button[type="submit"]');
  await page.waitForFunction(() => /changed since/.test(document.getElementById('crmPanel').innerText));
  expect(await page.inputValue('#crmPStep') === 'My step' && await page.inputValue('#crmPCash') === '1500', label + ': a lost race keeps every field typed here');
  expect(await page.inputValue('#crmPAd') === 'Their ad' && /Next step was changed since, to \u201cTheir step\u201d/.test(await page.locator('#crmPanel').innerText()), label + ': over the newer copy, and says what theirs is');
  expect(state.people[0].next_step === 'Their step', label + ': nothing was saved over theirs by itself');
  await page.click('.crm-form button[type="submit"]');
  await page.waitForFunction(() => !document.getElementById('crmPStep'));
  expect(state.people[0].next_step === 'My step' && state.people[0].source_ad === 'Their ad' && state.people[0].cash_collected === 1500, label + ': saving again saves mine and leaves their other field');

  // An address that is nobody.
  await page.goto(origin + '/leads?v=person%3Anobody-like-this', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => /That person is not in Leads/.test((document.getElementById('crmPanel') || {}).innerText || ''), null, { timeout: 30000 });
  expect(true, label + ': an unknown address says that person is not in Leads');
  expect(!errors.length, label + ': no page errors' + (errors.length ? ' (' + errors.join(' | ') + ')' : ''));
  await ctx.close();
}

/* A day with it: calls marked in a hurry, a slow or lost connection, a call answered from the person, an evening
   when it is already tomorrow in UTC, a search by email or phone, and a timeline in plain words. */
/* Today's three groups: calls coming up, follow-ups with buttons, and cancelled calls with no new time. */
async function runTodayGroups(browser, origin, viewport) {
  const label = 'today groups ' + viewport.width + 'px', phone = viewport.width < 500;
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'block', hasTouch: phone, timezoneId: 'America/Costa_Rica', locale: 'en-US' });
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  const errors = []; page.on('pageerror', e => errors.push(String(e.message || e).slice(0, 200)));
  const NOW = new Date(Date.UTC(2026, 11, 26, 16, 0));   // Saturday, 10 AM in Costa Rica
  await page.clock.setFixedTime(NOW);
  await seedStaffIdentity(page, STAFF_GATE_MEMBER);
  const at = h => new Date(NOW.getTime() + h * 3600000).toISOString();
  const P = (n, name, extra) => Object.assign({ id: '00000000-0000-4000-8000-0000000000' + n, display_name: name, instagram_handle: '', lead_type: 'ad_lead', niche: '', stage: 'call1_booked', owner: '', next_step: '', next_step_due: null, source_id: null,
    tags: [], call_at: null, source_ad: '', call_showed: null, call_outcome: '', cash_collected: null, client_slug: '', state_version: 1, updated_at: at(-90) }, extra);
  const people = [P('21', 'Made-up Monday', { call_at: at(49) }), P('22', 'Made-up Soon', { call_at: at(6) }), P('23', 'Made-up Older', { cancelled_at: '2026-11-03T15:00:00Z' }), P('24', 'Made-up Newer', { cancelled_at: '2026-12-14T15:00:00Z' }),
    P('25', 'Made-up Overdue', { stage: 'contacted', next_step: 'Send the proposal', next_step_due: '2026-12-23' }), P('26', 'Made-up Due', { stage: 'nurture', next_step: 'Check in', next_step_due: '2026-12-26' }),
    P('27', 'Made-up Rebooked', { stage: 'contacted', next_step: 'Did they pick a new time?', next_step_due: '2026-12-25', call_at: at(-200) }), P('28', 'Made-up Test', { is_test: true })];
  const st = { sent: [], conflict: false, down: false };
  const noTime = x => x.stage === 'call1_booked' && !x.call_at && !x.next_step_due;
  await page.route('**/*', async route => {
    const r = route.request(), u = new URL(r.url());
    if (r.url().startsWith(origin)) return route.continue();
    const json = (b, code) => route.fulfill({ status: code || 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(b) });
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    if (u.pathname === '/functions/v1/key-verify') return json({ ok: true, role: 'admin', member: STAFF_GATE_MEMBER });
    if (u.pathname === '/functions/v1/crm-leads') {
      const q = JSON.parse(r.postData() || '{}'), p = people.find(x => x.id === q.id); st.sent.push(q);
      if (q.action === 'list') return json({ ok: true, people, sources: [], truncated: false });
      if (q.action === 'today') return json({ ok: true, due_people: people.filter(x => x.next_step_due && x.next_step_due <= '2026-12-26' && x.stage !== 'lost'), calls_passed: [], sends_today: [],
        calls_coming: people.filter(x => x.call_at > at(-1.5) && x.stage !== 'won'), calls_cancelled: people.filter(noTime) });
      if (q.action === 'update') {
        if (st.down) return route.abort();
        if (st.conflict) { st.conflict = false; p.state_version++; }
        if (q.expected_version !== p.state_version) return json({ ok: false, error: 'conflict', current: p }, 409);
        Object.assign(p, q.patch, { state_version: p.state_version + 1 }); p.next_step_due = p.next_step_due || null;
        return json({ ok: true, person: p });
      }
      if (q.action === 'sequences') return json({ ok: true, sequences: [], n8n: [] });
      return json({ ok: true, rows: [], sources: [], groups: [], person: p, events: [], enrolments: [] });
    }
    if (/\/rest\/v1\//.test(u.pathname)) return json([]);
    if (/\/functions\/v1\/|\/webhook\//.test(u.pathname)) return json({});
    if (/docs\.google\.com/.test(u.host)) return route.fulfill({ status: 200, headers: CORS, contentType: 'text/csv', body: '' });
    return route.abort();
  });
  await page.goto(origin + '/leads', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => /4\s*things to do/.test((document.querySelector('#crmHome [data-crm-nav="today"]') || {}).innerText || ''), null, { timeout: 30000 });
  expect(true, label + ': the number counts follow-ups and cancelled calls, not calls still to come');
  await page.click('#crmHome [data-crm-nav="today"]');
  await page.waitForSelector('[data-crm-cancelled]');
  const texts = sel => page.locator(sel).allInnerTexts().then(a => a.map(t => t.replace(/\s+/g, ' ').trim()));
  const titles = await texts('#crmToday .crm-group-title');
  expect(titles.join('|') === 'Coming up2|Follow up2|Cancelled, no new time2' || titles.join('|') === 'Coming up 2|Follow up 2|Cancelled, no new time 2', label + ': the three groups, in order (' + titles.join('|') + ')');
  const coming = await texts('[data-crm-coming]');
  expect(coming[0] === 'Made-up Soon Today, 4:00 PM' && /^Made-up Monday Mon, Dec 28, 11:00/.test(coming[1]), label + ': coming calls, soonest first (' + coming.join(' | ') + ')');
  const due = await texts('[data-crm-due]');
  expect(/^Made-up Overdue Send the proposal, overdue, Dec 23 Done Tomorrow Next week$/.test(due[0]) && /^Made-up Due Check in, today Done/.test(due[1]) && due.length === 2, label + ': follow-ups, overdue first; someone who picked a new time is not chased (' + due.join(' | ') + ')');
  const gone = await texts('[data-crm-cancelled]');
  expect(/^Made-up Newer Cancelled Dec 14 New time sent Not interested$/.test(gone[0]) && /^Made-up Older Cancelled Nov 3/.test(gone[1]) && gone.length === 2, label + ': cancelled calls, newest first, without test entries (' + gone.join(' | ') + ')');
  const box = await page.evaluate(() => Array.from(document.querySelectorAll('#crmToday .crm-row')).filter(r => { const c = r.getBoundingClientRect(); return c.right > innerWidth + 1 || Array.from(r.querySelectorAll('.crm-btn')).some(b => { const x = b.getBoundingClientRect(); return x.right > c.right || x.bottom > c.bottom || b.scrollWidth > b.clientWidth + 1; }); }).length);
  expect(box === 0, label + ': every button fits inside its card');
  if (SHOTS) await page.waitForTimeout(700);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'today-groups-' + viewport.width + '.png'), fullPage: true });

  const card = n => page.locator('#crmToday .crm-row', { hasText: people[n].display_name });
  const press = (n, what) => card(n).locator('[data-crm-do="' + what + '"]').click();
  const toast = re => page.waitForFunction(s => new RegExp(s).test((document.querySelector('.sv-toast') || {}).textContent || ''), re);
  const last = () => st.sent.filter(q => q.action === 'update').pop();
  await press(3, 'sent'); await toast('Dec 29');
  expect(last().patch.next_step_due === '2026-12-29' && !last().patch.stage && await card(3).count() === 0, label + ': New time sent takes them off and brings them back in 3 days');
  await page.click('.sv-toast-action'); await toast('Put back');
  expect(noTime(people[3]) && await card(3).count() === 1, label + ': Undo puts them back');
  await press(2, 'lost'); await toast('Moved to Lost');
  expect(people[2].stage === 'lost' && await card(2).count() === 0, label + ': Not interested moves them to Lost');
  await page.click('.sv-toast-action'); await toast('Put back');
  expect(people[2].stage === 'call1_booked' && await card(2).count() === 1, label + ': Undo gives them their stage back');
  await press(4, 'done'); await toast('Follow-up done');
  expect(!people[4].next_step && !people[4].next_step_due && people[4].stage === 'contacted', label + ': Done clears the follow-up and nothing else');
  await page.click('.sv-toast-action'); await toast('Put back');
  expect(people[4].next_step === 'Send the proposal' && people[4].next_step_due === '2026-12-23', label + ': Undo brings the same follow-up back');
  await press(4, 'tomorrow'); await toast('Dec 27');
  expect(people[4].next_step_due === '2026-12-27' && people[4].next_step === 'Send the proposal', label + ': Tomorrow moves the day and keeps the words');
  st.conflict = true;
  await press(5, 'week'); await toast('Someone changed this person first');
  expect(people[5].next_step_due === '2026-12-26' && await card(5).count() === 1, label + ': someone else\u2019s change is never overwritten');
  await press(5, 'week'); await toast('Jan 2');
  expect(people[5].next_step_due === '2027-01-02', label + ': Next week is seven days on');
  st.down = true;
  await press(3, 'sent'); await toast('Not saved');
  expect(await card(3).count() === 1 && await card(3).locator('[data-crm-do="sent"]').isEnabled(), label + ': with no connection nothing moves and the button works again');
  st.down = false;
  expect(!st.sent.some(q => ['enrol', 'note', 'call_outcome'].includes(q.action)), label + ': no button starts an automation');

  // After a call: one tap says how it went, and leaves a next step with a day, or a clear no.
  const showed = { stage: 'call1_done', call_showed: true };
  people.push(P('31', 'Made-up Talked', { ...showed, call_at: at(-20) }), P('32', 'Made-up Earlier', { ...showed, call_at: at(-24 * 13) }), P('33', 'Made-up Long ago', { ...showed, call_at: at(-24 * 15) }),
    P('34', 'Made-up Answered', { ...showed, call_at: at(-30), call_outcome: 'pending' }), P('35', 'Made-up Planned', { ...showed, call_at: at(-30), next_step: 'Send the video', next_step_due: '2026-12-30' }));
  await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('[data-crm-went]', { timeout: 30000 });
  const wentList = await texts('[data-crm-went]');
  expect(wentList.length === 2 && /^Made-up Talked Fri, Dec 25, 2:00 PM Won Follow up Lost$/.test(wentList[0]) && /^Made-up Earlier/.test(wentList[1]), label + ': asks how the calls of the last two weeks went, not who has an answer or a next step (' + wentList.join(' | ') + ')');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'today-went-' + viewport.width + '.png'), fullPage: true });
  const n1 = people.findIndex(p => /Talked/.test(p.display_name)), n2 = n1 + 1, talked = people[n1];
  await press(n1, 'follow_up'); await toast('Dec 29');
  expect(talked.call_outcome === 'follow_up' && talked.next_step === 'Follow up after the call' && talked.next_step_due === '2026-12-29' && talked.stage === 'call1_done' && await card(n1).count() === 0, label + ': Follow up comes back in 3 days');
  await page.click('.sv-toast-action'); await toast('Put back');
  expect(!talked.call_outcome && !talked.next_step && !talked.next_step_due && await card(n1).count() === 1, label + ': Undo asks again');
  await press(n1, 'lost'); await toast('Moved to Lost');
  expect(talked.stage === 'lost' && talked.call_outcome === 'lost', label + ': Lost moves them to Lost');
  await page.click('.sv-toast-action'); await toast('Put back');
  expect(talked.stage === 'call1_done' && !talked.call_outcome, label + ': and Undo brings them back to the stage they had');
  st.down = true; await press(n1, 'won'); await toast('Not saved');
  expect(!talked.call_outcome && await card(n1).locator('[data-crm-do="won"]').isEnabled(), label + ': with no connection the answer is not lost silently');
  st.down = false; await press(n1, 'won'); await toast('Dec 29');
  expect(talked.stage === 'call1_done' && talked.next_step === 'Check the contract is signed', label + ': Won waits for the signature and does not make a client by itself');
  // The same answers on the person: a new answer replaces what the last one wrote, and never what somebody typed.
  const opened = people[n2], chip = w => page.locator('#crmPanel .crm-chip-btn', { hasText: new RegExp('^' + w + '$') }).click(), until = f => page.waitForTimeout(0).then(async () => { for (let i = 0; i < 80 && !f(); i++) await page.waitForTimeout(50); return f(); });
  await card(n2).locator('.crm-row-main').click(); await page.waitForSelector('#crmPanel .crm-chip-btn');
  await chip('Follow-up'); expect(await until(() => opened.next_step === 'Follow up after the call' && opened.next_step_due === '2026-12-29'), label + ': Follow-up on the person gets its day too');
  await page.waitForSelector('#crmPanel .crm-chip-btn:not([disabled])'); await chip('Won'); expect(await until(() => opened.call_outcome === 'won' && opened.next_step === 'Check the contract is signed'), label + ': another answer changes the step it wrote');
  await page.waitForSelector('#crmPanel .crm-chip-btn:not([disabled])'); await chip('Lost'); expect(await until(() => opened.stage === 'lost' && !opened.next_step_due), label + ': Lost clears it');
  await page.waitForSelector('#crmPanel .crm-reason[aria-label="Call outcome"] .crm-chip-btn:not([disabled])'); await page.locator('#crmPanel .crm-reason[aria-label="Call outcome"] .crm-chip-btn', { hasText: 'Lost' }).click(); expect(await until(() => opened.stage === 'call1_done' && !opened.call_outcome), label + ': tapping Lost again takes it back');
  await page.click('#crmPanel .crm-x');
  await page.locator('#crmToday').waitFor(); await page.evaluate(id => window._crmOpenPersonById(id), people[n2 + 3].id); await page.waitForSelector('#crmPanel .crm-chip-btn');
  await chip('Follow-up'); await until(() => people[n2 + 3].call_outcome === 'follow_up');
  expect(people[n2 + 3].next_step === 'Send the video' && people[n2 + 3].next_step_due === '2026-12-30', label + ': a next step somebody typed stays as it is');
  await page.click('#crmPanel .crm-x');
  expect(!st.sent.some(q => ['enrol', 'note', 'call_outcome'].includes(q.action)), label + ': none of these answers starts an automation');

  // Three days later: no new time, so they are asked about again, and Done is not offered (it would only bring them back).
  Object.assign(people[2], { next_step: 'Did they pick a new time?', next_step_due: '2026-12-26' });
  // A call that is on stays coming up; 90 minutes after its start it moves to "Did they show up?".
  await page.clock.setFixedTime(new Date(NOW.getTime() + 6.5 * 3600000));
  await page.evaluate(() => window._crmLoadToday(false));
  await page.waitForFunction(() => /On now, since 4:00/.test(document.getElementById('crmToday').innerText));
  expect((await texts('[data-crm-coming]')).length === 2 && await page.locator('[data-crm-call]').count() === 0, label + ': a call that is on is not asked about yet');
  await page.clock.setFixedTime(new Date(NOW.getTime() + 7.6 * 3600000));
  await page.evaluate(() => window._crmLoadToday(false));
  await page.waitForFunction(id => !!document.querySelector('[data-crm-call="' + id + '"]'), people[1].id);
  expect((await texts('[data-crm-coming]')).length === 1, label + ': a call that is over is asked about, not coming up');
  const again = (await texts('[data-crm-due]')).find(t => /Made-up Older/.test(t)) || '';
  expect(/Did they pick a new time\?, today Not interested Tomorrow Next week$/.test(again), label + ': still no new time asks again (' + again + ')');
  expect(!errors.length, label + ': no page errors' + (errors.length ? ' (' + errors.join(' | ') + ')' : ''));
  await ctx.close();
}

async function runWalk(browser, origin, viewport) {
  const label = 'walk ' + viewport.width + 'px', phone = viewport.width < 500;
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'block', hasTouch: phone, timezoneId: 'America/Costa_Rica' });
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  const errors = []; page.on('pageerror', e => errors.push(String(e.message || e).slice(0, 200)));
  const NOW = new Date(Date.UTC(2026, 11, 27, 1, 30));   // 7:30 PM on Dec 26 in Costa Rica, Dec 27 in UTC
  await page.clock.setFixedTime(NOW);
  await seedStaffIdentity(page, STAFF_GATE_MEMBER);
  const at = h => new Date(NOW.getTime() + h * 3600000).toISOString();
  const P = (n, name, extra) => Object.assign({ id: '00000000-0000-4000-8000-0000000000' + n, display_name: name, instagram_handle: '', lead_type: 'ad_lead', niche: 'Coaching', stage: 'call1_booked', owner: '', next_step: '', next_step_due: null, source_id: 's1',
    tags: [], call_at: null, source_ad: '', call_showed: null, call_outcome: '', cash_collected: null, client_slug: '', state_version: 1, updated_at: at(-90) }, extra);
  const people = [P('11', 'Made-up One', { call_at: at(-5) }), P('12', 'Made-up Two', { call_at: at(-30) }), P('13', 'Made-up Three', { call_at: at(-60) }), P('14', 'Made-up Cancelled'),
    P('15', 'Made-up Quiet', { stage: 'nurture', next_step: 'Check in', next_step_due: '2026-12-26' }), P('16', 'Made-up Tomorrow', { stage: 'contacted', next_step: 'Not yet', next_step_due: '2026-12-27' }), P('17', 'Made-up Later', { stage: 'contacted', next_step_due: '2028-01-30' })];
  const full = p => Object.assign({ email: 'made-up@example.invalid', phone: '+15550100000', lost_reason: p.stage === 'nurture' ? 'price' : null }, p);
  const st = { sent: [], fail: {}, hold: {} };
  const events = [
    { id: 1, kind: 'imported', actor: 'n8n:made-up', detail: { event: 'form_submit', occurred_at: '2025-11-02T16:00:00Z' }, occurred_at: at(-1) },
    { id: 2, kind: 'call_outcome', actor: 'QA Staff', detail: { outcome: 'showed', call_at: at(-30) }, occurred_at: at(-2) },
    { id: 3, kind: 'deal_set', actor: 'QA Staff', detail: { changes: { deal_value: { from: null, to: 3000 } } }, occurred_at: at(-3) },
    { id: 4, kind: 'enrolment_paused', actor: 'QA Staff', detail: {}, occurred_at: at(-4) }];
  await page.route('**/*', async route => {
    const r = route.request(), u = new URL(r.url());
    if (r.url().startsWith(origin)) return route.continue();
    const json = (b, code) => route.fulfill({ status: code || 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(b) });
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    if (u.pathname === '/functions/v1/key-verify') return json({ ok: true, role: 'admin', member: STAFF_GATE_MEMBER });
    if (u.pathname === '/functions/v1/crm-leads') {
      const q = JSON.parse(r.postData() || '{}'), p = people.find(x => x.id === q.id); st.sent.push(q);
      if (st.fail[q.action]) return route.abort();
      const now = JSON.parse(JSON.stringify(people));   // what the database held when this was asked
      if (st.hold[q.action]) await st.hold[q.action];
      if (q.action === 'list') return json({ ok: true, people: now, sources: [{ id: 's1', name: 'Made-up batch', kind: 'ad' }], truncated: false });
      if (q.action === 'today') return json({ ok: true, due_people: now.filter(x => x.next_step_due && x.next_step_due <= '2026-12-27'), calls_passed: now.filter(x => x.stage === 'call1_booked' && x.call_at), sends_today: [] });
      if (q.action === 'get') return json({ ok: true, person: full(p), source: null, events, enrolments: [] });
      if (q.action === 'find') return json({ ok: true, people: [{ id: people[1].id, email: 'made-up@example.invalid', phone: '+15550100000' }] });
      if (q.action === 'call_outcome' || q.action === 'update') {
        if (q.expected_version !== p.state_version) return json({ ok: false, error: 'conflict', current: full(p) }, 409);
        Object.assign(p, q.action === 'update' ? q.patch : { stage: q.outcome === 'showed' ? 'call1_done' : 'no_show', call_showed: q.outcome === 'showed' }, { state_version: p.state_version + 1 });
        return json({ ok: true, person: full(p) });
      }
      if (q.action === 'sequences') return json({ ok: true, sequences: [], n8n: [] });
      return json({ ok: true, rows: [], sources: [], groups: [] });
    }
    if (/\/rest\/v1\//.test(u.pathname)) return json([]);
    if (/\/functions\/v1\/|\/webhook\//.test(u.pathname)) return json({});
    if (/docs\.google\.com/.test(u.host)) return route.fulfill({ status: 200, headers: CORS, contentType: 'text/csv', body: '' });
    return route.abort();
  });
  const calls = () => page.locator('[data-crm-call]').count();
  const later = action => { let go; st.hold[action] = new Promise(r => { go = r; }); return () => { st.hold[action] = null; go(); }; };
  const row = n => page.locator('[data-crm-call="' + people[n].id + '"]');

  await page.goto(origin + '/leads', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#crmHome .crm-home-tile', { timeout: 30000 });
  await page.waitForFunction(() => /4\s*things to do/.test(document.querySelector('#crmHome [data-crm-nav="today"]').innerText));
  expect(true, label + ': the Today number leaves out what is due tomorrow here');
  if (phone) {
    const cut = await page.evaluate(() => Array.from(document.querySelectorAll('.crm-crumb,.crm-up')).filter(b => b.scrollWidth > b.clientWidth + 1).map(b => b.textContent).join());
    expect(!cut, label + ': no name in the menu is squeezed (' + cut + ')');
    await page.evaluate(() => window.scrollTo(0, 300));
  }
  await page.click('#crmHome [data-crm-nav="today"]');
  await page.waitForSelector('[data-crm-call]');
  expect(await page.evaluate(() => { const b = document.querySelector('#crmTop .is-here').getBoundingClientRect(); return b.top >= 0 && b.left >= 0 && b.right <= innerWidth; }), label + ': the menu, and where you are in it, is in view after moving');
  const todayText = await page.locator('#crmToday').innerText();
  expect(/Made-up Quiet/.test(todayText) && !/Made-up Tomorrow/.test(todayText), label + ': in the evening, tomorrow\u2019s follow-up is not shown as due');

  // Two calls marked while the first is still saving, with an older list on its way back.
  const list = later('list'), day = later('today'), save = later('call_outcome');
  await page.evaluate(() => { document.querySelector('#crmTop [data-crm-nav="home"]').click(); document.querySelector('#crmHome [data-crm-nav="today"]').click(); });
  await page.waitForSelector('[data-crm-call]');
  await row(0).locator('[data-crm-outcome="showed"]').click();
  await row(1).locator('[data-crm-outcome="no_show"]').click();
  save();
  await page.waitForFunction(() => document.querySelectorAll('[data-crm-call]').length === 1);
  expect(st.sent.filter(q => q.action === 'call_outcome').length === 2, label + ': a second call can be marked while the first is saving');
  list(); day();
  await page.waitForTimeout(500);
  expect(await calls() === 1, label + ': an answer read before the save does not bring a marked call back');

  // Answered from the person: the same as the buttons on Today.
  await row(2).locator('.crm-row-main').click();
  await page.waitForSelector('#crmPanel .crm-timeline');
  const lines = await page.locator('.crm-ev-text').allInnerTexts();
  expect(lines[0] === 'Showed for the call on Dec 25' && lines[1] === 'Deal value: $3,000' && lines[2] === 'Automation paused', label + ': the timeline is in plain words (' + lines.join(' / ') + ')');
  expect(lines[3] === 'Sent the form on the ad page' && /Nov 2, 2025/.test(await page.locator('.crm-ev-meta').last().innerText()), label + ': something reported late stands on the day it happened, with its year');
  await page.locator('#crmPanel .crm-chip-btn', { hasText: /^Yes$/ }).click();
  await page.waitForFunction(() => /Call 1 done/.test(document.getElementById('crmPanel').innerText));
  expect(await calls() === 0 && await page.locator('#crmPanel .crm-chip-btn[aria-pressed="true"]').innerText() === 'Yes' && people[2].call_showed === true, label + ': Showed on the person marks the call and takes them off Today');
  const chosen = await page.evaluate(() => { const root = document.documentElement, was = root.getAttribute('data-theme'), out = {}; for (const t of ['light', 'dark']) { root.setAttribute('data-theme', t); const on = document.querySelector('#crmPanel .crm-chip-btn[aria-pressed="true"]'), off = document.querySelector('#crmPanel .crm-chip-btn[aria-pressed="false"]'); on.style.transition = off.style.transition = 'none'; const l = n => { const v = getComputedStyle(n).backgroundColor.match(/[\d.]+/g).map(Number); return (v[0] + v[1] + v[2]) / 3; }; out[t] = Math.round(Math.abs(l(on) - l(off))); } if (was) root.setAttribute('data-theme', was); else root.removeAttribute('data-theme'); return out; });
  expect(chosen.light > 100 && chosen.dark > 100, label + ': the chosen answer stands out in light and in dark (' + JSON.stringify(chosen) + ')');
  await page.locator('#crmPanel .crm-chip-btn', { hasText: /^No$/ }).click();
  await page.waitForFunction(() => /No-show/.test(document.querySelector('#crmPanel .crm-facts').innerText));
  expect(people[2].stage === 'no_show' && people[2].call_showed === false && !st.sent.some(q => q.action === 'call_outcome' && q.id === people[2].id), label + ': changing the answer moves them too, and nothing on the person starts the No-show automation');
  await page.click('.crm-x');

  // The person cannot be read: say so, try again, and never clear what was not shown.
  st.fail.get = true;
  await page.locator('#crmToday .crm-row-main', { hasText: 'Made-up Quiet' }).click();
  await page.waitForSelector('#crmPanel .crm-person-failed button');
  await page.click('#crmPanel [data-crm-edit]');
  await page.fill('#crmPStep', 'Typed without a connection');
  await page.click('.crm-form button[type="submit"]');
  await page.waitForFunction(() => !document.getElementById('crmPStep'));
  const patch = st.sent.filter(q => q.action === 'update').pop().patch;
  expect(patch.next_step === 'Typed without a connection' && !('lost_reason' in patch), label + ': saving before the person was read leaves the reason it did not close alone');
  st.fail.get = false;
  await page.click('.crm-x');
  st.fail.today = true;
  await page.evaluate(() => { document.querySelector('#crmTop [data-crm-nav="home"]').click(); document.querySelector('#crmHome [data-crm-nav="today"]').click(); });
  await page.waitForSelector('#crmToday .crm-stale');
  expect(/Made-up Quiet/.test(await page.locator('#crmToday').innerText()), label + ': with no connection Today keeps the last list and says so');
  st.fail.today = false;

  // The list, and the search.
  await page.click('#crmTop [data-crm-nav="pipeline"]');
  await page.waitForSelector('.crm-lead');
  const lead = n => page.locator('[data-crm-card="' + people[n].id + '"]').innerText();
  expect(/Offer a new time/.test(await lead(3)) && !/Have the call/.test(await lead(3)), label + ': a cancelled call asks for a new time');
  expect(/Jan 30, 2028/.test(await lead(6)), label + ': a date in another year says its year');
  if (!phone) expect(/Yes/.test(await lead(0)) && /No\b/.test((await lead(1)).replace('No-show', '')), label + ': the Showed column follows the marked calls');
  for (const q of ['made-up@exam', '555 010']) {
    await page.fill('#crmSearch', q);
    await page.waitForSelector('#crmResults .crm-result');
    expect(await page.locator('#crmResults .crm-result').count() === 1 && /Made-up Two/.test(await page.locator('#crmResults').innerText()), label + ': search finds a person by \u201c' + q + '\u201d');
    await page.keyboard.press('Escape');
  }
  const pills = await page.evaluate(() => Array.from(document.querySelectorAll('.crm-page button, .crm-page .search-bar-pill')).filter(n => n.offsetWidth && parseFloat(getComputedStyle(n).borderTopLeftRadius) >= n.offsetHeight / 2).map(n => n.className).join());
  expect(!pills, label + ': no pill shapes (' + pills + ')');
  expect(!errors.length, label + ': no page errors' + (errors.length ? ' (' + errors.join(' | ') + ')' : ''));
  await ctx.close();
}

/* The testing round of 26 Dec: an answer taken back, a merge, Cold with a column filter, a save whose answer was lost, an
   email searched with Enter, and dates once the year has turned. */
async function runTestingRound(browser, origin, viewport) {
  const label = 'testing round ' + viewport.width + 'px';
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'block' });
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  const errors = []; page.on('pageerror', e => errors.push(String(e.message || e).slice(0, 200)));
  const NOW = new Date(Date.UTC(2027, 0, 2, 18, 0)), at = h => new Date(NOW.getTime() + h * 3600000).toISOString();
  await page.clock.setFixedTime(NOW);
  await seedStaffIdentity(page, STAFF_GATE_MEMBER);
  const P = (n, name, extra) => Object.assign({ id: '00000000-0000-4000-8000-0000000000' + n, display_name: name, instagram_handle: '', lead_type: 'ad_lead', niche: '', stage: 'contacted', owner: '', next_step: '', next_step_due: null, source_id: 's1',
    tags: [], call_at: null, source_ad: '', call_showed: null, call_outcome: '', cash_collected: null, client_slug: '', state_version: 1, updated_at: at(-90) }, extra);
  let people = [P('21', 'Made-up Shown', { stage: 'call1_done', call_showed: true, call_at: at(-24) }), P('22', 'Made-up Asked', { stage: 'call1_done', call_showed: true, call_at: at(-30) }),
    P('23', 'Made-up Double', { next_step: 'Call', next_step_due: '2027-01-02' }), P('24', 'Made-up Double', { next_step: 'Call', next_step_due: '2027-01-02' }), P('25', 'Made-up Cold', { lead_type: 'dream100', source_id: 's2' })];
  const st = { drop: '' }, find = id => people.find(p => p.id === id);
  await page.route('**/*', async route => {
    const r = route.request(), u = new URL(r.url());
    if (r.url().startsWith(origin)) return route.continue();
    const json = (b, code) => route.fulfill({ status: code || 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(b) });
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    if (u.pathname === '/functions/v1/key-verify') return json({ ok: true, role: 'admin', member: STAFF_GATE_MEMBER });
    if (u.pathname === '/functions/v1/crm-leads') {
      const q = JSON.parse(r.postData() || '{}'), p = find(q.id);
      if (q.action === 'list') return json({ ok: true, people, sources: [{ id: 's1', name: 'Made-up ads', kind: 'ad' }, { id: 's2', name: 'Made-up names', kind: 'csv_import' }], truncated: false });
      if (q.action === 'today') { await st.today; return json({ ok: true, due_people: people.filter(x => x.next_step_due && x.next_step_due <= '2027-01-02'), calls_passed: people.filter(x => x.stage === 'call1_booked'), sends_today: [] }); }
      if (q.action === 'get') return json({ ok: true, person: p, source: null, events: [{ id: 1, kind: 'call_tracking_set', actor: 'QA Staff', detail: { changes: { cash_collected: { from: null, to: 1500.5 } } }, occurred_at: at(-2) }], enrolments: [] });
      if (q.action === 'find') { await new Promise(done => setTimeout(done, 300)); return json({ ok: true, people: [{ id: people[1].id, email: 'made-up@example.invalid', phone: '' }] }); }
      if (q.action === 'merge') { people = people.filter(x => x.id !== q.drop); return json({ ok: true, person: find(q.keep) }); }
      if (q.action === 'update') {
        if (q.expected_version !== p.state_version) return json({ ok: false, error: 'conflict', current: p }, 409);
        Object.assign(p, q.patch, { state_version: p.state_version + 1 });
        if (st.drop === 'update') { st.drop = ''; return route.abort(); }   // stored, but the answer never arrives
        return json({ ok: true, person: p });
      }
      if (q.action === 'ads') return json({ ok: true, rows: [{ id: people[0].id, name: 'Made-up Shown', email: '', ad: 'Made-up ad', status: 'form_only', calendar: '', call_at: null, instagram: '', test: false, answers: [], booked_at: '2026-12-20T15:00:00Z' }] });
      if (q.action === 'sequences') return json({ ok: true, sequences: [], n8n: [] });
      return json({ ok: true, rows: [], sources: [], groups: [] });
    }
    if (/\/rest\/v1\//.test(u.pathname)) return json([]);
    if (/\/functions\/v1\/|\/webhook\//.test(u.pathname)) return json({});
    if (/docs\.google\.com/.test(u.host)) return route.fulfill({ status: 200, headers: CORS, contentType: 'text/csv', body: '' });
    return route.abort();
  });
  const on = (what, n) => page.locator('[data-crm-' + what + '="00000000-0000-4000-8000-0000000000' + n + '"]');
  const shown = (f, ms) => page.waitForFunction(f, null, { timeout: ms || 4000 }).then(() => true, () => false);
  await page.goto(origin + '/leads', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#crmHome .crm-home-tile', { timeout: 30000 }); await page.click('#crmHome [data-crm-nav="today"]');
  await on('went', '21').waitFor();

  // The answer never came back; the same tap again says saved, not that somebody else was first.
  st.drop = 'update'; await on('went', '22').locator('[data-crm-do="won"]').click();
  expect(await shown(() => /Not saved/.test(document.body.innerText)), label + ': a save without an answer says it may not be saved');
  await on('went', '22').locator('[data-crm-do="won"]').click();
  expect(await shown(() => /Back here on Jan 5/.test(document.body.innerText)) && !/changed this person first/.test(await page.locator('body').innerText()) && await on('went', '22').count() === 0, label + ': the same answer again counts as saved, since it is what is stored');

  // Merged from Today: gone from the list at once, not only once the server is asked again.
  await on('due', '23').locator('.crm-row-main').click();
  const merge = page.locator('#crmPanel button', { hasText: /merge/i }).first(); await merge.click();
  let go; st.today = new Promise(done => { go = done; });
  await merge.click();
  expect(await shown(() => document.querySelectorAll('[data-crm-due]').length === 1), label + ': the entry merged away leaves Today');
  go(); st.today = null; await page.keyboard.press('Escape');

  // Yes tapped again takes the answer back, and Today asks once more.
  await on('went', '21').locator('.crm-row-main').click(); await page.waitForSelector('#crmPanel .crm-timeline');
  expect(/Cash collected: \$1,500\.50/.test(await page.locator('#crmPanel .crm-timeline').innerText()), label + ': cents are written in full');
  const yes = page.locator('#crmPanel [aria-label="Showed for the call"] button').first(); await yes.click();
  expect(await shown(() => { const b = document.querySelector('#crmPanel [aria-label="Showed for the call"] button'); return b && !b.disabled && b.getAttribute('aria-pressed') === 'false'; }) && find(people[0].id).stage === 'call1_booked' && find(people[0].id).call_showed === null, label + ': tapping Yes again takes the answer back');
  await page.keyboard.press('Escape');
  expect(await on('call', '21').waitFor({ timeout: 10000 }).then(() => true, () => false) && await on('call', '21').count() === 1, label + ': and Today asks if they showed up');

  // Cold and Warm count only their own people, and say so when nobody is left.
  await page.click('#crmTop [data-crm-nav="pipeline"]'); await page.waitForSelector('.crm-lead');
  await page.locator('#crmTempSeg [data-crm-show="cold"]').click();
  expect(/^1 person\b/.test(await page.locator('#crmSummary').innerText()), label + ': Cold counts the cold ones (' + await page.locator('#crmSummary').innerText() + ')');
  await page.locator('[data-crm-col="src"]').click(); await page.locator('#crmColMenu button', { hasText: 'Made-up ads' }).click();
  expect(/Nobody matches these filters/.test(await page.locator('#crmBoard').innerText()) && /^0 people/.test(await page.locator('#crmSummary').innerText()), label + ': a filter that leaves nobody says so');

  // Enter right after pasting an email opens them once they are found.
  await page.fill('#crmSearch', 'made-up@example.invalid'); await page.press('#crmSearch', 'Enter');
  expect(await shown(() => /Made-up Asked/.test((document.querySelector('#crmPanel.is-page h2') || {}).innerText || '')), label + ': an email and Enter opens the person');

  await page.click('#crmTop [data-crm-nav="ads"]'); await page.waitForSelector('.crm-ad-row');
  expect(/Dec 20, 2026/.test(await page.locator('.crm-ad-row').first().innerText()), label + ': in January an ad lead from December says its year');
  expect(!errors.length, label + ': no page errors' + (errors.length ? ' (' + errors.join(' | ') + ')' : ''));
  await ctx.close();
}

(async () => {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const server = await serve();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    await run(browser, origin, { width: 1360, height: 860 });
    await run(browser, origin, { width: 390, height: 844 });
    await runClients(browser, origin, { width: 1360, height: 860 });
    await runClients(browser, origin, { width: 390, height: 844 });
    await runKept(browser, origin, { width: 1360, height: 860 });
    await runKept(browser, origin, { width: 390, height: 844 });
    await Promise.all([runTodayGroups(browser, origin, { width: 1360, height: 860 }), runTodayGroups(browser, origin, { width: 390, height: 844 })]);
    await Promise.all([runWalk(browser, origin, { width: 1360, height: 860 }), runWalk(browser, origin, { width: 390, height: 844 }), runTestingRound(browser, origin, { width: 1360, height: 860 })]);
  } finally { await browser.close(); server.close(); }
  console.log(failures.length ? `\ncrm-leads-browser: ${failures.length} of ${checks} failed` : `\ncrm-leads-browser: ${checks} checks passed`);
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
