'use strict';
/*
 * THE CLIENT LINK ON A COMPUTER, walked (31 Dec 2026). Real browser, fully offline, the review stage fixture
 * (fictional client, cards and token).
 *   - a tab picked after Month scrolled down to today opens at its top, so Week's day names are on screen;
 *   - Week's year stands apart from its last date ("3 Jan 2027", not "3 Jan2027");
 *   - Notes calls a client's change "Change asked", never the team's "Tweak";
 *   - the "Done … Undo" message after Finish reviewing covers no button at 1024 or 1440;
 *   - a post waiting on the client with no video link offers no "Approve the video", only Ask for a change.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { open, openClient, waitNew, sleep } = require('./fixtures/review-stage-fixture.js');

const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
async function tab(t, v) {
  await t.page.locator('#svReviewStage, .cal-view-toggle').first().waitFor();
  await t.page.evaluate(x => onCalViewChange(x), v);
  await sleep(900);
}

async function topAfterMonth(browser, origin) {
  const t = await openClient(browser, origin, { flags: 'on', width: 1280, height: 720, finished: true, extraCards: 53 });
  await waitNew(t);
  // A long December, so Month has somewhere to scroll to.
  await tab(t, 'month');
  await t.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  expect(await t.page.evaluate(() => window.scrollY) > 0, 'Month scrolls on a short screen');
  await tab(t, 'week');
  expect(await t.page.evaluate(() => window.scrollY) === 0, 'Week opens at its top after Month');
  const gap = await t.page.evaluate(() => {
    const year = document.querySelector('.cal-week-year');
    if (!year) return null;
    const rects = node => { const r = document.createRange(); r.selectNodeContents(node); return r; };
    const digits = document.createRange();
    const text = year.firstChild; digits.setStart(text, text.data.search(/\d/)); digits.setEnd(text, text.data.length);
    return digits.getBoundingClientRect().left - rects(year.previousSibling).getBoundingClientRect().right;
  });
  expect(gap !== null && gap > 2, 'a space stands before the year in Week (' + gap + ' px)');
  expect(!t.errors.length, 'no page errors: ' + t.errors.join(' | '));
  await t.ctx.close();
}

async function nothingToApprove(browser, origin) {
  const seed = await open(browser, origin, { stage: 'client' });
  const state = seed.state; await seed.ctx.close();
  state.cards[0].asset_url = '';
  const t = await openClient(browser, origin, { flags: 'on', width: 1280, state });
  await waitNew(t);
  const stage = t.page.locator('#svReviewStage');
  await stage.locator('[data-chg="video"]').first().waitFor();
  expect(await stage.locator('[data-ok="video"]').count() === 0, 'no Approve for a video that is not there');
  expect((await stage.locator('.ap-note').first().innerText()).includes('no video to approve yet'), 'the page says why');
  expect(!t.errors.length, 'no page errors: ' + t.errors.join(' | '));
  await t.ctx.close();
}

async function notesWords(browser, origin) {
  const t = await openClient(browser, origin, { flags: 'on', width: 1280, height: 720, thread: true, finished: true, collab: true });
  await waitNew(t);
  await tab(t, 'organizer');
  await t.page.getByRole('button', { name: 'Notes' }).first().click({ timeout: 30000 });
  const tag = t.page.locator('.cal-cm-type-tag.is-tweak').first();
  await tag.waitFor();
  expect((await tag.textContent()).trim() === 'Change asked', 'Notes says Change asked to a client');
  expect(!t.errors.length, 'no page errors: ' + t.errors.join(' | '));
  await t.ctx.close();
}

async function doneMessageCoversNothing(browser, origin, width) {
  const seed = await open(browser, origin, { stage: 'client' });
  const state = seed.state; await seed.ctx.close();
  state.cards = state.cards.slice(0, 2);
  const t = await openClient(browser, origin, { flags: 'on', width, height: 720, linkedParts: true, nativeReceipts: true, project: true, state });
  await waitNew(t);
  const stage = t.page.locator('#svReviewStage');
  for (let i = 0; i < 3; i++) { await stage.locator('[data-ok]:visible').first().click(); await sleep(900); }
  await stage.locator('#finishBtn').click();
  await stage.locator('.toast.on').waitFor();
  await sleep(400);
  const covered = await t.page.evaluate(() => {
    const root = document.getElementById('svReviewStage').shadowRoot, toast = root.querySelector('.toast.on'), a = toast.getBoundingClientRect();
    return [...root.querySelectorAll('button,a,textarea')].filter(e => {
      const b = e.getBoundingClientRect();
      return !toast.contains(e) && b.width && b.left < a.right && b.right > a.left && b.top < a.bottom && b.bottom > a.top;
    }).map(e => e.id || e.innerText.slice(0, 30));
  });
  expect(!covered.length, 'the Done message covers no button at ' + width + ' (' + covered.join(', ') + ')');
  await t.ctx.close();
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    await topAfterMonth(browser, origin);
    await nothingToApprove(browser, origin);
    await notesWords(browser, origin);
    for (const width of [1024, 1440]) await doneMessageCoversNothing(browser, origin, width);
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error(failures.length + ' failed'); process.exit(1); }
  console.log('client desktop walk ok');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
