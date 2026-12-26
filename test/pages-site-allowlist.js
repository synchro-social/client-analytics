'use strict';
/*
 * pages-site-allowlist.js -- the published site is the allowlist, nothing more,
 * and everything the app loads is still on it.
 *
 * Builds the site folder exactly as CI does (scripts/pages-site.js), then
 * serves TWO folders the way the host does (the rule file _redirects first,
 * then files, then 404.html):
 *   - the repository root (what is live today: the whole repository), and
 *   - the built site folder (what goes live after the Pages source switch).
 * Every address the app answers must give the same status and the same bytes
 * from both, and every source/plan/config address must answer 200 from the
 * first and 404 from the second. No network, no browser, no client data;
 * addresses use invented placeholder names only.
 *
 * The real-browser half (every page boots, every js/ part loads) is
 * docs/syncview-design/tests/pages-site-browser.js.
 */
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const site = require('../scripts/pages-site.js');

const ROOT = site.ROOT;
let passed = 0;
// test/run-all.js preloads test/helpers/single-file-index.js, which answers a
// read of the repository's index.html BY PATH with the single-file page instead
// of the file on disk. This suite must see the bytes that are really served, so
// it reads through a file descriptor, which that preload leaves alone.
function raw(file) {
  const fd = fs.openSync(file, 'r');
  try { return fs.readFileSync(fd); } finally { fs.closeSync(fd); }
}
function ok(label) { passed += 1; console.log('  ok  ' + label); }

// Invented placeholders only: this repository names no client.
const SLUG = 'synthetic-slug';
const CARD = 'p_synthetic_1';

function addresses() {
  const { names } = site.routeStubNames();
  const list = ['/', '/index.html'];
  for (const n of names) list.push('/' + n, '/' + n + '.html');
  list.push(
    // deep links are answered by the app page itself (the rule file); a path
    // the app does not own lands on 404.html, the router that sends it home
    '/calendar/' + SLUG + '/' + CARD, '/synclinear/synthetic-id', '/synclinear/batch/synthetic-batch',
    '/onboarding/synthetic-view', '/sample-reviews/' + SLUG, '/unknown/path',
    // the onboarding forms (standard and AI, both spellings)
    '/onboarding_form', '/onboarding-form', '/ai_onboarding_form', '/ai-onboarding-form',
    // client share links and the legacy entry forms, all served by index.html
    '/?c=' + SLUG + '&v=calendar&t=synthetic-token', '/?c=' + SLUG + '&v=brief&t=synthetic-token',
    '/?intake=1', '/?onboarding=1', '/?onboarding=ai', '/index.html#smm-weekly-report',
  );
  return list;
}

// Every file the app can request under the published folders and root.
function assetAddresses(siteFiles) {
  return siteFiles.map(f => '/' + f);
}

// The js/ parts index.html asks for: FULL, PARTS and LAZY in its loader.
function loaderParts() {
  const html = raw(path.join(ROOT, 'index.html')).toString('utf8');
  const parts = new Set();
  for (const m of html.matchAll(/"(js\/sv-[A-Za-z0-9-]+\.js)"/g)) parts.add('/' + m[1]);
  return [...parts].sort();
}

// Repository top-level names the app references from quoted strings and CSS
// url(...) in its page and scripts. Anything that resolves to a repository
// entry which is not published is a page that would 404 after the switch.
function referencedTopLevel() {
  const top = new Set(fs.readdirSync(ROOT).filter(e => !e.startsWith('.git')));
  const sources = ['index.html', '404.html', ...site.routeStubNames().names.map(n => n + '.html')]
    .concat(site.listFiles(path.join(ROOT, 'js')).map(f => 'js/' + f));
  // Quoted with ' or " or in url(...): a run-time reference. Back-ticked names
  // in these files are prose mentions of repository paths in comments, and only
  // count when they name something published.
  const quoted = /["']\/?([A-Za-z0-9_.-]+)(\/[A-Za-z0-9_./-]*)?["'?#]/g;
  const urlFn = /url\(\s*["']?\/?([A-Za-z0-9_.-]+)(\/[A-Za-z0-9_./-]*)?/g;
  const found = new Map();
  for (const rel of sources) {
    const text = raw(path.join(ROOT, rel)).toString('utf8');
    for (const re of [quoted, urlFn]) {
      for (const m of text.matchAll(re)) {
        const head = m[1];
        const rest = m[2] || '';
        if (!top.has(head)) continue;
        const isDir = fs.statSync(path.join(ROOT, head)).isDirectory();
        if (isDir && !rest) continue; // a bare word that happens to match a folder name
        if (!found.has(head)) found.set(head, rel);
      }
    }
  }
  return found;
}

async function main() {
  console.log('pages-site-allowlist');
  const plan = site.plan();
  assert.deepEqual(plan.problems, [], 'the publish list has problems: ' + plan.problems.join('; '));
  ok('publish list resolves: ' + plan.files.length + ' files, no missing entry, no undecided root page');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pages-site-test-'));
  const siteDir = path.join(tmp, 'site');
  let repoServer;
  let siteServer;
  let plainServer;
  try {
    const built = site.build(siteDir);
    assert.deepEqual(site.listFiles(siteDir), built.files, 'the folder holds exactly the planned files');
    const styleFile = built.files.find(f => f.startsWith('js/sv-style-'));
    ok('site folder holds exactly the planned files');

    for (const f of built.files) {
      // A stamped page differs only by the ?v=<hash> added to its own .js and .css links.
      if (site.STAMPED_PAGES.includes(f)) {
        const unstamped = raw(path.join(siteDir, f)).toString('utf8').replace(/\?v=[0-9a-f]{10}"/g, '"');
        assert.equal(unstamped, raw(path.join(ROOT, f)).toString('utf8'), f + ' differs from the repository copy beyond its version stamps');
        continue;
      }
      if (f === styleFile || f === 'index.html') continue;   // looked at below
      assert.ok(Buffer.compare(raw(path.join(siteDir, f)), raw(path.join(ROOT, f))) === 0, f + ' differs from the repository copy');
    }
    ok('every other published file is byte-identical to the repository copy');

    // The page's styling is its own file, so a browser can keep it: put back, the page is the repository's, byte for byte.
    const css = raw(path.join(siteDir, styleFile));
    const page = raw(path.join(siteDir, 'index.html')).toString('utf8');
    const link = page.match(/<link rel="stylesheet" href="\/(js\/sv-style-[0-9a-f]{12}\.css)" onerror="[^"]+">/);
    assert.ok(link && link[1] === styleFile, 'the page asks for its style file');
    assert.equal(page.replace(link[0], () => '<style>' + css.toString('utf8') + '</style>'), raw(path.join(ROOT, 'index.html')).toString('utf8'),
      'index.html differs from the repository copy beyond its styling being a file');
    assert.equal(styleFile.slice(-16, -4), crypto.createHash('sha256').update(css).digest('hex').slice(0, 12), 'the style file is named after its contents');
    assert.ok(page.indexOf(link[0]) < page.indexOf('</head>') && page.length < 400000, 'the link is in the head and the page is small without it');
    ok('the styling is one file named after its contents, and the page is otherwise the repository copy');

    // The build's own name (OPEN_REPAIRS 813): open tabs compare the name their page carries with the one
    // version.json publishes, so the two must be in the site folder and must agree.
    for (const page of ['team', 'hub', 'start']) {
      const links = raw(path.join(siteDir, page, 'index.html')).toString('utf8').match(/(?:src|href)="\/[^"]+\.(?:js|css)[^"]*"/g) || [];
      assert.ok(links.length && links.every(l => /\?v=[0-9a-f]{10}"$/.test(l)), '/' + page + ' names its own files by content, so a browser never keeps an old one after a publish: ' + links.join(' '));
    }
    const stamp = JSON.parse(raw(path.join(siteDir, 'version.json')).toString('utf8'));
    assert.match(String(stamp.build), /^[0-9a-f]{16}$/, 'version.json names the build');
    const named = raw(path.join(siteDir, 'index.html')).toString('utf8').match(/var OWN_BUILD = '([^']*)';/g) || [];
    assert.deepEqual(named, ["var OWN_BUILD = '" + stamp.build + "';"], 'the published page carries the name version.json publishes, once');
    ok('version.json is published and names the build the published page carries');

    repoServer = await site.pagesServer(ROOT);
    siteServer = await site.pagesServer(siteDir);
    const repoOrigin = 'http://127.0.0.1:' + repoServer.address().port;
    const siteOrigin = 'http://127.0.0.1:' + siteServer.address().port;

    // 1. Every app address answers exactly as it does today.
    const addrs = addresses();
    const repoPage = await site.fetchStatus(repoOrigin, '/');
    const sitePage = await site.fetchStatus(siteOrigin, '/');
    for (const a of addrs) {
      const asked = await site.fetchStatus(repoOrigin, a);
      const before = asked.sha256 === repoPage.sha256 ? sitePage : asked;   // the app page itself, compared above
      const after = await site.fetchStatus(siteOrigin, a);
      assert.deepEqual(after, before, 'address changed: ' + a + ' -> ' + JSON.stringify({ before: before.status, after: after.status }));
    }
    ok(addrs.length + ' app addresses (staff pages, deep links, forms, client links, weekly reports) answer the same status and bytes');

    // Clean addresses, top-level and deep, are answered by the app page itself: status 200, the
    // bytes of index.html, no hop through a stub or 404.html (the rule file, _redirects).
    const appPage = await site.fetchStatus(siteOrigin, '/');
    const routerPage = await site.fetchStatus(siteOrigin, '/404.html');
    const { names } = site.routeStubNames();
    const cleanAddrs = names.map(n => '/' + n).concat('/calendar/' + SLUG + '/' + CARD, '/calendar/' + SLUG, '/synclinear/synthetic-id',
      '/synclinear/batch/synthetic-batch', '/onboarding/synthetic-view', '/sample-reviews/' + SLUG, '/kasper/hiring-process');
    for (const a of cleanAddrs) assert.deepEqual(await site.fetchStatus(siteOrigin, a), appPage, a + ' is answered by the app page itself');
    ok(cleanAddrs.length + ' clean addresses are answered by the app page itself (status 200, no hop)');

    // A path the app does not own, and the onboarding forms, still reach the router (404.html with status 404).
    for (const a of ['/unknown/path', '/intake/unknown', '/onboarding_form', '/ai_onboarding_form']) {
      const r = await site.fetchStatus(siteOrigin, a);
      assert.equal(r.status, 404, a + ' is answered with status 404');
      assert.equal(r.sha256, routerPage.sha256, a + ' is answered by 404.html');
    }
    ok('unknown paths and the onboarding forms still reach the 404.html router');

    // The way back stays whole: a host that does not read the rule file (GitHub Pages) answers
    // top-level pages from their stubs and deep links from the 404.html router, as before.
    plainServer = await site.pagesServer(siteDir, { rewrites: false });
    const plainOrigin = 'http://127.0.0.1:' + plainServer.address().port;
    const plainDeep = await site.fetchStatus(plainOrigin, '/calendar/' + SLUG + '/' + CARD);
    assert.equal(plainDeep.status, 404, 'without the rule file, deep links are answered with status 404');
    assert.equal(plainDeep.sha256, routerPage.sha256, 'without the rule file, deep links are answered by 404.html');
    for (const n of names) {
      const stub = await site.fetchStatus(plainOrigin, '/' + n);
      assert.deepEqual(stub, await site.fetchStatus(siteOrigin, '/' + n + '.html'), 'without the rule file, /' + n + ' is answered by its stub');
    }
    ok('without the rule file, the stubs and the 404.html router still answer (' + names.length + ' stubs)');

    // 2. Every runtime file answers 200 with the same bytes.
    const assets = assetAddresses(built.files);
    for (const a of assets) {
      const before = await site.fetchStatus(repoOrigin, a);
      const after = await site.fetchStatus(siteOrigin, a);
      assert.equal(after.status, 200, 'published file does not load: ' + a);
      assert.equal(site.resolvePagesPath(siteDir, a).file, path.join(siteDir, a), 'a rule in _redirects takes the address of a published file: ' + a);
      if (site.STAMPED_PAGES.includes(a.replace(/^\//, ''))) continue;   // checked above, beyond its version stamps
      if (a === '/index.html' || a === '/' + styleFile) continue;   // checked above, the page without its styling and the styling
      assert.deepEqual(after, before, 'published file changed: ' + a);
    }
    ok(assets.length + ' published files load with unchanged bytes');

    // 3. The loader's js/ parts are all there.
    const parts = loaderParts();
    assert.ok(parts.length >= 10, 'the loader lists the split parts (' + parts.length + ' found)');
    for (const p of parts) assert.equal((await site.fetchStatus(siteOrigin, p)).status, 200, 'loader part missing: ' + p);
    ok(parts.length + ' js/ parts named by the loader all load');

    // 4. Source, plans and config no longer answer. The repository-root run
    //    proves the check can see them: the live site served these on 2026-09-29.
    for (const p of site.DENIED_PATHS) {
      const after = await site.fetchStatus(siteOrigin, p);
      assert.equal(after.status, 404, 'still published: ' + p);
    }
    for (const p of ['/docs/STATE_OF_THINGS.md', '/CLAUDE.md', '/scripts/pages-site.js', '/migrations/2026-06-18-atomic-comment-merge.sql', '/supabase/config.toml']) {
      assert.equal((await site.fetchStatus(repoOrigin, p)).status, 200, 'the repository-root run should serve ' + p + ', otherwise this test cannot see the difference');
    }
    ok(site.DENIED_PATHS.length + ' source, plan and config addresses answer 404 (they answer 200 from the repository root)');
    for (const dir of ['docs', 'scripts', 'migrations', 'supabase', 'test', 'qa', 'src', 'n8n-backups', 'thumbnails', '.github']) {
      assert.equal(built.files.some(f => f === dir || f.startsWith(dir + '/')), false, dir + '/ must not be in the site folder');
    }
    for (const f of ['CLAUDE.md', 'AGENTS.md', 'README.md', 'REPO_MAP.md', 'ROLLBACK.md', 'EXECUTION_LOG.md', 'package.json', '.gitignore', '.gitattributes']) {
      assert.equal(built.files.includes(f), false, f + ' must not be in the site folder');
    }
    ok('no repository folder or top-level document is in the site folder');

    // 5. Nothing the app references by path is left out.
    const missing = [];
    const publishedTop = new Set([...site.PAGE_FILES, ...site.BUILD_FILES, ...site.PUBLISHED_FILES, ...site.PUBLISHED_DIRS, ...site.routeStubNames().names.map(n => n + '.html')]);
    // Repository folders that only ever appear in comments and prose, never as
    // a run-time path, so a quoted mention is not a page that would 404.
    const PROSE_ONLY = new Set(['docs', 'scripts', 'test', 'src', 'migrations', 'supabase', 'qa']);
    for (const [head, from] of referencedTopLevel()) {
      if (publishedTop.has(head)) continue;
      if (PROSE_ONLY.has(head)) continue;
      missing.push(head + ' (first seen in ' + from + ')');
    }
    assert.deepEqual(missing, [], 'the app references repository paths that are not published: ' + missing.join(', '));
    ok('every repository path the page and scripts reference is published');

    // 6. The workflow that publishes never runs for a pull request: it starts on a push to main and by hand only.
    //    (Until 2026-12-16 this group read pages-site.yml, the GitHub Pages workflow, deleted that day.)
    const live = fs.readFileSync(path.join(ROOT, '.github/workflows/syncview-cloudflare-deploy.yml'), 'utf8');
    const liveOn = live.slice(live.indexOf('\non:'), live.indexOf('\njobs:'));
    assert.ok(!/pull_request/.test(liveOn), 'the publish workflow has no pull_request trigger');
    assert.match(liveOn, /push:\n\s+branches: \[main\]/, 'the publish workflow starts on a push to main only');
    ok('the publish workflow never runs for a pull request');

    // 7. A change to any published folder starts the GitLab site publish (team/ was missing on 2026-12-11,
    //    so the first fix to /team merged without going live).
    const ci = fs.readFileSync(path.join(ROOT, '.gitlab-ci.yml'), 'utf8');
    const siteJob = ci.slice(ci.indexOf('\nsite-deploy:'), ci.indexOf('\nsite-deploy-manual:'));
    for (const d of site.PUBLISHED_DIRS) assert.ok(siteJob.includes('- ' + d + '/**/*'), d + '/ is in the site-deploy changes list');
    ok('every published folder is in the GitLab site-deploy changes list');

    // 8. The same rule for the workflow that really publishes since 14 Dec 2026 (GitHub, Cloudflare Pages):
    //    a change to any published folder or file must start it, or a merge lands without going live.
    const cf = fs.readFileSync(path.join(ROOT, '.github/workflows/syncview-cloudflare-deploy.yml'), 'utf8');
    const cfPaths = new Set([...cf.slice(0, cf.indexOf('\njobs:')).matchAll(/^ {6}- '([^']+)'$/gm)].map(m => m[1]));
    for (const d of site.PUBLISHED_DIRS) assert.ok(cfPaths.has(d + '/**'), d + '/ starts the Cloudflare publish');
    for (const f of site.PUBLISHED_FILES) assert.ok(cfPaths.has(f) || (f.endsWith('.png') && cfPaths.has('*.png')), f + ' starts the Cloudflare publish');
    assert.ok(cfPaths.has('src/index/**'), 'a change to the page source starts the Cloudflare publish');
    ok('every published folder and file starts the Cloudflare publish');
  } finally {
    if (repoServer) repoServer.close();
    if (siteServer) siteServer.close();
    if (plainServer) plainServer.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log('pages-site-allowlist: ' + passed + ' groups passed');
}

main().catch(e => { console.error('FAIL pages-site-allowlist: ' + (e && e.stack || e)); process.exit(1); });
