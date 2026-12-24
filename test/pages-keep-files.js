'use strict';
/* A page opened before a publish still finds its scripts after it (scripts/pages-keep-files.js). The whole deploy script
 * runs here against a stand-in Cloudflare: its upload tool is replaced by one that writes down what was in the folder. */
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pickReleases, isWhole, keepFiles, MAX_RELEASES } = require('../scripts/pages-keep-files.js');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'keep-files-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));

// A script file the way index-split.js writes one.
function script(stem, body) {
  const name = `js/${stem}-${crypto.createHash('sha256').update(body).digest('hex').slice(0, 12)}.js`;
  return [name, `${body}\n;(self.__svParts || (self.__svParts = [])).push(${JSON.stringify(name)});\n`];
}
// A style file is named after its whole contents, with no last line.
function style(body) { return [`js/sv-style-${crypto.createHash('sha256').update(body).digest('hex').slice(0, 12)}.css`, body]; }
// The files of the real build must have that shape too, or none would ever be kept.
{
  const built = fs.readdirSync(path.join(ROOT, 'js')).filter(f => /^sv-/.test(f));
  assert.ok(built.length > 5, 'the page is built (npm run build:index)');
  for (const f of built) assert.ok(isWhole('js/' + f, fs.readFileSync(path.join(ROOT, 'js', f))), `${f} is recognised as whole`);
}

const HOUR = 3600e3;
const NOW = Date.parse('2026-12-24T18:00:00Z');
const ago = hours => new Date(NOW - hours * HOUR).toISOString();
const release = (id, hours, more = {}) => ({ id, created_on: ago(hours), url: `https://${id}.syncview.pages.dev`, environment: 'production', is_skipped: false, latest_stage: { status: 'success' }, ...more });

// ---- which releases ----
const LIST = [release('r1', 0.5), release('broken', 1, { latest_stage: { status: 'failure' } }), release('r2', 3), release('r3', 40), release('r4', 60), release('r5', 90)];
const ids = (live, list = LIST) => pickReleases(list, live, NOW).map(r => r.id + (r.full ? '+full' : ''));
assert.deepEqual(ids('r1'), ['r1+full', 'r2', 'r3', 'r4'], 'r4 was live until r3 came, 40 hours ago; r5 was not; a failed release never was');
assert.deepEqual(ids('r5'), ['r5+full', 'r1+full', 'r2', 'r3', 'r4'], 'after an undo the live release is an old one, and the undone ones are still open somewhere');
assert.deepEqual(ids('r5', [release('r5', 900)]), ['r5+full'], 'the live release counts however old it is');
assert.equal(ids('x0', Array.from({ length: 200 }, (_, i) => release('x' + i, i / 100))).length, MAX_RELEASES);

// ---- which files, and what happens when one cannot be read ----
const core = v => script('sv-01-core', `core ${v}`);
const lazy = v => script('sv-02-workload', `workload ${v}`);
const full = v => script('sv-full', `everything ${v}`);
const page = files => `<script>var F = ${JSON.stringify(files.map(f => f[0]))}</script>`;
const HOST = {
  r1: [core(1), lazy(1), full(1)],
  r2: [core(2), lazy(1), full(2), style('.old { color: red }')],
  r3: [core(3), lazy(3), full(3)],
  r4: [core(3), lazy(4), full(4)],
};
function host(change = {}) {
  return async url => {
    const u = new URL(url);
    const id = u.hostname.split('.')[0];
    const files = HOST[id] || [];
    const hit = u.pathname === '/' ? page(files) : (files.find(f => '/' + f[0] === u.pathname) || [])[1];
    const answer = change[id + u.pathname] || change[id] || {};
    const status = answer.status || (hit === undefined ? 404 : 200);
    return { status, arrayBuffer: async () => Buffer.from(answer.body || hit || 'not found') };
  };
}
let folders = 0;
async function keep(change, more = {}) {
  const dir = path.join(TMP, 'site' + folders++);
  fs.mkdirSync(path.join(dir, 'js'), { recursive: true });
  const [own, text] = core(1); // this build changed nothing in core
  fs.writeFileSync(path.join(dir, own), text);
  const lines = [];
  const run = keepFiles({ dir, listReleases: async p => (p === 1 ? LIST : []), liveId: 'r1', fetchImpl: host(change), wait: async () => {}, now: NOW, log: l => lines.push(l), ...more });
  const out = await run.then(r => r, error => ({ error }));
  return { ...out, lines, files: fs.readdirSync(path.join(dir, 'js')).map(f => 'js/' + f).sort() };
}
const look = HOST.r2[3];
const names = list => list.map(f => f[0]).sort();

(async () => {
  let r = await keep();
  assert.deepEqual(r.files, names([core(1), lazy(1), full(1), core(2), look, core(3), lazy(3), lazy(4)]), 'every part of every release still open, and the whole script of the live one only');

  r = await keep({ r3: { status: 503 } });
  assert.deepEqual(r.files, names([core(1), lazy(1), full(1), core(2), look, core(3), lazy(4)]), 'an older release that does not answer costs only its own files');
  assert.ok(r.lines.some(l => /^WARN.*r3/.test(l)), 'and is said');

  for (const broken of [{ r1: { status: 503 } }, { ['r1/' + lazy(1)[0]]: { status: 404 } }, { ['r1/' + lazy(1)[0]]: { body: 'half a fi' } }, { 'r1/': { body: '<p>a page without scripts</p>' } }]) {
    r = await keep(broken);
    assert.match(String(r.error && r.error.message), /nothing was published/, 'the live release must be kept whole, or the publish stops');
  }
  r = await keep({ ['r2/' + core(2)[0]]: { body: core(3)[1] } });
  assert.ok(!r.files.includes(core(2)[0]) && r.missed.length === 1, 'a file that is not what its name says is never published');
  r = await keep({ ['r2/' + look[0]]: { body: '.old { color: r' } });
  assert.ok(!r.files.includes(look[0]) && r.missed.length === 1, 'nor half a style file');
  r = await keep({}, { liveId: 'gone' });
  assert.match(String(r.error && r.error.message), /live release is not in the list/);
  r = await keep({}, { listReleases: async () => [], liveId: undefined });
  assert.deepEqual(r.kept, [], 'the very first publish has nothing to keep');

  // ---- the deploy script itself ----
  const site = path.join(TMP, 'deploy');
  const bin = path.join(TMP, 'bin');
  const seen = path.join(TMP, 'uploaded.json');
  fs.mkdirSync(path.join(site, 'js'), { recursive: true });
  fs.mkdirSync(bin);
  const next = [core('new'), lazy('new'), full('new')];
  fs.writeFileSync(path.join(site, 'index.html'), page(next));
  fs.writeFileSync(path.join(site, 'version.json'), '{"build":"new"}');
  for (const [name, text] of next) fs.writeFileSync(path.join(site, name), text);
  fs.writeFileSync(path.join(bin, 'npx'), `#!/bin/sh\nls '${site}/js' > '${seen}'\n`, { mode: 0o755 });
  const preload = path.join(TMP, 'cloudflare.js');
  fs.writeFileSync(preload, `
    const fs = require('node:fs'), HOST = ${JSON.stringify(HOST)}, page = ${page.toString()};
    const now = Date.now(), at = h => new Date(now - h * 3600e3).toISOString();
    const releases = Object.keys(HOST).map((id, i) => ({ id, created_on: at(i + 1), url: 'https://' + id + '.syncview.pages.dev', environment: 'production', latest_stage: { status: 'success' } }));
    global.fetch = async address => {
      const u = new URL(address), id = u.hostname.split('.')[0];
      if (u.hostname === 'api.cloudflare.com') {
        const result = /\\/deployments$/.test(u.pathname) ? releases : { subdomain: 'syncview.pages.dev', canonical_deployment: { id: 'r1' } };
        return { ok: true, status: 200, json: async () => ({ success: true, result }) };
      }
      let body;
      if (HOST[id]) body = u.pathname === '/' ? page(HOST[id]) : (HOST[id].find(f => '/' + f[0] === u.pathname) || [])[1];
      else body = fs.readFileSync(${JSON.stringify(site)} + (u.pathname === '/version.json' ? '/version.json' : '/index.html'));
      return { ok: body !== undefined, status: body === undefined ? 404 : 200, arrayBuffer: async () => Buffer.from(body || '') };
    };`);
  const publish = branch => {
    const run = spawnSync(process.execPath, ['--require', preload, 'scripts/cloudflare-site-deploy.js', `--dir=${site}`, `--branch=${branch}`], {
      cwd: ROOT, encoding: 'utf8',
      env: { ...process.env, NODE_OPTIONS: '', PATH: bin + path.delimiter + process.env.PATH, CLOUDFLARE_API_TOKEN: 'stand-in-token', CLOUDFLARE_ACCOUNT_ID: 'stand-in-account', WRANGLER_VERSION: '1.2.3', GITHUB_STEP_SUMMARY: '' },
    });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    return fs.readFileSync(seen, 'utf8').trim().split('\n').map(f => 'js/' + f).sort();
  };
  assert.deepEqual(publish('pr-1'), names(next), 'a preview holds its own files only');
  const uploaded = publish('main');
  for (const [name] of [...next, ...HOST.r1, core(2), look, core(3), lazy(3), lazy(4)]) assert.ok(uploaded.includes(name), `the upload holds ${name}`);

  console.log('pages-keep-files: a page opened before a publish still finds its scripts after it');
})().catch(e => { console.error(e); process.exit(1); });
