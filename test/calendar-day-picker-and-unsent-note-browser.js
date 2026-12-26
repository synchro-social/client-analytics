'use strict';
/*
 * Two ideas the owner said yes to on 25 Dec 2026, on the account managers' Calendar.
 *  1. The day picker of a card starts its weeks on Monday, as Month does, and shows a dot for each other post already on
 *     a day (three at most). The dots are said in words too. Other pickers stay as they were.
 *  2. "Not sent yet" beside Notes on a card with words typed in the box and left there. It goes when they do, and it
 *     never makes the card higher.
 * Offline: a fictional client, no backend.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet, cards } = require('../qa/calendar-scroll-perf/measure.js');

const failures = [];
let checks = 0;
function expect(value, message) { if (value) checks++; else { failures.push(message); console.error('FAIL  ' + message); } }

const iso = d => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
// The next month that begins on a Monday, so the first day drawn tells the two kinds of week apart.
const FIRST = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1, 12);
while (FIRST.getDay() !== 1) FIRST.setMonth(FIRST.getMonth() + 1);
const MONTH = iso(FIRST).slice(0, 7);
const SUNDAY_BEFORE = iso(new Date(FIRST.getFullYear(), FIRST.getMonth(), 0, 12));
const day = n => MONTH + '-' + String(n).padStart(2, '0');
const DAYS = [day(10), day(11), day(12), day(12), day(18), day(18), day(18), day(18)];

async function picker(page) {
  await page.locator('.cal-card[data-pid="c1"] .cal-date-chip').click();
  await page.waitForSelector('.dp-popup');
  const read = () => page.evaluate(() => ({
    heads: [...document.querySelectorAll('.dp-popup .dp-dow')].map(e => e.textContent).join(''),
    first: document.querySelector('.dp-popup [data-dp-day]').getAttribute('data-dp-day'),
    dots: Object.fromEntries([...document.querySelectorAll('.dp-popup [data-dp-day]')].map(e => [e.getAttribute('data-dp-day'), e.querySelectorAll('.dp-posts i').length]).filter(x => x[1])),
    said: Object.fromEntries([...document.querySelectorAll('.dp-popup [data-dp-day]')].map(e => [e.getAttribute('data-dp-day'), e.getAttribute('aria-label')])),
    size: [...document.querySelectorAll('.dp-popup [data-dp-day]')].map(e => e.offsetWidth + 'x' + e.offsetHeight).filter((x, i, all) => all.indexOf(x) === i).length,
    focused: document.activeElement.getAttribute('data-dp-day'),
  }));
  const now = await read();
  expect(now.heads === 'MTWTFSS', 'weeks start on Monday: ' + now.heads);
  expect(now.first === day(1), 'the first day drawn is Monday the 1st: ' + now.first);
  expect(JSON.stringify(now.dots) === JSON.stringify({ [day(11)]: 1, [day(12)]: 2, [day(18)]: 3 }), 'a dot for each other post, three at most, none for the card itself: ' + JSON.stringify(now.dots));
  expect(/, 1 post$/.test(now.said[day(11)]) && /, 4 posts$/.test(now.said[day(18)]) && !/post/.test(now.said[day(10)]), 'the posts are said in words: ' + now.said[day(18)]);
  expect(now.size <= 2, 'the dots do not change the size of a day');
  await page.keyboard.press('Home');
  expect((await read()).focused === day(8), 'Home goes to Monday');
  await page.keyboard.press('End');
  expect((await read()).focused === day(14), 'End goes to Sunday');
  await page.locator('.dp-popup [data-dp-day="' + day(16) + '"]').click();
  expect(await page.locator('.cal-card[data-pid="c1"] .cal-fld-date-input').inputValue() === day(16), 'a press on a day still picks that day');
  // A picker that is not a card's.
  await page.evaluate(iso => {
    document.body.insertAdjacentHTML('beforeend', '<div data-sv-date-picker id="other" style="position:fixed;top:0;left:0;z-index:99999;width:40px;height:40px"><button type="button" data-sv-date-trigger aria-expanded="false">x</button><input type="date" hidden value="' + iso + '"></div>');
  }, day(10));
  await page.locator('#other button').click();
  const other = await read();
  expect(other.heads === 'SMTWTFS' && other.first === SUNDAY_BEFORE && !Object.keys(other.dots).length, 'another picker is as it was: ' + JSON.stringify([other.heads, other.first]));
  await page.keyboard.press('Escape');
  await page.evaluate(() => document.getElementById('other').remove());
}

async function unsentNote(page) {
  const card = page.locator('.cal-card[data-pid="c2"]');
  const mark = page.locator('.cal-note-waits');
  const height = () => card.evaluate(e => e.offsetHeight);
  const before = await height();
  expect(await mark.count() === 0, 'no mark to begin with');
  await card.locator('.cal-comments-btn').click();
  const box = page.locator('#calCommentsModal textarea').last();
  await box.fill('Half a thought');
  await page.evaluate(() => closeCalComments());
  await page.waitForTimeout(400);
  expect(await mark.count() === 1 && await card.locator('.cal-note-waits').textContent() === 'Not sent yet', 'the card says a note is not sent yet, and no other card does');
  expect(await height() === before, 'the card is no higher');
  for (const [name, view] of [['Month', 'month'], ['Sheet', 'organizer']]) {
    await page.evaluate(v => document.querySelector('#calView .cal-view-btn[data-cal-view="' + v + '"]').click(), view);
    await page.waitForTimeout(600);
    if (name === 'Sheet') expect(await card.locator('.cal-note-waits').count() === 1, 'the mark is there after a look at Month');
  }
  for (const size of ['xs', 's', 'm', 'l']) {
    await page.evaluate(z => { calState.zoom = z; _calApplyZoom(); }, size);
    await page.waitForTimeout(250);
    const fits = await card.evaluate(e => {
      const m = e.querySelector('.cal-note-waits').getBoundingClientRect(), c = e.getBoundingClientRect();
      const b = e.querySelector('.cal-comments-btn');
      return m.right <= c.right - 8 && m.width > 40 && b.offsetHeight < 34;
    });
    expect(fits, 'size ' + size + ': the mark stays on one line inside the card');
  }
  await card.locator('.cal-comments-btn').click();
  expect(await box.inputValue() === 'Half a thought', 'the words are still in the box');
  await box.fill('');
  await page.evaluate(() => closeCalComments());
  await page.waitForTimeout(400);
  expect(await mark.count() === 0, 'words taken out: the mark goes');
}

(async () => {
  const server = await serveStatic();
  const browser = await chromium.launch();
  try {
    const list = cards(DAYS.length).map((c, i) => ({ ...c, id: 'c' + (i + 1), order_index: i + 1, scheduled_date: DAYS[i] }));
    const { page, errors } = await openSheet(browser, 'http://127.0.0.1:' + server.address().port, list.length, { cards: list, flags: { sheet_fit_v1: { all: true } }, width: 1440, height: 900 });
    await picker(page);
    await unsentNote(page);
    expect(errors.length === 0, 'no page errors: ' + errors.join(' / '));
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error(failures.length + ' failed, ' + checks + ' passed'); process.exit(1); }
  console.log('PASS  calendar day picker and unsent note: ' + checks + ' checks');
})().catch(error => { console.error(error); process.exit(1); });
