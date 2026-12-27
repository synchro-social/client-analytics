'use strict';
/*
 * pages-site.js -- builds the folder that GitHub Pages publishes, from an
 * explicit allowlist, instead of publishing the whole repository.
 *
 * WHY. Until this existed, GitHub Pages served the repository root, so the
 * live site also answered /docs/..., /CLAUDE.md, /scripts/..., /migrations/...
 * and /supabase/... to anyone. Measured 2026-09-29. Publishing only what the
 * app loads removes that, whether the repository is public or private.
 *
 *   node scripts/pages-site.js build [--out=<dir>]   write the site folder
 *                                                    (default .pages-site)
 *   node scripts/pages-site.js check                 build to a temp folder and
 *                                                    run the structure checks
 *   node scripts/pages-site.js serve <dir>           serve a folder the way
 *                                                    GitHub Pages does (for
 *                                                    looking at it by hand)
 *   node scripts/pages-site.js probe <origin>        ask a live site (default
 *                                                    https://syncview.synchrosocial.com)
 *                                                    for the app addresses and
 *                                                    the source addresses, and
 *                                                    say which side each is on
 *
 * WHAT IS PUBLISHED (everything else is not):
 *   - index.html and 404.html (the address router for deep links and forms);
 *   - version.json, the build's own name, written by the page build: an open
 *     tab compares it with the name its page carries (the "new version" reminder);
 *   - one stub page per top-level address (scripts/build-route-stubs.js owns
 *     that list; a stray root .html that is not on it fails the build);
 *   - CNAME and the three logo/favicon images;
 *   - _redirects, the host's rule file (Cloudflare Pages): it serves the app page
 *     itself at every clean address, so no address hops through a stub or
 *     404.html (scripts/build-route-stubs.js writes it from the router's list);
 *   - the directories the app loads at run time: js/ (the split parts),
 *     nav-icons/, thumbnail-styles/, onboarding-ai/, onboarding-audio/,
 *     onboarding-video/.
 * NOT published: thumbnails/ (a separate mock-up tool the app never loads; add
 * it to PUBLISHED_DIRS below if it is wanted at /thumbnails/ again).
 *
 * TO PUBLISH ONE MORE FILE OR FOLDER, add it to PUBLISHED_FILES or
 * PUBLISHED_DIRS. test/pages-site-allowlist.js fails if the app references a
 * repository path that is not published, so a forgotten entry is caught before
 * merge, not by a visitor.
 *
 * Dependency-free on purpose (runs in the `unit` lane).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');

const PAGE_FILES = ['index.html', '404.html'];
// Written by the page build beside index.html: the build's own name. Open tabs compare it with the name their
// page carries, so they can tell a newer build is out (OPEN_REPAIRS 813; scripts/index-split.js, stampBuild).
const BUILD_FILES = ['version.json'];
const PUBLISHED_FILES = [
  'CNAME',
  '_redirects',
  'synchro-social-favicon.png',
  'synchro-social-logo.png',
  'syncview-favicon.png',
];
const PUBLISHED_DIRS = [
  'js',
  'nav-icons',
  'thumbnail-styles',
  'onboarding-ai',
  'onboarding-audio',
  'onboarding-video',
  'start', // the public "start here" page for clients and videographers (2026-10-18)
  'hub', // the admin-only Hub page (Ads and Projects), its own page at /hub (2026-11-24)
  'team', // the staff-only team page (new account manager onboarding) at /team (2026-12-11)
];
// Addresses that must NOT answer on the live site. Each is a repository
// location that used to be served and holds source, plans or credentials-adjacent
// notes rather than anything the app loads.
const DENIED_PATHS = [
  '/docs/STATE_OF_THINGS.md',
  '/docs/ops/OPEN_REPAIRS.md',
  '/CLAUDE.md',
  '/AGENTS.md',
  '/README.md',
  '/package.json',
  '/scripts/pages-site.js',
  '/scripts/repo-identity-exposure-check.js',
  '/migrations/2026-06-18-atomic-comment-merge.sql',
  '/supabase/config.toml',
  '/supabase/functions/brain/index.ts',
  '/test/run-all.js',
  '/qa/staff-gate-seed.js',
  '/src/index/000-head.html.part',
  '/n8n-backups/',
  '/.github/workflows/pages-site.yml',
  '/thumbnails/index.html',
];

function routeStubNames() {
  const { routeTable, stubHtml } = require('./build-route-stubs.js');
  return { names: routeTable().TOP, stubHtml };
}

function listFiles(dir) {
  const out = [];
  (function walk(d) {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) out.push(path.relative(dir, full).split(path.sep).join('/'));
    }
  })(dir);
  return out.sort();
}

// The relative paths the site folder must contain, and the problems that stop
// it being built at all.
function plan(root = ROOT) {
  const problems = [];
  const files = [];
  const { names } = routeStubNames();
  const stubs = names.map(n => n + '.html');
  for (const f of [...PAGE_FILES, ...BUILD_FILES, ...stubs, ...PUBLISHED_FILES]) {
    if (!fs.existsSync(path.join(root, f))) problems.push('missing published file: ' + f);
    else files.push(f);
  }
  for (const d of PUBLISHED_DIRS) {
    const full = path.join(root, d);
    if (!fs.existsSync(full) || !fs.statSync(full).isDirectory()) { problems.push('missing published directory: ' + d); continue; }
    for (const f of listFiles(full)) files.push(d + '/' + f);
  }
  // A root .html nobody decided about would otherwise be silently unpublished.
  const known = new Set([...PAGE_FILES, ...stubs]);
  for (const entry of fs.readdirSync(root)) {
    if (entry.endsWith('.html') && !known.has(entry)) problems.push('root page not on the publish list: ' + entry + ' (add a route stub, or list it deliberately)');
  }
  return { files: [...new Set(files)].sort(), problems };
}

function build(outDir, root = ROOT) {
  const { files, problems } = plan(root);
  if (problems.length) {
    const err = new Error('pages-site: ' + problems.join('; '));
    err.problems = problems;
    throw err;
  }
  const abs = path.resolve(outDir);
  const inside = base => abs.startsWith(path.resolve(base) + path.sep);
  if (abs === root || !(inside(root) || inside(os.tmpdir()))) {
    throw new Error('pages-site: refusing to write the site folder to ' + abs + ' (it must be inside the repository or the temp folder)');
  }
  fs.rmSync(abs, { recursive: true, force: true });
  for (const f of files) {
    const to = path.join(abs, f);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(root, f), to);
  }
  for (const page of STAMPED_PAGES) if (files.includes(page)) stampAssets(path.join(abs, page), abs);
  const styleFile = splitStyle(abs);
  return { out: abs, files: [...files, styleFile].sort() };
}

// THE PAGE'S STYLING BECOMES ITS OWN FILE, js/sv-style-<content hash>.css (24 Dec 2026). Cloudflare gives an HTML page no
// version mark, so a browser downloads all of it at every opening, and 285 of its 338 KB (compressed) were this one block.
// As a file the browser keeps it, and a new style gets a new name. Only the built site: the repository's index.html, and
// every test that reads it, stays one page. A link in <head> holds the first paint back exactly like the block did.
// A page can miss a file in the first moment after a publish (docs/ops/PAGES_SITE_ALLOWLIST.md), so it asks again.
const STYLE_MIN = 100000;
const STYLE_AGAIN = "var l=this,n=l.n=(l.n||0)+1;if(n<6)setTimeout(function(){l.href=l.href.split('?')[0]+'?again='+n},n*400)";
function splitStyle(siteDir) {
  const page = path.join(siteDir, 'index.html');
  const html = fs.readFileSync(page, 'utf8');
  const big = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].filter(m => m[1].length > STYLE_MIN);
  if (big.length !== 1 || big[0].index > html.indexOf('</head>')) throw new Error('pages-site: expected one large <style> block in the head of index.html, found ' + big.length);
  const css = Buffer.from(big[0][1], 'utf8');
  const file = 'js/sv-style-' + crypto.createHash('sha256').update(css).digest('hex').slice(0, 12) + '.css';
  fs.writeFileSync(path.join(siteDir, file), css);
  const link = `<link rel="stylesheet" href="/${file}" onerror="${STYLE_AGAIN}">`;
  fs.writeFileSync(page, html.slice(0, big[0].index) + link + html.slice(big[0].index + big[0][0].length));
  return file;
}

// Pages whose own .js and .css links get ?v=<content hash> in the built site, so a browser that
// cached the old file (Cloudflare lets browsers keep .js and .css for 4 hours) picks up a publish
// at once. Found on /team, 2026-12-11, and again on /hub, 2026-12-26 (also /start). The repository copy keeps the plain links.
const STAMPED_PAGES = ['team/index.html', 'hub/index.html', 'start/index.html'];
function stampAssets(pageFile, siteDir) {
  const html = fs.readFileSync(pageFile, 'utf8');
  const out = html.replace(/(\s(?:src|href)=")(\/[A-Za-z0-9_\/-]+\.(?:js|css))(")/g, (m, a, url, z) => {
    const file = path.join(siteDir, url);
    if (!fs.existsSync(file)) return m;
    const v = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 10);
    return a + url + '?v=' + v + z;
  });
  fs.writeFileSync(pageFile, out);
}

// ---- A local server that answers the way the host does --------------------
// What the host does with an address, as far as this site depends on it:
//   a rule in _redirects   "<address> <target> 200" serves the target at that
//                          address, with no redirect, BEFORE any file is looked
//                          for (Cloudflare Pages; the address is exact or ends
//                          in "/*"). Only that kind of rule is understood here.
//   /a/b.ext        the file, if it exists
//   /a              a.html, if it exists (Pages serves clean paths this way)
//   /a/ or /        a/index.html, if it exists
//   anything else   404.html with status 404 (the deep-link router)
// Paths are case-sensitive. A missing 404.html gives Pages' own bare 404.
// { rewrites: false } answers like a host that does not read _redirects
// (GitHub Pages): top-level pages from their stubs, deep links from 404.html.
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8',
};

function rewriteRules(dir) {
  let text;
  try { text = fs.readFileSync(path.join(dir, '_redirects'), 'utf8'); } catch (e) { return []; }
  return text.split('\n').map(line => line.trim().split(/\s+/)).filter(r => r.length === 3 && r[0][0] === '/' && r[2] === '200');
}

function resolvePagesPath(dir, pathname, opts = {}) {
  let p;
  try { p = decodeURIComponent(pathname); } catch (e) { return { status: 404, file: path.join(dir, '404.html') }; }
  let clean = path.posix.normalize('/' + p);
  if (opts.rewrites !== false) {
    const rule = rewriteRules(dir).find(([from]) => (from.endsWith('/*') ? clean.startsWith(from.slice(0, -1)) : clean === from));
    if (rule) clean = rule[1];
  }
  const tryFile = rel => {
    const full = path.join(dir, rel);
    if (full !== dir && !full.startsWith(dir + path.sep)) return null;
    return fs.existsSync(full) && fs.statSync(full).isFile() ? full : null;
  };
  const trailing = clean.endsWith('/');
  const rel = clean.replace(/^\/+/, '').replace(/\/+$/, '');
  let hit = null;
  if (rel === '') hit = tryFile('index.html');
  else if (trailing) hit = tryFile(rel + '/index.html');
  else hit = tryFile(rel) || tryFile(rel + '.html') || tryFile(rel + '/index.html');
  if (hit) return { status: 200, file: hit };
  return { status: 404, file: tryFile('404.html') };
}

function pagesServer(dir, opts) {
  const abs = path.resolve(dir);
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const r = resolvePagesPath(abs, url.pathname, opts);
    if (!r.file) { res.writeHead(r.status, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
    res.writeHead(r.status, { 'Content-Type': MIME[path.extname(r.file).toLowerCase()] || 'application/octet-stream' });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(r.file).pipe(res);
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

function fetchStatus(origin, pathAndQuery) {
  return new Promise((resolve, reject) => {
    http.get(origin + pathAndQuery, res => {
      const hash = crypto.createHash('sha256');
      res.on('data', c => hash.update(c));
      res.on('end', () => resolve({ status: res.statusCode, sha256: hash.digest('hex') }));
    }).on('error', reject);
  });
}

// Live probe: read-only GETs against a running site. App addresses must answer
// (200; a deep link may also answer 404 on a host without the rule file, where
// 404.html routes it); source addresses must not.
async function probe(origin) {
  const https = require('https');
  const get = p => new Promise((resolve, reject) => {
    https.get(origin + p, { headers: { 'user-agent': 'pages-site-probe' } }, res => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    }).on('error', reject);
  });
  const { names } = routeStubNames();
  const app = ['/', '/index.html', '/404.html', ...names.map(n => '/' + n), '/nav-icons/analytics.png', '/syncview-favicon.png'];
  const deep = ['/calendar/synthetic-slug/p_synthetic_1', '/onboarding_form', '/ai_onboarding_form'];
  let bad = 0;
  for (const p of app) { const st = await get(p); const good = st === 200; if (!good) bad++; console.log((good ? 'ok   ' : 'FAIL ') + st + ' ' + p + ' (app address, must answer)'); }
  for (const p of deep) { const st = await get(p); const good = st === 404 || st === 200; if (!good) bad++; console.log((good ? 'ok   ' : 'FAIL ') + st + ' ' + p + ' (deep link: the app page itself, or 404.html routes it)'); }
  let served = 0;
  for (const p of DENIED_PATHS) { const st = await get(p); if (st === 200) { served++; console.log('OPEN ' + st + ' ' + p + ' (source address, still published)'); } else console.log('shut ' + st + ' ' + p + ' (source address)'); }
  console.log(`probe ${origin}: ${bad} app addresses failing, ${served} of ${DENIED_PATHS.length} source addresses still published`);
  return { bad, served };
}

async function main() {
  const cmd = process.argv[2];
  const arg = name => (process.argv.find(a => a.startsWith('--' + name + '=')) || '').split('=').slice(1).join('=');
  if (cmd === 'build') {
    const { out, files } = build(arg('out') || path.join(ROOT, '.pages-site'));
    console.log(`pages-site: wrote ${files.length} files to ${path.relative(ROOT, out) || out}`);
    return;
  }
  if (cmd === 'check') {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pages-site-'));
    try {
      const { files } = build(tmp);
      console.log(`pages-site check: built ${files.length} files`);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
    return;
  }
  if (cmd === 'serve') {
    const dir = process.argv[3];
    if (!dir) { console.error('usage: node scripts/pages-site.js serve <dir>'); process.exit(2); }
    const server = await pagesServer(dir);
    console.log('serving ' + dir + ' at http://127.0.0.1:' + server.address().port);
    return;
  }
  if (cmd === 'probe') {
    const r = await probe(process.argv[3] || 'https://syncview.synchrosocial.com');
    // Exit 1 while any app address fails OR any source address is still published,
    // so the command's status is the verdict (before the Pages switch it exits 1 by design).
    process.exit(r.bad || r.served ? 1 : 0);
  }
  console.error('usage: node scripts/pages-site.js build [--out=dir] | check | serve <dir> | probe [origin]');
  process.exit(2);
}

if (require.main === module) main().catch(e => { console.error(e.message); process.exit(1); });
module.exports = {
  STAMPED_PAGES,
  ROOT, PAGE_FILES, BUILD_FILES, PUBLISHED_FILES, PUBLISHED_DIRS, DENIED_PATHS,
  plan, build, listFiles, resolvePagesPath, pagesServer, fetchStatus, routeStubNames,
};
