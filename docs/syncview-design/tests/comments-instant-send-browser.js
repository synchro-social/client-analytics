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
  S.comments.push(...rows);
  const net = { write: 1500, read: 0, fail: [], sent: [] };
  await S.ctx.route('**/functions/v1/production-comments', async r => {
    if (r.request().method() === 'OPTIONS') return r.fallback();
    if (net.read) await sleep(net.read);
    return r.fallback();
  });
  await S.ctx.route('**/functions/v1/production-write', async r => {
    let b = {}; try { b = JSON.parse(r.request().postData() || '{}'); } catch (e) {}
    const c = b.comment || {};
    if (b.operation !== 'comment') return r.fallback();
    net.sent.push(c.body);
    const send = (status, body) => r.fulfill({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {});
    const f = net.fail.shift();
    if (f) return send(f, { ok: false, error: f === 403 ? 'comment_forbidden' : 'write_failed' });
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
    if (net.write) await sleep(net.write);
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
  await page.evaluate(([slug, notes]) => {
    _sxrAbortActiveLoad();
    const client = WL_CLIENT_NAMES.find(n => sxrClientSlug(n) === slug) || slug;
    Object.assign(sxrState, { loading: false, error: '', client, view: 'organizer', posts: [{ id: 'sr_t1', client: slug, name: 'Sample one', status: 'In Progress', video_status: 'In Progress', graphic_status: 'In Progress',
      asset_url: 'https://example.invalid/v.mp4', thumbnail_url: '', video_deliverable_id: 'del_smp_1', graphic_deliverable_id: '', comments: notes, video_comments: notes, graphic_comments: [], video_tweaks: JSON.stringify(notes), updated_at: '2026-10-01T09:00:00.000Z' }] });
    _sxrRenderShell(); _sxrRenderBody();
  }, [SLUG, notes]);
};
const F = async () => {
  const { S, net, page } = await world([row('n1', 'Sample note', { deliverable_id: 'del_smp_1' })]);
  try {
    await openSamples(S, page, []);
    net.read = 1500;
    await page.evaluate(() => openSxrComments('sr_t1'));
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
(async () => {
  const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
  const runs = Object.entries({ A, B, C, D, E, F }).filter(([k]) => !only || only.includes(k));
  // Side by side: each has its own server, browser and mock backend.
  for (let i = 0; i < runs.length; i += 4) await Promise.all(runs.slice(i, i + 4).map(([k, f]) => f().catch(e => { failures++; console.error('FAIL  ' + k + ' stopped: ' + (e && e.message || e)); })));
  if (failures) { console.error('comments-instant-send-browser: ' + failures + ' failed'); process.exit(1); }
  console.log('comments-instant-send-browser: all passed');
})();
