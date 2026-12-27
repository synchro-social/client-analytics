'use strict';
require('../../../test/helpers/closed-browser');
/* calendar-grip-drag-tooltip-browser.js -- two Calendar card behaviours on the real page, offline, fictional data.
 *
 *   A card moves only by its grip. Pressing in the call to action or the title (inputs that are not focused yet)
 *   and dragging selects text and leaves the card where it is; the grip still carries the card.
 *   A card title that is cut off shows its full text in the app's own tooltip (the shared .global-tip layer), at
 *   once, and no browser tooltip (no title attribute on the field); a title that fits shows none.
 *
 * Run:  node docs/syncview-design/tests/calendar-grip-drag-tooltip-browser.js
 * Pictures: set GRIP_DRAG_SHOTS=<dir> to write PNGs.
 */
const fs = require('fs');
const http = require('http');
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }
const { seedStaffGate } = require('../../../qa/staff-gate-seed.js');

const root = path.resolve(__dirname, '..', '..', '..');
const shots = process.env.GRIP_DRAG_SHOTS;
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
function serve() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    let file = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    file = path.normalize(file).replace(/^([.][\\/])+/, '');
    const full = path.join(root, file);
    if (!full.startsWith(root) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': mime[path.extname(full).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(full).pipe(res);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r(server)));
}

const CLIENT = 'Hover Fixture';
const SLUG = 'hoverfixture';
const TOKEN = 'fixture-hover-token';
const PLAN_URL = 'https://example.invalid/plan';
const RAW_URL = 'https://example.invalid/raw-folder';
const FRAME_URL = 'https://app.frame.io/reviews/fixture-folder';
const THUMB_URL = 'https://example.invalid/thumb.png';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' };
const DAY = 86400000;
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const now = Date.now();
const DELIVERABLES = [
  { id: 'del_hover_1', identifier: 'VID-142', title: 'Three myths about sleep: video edit', status: 'In Progress',
    status_at: new Date(now - 3 * DAY).toISOString(), assignee_id: 'm2', due_date: ymd(new Date(now - 3 * DAY)), updated_at: new Date(now - 2 * 3600000).toISOString() },
  { id: 'del_hover_2', identifier: 'VID-143', title: 'Morning routine reset: video edit', status: 'Review',
    status_at: new Date(now - 5 * 3600000).toISOString(), assignee_id: '', due_date: ymd(new Date(now + 4 * DAY)), updated_at: new Date(now - 20 * 60000).toISOString() },
];
const card = (id, name, date, vid, extra) => Object.assign({ id, client: SLUG, name, status: 'In Progress', order_index: Number(id.slice(-1)),
  updated_at: '2026-10-10T12:00:00.000Z', scheduled_date: date, video_status: 'In Progress', graphic_status: 'In Progress', caption_status: 'In Progress',
  video_deliverable_id: vid, graphic_deliverable_id: '', caption: 'A made-up caption for a made-up video, long enough to wrap onto a second line.',
  comments: [], graphic_comments: [], caption_comments: [] }, extra || {});
const LONG = 'Why most people never finish their morning routine and what to do about it instead of quitting';
const CARDS = [
  card('hv1', LONG, '2026-10-15', '', { cta: 'Comment ROUTINE and I will send you the full checklist for free' }),
  card('hv2', 'Short title', '2026-10-17', '', { cta: 'Follow for more' }),
  card('hv3', 'Kitchen tour, part two', '2026-10-20', '', {}),
];

let checks = 0; const failures = [];
function expect(v, m) { checks++; if (!v) { failures.push(m); console.error('FAIL  ' + m); } else console.log('  ok  ' + m); }

async function newPage(browser, origin, theme, state, client) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block', colorScheme: theme });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message || e).slice(0, 200)));
  if (!client) await seedStaffGate(page);
  await page.route('**/*', async route => {
    const r = route.request(); const u = new URL(r.url());
    if (r.url().startsWith(origin)) return route.continue();
    const json = (b, st) => route.fulfill({ status: st || 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(b) });
    if (r.url() === THUMB_URL) return route.fulfill({ status: 200, contentType: 'image/png', body: fs.readFileSync(path.join(root, 'syncview-favicon.png')) });
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const p = u.pathname;
    if (p === '/functions/v1/key-verify') return json({ ok: true, role: 'admin', member: { id: 'm1', name: 'Browser Staff', role: 'admin', team: null } });
    if (p === '/functions/v1/client-token-verify') {
      let body = {}; try { body = JSON.parse(r.postData() || '{}'); } catch (e) {}
      return json(body.slug === SLUG && body.token === TOKEN
        ? { ok: true, valid: true, allowed: true, slug: SLUG, display_name: CLIENT, view: body.view, strict: true, active: true, protocol: 'syncview-client-entry-v1' }
        : { ok: true, valid: false, allowed: false, error: 'invalid_client_link' });
    }
    if (p === '/functions/v1/brain') { state.brain++; return json({ ok: true, frame: [{ url: FRAME_URL, name: 'Batch', at: '2026-10-01' }], raw: [{ url: RAW_URL, name: 'Batch', at: '2026-10-01' }] }); }
    if (p === '/functions/v1/filming-plans') { state.plans++; return json({ ok: true, plans: [{ client_slug: SLUG, client_name: CLIENT, doc_url: PLAN_URL }] }); }
    if (p === '/rest/v1/production_deliverables_browser_v1') {
      if (/assignee_id,due_date,updated_at$/.test(u.searchParams.get('select') || '')) state.deliv++;
      const raw = u.searchParams.get('id') || '';
      const ids = raw.replace(/^in\.\(/, '').replace(/\)$/, '').split(',');
      return json(DELIVERABLES.filter(d => ids.includes(d.id)));
    }
    if (r.method() === 'POST') return json({ ok: true });
    if (p === '/rest/v1/clients') return json([{ slug: SLUG, display_name: CLIENT, active: true, kind: 'video' }]);
    if (p === '/rest/v1/team_members') return json([{ id: 'm1', name: 'Browser Staff', role: 'admin', team: null, active: true }, { id: 'm2', name: 'Alex Editor', role: 'editor', team: 'video', active: true }]);
    if (p === '/rest/v1/syncview_runtime_flags') {
      const raw = u.searchParams.get('key') || '';
      const keys = /^in\.\(/.test(raw) ? raw.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') : [raw.replace(/^eq\./, '')];
      return json(keys.map(k => ({ key: k, value: k === 'prod_authority' ? { video: 'syncview', graphics: 'syncview' } : (/_clients$/.test(k) ? { clients: [SLUG] } : { enabled: false }) })));
    }
    if (p === '/rest/v1/calendar_posts') return json(client ? CARDS.map(c => Object.assign({}, c, { status: 'Client Approval', video_status: 'Client Approval', graphic_status: 'Client Approval', caption_status: 'Client Approval', asset_url: 'https://example.invalid/video.mp4' })) : CARDS);
    if (/\/rest\/v1\//.test(p)) return json([]);
    if (/\/functions\/v1\/|\/webhook\//.test(p)) return json({});
    if (/docs\.google\.com/.test(u.host)) return route.fulfill({ status: 200, headers: CORS, contentType: 'text/csv', body: '' });
    return route.abort();
  });
  return { ctx, page, errors };
}
async function openStaff(page, origin, theme) {
  await page.goto(`${origin}/index.html?v=calendar`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof _calSavePins === 'function', null, { timeout: 30000 });
  await page.evaluate(([c, t]) => { document.documentElement.setAttribute('data-theme', t); _syncviewStaffIdentityVerified = true; _calSavePins([c]); navTo('calendar'); }, [CLIENT, theme]);
  await page.waitForSelector('.cal-card[data-pid="hv1"]', { timeout: 20000 });
  await page.waitForTimeout(800);
  await page.evaluate(() => document.fonts.ready);
}
async function shot(page, name) {
  if (!shots) return;
  fs.mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: path.join(shots, name + '.png'), animations: 'disabled' });
}
const prodLink = (page, id) => page.locator(`a.cal-prod-btn[data-deliverable-id="${id}"]`);


async function run(browser, origin, theme) {
  console.log(`--- Staff, ${theme} ---`);
  const state = { brain: 0, plans: 0, deliv: 0 };
  const t = await newPage(browser, origin, theme, state);
  const { page } = t;
  await openStaff(page, origin, theme);
  await page.waitForSelector('.cal-card[data-pid="hv1"]');
  const order = () => page.evaluate(() => Array.from(document.querySelectorAll('#calStrip > .cal-card')).map(c => c.dataset.pid).join(','));
  const start = await order();
  const card1 = page.locator('.cal-card[data-pid="hv1"]');

  // Call to action: press without focusing first, drag across it
  const cta = page.locator('.cal-card[data-pid="hv1"] .cal-fld-cta');
  const cb = await cta.boundingBox();
  await page.mouse.move(cb.x + cb.width - 20, cb.y + cb.height / 2); await page.mouse.down();
  expect(await card1.getAttribute('draggable') === 'false', 'pressing in the call to action switches the card off while the button is down');
  await page.mouse.move(cb.x + 30, cb.y + cb.height / 2, { steps: 8 });
  await page.mouse.move(cb.x + 10, cb.y + cb.height / 2 + 2, { steps: 4 });
  const sel = await cta.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd));
  expect(sel.length > 10, 'dragging across the call to action selects its text (' + sel.length + ' letters)');
  await shot(page, `${theme}-1-text-selected-card-still`);
  await page.mouse.up();
  expect(await order() === start, 'and no card moved (' + await order() + ')');
  expect(await card1.getAttribute('draggable') === 'true', 'the card can be picked up by its grip again afterwards');
  await page.evaluate(() => document.activeElement && document.activeElement.blur());

  // Title: same
  const nm = page.locator('.cal-card[data-pid="hv2"] .cal-fld-name');
  const nb = await nm.boundingBox();
  await page.mouse.move(nb.x + nb.width - 30, nb.y + nb.height / 2); await page.mouse.down();
  await page.mouse.move(nb.x + 10, nb.y + nb.height / 2, { steps: 6 });
  await page.mouse.move(nb.x - 60, nb.y + nb.height / 2, { steps: 6 });
  await page.waitForTimeout(80); await page.mouse.up();
  expect(await order() === start, 'dragging out of a title moves no card either');
  await page.evaluate(() => document.activeElement && document.activeElement.blur());

  // The grip carries the card
  const grip = page.locator('.cal-card[data-pid="hv1"] .cal-card-grip');
  await page.locator('.cal-card[data-pid="hv1"]').hover();
  const gb = await grip.boundingBox();
  const c3 = await page.locator('.cal-card[data-pid="hv3"]').boundingBox();
  await shot(page, `${theme}-2-grip-visible-on-hover`);
  await page.mouse.move(gb.x + gb.width / 2, gb.y + gb.height / 2); await page.mouse.down();
  await page.mouse.move(gb.x + 80, gb.y + 20, { steps: 6 });
  await page.mouse.move(c3.x + c3.width * 0.7, gb.y + 20, { steps: 14 });
  await page.waitForTimeout(150);
  // The preview moves the cards on screen. Their DOM order stays put
  // until the drop so crossing a neighbour never detaches its controls.
  const visibleOrder = () => page.evaluate(() => Array.from(document.querySelectorAll('#calStrip > .cal-card'))
    .map(c => ({ id: c.dataset.pid, x: c.getBoundingClientRect().left }))
    .sort((a, b) => a.x - b.x).map(c => c.id).join(','));
  const during = await visibleOrder();
  expect(during === 'hv2,hv3,hv1', 'the grip carries the card past both neighbours (' + during + ')');
  expect(await order() === start, 'the preview keeps the original elements in place until drop');
  await page.keyboard.press('Escape'); await page.mouse.up(); await page.waitForTimeout(300);
  expect(await visibleOrder() === start && await order() === start, 'Escape restores the original positions');

  // Title tooltip
  await page.mouse.move(5, 5); await page.waitForTimeout(100);
  const longName = page.locator('.cal-card[data-pid="hv1"] .cal-fld-name');
  const lb = await longName.boundingBox();
  await page.mouse.move(lb.x + 40, lb.y + lb.height / 2);
  await page.waitForTimeout(60);
  const tip = page.locator('#globalTooltip');
  expect(await tip.count() === 1, 'a cut-off title shows the app tooltip within a moment of hovering');
  expect((await tip.textContent()) === LONG, 'with the full title in it');
  expect(await longName.getAttribute('title') === null, 'and the field carries no title attribute, so the browser shows none');
  expect(await tip.evaluate(el => getComputedStyle(el).borderRadius) === '7px', 'it uses the same corners as the other tooltips (7px, no pill)');
  await shot(page, `${theme}-3-title-tooltip`);
  await page.mouse.move(5, 5); await page.waitForTimeout(80);
  expect(await tip.count() === 0, 'it goes away when the pointer leaves');
  const shortName = page.locator('.cal-card[data-pid="hv2"] .cal-fld-name');
  const sb = await shortName.boundingBox();
  await page.mouse.move(sb.x + 20, sb.y + sb.height / 2); await page.waitForTimeout(80);
  expect(await page.locator('#globalTooltip').count() === 0, 'a title that fits shows no tooltip');
  // Focused title: no tooltip while typing
  await page.mouse.move(5, 5);
  await longName.click(); await page.mouse.move(lb.x + 50, lb.y + lb.height / 2); await page.waitForTimeout(80);
  expect(await page.locator('#globalTooltip').count() === 0, 'no tooltip while the title is being edited');
  expect(t.errors.length === 0, 'no page errors ' + t.errors.join(' | '));
  await t.ctx.close();
}

(async () => {
  const server = await serve();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try { await run(browser, origin, 'light'); await run(browser, origin, 'dark'); }
  finally { await browser.close(); server.close(); }
  console.log(`${checks - failures.length}/${checks} checks passed`);
  if (failures.length) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
