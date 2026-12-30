'use strict';
/*
 * A CLIENT LINK WITH TRIAL CARDS, in a real browser, fully offline and fictional: the review-stage fixture's mocked
 * backend, with trial-reels answered by its own rule modules (trialcheck-lib's model, one per trial card) the way the
 * function answers a client link, and card_scrap as its contract says (docs/ops/OPEN_REPAIRS.md, the client scrap entry).
 *
 *   const C = await clientTrials(browser, origin, { trials: { rs1: { letters: 'ABC' } }, view: 'month', width: 390 });
 *   C.page, C.state (the fixture's), C.card(id), C.models[id], C.calls (every trial-reels call), C.hook = body => ...
 *   C.shut() closes the page for good, as a client does; C.go(view) then opens a new one in the same browser.
 *
 * trials[id]: letters, only (Trial only), at ('smm' | 'kasper' | 'client' | 'done': where the versions stand), rules
 * ('v1'), scheduled, onTrial, winner (a letter), closed (End trial), posted (marked Posted by hand, whatever its versions
 * say), swap (the team is changing it). As on the live
 * site clients do not review trials: only the card's own version asks for their OK, and none does on a Trial only card
 * (asks: true gives a Trial only card whose version still waits on the client, as before that rule).
 * hand: { A: ['video'] } are the parts somebody on the team sent to the client by hand, which Trial only then does not skip.
 * letter: 'B' puts that version on the card (its card_letter). parts: { caption: 'smm' } gives single parts their own place.
 * C.hook(body) may answer { drop: true } (never reached the function), { lose: true } (it worked, the answer was lost),
 * { hang: true } (never answers), { wait: ms }, or { status, error } (a refusal).
 * C.serve(body) answers one call: [status, body]. C.part(id, part, letter) is a version's word for one part, as the
 * function reads it.
 */
const http = require('http');
const path = require('path');
const FX = require('../fixtures/review-stage-fixture.js');
const LIB = require('./trialcheck-lib');
const { CLIENT, SLUG, TOKEN, open, waitNew, sleep } = FX;
const T0 = new Date(Date.now() - 3600000).toISOString();
const PARTS = ['video_status', 'graphic_status', 'caption_status'];
const day = n => { const d = new Date(Date.now() + n * 86400000); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

let rules = null;
async function clientTrials(browser, origin, opt) {
  const R = rules || (rules = await LIB.rules());
  const o = Object.assign({ view: 'review', width: 1440, height: 900, trials: {} }, opt || {});
  const t = await open(browser, origin, Object.assign({ stage: 'client', flags: 'on', finished: true, linkedParts: true, mergeComments: true, nativeReceipts: true, collab: true,
    // The switches as every client has them on the live site (22 Dec 2026).
    flagValues: Object.assign({ trial_reels_pages: { all: true }, trial_versions_v2: { all: true }, review_client_polish: { all: true } }, o.flagValues || {}) }, o));
  const { ctx, state } = t;
  const card = id => state.cards.find(c => c.id === id);
  // Every card on a day around today, so Month and Week show it (never a fixed month: CLAUDE.md).
  state.cards.filter(c => !/_cal_settings$/.test(c.id)).forEach((c, i) => { c.scheduled_date = day((i % 5) - 2); });
  if (o.prep) o.prep(state, card);
  Object.values(state.nativeRows || {}).forEach(r => { r.origin = 'calendar'; });
  await ctx.route('**/rest/v1/deliverables*', route => route.fulfill({ status: 200, contentType: 'application/json', headers: LIB.CORS,
    body: JSON.stringify(Object.values(state.nativeRows || {}).filter(r => route.request().url().includes(r.id))) }));

  const C = { t, page: t.page, ctx, state, card, models: {}, calls: [], seen: {}, hook: null, errors: t.errors, hung: [], rules: R };
  const current = M => { const c = card(M.id); return Object.fromEntries(M.versions.map(v => [v.letter, R.V.currentValues(v, M.versions, { card: { thumbnail_url: c.thumbnail_url, caption: c.caption, cta: null }, cardLetter: M.sw.card_letter || 'A', mainLink: c.asset_url })])); };
  // The card's own words follow its versions, as the function's push leaves them. A part the card marks N/A stays so.
  const follow = M => {
    const c = card(M.id), sw = M.sw;
    if (M.meta.posted) PARTS.forEach(k => { if (c[k] !== 'N/A') c[k] = 'Posted'; });
    if (!M.enabled || M.meta.rules === 'v1' || sw.trial_closed_at || M.meta.posted) return;
    ['video', 'graphic', 'caption'].filter(p => c[p + '_status'] !== 'N/A').forEach(p => {
      c[p + '_status'] = sw.winner_letter ? 'Posted' : R.V.routeStatusFor(M.versions, { component: p, winner_letter: null, scheduled_at: sw.scheduled_at, card_letter: sw.card_letter || 'A', current: current(M) }) || c[p + '_status'];
    });
    c.status = c.video_status;
  };
  for (const [id, x] of Object.entries(o.trials)) {
    const c = card(id), M = LIB.trialModel(R, { postId: id, slug: SLUG, card: () => c, mainLink: () => String(c.asset_url || '') }), own = x.letter || 'A';
    const part = w => Object.assign(R.V.emptyPart(), w === 'smm' ? {} : { smm_ok_at: T0 }, ['client', 'done'].includes(w) ? { kasper_ok_at: T0 } : {}, w === 'done' ? { client_ok_at: T0 } : {});
    const at = (l, p) => part((x['at' + l]) || (l === own && x.parts && x.parts[p]) || x.at || 'client');
    M.id = id; M.enabled = true; M.meta = x; M.only = x.only === true; M.sw.card_letter = own;
    M.versions = [...(x.letters || 'ABC')].map((l, i) => M.row(l, l === own ? c.asset_url : LIB.LINK(l), Object.assign({ updated_at: T0, parts: { video: at(l, 'video'), thumbnail: at(l, 'thumbnail'), caption: at(l, 'caption') } },
      i ? { thumbnail_url: 'https://media.fixture.test/poster-l.png', caption: 'Version ' + l + ' own words, fixture.' } : {},
      x.onTrial ? { status: 'on trial' } : x.winner ? { status: l === x.winner ? 'winner' : 'lost' } : {},
      x.rules === 'v1' ? { parts: null, smm_ok_at: T0, kasper_ok_at: ['client', 'done'].includes(x.at || 'client') ? T0 : null } : {})));
    for (const [l, ps] of Object.entries(x.hand || {})) ps.forEach(p => { M.versions.find(v => v.letter === l).parts[p].client_asked = true; });
    M.versions = R.V.skipClientStep(M.versions, M.only && !x.asks ? '' : own);
    if (x.scheduled || x.onTrial) M.sw.scheduled_at = T0;
    if (x.winner) M.sw.winner_letter = x.winner;
    if (x.closed) M.sw.trial_closed_at = T0;
    C.models[id] = M;
    follow(M);
  }
  C.part = (id, p, letter) => {
    const M = C.models[id], v = M.versions.find(y => y.letter === (letter || M.sw.card_letter || 'A'));
    return R.V.partWord(v, p, M.versions, { cardLetter: M.sw.card_letter || 'A', current: current(M) });
  };
  C.version = (id, letter) => C.models[id].versions.find(v => v.letter === (letter || C.models[id].sw.card_letter || 'A'));
  // What a client link reads of one card (the function's client shape).
  const shape = id => {
    const M = C.models[id];
    if (!M || !M.enabled) return null;
    const s = M.shape(true);
    s.trial_only = M.only; s.trial_closed = !!M.sw.trial_closed_at;
    if (M.meta.rules === 'v1') { s.rules = 'v1'; delete s.scheduled; delete s.trial_closed; s.versions.forEach(v => { delete v.waits; delete v.parts; }); }
    return s;
  };
  C.shape = shape;
  const scrap = b => {
    const M = C.models[b.post_id], c = card(b.post_id);
    if (C.seen[b.request_id]) return [200, { ok: true, already: true, scrapped: true, enabled: false }];
    if (!M || !M.enabled) return [200, { ok: true, scrapped: false, enabled: false }];
    if (M.sw.winner_letter || M.sw.scheduled_at || M.versions.some(v => v.status === 'on trial') || PARTS.some(k => ['Scheduled', 'Posted'].includes(c[k]))) return [409, { ok: false, error: 'card_scheduled' }];
    if (M.meta.swap) return [409, { ok: false, error: 'swap_in_progress' }];
    M.enabled = false;
    PARTS.forEach(k => { c[k] = 'N/A'; });
    c.status = 'N/A'; if (c.title_status) c.title_status = 'N/A';
    c.updated_at = new Date().toISOString();
    if (b.request_id) C.seen[b.request_id] = true;
    return [200, { ok: true, scrapped: true, enabled: false }];
  };
  C.serve = async b => {
    if (b.action === 'list') return [200, { ok: true, cards: JSON.parse(JSON.stringify(Object.fromEntries(Object.keys(C.models).map(id => [id, shape(id)]).filter(x => x[1])))) }];
    if (b.action === 'card_scrap') return scrap(b);
    const M = C.models[b.post_id];
    if (!M) return [200, { ok: true, enabled: false }];
    // The same press again: it landed before, and the answer is the card as it is now.
    if (b.request_id && C.seen[b.request_id]) return [200, Object.assign({ ok: true, already: true, changed: [] }, shape(b.post_id))];
    let out = null;
    await M.handle({ request: () => ({ method: () => 'POST', postData: () => JSON.stringify(b) }), fulfill: async x => { out = [x.status, JSON.parse(x.body)]; } }, 'client');
    if (b.action !== 'read' && out[0] === 200) {
      follow(M);
      if (b.request_id) C.seen[b.request_id] = true;
      card(b.post_id).updated_at = new Date().toISOString();
    }
    return out[0] === 200 && M.enabled ? [200, Object.assign({}, out[1], shape(b.post_id))] : out;
  };
  // One call: what the hook makes of it, else the answer. { drop, hang, lose } or { st, body }.
  const take = async (b, headers) => {
    C.calls.push(Object.assign({ _at: Date.now() }, b));
    const early = b.action === 'list' ? await C.serve(b, headers) : null;   // read when it was asked, however late it answers
    const h = (C.hook && await C.hook(b)) || {};
    if (h.drop || h.hang) return h;
    if (h.wait) await sleep(h.wait);
    if (h.error) return { st: h.status || 409, body: { ok: false, error: h.error } };
    const [st, body] = early || await C.serve(b, headers);
    return { st, body, lose: h.lose };
  };
  // A write sent as the page closes is finished by the browser without it (`keepalive`), and past Playwright's routes. So
  // the page's calls carry the address of this small server, which answers them then; nothing can reach the real one.
  const back = http.createServer((req, res) => {
    let text = '';
    req.on('data', d => { text += d; });
    req.on('end', async () => {
      if (req.method === 'OPTIONS') return res.writeHead(204, LIB.CORS).end();
      const a = await take(JSON.parse(text || '{}'), req.headers);
      if (a.drop || a.hang || a.lose) return res.destroy();
      res.writeHead(a.st, Object.assign({ 'content-type': 'application/json' }, LIB.CORS)).end(JSON.stringify(a.body));
    });
  });
  await new Promise(r => back.listen(0, '127.0.0.1', r));
  await ctx.addInitScript(to => {
    const orig = window.fetch;
    window.fetch = function (input, init) { return orig.call(this, /\/functions\/v1\/trial-reels$/.test(String(input)) ? to : input, init); };
  }, 'http://127.0.0.1:' + back.address().port + '/functions/v1/trial-reels');
  await ctx.route('**/functions/v1/trial-reels', async route => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: LIB.CORS, body: '' });
    const a = await take(JSON.parse(r.postData() || '{}'), r.headers());
    if (a.hang) return new Promise(res => C.hung.push(() => route.abort('failed').catch(() => {}).then(res)));
    if (a.drop || a.lose) return route.abort('connectionfailed').catch(() => {});
    return route.fulfill({ status: a.st, contentType: 'application/json', headers: LIB.CORS, body: JSON.stringify(a.body) }).catch(() => {});
  });
  C.url = view => origin + '/index.html?' + new URLSearchParams(Object.assign({ c: CLIENT, v: 'calendar', t: TOKEN }, view === 'review' ? { tab: 'review' } : {}));
  C.ready = async view => {
    if (view === 'review') { await waitNew(t); await sleep(900); return; }
    await C.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && (calState.posts || []).length > 0, null, { timeout: 30000 });
    await C.page.evaluate(v => onCalViewChange(v), view); await sleep(900);
  };
  C.shut = () => C.page.close();
  C.go = async view => {
    if (C.page.isClosed()) {
      C.page = t.page = await ctx.newPage();
      C.page.on('pageerror', e => C.errors.push(String(e.message || e).slice(0, 200)));
    }
    await C.page.goto(C.url(view), { waitUntil: 'domcontentloaded' }); await C.ready(view);
  };
  // The review board lives in a shadow root.
  C.stage = (fn, arg) => C.page.evaluate(([src, a]) => { const h = document.getElementById('svReviewStage'); return (0, eval)('(' + src + ')')(h && h.shadowRoot, a); }, [fn.toString(), arg]);
  C.toast = () => C.page.evaluate(() => { const e = document.querySelector('.sv-toast'); return e ? e.textContent : ''; });
  C.box = () => C.page.evaluate(() => { const e = document.getElementById('confirmOverlay'); return e && e.classList.contains('active') ? { title: document.getElementById('confirmTitle').textContent, text: document.getElementById('confirmMsg').textContent, yes: document.getElementById('confirmYes').textContent } : null; });
  C.notes = id => ['video', 'graphic'].flatMap(p => JSON.parse(card(id)[p + '_tweaks'] || '[]')).filter(n => /scrapped this clip/.test(n.body || ''));
  C.gateNotes = () => state.gateway.map(x => { try { return JSON.parse(x); } catch (e) { return {}; } }).filter(b => !b.reconcile_only && b.operation === 'comment' && /scrapped this clip/.test(String((b.comment && b.comment.body) || b.body || '')));
  C.scraps = () => C.calls.filter(b => b.action === 'card_scrap');
  C.na = id => PARTS.every(k => card(id)[k] === 'N/A');
  C.off = id => C.page.evaluate(x => { const p = calState.posts.find(q => q.id === x); return !p || _calClientScrapped(p); }, id);
  C.until = async (fn, ms) => { for (let i = 0; i < (ms || 8000) / 50; i++) { if (await fn()) return true; await sleep(50); } return false; };
  C.shot = async name => { if (process.env.TRIAL_SHOTS) await C.page.screenshot({ path: path.join(process.env.TRIAL_SHOTS, name + '.png') }); };
  C.close = async () => { C.hung.splice(0).forEach(f => f()); await ctx.close(); back.closeAllConnections(); back.close(); };
  if (o.view) await C.go(o.view);
  return C;
}
module.exports = { clientTrials, day, sleep, CLIENT, SLUG };
