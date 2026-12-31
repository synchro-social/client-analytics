#!/usr/bin/env node
'use strict';
/* live-look.js -- one quick look at the real site after a release or an undo (about 15 seconds, 20 more when a page has to be looked at twice).
 *
 * The deploy checks its files before it uploads them, on a server of its own. This opens the pages people use from
 * the real address, so a fault that only the real host can cause (a file that did not arrive, a rule that is not
 * read, an old copy still served) is seen within a minute and not by a client.
 *
 *   node qa/live-look.js [--origin=https://syncview.synchrosocial.com] [--site=.pages-site]
 *
 *   --site   the built folder that was just published: the real address must serve its version.json
 *
 * 1. The pages below open from the real site and draw, with no page error and no missing file. Everything outside the
 *    site is answered empty in the browser, so nothing is read or saved.
 * 2. The test client's own link opens on the real backend and its Sheet shows cards. This needs SYNCVIEW_STAFF_KEY
 *    and is skipped without it. Only reading is let through: any other request is stopped in the browser.
 *
 * The output is public: page names, counts and page errors only, never a link or a token.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { CASES, runCase } = require('../docs/syncview-design/tests/pages-site-browser.js');
const entry = require('./test-client-entry.js');

const PAGES = ['staff home', 'staff calendar', 'staff synclinear', 'staff workload', 'staff kasper', 'staff post',
  'form intake', 'form onboarding AI', 'client link calendar'];
const CLIENT_LIMIT_MS = 30000;
const AGAIN_MS = 20000;

const opt = name => { const a = process.argv.find(x => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : ''; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const buildOf = text => { try { return String(JSON.parse(text).build || ''); } catch (e) { return ''; } };

async function releaseArrived(origin, siteDir) {
  const want = buildOf(fs.readFileSync(path.join(siteDir, 'version.json'), 'utf8'));
  let got = '';
  for (let attempt = 1; attempt <= 6; attempt++) {
    try { got = buildOf(await (await fetch(`${origin}/version.json?look=${Date.now()}`, { cache: 'no-store' })).text()); } catch (e) { got = ''; }
    if (want && got === want) return { name: 'the new release answers', ok: true, problems: [] };
    await sleep(attempt * 2000);
  }
  return { name: 'the new release answers', ok: false, problems: [`the site answers build ${got || 'nothing'}, the release is ${want || 'unnamed'}`] };
}

async function clientLink(browser, origin) {
  const token = await entry.currentTestClientToken();
  const clean = text => String(text).split(token).join('***').split(encodeURIComponent(token)).join('***').slice(0, 140);
  const problems = [];
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  try {
    await context.route(url => url.origin !== origin, route => {
      const request = route.request();
      const reads = ['GET', 'HEAD', 'OPTIONS'].includes(request.method());
      return reads || /\/functions\/v1\/client-token-verify$/.test(new URL(request.url()).pathname) ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    page.on('pageerror', e => problems.push('page error: ' + clean(e.message)));
    await entry.gotoTestClientEntry(page, { origin, view: 'calendar', token, gotoOptions: { waitUntil: 'domcontentloaded', timeout: CLIENT_LIMIT_MS } });
    const sheet = page.getByRole('button', { name: 'Sheet', exact: true }).filter({ visible: true }).first();
    const opened = await sheet.waitFor({ timeout: CLIENT_LIMIT_MS }).then(() => true, () => false);
    if (!opened) problems.push('the calendar never opened');
    else {
      await sheet.click();
      const cards = await page.locator('#calView .cal-card').first().waitFor({ timeout: CLIENT_LIMIT_MS }).then(() => true, () => false);
      if (!cards) problems.push('the Sheet shows no card');
    }
  } finally {
    await context.close();
  }
  return { name: 'the test client\'s own link', ok: problems.length === 0, problems };
}

async function main() {
  const origin = (opt('origin') || 'https://syncview.synchrosocial.com').replace(/\/+$/, '');
  const results = [];
  if (opt('site')) results.push(await releaseArrived(origin, path.resolve(opt('site'))));
  const proxy = process.env.HTTPS_PROXY;
  const browser = await chromium.launch(proxy ? { proxy: { server: proxy, bypass: '127.0.0.1' } } : {});
  try {
    // A page that fails gets one more look, 20 seconds later: the host can need that long to have a new file everywhere,
    // and an open page waits for it by itself (scripts/index-split.js). Still missing then is a real fault.
    const look = async run => {
      const first = await run();
      if (first.ok) return first;
      console.log(`AGAIN in ${AGAIN_MS / 1000} s: ${first.name}  <- ${first.problems.join(' | ')}`);
      await sleep(AGAIN_MS);
      return run();
    };
    const pages = PAGES.map(name => CASES.find(c => c[0] === name));
    results.push(...await Promise.all(pages.map(page => look(() => runCase(browser, origin, page)))));
    if (process.env[entry.STAFF_KEY_ENV]) results.push(await look(() => clientLink(browser, origin)));
    else console.log('SKIP the test client\'s own link (no key here)');
  } finally {
    await browser.close();
  }
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name}${r.ok ? '' : '  <- ' + r.problems.join(' | ')}`);
  const failed = results.filter(r => !r.ok).length;
  console.log(failed ? `live-look: ${failed} of ${results.length} failed on the real site` : `live-look: all ${results.length} open on the real site`);
  return failed;
}

module.exports = { PAGES };
if (require.main === module) {
  main().then(failed => process.exit(failed ? 1 : 0), e => { console.error('live-look: could not look:', e && e.message); process.exit(2); });
}
