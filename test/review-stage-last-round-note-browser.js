'use strict';
/*
 * KASPER'S OLD "TWEAKS ARE ON FRAME" (owner, 7 Dec 2026). A change note Kasper sent in an earlier round stayed orange on
 * a card that came back for a new round, because it only turned grey on Mark done. Real browser, offline, the shared
 * review-stage backend, Kasper's page. A note that is not done, on a part that is back with a reviewer, reads grey with
 * "last round"; a note on a part still at Tweaks Needed, and a note marked done, keep reading as before.
 * SHOTS=/some/dir writes a screenshot of the card.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { STAFF, CLIENT, open, inS, sleep } = require('./fixtures/review-stage-fixture.js');
const failures = [];
function expect(v, m) { if (!v) { failures.push(m); console.error('FAIL  ' + m); } else console.log('  ok  ' + m); }
const FRAME_NOTE = (id, extra) => Object.assign({ id, body: 'Tweaks are on Frame.', done: false, role: 'kasper', round: 1, author: 'Kasper', done_at: '', done_by: '', audience: 'internal', is_tweak: true, parent_id: null, created_at: '2026-10-12T15:00:00.000Z', updated_at: '2026-10-12T15:00:00.000Z' }, extra || {});
async function run(browser, origin, label, statusNow, extra) {
  const t = await open(browser, origin, { stage: 'kasper', flags: 'on', staff: STAFF, layout2: true, expectNew: true, linkedParts: true, mergeComments: true, nativeReceipts: true });
  const c = t.state.cards[0];
  c.video_tweaks = JSON.stringify([FRAME_NOTE('k1', extra)]);
  c.video_status = statusNow;
  await t.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
  await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([name]); } catch (e) {} navTo('kasper'); }, CLIENT);
  await t.page.waitForFunction(() => { const h = document.getElementById('svReviewStage'); const r = h && h.shadowRoot; return !!(r && r.querySelectorAll('#l2g .pn').length); }, null, { timeout: 30000 });
  await sleep(1500);
  const info = await t.page.evaluate(() => { const r = document.getElementById('svReviewStage').shadowRoot; const m = [...r.querySelectorAll('.cpm.chg, .bub.is-chg')].filter(e => /Frame/.test(e.textContent)); return m.map(e => ({ cls: e.className, text: e.innerText.replace(/\s+/g, ' ').slice(0, 120) })); });
  console.log('     ' + label + ': ' + JSON.stringify(info));
  if (process.env.SHOTS) await t.page.screenshot({ path: process.env.SHOTS + '/' + label.replace(/\W+/g, '-') + '.png' });
  await t.ctx.close();
  return info;
}
(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    const back = await run(browser, origin, 'back-for-new-round', 'Kasper Approval');
    expect(back.length > 0 && back.every(n => /handled/.test(n.cls) && /last round/i.test(n.text)), 'an undone Frame note on a part back with a reviewer reads grey, "last round"');
    const still = await run(browser, origin, 'still-at-tweaks', 'Tweaks Needed');
    expect(still.every(n => !/handled/.test(n.cls) && !/last round/i.test(n.text)), 'a note on a part still at Tweaks Needed keeps reading as active');
    const done = await run(browser, origin, 'marked-done', 'Kasper Approval', { done: true, done_at: '2026-10-12T16:00:00.000Z' });
    expect(done.every(n => /handled/.test(n.cls) && !/last round/i.test(n.text)), 'a note marked done reads Done, not "last round"');
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error('\n' + failures.length + ' failure(s)'); process.exit(1); }
  console.log('\nall passed');
})().catch(e => { console.error(e); process.exit(1); });
