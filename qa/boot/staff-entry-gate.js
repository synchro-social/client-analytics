// STAFF ENTRY GATE — the door to SyncView.
//
// The shared staff password was retired on 2026-09-10. Entry is now the same
// roster-name + personal role key that already gated every capability, and the
// property this file exists to hold is the one that is easy to lose in a
// refactor: THE SAVED IDENTITY IS NOT A CREDENTIAL. localStorage is writable by
// hand, so a stored blob may only decide what to PAINT; what opens the door is
// the key-verify Edge Function agreeing. Everything below drives the real page
// in a real browser with the backend stubbed.
//
// It lives here rather than in test/ because test/run-all.js auto-discovers
// every test/*.js and that lane is dependency-free by contract: a Playwright
// suite there fails the `unit` job on a runner that never installs a browser.
//
// Run: node qa/boot/staff-entry-gate.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', '..');
const MEMBER = { id: 'm_admin', name: 'Gate Admin', role: 'admin', team: 'graphics' };
const ROSTER = [MEMBER, { id: 'm_smm', name: 'Gate Smm', role: 'smm', team: null }];

let failures = 0;
function ok(condition, message) {
  if (condition) console.log('  ok  ' + message);
  else { failures++; console.log('  FAIL  ' + message); }
}

function serve() {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      const rel = decodeURIComponent(req.url.split('?')[0]);
      const file = rel === '/' ? '/index.html' : rel;
      try {
        const body = fs.readFileSync(path.join(ROOT, file));
        res.writeHead(200, { 'Content-Type': file.endsWith('.png') ? 'image/png' : 'text/html' });
        res.end(body);
      } catch (e) { res.writeHead(404); res.end(''); }
    });
    server.listen(0, () => resolve(server));
  });
}

// keyVerify: 'ok' | 401 | 'down'. `suffix` is appended to the address (the
// Linear tab is opened with '?prod=1'); `prodRows` answers the two big
// SyncLinear reads with an empty list so a case can count how often each is asked.
async function openPage(browser, origin, { identity, keyVerify, suffix, prodRows, storage, init }) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.addInitScript(value => {
    if (value) localStorage.setItem('syncview_staff_identity_v1', value);
    else localStorage.removeItem('syncview_staff_identity_v1');
  }, identity ? JSON.stringify(identity) : null);
  // Extra saved keys, written once (a reload must see what the page left).
  if (storage) await context.addInitScript(items => {
    if (sessionStorage.getItem('gate_seeded')) return;
    sessionStorage.setItem('gate_seeded', '1');
    for (const k of Object.keys(items)) localStorage.setItem(k, items[k]);
  }, storage);
  if (init) await context.addInitScript(init);
  // Playwright tries the most recently registered route first, so this
  // catch-all goes in BEFORE the specific stubs or it swallows them.
  await context.route('**/*', route => (route.request().url().startsWith(origin) ? route.continue() : route.abort()));
  await context.route('**/rest/v1/team_members**', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify(ROSTER)
  }));
  if (prodRows) {
    for (const table of ['production_deliverables_browser_v1', 'batches']) {
      await context.route('**/rest/v1/' + table + '**', route => route.fulfill({
        status: 200, contentType: 'application/json', body: '[]'
      }));
    }
  }
  await context.route('**/functions/v1/key-verify', route => {
    if (keyVerify === 401) return route.fulfill({ status: 401, contentType: 'application/json', body: '{"ok":false}' });
    if (keyVerify === 'down') return route.abort();
    return route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ ok: true, role: MEMBER.role, member: MEMBER })
    });
  });
  const page = await context.newPage();
  // Every outbound URL, so a gated case can prove the app did not go and load
  // anything behind the cover.
  const requests = [];
  page.on('request', request => requests.push(request.url()));
  await page.goto(origin + '/index.html' + (suffix || ''), { waitUntil: 'domcontentloaded' });
  return { context, page, requests };
}

// Reads the gate is allowed to make before anyone is verified:
//   - `key-verify`, which is the door itself;
//   - `team_members`, the roster that fills the name picker;
//   - `syncview_runtime_flags`, which module-level primers read outside init().
//     Those rows are feature switches — a key and a boolean — with no client or
//     staff content in them, and the publishable key can read them from any
//     browser regardless of this gate, so they are configuration, not the
//     "anon-readable staff datasets" this case exists to keep out.
// Everything else reaching Supabase, the Sheet, or n8n is data a signed-out
// visitor must not have caused.
function staffDataReads(requests) {
  return requests.filter(url => {
    if (url.indexOf('/functions/v1/key-verify') !== -1) return false;
    if (url.indexOf('/rest/v1/team_members') !== -1) return false;
    if (url.indexOf('/rest/v1/syncview_runtime_flags') !== -1) return false;
    return /\/rest\/v1\/|\/functions\/v1\/|docs\.google\.com|gviz|n8n\.cloud/.test(url);
  });
}

const state = page => page.evaluate(() => ({
  cover: getComputedStyle(document.getElementById('staffGateOverlay')).display !== 'none',
  card: !!document.getElementById('staffIdentityOverlay'),
  cancel: !!document.getElementById('staffIdentityCancel'),
  stored: !!localStorage.getItem('syncview_staff_identity_v1'),
  verified: typeof _syncviewStaffIdentityValid === 'function' ? _syncviewStaffIdentityValid() : null,
  headerVisible: !!document.querySelector('header.header')
    && getComputedStyle(document.querySelector('header.header')).display !== 'none'
}));

function identity(verifiedAt) {
  return { key: 'gate-role-key', role: MEMBER.role, member: MEMBER, verified_at: verifiedAt };
}

(async () => {
  const server = await serve();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    // 1. No identity at all: the gate is the whole page and cannot be dismissed.
    {
      const { context, page, requests } = await openPage(browser, origin, { identity: null, keyVerify: 'ok' });
      await page.waitForSelector('#staffIdentityForm', { timeout: 15000 });
      const before = await state(page);
      ok(before.cover && before.card, 'a signed-out visit lands on the sign-in gate');
      ok(!before.cancel, 'the entry card has no "Not now": there is nothing behind it to dismiss to');
      await page.keyboard.press('Escape');
      await page.mouse.click(8, 8);
      await page.waitForTimeout(250);
      const after = await state(page);
      ok(after.cover && after.card, 'Escape and a backdrop click do not open the app');

      // Signing in with a key the verifier accepts lifts the gate and boots.
      await page.locator('#staffIdentityMemberBtn').click();
      await page.locator('[data-cc-select-option]', { hasText: MEMBER.name }).first().click();
      await page.locator('#staffIdentityKey').fill('gate-role-key');
      await page.locator('#staffIdentitySubmit').click();
      await page.waitForFunction(() => !document.getElementById('staffIdentityOverlay'), { timeout: 15000 });
      const signedIn = await state(page);
      ok(!signedIn.cover && signedIn.verified === true, 'a verified role key opens the app');
      ok(signedIn.headerVisible, 'and the app chrome is actually there behind it');
      // Keeps the two negatives below honest: if a verified boot stopped
      // reading anything, "no staff data behind the cover" would pass for the
      // wrong reason.
      await page.waitForTimeout(1500);
      ok(staffDataReads(requests).length > 0,
        'a verified boot does go and read staff data, so the gated cases below are '
        + 'a real absence rather than a vacuous one');
      await context.close();
    }

    // 2. THE LOAD-BEARING NEGATIVE: a hand-written identity is not a key.
    //    This is what anyone can do in devtools; the verifier is what decides.
    {
      const { context, page, requests } = await openPage(browser, origin, {
        identity: identity(new Date().toISOString()), keyVerify: 401
      });
      await page.waitForSelector('#staffIdentityForm', { timeout: 15000 });
      const forged = await state(page);
      ok(forged.cover && forged.card, 'a stored identity the verifier rejects gets the gate, not the app');
      ok(!forged.stored, 'and the rejected identity is cleared rather than left to try again');
      ok(forged.verified === false, 'nothing is treated as verified on that path');
      // Codex's second P1 on #1385: painting the cover is not the same as not
      // booting. init() used to run on past the failed verification into
      // fetchAll(), so the staff datasets arrived behind the overlay -- visible
      // in devtools, and the overlay is one node removal away.
      await page.waitForTimeout(1500);
      const leaked = staffDataReads(requests);
      ok(leaked.length === 0,
        'THE LOAD-BEARING NEGATIVE: a rejected identity loads NO staff data behind the '
        + 'cover -- boot aborts, it does not merely paint over a running app'
        + (leaked.length ? ' (leaked: ' + leaked.length + ')' : ''));
      await context.close();
    }

    // 3. THE OTHER LOAD-BEARING NEGATIVE, and the one this file exists for
    //    after Codex's P1 on #1385: a verifier outage is NOT a way in. An
    //    earlier revision admitted the shell when the stored identity carried
    //    a recent `verified_at` -- but that field lives in the same blob the
    //    attacker writes, and blocking only the verifier request is something
    //    any visitor can do, so the "outage" was manufacturable on demand.
    {
      const { context, page, requests } = await openPage(browser, origin, {
        identity: identity(new Date().toISOString()), keyVerify: 'down'
      });
      await page.waitForSelector('#staffIdentityForm', { timeout: 15000 });
      const down = await state(page);
      ok(down.cover && down.card,
        'a fresh `verified_at` plus a blocked verifier does NOT open the shell: '
        + 'the door fails closed on every verification failure, not just a 401');
      ok(down.verified === false, 'and nothing on that path is treated as verified');
      await page.waitForTimeout(1500);
      const leakedDown = staffDataReads(requests);
      ok(leakedDown.length === 0, 'and a blocked verifier loads no staff data either'
        + (leakedDown.length ? ' (leaked: ' + leakedDown.length + ')' : ''));
      await context.close();
    }

    // 3b. TODAY'S SAVED PAGE (owner, 2026-10-07). The boot shell paints the
    //     last Today this person saw, straight from storage, before the app
    //     runs, but only once the staff check has passed: a stored identity
    //     the verifier refuses (or cannot reach) never shows it, not even
    //     briefly, and the saved page is deleted (Codex P1 on PR 1987).
    {
      const d = new Date();
      const day = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      // The shape number the app writes, read from its source so the next bump cannot break this test.
      const savedV = Number((fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'index', '097-today.js.part'), 'utf8').match(/const TDY_SAVED_V = (\d+);/) || [])[1]);
      if (!savedV) throw new Error('TDY_SAVED_V not found in 097-today.js.part');
      // The storage steward (006) clears every rebuildable cache, the saved Today page included, on the first load of a
      // browser that has not seen its current epoch. A real returning visitor has; so does this one. Read from source
      // so the next epoch bump cannot break this test.
      const epoch = (fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'index', '006-storage-steward.html.part'), 'utf8').match(/var EPOCH = '([^']+)'/) || [])[1];
      if (!epoch) throw new Error('EPOCH not found in 006-storage-steward.html.part');
      const saved = JSON.stringify({ v: savedV, who: MEMBER.id + '|' + MEMBER.role, at: Date.now(), day,
        html: '<div class="tdy-top"><h1 class="tdy-date">Gate day</h1></div><p class="tdy-big">GATE-SAVED-MARKER</p>' });
      const watch = () => {
        window.__sawEarly = false;
        new MutationObserver(() => { if (document.querySelector('[data-tdy-early]')) window.__sawEarly = true; })
          .observe(document, { childList: true, subtree: true });
      };
      for (const [kv, label] of [[401, 'rejected'], ['down', 'unreachable']]) {
        const { context, page } = await openPage(browser, origin, {
          identity: identity(new Date().toISOString()), keyVerify: kv, suffix: '#today',
          storage: { syncview_today_paint_v1: saved, syncview_store_epoch_v1: epoch }, init: watch
        });
        await page.waitForSelector('#staffIdentityForm', { timeout: 15000 });
        await page.waitForTimeout(500);
        const after = await page.evaluate(() => ({
          shown: !!document.querySelector('[data-tdy-early]') || document.getElementById('content').innerText.indexOf('GATE-SAVED-MARKER') >= 0,
          kept: !!localStorage.getItem('syncview_today_paint_v1')
        }));
        ok(!after.shown && await page.evaluate(() => window.__sawEarly === false),
          'a saved Today page is never painted, not even briefly, when the staff check is ' + label);
        ok(!after.kept, 'and the saved page is deleted (' + label + ')');
        await context.close();
      }
      {
        const { context: c2, page } = await openPage(browser, origin, {
          identity: identity(new Date().toISOString()), keyVerify: 'ok', suffix: '#today',
          storage: { syncview_today_paint_v1: saved, syncview_store_epoch_v1: epoch }, init: watch
        });
        await page.waitForTimeout(800);
        ok(await page.evaluate(() => window.__sawEarly === true), 'with a passing staff check the saved Today page is painted by the boot shell');
        await c2.close();
      }
      {
        const other = JSON.stringify({ ...JSON.parse(saved), who: 'someone-else|smm' });
        const { context: c3, page } = await openPage(browser, origin, {
          identity: identity(new Date().toISOString()), keyVerify: 'ok', suffix: '#today',
          storage: { syncview_today_paint_v1: other, syncview_store_epoch_v1: epoch }, init: watch
        });
        await page.waitForTimeout(800);
        ok(await page.evaluate(() => window.__sawEarly === false), "another person's saved Today page is never painted");
        await c3.close();
      }
    }

    // 4. The same holds for an old identity: there is no timestamp, recent or
    //    stale, that substitutes for the server answering.
    {
      const stale = new Date(Date.now() - 40 * 60 * 60 * 1000).toISOString();
      const { context, page } = await openPage(browser, origin, { identity: identity(stale), keyVerify: 'down' });
      await page.waitForSelector('#staffIdentityForm', { timeout: 15000 });
      const expired = await state(page);
      ok(expired.cover && expired.card, 'an older stored identity gates just the same when the verifier is unreachable');
      await context.close();
    }

    // 4b. THE SAME TWO NEGATIVES ON THE LINEAR TAB (?prod=1). The <head> boot
    //     script starts page one of the batches and live-deliverables reads
    //     (SyncLinear early read, 2026-10-01) as soon as the early key-verify
    //     passes. It must wait for that check exactly as Today's does: a
    //     rejected or unreachable verifier sends neither request.
    const bigReads = requests => requests.filter(url =>
      /\/rest\/v1\/(production_deliverables_browser_v1|batches)\?/.test(url));
    for (const [keyVerify, label] of [[401, 'a rejected'], ['down', 'an unreachable']]) {
      const { context, page, requests } = await openPage(browser, origin, {
        identity: identity(new Date().toISOString()), keyVerify, suffix: '?prod=1'
      });
      await page.waitForSelector('#staffIdentityForm', { timeout: 15000 });
      await page.waitForTimeout(1500);
      ok(bigReads(requests).length === 0,
        label + ' verifier on the Linear tab sends neither the batches nor the deliverables read'
        + (bigReads(requests).length ? ' (sent: ' + bigReads(requests).length + ')' : ''));
      const leaked = staffDataReads(requests);
      ok(leaked.length === 0, 'and loads no other staff data either' + (leaked.length ? ' (leaked: ' + leaked.length + ')' : ''));
      await context.close();
    }
    {
      // The positive that keeps those two honest: a verified boot on the same
      // address DOES read both, and each first page is asked ONCE (the app
      // takes the head's answer instead of asking again).
      const { context, page, requests } = await openPage(browser, origin, {
        identity: identity(new Date().toISOString()), keyVerify: 'ok', suffix: '?prod=1', prodRows: true
      });
      await page.waitForFunction(() => typeof _syncviewStaffIdentityValid === 'function' && _syncviewStaffIdentityValid(), { timeout: 15000 });
      await page.waitForTimeout(2500);
      const firstPages = requests.filter(url => /\/rest\/v1\/(production_deliverables_browser_v1|batches)\?/.test(url) && !/[?&]id=gt\./.test(url)
        && !/status=in\./.test(url) && /order=id\.asc/.test(url));
      const live = firstPages.filter(url => /production_deliverables_browser_v1/.test(url) && /status\.not\.in/.test(url));
      const batches = firstPages.filter(url => /\/rest\/v1\/batches\?/.test(url));
      // Since 24 Dec 2026 each list is read in stretches of ids side by side (PROD_LIVE_CUTS and PROD_BATCH_CUTS in 210): one
      // first page per stretch, and still none of them asked twice.
      const source = fs.readFileSync(path.join(__dirname, '../../src/index/210-production-state-writes.js.part'), 'utf8');
      const stretches = name => JSON.parse(source.match(new RegExp('const ' + name + ' = (\\[[^\\]]+\\]);'))[1].replace(/'/g, '"')).length + 1;
      const once = (urls, name) => urls.length === stretches(name) && new Set(urls).size === urls.length;
      ok(once(live, 'PROD_LIVE_CUTS') && once(batches, 'PROD_BATCH_CUTS'),
        'a verified boot on the Linear tab asks for the first page of each stretch of the live deliverables and of the batches once '
        + '(' + live.length + ' and ' + batches.length + '): the head\'s early answer is reused, not asked for twice');
      await context.close();
    }

    // 5. Signing out returns to the door, not to a usable app.
    {
      const { context, page } = await openPage(browser, origin, {
        identity: identity(new Date().toISOString()), keyVerify: 'ok'
      });
      await page.waitForFunction(() => typeof _syncviewStaffIdentityClear === 'function', { timeout: 15000 });
      await page.waitForTimeout(800);
      ok(!(await state(page)).cover, 'a verified identity boots straight into the app');
      await page.evaluate(() => _syncviewStaffIdentityClear());
      await page.waitForTimeout(400);
      const out = await state(page);
      ok(out.cover, 'signing out drops the gate back over the running app');
      await context.close();
    }

    // 6. Surfaces with their own access model are NOT staff surfaces and must
    //    never see this gate. A client whose share link stops working because
    //    of a staff-side change is the worst outcome this change could have.
    for (const [suffix, label] of [['?intake=1', 'the client intake link'],
                                   ['#smm-weekly-report', 'the SMM weekly entry'],
                                   ['?c=someclient&t=sometoken', 'a client share link'],
                                   ['?onboarding=1', 'the onboarding funnel']]) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      await context.route('**/*', route => (route.request().url().startsWith(origin) ? route.continue() : route.abort()));
      const page = await context.newPage();
      await page.goto(origin + '/index.html' + suffix, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1500);
      const gated = await page.evaluate(() => getComputedStyle(document.getElementById('staffGateOverlay')).display !== 'none');
      ok(!gated, label + ' never meets the staff gate');
      await context.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  console.log(failures ? `\nstaff-entry-gate: ${failures} check(s) failed ❌` : '\nstaff-entry-gate: all checks passed ✅');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
