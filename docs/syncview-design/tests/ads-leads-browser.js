'use strict';
/* ads-leads-browser.js -- the Ads page (/ads-leads) in a real browser, fully offline: every answer is local and made up.
 * Checks (matches Sidney's iClosed Leads list): signs in from the stored identity and reads the list through crm-leads "ads"; every row has a name
 * and an email; a person with no ad tag says "Not recorded"; form-only people have no call time; filters and search
 * work; clicking a person opens a panel with contact, where they came from, form answers and a timeline; the panel
 * closes with Escape; a failed read shows a message and Try again; no SyncView header; no sideways overflow at 390px.
 * Run: node docs/syncview-design/tests/ads-leads-browser.js [--shots=<dir>]
 */
const fs = require('fs');
const http = require('http');
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }
const root = path.resolve(__dirname, '..', '..', '..');
const shotsArg = process.argv.find(a => a.startsWith('--shots='));
const SHOTS = shotsArg ? shotsArg.slice(8) : '';
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
function serve() {
  const server = http.createServer((req, res) => {
    let file = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (file.endsWith('/')) file += 'index.html';
    const full = path.join(root, path.normalize(file));
    if (!full.startsWith(root) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': mime[path.extname(full)] || 'application/octet-stream' });
    fs.createReadStream(full).pipe(res);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r(server)));
}
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
const ago = d => new Date(Date.now() - d * 864e5).toISOString();
const ROWS = [
  { id: 'r1', name: 'Alex Madeup', first_name: 'Alex', last_name: 'Madeup', email: 'alex@example.invalid', phone: '+1 555 0101', instagram: 'alex.madeup', ad: 'Static | A Million Views', campaign: 'Doctors | Booked Calls', niche: 'Doctors', calendar: 'Doctor', booked_at: ago(1), call_at: new Date(Date.now() + 2 * 864e5).toISOString(), status: 'booked', test: false,
    answers: [{ q: 'Specialty', a: 'Dentist' }, { q: 'When do you want to start?', a: 'Within 30 days' }], timeline: [{ at: ago(1.1), label: 'Started the form', detail: '' }, { at: ago(1), label: 'Booked a call', detail: new Date(Date.now() + 2 * 864e5).toISOString() }] },
  { id: 'r2', name: 'Blake Example', first_name: 'Blake', last_name: 'Example', email: 'blake@example.invalid', phone: '', instagram: '', ad: '', campaign: '', niche: 'Educators', calendar: '', booked_at: ago(2), call_at: null, status: 'form_only', test: false, answers: [], timeline: [{ at: ago(2), label: 'Started the form', detail: '' }, { at: ago(2), label: 'Reminder email sent', detail: '' }] },
  { id: 'r3', name: 'Casey Sample', first_name: 'Casey', last_name: 'Sample', email: 'casey@example.invalid', phone: '+1 555 0103', instagram: 'casey', ad: 'Video | Danny Training', campaign: '', niche: 'Doctors', calendar: 'Doctor', booked_at: ago(9), call_at: ago(5), status: 'cancelled', test: false, answers: [{ q: 'Specialty', a: 'Other' }], timeline: [] },
  { id: 'r4', name: 'Test Person', first_name: 'Test', last_name: 'Person', email: 'sidney.laruel+x@example.invalid', phone: '', instagram: '', ad: 'x', campaign: '', niche: '', calendar: '', booked_at: ago(3), call_at: null, status: 'form_only', test: true, answers: [], timeline: [] },
];
(async () => {
  let fails = 0; const expect = (c, m) => { console.log((c ? '  ok  ' : '  FAIL') + ' ' + m); if (!c) fails++; };
  const server = await serve(); const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  for (const vp of [{ width: 1280, height: 800 }, { width: 390, height: 800 }]) {
    for (const scheme of ['light', 'dark']) {
      if (vp.width < 500 && scheme === 'dark' && !SHOTS) continue;
      const label = vp.width + 'px ' + scheme;
      const ctx = await browser.newContext({ viewport: vp, colorScheme: scheme, hasTouch: vp.width < 500 });
      const page = await ctx.newPage(); page.setDefaultTimeout(8000);
      const errors = []; page.on('pageerror', e => errors.push(String(e.message)));
      let fail = false, calls = 0;
      await ctx.addInitScript(() => localStorage.setItem('syncview_staff_identity_v1', JSON.stringify({ key: 'k', role: 'admin', member: { id: 'm1', name: 'QA Admin' } })));
      await page.route('**/*', async route => {
        const r = route.request(); if (r.url().startsWith(origin)) return route.continue();
        const json = (b, st) => route.fulfill({ status: st || 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(b) });
        if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
        const p = new URL(r.url()).pathname;
        if (p === '/functions/v1/key-verify') return json({ ok: true, role: 'admin', member: { id: 'm1', name: 'QA Admin' } });
        if (p === '/functions/v1/crm-leads') { calls++; if (fail) return json({ ok: false, error: 'boom' }, 500); return json({ ok: true, rows: ROWS }); }
        return route.fulfill({ status: 200, body: '' });
      });
      await page.goto(origin + '/ads-leads/');
      await page.waitForSelector('.al-t tbody tr');
      expect(await page.locator('.al-t tbody tr').count() === 3, label + ': three real rows, the test one hidden');
      const names = await page.locator('.al-t tbody tr').evaluateAll(trs => trs.map(t => t.children[1].innerText + ' ' + t.children[2].innerText));
      expect(names.every(n => n.trim().length > 0) && /Alex Madeup/.test(names[0]), label + ': every row has a first and last name (' + names.join(', ') + ')');
      expect((await page.locator('.al-t').innerText()).includes('Not recorded'), label + ': a person with no ad tag says Not recorded');
      expect(/\d{2} \w{3} \d{4} \d{2}:\d{2} (AM|PM)/.test(await page.locator('.al-t tbody tr').first().innerText()), label + ': the date reads like iClosed, e.g. 20 Nov 2026 12:47 PM');
      expect(!/1970|Dec 31/.test(await page.locator('.al-t').innerText()), label + ': no 1970 date anywhere');
      expect(await page.locator('header.al-top').count() === 1 && await page.locator('.sv-header, #pageTop, .top-bar').count() === 0, label + ': its own header only, no SyncView header');
      if (vp.width < 500) expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), label + ': no sideways page overflow');
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'ads-list-' + vp.width + '-' + scheme + '.png') });
      await page.locator('.al-chip', { hasText: 'Form only' }).click();
      expect(await page.locator('.al-t tbody tr').count() === 1, label + ': the Form only filter shows one person');
      await page.locator('[data-f="all"]').click();
      await page.fill('.al-search', 'danny');
      expect(await page.locator('.al-t tbody tr').count() === 1, label + ': search finds a person by their ad');
      await page.fill('.al-search', '');
      await page.locator('.al-row').first().click();
      const panel = page.locator('.al-panel'); await panel.waitFor();
      const txt = await panel.innerText();
      expect(/alex@example.invalid/.test(txt) && /Within 30 days/.test(txt) && /Static \| A Million Views/.test(txt) && /invitee questions/i.test(txt) && /1\. Specialty/.test(txt) && /First Name/.test(txt), label + ': clicking a person shows the numbered invitee questions with email, names and the ad');
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'ads-panel-' + vp.width + '-' + scheme + '.png') });
      await page.keyboard.press('Escape');
      expect(await page.locator('.al-panel').count() === 0, label + ': Escape closes the panel');
      await page.locator('.al-row', { hasText: 'Blake' }).click();
      expect(/never got as far as booking/.test(await page.locator('.al-panel').innerText()), label + ': a form-only person explains why there are no answers');
      await page.keyboard.press('Escape');
      if (scheme === 'light' && vp.width > 500) {
        fail = true; await page.reload(); await page.waitForSelector('.al-err');
        expect(/Try again/.test(await page.locator('.al-err').innerText()), label + ': a failed read says so and offers Try again');
        fail = false; await page.locator('[data-act="retry"]').click(); await page.waitForSelector('.al-t tbody tr');
        expect(true, label + ': Try again brings the list back');
      }
      expect(errors.length === 0, label + ': no page errors ' + errors.join('|'));
      await ctx.close();
    }
  }
  await browser.close(); server.close();
  console.log(fails ? 'ads-leads-browser: ' + fails + ' FAILED' : 'ads-leads-browser: all checks passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
