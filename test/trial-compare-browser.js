'use strict';
/*
 * Real-browser check of Compare versions on a v2 trial card (Sidney's voice note and Juani's Slack note, 14 Dec 2026:
 * seeing and copying each version's caption and thumbnail one tab at a time is awkward). Fully offline, fictional data
 * (test/helpers/trialcheck-lib.js): four versions, B and C with their own caption and picture, D following Version A's
 * caption. At 1440 and 390, light and dark:
 *   - the small Compare icon sits on the trial strip's line (no added card height);
 *   - the panel shows every version side by side with its own picture, caption (D: Version A's) and three status bars;
 *   - Copy caption copies that version's caption (D copies Version A's), the CTA icon copies the call to action;
 *   - Full size opens that version's picture above the panel; Escape closes the picture first, then the panel;
 *   - no page errors, no sideways page scroll. TRIAL_COMPARE_SHOTS=<dir> saves screenshots.
 */
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const H = require('./helpers/trialcheck-lib');
const SHOTS = process.env.TRIAL_COMPARE_SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
// A plain vertical PNG in one colour per version (so a wrong picture is visible in a screenshot).
function png(w, h, rgb) {
  const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { const o = y * (w * 3 + 1); for (let x = 0; x < w; x++) { const p = o + 1 + x * 3; raw[p] = rgb[0]; raw[p + 1] = rgb[1]; raw[p + 2] = rgb[2]; } }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const PICS = { A: png(90, 160, [52, 70, 92]), B: png(90, 160, [120, 60, 60]), C: png(90, 160, [50, 110, 70]), D: png(90, 160, [80, 70, 120]) };
async function setup() {
  const E = await H.staffEnv({});
  E.card.thumbnail_url = 'https://e.example/mk-A.png';
  E.card.caption = "Most people think the problem is waking up early. It isn't. It's what you do in the first 10 minutes.\n\nSave this for tomorrow morning.";
  E.card.cta = "Comment RESET and I'll send you the checklist";
  H.seed(E, ['A', 'B', 'C', 'D']);
  const v = (l) => E.M.versions.find((x) => x.letter === l);
  for (const l of ['B', 'C', 'D']) v(l).thumbnail_url = 'https://e.example/mk-' + l + '.png';
  v('B').caption = "Waking up at 6am didn't fix my mornings. This did.\n\nTry 10 minutes without your phone this week.";
  v('C').caption = "If your mornings feel heavy, it's not a discipline problem.";
  v('B').cta = 'Comment RESET for the checklist';
  await E.S.ctx.route('https://e.example/mk-*', (route) => {
    const k = (route.request().url().match(/mk-([A-D])\.png/) || [])[1];
    return route.fulfill({ status: 200, contentType: 'image/png', headers: H.CORS, body: PICS[k || 'A'] });
  });
  return { E, H, v };
}
const shot = (el, name) => (SHOTS ? el.screenshot({ path: path.join(SHOTS, name) }) : null);
let fails = 0, passed = 0;
const ok = (c, m) => { console.log((c ? '  ok  ' : '  FAIL ') + m); if (c) passed++; else fails++; };
async function run(width, height, theme) {
  const { E, H, v } = await setup();
  const now = new Date().toISOString();
  const okp = (o) => Object.assign(E.R.V.emptyPart(), o);
  v('B').parts = { video: okp({ smm_ok_at: now, kasper_ok_at: now }), thumbnail: okp({ smm_ok_at: now }), caption: okp({ smm_ok_at: now, kasper_ok_at: now }) };
  v('C').parts = { video: okp({ smm_ok_at: now }), thumbnail: okp({}), caption: okp({}) };
  await E.S.ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  const page = await E.open(width, height);
  const tag = theme + '-' + (width >= 600 ? 'desktop' : 'phone');
  if (width < 600) { const list = await page.$('[data-thumb-display="list"]'); if (list) { await list.click(); await H.sleep(900); } }
  if (theme === 'dark') { await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark')); await H.sleep(300); }
  await page.waitForSelector('.cal-card[data-pid="p_t1"] .trl-cmp-open', { timeout: 20000 });
  const card = await page.evaluateHandle(() => [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((x) => x.offsetParent).pop());
  const strip = await page.evaluate((c) => { const t = c.querySelector('.trl-strip-top'); const b = c.querySelector('.trl-cmp-open').getBoundingClientRect(), s = c.querySelector('.trl-setall'); return { oneLine: s ? Math.abs(s.getBoundingClientRect().top - b.top) < 4 : true, h: Math.round(t.getBoundingClientRect().height) }; }, card);
  ok(strip.oneLine, tag + ': the Compare icon sits on the same line as Set all (strip ' + strip.h + 'px)');
  if (width >= 600) await shot(card.asElement(), tag + '-1-button.png');
  else { await page.evaluate((c) => c.querySelector('.trl-cmp-open').scrollIntoView({ block: 'center' }), card); await H.sleep(300); await shot(page, tag + '-1-button.png'); }
  await page.evaluate((c) => c.querySelector('.trl-cmp-open').click(), card);
  await H.sleep(700);
  await page.evaluate(() => Promise.all([...document.querySelectorAll('#trlCmpOverlay img')].map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; setTimeout(r, 3000); })))));
  const info = await page.evaluate(() => {
    const o = document.getElementById('trlCmpOverlay');
    const cols = [...o.querySelectorAll('.trl-cmp-col')];
    return { open: o.classList.contains('open'), n: cols.length, heads: cols.map((c) => c.querySelector('.trl-cmp-h').innerText.replace(/\s+/g, ' ')), imgs: cols.map((c) => (c.querySelector('.trl-cmp-pic img') || {}).src || ''), caps: cols.map((c) => c.querySelector('.trl-cmp-text').innerText.slice(0, 30)), bars: cols.map((c) => c.querySelectorAll('.trl-part').length), wide: document.documentElement.scrollWidth > innerWidth + 1 };
  });
  ok(info.open && info.n === 4, tag + ': the panel opens with 4 versions');
  console.log('    ', JSON.stringify(info.heads));
  ok(info.imgs.every((s, i) => s.includes('mk-' + 'ABCD'[i])), tag + ': each version shows its own picture');
  ok(info.caps[0].startsWith('Most people') && info.caps[1].startsWith('Waking up') && info.caps[2].startsWith('If your mornings') && info.caps[3].startsWith('Most people'), tag + ': captions: A, B, C own; D follows A ' + JSON.stringify(info.caps));
  ok(info.bars.every((n) => n === 3), tag + ': three status bars per version');
  ok(!info.wide, tag + ': no sideways page scroll');
  // Copy B's caption.
  await page.evaluate(() => document.querySelectorAll('#trlCmpOverlay .trl-cmp-k .trl-cmp-copy')[1].click());
  await H.sleep(300);
  const cb = await page.evaluate(() => navigator.clipboard.readText().catch((e) => 'ERR ' + e.message));
  ok(cb.startsWith("Waking up at 6am didn't fix my mornings."), tag + ': Copy caption puts Version B\'s caption on the clipboard');
  await shot(page, tag + '-2-panel.png');
  await page.evaluate(() => document.querySelectorAll('#trlCmpOverlay .trl-cmp-k .trl-cmp-copy')[3].click());
  await H.sleep(300);
  const cd = await page.evaluate(() => navigator.clipboard.readText().catch((e) => 'ERR ' + e.message));
  ok(cd.startsWith('Most people think'), tag + ': Version D copies Version A\'s caption (the one it uses)');
  await page.evaluate(() => document.querySelector('#trlCmpOverlay .trl-cmp-copy-ic').click());
  await H.sleep(300);
  ok((await page.evaluate(() => navigator.clipboard.readText())).startsWith("Comment RESET and I'll"), tag + ': the CTA copy icon copies the call to action');
  if (width < 600) {
    await page.evaluate(() => { const r = document.querySelector('.trl-cmp-row'); r.scrollLeft = r.querySelector('.trl-cmp-col').getBoundingClientRect().width + 14; });
    await H.sleep(400);
    await shot(page, tag + '-3-swiped.png');
  } else {
    await page.evaluate(() => { document.querySelector('.trl-cmp-row').scrollTop = 9999; });
    await H.sleep(200);
    await shot(page, tag + '-3-scrolled.png');
  }
  // Full size opens the lightbox above the panel; Escape closes it first, then the panel.
  await page.evaluate(() => document.querySelectorAll('#trlCmpOverlay .trl-cmp-zoom')[2].click());
  await H.sleep(400);
  const lb = await page.evaluate(() => { const o = document.getElementById('calLightbox'); const i = o && o.querySelector('img'); return { open: !!(o && o.classList.contains('open')), src: i ? i.getAttribute('src') : '', z: o ? +getComputedStyle(o).zIndex : 0 }; });
  ok(lb.open && /mk-C/.test(lb.src) && lb.z > 270, tag + ': Full size opens Version C\'s picture above the panel');
  if (width >= 600) await shot(page, tag + '-4-fullsize.png');
  await page.keyboard.press('Escape'); await H.sleep(300);
  const st1 = await page.evaluate(() => ({ lb: document.getElementById('calLightbox').classList.contains('open'), p: document.getElementById('trlCmpOverlay').classList.contains('open') }));
  ok(!st1.lb && st1.p, tag + ': Escape closes the full size picture first, the panel stays');
  await page.keyboard.press('Escape'); await H.sleep(300);
  ok(!(await page.evaluate(() => document.getElementById('trlCmpOverlay').classList.contains('open'))), tag + ': a second Escape closes the panel');
  ok(E.errors.length === 0, tag + ': no page errors ' + E.errors.slice(0, 2).join(' | '));
  await E.S.close();
}
(async () => {
  for (const t of ['light', 'dark']) { await run(1440, 1000, t); await run(390, 844, t); }
  console.log('\ntrial-compare-browser: ' + passed + ' passed, ' + fails + ' failed');
  process.exit(fails ? 1 : 0);
})();
