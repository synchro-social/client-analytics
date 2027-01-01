'use strict';
/*
 * Alfred's board: after asking for a change on one part, the other parts can still be reached and the message box
 * comes back. The board drops the asked part at once; the writing box for it used to be held on to, unseen, which
 * hid the part picker (1360 px and wider) and the message box (both widths) until the post was left and reopened.
 *
 * Run:  node test/alfred-board-change-browser.js
 * Fully offline: the review page's mocked backend (fictional client and posts).
 */
require('./helpers/closed-browser');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, STAFF, open, inS, sleep } = require('./fixtures/review-stage-fixture.js');

let failed = 0;
const expect = (ok, label) => { console.log((ok ? '  ok  ' : 'FAIL  ') + label); if (!ok) failed++; };

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    for (const width of [1440, 1280]) {
      const t = await open(browser, origin, { stage: 'kasper', flags: 'on', staff: STAFF, expectNew: true, linkedParts: true, mergeComments: true, nativeReceipts: true, polish: true, layout2: width === 1440, width });
      for (const c of t.state.cards) for (const k of ['status', 'video_status', 'graphic_status', 'caption_status']) c[k] = 'Alfred Review';
      for (const id in t.state.nativeRows) t.state.nativeRows[id].status = 'alfred_review';
      await t.page.goto(origin + '/index.html?board=alfred', { waitUntil: 'domcontentloaded' });
      await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
      await t.page.evaluate(name => { _syncviewStaffIdentityVerified = true; wlMergeClientsFromSheet([name]); navTo('kasper'); }, CLIENT);
      const stage = inS(t.page, '#rsApp');
      await stage.locator('button.b-ok').first().waitFor({ timeout: 30000 });
      await sleep(1500);
      // Choose the thumbnail: the picker on a wide window, the step bar under 1360.
      if (width === 1440) { await inS(t.page, '[data-rpop="parts"]').click(); await inS(t.page, '.rv-menu:visible [data-pick="graphic"]').click(); }
      else await inS(t.page, '.stp').nth(1).click();
      await sleep(500);
      await stage.getByRole('button', { name: /^(Request change|Ask for a change)/ }).first().click();
      await t.page.keyboard.type('Crop it a little');
      await t.page.keyboard.press('Enter');
      await sleep(3000);
      expect(t.state.cards[0].graphic_status === 'Tweaks Needed', width + ': the change was saved');
      expect(await stage.getByPlaceholder('Message the team').isVisible(), width + ': the message box is back');
      if (width === 1440) expect(await inS(t.page, '[data-rpop="parts"]').isVisible(), width + ': the part picker is still there');
      if (width === 1440 && await inS(t.page, '[data-rpop="parts"]').isVisible()) {
        await inS(t.page, '[data-rpop="parts"]').click();
        await inS(t.page, '.rv-menu:visible [data-pick="caption"]').click();
        await sleep(400);
        await stage.locator('button.b-ok:visible').first().click();
        await sleep(2000);
        expect(t.state.cards[0].caption_status === 'Kasper Approval', width + ': another part can then be approved');
      }
      await t.ctx.close();
    }
  } finally { await browser.close(); server.close(); }
  if (failed) { console.error(failed + ' checks failed'); process.exit(1); }
  console.log('alfred-board-change-browser: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });
