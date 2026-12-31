'use strict';
/*
 * THE CLIENT LINK ON A COMPUTER, walked (31 Dec 2026). Real browser, fully offline, the review stage fixture
 * (fictional client, cards and token).
 *   - a tab picked after Month scrolled down to today opens at its top, so Week's day names are on screen;
 *   - Week's year stands apart from its last date ("3 Jan 2027", not "3 Jan2027").
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openClient, waitNew, sleep } = require('./fixtures/review-stage-fixture.js');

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

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    await topAfterMonth(browser, origin);
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error(failures.length + ' failed'); process.exit(1); }
  console.log('client desktop walk ok');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
