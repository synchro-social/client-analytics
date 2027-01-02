'use strict';
require('./helpers/closed-browser');
/*
 * THE PUBLIC UPLOAD LINK DOES NOT LIST THE CLIENTS (Sidney, 2026-12-22; src/index/065-core-nav-intake-state.js.part).
 *
 * Anyone can open /intake, and its Client box showed every client's name. In a real browser, offline, with invented
 * names: nothing is shown or asked for until three letters are typed; the letters go to the database, which answers with
 * at most five names; a picked name, a name typed in full and a name kept over a refresh all send the right client; and
 * the team's own Submit still opens with the whole list.
 */
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const { chromium } = require('playwright');
const { seedStaffIdentity } = require('../qa/staff-gate-seed.js');

const ROOT = path.resolve(__dirname, '..');
const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const SHOTS = process.env.SHOTS || '';

const CLIENTS = ['Fixture Harbor', 'Fixture Meadow', 'Harbor & Sons', 'Quiet Orchard', 'Dr. Paper Lantern'].map(name => ({ slug: name.toLowerCase().replace(/[^a-z0-9&]/g, ''), display_name: name, kind: 'client', active: true }));

function serve() {
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, p === '/' || p === '/intake' ? 'index.html' : p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' }[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(done => server.listen(0, '127.0.0.1', () => done(server)));
}

async function start(browser, origin, staff) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  const net = { asked: [], sent: [], delay: 0 }, errors = [];
  await context.routeWebSocket('**/*', s => s.close());
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const r = route.request(), url = new URL(r.url()), json = (body, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(body) });
    if (/key-verify/.test(url.pathname)) return json({ ok: true, role: 'admin', member: { id: 'qa_admin', name: 'QA Admin', role: 'admin', team: null } });
    if (/production-write/.test(url.pathname) && r.method() === 'POST') {
      const body = r.postDataJSON();
      if (body.operation !== 'intake_create') return json({ ok: true });
      net.sent.push(body);
      return json({ ok: true, native_committed: true, mirror_pending: false, batch: { id: 'batch-1' }, items: body.items.map((item, i) => ({ item_index: i, id: 'd-' + i, team: item.team, card_id: item.card_id })) }, 201);
    }
    if (url.pathname.endsWith('/rest/v1/clients') && url.searchParams.get('order')) {
      net.asked.push(url.search);
      if (net.delay) await sleep(net.delay);
      if (net.down) return json({ message: 'down' }, 503);
      // What the database does with ilike.*word* and limit.
      const word = String(url.searchParams.get('display_name') || '').replace(/^ilike\.\*|\*$/g, '').toLowerCase();
      return json(CLIENTS.filter(c => c.display_name.toLowerCase().includes(word)).slice(0, Number(url.searchParams.get('limit')) || 1000));
    }
    if (url.pathname.endsWith('/syncview_runtime_flags')) return json([{ key: 'write_ui_reroute_clients', value: { clients: CLIENTS.map(c => c.slug) } }]);
    if (/fonts\./.test(url.host)) return route.abort();
    return json(/functions\/v1\//.test(url.pathname) ? { ok: true } : []);
  });
  if (staff) await seedStaffIdentity(context, { id: 'qa_admin', name: 'QA Admin', role: 'admin', team: null });
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  await page.goto(origin + (staff ? '/' : '/?intake=1'));
  if (staff) { await page.waitForFunction(() => typeof navTo === 'function'); await page.evaluate(() => navTo('linear')); }
  await page.waitForSelector('#linearClientSearch');
  await sleep(400);
  return { context, page, net, errors };
}
const BOX = '#linearClientSearch';
const names = page => page.$$eval('#linearSearchResults .linear-search-suggestion', els => els.map(e => e.textContent.trim()));
const says = page => page.$eval('#linearSearchResults', e => e.textContent.trim());
const word = search => new URLSearchParams(search).get('display_name');
async function send(t) {
  await t.page.fill('#vid_main_1', 'https://drive.invalid/v1/main');
  await t.page.fill('#linearVideoCount', '1'); await t.page.press('#linearVideoCount', 'Enter');
  await t.page.click('#linearSubmitBtn');
  for (let i = 0; i < 80 && !t.net.sent.length && !(await t.page.innerText('#linearStatus')).trim(); i++) await sleep(100);
  return t.net.sent[0] || {};
}

(async () => {
  const server = await serve(), origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    console.log('--- the public link ---');
    let t = await start(browser, origin), page = t.page;
    await page.click(BOX);
    expect(!t.net.asked.length && !(await names(page)).length && /at least three letters/i.test(await says(page)), 'opened and clicked: no name is shown or asked for, one line says what to do');
    if (SHOTS) await page.screenshot({ path: SHOTS + '/intake-empty.png' });
    await page.type(BOX, 'ha'); await sleep(500);
    expect(!t.net.asked.length && !(await names(page)).length, 'two letters: still nothing');
    await page.fill(BOX, '%%%'); await sleep(400);
    await page.fill(BOX, '***___'); await sleep(400);
    expect(!t.net.asked.length, 'signs that match anything are not letters');
    await page.fill(BOX, '');
    await page.type(BOX, 'harb'); await page.waitForFunction(() => document.querySelectorAll('#linearSearchResults .linear-search-suggestion').length === 2);
    expect(t.net.asked.every(q => /^ilike\.\*harb?\*$/.test(word(q)) && /limit=5\b/.test(q)), 'three letters and more: the database is asked for that name only, five at most (' + t.net.asked.map(word).join(' ') + ')');
    expect((await names(page)).join() === 'Harbor & Sons,Fixture Harbor', 'only the matching names are shown');
    if (SHOTS) await page.screenshot({ path: SHOTS + '/intake-names.png' });
    await page.click('#linearSearchResults .linear-search-suggestion >> text=Fixture Harbor');
    expect(await page.$eval(BOX, e => e.value + '|' + e.dataset.clientSlug) === 'Fixture Harbor|fixtureharbor', 'a click picks it');
    await page.reload(); await page.waitForSelector(BOX); await sleep(600);
    expect(await page.inputValue(BOX) === 'Fixture Harbor', 'after a refresh the picked name is still there');
    await page.click('#linearSubmitBtn'); await sleep(700);
    expect(!t.net.sent.length && /nothing to send yet/i.test(await page.innerText('#linearStatus')), 'an untouched form sends nothing and says why (' + await page.innerText('#linearStatus') + ')');
    await page.fill('#vid_main_1', 'x'); await page.evaluate(() => { document.getElementById('linearStatus').textContent = ''; });
    let sent = await send(t);
    expect(sent.client_slug === 'fixtureharbor' && sent.surface === 'submission', 'and the upload goes to that client (' + sent.client_slug + ')');
    expect(!t.errors.length, 'no page errors ' + t.errors.join(' | '));
    await t.context.close();

    // Notes come back exactly as typed after a refresh: a link's &section= is not turned into a sign, and nothing in them is read as page code.
    t = await start(browser, origin); page = t.page;
    const note = 'Use https://drive.invalid/f?a=1&copy=2&section=3 </textarea><img src=x onerror="window.__x=1">';
    await page.fill('#linearNotes', note);
    await page.reload(); await page.waitForSelector('#linearNotes'); await sleep(600);
    expect(await page.inputValue('#linearNotes') === note && !await page.evaluate(() => window.__x), 'notes come back exactly as typed after a refresh');
    await t.context.close();

    // Typed in full, never picked; the answer comes late, and Create is pressed before it is there.
    t = await start(browser, origin); page = t.page; t.net.delay = 700;
    await page.type(BOX, 'dr. paper lantern');
    sent = await send(t);
    expect(sent.client_slug === 'drpaperlantern', 'a name typed in full counts as picked, also when the answer is late (' + sent.client_slug + ')');
    await t.context.close();

    t = await start(browser, origin); page = t.page;
    await page.type(BOX, 'zzzz'); await sleep(700);
    expect(/No client with that name/i.test(await says(page)), 'an unknown name says so');
    await send(t);
    expect(!t.net.sent.length && /pick it from the list/i.test(await page.innerText('#linearStatus')), 'and nothing is sent or kept for later: the page asks for the name (' + await page.innerText('#linearStatus') + ')');
    // No answer about the names: that is said, and the same press works once there is one.
    t.net.down = true; await page.fill(BOX, 'Quiet Orchard'); await page.click('#linearSubmitBtn');
    await page.waitForFunction(() => /could not be checked/i.test(document.getElementById('linearStatus').textContent)).catch(() => {});
    expect(!t.net.sent.length && /could not be checked/i.test(await page.innerText('#linearStatus')) && await page.inputValue('#vid_main_1') === 'https://drive.invalid/v1/main', 'names that cannot be read: said so, the form stays filled');
    t.net.down = false; await page.click('#linearSubmitBtn');
    for (let i = 0; i < 60 && !t.net.sent.length; i++) await sleep(100);
    expect((t.net.sent[0] || {}).client_slug === 'quietorchard', 'and the next press sends it');
    await t.context.close();
    t = await start(browser, origin); page = t.page;
    // Letters typed quickly: an older answer never replaces the newer one.
    await page.fill(BOX, ''); t.net.delay = 600; await page.type(BOX, 'qui'); await sleep(350); t.net.delay = 0; await page.fill(BOX, 'mead'); await sleep(1100);
    expect((await names(page)).join() === 'Fixture Meadow', 'the last letters win (' + await names(page) + ')');
    await t.context.close();

    console.log('--- Submit, the team\'s own page ---');
    t = await start(browser, origin, true); page = t.page;
    await page.click(BOX); await sleep(300);
    expect((await names(page)).length === CLIENTS.length && t.net.asked.every(q => !word(q)), 'Submit still opens with the whole list');
    expect(!t.errors.length, 'no page errors ' + t.errors.join(' | '));
    await t.context.close();
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error(`\nupload-link-client-search-browser: ${failures.length} FAILED`); process.exit(1); }
  console.log('\nupload-link-client-search-browser: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });
