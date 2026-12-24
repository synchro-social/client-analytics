'use strict';
/*
 * A staff refresh on the Calendar Sheet draws its cards once, with the switches already known (owner, 2026-12-15:
 * refresh "needs to be flawless").
 *
 * Every card is drawn from two switch reads: the review pages' switches (188, which give a card its Trial button)
 * and the video viewer's (187, which shows its play icon). Both used to be asked only after the staff check had
 * answered, so a refresh drew every card without them, then drew every card again when they arrived: on a Sheet of
 * 164 cards that froze the page twice for about 1.7 seconds. The <head> boot script now sends both requests when the
 * page opens, each with its reader's own address, and the reader takes that request over instead of sending its own.
 *
 * This suite holds that: on a refresh the two reads start before the staff check answers and are never asked a
 * second time; the first draw already has the Trial button and the play icon on every card; no card is drawn again;
 * an answer that is still on its way is waited for, not asked for again; and a failed first try gets the reader's
 * one retry, as before. Fully offline, fictional client and cards.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');

const SLUG = 'fixtureclient', NAME = 'Test Client';
const ME = { id: 'm1', name: 'Browser Staff', role: 'admin', team: null };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' };
const N = 24;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const failures = [];
let checks = 0;
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else { checks++; } }

const cards = () => Array.from({ length: N }, (_, i) => ({
  id: 'c' + (i + 1), client: SLUG, name: 'Test card ' + (i + 1), status: 'In Progress', order_index: i + 1,
  updated_at: '2026-10-08T12:00:00.000Z', scheduled_date: '',
  video_status: 'In Progress', graphic_status: 'For SMM Approval', caption_status: 'Approved',
  caption: 'A test caption that runs to a few lines, the way a real one does. #fixture #sheet',
  cta: '', thumbnail_url: '', asset_url: 'https://f.io/fixture' + i,
  comments: [], graphic_comments: [], caption_comments: [],
}));
// Every card gets a Trial button (the two trial switches) and a visible play icon (the viewer's switch).
const FLAGS = {
  trial_reels_pages: { all: true }, trial_reels_switch_staff: { all: true }, frame_viewer_clients: { all: true },
  prod_authority: { video: 'syncview', graphics: 'syncview' },
};
const RS = 'review_stage_client_pages', FV = 'frame_viewer_clients';

/* One staff browser. `o.keyVerifyMs` and `o.flagsMs` are how long the staff check and a switch read take;
   `o.failFirst` answers the first read of the review pages' switches with an error. */
async function open(browser, origin, o) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1440, height: 800 } });
  const state = { reads: [], t0: Date.now(), verifiedAt: 0, failed: false };
  await ctx.addInitScript(([identity, name]) => {
    try {
      if (!localStorage.getItem('syncview_staff_identity_v1')) localStorage.setItem('syncview_staff_identity_v1', identity);
      localStorage.setItem('syncview_calendar_pins', JSON.stringify([name]));
      if (!localStorage.getItem('syncview_calendar_prefs')) localStorage.setItem('syncview_calendar_prefs', JSON.stringify({ zoom: 'm', view: 'organizer', client: name }));
    } catch (e) {}
    // Every time cards appear that were not on the page before, note what they carried at that moment.
    window.__draws = [];
    const seen = new WeakSet();
    new MutationObserver(() => {
      const now = document.querySelectorAll('#calStrip .cal-card');
      let fresh = 0;
      now.forEach(c => { if (!seen.has(c)) { seen.add(c); fresh++; } });
      if (fresh) window.__draws.push({ cards: now.length, fresh, trial: document.querySelectorAll('#calStrip .trl-menu-btn').length, play: document.querySelectorAll('#calStrip .cal-thumb-play:not([hidden])').length });
    }).observe(document, { childList: true, subtree: true });
  }, [JSON.stringify({ key: 'qa-key', role: ME.role, member: ME, verified_at: new Date().toISOString() }), NAME]);
  await ctx.routeWebSocket('**/*', s => s.close());
  const CARDS = cards();
  await ctx.route('**/*', async route => {
    const r = route.request(); const u = new URL(r.url());
    if (r.url().startsWith(origin)) return route.continue();
    const json = (body, status) => route.fulfill({ status: status || 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const p = u.pathname, sp = u.searchParams;
    if (p === '/functions/v1/key-verify') { await sleep(o.keyVerifyMs); state.verifiedAt = Date.now(); return json({ ok: true, role: ME.role, member: ME }); }
    if (p === '/rest/v1/syncview_runtime_flags') {
      const raw = sp.get('key') || '';
      const keys = /^in\.\(/.test(raw) ? raw.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') : [raw.replace(/^eq\./, '')];
      state.reads.push({ at: Date.now(), keys, search: u.search });
      if (o.authority && keys.includes('prod_authority')) await o.authority;
      if (keys.includes(RS) || keys.includes(FV)) await sleep(o.flagsMs);
      if (o.failFirst && keys.includes(RS) && !state.failed) { state.failed = true; return json({ message: 'fixture failure' }, 500); }
      if (o.dropFirstViewer && keys.includes(FV) && !state.dropped) { state.dropped = true; return route.abort(); }
      return json(keys.flatMap(k => (k in FLAGS ? [{ key: k, value: FLAGS[k] }] : [])));
    }
    if (r.method() === 'POST') return json({ ok: true });
    if (p === '/rest/v1/clients') return json([{ slug: SLUG, display_name: NAME, active: true, kind: 'video' }]);
    if (p === '/rest/v1/team_members') return json([Object.assign({ active: true }, ME)]);
    if (p === '/rest/v1/calendar_posts') {
      if (o.posts) await o.posts;
      const one = String(sp.get('id') || '').replace(/^eq\./, '');
      const rows = CARDS.filter(c => !one || c.id === one);
      return json(o.freshTitle ? rows.map(c => c === CARDS[0] ? { ...c, name: o.freshTitle } : c) : rows);
    }
    if (/\/rest\/v1\//.test(p)) return json([]);
    if (/\/functions\/v1\/|\/webhook\//.test(p) || /n8n\.cloud$/.test(u.hostname)) return json({});
    if (/docs\.google\.com/.test(u.host)) return route.fulfill({ status: 200, headers: CORS, contentType: 'text/csv', body: '' });
    return route.abort();
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message || e).slice(0, 200)));
  // One visit: the page opens (or reloads), the cards arrive, and everything late has had time to land.
  const visit = async reload => {
    state.reads = []; state.verifiedAt = 0; state.failed = false; state.dropped = false;
    if (reload) await page.reload({ waitUntil: 'domcontentloaded' });
    else await page.goto(origin + '/index.html#calendar', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(k => document.querySelectorAll('#calStrip .cal-card').length >= k, N, { timeout: 30000 });
    await page.waitForFunction(() => typeof svRsFlagsLoaded === 'function' && svRsFlagsLoaded(), null, { timeout: 15000 });
    await page.waitForTimeout(1500);
    // One more background repaint, as a late answer would ask for: a card whose markup changed is swapped here.
    await page.evaluate(() => { _calRenderBody({ preserveScroll: true }); });
    const seen = await page.evaluate(() => ({ draws: window.__draws, trial: document.querySelectorAll('#calStrip .trl-menu-btn').length, play: document.querySelectorAll('#calStrip .cal-thumb-play:not([hidden])').length }));
    const of = key => state.reads.filter(x => x.keys.includes(key));
    return Object.assign(seen, { rs: of(RS), fv: of(FV), verifiedAt: state.verifiedAt });
  };
  return { ctx, page, errors, visit };
}

(async () => {
  const server = await serveStatic();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  try {
    // A warm reload can keep the shape and status colors that were already
    // on screen. No other tab, post contents, markup or early calendar reads.
    for (const phone of [false, true]) {
      const t = await open(browser, origin, { keyVerifyMs: 50, flagsMs: 5 });
      // Match the clean URL rewrite on the host. The static server's fallback
      // goes through a second navigation instead of a direct reload.
      await t.page.route(origin + '/calendar/**', r => r.fulfill({ path: require.resolve('../index.html'), contentType: 'text/html' }));
      if (phone) await t.page.setViewportSize({ width: 390, height: 844 });
      await t.visit(false);
      if (!phone) await t.page.evaluate(() => { document.getElementById('calStrip').scrollLeft = 1600; });
      const first = await t.page.evaluate(() => {
        const cards = [...document.querySelectorAll('#calStrip .cal-card')];
        const n = cards.findIndex(c => c.getBoundingClientRect().right > 0);
        const { x, y, width } = cards[n].getBoundingClientRect();
        return { x, y, width, n: n + 1 };
      });
      let release;
      const hold = new Promise(resolve => { release = resolve; });
      // Counted in the page itself: Today's background read of the old page (097 _tdyGoWaits) can still leave as the
      // reload starts, and reach the route handler here after the new page has opened.
      await t.page.addInitScript(() => {
        const real = window.fetch;
        window.__cardReads = 0;
        window.fetch = function (input) {
          if (/\/rest\/v1\/calendar_posts/.test(String(input?.url || input))) window.__cardReads++;
          return real.apply(this, arguments);
        };
      });
      const reads = () => t.page.evaluate(() => window.__cardReads);
      await t.page.route('**/functions/v1/key-verify', async r => {
        if (r.request().method() === 'POST') {
          await hold;
          if (phone) return r.fulfill({ headers: CORS, json: { ok: false }, status: 403 });
        }
        return r.fallback();
      });
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      const saved = await t.page.evaluate(() => {
        const root = document.querySelector('[data-cal-remembered]');
        const box = root?.querySelector('.cal-sk-card')?.getBoundingClientRect();
        return {
          grid: root?.dataset.calRemembered, title: root?.querySelector('.cal-sk-title')?.textContent,
          x: box?.x, y: box?.y, width: box?.width, bars: root?.querySelectorAll('.cal-sk-status').length,
          private: /Test card|test caption|https:/.test(root?.innerHTML || ''),
          live: !!document.getElementById('calStrip') || !!root?.querySelector('button, input, textarea, a, img, video'),
          consumed: !sessionStorage.getItem('sv_sheet_reload'),
        };
      });
      expect(saved.grid === (phone ? 'grid' : 'sheet'), 'a reload keeps the previous layout in this tab');
      expect(saved.title === 'Post ' + first.n && saved.bars, 'the visible positions and status colors are already present');
      expect(saved.x === first.x && saved.y === first.y && saved.width === first.width, 'first visible card stays in place');
      expect(!saved.private && !saved.live && saved.consumed && await reads() === 0, 'no private text, controls, shared state or reads before verification');
      release();
      await t.page.waitForSelector('[data-cal-remembered]', { state: 'detached' });
      if (phone) {
        await t.page.waitForTimeout(300);
        expect(await reads() === 0 && !(await t.page.locator('#calStrip').count()), 'denial clears the drawing and never opens the Sheet');
      } else {
        await t.page.waitForSelector('#calStrip .cal-card');
        expect((await t.page.locator('#calStrip .cal-card').count()) === N && await reads() > 0, 'verification replaces the drawing with the real Sheet');
      }
      expect(!t.errors.length, 'no reload errors: ' + t.errors.join(' | '));
      await t.ctx.close();
    }

    // The saved board is still gated when verification beats the authority
    // read. Release the authority first, while the posts are still in flight.
    {
      const opts = { keyVerifyMs: 50, flagsMs: 5 };
      const t = await open(browser, origin, opts);
      let releaseAuthority, releasePosts;
      try {
        await t.page.route(origin + '/calendar/**', r => r.fulfill({ path: require.resolve('../index.html'), contentType: 'text/html' }));
        await t.visit(false);
        // Give the clean URL a matching roster entry before verification.
        await t.page.addInitScript(name => document.addEventListener('DOMContentLoaded', () => {
          if (location.protocol === 'about:') return;
          WL_CLIENT_NAMES.splice(0, WL_CLIENT_NAMES.length, name);
        }, { once: true }), NAME);
        opts.authority = new Promise(resolve => { releaseAuthority = resolve; });
        opts.posts = new Promise(resolve => { releasePosts = resolve; });
        await t.page.reload({ waitUntil: 'domcontentloaded' });
        await t.page.waitForFunction(() => typeof calState === 'object' && calState.loading && !!document.getElementById('calBody'));
        const cards = t.page.locator('#calStrip .cal-card');
        expect(!await cards.count(), 'desktop reload keeps the saved cards hidden until the live check succeeds');
        releaseAuthority();
        await cards.first().waitFor({ state: 'visible', timeout: 3500 }).catch(() => {});
        const cached = await cards.count() === N && await t.page.evaluate(() => calState.fromCache);
        expect(cached, 'desktop reload shows the saved board when the live check arrives before the posts');
        if (cached) {
          const point = await t.page.evaluate(() => {
            const r = Array.from(document.querySelectorAll('#calStrip .cal-card-grip'), el => el.getBoundingClientRect())
              .find(b => b.width && b.left > 80 && b.right < innerWidth - 400);
            return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
          });
          await t.page.mouse.move(point.x, point.y);
          await t.page.mouse.down();
          await t.page.mouse.move(point.x + 300, point.y + 10, { steps: 8 });
        }
        // Same timestamp as the saved card. A preview alone isn't an edit.
        opts.freshTitle = 'Updated while the board loaded';
        if (cached) await t.page.evaluate(() => {
          calState.posts[1].caption = 'Changed here during the read';
        });
        releasePosts();
        await t.page.waitForFunction(() => !calState.fromCache && !calState.loading);
        if (cached) {
          expect(await t.page.locator('#calStrip .cal-card.dragging').count() === 1,
            'the fresh reply leaves a desktop drag on the saved Sheet in progress');
          await t.page.keyboard.press('Escape');
          await t.page.mouse.up();
          expect(!await t.page.locator('#calStrip .cal-card.dragging').count(), 'Escape still cancels the move after revalidation');
        }
        expect(await cards.count() === N && !t.errors.length, 'the fresh reply settles on the verified desktop Sheet without errors');
        expect(await t.page.evaluate(title => calState.posts.some(p => p.name === title), opts.freshTitle),
          'a fresh value with the same timestamp replaces an untouched saved value');
        expect(await t.page.evaluate(() => calState.posts[1].caption === 'Changed here during the read'),
          'a local change while waiting still wins a timestamp tie');
        const visible = await t.page.waitForFunction(title =>
          [...document.querySelectorAll('#calStrip .cal-fld-name')].some(el => el.value === title),
        opts.freshTitle, { timeout: 3500 }).then(() => true, () => false);
        expect(visible, 'the fresh title is on the Sheet after canceling the drag');
        // A separate visit shares storage but did not reload this page.
        const url = t.page.url();
        opts.authority = new Promise(resolve => { releaseAuthority = resolve; });
        opts.posts = new Promise(resolve => { releasePosts = resolve; });
        await t.page.goto('about:blank');
        await t.page.goto(url, { waitUntil: 'domcontentloaded' });
        await t.page.waitForFunction(() => typeof calState === 'object' && calState.loading);
        releaseAuthority();
        await t.page.waitForFunction(() => !!_writeUiAuthoritySnapshot());
        expect(!await cards.count(), 'a fresh visit does not retry the saved board from a previous visit');
        releasePosts();
        await t.page.waitForFunction(() => !calState.loading && !calState.fromCache);
        expect(await cards.count() === N && !t.errors.length, 'a fresh visit opens the live board');
      } finally {
        releaseAuthority?.();
        releasePosts?.();
        await t.ctx.close();
      }
    }

    // 1. The usual case: a switch read answers well before the staff check does.
    {
      const t = await open(browser, origin, { keyVerifyMs: 700, flagsMs: 60 });
      for (const [label, reload] of [['first visit', false], ['refresh', true]]) {
        const v = await t.visit(reload);
        expect(v.rs.length === 1 && v.fv.length === 1, `${label}: each switch read is asked once (review pages ${v.rs.length}, viewer ${v.fv.length})`);
        expect(v.rs.length && v.fv.length && v.rs[0].at < v.verifiedAt && v.fv[0].at < v.verifiedAt, `${label}: both are asked before the staff check has answered`);
        expect(v.rs.length && v.rs[0].keys.length === 20 && /^\?select=key,value&key=in\.\(/.test(v.rs[0].search), `${label}: the review pages' switches are asked with their reader's own address`);
        expect(v.fv.length && v.fv[0].search === '?select=value&key=eq.' + FV + '&limit=1', `${label}: the viewer's switch is asked with its reader's own address`);
        const first = v.draws[0] || {};
        expect(first.cards === N && first.trial === N && first.play === N, `${label}: the first draw has the Trial button and the play icon on every card (${first.trial} and ${first.play} of ${first.cards})`);
        expect(v.draws.length === 1, `${label}: no card is drawn a second time (${v.draws.map(d => d.fresh).join(' then ')} cards drawn)`);
        expect(v.trial === N && v.play === N, `${label}: the settled page shows both on every card`);
      }
      expect(t.errors.length === 0, 'no page errors: ' + t.errors.join(' | '));
      await t.ctx.close();
    }

    // 2. The answer is late (the staff check wins): the reader waits for the request that is already on its way
    //    instead of sending a second one, and the switches turn on when it lands.
    {
      const t = await open(browser, origin, { keyVerifyMs: 0, flagsMs: 900 });
      const v = await t.visit(false);
      expect(v.rs.length === 1 && v.fv.length === 1, `a read still on its way is waited for, never asked twice (review pages ${v.rs.length}, viewer ${v.fv.length})`);
      expect(v.trial === N && v.play === N, `and the cards end with the Trial button and the play icon (${v.trial} and ${v.play} of ${N})`);
      expect(t.errors.length === 0, 'late answer: no page errors: ' + t.errors.join(' | '));
      await t.ctx.close();
    }

    // Hold the replies until the person is already in a caption. The play
    // icons switch on first, and then the Trial buttons arrive. The old
    // comparison replaced every card, including the focused caption.
    {
      const t = await open(browser, origin, { keyVerifyMs: 0, flagsMs: 0 });
      let viewer, review;
      const holdViewer = new Promise(resolve => { viewer = resolve; });
      const holdReview = new Promise(resolve => { review = resolve; });
      await t.page.route('**/rest/v1/syncview_runtime_flags*', async r => {
        const key = new URL(r.request().url()).searchParams.get('key') || '';
        if (key.includes(FV)) await holdViewer;
        if (key.includes(RS)) await holdReview;
        return r.fallback();
      });
      await t.page.goto(origin + '/index.html#calendar', { waitUntil: 'domcontentloaded' });
      await t.page.waitForSelector('#calStrip textarea.cal-fld-cap');
      const before = await t.page.evaluate(() => {
        window.__captions = [...document.querySelectorAll('#calStrip textarea.cal-fld-cap')];
        const cap = window.__captions[0];
        cap.focus();
        cap.setSelectionRange(2, 6);
        return window.__captions.length === window.__draws[0].cards && !document.querySelector('#calStrip .trl-menu-btn');
      });
      expect(before, 'the first picture has captions but no Trial buttons yet');
      viewer();
      await t.page.waitForSelector('#calStrip .cal-thumb-play:not([hidden])', { state: 'attached' });
      // A real edit on one other card in the same draw must still get through.
      await t.page.evaluate(() => { calState.posts.find(p => p.id === 'c3').name = 'Changed title'; });
      review();
      await t.page.waitForSelector('#calStrip .trl-menu-btn');
      await t.page.evaluate(() => _calRenderBody({ preserveScroll: true }));
      const after = await t.page.evaluate(() => ({
        focus: document.activeElement === window.__captions[0],
        range: [document.activeElement.selectionStart, document.activeElement.selectionEnd].join(),
        replaced: window.__captions.filter(el => !el.isConnected).map(el => el.dataset.pid),
        title: document.querySelector('#calStrip [data-pid="c3"] .cal-fld-name')?.value,
        trial: document.querySelectorAll('#calStrip .trl-menu-btn').length,
        play: document.querySelectorAll('#calStrip .cal-thumb-play:not([hidden])').length,
      }));
      expect(after.focus && after.range === '2,6', 'the same caption and selection survive the two late replies');
      expect(after.replaced.join() === 'c3' && after.title === 'Changed title', 'a genuinely changed card still updates on the same draw');
      expect(after.play === N && after.trial === N, 'exactly one play icon and Trial button per card');
      await t.page.locator('#calStrip .trl-menu-btn').first().click();
      expect(await t.page.locator('.trl-dd', { hasText: 'Turn on trial reels' }).isVisible(), 'the button that arrived late opens the menu');
      await t.page.keyboard.press('Escape');
      expect(!t.errors.length, 'the delayed buttons raised no errors');
      await t.ctx.close();
    }

    // 3. The first try fails: the reader retries once by its own rule, exactly as it did when the first try was its own.
    {
      const t = await open(browser, origin, { keyVerifyMs: 500, flagsMs: 40, failFirst: true });
      const v = await t.visit(false);
      expect(v.rs.length === 2, `a failed first try gets the reader's one retry, no more (${v.rs.length} reads)`);
      expect(v.trial === N, `and the cards end with the Trial button (${v.trial} of ${N})`);
      expect(t.errors.length === 0, 'failed first try: no page errors: ' + t.errors.join(' | '));
      await t.ctx.close();
    }

    // 4. The viewer's early request is lost on the way (or given up by the head's own clock): its reader has no retry
    //    of its own, so it asks once itself instead of leaving the play icon hidden until a much later draw.
    {
      const t = await open(browser, origin, { keyVerifyMs: 500, flagsMs: 40, dropFirstViewer: true });
      const v = await t.visit(false);
      expect(v.fv.length === 2, `a lost early request for the viewer's switch is asked once more by its reader (${v.fv.length} reads)`);
      expect(v.play === N, `and the cards end with the play icon (${v.play} of ${N})`);
      expect(t.errors.length === 0, 'lost early request: no page errors: ' + t.errors.join(' | '));
      await t.ctx.close();
    }
    // A delayed trial list can change one card without replacing the other
    // video fields. Keyboard focus on a regular card must survive the reply.
    {
      const t = await open(browser, origin, { keyVerifyMs: 250, flagsMs: 10 });
      let release, reads = 0;
      const hold = new Promise(resolve => { release = resolve; });
      await t.page.route('**/functions/v1/trial-reels', async route => {
        const req = route.request();
        if (req.method() !== 'POST' || req.postDataJSON().action !== 'list') return route.fallback();
        reads++;
        await hold;
        await route.fulfill({ headers: CORS, json: { ok: true, cards: {
          c3: { enabled: true, versions: [{ letter: 'A', status: 'approved', on_card: true }] },
        } } });
      });
      await t.visit(false);
      expect(reads === 1, 'the first trial list is waiting');
      await t.page.evaluate(() => {
        window.__originalLinks = [...document.querySelectorAll('#calStrip [data-fld-wrap="asset_url"]')];
        window.__focused = document.querySelector('#calStrip .trl-menu-btn');
        window.__focused.focus();
      });
      release();
      await t.page.waitForSelector('#calStrip [data-pid="c3"] .trl-main', { timeout: 6000 });
      const after = await t.page.evaluate(() => ({
        held: window.__focused === document.activeElement,
        count: window.__originalLinks.length,
        replaced: window.__originalLinks.filter(el => !el.isConnected).map(el => el.dataset.pidWrap),
      }));
      expect(after.count === N && after.replaced.join() === 'c3', 'only the trial card receives a new video field');
      expect(after.held, 'the focused button on another card stays in place');
      expect(!t.errors.length, 'late trial reply raised no errors');
      await t.ctx.close();
    }
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error(`\n${failures.length} check(s) failed`); process.exit(1); }
  console.log(`calendar-boot-switches-browser: ${checks} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
