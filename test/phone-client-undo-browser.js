'use strict';
/*
 * THE NEW PHONE INTERFACE: A CLIENT TAKES BACK THEIR OWN APPROVAL, FOR TEN MINUTES (src/index 465, 470; 27 Dec 2026).
 *   - the message after an approval has Undo; for ten minutes the same stands beside "Approved" on the part itself, also after a refresh;
 *   - a video or thumbnail goes through its work item, a caption through its card with take_back and nothing else in it;
 *   - afterwards the part waits for them again, on that very post, and the card's mark of the approval is gone;
 *   - when the server says no, or does not answer, the approval stays as it is and the person is told;
 *   - an answer that got lost is looked up, and trying again sends the very same request;
 *   - after ten minutes, or once the post is planned, it is not offered.
 * The server's own rules: test/client-take-back.js. Real browser, offline, one fictional client.
 * PHONE_NEW_ENGINE=webkit runs it in WebKit. Run: node test/phone-client-undo-browser.js
 */
const playwright = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { open, sleep, CLIENT, TOKEN } = require('./fixtures/review-stage-fixture.js');

const failures = [];
let checks = 0;
function ok(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
const CARD = '#svp .svp-rvc:not([inert]) ', CORS = { 'access-control-allow-origin': '*' };

async function client(browser, origin) {
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  t.page.setDefaultTimeout(10000);
  t.back = []; t.how = 'yes';
  // The two take-backs, answered as the live functions do; everything else is the shared backend's.
  await t.page.route(/\/functions\/v1\/(production-write|calendar-card-write)$/, async route => {
    const r = route.request(), text = r.postData() || '{}', b = r.method() === 'POST' ? JSON.parse(text) : {}, undo = b.take_back || b.operation === 'status' && b.status === 'client_approval';
    if (!undo) return route.fallback();
    const json = (body, status = 200) => route.fulfill({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
    t.back.push(b);
    const card = t.state.cards.find(c => b.take_back ? c.id === b.post.id : c.video_deliverable_id === b.id || c.graphic_deliverable_id === b.id);
    if (t.slow) await sleep(t.slow);
    if (t.how === 'no') return json({ ok: false, error: 'take_back_refused', reason: 'moved_on' }, 409);
    if (t.how === 'gone') return route.abort('connectionfailed');
    const part = b.take_back || (card.graphic_deliverable_id === b.id ? 'graphic' : 'video');
    card[part + '_status'] = 'Client Approval'; card.updated_at = new Date().toISOString();
    if (b.take_back) { card['client_' + part + '_approved_at'] = ''; card.status = 'Client Approval'; }
    if (t.how === 'lost') return route.abort('connectionfailed');
    return json(b.take_back ? { ok: true, post: { id: card.id, [part + '_status']: 'Client Approval', ['client_' + part + '_approved_at']: '', status: 'Client Approval', updated_at: card.updated_at } }
      : { ok: true, native_committed: true, complete: true, row: { id: b.id, status: b.status } });
  });
  await t.page.addInitScript(() => { try { localStorage.setItem('sv-phone-ui', 'new'); } catch (e) {} });
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => document.querySelector('#svp .svp-rvc:not([inert]) .svp-pair button'), null, { timeout: 30000 });
  await sleep(1300);
  return t;
}
const seen = t => t.page.evaluate(q => { const c = document.querySelector(q); return { id: c?.dataset.id, part: c?.dataset.part, buttons: [...c?.querySelectorAll('.svp-pair button') || []].map(b => b.textContent).join('/') }; }, CARD);
const toast = t => t.page.evaluate(() => [...document.querySelectorAll('.sv-toast')].map(n => n.innerText.replace(/\s+/g, ' ')).join());
async function until(fn, good, ms = 7000) { for (const end = Date.now() + ms; ;) { const m = await fn(); if (good(m) || Date.now() > end) return m; await sleep(60); } }
const undo = t => t.page.locator('.sv-toast button', { hasText: /^(Undo|Try again)$/ }).last().tap();
async function yes(t, part) {
  await until(() => seen(t), m => m.part === part);
  await t.page.waitForFunction(q => { const b = document.querySelector(q + '.svp-pair .svp-main1'); return b && getComputedStyle(b).opacity === '1'; }, CARD);
  await sleep(500); await t.page.locator(CARD + '[data-r=yes]').tap();
  return until(() => toast(t), x => new RegExp({ video: 'Video', graphic: 'Visual', caption: 'Caption' }[part] + ' approved ?Undo$').test(x));
}

async function goes(browser, origin) {
  const t = await client(browser, origin), id = (await seen(t)).id, card = () => t.state.cards.find(c => c.id === id);
  let said = await yes(t, 'video');
  ok(/^Video approved ?Undo$/.test(said), `after an approval the message has Undo (${said})`);
  if (process.env.SHOTS) await t.page.screenshot({ path: process.env.SHOTS + '/undo-1.png' });
  const mark = card().client_video_approved_at;
  await undo(t);
  let m = await until(() => seen(t), x => x.part === 'video' && /Approve/.test(x.buttons));
  said = await until(() => toast(t), x => /not approved any more/.test(x));
  if (process.env.SHOTS) await t.page.screenshot({ path: process.env.SHOTS + '/undo-2.png' });
  ok(m.id === id && m.part === 'video' && /^Ask for a change\/Approve video/.test(m.buttons), `Undo brings them back to that part, waiting for them (${JSON.stringify(m)})`);
  ok(/Video is not approved any more/.test(said), `and it is said (${said})`);
  const b = t.back[0];
  ok(t.back.length === 1 && b.operation === 'status' && b.surface === 'calendar' && b.expected_status === 'approved' && b.id === card().video_deliverable_id, `it goes through the work item, once (${JSON.stringify(b)})`);
  await until(async () => card().client_video_approved_at, x => !x);
  ok(!!mark && !card().client_video_approved_at && card().status === 'Client Approval', `the mark of the approval is gone (${mark}, ${card().status})`);

  // Approved again, then the caption, whose undo is the card's own.
  await yes(t, 'video'); ok(card().video_status === 'Approved' && !!card().client_video_approved_at, 'it can be approved again, and that stands');
  await yes(t, 'graphic'); await yes(t, 'caption'); await undo(t);
  m = await until(() => seen(t), x => x.part === 'caption' && x.id === id && /Approve/.test(x.buttons));
  const c = t.back.at(-1);
  ok(m.id === id && c.take_back === 'caption' && Object.keys(c.post).sort().join() === 'caption_status,client_caption_approved_at,id', `a caption's undo carries nothing else (${JSON.stringify(c)})`);
  ok(card().video_status === 'Approved' && card().graphic_status === 'Approved' && card().caption_status === 'Client Approval', 'and the other approvals stand');

  // The way back later: beside "Approved" on the part itself, a finger's size, with "Ask for a change" still there.
  await t.page.reload({ waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(q => document.querySelector(q + '.svp-pair button'), CARD, { timeout: 30000 }); await sleep(1300);
  await t.page.locator(CARD + '[data-p=graphic]').tap(); await sleep(700);
  const line = await t.page.evaluate(q => { const c = document.querySelector(q), w = c.querySelector('.svp-rvw'), b = w.querySelector('button'), s = b && getComputedStyle(b, '::after'); return { say: w.innerText.replace(/\s+/g, ' ').trim(), high: b && b.offsetHeight - 2 * parseFloat(s.top), buttons: [...c.querySelectorAll('.svp-pair button')].map(x => x.textContent).join('/') }; }, CARD);
  if (process.env.SHOTS) await t.page.screenshot({ path: process.env.SHOTS + '/undo-3.png' });
  ok(/^Approved ?Undo$/.test(line.say) && line.high >= 40 && /^Ask for a change\//.test(line.buttons), `after a refresh it still stands beside "Approved" (${JSON.stringify(line)})`);
  await t.page.locator(CARD + '[data-r=act]').tap();
  m = await until(() => seen(t), x => x.part === 'graphic' && /Approve/.test(x.buttons));
  ok(m.part === 'graphic' && card().graphic_status === 'Client Approval', `and it works there (${JSON.stringify(m)})`);

  // Too old, or planned: not offered.
  const offered = await t.page.evaluate(id => {
    const p = calState.posts.find(x => x.id === id), has = () => !!svpCItem(p).parts.find(x => x.key === 'video').act, now = has(), was = p.client_video_approved_at;
    p.client_video_approved_at = new Date(Date.now() - 600000).toISOString(); const old = has(); p.client_video_approved_at = was;
    p.status = 'Scheduled'; const planned = has();
    return { now, old, planned, more: svpCItem(p).parts.find(x => x.key === 'video').no };
  }, id);
  ok(offered.now && !offered.old && !offered.planned && offered.more === 'Ask for a change', `after ten minutes, or once it is planned, it is not offered, and a change still is (${JSON.stringify(offered)})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

// What follows an undo of a video (its mark, the card's status) never writes over what another phone did in between.
async function newer(browser, origin) {
  for (const when of ['before it is read', 'after it is read']) {
    const t = await client(browser, origin), id = (await seen(t)).id, card = () => t.state.cards.find(c => c.id === id), again = '2031-01-01T00:00:00.000Z', bases = [];
    const other = () => Object.assign(card(), { video_status: 'Approved', client_video_approved_at: again, status: 'Approved', updated_at: new Date(Date.now() + 1000).toISOString() });
    let done = false;
    await t.page.route(/\/rest\/v1\/calendar_posts\?.*title_status/, async route => { if (!t.back.length || done || !/client_video_approved_at/.test(route.request().url())) return route.fallback(); done = true;
      if (when === 'before it is read') { other(); return route.fallback(); }
      const row = { ...card() }; other(); return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify([row]) }); });
    // As calendar-upsert's own guard: a save older than the row is refused.
    await t.page.route(/\/functions\/v1\/calendar-upsert$/, route => { const b = JSON.parse(route.request().postData() || '{}'); if (!done || b.post?.client_video_approved_at !== '') return route.fallback(); bases.push(b.comments_base_at);
      return b.comments_base_at && card().updated_at > b.comments_base_at ? route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ ok: false, conflict: true, id }) }) : route.fallback(); });
    await yes(t, 'video'); await undo(t); await until(async () => done, Boolean); await sleep(9000);
    ok(done && card().video_status === 'Approved' && card().client_video_approved_at === again && card().status === 'Approved' && bases.length === (when === 'after it is read' ? 1 : 0) && bases.every(Boolean), `approved again on another phone ${when}: that approval stands (${JSON.stringify([done, card().client_video_approved_at, card().status, bases.length])})`);
    await t.ctx.close();
  }
}

async function refused(browser, origin) {
  const t = await client(browser, origin), id = (await seen(t)).id, card = () => t.state.cards.find(c => c.id === id);
  await yes(t, 'video'); t.how = 'no'; await undo(t);
  let said = await until(() => toast(t), x => /Too late/.test(x));
  ok(/Too late to undo. Ask for a change instead/.test(said) && card().video_status === 'Approved' && !!card().client_video_approved_at, `when the team has gone on it says so, and the approval stays (${said})`);

  await yes(t, 'graphic'); t.how = 'gone'; const from = t.back.length; await undo(t);
  said = await until(() => toast(t), x => /Not undone yet/.test(x));
  ok(/Not undone yet/.test(said) && /Try again/.test(said) && card().graphic_status === 'Approved', `without an answer nothing is claimed (${said})`);
  t.how = 'lost'; await undo(t);
  const m = await until(() => seen(t), x => x.part === 'graphic' && /Approve/.test(x.buttons)), all = t.back.slice(from);
  ok(m.part === 'graphic' && card().graphic_status === 'Client Approval', `an undo whose answer got lost is looked up and shown (${JSON.stringify(m)})`);
  ok(all.length > 1 && all.every(b => b.request_id === all[0].request_id && b.source_edited_at === all[0].source_edited_at), `and every try is the same request (${all.length})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

// A slow line, an impatient finger, and somebody else on the same link.
async function together(browser, origin) {
  const t = await client(browser, origin), id = (await seen(t)).id, card = () => t.state.cards.find(c => c.id === id);
  await yes(t, 'video'); t.slow = 2500; await undo(t); await sleep(1200);
  let said = await toast(t);
  ok(/One moment/.test(said) && card().video_status === 'Approved', `on a slow line it says one moment (${said})`);
  await t.page.evaluate(id => { svpCUndo(id, 'video'); svpCUndo(id, 'video'); }, id);
  let m = await until(() => seen(t), x => x.part === 'video' && /Approve/.test(x.buttons));
  ok(m.part === 'video' && t.back.length === 1, `pressed again meanwhile it is still one undo (${t.back.length})`);
  t.slow = 0; await yes(t, 'video'); await sleep(8000);
  ok(card().video_status === 'Approved' && !!card().client_video_approved_at, 'approved again right after, nothing of the undo comes behind it');
  // The other person took it back already: their answer is on the server, this page does not know yet.
  await t.page.locator(CARD + '[data-p=video]').tap(); await sleep(600);
  Object.assign(card(), { video_status: 'Client Approval', client_video_approved_at: '', updated_at: new Date().toISOString() });
  t.how = 'no'; await t.page.locator(CARD + '[data-r=act]').tap();
  m = await until(() => seen(t), x => x.part === 'video' && /Approve/.test(x.buttons));
  ok(/Approve video/.test(m.buttons), `taken back by the other person first: it waits here too, no error (${JSON.stringify(m)}, ${await toast(t)})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

(async () => {
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await playwright[process.env.PHONE_NEW_ENGINE || 'chromium'].launch();
  try { for (const part of [goes, refused, newer, together]) await part(browser, origin); } finally { await browser.close(); server.close(); }
  console.log(failures.length ? `\n${failures.length} of ${checks} failed` : `\nall ${checks} checks passed`);
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
