'use strict';
/* note-reactions-browser.js -- emoji reactions on notes (owner, 21 Dec 2026). Fully mocked: nothing reaches a live
 * backend.
 *
 *   A Notes: a client's plain note offers emojis, Reply and Delete, never "Mark done" or "No reply needed"; a change keeps
 *     "Mark done"; a click shows at once, saves once, survives a reload, and a second click takes it back
 *   B Notes: a server that fails twice is retried by itself; a refusal takes the emoji off again, says so, Retry works
 *   C Notes: the picker opens, closes on Escape with only itself closed, and its emoji is saved; quick clicks end right
 *   D Notes: a teammate's emoji arrives live, and an older read never takes one's own away
 *   E Messages: the emoji answers the note: gone from "To answer"
 *   F Samples: the same buttons and chips
 *   G The client's link: the emoji under the note, "Synchro team" in its hover, no name, nothing to click
 *   H A card without the list (before the database has it) offers no emojis
 *   K Messages: reacting to an older message leaves the reader there; L the unread dot of phones and Samples goes out
 *   I Phone: the emojis are there without a pointer, big enough for a finger
 *
 * SHOTS=<folder> saves a picture of each step.
 */
const path = require('path');
const { createEnv, sleep, SLUG } = require('./lost-work-lib');
const { serveStatic } = require('./prod-test-utils.js');

const CORS = { 'access-control-allow-origin': '*' };
const SHOTS = process.env.SHOTS || '';
const HEART = '❤️', THUMB = '👍', FIRE = '🔥';
let failures = 0;
const ok = (c, m) => { if (c) console.log('  ok  ' + m); else { failures++; console.error('FAIL  ' + m); } };
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(40); } return false; };
const ago = h => new Date(Date.now() - h * 3600e3).toISOString();
const note = (id, body, more) => Object.assign({
  id, parent_id: null, author: 'Client', role: 'client', body, audience: 'client', component: 'video', is_tweak: false,
  created_at: ago(2), updated_at: ago(2), done: false, deleted: false,
}, more);
const NOTES = () => [
  note('a', 'LOVE THIS! The ending gives me chills.'),
  note('b', 'Can we use a different song? This one feels a bit sad.'),
  note('c', 'Please cut the part where I look for my keys at 0:14.', { is_tweak: true, round: 1 }),
];

/* What the function does with a card's list: one entry per note, person and emoji. */
async function serveReactions(ctx, find, net) {
  await ctx.route('**/functions/v1/note-reactions', async r => {
    if (r.request().method() === 'OPTIONS') return r.fallback();
    const b = JSON.parse(r.request().postData() || '{}');
    net.sent.push(b);
    const send = (status, body) => r.fulfill({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {});
    const f = net.fail.shift();
    if (f) return send(f, { ok: false, error: f === 403 ? 'forbidden' : 'write_failed' });
    const card = find(b.card_id);
    const same = x => x.e === b.emoji && x.m === b.member_id && x.n.some(id => b.note_ids.includes(id));
    card.note_reactions = (card.note_reactions || []).filter(x => !same(x)).concat(b.on ? [{ n: b.note_ids, e: b.emoji, m: b.member_id, by: 'Browser Staff', at: new Date().toISOString() }] : []);
    const answer = JSON.parse(JSON.stringify(card.note_reactions));
    await sleep(net.write);
    return send(200, { ok: true, reactions: answer });
  });
}
async function world(opt = {}) {
  const S = await createEnv(opt.env);
  const net = { sent: [], fail: [], write: 1200 };
  const list = NOTES();
  S.comments.push(...list.map(x => ({ ...x, deliverable_id: 'del_vid_1', native_comment_id: x.id, row_updated_at: x.updated_at, author_name: x.author, resolved: false, version: 1, can_edit: false, can_resolve: true, can_delete: true })));
  Object.assign(S.cards[0], { name: 'Why boundaries feel like guilt', video_tweaks: JSON.stringify(list), tweaks: JSON.stringify(list), video_status: 'Tweaks Needed', status: 'Tweaks Needed' });
  if (!opt.noList) S.cards[0].note_reactions = [];
  await serveReactions(S.ctx, id => S.card(id), net);
  const page = await S.newPage();
  return { S, net, page };
}
const openNotes = async (S, page) => {
  await S.openCalendar(page);
  await page.evaluate(() => openCalComments('p_t1'));
  await page.waitForSelector('[data-cm-row="a"]', { timeout: 8000 });
  await sleep(500);
};
const shot = async (page, name, sel) => { if (SHOTS) await (sel ? page.locator(sel).first() : page).screenshot({ path: path.join(SHOTS, name + '.png') }); };
const hover = async (page, id) => { await page.mouse.move(4, 4); await page.hover(`[data-cm-row="${id}"] .cal-cm-head-line`, { force: true }); await sleep(200); };
const look = (page, id) => page.evaluate(id => {
  const row = document.querySelector('[data-cm-row="' + id + '"]');
  const bar = row && row.querySelector('.cal-cm-actions');
  return { chips: row ? [...row.querySelectorAll('.sv-react-chip')].map(x => x.textContent.trim()) : null,
    who: row ? [...row.querySelectorAll('.sv-react-chip')].map(x => x.dataset.tip.replace('. Click to take yours back.', '')) : null,
    actions: bar ? [...bar.querySelectorAll('button')].map(b => (b.textContent.trim() || b.getAttribute('aria-label') || b.dataset.tip || '')) : [],
    on: bar ? [...bar.querySelectorAll('.sv-react-e[aria-pressed="true"]')].map(b => b.textContent) : [] };
}, id);
const tip = page => page.evaluate(() => { const t = document.getElementById('globalTooltip'); return t && t.offsetWidth ? t.textContent.trim() : ''; });
const press = (page, id, emoji) => page.click(`[data-cm-row="${id}"] .cal-cm-actions .sv-react-e:has-text("${emoji}")`, { force: true });
const toast = page => page.evaluate(() => [...document.querySelectorAll('.sv-toast, .toast, [data-toast]')].filter(e => e.offsetWidth).map(e => e.textContent).join(' | '));

const A = async () => {
  const { S, net, page } = await world({ env: { context: SHOTS ? { deviceScaleFactor: 2 } : {} } });
  try {
    await openNotes(S, page);
    await hover(page, 'a');
    let a = await look(page, 'a'), c = await look(page, 'c');
    ok(a.actions.includes(HEART) && a.actions.includes(THUMB) && a.actions.includes('Reply') && a.actions.includes('Delete'), 'A: a plain client note offers emojis, Reply and Delete ' + JSON.stringify(a.actions));
    ok(!a.actions.some(t => /Mark done|No reply needed/.test(t)), 'A: and neither "Mark done" nor "No reply needed"');
    ok(c.actions.includes('Mark done') && c.actions.includes(HEART), 'A: a change request keeps "Mark done", with emojis next to it ' + JSON.stringify(c.actions));
    await shot(page, 'notes-before', '#calCommentsModal');
    await press(page, 'a', HEART);
    await sleep(60);
    a = await look(page, 'a');
    ok(JSON.stringify(a.chips) === JSON.stringify([HEART]) && a.who[0] === 'Browser Staff' && a.on.includes(HEART), 'A: the emoji is under the note at once ' + JSON.stringify(a));
    ok(await until(() => S.cards[0].note_reactions.length === 1), 'A: saved');
    await sleep(net.write + 200);
    ok(net.sent.length === 1 && net.sent[0].member_id === 'm1' && net.sent[0].client === SLUG && net.sent[0].surface === 'calendar', 'A: one request, for this card and person');
    a = await look(page, 'a');
    ok(a.chips.length === 1, 'A: still one chip after the answer');
    await hover(page, 'b'); await shot(page, 'notes-after', '#calCommentsModal');
    await page.reload(); await openNotes(S, page);
    ok((await look(page, 'a')).chips.length === 1, 'A: there after a reload');
    await page.hover('[data-cm-row="a"] .sv-react-chip'); await sleep(150);
    ok(/^Browser Staff/.test(await tip(page)), 'A: the hover says who: ' + await tip(page));
    await shot(page, 'chip-hover', '#calCommentsModal');
    await page.click('[data-cm-row="a"] .sv-react-chip');
    await sleep(60);
    ok((await look(page, 'a')).chips.length === 0, 'A: a click on the chip takes it back at once');
    ok(await until(() => S.cards[0].note_reactions.length === 0), 'A: and that is saved');
    ok(!page.errors.length, 'A: no page error ' + page.errors.join(' | '));
  } finally { await S.close(); }
};
const B = async () => {
  const { S, net, page } = await world();
  try {
    net.write = 30;
    await openNotes(S, page);
    net.fail.push(503, 500);
    await press(page, 'a', HEART);
    await sleep(500);
    ok((await look(page, 'a')).chips.length === 1 && !await toast(page), 'B: a server that is away for a moment: the emoji stays, nothing is said');
    ok(await until(() => S.cards[0].note_reactions.length === 1), 'B: retried by itself and saved');
    ok(net.sent.length === 3, 'B: three tries ' + net.sent.length);
    net.fail.push(403);
    await press(page, 'b', THUMB);
    ok(await until(async () => /was not saved/.test(await toast(page))), 'B: a refusal says so');
    ok((await look(page, 'b')).chips.length === 0, 'B: and the emoji is off the note again');
    await page.click('button:text-is("Retry"):visible');
    ok(await until(() => S.cards[0].note_reactions.length === 2), 'B: Retry saves it');
    ok((await look(page, 'b')).chips.length === 1 && await page.evaluate(() => !!_calOpenCommentsPid), 'B: and it is back under the note, with Notes still open');
    ok(!page.errors.length, 'B: no page error ' + page.errors.join(' | '));
  } finally { await S.close(); }
};
const C = async () => {
  const { S, net, page } = await world({ env: { context: SHOTS ? { deviceScaleFactor: 2 } : {} } });
  try {
    net.write = 400;
    await openNotes(S, page);
    await hover(page, 'a');
    await page.click('[data-cm-row="a"] .sv-react-more');
    await page.waitForSelector('.sv-react-pick');
    ok(await page.evaluate(() => { const r = document.querySelector('.sv-react-pick').getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && !!top.closest('.sv-react-pick'); }), 'C: the picker is on screen, on top');
    await shot(page, 'notes-picker', '#calCommentsModal');
    await page.keyboard.press('Escape'); await sleep(200);
    ok(await page.evaluate(() => !document.querySelector('.sv-react-pick') && !!document.querySelector('[data-cm-row="a"]') && document.getElementById('calCommentsModal').offsetWidth > 0), 'C: Escape closes the picker and leaves Notes open');
    await hover(page, 'a');
    await page.click('[data-cm-row="a"] .sv-react-more');
    await page.click('.sv-react-pick .sv-react-e:has-text("' + FIRE + '")');
    await sleep(60);
    ok((await look(page, 'a')).chips[0] === FIRE, 'C: the picked emoji is under the note');
    ok(await page.evaluate(() => !document.querySelector('.sv-react-pick')), 'C: and the picker is gone');
    // On, off, on while the first is still being saved.
    await press(page, 'b', HEART); await press(page, 'b', HEART); await press(page, 'b', HEART);
    await sleep(80);
    ok((await look(page, 'b')).chips.length === 1, 'C: three quick clicks: on');
    await until(() => net.sent.length >= 2 && S.cards[0].note_reactions.some(r => r.n.includes('b')));
    await sleep(1500);
    ok(S.cards[0].note_reactions.filter(r => r.n.includes('b')).length === 1 && (await look(page, 'b')).chips.length === 1, 'C: saved as it was left, once');
    ok(!page.errors.length, 'C: no page error ' + page.errors.join(' | '));
  } finally { await S.close(); }
};
const D = async () => {
  const { S, net, page } = await world();
  try {
    await openNotes(S, page);
    const stale = JSON.parse(JSON.stringify(S.cards[0]));
    const live = row => page.evaluate(row => (window.__rtChannels || []).forEach(ch => ch._cbs.forEach(c => { if (c.f && c.f.table === 'calendar_posts') c.cb({ eventType: 'UPDATE', new: row }); })), row);
    S.cards[0].note_reactions = [{ n: ['b'], e: THUMB, m: 'm9', by: 'Second Person', at: ago(0) }];
    await live(S.cards[0]);
    ok(await until(async () => (await look(page, 'b')).who[0] === 'Second Person', 3000), 'D: a teammate\'s emoji appears by itself (the card itself did not change)');
    await press(page, 'b', THUMB); await sleep(60);
    ok(JSON.stringify(await look(page, 'b')).includes('"chips":["' + THUMB + '"],"who":["Second Person, Browser Staff"]'), 'D: two people on one emoji share a chip, both in its hover ' + JSON.stringify(await look(page, 'b')));
    await live(stale); await sleep(200);
    ok((await look(page, 'b')).chips.length === 1, 'D: an older copy arriving meanwhile does not take one\'s own away');
    await sleep(net.write + 300);
    ok((await look(page, 'b')).who[0] === 'Second Person, Browser Staff' && S.cards[0].note_reactions.length === 2, 'D: both are there once saved');
    ok(!page.errors.length, 'D: no page error ' + page.errors.join(' | '));
  } finally { await S.close(); }
};
const E = async (phone) => {
  const tag = phone ? 'E (phone)' : 'E';
  const { S, net, page } = await world({ env: { context: Object.assign(SHOTS ? { deviceScaleFactor: 2 } : {}, phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : {}) } });
  try {
    net.write = 200;
    const conversations = () => [{ post_id: 'p_t1', client_slug: SLUG, client_name: 'Fixture', title: S.cards[0].name, thumbnail_url: '', asset_url: '', status: 'In Progress', note_reactions: S.cards[0].note_reactions,
      messages: NOTES().map(n => ({ ...n, root_id: n.id, author_member_id: '', text: n.body })), last_at: ago(2), last_author: 'Client', last_author_member_id: '', last_read_at: ago(1), unread: 0, unread_count: 0 }];
    await S.ctx.route('**/functions/v1/production-comments{,?*}', r => {
      let b = {}; try { b = JSON.parse(r.request().postData() || '{}'); } catch (e) {}
      const action = b.action || new URL(r.request().url()).searchParams.get('action') || '';
      if (r.request().method() === 'OPTIONS' || !/^inbox/.test(action)) return r.fallback();
      return r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(action === 'inbox' ? { ok: true, scope: 'all', conversations: conversations() } : { ok: true, post_id: b.post_id, last_read_at: ago(0) }) });
    });
    await S.openCalendar(page); await page.evaluate(() => navTo('messages'));
    await page.waitForFunction(() => _msgState.loaded && _msgState.conversations.length, null, { timeout: 15000 });
    await page.evaluate(() => _msgOpen('p_t1'));
    await page.waitForSelector('#msgReplyBox'); await sleep(400);
    ok(!await page.evaluate(() => /No reply needed/.test(document.getElementById('msgPage').innerText)), tag + ': Messages: no "No reply needed" any more');
    ok(await page.evaluate(() => document.querySelectorAll('#msgPage .sv-react-e').length) >= (phone ? 9 : 6), tag + ': Messages: emojis on each note');
    await shot(page, 'messages' + (phone ? '-phone' : '') + '-before');
    const answers = () => page.evaluate(() => typeof svuUnreadConversations === 'function' ? [...document.querySelectorAll('#msgPage [class*="wait"], #msgPage .svu-tag')].map(x => x.textContent.trim()).filter(Boolean) : []);
    const before = await answers();
    await page.evaluate(() => { for (const id of ['a', 'b']) svReact('calendar', 'p_t1', id, '❤️'); });
    await sleep(80);
    ok(await page.evaluate(() => document.querySelectorAll('#msgPage .sv-react-chip').length === 2), tag + ': Messages: shown at once');
    const after = await answers();
    ok(await until(() => S.cards[0].note_reactions.length === 2), tag + ': Messages: both saved');
    if (!phone) ok(before.join() === '2' && !after.length, tag + ': Messages: both count as answered at once ' + JSON.stringify([before, after]));
    await sleep(500); await shot(page, 'messages' + (phone ? '-phone' : '') + '-after');
    if (phone) ok(await page.evaluate(() => [...document.querySelectorAll('#msgPage .sv-react-e')].filter(b => b.offsetWidth).every(b => b.offsetHeight >= 34 && b.offsetWidth >= 34)), tag + ': big enough for a finger');
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), tag + ': nothing sticks out sideways');
    ok(!page.errors.length, tag + ': no page error ' + page.errors.join(' | '));
  } finally { await S.close(); }
};
const F = async () => {
  const { S, net, page } = await world({ env: { context: SHOTS ? { deviceScaleFactor: 2 } : {} } });
  try {
    net.write = 200;
    S.cards.push({ id: 'sr_t1', note_reactions: [] });
    S.deliv.push(Object.assign({}, S.deliv[0], { id: 'del_smp_1', origin: 'samples', card_id: 'sr_t1' }));
    S.comments.forEach(c => { c.deliverable_id = 'del_smp_1'; });
    await S.openCalendar(page);
    await page.goto(S.origin + '/index.html?sxr=1#sample-reviews', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof navTo === 'function' && typeof sxrState !== 'undefined');
    await page.evaluate(() => { _syncviewStaffIdentityVerified = true; navTo('sample-reviews'); });
    await page.waitForSelector('#sxrView');
    await page.evaluate(([slug, notes]) => {
      _sxrAbortActiveLoad();
      const client = WL_CLIENT_NAMES.find(n => sxrClientSlug(n) === slug) || slug;
      Object.assign(sxrState, { loading: false, error: '', client, view: 'organizer', posts: [{ id: 'sr_t1', client: slug, name: 'Sample one', status: 'In Progress', video_status: 'In Progress', graphic_status: 'In Progress',
        asset_url: 'https://example.invalid/v.mp4', thumbnail_url: '', video_deliverable_id: 'del_smp_1', graphic_deliverable_id: '', comments: notes, video_comments: notes, graphic_comments: [], video_tweaks: JSON.stringify(notes), note_reactions: [], updated_at: '2026-10-01T09:00:00.000Z' }] });
      _sxrRenderShell(); _sxrRenderBody(); openSxrComments('sr_t1');
    }, [SLUG, NOTES()]);
    await page.waitForSelector('#sxrCommentsFeed [data-cm-row="a"]'); await sleep(500);
    const a = await look(page, 'a'), c = await look(page, 'c');
    ok(a.actions.includes(HEART) && !a.actions.includes('Mark done') && c.actions.includes('Mark done'), 'F: Samples: the same actions ' + JSON.stringify([a.actions, c.actions]));
    await press(page, 'a', HEART); await sleep(60);
    ok((await look(page, 'a')).chips.length === 1, 'F: Samples: shown at once');
    ok(await until(() => S.card('sr_t1').note_reactions.length === 1) && net.sent[0].surface === 'sxr', 'F: Samples: saved on the sample');
    await sleep(500); await hover(page, 'b'); await shot(page, 'samples-after', '#sxrCommentsModal');
    ok(!page.errors.length, 'F: no page error ' + page.errors.join(' | '));
  } finally { await S.close(); }
};
const G = async () => {
  const { chromium } = require('playwright');
  const { CLIENT, TOKEN, open, waitNew } = require('../../../test/fixtures/review-stage-fixture.js');
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port, browser = await chromium.launch();
  try {
    const t = await open(browser, origin, { stage: 'client', flags: 'on', polish: true, collab: true, finished: true, inbox: [], width: 390, height: 844, dpr: SHOTS ? 2 : 1 });
    const card = t.state.cards.find(c => c.id === 'rs1');
    card.video_tweaks = JSON.stringify([note('a1', 'LOVE THIS! The ending gives me chills.')]);
    card.note_reactions = [{ n: ['a1'], e: HEART, m: 'm1', by: 'Browser Staff', at: ago(1) }, { n: ['a1'], e: HEART, m: 'm2', by: 'Second Person', at: ago(1) }];
    await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', tab: 'review', t: TOKEN }), { waitUntil: 'domcontentloaded' });
    await waitNew(t); await sleep(1200);
    const seen = () => t.page.evaluate(() => { const r = document.getElementById('svReviewStage').shadowRoot; return { chips: [...r.querySelectorAll('.sv-react-chip')].map(x => x.tagName + ':' + x.textContent + ':' + x.dataset.tip), text: r.textContent }; });
    let v = await seen();
    ok(v.chips.length >= 1 && v.chips.every(x => x === 'SPAN:' + HEART + ':Synchro team'), 'G: the client sees the emoji once, from "Synchro team" ' + JSON.stringify(v.chips));
    ok(!/Browser Staff|Second Person/.test(v.text), 'G: and no name of a person');
    await t.page.evaluate(() => { document.getElementById('svReviewStage').shadowRoot.querySelector('.sv-react-chip').scrollIntoView({ block: 'center' }); });
    await t.page.locator('#svReviewStage .sv-react-chip').first().hover(); await sleep(150);
    ok(await tip(t.page) === 'Synchro team', 'G: its hover says who: ' + await tip(t.page));
    await t.page.mouse.move(2, 2);
    ok(await t.page.evaluate(() => !document.querySelector('.sv-react-e') && !document.getElementById('svReviewStage').shadowRoot.querySelector('.sv-react-e')), 'G: nothing to click');
    await shot(t.page, 'client-review');
    await t.page.evaluate(() => onCalViewChange('organizer'));
    await t.page.waitForSelector('.cal-card[data-pid="rs1"]', { timeout: 15000 });
    await t.page.evaluate(() => openCalComments('rs1')); await sleep(900);
    const row = await look(t.page, 'a1');
    ok(JSON.stringify([row.chips, row.who]) === JSON.stringify([[HEART], ['Synchro team']]) && !row.actions.some(x => x === HEART), 'G: the same in the client\'s Notes ' + JSON.stringify(row));
    await shot(t.page, 'client-notes');
    // The team takes one back and adds another while the client is looking.
    await t.page.evaluate(([e, at]) => svReactLive('calendar', { id: 'rs1', note_reactions: [{ n: ['a1'], e, m: 'm2', by: 'Second Person', at }] }), [THUMB, ago(0)]); await sleep(200);
    ok(JSON.stringify((await look(t.page, 'a1')).chips) === JSON.stringify([THUMB]) && (await look(t.page, 'a1')).who[0] === 'Synchro team', 'G: one that arrives live reads the same');
  } finally { await browser.close(); server.close(); }
};
const H = async () => {
  const { S, page } = await world({ noList: true });
  try {
    await openNotes(S, page);
    const a = await look(page, 'a');
    ok(!a.actions.includes(HEART) && a.actions.includes('Reply'), 'H: no emojis while the database has no list for them ' + JSON.stringify(a.actions));
    ok(!page.errors.length, 'H: no page error ' + page.errors.join(' | '));
  } finally { await S.close(); }
};
const I = async () => {
  const { S, net, page } = await world({ env: { context: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: SHOTS ? 2 : 1, colorScheme: 'dark' } } });
  try {
    net.write = 200;
    await openNotes(S, page);
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark')); await sleep(200);
    ok(await page.evaluate(() => { const b = [...document.querySelectorAll('[data-cm-row="a"] .sv-react-e')]; return b.filter(x => x.offsetWidth).length === 2 && b.filter(x => x.offsetWidth).every(x => x.offsetHeight >= 34 && x.offsetWidth >= 34 && getComputedStyle(x.closest('.cal-cm-actions')).opacity === '1'); }), 'I: phone: the emojis show without a pointer, big enough');
    await page.tap('[data-cm-row="a"] .sv-react-e'); await sleep(80);
    ok((await look(page, 'a')).chips.length === 1, 'I: phone: a tap puts the emoji on');
    await sleep(400); await page.tap('[data-cm-row="a"] .sv-react-chip'); await sleep(200);
    ok(await tip(page) === 'Browser Staff' && (await look(page, 'a')).chips.length === 1, 'I: phone: a tap on it says who, and takes nothing back: ' + await tip(page));
    await page.tap('[data-cm-row="b"] .sv-react-more'); await page.waitForSelector('.sv-react-pick'); await sleep(150);
    await shot(page, 'notes-phone-dark');
    ok(await page.evaluate(() => { const r = document.querySelector('.sv-react-pick').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }), 'I: phone: the picker fits');
    ok(!page.errors.length, 'I: no page error ' + page.errors.join(' | '));
  } finally { await S.close(); }
};
/* Messages with a long conversation: whoever reacts to an older message stays at it, with the pointer or the keyboard,
   and a teammate's emoji arriving meanwhile does not close the picker. */
const K = async () => {
  const { S, net, page } = await world();
  try {
    net.write = 200;
    const long = Array.from({ length: 40 }, (_, i) => note('m' + i, 'Message number ' + i + '. '.repeat(3), { created_at: ago(200 - i), updated_at: ago(200 - i) }));
    await S.ctx.route('**/functions/v1/production-comments{,?*}', r => {
      let b = {}; try { b = JSON.parse(r.request().postData() || '{}'); } catch (e) {}
      const action = b.action || new URL(r.request().url()).searchParams.get('action') || '';
      if (r.request().method() === 'OPTIONS' || !/^inbox/.test(action)) return r.fallback();
      return r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(action === 'inbox' ? { ok: true, scope: 'all', conversations: [{ post_id: 'p_t1', client_slug: SLUG, client_name: 'Fixture', title: 'Long', thumbnail_url: '', asset_url: '',
        status: 'In Progress', note_reactions: S.cards[0].note_reactions, messages: long.map(n => ({ ...n, root_id: n.id, author_member_id: '' })), last_at: ago(2), last_author: 'Client', last_author_member_id: '', unread: 0 }] } : { ok: true, post_id: b.post_id, last_read_at: ago(0) }) });
    });
    await S.openCalendar(page); await page.evaluate(() => navTo('messages'));
    await page.waitForFunction(() => _msgState.loaded && _msgState.conversations.length, null, { timeout: 15000 });
    await page.evaluate(() => _msgOpen('p_t1')); await page.waitForSelector('#msgReplyBox'); await sleep(400);
    const at = () => page.evaluate(() => document.getElementById('msgBubbles').scrollTop);
    ok(await at() > 500, 'K: a long conversation opens at its end');
    await page.evaluate(() => { document.getElementById('msgBubbles').scrollTop = 200; }); await sleep(100);
    await page.hover('#msgPage [data-msg-id="m5"]'); await page.click('#msgPage [data-msg-id="m5"] .sv-react-e'); await sleep(700);
    ok(Math.abs(await at() - 200) < 60 && await page.locator('#msgPage [data-msg-id="m5"] .sv-react-chip').count() === 1, 'K: reacting to an older message leaves the reader there (' + await at() + ')');
    await page.focus('#msgPage [data-msg-id="m6"] .sv-react-e'); const was = await at();
    await page.keyboard.press('Enter'); await sleep(700);
    const on = await page.evaluate(() => { const a = document.activeElement, m = a && a.closest('[data-msg-id]'); return (m ? m.getAttribute('data-msg-id') : '') + ' ' + (a ? a.className : ''); });
    ok(/^m6 sv-react-e/.test(on) && Math.abs(await at() - was) < 60, 'K: with the keyboard, the focus stays on that emoji (' + on + ')');
    await page.click('#msgPage [data-msg-id="m6"] .sv-react-more'); await page.waitForSelector('.sv-react-pick');
    S.cards[0].note_reactions = [...S.cards[0].note_reactions, { n: ['m7'], e: THUMB, m: 'm9', by: 'Second Person', at: ago(0) }];
    await page.evaluate(row => (window.__rtChannels || []).forEach(ch => ch._cbs.forEach(c => { if (c.f && c.f.table === 'calendar_posts') c.cb({ eventType: 'UPDATE', new: row }); })),
      S.cards[0]);
    await until(async () => await page.locator('#msgPage [data-msg-id="m7"] .sv-react-chip').count() === 1, 3000); await sleep(2200);   // the inbox reads itself again meanwhile
    ok(await page.locator('#msgPage [data-msg-id="m7"] .sv-react-chip').count() === 1 && await page.locator('.sv-react-pick').count() === 1, 'K: a teammate\'s emoji arrives and the open picker stays');
    ok(!page.errors.length, 'K: no page error ' + page.errors.join(' | '));
  } finally { await S.close(); }
};
/* Leaving the page right after a few emojis: the ones waiting for their turn go out too, as requests that outlive the page.
   (Playwright does not see a request made while the page goes, so the page writes down what it sends.) */
const M = async () => {
  const { S, page } = await world();
  try {
    await page.addInitScript(() => { const was = window.fetch; window.fetch = function (u, o) {
      if (/note-reactions/.test(String(u && u.url || u)) && o && o.body) try { localStorage.setItem('t_left', JSON.stringify([...JSON.parse(localStorage.getItem('t_left') || '[]'), { id: JSON.parse(o.body).note_ids[0], k: !!o.keepalive }])); } catch (e) {}
      return was.apply(this, arguments);
    }; });
    await openNotes(S, page);
    for (const id of ['a', 'b', 'c']) await press(page, id, HEART);
    await page.reload({ waitUntil: 'domcontentloaded' });
    const left = await page.evaluate(() => JSON.parse(localStorage.getItem('t_left') || '[]'));
    ok(left.map(x => x.id).sort().join() === 'a,b,c' && left.every(x => x.k), 'M: all three went out, once each, and outlive the page ' + JSON.stringify(left));
  } finally { await S.close(); }
};
/* The dot on the Notes button, where the numbers are not (phones and Samples): a teammate's emoji puts it out. */
const L = async () => {
  const { S, page } = await world();
  try {
    await S.openCalendar(page);
    const dots = await page.evaluate(notes => {
      const by = (list, on) => ({ id: 'dot1', client: calState.client, comments: list, video_comments: list, video_tweaks: JSON.stringify(list), note_reactions: on });
      const heart = [{ n: ['a'], e: '❤️', m: 'm9', by: 'Second Person' }], plain = [notes.find(n => n.id === 'a')], change = [{ ...plain[0], is_tweak: true }];
      return [_calHasUnreadNotes, _sxrHasUnreadNotes].map(f => [f(by(plain, [])), f(by(plain, heart)), f(by(change, heart))]);
    }, NOTES());
    ok(JSON.stringify(dots) === '[[true,false,true],[true,false,true]]', 'L: the dot goes out for a plain note, not for a change request ' + JSON.stringify(dots));
  } finally { await S.close(); }
};
(async () => {
  const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
  const runs = Object.entries({ A, B, C, D, E: () => E(false), F, G, H, I, J: () => E(true), K, L, M }).filter(([k]) => !only || only.includes(k));
  for (let i = 0; i < runs.length; i += 4) await Promise.all(runs.slice(i, i + 4).map(([k, f]) => f().catch(e => { failures++; console.error('FAIL  ' + k + ' stopped: ' + (e && e.message || e)); })));
  if (failures) { console.error('note-reactions-browser: ' + failures + ' failed'); process.exit(1); }
  console.log('note-reactions-browser: all passed');
})();
