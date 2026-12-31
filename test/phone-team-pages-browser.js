'use strict';
/*
 * THE TEAM'S OTHER PHONE PAGES (Today, one post, Workload, Submit, Leads), with the new phone interface on. Each check here
 * is a fault that was found by using the page on a phone, not a walk of the whole page: test/phone-new-browser.js does that.
 * Real browser, fully offline: a fictional admin, every request that leaves the page is answered here, nothing is sent.
 * PHONE_NEW_ENGINE=webkit runs it in WebKit. Run: node test/phone-team-pages-browser.js
 */
const playwright = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffIdentity, STAFF_GATE_MEMBER } = require('../qa/staff-gate-seed.js');

const failures = [];
let checks = 0;
function ok(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
const LEAD = { id: '00000000-0000-4000-8000-000000000001', display_name: 'Made-up Studio', instagram_handle: 'madeup.studio', lead_type: 'dream100', niche: 'Fitness', stage: 'to_contact', owner: 'Made Up Owner', next_step: 'First DM', next_step_due: '2026-10-20', source_id: 's1', tags: [], state_version: 1, updated_at: '2026-10-20T10:00:00Z' };

async function open(browser, origin, address, { dark = false, width = 390 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 664 }, isMobile: true, hasTouch: true, colorScheme: dark ? 'dark' : 'light', serviceWorkers: 'block' });
  const page = await ctx.newPage(), errors = [];
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(String(e.message || e).slice(0, 200)));
  await seedStaffIdentity(page, STAFF_GATE_MEMBER);
  await page.addInitScript(theme => { try { localStorage.setItem('sv-phone-ui', 'new'); localStorage.setItem('syncview_theme', theme); } catch (e) {} }, dark ? 'dark' : 'light');
  await page.route('**/*', async route => {
    const r = route.request(), u = new URL(r.url());
    if (r.url().startsWith(origin)) return route.continue();
    const json = body => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const p = u.pathname;
    if (p === '/functions/v1/key-verify') return json({ ok: true, role: 'admin', member: STAFF_GATE_MEMBER });
    if (p === '/functions/v1/crm-leads') {
      const b = JSON.parse(r.postData() || '{}');
      if (b.action === 'list') return json({ ok: true, people: [LEAD], sources: [{ id: 's1', name: 'Made-up batch', kind: 'csv_import' }], truncated: false });
      if (b.action === 'get') return json({ ok: true, person: Object.assign({ email: 'made-up@example.invalid', phone: '555 010 0000', lost_reason: null }, LEAD), source: { id: 's1', name: 'Made-up batch' }, events: [] });
      return json({ ok: true, due_people: [], calls_passed: [], sends_today: [], sequences: [], n8n: [], rows: [], sources: [], groups: [] });
    }
    if (p === '/rest/v1/clients') return json([{ slug: 'maplelanecoffee', display_name: 'Maple Lane Coffee', kind: 'client', active: true }]);
    if (/\/rest\/v1\//.test(p)) return json([]);
    if (/\/functions\/v1\/|\/webhook\//.test(p)) return json({ ok: true });
    if (/docs\.google\.com/.test(u.host)) return route.fulfill({ status: 200, headers: CORS, contentType: 'text/csv', body: '' });
    return route.abort();
  });
  await page.goto(origin + address, { waitUntil: 'domcontentloaded' });
  return { page, ctx, errors };
}

/* The box somebody is typing in can be told from the page around it: a fill or a border of its own. */
const seenBox = page => page.evaluate(() => {
  const el = document.activeElement, rgba = v => (v.match(/[\d.]+/g) || []).map(Number);
  let back = el.parentElement;
  while (back && rgba(getComputedStyle(back).backgroundColor)[3] === 0) back = back.parentElement;
  const s = getComputedStyle(el), own = rgba(s.backgroundColor), page = rgba(getComputedStyle(back || document.body).backgroundColor);
  const fill = own[3] !== 0 && [0, 1, 2].some(i => Math.abs(own[i] - page[i]) > 8);
  const line = parseFloat(s.borderTopWidth) >= 1 && rgba(s.borderTopColor)[3] !== 0 || s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 1;
  return { id: el.id, seen: fill || line, own: s.backgroundColor, page: getComputedStyle(back || document.body).backgroundColor };
});

async function lead(browser, origin, opt) {
  const t = await open(browser, origin, '/leads?v=pipeline', opt);
  await t.page.locator('#crmPage .crm-lead-name', { hasText: LEAD.display_name }).first().tap();
  await t.page.locator('#crmPanel .crm-edit').waitFor();
  return t;
}

// The panel of a lead: a field turned as white as the page the moment it was tapped, and the note box had no edge at all.
async function leadBoxes(browser, origin) {
  for (const dark of [false, true]) {
    for (const [open_, box, words] of [['button:has-text("Add a note")', '#crmPNote', 'the box for a note'], ['.crm-edit', '#crmPStep', 'the box for the next step']]) {
      const t = await lead(browser, origin, { dark }), theme = dark ? 'dark' : 'light';
      await t.page.locator('#crmPanel ' + open_).tap();
      await t.page.locator(box).tap(); await sleep(400);
      const m = await seenBox(t.page);
      ok('#' + m.id === box && m.seen, `Leads, ${theme}: ${words} is seen while it is typed in (${JSON.stringify(m)})`);
      ok(!t.errors.length, `Leads, ${theme}: no page errors (${t.errors})`);
      await t.ctx.close();
    }
  }
}

// Submit: "No filming plan found for this client" stood there while the name was still being typed.
async function submitHalfName(browser, origin) {
  const t = await open(browser, origin, '/submit'), plan = () => t.page.evaluate(() => document.getElementById('linearFilmingPlansDisplay').textContent.replace(/\s+/g, ' ').trim());
  await t.page.locator('#linearClientSearch').tap(); await t.page.locator('#linearClientSearch').pressSequentially('Ma');
  await t.page.locator('.linear-search-suggestion', { hasText: 'Maple Lane Coffee' }).waitFor(); await sleep(1200);
  const half = await plan();
  ok(half === 'Found from the client you pick', `Submit: nothing is said of a filming plan before a client is picked (${half})`);
  await t.page.locator('.linear-search-suggestion', { hasText: 'Maple Lane Coffee' }).tap(); await sleep(1500);
  const picked = await plan();
  ok(/No filming plan found|Could not load|https?:/.test(picked), `Submit: once one is picked, the plan is looked up (${picked})`);
  ok(!t.errors.length, `Submit: no page errors (${t.errors})`);
  await t.ctx.close();
}

// Publish a post, narrow phone: "Upcoming 0" ran out of its own tab, past the mark that shows which list is open.
async function postTabs(browser, origin) {
  const t = await open(browser, origin, '/post', { width: 320 });
  const tabs = t.page.locator('#content .tk-q-tabs:not(.tk-platform-switch) .tk-q-tab:visible'); await tabs.first().waitFor(); await sleep(800);
  const look = () => tabs.evaluateAll(all => all.map(e => ({ words: e.textContent.trim().replace(/\s+/g, ' '), room: e.clientWidth, needs: e.scrollWidth })));
  let m = await look();
  ok(m.length === 3 && m.every(x => x.needs <= x.room), `Publish a post, 320 wide: each list's name and number fit its tab (${JSON.stringify(m)})`);
  await tabs.locator('b').evaluateAll(all => all.forEach(b => { b.textContent = '24'; }));
  m = await look();
  ok(m.every(x => x.needs <= x.room), `Publish a post, 320 wide: also with two figures (${JSON.stringify(m)})`);
  ok(!t.errors.length, `Publish a post: no page errors (${t.errors})`);
  await t.ctx.close();
}

(async () => {
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await playwright[process.env.PHONE_NEW_ENGINE || 'chromium'].launch();
  try { for (const part of (process.env.ONLY ? [{ leadBoxes, submitHalfName, postTabs }[process.env.ONLY]] : [leadBoxes, submitHalfName, postTabs])) await part(browser, origin); } finally { await browser.close(); server.close(); }
  console.log(failures.length ? `\n${failures.length} of ${checks} failed` : `\nall ${checks} checks passed`);
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
