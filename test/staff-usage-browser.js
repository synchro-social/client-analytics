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
 *   5. a page driven by a test robot sends nothing.
 */
const assert = require('assert/strict');
const { createEnv, sleep, SLUG } = require('../docs/syncview-design/tests/lost-work-lib.js');
const ok = m => console.log('  ok  ' + m);

async function open(person) {
  const S = await createEnv();
  const rows = [], posts = [];
  await S.ctx.route('**/functions/v1/staff-usage', route => {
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

    assert(posts.every(p => p.key && p.body.member_id === 'm1' && p.body.device === 'computer'));
    const text = JSON.stringify(posts.map(p => p.body));
    for (const word of [SLUG, 'p_t1', 'del_vid_1', 'Test card one', 'fictional', 'Browser Staff']) assert(!text.includes(word), 'a row carries "' + word + '"');
    assert.deepEqual(page.errors, []);
    ok('no row carries the client, the card or its words');
  } finally { await S.close(); }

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
