'use strict';
/* split-load-browser.js -- who gets the code how (plan step 2).
 *
 * docs/plans/2026-09-28-load-per-tab-plan.md. With src/index/split.json off,
 * index.html carries the whole script inline and there is nothing to choose;
 * this checks exactly that. With the split build (switch on, or the CI
 * split-preview job's --force-split), it checks, fully offline:
 *   - the intake and onboarding forms, the SMM weekly report and a signed-out
 *     visitor get "full": the one js/sv-full-*.js file, the same code that was
 *     inline (also in a browser that holds a staff sign-in);
 *   - signed-in staff, and (plan step 5, split.json "clients": true) a client
 *     link with or without a staff sign-in, get "parts": every js/sv-NN-* file,
 *     in order, and every one of them ran;
 *   - a client link never fetches the on-demand staff areas, not even quietly
 *     in the background, and boots and draws its review card without them;
 *   - the per-browser way back, ?split=0, works on a client link too;
 *   - a code file that fails to download makes the page reload itself once,
 *     not loop, and not be left half-loaded silently.
 * The CI preview job also builds with --force-split=parts, where everyone gets
 * the parts; there the client link must get parts too.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serveStatic, formatFailures } = require('./prod-test-utils');
const { seedStaffGate } = require('../../../qa/staff-gate-seed');
const { CORS, clientLinkCard, clientLinkRoute, clientLinkUrl } = require('./client-link-fixture');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const split = html.includes('/* SyncView loader.');
const forcedParts = /var FORCE = "parts";/.test(html);
const clientsOn = /var CLIENTS = true;/.test(html);
const clientLinkWant = forcedParts || clientsOn ? 'parts' : 'full';

const empty = r => (r.request().method() === 'OPTIONS'
  ? r.fulfill({ status: 204, headers: CORS, body: '' })
  : r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: '[]' }).catch(() => {}));

async function load(browser, origin, { url, staff, route, dropFirstPart }) {
  const context = await browser.newContext();
  await context.route(u => !/^http:\/\/127\.0\.0\.1/.test(u.toString()), route || empty);
  let dropped = 0;
  if (dropFirstPart) {
    // The first staff code file fails once, as a flaky download would.
    await context.route(/\/js\/sv-01-[\w-]+\.js$/, r => (dropped++ === 0 ? r.fulfill({ status: 503, body: '' }) : r.continue()));
  }
  if (staff) await seedStaffGate(context);
  const page = await context.newPage();
  let navigations = 0;
  // Count document loads, not address changes (boot rewrites the address).
  page.on('request', r => { if (r.resourceType() === 'document' && r.frame() === page.mainFrame()) navigations++; });
  await page.goto(origin + url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.navTo === 'function', null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(800);
  const state = await page.evaluate(() => ({
    load: self.__svLoad || null,
    ran: self.__svParts || [],
    booted: typeof window.navTo === 'function',
  }));
  await context.close();
  return Object.assign(state, { navigations, dropped });
}

// Each area's views; the first is also used for the refresh, Retry and
// background checks, and every one must draw on demand from a cold start.
const LAZY_VIEWS = {
  tiktok: [{ route: 'tiktok-upload', drawn: '.tk-page #tkFormCol' }],
  templates: [
    { route: 'templates', drawn: '.tpl-index-centered, [data-sv-save-ind="templates"]' },
    { route: 'filming-plans', drawn: '.fp-view:not(.boot-page-skeleton)' },   // the boot placeholder carries .fp-view too; waiting for it let the check run before the code downloaded (CI, PR 2220)
  ],
  workload: [{ route: 'workload', drawn: '.workload-view' }],
  kasper: [
    { route: 'kasper', drawn: '.kasper-wrap:not(.boot-page-skeleton) > .kasper-subtabs' },   // the section tabs: since 2026-12-15 the review page's one header is permanent on Kasper's tab and hides the old title block (.kasper-head);   // while the code downloads, svWithArea (040) draws the boot skeleton's Kasper shape, .kasper-head included: on a busy runner the wait matched it before the code was even asked for ("saw 0" downloads, CI split-preview (2) on 49896f2)
    { route: 'client-credentials', drawn: '.sv-staff-page' },
  ],
};
// On-demand areas that are not tabs: something on a page loads them when a switch says yes, and nobody else ever
// downloads them (no background fetch). Each names the test that opens it.
const SWITCH_ONLY = {
  reviewstage: 'test/review-stage-browser.js (the new review page, loaded by 188 only when its switch is on)',
  phone: 'test/phone-new-browser.js (the new phone interface, loaded by 002 and 400 only on a phone that has it)',
  form: 'test/phone-form-browser.js (the onboarding form one question at a time, loaded by 400 only on a phone whose switch says so)',
};
async function lazyChecks(browser, origin, failures) {
  const lazyNames = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'index', 'split.json'), 'utf8')).lazy || [];
  for (const name of lazyNames) {
    if (SWITCH_ONLY[name]) {
      const context = await browser.newContext();
      await context.route(u => !/^http:\/\/127\.0\.0\.1/.test(u.toString()), empty);
      const fetched = [];
      await context.route(new RegExp(`/js/sv-(\\d\\d-)?${name}-(start-)?[0-9a-f]+\\.js$`), r => { fetched.push(r.request().url()); return r.continue(); });
      await seedStaffGate(context);
      const page = await context.newPage();
      await page.goto(origin + '/', { waitUntil: 'load' });
      await page.waitForFunction(() => typeof window.navTo === 'function', null, { timeout: 20000 });
      await page.waitForTimeout(6500);   // past the background fetch of the other areas
      const st = await page.evaluate(n => ({ lazy: !!(self.__svLoad && self.__svLoad.lazy && self.__svLoad.lazy[n]), ran: (self.__svParts || []).some(f => f.includes('-' + n + '-')) }), name);
      if (!st.lazy) failures.push(`${name}: not listed as on demand in the parts page`);
      if (st.ran || fetched.length) failures.push(`${name}: downloaded with nothing asking for it (${fetched.length} download(s))`);
      console.log(`split-load: ${name} (switch only, opened by ${SWITCH_ONLY[name]}): ${st.lazy ? 'listed' : 'NOT listed'}, ${fetched.length} download(s) with the switch off`);
      await context.close();
      continue;
    }
    const views = LAZY_VIEWS[name];
    const view = views && views[0];
    if (!view) { failures.push(`lazy area "${name}" has no view in LAZY_VIEWS; add how to open it`); continue; }
    const open = async (url, opts = {}) => {
      const context = await browser.newContext();
      await context.route(u => !/^http:\/\/127\.0\.0\.1/.test(u.toString()), empty);
      let fail = opts.failFirst ? 2 : 0;      // no connection: the script, and the page's own second ask (040, _svAreaAwait)
      const fetched = [];
      await context.route(new RegExp(`/js/sv-\\d\\d-${name}-[0-9a-f]+\\.js$`), r => { fetched.push(r.request().url()); return fail-- > 0 ? r.abort() : r.continue(); });
      await seedStaffGate(context);
      await context.addInitScript(() => { try { localStorage.removeItem('syncview_nav'); } catch (e) {} });
      const page = await context.newPage();
      await page.goto(origin + url, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => typeof window.navTo === 'function', null, { timeout: 20000 });
      return { context, page, fetched };
    };
    // 1. Not in the first download; opening the tab fetches it and draws.
    for (const view of views) {
      const { context, page, fetched } = await open('/');
      const early = await page.evaluate(n => ({ lazy: self.__svLoad && self.__svLoad.lazy && self.__svLoad.lazy[n], ran: (self.__svParts || []).some(f => f.includes('-' + n + '-')) }), name);
      if (!early.lazy) failures.push(`${name}: not listed as on demand in the parts page`);
      if (early.ran) failures.push(`${name}: its code ran before anyone asked for it`);
      await page.evaluate(r => navTo(r), view.route);
      const drew = await page.waitForSelector(view.drawn, { timeout: 15000 }).then(() => true, () => false);
      if (!drew) failures.push(`${name}: opening ${view.route} never drew it`);
      // What it waited for must be drawn by the area's own code: a selector that also matches the page's static shell
      // (a boot placeholder) is seen before the code is even asked for, and the download count below races.
      else if (!(await page.evaluate(n => (self.__svParts || []).some(f => f.includes('-' + n + '-')), name))) failures.push(`${name}: "${view.drawn}" was on screen before its code ran; it must name something only that code draws`);
      if (fetched.length !== 1) {
        // Say why, so a red names its cause: what the wait matched (the loading shape svWithArea copies from the boot
        // skeleton, or the real page), the boot route, and which parts ran.
        const why = await page.evaluate(sel => { const el = document.querySelector(sel); return { inLoadingShape: !!(el && el.closest('.boot-page-skeleton, .sv-area-loading')), bootNav: document.documentElement.getAttribute('data-boot-nav') || '', parts: (self.__svParts || []).map(f => f.replace(/^.*\//, '')) }; }, view.drawn).catch(() => null);
        failures.push(`${name}: expected one download of its code for ${view.route}, saw ${fetched.length} (${JSON.stringify(why)})`);
      }
      console.log(`split-load: ${name} on demand (${view.route}): ${drew ? 'drawn' : 'NOT drawn'} after ${fetched.length} download(s)`);
      await context.close();
    }
    // 2. Refresh while on the tab.
    {
      const { context, page } = await open('/#' + view.route);
      const drew = await page.waitForSelector(view.drawn, { timeout: 15000 }).then(() => true, () => false);
      if (!drew) failures.push(`${name}: a refresh on its tab never drew it`);
      await context.close();
    }
    // 3. No connection: Retry at once, then it draws. (A file the site does not have yet: test/part-missing-browser.js.)
    {
      const { context, page, fetched } = await open('/', { failFirst: true });
      await page.evaluate(r => navTo(r), view.route);
      const retry = await page.waitForSelector('[data-sv-area-retry]', { timeout: 15000 }).then(() => true, () => false);
      if (!retry) failures.push(`${name}: a failed download showed no Retry`);
      else {
        await page.click('[data-sv-area-retry]');
        const drew = await page.waitForSelector(view.drawn, { timeout: 15000 }).then(() => true, () => false);
        if (!drew) failures.push(`${name}: Retry after a failed download never drew it`);
      }
      console.log(`split-load: ${name} failed download: Retry ${retry ? 'shown' : 'MISSING'}, ${fetched.length} download(s)`);
      await context.close();
    }
    // 5. A refresh on the tab while the LAST always-loaded parts are slow: the
    // area's chunk arrives first and must wait for them (it uses names they
    // define), not run early and leave the page on "Loading...".
    if (name === 'kasper') {
      const context = await browser.newContext();
      await context.route(u => !/^http:\/\/127\.0\.0\.1/.test(u.toString()), empty);
      await context.route(/\/js\/sv-\d\d-core-[0-9a-f]+\.js$/, async r => {
        const res = await r.fetch();
        const body = await res.text();
        if (body.includes('const KASPER_SUBTABS')) await new Promise(ok => setTimeout(ok, 2500));
        await r.fulfill({ response: res, body });
      });
      await seedStaffGate(context);
      await context.addInitScript(() => { try { localStorage.removeItem('syncview_nav'); } catch (e) {} });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.goto(origin + '/#kasper', { waitUntil: 'domcontentloaded' });
      const drew = await page.waitForSelector(view.drawn, { timeout: 20000 }).then(() => true, () => false);
      if (!drew) failures.push(`${name}: a refresh with slow always-loaded parts never drew it (the area ran before they did)`);
      if (errors.some(e => /is not defined|before initialization/.test(e))) failures.push(`${name}: the area ran before the always-loaded parts: ${errors[0]}`);
      console.log(`split-load: ${name} refresh with slow core parts: ${drew ? 'drawn' : 'NOT drawn'}`);
      await context.close();
    }
    // 6. A button that loads the area (not a tab): a failed download says so.
    if (name === 'kasper') {
      const { context, page } = await open('/', { failFirst: true });
      await page.evaluate(() => _ccOpenModal('Sample Client'));
      const toast = await page.waitForSelector('.sv-toast', { timeout: 15000 }).then(() => true, () => false);
      if (!toast) failures.push(`${name}: a failed download from the Credentials button showed no message`);
      console.log(`split-load: ${name} failed download from a button: message ${toast ? 'shown' : 'MISSING'}`);
      await context.close();
    }
    // 4. Fetched quietly in the background after the first screen.
    {
      const { context, page } = await open('/');
      const ok = await page.waitForFunction(n => (self.__svParts || []).some(f => f.includes('-' + n + '-')), name, { timeout: 15000 }).then(() => true, () => false);
      if (!ok) failures.push(`${name}: never fetched in the background`);
      await context.close();
    }
  }
}

(async () => {
  const server = await serveStatic();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true });
  const failures = [];
  try {
    if (!split) {
      const s = await load(browser, origin, { url: '/', staff: true });
      if (s.load) failures.push('split.json is off, yet the page ran the loader');
      if (!s.booted) failures.push('single-file page did not boot');
      console.log('split-load: switch off, whole script inline: ' + (failures.length ? 'FAIL' : 'ok'));
    } else {
      const cases = [
        ['client link', { url: clientLinkUrl('', 'calendar'), route: clientLinkRoute('calendar') }, clientLinkWant],
        ['intake form', { url: '/?intake=1' }, forcedParts ? 'parts' : 'full'],
        ['onboarding form', { url: '/?onboarding=1' }, forcedParts ? 'parts' : 'full'],
        ['signed-out visitor', { url: '/' }, forcedParts ? 'parts' : 'full'],
        // Public entries opened in a browser that also holds a staff sign-in,
        // by their clean addresses too (svRoute rewrites them before the loader).
        ['intake form, staff browser, clean path', { url: '/intake', staff: true }, forcedParts ? 'parts' : 'full'],
        ['intake form, staff browser', { url: '/?intake=1', staff: true }, forcedParts ? 'parts' : 'full'],
        ['onboarding form, staff browser, clean path', { url: '/onboarding/qa-fixture', staff: true }, forcedParts ? 'parts' : 'full'],
        ['onboarding form, staff browser', { url: '/?onboarding=1', staff: true }, forcedParts ? 'parts' : 'full'],
        ['SMM weekly report, staff browser', { url: '/#smm-weekly-report', staff: true }, forcedParts ? 'parts' : 'full'],
        ['client link, staff browser', { url: clientLinkUrl('', 'calendar'), route: clientLinkRoute('calendar'), staff: true }, clientLinkWant],
        ['signed-in staff', { url: '/', staff: true }, 'parts'],
        ['signed-in staff, Calendar', { url: '/#calendar', staff: true }, 'parts'],
      ];
      for (const [label, opts, want] of cases) {
        const s = await load(browser, origin, opts);
        if (!s.load) { failures.push(`${label}: the loader did not run`); continue; }
        if (s.load.mode !== want) failures.push(`${label}: got "${s.load.mode}", expected "${want}"`);
        const missing = s.load.files.filter(f => !s.ran.includes(f));
        if (missing.length) failures.push(`${label}: ${missing.length} code file(s) did not run: ${missing.join(', ')}`);
        if (want === 'full' && (s.load.files.length !== 1 || !/^js\/sv-full-[0-9a-f]{12}\.js$/.test(s.load.files[0]))) failures.push(`${label}: full mode should load exactly one js/sv-full file`);
        if (!s.booted) failures.push(`${label}: the app did not boot`);
        console.log(`split-load: ${label}: ${s.load.mode}, ${s.ran.length} file(s) ran`);
      }
      // The per-browser way back: ?split=0 sends this browser the single file and
      // sticks; ?split=1 clears it. (Skipped when everyone is forced onto parts.)
      if (!forcedParts) {
        const context = await browser.newContext();
        await context.route(u => !/^http:\/\/127\.0\.0\.1/.test(u.toString()), empty);
        await seedStaffGate(context);
        const page = await context.newPage();
        const modeAt = async url => {
          await page.goto(origin + url, { waitUntil: 'domcontentloaded' });
          await page.waitForFunction(() => typeof window.navTo === 'function', null, { timeout: 20000 });
          return page.evaluate(() => self.__svLoad && self.__svLoad.mode);
        };
        const steps = [['/', 'parts'], ['/?split=0', 'full'], ['/', 'full'], ['/#calendar', 'full'], ['/?split=1', 'parts'], ['/', 'parts']];
        for (const [url, want] of steps) {
          const got = await modeAt(url);
          if (got !== want) failures.push(`opt-out: staff at ${url} got "${got}", expected "${want}"`);
        }
        console.log('split-load: per-browser opt-out (?split=0 sticks, ?split=1 clears): ' + (failures.some(f => f.startsWith('opt-out')) ? 'FAIL' : 'ok'));
        await context.close();
      }
      // Client links (plan step 5). Parts, no quiet download of the staff areas
      // (a client has none of those tabs), the review card still draws, and the
      // per-browser way back works on a client link. (Not when everyone is
      // forced onto parts, and only when split.json has "clients": true.)
      if (!forcedParts && clientsOn) {
        const LAZY_FILE = /\/js\/sv-\d\d-(tiktok|templates|workload|kasper)-[0-9a-f]{12}\.js$/;
        for (const surface of ['calendar', 'samples', 'analytics']) {
          const context = await browser.newContext();
          await context.route(u => !/^http:\/\/127\.0\.0\.1/.test(u.toString()), clientLinkRoute(surface));
          const fetchedLazy = [];
          const errors = [];
          const page = await context.newPage();
          page.on('request', r => { if (LAZY_FILE.test(new URL(r.url()).pathname)) fetchedLazy.push(r.url()); });
          page.on('pageerror', e => errors.push(e.message));
          await page.goto(origin + clientLinkUrl('', surface), { waitUntil: 'load' });
          const card = clientLinkCard(surface);
          const drew = card ? await page.waitForSelector(card, { timeout: 20000 }).then(() => true, () => false) : true;
          // The staff areas are fetched about 2.5 s after load; wait well past that.
          await page.waitForTimeout(6500);
          const state = await page.evaluate(() => ({ mode: self.__svLoad && self.__svLoad.mode, client: self.__svLoad && self.__svLoad.client, lazyKnown: Object.keys((self.__svLoad && self.__svLoad.lazy) || {}).sort(), ran: self.__svParts || [], files: (self.__svLoad && self.__svLoad.files) || [] }));
          if (state.mode !== 'parts' || state.client !== true) failures.push(`client link (${surface}): expected parts with client=true, got ${JSON.stringify({ mode: state.mode, client: state.client })}`);
          if (state.files.some(f => !state.ran.includes(f))) failures.push(`client link (${surface}): a code file did not run`);
          if (state.lazyKnown.join() !== 'form,kasper,phone,reviewstage,templates,tiktok,workload') failures.push(`client link (${surface}): on-demand areas are not registered for a later load: ${state.lazyKnown.join()}`);
          if (fetchedLazy.length) failures.push(`client link (${surface}): fetched staff-only code it does not use: ${fetchedLazy.join(', ')}`);
          if (!drew) failures.push(`client link (${surface}): the review card did not draw on the parts`);
          if (errors.length) failures.push(`client link (${surface}): page errors: ${errors.slice(0, 2).join(' | ')}`);
          console.log(`split-load: client link (${surface}): parts, ${state.ran.length} file(s) ran, ${fetchedLazy.length} staff-only download(s), card ${card ? (drew ? 'drawn' : 'NOT drawn') : 'n/a'}`);
          await context.close();
        }
        {
          const context = await browser.newContext();
          await context.route(u => !/^http:\/\/127\.0\.0\.1/.test(u.toString()), clientLinkRoute('calendar'));
          const page = await context.newPage();
          // Which script loaded is not enough: the link itself must also be accepted
          // (a client link with an extra key was once refused as "This link isn't valid").
          const modeAt = async url => {
            await page.goto(origin + url, { waitUntil: 'domcontentloaded' });
            await page.waitForFunction(() => typeof window.navTo === 'function', null, { timeout: 20000 });
            const drew = await page.waitForSelector(clientLinkCard('calendar'), { timeout: 20000 }).then(() => true, () => false);
            const invalid = /This link isn.t valid/.test(await page.evaluate(() => document.body.innerText || ''));
            return { mode: await page.evaluate(() => self.__svLoad && self.__svLoad.mode), ok: drew && !invalid };
          };
          const base = clientLinkUrl('', 'calendar');
          const steps = [[base, 'parts'], [base + '&split=0', 'full'], [base, 'full'], [base + '&split=1', 'parts'], [base, 'parts']];
          for (const [url, want] of steps) {
            const got = await modeAt(url);
            if (got.mode !== want || !got.ok) failures.push(`client opt-out: ${url.replace(/[?].*?(&split=\d)?$/, '?...$1')} got "${got.mode}" (link accepted and card drawn: ${got.ok}), expected "${want}" and an accepted link`);
          }
          console.log('split-load: client link opt-out (?split=0 sticks, ?split=1 clears): ' + (failures.some(f => f.startsWith('client opt-out')) ? 'FAIL' : 'ok'));
          await context.close();
        }
      }
      // On-demand areas (split.json "lazy"): staff start without their code,
      // get it when the tab opens (or on a refresh there), see Retry when the
      // download fails, and get it quietly in the background otherwise.
      await lazyChecks(browser, origin, failures);
      const r = await load(browser, origin, { url: '/', staff: true, dropFirstPart: true });
      if (r.dropped < 2) failures.push(`failed download: the page did not retry the missing file (requests: ${r.dropped})`);
      if (r.navigations !== 2) failures.push(`failed download: expected exactly one reload, saw ${r.navigations - 1}`);
      if (!r.booted || (r.load && r.load.files.some(f => !r.ran.includes(f)))) failures.push('failed download: the page was not whole after its one reload');
      console.log(`split-load: failed download: ${r.navigations - 1} reload, then ${r.ran.length} file(s) ran`);
    }
  } finally {
    await browser.close();
    server.close();
  }
  if (failures.length) {
    console.error(formatFailures('split-load failures', failures));
    process.exit(1);
  }
  console.log('split-load: PASS');
})().catch(err => { console.error(err); process.exit(1); });
