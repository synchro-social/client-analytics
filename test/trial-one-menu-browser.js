'use strict';
/*
 * THE ONE TRIAL DROPDOWN (Sidney, 7 and 21 Dec 2026), IN A REAL BROWSER, fully offline. Everything about trials that is
 * not on the card itself is behind one arrow in the Video row, on every card, in the Thumbnail arrow's kind of dropdown:
 * the trial's steps, trial only, drop a version, turn trial reels on or off. Nothing opens a popup to hold one switch,
 * and a trial never makes a card taller.
 * TRIAL_MENU_SHOTS=<dir> writes screenshots (fictional data only).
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
    console.log('trial-one-menu-browser: ' + ENGINE + ' could not start here; skipped'); process.exit(process.env.TRIAL_TABS_REQUIRE_WEBKIT === '1' ? 1 : 0);
  }
  const card = S.card('p_t1');
  const vid = S.deliv.find((d) => d.id === 'del_vid_1');
  const iso = (days) => { const d = new Date(Date.now() + days * 86400000); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const T0 = '2026-11-10T10:00:00.000Z';
  const T = { versions: [], sw: {}, calls: [] };
  const okP = () => Object.assign(V.emptyPart(), { smm_ok_at: T0, kasper_ok_at: T0, client_ok_at: T0 });
  const fresh = () => {
    T.versions = ['A', 'B', 'C'].map((l) => ({ id: 'v' + l, letter: l, status: 'waiting', frame_url: LINK(l), revision: 0, updated_at: T0, post_id: 'p_t1',
      thumbnail_url: null, caption: l === 'B' ? 'Version B words, fixture.' : null, cta: null, client_pass_at: null, trial_ends_at: null,
      parts: { video: okP(), thumbnail: okP(), caption: l === 'B' ? V.emptyPart() : okP() } }));
    T.versions.forEach((v) => { v.status = V.statusFromParts(v, T.versions, { cardLetter: 'A' }); });
    T.sw = { enabled: true, rules: 'v2', card_letter: 'A', scheduled_at: null, trial_closed_at: null, winner_letter: null };
    T.calls = [];
    Object.assign(card, { video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved', status: 'Approved', scheduled_date: iso(5),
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
    const reply = (obj, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(obj) });
    // As the function reads them (index.ts versionsSeen): no thumbnail on the post, and the client skipped on Trial only.
    const plain = V.skipUnusedThumbnail(T.versions, card, 'A'), vs = [...(T.sw.trial_only ? V.skipClientStep(plain, '') : plain)];
    const current = () => Object.fromEntries(vs.map((v) => [v.letter, V.currentValues(v, vs, { card: cardF(), cardLetter: 'A', mainLink: mainLink() })]));
    const shape = () => {
      const base = L.readShape(vs, { client: false, mainLink: mainLink(), cardStatus: null, card: cardF() });
      const out = V.readShapeV2(base, vs, { client: false, cardLetter: 'A', card: cardF(), mainLink: mainLink() });
      return Object.assign({ enabled: true, winner_letter: null }, out, { scheduled: V.isScheduled(T.sw, card), gate: V.gate(vs, { cardLetter: 'A', current: current() }),
        scheduled_at: T.sw.scheduled_at, trial_closed: false, start_on: true, trial_only: T.sw.trial_only === true, enabled: T.sw.enabled !== false });
    };
    // The answer to a write is read back from the rows as they are now.
    const again = async () => { const p2 = V.skipUnusedThumbnail(T.versions, card, 'A'); vs.splice(0, vs.length, ...(T.sw.trial_only ? V.skipClientStep(p2, '') : p2)); return shape(); };
    if (b.action === 'list') return reply({ ok: true, cards: T.sw.enabled === false ? {} : { p_t1: shape() } });
    if (b.action === 'feed_set') { T.sw.trial_only = b.trial_only === true; return reply({ ok: true, trial_only: T.sw.trial_only }); }
    if (b.action === 'switch_set') { T.sw.enabled = b.enabled === true; return reply({ ok: true, enabled: T.sw.enabled }); }
    if (b.action === 'read') return reply(Object.assign({ ok: true }, shape()));
    if (b.action === 'version_status_set') {
      const res = V.statusPatchV2(vs, { letter: b.letter, status: b.status, part: b.part || null, card: cardF(), cardLetter: 'A', mainLink: mainLink(), needsClient: true, trialOnly: T.sw.trial_only === true }, new Date().toISOString());
      if (res.error) return reply({ ok: false, error: res.error }, 400);
      const all = Object.fromEntries((res.patches || [{ letter: b.letter, patch: res.patch }]).map((x) => [x.letter, x.patch]));
      T.versions.forEach((v) => { if (all[v.letter]) Object.assign(v, all[v.letter]); });
      if (b.part === 'thumbnail' && b.letter === 'A') card.graphic_status = b.status;
      return b.action && reply(Object.assign({ ok: true, changed: Object.keys(all) }, await again()));
    }
    if (b.action === 'version_add') {
      const letter = 'ABCDEFG'[vs.length];
      T.versions.push(Object.assign({}, vs[0], { id: 'v' + letter, letter, status: 'waiting', frame_url: b.link, caption: null, parts: { video: V.emptyPart(), thumbnail: V.emptyPart(), caption: V.emptyPart() } }));
      return reply(Object.assign({ ok: true, changed: [letter] }, await again()));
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
      for (const c of res.patches) Object.assign(T.versions.find((x) => x.id === c.id), c.patch);
      T.sw.scheduled_at = T.sw.scheduled_at || new Date().toISOString();
      return reply(Object.assign({ ok: true, changed: res.patches.map((c) => c.letter) }, await again()));
    }
    return reply({ ok: false, error: 'unknown_action' }, 400);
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
  const SHOTS = process.env.TRIAL_MENU_SHOTS || '';
  const shotCard = async (page, name) => { if (!SHOTS) return; require('fs').mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }).catch(() => {}); };
  const theme = async (page, th) => { await page.evaluate((x) => { document.documentElement.setAttribute('data-theme', x); try { localStorage.setItem('syncview_theme', x); } catch (e) {} }, th); await sleep(250); };
  // The dropdown's lines: "(off)" cannot be pressed, "(on)" is ticked.
  const lines = (page) => page.evaluate(() => [...document.querySelectorAll('.trl-dd .trl-dd-i')].map((i) => i.querySelector('.trl-dd-t').textContent + (i.disabled ? ' (off)' : '') + (i.getAttribute('aria-checked') === 'true' ? ' (on)' : '')));
  const C = '.cal-card[data-pid="p_t1"]';
  const press = async (page, sel) => { const b = page.locator(sel).locator('visible=true').last(); await b.scrollIntoViewIfNeeded(); await b.click(); await sleep(450); };
  const look = (page) => page.evaluate(() => { const c = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((x) => x.offsetParent).pop(), row = c.querySelector('.cal-link-post'), b = row.querySelector('.trl-menu-btn');
    return { h: Math.round(c.getBoundingClientRect().height), arrow: c.querySelectorAll('.trl-menu-btn').length, last: !!b && b.nextElementSibling === row.querySelector('.cal-link-edit'), letters: [...c.querySelectorAll('.trl-tab:not(.trl-tab-add) .trl-tab-l')].map((t) => t.textContent).join(''),
      inRow: !!row.querySelector('.trl-tab'), line: (c.querySelector('.trl-setall .cal-fld-setall-label') || {}).textContent || '' }; });
  const errs = [];
  // TRIAL_MENU_ONE=1440px-light runs one size and theme, for a quick look while working.
  const ONE = process.env.TRIAL_MENU_ONE || '';
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    for (const th of ['light', 'dark']) {
      if (ONE && ONE !== w + 'px-' + th) continue;
      const label = w + 'px ' + th;
      const start = async (name) => { const page = await open(w, h); page.on('pageerror', (e) => errs.push(label + ' ' + name + ': ' + String(e && e.message || e))); await theme(page, th); return page; };
      // ---- a trial card ----
      fresh();
      let page = await start('on');
      await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .trl-tabs'), null, { timeout: 15000 }).catch(() => {});
      const on = await look(page);
      ok(on.arrow === 1 && on.last && on.letters === 'ABC' && on.inRow === (w > 767) && on.line === 'Set all versions to…', `${label}: a trial card has the letters, one arrow beside the pencil and Set all over its bars (${JSON.stringify(on)})`);
      await press(page, C + ' .trl-menu-btn');
      let t = await lines(page);
      ok(t.join('|') === 'Compare versions|Approve all versions|Schedule (off)|Start trial (off)|Post it (off)|Trial only, not on the feed|Drop Version A|Turn off trial reels', `${label}: the arrow opens everything else about the trial (${t.join('|')})`);
      const at = await page.evaluate(() => { const m = document.querySelector('.trl-dd').getBoundingClientRect(), b = document.querySelector('.trl-menu-btn[aria-expanded="true"]').getBoundingClientRect(); return { right: Math.round(m.right - b.right), gap: Math.round(Math.min(Math.abs(m.top - b.bottom), Math.abs(b.top - m.bottom))), in: m.left >= 0 && m.right <= innerWidth && m.bottom <= innerHeight + 1 }; });
      ok(at.in && (w < 768 || (Math.abs(at.right) <= 1 && at.gap <= 5)), `${label}: it drops from the arrow, on the screen (${JSON.stringify(at)})`);
      await shotCard(page, `menu-on-${w}-${th}`);
      const n0 = T.calls.length;
      await page.locator('.trl-dd .trl-dd-i', { hasText: 'Trial only' }).click(); await sleep(700);
      ok(T.calls.slice(n0).some((c) => c.action === 'feed_set' && c.trial_only === true) && !await page.locator('.trl-dd').count(), `${label}: Trial only sends feed_set and closes the dropdown`);
      await press(page, C + ' .trl-menu-btn');
      t = await lines(page);
      ok(t.includes('Trial only, not on the feed (on)'), `${label}: it is then ticked (${t.join('|')})`);
      await shotCard(page, `menu-only-${w}-${th}`);
      await page.keyboard.press('Escape');
      await sleep(300); await shotCard(page, `card-only-${w}-${th}`);
      if (w > 767) {
        // The question before the trial is turned off, asked from a card at the right side of the window.
        await page.addStyleTag({ content: '.cal-card[data-pid="p_t1"] { margin-left: 940px !important; }' });
        await press(page, C + ' .trl-menu-btn');
        await page.locator('.trl-dd .trl-dd-i', { hasText: 'Turn off trial reels' }).click(); await sleep(500);
        const ask = await page.evaluate(() => { const r = document.querySelector('.cal-fld-status-menu.open').getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width), win: innerWidth }; });
        ok(ask.w <= 300 && ask.left >= 0 && ask.right <= ask.win, `${label}: "Which version stays on the card?" is all on the screen (${JSON.stringify(ask)})`);
        await shotCard(page, `menu-ask-${w}-${th}`);
        await page.keyboard.press('Escape'); await sleep(200);
      }
      await page.close();
      if (th === 'light') {
        // ---- a link typed in the row ----
        fresh();
        page = await start('link');
        await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .trl-tabs'), null, { timeout: 15000 }).catch(() => {});
        const box = page.locator(C + ' .trl-link-input').locator('visible=true').last();
        const row = () => page.evaluate(() => { const c = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((x) => x.offsetParent).pop(); return { box: !!c.querySelector('.trl-link-input'), says: (c.querySelector('.trl-link-err') || {}).textContent || '', letters: [...c.querySelectorAll('.trl-tab:not(.trl-tab-add) .trl-tab-l')].map((x) => x.textContent).join('') }; });
        await press(page, C + ' .trl-tab-add');
        const paste = page.locator('.trl-add-pop .trl-add-item', { hasText: 'Paste a link' });
        if (await paste.count()) { await paste.click(); await sleep(300); }
        await box.fill(LINK('D'));
        // Another window is opened: the box is told it lost the focus, and still has it when the person comes back.
        await box.evaluate((i) => i.dispatchEvent(new FocusEvent('blur'))); await sleep(700);
        await box.evaluate((i) => i.blur()); await sleep(700);
        let at2 = await row();
        const adds = T.calls.filter((c) => c.action === 'version_add').length;
        ok(adds === 1 && !at2.box && !at2.says && at2.letters === 'ABCD', `${label}: a link sent when another window opened is added once (${adds} sent; ${JSON.stringify(at2)})`);
        const n1 = T.calls.length;
        await press(page, C + ' .trl-pencil');
        await box.fill('https://example.com/not-a-video'); await page.keyboard.press('Enter'); await sleep(400);
        at2 = await row();
        ok(at2.box && /Frame\.io/.test(at2.says), `${label}: a wrong link stays in its box with the reason (${JSON.stringify(at2)})`);
        await shotCard(page, `link-refused-${w}`);
        await press(page, C + ' .trl-link-x');
        at2 = await row();
        ok(!at2.box && !at2.says && at2.letters === 'ABCD' && T.calls.length === n1, `${label}: the x closes the box, nothing was sent (${JSON.stringify(at2)})`);
        await page.close();
      }
      if (th === 'dark' && w > 767) {
        // Running, the line over the bars is the one step that matters: a Trial only card has no winner to pick.
        for (const only of [false, true]) {
          fresh(); T.sw.trial_only = only; T.sw.scheduled_at = T0; T.versions.forEach((v) => { v.status = 'on trial'; });
          page = await start('running');
          if (only) await page.evaluate(() => { calState.focusPid = 'p_t1'; _calRenderBody({ preserveScroll: true }); });
          await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .trl-setall'), null, { timeout: 15000 }).catch(() => {});
          const run = await look(page);
          ok(run.line === (only ? 'End the trial' : 'Pick the winner…'), `${label}: ${only ? 'a Trial only card is ended, it has no winner' : 'a running trial picks its winner'} (${run.line})`);
          await page.close();
        }
      }
      if (w > 767) {
        // ---- a post with no thumbnail, and the client asked by hand on a Trial only card (Sidney, 30 Dec 2026) ----
        fresh(); T.sw.trial_only = true; card.thumbnail_url = null; card.graphic_status = 'In Progress';
        T.versions.forEach((v) => { v.parts.thumbnail = V.emptyPart(); v.parts.caption = okP(); v.caption = 'Words ' + v.letter + ', fixture.'; });
        page = await start('no thumbnail');
        await page.evaluate(() => { calState.focusPid = 'p_t1'; _calRenderBody({ preserveScroll: true }); });
        await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .trl-parts'), null, { timeout: 15000 }).catch(() => {});
        const bars = () => page.evaluate(() => [...[...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((x) => x.offsetParent).pop().querySelectorAll('.trl-parts [aria-haspopup="menu"]')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()));
        const menuOf = async (n) => { await page.locator(C + ' .trl-parts [aria-haspopup="menu"]').locator('visible=true').nth(n).click(); await sleep(350); return page.evaluate(() => [...document.querySelectorAll('.cal-fld-status-menu .cal-fld-status-item')].map((b) => b.textContent.trim())); };
        const choose = async (re) => { await page.locator('.cal-fld-status-menu .cal-fld-status-item', { hasText: re }).last().click(); await sleep(900); };
        const first = await bars();
        console.log('  bars: ' + first.join(' | '));
        const at0 = first.findIndex((x) => /Thumb/i.test(x)), atV = first.findIndex((x) => /Video/i.test(x));
        const words = await menuOf(at0);
        ok(words[0] === 'N/A' && words.some((x) => / approval$/i.test(x)), `${label}: the thumbnail's menu starts with N/A (${words.join(', ')})`);
        await shotCard(page, `na-menu-${th}`);
        await choose(/^N\/A$/);
        ok(/N\/A/.test((await bars())[at0]) && T.calls.some((c) => c.action === 'version_status_set' && c.part === 'thumbnail' && c.status === 'N/A' && c.letter === 'A'), `${label}: picked, the bar says N/A (${(await bars()).join(' | ')})`);
        await shotCard(page, `na-picked-${th}`);
        await press(page, C + ' .trl-tab:nth-of-type(2)');
        const held = await page.locator(C + ' .trl-parts').locator('visible=true').last().innerText();
        ok(/Thumbnail\s*N\/A/i.test(held), `${label}: and so does Version B, which has none of its own (${held.replace(/\s+/g, ' ')})`);
        const asks = await menuOf(atV);
        const client = asks.find((x) => / approval$/i.test(x) && !/^(For SMM|Kasper|Alfred)/i.test(x));
        ok(!!client && !asks.includes('N/A'), `${label}: a video's menu offers the client's approval on Trial only, and no N/A (${asks.join(', ')})`);
        await shotCard(page, `ask-menu-${th}`);
        await page.locator('.cal-fld-status-menu .cal-fld-status-item', { hasText: client }).last().click(); await sleep(900);
        ok((await bars())[atV].includes(client) && T.versions[1].parts.video.client_asked === true && !T.versions[0].parts.video.client_asked, `${label}: picked for Version B, that one waits on the client and stays so (${(await bars()).join(' | ')})`);
        await shotCard(page, `ask-picked-${th}`);
        await page.close();
      }
      // ---- a card with trial reels off ----
      fresh(); T.sw.enabled = false;
      page = await start('off');
      const off = await look(page);
      ok(off.arrow === 1 && off.last && !off.letters, `${label}: with trial reels off the card has the same arrow and no letters (${JSON.stringify(off)})`);
      if (w > 767) ok(Math.abs(off.h - on.h) <= 1, `${label}: the trial made the card no taller (${off.h}, ${on.h})`);
      await shotCard(page, `card-off-${w}-${th}`);
      await press(page, C + ' .trl-menu-btn');
      t = await lines(page);
      ok(t.join('|') === 'Turn on trial reels', `${label}: its dropdown turns trial reels on (${t.join('|')})`);
      await shotCard(page, `menu-off-${w}-${th}`);
      await page.locator('.trl-dd .trl-dd-i').click();
      // The press draws the card's own version at once; the others follow with the read.
      await page.waitForFunction(() => document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-tab:not(.trl-tab-add)').length === 3, null, { timeout: 8000 }).catch(() => {});
      ok(T.calls.some((c) => c.action === 'switch_set' && c.enabled === true) && (await look(page)).letters === 'ABC', `${label}: one press, and the letters are there`);
      await page.close();
    }
  }
  ok(!errs.length, 'no page errors (' + errs.join(' | ') + ')');
  await S.close();
  console.log(`trial-one-menu-browser: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})();
