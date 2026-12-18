'use strict';
/*
 * Run the pull request checks on your own machine before handing work over (owner, 2026-12-17).
 *
 * Why: a long polish run (PR 63) reached GitHub with four red checks it had never run, and GitHub ran no
 * checks at all while the branch clashed with main. This runs the same things GitHub runs on a pull request,
 * from the same list, so a session sees the red before anyone else does.
 *
 *   npm run ci:local                       everything a pull request runs (browser suites three side by side)
 *   npm run ci:local -- --grep=caption     only the suites whose name or command contains "caption"
 *   npm run ci:local -- --deep             also the [night] suites (what the nightly run adds)
 *   npm run ci:local -- --skip-unit        browser suites only
 *   npm run ci:local -- --lanes=4          more suites side by side (default 3)
 *
 * Steps, in order (it stops early only on the first two):
 *   1. the branch merges into origin/main without a conflict (GitHub runs no checks on a conflicted PR);
 *   2. the page builds and index.html is the assembled fragments;
 *   3. the public-repo check (no client slug or colleague's name added);
 *   4. the unit suite (test/run-all.js);
 *   5. every browser suite listed in .github/workflows/calendar-unit-tests.yml (read from that file, so the
 *      list never drifts), phone suites at each width the workflow uses.
 * Needs Playwright with Chromium (WebKit too for the review gauntlet suites, which are skipped if it is absent).
 * The deploy previews and the module check are not run here.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const args = Object.fromEntries(process.argv.slice(2).map(a => { const m = /^--([^=]+)(?:=(.*))?$/.exec(a); return m ? [m[1], m[2] ?? true] : [a, true]; }));
const lanes = Number(args.lanes) || 3;
const grep = typeof args.grep === 'string' ? args.grep.toLowerCase() : '';
const results = [];

function step(name, cmd, opts = {}) {
  console.log('\n=== ' + name + '\n$ ' + cmd);
  const t = Date.now();
  const r = spawnSync('bash', ['-c', cmd], { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...(opts.env || {}) } });
  const ok = r.status === 0;
  results.push([name, ok, Math.round((Date.now() - t) / 1000)]);
  if (!ok && opts.stop) finish();
  return ok;
}

function finish() {
  console.log('\n=== ci:local summary');
  for (const [name, ok, s] of results) console.log((ok ? '  PASS ' : '  FAIL ') + name + ' (' + s + ' s)');
  const bad = results.filter(r => !r[1]).length;
  console.log(bad ? `\n${bad} step(s) failed. Fix them before handing the work over.` : '\nAll steps passed.');
  process.exit(bad ? 1 : 0);
}

// The browser suites, read from the workflow's LANES blocks.
function suites() {
  const yml = fs.readFileSync(path.join(ROOT, '.github/workflows/calendar-unit-tests.yml'), 'utf8');
  const widths = (/width:\s*\[([\d,\s]+)\]/.exec(yml) || [, '390, 430'])[1].split(',').map(s => s.trim());
  const out = new Set();
  const re = /<<'LANES'\n([\s\S]*?)\n\s*LANES\n/g;
  let m;
  while ((m = re.exec(yml))) {
    for (const raw of m[1].split('\n')) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      if (/^\[night\]/.test(line) && !args.deep) continue;
      const clean = line.replace(/^\[night\]\s+/, '');
      if (/\$\{\{\s*matrix\.width\s*\}\}/.test(clean)) {
        for (const w of widths) out.add(clean.replace(/^([^|]*)\|/, `$1 (${w})|`).replace(/\$\{\{\s*matrix\.width\s*\}\}/g, w));
      } else if (!/\$\{\{/.test(clean)) out.add(clean);
    }
  }
  // Single-command browser steps outside a LANES block.
  for (const s of yml.matchAll(/^\s+run: (node (?:test|docs|qa)\/\S+\.(?:js|mjs))\s*$/gm)) {
    if (!/run-all\.js$/.test(s[1])) out.add(s[1].split('/').pop() + '|' + s[1]);
  }
  return [...out].filter(l => !grep || l.toLowerCase().includes(grep));
}

step('Branch merges into origin/main with no conflict',
  'git fetch -q origin main && git merge-tree --write-tree origin/main HEAD >/dev/null || { echo "CONFLICT with origin/main: merge main into this branch first. GitHub runs no checks until you do."; exit 1; }',
  { stop: true });
step('Page builds and matches its fragments', 'node scripts/build-index.js | tail -n 2 && npm run -s check:index', { stop: true });
step('Four safety checks (fixture months, revoke roles, repair numbers, built page)', 'node scripts/safety-checks.js --diff=origin/main');
step('Public repo check (no client slug or colleague name added)', 'node scripts/repo-identity-exposure-check.js --diff=origin/main | tail -n 3');
if (!args['skip-unit'] && !grep) step('Unit suite', 'node test/run-all.js');
const list = suites();
console.log('\n' + list.length + ' browser suite(s) to run' + (args.deep ? ' (with [night])' : '') + (grep ? ' matching "' + grep + '"' : ''));
if (list.length) {
  const tmp = path.join(require('os').tmpdir(), 'ci-local-lanes.txt');
  fs.writeFileSync(tmp, list.join('\n') + '\n');
  step('Browser suites (' + list.length + ')', `node scripts/ci-lanes.js --lanes=${lanes} < ${JSON.stringify(tmp)}`, { env: args.deep ? { CI_DEEP: 'true' } : {} });
}
finish();
