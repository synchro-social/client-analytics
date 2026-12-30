'use strict';
require('../../../test/helpers/closed-browser');
/* analytics-mirror-read-browser.js -- Analytics comes from the database only
 * (docs/ops/repairs/2026-12-30-off-the-main-sheet.md), fully offline.
 *
 * Drives the real index.html and proves, for a CLIENT LINK:
 *   1. one analytics-read call, with this link's token and slug, feeds the page;
 *   2. a read that fails once is tried again and works;
 *   3. a read that keeps failing says so, with a way to try again, and never
 *      shows a "no numbers yet" page as if that were the answer;
 *   4. no rows is a real answer.
 * And for STAFF:
 *   5. one "overview" and one "extras" answer, each with the staff key;
 *   6. numbers copied long ago still show;
 *   7. a failed read on a browser with no saved copy shows the error card;
 *   8. the review queue's manager map comes from smm-weekly-reports.
 * In every case nothing asks docs.google.com, nor the retired n8n addresses.
 * No request leaves the machine.
 */
const fs = require('fs');
const http = require('http');
const path = require('path');
const { seedStaffGate } = require('../../../qa/staff-gate-seed.js');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }

const root = path.resolve(__dirname, '..', '..', '..');
function serve() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const file = path.normalize(decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)).replace(/^([.][\\/])+/, '');
    const full = path.join(root, file);
    if (!full.startsWith(root) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': full.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
    fs.createReadStream(full).pipe(res);
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const CLIENT = 'Mirror Fixture Client';
const SLUG = 'mirrorfixtureclient';
const TOKEN = 'synthetic-mirror-token';
const DAY = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
const DB_FOLLOWERS = '777001';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' };
const RETIRED = /docs\.google\.com|generate-tab-summary|generate-content-summary|add-hook-to-library|log-linear-submission|caption-prompts-get/;

function dbAnswer(kind) {
  const full = {
    metrics: [{ date: DAY, client_name: CLIENT, ig_followers: DB_FOLLOWERS, ig_avg_views: '200', analytics_receipt: null }],
    top_videos: [{ scraped_date: DAY, client_name: CLIENT, platform: 'instagram', period: 'week', rank: '1', caption: 'Database video', video_url: 'https://example.invalid/d', views: '20' }],
    market_research_briefs: [], content_summaries: [],
    client_profile: { slug: SLUG, display_name: CLIENT, instagram_handle: 'fixture', tiktok_handle: null, youtube_channel_id: null, content_description: 'Database description' },
  };
  const receipt = { complete: true, created_at: '2026-09-25T00:00:00Z' };
  if (kind === 'empty') return { ok: true, slug: SLUG, principal: 'client',
    receipts: { metrics: receipt, top_videos: receipt, market_research_briefs: receipt, content_summaries: receipt, client_profiles: receipt },
    data: Object.assign({}, full, { metrics: [], top_videos: [] }) };
  return { ok: true, slug: SLUG, principal: 'client',
    receipts: { metrics: receipt, top_videos: receipt, market_research_briefs: receipt, content_summaries: receipt, client_profiles: receipt }, data: full };
}

async function scenario(browser, origin, name, efMode) {
  const seen = { retired: [], ef: 0, efToken: '', efSlug: '' };
  const ctx = await browser.newContext();
  await ctx.route('**/*', async route => {
    const r = route.request(); const u = new URL(r.url());
    if (r.url().startsWith(origin)) return route.continue();
    if (RETIRED.test(r.url())) { seen.retired.push(r.url().slice(0, 90)); return route.abort(); }
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const json = (body, status = 200) => route.fulfill({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
    if (u.pathname === '/functions/v1/client-token-verify') {
      let b = {}; try { b = JSON.parse(r.postData() || '{}'); } catch (e) {}
      if (b.slug !== SLUG || b.token !== TOKEN) return json({ ok: true, valid: false });
      return json({ ok: true, valid: true, allowed: true, slug: SLUG, display_name: CLIENT, view: b.view, strict: true, active: true, protocol: 'syncview-client-entry-v1' });
    }
    if (u.pathname === '/functions/v1/analytics-read') {
      seen.ef++;
      seen.efToken = r.headers()['x-syncview-client-token'] || '';
      try { seen.efSlug = JSON.parse(r.postData() || '{}').slug; } catch (e) {}
      if (efMode === 'fail' || (efMode === 'failonce' && seen.ef === 1)) return json({ ok: false, error: 'read_failed' }, 503);
      return json(dbAnswer(efMode));
    }
    // Analytics is hidden for clients unless this says otherwise (188).
    if (u.pathname === '/rest/v1/syncview_runtime_flags') return json(/analytics_hidden/.test(decodeURIComponent(u.search)) ? [{ key: 'analytics_hidden', value: { hidden: false } }] : []);
    if (u.pathname === '/rest/v1/clients') return json([{ slug: SLUG, kind: 'client', active: true }]);
    if (/\/rest\/v1\//.test(u.pathname)) return json([]);
    if (/\/functions\/v1\/|\/webhook\//.test(u.pathname)) return json({});
    return route.abort();
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message || e).slice(0, 160)));
  await page.goto(`${origin}/index.html?${new URLSearchParams({ c: CLIENT, t: TOKEN, v: 'analytics' })}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof allData !== 'undefined' && allData.length > 0 && typeof _analyticsExtrasApplied !== 'undefined' && _analyticsExtrasApplied, null, { timeout: efMode === 'fail' ? 6000 : 20000 }).catch(() => {});
  await page.waitForTimeout(300);
  const got = await page.evaluate(() => ({
    text: document.body.innerText,
    retry: [...document.querySelectorAll('button')].some(b => b.offsetParent && /try again|retry/i.test(b.textContent)),
    followers: (allData.find(r => r.date) || {}).ig_followers || '',
    rows: allData.length,
    video: (topVideos[0] || {}).caption || '',
    videos: topVideos.length,
    desc: (Object.values(clientMap)[0] || {}).content_description || '',
  }));
  await ctx.close();
  return { name, seen, got, errors };
}

const STAFF_METRIC_COLUMNS = ['date', 'client_name', 'ig_followers', 'ig_avg_views'];
function staffAnswer(scope, mode) {
  const receipt = { complete: true, full_snapshot: true, created_at: new Date().toISOString() };
  const stale = { complete: true, full_snapshot: true, created_at: '2026-01-01T00:00:00Z' };
  if (scope === 'overview') {
    return { ok: true, principal: 'staff', scope, latest_metrics_date: DAY,
      receipts: mode === 'stale' ? { metrics: stale, client_profiles: receipt } : { metrics: receipt, client_profiles: receipt },
      data: { metrics: { columns: STAFF_METRIC_COLUMNS, rows: [[DAY, CLIENT, DB_FOLLOWERS, '200']] },
        client_profiles: [{ slug: SLUG, display_name: CLIENT, instagram_handle: 'fixture', content_description: 'Database description', extra: {} }] } };
  }
  return { ok: true, principal: 'staff', scope,
    receipts: { top_videos: receipt, market_research_briefs: receipt, content_summaries: receipt },
    data: { top_videos: { columns: ['scraped_date', 'client_name', 'platform', 'period', 'rank', 'caption', 'video_url', 'views'],
      rows: [[DAY, CLIENT, 'instagram', 'week', '1', 'Database video', 'https://example.invalid/d', '20']] },
      market_research_briefs: [], content_summaries: [] } };
}

async function staffScenario(browser, origin, name, efMode, opts = {}) {
  const seen = { retired: [], scopes: [], keyed: 0, options: 0 };
  const ctx = await browser.newContext();
  await ctx.route('**/*', async route => {
    const r = route.request(); const u = new URL(r.url());
    if (r.url().startsWith(origin)) return route.continue();
    if (RETIRED.test(r.url())) { seen.retired.push(r.url().slice(0, 90)); return route.abort(); }
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const json = (body, status = 200) => route.fulfill({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
    if (u.pathname === '/functions/v1/analytics-read') {
      let b = {}; try { b = JSON.parse(r.postData() || '{}'); } catch (e) {}
      seen.scopes.push(b.scope || 'client');
      if (r.headers()['x-syncview-key']) seen.keyed++;
      if (efMode === 'fail') return json({ ok: false, error: 'read_failed' }, 500);
      return json(staffAnswer(b.scope, efMode));
    }
    if (u.pathname === '/functions/v1/smm-weekly-reports' && u.searchParams.get('action') === 'options') {
      seen.options++;
      return json({ ok: true, managers: [{ slug: 'fixture-manager', name: 'Fixture Manager', active: true, source_clients: [CLIENT] }], also_sees: [] });
    }
    if (u.pathname === '/rest/v1/syncview_runtime_flags') {
      const rows = [];
      // Staff read the numbers only while Analytics is shown (hidden: test/hidden-numbers-and-kept-edits-browser.js).
      if (/analytics_hidden/.test(decodeURIComponent(u.search))) rows.push({ key: 'analytics_hidden', value: { hidden: false } });
      return json(rows);
    }
    if (/\/rest\/v1\//.test(u.pathname)) return json([]);
    if (/\/functions\/v1\/|\/webhook\//.test(u.pathname)) return json({});
    return route.abort();
  });
  await seedStaffGate(ctx, { keepAnalyticsRead: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message || e).slice(0, 160)));
  await page.goto(`${origin}/index.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof allData !== 'undefined' && allData.some(r => r.date), null, { timeout: efMode === 'fail' ? 6000 : 20000 }).catch(() => {});
  // The per-client pages' extras load behind the overview.
  await page.evaluate(() => { try { return typeof fetchExtras === 'function' ? fetchExtras(null).catch(() => {}) : null; } catch (e) { return null; } }).catch(() => {});
  await page.waitForFunction(() => typeof _analyticsExtrasApplied !== 'undefined' && _analyticsExtrasApplied, null, { timeout: efMode === 'fail' ? 3000 : 20000 }).catch(() => {});
  await page.waitForTimeout(300);
  const got = await page.evaluate(() => ({
    followers: (allData.find(r => r.date) || {}).ig_followers || '',
    video: (topVideos[0] || {}).caption || '',
    desc: (Object.values(clientMap)[0] || {}).content_description || '',
    clients: Object.keys(clientMap).length,
    text: document.body.innerText,
  }));
  if (opts.managers) {
    // The review queue's manager map, loaded the way the queue loads it.
    got.managers = await page.evaluate(async () => {
      if (typeof _kasperLoadSMMMap !== 'function') return { missing: true };
      const map = await _kasperLoadSMMMap();
      const first = [...map.values()][0] || {};
      return { size: map.size, name: first.name || '', keys: Object.keys(first).join(',') };
    });
  }
  await ctx.close();
  return { name, seen, got, errors };
}

(async () => {
  const server = await serve();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const failures = [];
  const expect = (cond, msg) => { if (!cond) failures.push(msg); };
  try {
    const on = await scenario(browser, origin, 'client link', 'full');
    expect(on.seen.ef === 1, 'client link: exactly one analytics-read call (got ' + on.seen.ef + ')');
    expect(on.seen.efToken === TOKEN && on.seen.efSlug === SLUG, 'client link: the call carries this link\'s token and slug');
    expect(on.got.followers === DB_FOLLOWERS && on.got.video === 'Database video' && on.got.desc === 'Database description',
      'client link: numbers, videos and the About text come from the database');

    const once = await scenario(browser, origin, 'client link, one bad read', 'failonce');
    expect(once.seen.ef === 2 && once.got.followers === DB_FOLLOWERS, 'one bad read: tried once more and shown (calls ' + once.seen.ef + ')');

    const fail = await scenario(browser, origin, 'client link, read keeps failing', 'fail');
    expect(fail.seen.ef >= 2 && fail.got.followers === '', 'failing read: no numbers are made up');
    expect(fail.got.retry, 'failing read: the client can try again (page says: ' + fail.got.text.replace(/\s+/g, ' ').slice(0, 200) + ')');
    expect(!/no analytics yet/i.test(fail.got.text), 'failing read: never reads as "no analytics yet"');

    const empty = await scenario(browser, origin, 'client link, no rows', 'empty');
    expect(empty.seen.ef === 1 && empty.got.videos === 0 && !empty.got.retry, 'no rows is a real answer, not a failure');

    const sOn = await staffScenario(browser, origin, 'staff', 'full', { managers: true });
    expect(sOn.seen.scopes.includes('overview') && sOn.seen.scopes.includes('extras'), 'staff: overview and extras are read (got ' + sOn.seen.scopes.join(',') + ')');
    expect(sOn.seen.keyed === sOn.seen.scopes.length, 'staff: every read carries the staff key');
    expect(sOn.got.followers === DB_FOLLOWERS && sOn.got.video === 'Database video' && sOn.got.desc === 'Database description',
      'staff: numbers, videos and client list come from the database');
    expect(sOn.got.managers && !sOn.got.managers.missing && sOn.got.managers.size === 1 && sOn.got.managers.name === 'Fixture Manager'
      && sOn.got.managers.keys === 'name', 'staff: the manager map comes from smm-weekly-reports and holds the name only (got ' + JSON.stringify(sOn.got.managers) + ')');

    const sOld = await staffScenario(browser, origin, 'staff, old copy', 'stale');
    expect(sOld.got.followers === DB_FOLLOWERS, 'staff: numbers copied long ago still show');

    const sFail = await staffScenario(browser, origin, 'staff, read keeps failing', 'fail');
    expect(sFail.got.followers === '' && sFail.got.clients === 0 && /couldn.t|could not/i.test(sFail.got.text),
      'staff: a failed read with no saved copy says so (page says: ' + sFail.got.text.replace(/\s+/g, ' ').slice(0, 300) + ')');

    for (const s of [on, once, fail, empty, sOn, sOld, sFail]) {
      console.log(`  ${s.name.padEnd(34)} reads=${s.seen.scopes ? s.seen.scopes.join('+') : s.seen.ef} followers=${s.got.followers || '-'}`);
      expect(s.seen.retired.length === 0, `${s.name}: a retired address was asked: ${s.seen.retired.join(', ')}`);
      if (s.errors.length) failures.push(`${s.name}: page error ${s.errors[0]}`);
    }
  } finally {
    await browser.close();
    server.close();
  }
  if (failures.length) { failures.forEach(f => console.error('FAIL ' + f)); process.exit(1); }
  console.log('ANALYTICS_MIRROR_READ_OK');
})().catch(e => { console.error(e); process.exit(1); });
