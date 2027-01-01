'use strict';
/*
 * How the team uses SyncView (docs/ops/STAFF_USAGE.md): the page reports each page and tab a signed-in staff member
 * opens, with how long it took to show, and the tab an SMM approval was made from.
 *
 * On the shared staff-Calendar harness (docs/syncview-design/tests/lost-work-lib.js; fictional client, card and
 * person; every backend call is answered locally).
 *   1. the Calendar opening is one row (Sheet), as a first load, with a time that covers a slow read of the cards;
 *   2. another tab, then another page, is one row each; pressing the open tab again adds none;
 *   3. a part moved on from For SMM Approval says it came from the Sheet; other status moves say nothing;
 *   4. no row carries the client, the card or its words;
 *   5. the Review tab's approve and change request, and marking the last note done, are counted with their tab;
 *   6. time spent on the sign-in card, or loading in a hidden browser tab, is not recorded as a slow page;
 *   7. a page driven by a test robot, and a client's link, send nothing.
 */
const assert = require('assert/strict');
const { createEnv, sleep, SLUG } = require('../docs/syncview-design/tests/lost-work-lib.js');
const { clientLinkRoute, clientLinkCard } = require('../docs/syncview-design/tests/client-link-fixture');
const ok = m => console.log('  ok  ' + m);

async function open(person) {
  const S = await createEnv();
  const rows = [], posts = [];
  await S.ctx.route('**/functions/v1/staff-usage*', route => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: '' });
    posts.push({ key: r.headers()['x-syncview-key'], body: JSON.parse(r.postData()) });
    rows.push(...JSON.parse(r.postData()).events);
    return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: '{"ok":true}' });
  });
  if (person) await S.ctx.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true }); });
  return { S, rows, posts };
}
async function until(fn, what, ms = 15000) {
  const end = Date.now() + ms;
  while (!fn()) { if (Date.now() > end) throw new Error('timed out: ' + what); await sleep(50); }
}

(async () => {
  const { S, rows, posts } = await open(true);
  try {
    S.card('p_t1').video_status = 'For SMM Approval';
    S.behave['read:calendar_posts'] = { delay: 1500, times: 1 };
    const page = await S.openCalendar(await S.newPage());
    const opens = () => rows.filter(r => r.kind === 'open');
    await until(() => opens().length, 'the Calendar row');
    assert.deepEqual(opens().map(r => [r.page, r.tab, r.first]), [['calendar', 'organizer', true]]);
    assert(opens()[0].ms >= 1500 && opens()[0].ms < 30000, 'the time covers the slow read: ' + opens()[0].ms);
    ok('the Calendar opening is one row with its tab and a time that covers a slow read (' + opens()[0].ms + ' ms)');

    await page.evaluate(() => { onCalViewChange('organizer'); onCalViewChange('smmreview'); });
    await sleep(900);
    await page.evaluate(() => navTo('templates'));
    await sleep(900);
    await until(() => opens().length >= 3, 'the Review tab and Templates rows');
    assert.deepEqual(opens().slice(1).map(r => [r.page, r.tab, r.first]), [['calendar', 'smmreview', false], ['templates', '', false]]);
    assert(Number.isInteger(opens()[1].ms) && opens()[1].ms < 2000, 'a quick tab has a short time: ' + opens()[1].ms);
    ok('another tab and another page are one row each, the open tab pressed again is none');

    await page.evaluate(() => navTo('calendar'));
    await sleep(900);
    await page.evaluate(() => onCalViewChange('organizer'));
    await sleep(900);
    await page.evaluate(() => { _calStatusPick('p_t1', 'Tweaks Needed', 'graphic'); _calStatusPick('p_t1', 'Kasper Approval', 'video'); });
    await until(() => rows.some(r => r.kind === 'decision'), 'the decision row');
    const decisions = rows.filter(r => r.kind === 'decision');
    assert.deepEqual(decisions.map(r => [r.decision, r.part, r.page, r.tab]), [['approve', 'video', 'calendar', 'organizer']]);
    ok('an SMM approval says it came from the Sheet; a move from another status says nothing');

    // The grey shape beside a file link while the link is checked does not count as the page still loading.
    await page.evaluate(() => { const pill = document.createElement('span'); pill.id = 'fixturePill'; pill.className = 'prod-asset-skeleton-pill'; pill.style.cssText = 'position:fixed;left:8px;bottom:8px;width:64px;height:12px;display:block'; document.body.appendChild(pill); });
    const had = opens().length;
    await page.evaluate(() => navTo('templates'));
    await until(() => opens().length > had, 'a page with a link still being checked', 6000);
    assert(Number.isInteger(opens()[had].ms) && opens()[had].ms < 2000, 'a link still being checked is not the page loading: ' + opens()[had].ms);
    await page.evaluate(() => { document.getElementById('fixturePill').remove(); navTo('calendar'); });
    await sleep(900);
    ok('a file link still being checked does not count as the page loading');

    // SyncLinear's row says whether one task was open or the list.
    const prodRow = async withTask => {
      const n = opens().length;
      await page.evaluate(t => { svUsageOpen('templates', ''); if (t) { const d = document.createElement('div'); d.className = 'prod-detail-main'; d.id = 'fixtureTask'; document.body.appendChild(d); } svUsageOpen('production', ''); }, withTask);
      await until(() => opens().slice(n).some(r => r.page === 'production'), 'a SyncLinear row', 8000);
      await page.evaluate(() => document.getElementById('fixtureTask')?.remove());
      return opens().slice(n).find(r => r.page === 'production').tab;
    };
    assert.deepEqual([await prodRow(true), await prodRow(false)], ['task', 'list']);
    ok('SyncLinear rows say task or list');

    const press = async (view, action, want, what) => {
      const n = rows.filter(r => r.kind === 'decision').length;
      await page.evaluate(([v, a]) => {
        onCalViewChange(v);
        const p = calState.posts.find(x => x.id === 'p_t1');
        p.video_status = p.graphic_status = p.caption_status = 'For SMM Approval';
        if (a === 'approve') _calReviewApplyApprove('p_t1', 'caption', 'kasper');
        if (a === 'changes') { _calReviewState.drafts['p_t1|graphic'] = 'fictional request'; _calReviewRequestTweak('p_t1', 'graphic'); }
        if (a === 'done') _calApplyAutoStatus('p_t1', 'smm_resolved_last', 'video', 'kasper');
      }, [view, action]);
      await until(() => rows.filter(r => r.kind === 'decision').length > n, what);
      assert.deepEqual(rows.filter(r => r.kind === 'decision').slice(n).map(r => [r.decision, r.part, r.tab]), [want], what);
    };
    await press('smmreview', 'approve', ['approve', 'caption', 'smmreview'], 'the Review tab approval');
    await press('smmreview', 'changes', ['changes', 'graphic', 'smmreview'], 'the Review tab change request');
    await press('organizer', 'done', ['approve', 'video', 'organizer'], 'the last note marked done from the Sheet');
    ok('the Review tab approve and change request, and the last note marked done, are each one row with their tab');

    assert(posts.every(p => p.key && p.body.member_id === 'm1' && p.body.device === 'computer'));
    const text = JSON.stringify(posts.map(p => p.body));
    for (const word of [SLUG, 'p_t1', 'del_vid_1', 'Test card one', 'fictional', 'Browser Staff']) assert(!text.includes(word), 'a row carries "' + word + '"');
    const before = posts.length;
    await page.evaluate(() => {
      svUsageDecision('For SMM Approval', 'Approved', 'title', 'calendar', 'organizer');
      const was = _syncviewStaffIdentityForHeaders();
      _syncviewStaffIdentitySave({ ...was, member: { ...was.member, id: 'm2' } });
      svUsageDecision('For SMM Approval', 'Approved', 'caption', 'calendar', 'organizer');
    });
    await until(() => posts.length > before, 'the second person\'s row');
    assert.deepEqual(posts.slice(before).map(p => [p.body.member_id, p.body.events.map(e => e.part)]), [['m2', ['caption']]]);
    ok('what one person did is never sent under the next person to sign in');
    assert.deepEqual(page.errors, []);
    ok('no row carries the client, the card or its words');
  } finally { await S.close(); }

  for (const [name, hidden] of [['the sign-in card', false], ['a hidden browser tab', true]]) {
    const E = await open(true);
    try {
      await E.S.ctx.addInitScript(h => {
        if (!h) { localStorage.clear(); return; }
        Object.defineProperty(document, 'visibilityState', { get: () => window.__shown ? 'visible' : 'hidden', configurable: true });
        // Shown just before the app draws its first page.
        document.addEventListener('DOMContentLoaded', () => { window.__shown = true; });
      }, hidden);
      const p = await E.S.newPage();
      await p.goto(E.S.origin + '/index.html?v=templates', { waitUntil: 'domcontentloaded' });
      if (!hidden) {
        await p.waitForSelector('#staffIdentityForm', { timeout: 20000 });
        await p.evaluate(() => {
          document.getElementById('staffIdentityMember').value = 'm1';
          document.getElementById('staffIdentityKey').value = 'fixture-key';
          document.getElementById('staffIdentityForm').requestSubmit();
        });
      }
      await until(() => E.rows.some(r => r.first), 'the first row after ' + name, 25000);
      assert.equal(E.rows.find(r => r.first).ms, null, name + ' was recorded as a slow page');
      ok('time behind ' + name + ' is left empty, not called slow');
    } finally { await E.S.close(); }
  }

  const link = await open(true);
  try {
    // The made-up client link's own backend answers, under the counter above.
    const answer = clientLinkRoute('calendar');
    await link.S.ctx.route(u => !u.toString().startsWith(link.S.origin) && !u.pathname.endsWith('/staff-usage'), answer);
    const p = await link.S.newPage();
    await p.goto(link.S.origin + '/index.html?c=Link%20Fixture%20Client&t=synthetic-link-token&v=calendar', { waitUntil: 'domcontentloaded' });
    await p.waitForSelector(clientLinkCard('calendar'), { timeout: 20000 });
    assert.equal(await p.evaluate(() => _isClientLink && !navigator.webdriver), true);
    await p.evaluate(() => onCalViewChange('month'));
    await sleep(5000);
    assert.equal(link.posts.length, 0);
    ok('a client link sends nothing');
  } finally { await link.S.close(); }

  const robot = await open(false);
  try {
    const page = await robot.S.openCalendar(await robot.S.newPage());
    await page.evaluate(() => onCalViewChange('month'));
    await sleep(5000);
    assert.equal(robot.posts.length, 0);
    ok('a page driven by a test robot sends nothing');
  } finally { await robot.S.close(); }
  console.log('staff-usage-browser: pages, tabs, times and approval tabs are reported, with no words');
})().catch(e => { console.error('FAIL staff-usage-browser:', e); process.exit(1); });
