'use strict';

// Today at phone width: the Deck actions stay on ONE line, no label is clipped, and a
// Going out row (name, client, who has it) fits with nothing cut or pushed sideways
// (owner, 2026-09-28; Codex on PR 1800). Fully offline: the page's own
// render functions draw fixture data; every non-local request is refused.
// Fixture names only; this repo is public.

const { chromium } = require('playwright');
const { serveStatic } = require('./prod-test-utils');

const failures = [];
function check(cond, msg) { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) failures.push(msg); }

(async () => {
  const server = await serveStatic();
  const browser = await chromium.launch({ headless: true });
  try {
    for (const width of [360, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 800 } });
      await context.route(url => !/^http:\/\/127\.0\.0\.1/.test(url.toString()), route => route.abort());
      const page = await context.newPage();
      await page.goto(`http://127.0.0.1:${server.address().port}/index.html`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => typeof _tdySmmHtml === 'function' && typeof _tdyEditorHtml === 'function');
      const rows = await page.evaluate(() => {
        const soon = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
        const now = new Date().toISOString();
        const post = { id: 'p1', client: 'fixture', name: 'Fixture post', scheduled_date: soon, status: 'Draft', caption: '', video_deliverable_id: 'd1' };
        const post2 = Object.assign({}, post, { id: 'p2' });
        const smm = { names: { fixture: 'Fixture Client' }, notListed: false, open: [], done: [], posts: [post, post2] };
        const row = id => ({ id, client_slug: 'fixture', title: 'Fixture ' + id, status: 'todo', status_at: now, due_date: soon });
        const ed = { names: { fixture: 'Fixture Client' }, open: [row('a'), row('b')], done: [], urgent: [] };
        const me = { first: 'Casey', editor: false };
        const host = document.createElement('div');
        host.className = 'tdy';
        document.body.innerHTML = '';
        document.body.appendChild(host);
        const measure = html => {
          host.innerHTML = html;
          const acts = host.querySelector('.tdy-acts');
          const btns = [...acts.querySelectorAll('.tdy-b')];
          return {
            labels: btns.map(b => b.textContent.trim()),
            tops: btns.map(b => Math.round(b.getBoundingClientRect().top)),
            clipped: btns.filter(b => b.scrollWidth > b.clientWidth + 1).map(b => b.textContent.trim()),
            overflow: acts.scrollWidth > acts.clientWidth + 1,
          };
        };
        return { deck: measure(_tdyEditorHtml(Object.assign({}, me, { editor: true }), ed, 'Deck')) };
      });
      const go = await page.evaluate(() => {
        const n = new Date(), iso = n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0');
        const post = { id: 'p1', client: 'fixture', name: 'Fixture post with a rather long name', scheduled_date: iso, status: 'Approved', video_status: 'Tweaks Needed', graphic_status: 'Approved', caption_status: 'Approved', caption: 'x', asset_url: 'x', thumbnail_url: 'x', video_deliverable_id: 'd1' };
        const host = document.querySelector('.tdy');
        host.innerHTML = _tdySmmHtml({ first: 'Casey' }, { names: { fixture: 'Fixture Client' }, open: [], done: [], posts: [post], waits: { 'fixture|p1': { editor: 'Bartholomew', video: new Date(Date.now() - 3 * 864e5).toISOString() } } }, 'Going out');
        const row = host.querySelector('.tdy-go'), s = row.querySelector('.tdy-go-s'), who = row.querySelector('.tdy-who');
        return { side: document.documentElement.scrollWidth - innerWidth, over: row.scrollWidth - row.clientWidth, clash: who.getBoundingClientRect().right > s.getBoundingClientRect().left + 1, btn: row.querySelector('.tdy-b').checkVisibility(), text: s.innerText };
      });
      check(go.side <= 0 && go.over <= 0 && !go.clash, `${width}px Going out: the row fits (${JSON.stringify(go)})`);
      check(!go.btn && /With Bartholomew, editor/.test(go.text), `${width}px Going out: the state stays, the button is for a wide screen`);
      const dark = await page.evaluate(() => {
        document.documentElement.setAttribute('data-theme', 'dark');
        const s = document.querySelector('.tdy-go-s');
        return ['r', 'a', 'g'].map(k => { s.className = 'tdy-go-s ' + k; return Math.max(...getComputedStyle(s).color.match(/\d+/g).slice(0, 3).map(Number)); });
      });
      check(dark.every(v => v > 140), `${width}px Going out: dark mode keeps the state words readable (${dark})`);
      for (const [name, r] of Object.entries(rows)) {
        check(new Set(r.tops).size === 1, `${width}px ${name}: ${r.labels.join(' / ')} sit on one line`);
        check(!r.clipped.length && !r.overflow, `${width}px ${name}: no label is cut off${r.clipped.length ? ' (' + r.clipped.join(', ') + ')' : ''}`);
      }
      await context.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  if (failures.length) { console.log(`today-phone-actions: ${failures.length} failed`); process.exit(1); }
  console.log('today-phone-actions: PASS');
})().catch(e => { console.error(e); process.exit(1); });
