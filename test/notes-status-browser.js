'use strict';
/*
 * THE STATUS IN THE VIDEO WINDOW (Sidney, 2026-12-21; src/index/198-notes-status.js.part).
 *
 * "I would like to be able to change the status of the video. And when it does, I want the same animation when it's
 * set, like the saving animation from the sheet calendar." And: "Just the status so SMM can choose freely where it
 * should go to." In a real browser, fully offline (the review-stage fixture), this opens the window the play button and
 * Notes open and asserts, on a computer and on a phone:
 *   - the Sheet's own status bar is under the video, with the Sheet's own menu, and there is no Approve button;
 *   - a pick shows at once in the window and on the card, is sent once, and the Sheet's saving line runs round the window;
 *   - a refused save turns the line red, puts the old status back and offers Retry, in the window;
 *   - a status someone else changed meanwhile asks in the window (Keep mine, Use theirs);
 *   - a note does not set the line off; the bar follows the part picked and the card on screen;
 *   - Escape closes the menu first and the window after it, and the keyboard stays on the status; on a phone the same
 *     goes for the list's own Close and for a tap beside it;
 *   - under a carousel's picture, a folder that answers late leaves the keyboard on the status;
 *   - without a video the bar opens the note box; without a work item it says N/A and cannot be opened;
 *   - the labels Sidney marked in red are gone, and a client's link has no status at all, nor less room on a short phone.
 * A trial card's own bar is in trial-reels-notes-browser.js. SHOTS=<folder> also saves pictures.
 */
const path = require('node:path');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { open, openClient, CLIENT, STAFF, sleep } = require('./fixtures/review-stage-fixture.js');

const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
const SHOTS = process.env.SHOTS || '';
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };

const ROW = '#calNotesShell .cal-notes-status', BAR = ROW + ' .cal-fld-substatus-trigger', MENU = '.cal-fld-status-menu.is-open';
const MENU_ITEM = '.cal-fld-status-item';
const norm = s => String(s || '').replace(/\s+/g, ' ').trim();

async function openSheet(browser, origin, o) {
  const t = await open(browser, origin, Object.assign({ stage: 'smm', staff: STAFF, flags: 'on', linkedParts: true }, o));
  await t.page.goto(origin + '/index.html?v=calendar', { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
  await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} _calSavePins([name]); calState.client = name; navTo('calendar'); }, CLIENT);
  await t.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && (calState.posts || []).length > 0, null, { timeout: 30000 });
  await t.page.evaluate(() => onCalViewChange('organizer'));
  await t.page.waitForFunction(() => document.querySelectorAll('#calStrip .cal-card[data-pid]').length > 2, null, { timeout: 15000 });
  return t;
}
async function openWindow(page, pid) {
  await page.evaluate(id => openCalComments(id), pid);
  await page.waitForFunction(id => document.querySelector('#calCommentsOverlay.open') && document.getElementById('calCommentsModal')?.getAttribute('data-feed-pid') === id, pid, { timeout: 8000 });
  await sleep(500);
  // What the line does from here on, as a list of its words.
  await page.evaluate(() => {
    window.__line = [];
    window.__lineWatch?.disconnect();
    const say = e => { for (const w of ['saving', 'saved', 'error']) if (e.classList.contains('cal-save-frame') && e.classList.contains('is-' + w) && window.__line.at(-1) !== w) window.__line.push(w); };
    window.__lineWatch = new MutationObserver(list => list.forEach(m => say(m.target)));
    window.__lineWatch.observe(document.getElementById('calCommentsOverlay'), { attributes: true, attributeFilter: ['class'], subtree: true });
  });
}
// The one status in the window, in words, with where it stands and what the card behind it says.
const see = page => page.evaluate(([row, bar]) => {
  const rows = [...document.querySelectorAll(row)], b = document.querySelector(bar), r = b && b.getBoundingClientRect();
  const player = document.querySelector('#calNotesShell .fv-player')?.getBoundingClientRect();
  const pid = document.getElementById('calCommentsModal')?.getAttribute('data-feed-pid');
  const text = e => e ? e.textContent.replace(/\s+/g, ' ').trim() : '';
  const card = document.querySelector('#calStrip .cal-card[data-pid="' + pid + '"] .cal-fld-substatus-trigger[data-substatus-comp="video"], #calStrip .cal-card[data-pid="' + pid + '"] [data-substatus-comp="video"] .cal-fld-substatus-trigger');
  return {
    rows: rows.length, buttons: document.querySelectorAll(bar).length, text: text(b), val: b?.closest('[data-val]')?.dataset.val || b?.dataset.val || '',
    disabled: !!b?.disabled, box: r && { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), b: Math.round(r.bottom) },
    player: player && { y: Math.round(player.top), b: Math.round(player.bottom), x: Math.round(player.left), w: Math.round(player.width) },
    at: rows[0]?.parentElement?.className || '', chip: text(document.querySelector(row + ' .cal-card-saving')), held: text(document.querySelector(row + ' .cal-conflict-text')),
    colour: b ? getComputedStyle(b).backgroundColor : '', card: text(card), cardColour: card ? getComputedStyle(card).backgroundColor : '',
    focus: document.activeElement === b, open: !!document.querySelector('#calCommentsOverlay.open'), pid,
  };
}, [ROW, BAR]);
const menuWords = page => page.evaluate(sel => [...document.querySelectorAll(sel)].filter(e => e.getClientRects().length).map(e => e.textContent.replace(/\s+/g, ' ').trim()), MENU_ITEM);
async function pick(page, word) {
  await page.click(BAR);
  await page.waitForSelector(MENU_ITEM, { timeout: 4000 });
  await page.locator(MENU_ITEM, { hasText: word }).first().click();
  if (word === 'Tweaks Needed') await page.locator('.tw-plain').click();   // it asks what to change first (199-ask-tweak)
}
const line = page => page.evaluate(() => window.__line.slice());
const quiet = page => until(async () => !(await page.evaluate(() => document.querySelector('.cal-save-frame.is-saved, .cal-save-frame.is-saving'))), 6000);
const until = async (fn, ms = 9000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(80); } return false; };
const statusSends = t => t.state.attempts.filter(a => a.endpoint === 'production-write' && a.body.operation === 'status' && !a.body.reconcile_only).length;
const theme = (page, dark) => page.evaluate(d => { document.documentElement.setAttribute('data-theme', d ? 'dark' : 'light'); }, dark);

async function staff(browser, origin, label, o) {
  const phone = label === 'phone';
  console.log('--- staff, ' + label + ' ---');
  const t = await openSheet(browser, origin, o), page = t.page;
  page.setDefaultTimeout(8000);
  // The Sheet's own menu, to compare.
  let sheetMenu = [];
  if (!phone) {
    await page.click('#calStrip .cal-card[data-pid="rs1"] [data-substatus-comp="video"]');
    await page.waitForSelector(MENU_ITEM); sheetMenu = await menuWords(page);
    await page.keyboard.press('Escape'); await sleep(150);
  }
  await openWindow(page, 'rs1');
  let s = await see(page);
  expect(s.rows === 1 && s.buttons === 1 && /^Video ?For SMM Approval$/i.test(s.text) && !s.disabled, label + ': one status in the window, the video\'s (' + s.text + ')');
  if (!phone) expect(s.colour === s.cardColour && !/rgba\(0, 0, 0, 0\)/.test(s.colour), label + ': in the Sheet\'s colour (' + s.colour + ', the card ' + s.cardColour + ')');
  expect(s.player && s.box.y >= s.player.b && (phone || Math.abs(s.box.x - s.player.x) <= 2), label + ': under the video');
  expect(phone ? s.box.h >= 44 && s.box.w > 330 : s.box.h >= 28, label + ': ' + (phone ? 'wide and tall enough for a thumb' : 'as tall as a control') + ' (' + s.box.w + ' by ' + s.box.h + ')');
  if (phone) {
    // The browser's own bars take a fifth of the screen: the writing box still ends above its lower edge.
    await page.setViewportSize({ width: 390, height: 664 }); await sleep(400);
    const fit = await page.evaluate(() => { const shell = document.getElementById('calNotesShell'); return { under: shell.scrollHeight - shell.clientHeight, send: Math.round(document.querySelector('#calCommentsModal .cal-cm-send').getBoundingClientRect().bottom) }; });
    expect(fit.under <= 1 && fit.send <= 656, label + ': on a short screen the whole window fits, the writing box too (' + JSON.stringify(fit) + ')');
    await page.setViewportSize({ width: 390, height: 844 }); await sleep(400);
  }
  const words = await page.evaluate(() => { const shown = [...document.querySelectorAll('#calNotesShell button')].filter(b => b.getClientRects().length).map(b => (b.textContent + ' ' + (b.getAttribute('aria-label') || '')).trim()); return { shown, window: document.getElementById('calNotesShell').innerText }; });
  expect(!words.shown.some(w => /approve\b/i.test(w)), label + ': no Approve button, only the status');
  // The words marked in red.
  expect(!/about this post|team only/i.test(words.window), label + ': "About this post" and "Team only" are gone');
  const heads = await page.evaluate(() => ({ labels: document.querySelectorAll('#calNotesShell .sv-car-about-label, #calNotesShell .sv-car-about-head').length, name: document.querySelector('#calNotesShell .sv-car-about')?.getAttribute('aria-label'), lock: document.querySelector('#calNotesShell :is(.cal-cm-lock, .cal-cm-aud-icon)')?.getAttribute('aria-label') || '' }));
  expect(!heads.labels && heads.name === 'About this post', label + ': the caption and the small picture have no headings, a screen reader still hears what they are');
  expect(/team/i.test(heads.lock), label + ': a small lock says the note is for the team (' + heads.lock + ')');
  await shot(page, label + '-light'); await theme(page, true); await sleep(250); await shot(page, label + '-dark'); await theme(page, false);

  // The menu: the Sheet's, above the window; Escape closes it alone.
  await page.click(BAR); await page.waitForSelector(MENU_ITEM);
  const items = await menuWords(page);
  if (!phone) expect(JSON.stringify(items) === JSON.stringify(sheetMenu) && items.length > 5, label + ': the same choices as on the Sheet (' + items.length + ')');
  expect(await page.evaluate(sel => { const e = [...document.querySelectorAll(sel)].filter(x => x.getClientRects().length)[1], r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }, MENU_ITEM), label + ': the menu stands above the window');
  // A refresh behind it (every few seconds on the live page) leaves the menu and its button alone.
  expect(await page.evaluate(([bar, item]) => { const b = document.querySelector(bar); _calRenderCommentsModal({ keepFocus: true }); _calRenderBody({ preserveScroll: true }); return document.querySelector(bar) === b && [...document.querySelectorAll(item)].some(e => e.getClientRects().length); }, [BAR, MENU_ITEM]), label + ': a refresh keeps the menu open');
  await shot(page, label + '-menu');
  await page.keyboard.press('Escape'); await sleep(200);
  s = await see(page);
  expect(!(await menuWords(page)).length && s.open && s.focus, label + ': Escape closes the menu, not the window, and the status keeps the keyboard');
  // On a phone the list covers the lower half and dims the rest: its own Close and the dimmed part leave the list only.
  if (phone) for (const [how, leave] of [['the list\'s Close', () => page.tap('.sv-phone-sheet-handle')], ['a tap on the dimmed video', () => page.touchscreen.tap(195, 60)]]) {
    await page.tap(BAR); await page.waitForSelector(MENU_ITEM); await sleep(400);
    await leave(); await sleep(500);
    s = await see(page);
    expect(!(await menuWords(page)).length && s.open && s.focus, label + ': ' + how + ' closes the menu, not the window');
  }

  // A pick: at once in the window and on the card, one save, the line round the window.
  t.state.gatewayDelay = 700; t.state.writeDelay = 200;
  let sent = statusSends(t);
  await pick(page, 'Kasper Approval'); await sleep(120);
  s = await see(page);
  expect(/Kasper Approval/i.test(s.text) && (phone || /Kasper Approval/i.test(s.card)), label + ': the new status shows at once, in the window and on the card');
  expect(await until(async () => (await line(page)).includes('saving'), 4000), label + ': the saving line runs round the window');
  await shot(page, label + '-saving');
  expect(await until(async () => (await line(page)).includes('saved')), label + ': and ends green');
  await shot(page, label + '-saved');
  expect(await quiet(page), label + ': then goes away');
  expect(statusSends(t) - sent === 1, label + ': sent once (' + (statusSends(t) - sent) + ')');
  expect(t.state.cards[0].video_status === 'Kasper Approval' && t.state.cards[0].graphic_status === 'For SMM Approval', label + ': only the video changed on the server');
  t.state.gatewayDelay = t.state.writeDelay = 0;

  // A refused save.
  await page.evaluate(() => { window.__line = []; });
  t.state.refusal = { code: 'operation_forbidden', status: 403 };
  await pick(page, 'Fixture Approval');   // the menu's word for Client Approval, with the client's own name
  expect(await until(async () => (await see(page)).chip !== '' && (await line(page)).includes('error')), label + ': a refused save turns the line red and says so in the window');
  await sleep(300); s = await see(page);
  expect(/Retry/.test(s.chip), label + ': with Retry (' + s.chip + ')');
  expect(/Kasper Approval/i.test(s.text), label + ': the old status is back (' + s.text + ')');
  await shot(page, label + '-refused');
  // The reason comes in the page's own dialog, above the window. Escape closes that one only.
  await page.waitForSelector('#confirmOverlay.active', { timeout: 4000 });
  await page.keyboard.press('Escape'); await sleep(250);
  expect(!(await page.$('#confirmOverlay.active')) && (await see(page)).open, label + ': Escape closes the reason, not the window');
  t.state.refusal = null;
  await page.evaluate(() => { window.__line = []; });
  await page.locator(ROW + ' .cal-card-saving').click();
  expect(await until(async () => t.state.cards[0].video_status === 'Client Approval'), label + ': Retry sends the status that was picked');
  expect(await until(async () => { const x = await see(page); return /Fixture Approval/i.test(x.text) && !/Retry/.test(x.chip); }), label + ': and the window shows it');
  expect(await until(async () => (await line(page)).includes('saved')), label + ': the line ends green');

  // Someone else moved it meanwhile.
  await quiet(page);
  t.state.cards[0].video_status = 'Approved'; t.state.cards[0].updated_at = new Date().toISOString();
  await pick(page, 'Tweaks Needed');
  expect(await until(async () => /Someone else changed this/.test((await see(page)).held)), label + ': a status someone else changed asks in the window');
  await sleep(200); await shot(page, label + '-held');
  const asks = await page.evaluate(row => { const n = document.querySelector(row + ' .cal-conflict').getBoundingClientRect(); const top = [...document.querySelectorAll(row + ' .cal-conflict-btn')].every(b => { const r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }); return { top, inside: n.left >= 0 && n.right <= innerWidth && n.top >= 0 }; }, ROW);
  expect(asks.top && asks.inside, label + ': its two buttons can be pressed there');
  expect(await quiet(page), label + ': no line keeps running while it waits for the answer');
  await page.locator(ROW + ' [data-conflict-mine]').click();
  expect(await until(async () => t.state.cards[0].video_status === 'Tweaks Needed'), label + ': Keep mine sends it');
  expect(await until(async () => { const x = await see(page); return !x.held && /Tweaks Needed/i.test(x.text); }), label + ': and the question goes');
  await quiet(page); await sleep(200);
  t.state.cards[0].video_status = 'Approved'; t.state.cards[0].updated_at = new Date().toISOString();
  await pick(page, 'For SMM Approval');
  await until(async () => /Someone else changed this/.test((await see(page)).held));
  await page.locator(ROW + ' [data-conflict-theirs]').click(); await sleep(400);
  s = await see(page);
  expect(/Approved/i.test(s.text) && !s.held && t.state.cards[0].video_status === 'Approved', label + ': Use theirs keeps theirs (' + s.text + ')');
  expect(s.focus, label + ': and the keyboard is on the status, not lost');

  // The part picked is the part shown, and the part changed.
  const partButton = name => page.locator('#calCommentsModal [data-cm-toggle="comp"] .cal-cm-aud-btn', { hasText: name });
  await partButton('Caption').click(); await sleep(250);
  s = await see(page);
  expect(/^Caption ?For SMM Approval$/i.test(s.text), label + ': About the Caption shows the caption\'s status (' + s.text + ')');
  // A note saves its card as well. It must not look like a status.
  await quiet(page); await page.evaluate(() => { window.__line = []; });
  const upserts = t.state.upserts.length;
  await page.fill('#calCommentComposer', 'A fixture note about the caption');
  await page.click('#calCommentsModal .cal-cm-send-more');
  await page.click('#calCommentsModal .cal-cm-send-menu [role="menuitem"]');
  expect(await until(async () => t.state.upserts.length > upserts), label + ': a note is saved');
  await sleep(900);
  expect(!(await line(page)).length, label + ': without the line (' + (await line(page)).join(', ') + ')');
  // Asking for a change does move the status, so the bar and the line say so.
  await page.fill('#calCommentComposer', 'A fixture change to the caption');
  await page.click('#calCommentsModal .cal-cm-send');
  expect(await until(async () => /^Caption ?Tweaks Needed$/i.test((await see(page)).text)) && await until(async () => (await line(page)).includes('saved')), label + ': asking for a change shows Tweaks Needed there, with the line');
  await pick(page, 'Approved');
  expect(await until(async () => t.state.cards[0].caption_status === 'Approved') && t.state.cards[0].graphic_status === 'For SMM Approval', label + ': a pick there changes the caption only');
  await sleep(700);

  // The next card brings its own status, and nothing of the last one.
  await partButton('Video').click(); await sleep(150);
  await page.locator('.cal-notes-nav-btn[data-notes-step="1"]').click();
  await page.waitForFunction(() => document.getElementById('calCommentsModal')?.getAttribute('data-feed-pid') === 'rs2', null, { timeout: 8000 }); await sleep(500);
  s = await see(page);
  expect(s.rows === 1 && s.disabled && /^Video ?N\/A$/i.test(s.text), label + ': a video without a work item says N/A and cannot be opened (' + s.text + ')');
  await shot(page, label + '-no-work-item');

  // Nothing to play: the status opens the note box.
  await page.evaluate(() => { closeCalComments(); const p = calState.posts.find(x => x.id === 'rs1'); p.asset_url = ''; });
  await openWindow(page, 'rs1');
  s = await see(page);
  expect(!s.player && /cal-cm-composer-wrap/.test(s.at) && /^Video ?Approved$/i.test(s.text), label + ': without a video the status is at the top of the note box (' + s.at + ')');
  await shot(page, label + '-no-video');
  await page.keyboard.press('Escape'); await sleep(300);
  expect(!(await see(page)).open && !(await page.$(ROW)), label + ': Escape closes the window and the status goes with it');

  // The small picture opens full size above the window, and closes alone.
  await openWindow(page, 'rs3');
  await page.click('#calNotesShell button.sv-car-about-th'); await sleep(600);
  const big = () => page.evaluate(() => { const at = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return !!at && !at.closest('#calCommentsOverlay'); });
  expect(await big(), label + ': the small picture opens full size, above the window');
  await shot(page, label + '-picture');
  await page.keyboard.press('Escape'); await sleep(500);
  expect(!(await big()) && (await see(page)).open && await page.evaluate(() => !!document.activeElement?.closest('.sv-car-about-th')), label + ': Escape closes the picture only, and the keyboard is back on it');
  expect(!t.errors.length, label + ': no page errors (' + t.errors.join(' | ') + ')');
  await t.ctx.close();
}

// The picture's folder answers after the window opened. The status under the picture is not drawn again for it.
async function carousel(browser, origin) {
  console.log('--- a carousel ---');
  const t = await openSheet(browser, origin, { width: 1440, height: 900 }), page = t.page;
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  let answer; const held = new Promise(done => { answer = done; });
  await page.route('**/functions/v1/thumbnail-folder-resolve*', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    await held;
    return route.fulfill({ headers: cors, json: { ok: true, enabled: true, state: 'ok', count: 3, has_video: false, first_file_id: 'SYNTHFILEAAAAAAAAAAAA1' } });
  });
  await page.route('https://drive.google.com/thumbnail*', route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000"><rect width="800" height="1000" fill="#7c2d12"/></svg>' }));
  await page.evaluate(() => { const p = calState.posts.find(x => x.id === 'rs1'); p.asset_url = ''; p.thumbnail_url = 'https://drive.google.com/drive/folders/SYNTHETICSHAREDFOLDER0001'; });
  await openWindow(page, 'rs1');
  await page.focus(BAR);
  answer();
  expect(await until(() => page.evaluate(() => /3 images/.test(document.getElementById('calNotesStage').textContent))), 'carousel: the folder answers while the keyboard is on the status');
  await sleep(300);
  const s = await see(page), picture = await page.evaluate(() => document.querySelector('#calNotesStage .sv-car-frame img').getBoundingClientRect().bottom);
  expect(s.rows === 1 && s.focus && s.box.y >= picture, 'carousel: it is still there, under the picture');
  await shot(page, 'carousel');
  expect(!t.errors.length, 'carousel: no page errors (' + t.errors.join(' | ') + ')');
  await t.ctx.close();
}

async function client(browser, origin) {
  console.log('--- a client\'s link ---');
  const t = await openClient(browser, origin, { flags: 'off', collab: true, finished: true, linkedParts: true }), page = t.page;
  await page.waitForFunction(() => typeof calState === 'object' && !calState.loading && (calState.posts || []).length > 0 && typeof openCalComments === 'function', null, { timeout: 30000 });
  await openWindow(page, 'rs1');
  const c = await page.evaluate(() => { const shell = document.getElementById('calNotesShell'), link = shell.querySelector('.fv-open-link'); return { status: document.querySelectorAll('.cal-notes-status, #calNotesShell .cal-fld-substatus-trigger').length, frame: document.querySelectorAll('.cal-save-frame').length, lock: shell.querySelectorAll('.cal-cm-lock').length, text: shell.innerText, link: link ? Math.round(link.getBoundingClientRect().width) : 0, player: !!shell.querySelector('.fv-player') }; });
  expect(c.player && !c.status && !c.frame && !c.lock, 'client: no status, no saving line, no lock');
  expect(!/about this post/i.test(c.text), 'client: the headings are gone there too');
  expect(!c.link || c.link > 60, 'client: "Open in Frame.io" keeps its words (' + c.link + ' wide)');
  await shot(page, 'client-light');
  expect(!t.errors.length, 'client: no page errors (' + t.errors.join(' | ') + ')');
  await t.ctx.close();
}
// A client's note box is taller than the team's. On the shortest phones the window scrolls down to it, and the picture and
// the caption above the notes keep their room.
async function clientPhone(browser, origin) {
  console.log('--- a client\'s link, on a short phone ---');
  const t = await openClient(browser, origin, { flags: 'off', collab: true, finished: true, linkedParts: true, width: 375, height: 553, context: { isMobile: true, hasTouch: true } }), page = t.page;
  await page.waitForFunction(() => typeof calState === 'object' && !calState.loading && (calState.posts || []).length > 0 && typeof openCalComments === 'function', null, { timeout: 30000 });
  await openWindow(page, 'rs1');
  await shot(page, 'client-short-phone');
  const s = await page.evaluate(() => {
    const shell = document.getElementById('calNotesShell'), row = shell.querySelector('.sv-car-about-row'), cut = row.scrollHeight - row.clientHeight;
    shell.scrollTop = shell.scrollHeight;
    return { cut, send: Math.round(shell.querySelector('#calCommentsModal .cal-cm-send').getBoundingClientRect().bottom) };
  });
  expect(s.cut <= 1 && s.send <= 553, 'client: on a short phone nothing is squeezed and Send can be reached (' + JSON.stringify(s) + ')');
  await t.ctx.close();
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    await Promise.all([
      staff(browser, origin, 'computer', { width: 1440, height: 900 }),
      staff(browser, origin, 'phone', { width: 390, height: 844, context: { isMobile: true, hasTouch: true } }),
      client(browser, origin),
      clientPhone(browser, origin),
      carousel(browser, origin),
    ]);
  } finally {
    await browser.close();
    server.close();
  }
  if (failures.length) { console.error('\n' + failures.length + ' failure(s)'); process.exit(1); }
  console.log('\nThe status in the video window: all passed');
})().catch(e => { console.error(e); process.exit(1); });
