'use strict';
/*
 * THE CLIENT LINK ON A COMPUTER: "N posts are waiting for you in <month>" opens that month with the first waiting post in
 * view, also on a short laptop window where its week is below the fold. Real browser, fully offline, the review stage
 * fixture (fictional client, cards and token).
 * Also: a first load that fails is retried by itself.
 * Also: a finished post's chip in the strip shows "Video Visual Caption" whole beside its check mark.
 */
require('./helpers/closed-browser');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { open, openClient, waitNew, sleep } = require('./fixtures/review-stage-fixture.js');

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
    // Every post approved: each finished chip in the strip shows its three words whole.
    {
      const seed = await open(browser, origin, { stage: 'client' });
      const state = seed.state;
      await seed.ctx.close();
      state.cards.forEach(c => { c.video_deliverable_id = 'video_' + c.id; c.graphic_deliverable_id = 'graphic_' + c.id; });
      const t = await openClient(browser, origin, { flags: 'on', width: 1440, state, creates: true });
      await waitNew(t);
      const stage = t.page.locator('#svReviewStage');
      for (let i = 0; i < 20 && !await stage.locator('.chipp.done').count(); i++) {
        const finish = stage.locator('.finish:visible').first();
        if (await finish.count() && await finish.isEnabled()) await finish.click();
        else await stage.locator('[data-ok]:visible').first().click({ timeout: 2000 }).catch(() => {});
        await sleep(600);
      }
      await stage.locator('.chipp.done').first().waitFor();
      const words = await t.page.evaluate(() => {
        const list = document.getElementById('svReviewStage').shadowRoot.querySelector('.chipp.done .cd.ct');
        return [list.clientWidth, list.scrollWidth];
      });
      expect(words[1] <= words[0], 'a finished chip shows its words whole ' + words);
      expect(!t.errors.length, 'no page errors: ' + t.errors.join(' | '));
      await t.ctx.close();
    }
    // A title with no spaces (a file name) wraps instead of running under the team column.
    {
      const seed = await open(browser, origin, { stage: 'client' });
      const state = seed.state;
      await seed.ctx.close();
      state.cards.find(c => c.id === 'rs1').name = 'Howtostopscrollingatnightwhenyouhaveanearlymorningandfiveotherthingstodobeforebed';
      const t = await openClient(browser, origin, { flags: 'on', width: 1280, state });
      await waitNew(t);
      const head = t.page.locator('#svReviewStage .sd-t h2');
      await head.waitFor();
      const over = await head.evaluate(h => { const words = document.createRange(); words.selectNodeContents(h); const team = h.getRootNode().querySelector('.sd-head, .sd-t').closest('.stage').querySelector('textarea').getBoundingClientRect(); return Math.round(words.getBoundingClientRect().right - team.left); });
      expect(over <= 0, 'a long unbroken title stops before the team column (' + over + ' px over)');
      await t.ctx.close();
    }
    // A first read that fails is tried again by itself once the connection is back.
    {
      let down = true;
      const t = await open(browser, origin, { stage: 'client', flags: 'on', width: 1440 });
      await t.ctx.route('**/rest/v1/calendar_posts*', route => down ? route.abort('connectionfailed') : route.fallback());
      await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: 'Fixture Studio', v: 'calendar', t: 'fixture-review-stage-token' }), { waitUntil: 'domcontentloaded' });
      await t.page.locator('.cal-error').waitFor({ timeout: 30000 });
      down = false;
      await t.page.evaluate(() => window.dispatchEvent(new Event('online')));
      const back = await t.page.locator('#svReviewStage [data-ok]').first().waitFor({ timeout: 15000 }).then(() => true, () => false);
      expect(back, 'the page loads by itself when the connection returns');
      await t.ctx.close();
    }
    // A web address in a message can be pressed, sends no referrer (the client link carries its key in the address),
    // and anything else in the words stays words.
    {
      const t = await openClient(browser, origin, { flags: 'on', width: 1280, height: 720, polish: true, collab: true, mergeComments: true });
      await waitNew(t);
      const card = t.state.cards.find(c => c.id === 'rs1');
      card.updated_at = new Date().toISOString();
      card.video_tweaks = JSON.stringify([{ id: 'l1', role: 'smm', author: 'Synchro team', audience: 'client', created_at: '2026-10-12T10:00:00.000Z',
        body: 'Like <b>this</b>: https://example.invalid/a?x=1&y=2.' }]);
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await waitNew(t);
      const link = t.page.locator('#svReviewStage a.msg-link');
      await link.first().waitFor({ state: 'attached', timeout: 15000 });
      const got = await link.first().evaluate(a => [a.getAttribute('href'), a.rel, a.target, a.closest('.cpm-x').textContent, a.closest('.cpm-x').querySelectorAll('b').length]);
      expect(got[0] === 'https://example.invalid/a?x=1&y=2', 'the address is the link, without the full stop: ' + got[0]);
      expect(/noreferrer/.test(got[1]) && got[2] === '_blank', 'it opens in a new tab and sends no referrer');
      expect(got[3] === 'Like <b>this</b>: https://example.invalid/a?x=1&y=2.' && got[4] === 0, 'the words are unchanged and nothing else became markup');
      await t.ctx.close();
    }
    // A post with no video (a carousel, its video marked N/A) is not told a video is coming.
    {
      const t = await openClient(browser, origin, { flags: 'on', width: 1280, height: 720, polish: true, collab: true });
      await waitNew(t);
      Object.assign(t.state.cards.find(c => c.id === 'rs1'), { asset_url: '', video_status: 'N/A', updated_at: new Date().toISOString() });
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await waitNew(t);
      await t.page.locator('[data-tab="organizer"]:visible').click();
      const card = t.page.locator('.cal-card[data-pid="rs1"]').first();
      await card.waitFor({ timeout: 15000 }).catch(async () => console.log(await t.page.evaluate(() => [calState.view, [...document.querySelectorAll('.cal-card')].map(e => e.dataset.pid).join(), (calState.posts || []).length])));
      const text = await card.innerText();
      expect(!/coming soon/i.test(text), 'a photo post is not told a video is coming: ' + text.replace(/\s+/g, ' ').slice(0, 120));
      await t.ctx.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  if (failures.length) { console.error(failures.length + ' failed'); process.exit(1); }
  console.log('all passed');
})().catch(e => { console.error(e); process.exit(1); });
