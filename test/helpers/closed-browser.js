'use strict';
/*
 * A TEST BROWSER THAT CANNOT LEAVE THIS COMPUTER.
 *
 * The browser tests answer the page's requests themselves (page.route). That is not a wall: a save sent with `keepalive`
 * while the test reloads or closes its page skips the answers and goes out for real. On 26 Dec 2026 made-up cards landed
 * in the live calendar that way. So every browser started here is given a proxy that does not exist: what a test answers
 * itself still works, this computer's own addresses too, and the public font and chart files the page is drawn with. Nothing
 * else can be reached.
 *
 * Loaded by prod-test-utils.js and by each browser test that does not use it; test/closed-browser.js checks that none
 * forgets. A test that has to read the live site is named in LIVE_READERS. Scripts in qa/ are not touched: the
 * ones there walk the live site on purpose.
 */
const Module = require('module');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const TEST_DIRS = ['test/', 'docs/syncview-design/tests/'];
const NOWHERE = Object.freeze({ server: 'http://127.0.0.1:9', bypass: '127.0.0.1,localhost,[::1],fonts.googleapis.com,fonts.gstatic.com,cdn.jsdelivr.net' });
const DESIGN = 'docs/syncview-design/tests/';
// These look at the Production page with real data, signed out or read only, and press nothing that saves.
const LIVE_READERS = Object.freeze(Object.fromEntries([
  'behav-wired.js', 'pixel-wired.js', 'prod-a11y-focus.js', 'prod-argos-export.js', 'prod-boot-budget.js',
  'prod-interaction-inventory.js', 'prod-layout-polish.js', 'prod-readonly-smoke.js', 'prod-review-packet.js',
  'prod-structure-subset.js',
].map(name => [DESIGN + name, 'reads the live Production page'])));

function closedFor(script) {
  const rel = path.relative(ROOT, path.resolve(script || '')).split(path.sep).join('/');
  return TEST_DIRS.some(dir => rel.startsWith(dir)) && !Object.hasOwn(LIVE_READERS, rel);
}

function close(playwright) {
  for (const name of ['chromium', 'webkit', 'firefox']) {
    const engine = playwright && playwright[name];
    if (!engine || engine.closedBrowser) continue;
    for (const [method, at] of [['launch', 0], ['launchPersistentContext', 1]]) {
      const start = engine[method];
      if (typeof start !== 'function') continue;
      engine[method] = function (...args) {
        args[at] = Object.assign({ proxy: NOWHERE }, args[at]);
        return start.apply(this, args);
      };
    }
    engine.closedBrowser = true;
  }
  return playwright;
}

const isPlaywright = id => /(^|[\\/])(playwright|playwright-core|@playwright[\\/]test)$/.test(String(id));
if (closedFor(process.argv[1]) && !Module.closedBrowser) {
  Module.closedBrowser = true;
  // Older Playwright (the one GitHub runs) sends this computer's own addresses to the proxy too, whatever the list above says.
  process.env.PLAYWRIGHT_DISABLE_FORCED_CHROMIUM_PROXIED_LOOPBACK = '1';
  const load = Module._load;
  Module._load = function (id, ...rest) {
    const loaded = load.call(this, id, ...rest);
    return isPlaywright(id) ? close(loaded) : loaded;
  };
  // Playwright already loaded by the test, before this file.
  for (const [file, mod] of Object.entries(require.cache)) {
    if (/[\\/]playwright(-core)?[\\/]index\.js$/.test(file)) close(mod.exports);
  }
}

module.exports = { closedFor, LIVE_READERS, NOWHERE };
