'use strict';
/*
 * THE CLIENT'S REVIEW ON A PHONE, AND THE MONTH THAT SHOWS WHAT WAITS FOR THEM (Sidney, 23 Dec 2026, ideas 7 and 8).
 *
 * Phone: one post fills the window. The video stands at its own shape, about three times bigger than before; Ask for a change
 * and Approve are a bar at the bottom of the window, on screen without scrolling; one line has the post's name, how many
 * wait and the posts before and after. The bar gives way while a change is written or the keyboard is up, and carries Next or
 * Finish once the part is answered. Wide videos and wide thumbnails take only the height they need. Nothing sticks out
 * sideways on any size: a phone zooms the whole page out for it. A computer sees none of this.
 *
 * Month: with Collaborative mode off a client sees the posts waiting for their OK beside the finished ones, a part of such a
 * post that is still being made stays covered, the post stays on the day after they answer, and one line counts the month.
 *
 * Real browser, fully offline, the shared mocked backend (one fictional client).
 * Run: node test/client-phone-review-bar-browser.js
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openClient, inS, waitNew, sleep, cards } = require('./fixtures/review-stage-fixture.js');

const failures = [];
let checks = 0;
function expect(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

const PHONE = (width, height) => ({ width, height, context: { isMobile: true, hasTouch: true, deviceScaleFactor: 1 } });
// Where things are, in the window's own pixels; a thing that is not drawn reads as null.
const layout = t => t.page.evaluate(() => {
  const r = document.getElementById('svReviewStage').shadowRoot;
  const box = q => { const e = typeof q === 'string' ? r.querySelector(q) : q; if (!e) return null; const b = e.getBoundingClientRect(); return b.width && b.height && getComputedStyle(e).visibility !== 'hidden' ? { l: b.left, r: b.right, t: b.top, b: b.bottom, w: b.width, h: b.height } : null; };
  return { w: innerWidth, h: innerHeight, view: box('#view'), video: box('.fv-player'), play: box('.fv-play'), ok: box('.b-ok'), ask: box('.b-ask'), steps: box('#stepper'), line: box('#pLine'), strip: box('#strip') || box('.strip'),
    next: box('.dfin .nextp') || box('.dfin .finish:not(:disabled)'), compose: box('.compose'), foot: box('.fv-open-link'),
    text: (r.getElementById('pLine') || { innerText: '' }).innerText.replace(/\s+/g, ' ').trim(), step: (r.querySelector('.stp.on') || { dataset: {} }).dataset.step,
    sideways: document.scrollingElement.scrollWidth - innerWidth, scale: visualViewport.scale };
});
async function until(t, wanted) {
  for (let i = 0; i < 80; i++) { const m = await layout(t); if (wanted(m)) return m; await sleep(100); }
  return Object.assign(await layout(t), { late: true });
}
async function phone(browser, origin, size, opt) {
  const t = await openClient(browser, origin, Object.assign({ flags: 'on', polish: true, linkedParts: true }, PHONE(...size), opt));
  t.page.setDefaultTimeout(10000);
  await waitNew(t);
  await until(t, m => m.play && m.ok);
  await sleep(600);
  return t;
}
const tap = (t, sel) => inS(t.page, sel).first().tap();

// Every size of phone people hold, as Safari and Chrome show the page (the bars taken off).
async function sizes(browser, origin) {
  for (const size of [[320, 568], [360, 640], [375, 553], [390, 664], [390, 844], [412, 839], [430, 739]]) {
    const at = size.join('x'), t = await phone(browser, origin, size), m = await layout(t);
    expect(m.ok && m.ask && m.ok.b <= m.h && m.ask.b <= m.h && m.ok.r <= m.w && m.ask.l >= 0, at + ': both answers are on screen without scrolling');
    expect(m.play && m.play.b <= m.ok.t && m.video.t >= m.steps.b, at + ': the whole video, Play included, stands between the steps and the bar (' + Math.round(m.video.h) + ' px high)');
    expect(m.sideways <= 0 && m.scale === 1, at + ': nothing sticks out sideways (' + m.sideways + ', ' + m.scale + ')');
    if (size[0] === 390 && size[1] === 664) expect(m.video.h >= 380 && Math.abs(m.video.w / m.video.h - 9 / 16) < 0.02, at + ': the video is at least 380 px high, at its own shape (' + Math.round(m.video.w) + 'x' + Math.round(m.video.h) + ')');
    expect(m.foot && m.foot.w >= 43 && m.foot.r <= m.w - 16, at + ': Open in Frame.io is inside the card');
    await t.ctx.close();
  }
}

async function wide(browser, origin) {
  const t = await phone(browser, origin, [390, 664], { orient: 'l', thumbs: 'l' });
  let m = await until(t, x => x.view && x.view.h < 230);
  expect(!m.late && m.video.h < 230 && m.play.b < m.ok.t, 'a wide video takes only the height it needs (' + Math.round(m.view.h) + ')');
  await tap(t, '[data-step="graphic"]');
  m = await until(t, x => x.step === 'graphic' && x.view.h < 230);
  expect(!m.late, 'so does a wide thumbnail (' + Math.round(m.view.h) + ')');
  await t.ctx.close();
  const side = await phone(browser, origin, [667, 375]);
  m = await layout(side);
  await inS(side.page, '.fv-play').scrollIntoViewIfNeeded();
  expect(await inS(side.page, '.dwrap').evaluate(e => getComputedStyle(e).position) === 'static', 'a phone on its side has no bar over the video');
  await side.ctx.close();
}

async function answering(browser, origin) {
  const t = await phone(browser, origin, [390, 664]);
  let m = await layout(t);
  expect(/^Why the first second matters .*1 of 7 waiting for you$/.test(m.text) && !m.strip, 'one line names the post and says how many wait, the strip is gone (' + m.text + ')');
  await tap(t, '.pl-go >> nth=1');
  m = await until(t, x => /^Three habits/.test(x.text));
  expect(!m.late && /2 of 7/.test(m.text), 'the arrow goes to the next post (' + m.text + ')');
  await tap(t, '.pl-go >> nth=0'); await until(t, x => /^Why the first/.test(x.text));
  await sleep(500);

  await tap(t, '[data-ok="video"]');
  m = await until(t, x => x.step === 'graphic');
  for (let i = 0; i < 80 && t.state.cards[0].video_status !== 'Approved'; i++) await sleep(100);
  expect(!m.late && t.state.cards[0].video_status === 'Approved', 'Approve in the bar saves and moves to the visual');
  await sleep(500);
  await tap(t, '[data-ok="graphic"]'); await until(t, x => x.step === 'caption'); await sleep(500);
  m = await layout(t);
  expect(m.ok && m.ask && m.ok.t >= m.ask.b && m.ok.b <= m.h, 'the caption has three answers: Approve on its own row');
  await tap(t, '[data-ok="caption"]');
  m = await until(t, x => x.next);
  expect(!m.late && m.next.b <= m.h && m.next.w > 300 && /Reviewed/.test(m.text), 'all answered: Finish is the bar (' + m.text + ')');
  await tap(t, '#finishBtn');
  m = await until(t, x => /^Three habits/.test(x.text));
  expect(!m.late && /1 of 6/.test(m.text), 'and it goes to the next post (' + m.text + ')');
  const undo = await inS(t.page, '#rsToast').boundingBox();
  expect(undo && undo.y + undo.height < m.ok.t - 100, 'the Undo message does not cover the bar');
  await sleep(700);

  await tap(t, '[data-chg="video"]');
  m = await until(t, x => x.compose && !x.ok);
  expect(!m.late, 'while a change is written the bar is gone');
  await inS(t.page, '#ta').fill('Please cut the pause');
  await tap(t, '.compose button:has-text("Ask for change")');
  m = await until(t, x => x.next || !x.compose);
  // The page answers at once; the save lands after it, later still on a busy machine.
  for (let i = 0; i < 80 && !/Tweaks Needed/.test(t.state.cards[1].video_status); i++) await sleep(100);
  expect(!m.late && /Tweaks Needed/.test(t.state.cards[1].video_status), 'the change is sent (' + t.state.cards[1].video_status + ')');
  expect(!t.errors.length, 'no page errors (' + t.errors.join(' | ') + ')');
  await t.ctx.close();

  const w = await phone(browser, origin, [390, 664]);
  await tap(w, '#ta');
  m = await until(w, x => !x.ok);
  expect(!m.late, 'the bar steps aside while a message is typed');
  await inS(w.page, '#ta').blur();
  m = await until(w, x => x.ok);
  expect(!m.late, 'and comes back after');
  await w.ctx.close();

  const c = await openClient(browser, origin, { flags: 'on', polish: true, linkedParts: true, width: 1440, height: 900 });
  await waitNew(c); await sleep(800);
  m = await layout(c);
  expect(!m.line && m.strip, 'a computer keeps its strip of posts and has no phone line');
  await c.ctx.close();
}

// The bar is always in reach, also far down the page: the page goes up to the reason a save was refused, under the steps.
async function refused(browser, origin) {
  const t = await phone(browser, origin, [390, 664], { linkedParts: false });
  t.state.writeRefuse = 99;
  const err = () => t.page.evaluate(() => { const e = document.getElementById('svReviewStage').shadowRoot.querySelector('#drow .err:not(.slow)'); if (!e) return null; const b = e.getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom), text: e.innerText.replace(/\s+/g, ' ') }; });
  const seen = async over => { let e; for (let i = 0; i < 80; i++) { e = await err(); if (e && e.t >= 0 && e.b <= over) return e; await sleep(100); } return Object.assign({ late: true }, e); };
  await t.page.evaluate(() => { const r = document.getElementById('svReviewStage').shadowRoot; r.querySelector('.view').scrollIntoView({ block: 'end' }); window.scrollBy(0, 400); });
  await sleep(300);
  const from = await t.page.evaluate(() => document.getElementById('svReviewStage').shadowRoot.getElementById('stepper').getBoundingClientRect().top);
  expect(from < 0, 'the page is scrolled down (' + Math.round(from) + ')');
  await tap(t, '[data-ok="video"]');
  let e = await seen(606);
  expect(!e.late && /Not saved/.test(e.text), 'an approval refused from far down the page: the reason is on screen (' + JSON.stringify(e) + ')');
  await sleep(800);
  if (await t.page.locator('#confirmOverlay.active').count()) await t.page.locator('#confirmOverlay').getByText('OK', { exact: true }).tap();
  await sleep(400);
  await tap(t, '.pl-go >> nth=1');
  await until(t, x => /^Three habits/.test(x.text) && x.ok); await sleep(500);
  await tap(t, '[data-chg="video"]');
  await until(t, x => x.compose && !x.ok);
  await inS(t.page, '#ta').fill('Please cut the pause');
  await t.page.evaluate(() => window.scrollBy(0, 400)); await sleep(300);
  await tap(t, '.compose button:has-text("Ask for change")');
  e = await seen(664);
  expect(!e.late && /Not saved.*Your unsent words/.test(e.text), 'so does a refused change, with the words in it (' + JSON.stringify(e) + ')');
  expect(!t.errors.length, 'no page errors (' + t.errors.join(' | ') + ')');
  await t.ctx.close();
}

async function month(browser, origin) {
  const now = new Date(), day = n => now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(n).padStart(2, '0');
  const mk = (id, n, [v, g, c]) => Object.assign({}, cards('client')[0], { id, name: 'Post ' + id, status: v, order_index: n, scheduled_date: day(n), video_status: v, graphic_status: g, caption_status: c, video_deliverable_id: 'del_' + id, graphic_deliverable_id: 'gra_' + id, video_tweaks: '[]' });
  const W = 'Client Approval', A = 'Approved', I = 'In Progress';
  const state = () => ({ cards: [mk('m_wait', 11, [W, W, W]), mk('m_half', 12, [W, I, I]), mk('m_made', 13, [I, I, I]), mk('m_done', 14, [A, A, A]), mk('m_out', 10, ['Posted', 'Posted', 'Posted'])],
    upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 });
  const shown = t => t.page.$$eval('#calBody [data-preview-post]', els => [...new Set(els.map(e => e.getAttribute('data-preview-post')))].sort().join());
  for (const size of [{ width: 1440, height: 900 }, PHONE(390, 664)]) {
    const at = 'Month ' + size.width;
    const t = await openClient(browser, origin, Object.assign({ flags: 'on', polish: true, nativeReceipts: true, project: true, state: state() }, size));
    await t.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && calState.posts.length > 0);
    await t.page.evaluate(() => onCalViewChange('month'));
    await t.page.waitForSelector('#calBody [data-preview-post]');
    let ids = await shown(t);
    expect(ids === 'm_done,m_half,m_out,m_wait', at + ': posts waiting for the client show beside the finished ones, one still being made does not (' + ids + ')');
    const sum = (await t.page.locator('.cal-month-sum').innerText()).replace(/\s+/g, ' ').trim();
    expect(/^1 posted 1 approved 2 need your OK 1 being made( 5 this month)?$/.test(sum), at + ': one line counts the month (' + sum + ')');
    expect(await t.page.locator('#calBody [data-preview-post="m_wait"]').first().innerText().then(x => /Needs your OK/.test(x)), at + ': the post says Needs your OK');
    await t.page.evaluate(() => openCalPreview('m_half'));
    await until(t, m => m.ok);
    await inS(t.page, '[data-step="graphic"]').click();
    await sleep(500);
    expect(await t.page.evaluate(() => { const l = document.getElementById('svReviewStage').shadowRoot.getElementById('oneLock'); return !!l && l.getBoundingClientRect().height > 0; }), at + ': the thumbnail still being made is covered');
    await t.page.keyboard.press('Escape'); await sleep(400);
    await t.page.evaluate(() => openCalPreview('m_wait'));
    await until(t, m => m.ok);
    await inS(t.page, '[data-chg="video"]').first().click(); await sleep(400);
    await inS(t.page, '#ta').fill('Please cut the pause');
    // The calendar reads again while they type: a post opened by itself never gets the queue's Finish.
    t.state.cards.find(c => c.id === 'm_done').name = 'Renamed meanwhile';
    await t.page.evaluate(() => loadCalendarPosts({ background: true, quiet: true })); await sleep(1500);
    const typing = await t.page.evaluate(() => { const r = document.getElementById('svReviewStage').shadowRoot; return { finish: !!r.getElementById('finishBtn'), box: r.activeElement && r.activeElement.id, words: r.getElementById('ta').value }; });
    expect(!typing.finish && typing.box === 'ta' && typing.words === 'Please cut the pause', at + ': a refresh while a change is typed adds no Finish and keeps the words (' + JSON.stringify(typing) + ')');
    await inS(t.page, '.compose button:has-text("Ask for change")').first().click();
    await sleep(1500);
    await t.page.keyboard.press('Escape'); await sleep(200); await t.page.keyboard.press('Escape'); await sleep(600);
    ids = await shown(t);
    expect(/m_wait/.test(ids) && !t.errors.length, at + ': a post they answered stays on its day (' + ids + ', ' + t.errors.join(' | ') + ')');
    await t.ctx.close();
  }
}

// On a computer Month keeps its frame when the arrows are pressed (the posts without a date hang under it): the line that
// counts the month follows too. FAILED BEFORE: every month kept the first month's count.
async function monthCount(browser, origin) {
  const now = new Date(), day = (m, n) => { const d = new Date(now.getFullYear(), now.getMonth() + m, n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(n).padStart(2, '0'); };
  const mk = (id, date, st) => Object.assign({}, cards('client')[0], { id, name: 'Post ' + id, status: st, scheduled_date: date, video_status: st, graphic_status: st, caption_status: st, video_deliverable_id: 'del_' + id, graphic_deliverable_id: 'del_' + id + '_g' });
  const state = { cards: [mk('n1', day(0, 11), 'Approved'), mk('n2', day(0, 12), 'Approved'), mk('n3', day(1, 11), 'Client Approval'), mk('n4', '', 'Client Approval')],
    upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 };
  const t = await openClient(browser, origin, { flags: 'on', polish: true, nativeReceipts: true, project: true, collab: true, state, width: 1440, height: 900 });
  await t.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && calState.posts.length > 0);
  await t.page.evaluate(() => onCalViewChange('month'));
  await t.page.waitForSelector('#calBody [data-preview-post="n1"]');
  const sum = async () => (await t.page.locator('.cal-month-sum').innerText()).replace(/\s+/g, ' ').trim();
  expect(/Not scheduled yet/i.test(await t.page.locator('#calBody').innerText()), 'Month: a post without a date hangs under the grid');
  const first = await sum();
  await t.page.locator('#calBody .cal-month-nav, #calBody [aria-label*="ext month" i]').last().click();
  await t.page.waitForSelector('#calBody [data-preview-post="n3"]'); await sleep(300);
  expect(/^2 approved/.test(first) && /^1 need/.test(await sum()), 'Month: the next month has its own count (' + first + ' / ' + await sum() + ')');
  expect(!t.errors.length, 'no page errors (' + t.errors.join(' | ') + ')');
  await t.ctx.close();
}

// The box stays under the cursor after a change is sent, and the heading still says what is left.
async function heading(browser, origin) {
  const t = await openClient(browser, origin, { flags: 'on', polish: true, linkedParts: true, width: 1440, height: 900 });
  await waitNew(t); await sleep(800);
  const head = () => inS(t.page, '#side h2').innerText();
  const first = await head();
  await inS(t.page, '[data-chg="video"]').first().click(); await sleep(300);
  await inS(t.page, '#ta').fill('Please cut the pause');
  await t.page.keyboard.press('Enter');
  for (let i = 0; i < 80 && t.state.cards[0].video_status !== 'Tweaks Needed'; i++) await sleep(100);
  await sleep(1200);
  expect(/Video, Visual and Caption to review/.test(first) && /· Visual and Caption to review/.test(await head()), 'the heading counts what is left after a change is asked (' + first + ' / ' + await head() + ')');
  await t.ctx.close();
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    for (const part of [sizes, wide, answering, refused, month, monthCount, heading]) if (!process.argv[2] || process.argv[2] === part.name) await part(browser, origin);
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error('\n' + failures.length + ' of ' + checks + ' failed'); process.exit(1); }
  console.log('\nclient-phone-review-bar-browser: ' + checks + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });
