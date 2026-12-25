#!/usr/bin/env node
/*
 * cloudflare-site-deploy.js -- TEST (since 7 Dec 2026): uploads the same built
 * site folder that just went to Netlify to a second host, Cloudflare Pages, on
 * its temporary *.pages.dev address only. No custom domain, no DNS.
 * Runbook and undo: docs/ops/PAGES_SITE_ALLOWLIST.md, "Cloudflare Pages, test".
 *
 *   node scripts/cloudflare-site-deploy.js [--dir=.pages-site] [--project=syncview] [--branch=pr-123]
 *
 * --branch (default main) deploys a PREVIEW instead of the live site: Cloudflare serves it at
 * https://<branch>.<project>.pages.dev and the live address is not touched. Only pr-<number> is accepted.
 *
 * 1. Make sure the Pages project exists (create it, production branch main).
 *    Live site only: put the script files of the releases of the last two days back into the folder
 *    (scripts/pages-keep-files.js), so a page opened before this publish still finds its own.
 * 2. Deploy: wrangler at the pinned WRANGLER_VERSION, pages deploy --branch=main.
 * 3. Verify: the live index.html on the project's pages.dev address equals the
 *    built one (sha256), with a few retries while the edge switches over. A
 *    clean address must answer with those same bytes too: that is the host
 *    reading the rule file (_redirects), so no address hops through a stub.
 *    version.json must be served as built too: open tabs read it to learn
 *    that a newer build is out.
 *
 * Env: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID (protected GitLab variables),
 * WRANGLER_VERSION, CI_COMMIT_SHA. Never prints the token or the account id.
 * Exits 1 on any failure; the CI step calling it must not fail the Netlify job.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { keepFiles } = require('./pages-keep-files.js');

const ROOT = path.resolve(__dirname, '..');
const API = 'https://api.cloudflare.com/client/v4';
const args = process.argv.slice(2);
const opt = name => { const a = args.find(x => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : null; };
const DIR = path.resolve(ROOT, opt('dir') || '.pages-site');
const PROJECT = opt('project') || 'syncview';
const BRANCH = opt('branch') || 'main';
if (BRANCH !== 'main' && !/^pr-\d{1,6}$/.test(BRANCH)) { console.error('ERROR: --branch must be main or pr-<number>'); process.exit(1); }
// [address, the built file that must answer there]. The second row is a clean address the app owns:
// the host must serve the app page itself there (the rule file, _redirects), not a stub or 404.html.
// The third is the build's own name, which open tabs compare with their page's (the "new version" reminder).
const CHECK = [['index.html', 'index.html'], ['calendar/deploy-check', 'index.html'], ['version.json', 'version.json']];

function redact(s) {
  let out = String(s == null ? '' : s);
  for (const v of [process.env.CLOUDFLARE_API_TOKEN, process.env.CLOUDFLARE_ACCOUNT_ID]) {
    if (v && v.length >= 6) out = out.split(v).join('***');
  }
  return out;
}
function fail(msg) { console.error(`ERROR: ${redact(msg)}`); process.exit(1); }
const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');
const sleep = ms => new Promise(r => setTimeout(r, ms));
function env(name) {
  const v = String(process.env[name] || '').trim();
  if (!v) fail(`${name} is not available; this step only gets it on the protected main branch`);
  return v;
}

async function api(method, p, body) {
  const r = await fetch(`${API}/accounts/${env('CLOUDFLARE_ACCOUNT_ID')}${p}`, {
    method,
    headers: { Authorization: `Bearer ${env('CLOUDFLARE_API_TOKEN')}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  let j = null;
  try { j = await r.json(); } catch { /* reported below */ }
  return { status: r.status, ok: r.ok && j && j.success, json: j };
}
const errText = j => (j && Array.isArray(j.errors) ? j.errors.map(e => `${e.code}: ${e.message}`).join('; ') : 'no details');

// Returns the project: its `subdomain` is the pages.dev host (e.g. syncview.pages.dev, or syncview-abc.pages.dev if the name was taken).
async function ensureProject() {
  let g = await api('GET', `/pages/projects/${PROJECT}`);
  if (!g.ok) {
    const c = await api('POST', '/pages/projects', { name: PROJECT, production_branch: 'main' });
    if (c.ok) console.log(`Created Cloudflare Pages project ${PROJECT}.`);
    else if (!/already exists/i.test(errText(c.json))) fail(`could not create the Pages project (${c.status}, ${errText(c.json)})`);
    g = await api('GET', `/pages/projects/${PROJECT}`);
    if (!g.ok) fail(`could not read the Pages project (${g.status}, ${errText(g.json)})`);
  }
  if (!g.json.result || !g.json.result.subdomain) fail('the Pages project has no pages.dev subdomain');
  return g.json.result;
}

async function listReleases(page) {
  const r = await api('GET', `/pages/projects/${PROJECT}/deployments?env=production&per_page=25&page=${page}`);
  if (!r.ok) fail(`could not list the releases (${r.status}, ${errText(r.json)})`);
  return r.json.result;
}

function deploy() {
  const version = String(process.env.WRANGLER_VERSION || '');
  if (!/^\d+\.\d+\.\d+$/.test(version)) fail('WRANGLER_VERSION must be an exact version');
  const sha = String(process.env.CI_COMMIT_SHA || '');
  const a = ['--yes', `wrangler@${version}`, 'pages', 'deploy', DIR, `--project-name=${PROJECT}`, `--branch=${BRANCH}`, '--commit-dirty=true'];
  if (sha) a.push(`--commit-hash=${sha}`, `--commit-message=${BRANCH} ${sha.slice(0, 12)}`);
  const r = spawnSync('npx', a, {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, CLOUDFLARE_API_TOKEN: env('CLOUDFLARE_API_TOKEN'), CLOUDFLARE_ACCOUNT_ID: env('CLOUDFLARE_ACCOUNT_ID'), WRANGLER_SEND_METRICS: 'false', CI: 'true' },
  });
  const tail = redact(`${r.stdout || ''}\n${r.stderr || ''}`).split('\n').filter(Boolean).slice(-12).join('\n');
  console.log(tail);
  if (r.status !== 0) fail(`wrangler pages deploy failed (exit ${r.status})`);
}

async function verify(host) {
  for (const [rel, file] of CHECK) {
    const want = sha256(fs.readFileSync(path.join(DIR, file)));
    const url = `https://${host}/${rel}`;
    let ok = false;
    for (let attempt = 1; attempt <= 6 && !ok; attempt++) {
      let status = 'no answer';
      try {
        const r = await fetch(`${url}?verify=${Date.now()}`, { cache: 'no-store' });
        status = r.status;
        if (r.status === 200 && sha256(Buffer.from(await r.arrayBuffer())) === want) ok = true;
      } catch (e) { status = e && e.message; }
      if (!ok) { console.log(`Cloudflare ${rel} does not answer with the new ${file} yet (${status}); try ${attempt} of 6.`); await sleep(attempt * 5000); }
    }
    if (!ok) fail(`${url} does not answer with the ${file} that was just deployed`);
    console.log(`Verified: ${url} serves the built ${file} (sha256 ${want.slice(0, 12)}).`);
  }
}

async function main() {
  if (!fs.existsSync(path.join(DIR, 'index.html'))) fail(`${path.relative(ROOT, DIR)}/index.html is missing`);
  const project = await ensureProject();
  const host = BRANCH === 'main' ? project.subdomain : `${BRANCH}.${project.subdomain}`;
  console.log(`Cloudflare Pages ${BRANCH === 'main' ? 'test' : 'preview'} address: https://${host}/`);
  if (BRANCH === 'main') await keepFiles({ dir: DIR, listReleases, liveId: project.canonical_deployment && project.canonical_deployment.id });
  deploy();
  await verify(host);
  if (BRANCH !== 'main' && process.env.GITHUB_STEP_SUMMARY) {
    try { fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Preview of this pull request\n\nhttps://${host}/\n\nIt is this branch's page on the live backend: sign in as usual, and use the test client for anything you save.\n`); } catch (e) { /* optional */ }
  }
}

main().catch(e => fail(e && e.message || e));
