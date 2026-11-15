#!/usr/bin/env node
'use strict';

/*
 * netlify-site-deploy.js -- publishes the SyncView site folder to Netlify from
 * GitLab CI (job site-deploy in .gitlab-ci.yml). Runbook:
 * docs/ops/PAGES_SITE_ALLOWLIST.md, "GitLab and Netlify".
 *
 *   node scripts/netlify-site-deploy.js deploy [--dir=.pages-site] [--dry-run]
 *
 * Expects the folder already built (npm run build:index, then
 * node scripts/pages-site.js build --out=.pages-site) and checked.
 *
 * 1. Carry-over. scripts/pages-retained-bundles.js rebuilds older bundles from
 *    git history, but GitLab history starts at a snapshot that never tracked
 *    index.html, so it adds nothing there. Instead this reads the files of the
 *    CURRENT production deploy (Netlify API, read only) and copies into the
 *    folder every js/sv-*.js bundle the new build does not have, so a tab left
 *    open on the previous page still finds its files. An older js/sv-full-*.js
 *    is carried over only if the live index.html names it (same rule as
 *    OPEN_REPAIRS 720: sv-full is only fetched while a page loads). Each carried
 *    file is checked against the SHA-1 Netlify lists for it.
 * 2. Deploy: netlify-cli at the pinned NETLIFY_CLI_VERSION, --prod --dir --site.
 * 3. Verify: the live index.html equals the built one, and its sv-full chunk
 *    answers 200 with the built bytes.
 *
 * Env: NETLIFY_AUTH_TOKEN, NETLIFY_SITE_ID (protected GitLab variables),
 * NETLIFY_CLI_VERSION, CI_COMMIT_SHA. Never prints the token or the site id.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const API = 'https://api.netlify.com/api/v1';
const ORIGIN = 'https://' + fs.readFileSync(path.join(ROOT, 'CNAME'), 'utf8').trim();
const BUNDLE = /^js\/sv-[a-z0-9-]+-[0-9a-f]{12}\.js$/;
const FULL = /^js\/sv-full-[0-9a-f]{12}\.js$/;

const args = process.argv.slice(2);
const opt = name => { const a = args.find(x => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : null; };
const DIR = path.resolve(ROOT, opt('dir') || '.pages-site');
const DRY = args.includes('--dry-run');

function redact(s) {
  let out = String(s == null ? '' : s);
  for (const v of [process.env.NETLIFY_AUTH_TOKEN, process.env.NETLIFY_SITE_ID]) {
    if (v && v.length >= 6) out = out.split(v).join('***');
  }
  return out;
}
function fail(msg) { console.error(`ERROR: ${redact(msg)}`); process.exit(1); }
const sha1 = b => crypto.createHash('sha1').update(b).digest('hex');
const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function env(name) {
  const v = String(process.env[name] || '').trim();
  if (!v) fail(`${name} is not available; this job only gets it on the protected main branch`);
  return v;
}

async function api(p, raw) {
  const r = await fetch(`${API}${p}`, {
    headers: { Authorization: `Bearer ${env('NETLIFY_AUTH_TOKEN')}`, ...(raw ? { Accept: 'application/vnd.bitballoon.v1.raw' } : {}) },
  });
  if (!r.ok) fail(`Netlify API ${p.replace(env('NETLIFY_SITE_ID'), '<site>')} answered ${r.status}`);
  return raw ? Buffer.from(await r.arrayBuffer()) : r.json();
}

async function liveFiles() {
  const site = encodeURIComponent(env('NETLIFY_SITE_ID'));
  const all = [];
  for (let page = 1; page < 200; page++) {
    const batch = await api(`/sites/${site}/files?page=${page}&per_page=500`);
    all.push(...batch);
    if (batch.length < 500) break;
  }
  return all.map(f => ({ rel: String(f.path || f.id).replace(/^\//, ''), sha: f.sha }));
}

async function rawFile(rel) {
  const site = encodeURIComponent(env('NETLIFY_SITE_ID'));
  return api(`/sites/${site}/files/${rel.split('/').map(encodeURIComponent).join('/')}`, true);
}

function listDir(dir) {
  const out = [];
  const walk = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p); else if (e.isFile()) out.push(path.relative(dir, p).split(path.sep).join('/'));
    }
  };
  walk(dir);
  return out.sort();
}

async function carryOver() {
  const built = new Set(listDir(DIR));
  const live = await liveFiles();
  const liveIndex = live.find(f => f.rel === 'index.html') ? (await rawFile('index.html')).toString('utf8') : '';
  const namedFull = new Set((liveIndex.match(/js\/sv-full-[0-9a-f]{12}\.js/g) || []));
  const wanted = live.filter(f => !built.has(f.rel) && BUNDLE.test(f.rel) && (!FULL.test(f.rel) || namedFull.has(f.rel)));
  for (const f of wanted) {
    const body = await rawFile(f.rel);
    if (f.sha && sha1(body) !== f.sha) fail(`carried file ${f.rel} does not match the SHA-1 Netlify lists for it`);
    if (!DRY) fs.writeFileSync(path.join(DIR, f.rel), body);
  }
  const dropped = live.filter(f => !built.has(f.rel) && !wanted.includes(f));
  console.log(`Live deploy: ${live.length} files. New build: ${built.size} files. Carried over ${wanted.length} older bundle(s) from live.`);
  if (dropped.length) {
    console.log(`Not carried over (${dropped.length}): ${dropped.slice(0, 20).map(f => f.rel).join(', ')}${dropped.length > 20 ? ', ...' : ''}`);
  }
}

function deploy() {
  const version = String(process.env.NETLIFY_CLI_VERSION || '');
  if (!/^\d+\.\d+\.\d+$/.test(version)) fail('NETLIFY_CLI_VERSION must be an exact version');
  const sha = String(process.env.CI_COMMIT_SHA || '').slice(0, 12) || 'local';
  const r = spawnSync('npx', ['--yes', `netlify-cli@${version}`, 'deploy', '--prod', '--dir', DIR,
    '--site', env('NETLIFY_SITE_ID'), '--message', `GitLab main ${sha}`, '--json'],
  { cwd: ROOT, encoding: 'utf8', env: { ...process.env, NETLIFY_AUTH_TOKEN: env('NETLIFY_AUTH_TOKEN') }, maxBuffer: 64 * 1024 * 1024 });
  let out = null;
  try { out = JSON.parse(String(r.stdout || '').slice(String(r.stdout || '').indexOf('{'))); } catch (e) { /* reported below */ }
  if (r.status !== 0 || !out) {
    console.error(redact(String(r.stderr || '').split('\n').slice(-15).join('\n')));
    fail(`netlify deploy failed (exit ${r.status})`);
  }
  console.log(`Deployed: deploy ${redact(out.deploy_id)} from GitLab main ${sha}.`);
}

async function verify() {
  const index = fs.readFileSync(path.join(DIR, 'index.html'));
  const full = (index.toString('utf8').match(/js\/sv-full-[0-9a-f]{12}\.js/) || [])[0];
  if (!full) fail('the built index.html names no js/sv-full-*.js chunk');
  const want = sha256(index);
  for (let attempt = 1; attempt <= 6; attempt++) {
    const r = await fetch(`${ORIGIN}/?verify=${Date.now()}`, { cache: 'no-store' });
    const got = sha256(Buffer.from(await r.arrayBuffer()));
    if (r.status === 200 && got === want) {
      const c = await fetch(`${ORIGIN}/${full}`);
      const cb = Buffer.from(await c.arrayBuffer());
      if (c.status !== 200 || sha256(cb) !== sha256(fs.readFileSync(path.join(DIR, full)))) fail(`${full} answered ${c.status} or with other bytes`);
      console.log(`Verified: ${ORIGIN}/ serves the built index.html (sha256 ${want.slice(0, 12)}) and ${full} answers 200 with the built bytes.`);
      return;
    }
    console.log(`Live index not the new build yet (status ${r.status}); try ${attempt} of 6.`);
    await sleep(attempt * 5000);
  }
  fail('the live index.html is not the build that was just deployed');
}

async function main() {
  if (args[0] !== 'deploy') fail('usage: node scripts/netlify-site-deploy.js deploy [--dir=.pages-site] [--dry-run]');
  if (!fs.existsSync(path.join(DIR, 'index.html'))) fail(`${path.relative(ROOT, DIR)}/index.html is missing: build the site folder first`);
  await carryOver();
  if (DRY) { console.log('Dry run: nothing deployed.'); return; }
  deploy();
  await verify();
}

main().catch(e => fail(e && e.message || e));
