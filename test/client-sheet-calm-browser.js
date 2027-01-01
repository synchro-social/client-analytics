'use strict';
/*
 * THE CLIENT'S SHEET CARDS, CALMER (Sidney, 26 Dec 2026).
 *
 * One button at the foot of a card names every part that waits for the client ("Review video, visual and caption") and
 * opens that post's review page over the Sheet, the window Month and Week open. It replaces a "Needs your OK" label for
 * each part; the other parts keep theirs. The button follows each answer, and goes with the last one. The client reads
 * "Visual", as on the review page, and "Mon 28 Dec"; a Call to action with nothing in it is not there. The team's own
 * Sheet is as it was.
 *
 * Real browser, fully offline, the shared mocked backend (one fictional client).
 * Run: node test/client-sheet-calm-browser.js   (SHOTS=<folder> keeps a picture of each size)
 */
const path = require('path');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { SLUG, FRAME, openClient, sleep } = require('./fixtures/review-stage-fixture.js');

const failures = [];
let checks = 0;
function expect(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

const now = new Date(), YEAR = now.getFullYear();
const pad = n => String(n).padStart(2, '0');
const today = `${YEAR}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const words = (y, m, d) => { const x = new Date(y, m, d); return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][x.getDay()] + ' ' + d + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m]; };
const card = (id, order, name, [video, graphic, caption], extra) => Object.assign({
  id, client: SLUG, name, status: video, order_index: order, updated_at: '2026-10-10T12:00:00.000Z', scheduled_date: today,
  video_status: video, graphic_status: graphic, caption_status: caption, asset_url: FRAME, thumbnail_url: 'https://media.fixture.test/poster-p.png',
  caption: 'Start with the change.', cta: '', video_deliverable_id: 'del_' + id, graphic_deliverable_id: 'gra_' + id, linear_issue_id: '',
  video_tweaks: '[]', graphic_tweaks: '[]', caption_tweaks: '[]', comments: [], graphic_comments: [], caption_comments: [],
}, extra);
const OK = 'Client Approval';
const cards = () => [
  card('c_all', 1, 'Everything to review', [OK, OK, OK]),
  card('c_mix', 2, 'Video being changed', ['Tweaks Needed', OK, OK], { cta: 'Save this for later.' }),
  card('c_team', 4, 'Still with the team', ['In Progress', 'Kasper Approval', 'For SMM Approval'], { caption: 'One more line of the caption.\n\n'.repeat(14) }),
  card('c_done', 3, 'Scheduled already', ['Scheduled', 'Scheduled', 'Scheduled']),
];

async function visit(browser, origin, opt) {
  const t = await openClient(browser, origin, Object.assign({ stage: 'client', flags: 'on', polish: true, collab: true, nativeReceipts: true, project: true, width: 1440, height: 900,
    state: { cards: cards(), upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 } }, opt));
  t.page.setDefaultTimeout(10000);
  await t.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && calState.posts.length > 0);
  await t.page.evaluate(() => onCalViewChange('organizer'));
  await t.page.waitForSelector('.cal-card[data-pid="c_all"]');
  return t;
}
const read = (t, id) => t.page.evaluate(pid => {
  const c = document.querySelector('.cal-card[data-pid="' + pid + '"]'), b = c.querySelector('.cal-client-review');
  const box = b && b.getBoundingClientRect(), own = c.getBoundingClientRect();
  return { button: b ? b.innerText.trim() : '', pills: [...c.querySelectorAll('[data-comp-pill]')].map(e => e.textContent).join(', '), date: c.querySelector('.cal-date-txt').textContent,
    cta: !!c.querySelector('[data-fld="cta"]'), tall: b ? Math.round(box.height) : 0, inside: !b || (box.left >= own.left && box.right <= own.right && b.scrollWidth <= b.clientWidth + 1) };
}, id);
const stage = (t, fn) => t.page.evaluate(source => (0, eval)('(' + source + ')')(document.getElementById('svReviewStage').shadowRoot), String(fn));
async function until(read, wanted) { let v; for (let i = 0; i < 80; i++) { v = await read().catch(() => null); if (v && wanted(v)) return v; await sleep(100); } return Object.assign({ late: true }, v); }
const shown = t => stage(t, r => ({ open: r.getElementById('rsApp').classList.contains('one'), title: (r.querySelector('.sd-t h2') || {}).textContent || '', step: (r.querySelector('.stp.on') || { dataset: {} }).dataset.step }));

async function size(browser, origin, at, opt, dark) {
  const t = await visit(browser, origin, opt);
  if (dark) await t.page.evaluate(() => { document.documentElement.setAttribute('data-theme', 'dark'); });
  const all = await read(t, 'c_all'), mix = await read(t, 'c_mix'), done = await read(t, 'c_done');
  expect(all.button === 'Review video, visual and caption' && !all.pills, at + ': three parts that wait are one button, no labels (' + all.button + ' | ' + all.pills + ')');
  expect(mix.button === 'Review visual and caption' && mix.pills === 'Video: Changes in progress', at + ': a part that does not wait keeps its label (' + mix.button + ' | ' + mix.pills + ')');
  expect(!done.button && done.pills === 'Video: Scheduled, Visual: Scheduled, Caption: Scheduled', at + ': nothing waits, no button (' + done.pills + ')');
  expect(all.inside && mix.inside && all.tall >= (t.page.viewportSize().width < 768 ? 44 : 32), at + ': the button is inside its card, whole and tall enough to press (' + all.tall + ')');
  expect(all.date === words(YEAR, now.getMonth(), now.getDate()), at + ': the date reads as words (' + all.date + ')');
  expect(!all.cta && mix.cta, at + ': an empty Call to action is not there, a filled one is');
  const ink = await t.page.evaluate(() => { const s = getComputedStyle(document.querySelector('.cal-client-review')); const l = c => { const n = c.match(/[\d.]+/g).slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * n[0] + 0.7152 * n[1] + 0.0722 * n[2]; }; const [a, b] = [l(s.color), l(s.backgroundColor)].sort((x, y) => y - x); return (a + 0.05) / (b + 0.05); });
  expect(ink >= 7, at + ': its words are easy to read (' + ink.toFixed(1) + ')');
  if (process.env.SHOTS) { await sleep(900); await t.page.screenshot({ path: path.join(process.env.SHOTS, at.replace(/\W+/g, '-') + '.png') }); }
  return t;
}

async function answers(t) {
  const button = t.page.locator('.cal-card[data-pid="c_all"] .cal-client-review');
  await button.click();
  let s = await until(() => shown(t), x => x.open && /Everything to review/.test(x.title));
  expect(!s.late && s.step === 'video', 'the button opens that post on the first part that waits (' + s.title + ', ' + s.step + ')');
  expect(!await t.page.locator('#calPreviewOverlay.open:visible').count(), 'and no second window with it');
  await t.page.locator('#svReviewStage [data-ok="video"]').first().click();
  await until(() => shown(t), x => x.step !== 'video');
  await t.page.keyboard.press('Escape');
  s = await until(() => shown(t), x => !x.open);
  const after = await until(() => read(t, 'c_all'), x => x.button === 'Review visual and caption');
  expect(!s.late && !after.late && after.pills === 'Video: Approved', 'back on the Sheet, the button and the labels follow the answer (' + after.button + ' | ' + after.pills + ')');
  expect(t.state.cards.find(c => c.id === 'c_all').video_status === 'Approved', 'and the approval is saved');
  expect(await t.page.evaluate(() => calState.view === 'organizer' && !!document.activeElement.closest('.cal-card[data-pid="c_all"]')), 'the client is still on the Sheet, on the same card');
  await button.focus();
  await t.page.keyboard.press('Enter');
  s = await until(() => shown(t), x => x.open && x.step === 'graphic');
  expect(!s.late, 'the keyboard opens it too, on the next part (' + s.step + ')');
  await sleep(700);   // as below: on a fast computer all of this fits in the moment after the first answer
  await t.page.locator('#svReviewStage [data-ok="graphic"]').first().click();
  await until(() => shown(t), x => x.step === 'caption');
  await sleep(700);   // the page takes no press right after it moves on by itself, so a double press approves one part
  await t.page.locator('#svReviewStage [data-ok="caption"]').first().click();
  await sleep(800);
  await t.page.keyboard.press('Escape');
  const last = await until(() => read(t, 'c_all'), x => !x.button);
  expect(!last.late && last.pills === 'Video: Approved, Visual: Approved, Caption: Approved', 'after the last answer the button is gone (' + last.pills + ')');
  expect(!t.errors.length, 'no page errors (' + t.errors.slice(0, 2).join(' | ') + ')');
}

// Every step inside the team is "In progress" to a client; the colour must not say which one it is.
async function oneColour(t) {
  const seen = await t.page.evaluate(() => [...document.querySelectorAll('.cal-card[data-pid="c_team"] [data-comp-pill]')].map(e => { const s = getComputedStyle(e); return e.textContent + ' ' + s.color + ' ' + s.backgroundColor + ' ' + s.borderColor; }));
  expect(seen.length === 3 && new Set(seen.map(x => x.replace(/^[^:]*: /, ''))).size === 1, 'three different steps inside the team look the same to a client (' + seen.join(' | ') + ')');
}

// On a short window, writing a caption leaves its Send button on the page (it was cut off under the box).
async function shortCaption(browser, origin) {
  const list = cards().map(c => c.id === 'c_all' ? Object.assign(c, { video_status: 'Approved', graphic_status: 'Approved', caption: 'One more line of the caption.\n\n'.repeat(14) }) : c);
  for (const [width, height, least] of [[1366, 650, 76], [1366, 600, 76], [1440, 900, 250]]) {
    const t = await visit(browser, origin, { width, height, state: { cards: list, upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 } });
    await t.page.evaluate(() => onCalViewChange('review'));
    await until(() => shown(t), x => /Everything to review/.test(x.title) && x.step === 'caption');
    await t.page.locator('#svReviewStage #editBtn').click();
    await t.page.locator('#svReviewStage .cap-edit textarea').waitFor();
    await sleep(500);
    const box = await stage(t, r => {
      const e = r.querySelector('.cap-edit'), card = e.closest('.tcard').getBoundingClientRect(), b = [...e.querySelectorAll('.row button')].map(x => x.getBoundingClientRect());
      return { n: b.length, under: Math.round(Math.max(...b.map(x => x.bottom)) - Math.min(card.bottom, innerHeight)), tall: Math.round(e.querySelector('textarea').getBoundingClientRect().height) };
    });
    expect(box.n >= 2 && box.under <= 0 && box.tall >= least, 'editing a caption at ' + width + 'x' + height + ': the buttons are whole and the box is tall enough (' + JSON.stringify(box) + ')');
    await t.ctx.close();
  }
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    const t = await size(browser, origin, 'computer');
    const years = await t.page.evaluate(y => [_calFmtDateShort((y + 1) + '-01-04'), _calFmtDateShort(''), _calFmtDateShort(y + '-03-09')], YEAR);
    expect(years[0] === words(YEAR + 1, 0, 4) + ' ' + (YEAR + 1) && years[1] === '' && years[2] === words(YEAR, 2, 9), 'another year is said, this one is not (' + years.join(' | ') + ')');
    await oneColour(t);
    await t.page.locator('.cal-card[data-pid="c_mix"] button:visible', { hasText: 'Notes' }).first().click();
    const ask = t.page.locator('.cal-cm-aud-btn[data-tweak="1"]:visible');
    await ask.waitFor();
    const says = await t.page.evaluate(() => [...document.querySelectorAll('.cal-cm-audience [data-tip]')].map(e => e.dataset.tip).join(' | '));
    expect(!/tweak|the card/i.test(says), 'the words over Request a change are for a client, not the team (' + says + ')');
    await t.page.keyboard.press('Escape');
    await ask.waitFor({ state: 'hidden' });
    await answers(t);
    await t.ctx.close();
    await shortCaption(browser, origin);
    await (await size(browser, origin, 'computer dark', null, true)).ctx.close();
    // A half-screen window on a computer: the Sheet's tools leave no room beside the name, so "Content calendar" leaves
    // the row whole instead of sliding under Organize.
    for (const width of [861, 900, 1440]) {
      const h = await visit(browser, origin, { width, height: 800 });
      const m = await stage(h, r => { const sub = r.querySelector('.hdr-who .sub').getBoundingClientRect(), who = r.querySelector('.hdr-who').getBoundingClientRect(); return { inside: sub.right <= who.right + 1 && sub.bottom <= who.bottom + 6, under: sub.top >= who.bottom - 1 }; });
      expect(width < 1000 ? m.under || m.inside : m.inside, width + ': the words beside the name are whole or not shown (' + JSON.stringify(m) + ')');
      // A long business name ends in dots before the Sheet's tools, never underneath them (1 Jan 2027).
      await h.page.locator('[data-tab="organizer"]:visible').first().click();
      await sleep(800);
      const name = await stage(h, r => { const e = r.querySelector('#rsName'); e.textContent = 'The Fixture Institute for Integrative Wellbeing and Family Health'; return { right: Math.round(e.getBoundingClientRect().right) }; });
      await sleep(200);
      const organize = await h.page.locator('button:visible', { hasText: 'Organize' }).first().boundingBox();
      const n = { tools: organize ? Math.round(organize.x) : null, name: name.right };
      expect(n.tools !== null && n.name <= n.tools, width + ': a long name stops before the Sheet tools (' + JSON.stringify(n) + ')');
      await h.ctx.close();
    }
    for (const width of [320, 390]) await (await size(browser, origin, 'phone ' + width, { width, height: 844, context: { isMobile: true, hasTouch: true } })).ctx.close();
    await (await size(browser, origin, 'tablet', { width: 820, height: 1180 })).ctx.close();
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error('\nclient-sheet-calm-browser: ' + failures.length + ' of ' + checks + ' checks failed'); process.exit(1); }
  console.log('client-sheet-calm-browser: all ' + checks + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });
