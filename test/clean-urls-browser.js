'use strict';
require('./helpers/closed-browser');
// Clean addresses (docs/features/CLEAN_URLS.md). Drives the real page offline
// in a headless browser, behind the local server that answers the way the host
// does (scripts/pages-site.js: the rule file _redirects serves the app page at
// every clean address, anything else is 404.html with a 404 status). Proves:
//   1. every old address forwards to its clean path, and loading the old
//      address or the clean path lands on the same screen with the same
//      client and card (the legacy form the app routes on is identical);
//   2. client share links and the onboarding forms are never touched;
//   3. every clean address, top-level or deep, is answered by the app page
//      itself, and no load in this whole run goes through the hop address
//      (/?sv_path=...) that the stubs and 404.html use on other hosts;
//   4. on a nested path every same-origin image, icon, stylesheet and script
//      loads (nothing 404s), the same set as at the root;
//   5. Kasper is admin-only: an SMM gets no tab and /kasper sends them home;
//      a remembered admin keeps the tab while the sign-in check is failing;
//   6. Onboarding and Client Credentials open at their own paths for an SMM;
//   7. calendar and sample card links (clean, old and copied) focus the card,
//      keep it in the address while open and drop it when it is closed.
// Uses fixture ids only: no client names, slugs or tokens.
const assert = require('assert/strict');
const { chromium } = require('playwright');
const { seedStaffIdentity } = require('../qa/staff-gate-seed.js');
const site = require('../scripts/pages-site.js');

const ADMIN = { id: 'qa_admin', name: 'QA Admin', role: 'admin', team: null };
const SMM = { id: 'qa_smm', name: 'QA Smm', role: 'smm', team: null };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS' };

// Every page load that went through the hop address, in any context of this run.
const hops = [];

async function newContext(browser, member, opts = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  context.on('request', req => { if (req.isNavigationRequest() && /[?&]sv_path=/.test(req.url())) hops.push(new URL(req.url()).search); });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => {
    const req = route.request(); const url = req.url();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    // An invented client that only the Clients Info sheet knows (not the
    // built-in seed list), so a fresh browser has to wait for the roster.
    if (opts.cards && /docs\.google\.com/.test(url)) {
      const csv = /Clients%20Info|Clients\+Info|Clients Info/.test(url) ? 'client_name\n' + opts.cards.name + '\n' : 'client_name,date\n';
      return route.fulfill({ status: 200, contentType: 'text/csv', headers: cors, body: csv });
    }
    if (opts.sheetsDown && /docs\.google\.com/.test(url)) return route.fulfill({ status: 500, headers: cors, body: 'down' });
    if (/\/functions\/v1\/key-verify/.test(url)) {
      if (opts.verifierDown) return route.fulfill({ status: 503, contentType: 'application/json', headers: cors, body: '{"ok":false}' });
      return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ ok: true, role: member.role, member }) });
    }
    if (opts.cards) {
      const m = /\/rest\/v1\/(calendar_posts|sample_reviews)\?.*client=eq\.([^&]+)/.exec(url);
      if (m && decodeURIComponent(m[2]) === opts.cards.slug) {
        return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(opts.cards.rows(m[1])) });
      }
    }
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: /\/rest\/v1\//.test(url) ? '[]' : '{}' });
  });
  if (member) await seedStaffIdentity(context, member);
  // What the app starts from: the address right after the forward, and the
  // legacy form (with its client and card) before any screen logic runs.
  // Recorded in the microtask right after the router script finishes, before
  // the next script (the app) can run.
  await context.addInitScript(() => {
    let value;
    Object.defineProperty(window, 'svRoute', {
      configurable: true,
      get() { return value; },
      set(v) {
        value = v;
        queueMicrotask(() => {
          try {
            window.__svBootUrl = location.pathname + location.search + location.hash;
            window.__svBootLegacy = v.hash() + '|' + v.search();
          } catch (e) {}
        });
      },
    });
  });
  if (opts.rememberAdmin) await context.addInitScript(() => { try { localStorage.setItem('syncview_kasper_admin_seen', '1'); } catch (e) {} });
  return context;
}

// Where a load ends up: the address bar, the screen, and the legacy form the
// app routes on (which carries the client and card).
async function land(ctxOrPage, base, address) {
  // A fresh tab per address, so one case's history cannot steer the next.
  const page = ctxOrPage.newPage ? await ctxOrPage.newPage() : ctxOrPage;
  await page.goto(base + address, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof currentNav !== 'undefined' && !document.documentElement.hasAttribute('data-boot-nav'), null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(400);
  const out = await page.evaluate(() => {
    const u = new URL(location.href);
    return {
      bootUrl: window.__svBootUrl,
      bootLegacy: window.__svBootLegacy,
      url: u.pathname + u.search + u.hash,
      nav: typeof currentNav !== 'undefined' ? currentNav : null,
      legacy: window.svRoute ? window.svRoute.hash() + '|' + window.svRoute.search() : null,
      kasperTab: !!(document.getElementById('navKasper') && document.getElementById('navKasper').style.display !== 'none'),
    };
  });
  if (ctxOrPage.newPage) await page.close();
  return out;
}

// old address -> clean path, and the screen both must land on
const ADMIN_CASES = [
  ['/#production', '/synclinear', 'production'],
  ['/?prod=1#production', '/synclinear', 'production'],
  ['/?prod=1&d=del_fixture_1#production', '/synclinear/del_fixture_1', 'production'],
  ['/?prod=1&batch=batch_fixture_1', '/synclinear/batch/batch_fixture_1', 'production'],
  ['/#linear', '/submit', 'linear'],
  ['/#workload', '/workload', 'workload'],
  ['/#calendar', '/calendar', 'calendar'],
  ['/#calendar/fixture-client/p_fixture_1', '/calendar/fixture-client/p_fixture_1', 'calendar'],
  ['/#templates', '/templates', 'templates'],
  ['/#templates/fixture-client', '/templates/fixture-client', 'templates'],
  ['/?prod=1', '/synclinear', 'production'],
  ['/#time-off', '/time-off', null],
  ['/#smm-weekly-report', '/smm-weekly-report', 'smm-weekly-report'],
  ['/#filming-plans', '/filming-plans', 'filming-plans'],
  ['/#tiktok-upload', '/post', 'tiktok-upload'],   // the Post tab (TikTok and Instagram), once TikTok Upload
  ['/#sample-reviews', '/sample-reviews', 'sample-reviews'],
  ['/?sxr=1#sample-reviews/fixture-client/p_fixture_1', '/sample-reviews/fixture-client/p_fixture_1?sxr=1', 'sample-reviews'],
  ['/#samples', '/sample-reviews', 'sample-reviews'],
  ['/#samples/fixture-client/p_fixture_1', '/sample-reviews/fixture-client/p_fixture_1', 'sample-reviews'],
  ['/#smm-weekly-reports?week=2026-09-21', '/smm-weekly-reports?week=2026-09-21', 'smm-weekly-reports'],
  ['/#kasper', '/kasper', 'kasper'],
  ['/#kasper/hiring-process', '/kasper/hiring-process', 'kasper'],
  ['/?Kasper=1', '/kasper', 'kasper'],
  ['/rocio', '/graphics_review', 'kasper'],   // the graphics board's first address
  ['/?board=rocio#kasper', '/graphics_review', 'kasper'],
  ['/graphics_review', '/graphics_review', 'kasper'],
  ['/video_review', '/video_review', 'kasper'],
  ['/?Kasper=1#calendar', '/calendar', 'calendar'],
  ['/#staff-onboarding', '/onboarding', 'staff-onboarding'],
  ['/#client-credentials', '/client-credentials', 'client-credentials'],
  ['/?intake=1', '/intake', null],
  ['/?onboarding_view=fixture-client', '/onboarding/fixture-client', null],
  ['/', '/', null],
];

(async () => {
  const server = await site.pagesServer(site.ROOT);
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  let checks = 0;
  const fails = [];
  const check = (ok, msg) => { if (ok) checks++; else fails.push(msg); };
  try {
    // 1. Old addresses forward, and old and new land on the same screen.
    const ctx = await newContext(browser, ADMIN);
    const errors = [];
    ctx.on('page', pg => pg.on('pageerror', e => errors.push(e.message)));
    // A real roster client (read from the page, never written here) so the
    // calendar and sample-review deep links resolve to an actual client.
    const probe = await ctx.newPage();
    await probe.goto(base + '/', { waitUntil: 'domcontentloaded' });
    await probe.waitForFunction(() => typeof WL_CLIENT_NAMES !== 'undefined' && WL_CLIENT_NAMES.length > 0, null, { timeout: 20000 });
    const slug = await probe.evaluate(() => wlNormalizeClient(WL_CLIENT_NAMES[0]));
    await probe.close();
    const cases = ADMIN_CASES.map(c => c.map(v => typeof v === 'string' ? v.replace(/fixture-client/g, slug) : v));
    for (const [oldAddr, clean, nav] of cases) {
      const fromOld = await land(ctx, base, oldAddr);
      const fromNew = await land(ctx, base, clean);
      const label = oldAddr.replace(slug, '<client>');
      check(fromOld.bootUrl === clean, `${label}: forwarded to ${String(fromOld.bootUrl).replace(slug, '<client>')}`);
      check(fromNew.bootUrl === clean, `${label}: clean path changed at load`);
      check(fromOld.bootLegacy === fromNew.bootLegacy, `${label}: the app starts from different addresses for old and new`);
      check(fromOld.url === fromNew.url, `${label}: old and new settle on different addresses`);
      check(fromOld.legacy === fromNew.legacy, `${label}: old and new settle on different screens state`);
      check(fromOld.nav === fromNew.nav, `${label}: screen ${fromOld.nav} vs ${fromNew.nav}`);
      if (nav) check(fromNew.nav === nav, `${label}: screen ${fromNew.nav}, expected ${nav}`);
    }
    // The client and card reach the app intact.
    const deepCal = await land(ctx, base, `/calendar/${slug}/p_fixture_1`);
    check(deepCal.bootLegacy === `#calendar/${slug}/p_fixture_1|`, 'calendar deep link carries client and card');
    const deepTpl = await land(ctx, base, `/templates/${slug}`);
    check(deepTpl.bootLegacy === `#templates/${slug}|`, 'templates deep link carries the client');
    // The Post tab's old address, /tiktok-upload, still opens it (and shows /post).
    const oldPost = await land(ctx, base, '/tiktok-upload');
    check(oldPost.nav === 'tiktok-upload' && oldPost.url === '/post', `/tiktok-upload: screen ${oldPost.nav} at ${oldPost.url}, expected the Post tab at /post`);
    const deepProd = await land(ctx, base, '/synclinear/del_fixture_1');
    check(/[?&]d=del_fixture_1/.test(deepProd.bootLegacy), 'SyncLinear deep link carries the card');
    check(errors.length === 0, 'page errors: ' + errors.slice(0, 3).join(' | '));

    const page = await ctx.newPage();
    // In-app navigation writes clean paths; back returns to the previous screen.
    await land(page, base, '/workload');
    await page.evaluate(() => navTo('calendar'));
    check((await page.evaluate(() => location.pathname)).startsWith('/calendar'), 'navTo(calendar) shows a /calendar path');
    await page.goBack();
    await page.waitForTimeout(500);
    const back = await page.evaluate(() => ({ p: location.pathname, nav: currentNav }));
    check(back.p === '/workload' && back.nav === 'workload', `back: ${JSON.stringify(back)}`);
    // Copy-link style builders produce clean absolute addresses.
    const copy = await page.evaluate(() => svRoute.cleanAbs('/#calendar/fixture-client/p_fixture_1'));
    check(copy === base + '/calendar/fixture-client/p_fixture_1', 'copy link: ' + copy);
    // The menu links point at clean paths.
    const hrefs = await page.$$eval('#headerNav .header-nav-btn', els => els.map(e => e.getAttribute('href')));
    check(hrefs.every(h => /^\/[a-z-]*$/.test(h)), 'menu hrefs: ' + hrefs.join(' '));
    await ctx.close();

    // 2. Share links and onboarding forms are left exactly as they are.
    const anon = await newContext(browser, null);
    const ap = await anon.newPage();
    for (const addr of ['/?c=Fixture%20Client&v=calendar&t=fixture-token', '/?sxr=1&c=Fixture%20Client&v=sample-reviews&t=fixture-token', '/onboarding_form', '/ai_onboarding_form']) {
      await ap.goto(base + addr, { waitUntil: 'domcontentloaded' });
      await ap.waitForTimeout(600);
      const u = await ap.evaluate(() => location.pathname + location.search + location.hash);
      check(u === addr, `${addr} must not change, became ${u}`);
    }
    await anon.close();

    // 3. Every clean address is answered by the app page itself: status 200 and the page's own
    // bytes, top-level or deep. A path the app does not own still gets 404.html, which sends it home.
    const appPage = await (await fetch(base + '/')).text();
    for (const addr of ['/synclinear', '/submit', '/workload', '/calendar', '/templates', '/kasper', '/onboarding', '/client-credentials', '/intake', '/post', '/tiktok-upload',
      '/calendar/fixture-client/p_fixture_1', '/synclinear/del_fixture_1', '/synclinear/batch/batch_fixture_1', '/kasper/hiring-process', '/onboarding/fixture-client']) {
      const r = await fetch(base + addr);
      check(r.status === 200 && (await r.text()) === appPage, `${addr} is answered by the app page itself (status ${r.status})`);
    }
    const unknown = await fetch(`${base}/unknown/fixture`);
    check(unknown.status === 404 && /sv_path/.test(await unknown.text()), 'a path the app does not own is served by 404.html');

    // 4. Every same-origin asset loads on a nested path, same set as the root.
    const assetsAt = async (addr) => {
      const c = await newContext(browser, ADMIN);
      const p = await c.newPage();
      const seen = new Map();
      p.on('response', r => {
        const u = new URL(r.url());
        if (u.origin !== base || r.request().resourceType() === 'document') return;
        seen.set(u.pathname, r.status());
      });
      p.on('requestfailed', r => { const u = new URL(r.url()); if (u.origin === base) seen.set(u.pathname, 'failed'); });
      await p.goto(base + addr, { waitUntil: 'load' });
      await p.waitForTimeout(1500);
      // Force every menu icon to paint so its background image is requested.
      await p.evaluate(() => document.querySelectorAll('.header-nav-ico').forEach(e => getComputedStyle(e).backgroundImage));
      await p.waitForTimeout(300);
      await c.close();
      return seen;
    };
    const rootAssets = await assetsAt('/');
    const nestedAssets = await assetsAt('/calendar/fixture-client/p_fixture_1');
    const bad = [...nestedAssets].filter(([, s]) => s !== 200 && s !== 304);
    check(bad.length === 0, 'assets failing on a nested path: ' + JSON.stringify(bad));
    check(nestedAssets.size > 0 && [...nestedAssets.keys()].some(k => k.startsWith('/nav-icons/')), 'menu icons were requested on the nested path: ' + [...nestedAssets.keys()].join(' '));
    const missing = [...rootAssets.keys()].filter(k => !nestedAssets.has(k));
    check(missing.length === 0, 'assets loaded at / but not on the nested path: ' + missing.join(' '));
    check(![...nestedAssets.keys()].some(k => k.startsWith('/calendar/')), 'nothing resolved relative to the nested path');

    // 5. Kasper is admin-only, and a remembered admin is never locked out. A refused tab falls back to Home, which
    // opens the Calendar while Analytics is hidden (its default, session Detour).
    const smm = await newContext(browser, SMM);
    const sp = await smm.newPage();
    const smmKasper = await land(sp, base, '/kasper');
    check(smmKasper.nav === 'calendar' && !smmKasper.kasperTab, `SMM on /kasper: ${JSON.stringify(smmKasper)}`);
    const smmParam = await land(sp, base, '/?Kasper=1');
    check(smmParam.nav === 'calendar' && !smmParam.kasperTab, `SMM with ?Kasper=1: ${JSON.stringify(smmParam)}`);
    // 6. The pages SMMs use stay reachable at their own paths.
    for (const [addr, nav] of [['/onboarding', 'staff-onboarding'], ['/client-credentials', 'client-credentials'], ['/filming-plans', 'filming-plans'], ['/time-off', null], ['/smm-weekly-report', 'smm-weekly-report'], ['/sample-reviews', 'sample-reviews']]) {
      const r = await land(sp, base, addr);
      if (nav) check(r.nav === nav, `SMM ${addr}: screen ${r.nav}`);
      check(r.url.split('?')[0] === addr || r.nav === 'calendar', `SMM ${addr}: address ${r.url}`);
    }
    const onb = await land(sp, base, '/onboarding');
    const onbText = await sp.evaluate(() => (document.getElementById('kasperContent') || {}).innerText || '');
    check(onb.nav === 'staff-onboarding' && !/needs an SMM or Admin sign-in/.test(onbText), 'SMM sees the onboarding page, not a sign-in wall');
    const menu = await sp.evaluate(() => ({ onb: !document.getElementById('headerOnboardingMenuItem').hidden, cc: !document.getElementById('headerCredentialsMenuItem').hidden }));
    check(menu.onb && menu.cc, 'SMM menu shows Onboarding and Client Credentials: ' + JSON.stringify(menu));
    await smm.close();

    // Kasper and the standalone staff pages do not wait on the analytics
    // sheets: they still mount when those reads fail.
    const sheetsDown = await newContext(browser, ADMIN, { sheetsDown: true });
    for (const [addr, nav] of [['/kasper', 'kasper'], ['/kasper/hiring-process', 'kasper'], ['/onboarding', 'staff-onboarding'], ['/client-credentials', 'client-credentials']]) {
      const r = await land(sheetsDown, base, addr);
      check(r.nav === nav, `${addr} with the analytics sheets down: screen ${r.nav}`);
    }
    await sheetsDown.close();

    const down = await newContext(browser, ADMIN, { verifierDown: true, rememberAdmin: true });
    const dp = await down.newPage();
    const kept = await land(dp, base, '/calendar');
    check(kept.kasperTab, 'a remembered admin keeps the Kasper tab while the sign-in check fails');
    await down.close();

    const fresh = await newContext(browser, SMM, { verifierDown: true });
    const fp = await fresh.newPage();
    const none = await land(fp, base, '/calendar');
    check(!none.kasperTab, 'no remembered admin: no Kasper tab while the check fails');
    await fresh.close();

    // 7. Card deep links open the card, keep it in the address while it is
    // open (a reload opens it again), and drop it only when it is closed.
    // An invented client that is not in the built-in seed list, so a fresh
    // browser (no saved tabs) must wait for the client roster: this is the
    // path that used to open an empty "No clients added yet" board.
    const NAME = 'Link Fixture Client';
    const TEST = 'linkfixtureclient';
    const today = new Date().toISOString().slice(0, 10);
    const cardRows = () => ['p_link_a', 'p_link_b', 'p_link_c'].map((id, i) => ({
      id, client: TEST, name: 'Link test ' + i, status: 'Draft', scheduled_date: today, sort_order: i,
    }));
    const cards = { slug: TEST, name: NAME, rows: cardRows };
    // The card that carries the ring (199-card-links: state drawn by a style rule), on whichever board.
    const RINGED = () => { const id = typeof calState === 'object' && (calState.markPid || sxrState.markPid); return id && [...document.querySelectorAll('#calBody [data-pid], #calBody [data-preview-post], #sxrBody [data-pid]')].some(x => [x.dataset.pid, x.dataset.previewPost].includes(id) && /0px 0px 0px 3px/.test(getComputedStyle(x).boxShadow)) ? id : null; };
    const focusedPid = pg => pg.evaluate(RINGED);
    const waitFocus = pg => pg.waitForFunction(RINGED, null, { timeout: 15000 }).catch(() => {});
    for (const [label, addr, clean, screen] of [
      ['calendar card link', `/calendar/${TEST}/p_link_b`, `/calendar/${TEST}/p_link_b`, 'calendar'],
      ['old calendar card link', `/#calendar/${TEST}/p_link_b`, `/calendar/${TEST}/p_link_b`, 'calendar'],
      ['sample card link', `/sample-reviews/${TEST}/p_link_b`, `/sample-reviews/${TEST}/p_link_b`, 'sample-reviews'],
      ['old #samples card link', `/#samples/${TEST}/p_link_b`, `/sample-reviews/${TEST}/p_link_b`, 'sample-reviews'],
      ['Samples copy-link', `/sample-reviews/${TEST}/p_link_b?sxr=1`, `/sample-reviews/${TEST}/p_link_b?sxr=1`, 'sample-reviews'],
    ]) {
      const cx = await newContext(browser, ADMIN, { cards });
      const pg = await cx.newPage();
      await pg.goto(base + addr, { waitUntil: 'domcontentloaded' });
      await waitFocus(pg);
      await pg.waitForTimeout(600);
      const at = () => pg.evaluate(() => location.pathname + location.search);
      check(await focusedPid(pg) === 'p_link_b', `${label}: the linked card is focused (got ${await focusedPid(pg)})`);
      check(await pg.evaluate(() => currentNav) === screen, `${label}: opens ${screen}`);
      check(await at() === clean, `${label}: card stays in the address while open (${await at()})`);
      check(!(await pg.evaluate(() => /No clients added yet/.test(document.body.innerText))), `${label}: no empty "No clients added yet" board`);
      await pg.reload({ waitUntil: 'domcontentloaded' });
      await waitFocus(pg);
      check(await focusedPid(pg) === 'p_link_b', `${label}: a reload opens the same card`);
      if (screen === 'calendar') { check(await pg.evaluate(() => calState.previewId) === 'p_link_b', `${label}: the card is open in its window, after the reload too`); await pg.keyboard.press('Escape'); }
      await pg.mouse.click(5, 880);
      await pg.waitForTimeout(300);
      check(await focusedPid(pg) === 'p_link_b' && await at() === clean, `${label}: a click elsewhere keeps the mark and the address`);
      await pg.keyboard.press('Escape');
      await pg.waitForTimeout(300);
      const closed = await at();
      check(closed === clean.replace('/p_link_b', ''), `${label}: Escape ends the mark and drops the card from the address (${closed})`);
      if (screen === 'sample-reviews') {
        // Switching client while a linked card is open moves the address too.
        await pg.goto(base + clean, { waitUntil: 'domcontentloaded' });
        await waitFocus(pg);
        const other = await pg.evaluate(() => WL_CLIENT_NAMES.find(n => sxrClientSlug(n) !== sxrClientSlug(sxrState.client)));
        await pg.evaluate(n => onSxrTabClick(n), other);
        await pg.waitForTimeout(300);
        const want = await pg.evaluate(() => '/sample-reviews/' + encodeURIComponent(sxrClientSlug(sxrState.client)));
        check((await at()).split('?')[0] === want, `${label}: switching client moves the address to the new client`);
      }
      await cx.close();
    }
    // The copy-link button writes the clean card address.
    {
      const cx = await newContext(browser, ADMIN, { cards });
      await cx.grantPermissions(['clipboard-read', 'clipboard-write']);
      const pg = await cx.newPage();
      await pg.goto(base + `/sample-reviews/${TEST}/p_link_b`, { waitUntil: 'domcontentloaded' });
      await waitFocus(pg);
      await pg.locator('#sxrBody .cal-card[data-pid="p_link_c"] .cal-card-link').click();
      await pg.locator('#cardLinkMenu [data-link-for="team"]').click();
      await pg.waitForTimeout(300);
      const copied = await pg.evaluate(() => navigator.clipboard.readText()).catch(() => '');
      check(copied === base + `/sample-reviews/${TEST}/p_link_c?sxr=1`, `Samples copy-link writes the clean card address (${copied.replace(base, '')})`);
      const p2 = await cx.newPage();
      await p2.goto(copied, { waitUntil: 'domcontentloaded' });
      await waitFocus(p2);
      check(await focusedPid(p2) === 'p_link_c', 'the copied Samples link opens that card');
      await cx.close();
    }
    // 3, the other half: every load above (old addresses, clean ones, card links, reloads) was answered at once.
    check(hops.length === 0, `${hops.length} page load(s) went through the hop address, first: ${hops[0]}`);
  } finally {
    await browser.close();
    server.close();
  }
  if (fails.length) {
    console.error(fails.map(f => '  FAIL ' + f).join('\n'));
    console.error(`clean-urls-browser: ${fails.length} failed, ${checks} passed`);
    process.exit(1);
  }
  console.log(`clean-urls-browser: ${checks} checks passed ✅`);
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
