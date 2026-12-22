'use strict';
/*
 * A CLIENT REVIEWS ONE POST STRAIGHT FROM MONTH (Sidney, 22 Dec 2026).
 *
 * On a client link, a press on a post in Month or Week opens the client's own Review page (195) for just that post, in a
 * window over the calendar: _rsOneSync. It is the same page as the Review tab, not a copy, so this test only checks what the
 * window adds: it opens on the post that was pressed and on the first part that waits for the client; approve, ask for a
 * change, a new caption and scrap save as they do in the Review tab; a part the team is still making shows no text or
 * picture; Escape closes what is on top first; the arrows keep unsent words with their post; the Review tab afterwards
 * no longer lists what was answered here; and on a phone nothing is cut off or covered.
 *
 * Real browser, fully offline, the shared mocked backend (one fictional client).
 * Run: node test/month-client-review-browser.js
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const F = require('./fixtures/review-stage-fixture.js');
const { CLIENT, SLUG, FRAME, openClient, sleep } = F;

const failures = [];
let checks = 0;
function expect(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

const iso = date => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const today = iso(new Date());
const CAPTION = 'Start with the change, not the context.';
const card = (id, order, name, [video, graphic, caption], extra) => Object.assign({
  id, client: SLUG, name, status: video, order_index: order, updated_at: '2026-10-10T12:00:00.000Z', scheduled_date: today,
  video_status: video, graphic_status: graphic, caption_status: caption, asset_url: FRAME, thumbnail_url: 'https://media.fixture.test/poster-p.png',
  caption: CAPTION, cta: 'Save this for later.', video_deliverable_id: 'del_' + id, graphic_deliverable_id: 'gra_' + id, linear_issue_id: '',
  video_tweaks: '[]', graphic_tweaks: '[]', caption_tweaks: '[]', comments: [], graphic_comments: [], caption_comments: [],
}, extra);
const cards = () => [
  card('w_all', 1, 'Everything to review', ['Client Approval', 'Client Approval', 'Client Approval']),
  card('w_half', 2, 'Video approved before', ['Approved', 'Client Approval', 'Client Approval']),
  card('w_team', 3, 'Still being made', ['In Progress', 'In Progress', 'In Progress'], { caption: 'A draft the client must not read yet.' }),
  card('w_done', 4, 'Scheduled already', ['Scheduled', 'Scheduled', 'Scheduled']),
  card('w_out', 5, 'Posted already', ['Posted', 'Posted', 'Posted']),
];
const RS = '#svReviewStage ';

async function visit(browser, origin, view, opt) {
  const t = await openClient(browser, origin, Object.assign({ stage: 'client', flags: 'on', polish: true, collab: true, nativeReceipts: true, project: true, width: 1440, height: 900,
    state: { cards: cards(), upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 } }, opt));
  t.page.setDefaultTimeout(10000);
  await t.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && calState.posts.length > 0);
  await t.page.evaluate(v => onCalViewChange(v), view);
  await t.page.waitForSelector('#calBody [data-preview-post]');
  return t;
}
const inStage = (t, fn, arg) => t.page.evaluate(([source, a]) => (0, eval)('(' + source + ')')(document.getElementById('svReviewStage').shadowRoot, a), [String(fn), arg]);
const now = t => inStage(t, r => ({
  open: r.getElementById('rsApp').classList.contains('one'), title: (r.querySelector('.sd-t h2') || {}).textContent || '', step: (r.querySelector('.stp.on') || { dataset: {} }).dataset.step,
  buttons: r.getElementById('drow').innerText, words: r.getElementById('ta').value,
  // The post on stage: the calendar's own answer, once the page has drawn it (it follows one frame later).
  id: calState.previewId && (r.querySelector('.sd-t h2') || { textContent: '' }).textContent.includes(calState.posts.find(p => p.id === calState.previewId).name) ? calState.previewId : '',
}));
// Waits until the stage says so, then hands back what it shows; a state that never comes is the check that fails.
async function until(t, wanted) {
  let shown = null;
  for (let i = 0; i < 60; i++) { shown = await now(t).catch(() => null); if (shown && wanted(shown)) return shown; await sleep(100); }
  return Object.assign({ late: true }, shown);
}
async function press(t, id) { await t.page.locator('#calBody [data-preview-post="' + id + '"] .cal-month-pill-name, #calBody [data-preview-post="' + id + '"]').first().click(); return until(t, s => s.open && s.id === id && s.title && s.step); }
const saved = (t, id) => t.state.cards.find(c => c.id === id);
// value: the word a status must be, or what the notes must contain (they are saved a moment after the status).
async function savedAs(t, id, key, value) { for (let i = 0; i < 60; i++) { const v = saved(t, id)[key]; if (value instanceof RegExp ? value.test(v) : v === value) return true; await sleep(100); } return false; }

async function review(browser, origin, view) {
  const t = await visit(browser, origin, view), at = view + ': ';
  let s = await press(t, 'w_half');
  expect(!s.late && /Video approved before/.test(s.title) && s.step === 'graphic', at + 'a press opens that post on the first part that waits for the client (' + s.title.trim() + ', ' + s.step + ')');
  expect(!await t.page.locator('#calPreviewOverlay:visible, #calNotesShell:visible').count(), at + 'and no second window with it');
  await t.page.locator(RS + '[data-ok="graphic"]').click();
  s = await until(t, x => x.step === 'caption');
  expect(!s.late && await savedAs(t, 'w_half', 'graphic_status', 'Approved'), at + 'Approve saves the visual and goes on to the caption');
  await t.page.locator(RS + '#editBtn').click();
  await t.page.keyboard.press('Control+End'); await t.page.keyboard.type(' Then rewind.');
  await t.page.locator(RS + '#capSave').click();
  expect(await savedAs(t, 'w_half', 'caption', CAPTION + ' Then rewind.') && await savedAs(t, 'w_half', 'caption_status', 'Approved'), at + 'a caption the client writes is saved and is their yes');

  await t.page.locator(RS + '#oneBar [data-step="-1"]').click();
  s = await until(t, x => x.id === 'w_all');
  expect(!s.late && s.step === 'video', at + 'Previous goes to the post before it (' + s.step + ')');
  await t.page.locator(RS + '#ta').click(); await t.page.keyboard.type('half a thought');
  await t.page.locator(RS + '#oneBar [data-step="1"]').click();
  s = await until(t, x => x.id === 'w_half');
  expect(!s.late && s.words === '', at + 'unsent words do not follow to the next post (' + s.words + ')');
  await t.page.locator(RS + '#oneBar [data-step="-1"]').click();
  s = await until(t, x => x.id === 'w_all' && x.words);
  expect(s.words === 'half a thought', at + 'and are still there on the way back');
  await t.page.locator(RS + '#ta').fill('');

  // The box takes the words once it has the focus.
  const ask = async () => { await t.page.locator(RS + '[data-chg="video"]').click(); await t.page.waitForFunction(() => { const a = document.getElementById('svReviewStage').shadowRoot.activeElement; return a && a.tagName === 'TEXTAREA' && a.closest('#drow'); }); };
  await ask(); await t.page.keyboard.type('Shorter intro please');
  await t.page.keyboard.press('Escape');
  s = await now(t);
  expect(s.open && s.id === 'w_all', at + 'Escape closes the change box first, the window stays');
  await ask(); await t.page.keyboard.press('Control+A'); await t.page.keyboard.type('Shorter intro please'); await t.page.keyboard.press('Enter');
  expect(await savedAs(t, 'w_all', 'video_status', 'Tweaks Needed') && await savedAs(t, 'w_all', 'video_tweaks', /Shorter intro please/), at + 'Ask for a change sends the part back with the words');
  await sleep(500);
  await t.page.locator(RS + '#oneBar [data-tip="Close"], ' + RS + '#oneBar [aria-label^="Close"]').first().click();
  s = await until(t, x => !x.open).catch(() => null);
  expect(!await t.page.evaluate(() => calState.previewId || document.getElementById('calView').inert), at + 'Close gives the calendar back');
  await t.page.evaluate(() => onCalViewChange('review'));
  await sleep(900);
  const list = await inStage(t, r => r.getElementById('stage').innerText + ' | ' + ((r.getElementById('skList') || {}).innerText || ''));
  expect(/Everything to review/.test(list) && !/Video approved before/.test(list), at + 'the Review tab still lists the post with parts left, not the one answered here');
  expect(!t.errors.length, at + 'no page errors (' + t.errors.slice(0, 2).join(' | ') + ')');
  await t.ctx.close();
}

async function notTheirs(browser, origin) {
  const t = await visit(browser, origin, 'month');
  let s = await press(t, 'w_team');
  const page = await t.page.evaluate(() => document.getElementById('svReviewStage').shadowRoot.getElementById('stage').innerHTML);
  expect(!s.late && /In production/.test(page) && !/must not read yet/.test(page), 'a post the team is still making says so, and its draft caption is nowhere in the window');
  expect(!/Approve/.test(s.buttons), 'and there is nothing to approve on it');
  await t.page.keyboard.press('Escape');
  await until(t, x => !x.open);
  await press(t, 'w_half');
  await t.page.locator(RS + '#cScrapBtn').click();
  await t.page.waitForSelector('#confirmOverlay.active');
  await t.page.keyboard.press('Escape');
  await t.page.waitForSelector('#confirmOverlay.active', { state: 'detached' }).catch(() => {});
  s = await now(t);
  expect(s.open && s.id === 'w_half' && saved(t, 'w_half').video_status === 'Approved', 'Escape on the Scrap question keeps the post and the window');
  await t.page.locator(RS + '#cScrapBtn').click();
  await t.page.locator('#confirmYes').click();
  expect(await savedAs(t, 'w_half', 'video_status', 'N/A') && !(await until(t, x => !x.open)).late && !await t.page.locator('#calBody [data-preview-post="w_half"]').count(), 'a scrapped post is saved, its window closes and it leaves the month');
  await press(t, 'w_all');
  await t.page.mouse.click(20, 450);
  expect(!(await until(t, x => !x.open)).late, 'a press beside the window closes it');
  expect(!t.errors.length, 'no page errors (' + t.errors.slice(0, 2).join(' | ') + ')');
  await t.ctx.close();
}

// Collaborative mode off: Month shows finished posts only. They open the same window, to watch, read and comment.
async function finishedOnly(browser, origin) {
  const t = await visit(browser, origin, 'month', { collab: false });
  expect(await t.page.locator('#calBody [data-preview-post]').count() === 2, 'Collaborative mode off: only the finished posts are in the month');
  let s = await press(t, 'w_out');
  expect(!s.late && s.buttons.trim() === 'Posted', 'a posted one opens in the same window, says so and cannot be taken back (' + s.buttons.trim() + ')');
  await t.page.keyboard.press('Escape'); await until(t, x => !x.open);
  s = await press(t, 'w_done');
  expect(!s.late && /^Scheduled/.test(s.buttons) && !/Approve/.test(s.buttons), 'a scheduled one says Scheduled, with nothing left to approve (' + s.buttons.replace(/\s+/g, ' ') + ')');
  await t.page.locator(RS + '#ta').click(); await t.page.keyboard.type('Love this one');
  await F.openCmt(t.page); await t.page.locator(RS + '#cmtBtn').click();
  await sleep(1500);
  expect(/Love this one/.test(saved(t, 'w_done').video_tweaks + JSON.stringify(t.state.gateway)) && saved(t, 'w_done').video_status === 'Scheduled', 'a comment is sent and the post stays scheduled');
  await t.ctx.close();
}

async function onPhone(browser, origin) {
  const t = await visit(browser, origin, 'month', { width: 390, height: 844, context: { isMobile: true, hasTouch: true } });
  await t.page.evaluate(() => openCalPreview('w_all'));
  await until(t, s => s.open && s.step === 'video');
  await sleep(400);
  const m = await inStage(t, r => {
    const box = q => { const b = r.querySelector(q).getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, h: b.height }; };
    const stage = r.getElementById('stage'), title = r.querySelector('.sd-t h2'), last = [...r.querySelectorAll('.stp')].pop().getBoundingClientRect(), scrap = box('#cScrapBtn');
    return { wide: stage.scrollWidth - stage.clientWidth, title: box('.sd-t h2').b <= box('.card').t, covered: scrap.t < last.bottom && scrap.b > last.top && scrap.l < last.right,
      corners: getComputedStyle(r.querySelector('.stp')).borderRadius, behind: getComputedStyle(document.body).overflow };
  });
  expect(m.wide <= 0 && m.title && !m.covered, 'phone: nothing is cut off, the title is above the card and Scrap clip covers no step (' + JSON.stringify(m) + ')');
  expect(m.corners === '7px', 'phone: the steps have the app\'s square corners, no pills');
  expect(/hidden/.test(m.behind), 'phone: the month behind the window does not scroll');
  await inStage(t, r => { r.getElementById('stage').scrollTop = 9999; });
  const bar = await inStage(t, r => r.getElementById('oneBar').getBoundingClientRect().top);
  expect(Math.abs(bar) <= 1, 'phone: Close stays in reach at the end of the page');
  await t.ctx.close();
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  try {
    await Promise.all([review(browser, origin, 'month'), review(browser, origin, 'week')]);
    await Promise.all([notTheirs(browser, origin), finishedOnly(browser, origin), onPhone(browser, origin)]);
  } finally {
    await browser.close();
    server.close();
  }
  if (failures.length) { console.error('\n' + failures.length + ' of ' + checks + ' failed'); process.exit(1); }
  console.log('\nmonth-client-review-browser: ' + checks + ' checks passed');
})().catch(error => { console.error(error); process.exit(1); });
