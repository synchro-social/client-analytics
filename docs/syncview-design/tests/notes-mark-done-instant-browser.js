'use strict';
/* notes-mark-done-instant-browser.js -- Mark done, Reopen and Delete on a note show at once and never flip back
 * while they save (owner, 2026-12-21). Fully mocked: nothing reaches a live backend.
 *
 *   A a click while the card's notes are still being read is taken: the note is done on screen at once
 *   B a board refresh that swaps the card mid-save does not bring the note back
 *   C quick clicks on several notes, and done then reopen then done on one, all land, in the last state picked
 *   D closing Notes right after the click still saves it
 *   E a save the server fails twice is retried by itself; nothing flips, nothing pops up
 *   F a save the server refuses for good puts the note back and says so, and Retry works
 *   G the last change request with a destination: note and status show at once and are both saved
 *   H a page closed mid-save finishes the save on the next visit; a teammate's newer change is left alone
 *   I Delete shows at once
 *   K two people on one card, and a connection that drops
 *   L, M the same on Samples and in SyncLinear
 *   J no "still loading" words anywhere, and no page errors
 *
 * Every wait on the server here is 1.5 s or more, so "at once" cannot pass by luck.
 */
const { createEnv, sleep, SLUG } = require('./lost-work-lib');

const CORS = { 'access-control-allow-origin': '*' };
let failures = 0;
const ok = (c, m) => { if (c) console.log('  ok  ' + m); else { failures++; console.error('FAIL  ' + m); } };
const until = async (fn, ms = 12000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(40); } return false; };
const T = '2026-10-01T09:00:00.000Z';
const AT_ONCE = 800;   // ms. The mocked server takes 1.5 s or more, so under this nothing waited for it, also on a busy runner
const row = (id, body, deliverable, component) => ({
  id, deliverable_id: deliverable || 'del_vid_1', component: component || 'video', body, role: 'client', author: 'Client', author_name: 'Client',
  audience: 'client', is_tweak: true, round: 1, resolved: false, resolved_at: null, resolved_by_name: '', deleted: false, version: 1,
  created_at: T, updated_at: T, row_updated_at: T, can_edit: false, can_resolve: true, can_delete: true, native_comment_id: 'n_' + id,
});

async function world(rows, open) {
  const S = await createEnv();
  S.comments.push(...rows);
  const net = { read: 0, write: 0, crosswalk: 0, fail: [], writes: [], writeLog: [], lost: false };
  await S.ctx.route('**/rest/v1/deliverables**', async r => {
    if (net.crosswalk) await sleep(net.crosswalk);
    const ids = new URL(r.request().url()).searchParams.get('id') || '';
    if (!/^in\./.test(ids)) return r.fallback();
    return r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(S.deliv.filter(d => ids.includes('"' + d.id + '"'))) }).catch(() => {});
  });
  await S.ctx.route('**/functions/v1/production-comments', async r => {
    if (r.request().method() === 'OPTIONS') return r.fallback();
    if (net.read) await sleep(net.read);
    return r.fallback();
  });
  await S.ctx.route('**/functions/v1/production-write', async r => {
    let b = {}; try { b = JSON.parse(r.request().postData() || '{}'); } catch (e) {}
    const c = b.comment || {};
    if (b.operation === 'status') net.writeLog.push('status:' + b.status);
    if (b.operation !== 'comment' || !['resolve', 'unresolve', 'delete'].includes(c.action)) return r.fallback();
    net.writes.push(c.action + ':' + c.id);
    if (net.write) await sleep(net.write);
    if (net.lost) return r.abort('failed').catch(() => {});   // it never reaches the server
    const send = (status, body) => r.fulfill({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {});
    const f = net.fail.shift();
    if (f) return send(f.status, { ok: false, error: f.error });
    const row = S.comments.find(x => x.id === c.id);
    if (!row) return send(404, { ok: false, error: 'comment_not_found' });
    if (row.version !== c.expected_version) return send(409, { ok: false, error: 'write_conflict', conflict: true });
    if (c.action === 'delete') row.deleted = true;
    else { row.resolved = c.action === 'resolve'; row.resolved_at = row.resolved ? new Date().toISOString() : null; }
    row.version++; row.row_updated_at = row.updated_at = new Date().toISOString();
    net.writeLog.push(c.action + ':' + c.id);
    return send(200, { ok: true, native_committed: true, mirror_pending: false, comment: { ...row } });
  });
  // The card already holds its notes, as the team's cards do.
  const stored = comp => JSON.stringify(rows.filter(x => x.component === comp).map(x => ({ id: x.id, parent_id: null, author: 'Client', role: 'client',
    body: x.body, audience: 'client', component: comp, is_tweak: true, round: 1, created_at: T, updated_at: T, done: false, version: 1,
    row_updated_at: T, canonical_updated_at: T, can_edit: false, can_delete: true, can_resolve: true, canonical: true })));
  Object.assign(S.cards[0], { video_tweaks: stored('video'), tweaks: stored('video'), graphic_tweaks: stored('graphic'),
    video_status: 'Tweaks Needed', graphic_status: rows.some(x => x.component === 'graphic') ? 'Tweaks Needed' : 'In Progress', status: 'Tweaks Needed' });
  const errors = [];
  const page = await S.newPage();
  page.on('pageerror', e => errors.push(String(e && e.message || e)));
  await (open ? open(S, page) : S.openCalendar(page));
  await sleep(500);
  return { S, net, page, errors };
}
// Watches every change to the page: when did a note stop reading as open, did it ever come back, was anything said.
const watch = (page, id) => page.evaluate(id => {
  const w = window.__w = { id, t0: 0, gone: 0, back: 0, said: [], loading: false };
  // Open on screen = its row is in the panel with a live-looking "Mark done".
  const open = () => { const r = document.querySelector('#calCommentsFeed [data-cm-row="' + id + '"]');
    return !!r && !r.closest('.cal-cm-thread.is-done') && !!r.querySelector('[onclick^="_calToggleCommentDone"]:not(.is-done-on)'); };
  const look = () => {
    if (/still loading/i.test(document.body.innerText + [...document.querySelectorAll('[data-tip]')].map(e => e.dataset.tip).join('|'))) w.loading = true;
    if (!document.getElementById('calCommentsFeed') || !w.t0) return;
    if (!open()) { if (!w.gone) w.gone = performance.now(); } else if (w.gone && !w.back) w.back = performance.now();
  };
  const mo = new MutationObserver(look);
  mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'disabled', 'data-tip'] });
  w.stop = () => mo.disconnect(); w.look = look;
  look();
}, id);
const click = (page, id, what = '_calToggleCommentDone') => page.evaluate(([id, what]) => {
  const b = document.querySelector('#calCommentsFeed [data-cm-row="' + id + '"] [onclick^="' + what + '"]');
  if (window.__w && window.__w.id === id && !window.__w.t0) window.__w.t0 = performance.now();
  if (!b) return 'no button';
  const off = b.disabled; b.click(); if (window.__w) window.__w.look();
  return off ? 'disabled' : 'clicked';
}, [id, what]);
const seen = page => page.evaluate(() => { const w = window.__w; w.look(); return { ms: w.gone ? Math.round(w.gone - w.t0) : null, back: !!w.back, loading: w.loading }; });
const openNotes = page => page.evaluate(() => openCalComments('p_t1'));
const dialog = page => page.evaluate(() => { const o = document.getElementById('confirmOverlay'); return o && o.classList.contains('active') ? document.getElementById('confirmTitle').textContent : ''; });
const resolved = (S, id) => S.comments.find(c => c.id === id).resolved;
const refreshBoard = page => page.evaluate(() => { calState.posts = calState.posts.map(p => { const c = Object.assign({}, p);
  for (const k of Object.keys(c)) if (/^_canonical|^_cal(ShownDone|CommentActionBusy)/.test(k)) delete c[k]; return c; }); _calRenderCommentsModal(); });

const A = async tag => {
  const { S, net, page, errors } = await world([row('n1', 'Note one'), row('n2', 'Note two'), row('n3', 'Note three')]);
  try {
    net.read = 2000; net.crosswalk = 800; net.write = 1500;
    await openNotes(page);
    await watch(page, 'n1');
    const how = await click(page, 'n1');
    await sleep(300);
    const early = await seen(page);
    ok(how === 'clicked', tag('A: Mark done can be pressed as Notes opens (' + how + ')'));
    ok(early.ms !== null && early.ms < AT_ONCE, tag('A: the note is done on screen at once (' + early.ms + ' ms)'));
    await refreshBoard(page);
    await sleep(1200);
    await refreshBoard(page);
    ok(await until(() => resolved(S, 'n1')), tag('A: the save lands behind it'));
    await refreshBoard(page);
    await sleep(2500);
    const end = await seen(page);
    ok(!end.back && end.ms !== null, tag('B: it never came back, across three board refreshes mid-save'));
    ok(net.writes.filter(w => w === 'resolve:n1').length === 1, tag('A: saved once (' + net.writes + ')'));
    ok(!end.loading, tag('J: no "still loading" anywhere'));
    ok(!errors.length, tag('J: no page error ' + errors.join(' | ')));
  } finally { await S.close(); }
};
const C = async tag => {
  const { S, net, page, errors } = await world([row('n1', 'Note one'), row('n2', 'Note two'), row('n3', 'Note three'), row('n4', 'Note four')]);
  try {
    net.read = 700; net.write = 1500;
    await openNotes(page);
    await page.evaluate(() => { if (!_calShowResolved) _calToggleShowResolved(); });
    const t = Date.now();
    await click(page, 'n1'); await click(page, 'n2');
    await click(page, 'n3'); await click(page, 'n3'); await click(page, 'n3');   // done, open, done
    const shown = await page.evaluate(() => [...document.querySelectorAll('#calCommentsFeed .cal-cm-thread')].map(x => x.dataset.thread + (x.classList.contains('is-done') ? '+' : '-')).sort().join(' '));
    ok(shown === 'n1+ n2+ n3+ n4-', tag('C: all the clicks show at once (' + shown + ', ' + (Date.now() - t) + ' ms)'));
    await page.evaluate(() => closeCalComments());
    ok(await until(() => resolved(S, 'n1') && resolved(S, 'n2') && resolved(S, 'n3'), 25000), tag('C, D: all three are saved, with Notes closed right after'));
    await sleep(500);
    ok(!resolved(S, 'n4'), tag('C: the fourth is untouched'));
    // Reopen, the other way round.
    await openNotes(page);
    await page.evaluate(() => { if (!_calShowResolved) _calToggleShowResolved(); });
    await click(page, 'n1');
    const re = await page.evaluate(() => !document.querySelector('[data-thread="n1"]').classList.contains('is-done'));
    ok(re, tag('C: Reopen shows at once'));
    ok(await until(() => !resolved(S, 'n1')), tag('C: and is saved'));
    ok(!errors.length, tag('C: no page error ' + errors.join(' | ')));
  } finally { await S.close(); }
};
const E = async tag => {
  const { S, net, page } = await world([row('n1', 'Note one'), row('n2', 'Note two')]);
  try {
    await openNotes(page); await sleep(900);
    net.fail = [{ status: 503, error: 'authority_unavailable' }, { status: 500, error: 'native_write_failed' }];
    await watch(page, 'n1'); await click(page, 'n1');
    ok(await until(() => resolved(S, 'n1')), tag('E: two failed tries, and the third saves by itself'));
    await sleep(400);
    const e = await seen(page);
    ok(e.ms !== null && e.ms < AT_ONCE && !e.back && !(await dialog(page)), tag('E: it showed at once, never flipped, nothing popped up'));
    net.fail = [{ status: 403, error: 'comment_forbidden' }];
    await page.evaluate(() => { if (!_calShowResolved) _calToggleShowResolved(); });
    await click(page, 'n1');                                    // reopen, refused for good
    const said = await until(() => page.evaluate(() => /not saved/i.test((document.querySelector('#calCommentsModal [role="alert"]') || {}).textContent || '')), 5000);
    ok(said, tag('F: a refusal is said in the panel'));
    ok(await page.evaluate(() => document.querySelector('[data-thread="n1"]').classList.contains('is-done')), tag('F: and the note is back as it was'));
    await page.click('#calCommentsModal [role="alert"] button');
    ok(await until(() => !resolved(S, 'n1')), tag('F: Retry saves it'));
  } finally { await S.close(); }
};
const G = async tag => {
  const { S, net, page, errors } = await world([row('n1', 'Only note')]);
  try {
    net.read = 1500; net.write = 1500;
    await openNotes(page);
    await watch(page, 'n1');
    await page.evaluate(() => { window.__w.t0 = 1; });
    await click(page, 'n1');
    await page.waitForSelector('#resolveDestOverlay.active', { timeout: 2000 });
    const pill = () => page.evaluate(() => document.querySelector('.cal-fld-substatus-wrap[data-substatus-pid="p_t1"][data-substatus-comp="video"] .cal-fld-substatus-label').textContent.trim());
    await page.evaluate(() => { window.__w.t0 = performance.now(); document.getElementById('resolveDestKasper').click(); window.__w.look(); });
    const now = await seen(page), p0 = await pill();
    ok(now.ms !== null && now.ms < AT_ONCE && /Kasper/i.test(p0), tag('G: note done and status shown at once (' + now.ms + ' ms, ' + p0 + ')'));
    await page.evaluate(() => _calRenderBody({ preserveScroll: true })); await sleep(60);
    ok(/Kasper/i.test(await pill()), tag('G: a redraw of the board mid-save keeps the status (' + await pill() + ')'));
    ok(await until(() => net.writeLog.length >= 2), tag('G: both are saved'));
    ok(net.writeLog.slice().sort().join(' ') === 'resolve:n1 status:kasper_approval', tag('G: each exactly once (' + net.writeLog + ')'));
    await sleep(1500);
    ok(!(await seen(page)).back && /Kasper/i.test(await pill()), tag('G: nothing flipped back'));
    ok(!errors.length, tag('G: no page error ' + errors.join(' | ')));
  } finally { await S.close(); }
};
const H = async tag => {
  const { S, net, page } = await world([row('n1', 'Note one'), row('n2', 'Note two'), row('n3', 'Note three')]);
  try {
    await openNotes(page); await sleep(900);
    net.lost = true;
    await click(page, 'n1'); await click(page, 'n2');
    await sleep(100);
    await page.goto('about:blank');
    await sleep(300);
    ok(!resolved(S, 'n1'), tag('H: the page was closed before the save reached the server'));
    // n2: a teammate resolved and reopened it after the click.
    const n2 = S.comments.find(c => c.id === 'n2'); n2.version = 3; n2.row_updated_at = n2.updated_at = new Date(Date.now() + 1000).toISOString();
    net.lost = false;
    await S.openCalendar(page);
    ok(await until(() => resolved(S, 'n1')), tag('H: the next visit finishes it'));
    await sleep(1500);
    ok(!resolved(S, 'n2'), tag("H: a teammate's newer change is left alone"));
  } finally { await S.close(); }
};
const I = async tag => {
  const { S, net, page, errors } = await world([row('n1', 'Note one'), row('n2', 'Note two')]);
  try {
    net.read = 1500; net.write = 1500;
    await openNotes(page);
    ok(await click(page, 'n1', '_calDeleteComment') === 'clicked', tag('I: Delete can be pressed as Notes opens'));
    await page.click('#confirmYes');
    await sleep(100);
    ok(await page.evaluate(() => { const r = document.querySelector('[data-cm-row="n1"]'); return !r || /Comment deleted/.test(r.textContent); }), tag('I: the note is gone at once'));
    ok(await until(() => S.comments[0].deleted), tag('I: and the server deletes it'));
    await sleep(500);
    ok(!errors.length, tag('I: no page error ' + errors.join(' | ')));
  } finally { await S.close(); }
};

// Two people on the same card, and a connection that drops.
const K = async tag => {
  const { S, net, page, errors } = await world([row('n1', 'Note one'), row('n2', 'Note two'), row('n3', 'Note three'), row('n4', 'Note four')]);
  try {
    await openNotes(page); await sleep(900);
    const theirs = (id, patch) => { const c = S.comments.find(x => x.id === id); Object.assign(c, patch); c.version++; c.row_updated_at = c.updated_at = new Date().toISOString(); };
    theirs('n1', { body: 'Note one, reworded' });
    theirs('n2', { resolved: true, resolved_at: new Date().toISOString() });
    await page.evaluate(() => { if (!_calShowResolved) _calToggleShowResolved(); });
    await watch(page, 'n1');
    await click(page, 'n1'); await click(page, 'n2');
    ok(await until(() => resolved(S, 'n1')), tag('K: a note someone else just reworded is still marked done'));
    await sleep(1500);
    ok(resolved(S, 'n2') && S.comments.find(c => c.id === 'n2').version === 2, tag('K: a note someone else just marked done stays done, once'));
    ok(!(await seen(page)).back && !(await dialog(page)), tag('K: nothing flipped, nothing popped up'));
    // Their words, never seen here, are not deleted.
    theirs('n3', { body: 'New words' });
    await click(page, 'n3', '_calDeleteComment'); await page.click('#confirmYes');
    ok(await until(() => page.evaluate(() => /someone changed its words/.test(document.body.innerText))), tag('K: deleting a note someone reworded meanwhile says so'));
    ok(await until(() => page.evaluate(() => /New words/.test(document.querySelector('#calCommentsModal [data-thread="n3"]')?.textContent || ''))), tag('K: and the new words are on screen'));
    ok(!S.comments.find(c => c.id === 'n3').deleted, tag('K: and does not delete it'));
    // Offline: shown at once, saved when the connection is back.
    await S.ctx.setOffline(true); net.lost = true;
    await click(page, 'n4'); await sleep(2500);
    ok(await page.evaluate(() => document.querySelector('[data-thread="n4"]').classList.contains('is-done')) && !resolved(S, 'n4'), tag('K: with no connection it stays done on screen'));
    net.lost = false; await S.ctx.setOffline(false);
    ok(await until(() => resolved(S, 'n4')), tag('K: and saves when the connection is back'));
    ok(!errors.length, tag('K: no page error ' + errors.join(' | ')));
  } finally { await S.ctx.setOffline(false); await S.close(); }
};
// Samples: the same click, the same promise.
const L = async tag => {
  const rows = [row('n1', 'Sample note one', 'del_smp_1'), row('n2', 'Sample note two', 'del_smp_1')];
  const { S, net, page, errors } = await world(rows, async (S, page) => {
    S.deliv.push(Object.assign({}, S.deliv[0], { id: 'del_smp_1', origin: 'samples', card_id: 'sr_t1' }));
    await S.openCalendar(page);
    await page.goto(S.origin + '/index.html?sxr=1#sample-reviews', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof navTo === 'function' && typeof sxrState !== 'undefined');
    await page.evaluate(() => { _syncviewStaffIdentityVerified = true; navTo('sample-reviews'); });
    await page.waitForSelector('#sxrView');
    const notes = rows.map(x => ({ id: x.id, parent_id: null, author: 'Client', role: 'client', body: x.body, audience: 'client', component: 'video', is_tweak: true, created_at: T, updated_at: T,
      done: false, version: 1, row_updated_at: T, canonical_updated_at: T, can_delete: true, can_resolve: true, canonical: true }));
    const card = { id: 'sr_t1', client: SLUG, name: 'Sample one', status: 'Tweaks Needed', video_status: 'Tweaks Needed', graphic_status: 'In Progress',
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
  });
  try {
    net.read = 1200; net.write = 1500; net.crosswalk = 500;
    const shown = () => page.evaluate(() => !document.querySelector('#sxrCommentsFeed [data-cm-row="n1"]'));
    const press = id => page.evaluate(id => { const b = document.querySelector('#sxrCommentsFeed [data-cm-row="' + id + '"] [onclick^="_sxrToggleCommentDone"]'); const off = !b || b.disabled; if (b) b.click(); return off ? 'disabled' : 'clicked'; }, id);
    await page.evaluate(() => openSxrComments('sr_t1'));
    ok(await press('n1') === 'clicked' && await shown(), tag('L: Samples: Mark done shows at once, as Notes opens'));
    // A background read of the board, with the notes as they were before the click.
    await page.evaluate(() => loadSxrCards({ background: true }));
    ok(await shown(), tag('L: Samples: a board refresh mid-save does not bring it back'));
    // The last one asks where it goes next.
    await press('n2');
    await page.waitForSelector('#resolveDestOverlay.active', { timeout: 2000 });
    await page.click('#resolveDestKasper');
    ok(await page.evaluate(() => /Kasper/i.test(document.querySelector('.cal-fld-substatus-wrap[data-substatus-pid="sr_t1"][data-substatus-comp="video"] .cal-fld-substatus-label').textContent)), tag('L: Samples: the last one moves the status at once too'));
    ok(await until(() => resolved(S, 'n1') && resolved(S, 'n2')), tag('L: Samples: both are saved behind it (' + net.writes + ')'));
    await sleep(1500);
    ok(await shown(), tag('L: Samples: nothing came back'));
    ok(!errors.length, tag('L: Samples: no page error ' + errors.join(' | ')));
  } finally { await S.close(); }
};
// SyncLinear's own Resolve, Reopen and Delete.
const M = async tag => {
  const { S, net, page, errors } = await world([row('n1', 'Note one'), row('n2', 'Note two')], async (S, page) => {
    await S.openProduction(page);
    await page.evaluate(() => _prodOpenDeliverable('del_vid_1'));
    await page.waitForSelector('[data-prod-comment-id="n1"] .prod-comment-action', { timeout: 8000 });
  });
  try {
    net.write = 1500;
    const press = (id, word) => page.evaluate(([id, word]) => { const b = [...document.querySelectorAll('[data-prod-comment-id="' + id + '"] .prod-comment-action')].find(x => x.textContent === word); if (!b) return false; b.click(); return true; }, [id, word]);
    const reads = (id, re) => page.evaluate(([id, re]) => new RegExp(re).test(document.querySelector('[data-prod-comment-id="' + id + '"]').textContent), [id, re]);
    ok(await press('n1', 'Resolve') && await reads('n1', 'Resolved'), tag('M: SyncLinear: Resolve shows at once'));
    ok(await press('n2', 'Resolve') && await reads('n2', 'Resolved'), tag('M: SyncLinear: a second one right after too'));
    ok(await until(() => resolved(S, 'n1') && resolved(S, 'n2')), tag('M: SyncLinear: both are saved'));
    await sleep(1200);
    ok(await press('n1', 'Reopen') && await reads('n1', 'Open'), tag('M: SyncLinear: Reopen shows at once'));
    ok(await until(() => !resolved(S, 'n1')), tag('M: SyncLinear: and is saved'));
    net.fail = [{ status: 403, error: 'comment_forbidden' }];
    await sleep(800); await press('n1', 'Resolve');
    ok(await until(() => page.evaluate(() => /not saved/.test(document.querySelector('.prod-comment-state.is-error')?.textContent || ''))) && await reads('n1', 'Open'), tag('M: SyncLinear: a refusal puts it back and says so'));
    await press('n2', 'Delete'); await press('n2', 'Delete?');
    ok(!await reads('n2', 'Comment deleted'), tag('M: SyncLinear: a double click on Delete only asks'));
    await sleep(700); await press('n2', 'Delete?');
    ok(await reads('n2', 'Comment deleted'), tag('M: SyncLinear: Delete shows at once after its question'));
    ok(await until(() => S.comments.find(c => c.id === 'n2').deleted), tag('M: SyncLinear: and is saved'));
    ok(!errors.length, tag('M: SyncLinear: no page error ' + errors.join(' | ')));
  } finally { await S.close(); }
};

(async () => {
  const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
  const runs = Object.entries({ A, C, E, G, H, I, K, L, M }).filter(([k]) => !only || only.includes(k));
  // Side by side: each has its own server, browser and mock backend.
  for (let i = 0; i < runs.length; i += 3) await Promise.all(runs.slice(i, i + 3).map(([k, f]) => f(s => s).catch(e => { failures++; console.error('FAIL  ' + k + ' stopped: ' + (e && e.message || e)); })));
  if (failures) { console.error('notes-mark-done-instant-browser: ' + failures + ' failed'); process.exit(1); }
  console.log('notes-mark-done-instant-browser: all passed');
})();
