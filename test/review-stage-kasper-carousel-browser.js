'use strict';
/*
 * A CAROUSEL ON KASPER'S BOARD SAYS SO, AND OPENS IN DRIVE FROM THE CARD (Kasper's Loom, 11 Nov 2026).
 *
 * A carousel card (its thumbnail is a Google Drive folder of images, no video) showed on Kasper's review board as one
 * picture labelled "Thumbnail". Its folder was only reachable by opening the picture full screen and pressing
 * "Open in Drive" there. The Calendar card and the client link already carry a "Carousel · N images" + "Open in Drive"
 * row (191); the board now does too.
 *
 * In a real browser, fully offline (the review-stage fixture), Kasper's board in both layouts, it asserts:
 *   - the carousel's picture is labelled "Carousel", not "Thumbnail";
 *   - the row shows "Carousel · 3 images" and an "Open in Drive" link to the card's folder, inside the picture;
 *   - pressing "Open in Drive" opens the folder in a new tab and does not open the full-screen viewer;
 *   - a card with an ordinary thumbnail keeps "Thumbnail" and gets no row.
 * Fails on main.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, STAFF, open, sleep } = require('./fixtures/review-stage-fixture.js');

const FOLDER = 'https://drive.google.com/drive/folders/SYNTHETICCAROUSELFOLDER01?usp=drive_link';
const FILE = 'SYNTHFILEKASPERCAROUSEL1';
const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
// A 4:5 slide (1080x1350 is the usual carousel shape), so a 9:16 frame would crop it.
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000"><rect width="800" height="1000" fill="#555"/><rect x="0" y="0" width="800" height="40" fill="#e33"/><rect x="0" y="960" width="800" height="40" fill="#e33"/><rect x="0" y="0" width="40" height="1000" fill="#3e3"/><rect x="760" y="0" width="40" height="1000" fill="#3e3"/><text x="400" y="520" font-size="90" text-anchor="middle" fill="#fff">Slide 1</text></svg>';

async function openBoard(browser, origin, layout2) {
  const t = await open(browser, origin, { stage: 'kasper', flags: 'on', staff: STAFF, layout2, linkedParts: true, nativeReceipts: true });
  const car = t.state.cards.find(c => c.id === 'rs1');
  car.asset_url = ''; car.thumbnail_url = FOLDER; car.name = 'Fixture photo carousel';
  // Like the live carousel cards: no video part, the picture waiting on Kasper. The second card keeps a plain picture.
  car.video_status = 'In Progress'; car.graphic_status = 'Kasper Approval';
  const plain = t.state.cards.find(c => c.id === 'rs2');
  plain.graphic_status = 'Kasper Approval';
  t.previews = 0;
  await t.page.route('**/functions/v1/thumbnail-folder-resolve', route => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: '' });
    t.previews++;
    return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify({ ok: true, enabled: true, state: 'ok', count: 3, has_video: false, first_file_id: FILE }) });
  });
  await t.page.route('https://drive.google.com/thumbnail**', route => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: svg }));
  await t.ctx.route('https://drive.google.com/drive/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Drive</title>' }));
  await t.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
  await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([name]); } catch (e) {} navTo('kasper'); }, CLIENT);
  await t.page.waitForFunction(() => { const h = document.getElementById('svReviewStage'); return !!(h && h.shadowRoot && h.shadowRoot.querySelector('.stp, .pn')); }, null, { timeout: 30000 });
  await sleep(1200);
  return t;
}
const R = (page, fn, arg) => page.evaluate(([src, a]) => { const r = document.getElementById('svReviewStage').shadowRoot; return (0, eval)('(' + src + ')')(r, a); }, [fn.toString(), arg]);
async function showCard(t, id, layout2) {
  await R(t.page, (r, cid) => { const el = r.querySelector('[data-id="' + cid + '"]'); if (el) el.click(); }, id);
  await sleep(900);
  if (!layout2) { await R(t.page, r => { const b = r.querySelector('.stp[data-step="graphic"]'); if (b) b.click(); }); await sleep(900); }
}
const look = page => R(page, r => {
  const bt = r.getElementById('bigthumb');
  if (!bt) return null;
  const pill = bt.querySelector(':scope > .mpill');
  const row = bt.querySelector(':scope > .sv-car-bdg');
  const a = row && row.querySelector('a.is-open');
  const b = bt.getBoundingClientRect(), ab = a ? a.getBoundingClientRect() : null;
  return {
    label: pill ? pill.textContent.trim() : '',
    row: row ? row.textContent.replace(/\s+/g, ' ').trim() : '',
    count: row ? (row.querySelector('.sv-car-pill.is-count') || {}).dataset?.tip || '' : '',
    href: a ? a.getAttribute('href') : '',
    target: a ? a.getAttribute('target') : '',
    visible: !!(ab && ab.width > 0 && ab.height > 0 && getComputedStyle(a).visibility !== 'hidden'),
    inside: !!(ab && ab.left >= b.left - 0.5 && ab.right <= b.right + 0.5 && ab.top >= b.top - 0.5 && ab.bottom <= b.bottom + 0.5),
    clickable: !!(a && getComputedStyle(a).pointerEvents !== 'none'),
  };
});

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    for (const layout2 of [true, false]) {
      const L = layout2 ? 'layout 2' : 'layout 1';
      console.log('--- Kasper, ' + L + ' ---');
      const t = await openBoard(browser, origin, layout2);
      await showCard(t, 'rs1', layout2);
      let m = null;
      for (let i = 0; i < 30; i++) { m = await look(t.page); if (m && m.row) break; await sleep(200); }
      expect(t.previews >= 1, L + ': the folder was read through thumbnail-folder-resolve (' + t.previews + ')');
      expect(m && m.label === 'Carousel', L + ': the carousel picture is labelled "Carousel" (' + (m && m.label) + ')');
      expect(m && m.count === 'Carousel · 3 images', L + ': the row says "Carousel · 3 images" (' + (m && m.count) + ')');
      expect(m && m.href === FOLDER && m.target === '_blank', L + ': "Open in Drive" links to the card\'s folder in a new tab (' + (m && m.href) + ')');
      expect(m && m.visible && m.inside && m.clickable, L + ': "Open in Drive" is visible, pressable and inside the picture');
      if (m && m.href) {
        const popup = t.page.context().waitForEvent('page', { timeout: 8000 }).catch(() => null);
        await t.page.evaluate(() => { const a = document.getElementById('svReviewStage').shadowRoot.querySelector('#bigthumb .sv-car-pill.is-open'); const b = a.getBoundingClientRect(); window.__carPt = [b.left + b.width / 2, b.top + b.height / 2]; });
        const pt = await t.page.evaluate(() => window.__carPt);
        await t.page.mouse.click(pt[0], pt[1]);
        const p = await popup;
        expect(!!p && /SYNTHETICCAROUSELFOLDER01/.test(p.url()), L + ': pressing it opens the folder in a new tab (' + (p && p.url()) + ')');
        if (p) await p.close();
        await sleep(400);
        const zoomOpen = await t.page.evaluate(() => { const v = document.querySelector('.sv-tz'); return !!(v && !v.hidden && getComputedStyle(v).display !== 'none'); });
        expect(!zoomOpen, L + ': pressing it does not open the full-screen viewer');
      }
      // The stage frame has the picture's own 4:5 shape, and the picture is not cropped.
      const shape = await R(t.page, r => { const bt = r.getElementById('bigthumb'), im = r.getElementById('bigthumbImg'); const b = bt.getBoundingClientRect(); return { frame: b.width / b.height, pic: im.naturalWidth / im.naturalHeight, w: b.width, h: b.height }; });
      expect(shape && Math.abs(shape.frame - 0.8) < 0.02 && Math.abs(shape.pic - 0.8) < 0.01 && shape.w > 120, L + ': the stage frame matches the 4:5 picture, nothing cropped (frame ' + (shape && shape.frame.toFixed(3)) + ', ' + Math.round(shape && shape.w) + 'x' + Math.round(shape && shape.h) + ')');
      // Full screen: the picture fits inside about 80% of the window, not the whole window.
      await R(t.page, r => r.getElementById('bigthumbImg').click());
      await t.page.waitForSelector('.sv-tz.open .sv-tz-img', { timeout: 5000 }).catch(() => {});
      await sleep(500);
      const z = await t.page.evaluate(() => { const i = document.querySelector('.sv-tz.open .sv-tz-img'); if (!i) return null; const b = i.getBoundingClientRect(); return { w: b.width, h: b.height, vw: innerWidth, vh: innerHeight }; });
      expect(z && z.h <= z.vh * 0.8 + 1 && z.w <= z.vw * 0.8 + 1 && z.h >= z.vh * 0.78, L + ': full screen shows the picture at about 80% of the window (' + (z && Math.round(z.w) + 'x' + Math.round(z.h) + ' of ' + z.vw + 'x' + z.vh) + ')');
      if (process.env.KASPER_CAROUSEL_SHOTS) await t.page.screenshot({ path: process.env.KASPER_CAROUSEL_SHOTS + '/kasper-carousel-zoom-' + (layout2 ? 'l2' : 'l1') + '.png' });
      await t.page.keyboard.press('Escape');
      await sleep(400);
      if (process.env.KASPER_CAROUSEL_SHOTS) await t.page.screenshot({ path: process.env.KASPER_CAROUSEL_SHOTS + '/kasper-carousel-' + (layout2 ? 'l2' : 'l1') + '.png' });
      // An ordinary picture keeps its old label and gets no row.
      await t.page.keyboard.press('Escape').catch(() => {});
      await showCard(t, 'rs2', layout2);
      const n = await look(t.page);
      expect(n && n.label === 'Thumbnail' && !n.row, L + ': an ordinary thumbnail keeps "Thumbnail" and no carousel row (' + (n && n.label) + ', "' + (n && n.row) + '")');
      expect(!t.errors.length, L + ': no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  if (failures.length) { console.error('\n' + failures.length + ' failure(s)'); process.exit(1); }
  console.log('\nreview-stage-kasper-carousel-browser: a carousel on Kasper\'s board says "Carousel" and opens in Drive from the card');
})().catch(e => { console.error(e); process.exit(1); });
