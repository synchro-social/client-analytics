'use strict';
require('../../../test/helpers/closed-browser');
/* crm-hub-browser.js -- the client timeline and the lead paths (/crm, switch leads_hub_v1, docs/features/CRM_HUB.md)
 * in a real browser, fully offline: every answer is local and made up.
 *
 * Checks: with the switch off, /crm is the Leads page as before and the page never asks for the hub; with it on, /crm
 * opens on the clients and every part has its own address; the three numbers follow the pointer and say "No record"
 * where nothing was recorded; a plain scroll moves the list and never the time, Ctrl and scroll zooms, Shift and scroll
 * goes through time; a click opens a client and Back returns; the arrows and Enter open one too; on a phone a tap shows the details; a line on the paths opens that person's story; the switch above
 * the numbers goes to the list and back; a failed read says so and can be tried again; a sign-out drops what was on screen; old /leads
 * addresses still work; at 390px nothing overflows sideways.
 *
 * Run: node docs/syncview-design/tests/crm-hub-browser.js [--shots=<dir>] [--data=<a crm-leads hub answer, for a private look>]
 */
const fs = require('fs');
const http = require('http');
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }
const { seedStaffIdentity, STAFF_GATE_MEMBER } = require('../../../qa/staff-gate-seed.js');

const root = path.resolve(__dirname, '..', '..', '..');
const arg = name => (process.argv.find(a => a.startsWith('--' + name + '=')) || '').slice(name.length + 3);
const SHOTS = arg('shots');
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
function serve() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const file = decodeURIComponent(url.pathname === '/' || !path.extname(url.pathname) ? '/index.html' : url.pathname);
    const full = path.join(root, path.normalize(file));
    if (!full.startsWith(root) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': mime[path.extname(full).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(full).pipe(res);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r(server)));
}

/* Sixty made-up clients, so the list is longer than the window, and thirty made-up leads. */
function madeUp() {
  const day = n => new Date(Date.UTC(2025, 0, 1) + n * 864e5).toISOString().slice(0, 10), today = day(530), managers = ['Manager One', 'Manager Two'];
  const clients = Array.from({ length: 60 }, (x, i) => {
    const current = i < 20, start = i * 7;
    return {
      key: 'made-up-' + i, slug: i < 3 ? 'made-up-slug-' + i : null, name: 'Made-up Client ' + i, manager: managers[i % 2], current, soon: false, start: day(start), start_known: i % 3 > 0,
      end: current ? null : day(Math.min(520, start + 90 + i)), end_known: i % 2 === 0, package: i ? '' : '8 videos a month',
      paid: i < 5 ? [[day(300 + i), 1000, 'Monthly'], [day(400 + i), 1500, 'Monthly']] : [], videos: i < 8 ? [[day(460), 'Made-up video A' + i], [day(490), 'Made-up video B' + i]] : [], undated_videos: 0,
      followers: i ? [] : [[day(300), 100], [day(400), 220], [day(500), 640]], handovers: i ? [] : [[day(200), 'Manager Two', 'Manager One']], signed: null, kickoff: i ? null : day(6), shoot: null,
    };
  });
  const groups = ['Ads', 'Referrals', 'Unknown'];
  const leads = Array.from({ length: 30 }, (x, i) => ({
    id: '00000000-0000-4000-8000-0000000000' + String(i).padStart(2, '0'), name: 'Made-up Lead ' + i, group: groups[i % 3], step: i % 6, came: day(400 + i), value: i % 6 === 5 ? 3000 : null, client: i === 5 ? 'made-up-1' : null,
    story: [[day(400 + i), 'Filled in the form', '<b>Made-up</b> answer', ''], [day(405 + i), 'Had the call', '', 'https://example.invalid/call']],
  }));
  return { today, clients, leads, paid_by_month: { [day(300).slice(0, 7)]: 5000, [day(400).slice(0, 7)]: 7500 }, managers, groups, first_day: day(0), unplaced_by_month: { [day(400).slice(0, 7)]: 750 }, payments_from: day(300), payments_to: day(520), videos_from: day(460) };
}

let checks = 0; const failures = [];
function expect(v, m) { checks++; if (!v) { failures.push(m); console.error('FAIL  ' + m); } else console.log('  ok  ' + m); }

async function run(browser, origin, viewport, on) {
  const label = viewport.width + 'px, switch ' + (on ? 'on' : 'off'), phone = viewport.width < 500;
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'block', hasTouch: phone, deviceScaleFactor: SHOTS ? 2 : 1 });
  const page = await ctx.newPage(); page.setDefaultTimeout(10000);
  const errors = []; page.on('pageerror', e => errors.push(String(e.message || e).slice(0, 200)));
  let sawSkeleton; const skeletonSeen = new Promise(done => { sawSkeleton = done; });
  await seedStaffIdentity(page, STAFF_GATE_MEMBER);
  const state = { asked: [], fail: on, answer: arg('data') ? JSON.parse(fs.readFileSync(arg('data'), 'utf8')) : madeUp() }, D = state.answer;
  await page.route('**/*', async route => {
    const r = route.request(), u = new URL(r.url()), p = u.pathname;
    if (r.url().startsWith(origin)) return route.continue();
    const json = (b, st) => route.fulfill({ status: st || 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(b) });
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    if (p === '/functions/v1/key-verify') return json({ ok: true, role: 'admin', member: STAFF_GATE_MEMBER });
    if (p === '/rest/v1/syncview_runtime_flags') return json(on ? [{ key: 'leads_hub_v1', value: { staff: [STAFF_GATE_MEMBER.id] } }] : []);
    if (p === '/functions/v1/crm-leads') {
      const body = JSON.parse(r.postData() || '{}'); state.asked.push(body.action);
      const person = l => ({ id: l.id, display_name: l.name, instagram_handle: '', lead_type: 'ad_lead', niche: '', stage: 'to_contact', owner: '', next_step: '', next_step_due: null, source_id: 's1', tags: [], state_version: 1, updated_at: '2026-01-01T10:00:00Z' });
      if (body.action === 'hub') { await new Promise(done => setTimeout(done, 250)); if (state.fail) { state.fail = false; await skeletonSeen; return json({ ok: false, error: 'server_error' }, 500); } return json({ ok: true, hub: state.next && state.reads++ ? state.next : D, reading_payments: !!state.next && state.reads < 2 }); }
      if (body.action === 'list') return json({ ok: true, people: D.leads.slice(0, 30).map(person), sources: [{ id: 's1', name: 'Made-up batch', kind: 'csv_import' }], truncated: false });
      if (body.action === 'get') return json({ ok: true, person: person(D.leads.find(l => l.id === body.id) || D.leads[0]), source: null, events: [] });
      if (body.action === 'today') return json({ ok: true, due_people: D.leads[2] ? [Object.assign(person(D.leads[2]), { next_step: 'Made-up step', next_step_due: '2025-01-01', stage: 'contacted' })] : [], calls_passed: [], sends_today: [] });
      if (body.action === 'sequences') return json({ ok: true, sequences: [], n8n: [] });
      if (body.action === 'ads') return json({ ok: true, rows: [] });
      if (body.action === 'report') return json({ ok: true, sources: [], rows: [] });
      return json({ ok: true, groups: [] });
    }
    if (/\/rest\/v1\//.test(p)) return json([]);
    if (/\/functions\/v1\/|\/webhook\//.test(p)) return json({});
    if (/docs\.google\.com/.test(u.host)) return route.fulfill({ status: 200, headers: CORS, contentType: 'text/csv', body: '' });
    return route.abort();
  });
  const at = () => { const u = new URL(page.url()); return u.pathname + u.search; };
  const shoot = async name => { if (!SHOTS) return; for (const theme of ['light', 'dark']) { await page.evaluate(t => document.documentElement.setAttribute('data-theme', t), theme); await page.waitForTimeout(250); await page.screenshot({ path: path.join(SHOTS, (phone ? 'phone-' : '') + name + '-' + theme + '.png') }); } await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light')); };

  if (!on) {
    await page.goto(origin + '/crm', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#crmHome .crm-home-tile', { timeout: 30000 });
    expect(at() === '/leads', label + ': /crm is the Leads page as before (' + at() + ')');
    await page.goto(origin + '/crm/leads', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#crmBoard', { timeout: 30000 });
    expect(/v=pipeline/.test(at()) && !state.asked.includes('hub') && !(await page.locator('.crm-hub').count()), label + ': /crm/leads is the list, and the hub is never asked for (' + at() + ')');
    expect(!errors.length, label + ': no page errors' + (errors.length ? ' (' + errors.join(' | ') + ')' : ''));
    await ctx.close(); return;
  }

  // The first read fails: it says so, and trying again works. It is answered only once the skeleton was seen: on a busy
  // machine a quarter of a second was over before the test looked.
  await page.goto(origin + '/crm', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.crm-hub-skel', { state: 'attached', timeout: 30000 });
  expect(!/loading/i.test(await page.locator('#crmPage').innerText()), label + ': waiting is a skeleton, never the word Loading');
  sawSkeleton();
  await page.locator('#crmHub .crm-empty button').click();
  await page.waitForSelector('#crmHubCanvas');
  expect(at() === '/crm', label + ': a failed read can be tried again, and the address is /crm (' + at() + ')');
  const menu = (await page.locator('#crmTop .crm-crumb').allInnerTexts()).map(t => t.replace(/\s+\d+$/, ''));   // without the number beside Today
  expect(menu.join() === 'Clients,Leads,Today,Ads,Report,Automations', label + ': the menu (' + menu.join() + ')');
  const firstItem = await page.locator('#crmTop .crm-crumb').first().boundingBox(); expect(firstItem.x >= 0, label + ': the start of the menu is on screen');
  const box = await page.locator('#crmHubDraw').boundingBox(), top = () => page.locator('#crmHubTop').innerText();
  const move = async (fx, y) => { await page.mouse.move(box.x + box.width * fx, box.y + y); await page.waitForTimeout(80); };
  const inWindow = await page.evaluate(() => ({ side: document.documentElement.scrollWidth - innerWidth, down: document.documentElement.scrollHeight - innerHeight }));
  expect(inWindow.side <= 0 && inWindow.down <= 0, label + ': the page fits the window (' + JSON.stringify(inWindow) + ')');
  await page.mouse.move(2, 2); await page.waitForTimeout(80);
  const now = D.clients.filter(c => c.current && !c.soon).length;
  expect((await top()).startsWith(now + '\nclients'), label + ': the count for today (' + (await top()).replace(/\n/g, ' ') + ')');
  await shoot('clients');
  await page.locator('[data-hub-range="0"]').click(); await page.waitForTimeout(550);
  await move(0.42, 40);
  if (!arg('data')) expect(/No record/.test(await top()), label + ': before the records start it says so, never $0');
  const dayUnder = async () => { const m = /clients (?:on|around) (.+)/.exec(await top()); return m ? Date.parse(m[1] + (/,/.test(m[1]) ? '' : ', ' + D.today.slice(0, 4)) + ' UTC') / 864e5 : null; };
  const shown = async () => { await move(0.95, 40); const b = await dayUnder(); await move(0.42, 40); return b - await dayUnder(); };

  if (!phone) {
    // Scroll, zoom, time.
    const wide = await shown(), rowAt = async () => { await page.mouse.move(box.x + box.width * 0.9, box.y + 300); await page.waitForTimeout(90); return page.locator('#crmHubTip').innerText().catch(() => ''); };
    await page.mouse.move(box.x + 40, box.y + 300); await page.mouse.wheel(0, 200); await page.waitForTimeout(90);
    expect(await shown() === wide, label + ': a plain scroll never changes the time on screen');
    await page.keyboard.down('Control'); await page.mouse.wheel(0, -120); await page.mouse.wheel(0, -120); await page.waitForTimeout(90); await page.keyboard.up('Control');
    const near = await shown(); expect(near < wide * 0.9, label + ': Ctrl and scroll zooms (' + wide + ' to ' + near + ' days)');
    const before = await dayUnder(); await page.keyboard.down('Shift'); await page.mouse.wheel(0, -150); await page.waitForTimeout(90); await page.keyboard.up('Shift');
    const after = await dayUnder(); expect(after < before && Math.abs(await shown() - near) <= 1, label + ': Shift and scroll goes back in time at the same zoom (' + (before - after) + ' days)');
    await page.locator('[data-hub-range="0"]').click(); await page.waitForTimeout(550);
    await page.mouse.wheel(0, -5000); await page.waitForTimeout(90); const first = await rowAt();
    await page.mouse.wheel(0, 220); const later = await rowAt(); expect(first !== later, label + ': a plain scroll moves the list');
    await page.mouse.wheel(0, -5000); await page.waitForTimeout(90);
    // A scroll under a still pointer: the words follow the client that is there now.
    await rowAt(); const said = await page.locator('#crmHubTip b').innerText(); await page.mouse.wheel(0, 220); await page.waitForTimeout(150);
    expect(await page.locator('#crmHubTip b').innerText() !== said, label + ': after a scroll the words beside the pointer are about the client under it');
    await page.mouse.wheel(0, -5000); await page.waitForTimeout(90);
  }
  // Every account manager can be reached on every width.
  for (const width of phone ? [390] : [1440, 844]) {
    await page.setViewportSize({ width, height: viewport.height }); await page.waitForTimeout(150);
    expect(await page.evaluate(() => { const k = document.getElementById('crmHubKey'), f = document.querySelector('.crm-hub-foot').getBoundingClientRect(); return k.getBoundingClientRect().right <= innerWidth && f.right <= innerWidth; }), label + ': the account managers stay on screen at ' + width + 'px');
  }
  await page.setViewportSize(viewport); await page.waitForTimeout(150);
  await page.locator('[data-hub-number="money"]').click(); await page.mouse.move(2, 2); await page.waitForTimeout(120); await shoot('money');
  await page.locator('[data-hub-number="videos"]').click(); await page.waitForTimeout(120); await shoot('videos');
  // Money: a month opens the list of who paid, and every current client has the day of their last payment.
  if (!arg('data')) {
    const written = async () => page.evaluate(async () => { const out = [], real = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (s, x, y) { const w = this.measureText(s).width; out.push({ s, x: this.textAlign === 'right' ? x - w : x, w, y }); return real.apply(this, arguments); }; window.dispatchEvent(new Event('resize')); await new Promise(r => setTimeout(r, 150)); CanvasRenderingContext2D.prototype.fillText = real; return out; });
    await page.locator('[data-hub-range="0"]').click(); await page.locator('[data-hub-number="money"]').click(); await page.mouse.move(2, 2); await page.waitForTimeout(550);
    const w = await written(), head = w.find(q => q.s === 'Last paid'), names = w.filter(q => /^Made-up Client/.test(q.s) || /^Made-up/.test(q.s) && q.x === 0), right = w.filter(q => head && q.x > head.x - 30 && q !== head);
    expect(head && head.x + head.w <= box.width && right.filter(q => q.s === 'No record').length > 0 && right.some(q => /^[A-Z][a-z]{2} \d+$/.test(q.s)) && names.length > 0, label + ': the last paid column has a day, or says there is no record');
    expect(!w.some(q => q !== head && head && Math.abs(q.y - head.y) < 4 && q.x + q.w > head.x), label + ': no date of the timeline runs into the column title');
    const dayX = async (want, reach) => { for (let x = box.width * 0.32; x < box.width - 40; x += reach) { await page.mouse.move(box.x + x, box.y + 60); await page.waitForTimeout(25); if (want.test(await top())) return x + reach; } return 0; };
    const x = await dayX(/paid in February(?! 2025)/, phone ? 2 : 6); expect(x > 0, label + ': February is on screen');
    await page.mouse.click(box.x + x, box.y + 20); await page.waitForSelector('#crmHubSide .crm-hub-paid');
    const list = await page.locator('#crmHubSide').innerText();
    expect(/^Close\s+\$7,500\n/.test(list) && /February 2026, 5 clients paid/.test(list) && (list.match(/\$1,500/g) || []).length === 5 && /Not matched to a client\s+\$750/.test(list), label + ': a click above a month, however short its bar, lists who paid and what could not be matched (' + list.replace(/\n/g, ' ') + ')');
    await page.mouse.move(2, 2); await shoot('month');
    await page.locator('[data-hub-manager]').first().click();
    const mine = await page.locator('#crmHubSide').innerText();
    expect(/^Close\s+\$4,500\n/.test(mine) && /3 clients with Manager One paid/.test(mine) && !/Not matched/.test(mine), label + ': with a manager picked the month is only their clients (' + mine.replace(/\n/g, ' ') + ')');
    await page.locator('#crmHubSide [data-hub-client]').first().click(); await page.waitForSelector('#crmHubTop h1');
    await page.keyboard.press('Escape'); await page.waitForSelector('#crmHubSide .crm-hub-paid'); expect(true, label + ': back from a client on the list, the list is still open');
    await page.locator('#crmHubSide [data-hub-close]').click(); expect(await page.locator('#crmHubSide').isHidden(), label + ': Close closes the list');
    // The top numbers are the picked manager's.
    await page.mouse.move(2, 2); await page.waitForTimeout(120); await shoot('manager');
    expect(/^10\nclients with Manager One/.test(await top()), label + ': the top numbers are the picked manager\u2019s (' + (await top()).replace(/\n/g, ' ') + ')');
    await move(0.6, 60); expect(/of Manager One\u2019s clients (on|around) /.test(await top()), label + ': and say whose they are on an earlier day');
    await page.locator('[data-hub-manager]').first().click(); await page.mouse.move(2, 2); await page.waitForTimeout(120);
    expect(/^20\nclients\n/.test(await top()), label + ': letting go of the manager brings everybody back');
    // Another number closes the list; so does Escape.
    const x2 = await dayX(/paid in February(?! 2025)/, phone ? 2 : 6); await page.mouse.click(box.x + x2, box.y + 60); await page.waitForSelector('#crmHubSide .crm-hub-paid');
    await page.keyboard.press('Escape'); expect(await page.locator('#crmHubSide').isHidden(), label + ': Escape closes the list');
    await page.locator('[data-hub-range="730"]').click(); await page.waitForTimeout(550);
  }
  await page.locator('[data-hub-number="clients"]').click();
  const m1 = page.locator('[data-hub-manager]').first(); await m1.click();
  expect(await m1.getAttribute('aria-pressed') === 'true', label + ': a manager can be picked out'); await m1.click();

  await page.locator('#crmHubCanvas').focus(); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await page.waitForSelector('#crmHubTop h1');
  expect(/^\/crm\/client\/./.test(at()), label + ': the arrows and Enter open a client'); await page.keyboard.press('Escape'); await page.waitForSelector('[data-hub-number]');
  await page.mouse.click(box.x + 30, box.y + 128 + 4 + 12, { button: 'right' }); await page.waitForTimeout(80); expect(at() === '/crm', label + ': a right click opens nothing');
  // One client, by a click on their name.
  await page.mouse.click(box.x + 30, box.y + 128 + 4 + 12); await page.waitForSelector('#crmHubTop h1');
  const who = await page.locator('#crmHubTop h1').innerText();
  expect(/^\/crm\/client\/./.test(at()) && D.clients.some(c => c.name === who), label + ': a click opens that client at their own address');
  if (arg('data')) { const paidMost = D.clients.filter(c => c.current && c.followers.length > 3).sort((a, b) => b.paid.length - a.paid.length)[0]; await page.goto(origin + '/crm/client/' + encodeURIComponent(paidMost.key), { waitUntil: 'domcontentloaded' }); await page.waitForSelector('#crmHubTop h1', { timeout: 30000 }); }
  await page.mouse.move(2, 2); await shoot('client');
  if (phone) { const b = await page.locator('#crmHubDraw').boundingBox(); await page.touchscreen.tap(b.x + b.width * 0.6, b.y + b.height * 0.17 + 14); await page.waitForTimeout(150); expect(await page.locator('#crmHubTip').isVisible(), label + ': a tap shows the details and keeps them'); await shoot('tap'); }
  await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('#crmHubTop h1', { timeout: 30000 });
  expect(/^\/crm\/client\/./.test(at()), label + ': a reload stays on the client');
  const topRow = () => page.evaluate(() => { const l = s => { const n = document.querySelector('#crmTop ' + s); return n && Math.round(n.getBoundingClientRect().left); }; return { clients: l('[data-crm-nav="clients"]'), back: l('.crm-up') }; });
  const onClient = await topRow(); expect(onClient.back !== null && onClient.back >= 0 && onClient.back < onClient.clients, label + ': Back stands whole before the menu (' + JSON.stringify(onClient) + ')');
  await page.locator('#crmTop .crm-up').click(); await page.waitForSelector('[data-hub-number]');
  expect(at() === '/crm', label + ': Back returns to every client');
  if (!phone) expect((await topRow()).clients === onClient.clients, label + ': the menu does not move when Back comes and goes (' + (await topRow()).clients + ')');

  // The lead paths.
  await page.locator('#crmTop [data-crm-nav="paths"]').click(); await page.waitForSelector('[data-hub-focus="won"]');
  expect(at() === '/crm/leads', label + ': the lead paths are at /crm/leads (' + at() + ')');
  await page.mouse.move(2, 2); await page.waitForTimeout(250); await shoot('paths');
  { const b = await page.locator('#crmHubDraw').boundingBox(); let open = false;
    for (let y = 60; y < b.height - 60 && !open; y += 14) { await page.mouse.click(b.x + b.width * 0.5, b.y + y); open = await page.locator('#crmHubSide ol').count() > 0; }
    expect(open, label + ': a click on a line opens that person'); await page.keyboard.press('Escape'); }
  await page.locator('[data-hub-focus="won"]').click(); await page.waitForSelector('#crmHubSide [data-hub-lead]'); await page.waitForTimeout(700);
  expect(await page.locator('#crmHubSide [data-hub-lead]').count() === D.leads.filter(l => l.step === 5).length, label + ': became clients lists exactly those people');
  await shoot('won');
  await page.locator('#crmHubSide [data-hub-lead]').first().click(); await page.waitForSelector('#crmHubSide ol');
  const story = await page.locator('#crmHubSide ol').innerText();
  expect(arg('data') || (/<b>Made-up<\/b> answer/.test(story) && /Watch the call/.test(story)), label + ': a person shows their story, and what they typed is shown as text');
  if (phone) {
    await page.waitForTimeout(700);
    const seen = await page.evaluate(() => {   // the picture's middle, from its top to where the story begins: one line runs through it, whole
      const c = document.getElementById('crmHubDraw').querySelector('canvas') || document.getElementById('crmHubDraw'), b = c.getBoundingClientRect(), k = c.width / b.width, h = Math.floor((document.getElementById('crmHubSide').getBoundingClientRect().top - b.top) * k);
      const px = c.getContext('2d').getImageData(Math.floor(c.width / 2), 0, 1, h).data; let first = -1, last = -1;
      for (let y = 0; y < h; y++) if (px[y * 4 + 3] > 200 && Math.max(px[y * 4], px[y * 4 + 1], px[y * 4 + 2]) - Math.min(px[y * 4], px[y * 4 + 1], px[y * 4 + 2]) > 60) { if (first < 0) first = y; last = y; }
      return { first, last, h };
    });
    expect(seen.first > 0 && seen.last < seen.h - 4, label + ': the chosen person\u2019s line stays in view above their story (' + JSON.stringify(seen) + ')');
  }
  await shoot('person');
  await page.locator('#crmHubSide [data-hub-person]').click(); await page.waitForSelector('#crmPanel:not([hidden])');
  expect(/^\/crm\/person\//.test(at()), label + ': their page opens at its own address');
  await page.goBack(); await page.waitForSelector('#crmHubSide ol');
  expect(at() === '/crm/leads', label + ': the browser Back returns to the paths with that person still open');
  await page.locator('[data-hub-focus="all"]').first().click();
  const looks = async () => page.evaluate(() => ({ now: document.querySelector('.crm-looks [aria-pressed="true"]').textContent, y: Math.round(document.querySelector('.crm-looks').getBoundingClientRect().top), under: document.querySelector('#crmHubTop') ? document.querySelector('#crmHubTop').getBoundingClientRect().top >= document.querySelector('.crm-looks').getBoundingClientRect().bottom : null, focus: document.activeElement.dataset.crmLook || '' }));
  const drawn = await looks(); expect(drawn.now === 'Visual' && drawn.under, label + ': the switch sits above the numbers and says Visual');
  await page.locator('[data-crm-look="pipeline"]').click(); await page.waitForSelector('#crmBoard .crm-lead');
  const listed = await looks(); expect(at() === '/crm/list' && listed.now === 'List' && listed.y === drawn.y && listed.focus === 'pipeline', label + ': List is the old list, and the switch has not moved ' + JSON.stringify(listed));
  await shoot('list');
  await page.locator('[data-crm-look="paths"]').click(); await page.waitForSelector('[data-hub-focus="won"]');
  expect(at() === '/crm/leads', label + ': and Visual returns to the paths');
  for (const [key, address, sel] of [['today', '/crm/today', '#crmToday'], ['ads', '/crm/ads', '#crmAds'], ['report', '/crm/report', '#crmReport'], ['sequences', '/crm/automations', '#crmSeqs']]) {
    await page.locator('#crmTop [data-crm-nav="' + key + '"]').click(); await page.waitForSelector(sel, { state: 'attached' });
    expect(at() === address && await page.locator('#crmSearch').count() === 1 && await page.locator('.crm-page.is-hub').count() === 0, label + ': ' + address + ' is the same page as before');
  }
  // Addresses people already have.
  for (const [old, now2, sel] of [['/leads', '/crm/leads', '[data-hub-focus="won"]'], ['/leads?v=today', '/crm/today', '#crmToday'], ['/leads?v=pipeline', '/crm/list', '#crmBoard'], ['/crm/automations', '/crm/automations', '#crmSeqs']]) {
    await page.goto(origin + old, { waitUntil: 'domcontentloaded' }); await page.waitForSelector(sel, { state: 'attached', timeout: 30000 });
    expect(at() === now2, label + ': ' + old + ' opens ' + now2 + ' (' + at() + ')');
  }
  await page.goto(origin + '/crm/client/nobody-like-this', { waitUntil: 'domcontentloaded' }); await page.waitForSelector('#crmHub .crm-empty', { timeout: 30000 });
  await page.locator('#crmHub [data-hub-back]').click(); await page.waitForSelector('[data-hub-number]');
  expect(at() === '/crm', label + ': an unknown client says so, with a way back');

  // What is written on one client's picture (a canvas, so the words are caught as they are drawn).
  if (!arg('data')) {
    const day = n => new Date(Date.UTC(2025, 0, 1) + n * 864e5).toISOString().slice(0, 10), was = state.answer, base = D.clients[0], bare = { current: true, end: null, handovers: [], videos: [], paid: [], followers: [], undated_videos: 0, signed: null, kickoff: null, shoot: null, start_known: true };
    D.clients.push(Object.assign({}, base, bare, { key: 'walk-old', name: 'Made-up Old', start: day(10), paid: [[day(310), 1000, '']] }), Object.assign({}, base, bare, { key: 'walk-new', name: 'Made-up New', start: day(505), signed: day(480), paid: [[day(505), 1000, '']] }),
      Object.assign({}, base, bare, { key: 'walk-left', name: 'Made-up Left', current: false, start: day(100), end: day(400), end_known: true, paid: [[day(520), 1234, '']] }),
      Object.assign({}, base, bare, { key: 'walk-gone', name: 'Made-up Gone', current: false, manager: '', start: day(100) }));
    const words = async key => {
      await page.goto(origin + '/crm/client/' + key, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('#crmHubTop h1', { timeout: 30000 });
      return page.evaluate(async () => { const out = [], real = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (s, x, y) { const w = this.measureText(s).width; out.push({ s, x: this.textAlign === 'right' ? x - w : x, w, y }); return real.apply(this, arguments); }; window.dispatchEvent(new Event('resize')); await new Promise(r => setTimeout(r, 120)); CanvasRenderingContext2D.prototype.fillText = real; return { out, width: document.getElementById('crmHubCanvas').getBoundingClientRect().width }; });
    };
    await words('walk-gone');
    expect(/^Made-up Gone\s+From /.test(await page.locator('#crmHubTop').innerText()), label + ': the line under a name starts with a capital (' + (await page.locator('#crmHubTop').innerText()).replace(/\n/g, ' ') + ')');
    /* Search is on the drawn pages too, and what waits on Today has its number in the menu on every page. */
    await page.goto(origin + '/crm/client/made-up-1', { waitUntil: 'domcontentloaded' }); await page.waitForSelector('#crmHubTop h1', { timeout: 30000 });
    await page.waitForSelector('#crmTop .crm-crumb-n');
    expect(await page.locator('#crmTop .crm-crumb-n').innerText() === '1', label + ': the number beside Today counts who needs something');
    await page.fill('#crmSearch', 'Made-up Lead 7'); await page.waitForSelector('#crmResults .crm-result');
    expect(await page.evaluate(() => { const b = document.querySelector('#crmResults .crm-result').getBoundingClientRect(); return !!document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2).closest('#crmResults'); }), label + ': the people found lie over the picture');
    await shoot('search');
    await page.keyboard.press('Escape');
    expect(await page.locator('#crmResults').isHidden() && at() === '/crm/client/made-up-1', label + ': Escape closes the search and stays on the page');
    await page.fill('#crmSearch', 'Made-up Lead 7'); await page.waitForSelector('#crmResults .crm-result'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => /Made-up Lead 7/.test((document.getElementById('crmPanel') || {}).innerText || ''));
    expect(/^\/crm\/person\/./.test(at()), label + ': Enter opens the person');
    /* A client's page leads on to who they were as a lead and to their calendar, and shows neither when there is none. */
    await page.goto(origin + '/crm/client/made-up-1', { waitUntil: 'domcontentloaded' }); await page.waitForSelector('#crmHubTop .crm-hub-links', { timeout: 30000 });
    expect(await page.locator('#crmHubTop a').getAttribute('href') === '/#calendar/made-up-slug-1', label + ': a client\u2019s page opens their calendar');
    const looks = await page.locator('#crmHubTop .crm-hub-links > *').evaluateAll(l => l.map(n => { const c = getComputedStyle(n), b = n.getBoundingClientRect(); return [c.color, c.fontSize, c.fontWeight, Math.round(b.top + b.height / 2)].join(); }));
    expect(looks.length === 2 && looks[0] === looks[1], label + ': the two links look the same and stand on one line (' + looks.join(' / ') + ')');
    await page.locator('#crmHubTop [data-hub-person]').click(); await page.waitForFunction(() => /Made-up Lead 5/.test((document.getElementById('crmPanel') || {}).innerText || ''));
    expect(/^\/crm\/person\/./.test(at()), label + ': and who they were as a lead');
    await page.goto(origin + '/crm/client/made-up-9', { waitUntil: 'domcontentloaded' }); await page.waitForSelector('#crmHubTop h1', { timeout: 30000 });
    expect(!(await page.locator('#crmHubTop .crm-hub-links').count()), label + ': a client with neither has no empty links');
    const old = await words('walk-old'), fresh = await words('walk-new'), left = await words('walk-left'), has = (w, s) => w.out.some(q => q.s === s && q.x >= 0 && q.x + q.w <= w.width + 1);
    expect(has(old, 'Since Oct 2025') && !has(fresh, 'Since Oct 2025'), label + ': a total that misses the time before payments were recorded says since when');
    expect(has(old, 'Not on record') && has(fresh, 'None yet'), label + ': a new client without videos has none yet, an old one has none on record');
    expect(has(fresh, 'Signed'), label + ': the signing is on screen when it came before the start');
    expect(has(left, '$1,234') && left.out.some(q => q.s === '$1,234' && q.x > left.out.find(z => z.s === 'Left').x), label + ': a payment after they left is on screen, after the leaving day');
    const dates = w => { const y = Math.max(...w.out.map(q => q.y)); return w.out.filter(q => q.y === y).sort((a, b) => a.x - b.x); }, apart = w => { const l = dates(w); return l.length > 1 && l.every((q, i) => !i || q.x >= l[i - 1].x + l[i - 1].w); };
    expect([old, fresh, left].every(apart), label + ': no two dates run into each other (' + dates(fresh).map(q => q.s).join(' ') + ')');
    expect(dates(old).some(q => q.s === '2026'), label + ': the year is always among the dates');
    D.clients.splice(-3); state.answer = was;
  }

  // Straight to a person, as from a link in a new tab: Back goes to every client, at their own address.
  await page.evaluate(() => history.replaceState(null, '', location.pathname));
  await page.goto(origin + '/crm/person/' + D.leads[0].id, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('#crmTop .crm-up', { timeout: 30000 });
  await page.locator('#crmTop .crm-up').click(); await page.waitForSelector('[data-hub-number]');
  expect(at() === '/crm', label + ': Back from a person opened directly is /crm (' + at() + ')');
  // Signing out: nothing is left on screen.
  await page.evaluate(() => window._crmPurgeSensitiveState());
  expect(!(await page.locator('.crm-hub').count()) && await page.evaluate(() => localStorage.getItem('sv-crm-hub')) === null, label + ': a sign-out drops the picture and the note about the switch');
  // New payments: the server says it is reading them, and the page asks once more (the wait is shortened here).
  const today = D.today.slice(0, 7);
  state.next = Object.assign({}, D, { payments_to: D.today, payments_behind: [['Stripe', new Date(Date.parse(D.today) - 40 * 864e5).toISOString().slice(0, 10)]], paid_by_month: Object.assign({}, D.paid_by_month, { [today]: 91234 }) }); state.reads = 0;
  await page.addInitScript(() => { const later = window.setTimeout; window.setTimeout = (f, ms, ...a) => later(f, ms === 20000 ? 700 : ms, ...a); });
  await page.goto(origin + '/crm', { waitUntil: 'domcontentloaded' }); await page.waitForSelector('#crmHubCanvas');
  await page.waitForFunction(() => /91,234/.test(document.getElementById('crmHubTop').innerText), null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(1200);
  expect(/91,234/.test(await top()) && state.reads === 2, label + ': a payment read in the background shows up by itself, with one extra read (' + state.reads + ', ' + (await top()).replace(/\n/g, ' ') + ')');

  expect(/, without Stripe\n/.test(await top()), label + ': a total without Stripe says so'); await shoot('behind');
  expect(await page.evaluate(() => { const t = document.getElementById('crmHubTop'), b = Array.from(t.children, x => x.getBoundingClientRect()); return b.every((r, i) => (!i || r.left >= b[i - 1].right - 1) && Array.from(t.children)[i].scrollWidth <= Math.ceil(r.width)) && b.every(r => r.bottom <= t.getBoundingClientRect().bottom + 1); }), label + ': and the three numbers stay apart');
  expect(!errors.length, label + ': no page errors' + (errors.length ? ' (' + errors.join(' | ') + ')' : ''));
  await ctx.close();
}

(async () => {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const server = await serve(), origin = 'http://127.0.0.1:' + server.address().port, browser = await chromium.launch();
  const desk = { width: 1440, height: 860 }, phone = { width: 390, height: 844 };
  try { await Promise.all([run(browser, origin, desk, true), run(browser, origin, phone, true), run(browser, origin, desk, false)]); }
  finally { await browser.close(); server.close(); }
  console.log(failures.length ? `\ncrm-hub-browser: ${failures.length} of ${checks} failed` : `\ncrm-hub-browser: ${checks} checks passed`);
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
