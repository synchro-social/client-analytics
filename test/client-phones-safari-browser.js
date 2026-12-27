'use strict';
/*
 * WHAT CLIENTS OPEN ON THEIR PHONES, ALSO IN SAFARI'S ENGINE (27 Dec 2026). Real browser, fully offline, fictional client.
 *   strip    Month opened from the Caption step starts right under the tabs, not under a blank strip as high as the
 *            answer bar;
 *   refused  a change that could not be saved: the reason is on screen and stays there, with the cursor in the empty box;
 *   form     the onboarding form fits every phone, and its fields are 16px, or an iPhone zooms the page in on a tap;
 *   place    Month keeps its place when the posts take the skeleton's place (only WebKit puts the page back at the top).
 * Every part fails on the code before. PHONES_ENGINES=webkit runs one engine, --only=form one part.
 */
const playwright = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const F = require('./fixtures/review-stage-fixture.js');

const ENGINES = (process.env.PHONES_ENGINES || 'chromium,webkit').split(',');
const ONLY = (process.argv.find(a => a.startsWith('--only=')) || '').slice(7);
const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
const { sleep, inS } = F;
async function until(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < (ms || 12000)) { if (await fn()) return true; await sleep(60); } return false; }
const PHONE = { isMobile: true, hasTouch: true, deviceScaleFactor: 1 };
const client = (browser, origin, opt) => F.openClient(browser, origin, Object.assign({ flags: 'on', polish: true, nativeReceipts: true, project: true, width: 390, height: 664, context: PHONE }, opt));

async function strip(browser, origin, at) {
  const t = await client(browser, origin, { linkedParts: true, unscheduled: true });
  await F.waitNew(t); await sleep(800);
  await inS(t.page, '[data-step="caption"]').first().tap();
  await inS(t.page, '[data-ok="caption"]').first().waitFor();
  await inS(t.page, '[data-tab="month"]').tap();
  await t.page.waitForSelector('#calBody .cal-month-header');
  await sleep(500);
  const gap = await t.page.evaluate(() => {
    const tabs = document.getElementById('svReviewStage').shadowRoot.querySelector('[data-tab="month"]').getBoundingClientRect();
    return Math.round(document.querySelector('#calBody .cal-month-header').getBoundingClientRect().top - tabs.bottom);
  });
  expect(gap >= 0 && gap < 40, at + 'Month starts right under the tabs after the Caption step (' + gap + ' px)');
  expect(!t.errors.length, at + 'no page errors (' + t.errors.join(' | ') + ')');
  await t.ctx.close();
}

async function refused(browser, origin, at) {
  const t = await client(browser, origin, { nativeReceipts: false, project: false });
  await F.waitNew(t); await sleep(800);
  t.state.writeRefuse = 99;
  await inS(t.page, '[data-chg="video"]').first().tap();
  await inS(t.page, '#ta').tap();
  await t.page.keyboard.type('Please cut the pause');
  await t.page.evaluate(() => window.scrollBy(0, 400));
  await sleep(300);
  await inS(t.page, '.compose button:has-text("Ask for change")').tap();
  const reason = () => t.page.evaluate(() => {
    const e = document.getElementById('svReviewStage').shadowRoot.querySelector('#drow .err:not(.slow)');
    const b = e && e.getBoundingClientRect();
    return b && { top: Math.round(b.top), bottom: Math.round(b.bottom), text: e.innerText.replace(/\s+/g, ' ') };
  });
  await until(reason);
  await sleep(1800);   // the page has gone up, and nothing has pulled it down again
  const e = await reason();
  expect(e && /Not saved/.test(e.text) && e.top >= 0 && e.bottom <= 664, at + 'the reason of a refused change stays on screen (' + JSON.stringify(e) + ')');
  await t.ctx.close();
}

async function form(browser, origin, at) {
  // wide: a phone's own font can be wider than this computer's; that pushed a whole section out at 320 in one engine only.
  for (const [kind, width, wide] of [['1', 320], ['1', 320, true], ['1', 375], ['1', 390], ['ai', 360]]) {
    const ctx = await browser.newContext(Object.assign({ viewport: { width, height: 664 }, serviceWorkers: 'block' }, PHONE));
    await ctx.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
    const page = await ctx.newPage();
    await page.goto(origin + '/index.html?onboarding=' + kind);
    await page.locator('.ob-stp').first().waitFor();
    if (wide) await page.addStyleTag({ content: '.ob-card *{letter-spacing:1.2px !important}' });
    await sleep(400);
    const m = await page.evaluate(() => {
      const card = document.querySelector('.ob-card').getBoundingClientRect(), seen = e => e.offsetWidth > 1;
      return { cut: [...document.querySelectorAll('.ob-stp, .ob-label, .ob-input, .ob-pill-opt')].filter(e => seen(e) && e.getBoundingClientRect().right > card.right).length,
        small: [...document.querySelectorAll('.ob-input')].filter(e => seen(e) && parseFloat(getComputedStyle(e).fontSize) < 16).length };
    });
    expect(!m.cut, at + 'form ' + kind + ' at ' + width + (wide ? ', wider font' : '') + ': nothing is cut off at the right (' + m.cut + ')');
    expect(!m.small, at + 'form ' + kind + ' at ' + width + (wide ? ', wider font' : '') + ': every field is at least 16px (' + m.small + ' smaller)');
    await ctx.close();
  }
}

async function place(browser, origin, at) {
  const day = n => { const d = new Date(Date.now() + n * 864e5); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const base = F.cards('client')[0];
  const state = { cards: [0, 1, 2, 3, 4, 5].map(i => Object.assign({}, base, { id: 'q' + i, name: 'Post ' + i, scheduled_date: day(i - 3) })),
    upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0, postsDelay: 2500 };
  const t = await client(browser, origin, { state, collab: true, width: 1366, height: 560, context: {} });
  await t.page.waitForFunction(() => typeof onCalViewChange === 'function' && typeof calState === 'object' && calState.loading);
  await t.page.evaluate(() => onCalViewChange('month'));
  await t.page.waitForSelector('#calBody .cal-month-grid');
  await sleep(300);
  await t.page.evaluate(() => window.scrollBy(0, 40));
  await sleep(200);
  const before = await t.page.evaluate(() => ({ y: Math.round(scrollY), loading: calState.loading }));
  await t.page.waitForFunction(() => !calState.loading && document.querySelector('#calBody [data-preview-post]'));
  await sleep(500);
  const after = await t.page.evaluate(() => Math.round(scrollY));
  expect(before.loading && before.y > 0, at + 'Month is scrolled while it is loading (' + JSON.stringify(before) + ')');
  expect(after >= before.y, at + 'and is not back at the top once the posts are in (' + before.y + ' then ' + after + ')');
  await t.ctx.close();
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  for (const engine of ENGINES) {
    const browser = await playwright[engine].launch();
    for (const part of [strip, refused, form, place]) {
      if (ONLY && ONLY !== part.name) continue;
      const at = engine + ', ' + part.name + ': ';
      try { await part(browser, origin, at); } catch (e) { expect(false, at + 'stopped: ' + String(e && e.message || e).split('\n')[0]); }
    }
    await browser.close();
  }
  server.close();
  console.log(failures.length ? '\n' + failures.length + ' failure(s)' : '\nclient-phones-safari-browser: all passed');
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
