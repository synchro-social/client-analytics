'use strict';
/*
 * TRIAL REELS ON THE EDITOR'S TODAY (session Trials, 2026-10-29, the Supervisor's question on #2434).
 * With the owner's choice (a), a change asked on one version keeps the card in its review stage while other versions
 * wait, so the video sub-issue keeps its review status and Today's tweak list (todo, in progress, tweak) never saw it.
 * The version itself is "change asked" in trial-reels: the editor's Today now lists that sub-issue with the tweaks,
 * "changes asked on Video B", and drops it again once the new cut is in (the version back to waiting).
 * Fully offline: the switch read and trial-reels' list are answered here; everything else is refused.
 */
const path = require('path');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils');

const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const CORS = { 'access-control-allow-origin': '*' };

(async () => {
  const server = await serveStatic();
  const browser = await chromium.launch({ headless: true });
  const T = { versions: [{ letter: 'A', status: 'approved' }, { letter: 'B', status: 'change asked' }, { letter: 'C', status: 'waiting' }], calls: [] };
  try {
    for (const width of [1100, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      await context.route(url => !/^http:\/\/127\.0\.0\.1/.test(url.toString()), route => route.abort());
      await context.route('**/rest/v1/syncview_runtime_flags*', route => {
        const u = new URL(route.request().url());
        const raw = u.searchParams.get('key') || '';
        const keys = /^in\.\(/.test(raw) ? raw.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') : [raw.replace(/^eq\./, '')];
        const rows = keys.map(k => ({ key: k, value: k === 'trial_reels_switch_staff' ? { all: true } : k === 'trial_reels_pages' ? { clients: ['fixtureclient', 'testclient'] } : k === 'trial_versions_v2' ? { clients: ['fixtureclient', 'testclient'] } : /_clients$/.test(k) ? { clients: [] } : { enabled: false } }));
        return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(rows) });
      });
      await context.route('**/functions/v1/trial-reels', route => {
        const r = route.request();
        if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
        const b = JSON.parse(r.postData() || '{}');
        T.calls.push(b);
        const w = (smm) => ({ smm, kasper: false, client: false });
        const cardsOf = (slug) => slug === 'fixtureclient' ? {
          p_trial: { enabled: true, winner_letter: null, versions: T.versions.map(v => Object.assign({}, v)) },
          // Step 1b (plan 2.2): v2 cards, read by their versions' waits.
          p_v2a: { enabled: true, rules: 'v2', winner_letter: null, versions: [{ letter: 'A', status: 'approved', waits: w(false) }, { letter: 'C', status: 'waiting', waits: w(true) }] },
          p_v2b: { enabled: true, rules: 'v2', winner_letter: null, versions: [{ letter: 'A', status: 'waiting', waits: w(false) }, { letter: 'B', status: 'waiting', waits: w(false) }] },
          // A v2 card whose only video row is a batch parent (it has children): never listed.
          p_v2c: { enabled: true, rules: 'v2', winner_letter: null, versions: [{ letter: 'A', status: 'waiting', waits: w(true) }] },
        } : slug === 'testclient' ? {
          p_testv1: { enabled: true, winner_letter: null, versions: [{ letter: 'A', status: 'approved' }, { letter: 'B', status: 'change asked' }] },
          p_testv2: { enabled: true, rules: 'v2', winner_letter: null, versions: [{ letter: 'A', status: 'approved', waits: w(false), part_words: { video: 'Approved' } }, { letter: 'B', status: 'change asked', waits: w(false), part_words: { video: 'Tweaks Needed' } }] },
          // Step 5b: the editor's list reads a v2 card by part: B (On trial) waits for a video fix and is listed; C's
          // change is on its thumbnail only (the designer's), so it is not.
          p_testv2part: { enabled: true, rules: 'v2', winner_letter: null, versions: [{ letter: 'A', status: 'on trial', waits: w(false), parts: { video: 'on trial' }, part_words: { video: 'Approved' } },
            { letter: 'B', status: 'on trial', waits: w(false), parts: { video: 'on trial' }, part_words: { video: 'Tweaks Needed', thumbnail: 'Approved' } },
            { letter: 'C', status: 'change asked', waits: w(false), parts: { video: 'Approved' }, part_words: { video: 'Approved', thumbnail: 'Tweaks Needed' } }] },
        } : {};
        const body = b.action === 'list_many'
          ? { ok: true, clients: Object.fromEntries((b.clients || []).map(c => [c, { cards: cardsOf(c) }])) }
          : { ok: true, cards: cardsOf(b.client) };
        return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
      });
      await context.route('**/rest/v1/production_deliverables_browser_v1*', route => {
        const u = new URL(route.request().url());
        const ids = (u.searchParams.get('card_id') || '').replace(/^in\.\(/, '').replace(/\)$/, '').split(',');
        if (u.searchParams.get('raw_issue_parent_id')) {
          const asked = (u.searchParams.get('raw_issue_parent_id') || '').replace(/^in\.\(/, '').replace(/\)$/, '').split(',');
          return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(asked.includes('u_parent') ? [{ raw_issue_parent_id: 'u_parent' }] : []) });
        }
        const parentRow = ids.includes('p_v2c') ? [{ id: 'dv2c', client_slug: 'fixtureclient', team: 'video', kind: 'video', title: 'Trial card v2c', status: 'in_progress', status_at: new Date().toISOString(), assignee_id: null, due_date: null, origin: 'calendar', card_id: 'p_v2c', linear_issue_uuid: 'u_parent' }] : [];
        const rows = parentRow.concat(ids.includes('p_v2a') ? [{ id: 'dv2a', client_slug: 'fixtureclient', team: 'video', kind: 'video', title: 'Trial card v2a', status: 'scheduled', status_at: new Date().toISOString(), assignee_id: null, due_date: null, origin: 'calendar', card_id: 'p_v2a', linear_issue_uuid: null }] : []);
        return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(rows) });
      });
      const page = await context.newPage();
      await page.goto(`http://127.0.0.1:${server.address().port}/index.html`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => typeof _tdyEditorHtml === 'function' && typeof _tdyTrialAsks === 'function', null, { timeout: 20000 }).catch(() => {});
      const run = () => page.evaluate(async () => {
        if (typeof _tdyTrialAsks !== 'function') return { missing: true };
        // Today is a signed-in staff page: the trial list is read only with a verified staff key (OPEN_REPAIRS 630).
        try { _syncviewStaffIdentitySave({ key: 'fixture-editor-key', role: 'creative', member: { id: 'ed1', name: 'Fixture Editor' } }); _syncviewStaffIdentityVerified = true; } catch (e) {}
        const row = (id, extra) => Object.assign({ id, client_slug: 'fixtureclient', team: 'video', kind: 'video', title: 'Trial card ' + id, status: 'client_approval', status_at: new Date().toISOString(), assignee_id: 'ed1', due_date: null, origin: 'calendar', card_id: 'p_trial', linear_issue_uuid: null }, extra);
        const rows = [row('d1'), row('d2', { card_id: 'p_other' }), row('d3', { client_slug: 'otherclient' }), row('d4', { team: 'graphics' })];
        const asks = await _tdyTrialAsks(rows);
        const host = document.createElement('div');
        host.id = 'tdyRoot'; host.className = 'tdy';
        document.body.innerHTML = ''; document.body.appendChild(host);
        host.innerHTML = _tdyEditorHtml({ first: 'Casey', editor: true }, { names: { fixtureclient: 'Fixture client' }, open: asks, done: [], urgent: [] }, 'List');
        const r = [...host.querySelectorAll('.tdy-rw')].map(n => n.innerText.replace(/\s+/g, ' ').trim());
        return { ids: asks.map(a => a.id), status: asks.map(a => a.status), rows: r };
      });
      let out = await run();
      ok(!out.missing && out.ids.join() === 'd1' && out.status.join() === 'tweak', `${width}: only the review-stage video sub-issue whose trial card has a version asked to change is the editor's work (${JSON.stringify(out.ids)})`);
      ok(out.rows && out.rows.length === 1 && /changes asked on Video B/.test(out.rows[0]), `${width}: Today's row says "changes asked on Video B" (${JSON.stringify(out.rows)})`);
      T.versions[1].status = 'waiting';   // the new cut is in
      out = await page.evaluate(async () => (await _tdyTrialAsks([{ id: 'd1', client_slug: 'fixtureclient', team: 'video', status: 'client_approval', origin: 'calendar', card_id: 'p_trial' }])).length).catch(() => -1);
      ok(out === 0, `${width}: once the new cut is in, it leaves the list (${out})`);
      T.versions[1].status = 'change asked';

      // Step 1b (plan 2.2): the SMM's "To approve" follows a v2 card's versions, not its work item's status.
      const smm = await page.evaluate(async () => {
        if (typeof _tdyTrialV2Smm !== 'function') return { missing: true };
        const DSEL = 'select=id,client_slug,team,kind,title,status,status_at,assignee_id,due_date,origin,card_id,linear_issue_uuid&order=id.asc';
        const row = (id, card, status) => ({ id, client_slug: 'fixtureclient', team: 'video', kind: 'video', title: id, status, status_at: new Date().toISOString(), assignee_id: null, due_date: null, origin: 'calendar', card_id: card, linear_issue_uuid: null });
        const out = await _tdyTrialV2Smm([row('dv1', 'p_trial', 'smm_approval'), row('dv2b', 'p_v2b', 'smm_approval'), row('dx', 'p_none', 'in_progress')], ['fixtureclient'], DSEL);
        return { rows: out.map(r => r.id + ':' + r.status + (r.trialV2 ? ':v2' : '')).sort() };
      });
      ok(!smm.missing && smm.rows.includes('dv2a:smm_approval:v2'), `${width}: SMM: a v2 card whose version waits on the SMM is to approve, its work item already Scheduled (${JSON.stringify(smm.rows)})`);
      ok(smm.rows && !smm.rows.some(x => /^dv2c:/.test(x)), `${width}: SMM: a v2 card's batch parent (a row with children) is never listed, as everywhere on Today (${JSON.stringify(smm.rows)})`);
      ok(smm.rows && !smm.rows.some(x => /^dv2b:/.test(x)), `${width}: SMM: a v2 card at SMM approval whose versions are all past the SMM leaves the list`);
      ok(smm.rows && smm.rows.includes('dv1:smm_approval') && smm.rows.includes('dx:in_progress'), `${width}: SMM: a v1 trial card and any other work item are unchanged`);
      // Codex on #2651: card ids belong to one client, and only the trial card's video row counts as listing it.
      const scoped = await page.evaluate(async () => {
        const DSEL = 'select=id,client_slug,team,kind,title,status,status_at,assignee_id,due_date,origin,card_id,linear_issue_uuid&order=id.asc';
        const row = (id, slug, card, status, team) => ({ id, client_slug: slug, team: team || 'video', kind: 'video', title: id, status, status_at: new Date().toISOString(), assignee_id: null, due_date: null, origin: 'calendar', card_id: card, linear_issue_uuid: null });
        const out = await _tdyTrialV2Smm([
          row('o2a', 'otherclient', 'p_v2a', 'smm_approval'),       // another client's card with the same id: not this card
          row('o2b', 'otherclient', 'p_v2b', 'smm_approval'),       // another client's card: never dropped by fixtureclient's p_v2b
          row('g2a', 'fixtureclient', 'p_v2a', 'smm_approval', 'graphics'),   // the card's thumbnail row: not its video row
        ], ['fixtureclient', 'otherclient'], DSEL);
        return out.map(r => r.id + ':' + r.status + (r.trialV2 ? ':v2' : '')).sort();
      });
      ok(scoped.includes('dv2a:smm_approval:v2'), `${width}: SMM: another client's card with the same id, or the card's graphic row, does not stand in for its video row (${JSON.stringify(scoped)})`);
      ok(scoped.includes('o2a:smm_approval') && scoped.includes('o2b:smm_approval') && scoped.includes('g2a:smm_approval'), `${width}: SMM: other clients' rows and the graphic row stay as they are`);
      // The editor's Today and the test client (plan step 1b's bypass): its v2 trial card's ask is listed, its v1 card's is not.
      const test = await page.evaluate(async () => {
        const row = (id, card) => ({ id, client_slug: 'testclient', team: 'video', status: 'client_approval', origin: 'calendar', card_id: card });
        const asks = await _tdyTrialAsks([row('t1', 'p_testv1'), row('t2', 'p_testv2')], new Set(['testclient']));
        return asks.map(a => a.id);
      }).catch(e => ['threw ' + e]);
      ok(test.join() === 't2', `${width}: editor: the test client's v2 trial card's ask is listed, its v1 card's is not (${JSON.stringify(test)})`);
      const byPart = await page.evaluate(async () => {
        const asks = await _tdyTrialAsks([{ id: 't3', client_slug: 'testclient', team: 'video', status: 'client_approval', origin: 'calendar', card_id: 'p_testv2part', title: 'Trial card t3' }], new Set(['testclient']));
        const host = document.getElementById('tdyRoot');
        host.innerHTML = _tdyEditorHtml({ first: 'Casey', editor: true }, { names: { testclient: 'Test client' }, open: asks, done: [], urgent: [] }, 'List');
        return { asked: asks.map(a => (a.trialAsk || []).join('')), rows: [...host.querySelectorAll('.tdy-rw')].map(n => n.innerText.replace(/\s+/g, ' ').trim()) };
      }).catch(e => ({ asked: ['threw ' + e], rows: [] }));
      ok(byPart.asked.join() === 'B' && byPart.rows.length === 1 && /changes asked on Version B/.test(byPart.rows[0]),
        `${width}: editor (step 5b): a v2 card is read by part: only the version whose video waits for a fix, "changes asked on Version B" (${JSON.stringify(byPart)})`);
      const order = await page.evaluate(() => { const t = String(_tdyTrialV2Smm); return t.indexOf('svRsFlagsReady()') >= 0 && t.indexOf('svRsFlagsReady()') < t.indexOf('svTrialReelsOn(s)'); });
      ok(order, `${width}: SMM: the trial switch is read after the flags are in (a cold load reads them, Codex on #2651)`);
      await context.close();
    }
  } catch (e) { failures.push('threw: ' + (e && e.stack || e)); console.error(e); }
  finally { await browser.close(); server.close(); }
  console.log(`trial-reels-today-browser: ${passed} checks passed` + (failures.length ? `, ${failures.length} FAILED` : ''));
  process.exit(failures.length ? 1 : 0);
})();
