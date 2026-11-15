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
// Bundles are carried over from this many most recent production deploys.
const CARRY_DEPLOYS = 5;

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

// Netlify pages its lists at 100 entries whatever per_page asks for, so read
// until a page comes back empty (the first run stopped after page 1 and saw
// 100 of the live files).
async function paged(p) {
  const all = [];
  for (let page = 1; page < 500; page++) {
    const batch = await api(`${p}${p.includes('?') ? '&' : '?'}page=${page}&per_page=100`);
    if (!Array.isArray(batch) || !batch.length) break;
    all.push(...batch);
  }
  return all;
}

// Netlify reports file paths in lower case; compare paths case-insensitively.
const key = rel => rel.toLowerCase();

async function recentDeploys() {
  const site = encodeURIComponent(env('NETLIFY_SITE_ID'));
  const list = await api(`/sites/${site}/deploys?production=true&state=ready&page=1&per_page=${CARRY_DEPLOYS}`);
  return list.filter(d => d && d.id && d.state === 'ready').slice(0, CARRY_DEPLOYS);
}

async function deployFiles(id) {
  return (await paged(`/deploys/${encodeURIComponent(id)}/files`))
    .map(f => ({ rel: String(f.path || f.id).replace(/^\//, ''), sha: f.sha }));
}

// Returns the file's bytes, or null (with the reason logged) when that deploy's
// own address will not serve it. Netlify can protect older deploy addresses
// (401 seen on 15 Nov 2026); carry-over is best effort, so that is a warning,
// never a reason to block the deploy. Wrong bytes are still fatal (below).
let siteName = null;
async function bases(deploy) {
  if (siteName === null) {
    const site = await api(`/sites/${encodeURIComponent(env('NETLIFY_SITE_ID'))}`);
    siteName = /^[a-z0-9-]+$/.test(String(site.name || '')) ? site.name : '';
  }
  const out = [];
  if (siteName && /^[0-9a-f]{24}$/.test(String(deploy.id))) out.push(`https://${deploy.id}--${siteName}.netlify.app`);
  const listed = String(deploy.deploy_ssl_url || '').replace(/\/$/, '');
  if (/^https:\/\//.test(listed) && !out.includes(listed)) out.push(listed);
  return out;
}

async function fetchFrom(deploy, rel) {
  const tries = await bases(deploy);
  if (!tries.length) { console.log(`WARN: deploy ${deploy.id} has no https address; ${rel} not carried.`); return null; }
  let r;
  for (const base of tries) {
    r = await fetch(`${base}/${rel}`);
    if (r.status === 200) break;
  }
  if (r.status !== 200) {
    const why = [r.headers.get('www-authenticate'), r.headers.get('x-nf-request-id') && 'nf-request'].filter(Boolean).join(', ');
    console.log(`WARN: ${rel} from deploy ${deploy.id} (created ${deploy.created_at || '?'}, context ${deploy.context || '?'}) answered ${r.status}${why ? ` [${why}]` : ''}; not carried.`);
    return null;
  }
  return Buffer.from(await r.arrayBuffer());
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
  const builtList = listDir(DIR);
  const built = new Set(builtList.map(key));
  const deploys = await recentDeploys();
  if (!deploys.length) { console.log('No earlier production deploy: nothing to carry over.'); return; }
  // An older sv-full is carried only if the page being replaced (the newest deploy) names it.
  const current = deploys[0];
  const currentIndexBody = await fetchFrom(current, 'index.html');
  const currentIndex = currentIndexBody ? currentIndexBody.toString('utf8') : '';
  const namedFull = new Set((currentIndex.match(/js\/sv-full-[0-9a-f]{12}\.js/g) || []));
  const seen = new Map();
  for (const d of deploys) {
    for (const f of await deployFiles(d.id)) {
      if (built.has(key(f.rel)) || seen.has(key(f.rel))) continue;
      seen.set(key(f.rel), { ...f, deploy: d });
    }
  }
  const candidates = [...seen.values()];
  const wanted = candidates.filter(f => BUNDLE.test(f.rel) && (!FULL.test(f.rel) || namedFull.has(f.rel)));
  let carried = 0;
  const unreadable = [];
  for (const f of wanted) {
    const body = await fetchFrom(f.deploy, f.rel);
    if (!body) { unreadable.push(f.rel); continue; }
    if (f.sha && sha1(body) !== f.sha) fail(`carried file ${f.rel} does not match the SHA-1 Netlify lists for it`);
    if (!DRY) fs.writeFileSync(path.join(DIR, f.rel), body);
    carried++;
  }
  const dropped = candidates.filter(f => !wanted.includes(f));
  console.log(`Read the last ${deploys.length} production deploy(s) (newest has ${(await deployFiles(current.id)).length} files). New build: ${builtList.length} files. Carried over ${carried} of ${wanted.length} older bundle(s)${unreadable.length ? `; ${unreadable.length} could not be read (WARN lines above)` : ''}.`);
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
