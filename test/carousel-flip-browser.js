'use strict';
/*
 * A POST WITH SEVERAL PICTURES IS FLIPPED THROUGH ON THE PAGE (Sidney, 22 Dec 2026, OPEN_REPAIRS 876).
 *
 * A carousel (its thumbnail is a Google Drive folder of images) showed its first picture only; the others took a trip to
 * Drive. In a real browser, fully offline (the review-stage fixture), on the client's review page, it asserts:
 *   - an arrow on each side (none where there is nothing that way), "2 of 5", the arrow keys, and a swipe on a phone;
 *   - the next picture was fetched ahead: a press asks the server for nothing it has to wait for;
 *   - the frame keeps its size, a fast run of presses ends on the right picture, the keyboard stays on a live arrow;
 *   - full screen opens on the picture that was pressed, flips too, and leaves the page on the last one;
 *   - what is being typed stays, Approve still approves the thumbnail only, another post starts at its first picture;
 *   - a press before the list is here waits on a skeleton; no list, or one picture: the page as it was, no arrows.
 * CAROUSEL_FLIP_SHOTS=<dir> saves pictures. PHONE and DESKTOP parts can run alone: CAROUSEL_FLIP_PART=desktop|slow|phone.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, TOKEN, open, waitNew, inS, sleep } = require('./fixtures/review-stage-fixture.js');

const FOLDER = 'https://drive.google.com/drive/folders/SYNTHETICFLIPFOLDER000001?usp=drive_link';
const SINGLE = 'https://drive.google.com/drive/folders/SYNTHETICONEPICTURE000001';
const IDS = [1, 2, 3, 4, 5].map(n => 'SYNTHFLIPPICTURE000' + n);
const SHOTS = process.env.CAROUSEL_FLIP_SHOTS || '';
const PART = process.env.CAROUSEL_FLIP_PART || '';
const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

const WORDS = [['5 small habits', 'for a calmer week'], ['Drink water', 'before the coffee'], ['Walk for ten', 'minutes at noon'], ['Write one line', 'before bed'], ['Say no', 'to one thing']];
const TONES = [['#2f4858', '#86bbd8'], ['#33658a', '#cfe3ee'], ['#5b7553', '#d9e5c9'], ['#8a5a44', '#f0d9c4'], ['#4a3f6b', '#d8cff0']];
// The fourth slide is wide, so the frame has to take another shape for it.
function slide(i) {
  const [a, b] = TONES[i], [w, h] = i === 3 ? [1350, 1080] : [1080, 1350];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${b}"/><circle cx="${w * .82}" cy="${h * .2}" r="${w * .3}" fill="${a}" opacity=".22"/><circle cx="${w * .12}" cy="${h * .9}" r="${w * .36}" fill="${a}" opacity=".16"/>`
    + `<g font-family="Georgia,serif" fill="${a}"><text x="96" y="${h * .47}" font-size="118" font-weight="700">${WORDS[i][0]}</text><text x="96" y="${h * .47 + 118}" font-size="92">${WORDS[i][1]}</text></g><rect x="96" y="${h * .47 - 190}" width="110" height="12" fill="${a}"/></svg>`;
}

async function start(browser, origin, opt) {
  const t = await open(browser, origin, Object.assign({ stage: 'client', flags: 'on', polish: true, width: 1440, linkedParts: true, nativeReceipts: true }, opt));
  const car = t.state.cards.find(c => c.id === 'rs1');
  Object.assign(car, { asset_url: '', thumbnail_url: opt.folder || FOLDER, name: 'Five habits for a calmer week', video_status: 'N/A', video_deliverable_id: '',
    caption: 'Five small habits that make a week feel lighter. Pick one and start tonight.' });
  t.asks = []; t.pics = [];
  await t.page.route('**/functions/v1/thumbnail-folder-resolve', async route => {
    const r = route.request(), headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers, body: '' });
    const body = r.postDataJSON(), n = body.folder_url === SINGLE ? 1 : IDS.length;
    t.asks.push(body);
    if (body.list && opt.listDelay) await sleep(opt.listDelay);
    if (body.list && opt.listFails) return route.fulfill({ status: 500, headers, json: { ok: false } });
    return route.fulfill({ headers, json: Object.assign({ ok: true, enabled: true, state: 'ok', count: n, has_video: false, first_file_id: IDS[0] }, body.list ? { file_ids: IDS.slice(0, n) } : {}) });
  });
  await t.page.route('https://drive.google.com/thumbnail**', async route => {
    const id = new URL(route.request().url()).searchParams.get('id');
    t.pics.push(route.request().url());
    if (opt.picDelay) await sleep(opt.picDelay);
    route.fulfill({ status: 200, contentType: 'image/svg+xml', headers: { 'cache-control': 'max-age=600' }, body: slide(IDS.indexOf(id)) }).catch(() => {});
  });
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', tab: 'review', t: TOKEN }), { waitUntil: 'domcontentloaded' });
  await waitNew(t);
  await inS(t.page, '#bigthumb .sv-car-bdg').waitFor({ timeout: 15000 });
  return t;
}
// What the stage shows now.
const now = page => page.evaluate(() => {
  const r = document.getElementById('svReviewStage').shadowRoot, bt = r.getElementById('bigthumb'), img = r.getElementById('bigthumbImg');
  const q = s => bt.querySelector(':scope > ' + s), b = bt.getBoundingClientRect();
  const seen = n => !!n && !n.hidden && n.getBoundingClientRect().width > 0;
  const inside = n => { if (!seen(n)) return true; const x = n.getBoundingClientRect(); return x.left >= b.left && x.right <= b.right && x.top >= b.top && x.bottom <= b.bottom; };
  const card = r.getElementById('view').getBoundingClientRect(), beside = n => { if (!seen(n)) return true; const x = n.getBoundingClientRect(); return (x.right <= b.left || x.left >= b.right) && x.left >= card.left && x.right <= card.right; };
  const go = [...bt.querySelectorAll('.sv-car-go')], on = r.activeElement;
  return { n: Number((img.getAttribute('src') || '').match(/PICTURE000(\d)/)?.[1] || 0), drawn: img.complete && img.naturalWidth > 0 && getComputedStyle(img).opacity === '1', loading: bt.classList.contains('loading'),
    tip: q('.sv-car-bdg .is-count')?.dataset.tip || bt.querySelector('.is-count')?.dataset.tip || '', prev: seen(q('.sv-car-go.is-prev')), next: seen(q('.sv-car-go.is-next')), inside: go.every(inside), beside: go.every(beside),
    w: Math.round(b.width), h: Math.round(b.height), on: on ? on.className || on.id : '', step: r.querySelector('.stp.on, .stp[aria-current], .stp[aria-selected="true"]')?.dataset.step || '' };
});
async function until(page, test, ms = 5000) { let s; for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) { s = await now(page); if (test(s)) return s; } return s; }
const at = (page, n) => until(page, s => s.n === n && s.drawn && s.tip === 'Carousel · ' + n + ' of 5');
const go = (page, which) => inS(page, '#bigthumb .sv-car-go.is-' + which);

async function desktop(browser, origin) {
  const t = await start(browser, origin, {}), page = t.page;
  let s = await at(page, 1);
  expect(s.n === 1 && s.tip === 'Carousel · 1 of 5' && !s.prev && s.next, 'the first picture says "1 of 5" and only offers the next one (' + JSON.stringify(s) + ')');
  expect(t.asks.filter(a => a.list).length === 1 && t.asks.every(a => a.action === 'folder_preview'), 'the list of pictures is asked for once');
  await sleep(500);
  expect(t.pics.some(u => u.includes(IDS[1])) && t.pics.some(u => u.includes(IDS[2])) && !t.pics.some(u => u.includes(IDS[4])), 'the next two pictures are fetched ahead, not the whole folder');
  if (SHOTS) await page.screenshot({ path: SHOTS + '/flip-desktop-1.png' });
  const size = [s.w, s.h];
  const took = await page.evaluate(() => new Promise(done => {
    const r = document.getElementById('svReviewStage').shadowRoot, img = r.getElementById('bigthumbImg'), t0 = performance.now();
    const look = () => /PICTURE0002/.test(img.currentSrc) && img.complete && !r.getElementById('bigthumb').classList.contains('loading') ? done(performance.now() - t0) : performance.now() - t0 > 4000 ? done(4000) : requestAnimationFrame(look);
    r.querySelector('#bigthumb .sv-car-go.is-next').click();
    look();
  }));
  s = await at(page, 2);
  expect(s.n === 2 && s.prev && s.next && s.beside, 'the arrow shows the second picture, both arrows beside it, covering nothing (' + JSON.stringify(s) + ')');
  expect(took < 150, 'and it is there at once (' + Math.round(took) + ' ms)');
  expect(s.w === size[0] && s.h === size[1], 'the frame keeps its size (' + size + ' to ' + [s.w, s.h] + ')');
  expect(!await page.locator('.sv-tz.open').count(), 'pressing an arrow does not open full screen');
  if (SHOTS) await page.screenshot({ path: SHOTS + '/flip-desktop-2.png' });

  // A window with no room beside the picture: the arrows sit on its edge.
  await page.setViewportSize({ width: 900, height: 1000 }); await sleep(400);
  s = await now(page);
  expect(s.inside && s.next, 'without room beside the picture the arrows sit on it (' + s.w + ' px wide)');
  await page.setViewportSize({ width: 1440, height: 900 }); await sleep(400);

  // The keys, from the arrow that was pressed. The fourth picture is wide.
  await go(page, 'next').press('Enter');
  await at(page, 3);
  await page.keyboard.press('ArrowRight');
  s = await at(page, 4);
  await sleep(200); s = await now(page);
  expect(s.n === 4 && Math.abs(s.w / s.h - 1.25) < 0.03 && s.beside, 'the arrow key goes on, and a wide picture gets a wide frame (' + s.w + 'x' + s.h + ')');
  await page.keyboard.press('ArrowRight');
  s = await at(page, 5);
  expect(s.n === 5 && s.prev && !s.next && /is-prev/.test(s.on), 'the last picture offers no next one, and the keyboard is on the other arrow (' + s.on + ')');

  // Full screen: the picture that was pressed, flipping, and back.
  await inS(page, '#bigthumbImg').click();
  const big = () => page.evaluate(() => { const o = document.querySelector('.sv-tz.open'); return o ? { n: Number(o.querySelector('.sv-tz-img').src.match(/PICTURE000(\d)/)?.[1]), words: o.querySelector('.sv-tz-n')?.textContent || '', sharp: /w2400/.test(o.querySelector('.sv-tz-img').src),
    next: !!o.querySelector('.sv-car-go.is-next:not([hidden])'), prev: !!o.querySelector('.sv-car-go.is-prev:not([hidden])') } : null; });
  await page.locator('.sv-tz.open').waitFor();
  let z = await big();
  expect(z.n === 5 && z.words === '5 of 5' && z.prev && !z.next, 'full screen opens on the picture that was pressed (' + JSON.stringify(z) + ')');
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft');
  await sleep(500); z = await big();
  expect(z.n === 3 && z.words === '3 of 5' && z.sharp && z.prev && z.next, 'the arrow keys flip in full screen, and the sharp picture follows (' + JSON.stringify(z) + ')');
  if (SHOTS) await page.screenshot({ path: SHOTS + '/flip-desktop-full.png' });
  await page.locator('.sv-tz.open .sv-car-go.is-prev').click();
  await sleep(300); z = await big();
  expect(z && z.n === 2, 'and so do its arrows, without closing it');
  await page.keyboard.press('Escape');
  s = await at(page, 2);
  expect(s.n === 2 && !await page.locator('.sv-tz.open').count() && !await page.locator('.sv-tz .sv-car-go, .sv-tz-n').count(), 'Escape leaves the page on the picture that was looked at last');

  // Fast presses, then the first picture's left key goes where it always went.
  for (let i = 0; i < 3; i++) await go(page, 'next').click({ force: true });
  s = await at(page, 5);
  expect(s.n === 5, 'three quick presses land three pictures on');
  // The fourth picture is wide, so its arrow moves away from under a mouse that stays where it was.
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft');
  await at(page, 3);
  const spot = await go(page, 'next').boundingBox();
  await page.mouse.move(spot.x + spot.width / 2, spot.y + spot.height / 2);
  await page.mouse.down(); await page.mouse.up();
  await at(page, 4);
  const moved = (await go(page, 'next').boundingBox()).x - spot.x;
  await page.mouse.down(); await page.mouse.up();
  s = await at(page, 5);
  expect(moved > 36 && s.n === 5 && !await page.locator('.sv-tz.open').count(), 'a second quick press with the mouse still flips again, though the arrow moved away and the picture is under it now');
  await sleep(750);
  await inS(page, '#bigthumbImg').click();
  await page.locator('.sv-tz.open').waitFor();
  await page.keyboard.press('Escape');
  expect(!await page.locator('.sv-tz.open').count(), 'a later press on the picture opens it full screen, as always');
  // Words being typed stay, with the keyboard still in their box.
  await inS(page, '#drow [data-chg]').first().click();
  await inS(page, '#ta').fill('Fixture words that stay.');
  await go(page, 'prev').click();
  s = await at(page, 4);
  expect(await inS(page, '#ta').inputValue() === 'Fixture words that stay.' && s.n === 4, 'flipping keeps the words that are being typed');
  await inS(page, '#ta').focus(); await page.keyboard.press('ArrowLeft'); await sleep(150);
  expect((await now(page)).n === 4, 'an arrow key inside the text box moves the text cursor, not the picture');
  await inS(page, '#ta').fill(''); await page.keyboard.press('Escape'); await sleep(200);

  // Approve, on the fourth picture, is still the thumbnail's own answer.
  await inS(page, '[data-ok="graphic"]').first().click();
  const card = t.state.cards.find(c => c.id === 'rs1');
  for (let i = 0; i < 60 && card.graphic_status !== 'Approved'; i++) await sleep(50);
  expect(card.graphic_status === 'Approved' && card.caption_status === 'Client Approval', 'Approve approves the thumbnail and nothing else (' + card.graphic_status + ', ' + card.caption_status + ')');

  // Another post and back: the first picture again.
  const pick = async id => { await page.evaluate(id => { const r = document.getElementById('svReviewStage').shadowRoot; r.querySelector('[data-id="' + id + '"]').click(); }, id); await sleep(500); };
  await pick('rs2');
  expect(!await inS(page, '#bigthumb .sv-car-go').count() || !(await now(page)).next, 'an ordinary thumbnail has no arrows');
  await pick('rs1');
  await inS(page, '.stp[data-step="graphic"]').click();
  s = await at(page, 1);
  expect(s.n === 1 && !s.prev, 'coming back to the post starts at its first picture (' + s.tip + ')');
  expect(!t.errors.length, 'no page errors (' + t.errors.join(' | ') + ')');
  await t.ctx.close();
}

async function slow(browser, origin) {
  let t = await start(browser, origin, { listDelay: 1500 }), s = await until(t.page, x => x.n === 1 && x.drawn && x.next);
  expect(s.next && s.tip === 'Carousel · 1 of 5', 'the arrow is there before the list is');
  await go(t.page, 'next').click();
  s = await now(t.page);
  expect(s.loading && s.tip === 'Carousel · 2 of 5', 'a press before the list is here waits on the skeleton (' + JSON.stringify(s) + ')');
  s = await at(t.page, 2);
  expect(s.n === 2 && s.drawn && !s.loading, 'and shows the second picture when the list comes');
  await t.ctx.close();

  t = await start(browser, origin, { listFails: true });
  s = await until(t.page, x => x.tip === 'Carousel · 5 images' && x.drawn);
  expect(s.tip === 'Carousel · 5 images' && s.n === 1 && !s.next && !s.prev, 'without a list the page is as it was: the first picture, the count, no arrows (' + JSON.stringify(s) + ')');
  expect(await inS(t.page, '#bigthumb a.is-open').getAttribute('href') === FOLDER, 'and still opens the folder in Drive');
  await t.ctx.close();

  t = await start(browser, origin, { folder: SINGLE });
  s = await until(t.page, x => x.drawn);
  expect(s.tip === 'Carousel · 1 image' && !s.next && !s.prev && !t.asks.some(a => a.list), 'one picture: no arrows, and no list is asked for');
  await t.ctx.close();

  // Pictures that take a second each: the frame keeps its shape under the skeleton.
  t = await start(browser, origin, { picDelay: 900 });
  await until(t.page, x => x.n === 1 && x.drawn && x.next, 9000);
  const a = await now(t.page);
  await go(t.page, 'next').click(); await go(t.page, 'next').click();
  await sleep(250); s = await now(t.page);
  expect(s.w === a.w && s.h === a.h && (s.loading || s.drawn) && s.tip === 'Carousel · 3 of 5', 'a slow picture: same frame, a skeleton, never an old picture under a new number (' + JSON.stringify(s) + ')');
  s = await at(t.page, 3);
  expect(s.n === 3 && s.drawn, 'and then the picture');
  expect(!t.errors.length, 'no page errors (' + t.errors.join(' | ') + ')');
  await t.ctx.close();
}

async function phone(browser, origin) {
  const t = await start(browser, origin, { phone: true, width: 390, height: 844, context: { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } }), page = t.page;
  let s = await at(page, 1);
  await sleep(400);
  if (SHOTS) await page.screenshot({ path: SHOTS + '/flip-phone-1.png' });
  const cdp = await t.ctx.newCDPSession(page);
  const box = async () => page.evaluate(() => { const o = document.querySelector('.sv-tz.open'), b = (o || document.getElementById('svReviewStage').shadowRoot.getElementById('bigthumb')).getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
  const swipe = async (dx, dy) => {
    const c = await box(), p = k => [{ x: c.x - dx / 2 + dx * k, y: c.y - dy / 2 + dy * k }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: p(0) });
    for (let i = 1; i <= 6; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: p(i / 6) }); await sleep(12); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(250);
  };
  await swipe(-160, 6);
  s = await at(page, 2);
  expect(s.n === 2 && s.inside && !await page.locator('.sv-tz.open').count(), 'phone: a swipe to the left shows the next picture, and nothing opens (' + JSON.stringify(s) + ')');
  if (SHOTS) await page.screenshot({ path: SHOTS + '/flip-phone-2.png' });
  await swipe(160, 6);
  expect((await at(page, 1)).n === 1, 'phone: a swipe to the right goes back');
  await swipe(160, 6);
  expect((await now(page)).n === 1, 'phone: and stops at the first one');
  await swipe(-10, -160);
  expect((await now(page)).n === 1, 'phone: moving up or down scrolls the page, it does not flip');
  await go(page, 'next').tap();
  expect((await at(page, 2)).n === 2, 'phone: the arrow works too');
  const tap = await page.evaluate(() => { return document.getElementById('svReviewStage').shadowRoot.querySelector('#bigthumb .sv-car-go.is-next').offsetWidth; });
  expect(tap >= 44, 'phone: an arrow can be pressed over at least 44 px (' + tap + ')');
  await inS(page, '#bigthumbImg').tap();
  await page.locator('.sv-tz.open').waitFor();
  await swipe(-160, 0);
  const n = await page.evaluate(() => document.querySelector('.sv-tz.open .sv-tz-n').textContent);
  expect(n === '3 of 5', 'phone: a swipe flips in full screen (' + n + ')');
  if (SHOTS) await page.screenshot({ path: SHOTS + '/flip-phone-full.png' });
  await page.locator('.sv-tz.open .sv-tz-x').tap();
  expect((await at(page, 3)).n === 3, 'phone: and the page follows');
  const wide = await page.evaluate(() => document.scrollingElement.scrollWidth - innerWidth);
  expect(wide <= 0, 'phone: nothing sticks out sideways');
  expect(!t.errors.length, 'phone: no page errors (' + t.errors.join(' | ') + ')');
  await t.ctx.close();
}

(async () => {
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    const parts = { desktop, slow, phone };
    await Promise.all(Object.keys(parts).filter(k => !PART || PART === k).map(k => parts[k](browser, origin)));
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error('\n' + failures.length + ' failure(s)'); process.exit(1); }
  console.log('\ncarousel-flip-browser: a client flips through all the pictures of a post');
})().catch(e => { console.error(e); process.exit(1); });
