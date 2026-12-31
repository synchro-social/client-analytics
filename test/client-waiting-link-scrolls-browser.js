'use strict';
/*
 * THE CLIENT LINK ON A COMPUTER: "N posts are waiting for you in <month>" opens that month with the first waiting post in
 * view, also on a short laptop window where its week is below the fold. Real browser, fully offline, the review stage
 * fixture (fictional client, cards and token).
 */
require('./helpers/closed-browser');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openClient, waitNew, sleep } = require('./fixtures/review-stage-fixture.js');

const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    for (const height of [640, 720, 900]) {
      const t = await openClient(browser, origin, { flags: 'on', width: 1280, height, finished: true });
      await waitNew(t);
      await t.page.locator('button:visible', { hasText: /^Month/ }).first().click();
      await t.page.locator('.cal-elsewhere:visible').click();
      await sleep(600);
      // 23 October is the fixture's first waiting post.
      const at = await t.page.evaluate(() => {
        const cell = document.querySelector('#calBody .cal-month-cell[data-iso="2026-10-23"]');
        const heads = document.querySelector('#calBody .cal-month-heads');
        if (!cell) return null;
        const r = cell.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, under: heads.getBoundingClientRect().bottom, height: window.innerHeight };
      });
      expect(at && at.bottom <= at.height && at.top >= at.under - 1, height + ' px: the first waiting post is in view ' + JSON.stringify(at));
      expect(!t.errors.length, 'no page errors: ' + t.errors.join(' | '));
      await t.ctx.close();
    }
    // On a short computer window the Review video keeps a watchable size and Approve stays on the first screen.
    for (const [width, height] of [[1366, 650], [960, 600]]) {
      const t = await openClient(browser, origin, { flags: 'on', width, height });
      await waitNew(t);
      await sleep(600);
      const at = await t.page.evaluate(() => {
        const root = document.getElementById('svReviewStage').shadowRoot;
        return { video: root.querySelector('.view').getBoundingClientRect().height, approve: root.querySelector('[data-ok="video"]').getBoundingClientRect().bottom, height: window.innerHeight };
      });
      expect(at.video >= 250, width + 'x' + height + ': the video is at least 250 px tall ' + JSON.stringify(at));
      expect(at.approve <= at.height + 20, width + 'x' + height + ': Approve is on the first screen');
      await t.ctx.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  if (failures.length) { console.error(failures.length + ' failed'); process.exit(1); }
  console.log('all passed');
})().catch(e => { console.error(e); process.exit(1); });
