'use strict';
/*
 * A CLIENT REVIEWS ONE POST STRAIGHT FROM MONTH (Sidney, 22 Dec 2026).
 *
 * On a client link, a press on a post in Month or Week opens the client's own Review page (195) for just that post, in a
 * window over the calendar: _rsOneSync. It is the same page as the Review tab, not a copy, so this test only checks what the
 * window adds: it opens on the post that was pressed and on the first part that waits for the client; approve, ask for a
 * change, a new caption and scrap save as they do in the Review tab; a part the team is still making shows no text or
 * picture; Escape closes what is on top first; the arrows keep unsent words with their post; the Review tab afterwards
 * no longer lists what was answered here; and on a phone nothing is cut off or covered. Around the window: today is on
 * screen when Month opens and after a refresh, the bars stay in view, and every tab uses the same words.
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

// An answer given in the window while its message is still on its way: closing the window or the page must not lose it.
async function kept(browser, origin, how) {
  const t = await visit(browser, origin, 'month'), at = 'kept, ' + how + ': ', words = 'Not before Friday, please.';
  await press(t, 'w_all');
  t.state.writeDelay = 2000;
  await t.page.locator(RS + '#ta').fill(words);
  await t.page.locator(RS + '#cmtBtn').click(); await sleep(100);
  await t.page.locator(RS + '[data-ok="video"]').first().click(); await sleep(120);
  if (how === 'closed') await t.page.keyboard.press('Escape');
  else if (how === 'other tab') await t.page.evaluate(() => { closeCalPreview(); onCalViewChange('sheet'); });
  else await t.page.reload({ waitUntil: 'domcontentloaded' });
  const both = await savedAs(t, 'w_all', 'video_status', 'Approved') && await savedAs(t, 'w_all', 'video_tweaks', /Not before Friday/);
  expect(both, at + 'the message and the approve both arrive (' + saved(t, 'w_all').video_status + ')');
  expect(!t.errors.length, at + 'no page errors (' + t.errors.join(' | ') + ')');
  await t.ctx.close();
}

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

// Found by the second review (22 Dec 2026): a picture the client may not see yet, and a refusal of a post they have left.
async function onlyWhatIsTheirs(browser, origin) {
  const own = [card('w_mix', 1, 'Thumbnail not ready', ['Client Approval', 'In Progress', 'Client Approval']), card('w_cap', 2, 'Only the caption', ['Approved', 'Approved', 'Client Approval']), card('w_end', 3, 'The last one', ['Client Approval', 'Client Approval', 'Client Approval'])];
  const t = await visit(browser, origin, 'month', { state: { cards: own, upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 } });
  // The picture the player starts from (it steps aside once the video plays), or the one shown instead of a player.
  const picture = () => t.page.evaluate(() => [...document.getElementById('svReviewStage').querySelectorAll('.fv-poster'), ...document.getElementById('svReviewStage').shadowRoot.querySelectorAll('.fv-poster, #poster')].some(i => /poster-p/.test(i.src) && (i.id !== 'poster' || i.getClientRects().length)));
  let s = await press(t, 'w_end');
  await sleep(300);
  let seen = await picture();
  expect(!s.late && seen, 'a thumbnail that is theirs to see is the video\'s still picture');
  await t.page.keyboard.press('Escape'); await until(t, x => !x.open);
  s = await press(t, 'w_mix');
  await sleep(300);
  seen = await picture();
  expect(!s.late && s.step === 'video' && /Approve/.test(s.buttons) && !seen, 'a thumbnail still being made is not shown as the video\'s still picture, and the video can be approved (' + seen + ')');
  await t.page.keyboard.press('Escape'); await until(t, x => !x.open);

  s = await press(t, 'w_cap');
  Object.assign(t.state, { writeDelay: 1200, writeRefuse: 1 });
  await t.page.locator(RS + '[data-ok="caption"]').click();
  await t.page.locator(RS + '#oneBar [data-step="1"]').click();
  s = await until(t, x => x.id === 'w_end');
  await t.page.waitForSelector('#confirmOverlay.active', { timeout: 6000 }).catch(() => {});
  const told = await t.page.locator('#confirmOverlay.active').innerText().catch(() => '');
  expect(!s.late && /for "Only the caption" was not saved/.test(told), 'an approval refused after the next post was opened is told, with the name of its post (' + told.replace(/\s+/g, ' ').slice(0, 120) + ')');
  await t.page.locator('#confirmYes').click();
  s = await now(t);
  expect(s.open && s.id === 'w_end' && saved(t, 'w_cap').caption_status === 'Client Approval', 'and the post on screen stays open');
  await t.ctx.close();
}

// A trial card whose status says Tweaks Needed because of version B, while version A waits for the client.
async function trialWaits(browser, origin) {
  const version = (letter, own) => Object.assign({ letter, frame_url: 'https://f.io/fixture-' + letter, revision: 0 }, own
    ? { status: 'waiting', ready: true, waits: { smm: false, kasper: false, client: true }, parts: { video: 'Client Approval' } }
    : { status: 'changes', ready: false, waits: { smm: false, kasper: false, client: false }, parts: { video: 'Tweaks Needed' } });
  const trials = { w_trial: { enabled: true, rules: 'v2', winner_letter: null, trial_only: false, versions: [version('A', true), version('B', false)] } };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const t = await visit(browser, origin, 'month', { state: { cards: [card('w_trial', 1, 'One version waits', ['Tweaks Needed', 'Approved', 'Approved'])], upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 },
    trials: true, flagValues: { trial_reels_pages: { all: true }, trial_versions_v2: { all: true } } });
  await t.ctx.route('**/functions/v1/trial-reels*', route => {
    const body = JSON.parse(route.request().postData() || '{}');
    const answer = body.action === 'list' ? { cards: trials } : body.action === 'list_many' ? { clients: Object.fromEntries((body.clients || []).map(c => [c, { cards: trials }])) } : trials[body.post_id] || { enabled: false, versions: [] };
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(Object.assign({ ok: true }, answer)) });
  });
  await t.page.reload();
  await t.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && calState.posts.length > 0);
  await t.page.evaluate(() => onCalViewChange('month'));
  const s = await press(t, 'w_trial');
  await sleep(800);
  const lock = await inStage(t, r => { const l = r.getElementById('oneLock'), b = l.getBoundingClientRect(); return b.width > 0 && b.height > 0; });
  const buttons = (await now(t)).buttons;
  expect(!s.late && /Approve/.test(buttons) && !lock, 'a trial card with a version that waits shows that version, never "in production" beside an Approve button (' + buttons.replace(/\s+/g, ' ') + ', ' + lock + ')');
  await t.ctx.close();
}

// Collaborative mode off: Month shows the finished posts and the ones that wait for the client (Sidney, 23 Dec 2026: some
// clients read "Nothing scheduled" while posts waited for their OK), never one the team still makes. A finished post opens
// the same window, to watch, read and comment.
async function finishedOnly(browser, origin) {
  const t = await visit(browser, origin, 'month', { collab: false });
  const shown = (await t.page.$$eval('#calBody [data-preview-post]', els => els.map(e => e.getAttribute('data-preview-post')))).sort().join();
  expect(shown === 'w_all,w_done,w_half,w_out', 'Collaborative mode off: the finished posts and the ones waiting for the client are in the month, the one still being made is not (' + shown + ')');
  let s = await press(t, 'w_out');
  expect(!s.late && s.buttons.trim() === 'Posted', 'a posted one opens in the same window, says so and cannot be taken back (' + s.buttons.trim() + ')');
  const outside = new Set();
  for (let i = 0; i < 40; i++) { await t.page.keyboard.press(i % 5 === 4 ? 'Shift+Tab' : 'Tab'); outside.add(await t.page.evaluate(() => { const a = document.activeElement; return !a || a === document.body || a.closest('#svReviewStage') ? '' : a.id || a.className || a.tagName; })); }
  outside.delete('');
  expect(!outside.size, 'the Tab key never reaches the page behind the window (' + [...outside].join(', ') + ')');
  await t.page.keyboard.press('Escape'); await until(t, x => !x.open);
  s = await press(t, 'w_done');
  expect(!s.late && /^Scheduled/.test(s.buttons) && !/Approve/.test(s.buttons), 'a scheduled one says Scheduled, with nothing left to approve (' + s.buttons.replace(/\s+/g, ' ') + ')');
  await t.page.locator(RS + '#ta').click(); await t.page.keyboard.type('Love this one');
  await t.page.locator(RS + '#cmtBtn').click();
  await sleep(1500);
  expect(/Love this one/.test(saved(t, 'w_done').video_tweaks + JSON.stringify(t.state.gateway)) && saved(t, 'w_done').video_status === 'Scheduled', 'a comment is sent and the post stays scheduled');
  await t.ctx.close();
}

// The page around the window, on a computer and a tablet: Month shows today when it opens and after a refresh, the tabs, the
// month's name and the arrows stay in view, the small cards' words fit, and the Sheet uses the same words.
async function around(browser, origin, width) {
  const t = await visit(browser, origin, 'month', { width, height: 900 });
  const bars = () => t.page.evaluate(() => {
    const box = q => { const r = document.querySelector(q).getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom) }; };
    return { y: Math.round(scrollY), tabs: box('#svReviewStage'), month: box('.cal-month-header'), days: box('.cal-month-heads'), today: box('.cal-month-cell.today .cal-month-num') };
  });
  const stacked = m => Math.abs(m.tabs.top) <= 1 && Math.abs(m.month.top - m.tabs.bottom) <= 1 && Math.abs(m.days.top - m.month.bottom) <= 1;
  for (const how of ['opened', 'refreshed']) {
    if (how === 'refreshed') {
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await t.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && document.querySelector('#calBody .cal-month-pill'));
    }
    await sleep(1200);
    let m = await bars();
    expect(m.today.top >= m.days.bottom && m.today.bottom <= 900, `${width}, ${how}: today is on screen, clear of the bars (${JSON.stringify(m)})`);
    await t.page.evaluate(() => window.scrollTo(0, 9999));
    await sleep(200);
    m = await bars();
    expect(m.y > 60 && stacked(m), `${width}, ${how}: scrolled down, the tabs, the month and the arrows are still there (${JSON.stringify(m)})`);
  }
  for (const view of ['month', 'week']) {
    await t.page.evaluate(v => onCalViewChange(v), view);
    await sleep(500);
    const cut = await t.page.$$eval('#calBody .cal-tile .cal-status', els => els.filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent + ' ' + e.clientWidth));
    expect(!cut.length, `${width}, ${view}: every post's word is whole (${cut.join(', ')})`);
  }
  await t.page.evaluate(() => onCalViewChange('organizer'));
  const words = await t.page.waitForSelector('[data-comp-pill]').then(() => t.page.$$eval('[data-comp-pill]', els => [...new Set(els.map(e => e.textContent.replace(/^[^:]+: /, '')))]));
  const known = ['Needs your OK', 'Changes in progress', 'In progress', 'On trial', 'Approved', 'Scheduled', 'Posted', 'N/A'];
  const review = await t.page.locator('.cal-card[data-pid="w_all"] .cal-client-review').innerText();
  expect(review === 'Review video, visual and caption' && words.length > 1 && words.every(w => known.includes(w)), `${width}: the Sheet uses the same words, none of the team's (${words.join(', ')}; ${review})`);
  await t.ctx.close();
}

// A refresh after scrolling down, with the posts arriving after the page has loaded: Month still opens at today. (The tall
// page at load stands for a slow machine, where the browser had something to scroll back down before the posts came.)
async function refreshedLate(browser, origin) {
  const t = await visit(browser, origin, 'month', { width: 1440, height: 900 });
  await sleep(1200);
  await t.page.evaluate(() => window.scrollTo(0, 400));
  await sleep(200);
  await t.page.addInitScript(() => document.addEventListener('readystatechange', () => { const s = document.createElement('style'); s.textContent = 'html{min-height:1600px}'; document.documentElement.appendChild(s); }, { once: true }));
  await t.ctx.route('**/*', async route => { if (['fetch', 'xhr'].includes(route.request().resourceType())) await sleep(900); await route.fallback(); });
  await t.page.reload({ waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && document.querySelector('#calBody .cal-month-pill'));
  await sleep(1200);
  const m = await t.page.evaluate(() => { const box = q => document.querySelector(q).getBoundingClientRect(); return { y: Math.round(scrollY), days: Math.round(box('.cal-month-heads').bottom), today: Math.round(box('.cal-month-cell.today .cal-month-num').top) }; });
  expect(m.today >= m.days, `a refresh with late posts: today is on screen, clear of the bars (${JSON.stringify(m)})`);
  await t.ctx.close();
}

// Many posts waiting in two other months: the line stays on the month's own row and is whole (the weekday names stick under it).
async function oneRow(browser, origin, width) {
  // The two longest month names 2 to 10 months ahead: a month further off also says its year, which is another line.
  // (A fixed "September next year" gained that year on 1 January.)
  const name = k => new Date(new Date().getFullYear(), new Date().getMonth() + k, 1).toLocaleString('en', { month: 'long' });
  const long = [2, 3, 4, 5, 6, 7, 8, 9, 10].sort((a, b) => name(b).length - name(a).length).slice(0, 2).sort((a, b) => a - b);
  const at = n => iso(new Date(new Date().getFullYear(), new Date().getMonth() + long[n], 15));
  const far = Array.from({ length: 12 }, (_, i) => card('w_far' + i, 10 + i, 'Far ' + i, ['Client Approval', 'Client Approval', 'Client Approval'], { scheduled_date: at(i % 2) }));
  const t = await visit(browser, origin, 'month', { width, height: 900, state: { cards: cards().concat(far), upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 } });
  for (const view of ['month', 'week']) {
    await t.page.evaluate(v => onCalViewChange(v), view);
    await sleep(500);
    const m = await t.page.evaluate(() => { const e = document.querySelector('#calBody .cal-elsewhere'), h = document.querySelector('#calBody .cal-month-header'); return { line: e.getBoundingClientRect().height, whole: e.scrollWidth <= e.clientWidth, over: e.scrollWidth - e.clientWidth, sum: h.querySelector('.cal-month-sum')?.getBoundingClientRect().width, label: h.querySelector('.cal-month-label').getBoundingClientRect().width, header: h.getBoundingClientRect().height }; });
    expect(m.line <= 24 && m.whole && (width < 1024 || m.header <= 50), `${width}, ${view}: the line about other months is one whole row (${JSON.stringify(m)})`);
  }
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

// A post waiting for them in another month or week is said on the one shown, and a press goes there (180).
async function elsewhere(browser, origin, view) {
  const far = iso(new Date(new Date().getFullYear(), new Date().getMonth() + 2, 15));
  const t = await visit(browser, origin, view, { state: { cards: cards().concat(card('w_far', 6, 'Waits in two months', ['Client Approval', 'Client Approval', 'Client Approval'], { scheduled_date: far })), upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 } }), at = view + ': ';
  const line = t.page.locator('#calBody .cal-elsewhere');
  expect(/^1 more post is waiting for you in [A-Z][a-z]+( \d{4})?/.test(await line.innerText()), at + 'a post waiting in another month is named');
  await line.click();
  await t.page.waitForSelector('#calBody [data-preview-post="w_far"]');
  expect(!/two months/.test(await line.innerText()) && /waiting for you in/.test(await line.innerText()), at + 'a press goes to it, and the line now counts the ones left behind');
  expect(!t.errors.length, at + 'no page errors (' + t.errors.join(' | ') + ')');
  await t.ctx.close();
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  try {
    await Promise.all([review(browser, origin, 'month'), review(browser, origin, 'week')]);
    await Promise.all([notTheirs(browser, origin), finishedOnly(browser, origin), onPhone(browser, origin)]);
    await Promise.all([onlyWhatIsTheirs(browser, origin), trialWaits(browser, origin)]);
    await Promise.all([elsewhere(browser, origin, 'month'), elsewhere(browser, origin, 'week')]);
    await Promise.all([1440, 1024, 768].map(width => around(browser, origin, width)));
    await refreshedLate(browser, origin);
    await Promise.all([1440, 1280, 1279, 1100, 1024, 1023, 768].map(width => oneRow(browser, origin, width)));
    await Promise.all(['closed', 'other tab', 'refreshed'].map(how => kept(browser, origin, how)));
  } finally {
    await browser.close();
    server.close();
  }
  if (failures.length) { console.error('\n' + failures.length + ' of ' + checks + ' failed'); process.exit(1); }
  console.log('\nmonth-client-review-browser: ' + checks + ' checks passed');
})().catch(error => { console.error(error); process.exit(1); });
