'use strict';
/*
 * A CLIENT'S PAGE OPENS AND MOVES ON WITHOUT WAITING (thread "Make the client's pages fast and solid", 22 Dec 2026).
 * Real browser, fully offline, the review page's own fixture (fictional client, cards and token).
 *   head     the switches and the trial cards are asked while the link is still being checked, the cards the moment it has
 *            passed, each once: the page takes these answers and does not ask again;
 *   refused  a link that is refused gets no cards at all;
 *   shape    a refresh on Sheet, Month or Week shows that tab's own loading shape, never Review's, and it is gone after;
 *   next     the next waiting post's video is asked for before the client goes there;
 *   move     after Approve the next part comes in about half a second, also when the server takes three;
 *   keys     Enter on Approve: the focus stays on the row, so a second Enter answers nothing.
 * Run one part: --only=shape
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const F = require('./fixtures/review-stage-fixture.js');

const ONLY = (process.argv.find(a => a.startsWith('--only=')) || '').slice(7);
const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
const { inS, sleep } = F;
const url = origin => origin + '/index.html?' + new URLSearchParams({ c: F.CLIENT, v: 'calendar', t: F.TOKEN });
async function until(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < (ms || 15000)) { if (await fn()) return true; await sleep(30); } return false; }
const step = t => t.page.evaluate(() => { const r = document.getElementById('svReviewStage').shadowRoot; return (r.querySelector('.stp.on') || { dataset: {} }).dataset.step; });
const card = t => t.state.cards.find(c => c.id === 'rs1');

// Every request the page sends, and when the answer to the link check came.
function watch(page) {
  const log = [];
  page.on('request', r => { const u = new URL(r.url()); let body = {}; try { body = JSON.parse(r.postData() || '{}') || {}; } catch (e) {} log.push({ at: Date.now(), path: u.pathname, q: u.search, body }); });
  page.on('response', r => { if (/client-token-verify$/.test(new URL(r.url()).pathname)) log.push({ at: Date.now(), path: 'verified' }); });
  const all = f => log.filter(f);
  return { log, clear: () => { log.length = 0; }, all,
    cards: () => all(x => /\/calendar_posts$/.test(x.path)), trials: () => all(x => /\/trial-reels$/.test(x.path) && x.body.action === 'list'),
    flags: () => all(x => /\/syncview_runtime_flags$/.test(x.path) && /review_stage_client_pages/.test(x.q)), verified: () => (all(x => x.path === 'verified')[0] || {}).at };
}

(async () => {
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const part = async (name, fn, o) => {
    if (ONLY && !ONLY.split(',').includes(name)) return;
    console.log('--- ' + name + ' ---');
    const t = await F.open(browser, origin, Object.assign({ stage: 'client', flags: 'on', polish: true, linkedParts: true, mergeComments: true, nativeReceipts: true, project: true, width: 1440, height: 900 }, o));
    t.net = watch(t.page);
    t.go = async () => { await t.page.goto(url(origin), { waitUntil: 'domcontentloaded' }); await F.waitNew(t); };
    try { await fn(t); expect(!t.errors.length, name + ': no page errors (' + t.errors.join(' | ') + ')'); } finally { await t.ctx.close(); }
  };
  const slowCheck = (t, ms, answer) => t.page.route('**/functions/v1/client-token-verify', async r => {
    await sleep(ms);
    if (answer) await r.fulfill(answer); else await r.fallback();
  });
  try {
    await part('head', async t => {
      await slowCheck(t, 900);
      await t.go(); await sleep(1500);
      const ok = t.net.verified(), c = t.net.cards(), tr = t.net.trials(), f = t.net.flags();
      expect(f.length && f[0].at < ok - 500, 'head: the switches are asked while the link is being checked');
      expect(tr.length && tr[0].at < ok - 500, 'head: and so are the trial cards');
      expect(c.length && c[0].at >= ok - 20 && c[0].at - ok < 400, 'head: the cards are asked as soon as the link has passed, not before (' + (c[0] && c[0].at - ok) + ' ms after)');
      expect(c.length === 1 && tr.length === 1 && f.length === 1, 'head: each is asked once (' + [c.length, tr.length, f.length].join() + ')');
      // A refresh knows from the last visit that trials are on, so it does not wait for the switches to say so.
      t.net.clear(); await t.page.reload({ waitUntil: 'domcontentloaded' }); await F.waitNew(t); await sleep(500);
      const again = t.net.trials(), sw = t.net.flags();
      expect(again.length === 1 && sw.length && again[0].at - sw[0].at < 60, 'head: on a refresh the trial cards are asked with the switches (' + (again[0] && sw[0] && again[0].at - sw[0].at) + ' ms after)');
    }, { flagValues: { trial_reels_pages: { all: true } } });

    await part('trialsoff', async t => {
      await t.go(); await sleep(1200);
      expect(t.net.flags().length && !t.net.trials().length, 'trialsoff: where Trial reels is off the function is never asked (' + t.net.trials().length + ')');
    });

    await part('refused', async t => {
      await slowCheck(t, 50, { status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ ok: true, valid: false }) });
      await t.page.goto(url(origin), { waitUntil: 'domcontentloaded' }); await sleep(2500);
      expect(!t.net.cards().length, 'refused: a link that does not pass gets no cards');
    });

    await part('shape', async t => {
      await t.page.addInitScript(() => {
        window.__shapes = [];
        new MutationObserver(() => {
          const de = document.documentElement, view = document.querySelector('.sv-rs-boot-view');
          if (view && de.classList.contains('sv-rs-paint')) window.__shapes.push((de.getAttribute('data-rs-tab') || 'review') + ':' + getComputedStyle(view).display);
        }).observe(document, { childList: true, subtree: true });
      });
      await t.go(); await sleep(800);
      for (const view of ['organizer', 'month', 'week']) {
        await t.page.evaluate(v => window.onCalViewChange(v), view); await sleep(700);
        await t.page.reload({ waitUntil: 'domcontentloaded' });
        const shown = await t.page.evaluate(() => [...new Set(window.__shapes)].join());
        expect(shown === view + ':flex', 'shape: a refresh on ' + view + ' shows its own shape and no other (' + shown + ')');
        const gone = await until(() => t.page.evaluate(() => !(document.querySelector('.sv-rs-boot-view') || {}).offsetWidth), 10000);
        expect(gone, 'shape: ' + view + ': it goes when the page is drawn');
      }
    });

    await part('next', async t => {
      await t.go();
      const asked = () => t.net.all(x => /\/frameio-view$/.test(x.path)).length;
      const first = await until(() => asked() >= 1, 8000);
      expect(first && await until(() => asked() >= 2, 8000), 'next: the next waiting video is asked for while the first post is still open (' + asked() + ')');
      await sleep(2500);
      expect(asked() === 2, 'next: that one only, not the whole list (' + asked() + ')');
    });

    await part('move', async t => {
      await t.go(); await sleep(1200);
      t.state.writeDelay = 3000;
      const from = await step(t), t0 = Date.now();
      await inS(t.page, '#dec [data-ok="' + from + '"]').click();
      const moved = await until(async () => { const s = await step(t); return s && s !== from; }, 6000), took = Date.now() - t0;
      expect(moved && took < 1500 && card(t).video_status !== 'Approved', 'move: the next part is there before the server has answered (' + took + ' ms)');
      expect(await until(() => card(t).video_status === 'Approved', 12000), 'move: and the approval is saved');
    });

    await part('keys', async t => {
      await t.go(); await sleep(1200);
      const from = await step(t);
      await t.page.keyboard.press('Tab');
      await inS(t.page, '#dec [data-ok="' + from + '"]').focus();
      await t.page.keyboard.press('Enter');
      await until(async () => (await step(t)) !== from, 6000); await sleep(500);
      const on = await t.page.evaluate(() => { const a = document.getElementById('svReviewStage').shadowRoot.activeElement; return a ? a.id || a.className : ''; });
      expect(on === 'drow', 'keys: after Enter on Approve the focus waits on the row (' + on + ')');
      await t.page.keyboard.press('Enter'); await sleep(800);
      expect(card(t).graphic_status !== 'Approved' && card(t).caption_status !== 'Approved', 'keys: a second Enter answers nothing');
    });

    // The switches never answer and the cards are in first: the loader gives way to the review page by itself.
    await part('line', async t => {
      await t.go(); await sleep(800);
      let cut = 0;
      await t.page.route(u => /\/syncview_runtime_flags$/.test(u.pathname), async r => { cut++; await sleep(1800); await r.abort(); });
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      const there = await until(() => t.page.evaluate(() => { const h = document.getElementById('svReviewStage'), r = h && h.shadowRoot; return !!(r && !h.hidden && r.querySelector('.stp.on')); }), 20000);
      expect(cut > 0 && there, 'line: with no answer about the switches the review page comes by itself, with nothing pressed');
    });

    // A question closed with the mouse leaves nothing behind that answers the next question's keys.
    await part('question', async t => {
      await t.go(); await sleep(800);
      const ask = () => t.page.evaluate(() => showConfirm('Sure?', 'Really.', () => {}));
      const on = () => t.page.evaluate(() => (document.activeElement || {}).id || (document.activeElement || {}).textContent);
      await ask(); await t.page.locator('#confirmOverlay .brief-action-btn:not(.primary)').click();
      await ask();
      const from = await on(); await t.page.keyboard.press('Tab');
      expect(from === 'Cancel' && await on() === 'confirmYes', 'question: Tab goes from Cancel to Confirm after an earlier question was closed with the mouse (' + await on() + ')');
      await t.page.keyboard.press('Escape');
      expect(!await t.page.locator('#confirmOverlay.active').count(), 'question: Escape is Cancel');
    });
  } finally { await browser.close(); server.close(); }
  console.log(failures.length ? '\nclient-opening-browser: ' + failures.length + ' check(s) failed' : '\nclient-opening-browser: all checks passed');
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
