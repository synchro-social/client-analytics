'use strict';
/*
 * THE REVIEW PLAYER NEVER RE-ASKS FOR A NEW ADDRESS WHEN NOBODY IS WATCHING (session Trialchange, 2026-11-02).
 *
 * The review page's player re-asks frameio-view for a fresh address when its video errors (187 _fvStageFailed: try
 * the smaller file, then ask for a new address once). The phone review lane went red on WebKit with "Fetch API cannot
 * load .../frameio-view due to access control checks" from exactly that re-ask. The cause: 450 ms after Finish
 * opens the next post, test/review-stage-phone-browser.js navigates away (its "later visit" check) while that post's
 * video is still loading. The browser aborts the load as the page unloads, the player took the abort for a failed
 * video and re-asked, and WebKit cancelled that cross-origin fetch with the page and reported it. A real person who
 * reloads or leaves mid-load makes the same wasted request.
 *
 * In a real Chromium, fully offline (the review-stage fixture), on a client link's Review (each video "errors" twice:
 * the first error tries the smaller file, the second is the one that would re-ask):
 *   A. the player is taken out of the page, then its video errors: no frameio-view request follows;
 *   B. the stage has moved to another card, then the previous card's video errors: no re-ask for it;
 *   C. control: the player stays in the page and its video errors: it still re-asks once, as it should;
 *   D. the page is leaving (beforeunload: the browser aborts media loads as navigation starts, before pagehide, when
 *      the client link's own pagehide handlers already take the stage down), then the stage video errors: no re-ask;
 *   E. control: the page stayed after a beforeunload (a leave-page prompt answered "stay"), then the stage video
 *      errors: it re-asks once again.
 * A and D fail on main (one re-ask each). B passes on main too (the switch already replaces the stage video) and
 * guards the "another card" rule. An aborted load (MEDIA_ERR_ABORTED) is also never re-asked; a test cannot give a
 * <video> that error code by hand, so the WebKit phone lane (and its VIDEO_TRACE on a red) is that part's proof.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openClient, sleep } = require('./fixtures/review-stage-fixture.js');

const failures = [];
let checks = 0;
function expect(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

async function ready(t) {
  await t.page.waitForFunction(() => document.getElementById('svReviewStage')?.shadowRoot?.querySelector('.fv-player')?.dataset.state === 'ready', null, { timeout: 30000 });
  await sleep(500);
}
// Until no address has been asked for 1.5 s.
async function quiet(t) {
  let last = Date.now();
  const on = r => { if (/\/functions\/v1\/frameio-view/.test(r.url())) last = Date.now(); };
  t.page.on('request', on);
  while (Date.now() - last < 1500) await sleep(100);
  t.page.off('request', on);
}
// The page also asks, once, for the next waiting video's address (872). That one is over before the counting starts, so
// every ask counted here is a re-ask.
async function countAddressAsks(t) {
  await quiet(t);
  const asks = [];
  t.page.on('request', r => { if (/\/functions\/v1\/frameio-view/.test(r.url()) && r.method() === 'POST') asks.push(r.postData() || ''); });
  return asks;
}
// Two error events on a video: the first moves it to the smaller file, the second is the one that would re-ask.
const twoErrors = 'for (let i = 0; i < 2; i++) { v.dispatchEvent(new Event("error")); await new Promise(r => setTimeout(r, 150)); }';

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    // A. Taken out of the page.
    {
      const t = await openClient(browser, origin, { flags: 'on' });
      await ready(t);
      const asks = await countAddressAsks(t);
      await t.page.evaluate(new Function('return (async () => { const sr = document.getElementById("svReviewStage").shadowRoot; const v = sr.querySelector("video"); const h = sr.getElementById("fvHost") || v.closest(".fv-player").parentElement; h.remove(); ' + twoErrors + ' })()'));
      await sleep(1200);
      expect(asks.length === 0, 'A. a video taken out of the page asks for no new address (' + asks.length + ' asked)');
      await t.ctx.close();
    }
    // B. The stage has moved to another card.
    {
      const t = await openClient(browser, origin, { flags: 'on' });
      await ready(t);
      const asks = await countAddressAsks(t);
      await t.page.evaluate(() => { window.__leaving = document.getElementById('svReviewStage').shadowRoot.querySelector('video'); });
      const moved = await t.page.evaluate(() => { const sr = document.getElementById('svReviewStage').shadowRoot; const chip = Array.from(sr.querySelectorAll('.chipp[data-id]')).find(c => !c.classList.contains('cur')); if (!chip) return ''; chip.click(); return chip.dataset.id; });
      expect(!!moved, 'B. the strip offers another card to move to (' + moved + ')');
      await ready(t);
      await quiet(t);
      const before = asks.length;
      const same = await t.page.evaluate(() => document.getElementById('svReviewStage').shadowRoot.querySelector('video') === window.__leaving);
      // If the page kept the same element for the new card, B says nothing about leaving: report it plainly.
      expect(!same, 'B. the new card plays in a new video element (the previous one is the one leaving)');
      await t.page.evaluate(new Function('return (async () => { const v = window.__leaving; ' + twoErrors + ' })()'));
      await sleep(1200);
      expect(asks.length === before, 'B. the previous card\'s video asks for no new address after the stage moved (' + (asks.length - before) + ' asked)');
      await t.ctx.close();
    }
    // D. The page is leaving.
    {
      const t = await openClient(browser, origin, { flags: 'on' });
      await ready(t);
      const asks = await countAddressAsks(t);
      await t.page.evaluate(new Function('return (async () => { const v = document.getElementById("svReviewStage").shadowRoot.querySelector("video"); window.dispatchEvent(new Event("beforeunload")); ' + twoErrors + ' })()'));
      await sleep(1200);
      expect(asks.length === 0, 'D. while the page is leaving, the stage video asks for no new address (' + asks.length + ' asked)');
      await t.ctx.close();
    }
    // E. Control: the page stayed after all, so a real error re-asks again.
    {
      const t = await openClient(browser, origin, { flags: 'on' });
      await ready(t);
      const asks = await countAddressAsks(t);
      await t.page.evaluate(new Function('return (async () => { const v = document.getElementById("svReviewStage").shadowRoot.querySelector("video"); window.dispatchEvent(new Event("beforeunload")); await new Promise(r => setTimeout(r, 1800)); ' + twoErrors + ' })()'));
      await sleep(1500);
      expect(asks.length === 1, 'E. when the page stays after all, the stage video re-asks once again (' + asks.length + ' asked)');
      await t.ctx.close();
    }
    // C. Control: the player on stage still recovers.
    {
      const t = await openClient(browser, origin, { flags: 'on' });
      await ready(t);
      const asks = await countAddressAsks(t);
      await t.page.evaluate(new Function('return (async () => { const v = document.getElementById("svReviewStage").shadowRoot.querySelector("video"); ' + twoErrors + ' })()'));
      await sleep(1500);
      expect(asks.length === 1, 'C. the video on stage still asks for a new address once after its errors (' + asks.length + ' asked)');
      await t.ctx.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  console.log(`review-stage-player-leaving-browser: ${checks} checks, ${failures.length} failures`);
  if (failures.length) process.exit(1);
})().catch(e => { console.error(e && e.message || e); process.exit(1); });
