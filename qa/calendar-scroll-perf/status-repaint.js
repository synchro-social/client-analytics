'use strict';
/*
 * How long does the Calendar Sheet's repaint after one card's status change take? A measurement, not a pass/fail gate.
 * Fully offline, fictional client and cards.
 *
 *   node qa/calendar-scroll-perf/status-repaint.js          126 cards
 *   PERF_CARDS=71,200 PERF_CPU=4 node qa/calendar-scroll-perf/status-repaint.js
 *
 * It changes one card's status the way a pick does, then times the background repaint that follows (the page is
 * frozen for that long), and a full repaint of the same board for comparison. Then it changes every card at once,
 * as a late answer after a refresh does, and times that repaint too. Median of 7.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet } = require('./measure.js');

const SIZES = (process.env.PERF_CARDS || '126').split(',').map(Number);
const CPU = Number(process.env.PERF_CPU || 1);

(async () => {
  const server = await serveStatic();
  const browser = await chromium.launch();
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const rows = [];
    for (const n of SIZES) {
      const { ctx, page } = await openSheet(browser, origin, n, { flags: {} });
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
      rows.push(await page.evaluate(async cards => {
        const median = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
        const settle = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 50)));
        _calRenderBody(); await settle();
        const seq = ['Tweaks Needed', 'Approved', 'In Progress'];
        const repaint = [], full = [], every = [];
        for (let i = 0; i < 7; i++) {
          const p = calState.posts[Math.floor(cards / 2)];
          p.caption_status = seq[i % 3]; p.status = computeOverallStatus(p);
          let t = performance.now();
          _calRenderBody({ preserveScroll: true }); void document.body.offsetHeight;
          repaint.push(performance.now() - t); await settle();
          t = performance.now();
          _calRenderBody(); void document.body.offsetHeight;
          full.push(performance.now() - t); await settle();
          calState.posts.forEach(q => { q.video_status = seq[(i + 1) % 3]; q.status = computeOverallStatus(q); });
          t = performance.now();
          _calRenderBody({ preserveScroll: true }); void document.body.offsetHeight;
          every.push(performance.now() - t); await settle();
        }
        return { cards, markupKb: Math.round(renderCalOrganizer().length / 1024), repaintAfterPickMs: Math.round(median(repaint)), fullRepaintMs: Math.round(median(full)), repaintWhenEveryCardChangedMs: Math.round(median(every)) };
      }, n));
      await ctx.close();
    }
    console.log(`CPU slowed ${CPU}x`);
    console.table(rows);
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });
