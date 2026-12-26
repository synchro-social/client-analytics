'use strict';
/* leads-opens-at-once-browser.js -- Leads (/crm and /leads) opens without waiting for Analytics' numbers or a Google
 * Sheet, which it never reads (docs/ops/repairs/2026-12-26-speed-round.md). Fully offline, made-up answers.
 *
 * The two reads the page used to wait for are never answered here: the page has to ask for its own data and draw it
 * all the same, at each of its addresses, on a first open and after a refresh.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffIdentity, STAFF_GATE_MEMBER } = require('../qa/staff-gate-seed.js');
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
let failed = 0;
const ok = (v, m) => { console.log((v ? '  ok  ' : 'FAIL  ') + m); if (!v) failed++; };

(async () => {
  const server = await serveStatic();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  try {
    for (const hash of ['#leads', '?v=pipeline#leads', '?v=today#leads']) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
      const page = await ctx.newPage();
      const errors = []; let held = 0;
      page.on('pageerror', e => errors.push(String(e.message || e).slice(0, 200)));
      await seedStaffIdentity(page, STAFF_GATE_MEMBER);
      await page.route('**/*', route => {
        const r = route.request(), u = new URL(r.url()), p = u.pathname;
        if (u.origin === origin) return route.continue();
        const json = b => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(b) });
        if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
        if (p === '/functions/v1/analytics-read' || /docs\.google\.com$/.test(u.hostname)) { held++; return; }   // never answered
        if (p === '/functions/v1/key-verify') return json({ ok: true, role: 'admin', member: STAFF_GATE_MEMBER });
        if (p === '/functions/v1/crm-leads') {
          const a = JSON.parse(r.postData() || '{}').action;
          if (a === 'list') return json({ ok: true, people: [{ id: '00000000-0000-4000-8000-000000000001', display_name: 'Made-up Person', instagram_handle: '', lead_type: 'ad_lead', niche: '', stage: 'to_contact', owner: '', next_step: 'Made-up step', next_step_due: '2026-01-01', source_id: null, tags: [], state_version: 1, updated_at: '2026-01-01T10:00:00Z', created_at: '2026-01-01T10:00:00Z' }], sources: [], truncated: false });
          if (a === 'today') return json({ ok: true, due_people: [], calls_passed: [], calls_coming: [], calls_cancelled: [], sends_today: [] });
          return json({ ok: true, sequences: [], n8n: [], rows: [], sources: [], current: [], past: [], unlinked_won: [] });
        }
        if (/\/rest\/v1\//.test(p)) return json([]);
        if (/\/functions\/v1\/|\/webhook\//.test(p)) return json({ ok: true });
        return route.abort();
      });
      for (const how of ['first open', 'refresh']) {
        if (how === 'refresh') await page.reload({ waitUntil: 'domcontentloaded' });
        else await page.goto(origin + '/index.html' + hash, { waitUntil: 'domcontentloaded' });
        const drawn = await page.waitForFunction(() => {
          const el = document.getElementById('crmPage');
          return el && el.firstElementChild && (/Made-up Person/.test(el.innerText) || el.querySelector('.crm-home-tile, #crmToday'));
        }, null, { timeout: 8000 }).then(() => true, () => false);
        ok(drawn, `${hash}, ${how}: the page is drawn while Analytics and the Sheet are still out`);
      }
      ok(!errors.length, `${hash}: no page errors${errors.length ? ' (' + errors.join(' | ') + ')' : ''}`);
      ok(held > 0, `${hash}: the reads for the rest of the site are still started behind it`);
      await ctx.close();
    }
  } finally { await browser.close(); server.close(); }
  if (failed) { console.error(failed + ' failed'); process.exit(1); }
  console.log('leads-opens-at-once-browser: all good');
})().catch(e => { console.error(e); process.exit(1); });
