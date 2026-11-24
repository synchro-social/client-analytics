#!/usr/bin/env node
// Batched SyncView site deploys (17 Nov 2026). The scheduled site deploy runs
// a few times a day instead of after every push, to save GitLab compute
// minutes and Netlify credits (each production deploy costs about 15 credits).
// This script answers one question before the build starts: did anything that
// ends up on the site change since the deploy Netlify is serving now?
// Exit 0 = yes, deploy. Exit 3 = no change, skip. Any error = deploy (safe side).
// Reads NETLIFY_AUTH_TOKEN and NETLIFY_SITE_ID; never prints either.
'use strict';
const { execFileSync } = require('child_process');

const SITE_PATHS = [
  'index.html', '404.html', 'CNAME', '*.html', '*.png', 'js', 'nav-icons',
  'thumbnail-styles', 'onboarding-ai', 'onboarding-audio', 'onboarding-video',
  'start', 'hub', 'src/index', 'scripts/pages-site.js', 'scripts/build-route-stubs.js',
  'scripts/build-index.js', 'scripts/index-modules.js', 'scripts/index-split.js',
  'scripts/index-minify.js', 'scripts/netlify-site-deploy.js',
];

async function main() {
  const token = process.env.NETLIFY_AUTH_TOKEN;
  const site = process.env.NETLIFY_SITE_ID;
  if (!token || !site) { console.log('No Netlify credentials here: deploying.'); return 0; }
  const r = await fetch(`https://api.netlify.com/api/v1/sites/${encodeURIComponent(site)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!r.ok) { console.log(`Netlify answered ${r.status}: deploying.`); return 0; }
  const body = await r.json();
  const title = String((body.published_deploy && body.published_deploy.title) || '');
  const m = /GitLab main ([0-9a-f]{7,40})/.exec(title);
  if (!m) { console.log('The live deploy names no GitLab commit: deploying.'); return 0; }
  const live = m[1];
  try {
    execFileSync('git', ['cat-file', '-e', `${live}^{commit}`], { stdio: 'ignore' });
  } catch (_) { console.log(`Live commit ${live} is not in this checkout: deploying.`); return 0; }
  try {
    execFileSync('git', ['diff', '--quiet', live, 'HEAD', '--', ...SITE_PATHS], { stdio: 'ignore' });
    console.log(`Nothing on the site changed since the live deploy (${live}): skipping.`);
    return 3;
  } catch (_) {
    console.log(`The site changed since the live deploy (${live}): deploying.`);
    return 0;
  }
}

main().then(code => process.exit(code), e => { console.log(`Check failed (${e && e.message}): deploying.`); process.exit(0); });
