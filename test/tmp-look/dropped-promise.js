'use strict';
// Which waits does this browser drop when it cleans its memory? Local pages only.
const { chromium } = require('playwright');
const http = require('http');
(async () => {
  const srv = http.createServer((q, r) => {
    const late = () => { r.end('[1,2,3]'); };
    if (q.url.startsWith('/late-head')) return setTimeout(() => { r.setHeader('content-type', 'application/json'); late(); }, 1500);
    if (q.url.startsWith('/late-body')) { r.setHeader('content-type', 'application/json'); r.write(' '); return setTimeout(late, 1500); }
    if (q.url.startsWith('/quick')) { r.setHeader('content-type', 'application/json'); return late(); }
    r.setHeader('content-type', 'text/html'); r.end('<!doctype html><title>x</title><body>hello');
  });
  await new Promise(d => srv.listen(0, '127.0.0.1', d));
  const origin = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();
  console.log('browser', browser.version());
  const shapes = {
    'nobody can ever answer it (control)': () => new Promise(() => {}),
    'async function on one nobody answers (control)': () => (async () => { await new Promise(() => {}); return 1; })(),
    'timer': () => (async () => { await new Promise(d => setTimeout(d, 1500)); return 1; })(),
    'race of a timer and one nobody answers': () => (async () => { await Promise.race([new Promise(() => {}), new Promise(d => setTimeout(d, 1500))]); return 1; })(),
    'request, late answer': () => (async () => (await (await fetch('/late-head')).json()).length)(),
    'request, late words': () => (async () => (await (await fetch('/late-body')).json()).length)(),
    'request with a stop signal, late answer': () => (async () => { const stop = new AbortController(); const t = setTimeout(() => stop.abort(), 30000); try { return (await (await fetch('/late-head', { signal: stop.signal })).json()).length; } finally { clearTimeout(t); } })(),
    'request with a stop signal, late words': () => (async () => { const stop = new AbortController(); const t = setTimeout(() => stop.abort(), 30000); try { return (await (await fetch('/late-body', { signal: stop.signal })).json()).length; } finally { clearTimeout(t); } })(),
    'request the test tool answers late': () => (async () => (await (await fetch('/by-tool')).json()).length)(),
    'the same with a stop signal': () => (async () => { const stop = new AbortController(); const t = setTimeout(() => stop.abort(), 30000); try { return (await (await fetch('/by-tool', { signal: stop.signal })).json()).length; } finally { clearTimeout(t); } })(),
    'frame': () => (async () => { for (let i = 0; i < 90; i++) await new Promise(d => requestAnimationFrame(d)); return 1; })(),
  };
  for (const clock of [false, true]) for (const [name, fn] of Object.entries(shapes)) {
    const seen = {};
    await Promise.all(Array.from({ length: 3 }, async () => {
      const ctx = await browser.newContext(), page = await ctx.newPage();
      if (clock) await page.clock.install();
      await page.route('**/by-tool', async r => { await new Promise(d => setTimeout(d, 1500)); await r.fulfill({ status: 200, contentType: 'application/json', body: '[1,2,3]' }).catch(() => {}); });
      await page.goto(origin + '/a');
      const cdp = await ctx.newCDPSession(page);
      let over = false;
      const w = page.evaluate(fn).then(v => 'ok ' + JSON.stringify(v), e => e.message.split('\n')[0]).finally(() => { over = true; });
      const clean = (async () => { for (let k = 0; k < 14 && !over; k++) { await new Promise(d => setTimeout(d, 100)); await cdp.send('HeapProfiler.collectGarbage').catch(() => {}); } })();
      const out = await Promise.race([w, new Promise(d => setTimeout(() => d('still waiting after 4 s'), 4000))]);
      seen[out] = (seen[out] || 0) + 1; await clean; await ctx.close();
    }));
    console.log((clock ? 'test clock | ' : 'real clock | ') + name.padEnd(48), JSON.stringify(seen));
  }
  await browser.close(); srv.close();
})().catch(e => { console.error(String(e).slice(0, 400)); process.exit(1); });
