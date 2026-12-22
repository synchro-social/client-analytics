'use strict';
/*
 * KASPER'S TAB BOOTS FAST (owner request 2026-10-20, session Quick).
 * Real browser, fully offline, the shared mocked backend of review-stage-browser.js (fictional client, cards, people).
 *
 * Once behind the runtime flag kasper_fast_boot; permanent for staff since 2026-12-15 (owner), the row is no longer read:
 *   - no "Refreshing" pill on the tab, on entry or on a later refresh;
 *   - the review page's code and the player's switch are asked for at page start, not when the first card paints after
 *     the list has loaded;
 *   - the first card's video address is asked for while the list is still being drawn (not when the stage mounts);
 *   - on a second visit, while the switch read is on its way, the tab holds its loader instead of drawing the old page
 *     and swapping to the new one.
 * Flag off, naming someone else, the wrong shape: kept as rows, and each must now give exactly what flag on gives.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, STAFF, OTHER, open, sleep, inS } = require('./fixtures/review-stage-fixture.js');

const failures = [];
let checks = 0;
function expect(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

// Records, from the first moment of the page, whether the pill was ever shown and whether the old page's list was ever drawn.
const WATCH = () => {
  window.__pillShown = false; window.__oldList = false; window.__loader = false;
  const look = () => {
    const pill = document.getElementById('kasperReviewRefreshPill');
    if (pill && !pill.hidden) window.__pillShown = true;
    const body = document.getElementById('kasperReviewBody');
    if (body && body.querySelector('#kasperWaitingWrap, .kasper-list, .kcard')) window.__oldList = true;
    if (body && body.querySelector('.sv-skel, [data-skeleton], .sv-loading-skeleton, [aria-label="Loading Kasper review"]')) window.__loader = true;
  };
  new MutationObserver(look).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });
};

// One visit to Kasper's tab on t.page (the roster is merged by hand, as the other Kasper tests do).
async function boot(t, origin, hash, lateRoster) {
  await t.page.addInitScript(WATCH);
  await t.page.goto(origin + '/index.html#' + (hash || 'kasper'), { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
  // lateRoster: the client list (the Clients Info sheet) reaches this page that many ms after the tab opens, as it does live.
  await t.page.evaluate(([name, late]) => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} if (!late) { try { wlMergeClientsFromSheet([name]); } catch (e) {} } navTo('kasper'); if (late) setTimeout(() => { try { wlMergeClientsFromSheet([name]); } catch (e) {} }, late); }, [CLIENT, delays_late(lateRoster)]);
}
function delays_late(x) { return Number(x) || 0; }
// A second visit in the same browser (same storage: the cards and the hint of the first one are still there).
async function again(t, origin, delays) {
  await t.page.close();
  t.page = await t.ctx.newPage();
  t.page.on('pageerror', e => t.errors.push(String(e.message || e).slice(0, 200)));
  t.state.reqLog = [];
  // The live switch read no longer lists the person (a hint from an earlier visit still does).
  if (delays && delays.dropFast) { t.state.dropFast = true; await t.ctx.route('**/rest/v1/syncview_runtime_flags?select=key,value*', async route => { await sleep(delays.dropFast); await route.fallback(); }); }
  if (delays && delays.frameFlag) await t.ctx.route('**/rest/v1/syncview_runtime_flags?select=value&key=eq.frame_viewer_clients*', async route => { await sleep(delays.frameFlag); await route.fallback(); });
  if (delays && delays.noHint) await t.page.addInitScript(() => { try { localStorage.removeItem('sv-kasper-fast'); } catch (e) {} });
  if (delays && delays.flags) await t.ctx.route('**/rest/v1/syncview_runtime_flags*', async route => { await sleep(delays.flags); await route.fallback(); });
  if (delays && delays.subtab) await t.page.addInitScript(sub => { try { localStorage.setItem('syncview_kasper_subtab_v1', sub); } catch (e) {} }, delays.subtab);
  if (delays && delays.posts) t.state.postsDelay = delays.posts;
  // No saved list in this browser: the first card appears only when the list has loaded.
  if (delays && delays.noCache) await t.page.addInitScript(() => { try { localStorage.removeItem('syncview_kasper_review_cache_v1'); } catch (e) {} });
  // ageCache: the saved list is that many minutes old (this browser last opened the tab that long ago).
  if (delays && delays.ageCache) await t.page.addInitScript(min => { try { const k = 'syncview_kasper_review_cache_v1', c = JSON.parse(localStorage.getItem(k) || 'null'); if (c) { c.savedAt = Date.now() - min * 60000; localStorage.setItem(k, JSON.stringify(c)); } } catch (e) {} }, delays.ageCache);
  // caughtUp: records whether the review page ever said "All caught up" (the empty queue). The fixture always has cards
  // waiting, so that page is only ever the empty answer of a read that has not landed (OPEN_REPAIRS 635). A mutation
  // observer on the page's shadow root sees every change, however briefly it is on screen.
  // askAt: what was on screen when the first card's video address was asked for (OPEN_REPAIRS 683). Read inside the
  // fetch call itself, so it is the page's own order of events, not two page loads' clocks compared: the stage's
  // player asks from inside its own mount (the review page already on screen), the fast boot's warm-up asks while the
  // list is still being drawn (the review page not there yet).
  if (delays && delays.askAt) await t.page.addInitScript(() => {
    const of = window.fetch;
    window.fetch = function (u) {
      try {
        if (!window.__askAt && /frameio-view/.test(String((u && u.url) || u))) {
          const h = document.getElementById('svReviewStage'), r = h && h.shadowRoot;
          window.__askAt = { stageOnScreen: !!(h && !h.hidden && r && r.querySelector('.pn, #stepper > *')), player: !!(r && r.querySelector('.fv-player, video')) };
        }
      } catch (e) {}
      return of.apply(this, arguments);
    };
  });
  if (delays && delays.caughtUp) await t.page.addInitScript(() => {
    window.__caughtUp = false;
    const seen = r => { if (!window.__caughtUp && /All caught up/.test(r.textContent || '') && r.querySelector('.rc-card')) window.__caughtUp = true; };
    const hook = setInterval(() => { const h = document.getElementById('svReviewStage'); const r = h && h.shadowRoot; if (!r) return; clearInterval(hook); seen(r); new MutationObserver(() => seen(r)).observe(r, { subtree: true, childList: true, characterData: true }); }, 5);
  });
  if (delays && delays.chips) await t.page.addInitScript(() => {
    window.__chips = [];
    setInterval(() => { const h = document.getElementById('svReviewStage'); const r = h && h.shadowRoot; if (!r || h.hidden) return; const n = r.querySelectorAll('#qlList [data-id]').length || r.querySelectorAll('#skList .chipp').length; const L = window.__chips; if (!L.length || L[L.length - 1] !== n) L.push(n); }, 15);
  });
  await boot(t, origin, delays && delays.hash, delays && delays.lateRoster);
}
const stageUp = page => page.waitForFunction(() => { const h = document.getElementById('svReviewStage'); const r = h && h.shadowRoot; return !!(r && !h.hidden && r.querySelectorAll('.pn, #stepper > *').length); }, null, { timeout: 30000 });
const first = (state, re) => { const hit = (state.reqLog || []).find(x => re.test(x.path + (x.key ? '?' + x.key : ''))); return hit ? hit.t : 0; };
const newTab = (browser, origin, o) => open(browser, origin, Object.assign({ stage: 'kasper', flags: 'on', staff: STAFF, expectNew: true, linkedParts: true, mergeComments: true, reqLog: true }, o));

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    // Since 2026-12-15 the review page, its layout and fast boot are permanent for staff (owner's call): the three
    // switch rows are no longer read. Every "flag off" style row below is kept, and now has to give exactly what
    // "flag on" gives, so a switch row left off in the table can never bring the old page back.
    // ---------- the pill, whatever the switch row says ----------
    for (const [label, opt, expectPill] of [
      ['flag off', {}, false],
      ['flag names someone else', { fast: { staff: [OTHER.id] } }, false],
      ['flag wrong shape', { fast: { staff: 'everyone' } }, false],
      ['flag on', { fast: true }, false],
    ]) {
      console.log('--- pill: ' + label + ' ---');
      const t = await newTab(browser, origin, opt);
      await boot(t, origin);
      await stageUp(t.page);
      await sleep(1500);
      // A refresh with the cards already on screen (what a tab focus or a poll does): the pill belongs here.
      await t.page.evaluate(() => { window.__pillShown = false; });
      t.state.postsDelay = 1200;
      await t.page.evaluate(() => { _kasperLoadReview(true); });
      await sleep(600);
      const shown = await t.page.evaluate(() => window.__pillShown);
      expect(shown === expectPill, label + ': the refresh pill ' + (expectPill ? 'shows, as today' : 'never shows') + ' while the list refreshes');
      expect(t.errors.length === 0, label + ': no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }

    // ---------- what starts at page start (a second visit: this browser has seen the switch) ----------
    const timing = {};
    for (const [label, opt] of [['off', {}], ['on', { fast: true }]]) {
      console.log('--- start-up order, flag ' + label + ' ---');
      const t = await newTab(browser, origin, opt);
      await boot(t, origin);
      await stageUp(t.page);
      await sleep(1500);
      // The read of every live card (the queue's): the <head> starts it behind the staff check, and BOTH overlapping
      // loads of the tab take it, so the page sends it once (Sidney, 16 Dec 2026: 6 to 8 s of empty first frame when
      // the drawn load sent its own read late). The fixture's cards fit in one page.
      const allReads = [], waitingReads = [];
      const waiting = '(' + ['video', 'graphic', 'caption', 'title'].map(p => p + '_status.eq.Kasper Approval').join(',') + ')';
      const onReq = r => {
        const u = new URL(r.url());
        if (u.pathname !== '/rest/v1/calendar_posts' || u.searchParams.get('client')?.startsWith('eq.')) return;
        const filters = u.searchParams.getAll('or');
        // Only the exact, bounded waiting-parts query is separate from the full calendar read.
        if (filters.length === 2 && filters[0] === '(status.is.null,status.neq.Archived)' && filters[1] === waiting
            && r.method() === 'GET' && u.searchParams.get('limit') === '1000') waitingReads.push(allReads.length);
        else if (u.href.includes('status.neq.Archived')) allReads.push(u);
      };
      t.ctx.on('request', onReq);
      await again(t, origin, { flags: 600, posts: 1500, noCache: true, caughtUp: true, askAt: true });
      await stageUp(t.page);
      await sleep(1200);
      t.ctx.off('request', onReq);
      expect(allReads.length === 1, label + ': the read of every live card is sent once, by the page start, and both loads of the tab use it (' + allReads.length + ' sent)');
      expect(waitingReads.length <= 1, label + ': the desktop can request waiting parts at most once (' + waitingReads.length + ' sent)');
      expect(waitingReads.every(count => count === 1), label + ': the complete read starts before the waiting-parts read');
      // The tab's mount starts two overlapping reads; the older one, discarded, ended the newer one's loading, so the
      // SMM sheet landing mid-read drew the empty queue and mounted the review page for it before the first video
      // was asked for (2153 ms vs 2238 ms on a busy CI runner, run 41398021086).
      expect(await t.page.evaluate(() => window.__caughtUp) === false, label + ': no "All caught up" while the list is still being read (the skeleton stays until the cards land)');
      const posts = first(t.state, /calendar_posts/);
      const downloads = t.state.reqLog.filter(r => /\/js\/sv-\d+-reviewstage-/.test(r.path));
      expect(downloads.length === 1, label + ': the desktop review script is requested just once (' + downloads.length + ' requests)');
      timing[label] = {
        code: first(t.state, /reviewstage/) - posts,
        frameFlag: first(t.state, /syncview_runtime_flags\?eq\.frame_viewer_clients/) - posts,
        video: first(t.state, /frameio-view/) - posts,
      };
      console.log('     ms after the list was asked for: review page code ' + timing[label].code + ', player switch ' + timing[label].frameFlag + ', first video address ' + timing[label].video);
      const askAt = await t.page.evaluate(() => window.__askAt || null);
      console.log('     on screen when the first video address was asked for: ' + JSON.stringify(askAt));
      expect(!!askAt && askAt.stageOnScreen === false && askAt.player === false, label + ': the first card\'s video address is asked for while the list is still being drawn, before the review page and its player are on screen (' + JSON.stringify(askAt) + ')');
      expect(timing[label].code <= 100, label + ': the review page\'s code is requested at page start, before the list is asked for (' + timing[label].code + ' ms)');
      expect(timing[label].frameFlag < 1000, label + ': the player\'s switch is read at page start, not when the first card paints (' + timing[label].frameFlag + ' ms)');
      expect(t.errors.length === 0, label + ': no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }

    // ---------- a second visit: a loader, not the old page first ----------
    for (const [label, opt, wantOld] of [['flag off', {}, false], ['flag on', { fast: true }, false], ['flag on, review page switch off for this person', { fast: true, noKasperStage: true }, false]]) {
      console.log('--- second visit, ' + label + ' ---');
      const t = await newTab(browser, origin, opt);
      await boot(t, origin);
      await (opt.noKasperStage ? sleep(3000) : stageUp(t.page));
      await sleep(1500);
      await again(t, origin, { flags: 1500 });
      await (opt.noKasperStage ? sleep(5000) : stageUp(t.page));
      const old = await t.page.evaluate(() => window.__oldList);
      expect(old === wantOld, label + ': the old page\'s list ' + (wantOld ? 'is drawn first while the switch is read, as today' : 'is never drawn first, the loader holds instead'));
      expect(t.errors.length === 0, label + ': no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }
    // ---------- right after the rollout: no hint yet, the live answer arrives while the list is still loading ----------
    {
      console.log('--- no hint yet: the pill that showed before the answer goes when it arrives ---');
      const t = await newTab(browser, origin, { fast: true });
      await boot(t, origin);
      await stageUp(t.page);
      await sleep(1500);
      await again(t, origin, { flags: 700, posts: 3500, noHint: true });
      await sleep(2200);
      const pill = await t.page.evaluate(() => { const p = document.getElementById('kasperReviewRefreshPill'); return { there: !!p, hidden: p ? p.hidden : null, loading: _kasperState.loading }; });
      expect(pill.loading === true && pill.hidden === true, 'the list is still loading and the pill is hidden once the live answer says fast boot (' + JSON.stringify(pill) + ')');
      await t.ctx.close();
    }

    // ---------- the live answer says no: fast boot is permanent now, so the pill stays away ----------
    {
      console.log('--- hint says yes, live answer says no ---');
      const t = await newTab(browser, origin, { fast: true });
      await boot(t, origin);
      await stageUp(t.page);
      await sleep(1500);
      await again(t, origin, { dropFast: 700, posts: 3500 });
      await sleep(2200);
      const pill = await t.page.evaluate(() => { const p = document.getElementById('kasperReviewRefreshPill'); return { hidden: p ? p.hidden : null, loading: _kasperState.loading }; });
      expect(pill.loading === true && pill.hidden === true, 'the refresh is still running and its pill stays hidden although the live answer says no (' + JSON.stringify(pill) + ')');
      await t.ctx.close();
    }

    // ---------- another Kasper tool's address does not start the review page's download ----------
    {
      console.log('--- #kasper/hiring-process ---');
      const t = await newTab(browser, origin, { fast: true });
      await boot(t, origin);
      await stageUp(t.page);
      await sleep(1500);
      await again(t, origin, { hash: 'kasper/hiring-process' });
      await sleep(400);
      const early = first(t.state, /reviewstage/);
      expect(!early, 'the review page\'s code is not requested at page start for another tool\'s address');
      await t.ctx.close();
    }

    // ---------- fast boot on, review page switch row off for this person: the row is no longer read, the code still starts early ----------
    {
      console.log('--- fast boot yes, review page switch no ---');
      const t = await newTab(browser, origin, { fast: true, noKasperStage: true });
      await boot(t, origin);
      await sleep(3000);
      await again(t, origin, { flags: 600, posts: 1500 });
      await sleep(400);
      const code = first(t.state, /reviewstage/), posts = first(t.state, /calendar_posts/);
      expect(code > 0 && code - posts <= 100, 'the review page\'s code is requested at page start even with the review page switch row off for this person (' + (code - posts) + ' ms after the list)');
      await t.ctx.close();
    }

    // ---------- a bare #kasper opens the tool this browser last used: a saved other tool starts nothing early ----------
    {
      console.log('--- bare #kasper, saved tool is Hiring Process ---');
      const t = await newTab(browser, origin, { fast: true });
      await boot(t, origin);
      await stageUp(t.page);
      await sleep(1500);
      await again(t, origin, { flags: 600, posts: 1500, subtab: 'hiring-process' });
      await sleep(400);
      expect(!first(t.state, /reviewstage/), 'the review page\'s code is not requested at page start when the saved tool is another one');
      await t.ctx.close();
    }

    // ---------- the old #kasper/samples address is the Review Session: it still starts early ----------
    {
      console.log('--- #kasper/samples ---');
      const t = await newTab(browser, origin, { fast: true });
      await boot(t, origin);
      await stageUp(t.page);
      await sleep(1500);
      await again(t, origin, { hash: 'kasper/samples', flags: 600, posts: 1500, noCache: true });
      await sleep(1200);
      const posts = first(t.state, /calendar_posts/);
      const code = first(t.state, /reviewstage/);
      expect(code > 0 && code - posts <= 100, 'the review page\'s code is requested at page start for the old samples address (' + (code - posts) + ' ms after the list)');
      await t.ctx.close();
    }

    // ---------- the warm-up only counts once it started: svFrameWarm says whether it did ----------
    {
      console.log('--- svFrameWarm result ---');
      const t = await newTab(browser, origin, { fast: true });
      await boot(t, origin);
      await stageUp(t.page);
      await sleep(1500);
      const r = await t.page.evaluate(() => { const p = (_kasperState.items || []).map(i => i.post || i).find(x => x && x.id); return { on: p ? svFrameWarm(p) : 'nopost', off: svFrameWarm({ id: 'x', client: 'someone-not-listed', video_url: '' }) }; });
      expect(r.on === true && r.off === false, 'svFrameWarm reports true when a warm-up started and false when the switch does not enable the card (' + JSON.stringify(r) + ')');
      await t.ctx.close();
    }

    // ---------- a slow player switch (3.6 s): the first video is still warmed when it arrives ----------
    {
      console.log('--- slow player switch ---');
      const t = await newTab(browser, origin, { fast: true });
      await boot(t, origin);
      await stageUp(t.page);
      await sleep(1500);
      await again(t, origin, { frameFlag: 3600 });
      await stageUp(t.page);
      await sleep(6500);
      const warmed = first(t.state, /frameio-view/) > 0;
      expect(warmed, 'the first video address was asked for after the slow switch answered, with no one pressing anything');
      await t.ctx.close();
    }

    // ---------- the list draws once: no shrinking while the client list arrives during the refresh ----------
    // Flag off too since OPEN_REPAIRS 578: a read the client list outgrew is repeated before it is drawn on every boot.
    for (const [label, opt, wantShrink] of [['flag off', {}, false], ['flag on', { fast: true }, false]]) {
      console.log('--- the list while the client list arrives mid-refresh, ' + label + ' ---');
      const t = await newTab(browser, origin, Object.assign({ extraCards: 3 }, opt));
      await boot(t, origin);
      await stageUp(t.page);
      await sleep(1500);
      // The second visit: the saved list shows at once, the refresh takes 1.5 s, the client list lands 0.7 s in.
      await again(t, origin, { posts: 1500, lateRoster: 700, chips: true });
      await sleep(5500);
      const chips = await t.page.evaluate(() => window.__chips);
      const full = Math.max.apply(null, chips);
      const shrank = chips.slice(chips.indexOf(full)).some(n => n < full);
      console.log('     chips on the list over time: ' + chips.join(' > '));
      expect(shrank === wantShrink, label + ': the list ' + (wantShrink ? 'shrinks and comes back while the client list arrives, as today' : 'never shrinks while the client list arrives (' + chips.join(' > ') + ')'));
      expect(chips[chips.length - 1] === full, label + ': it ends with every card');
      expect(t.errors.length === 0, label + ': no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }


    // ---------- a saved list from the last day is drawn at once, then updated (Sidney, 16 Dec 2026) ----------
    for (const [label, opt, ageMin, wantEarly] of [['flag off, list 30 minutes old', {}, 30, true], ['flag on, list 5 hours old', { fast: true }, 300, true], ['flag on, list 1 minute old', { fast: true }, 1, true], ['flag on, list 3 days old', { fast: true }, 3 * 24 * 60, true], ['flag on, list 8 days old', { fast: true }, 8 * 24 * 60, false]]) {
      console.log('--- saved list age, ' + label + ' ---');
      const t = await newTab(browser, origin, opt);
      await boot(t, origin);
      await stageUp(t.page);
      await sleep(1500);
      await again(t, origin, { posts: 2500, ageCache: ageMin, chips: true });
      await sleep(1200);
      const early = await t.page.evaluate(() => (window.__chips || []).some(n => n > 0));
      await sleep(4500);
      const chips = await t.page.evaluate(() => window.__chips);
      expect(early === wantEarly, label + ': the saved list ' + (wantEarly ? 'is drawn while the fresh read runs' : 'is not drawn while the fresh read runs (loader instead)'));
      expect(chips[chips.length - 1] > 0, label + ': the fresh list ends on screen');
      expect(t.errors.length === 0, label + ': no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }

    // ---------- a decision pressed on an old saved list is not sent (reviews of PR 61) ----------
    // moved: meanwhile the SMM took the first card's video back off Kasper Approval. Pressed on the old list, the approval
    // never reaches the server, not even once the fresh list is in, and the card's status is untouched.
    // Not moved: the press is not sent either; pressed again on the fresh list, it is saved.
    for (const [label, moved] of [['the part moved on meanwhile', true], ['the part still waits', false]]) {
      console.log('--- approve pressed on a 30 minute old list, ' + label + ' ---');
      const t = await newTab(browser, origin, { fast: true });
      await boot(t, origin);
      await stageUp(t.page);
      await sleep(1500);
      const ids = await t.page.evaluate(() => Array.from(document.getElementById('svReviewStage').shadowRoot.querySelectorAll('#qlList [data-id]')).map(x => x.dataset.id));
      const target = ids[0] || 'rs1';
      if (moved) t.state.cards.find(c => c.id === target).video_status = 'In Progress';
      await again(t, origin, { posts: 3000, ageCache: 30 });
      await stageUp(t.page);
      const writes0 = t.state.writeAttempts;
      await inS(t.page, '[data-ok="video"]').first().click();
      await sleep(900);
      // Not moved: he then types in the box while the fresh read lands, so the page keeps the old cards drawn (an empty box does not hold it, 864).
      const typing = !moved && await inS(t.page, '#ta').count() > 0;
      if (typing) { await inS(t.page, '#ta').first().focus(); await t.page.keyboard.type('half a note'); }
      const told = await t.page.evaluate(() => /checking what changed/i.test(document.body.innerText));
      expect(t.state.writeAttempts === writes0, label + ': nothing is saved while the old list is on screen (' + (t.state.writeAttempts - writes0) + ' writes)');
      expect(told, label + ': he is told the tab is checking what changed');
      await sleep(6000);
      const card = t.state.cards.find(c => c.id === target);
      expect(t.state.writeAttempts === writes0, label + ': the press is not sent later either (' + (t.state.writeAttempts - writes0) + ' writes)');
      if (moved) expect(card.video_status === 'In Progress', label + ': the part the SMM moved is untouched (' + card.video_status + ')');
      else {
        if (typing) {
          // The fresh list is read but not drawn yet (there are words in the box): a press is still refused.
          await t.page.evaluate(() => { const b = document.getElementById('svReviewStage').shadowRoot.querySelector('[data-ok="video"]'); if (b) b.click(); });
          await sleep(1500);
          expect(t.state.writeAttempts === writes0, label + ': while he types, the old cards stay drawn and a press on them is still refused');
          // The refused press drew the fresh list at once, with the caret still in the box: the next press goes through.
          const still = await t.page.evaluate(() => { const a = document.getElementById('svReviewStage').shadowRoot.activeElement; return !!a && a.tagName === 'TEXTAREA'; });
          expect(still, label + ': the caret stays in the box after the refused press');
        }
        const first = await t.page.evaluate(() => { const r = document.getElementById('svReviewStage').shadowRoot; const b = r.querySelector('[data-ok="video"]'); return !!b; });
        if (first) await inS(t.page, '[data-ok="video"]').first().click();
        await sleep(3000);
        expect(t.state.writeAttempts > writes0, label + ': pressed again on the fresh list, the approval is saved');
      }
      expect(t.errors.length === 0, label + ': no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }

    // ---------- pressing next or back finds the video already warm ----------
    const switchMs = {};
    for (const [label, opt] of [['off', {}], ['on', { fast: true }]]) {
      console.log('--- next card, flag ' + label + ' ---');
      const t = await newTab(browser, origin, opt);
      t.state.cards.forEach((c, i) => { c.asset_url = 'https://f.io/FixtureClip' + (i + 1); });
      t.state.viewDelay = 900;   // a slow video address, as live
      await boot(t, origin);
      await stageUp(t.page);
      await t.page.waitForFunction(() => { const r = document.getElementById('svReviewStage').shadowRoot; const v = r.querySelector('.fv-video'); return !!v && v.readyState >= 2; }, null, { timeout: 30000 });
      await sleep(2500);
      const asked = (t.state.reqLog || []).filter(x => /frameio-view/.test(x.path)).length;
      console.log('     Frame.io reads (address + comments per card) by then: ' + asked);
      expect(asked >= 4, label + ': the next card\'s video address and comments were asked for while the first card was on stage (' + asked + ')');
      // Press the second card in the list and time how long until its video can play.
      const ms = await t.page.evaluate(async () => {
        const r = document.getElementById('svReviewStage').shadowRoot;
        const chips = r.querySelectorAll('#qlList [data-id]').length ? r.querySelectorAll('#qlList [data-id]') : r.querySelectorAll('#skList .chipp');
        const before = r.querySelector('.fv-player');
        const t0 = performance.now();
        chips[1].click();
        for (let i = 0; i < 400; i++) {
          await new Promise(res => setTimeout(res, 20));
          const p = r.querySelector('.fv-player'), v = p && p.querySelector('video');
          // The new card's own player (the old one is replaced), with its video ready to play.
          if (p && p !== before && v && v.readyState >= 2 && p.getAttribute('data-state') !== 'loading') return Math.round(performance.now() - t0);
        }
        return -1;
      });
      switchMs[label] = ms;
      console.log('     press next to video ready: ' + ms + ' ms');
      expect(ms > 0, label + ': the second card\'s video became ready');
      expect(t.errors.length === 0, label + ': no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }
    // A cold card waits the 900 ms video address read; a warm one does not. Both rows must be warm now.
    for (const k of ['off', 'on']) expect(switchMs[k] > 0 && switchMs[k] < 900 - 400, 'next card, flag ' + k + ': the video is ready well before a cold 900 ms address read (' + switchMs[k] + ' ms)');
  } finally {
    await browser.close();
    server.close();
  }
  console.log('\nkasper-fast-boot: ' + checks + ' checks, ' + (failures.length ? failures.length + ' FAILED' : 'all passed'));
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
