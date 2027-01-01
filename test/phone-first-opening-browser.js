'use strict';
/*
 * THE NEW PHONE INTERFACE, ITS VERY FIRST OPENING AND SAFARI'S STRIPS (the owner's words of 28 Dec 2026; src/index 002, 025, 030, 188, 350, 400, 410).
 * First opening: a browser that does not know yet that the switch names this person shows the page as it was, until the server
 * has said who is signed in. Then:
 *   - nobody touched it: it opens again by itself, once, on the same address, and is the new one;
 *   - somebody did: it waits until they come back to it, and never with typed words in it;
 *   - the new page's first file is missing (404): it opens again once at most and stays the old page, for the team and a client;
 *   - a computer, ?phone=old and a person the switch does not name keep the page as it was, without a second opening;
 *   - "all" names every client whose link was checked, also one who came after the switch was written.
 * Strips: Safari paints the room behind the clock and behind its address bar in the colour of the frontmost fixed, full width,
 * not transparent thing 4px inside that edge, and looks again only when such a thing comes or goes (WebKit's own rule, written
 * down in 030). Safari's strips cannot be seen here; what they are read from can: that thing is ours, it has the colour the
 * screen has there, and it is a new one whenever that colour changes.
 * Real browser, fully offline, made-up people and cards. PHONE_NEW_ENGINE=webkit runs it in WebKit.
 * Run: node test/phone-first-opening-browser.js
 */
const playwright = require('playwright');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { open, CLIENT, STAFF, TOKEN } = require('./fixtures/review-stage-fixture.js');

const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, ME = '11111111-2222-4333-8444-555555555555';
const ENGINE = process.env.PHONE_NEW_ENGINE ? { engine: process.env.PHONE_NEW_ENGINE } : {};
const failures = [];
let checks = 0;
function ok(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
const flag = value => route => /phone_ui_v1/.test(decodeURIComponent(route.request().url())) ? route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify([{ key: 'phone_ui_v1', value }]) }) : route.fallback();
// As the host does: every address of the app answers with the page.
const places = async ctx => ctx.route(u => /^\/(calendar|today|kasper|messages)(\/|$)/.test(u.pathname), async route => route.fulfill({ response: await route.fetch({ url: new URL('/index.html', route.request().url()).href }) }));
const is = page => page.evaluate(() => document.documentElement.classList.contains('sv-phone-new') && !!document.querySelector('#svp .svp-v')).catch(() => false);
async function until(read, wanted = Boolean, ms = 9000) { for (const end = Date.now() + ms; ;) { const v = await read(); if (wanted(v) || Date.now() > end) return v; await sleep(80); } }

// Every opening asks for the page once. Not 'domcontentloaded': the page can open again before the first one got that far.
const counts = (page, add) => page.on('request', r => { if (r.isNavigationRequest() && r.frame() === page.mainFrame()) add(); });

/* A browser that has never been here, with the switch as it is. held: the answer who is signed in waits for go(). */
async function first(value, { wide = 390, high = 844, query = '', held = false, before } = {}) {
  const S = await createEnv(ENGINE), t = { S, loads: 0, go: null, seen: 0 };
  await places(S.ctx); await before?.(S.ctx);
  await S.ctx.route('**/rest/v1/syncview_runtime_flags**', flag(value));
  const gate = new Promise(done => { t.go = done; });
  await S.ctx.route('**/functions/v1/key-verify', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    t.seen++; if (held) await gate;
    return route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify({ ok: true, role: 'admin', member: { id: ME, name: 'Browser Staff', role: 'admin', team: null } }) });
  });
  const page = t.page = await S.newPage();
  await page.addInitScript(id => { try { const k = 'syncview_staff_identity_v1', v = JSON.parse(localStorage.getItem(k) || 'null'); if (v?.member) { v.member.id = id; localStorage.setItem(k, JSON.stringify(v)); } } catch (e) {} }, ME);
  await page.setViewportSize({ width: wide, height: high });
  counts(page, () => { t.loads++; });
  await page.goto(S.origin + '/calendar' + query, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof navTo === 'function' && typeof svWouldLoseWork === 'function', null, { timeout: 30000 });
  t.close = async () => { ok(!page.errors.length, `no page errors (${page.errors})`); await S.close(); };
  return t;
}
const away = async page => { for (const gone of [true, false]) { await page.evaluate(h => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')); }, gone).catch(() => {}); await sleep(150); } };

async function untouched() {
  const t = await first({ all: true }), at = await t.page.evaluate(() => location.pathname);
  ok(await until(async () => t.loads > 1 && await is(t.page)) && t.loads === 2, `nobody touched it: the very first opening ends as the new interface (${t.loads} openings)`);
  await sleep(2500);
  ok(t.loads === 2 && await t.page.evaluate(() => location.pathname) === at, `once, and on the same address (${t.loads})`);
  await t.page.reload({ waitUntil: 'domcontentloaded' });
  ok(await until(() => is(t.page)) && (await sleep(2000), t.loads) === 3, `the next opening is the new one from the start (${t.loads})`);
  await t.close();
}

async function touched() {
  const t = await first({ staff: [ME] }, { held: true });
  await until(async () => t.seen); await t.page.mouse.click(195, 400); await sleep(100); t.go();
  await until(() => t.page.evaluate(() => Object.keys(localStorage).some(k => k.startsWith('sv-phone-ui-seen')))); await sleep(1500);
  ok(t.loads === 1 && !await is(t.page), `somebody touched it: nothing moves under the finger (${t.loads})`);
  // Words typed meanwhile are in the page: it stays when they come back, and opens as the new one once the words are gone.
  await t.page.evaluate(() => { const b = document.createElement('textarea'); b.id = 'words'; document.getElementById('content').append(b); b.focus(); });
  await t.page.keyboard.type('half a sentence'); await away(t.page); await sleep(1500);
  const words = await t.page.evaluate(() => document.getElementById('words')?.value);
  ok(t.loads === 1 && words === 'half a sentence', `with typed words in it nothing opens again (${t.loads}, ${words})`);
  await t.page.evaluate(() => { document.activeElement.blur(); document.getElementById('words').remove(); }); await away(t.page);
  ok(await until(async () => t.loads > 1 && await is(t.page)) && t.loads === 2, `coming back to it shows the new one (${t.loads})`);
  await t.close();
}

async function stays() {
  for (const [name, value, how] of [['a computer', { all: true }, { wide: 1280, high: 800 }], ['?phone=old', { all: true }, { query: '?phone=old' }], ['somebody the switch does not name', { staff: ['someone-else'] }, {}]]) {
    const t = await first(value, how); await sleep(3500); await away(t.page); await sleep(1200);
    ok(t.loads === 1 && !await is(t.page), `${name}: the page as it was, opened once (${t.loads})`);
    await t.close();
  }
}

// The file is asked for by the page that opens again. Without it that is the old page, and it must not begin all over.
const missing = where => where.route('**/js/sv-phone-start-*.js', route => route.fulfill({ status: 404, body: 'not here' }));
const MARK = 'sv-phone-again';
async function lost(browser, origin) {
  const t = await first({ all: true }, { before: missing }); await sleep(9000);
  ok(t.loads === 2 && !await is(t.page), `its first file is missing: opened again once, then the page as it was (${t.loads})`);
  // Each of the two locks holds alone: without the mark of this tab an opening that knew already still does not begin again.
  await t.page.evaluate(k => sessionStorage.removeItem(k), MARK); await t.page.reload({ waitUntil: 'domcontentloaded' }); await sleep(5000);
  ok(t.loads === 3 && !await t.page.evaluate(k => sessionStorage.getItem(k), MARK), `an opening that knew it already asks for nothing more (${t.loads})`);
  await t.close();
  const c = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 844, context: { isMobile: true, hasTouch: true } }); let loads = 0;
  await missing(c.page); await c.page.route('**/rest/v1/syncview_runtime_flags**', flag({ all: true }));
  counts(c.page, () => { loads++; });
  await c.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' }); await sleep(9000);
  ok(loads === 2 && !await is(c.page), `the same on a client's link (${loads})`);
  await c.ctx.close();
}

async function clients(browser, origin) {
  // "slow link check": the switch's answer is in before the server has said whose link this is. It happened by chance, now always.
  for (const [name, value, wanted, slow] of [['a client who came after the switch was written', { all: true, clients: ['another-client'] }, true], ['the same, with a slow link check', { all: true, clients: ['another-client'] }, true, 2000], ['a client it does not name', { clients: ['another-client'] }, false]]) {
    const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 844, context: { isMobile: true, hasTouch: true } }); let loads = 0;
    await t.page.route('**/rest/v1/syncview_runtime_flags**', flag(value));
    if (slow) await t.page.route('**/functions/v1/client-token-verify', async route => { await sleep(slow); await route.fallback(); });
    counts(t.page, () => { loads++; });
    await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
    if (wanted) await until(async () => loads > 1 && await is(t.page), Boolean, 15000); else await sleep(6000);
    ok(await is(t.page) === wanted && loads === (wanted ? 2 : 1), `${name}: ${wanted ? 'the new interface, by itself' : 'the page as it was'} (${loads})`);
    ok(!t.errors.length, `no page errors (${t.errors})`);
    await t.ctx.close();
  }
}

/* ---- the strips ---- */
// WebKit's rule, 4px inside the edge, and the colour that is really on the screen beside it.
const edge = (page, side, x) => page.evaluate(([side, x]) => {
  const y = side === 'top' ? 4 : innerHeight - 4, high = e => +getComputedStyle(e).zIndex || 0;
  const all = [...document.querySelectorAll('body *')].filter(e => { const s = getComputedStyle(e), b = s.position === 'fixed' && s.visibility === 'visible' && e.getBoundingClientRect(); return b && b.top <= y && b.bottom >= y && b.left <= 0 && b.right >= innerWidth && b.height > 10 && !/, 0\)$|transparent/.test(s.backgroundColor); });
  const e = all.sort((a, b) => high(a) - high(b)).pop();
  if (e) e._no = e._no || (window.__no = (window.__no || 0) + 1);
  return e ? { ours: e.classList.contains('svp-edge'), colour: getComputedStyle(e).backgroundColor.match(/\d+/g).slice(0, 3).map(Number), no: e._no, taps: getComputedStyle(e).pointerEvents } : null;
}, [side, x]);
async function pixel(page, x, y) {
  const png = (await page.screenshot({ clip: { x, y, width: 2, height: 2 } })).toString('base64');
  return page.evaluate(async src => { const i = new Image(); i.src = 'data:image/png;base64,' + src; await i.decode(); const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = 2; g.drawImage(i, 0, 0); return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3); }, png);
}
const near = (a, b) => !!a && !!b && a.every((v, i) => Math.abs(v - b[i]) <= 4);
async function strips(theme) {
  const S = await createEnv(ENGINE); await places(S.ctx);
  const page = await S.newPage();
  await page.addInitScript(dark => { try { localStorage.setItem('sv-phone-ui', 'new'); if (dark) localStorage.setItem('syncview_theme', 'dark'); } catch (e) {} }, theme === 'dark');
  await page.setViewportSize({ width: 390, height: 844 }); await S.openCalendar(page);
  await page.waitForFunction(() => document.querySelector('#svp .svp-top button')); await sleep(600);
  let was = null;
  // x: where the page itself is seen beside the strip, not a button or a card.
  const look = async (name, x) => {
    const top = await edge(page, 'top'), low = await edge(page, 'bottom'), real = await pixel(page, x, 2);
    ok(top?.ours && low?.ours && top.taps === 'none' && near(top.colour, real) && near(low.colour, top.colour), `${theme}, ${name}: both strips take our colour, the one the screen has there (${JSON.stringify([top, low, real])})`);
    ok(!was || top.no !== was.no && low.no !== was.low, `${theme}, ${name}: new ones, so Safari looks again`);
    was = { no: top?.no, low: low?.no };
  };
  await look('the page', 100);
  await page.locator('#svp .svp-top button').first().click(); await sleep(700); await look('the menu', 150);
  await page.goBack(); await sleep(700); await look('the menu closed', 100);
  await page.evaluate(() => svpClients()); await sleep(700); await look('under a sheet', 100);
  await page.goBack(); await sleep(700); await look('the sheet closed', 100);
  await page.evaluate(dark => { if (dark) document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', 'dark'); }, theme === 'dark'); await sleep(500); await look('the other look chosen', 100);
  // The very first strips stand before the app's files are here: they come with the frame.
  ok(await page.evaluate(() => document.querySelectorAll('.svp-edge').length) === 2, `${theme}: never more than two of them`);
  ok(!page.errors.length, `no page errors (${page.errors})`);
  await S.close();
}
async function none() {
  const S = await createEnv(ENGINE), page = await S.newPage(); await page.setViewportSize({ width: 390, height: 844 }); await S.openCalendar(page);
  ok(await page.evaluate(() => !document.querySelector('.svp-edge')), 'the page as it was has no strips of ours');
  await S.close();
}

(async () => {
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port, browser = await playwright[process.env.PHONE_NEW_ENGINE || 'chromium'].launch();
  await Promise.all([untouched(), touched()]); await stays(); await lost(browser, origin);
  await clients(browser, origin);
  await Promise.all([strips('light'), strips('dark')]); await none();
  await browser.close();
  if (failures.length) { console.error(`\nphone-first-opening-browser: ${failures.length} of ${checks} failed`); process.exit(1); }
  console.log(`\nphone-first-opening-browser: ${checks} checks passed`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
