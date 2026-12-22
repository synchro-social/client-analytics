'use strict';
/*
 * THE DOWNLOAD BUTTON ON A CARD (Sidney, 22 Dec 2026; src/index/193-card-download.js.part). One press saves the video and
 * the thumbnail as separate files and copies the caption. Proves:
 *  1. the button stands right under Archive, shows on hover, and makes no card taller;
 *  2. a press saves exactly two files: Frame.io's full-size MP4 (never the 360p copy or the upload) and the full-size
 *     picture, named alike; the caption as it reads in the box is on the clipboard; nothing is written anywhere;
 *  3. a carousel saves every picture of its folder; a card with nothing says so;
 *  4. no full-size copy yet, or a refused video: it says why, offers the link, and still gives the thumbnail and caption;
 *  5. a second press while the first is on its way does nothing;
 *  6. the window a post opens in has the same button; a client link and the staff phone have none.
 *
 * Real browser, fully offline, the shared mocked backend (one fictional client).
 * Run: node test/card-download-browser.js
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const F = require('./fixtures/review-stage-fixture.js');
const { CLIENT, SLUG, FRAME, open, openClient, sleep } = F;

const failures = [];
let checks = 0;
function expect(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

const PNG = require('node:fs').readFileSync(require('node:path').join(__dirname, 'fixtures/frameio-viewer-poster-vertical.png'));
const DRIVE = 'https://drive.google.com/file/d/fixturePicture0001/view';
const FOLDER = 'https://drive.google.com/drive/folders/fixtureFolder000001';
const card = (id, order, name, extra) => Object.assign({
  id, client: SLUG, name, status: 'Approved', order_index: order, updated_at: '2026-10-10T12:00:00.000Z', scheduled_date: new Date().toISOString().slice(0, 10),
  video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved', asset_url: FRAME, thumbnail_url: DRIVE, caption: 'The saved caption.\n\nSecond line.', cta: '',
  video_deliverable_id: 'del_' + id, graphic_deliverable_id: 'gra_' + id, linear_issue_id: '', video_tweaks: '[]', graphic_tweaks: '[]', caption_tweaks: '[]', comments: [], graphic_comments: [], caption_comments: [],
}, extra);
const cards = () => [
  card('d_full', 1, 'Everything on it'),
  card('d_carousel', 2, 'A carousel', { asset_url: '', thumbnail_url: FOLDER }),
  card('d_empty', 3, 'Nothing yet', { asset_url: '', thumbnail_url: '', caption: '', status: 'In Progress', video_status: 'In Progress', graphic_status: 'In Progress', caption_status: 'In Progress' }),
];
const button = id => `#calStrip .cal-card[data-pid="${id}"] .cal-card-dl`;
const toast = page => page.locator('.sv-toast .sv-toast-msg').last().textContent();

async function visit(browser, origin, opt) {
  const t = await (opt.stage === 'client' ? openClient : open)(browser, origin, Object.assign({ flags: 'on', nativeReceipts: true, project: true,
    state: { cards: cards(), upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 } }, opt));
  const { page } = t;
  t.frame = { asks: 0, delay: 0, renditions: ['efficient', 'high_quality', 'original'], refuse: false };
  await t.ctx.route('**/functions/v1/frameio-view', async route => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: '' });
    if (JSON.parse(r.postData() || '{}').part !== 'video') return route.fallback();
    t.frame.asks++;
    if (t.frame.delay) await sleep(t.frame.delay);
    const answer = t.frame.refuse ? { ok: false, error: 'share_off', message: 'This Frame.io share link is switched off.' }
      : { ok: true, video: { name: 'Fixture cut V2.mp4', url: 'https://dl.fixture.test/high_quality.mp4', renditions: Object.fromEntries(t.frame.renditions.map(k => [k, 'https://dl.fixture.test/' + k + '.mp4'])) }, open_url: '' };
    return route.fulfill({ status: t.frame.refuse ? 404 : 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(answer) });
  });
  await t.ctx.route('https://dl.fixture.test/**', route => route.fulfill({ status: 200, contentType: 'video/mp4',
    headers: { 'content-disposition': 'attachment; filename="Fixture cut V2.mp4"' }, body: Buffer.from(route.request().url().split('/').pop()) }));
  await t.ctx.route('https://lh3.googleusercontent.com/**', route => route.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: PNG }));
  await t.ctx.route('**/functions/v1/thumbnail-folder-resolve', route => {
    const r = route.request(), body = r.method() === 'POST' ? JSON.parse(r.postData() || '{}') : {};
    if (body.action !== 'folder_preview') return route.fallback();
    const ids = ['fixtureSlide0001', 'fixtureSlide0002', 'fixtureSlide0003'];
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(Object.assign({ ok: true, state: 'ok', count: 3, has_video: false, first_file_id: ids[0] }, body.list ? { file_ids: ids } : {})) });
  });
  t.files = [];
  page.on('download', d => t.files.push({ name: d.suggestedFilename(), url: d.url() }));
  if (opt.stage !== 'client') {
    await page.goto(origin + '/index.html?v=calendar', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
    await page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} _calSavePins([name]); calState.client = name; navTo('calendar'); }, CLIENT);
    await page.waitForFunction(() => typeof calState === 'object' && !calState.loading && (calState.posts || []).length > 0, null, { timeout: 30000 });
    await page.evaluate(() => { onCalViewChange('organizer'); window.__copied = []; navigator.clipboard.writeText = async text => { window.__copied.push(text); }; });
    await page.waitForSelector('#calStrip .cal-card');
    await sleep(400);
  }
  page.setDefaultTimeout(8000);
  return t;
}
async function press(t, id, files) {
  t.files.length = 0;
  await t.page.evaluate(() => { document.querySelectorAll('.sv-toast').forEach(n => n.remove()); window.__copied.length = 0; });
  await t.page.locator(`#calStrip .cal-card[data-pid="${id}"]`).hover({ position: { x: 60, y: 60 } });
  await t.page.locator(button(id)).click();
  await t.page.waitForSelector('.sv-toast');
  for (let i = 0; i < 30 && t.files.length < files; i++) await sleep(100);
  await sleep(300);
  return { files: t.files.slice(), say: await toast(t.page), copied: await t.page.evaluate(() => window.__copied) };
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    const staff = (async () => {
      const t = await visit(browser, origin, { stage: 'smm', staff: F.STAFF });
      const { page } = t;
      const place = await page.evaluate(() => {
        const c = document.querySelector('#calStrip .cal-card[data-pid="d_full"]'), box = s => c.querySelector(s).getBoundingClientRect().toJSON();
        const h = c.offsetHeight, b = c.querySelector('.cal-card-dl');
        const out = { x: box('.cal-card-del'), d: box('.cal-card-dl'), rest: getComputedStyle(b).opacity, tip: b.dataset.tip, h };
        b.remove(); out.without = c.offsetHeight;
        return out;
      });
      expect(Math.abs(place.x.x - place.d.x) < 1 && place.d.y >= place.x.bottom && place.d.y - place.x.bottom < 12, 'the button stands right under Archive');
      expect(place.rest === '0' && place.h === place.without, 'it shows on hover only and makes the card no taller');
      expect(place.tip === 'Download the video and thumbnail, and copy the caption', 'the hover says what it does');
      await page.evaluate(() => _calRenderBody());
      await page.hover(button('d_full'));
      const below = await page.waitForFunction(sel => {
        const tip = document.getElementById('globalTooltip'), b = document.querySelector(sel);
        return tip && tip.isConnected && tip.dataset.placement && { top: tip.getBoundingClientRect().top, bottom: b.getBoundingClientRect().bottom };
      }, button('d_full')).then(h => h.jsonValue());
      expect(below.top >= below.bottom, 'the hover box opens below the button and leaves Archive free');
      const clear = await page.evaluate(sel => {
        const view = document.getElementById('calView'), was = view.dataset.zoom, card = document.querySelector(sel).closest('.cal-card'), out = {};
        for (const z of ['xs', 's', 'm', 'l']) {
          view.dataset.zoom = z;
          const d = card.querySelector('.cal-card-dl'), r = d.getBoundingClientRect();
          out[z] = [...card.querySelectorAll('button, a')].filter(o => o !== d && o.offsetWidth && o.offsetWidth < 60).every(o => {
            const q = o.getBoundingClientRect();
            return q.right <= r.left || q.left >= r.right || q.bottom <= r.top || q.top >= r.bottom;
          });
        }
        if (was == null) delete view.dataset.zoom; else view.dataset.zoom = was;
        return out;
      }, button('d_full'));
      expect(Object.values(clear).every(Boolean), 'it touches no other button at any zoom (' + JSON.stringify(clear) + ')');

      let r = await press(t, 'd_full', 2);
      const names = r.files.map(f => f.name).sort();
      expect(names.join('|') === 'Fixture cut V2 thumbnail.png|Fixture cut V2.mp4', 'two separate files, named alike (' + names.join(', ') + ')');
      expect(r.files.some(f => f.url === 'https://dl.fixture.test/high_quality.mp4'), 'the video is the full-size MP4, not the 360p copy or the upload');
      expect(r.copied.length === 1 && r.copied[0] === 'The saved caption.\n\nSecond line.', 'the caption is copied once, lines kept');
      expect(r.say === 'Downloading the video and thumbnail. Caption copied.', 'it says what happened (' + r.say + ')');
      expect(t.state.upserts.length === 0 && t.state.gateway.length === 0, 'nothing is saved to the card');

      r = await press(t, 'd_carousel', 3);
      expect(r.files.map(f => f.name).sort().join('|') === ['A carousel thumbnail 1.png', 'A carousel thumbnail 2.png', 'A carousel thumbnail 3.png'].join('|'), 'a carousel saves every picture');
      expect(r.say === 'Downloading the 3 pictures. Caption copied.', 'and says how many (' + r.say + ')');

      r = await press(t, 'd_empty', 0);
      expect(r.files.length === 0 && r.copied.length === 0 && /no video, thumbnail or caption yet/.test(r.say), 'an empty card says so and touches no clipboard');

      t.frame.renditions = ['efficient', 'original'];
      r = await press(t, 'd_full', 1);
      expect(r.files.length === 1 && /thumbnail\.png$/.test(r.files[0].name) && r.copied.length === 1 && /still making the Full HD video/.test(r.say), 'no full-size copy yet: the rest still comes, and it says why (' + r.say + ')');
      t.frame.renditions = ['efficient', 'high_quality', 'original'];

      t.frame.refuse = true;
      r = await press(t, 'd_full', 1);
      expect(r.files.length === 1 && /switched off/.test(r.say) && await page.locator('.sv-toast-action').textContent() === 'Open video', 'a refused video says why and offers its link');
      t.frame.refuse = false;

      t.frame.delay = 1200; const asked = t.frame.asks; t.files.length = 0;
      await page.locator(button('d_full')).click();
      expect(await page.locator(button('d_full')).evaluate(b => b.classList.contains('is-busy')), 'the button moves while it works');
      await page.evaluate(() => _calRenderBody());
      expect(await page.locator(button('d_full')).evaluate(b => b.classList.contains('is-busy')), 'and keeps moving through a redraw');
      await page.locator(button('d_full')).click();
      await sleep(2200);
      expect(t.frame.asks === asked + 1 && t.files.length === 2, 'a second press while it works does nothing');
      expect(await page.locator('.is-busy[data-card-dl]').count() === 0, 'then it rests');
      t.frame.delay = 0;

      await page.evaluate(() => { onCalViewChange('month'); });
      await page.locator('#calBody .cal-tile[data-preview-post="d_full"] .cal-tile-name').first().click();
      t.files.length = 0;
      await page.locator('#calPreview .cal-preview-bar [data-card-dl]').click();
      for (let i = 0; i < 30 && t.files.length < 2; i++) await sleep(100);
      expect(t.files.length === 2, 'the window a post opens in has it in its bar');
      expect(!t.errors || !t.errors.length, 'no page error');
      await t.ctx.close();
    })();
    const others = (async () => {
      const c = await visit(browser, origin, { stage: 'client' });
      await c.page.evaluate(() => onCalViewChange('organizer'));
      await c.page.waitForSelector('.cal-card[data-pid]');
      expect(await c.page.locator('.cal-card').count() > 0 && await c.page.locator('[data-card-dl]').count() === 0, 'a client link has no download button');
      await c.ctx.close();
      const p = await visit(browser, origin, { stage: 'smm', staff: F.STAFF, width: 390, height: 844, context: { isMobile: true, hasTouch: true } });
      expect(await p.page.locator('#calStrip .cal-card:visible').count() > 0 && await p.page.locator('.cal-card-dl:visible').count() === 0, 'the staff phone does not show it');
      await p.ctx.close();
    })();
    await Promise.all([staff, others]);
  } finally { await browser.close(); await server.close(); }
  console.log(`\n${checks - failures.length}/${checks} checks passed`);
  if (failures.length) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
