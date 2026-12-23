'use strict';
/*
 * How smooth is sideways scrolling on the Calendar Sheet? A measurement, not a pass/fail gate (timings vary by
 * machine). Fully offline, fictional client and cards.
 *
 *   node qa/calendar-scroll-perf/measure.js            71 and 200 cards, processor slowed 4x
 *   PERF_CARDS=71 PERF_CPU=4 node qa/...
 *
 * It scrolls the strip with a real wheel gesture (the browser's own scrolling, as a person does) and reports:
 *   frames, how many were late (more than 1.5 frames apart), the longest gap, and the browser's own time spent on
 *   style, layout and script during the scroll; plus the number of parts in the strip and the time of one redraw.
 */
const path = require('node:path');
const { chromium } = require('playwright');
const { serveStatic } = require('../../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffGate } = require('../staff-gate-seed.js');

const SLUG = 'fixtureclient', NAME = 'Test Client', ME = 'm1';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' };
const THUMB = '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920"><rect width="1080" height="1920" fill="#c7b8ea"/></svg>';
// PERF_PHOTO=1: every card gets its own photo-like thumbnail (a noisy 800 x 1422 picture, drawn by the browser once),
// served after a short wait, so pictures arrive and decode while the strip scrolls, as real ones do.
let PHOTO = null;
const FLAG_KEY = process.env.PERF_FLAG_KEY || '';
const FLAG = process.env.PERF_FLAG ? JSON.parse(process.env.PERF_FLAG) : undefined;
const CPU = Number(process.env.PERF_CPU || 4);
const SIZES = (process.env.PERF_CARDS || '71,200').split(',').map(Number);
const RUNS = Number(process.env.PERF_RUNS || 3);

const cards = n => Array.from({ length: n }, (_, i) => ({
  id: 'c' + (i + 1), client: SLUG, name: 'Test card ' + (i + 1), status: 'In Progress', order_index: i + 1,
  updated_at: '2026-10-08T12:00:00.000Z', scheduled_date: '',
  video_status: 'In Progress', graphic_status: 'For SMM Approval', caption_status: 'Approved',
  caption: 'A test caption that runs to a few lines, the way a real one does, with a hashtag or two. #fixture #sheet',
  cta: i % 3 ? 'Link in bio' : '', thumbnail_url: 'https://example.invalid/thumb-' + i + '.png', asset_url: 'https://example.invalid/video-' + i + '.mp4',
  comments: [], graphic_comments: [], caption_comments: [],
}));

async function routeBackend(page, origin, CARDS, flags) {
  await page.routeWebSocket('**/*', socket => socket.close());
  await page.route('**/*', async route => {
    const r = route.request(); const u = new URL(r.url());
    if (u.origin === origin) return route.continue();
    const json = body => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const p = u.pathname; const sp = u.searchParams;
    if (u.hostname === 'example.invalid' && /thumb/.test(p) && PHOTO) { await new Promise(r => setTimeout(r, 60)); return route.fulfill({ status: 200, contentType: 'image/jpeg', body: PHOTO }); }
    if (u.hostname === 'example.invalid' && /thumb/.test(p)) return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: THUMB });
    if (p === '/functions/v1/key-verify') return json({ ok: true, role: 'admin', member: { id: ME, name: 'Browser Staff', role: 'admin', team: null } });
    if (r.method() === 'POST') return json({ ok: true });
    if (p === '/rest/v1/clients') return json([{ slug: SLUG, display_name: NAME, active: true, kind: 'video' }]);
    if (p === '/rest/v1/team_members') return json([{ id: ME, name: 'Browser Staff', role: 'admin', team: null, active: true }]);
    if (p === '/rest/v1/syncview_runtime_flags') {
      const raw = sp.get('key') || '';
      const keys = /^in\.\(/.test(raw) ? raw.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') : [raw.replace(/^eq\./, '')];
      return json(keys.flatMap(k => {
        if (flags && k in flags) return [{ key: k, value: flags[k] }];
        return [{ key: k, value: k === 'prod_authority' ? { video: 'syncview', graphics: 'syncview' } : { enabled: false } }];
      }));
    }
    if (p === '/rest/v1/calendar_posts') {
      const one = String(sp.get('id') || '').replace(/^eq\./, '');
      return json(CARDS.filter(c => !one || c.id === one));
    }
    if (/\/rest\/v1\//.test(p)) return json([]);
    if (/\/functions\/v1\/|\/webhook\//.test(p) || /n8n\.cloud$/.test(u.hostname)) return json({});
    if (/docs\.google\.com/.test(u.host)) return route.fulfill({ status: 200, headers: CORS, contentType: 'text/csv', body: '' });
    return route.abort();
  });
}

const median = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

// A signed-in staff page on the Sheet with n fictional cards; `flags` maps a switch name to its value.
async function openSheet(browser, origin, n, opts) {
  const o = opts || {};
  const ctx = await browser.newContext({ serviceWorkers: 'block', hasTouch: !!o.hasTouch, viewport: { width: o.width || Number(process.env.PERF_VW || 1440), height: o.height || Number(process.env.PERF_VH || 800) }, deviceScaleFactor: Number(process.env.PERF_DPR || 1) });
  await ctx.addInitScript(z => { try { localStorage.setItem('syncview_calendar_prefs', JSON.stringify({ zoom: z, view: 'organizer' })); } catch (e) {} }, o.zoom || process.env.PERF_ZOOM || 'm');
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message || e).slice(0, 200)));
  await seedStaffGate(page);
  await routeBackend(page, origin, o.cards || cards(n), o.flags);
  if (o.before) await o.before(page);   // a check's own answers, on top of these
  await page.goto(`${origin}/index.html?v=calendar`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
  await page.evaluate(nm => { _syncviewStaffIdentityVerified = true; _calSavePins([nm]); calState.client = nm; navTo('calendar'); }, NAME);
  await page.waitForFunction(() => document.querySelector('#calView'), null, { timeout: 15000 });
  await page.evaluate(() => { if (calState.view !== 'organizer') { calState.view = 'organizer'; _calRenderShell(); _calRenderBody(); } });
  await page.waitForFunction(k => document.querySelectorAll('#calStrip .cal-card').length >= k, n, { timeout: 30000 });
  await page.waitForFunction(() => typeof svRsFlagsLoaded !== 'function' || svRsFlagsLoaded(), null, { timeout: 8000 }).catch(() => {});
  if (process.env.PERF_CSS) await page.addStyleTag({ content: process.env.PERF_CSS });
  await page.waitForTimeout(1500);
  return { ctx, page, errors };
}

async function measure(browser, origin, n) {
  const { ctx, page } = await openSheet(browser, origin, n, { flags: FLAG_KEY && FLAG !== undefined ? { [FLAG_KEY]: FLAG } : {} });

  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Performance.enable');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));

  const parts = await page.evaluate(() => document.querySelectorAll('#calStrip *').length);
  const redraw = await page.evaluate(() => {
    const t = performance.now(); _calRenderBody(); void document.getElementById('calStrip').offsetWidth; return performance.now() - t;
  });
  if (process.env.PERF_JS) await page.evaluate(process.env.PERF_JS);
  await page.waitForTimeout(1200);

  const box = await page.evaluate(() => { const r = document.getElementById('calStrip').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 150 }; });
  const runs = [];
  for (let i = 0; i < RUNS; i++) {
    await page.evaluate(() => { document.getElementById('calStrip').scrollLeft = 0; });
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      const f = window.__frames = []; let last = 0; window.__rec = true;
      const tick = t => { if (last) f.push(t - last); last = t; if (window.__rec) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
    const TR = process.env.PERF_TRACE && i === 0; const evs = [];
    if (TR) { cdp.on('Tracing.dataCollected', d => evs.push(...d.value)); await cdp.send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline', transferMode: 'ReportEvents' }); }
    const m0 = await metrics();
    // A sideways swipe across the strip and back, at a brisk hand speed.
    for (const dir of [-1, 1]) {
      await cdp.send('Input.synthesizeScrollGesture', { x: box.x, y: box.y, xDistance: dir * 6000, speed: 3000, gestureSourceType: 'mouse' });
    }
    const m1 = await metrics();
    if (TR) {
      // PERF_TRACE=1: where the browser's time went during the first swipe, by kind of work (milliseconds, top 14).
      const done = new Promise(r => cdp.once('Tracing.tracingComplete', r)); await cdp.send('Tracing.end'); await done;
      const by = {}; for (const e of evs) if (e.ph === 'X' && e.dur) by[e.name] = (by[e.name] || 0) + e.dur / 1000;
      console.log(n + ' cards:', Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => k + ' ' + Math.round(v)).join(', '));
    }
    const frames = await page.evaluate(() => { window.__rec = false; return window.__frames; });
    const moved = await page.evaluate(() => document.getElementById('calStrip').scrollLeft);
    const base = median(frames);
    const late = frames.filter(d => d > base * 1.5).length;
    runs.push({
      frames: frames.length, late, latePct: 100 * late / frames.length, worst: Math.max(...frames), base,
      style: 1000 * (m1.RecalcStyleDuration - m0.RecalcStyleDuration), layout: 1000 * (m1.LayoutDuration - m0.LayoutDuration),
      script: 1000 * (m1.ScriptDuration - m0.ScriptDuration), task: 1000 * (m1.TaskDuration - m0.TaskDuration), moved,
    });
  }
  await ctx.close();
  const pick = k => median(runs.map(r => r[k]));
  return { cards: n, parts, partsPerCard: Math.round(parts / n), redrawMs: Math.round(redraw), frames: pick('frames'), latePct: +pick('latePct').toFixed(1),
    worstMs: Math.round(pick('worst')), styleMs: Math.round(pick('style')), layoutMs: Math.round(pick('layout')), scriptMs: Math.round(pick('script')), busyMs: Math.round(pick('task')) };
}

module.exports = { openSheet, cards, NAME, usePhoto: jpeg => { PHOTO = jpeg; } };
if (require.main === module) (async () => {
  const server = await serveStatic();
  const browser = await chromium.launch();
  try {
    if (process.env.PERF_PHOTO) {
      const pg = await browser.newPage();
      const b64 = await pg.evaluate(() => {
        const c = document.createElement('canvas'); c.width = 800; c.height = 1422; const x = c.getContext('2d');
        const d = x.createImageData(800, 1422); for (let i = 0; i < d.data.length; i++) d.data[i] = i % 4 === 3 ? 255 : (Math.random() * 255) | 0;
        x.putImageData(d, 0, 0); return c.toDataURL('image/jpeg', 0.8).split(',')[1];
      });
      PHOTO = Buffer.from(b64, 'base64'); await pg.close();
    }
    console.log(`CPU slowed ${CPU}x; switch ${FLAG_KEY || '(none)'} = ${FLAG === undefined ? 'off' : JSON.stringify(FLAG)}; median of ${RUNS} runs`);
    const rows = [];
    const origin = `http://127.0.0.1:${server.address().port}`;
    for (const n of SIZES) rows.push(await measure(browser, origin, n));
    console.table(rows);
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });
