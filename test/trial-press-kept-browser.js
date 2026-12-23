'use strict';
/*
 * ONE PRESS, KEPT UNTIL IT LANDS (189, Dec 2026) IN A REAL BROWSER, on the trial card's step 5 harness (the function's own
 * rules answer, offline). Every trial write on the staff card carries an id of its own and is sent again until it has an
 * answer; the stand-in answers a repeated id once, as the function does. Proves:
 *   - an answer lost on the way is asked for again with the same id: done once, and nobody is told it failed;
 *   - a press made offline shows at once, is kept, and goes by itself when the connection is back;
 *   - a server that keeps answering with an error is asked four times, then the card says so and shows what is saved;
 *   - Set all pressed twice in a row sends both, in order, and each shows at once; End shows at once too;
 *   - a pick whose last step fails offers Finish at once, and Finish ends it;
 *   - Finish goes by the kind of change that stopped (a drop is finished as a drop, never as a winner);
 *   - a card with one live version: a pick on its own pill asks the function to carry the move to the version;
 *   - a status pressed offline, or behind a slower one, and then a refresh: it shows at once after it and is saved once, in
 *     order; somebody else's newer word on that part stands, and the page says so (OPEN_REPAIRS 923);
 *   - an approval kept over a refresh, or on an open page without a connection, is never given to a video, a thumbnail, a
 *     caption or a version that came in after the press;
 *   - a second click on a pick that is running does nothing, and writes are finished by the browser when the page closes.
 */
const path = require('path');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');

const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const CORS = { 'access-control-allow-origin': '*' };
const LINK = (l) => 'https://f.io/fixture-step4-' + l.toLowerCase();
const ENGINE = String(process.env.TRIAL_TABS_ENGINE || 'chromium').trim();

(async () => {
  const L = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'logic.mjs'));
  const V = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'v2.mjs'));
  let S;
  try { S = await createEnv(ENGINE !== 'chromium' ? { engine: ENGINE } : {}); } catch (e) {
    console.log('trial-press-kept-browser: ' + ENGINE + ' could not start here; skipped'); process.exit(process.env.TRIAL_TABS_REQUIRE_WEBKIT === '1' ? 1 : 0);
  }
  const card = S.card('p_t1');
  const vid = S.deliv.find((d) => d.id === 'del_vid_1');
  const iso = (days) => { const d = new Date(Date.now() + days * 86400000); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const T0 = '2026-11-10T10:00:00.000Z';
  const T = { versions: [], sw: {}, calls: [] };
  const okP = () => Object.assign(V.emptyPart(), { smm_ok_at: T0, kasper_ok_at: T0, client_ok_at: T0 });
  const fresh = () => {
    T.versions = ['A', 'B', 'C'].map((l) => ({ id: 'v' + l, letter: l, status: 'waiting', frame_url: LINK(l), revision: 0, updated_at: T0, post_id: 'p_t1',
      thumbnail_url: null, caption: l === 'B' ? 'Version B words, fixture.' : null, cta: l === 'B' ? 'B call to action' : null, client_pass_at: null, trial_ends_at: null,
      parts: { video: okP(), thumbnail: okP(), caption: okP() } }));
    T.versions.forEach((v) => { v.status = 'on trial'; });
    T.sw = { enabled: true, rules: 'v2', card_letter: 'A', scheduled_at: new Date().toISOString(), trial_closed_at: null, winner_letter: null, swap_record: null };
    T.calls = []; T.seen = {}; T.done = []; T.fault = null; T.wait = 0; T.alfred = false;
    Object.assign(card, { video_status: 'Scheduled', graphic_status: 'Scheduled', caption_status: 'Scheduled', status: 'Scheduled', scheduled_date: iso(-1), cta: '',
      thumbnail_url: 'https://e.example/fixture-card-thumb.jpg', caption: 'The card caption, fixture.' });
    vid.file_url = LINK('A'); card.asset_url = LINK('A');
  };
  const mainLink = () => String(vid.file_url || card.asset_url || '');
  const cardF = () => ({ thumbnail_url: card.thumbnail_url, caption: card.caption, cta: card.cta || null });

  await S.ctx.route('**/rest/v1/syncview_runtime_flags*', (route) => {
    const u = new URL(route.request().url());
    const raw = u.searchParams.get('key') || '';
    const keys = /^in\.\(/.test(raw) ? raw.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') : [raw.replace(/^eq\./, '')];
    const rows = keys.filter((k) => k !== 'client_comment_gateway_enabled' && k !== 'calendar_card_write_clients').map((k) => ({ key: k,
      value: k === 'trial_reels_switch_staff' ? { all: true } : ['trial_reels_pages', 'trial_versions_v2', 'trial_versions_v2_start'].includes(k) ? { clients: ['fixtureclient'] }
        : k === 'prod_authority' ? { ...S.authority } : /_clients$/.test(k) ? { clients: ['fixtureclient'] } : { enabled: false } }));
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(rows) });
  });
  await S.ctx.route('**/functions/v1/trial-reels', async (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const b = JSON.parse(r.postData() || '{}');
    T.calls.push(b);
    // T.fault(call) says what goes wrong: 'abort' (it never arrives), 'lost' (it is done, its answer is not), or a status.
    const wrong = T.fault ? T.fault(b) : null;
    if (wrong === 'abort') return route.abort('connectionfailed');
    if (typeof wrong === 'number') return route.fulfill({ status: wrong, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ok: false, error: 'fixture_down' }) });
    if (T.wait) await sleep(T.wait);
    const reply = (obj, status) => {
      if (obj.ok && b.request_id && !obj.already) { T.seen[b.request_id] = true; T.done.push(b); }
      return wrong === 'lost' ? route.abort('connectionreset') : route.fulfill({ status: status || 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(obj) });
    };
    const vs = T.versions;
    const current = () => Object.fromEntries(vs.map((v) => [v.letter, V.currentValues(v, vs, { card: cardF(), cardLetter: 'A', mainLink: mainLink() })]));
    const shape = () => {
      const base = L.readShape(vs, { client: false, mainLink: mainLink(), cardStatus: null, card: cardF() });
      const out = V.readShapeV2(base, vs, { client: false, cardLetter: T.sw.card_letter || 'A', card: cardF(), mainLink: mainLink() });
      return Object.assign({ enabled: true, winner_letter: null }, out, { scheduled: V.isScheduled(T.sw, card), gate: V.gate(vs, { cardLetter: 'A', current: current() }),
        scheduled_at: T.sw.scheduled_at, trial_closed: !!T.sw.trial_closed_at, start_on: true, ...(T.alfred ? { alfred: true } : {}), winner_letter: T.sw.winner_letter || null, rules: 'v2', card_letter: T.sw.card_letter || 'A',
        swap: T.sw.swap_record ? Object.assign({}, T.sw.swap_record, { stalled: T.stalled === true }) : null });
    };
    if (b.action === 'list') return reply({ ok: true, cards: { p_t1: shape() } });
    if (b.action === 'read') return reply(Object.assign({ ok: true }, shape()));
    if (b.request_id && T.seen[b.request_id]) return reply(Object.assign({ ok: true, already: true, changed: [] }, shape()));
    if (b.action === 'version_status_set' && b.all) {
      for (const v of vs) { const res = V.statusPatchV2(vs, { letter: v.letter, status: b.status, part: null, card: cardF(), cardLetter: 'A', mainLink: mainLink() }, new Date().toISOString()); if (res.patch) Object.assign(v, res.patch); }
      return reply(Object.assign({ ok: true, changed: [], skipped: [] }, shape()));
    }
    if (b.action === 'swap_finish') { T.sw.swap_record.state = 'done'; T.sw.card_letter = T.sw.swap_record.target; return reply(Object.assign({ ok: true, changed: [] }, shape())); }
    if (b.action === 'version_status_set') {
      const res = V.statusPatchV2(vs, { letter: b.letter, status: b.status, part: b.part || null, card: cardF(), cardLetter: 'A', mainLink: mainLink() }, new Date().toISOString());
      if (res.error) return reply({ ok: false, error: res.error }, 400);
      Object.assign(vs.find((x) => x.letter === b.letter), res.patch);
      return reply(Object.assign({ ok: true, changed: [b.letter] }, shape()));
    }
    if (b.action === 'schedule' || b.action === 'unschedule') {
      const res = V.scheduleCheckV2(vs, { schedule: b.action === 'schedule', sw: T.sw, card, cardLetter: 'A', current: current(), now: new Date().toISOString() });
      if (res.error) return reply({ ok: false, error: res.error, gate: res.gate || null }, 409);
      Object.assign(T.sw, res.patch);
      return reply(Object.assign({ ok: true, changed: [] }, shape()));
    }
    if (b.action === 'trial_start') {
      const res = V.trialStartPatchesV2(vs, { now: new Date().toISOString(), cardLetter: 'A', current: current() });
      if (res.error) return reply({ ok: false, error: res.error, gate: res.gate || null }, 409);
      for (const c of res.patches) Object.assign(vs.find((x) => x.id === c.id), c.patch);
      T.sw.scheduled_at = T.sw.scheduled_at || new Date().toISOString();
      return reply(Object.assign({ ok: true, changed: res.patches.map((c) => c.letter) }, shape()));
    }
    if (b.action === 'swap_begin') {
      const res = V.swapBeginCheck(vs, T.sw, { direction: b.direction, letter: b.letter, attemptId: b.attempt_id, by: 'x', now: new Date().toISOString(), cardLetter: T.sw.card_letter || 'A', current: current() });
      if (res.error) return reply({ ok: false, error: res.error }, 409);
      if (b.direction === 'pick') { const f = V.fileCardFieldsPatch(vs, T.sw.card_letter || 'A', cardF()); if (f) Object.assign(vs.find((x) => x.letter === (T.sw.card_letter || 'A')), f); }
      T.sw.swap_record = res.record;
      return reply(Object.assign({ ok: true, changed: [] }, shape()));
    }
    if (b.action === 'swap_step') { T.sw.swap_record.steps_done.push(b.step); return reply(Object.assign({ ok: true, changed: [] }, shape())); }
    if (b.action === 'winner_set' || b.action === 'winner_undo') {
      const rec = T.sw.swap_record;
      if (!rec || rec.attempt_id !== b.attempt_id) return reply({ ok: false, error: 'attempt_not_current' }, 409);
      const ch = b.action === 'winner_set' ? V.winnerPatchesV2(vs, rec.target) : V.clearPatchesV2(vs);
      for (const c of ch) Object.assign(vs.find((x) => x.id === c.id), c.patch);
      if (b.action === 'winner_set') Object.assign(T.sw, { winner_letter: rec.target, card_letter: rec.target }); else Object.assign(T.sw, { winner_letter: null, card_letter: rec.before.card_letter, scheduled_at: null });
      rec.state = 'done';
      Object.assign(card, b.action === 'winner_set' ? { video_status: 'Posted', graphic_status: 'Posted', caption_status: 'Posted', status: 'Posted' } : { video_status: 'For SMM Approval', graphic_status: 'For SMM Approval', caption_status: 'For SMM Approval', status: 'For SMM Approval' });
      return reply(Object.assign({ ok: true, changed: ch.map((c) => c.letter) }, shape()));
    }
    if (b.action === 'trial_end') {
      const res = V.endTrialPatchesV2(vs);
      if (res.error) return reply({ ok: false, error: res.error }, 409);
      for (const c of res.patches) Object.assign(vs.find((x) => x.id === c.id), c.patch);
      T.sw.trial_closed_at = new Date().toISOString();
      return reply(Object.assign({ ok: true, changed: [] }, shape()));
    }
    return reply({ ok: false, error: 'unknown_action' }, 400);
  });
  // The winner's link onto the video sub-issue (Production's attach), as the Calendar sends it.
  T.attach = [];
  await S.ctx.route('**/functions/v1/production-write{,?*}', async (route) => {
    const r = route.request();
    let pb = {}; try { pb = JSON.parse(r.postData() || '{}'); } catch (e) {}
    if (r.method() !== 'POST' || pb.operation !== 'attachment') return route.fallback();
    T.attach.push(pb.file_url);
    vid.file_url = pb.file_url; card.asset_url = pb.file_url; vid.updated_at = new Date().toISOString();
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ok: true, native_committed: true, row: { updated_at: vid.updated_at } }) });
  });
  const PNG1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await S.ctx.route('https://e.example/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', headers: CORS, body: PNG1 }));

  const open = async (w, h) => {
    const page = await S.newPage();
    await page.setViewportSize({ width: w, height: h });
    await S.openCalendar(page);
    if (w < 600) { await page.getByText(card.name).first().click(); await sleep(1000); }
    await sleep(1800);
    return page;
  };
  await S.ctx.addInitScript(() => {
    const f = window.fetch; window.__kept = [];
    window.fetch = function (u, o) { if (/trial-reels/.test(String(u && u.url || u)) && o && o.body) window.__kept.push({ a: JSON.parse(o.body).action, k: !!o.keepalive }); return f.apply(this, arguments); };
  });
  const errs = [];
  const start = async (ready) => {
    fresh(); T.stalled = false;
    if (ready) ready();
    const page = await open(1440, 900);
    page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .trl-tabs'), null, { timeout: 15000 }).catch(() => {});
    return page;
  };
  const idle = () => { T.versions.forEach((v) => { v.status = 'waiting'; }); T.sw.scheduled_at = null; Object.assign(card, { video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved', status: 'Approved' }); };
  const bars = (page) => page.evaluate(() => [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-parts .cal-fld-substatus-label')].filter((x) => x.getClientRects().length).map((x) => x.textContent.trim()).join());
  const said = (page) => page.evaluate(() => [...document.querySelectorAll('.sv-toast, #notifyOverlay.active, .notify-overlay.active, #confirmOverlay.active')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
  const hide = async (page) => { await page.waitForSelector('#confirmOverlay.active', { timeout: 5000 }).catch(() => {}); await page.evaluate(() => { const o = document.getElementById('confirmOverlay'); if (o && o.classList.contains('active')) document.getElementById('confirmYes').click(); }); await sleep(300); };
  const till = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(100); } return false; };
  const writes = (a) => T.calls.filter((c) => c.action === a);
  const yes = async (page) => { await page.waitForSelector('#confirmOverlay.active', { timeout: 5000 }); await page.click('#confirmYes'); };
  const only = String(process.env.PRESS_ONLY || '');
  const run = async (name, ready, fn) => { if (only && !name.includes(only)) return; const page = await start(ready); try { await fn(page); } catch (e) { ok(false, name + ': ' + String(e && e.message || e).split('\n')[0]); } await page.close(); };

  await run('lost answer', idle, async (page) => {
    let n = 0;
    T.fault = (b) => (b.action === 'version_status_set' && !n++ ? 'lost' : null);
    await page.evaluate(() => { window.svTrialPartPick('p_t1', 'B', 'caption', 'Kasper Approval'); });
    ok(await till(() => writes('version_status_set').length === 2, 6000), 'lost answer: the press is sent again by itself (' + writes('version_status_set').length + ' times)');
    await sleep(500);
    const ids = new Set(writes('version_status_set').map((c) => c.request_id));
    ok(ids.size === 1 && [...ids][0] && T.done.length === 1, 'lost answer: the same id both times, so it is done once (' + ids.size + ' id, done ' + T.done.length + ')');
    ok(!/not save|saved/.test(await said(page)), 'lost answer: nobody is told it failed (' + await said(page) + ')');
    const kept = await page.evaluate(() => window.__kept);
    ok(kept.filter((x) => x.a === 'version_status_set').every((x) => x.k) && kept.filter((x) => x.a === 'list').every((x) => !x.k), 'a write is finished by the browser when the page closes; a read is not');
  });
  await run('offline', idle, async (page) => {
    T.fault = () => 'abort';
    await S.ctx.setOffline(true);
    await page.evaluate(() => { window.svTrialSetAllPick('p_t1', 'Tweaks Needed'); });
    await sleep(300);
    ok(await bars(page) === 'Tweaks Needed,Tweaks Needed,Tweaks Needed', 'offline: the press shows at once (' + await bars(page) + ')');
    ok(await till(async () => /You are offline\. What you changed is kept/.test(await said(page)), 5000), 'offline: one quiet line says it is kept (' + await said(page) + ')');
    await sleep(2500);
    ok(!T.done.length && await bars(page) === 'Tweaks Needed,Tweaks Needed,Tweaks Needed', 'offline: it stays on the card while it waits');
    T.fault = null; await S.ctx.setOffline(false);
    ok(await till(() => T.done.length === 1, 4000) && T.versions.every((v) => v.parts.video.change), 'offline: it goes by itself once the connection is back, once (' + T.done.length + ')');
    await sleep(500);
    ok(await bars(page) === 'Tweaks Needed,Tweaks Needed,Tweaks Needed', 'offline: and the card still shows it');
  });
  const again = async (page) => {
    page.once('dialog', (d) => d.accept().catch(() => {}));
    await S.openCalendar(page);
  };
  const back = (page) => page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .trl-tabs'), null, { timeout: 15000 }).catch(() => {});
  const held = (page) => page.evaluate(() => JSON.parse(sessionStorage.getItem('syncview_trialPresses_v1') || '[]').length);
  await run('refresh offline', idle, async (page) => {
    T.fault = (b) => (b.action === 'version_status_set' ? 'abort' : null);
    await page.evaluate(() => { window.svTrialPartPick('p_t1', 'A', 'thumbnail', 'Tweaks Needed'); });
    await till(() => writes('version_status_set').length === 1, 3000);
    ok(await held(page) === 1 && !T.done.length, 'refresh offline: the press is written down while nothing answers');
    await again(page); await back(page);
    ok(await till(async () => /^Approved,Tweaks Needed,/.test(await bars(page)), 6000), 'refresh offline: the card shows it after the refresh, before it is saved (' + await bars(page) + ')');
    T.fault = null;
    ok(await till(() => T.done.length === 1, 14000) && T.versions[0].parts.thumbnail.change, 'refresh offline: it is saved by itself (' + T.done.length + ')');
    await sleep(500);
    ok(new Set(writes('version_status_set').map((c) => c.request_id)).size === 1, 'refresh offline: with the id of the first press');
    ok(await held(page) === 0 && /^Approved,Tweaks Needed,/.test(await bars(page)), 'refresh offline: nothing is left to send, and the card still says so');
    await again(page); await back(page); await sleep(1500);
    ok(T.done.length === 1, 'refresh offline: another refresh sends nothing more');
  });
  await run('refresh second press', idle, async (page) => {
    T.wait = 1200;
    await page.evaluate(() => { window.svTrialPartPick('p_t1', 'A', 'video', 'Kasper Approval'); });
    await sleep(200);
    await page.evaluate(() => { window.svTrialPartPick('p_t1', 'A', 'video', 'Tweaks Needed'); });
    await sleep(100);
    await again(page); await back(page);
    ok(await till(async () => /^Tweaks Needed,/.test(await bars(page)), 6000), 'refresh second press: the last word shows (' + await bars(page) + ')');
    ok(await till(() => T.done.some((c) => c.status === 'Tweaks Needed'), 12000), 'refresh second press: the second one is saved too');
    await till(async () => await held(page) === 0, 5000);
    ok(T.done.map((c) => c.status).join() === 'Kasper Approval,Tweaks Needed', 'refresh second press: both once, in the order they were pressed (' + T.done.map((c) => c.status).join() + ')');
    ok(!!T.versions[0].parts.video.change && /^Tweaks Needed,/.test(await bars(page)), 'refresh second press: the last word stands (' + await bars(page) + ')');
  });
  await run('refresh set all twice', idle, async (page) => {
    T.wait = 1200;
    await page.evaluate(() => { window.svTrialSetAllPick('p_t1', 'Kasper Approval'); });
    await sleep(200);
    await page.evaluate(() => { window.svTrialSetAllPick('p_t1', 'Tweaks Needed'); });
    await sleep(100);
    await again(page); await back(page);
    ok(await till(() => T.done.length === 2, 14000), 'refresh set all twice: both are saved (' + T.done.length + ')');
    await till(async () => await held(page) === 0, 5000); await sleep(300);
    ok(T.versions.every((v) => v.parts.video.change) && await bars(page) === 'Tweaks Needed,Tweaks Needed,Tweaks Needed', 'refresh set all twice: the last one stands on every version (' + await bars(page) + ')');
  });
  await run('refresh overruled', idle, async (page) => {
    T.fault = (b) => (b.action === 'version_status_set' ? 'abort' : null);
    await page.evaluate(() => { window.svTrialPartPick('p_t1', 'A', 'video', 'Kasper Approval'); });
    await till(() => writes('version_status_set').length === 1, 3000);
    // Somebody else asks for a change on that part meanwhile.
    T.versions[0].parts.video = Object.assign(V.emptyPart(), { change: { by: 'kasper', at: new Date().toISOString(), note: 'x' } });
    T.fault = null;
    await S.ctx.setOffline(false);
    const sent = writes('version_status_set').length;
    await again(page); await back(page);
    ok(await till(async () => /A status you pressed was not saved/.test(await said(page)), 8000), 'refresh overruled: the page says theirs stands (' + (await said(page)).slice(0, 160) + ')');
    ok(writes('version_status_set').length === sent && !T.done.length && await held(page) === 0, 'refresh overruled: nothing is sent over it');
    ok(/^Tweaks Needed,/.test(await bars(page)), 'refresh overruled: the card shows theirs (' + await bars(page) + ')');
  });
  /* The word is the same as before the press, but what was approved is not there any more. Each one is changed as an
     editor's own save does it. */
  const waiting = () => { idle(); T.versions.forEach((v) => { ['video', 'thumbnail', 'caption'].forEach((p) => { v.parts[p] = Object.assign(V.emptyPart(), { smm_ok_at: T0 }); }); });
    Object.assign(card, { video_status: 'Kasper Approval', graphic_status: 'Kasper Approval', caption_status: 'Kasper Approval', status: 'Kasper Approval' }); };
  const B = () => T.versions.find((v) => v.letter === 'B');
  const newer = { video: () => { B().frame_url = 'https://f.io/fixture-step4-b-newer'; }, 'same link, new cut': () => { B().revision += 1; }, caption: () => { B().caption = 'Newer words, fixture.'; },
    'call to action': () => { B().cta = 'Newer call, fixture'; }, thumbnail: () => { T.versions[0].thumbnail_url = null; B().thumbnail_url = 'https://e.example/fixture-newer.jpg'; } };
  const partOf = { video: 'video', 'same link, new cut': 'video', caption: 'caption', 'call to action': 'caption', thumbnail: 'thumbnail' };
  const approvedB = (part) => !!B().parts[part].client_ok_at;
  for (const name of Object.keys(newer)) {
    const part = partOf[name];
    await run('refresh newer ' + name, () => { waiting(); B().thumbnail_url = 'https://e.example/fixture-b.jpg'; }, async (page) => {
      T.fault = (b) => (b.action === 'version_status_set' ? 'abort' : null);
      await page.evaluate((p) => { window.svTrialPartPick('p_t1', 'B', p, 'Approved'); }, part);
      await till(() => writes('version_status_set').length === 1, 3000);
      newer[name]();
      T.fault = null;
      const sent = writes('version_status_set').length;
      await again(page); await back(page);
      ok(await till(async () => /A status you pressed was not saved/.test(await said(page)), 8000), 'refresh newer ' + name + ': the page says the approval was not saved (' + (await said(page)).slice(0, 80) + ')');
      ok(writes('version_status_set').length === sent && !T.done.length && !approvedB(part) && await held(page) === 0, 'refresh newer ' + name + ': what nobody has seen is not approved');
    });
  }
  await run('refresh other part newer', waiting, async (page) => {
    T.fault = (b) => (b.action === 'version_status_set' ? 'abort' : null);
    await page.evaluate(() => { window.svTrialPartPick('p_t1', 'B', 'video', 'Approved'); });
    await till(() => writes('version_status_set').length === 1, 3000);
    newer.caption();
    T.fault = null;
    await again(page); await back(page);
    ok(await till(() => T.done.length === 1, 14000) && approvedB('video') && !approvedB('caption'), 'refresh other part newer: a new caption does not hold back the video\'s approval');
  });
  await run('refresh set all newer', waiting, async (page) => {
    // The caption of B has the word already, and gets new words: Set all would have approved them too.
    await page.evaluate(() => { window.svTrialPartPick('p_t1', 'B', 'caption', 'Approved'); });
    await till(() => T.done.length === 1, 5000); await sleep(300);
    T.fault = (b) => (b.action === 'version_status_set' ? 'abort' : null);
    await page.evaluate(() => { window.svTrialSetAllPick('p_t1', 'Approved'); });
    ok(await till(() => writes('version_status_set').length >= 2, 3000), 'refresh set all newer: the press went out');
    newer.caption();
    T.fault = null;
    await again(page); await back(page);
    ok(await till(async () => /A status you pressed was not saved/.test(await said(page)), 8000) && T.done.length === 1, 'refresh set all newer: Set all is not sent over a caption that changed (' + T.done.length + ')');
  });
  for (const changed of [true, false]) await run('waited ' + (changed ? 'newer' : 'same'), waiting, async (page) => {
    T.fault = () => 'abort';
    await S.ctx.setOffline(true);
    await page.evaluate(() => { window.svTrialPartPick('p_t1', 'B', 'video', 'Approved'); });
    await sleep(500);
    // Half a minute without a connection, on a page that stays open.
    await page.evaluate(() => { const real = Date.now.bind(Date); Date.now = () => real() + 30000; });
    if (changed) newer.video();
    T.fault = null; await S.ctx.setOffline(false);
    if (changed) {
      ok(await till(async () => /did not save/.test(await said(page)), 8000), 'waited newer: the page says it did not save (' + (await said(page)).slice(0, 120) + ')');
      ok(!T.done.length && !approvedB('video') && await held(page) === 0, 'waited newer: the newer video is not approved');
    } else ok(await till(() => T.done.length === 1, 8000) && approvedB('video'), 'waited same: an approval of what is still there is saved');
  });
  await run('server down', idle, async (page) => {
    T.fault = (b) => (b.action === 'version_status_set' ? 500 : null);
    await page.evaluate(() => { window.svTrialPartPick('p_t1', 'A', 'video', 'Kasper Approval'); });
    ok(await till(async () => /saved|did not save/.test(await said(page)), 20000), 'server down: the page says so in the end (' + await said(page) + ')');
    ok(writes('version_status_set').length === 4, 'server down: after four tries (' + writes('version_status_set').length + ')');
    await sleep(400);
    ok(await bars(page) === 'Approved,Approved,Approved', 'server down: the card shows what is saved again (' + await bars(page) + ')');
  });
  await run('gives up', idle, async (page) => {
    // The page's clock is moved past the minute a press is kept for while the browser says that it is online.
    T.fault = (b) => (b.action === 'version_status_set' ? 'abort' : null);
    await page.evaluate(() => { window.svTrialPartPick('p_t1', 'A', 'video', 'Kasper Approval'); });
    await till(() => writes('version_status_set').length === 2, 5000);
    await page.evaluate(() => { const now = Date.now.bind(Date); Date.now = () => now() + 61000; });
    ok(await till(async () => /Version A's video may not have saved/.test(await said(page)), 9000), 'gives up: after a minute without the server the page says so (' + await said(page) + ')');
    await sleep(400);
    ok(await bars(page) === 'Approved,Approved,Approved', 'gives up: and shows what is saved (' + await bars(page) + ')');
  });
  await run('set all twice', idle, async (page) => {
    T.wait = 700;
    await page.evaluate(() => { window.svTrialSetAllPick('p_t1', 'Kasper Approval'); });
    await sleep(120);
    const one = await bars(page);
    await page.evaluate(() => { window.svTrialSetAllPick('p_t1', 'For SMM Approval'); });
    await sleep(120);
    const two = await bars(page);
    ok(one === 'Kasper Approval,Kasper Approval,Kasper Approval' && two === 'For SMM Approval,For SMM Approval,For SMM Approval', 'set all twice: each press shows at once (' + one + ' then ' + two + ')');
    await till(() => T.done.length === 2, 6000); await sleep(400);
    ok(T.done.map((c) => c.status).join() === 'Kasper Approval,For SMM Approval' && await bars(page) === two, 'set all twice: both are saved, in order (' + T.done.map((c) => c.status).join() + ')');
  });
  await run('end', null, async (page) => {
    T.wait = 1500;
    await page.evaluate(() => { window.svTrialStripAct(null, 'p_t1', 'end', null); });
    await yes(page); await sleep(300);
    const now = await page.evaluate(() => [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .cal-card-status-row')].filter((x) => x.getClientRects().length).map((x) => x.textContent.trim()).join());
    ok(!T.done.length && !/Trial/.test(now) && !/Pick the winner/.test(now), 'end: the trial reads ended at the click (' + now.slice(0, 80) + ')');
    ok(await till(() => T.done.length === 1, 5000) && T.done[0].action === 'trial_end', 'end: and it is saved');
    await sleep(500);
    const row = () => page.evaluate(() => { const c = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((x) => x.offsetParent).pop(); return { plus: !!c.querySelector('.trl-tab-add'), word: (c.querySelector('.trl-word') || {}).textContent || '' }; });
    let r = await row();
    ok(!r.plus && r.word === 'Ended', 'end: no version can be added to an ended trial, and the row says Ended (' + JSON.stringify(r) + ')');
    await page.locator('.cal-card[data-pid="p_t1"] .trl-menu-btn:visible').last().click(); await sleep(300);
    const menu = (await page.locator('.trl-dd .trl-dd-t').allTextContents()).join('|');
    ok(!/Drop Version|Bring back|Make trial/.test(menu) && /Turn off trial reels/.test(menu), 'end: its dropdown offers nothing that an ended trial cannot use (' + menu + ')');
    await page.keyboard.press('Escape');
    // One version left, made by the bot long ago: Ended is what matters, not that the bot was once done.
    T.versions.slice(1).forEach((v) => { v.status = 'dropped'; });
    await page.evaluate(() => { _rsFlags.trq = { all: true }; _trm.p_t1 = { at: Date.now() + 60000, row: { status: 'done', versions: 3, result_link: '' } }; Object.assign(_trlPost('p_t1'), { video_status: 'Approved' }); return _trlFresh(_trlPost('p_t1')).then(() => _trlRepaintField('p_t1')); });
    await sleep(400); r = await row();
    ok(r.word === 'Ended' && await page.evaluate(() => !!_trmState(_trlPost('p_t1'))), 'end: and it says Ended, not Ready, where the bot made the versions (' + JSON.stringify(r) + ')');
  });
  await run('clear', () => { T.versions.forEach((v) => { v.status = v.letter === 'B' ? 'winner' : 'lost'; }); Object.assign(T.sw, { winner_letter: 'B', card_letter: 'B', swap_record: { state: 'done', direction: 'pick', before: { card_letter: 'A' } } }); Object.assign(card, { video_status: 'Posted', graphic_status: 'Posted', caption_status: 'Posted', status: 'Posted' }); }, async (page) => {
    T.wait = 1200;
    await page.evaluate(() => { window.svTrialClear('p_t1'); });
    await yes(page); await sleep(250);
    const word = await page.evaluate(() => { const c = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((x) => x.offsetParent).pop(); return (c.querySelector('.trl-word') || {}).textContent || ''; });
    ok(!T.done.length && word === 'Saving', 'clear: the card says Saving at the click (' + word + ')');
    T.wait = 0;
    ok(await till(() => !T.sw.winner_letter, 9000), 'clear: and the winner is cleared');
  });
  await run('pick stops', null, async (page) => {
    T.fault = (b) => (b.action === 'winner_set' ? 409 : null);
    await page.evaluate(() => { window.svTrialPickV2('p_t1', 'B'); });
    await yes(page);
    ok(await till(async () => (await page.locator('.cal-card[data-pid="p_t1"] .trl-fixbtn:visible').allTextContents()).join() === 'Finish,Put back', 9000), 'pick stops: Finish and Put back at once, not after two minutes');
    T.fault = null; await hide(page);
    await page.locator('.cal-card[data-pid="p_t1"] .trl-fixbtn.primary:visible').last().click();
    ok(await till(() => T.sw.winner_letter === 'B', 6000), 'pick stops: Finish makes Version B the winner');
    ok(new Set(T.calls.filter((c) => c.attempt_id).map((c) => c.attempt_id)).size === 1, 'pick stops: Finish carries on the same attempt');
  });
  await run('finish a drop', () => { idle(); T.stalled = true; T.sw.swap_record = { state: 'pending', direction: 'drop', target: 'B', attempt_id: 'att-fixture0000000001', steps_done: [], before: { card_letter: 'A' } }; }, async (page) => {
    await page.locator('.cal-card[data-pid="p_t1"] .trl-fixbtn.primary:visible').last().click();
    await till(() => T.done.some((c) => /swap_finish|winner_set/.test(c.action)), 6000);
    ok(T.done.map((c) => c.action).join() === 'swap_step,swap_step,swap_finish', 'finish a drop: it is finished as a drop (' + T.done.map((c) => c.action).join() + ')');
  });
  await run('double pick', null, async (page) => {
    T.wait = 250;
    await page.evaluate(() => { window.svTrialPickV2('p_t1', 'C'); });
    await yes(page);
    await page.evaluate(() => { window.svTrialPickV2('p_t1', 'B'); });
    await yes(page);
    ok(await till(() => T.sw.winner_letter === 'C', 9000), 'double pick: the first one stands');
    await sleep(800);
    ok(writes('swap_begin').length === 1, 'double pick: the second click while it runs does nothing (' + writes('swap_begin').length + ')');
  });
  await run('one version', () => { idle(); T.versions.length = 1; }, async (page) => {
    await page.evaluate(() => { window._calStatusPick('p_t1', 'Kasper Approval', 'video'); });
    ok(await till(() => T.calls.some((c) => c.action === 'read' && c.settle === true && c.post_id === 'p_t1'), 8000), 'one version: after a pick on the card\'s own pill the function carries it to the version at once');
  });
  await run('past Alfred', () => { idle(); T.alfred = true; }, async (page) => {
    await page.evaluate(() => { _syncviewStaffIdentityForHeaders = () => ({ role: 'smm' }); window.svTrialPartPick('p_t1', 'B', 'video', 'Kasper Approval'); });
    await page.waitForSelector('#confirmOverlay.active', { timeout: 5000 });
    const box = await said(page);
    ok(/Alfred reviews this first/.test(box) && /Send to Kasper anyway/.test(box), 'past Alfred: an SMM is asked first (' + box.slice(0, 60) + ')');
    await page.evaluate(() => dismissConfirm()); await sleep(400);
    ok(!writes('version_status_set').length, 'past Alfred: Cancel saves nothing');
    await page.evaluate(() => { window.svTrialPartPick('p_t1', 'B', 'video', 'Kasper Approval'); });
    await yes(page);
    ok(await till(() => T.done.some((c) => c.letter === 'B' && c.part === 'video' && c.status === 'Kasper Approval'), 5000), 'past Alfred: Send to Kasper anyway saves that press');
    ok(writes('version_status_set').length === 1, 'past Alfred: once');
  });
  ok(!errs.length, 'no page errors (' + errs.slice(0, 3).join(' | ') + ')');
  await S.close();
  console.log(`\ntrial-press-kept-browser: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
