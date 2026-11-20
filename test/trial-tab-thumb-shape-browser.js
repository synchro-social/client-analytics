'use strict';
/*
 * Real-browser check that a trial card's picture keeps its shape on every version tab (Sidney, 20 Nov 2026: "when we
 * change version, for example A, B, C, the thumbnail preview is like full screen, doesn't have the correct aspect
 * ratio"). Another version's thumbnail was laid over the whole picture box and stretched to fill it, so a vertical
 * picture was cut to a wide strip; the card's own picture (Version A, and every normal card) is fitted whole.
 *
 * Fully offline, fictional data (test/helpers/trialcheck-lib.js). Version A uses the card's vertical picture, B has its
 * own vertical one (the same shape as the card's), C a 4:5 one, D a horizontal one. On each tab, at 1440 and 390:
 *   - exactly one picture shows, with its own width-to-height ratio, nothing cut, inside the picture box;
 *   - it is dressed like the card's own picture (rounded corners, fitted, never taller than a normal card's);
 *   - B, the same shape as the card's picture, sits exactly where the card's picture sits on Version A;
 *   - the picture box is the size a normal card gives that picture, and going back to A shows the card's picture again;
 *   - a click on a version's picture opens that version's picture full screen.
 * TRIAL_TABS_ENGINE=webkit runs it in WebKit; TRIAL_THUMB_SHOTS=<dir> saves screenshots.
 */
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const { staffEnv, seed, sleep, CORS } = require('./helpers/trialcheck-lib');

const ENGINE = String(process.env.TRIAL_TABS_ENGINE || 'chromium').trim();
const SHOTS = process.env.TRIAL_THUMB_SHOTS || '';

// A plain PNG of the asked size (two flat bands, so a cut picture is visible in a screenshot).
function png(w, h, rgb) {
  const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { const o = y * (w * 3 + 1); const edge = y < h * 0.12 || y > h * 0.88; for (let x = 0; x < w; x++) { const side = x < w * 0.08 || x > w * 0.92; const p = o + 1 + x * 3; raw[p] = edge || side ? 255 : rgb[0]; raw[p + 1] = edge || side ? 255 : rgb[1]; raw[p + 2] = edge || side ? 255 : rgb[2]; } }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const PICS = {
  card: { w: 360, h: 640, body: png(360, 640, [40, 90, 160]) },   // Version A: the card's own, vertical
  B: { w: 360, h: 640, body: png(360, 640, [160, 60, 60]) },      // vertical, the card's shape
  C: { w: 400, h: 500, body: png(400, 500, [60, 140, 80]) },      // 4:5
  D: { w: 640, h: 360, body: png(640, 360, [150, 110, 40]) },     // horizontal
};
const URL_OF = (k) => 'https://e.example/shape-' + k + '.png';

let passed = 0; const failures = [];
const ok = (cond, label, detail) => { if (cond) { passed++; console.log('  ok  ' + label + (detail ? ' (' + detail + ')' : '')); } else { failures.push(label); console.log('  FAIL ' + label + (detail ? ' (' + detail + ')' : '')); } };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

/* What the visible copy of the card's picture box shows right now. */
const look = (page) => page.evaluate(() => {
  const cards = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((c) => c.offsetParent);
  const card = cards[cards.length - 1];
  const box = card && card.querySelector('.cal-card-thumb');
  if (!box) return null;
  const r = (el) => { const b = el.getBoundingClientRect(); return { x: Math.round(b.left * 10) / 10, y: Math.round(b.top * 10) / 10, w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10 }; };
  const shown = [...box.querySelectorAll('img')].filter((i) => { const s = getComputedStyle(i); const b = i.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) > 0 && b.width > 1 && b.height > 1; });
  const sel = card.querySelector('.trl-tabs [aria-pressed="true"], .trl-tabs .is-on, .trl-tabs [aria-selected="true"]');
  return { box: r(box), tab: sel ? sel.textContent.trim() : '', tools: !!box.querySelector('.sv-phone-card-tools'),
    imgs: shown.map((i) => { const s = getComputedStyle(i); return { rect: r(i), src: (i.getAttribute('src') || '').replace(/[?#].*$/, '').split('/').pop(), nw: i.naturalWidth, nh: i.naturalHeight, fit: s.objectFit, radius: s.borderTopLeftRadius, cls: i.className }; }) };
});
const pick = async (page, letter) => {
  await page.evaluate((l) => {
    const cards = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((c) => c.offsetParent);
    const card = cards[cards.length - 1];
    const b = [...card.querySelectorAll('.trl-tabs button')].find((x) => x.textContent.trim() === l);
    if (b) b.click();
  }, letter);
  await sleep(500);
  await page.evaluate(() => Promise.all([...document.querySelectorAll('.cal-card[data-pid="p_t1"] .cal-card-thumb img')].map((i) => (i.complete ? null : new Promise((res) => { i.onload = i.onerror = res; setTimeout(res, 3000); })))));
  await sleep(150);
};

(async () => {
  let E;
  try { E = await staffEnv({ engine: ENGINE }); } catch (e) {
    if (ENGINE !== 'chromium' && process.env.TRIAL_TABS_REQUIRE_WEBKIT !== '1') { console.log('trial-tab-thumb-shape-browser: ' + ENGINE + ' is not installed here; skipped'); process.exit(0); }
    console.error('FAIL  ' + ENGINE + ' could not start: ' + String(e && e.message || e).split('\n')[0]); process.exit(1);
  }
  console.log('engine: ' + ENGINE);
  try {
    E.card.thumbnail_url = URL_OF('card');
    seed(E, ['A', 'B', 'C', 'D']);
    for (const l of ['B', 'C', 'D']) E.M.versions.find((v) => v.letter === l).thumbnail_url = URL_OF(l);
    await E.S.ctx.route('https://e.example/shape-*', (route) => {
      const k = (route.request().url().match(/shape-([A-Za-z]+)\.png/) || [])[1];
      return route.fulfill({ status: 200, contentType: 'image/png', headers: CORS, body: (PICS[k] || PICS.card).body });
    });
    if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

    for (const width of [1440, 390]) {
      const label = width + 'px ' + ENGINE;
      const page = await E.open(width, width === 390 ? 844 : 900);
      // The phone opens on the picture grid, which has no tabs: the list is where a card is worked on.
      if (width < 600) { const list = await page.$('[data-thumb-display="list"]'); if (list) { await list.click(); await sleep(900); } }
      await page.waitForSelector('.cal-card[data-pid="p_t1"] .trl-tabs', { timeout: 15000 });
      await pick(page, 'A');
      const base = await look(page);
      const b0 = base && base.imgs[0];
      ok(!!b0 && base.imgs.length === 1 && b0.nw === PICS.card.w, label + ': Version A shows the card\'s own picture, once', base ? base.imgs.length + ' shown, ' + (b0 ? b0.rect.w + 'x' + b0.rect.h : 'none') : 'no card');
      if (!b0) { await page.close(); continue; }
      ok(near(b0.rect.w / b0.rect.h, PICS.card.w / PICS.card.h, 0.01), label + ': Version A keeps the picture\'s shape (the reference)', (b0.rect.w / b0.rect.h).toFixed(3) + ' vs ' + (PICS.card.w / PICS.card.h).toFixed(3));
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, ENGINE + '-' + width + '-A.png') });

      for (const l of ['B', 'C', 'D']) {
        await pick(page, l);
        const s = await look(page);
        const want = PICS[l];
        const im = s && s.imgs[0];
        ok(!!im && s.imgs.length === 1 && im.src === 'shape-' + l + '.png', label + ': Version ' + l + ' shows one picture, its own', s ? s.imgs.map((i) => i.src).join(' + ') || 'none' : 'no card');
        if (!im) continue;
        const ratio = im.rect.w / im.rect.h, own = want.w / want.h;
        ok(near(ratio, own, own * 0.012), label + ': Version ' + l + '\'s picture keeps its own shape, nothing cut or stretched', 'shown ' + im.rect.w + 'x' + im.rect.h + ' = ' + ratio.toFixed(3) + ', picture ' + own.toFixed(3) + ', fit ' + im.fit);
        ok(im.rect.x >= s.box.x - 0.6 && im.rect.y >= s.box.y - 0.6 && im.rect.x + im.rect.w <= s.box.x + s.box.w + 0.6 && im.rect.y + im.rect.h <= s.box.y + s.box.h + 0.6, label + ': Version ' + l + '\'s picture is inside the picture box');
        ok(im.rect.h <= b0.rect.h + 0.6 && im.radius === b0.radius, label + ': Version ' + l + '\'s picture is dressed like the card\'s own (never taller, same corners)', im.rect.h + ' vs ' + b0.rect.h + ', corners ' + im.radius + ' vs ' + b0.radius);
        // Desktop: the box has one height. Staff phone: the box wraps the picture, so it follows this picture's height only.
        const boxH = base.tools ? base.box.h - b0.rect.h + im.rect.h : base.box.h;
        ok(near(s.box.w, base.box.w, 0.6) && near(s.box.h, boxH, 1), label + ': the picture box is the size a normal card gives this picture, on Version ' + l, s.box.w + 'x' + s.box.h + ' vs ' + base.box.w + 'x' + boxH);
        if (l === 'B') ok(near(im.rect.x - s.box.x, b0.rect.x - base.box.x, 0.6) && near(im.rect.y - s.box.y, b0.rect.y - base.box.y, 0.6) && near(im.rect.w, b0.rect.w, 0.6) && near(im.rect.h, b0.rect.h, 0.6),
          label + ': Version B (the card\'s shape) sits exactly where the card\'s picture sits on Version A', JSON.stringify(im.rect) + ' vs ' + JSON.stringify(b0.rect));
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, ENGINE + '-' + width + '-' + l + '.png') });
        if (l === 'C') {
          // Full screen opens the picture that is on show (it opened the card's own before, whatever the tab).
          await page.evaluate(() => { const cards = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((c) => c.offsetParent); const i = [...cards[cards.length - 1].querySelectorAll('.cal-card-thumb img')].find((x) => x.getBoundingClientRect().width > 1); if (i) i.click(); });
          await sleep(400);
          const big = await page.evaluate(() => { const o = document.getElementById('calLightbox'); const i = o && o.querySelector('img'); return { open: !!(o && o.classList.contains('open')), src: i ? (i.getAttribute('src') || '').replace(/[?#].*$/, '').split('/').pop() : '' }; });
          ok(big.open && big.src === 'shape-C.png', label + ': a click on Version C\'s picture opens Version C\'s picture full screen', big.open + ' ' + big.src);
          await page.evaluate(() => { if (typeof closeCalLightbox === 'function') closeCalLightbox(); });
          await sleep(200);
        }
      }
      await pick(page, 'A');
      const back = await look(page);
      ok(!!back && back.imgs.length === 1 && back.imgs[0].nw === PICS.card.w && near(back.imgs[0].rect.w, b0.rect.w, 0.6) && near(back.imgs[0].rect.h, b0.rect.h, 0.6), label + ': back on Version A the card\'s picture shows again, unchanged');
      const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      ok(!wide, label + ': no sideways scroll');
      await page.close();
    }
    ok(E.errors.length === 0, ENGINE + ': no page errors', E.errors.slice(0, 2).join(' | '));
  } catch (e) {
    failures.push('crashed'); console.log('  FAIL crashed: ' + String(e && e.stack || e).slice(0, 600));
  } finally {
    try { await E.S.close(); } catch (e) { /* closing is a courtesy */ }
  }
  console.log(`\ntrial-tab-thumb-shape-browser (${ENGINE}): ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})();
