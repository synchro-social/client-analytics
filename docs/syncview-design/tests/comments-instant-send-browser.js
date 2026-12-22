'use strict';
/* comments-instant-send-browser.js -- a comment typed in SyncLinear or Samples is in the thread the moment it is
 * sent, and is never lost (owner, 21 Dec 2026). Fully mocked: nothing reaches a live backend.
 *
 *   A SyncLinear: shown at once, the box free and still focused, a second comment sent while the first saves
 *   B SyncLinear: typing survives a redraw of the page (caret included)
 *   C SyncLinear: a server that fails twice is retried by itself, one comment; a refusal says so, Retry works
 *   D SyncLinear: a page closed mid-send sends it on the next visit, once
 *   E SyncLinear: leaving the item mid-send still saves it; an edit opens with the caret at the end and is saved
 *   F Samples: shown at once, two in a row, also while the notes are still loading; a refusal says so, Retry works
 *   G SyncLinear opened by its number, and with a thread that cannot be read: a second press never posts twice, a refusal shows
 *   H Another person signs in between two tries: nothing is saved under their key, the writer's note waits for the writer
 *   I Storage full or blocked: still sent, on both surfaces
 *   J Samples: another client opened mid-send: no card is written under that client; the note goes on when reopened
 *   M Calendar: the same as J
 *   K Samples: a server that fails twice is retried; one refused with Notes closed says so; a page closed mid-send resumes
 *   N SyncLinear: a slow read that left before the save never takes the saved comment away again
 *   O Messages: two quick replies to two clients are both saved, once
 *   P Samples: a half-written note survives a reply, the caret stays put, and a second note left behind says so
 *   Q Samples and Calendar: a double press on a reply never sends the half-written note as well
 *   R Messages: left mid-send, a saved reply is never called not sent; one that did not go says so; a hung save frees the rest
 *   L SyncLinear: cancelling an edit while it saves leaves the next words alone
 *   S Samples: a note the card holds twice (the page's copy and the server's) shows once, under the writer's name; a deleted one stays gone
 *   T Everywhere: written with the internet gone: it says it waits (never "Not sent"), then sends by itself, once
 *   U Samples: a change asked for on the Review page, then another client opened: nothing is written there, the card gets it later
 *
 * The mock server takes 1.5 s, so "at once" cannot pass by luck.
 */
const { createEnv, sleep, SLUG } = require('./lost-work-lib');

const CORS = { 'access-control-allow-origin': '*' };
const T = '2026-10-01T09:00:00.000Z';
let failures = 0;
const ok = (c, m) => { if (c) console.log('  ok  ' + m); else { failures++; console.error('FAIL  ' + m); } };
const until = async (fn, ms = 12000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(40); } return false; };
const row = (id, body, more) => Object.assign({
  id, deliverable_id: 'del_vid_1', component: 'video', body, role: 'client', author: 'Client', author_name: 'Client', audience: 'client',
  is_tweak: true, round: 1, resolved: false, resolved_at: null, deleted: false, version: 1, created_at: T, updated_at: T, row_updated_at: T,
  can_edit: false, can_resolve: true, can_delete: true, native_comment_id: 'n_' + id,
}, more);

async function world(rows) {
  const S = await createEnv();
  // The card links are read with id=in.(...), which the shared mock answers with every row.
  await S.ctx.route(/rest\/v1\/deliverables\?.*id=in/, r => {
    const asked = decodeURIComponent(r.request().url());
    return r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(S.deliv.filter(d => asked.includes(d.id))) });
  });
  S.comments.push(...rows);
  const net = { write: 1500, read: 0, fail: [], sent: [], keys: [] };
  await S.ctx.route('**/functions/v1/production-comments', async r => {
    if (r.request().method() === 'OPTIONS') return r.fallback();
    if (!net.read) return r.fallback();
    // As it was when it was asked: a slow read answers without what was saved meanwhile.
    let b = {}; try { b = JSON.parse(r.request().postData() || '{}'); } catch (e) {}
    const then = S.comments.filter(c => !b.deliverable_id || c.deliverable_id === b.deliverable_id).map(c => ({ ...c, source_created_at: c.created_at, source_updated_at: c.updated_at }));
    await sleep(net.read);
    return r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ comments: then, next_cursor: null, has_more: false, canonical_thread: true }) }).catch(() => {});
  });
  await S.ctx.route('**/functions/v1/production-write', async r => {
    let b = {}; try { b = JSON.parse(r.request().postData() || '{}'); } catch (e) {}
    const c = b.comment || {};
    if (net.offline) return r.abort('internetdisconnected');
    if (b.operation !== 'comment') return r.fallback();
    net.sent.push(c.body); net.keys.push([c.body, r.request().headers()['x-syncview-key'] || '']);
    const send = (status, body) => r.fulfill({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {});
    const f = net.fail.shift();
    if (f) return send(f, { ok: false, error: f === 403 ? 'comment_forbidden' : 'write_failed' });
    if (net.write) await sleep(net.write);   // committed just before it answers
    const now = new Date().toISOString();
    let saved;
    if (c.action === 'edit') {
      saved = S.comments.find(x => x.id === c.id);
      Object.assign(saved, { body: c.body, version: saved.version + 1, updated_at: now, row_updated_at: now });
    } else {
      // Like production-write: one comment per native id, else per request id.
      const key = c.native_comment_id || b.request_id;
      saved = S.comments.find(x => x._key === key);
      if (!saved) {
        saved = row('s' + (S.comments.length + 1), c.body, { _key: key, deliverable_id: b.id, role: 'admin', author: 'Browser Staff', author_name: 'Browser Staff',
          audience: c.audience, is_tweak: false, round: null, parent_id: c.parent_id || null, can_edit: true, created_at: now, updated_at: now, row_updated_at: now, native_comment_id: key });
        S.comments.push(saved);
      }
    }
    return send(200, { ok: true, native_committed: true, mirror_pending: false, comment: { ...saved } });
  });
  const page = await S.newPage();
  return { S, net, page };
}
const openItem = async (S, page) => {
  await S.openProduction(page);
  await page.evaluate(() => _prodOpenDeliverable('del_vid_1'));
  await page.waitForSelector('[data-prod-comments-state] , .prod-comment-feed', { timeout: 8000 });
  await sleep(300);
};
const BOX = '[data-prod-comment-input]';
const look = page => page.evaluate(sel => {
  const box = document.querySelector(sel);
  return { box: box.value, locked: box.disabled, focus: document.activeElement === box, caret: box.selectionStart,
    shown: [...document.querySelectorAll('.prod-comment-feed .prod-comment-body')].map(x => x.textContent),
    failed: [...document.querySelectorAll('.prod-comment.is-outbox-failed')].length };
}, BOX);
const send = async (page, words) => { await page.click(BOX); await page.keyboard.type(words); await page.keyboard.press('Control+Enter'); };
const count = (list, words) => list.filter(x => x === words).length;
const saved = (S, words) => S.comments.filter(c => c.body === words).length;

const A = async () => {
  const { S, page } = await world([row('n1', 'Note one')]);
  try {
    await openItem(S, page);
    await send(page, 'First one'); await page.keyboard.press('Control+Enter');
    await sleep(60);
    let v = await look(page);
    ok(count(v.shown, 'First one') === 1 && v.box === '' && !v.locked && v.focus, 'A: SyncLinear: shown at once, the box is free and still focused');
    ok(!await page.evaluate(() => /Write a comment first|Saving/.test(document.querySelector('.prod-activity').innerText)), 'A: SyncLinear: a double press says nothing');
    await page.keyboard.type('Second one'); await page.keyboard.press('Control+Enter');
    await page.keyboard.type('Third, half');
    ok(await until(() => saved(S, 'First one') && saved(S, 'Second one')), 'A: SyncLinear: a second one sent meanwhile is saved too');
    await until(() => page.evaluate(() => !document.querySelector('.prod-comment.is-outbox')));
    await sleep(300);
    v = await look(page);
    ok(JSON.stringify(v.shown) === JSON.stringify(['Note one', 'First one', 'Second one']), 'A: SyncLinear: each is there once, in order ' + JSON.stringify(v.shown));
    ok(v.box === 'Third, half' && v.focus && v.caret === 11, 'A: SyncLinear: what is being typed is left alone');
    ok(!page.errors.length, 'A: no page error ' + page.errors.join(' | '));
  } finally { await S.close(); }
};
const B = async () => {
  const { S, page } = await world([row('n1', 'Note one')]);
  try {
    await openItem(S, page);
    await page.click(BOX); await page.keyboard.type('Half a sentence'); await page.keyboard.press('ArrowLeft');
    await page.evaluate(() => { document.getElementById('prodRoot').__prodKey = ''; window._prodComments.refresh('del_vid_1'); });
    await sleep(600);
    const v = await look(page);
    ok(v.focus && v.caret === 14 && v.box === 'Half a sentence', 'B: SyncLinear: a redraw keeps the caret where it was ' + JSON.stringify(v));
  } finally { await S.close(); }
};
const C = async () => {
  const { S, net, page } = await world([row('n1', 'Note one')]);
  try {
    net.write = 100;
    await openItem(S, page);
    net.fail = [500, 500];
    await send(page, 'Bumpy road');
    ok(await until(() => saved(S, 'Bumpy road')), 'C: SyncLinear: retried by itself until it is saved');
    ok(count(net.sent, 'Bumpy road') === 3 && saved(S, 'Bumpy road') === 1 && !(await look(page)).failed, 'C: SyncLinear: one comment, no alarm');
    net.fail = [403];
    await send(page, 'Refused');
    ok(await until(async () => (await look(page)).failed === 1), 'C: SyncLinear: a refusal says Not sent, with the words');
    await page.click('.prod-comment.is-outbox-failed .sv-note-outbox-retry');
    ok(await until(async () => saved(S, 'Refused') === 1 && !(await look(page)).failed), 'C: SyncLinear: Retry sends it');
    ok(!page.errors.length, 'C: no page error ' + page.errors.join(' | '));
  } finally { await S.close(); }
};
const D = async () => {
  const { S, net, page } = await world([row('n1', 'Note one')]);
  try {
    await openItem(S, page);
    await send(page, 'Closed too soon'); await sleep(150);
    await page.close();
    net.write = 100;
    const again = await S.newPage();
    await openItem(S, again);
    ok(await until(async () => count((await look(again)).shown, 'Closed too soon') === 1 && !await again.evaluate(() => document.querySelector('.prod-comment.is-outbox'))), 'D: SyncLinear: the next visit finishes it');
    ok(saved(S, 'Closed too soon') === 1, 'D: SyncLinear: once');
    ok(!again.errors.length, 'D: no page error ' + again.errors.join(' | '));
  } finally { await S.close(); }
};
const E = async () => {
  const { S, page } = await world([row('n1', 'Note one'), row('n2', 'Mine', { role: 'admin', can_edit: true })]);
  try {
    await openItem(S, page);
    await send(page, 'Then I leave');
    await page.evaluate(() => _prodOpenDeliverable('del_gra_1'));
    ok(await until(() => saved(S, 'Then I leave')), 'E: SyncLinear: leaving the item still saves it');
    await sleep(1700);
    await page.evaluate(() => _prodOpenDeliverable('del_vid_1')); await sleep(500);
    await page.evaluate(() => [...document.querySelectorAll('[data-prod-comment-id="n2"] .prod-comment-action')].find(b => b.textContent === 'Edit').click());
    await sleep(100);
    await page.keyboard.type(' now'); await page.keyboard.press('Control+Enter');
    ok(await until(() => saved(S, 'Mine now')), 'E: SyncLinear: an edit starts at the end of the words and is saved');
    ok(await until(async () => { const v = await look(page); return count(v.shown, 'Mine now') === 1 && v.box === '' && !v.locked; }), 'E: SyncLinear: and shows');
    ok(!page.errors.length, 'E: no page error ' + page.errors.join(' | '));
  } finally { await S.close(); }
};
const openSamples = async (S, page, notes) => {
  S.deliv.push(Object.assign({}, S.deliv[0], { id: 'del_smp_1', origin: 'samples', card_id: 'sr_t1' }));
  await S.openCalendar(page);
  await page.goto(S.origin + '/index.html?sxr=1#sample-reviews', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof navTo === 'function' && typeof sxrState !== 'undefined');
  await page.evaluate(() => { _syncviewStaffIdentityVerified = true; navTo('sample-reviews'); });
  await page.waitForSelector('#sxrView');
  const card = { id: 'sr_t1', client: SLUG, name: 'Sample one', status: 'In Progress', video_status: 'In Progress', graphic_status: 'In Progress',
    asset_url: 'https://example.invalid/v.mp4', thumbnail_url: '', video_deliverable_id: 'del_smp_1', graphic_deliverable_id: '', video_tweaks: JSON.stringify(notes), updated_at: '2026-10-01T09:00:00.000Z' };
  // The backend holds the card too: the page may read it again at any moment.
  await S.ctx.route('**/rest/v1/sample_reviews**', r => r.request().method() === 'GET'
    ? r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify([card]) }).catch(() => {}) : r.fallback());
  await page.evaluate(([slug, card, notes]) => {
    _sxrAbortActiveLoad();
    const client = WL_CLIENT_NAMES.find(n => sxrClientSlug(n) === slug) || slug;
    Object.assign(sxrState, { loading: false, error: '', client, view: 'organizer', posts: [Object.assign({}, card, { comments: notes, video_comments: notes, graphic_comments: [] })] });
    _sxrRenderShell(); _sxrRenderBody();
  }, [SLUG, card, notes]);
};
const F = async () => {
  const { S, net, page } = await world([row('n1', 'Sample note', { deliverable_id: 'del_smp_1' })]);
  try {
    await openSamples(S, page, []);
    net.read = 1500;
    await page.evaluate(() => openSxrComments('sr_t1'));
    await sleep(150);
    ok(await page.evaluate(() => { const g = _prodCanonicalCommentGate(sxrState.posts[0], 'video'); return g.linked && !g.ready; }), 'F: Samples: (the card is linked and its thread is still being read)');
    ok(!await page.evaluate(() => /Loading/.test(document.getElementById('sxrCommentsModal').innerText)), 'F: Samples: no "Loading" words while the notes load');
    const shown = () => page.evaluate(() => [...document.querySelectorAll('#sxrCommentsFeed .cal-cm-row-body')].map(x => x.textContent));
    const box = '#sxrCommentComposer';
    await page.click(box); await page.keyboard.type('Sent while loading'); await page.keyboard.press('Enter');
    await sleep(60);
    ok(count(await shown(), 'Sent while loading') === 1 && await page.evaluate(s => document.querySelector(s).value === '' && document.activeElement === document.querySelector(s), box), 'F: Samples: shown at once, also while the notes load; the box is free');
    await page.keyboard.type('And another'); await page.keyboard.press('Enter');
    await page.keyboard.type('Typing on');
    ok(await until(() => saved(S, 'Sent while loading') === 1 && saved(S, 'And another') === 1), 'F: Samples: both are saved, once');
    await until(() => page.evaluate(() => !document.querySelector('#sxrCommentsFeed .is-outbox')));
    await sleep(300);
    const v = await shown();
    ok(count(v, 'Sent while loading') === 1 && count(v, 'And another') === 1, 'F: Samples: each shows once ' + JSON.stringify(v));
    ok(await page.evaluate(s => document.querySelector(s).value, box) === 'Typing on', 'F: Samples: what is being typed is left alone');
    net.read = 0; net.write = 50; net.fail = [403];
    await page.fill(box, 'Refused one'); await page.press(box, 'Enter');
    ok(await until(() => page.evaluate(() => !!document.querySelector('#sxrCommentsFeed .is-outbox-failed'))), 'F: Samples: a refusal says Not sent');
    await page.click('#sxrCommentsFeed .is-outbox-failed .sv-note-outbox-retry');
    ok(await until(async () => saved(S, 'Refused one') === 1 && !await page.evaluate(() => document.querySelector('#sxrCommentsFeed .is-outbox'))), 'F: Samples: Retry sends it');
    ok(!page.errors.length, 'F: no page error ' + page.errors.join(' | '));
  } finally { await S.close(); }
};
const SB = '#sxrCommentComposer';
const G = async () => {
  const { S, net, page } = await world([row('n1', 'Note one')]);
  try {
    await S.openProduction(page);
    await page.evaluate(() => _prodOpenDeliverable('VID-T1')); await page.waitForSelector(BOX); await sleep(500);
    await send(page, 'First'); await page.keyboard.type('Second'); await page.keyboard.press('Control+Enter'); await sleep(80);
    const v = await look(page);
    ok(count(v.shown, 'Second') === 1 && v.box === '', 'G: opened by its number: the second one shows at once ' + JSON.stringify(v));
    await page.keyboard.press('Control+Enter');
    await until(() => saved(S, 'Second')); await sleep(1800);
    ok(saved(S, 'First') === 1 && saved(S, 'Second') === 1 && count(net.sent, 'Second') === 1, 'G: opened by its number: each is saved once');
    net.write = 50; net.fail = [403];
    await send(page, 'Refuse me');
    ok(await until(async () => (await look(page)).failed === 1, 4000), 'G: opened by its number: a refusal shows');
  } finally { await S.close(); }
  const W = await world([row('n1', 'Note one')]);
  try {
    await W.S.ctx.route('**/functions/v1/production-comments', r => r.request().method() === 'POST' ? r.fulfill({ status: 500, headers: CORS, body: '{}' }) : r.fallback());
    await W.S.openProduction(W.page);
    await W.page.evaluate(() => _prodOpenDeliverable('del_vid_1')); await W.page.waitForSelector(BOX); await sleep(1000);
    await send(W.page, 'Thread down'); await sleep(200);
    ok(await W.page.evaluate(s => document.querySelector(s).value === '' && !!document.querySelector('.prod-comment.is-outbox'), BOX), 'G: a thread that cannot be read: the comment shows, the box is empty');
    await W.page.keyboard.press('Control+Enter');
    await until(() => saved(W.S, 'Thread down')); await sleep(1800);
    ok(saved(W.S, 'Thread down') === 1, 'G: a thread that cannot be read: saved once');
  } finally { await W.S.close(); }
};
const H = async () => {
  const { S, net, page } = await world([row('n1', 'Note one')]);
  try {
    net.write = 50; net.fail = [500];
    const B = { id: 'm9', name: 'Person B', role: 'admin', team: null };
    await S.ctx.route('**/functions/v1/key-verify', r => r.request().headers()['x-syncview-key'] === 'person-b-key'
      ? r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ ok: true, role: 'admin', member: B }) }) : r.fallback());
    await openItem(S, page);
    await send(page, 'Written by A'); await until(() => net.sent.length === 1);
    const swap = who => page.evaluate(w => {
      const k = Object.keys(localStorage).find(x => /staff.*identity/i.test(x) && /member/.test(localStorage.getItem(x)));
      const id = JSON.parse(localStorage.getItem(k));
      if (w === 'b') { window.__a = JSON.stringify(id); id.member = { id: 'm9', name: 'Person B', role: 'admin', team: null }; id.key = 'person-b-key'; }
      const v = w === 'b' ? JSON.stringify(id) : window.__a;
      localStorage.setItem(k, v);
      _syncviewStaffIdentityStorageChanged(Object.assign(new Event('x'), { key: k, newValue: v }));
      _syncviewStaffIdentityVerified = true;
    }, who);
    await swap('b'); await sleep(3500);
    ok(net.sent.length === 1 && saved(S, 'Written by A') === 0, 'H: nothing is sent once another person is signed in');
    ok(!await page.evaluate(() => /Written by A/.test(document.body.innerText)), 'H: and they do not see it');
    await swap('a'); await sleep(100);
    await page.evaluate(() => { _prodOpenDeliverable('del_gra_1'); _prodOpenDeliverable('del_vid_1'); });
    ok(await until(() => saved(S, 'Written by A') === 1), 'H: it goes on when the writer is back');
  } finally { await S.close(); }
};
const fullStorage = page => page.evaluate(() => {
  const o = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) { if (/outbox|draft/i.test(k)) throw new DOMException('full', 'QuotaExceededError'); return o.call(this, k, v); };
});
const I = async () => {
  const one = async () => {
    const { S, net, page } = await world([row('n1', 'Note one')]);
    try {
      net.write = 300; await openItem(S, page); await fullStorage(page);
      await send(page, 'Storage is full'); await sleep(60);
      ok(count((await look(page)).shown, 'Storage is full') === 1, 'I: SyncLinear: storage full: still shown');
      ok(await until(() => saved(S, 'Storage is full') === 1, 5000), 'I: SyncLinear: and saved');
      ok(await until(() => page.evaluate(() => !document.querySelector('.prod-comment.is-outbox')), 4000), 'I: SyncLinear: and settled');
    } finally { await S.close(); }
  };
  const two = async () => {
    const { S, net, page } = await world([row('n1', 'Sample note', { deliverable_id: 'del_smp_1' })]);
    try {
      net.write = 300; await openSamples(S, page, []); await page.evaluate(() => openSxrComments('sr_t1')); await sleep(800); await fullStorage(page);
      await page.fill(SB, 'Sample full'); await page.press(SB, 'Enter');
      ok(await until(() => saved(S, 'Sample full') === 1, 5000), 'I: Samples: storage full: still saved');
    } finally { await S.close(); }
  };
  await Promise.all([one(), two()]);
};
const J = async () => {
  const { S, net, page } = await world([row('n1', 'Sample note', { deliverable_id: 'del_smp_1' })]);
  try {
    await openSamples(S, page, []); await page.evaluate(() => openSxrComments('sr_t1')); await sleep(1000);
    const cards = []; S.ctx.on('request', r => { if (r.method() === 'POST' && /sample-review-upsert/.test(r.url())) cards.push(r.postData()); });
    await page.fill(SB, 'Then switch'); await page.press(SB, 'Enter'); await sleep(300);
    await page.evaluate(() => { closeSxrComments(); window.__mine = [sxrState.client, sxrState.posts]; sxrState.client = 'otherclient'; sxrState.posts = [{ id: 'sr_o', client: 'otherclient', name: 'Theirs', comments: [] }]; });
    ok(await until(() => saved(S, 'Then switch') === 1), 'J: Samples: the note itself is saved'); await sleep(2500);
    ok(!cards.length && await page.evaluate(() => sxrState.posts.length === 1 && !Object.keys(_sxrPendingEdits).length), 'J: Samples: nothing is written under the other client ' + cards.join('|').slice(0, 200));
    await page.evaluate(() => { [sxrState.client, sxrState.posts] = window.__mine; openSxrComments('sr_t1'); });
    ok(await until(() => page.evaluate(() => !/Then switch/.test(localStorage.getItem('sv-note-outbox-v1') || '') && /Then switch/.test(sxrState.posts[0].video_tweaks || ''))), 'J: Samples: back on the client, the card gets its copy');
    ok(saved(S, 'Then switch') === 1 && await page.evaluate(() => (document.getElementById('sxrCommentsFeed').innerText.match(/Then switch/g) || []).length === 1), 'J: Samples: once');
    ok(!page.errors.length, 'J: no page error ' + page.errors.join(' | '));
  } finally { await S.close(); }
};
const M = async () => {
  const { S, page } = await world([row('n1', 'Card note')]);
  try {
    await S.openCalendar(page); await page.evaluate(() => openCalComments('p_t1')); await sleep(1200);
    await page.fill('#calCommentComposer', 'Then switch'); await page.evaluate(() => document.querySelector('#calCommentsModal .cal-cm-send-menu button').click()); await sleep(300);
    const cardsOfThisClient = S.cards.splice(0);   // the mock answers every client with the same cards
    await page.evaluate(() => { closeCalComments(); window.__mine = [calState.client, calState.posts]; calState.client = 'otherclient'; calState.posts = []; });
    ok(await until(() => saved(S, 'Then switch') === 1), 'M: Calendar: the note itself is saved'); await sleep(2500);
    ok(!S.upserts.length && await page.evaluate(() => !calState.posts.length), 'M: Calendar: nothing is written under the other client');
    S.cards.push(...cardsOfThisClient);
    await page.evaluate(() => { [calState.client, calState.posts] = window.__mine; openCalComments('p_t1'); });
    ok(await until(() => page.evaluate(() => !/Then switch/.test(localStorage.getItem('sv-note-outbox-v1') || ''))) && await until(() => S.upserts.some(u => /Then switch/.test(JSON.stringify(u)))), 'M: Calendar: back on the client, the card gets its copy');
    ok(saved(S, 'Then switch') === 1 && await page.evaluate(() => (document.getElementById('calCommentsFeed').innerText.match(/Then switch/g) || []).length === 1), 'M: Calendar: once');
    ok(!page.errors.length, 'M: no page error ' + page.errors.join(' | '));
  } finally { await S.close(); }
};
const K = async () => {
  const { S, net, page } = await world([row('n1', 'Sample note', { deliverable_id: 'del_smp_1' })]);
  try {
    net.write = 50; await openSamples(S, page, []); await page.evaluate(() => openSxrComments('sr_t1')); await sleep(800);
    net.fail = [500, 500, 500];
    await page.fill(SB, 'Bumpy sample'); await page.press(SB, 'Enter');
    ok(await until(() => saved(S, 'Bumpy sample') === 1), 'K: Samples: retried by itself until it is saved');
    await sleep(500); net.fail = [403];
    await page.fill(SB, 'Refused, closed'); await page.press(SB, 'Enter'); await page.evaluate(() => closeSxrComments());
    ok(await until(() => page.evaluate(() => /not sent/i.test((document.querySelector('.sv-toast') || {}).textContent || ''))), 'K: Samples: refused with Notes closed: it says so');
    await page.click('.sv-toast .sv-toast-action');
    ok(await until(() => saved(S, 'Refused, closed') === 1), 'K: Samples: and Retry there sends it');
    net.write = 1500; await sleep(300);
    await page.evaluate(() => openSxrComments('sr_t1')); await sleep(500);
    await page.fill(SB, 'Closed page'); await page.press(SB, 'Enter'); await sleep(60); await page.close(); net.write = 50;
    const again = await S.newPage(); await openSamples(S, again, []); await again.evaluate(() => openSxrComments('sr_t1'));
    ok(await until(async () => saved(S, 'Closed page') === 1 && !await again.evaluate(() => document.querySelector('#sxrCommentsFeed .is-outbox'))), 'K: Samples: the next visit finishes it, once');
  } finally { await S.close(); }
};
const L = async () => {
  const { S, page } = await world([row('n1', 'Note one'), row('n2', 'Mine', { role: 'admin', can_edit: true }), row('n3', 'Other', { role: 'admin', can_edit: true })]);
  try {
    await openItem(S, page);
    const edit = id => page.evaluate(id => [...document.querySelectorAll('[data-prod-comment-id="' + id + '"] .prod-comment-action')].find(b => b.textContent === 'Edit').click(), id);
    await edit('n2'); await sleep(100); await page.keyboard.type(' now'); await page.keyboard.press('Control+Enter'); await sleep(200);
    await page.evaluate(() => _prodCommentCancel('del_vid_1')); await sleep(50);
    await edit('n3'); await sleep(100); await page.keyboard.type(' long rewrite');
    await until(() => saved(S, 'Mine now')); await sleep(2200);
    ok((await look(page)).box === 'Other long rewrite', 'L: SyncLinear: the next edit keeps its words ' + JSON.stringify(await look(page)));
  } finally { await S.close(); }
};
const N = async () => {
  const { S, net, page } = await world([row('n1', 'Note one')]);
  try {
    await openItem(S, page); net.write = 600; net.read = 900;
    await send(page, 'First'); await page.keyboard.type('Second'); await page.keyboard.press('Control+Enter');
    await until(() => saved(S, 'Second')); let gone = 0;
    for (let i = 0; i < 30; i++) { const v = (await look(page)).shown; if (count(v, 'First') !== 1 || count(v, 'Second') !== 1) gone++; await sleep(100); }
    ok(!gone, 'N: two in a row with slow reads: both stay, once each (' + gone + ')');
    await page.evaluate(() => { _prodComments.clear('del_vid_1'); _prodRender(); }); await sleep(100);
    net.write = 100; await send(page, 'While loading'); await until(() => saved(S, 'While loading')); gone = 0;
    for (let i = 0; i < 25; i++) { if (await page.evaluate(() => [...document.querySelectorAll('.prod-comment-body')].filter(x => x.textContent === 'While loading').length !== 1)) gone++; await sleep(100); }
    ok(!gone, 'N: one sent while the thread loads: stays, once (' + gone + ')');
    ok(!page.errors.length, 'N: no page error ' + page.errors.join(' | '));
  } finally { await S.close(); }
};
const TWO = 'secondclient';
const inbox = async () => {
  const two = TWO;
  const mine = { role: 'smm', audience: 'internal', is_tweak: false, round: null };
  const { S, page, net } = await world([row('n1', 'Root one', { ...mine, native_comment_id: 'n1' }), row('n2', 'Root two', { ...mine, native_comment_id: 'n2', deliverable_id: 'del_vid_2' })]);
  S.cards.push({ ...JSON.parse(JSON.stringify(S.cards[0])), id: 'p_t2', client: two, name: 'Second card', video_deliverable_id: 'del_vid_2', graphic_deliverable_id: '' });
  S.deliv.push({ ...S.deliv[0], id: 'del_vid_2', identifier: 'VID-T2', client_slug: two, card_id: 'p_t2' });
  const J = (r, b) => r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(b) }).catch(() => {});
  const pass = r => r.request().method() === 'OPTIONS';
  await S.ctx.route('**/rest/v1/clients*', r => r.request().method() === 'GET' ? J(r, [SLUG, two].map(s => ({ slug: s, display_name: s, active: true, kind: 'test', linear_project_ids: [{ id: 'proj1' }] }))) : r.fallback());
  await S.ctx.route(/rest\/v1\/syncview_runtime_flags/, r => {
    if (pass(r)) return r.fallback();
    const keys = (new URL(r.request().url()).searchParams.get('key') || '').replace(/^in\.\(|\)$/g, '').replace(/^eq\./, '').split(',');
    return J(r, keys.filter(k => !/client_comment_gateway_enabled|calendar_card_write_clients/.test(k)).map(k => ({ key: k, value: k === 'prod_authority' ? { ...S.authority } : /_clients$/.test(k) ? { clients: [SLUG, two] } : { enabled: false } })));
  });
  await S.ctx.route(/rest\/v1\/calendar_posts/, r => { if (pass(r)) return r.fallback(); const u = decodeURIComponent(r.request().url()); return J(r, S.cards.filter(c => u.includes(c.client) || !/client/.test(u)).map(c => ({ ...c }))); });
  const conversations = () => ['p_t1', 'p_t2'].map((p, i) => {
    const messages = S.comments.filter(c => c.deliverable_id === (i ? 'del_vid_2' : 'del_vid_1')).map(c => ({ id: c.native_comment_id, parent_id: c.parent_id || null, root_id: c.parent_id || c.native_comment_id, author: 'Someone', author_member_id: 'm7', role: 'smm', audience: 'internal', is_tweak: false, component: 'video', body: c.body, created_at: c.created_at }));
    const last = messages[messages.length - 1];
    return { post_id: p, client_slug: i ? two : SLUG, client_name: i ? two : SLUG, title: p, thumbnail_url: '', asset_url: '', status: 'In Progress', messages, last_at: last.created_at, last_author: last.author, last_author_member_id: 'm7', last_role: 'smm', last_body: last.body, unread: 0 };
  });
  await S.ctx.route('**/functions/v1/production-comments{,?*}', r => {
    let b = {}; try { b = JSON.parse(r.request().postData() || '{}'); } catch (e) {}
    const action = b.action || new URL(r.request().url()).searchParams.get('action') || '';
    if (pass(r) || !/^inbox/.test(action)) return r.fallback();
    return J(r, action === 'inbox' ? { ok: true, scope: 'all', conversations: conversations() } : { ok: true, post_id: b.post_id, last_read_at: '2026-12-20T00:00:00.000Z' });
  });
  await S.openCalendar(page); await page.evaluate(() => navTo('messages'));
  await page.waitForFunction(() => _msgState.loaded && _msgState.conversations.length > 1, null, { timeout: 15000 });
  const reply = async (p, words) => { await page.evaluate(p => _msgOpen(p), p); await page.waitForSelector('#msgReplyBox'); await page.fill('#msgReplyBox', words); await page.click('#msgPage .cal-cm-send'); };
  const state = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('sv-note-outbox-v1') || '{}')).map(e => e.body + ':' + e.state));
  return { S, page, net, reply, state };
};
const O = async () => {
  const { S, page, net, reply, state } = await inbox();
  try {
    await reply('p_t1', 'Reply A'); await sleep(1500); await reply('p_t2', 'Reply B');
    ok(await until(async () => { const s = await state(); return saved(S, 'Reply A') === 1 && saved(S, 'Reply B') === 1 && !s.some(x => /sending|failed/.test(x)); }), 'O: Messages: both are saved ' + JSON.stringify(await state()));
    ok(net.sent.length === 2, 'O: Messages: each went once ' + net.sent.join(', '));
    const on = id => { const u = S.upserts.filter(x => x.post.id === id); return JSON.stringify(u); };
    ok(await until(() => /Reply A/.test(on('p_t1')) && /Reply B/.test(on('p_t2')), 4000) && !/Reply B/.test(on('p_t1')) && !/Reply A/.test(on('p_t2')), 'O: Messages: each card got its own reply');
    ok(!page.errors.length, 'O: no page error ' + page.errors.join(' | '));
  } finally { await S.close(); }
};
const P = async () => {
  const { S, net, page } = await world([row('n1', 'Sample note', { deliverable_id: 'del_smp_1' })]);
  try {
    await openSamples(S, page, []); await page.evaluate(() => openSxrComments('sr_t1')); await sleep(1000); net.write = 700;
    await page.click(SB); await page.keyboard.type('Half a note');
    await page.evaluate(() => [...document.querySelectorAll('#sxrCommentsFeed .cal-cm-action')].find(b => /Reply/.test(b.textContent)).click());
    await page.keyboard.type('A reply'); await page.keyboard.press('Enter'); await sleep(60);
    ok(await page.evaluate(s => document.querySelector(s).value, SB) === 'Half a note', 'P: Samples: the half-written note is back after a reply');
    await page.evaluate(s => document.querySelector(s).setSelectionRange(4, 4), SB);
    await until(() => saved(S, 'A reply') === 1); await sleep(600);
    ok(await page.evaluate(s => document.querySelector(s).selectionStart, SB) === 4, 'P: Samples: the caret stays where it was');
    net.write = 1500; await page.fill(SB, 'One'); await page.press(SB, 'Enter'); await page.fill(SB, 'Two'); await page.press(SB, 'Enter'); await sleep(200);
    await page.evaluate(() => { closeSxrComments(); window.__mine = [sxrState.client, sxrState.posts]; sxrState.client = 'otherclient'; sxrState.posts = []; });
    ok(await until(() => page.evaluate(() => /Not sent yet.*Two/.test((document.querySelector('.sv-toast') || {}).textContent || ''))), 'P: Samples: a second note left behind says so');
    await page.evaluate(() => { [sxrState.client, sxrState.posts] = window.__mine; openSxrComments('sr_t1'); });
    ok(await until(() => saved(S, 'One') === 1 && saved(S, 'Two') === 1), 'P: Samples: and goes when its notes are open again, once');
    ok(!page.errors.length, 'P: no page error ' + page.errors.join(' | '));
  } finally { await S.close(); }
};
const toasts = page => page.evaluate(() => { window.__toasts = []; new MutationObserver(all => all.forEach(m => m.addedNodes.forEach(n => { if (n.classList && n.classList.contains('sv-toast')) window.__toasts.push(n.textContent); }))).observe(document.body, { childList: true, subtree: true }); });
const Q = async () => {
  const twice = async (page, box) => { await page.keyboard.type('A reply'); await page.press(box, 'Enter'); await sleep(120); await page.press(box, 'Enter'); };
  { const { S, page } = await world([row('n1', 'Sample note', { deliverable_id: 'del_smp_1' })]);
    try {
      await openSamples(S, page, []); await page.evaluate(() => openSxrComments('sr_t1')); await sleep(1000);
      await page.click(SB); await page.keyboard.type('Half a note');
      await page.evaluate(() => [...document.querySelectorAll('#sxrCommentsFeed .cal-cm-action')].find(b => /Reply/.test(b.textContent)).click());
      await twice(page, SB); await sleep(2500);
      ok(saved(S, 'A reply') === 1 && saved(S, 'Half a note') === 0 && await page.evaluate(s => document.querySelector(s).value, SB) === 'Half a note', 'Q: Samples: Enter twice sends the reply once and keeps the half-written note');
      await page.press(SB, 'Enter'); ok(await until(() => saved(S, 'Half a note') === 1), 'Q: Samples: a press after that sends the note');
      ok(!page.errors.length, 'Q: no page error ' + page.errors.join(' | '));
    } finally { await S.close(); } }
  { const { S, page } = await world([row('n1', 'Card note', { role: 'smm', audience: 'internal', is_tweak: false, round: null })]);
    try {
      const box = '#calCommentComposer';
      await S.openCalendar(page); await page.evaluate(() => openCalComments('p_t1')); await page.waitForSelector(box); await sleep(1500);
      await page.click(box); await page.keyboard.type('Half a note');
      await page.evaluate(() => [...document.querySelectorAll('#calCommentsFeed button')].find(b => /Reply/.test(b.textContent)).click());
      await twice(page, box); await sleep(2500);
      ok(saved(S, 'A reply') === 1 && saved(S, 'Half a note') === 0, 'Q: Calendar: Enter twice sends the reply once, not the half-written note');
      ok(!page.errors.length, 'Q: no page error ' + page.errors.join(' | '));
    } finally { await S.close(); } }
};
const R = async () => {
  { const { S, page, reply, state } = await inbox();
    try {
      await toasts(page);
      await reply('p_t2', 'Left behind'); await sleep(800);
      await page.evaluate(s => { navTo('calendar'); onCalClientChange(s); }, SLUG);
      await until(() => saved(S, 'Left behind') === 1); await sleep(2500);
      ok(!(await state()).some(x => /failed/.test(x)) && !(await page.evaluate(() => window.__toasts)).some(t => /not sent/i.test(t)), 'R: Messages left mid-send: a saved reply is not called not sent ' + JSON.stringify(await state()));
      await page.evaluate(() => navTo('messages')); await sleep(600); await page.evaluate(() => _msgOpen('p_t2'));
      ok(await until(async () => !(await state()).length && S.upserts.some(u => u.post.id === 'p_t2' && /Left behind/.test(JSON.stringify(u)))), 'R: Messages: opened again, the card gets its own copy and nothing is left waiting ' + JSON.stringify(await state()));
      ok(saved(S, 'Left behind') === 1, 'R: Messages: saved once');
      ok(!page.errors.length, 'R: no page error ' + page.errors.join(' | '));
    } finally { await S.close(); } }
  { const { S, page, reply } = await inbox();
    try {
      let held = 0;
      await S.ctx.route('**/functions/v1/production-write', r => /Hung/.test(r.request().postData() || '') ? void (held++) : r.fallback());
      await page.evaluate(() => { const real = window.setTimeout; window.setTimeout = (f, ms, ...a) => real(f, ms === 20000 ? 3000 : ms, ...a); });
      await reply('p_t1', 'Hung'); await sleep(1500); await reply('p_t2', 'After it');
      ok(await until(() => saved(S, 'After it') === 1), 'R: Messages: a save that never answers does not hold the other conversations (' + held + ' held)');
    } finally { await S.close(); } }
};
const S2 = async () => {
  const at = n => '2026-10-0' + n + 'T09:00:00.000Z';
  const { S, net, page } = await world([
    row('n1', 'Held twice', { deliverable_id: 'del_smp_1', role: 'admin', author: 'Browser Staff', author_name: 'Browser Staff', audience: 'internal', is_tweak: false, native_comment_id: 'c_1', created_at: at(2) }),
    row('n2', 'Comment deleted.', { deliverable_id: 'del_smp_1', role: 'admin', author: 'Browser Staff', author_name: 'Browser Staff', audience: 'internal', is_tweak: false, native_comment_id: 'c_2', created_at: at(3), deleted: true })]);
  try {
    await openSamples(S, page, []);
    await page.evaluate(() => openSxrComments('sr_t1'));
    await until(() => page.evaluate(() => _prodCanonicalCommentGate(sxrState.posts[0], 'video').ready)); await sleep(300);
    // The card arrives again as it is stored after a second save: the page's copy beside the server's.
    await page.evaluate(([t2, t3]) => {
      const own = (id, body, at) => ({ id, body, role: 'smm', author: 'Synchro Social', audience: 'internal', is_tweak: false, done: false, created_at: at, updated_at: at });
      const srv = (id, body, at, more) => Object.assign(own(id, body, at), { canonical: true, author: 'Browser Staff', component: 'video' }, more);
      const list = [own('c_1', 'Held twice', t2), srv('n1', 'Held twice', t2), own('c_2', 'Gone', t3), srv('n2', 'Comment deleted.', t3, { deleted: true })];
      const old = sxrState.posts[0];
      const fresh = Object.assign({}, old, { video_tweaks: JSON.stringify(list), updated_at: '2026-10-09T09:00:00.000Z' });
      ['comments', 'video_comments', 'graphic_comments', 'tweaks'].forEach(k => delete fresh[k]);
      _sxrMigrateShape(fresh);
      sxrState.posts = _sxrMergeServerRows([fresh]);
      // And from the page's own copy, not read again since.
      _sxrMergePostComments(sxrState.posts[0], { video_comments: list, graphic_comments: [] });
      _sxrRenderCommentsModal();
    }, [at(2), at(3)]);
    const shown = () => page.evaluate(() => [...document.querySelectorAll('#sxrCommentsFeed .cal-cm-row-body')].map(x => x.textContent.trim()));
    const v = await shown();
    ok(count(v, 'Held twice') === 1 && !v.includes('Gone'), 'S: Samples: a note held twice shows once, a deleted one stays gone ' + JSON.stringify(v));
    net.write = 1500;
    await page.click('#sxrCommentComposer'); await page.keyboard.type('Who wrote this'); await page.keyboard.press('Enter'); await sleep(80);
    const who = await page.evaluate(() => { const r = [...document.querySelectorAll('#sxrCommentsFeed .cal-cm-row')].find(x => /Who wrote this/.test(x.textContent)); return r ? r.textContent : ''; });
    ok(/Browser Staff/.test(who) && !/Synchro Social/.test(who), 'S: Samples: a new note says who wrote it from the first moment ' + JSON.stringify(who.slice(0, 80)));
    ok(await until(() => saved(S, 'Who wrote this') === 1), 'S: Samples: and is saved');
    ok(!page.errors.length, 'S: no page error ' + page.errors.join(' | '));
  } finally { await S.close(); }
};
const U = async () => {
  const { S, net, page } = await world([row('n1', 'Sample note', { deliverable_id: 'del_smp_1' })]);
  try {
    await openSamples(S, page, []); await sleep(800);
    const cards = []; S.ctx.on('request', r => { if (r.method() === 'POST' && /sample-review-upsert/.test(r.url())) cards.push(r.postData()); });
    await page.evaluate(() => { sxrState.posts[0].video_status = 'For SMM Approval'; _sxrReviewState.drafts['sr_t1|video'] = 'Change then switch'; _sxrReviewRequestTweak('sr_t1', 'video'); });
    await sleep(300);
    await page.evaluate(() => { window.__mine = [sxrState.client, sxrState.posts]; sxrState.client = 'otherclient'; sxrState.posts = [{ id: 'sr_o', client: 'otherclient', name: 'Theirs', comments: [] }]; });
    ok(await until(() => saved(S, 'Change then switch') === 1), 'U: Samples: the change itself is saved'); await sleep(2500);
    ok(!cards.length && await page.evaluate(() => sxrState.posts.length === 1 && !Object.keys(_sxrPendingEdits).length), 'U: Samples: nothing is written under the other client ' + cards.join('|').slice(0, 200));
    // The card as the server still has it: without the note.
    await page.evaluate(() => { [sxrState.client, sxrState.posts] = window.__mine; const p = sxrState.posts[0]; p.video_status = 'For SMM Approval'; _sxrSetCommentsFor(p, 'video', []); _sxrRestoreParkedEdits(sxrClientSlug(sxrState.client)); });
    ok(await until(() => cards.some(c => /Change then switch/.test(c) && /Tweaks Needed/.test(c) && !/otherclient/.test(c))), 'U: Samples: back on the client, the card gets the note and Tweaks Needed ' + cards.join('|').slice(0, 200));
    ok(!page.errors.length, 'U: no page error ' + page.errors.join(' | '));
  } finally { await S.close(); }
};
const T2 = async () => {
  const check = async (where, S, net, page, words, sendIt) => {
    net.offline = true; await S.ctx.setOffline(true);
    await sendIt();
    const line = () => page.evaluate(() => [...document.querySelectorAll('.sv-note-outbox')].map(x => x.textContent.trim()).join(' | '));
    await sleep(300);
    ok(await line() === 'Waiting for your connection. It sends by itself.', 'T: ' + where + ': says it waits at once ' + JSON.stringify(await line()));
    const seen = new Set(); for (let i = 0; i < 26; i++) { await sleep(500); seen.add(await line()); }
    ok(seen.size === 1 && !await page.evaluate(() => !!document.querySelector('.sv-note-outbox.is-failed')), 'T: ' + where + ': still the same after 13 seconds, never "Not sent" ' + JSON.stringify([...seen]));
    ok(!await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; }), 'T: ' + where + ': kept in this browser, so leaving does not ask');
    await sleep(1600);
    net.offline = false; await S.ctx.setOffline(false);
    ok(await until(() => saved(S, words) === 1) && await until(async () => !await line()), 'T: ' + where + ': back online it is saved by itself, and the line goes');
    await sleep(800);
    ok(saved(S, words) === 1, 'T: ' + where + ': once');
    ok(!page.errors.length, 'T: ' + where + ': no page error ' + page.errors.join(' | '));
  };
  const on = async (make, go) => { const w = await make(); w.net.write = 50; try { await go(w); } finally { await w.S.close(); } };
  await Promise.all([
    on(() => world([row('n1', 'Note one')]), async ({ S, net, page }) => { await openItem(S, page); await check('SyncLinear', S, net, page, 'Offline one', () => send(page, 'Offline one')); }),
    on(() => world([row('n1', 'Sample note', { deliverable_id: 'del_smp_1' })]), async ({ S, net, page }) => {
      await openSamples(S, page, []); await page.evaluate(() => openSxrComments('sr_t1')); await sleep(1200);
      await check('Samples', S, net, page, 'Offline two', async () => { await page.fill(SB, 'Offline two'); await page.press(SB, 'Enter'); });
    }),
    on(() => world([row('n1', 'Card note')]), async ({ S, net, page }) => {
      await S.openCalendar(page); await page.evaluate(() => openCalComments('p_t1')); await sleep(1200);
      await check('Calendar', S, net, page, 'Offline three', async () => { await page.fill('#calCommentComposer', 'Offline three'); await page.evaluate(() => document.querySelector('#calCommentsModal .cal-cm-send-menu button').click()); });
    }),
    on(inbox, async ({ S, net, page, reply }) => check('Messages', S, net, page, 'Offline four', () => reply('p_t1', 'Offline four'))),
  ]);
};
(async () => {
  const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
  const runs = Object.entries({ A, B, C, D, E, F, G, H, I, J, K, L, M, N, O, P, Q, R, S: S2, T: T2, U }).filter(([k]) => !only || only.includes(k));
  // Side by side: each has its own server, browser and mock backend.
  for (let i = 0; i < runs.length; i += 4) await Promise.all(runs.slice(i, i + 4).map(([k, f]) => f().catch(e => { failures++; console.error('FAIL  ' + k + ' stopped: ' + (e && e.message || e)); })));
  if (failures) { console.error('comments-instant-send-browser: ' + failures + ' failed'); process.exit(1); }
  console.log('comments-instant-send-browser: all passed');
})();
