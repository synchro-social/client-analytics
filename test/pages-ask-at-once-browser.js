'use strict';
/* pages-ask-at-once-browser.js -- Leads (/crm and /leads) opens without waiting for Analytics' numbers or a Google
 * Sheet, which it never reads (docs/ops/repairs/2026-12-26-speed-round.md). Fully offline, made-up answers.
 *
 * The two reads the page used to wait for are never answered here: the page has to ask for its own data and draw it
 * all the same, at each of its addresses, on a first open and after a refresh.
 *
 * Time Off asked its switch when the page started, then again, and only then for its data: now the data is asked with
 * the second look, and a switch that says off by then still sends the person away with nothing drawn. Post asked for its
 * queue only after its switch, read after the staff check: now the switch is read while that check is still out.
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

    /* Time Off and Post. `log` holds what the page asked, in order; `hold` keeps an answer back until released. */
    const open = async (path, answer) => {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
      const page = await ctx.newPage(), log = [], errors = [];
      page.on('pageerror', e => errors.push(String(e.message || e).slice(0, 200)));
      await seedStaffIdentity(page, STAFF_GATE_MEMBER);
      await page.route('**/*', async route => {
        const r = route.request(), u = new URL(r.url()), p = u.pathname;
        if (u.origin === origin) return route.continue();
        if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
        if (!/^\/(rest|functions)\/v1\//.test(p)) return route.abort();
        const flag = p === '/rest/v1/syncview_runtime_flags' ? (u.searchParams.get('key') || '').replace('eq.', '') : '';
        const name = flag || p.split('/').pop(); log.push(name);
        let body = await answer(name, log.filter(n => n === name).length);
        if (body === undefined) body = name === 'key-verify' ? { ok: true, role: 'admin', member: STAFF_GATE_MEMBER } : /\/rest\/v1\//.test(p) ? [] : { ok: true };
        return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {});
      });
      await page.goto(origin + '/index.html' + path, { waitUntil: 'domcontentloaded' });
      return { ctx, page, log, errors };
    };
    const seen = async (log, name, n = 1) => { for (let i = 0; i < 160 && log.filter(x => x === name).length < n; i++) await new Promise(r => setTimeout(r, 50)); return log.filter(x => x === name).length >= n; };
    const overview = { ok: true, balance: { pto_enabled: true, eligible: true, wellness: { granted: 7, used: 0, available: 7 } }, my_requests: [], members: [], as_of_date: '2026-06-01' };
    {
      let say; const late = new Promise(r => { say = r; });
      const t = await open('#time-off', (name, n) => name === 'pto_v1' ? (n === 1 ? [{ value: { mode: 'on' } }] : late) : name === 'pto' ? overview : undefined);
      ok(await seen(t.log, 'pto'), 'Time Off asks for its data while its switch is being looked at a second time');
      ok(await t.page.waitForSelector('#ptoRoot .pto-balance-number', { timeout: 8000 }).then(() => true, () => false), 'Time Off is drawn');
      say([{ value: { mode: 'off' } }]);
      ok(await t.page.waitForFunction(() => !document.getElementById('ptoRoot'), null, { timeout: 8000 }).then(() => true, () => false), 'a switch that says off then still sends the person away');
      ok(!t.errors.length, 'Time Off: no page errors ' + t.errors.join(' | '));
      await t.ctx.close();
    }
    {
      let pass; const check = new Promise(r => { pass = r; });
      const t = await open('#tiktok-upload', name => name === 'key-verify' ? check : name === 'tiktok_upload_source' ? [{ value: { source: 'supabase' } }] : name === 'tiktok-upload' ? { ok: true, rows: [] } : undefined);
      ok(await seen(t.log, 'tiktok_upload_source'), 'Post reads its switch while the staff check is still out');
      ok(!t.log.includes('tiktok-upload'), 'and asks for nothing of the queue before that check has answered');
      pass({ ok: true, role: 'admin', member: STAFF_GATE_MEMBER });
      ok(await seen(t.log, 'tiktok-upload'), 'the queue is asked for after the check');
      ok(t.log.filter(n => n === 'tiktok_upload_source').length === 1, 'and the switch was read once');
      ok(!t.errors.length, 'Post: no page errors ' + t.errors.join(' | '));
      await t.ctx.close();
    }
  } finally { await browser.close(); server.close(); }
  if (failed) { console.error(failed + ' failed'); process.exit(1); }
  console.log('pages-ask-at-once-browser: all good');
})().catch(e => { console.error(e); process.exit(1); });
