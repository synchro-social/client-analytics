'use strict';
/*
 * STAFF CAN REPLY TO A CHANGE REQUEST (OPEN_REPAIRS 744; owner said yes on 2026-11-23, reversing the 24 Oct round 7
 * rule). Real Chromium, fully offline, the shared mocked backend of the review-stage tests (fictional client and cards).
 *   - Staff (an SMM) opens a post's Notes: a team-only change request has Reply (besides Mark done and Delete); a client's
 *     own change request has none, so no staff reply can reach the client;
 *   - the reply is saved as a threaded comment (parent = the change request), the change request stays open and the
 *     post's status does not move;
 *   - the client link: no Reply on a change request, and a team-only reply under it is not shown.
 */
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, TOKEN, STAFF, open, sleep } = require('./fixtures/review-stage-fixture.js');

const N = (id, body, at, extra) => Object.assign({ id, parent_id: null, author: 'Kasper', author_member_id: '', role: 'kasper', is_tweak: true, audience: 'internal',
  body, created_at: at, updated_at: at, done: false, done_at: '', done_by: '' }, extra || {});
const seed = state => {
  const c = state.cards.find(x => x.id === 'rs1');
  c.video_tweaks = JSON.stringify([
    N('k1', 'Tighten the first two seconds of the cut.', '2026-10-13T09:00:00.000Z'),
    N('c1', 'Please make the logo bigger.', '2026-10-14T09:00:00.000Z', { role: 'client', author: CLIENT, audience: 'client' }),
    N('p1', 'A plain team comment.', '2026-10-15T09:00:00.000Z', { is_tweak: false, role: 'smm', author: 'Team Member', audience: 'client' })]);
};
async function until(fn, msg, timeout = 15000) { const s = Date.now(); while (Date.now() - s < timeout) { if (await fn()) return; await sleep(100); } throw new Error(msg); }
const rowOf = (page, text) => page.locator('#calCommentsModal .cal-cm-row').filter({ hasText: text }).first();
const hasReply = async row => await row.locator('.cal-cm-action').filter({ hasText: 'Reply' }).count();

(async () => {
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  let state;
  try {
    // 1. Staff: Reply on the change requests, threaded, status unchanged.
    const t = await open(browser, origin, { stage: 'smm', flags: 'on', staff: STAFF, width: 1440, finished: true, linkedParts: true, mergeComments: true, nativeReceipts: true });
    state = t.state; seed(state);
    t.page.setDefaultTimeout(15000);
    await t.page.goto(origin + '/index.html?v=calendar', { waitUntil: 'domcontentloaded' });
    await t.page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function');
    await t.page.evaluate(name => { _syncviewStaffIdentityVerified = true; _calSavePins([name]); calState.client = name; navTo('calendar'); }, CLIENT);
    await t.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && (calState.posts || []).length > 0);
    await t.page.evaluate(() => onCalViewChange('organizer'));
    const door = t.page.locator('[data-comments-btn="rs1"]').filter({ visible: true }).first();
    await door.waitFor();
    const box = t.page.locator('#calCommentComposer');
    for (let i = 0; i < 4 && !await box.isVisible(); i++) { await door.click(); await box.waitFor({ state: 'visible', timeout: 3000 }).catch(() => {}); }
    await sleep(800);
    const card = state.cards.find(x => x.id === 'rs1'), before = { v: card.video_status, s: card.status };
    for (const [text, what] of [['Tighten the first', "Kasper's change request"], ['make the logo bigger', "a client's change request"], ['A plain team comment', 'a plain comment']]) {
      const row = rowOf(t.page, text); await row.hover();
      const want = what !== "a client's change request";
      assert.equal(!!await hasReply(row), want, 'staff ' + (want ? 'sees' : 'has no') + ' Reply on ' + what); console.log('  ok  staff ' + (want ? 'sees' : 'has no') + ' Reply on ' + what);
    }
    const k = rowOf(t.page, 'Tighten the first'); await k.hover();
    assert.ok(await k.locator('.cal-cm-action').filter({ hasText: 'Mark done' }).count(), 'Mark done stays on the change request');
    await k.locator('.cal-cm-action').filter({ hasText: 'Reply' }).click();
    await box.fill('On it, new cut tonight.'); await box.press('Enter');
    await until(() => JSON.parse(card.video_tweaks).some(n => n.body === 'On it, new cut tonight.'), 'the reply was not saved');
    const saved = JSON.parse(card.video_tweaks), rep = saved.find(n => n.body === 'On it, new cut tonight.');
    assert.equal(rep.parent_id, 'k1', 'the reply threads under the change request'); console.log('  ok  the reply is saved under the change request');
    assert.ok(!rep.is_tweak, 'a reply is never a change request');
    assert.ok(!saved.find(n => n.id === 'k1').done, 'the change request stays open');
    assert.deepEqual({ v: card.video_status, s: card.status }, before, 'the post status did not move'); console.log('  ok  the post status did not move');
    assert.ok(await rowOf(t.page, 'On it, new cut tonight.').count(), 'staff still see the reply'); console.log('  ok  staff still see the reply');
    await t.ctx.close();

    // 2. Client link: no Reply on a change request, the team-only reply is not shown.
    const c = await open(browser, origin, { stage: 'client', flags: 'on', polish: true, collab: true, finished: true, linkedParts: true, mergeComments: true, nativeReceipts: true, state });
    c.page.setDefaultTimeout(15000);
    await c.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
    await c.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && (calState.posts || []).length > 0);
    await c.page.evaluate(() => onCalViewChange('organizer'));
    const cdoor = c.page.locator('[data-comments-btn="rs1"]').filter({ visible: true }).first();
    await cdoor.waitFor();
    const cbox = c.page.locator('#calCommentComposer');
    for (let i = 0; i < 4 && !await cbox.isVisible(); i++) { await cdoor.click(); await cbox.waitFor({ state: 'visible', timeout: 3000 }).catch(() => {}); }
    await sleep(800);
    const cr = rowOf(c.page, 'make the logo bigger'); await cr.hover();
    assert.ok(await cr.count(), 'the client sees their own change request');
    assert.equal(await hasReply(cr), 0, 'the client link has no Reply on a change request'); console.log('  ok  client link: no Reply on a change request');
    assert.equal(await c.page.locator('#calCommentsModal').getByText('On it, new cut tonight.').count(), 0, 'the team-only reply is not shown to the client'); console.log('  ok  client link: the team-only reply is not shown');
    await c.ctx.close();
    console.log(JSON.stringify({ passed: 1, failed: 0 }));
  } catch (e) { console.error('FAIL ' + String(e.message).split('\n')[0]); process.exitCode = 1; }
  finally { await browser.close(); server.close(); }
})();
