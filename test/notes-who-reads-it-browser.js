'use strict';
/*
 * "WHO READS IT?" IN THE NOTES WINDOW (Sidney's pick, 2026-12-22; src/index/190-calendar-approval-comments.js.part).
 *
 * Two answers to a client had stayed inside the team: the box starts as team only and a small lock was all that said so,
 * and on a card with work items the client could not be picked at all. Offline (the review-stage fixture), on a computer
 * and on a phone, on a card with a work item:
 *   - when the client wrote last, the box asks "Who reads it?" with the client's name first, nothing is picked and Send
 *     stays off, for the arrow, its menu and Enter; the words stay in the box;
 *   - the client picked: the note goes out as a plain message the client can read, and the client's own link shows it;
 *   - a teammate's note arriving meanwhile changes neither the question nor the pick;
 *   - Team only picked: the note is a change request as always, and the client's link never shows it;
 *   - answered, and on a card where the team wrote last, the box is as it was: the lock, and no question;
 *   - the client's link itself never asks;
 *   - the reader picked for words that wait comes back with them after a refresh (OPEN_REPAIRS 928), the part too;
 *   - the list stays on the newest note: on opening, and after each send, whatever changes size (928).
 */
const path = require('node:path');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { open, openClient, CLIENT, STAFF, sleep } = require('./fixtures/review-stage-fixture.js');

const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
const SHOTS = process.env.SHOTS || '';
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const until = async (fn, ms = 9000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(80); } return false; };

const NAME = CLIENT.split(' ')[0], ASK = '#calCommentsModal [data-cm-toggle="who"]', BOX = '#calCommentComposer', SEND = '#calCommentsModal .cal-cm-send';
const see = page => page.evaluate(([ask, box, send]) => {
  const q = document.querySelector(ask), s = document.querySelector(send), more = document.querySelector('#calCommentsModal .cal-cm-send-more');
  const r = q && q.getBoundingClientRect(), modal = document.getElementById('calCommentsModal').getBoundingClientRect();
  return { ask: q ? q.innerText.replace(/\s+/g, ' ').trim() : '', picked: q ? [...q.querySelectorAll('[aria-pressed="true"]')].map(b => b.dataset.who).join() : '',
    off: !!(s && s.disabled), moreOff: !!(more && more.disabled), orange: !!(s && s.classList.contains('is-tweak')), tip: s ? s.dataset.tip : '', words: document.querySelector(box)?.value,
    lock: !!document.querySelector('#calCommentsModal .cal-cm-composer :is(.cal-cm-lock, .cal-cm-aud-icon)'), inside: !r || (r.left >= modal.left && r.right <= modal.right + 1),
    tall: q ? Math.min(...[...q.querySelectorAll('button')].map(b => b.getBoundingClientRect().height)) : 0 };
}, [ASK, BOX, SEND]);

// The first post: the client asked something last. It has a work item.
function clientWroteLast(state) {
  const row = state.cards.find(c => c.id === 'rs1');
  row.video_tweaks = JSON.stringify([...JSON.parse(row.video_tweaks), { id: 'q1', parent_id: null, author: CLIENT, role: 'client', is_tweak: false, audience: 'client',
    body: 'Can you zoom out a little?', created_at: '2026-10-13T08:40:00.000Z', updated_at: '2026-10-13T08:40:00.000Z', done: false, done_at: '', done_by: '' }]);
}
async function openSheet(browser, origin, o) {
  const t = await open(browser, origin, Object.assign({ stage: 'smm', staff: STAFF, flags: 'on', linkedParts: true, mergeComments: true }, o));
  clientWroteLast(t.state);
  t.page.setDefaultTimeout(8000);
  await t.page.goto(origin + '/index.html?v=calendar', { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
  await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} _calSavePins([name]); calState.client = name; navTo('calendar'); }, CLIENT);
  await t.page.waitForFunction(() => !calState.loading && (calState.posts || []).length > 0, null, { timeout: 30000 });
  await t.page.evaluate(() => onCalViewChange('organizer'));
  await openWindow(t.page, 'rs1');
  return t;
}
async function openWindow(page, pid) {
  await page.evaluate(id => openCalComments(id), pid);
  await page.waitForFunction(id => document.querySelector('#calCommentsOverlay.open') && document.getElementById('calCommentsModal')?.getAttribute('data-feed-pid') === id, pid);
  await sleep(500);
}
const stored = (t, body) => JSON.parse(t.state.cards.find(c => c.id === 'rs1').video_tweaks).find(n => n.body === body);
const sent = (t, body) => t.state.attempts.map(a => a.body).find(b => b && b.operation === 'comment' && b.comment && b.comment.body === body);

async function staff(browser, origin, label, o) {
  console.log('--- staff, ' + label + ' ---');
  const t = await openSheet(browser, origin, o), page = t.page;
  let s = await see(page);
  expect(s.ask.toLowerCase() === `who reads it? ${NAME} team only`.toLowerCase() && !s.picked && !s.lock, label + ': the box asks who reads it, the client\'s name first, nothing picked (' + s.ask + ')');
  expect(s.inside && (label !== 'phone' || s.tall >= 32), label + ': the question fits the window (' + s.tall + ' tall)');
  await page.fill(BOX, 'No, this is the widest the footage goes.');
  s = await see(page);
  expect(s.off && s.moreOff && !s.orange && s.tip === 'Pick who reads it first', label + ': Send and its menu stay off, and say why');
  await shot(page, label + '-asks');
  await page.focus(BOX); await page.keyboard.press('Enter'); await sleep(300);
  s = await see(page);
  expect(!t.state.attempts.some(a => a.body && a.body.operation === 'comment') && s.words.includes('widest'), label + ': Enter sends nothing and keeps the words');
  expect(await page.locator(ASK + '.is-asking').count() === 1 && /pick who reads it first/i.test(s.ask), label + ': and points at the question, which says what is missing (' + s.ask + ')');

  // A teammate writes on the card meanwhile (OPEN_REPAIRS 919): the question stays, before a pick and after it.
  const teammate = (id, body) => page.evaluate(([nid, words]) => { const p = calState.posts.find(x => x.id === 'rs1'), now = new Date().toISOString();
    p.comments = _calCommentsFor(p, 'video').concat({ id: nid, parent_id: null, author: 'Teammate', role: 'smm', is_tweak: false, audience: 'internal', body: words, created_at: now, updated_at: now, done: false });
    _calSetCommentsFor(p, 'video', p.comments); _calRenderCommentsModal(); }, [id, body]);
  await teammate('tm1', 'I will ask the editor.');
  s = await see(page);
  expect(!!s.ask && !s.picked && s.off && s.words.includes('widest'), label + ': a teammate writes while the words wait: the question stays and nothing can be sent');

  // The client.
  await page.click(ASK + ' [data-who="client"]');
  await teammate('tm2', 'Asked.');
  s = await see(page);
  expect(!!s.ask && s.picked === 'client' && !s.orange, label + ': and with the client picked, the pick stays');
  s = await see(page);
  expect(s.picked === 'client' && !s.off && !s.orange && s.moreOff, label + ': the client picked, a plain message can be sent');
  expect(await page.evaluate(sel => document.activeElement === document.querySelector(sel), BOX), label + ': and the writing goes on in the box');
  await shot(page, label + '-client');
  await page.keyboard.press('Enter');
  expect(await until(() => stored(t, 'No, this is the widest the footage goes.')), label + ': the note is on the card');
  const wire = sent(t, 'No, this is the widest the footage goes.'), kept = stored(t, 'No, this is the widest the footage goes.');
  expect(wire && wire.comment.audience === 'client' && kept.audience === 'client' && !kept.is_tweak, label + ': as a message the client can read, not a change request');
  expect(!t.state.attempts.some(a => a.body && a.body.operation === 'status'), label + ': no status moved');
  expect(await until(async () => { const v = await see(page); return !v.ask && v.lock; }), label + ': answered, the box is as before: the lock and no question');

  // The client writes again while the window is open: Team only is one press, and a change request as always.
  await page.evaluate(() => { const p = calState.posts.find(x => x.id === 'rs1'); const now = new Date(Date.now() + 1000).toISOString();
    p.comments = _calCommentsFor(p, 'video').concat({ id: 'q2', parent_id: null, author: 'x', role: 'client', is_tweak: false, audience: 'client', body: 'And the end card?', created_at: now, updated_at: now, done: false }); _calSetCommentsFor(p, 'video', p.comments); _calRenderCommentsModal(); });
  s = await see(page);
  expect(!!s.ask && !s.picked, label + ': the client writes again, the box asks again, nothing picked');
  await page.click(ASK + ' [data-who="internal"]');
  await page.fill(BOX, 'Make the end card longer.');
  s = await see(page);
  expect(s.picked === 'internal' && !s.off && s.orange && !s.moreOff, label + ': Team only is the change request it always was');
  await page.click(SEND);
  expect(await until(() => stored(t, 'Make the end card longer.')) && stored(t, 'Make the end card longer.').audience === 'internal', label + ': and stays with the team');

  await openWindow(page, 'rs2');
  s = await see(page);
  expect(!s.ask && s.lock, label + ': no question where the client did not write last');
  expect(!t.errors.length, label + ': no page errors ' + t.errors.join(' | '));
  const state = t.state;
  await t.ctx.close();
  return state;
}

// Words that wait, then a refresh: whom they are for comes back with them.
async function kept(browser, origin) {
  console.log('--- a refresh with words in the box ---');
  const t = await openSheet(browser, origin, {}), page = t.page;
  const again = async pid => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof calState === 'object' && typeof openCalComments === 'function' && !calState.loading && (calState.posts || []).length > 0, null, { timeout: 30000 });
    await openWindow(page, pid);
    return see(page);
  };
  const WORDS = 'Yes, we can zoom out.';
  await page.fill(BOX, WORDS);
  await page.click(ASK + ' [data-who="client"]');
  let s = await again('rs1');
  expect(s.words === WORDS && s.picked === 'client' && !s.off && !s.orange, 'refresh: the words come back, still for the client');
  await page.click(ASK + ' [data-who="internal"]');
  s = await again('rs1');
  expect(s.words === WORDS && !!s.ask && s.picked !== 'client', 'refresh: changed to Team only, they do not come back for the client');
  await page.click(ASK + ' [data-who="client"]');
  // The team answered among itself meanwhile: before, the pick then fell to Team only without a word.
  const row = t.state.cards.find(c => c.id === 'rs1'), now = new Date().toISOString();
  row.video_tweaks = JSON.stringify([...JSON.parse(row.video_tweaks), { id: 'tm9', parent_id: null, author: 'Teammate', role: 'smm', is_tweak: false, audience: 'internal', body: 'Looking.', created_at: now, updated_at: now, done: false, done_at: '', done_by: '' }]);
  s = await again('rs1');
  expect(s.words === WORDS && s.picked === 'client', 'refresh: a teammate wrote meanwhile, the words are still for the client');
  await page.click(SEND);
  expect(await until(() => stored(t, WORDS)) && stored(t, WORDS).audience === 'client', 'refresh: sent, the client can read it');
  expect(await until(async () => { const v = await see(page); return !v.ask && v.lock && !v.words; }), 'refresh: after the send the box is as it was, team only');
  // Without the question: the eye, and the part.
  await openWindow(page, 'rs2');
  await page.fill(BOX, 'For you.');
  await page.click('#calCommentsModal .cal-cm-aud-icon');
  await page.click('#calCommentsModal [data-comp="caption"]');
  s = await again('rs2');
  const part = await page.evaluate(() => (document.querySelector('#calCommentsModal [data-comp].is-active') || { dataset: {} }).dataset.comp);
  expect(s.words === 'For you.' && await page.locator('#calCommentsModal .cal-cm-composer.is-to-client').count() === 1 && part === 'caption', 'refresh: the eye and the part come back too (' + part + ')');
  expect(!t.errors.length, 'refresh: no page errors ' + t.errors.join(' | '));
  await t.ctx.close();
}

// Ten notes, one of them long, the video beside them.
async function newest(browser, origin) {
  console.log('--- the list stays on the newest note ---');
  const t = await open(browser, origin, { stage: 'smm', staff: STAFF, flags: 'on', linkedParts: true, mergeComments: true, width: 1440, height: 900 }), page = t.page;
  t.state.cards.find(c => c.id === 'rs1').video_tweaks = JSON.stringify(Array.from({ length: 10 }, (_, i) => { const at = '2026-10-13T08:' + (10 + i) + ':00.000Z', theirs = i % 2 === 1;
    return { id: 'n' + i, parent_id: null, author: theirs ? CLIENT : 'Teammate', role: theirs ? 'client' : 'smm', is_tweak: false, audience: theirs ? 'client' : 'internal', body: i === 7 ? 'A very long note. '.repeat(90) : 'Note ' + i, created_at: at, updated_at: at, done: false, done_at: '', done_by: '' }; }));
  await page.goto(origin + '/index.html?v=calendar', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
  await page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} _calSavePins([name]); calState.client = name; navTo('calendar'); }, CLIENT);
  await page.waitForFunction(() => !calState.loading && (calState.posts || []).length > 0, null, { timeout: 30000 });
  await page.evaluate(() => onCalViewChange('organizer'));
  const gap = () => page.evaluate(() => { const f = document.getElementById('calCommentsFeed'); return Math.round(f.scrollHeight - f.scrollTop - f.clientHeight); });
  await openWindow(page, 'rs1');
  expect(await page.locator('#calNotesShell[data-video]').count() === 1 && await gap() <= 1, 'newest: it opens on the last note (' + await gap() + ' below)');
  for (const who of ['client', 'internal', 'client']) {
    const body = 'An answer, ' + who + ' ' + (await page.locator('#calCommentsModal .cal-cm-row').count());
    await page.fill(BOX, body);
    const ask = page.locator(ASK + ' [data-who="' + who + '"]');
    if (await ask.count()) await ask.click();
    await page.click(SEND);
    await until(() => stored(t, body)); await sleep(700);
    expect(await gap() <= 1, 'newest: the note just sent is in view, ' + who + ' (' + await gap() + ' below)');
  }
  // The box gets shorter, which moves the list up by itself, and a note taller in the same moment: no reader did that.
  await page.evaluate(async () => {
    const f = document.getElementById('calCommentsFeed'), box = document.querySelector('#calCommentsModal .cal-cm-composer-wrap'), frame = () => new Promise(go => requestAnimationFrame(() => requestAnimationFrame(go)));
    f.style.overflowAnchor = 'none';   // the browser's own help is not always there
    box.style.paddingBottom = '80px'; await frame();
    box.style.paddingBottom = ''; void f.scrollTop;
    [...f.querySelectorAll('.cal-cm-row')].pop().style.paddingBottom = '40px'; await frame();
  });
  expect(await gap() <= 1, 'newest: the box gets shorter and a note taller, the list stays on the last note (' + await gap() + ' below)');
  // A reader who goes up stays there when a note arrives.
  await page.hover('#calCommentsFeed'); await page.mouse.wheel(0, -500); await sleep(400);
  const top = await page.evaluate(() => document.getElementById('calCommentsFeed').scrollTop);
  await page.evaluate(() => { const p = calState.posts.find(x => x.id === 'rs1'), now = new Date().toISOString();
    p.comments = _calCommentsFor(p, 'video').concat({ id: 'late', parent_id: null, author: 'Teammate', role: 'smm', is_tweak: false, audience: 'internal', body: 'Late one.', created_at: now, updated_at: now, done: false });
    _calSetCommentsFor(p, 'video', p.comments); _calRenderCommentsModal({ keepFocus: true }); });
  await sleep(400);
  const after = await page.evaluate(() => document.getElementById('calCommentsFeed').scrollTop);
  expect(await gap() > 100 && Math.abs(after - top) < 40, 'newest: somebody reading further up is left there (' + Math.round(top) + ', ' + Math.round(after) + ')');
  expect(!t.errors.length, 'newest: no page errors ' + t.errors.join(' | '));
  await t.ctx.close();
}

async function client(browser, origin, state) {
  console.log('--- the client\'s own link ---');
  state.attempts.length = 0;
  state.cards.forEach(c => { for (const k of ['status', 'video_status', 'graphic_status', 'caption_status']) if (/SMM/.test(c[k] || '')) c[k] = 'Client Approval'; });
  const t = await openClient(browser, origin, { flags: 'off', collab: true, state }), page = t.page;
  await page.waitForFunction(() => typeof calState === 'object' && !calState.loading && (calState.posts || []).length > 0 && typeof openCalComments === 'function', null, { timeout: 30000 });
  await page.evaluate(() => openCalComments('rs1'));
  await page.waitForSelector('#calCommentsOverlay.open', { timeout: 8000 }); await sleep(500);
  const words = await page.evaluate(() => document.getElementById('calCommentsModal').innerText);
  expect(words.includes('No, this is the widest the footage goes.'), 'client link: the answer is there to read');
  expect(!words.includes('Make the end card longer.'), 'client link: the team only one is not');
  expect(await page.locator(ASK).count() === 0, 'client link: never asked who reads it');
  await shot(page, 'client');
  expect(!t.errors.length, 'client link: no page errors ' + t.errors.join(' | '));
  await t.ctx.close();
}

(async () => {
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    const state = await staff(browser, origin, 'computer', {});
    await client(browser, origin, state);
    await kept(browser, origin);
    await newest(browser, origin);
    await staff(browser, origin, 'phone', { width: 390, height: 844, context: { isMobile: true, hasTouch: true } });
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error(`\nnotes-who-reads-it-browser: ${failures.length} FAILED`); process.exit(1); }
  console.log('\nnotes-who-reads-it-browser: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });
