'use strict';
/*
 * Browser tests must not be able to reach the live site: see test/helpers/closed-browser.js for what happened without it.
 * Checked here: every browser test loads that file, the file starts a browser with the dead proxy, and it leaves everything
 * outside the two test folders alone.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const HELPER = path.join(ROOT, 'test/helpers/closed-browser.js');
const { closedFor, LIVE_READERS, NOWHERE } = require(HELPER);

// Old copies of the design machine's own checks: they open a page that is not in this repository.
const NOT_OURS = 'docs/syncview-design/tests/design-machine-originals/';
const files = ['test', 'docs/syncview-design/tests'].flatMap(function walk(dir) {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : walk(rel);
    return /\.c?js$/.test(entry.name) ? [rel] : [];
  });
}).filter(rel => !rel.startsWith(NOT_OURS));

const starters = files.filter(rel => /require\([^)]*playwright/.test(fs.readFileSync(path.join(ROOT, rel), 'utf8')));
assert(starters.length > 200, `expected to find the browser tests, found ${starters.length}`);
const open = starters.filter(rel => rel !== 'test/closed-browser.js'
  && !/require\([^)]*(closed-browser|prod-test-utils)/.test(fs.readFileSync(path.join(ROOT, rel), 'utf8')));
assert.deepStrictEqual(open, [], 'these browser tests can reach the live site: load test/helpers/closed-browser at the top');
assert(/^require\('.*closed-browser'\);$/m.test(fs.readFileSync(path.join(ROOT, 'docs/syncview-design/tests/prod-test-utils.js'), 'utf8')),
  'prod-test-utils.js closes the browser for every test that uses it');

assert.strictEqual(closedFor(path.join(ROOT, 'test/everyday-basics-browser.js')), true);
assert.strictEqual(closedFor(path.join(ROOT, 'docs/syncview-design/tests/upload-form-browser.js')), true);
assert.strictEqual(closedFor(path.join(ROOT, 'qa/lazy/fragment-usage.js')), false);
for (const rel of Object.keys(LIVE_READERS)) {
  assert(fs.existsSync(path.join(ROOT, rel)), `${rel} is on the list of live readers but does not exist`);
  assert.strictEqual(closedFor(path.join(ROOT, rel)), false);
}

// The wall itself, with a stand-in for playwright that says what it was started with. Loaded before and after the helper.
const fake = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'closed-browser-')), 'node_modules/playwright');
fs.mkdirSync(fake, { recursive: true });
fs.writeFileSync(path.join(fake, 'index.js'),
  'const engine = () => ({ launch: (o) => o, launchPersistentContext: (dir, o) => o });\nmodule.exports = { chromium: engine(), webkit: engine(), firefox: engine() };\n');
for (const order of ['helper first', 'playwright first']) {
  const load = [`require(${JSON.stringify(HELPER)});`, 'const p = require("playwright");'];
  if (order === 'playwright first') load.reverse();
  const code = `process.argv[1] = ${JSON.stringify(path.join(ROOT, 'test/everyday-basics-browser.js'))}; ${load.join(' ')}
    console.log(JSON.stringify([p.chromium.launch({ headless: true }), p.webkit.launch(), p.firefox.launchPersistentContext('x', {}),
      process.env.PLAYWRIGHT_DISABLE_FORCED_CHROMIUM_PROXIED_LOOPBACK]));`;
  const run = spawnSync(process.execPath, ['-e', code], { encoding: 'utf8', env: { ...process.env, NODE_OPTIONS: '', NODE_PATH: path.dirname(fake) } });
  assert.strictEqual(run.status, 0, run.stderr);
  assert.deepStrictEqual(JSON.parse(run.stdout), [{ proxy: NOWHERE, headless: true }, { proxy: NOWHERE }, { proxy: NOWHERE }, '1'], order);
}
fs.rmSync(path.dirname(path.dirname(fake)), { recursive: true, force: true });

console.log(`Closed browser: all ${starters.length} browser tests start one that cannot leave this computer.`);
