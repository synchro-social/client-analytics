'use strict';
/*
 * How does the Calendar Sheet answer a person's wheel? A measurement, not a pass/fail gate. Fully offline, fictional
 * client and cards; the Sheet-fit switch is on, as it is for staff, so the page's own wheel handling runs.
 *
 *   node qa/calendar-scroll-perf/human-wheel.js
 *   PERF_HEADED=1 PERF_CHANNEL=chrome node qa/calendar-scroll-perf/human-wheel.js     the installed Chrome, on screen
 *   PERF_CARDS=118 PERF_CPU=1 PERF_PHOTO=1 PERF_OUT=result.json
 *
 * Real (trusted) wheel events are sent the way three kinds of hand send them: a notched mouse wheel in bursts, a
 * free-spinning wheel, and a trackpad swipe with its glide. For each it reports how long a wheel step waited before
 * the page handled it, how long until the picture changed, the gaps between pictures, and the long tasks and long
 * frames the browser itself reports (with the script it blames).
 */
const fs = require('node:fs');
const { chromium } = require('playwright');
const { serveStatic } = require('../../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet, cards, usePhoto } = require('./measure.js');

const N = Number(process.env.PERF_CARDS || 118);
const CPU = Number(process.env.PERF_CPU || 1);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// Each gesture: a list of [wait before, deltaX, deltaY] steps.
function gestures() {
  const notched = []; for (let b = 0; b < 6; b++) { const n = 4 + Math.floor(rnd() * 6); for (let i = 0; i < n; i++) notched.push([i ? 60 + rnd() * 70 : 500 + rnd() * 600, 0, 100]); }
  const free = []; for (let b = 0; b < 4; b++) { const n = 40 + Math.floor(rnd() * 30); for (let i = 0; i < n; i++) free.push([i ? 8 + rnd() * 10 : 700, 0, 100]); }
  const pad = []; for (let b = 0; b < 7; b++) { let v = 20 + rnd() * 50; const n = 50 + Math.floor(rnd() * 40); for (let i = 0; i < n; i++) { pad.push([i ? 7 + rnd() * 3 : 400 + rnd() * 500, v, (rnd() - 0.5) * 2]); v *= i < 12 ? 1.03 : 0.95; } }
  const tilt = []; for (let b = 0; b < 5; b++) { const n = 6 + Math.floor(rnd() * 8); for (let i = 0; i < n; i++) tilt.push([i ? 30 + rnd() * 30 : 500 + rnd() * 500, 120, 0]); }
  return { 'notched mouse wheel': notched, 'free-spinning wheel': free, 'trackpad swipe': pad, 'side or Shift wheel': tilt };
}

const PROBE = () => {
  const P = window.__probe = { wait: [], toFrame: [], gaps: [], lt: [], loaf: [], moved: 0, on: false };
  const strip = () => document.getElementById('calStrip');
  let lastFrame = 0, pending = [];
  const tick = t => {
    if (P.on && lastFrame) P.gaps.push(t - lastFrame);
    lastFrame = t;
    if (pending.length) { const now = performance.now(); for (const s of pending) P.toFrame.push(now - s); pending = []; }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  // Capture phase, before the page's own listener: how long the step waited in the queue.
  document.addEventListener('wheel', e => { if (!P.on) return; P.wait.push(performance.now() - e.timeStamp); pending.push(e.timeStamp); }, { capture: true, passive: true });
  try { new PerformanceObserver(l => { if (P.on) for (const e of l.getEntries()) P.lt.push(Math.round(e.duration)); }).observe({ entryTypes: ['longtask'] }); } catch (e) {}
  try { new PerformanceObserver(l => { if (P.on) for (const e of l.getEntries()) P.loaf.push({ ms: Math.round(e.duration), block: Math.round(e.blockingDuration), layout: Math.round(e.styleAndLayoutStart ? e.startTime + e.duration - e.styleAndLayoutStart : 0), scripts: (e.scripts || []).map(s => (s.sourceFunctionName || s.invoker || '?').slice(0, 40) + ' ' + Math.round(s.duration) + 'ms forced ' + Math.round(s.forcedStyleAndLayoutDuration || 0)).slice(0, 3) }); }).observe({ type: 'long-animation-frame', buffered: false }); } catch (e) {}
  P.start = () => { P.wait = []; P.toFrame = []; P.gaps = []; P.lt = []; P.loaf = []; P.left0 = strip().scrollLeft; P.on = true; };
  P.stop = () => { P.on = false; const q = (a, p) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))] * 10) / 10; };
    const base = q(P.gaps, 0.5);
    return { steps: P.wait.length, moved: Math.round(strip().scrollLeft - P.left0), waitMs: { mid: q(P.wait, 0.5), p95: q(P.wait, 0.95), worst: q(P.wait, 1) }, toPictureMs: { mid: q(P.toFrame, 0.5), p95: q(P.toFrame, 0.95), worst: q(P.toFrame, 1) },
      frames: P.gaps.length, frameMs: base, lateFrames: P.gaps.filter(g => g > base * 1.5).length, stalls100: P.gaps.filter(g => g > 100).length, worstGapMs: q(P.gaps, 1), longTasks: P.lt.length, longTaskMs: P.lt.reduce((a, b) => a + b, 0), longFrames: P.loaf.slice(0, 5) }; };
};

(async () => {
  const server = await serveStatic();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: !process.env.PERF_HEADED, channel: process.env.PERF_CHANNEL || undefined, args: process.env.PERF_HEADED ? ['--start-maximized'] : [] });
  const out = { cards: N, cpu: CPU, runs: {} };
  try {
    if (process.env.PERF_PHOTO) {
      // Every card gets a photo-like picture (noisy, 800 x 1422), so pictures arrive and decode during the scroll.
      const pg = await browser.newPage();
      const b64 = await pg.evaluate(() => {
        const c = document.createElement('canvas'); c.width = 800; c.height = 1422; const x = c.getContext('2d');
        const d = x.createImageData(800, 1422); for (let i = 0; i < d.data.length; i++) d.data[i] = i % 4 === 3 ? 255 : (Math.random() * 255) | 0;
        x.putImageData(d, 0, 0); return c.toDataURL('image/jpeg', 0.8).split(',')[1];
      });
      usePhoto(Buffer.from(b64, 'base64')); await pg.close();
    }
    const list = cards(N).map((c, i) => ({ ...c, caption: ('A line of caption text that wraps the way a real one does. '.repeat(1 + i % 7) + '\n\n#tag #sheet').trim(), tweaks: i % 3 ? '' : 'A note for the editor. '.repeat(1 + i % 5) }));
    const { ctx, page } = await openSheet(browser, origin, N, { cards: list, flags: { sheet_fit_v1: { all: true } }, width: Number(process.env.PERF_VW || 1440), height: Number(process.env.PERF_VH || 800) });
    const cdp = await ctx.newCDPSession(page);
    if (CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
    out.env = await page.evaluate(() => ({ fit: document.documentElement.classList.contains('sv-sheet-fit'), window: [innerWidth, innerHeight], dpr: devicePixelRatio, parts: document.querySelectorAll('#calStrip *').length, agent: navigator.userAgent.replace(/^.*(Chrome\/[\d.]+).*$/, '$1'), cores: navigator.hardwareConcurrency }));
    await page.evaluate(PROBE);
    const box = await page.evaluate(() => { const r = document.getElementById('calStrip').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + Math.min(300, r.height / 2)) }; });
    await page.mouse.move(box.x, box.y);
    for (const [name, steps] of Object.entries(gestures())) {
      await page.evaluate(() => { document.getElementById('calStrip').scrollLeft = 0; });
      await sleep(600);
      await page.evaluate(() => window.__probe.start());
      for (const [wait, dx, dy] of steps) { await sleep(wait); cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: box.x, y: box.y, deltaX: dx, deltaY: dy }).catch(() => {}); }
      await sleep(700);
      out.runs[name] = await page.evaluate(() => window.__probe.stop());
    }
    await ctx.close();
  } finally { await browser.close(); server.close(); }
  for (const [k, v] of Object.entries(out.runs)) console.log(k.padEnd(22), JSON.stringify({ ...v, longFrames: v.longFrames.length }));
  console.log(JSON.stringify(out.env));
  if (process.env.PERF_OUT) fs.writeFileSync(process.env.PERF_OUT, JSON.stringify(out, null, 1));
})().catch(e => { console.error(e); process.exit(1); });
