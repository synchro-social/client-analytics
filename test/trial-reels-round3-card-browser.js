'use strict';
/*
 * TRIAL REELS, THE OWNER'S THIRD ROUND ON THE STAFF CARD (session Trials, 2026-10-28), in a real browser, fully offline.
 * Sidney, from the test client's card versions list:
 *   1. "if a client does something on the trial, like approves, it shows immediately on the calendar": the card listens
 *      to trial-reels' broadcast for its client and reads that one card again at once (under 2 s), not on the 30 s list.
 *   2. Each version row says its state ("approved" on A and B, not blank), with who said it per stage in its hover.
 *   3. "Client passed" reads "Client dropped".
 *   4. No "Posted as trial reels? Start the 24 h" link: the trial starts when the card is Posted.
 *   5. The state labels are small tags with a small radius, not pills.
 *   6. The "Video E  Paste the Frame.io link" row is a minimal "+ Add version" that opens the paste field.
 *   7. The row's pencil, then Escape, drew the whole versions list twice for a moment.
 *   Follow-up (Trialtest's live walk): a version dropped before its link was pasted shows no paste placeholder.
 * At 1440 and 390, light and dark. TRIAL_R3_SHOTS=<dir> writes screenshots (fictional data only).
 */
const path = require('path');
const fs = require('fs');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');

const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const CORS = { 'access-control-allow-origin': '*' };
const LINK = l => 'https://f.io/fixture-round3-' + l.toLowerCase();
const SHOTS = process.env.TRIAL_R3_SHOTS || '';

(async () => {
  const L = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'logic.mjs'));
  const S = await createEnv();
  const card = S.card('p_t1');
  const vid = S.deliv.find(d => d.id === 'del_vid_1');
  const T = { calls: [] };
  const reset = () => {
    T.versions = ['A', 'B', 'C', 'D'].map((l, i) => ({ id: 'v' + l, letter: l, status: ['waiting', 'waiting', 'waiting', 'dropped'][i],
      frame_url: LINK(l), revision: 0, smm_ok_at: '2026-10-28T08:00:00.000Z', kasper_ok_at: '2026-10-28T08:05:00.000Z', updated_at: '2026-10-28T09:00:00.000Z', post_id: 'p_t1' }));
    // D was dropped before anyone pasted its link (Trialtest, 2026-10-28): its row shows no paste placeholder.
    T.versions[3].frame_url = '';
    T.calls = [];
    vid.file_url = LINK('A'); card.asset_url = LINK('A'); card.thumbnail_url = 'https://f.io/fixture-round3-thumb';
  };
  await S.ctx.route('**/rest/v1/syncview_runtime_flags*', route => {
    const u = new URL(route.request().url());
    const raw = u.searchParams.get('key') || '';
    const keys = /^in\.\(/.test(raw) ? raw.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') : [raw.replace(/^eq\./, '')];
    const rows = keys.filter(k => k !== 'client_comment_gateway_enabled' && k !== 'calendar_card_write_clients').map(k => ({ key: k,
      value: k === 'trial_reels_switch_staff' ? { all: true } : k === 'trial_reels_pages' ? { clients: ['fixtureclient'] } : k === 'prod_authority' ? { ...S.authority } : /_clients$/.test(k) ? { clients: ['fixtureclient'] } : { enabled: false } }));
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(rows) });
  });
  await S.ctx.route('**/functions/v1/trial-reels', async route => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const b = JSON.parse(r.postData() || '{}');
    T.calls.push(b);
    const shape = () => Object.assign({ enabled: true, winner_letter: null }, L.readShape(T.versions, { client: false, mainLink: String(vid.file_url || ''), cardStatus: card.video_status }));
    const reply = obj => route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(obj) }).catch(() => {});
    if (b.action === 'list') return reply({ ok: true, cards: { p_t1: shape() } });
    if (b.action === 'version_new_cut') {
      const res = L.newCutPatch(T.versions, b.letter);
      if (res.error) return reply({ ok: false, error: res.error });
      Object.assign(T.versions.find(v => v.letter === b.letter), res.patch);
      return reply(Object.assign({ ok: true }, shape()));
    }
    // The sharing check (probe: true), as Production's Assets ask it: T.dead names the letters whose link is gone.
    if (b.action === 'read' && b.probe) return reply(Object.assign({ ok: true }, shape(), { link_states: Object.fromEntries(T.versions.map(v => [v.letter, { state: (T.dead || []).includes(v.letter) ? 'expired' : 'available', http_status: (T.dead || []).includes(v.letter) ? 404 : 200 }])) }));
    if (b.action === 'read') {
      // A read of a Posted card starts its approved versions, as trial-reels does (the 30 s list is still the stale one).
      if (T.startOnRead && card.video_status === 'Posted') (L.trialPatches(T.versions, Date.now()).patches || []).forEach(p => Object.assign(T.versions.find(v => v.id === p.id), p.patch));
      return reply(Object.assign({ ok: true }, shape()));
    }
    // A new version, as the function adds it; T.addDelay holds the answer (a slow line).
    if (b.action === 'version_add') {
      if (T.addDelay) await sleep(T.addDelay);
      const res = L.addVersion(T.versions, b.link, String(vid.file_url || ''));
      if (res.error) return reply({ ok: false, error: res.error });
      T.versions.push({ id: 'v' + res.letter, letter: res.letter, status: 'waiting', frame_url: res.link, revision: 0, updated_at: new Date().toISOString(), post_id: 'p_t1' });
      return reply(Object.assign({ ok: true }, shape()));
    }
    return reply({ ok: false, error: 'unknown_action' });
  });

  // The video viewer: every version plays the fixture's vertical clip (a reel), as Frame.io's 9:16 cuts do.
  const VCLIP = fs.readFileSync(path.join(__dirname, 'fixtures', 'frameio-viewer-clip-vertical.webm'));
  const MEDIA = 'https://media.fixture.test/clip-vertical.webm';
  await S.ctx.route('**/functions/v1/frameio-view*', async route => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    // A beat before each answer, as live: the player waits for the address of the version picked.
    await sleep(400);
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({
      ok: true, video: { url: MEDIA, renditions: { efficient: MEDIA, high_quality: MEDIA, original: MEDIA }, expires_at: new Date(Date.now() + 3600000).toISOString(), name: 'Fixture clip.webm', file_id: 'f1', duration_seconds: 12, fps: 24 },
      comments: [], comments_error: '', open_url: 'https://next.frame.io/share/00000000-0000-4000-8000-000000000001', fetched_at: new Date().toISOString() }) });
  });
  await S.ctx.route('https://media.fixture.test/**', route => route.fulfill({ status: 200, headers: Object.assign({ 'accept-ranges': 'bytes' }, CORS), contentType: 'video/webm', body: VCLIP }));
  const shot = async (page, name) => {
    if (!SHOTS) return;
    fs.mkdirSync(SHOTS, { recursive: true });
    const c = await page.$('#calView .cal-card .cal-link-post');
    const box = c && await c.evaluate(n => { const k = n.closest('.cal-card') || n; const r = k.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
    if (box && box.width) await page.screenshot({ path: path.join(SHOTS, name + '.png'), clip: { x: Math.max(0, box.x - 8), y: Math.max(0, box.y - 8), width: box.width + 16, height: Math.min(900, box.height + 16) } });
  };
  const open = async (w, h, theme) => {
    const page = await S.newPage();
    await page.setViewportSize({ width: w, height: h });
    await page.addInitScript(t => { try { localStorage.setItem('syncview_theme', t); } catch (e) {} }, theme);
    await S.openCalendar(page);
    await page.evaluate(t => document.documentElement.setAttribute('data-theme', t), theme);
    if (w < 600) { await page.getByText(card.name).first().click(); await sleep(1000); }
    await sleep(1500);
    return page;
  };

  const state = page => page.evaluate(() => { const s = [...document.querySelectorAll('.cal-link-post.trl-main')].find(n => n.offsetParent); return s ? s.innerText.replace(/\s+/g, ' ').trim() : ''; });
  const rowsOf = page => page.evaluate(() => [...document.querySelectorAll('.trl-list .trl-v')].filter(n => n.offsetParent).map(n => {
    const lab = n.querySelector('.trl-lab, .sv-dropped-note');
    return { t: n.innerText.replace(/\s+/g, ' ').trim(), lab: lab ? lab.textContent.trim() : '', title: lab ? lab.getAttribute('data-tip') || '' : '',  // the pill's hover text sits in data-tip since OPEN_REPAIRS 686
      radius: lab ? parseFloat(getComputedStyle(lab).borderTopLeftRadius) : 0, add: n.classList.contains('trl-add') };
  }));
  const lists = page => page.evaluate(() => { const c = [...document.querySelectorAll('#calView .cal-card')].find(n => n.offsetParent && n.querySelector('.cal-link-post.trl-main')); return c ? c.querySelectorAll('.trl-list').length : -1; });
  const openList = async page => { if (!(await page.$('.trl-list'))) { await page.click('.cal-link-post .trl-chev'); await sleep(300); } };

  try {
    for (const [w, h, label] of [[1440, 900, 'desktop'], [390, 844, 'phone']].filter(x => !process.env.TRL_ONLY || x[2] === process.env.TRL_ONLY)) {
      for (const theme of ['light', 'dark']) {
        const tag = label + ' ' + theme;
        reset();
        // Sidney's card: A and B approved, C waiting, D dropped by the team, E with no link yet... and a client drop on C.
        Object.assign(T.versions[0], { status: 'approved', client_ok_at: '2026-10-28T10:00:00.000Z' });
        Object.assign(T.versions[1], { status: 'approved', client_ok_at: '2026-10-28T10:01:00.000Z' });
        Object.assign(T.versions[2], { client_pass_at: '2026-10-28T10:02:00.000Z' });
        const page = await open(w, h, theme);
        await openList(page);
        // ---- 2, 3, 5: each row says its state, "Client dropped", small tags ----
        let R = await rowsOf(page);
        const A = R.find(r => /^Video A/.test(r.t)), B = R.find(r => /^Video B/.test(r.t)), C = R.find(r => /^Video C/.test(r.t));
        ok(A && A.lab === 'approved' && B && B.lab === 'approved', `${tag}: A and B say "approved" (${A && A.lab} | ${B && B.lab})`);
        ok(A && /SMM: approved/.test(A.title) && /Kasper: approved/.test(A.title) && /Client: approved/.test(A.title), `${tag}: A's hover says who approved, per stage ("${A && A.title}")`);
        ok(C && C.lab === 'Client dropped' && !/passed/i.test(await page.evaluate(() => document.querySelector('.trl-list').innerText)), `${tag}: C says "Client dropped", never "passed" (${C && C.lab})`);
        ok(R.filter(r => r.lab && r.lab !== 'dropped').every(r => r.radius > 0 && r.radius <= 6), `${tag}: the state tags have a small radius, not a pill (${R.map(r => r.radius).join(',')})`);
        const D = R.find(r => /^Video D/.test(r.t));
        ok(D && /dropped/.test(D.t) && !/Paste the Frame\.io link/.test(D.t) && await page.evaluate(() => ![...document.querySelectorAll('.trl-list .trl-v')].some(n => /^Video D/.test(n.innerText.trim()) && n.querySelector('.trl-paste'))), `${tag}: a dropped version with no link shows no paste placeholder ("${D && D.t}")`);
        // ---- 4: no start link ----
        ok(!/Posted as trial reels|Start the 24 h/i.test(await page.evaluate(() => document.querySelector('.trl-list').innerText)) && !(await page.$('.trl-start')), `${tag}: no "Posted as trial reels? Start the 24 h" link`);
        // ---- 6: "+ Add version" ----
        const add = R.find(r => r.add);
        ok(add && /^\+ ?Add version$/.test(add.t) && !/Paste the Frame\.io link|Video E/.test(add.t), `${tag}: the add row is a minimal "+ Add version" (${add && add.t})`);
        await page.click('.trl-list .trl-add button');
        await sleep(250);
        ok(!!(await page.$('.trl-list .trl-add .trl-link-input')) && await page.evaluate(() => document.activeElement && document.activeElement.classList.contains('trl-link-input')), `${tag}: pressing it opens the paste field, focused`);
        // Trialeyes E3 (2026-10-29): a link the page refuses says why under its field and keeps the text; one sentence
        // for plain text and another site alike; never a dialog.
        const addErr = () => page.evaluate(() => {
          const i = document.querySelector('.trl-list .trl-add .trl-link-input'), e = document.querySelector('.trl-list .trl-link-err');
          const o = document.getElementById('confirmOverlay');
          return { val: i ? i.value : null, focused: document.activeElement === i, err: e ? e.textContent.trim() : '', invalid: i ? i.getAttribute('aria-invalid') : null,
            modal: !!(o && o.classList.contains('active')), wide: document.documentElement.scrollWidth > window.innerWidth + 1 };
        });
        const sentence = 'Paste a Frame.io, Google Drive or Dropbox link to the video.';
        for (const [typed, want] of [['not a link at all', sentence], ['https://www.youtube.com/watch?v=fixture', sentence], [LINK('A'), 'Another version already has this link. Each version needs its own.']]) {
          await page.fill('.trl-list .trl-add .trl-link-input', typed);
          await page.keyboard.press('Enter');
          await sleep(300);
          const e = await addErr();
          ok(e.val === typed && e.err === want && e.invalid === 'true' && e.focused && !e.modal && !e.wide, `${tag}: "${typed.slice(0, 24)}" is refused under the field, the text kept, no dialog (${JSON.stringify(e)})`);
        }
        await shot(page, 'r3-add-refused-' + label + '-' + theme);
        // A click away keeps the field, its text and its reason; Escape then closes it.
        await page.mouse.click(3, h - 3);
        await sleep(300);
        let e2 = await addErr();
        ok(e2.val === LINK('A') && /Another version/.test(e2.err) && !e2.modal, `${tag}: a click away keeps the refused link and its reason (${JSON.stringify(e2)})`);
        await page.click('.trl-list .trl-add .trl-link-input');
        await page.keyboard.press('Escape');
        await sleep(250);
        e2 = await addErr();
        ok(e2.val === null && !e2.err && !!(await page.$('.trl-list .trl-add .trl-addbtn')), `${tag}: Escape closes it and "+ Add version" is back`);
        await shot(page, 'r3-card-' + label + '-' + theme);
        // ---- 7: the row's pencil, then Escape: one list, never two ----
        // Escape and a click away, three times over (the Supervisor's ask): the list never doubles.
        await page.evaluate(() => { window.__lists = []; const step = () => { const c = [...document.querySelectorAll('#calView .cal-card')].find(n => n.offsetParent && n.querySelector('.cal-link-post.trl-main')); window.__lists.push(c ? c.querySelectorAll('.trl-list').length : -1); if (window.__lists.length < 400) requestAnimationFrame(step); }; requestAnimationFrame(step); });
        const leaves = [];
        for (const how of ['Escape', 'click away', 'Escape', 'click away', 'Escape', 'click away']) {
          await page.click('#calView .cal-card .cal-link-post.trl-main .cal-link-edit');
          await sleep(200);
          if (how === 'Escape') await page.keyboard.press('Escape');
          else await page.mouse.click(3, h - 3);
          await sleep(600);
          leaves.push(how + '=' + await lists(page));
        }
        await sleep(600);
        const seen = await page.evaluate(() => window.__lists || []);
        ok(seen.length > 20 && seen.every(n => n === 1) && leaves.every(x => /=1$/.test(x)), `${tag}: the pencil then Escape or a click away, three times each, keep exactly one versions list on every frame (${[...new Set(seen)].join(',')}; ${leaves.join(' ')})`);
        // ---- 1: a client's answer shows on the open card at once (the trial-reels broadcast) ----
        if (theme === 'light') {
          const subscribed = await page.evaluate(() => (window.__rtChannels || []).some(c => c.name === 'trial-reels'));
          ok(subscribed, `${tag}: the card listens on the one trial-reels channel`);
          Object.assign(T.versions[2], { client_pass_at: null, status: 'approved', client_ok_at: new Date().toISOString(), updated_at: new Date().toISOString() });
          // The broadcast carries only the first 12 hex of sha256(post_id): no client, no card id.
          const h = require('crypto').createHash('sha256').update('p_t1').digest('hex').slice(0, 12);
          // Another card's change first: no read.
          const c0 = T.calls.length;
          await page.evaluate(() => (window.__rtChannels || []).filter(c => c.name === 'trial-reels').forEach(c => c._cbs.forEach(x => { try { x.cb({ event: 'changed', payload: { h: '0123456789ab' } }); } catch (e) {} })));
          await sleep(500);
          ok(T.calls.length === c0, `${tag}: another card's change reads nothing`);
          const t0 = Date.now();
          await page.evaluate(hh => (window.__rtChannels || []).filter(c => c.name === 'trial-reels').forEach(c => c._cbs.forEach(x => { try { x.cb({ event: 'changed', payload: { h: hh } }); } catch (e) {} })), h);
          await page.waitForFunction(() => { const s = [...document.querySelectorAll('.cal-link-post.trl-main')].find(n => n.offsetParent); return s && /3\/3/.test(s.innerText); }, null, { timeout: 5000, polling: 50 }).catch(() => {});
          const ms = Date.now() - t0;
          ok(ms < 2000 && /3\/3/.test(await state(page)), `${tag}: the client's approve on C shows on the card in ${ms} ms (under 2 s): "${await state(page)}"`);
          ok(T.calls.slice(-3).some(c => c.action === 'read' && c.post_id === 'p_t1'), `${tag}: it reads only that card (no client-wide list)`);
        }
        if (page.errors.length) console.log('page errors', tag, page.errors);
        ok(!page.errors.length, `${tag}: no page errors`);
        await page.close();
      }
    }
    // Trialeyes E2 (2026-10-29): a waiting version says how far it got, never the grey "waiting" of one nobody saw.
    for (const theme of ['light', 'dark'].filter(() => !process.env.TRL_ONLY || process.env.TRL_ONLY === 'desktop')) {
      reset();
      Object.assign(T.versions[0], { kasper_ok_at: null });                      // A: the SMM said yes
      Object.assign(T.versions[2], { smm_ok_at: null, kasper_ok_at: null });   // C: nobody has looked yet
      const page = await open(1440, 900, theme);
      await openList(page);
      const R = await rowsOf(page);
      const lab = l => (R.find(r => new RegExp('^Video ' + l).test(r.t)) || {}).lab;
      const col = await page.evaluate(() => [...document.querySelectorAll('.trl-list .trl-v .trl-lab')].map(n => n.textContent.trim() + '=' + getComputedStyle(n).backgroundColor));
      const bg = t => (col.find(c => c.startsWith(t + '=')) || '').split('=')[1];
      // Per-version routing (Sidney, 2026-10-29): the one nobody has looked at yet is "with SMM".
      ok(lab('A') === 'with Kasper' && lab('B') === 'with client' && lab('C') === 'with SMM', `stages ${theme}: A says "with Kasper", B "with client", C "with SMM" (${lab('A')} | ${lab('B')} | ${lab('C')})`);
      ok(bg('with Kasper') && bg('with SMM') && new Set([bg('with Kasper'), bg('with client'), bg('with SMM')]).size === 3, `stages ${theme}: each has its own colour (${col.join(' | ')})`);
      ok(/SMM: approved · Kasper: waiting/.test((R.find(r => /^Video A/.test(r.t)) || {}).dataset?.tip || ''), `stages ${theme}: A's hover still says who said what`);
      await shot(page, 'r3-stages-' + theme);
      await page.close();
    }
    // The owner's choice (a), 2026-10-29 (OPEN_REPAIRS 587): a card waits in Tweaks Needed only while a change is open.
    // "New cut ready" on the last one sends the card back to For SMM Approval (today's status pick); with another change
    // still open, the card stays.
    for (const other of [false, true].filter(() => !process.env.TRL_ONLY || process.env.TRL_ONLY === 'desktop')) {
      reset();
      Object.assign(T.versions[0], { status: 'approved', client_ok_at: '2026-10-29T01:00:00.000Z' });
      Object.assign(T.versions[1], other ? { status: 'change asked', change_by: 'client', change_note: 'Fictional note B' } : { status: 'approved', client_ok_at: '2026-10-29T01:00:00.000Z' });
      Object.assign(T.versions[2], { status: 'change asked', change_by: 'client', change_note: 'Fictional note C' });
      card.video_status = 'Tweaks Needed'; vid.status = 'tweak';
      const page = await open(1440, 900, 'light');
      await openList(page);
      const u0 = S.upserts.length;
      const row = await page.$$('.trl-list .trl-v');
      await row[2].hover();
      await page.click('.trl-list .trl-v:nth-child(3) .trl-ico[data-tip="New cut ready"]');
      await page.waitForFunction(() => true, null, { timeout: 100 }).catch(() => {});
      await sleep(2500);
      const moved = S.upserts.slice(u0).some(u => u.post && u.post.video_status === 'For SMM Approval') || vid.status === 'smm_approval';
      if (!other) ok(T.versions[2].status === 'waiting' && moved, `new cut: the last open change's new cut sends the card back to For SMM Approval (deliverable ${vid.status})`);
      else ok(T.versions[2].status === 'waiting' && !moved, `new cut: with B's change still open, C's new cut leaves the card in Tweaks Needed (deliverable ${vid.status})`);
      card.video_status = 'For SMM Approval'; vid.status = 'smm_approval';
      await page.close();
    }
    // Trialeyes E4 (2026-10-29): a dead Frame.io link is said on its row once checked, not only by the player later.
    if (!process.env.TRL_ONLY || process.env.TRL_ONLY === 'desktop') {
      reset();
      T.dead = ['B'];
      const page = await open(1440, 900, 'light');
      await openList(page);
      await page.waitForFunction(() => [...document.querySelectorAll('.trl-list .trl-v .trl-lab')].some(n => n.textContent.trim() === 'link not found'), null, { timeout: 5000 }).catch(() => {});
      const R = await rowsOf(page);
      const lab = l => (R.find(r => new RegExp('^Video ' + l).test(r.t)) || {}).lab;
      ok(lab('B') === 'link not found' && lab('A') === 'with client' && T.calls.some(c => c.action === 'read' && c.probe === true && c.post_id === 'p_t1'), `dead link: B says "link not found", A keeps its state, after one sharing check of the card (${lab('A')} | ${lab('B')})`);
      ok(/does not open a video/.test((R.find(r => /^Video B/.test(r.t)) || {}).dataset?.tip || ''), 'dead link: its hover says what to do');
      const n = T.calls.filter(c => c.probe).length;
      await page.click('.cal-link-post .trl-chev'); await sleep(200); await page.click('.cal-link-post .trl-chev'); await sleep(400);
      ok(T.calls.filter(c => c.probe).length === n, `dead link: closing and opening the list again checks nothing more (${T.calls.filter(c => c.probe).length - n} more)`);
      T.dead = [];
      await page.close();
    }
    // No coloured left-edge highlight anywhere (Sidney's rule; Trialtest, live on PR 2452: the opened list had a pink
    // bar down its left side).
    for (const w of [1440, 390].filter(() => !process.env.TRL_ONLY || process.env.TRL_ONLY === 'desktop')) {
      reset();
      const page = await open(w, 844, 'light');
      await openList(page);
      const edge = await page.evaluate(() => [...document.querySelectorAll('.trl-list, .trl-list *')].filter(n => n.offsetParent).map(n => {
        const cs = getComputedStyle(n);
        return { c: n.className, w: parseFloat(cs.borderLeftWidth) || 0, s: cs.borderLeftStyle, r: parseFloat(cs.borderRightWidth) || 0 };
      }).filter(x => x.w >= 2 && x.s !== 'none' && x.r < 1).map(x => x.c));
      ok(!edge.length, `${w}: the opened version list has no coloured left edge (${edge.join(' | ') || 'none'})`);
      await page.close();
    }

    // Trialtest via the Supervisor (2026-10-29, held nit): at 390 the collapsed row "0/2 approved · 1 dropped by the
    // client" was cut to "0/2 approved · 1 d…" beside the switch. Every word shows, on a second line if it must.
    for (const w of [390, 1440].filter(() => !process.env.TRL_ONLY || process.env.TRL_ONLY === 'desktop')) {
      reset();
      Object.assign(T.versions[2], { client_pass_at: '2026-10-29T01:05:00.000Z' });
      const page = await open(w, 844, 'light');
      const st = await page.evaluate(() => {
        const n = [...document.querySelectorAll('.cal-link-post .trl-state')].filter(x => x.offsetParent).pop();
        if (!n) return null;
        // The label around it clips (overflow hidden), so the words must fit inside the label, not only inside the row.
        const row = n.closest('.cal-link-label');
        const cut = [row, n, ...n.querySelectorAll('*')].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 1).length;
        const r = n.getBoundingClientRect(), rr = row.getBoundingClientRect();
        const lh = parseFloat(getComputedStyle(n).lineHeight) || parseFloat(getComputedStyle(n).fontSize) * 1.2;
        return { t: n.innerText.replace(/\s+/g, ' ').trim(), cut, inside: r.right <= rr.right + 1 && r.left >= rr.left - 1, rowCut: row.scrollWidth > row.clientWidth + 1,
          lines: Math.round(r.height / lh), title: (n.closest('[data-tip]') || {}).dataset?.tip || '', aria: (n.closest('button') || {}).getAttribute ? n.closest('button').getAttribute('aria-label') || '' : '' };
      });
      ok(st && /0\/2/.test(st.t) && /1 (dropped|dropped by the client)$/.test(st.t) && !st.cut && st.inside && !st.rowCut,
        `${w}: the collapsed row says the client's drop, none of it cut (${JSON.stringify(st)})`);
      // Trialtest, live on PR 2452 (the Supervisor: one line at 390): the long form wrapped to three lines; a narrow row
      // says "0/2 · 1 dropped" on one line, and the whole phrase stays in its tooltip and accessible name.
      ok(st && st.lines === 1, `${w}: the client's drop stays on one line (${st && st.lines} lines: "${st && st.t}")`);
      ok(st && /0 of 2 approved, 1 dropped by the client/.test(st.title) && /0 of 2 approved, 1 dropped by the client/.test(st.aria),
        `${w}: the tooltip and the accessible name keep the whole phrase ("${st && st.title}" | "${st && st.aria}")`);
      await shot(page, 'r3-collapsed-drop-' + w);
      await page.close();
    }

    // Trialtest, live on #2444 (390): a version the client dropped keeps "Client dropped" when its link check fails, never
    // "no access" (the team takes it off the card either way).
    for (const w of [1440, 390].filter(() => !process.env.TRL_ONLY || process.env.TRL_ONLY === 'desktop')) {
      reset();
      Object.assign(T.versions[1], { client_pass_at: '2026-10-29T01:05:00.000Z' });
      T.dead = ['B'];
      const page = await open(w, 900, 'light');
      await openList(page);
      await page.waitForFunction(() => true, null, { timeout: 100 }).catch(() => {});
      await sleep(1200);
      const R = await rowsOf(page);
      const lab = l => (R.find(r => new RegExp('^Video ' + l).test(r.t)) || {}).lab;
      ok(lab('B') === 'Client dropped' && T.calls.some(c => c.probe), `dead link ${w}: a client-dropped version keeps "Client dropped" after the link check (${lab('B')})`);
      T.dead = [];
      await page.close();
    }
    // Trialeyes E7, E8, E9 (2026-10-29): the counts agree, a client drop shows on the collapsed row, a new version says
    // "saving…" until the server has it, and leaving the page while it is unsaved asks first.
    if (!process.env.TRL_ONLY || process.env.TRL_ONLY === 'desktop') {
      reset();
      Object.assign(T.versions[0], { status: 'approved', client_ok_at: '2026-10-29T01:00:00.000Z' });   // A approved
      Object.assign(T.versions[1], { client_pass_at: '2026-10-29T01:05:00.000Z' });                      // B: the client's "Not this one"
      Object.assign(T.versions[2], { status: 'dropped' });                                                 // C dropped by the team
      const page = await open(1440, 900, 'light');
      const row = await state(page);
      ok(/Video · 2\b/.test(row) && /1\/1\b/.test(row) && /1 dropped\b/.test(row) && /1 of 1 approved, 1 dropped by the client/.test(await page.evaluate(() => (document.querySelector('.cal-link-post.trl-main .cal-link-pill-open') || {}).dataset?.tip || '')), `counts: the collapsed row counts the live versions on both sides and says the client's drop ("${row}")`);
      await openList(page);
      T.addDelay = 1500;
      await page.click('.trl-list .trl-add button');
      await sleep(200);
      await page.fill('.trl-list .trl-add .trl-link-input', LINK('E'));
      await page.keyboard.press('Enter');
      await sleep(300);
      const saving = (await rowsOf(page)).find(r => /^Video E/.test(r.t));
      ok(saving && saving.lab === 'saving…', `saving: the new version says "saving…" while the server takes it (${saving && saving.lab})`);
      let asked = '';
      page.once('dialog', d => { asked = d.type(); d.dismiss().catch(() => {}); });
      await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); window.__blocked = e.defaultPrevented; });
      ok(await page.evaluate(() => window.__blocked), 'saving: leaving the page while it is unsaved asks first (beforeunload is held)');
      await sleep(1800);
      const done = (await rowsOf(page)).find(r => /^Video E/.test(r.t));
      ok(done && done.lab !== 'saving…' && T.versions.some(v => v.letter === 'E'), `saving: once saved it says its state (${done && done.lab})`);
      ok(!(await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })), 'saving: once saved, leaving asks nothing');
      T.addDelay = 0;
      await page.close();
    }
    // chart.js (loaded async from the same CDN as the realtime library on every page) lands after the card joined the
    // trial-reels channel, as on a slow first boot on CI (#2418): the card still hears a client's change.
    if (!process.env.TRL_ONLY || process.env.TRL_ONLY === 'desktop') {
      reset();
      let release; const late = new Promise(r => { release = r; });
      const hold = async route => { await late; return route.fallback(); };
      await S.ctx.route('**/chart.js@*/**', hold);
      const page = await open(1440, 900, 'light');
      await openList(page);
      await page.waitForFunction(() => (window.__rtChannels || []).some(c => c.name === 'trial-reels'), null, { timeout: 8000, polling: 100 }).catch(() => {});
      release();
      await page.waitForFunction(() => typeof window.Chart !== 'undefined' || (document.querySelectorAll('script[src*="chart.js"]').length && performance.getEntriesByType('resource').some(e => /chart\.js@/.test(e.name))), null, { timeout: 8000 }).catch(() => {});
      await sleep(500);
      const kept = await page.evaluate(() => (window.__rtChannels || []).some(c => c.name === 'trial-reels'));
      ok(kept, 'late chart.js: the card still listens on the trial-reels channel after the CDN\'s other script lands');
      await S.ctx.unroute('**/chart.js@*/**', hold);
      await page.close();
    }
    // Trialeyes E15 (2026-10-29): a card just set to Posted reads itself again at once, so "On trial" shows without
    // waiting for the next 30 s list.
    if (!process.env.TRL_ONLY || process.env.TRL_ONLY === 'desktop') {
      reset();
      T.versions.forEach((v, i) => { if (i < 3) Object.assign(v, { status: 'approved', client_ok_at: '2026-10-28T10:00:00.000Z' }); });
      const was = card.video_status;
      card.video_status = 'Posted'; T.startOnRead = true;
      const t0 = Date.now();
      const page = await open(1440, 900, 'light');
      await page.waitForFunction(() => { const s = [...document.querySelectorAll('.cal-link-post.trl-main')].find(n => n.offsetParent); return s && /On trial/.test(s.innerText); }, null, { timeout: 8000, polling: 100 }).catch(() => {});
      const st = await state(page);
      ok(/On trial/.test(st) && Date.now() - t0 < 12000, `Posted card: "On trial" shows straight after Posted, not on the next 30 s list ("${st}")`);
      ok(T.calls.some(c => c.action === 'read' && c.post_id === 'p_t1'), 'Posted card: it reads that one card again');
      const n = T.calls.filter(c => c.action === 'read').length;
      await sleep(1500);
      ok(T.calls.filter(c => c.action === 'read').length === n, `Posted card: one re-read, not a loop (${n} then ${T.calls.filter(c => c.action === 'read').length})`);
      card.video_status = was; T.startOnRead = false;
      await page.close();
    }
  } catch (e) {
    failures.push('threw: ' + (e && e.stack || e));
    console.error(e);
  } finally {
    await S.close();
  }
  console.log(`trial-reels-round3-card-browser: ${passed} checks passed` + (failures.length ? `, ${failures.length} FAILED` : ''));
  process.exit(failures.length ? 1 : 0);
})();
