'use strict';
/* inline-handlers-browser.js -- every button's code exists, on every screen.
 *
 * Plan: docs/plans/2026-09-28-load-per-tab-plan.md, step 1 (safety nets).
 *
 * Buttons in SyncView name their code in text: onclick="_calOpen('p1')". The
 * browser looks that name up on `window` only when the button is clicked. If
 * the code lives in a file that has not loaded yet (on-demand loading), or is
 * private to an ES module and was never put on `window`, the click does
 * nothing and no error appears anywhere. Every check before this one passes.
 *
 * This opens each screen for real, fully offline, reads every on* attribute
 * in the rendered page, and fails for any function it names that is not on
 * `window` at that moment. Screens:
 *   - every staff tab (admin, Kasper unlocked), after it has drawn;
 *   - the signed-out entry links (intake, both onboarding forms);
 *   - the client link on Calendar and on Sample reviews, with a review card
 *     opened so its Approve / Request change buttons are on screen.
 * Every request outside the local server is answered locally and empty; no
 * backend, key or client data is needed.
 *
 * Runtime-switch guard (plan step 13, docs/plans/2026-09-24-modularization-c3-plan.md).
 * Today every function is on `window` for free, because the page is one classic
 * script. Real ES modules keep their names private, so each module ends with
 * one generated `Object.assign(window, {...})` (scripts/check-modules.js
 * --write-window-exports). This suite proves the blocks are complete against
 * what the screens really draw: every function a rendered handler names must
 * be in some module's block (unless it is a browser built-in), and no block may
 * name a browser built-in (copying onto window would overwrite it).
 */
const { chromium } = require('playwright');
const { serveStatic, formatFailures } = require('./prod-test-utils');
const { seedStaffGate } = require('../../../qa/staff-gate-seed');

const SETTLE_MS = Number(process.env.INLINE_HANDLERS_SETTLE_MS || 1500);
const { CORS, clientLinkRoute, clientLinkUrl, clientLinkCard } = require('./client-link-fixture');
const fs = require('fs');
const path = require('path');

// The names the modules' window export blocks carry, read from the sources.
function windowExportNames() {
  const dir = path.join(__dirname, '..', '..', '..', 'src', 'index');
  const names = new Set();
  for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.js.part'))) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const m of text.matchAll(/Object\.assign\(window, \{([\s\S]*?)\n    \}\);/g)) {
      for (const n of m[1].split(',').map(x => x.trim()).filter(Boolean)) names.add(n);
    }
  }
  return names;
}

// Reads the rendered page: every function an on* attribute calls, and which
// of them are not on window right now.
const collect = () => {
  const KW = new Set(['if', 'for', 'while', 'switch', 'return', 'function', 'typeof', 'new', 'catch', 'void', 'delete', 'in', 'of', 'await']);
  const names = new Set();
  for (const el of document.querySelectorAll('*')) {
    for (const a of el.attributes) {
      if (!/^on[a-z]+$/.test(a.name)) continue;
      for (const m of a.value.matchAll(/(^|[^.\w$])([A-Za-z_$][\w$]*)\s*\(/g)) if (!KW.has(m[2])) names.add(m[2]);
    }
  }
  // Resolvable the way the click resolves it (the page's global scope); and,
  // separately, whether it is on window, which real ES modules will need.
  const resolves = n => { try { return (0, eval)('typeof ' + n) === 'function'; } catch (e) { return false; } };
  return {
    names: [...names],
    checked: names.size,
    missing: [...names].filter(n => !resolves(n)).sort(),
    notOnWindow: [...names].filter(n => resolves(n) && typeof window[n] !== 'function').sort(),
  };
};

async function openContext(browser, route) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  await context.route(url => !/^http:\/\/127\.0\.0\.1/.test(url.toString()), route);
  return context;
}
const emptyAnswer = r => {
  if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS, body: '' });
  // Time Off only exists when its flag is on; turn it on so its view renders.
  if (/\/rest\/v1\/syncview_runtime_flags/.test(r.request().url()) && /pto_v1/.test(r.request().url())) {
    return r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify([{ key: 'pto_v1', value: { mode: 'on' } }]) }).catch(() => {});
  }
  return r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: '[]' }).catch(() => {});
};

const notOnWindow = new Set();
const seenNames = new Set();
async function check(page, label, failures, totals) {
  const r = await page.evaluate(collect);
  totals.push(`${label} ${r.checked}`);
  for (const n of r.notOnWindow) notOnWindow.add(n);
  for (const n of r.names) seenNames.add(n);
  if (!r.checked) failures.push(`${label}: no inline handlers found on screen; the screen probably did not draw`);
  if (r.missing.length) failures.push(`${label}: ${r.missing.length} button function(s) do not exist: ${r.missing.slice(0, 12).join(', ')}`);
}

(async () => {
  const server = await serveStatic();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true });
  const failures = [];
  const totals = [];
  let builtin = [];
  try {
    // Staff tabs.
    {
      const context = await openContext(browser, emptyAnswer);
      await seedStaffGate(context);
      await context.addInitScript(() => {
        try { sessionStorage.setItem('syncview_kasper_unlocked', 'ok'); localStorage.removeItem('syncview_nav'); } catch (e) {}
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(String(e && e.message || e)));
      await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => typeof window.navTo === 'function' && document.getElementById('navLinear'));
      await page.waitForTimeout(SETTLE_MS);
      const tabs = await page.evaluate(() => [...document.querySelectorAll('#headerNav > .header-nav-btn')]
        .filter(a => a.getClientRects().length && getComputedStyle(a).display !== 'none').map(a => a.id));
      if (tabs.length < 5) failures.push(`expected the staff tab row, found ${tabs.length} visible tabs`);
      // On Kasper's tab the header lives in a side panel (2026-12-15): open it with the rail button first, as a person does.
      const navClick = async id => {
        if (await page.evaluate(() => document.documentElement.classList.contains('sv-kpage') && !document.documentElement.classList.contains('sv-kpanel-open'))) await page.click('#svKRailBtn');
        await page.click('#' + id);
      };
      for (const id of tabs) {
        await navClick(id);
        await page.waitForTimeout(SETTLE_MS);
        await check(page, `staff ${id}`, failures, totals);
      }
      // Kasper's subtabs (Review, Editors, Time Off, Hiring, Onboarding,
      // Credentials, Clients, ...), including the ones behind "More": each is
      // opened through the same function its button calls, and must mount
      // before its buttons are read.
      await navClick('navKasper');
      await page.waitForTimeout(SETTLE_MS);
      const subtabs = await page.evaluate(() => [...new Set([...document.querySelectorAll('.kasper-subtab[data-kasper-tab]')]
        .map(b => b.getAttribute('data-kasper-tab')))]);
      if (subtabs.length < 3) failures.push(`expected Kasper's subtabs, found ${subtabs.length}`);
      // The Leads item opens /leads in a NEW browser tab (Sidney, 16 Dec 2026):
      // record window.open instead of letting it open a real tab.
      await page.evaluate(() => { window.__svOpened = []; window.open = (u, t) => { window.__svOpened.push([String(u), String(t)]); return null; }; });
      for (const key of subtabs) {
        await page.evaluate(k => _kasperGotoTab(k), key);
        await page.waitForTimeout(SETTLE_MS);
        // The Messages subtab opens inside Kasper's tab (the review page's one header, permanent since 2026-12-15).
        if (key === 'replies') {
          const nav = await page.evaluate(() => currentNav);
          const embedded = await page.evaluate(() => !!document.querySelector('#kasperContent [data-msg-embed]'));
          if (nav !== 'kasper' || !embedded) { failures.push(`Kasper replies: did not open Messages inside the tab (on ${nav}, embedded ${embedded})`); continue; }
          await check(page, 'staff Kasper Messages', failures, totals);
          continue;
        }
        // The Leads item opens the Leads page (route "leads", 328-crm-leads) in a
        // new browser tab: it must ask for /leads in "_blank" and stay on Kasper's tab;
        // then the Leads page itself is opened here and its own buttons are checked.
        if (key === 'leads') {
          const opened = await page.evaluate(() => window.__svOpened.splice(0));
          const nav = await page.evaluate(() => currentNav);
          if (!opened.some(([u, t]) => /\/leads$/.test(u) && t === '_blank') || nav !== 'kasper') {
            failures.push(`Kasper leads: did not open the Leads page in a new tab (opened ${JSON.stringify(opened)}, on ${nav})`); continue;
          }
          await page.evaluate(() => navTo('leads'));
          await page.waitForTimeout(SETTLE_MS);
          const at = await page.evaluate(() => currentNav);
          if (at !== 'leads') { failures.push(`Leads page did not open (on ${at})`); continue; }
          await check(page, 'staff Leads page', failures, totals);
          // The Leads page hides the SyncView bar on purpose (Sidney, 5 Dec), so go back the way its own links do.
          await page.evaluate(() => navTo('kasper'));
          await page.waitForTimeout(SETTLE_MS);
          continue;
        }
        const now = await page.evaluate(() => _kasperState.tab);
        if (now !== key) { failures.push(`Kasper ${key}: subtab did not mount (on ${now})`); continue; }
        await check(page, `staff Kasper ${key}`, failures, totals);
      }
      // Standalone staff views that have an address but no top-level tab.
      for (const route of ['time-off', 'smm-weekly-reports', 'client-credentials']) {
        await page.evaluate(r => { location.hash = '#' + r; }, route);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => typeof window.navTo === 'function');
        await page.waitForTimeout(SETTLE_MS);
        const at = await page.evaluate(() => currentNav);
        if (at !== route) { failures.push(`${route}: view did not mount (currentNav ${at})`); continue; }
        await check(page, `staff ${route}`, failures, totals);
      }
      if (errors.length) failures.push(`staff tabs: page errors: ${errors.slice(0, 2).join(' | ')}`);
      await context.close();
    }

    // Signed-out entry links.
    for (const [label, url] of [['intake link', '/?intake=1'], ['onboarding form', '/?onboarding=1'], ['onboarding AI form', '/?onboarding=ai']]) {
      const context = await openContext(browser, emptyAnswer);
      const page = await context.newPage();
      await page.goto(origin + url, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(SETTLE_MS * 2);
      await check(page, label, failures, totals);
      await context.close();
    }

    // Client link, with a review card open.
    for (const [label, surface] of [['client calendar', 'calendar'], ['client sample reviews', 'samples']]) {
      const context = await openContext(browser, clientLinkRoute(surface));
      const page = await context.newPage();
      await page.goto(clientLinkUrl(origin, surface), { waitUntil: 'domcontentloaded' });
      const sel = clientLinkCard(surface);
      const drew = await page.waitForSelector(sel, { timeout: 20000 }).then(() => true, () => false);
      if (!drew) { failures.push(`${label}: review card never drew`); await context.close(); continue; }
      await page.click(`${sel} .kcard-expand-btn`);
      await page.waitForSelector(`${sel} .cal-review-approve-btn`, { timeout: 5000 }).catch(() => failures.push(`${label}: Approve button never appeared`));
      await check(page, label, failures, totals);
      await context.close();
    }
    // Which of the names are browser built-ins (a blank page has none of ours).
    const blankContext = await browser.newContext();
    const blank = await blankContext.newPage();
    builtin = await blank.evaluate(names => names.filter(n => n in window), [...new Set([...seenNames, ...windowExportNames()])]);
    await blankContext.close();
  } finally {
    await browser.close();
    server.close();
  }
  console.log(`inline-handlers: functions checked per screen: ${totals.join('; ')}`);
  // A function a button calls that resolves but is not a property of window
  // (a top-level const, say) would stop working under real modules.
  if (notOnWindow.size) failures.push(`${notOnWindow.size} handler function(s) resolve but are not on window: ${[...notOnWindow].sort().join(', ')}`);

  // Runtime-switch guard: the generated window export blocks against what the
  // screens drew.
  const exported = windowExportNames();
  const builtinSet = new Set(builtin);
  const unexported = [...seenNames].filter(n => !builtinSet.has(n) && !exported.has(n)).sort();
  const collisions = [...exported].filter(n => builtinSet.has(n)).sort();
  if (unexported.length) failures.push(`${unexported.length} function(s) a drawn button calls are in no module's window export block (run: node scripts/check-modules.js --write-window-exports): ${unexported.slice(0, 12).join(', ')}`);
  if (collisions.length) failures.push(`window export block(s) name a browser built-in, which the copy would overwrite: ${collisions.join(', ')}`);
  console.log(`inline-handlers: ${exported.size} names in window export blocks; ${seenNames.size} distinct names drawn on screen; ${unexported.length} unexported, ${collisions.length} built-in collisions`);
  if (failures.length) {
    console.error(formatFailures('inline-handlers failures', failures));
    process.exit(1);
  }
  console.log('inline-handlers: PASS');
})().catch(err => { console.error(err); process.exit(1); });
