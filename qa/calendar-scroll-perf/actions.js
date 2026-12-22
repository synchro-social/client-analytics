'use strict';
/*
 * Repeatable interactions on a fictional Calendar. Run after npm run build:index.
 *   node qa/calendar-scroll-perf/actions.js
 *   PERF_ORDER=1 node qa/calendar-scroll-perf/actions.js
 *   PERF_SELECT=1 node qa/calendar-scroll-perf/actions.js
 *   PERF_CPU=4 PERF_RUNS=5 PERF_CARDS=164 node qa/calendar-scroll-perf/actions.js
 *
 * Event Timing reports input to next paint, rounded to 8 ms. Durations below
 * 16 ms are not reported. For history and network replies there is no input
 * event, so the next frame is sampled from popstate or the mock reply.
 * Frozen time sums whole main-thread tasks >= 50 ms. Busy time is Chromium's
 * TaskDuration including rendering. Requests exclude assets and preflights.
 */
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { serveStatic } = require('../../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet, cards, NAME } = require('./measure.js');

const n = Number(process.env.PERF_CARDS || 164);
const runs = Number(process.env.PERF_RUNS || 5);
const rates = (process.env.PERF_CPU || '1,4').split(',').map(Number);
const median = values => values.slice().sort((a, b) => a - b)[Math.floor(values.length / 2)];
const slug = NAME.toLowerCase().replace(/[^a-z0-9]/g, '');
const flags = {
  review_stage_client_pages: { all: true }, sheet_fit_v1: { all: true },
  calendar_upsert_ef_clients: { clients: [slug] }, write_ui_reroute_clients: { clients: [slug] },
};

function observe() {
  const samples = window.__calendarPerf = { events: [], tasks: [], start: 0, picture: 0 };
  for (const type of ['event', 'longtask']) {
    new PerformanceObserver(list => {
      for (const e of list.getEntries()) {
        if (type === 'longtask') samples.tasks.push([e.startTime, e.duration]);
        else if (e.interactionId) samples.events.push([e.startTime, e.duration]);
      }
    }).observe({ type, durationThreshold: 16 });
  }
  // Only the first input in this interval, not focus changes caused by it.
  const mark = e => {
    if (samples.start) return;
    samples.start = e ? e.timeStamp : performance.now();
    requestAnimationFrame(() => setTimeout(() => { samples.picture = performance.now() - samples.start; }, 0));
  };
  for (const type of ['pointerdown', 'keydown', 'popstate']) addEventListener(type, mark, true);
  // Start the reply clock when the page receives the save acknowledgement.
  const fetch = window.fetch;
  window.fetch = async function (...args) {
    const response = await fetch.apply(this, args);
    if (response.url.endsWith('/functions/v1/calendar-upsert')) mark();
    return response;
  };
}

async function meter(page, rate) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  const busy = async () => (await cdp.send('Performance.getMetrics')).metrics.find(m => m.name === 'TaskDuration').value;
  let requests = 0;
  page.on('request', r => {
    if (r.method() !== 'OPTIONS' && /^\/(rest|functions)\/v1\//.test(new URL(r.url()).pathname)) requests++;
  });
  await page.evaluate(observe);
  const results = [];
  async function measure(action, perform, ready) {
    const from = await page.evaluate(() => {
      const m = window.__calendarPerf;
      m.events = []; m.tasks = []; m.start = m.picture = 0;
      return performance.now();
    });
    const t = await busy();
    const before = requests;
    await perform();
    if (ready) await ready();
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    await page.waitForTimeout(220); // deliver Event Timing and the last long task
    const work = (await busy() - t) * 1000;
    const sample = await page.evaluate(since => {
      const m = window.__calendarPerf;
      const durations = rows => rows.filter(([start]) => start >= since).map(([, d]) => d);
      const tasks = durations(m.tasks);
      return {
        eventMs: Math.max(0, ...durations(m.events)), frameMs: Math.round(m.picture),
        frozenMs: tasks.reduce((a, b) => a + b, 0), longestMs: Math.max(0, ...tasks),
      };
    }, from);
    results.push({ action, ...sample, busyMs: Math.round(work), requests: requests - before });
    if (process.env.PERF_DETAIL) console.log(JSON.stringify(results.at(-1)));
  }
  return { measure, results };
}

async function run(browser, origin, rate) {
  const rows = cards(n).map(p => ({ ...p, client: slug }));
  const { ctx, page, errors } = await openSheet(browser, origin, n, {
    flags, cards: rows, width: Number(process.env.PERF_VW || 1920), height: Number(process.env.PERF_VH || 1080),
  });
  try {
    const { measure, results } = await meter(page, rate);
    const click = selector => page.locator(selector).first().click();
    const view = v => click('[data-cal-view="' + v + '"]:visible');
    const sheet = () => page.waitForFunction(k => document.querySelectorAll('#calStrip .cal-card').length === k, n);
    // The caller times the pick separately from the reply. Hold only the
    // first save and return the same updated row on subsequent reads.
    let release, signal, saves = 0;
    const held = new Promise(resolve => { release = resolve; });
    const sent = new Promise(resolve => { signal = resolve; });
    await page.route('**/functions/v1/calendar-upsert', async route => {
      if (route.request().method() !== 'POST') return route.fallback();
      const { post } = route.request().postDataJSON();
      const row = rows.find(p => p.id === post.id);
      Object.assign(row, post, { updated_at: new Date().toISOString() });
      if (++saves === 1) { signal(); await held; }
      await route.fulfill({ json: { ok: true, post: row }, headers: { 'access-control-allow-origin': '*' } });
    });
    await measure('Zoom out', () => click('#calZoomOut'));
    await measure('Zoom in', () => click('#calZoomIn'));
    await measure('Review', () => view('smmreview'));
    await measure('Sheet', () => view('organizer'), sheet);
    await measure('Month', () => view('month'));
    await measure('Week', () => view('week'));
    await measure('Sheet from Week', () => view('organizer'), sheet);
    await measure('Status menu', () => click('#calStrip .cal-comp-caption .cal-fld-substatus-trigger'));
    await measure('Pick status', () => click('.cal-fld-status-menu .cal-fld-status-in-progress'), () => Promise.race([
      sent, page.waitForTimeout(10000).then(() => { throw Error('missing status save'); }),
    ]));
    assert.equal(saves, 1, 'the pick actually reached the fake backend');
    await measure('Save reply', release, () => page.waitForFunction(() => !Object.keys(_calSaveInFlight).length));
    assert.equal(rows[0].caption_status, 'In Progress');
    const caption = page.locator('#calStrip .cal-card textarea.cal-fld-cap').first();
    await caption.click();
    await page.keyboard.press('End');
    await measure('Type caption', () => page.keyboard.press('x'));
    await measure('Leave caption', () => page.keyboard.press('Tab'));
    await page.waitForFunction(() => !Object.keys(_calSaveInFlight).length);
    assert.equal(saves, 2, 'the edit saved once');
    await measure('Notes', () => click('#calStrip .cal-comments-btn'));
    await measure('Close notes', () => page.keyboard.press('Escape'));
    await click('#navToday');
    await page.waitForTimeout(600);
    await measure('Back to Sheet', () => page.goBack(), sheet);
    await measure('Forward to Today', () => page.goForward());
    await measure('Return to Sheet', () => click('#navCalendar'), sheet);
    await measure('Open date', () => click('#calStrip .cal-date-chip'));
    await measure('Next day', () => page.keyboard.press('ArrowRight'));
    await measure('Next month', () => click('.dp-popup [data-dp-nav="1"]'));
    await measure('Close date', () => page.keyboard.press('Escape'));
    assert.equal(saves, 2, 'leaving the date picker did not change the date');
    assert.deepEqual(errors, []);
    return results;
  } finally { await ctx.close(); }
}

// Repeat on the very same scheduled cards. Collect discarded strips
// outside the measured interval.
async function runSheetTools(browser, origin, rate, select) {
  const rows = cards(n).map((p, i) => ({ ...p, client: slug,
    scheduled_date: '2026-12-' + String(28 - i % 25).padStart(2, '0'),
  }));
  const { ctx, page, errors } = await openSheet(browser, origin, n, {
    flags, cards: rows, width: Number(process.env.PERF_VW || 1920), height: Number(process.env.PERF_VH || 1080),
  });
  try {
    const gc = await ctx.newCDPSession(page);
    const { measure, results } = await meter(page, rate);
    if (select) {
      const all = [];
      const click = selector => page.locator(selector).first().click();
      const state = () => page.evaluate(() => [calState.selectMode, calState.selected.size,
        document.querySelectorAll('#calStrip .cal-card-select-overlay').length]);
      for (let i = 0; i < runs; i++) {
        await click('.cal-toolbar .cal-kebab');
        await measure('Start selecting', () => click('.cal-kebab-item[data-select-action="archive"]'));
        assert.deepEqual(await state(), [true, 0, n]);
        await measure('Select one', () => click('#calStrip .cal-card-select-overlay'));
        assert.deepEqual(await state(), [true, 1, n]);
        await measure('Finish selecting', () => click('#calSelectBar .cal-select-cancel'));
        assert.deepEqual(await state(), [false, 0, 0]);
        all.push(results.slice(-3));
        await gc.send('HeapProfiler.collectGarbage');
      }
      assert.deepEqual(errors, []);
      return all;
    }
    const ids = list => list.map(row => row.id);
    const byDate = ids(rows.slice().sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date)));
    const manual = ids(rows);
    const observe = async () => {
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await gc.send('HeapProfiler.collectGarbage');
      await gc.send('HeapProfiler.collectGarbage');
      return page.locator('#calStrip .cal-card').evaluateAll(els => els.map(el => el.dataset.pid));
    };
    await page.locator('#calOrganizeBtn').click();
    await page.waitForTimeout(250);
    assert.deepEqual(await observe(), manual);
    const all = [];
    for (let i = 0; i < runs; i++) {
      for (const action of ['Date', 'Manual']) {
        await measure(action, () => page.locator('#calOrganizeWrap .cal-org-toggle').click());
        assert.deepEqual(await observe(), action === 'Date' ? byDate : manual);
      }
      all.push(results.slice(-2));
    }
    assert.deepEqual(errors, []);
    return all;
  } finally { await ctx.close(); }
}

module.exports = { meter, median };
if (require.main === module) (async () => {
  const server = await serveStatic();
  const browser = await chromium.launch();
  try {
    for (const rate of rates) {
      const origin = 'http://127.0.0.1:' + server.address().port;
      const select = process.env.PERF_SELECT === '1';
      const tools = select || process.env.PERF_ORDER === '1';
      const all = tools ? await runSheetTools(browser, origin, rate, select) : [];
      if (!tools) for (let i = 0; i < runs; i++) all.push(await run(browser, origin, rate));
      const summary = all[0].map(({ action }, i) => {
        const row = { action };
        for (const key of ['eventMs', 'frameMs', 'frozenMs', 'longestMs', 'busyMs', 'requests']) {
          row[key] = median(all.map(list => list[i][key]));
        }
        if (!row.eventMs) row.eventMs = /^(Back |Forward |Save reply)/.test(action) ? 'n/a' : '<16';
        return row;
      });
      console.log(n + ' cards, ' + rate + 'x CPU, median of ' + runs);
      if (process.env.PERF_JSON) console.log(JSON.stringify({ rate, runs, n, summary, all }));
      else console.table(summary);
    }
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
