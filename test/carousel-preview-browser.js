'use strict';
require('./helpers/closed-browser');
/* carousel-preview-browser.js -- the carousel preview (session Carouselbuild, OPEN_REPAIRS 710), real generated app,
 * synthetic client, every backend answer local. Covers, on the CLIENT link (desktop and phone) and the STAFF calendar:
 *   - PERMANENT for every client (no switch, any staff member, any client link, a client the page has never heard of);
 *   - the first image by name replaces the folder card in Month and Week, with a count chip;
 *   - a no-video (carousel) thumbnail on the client link opens the card view, whose stage shows the first image,
 *     "Carousel . 1 of N", arrows and "Open in Drive", with "About this post" (thumbnail + caption, Show more) in Notes;
 *   - a reel (Frame link) still opens its own stage, and the not-shared folder keeps the folder card (staff see the note);
 *   - the server was asked with action folder_preview and the client's slug, and no token travels in the page.
 * Env: CAROUSEL_SHOTS_DIR saves screenshots; CAROUSEL_SHARED_URL / CAROUSEL_PRIVATE_URL / CAROUSEL_IMG_DIR (files 01..03.png
 * named in CAROUSEL_FILE_IDS) feed a real folder through the same code path for the owner's sample. Defaults are synthetic.
 * Dates follow today: no month is hard-coded. */
const fs = require('fs');
const http = require('http');
const path = require('path');
const assert = require('assert');
const { chromium } = require('playwright');
const { seedStaffGate, seedStaffIdentity } = require('../qa/staff-gate-seed.js');

const root = path.resolve(__dirname, '..');
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
function serve() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    let file = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    file = path.normalize(file).replace(/^([.][\\/])+/, '');
    const full = path.join(root, file);
    if (!full.startsWith(root) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': mime[path.extname(full).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(full).pipe(res);
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' };
const CLIENT = 'Carousel Fixture Client';
const SLUG = 'carouselfixtureclient';
const TOKEN = 'synthetic-carousel-token';
const SHARED_URL = process.env.CAROUSEL_SHARED_URL || 'https://drive.google.com/drive/folders/SYNTHETICSHAREDFOLDER0001';
const PRIVATE_URL = process.env.CAROUSEL_PRIVATE_URL || 'https://drive.google.com/drive/folders/SYNTHETICPRIVATEFOLDER001';
const folderIdOf = u => (u.match(/folders\/([A-Za-z0-9_-]+)/) || [])[1];
const FILE_IDS = (process.env.CAROUSEL_FILE_IDS || 'SYNTHFILEAAAAAAAAAAAA1,SYNTHFILEBBBBBBBBBBBB2,SYNTHFILECCCCCCCCCCCC3').split(',');
const IMG_DIR = process.env.CAROUSEL_IMG_DIR || '';
const SHOTS = process.env.CAROUSEL_SHOTS_DIR || '';
const CAPTION = 'Five tips for a calmer morning. Slow down, drink water, and write one thing you are grateful for. Save this for tomorrow and send it to a friend who needs it. #mornings #calm';
const FRAME = 'https://f.io/synthFrame1';
const svgFor = (n) => `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d97706"/><stop offset="1" stop-color="#7c2d12"/></linearGradient></defs><rect width="800" height="1000" fill="url(#g)"/><text x="400" y="520" font-size="120" text-anchor="middle" fill="#fff" font-family="sans-serif">Slide ${n}</text></svg>`;

const pad = n => String(n).padStart(2, '0');
const today = new Date();
const monthDay = d => `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(d)}`;
// Three posts on three days of THIS month (days 10 to 12): never a hard-coded month.
function rows(slug) {
  const base = { client: slug, status: 'In Progress', order_index: 1, updated_at: new Date().toISOString(), video_status: 'Client Approval', graphic_status: 'Client Approval', caption_status: 'Client Approval', caption: CAPTION, comments: [], graphic_comments: [], caption_comments: [], asset_url: '' };
  return [
    Object.assign({}, base, { id: 'p_car_shared', name: 'Carousel shared', scheduled_date: monthDay(10), thumbnail_url: SHARED_URL }),
    Object.assign({}, base, { id: 'p_car_private', name: 'Carousel private', scheduled_date: monthDay(11), thumbnail_url: PRIVATE_URL }),
    { id: 'p_cal_settings', client: slug, caption: JSON.stringify({ collab_mode: true }) },
    Object.assign({}, base, { id: 'p_plain_pic', name: 'Plain picture no video', scheduled_date: monthDay(13), thumbnail_url: 'https://example.invalid/pic.png' }),
    Object.assign({}, base, { id: 'p_car_reel', name: 'Reel with video', scheduled_date: monthDay(12), asset_url: FRAME, thumbnail_url: '' }),
  ];
}

async function install(ctx, origin, calls) {
  await ctx.route('**/*', async route => {
    const r = route.request(); const u = new URL(r.url());
    if (r.url().startsWith(origin)) return route.continue();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const json = body => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
    if (u.hostname === 'drive.google.com' && u.pathname === '/thumbnail') {
      const id = u.searchParams.get('id'); calls.images.push(id);
      const i = FILE_IDS.indexOf(id);
      if (IMG_DIR && i >= 0 && fs.existsSync(path.join(IMG_DIR, `0${i + 1}.png`))) return route.fulfill({ status: 200, contentType: 'image/png', body: fs.readFileSync(path.join(IMG_DIR, `0${i + 1}.png`)) });
      return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: svgFor(i + 1) });
    }
    if (u.pathname === '/functions/v1/client-token-verify') {
      let body = {}; try { body = JSON.parse(r.postData() || '{}'); } catch (e) {}
      return json({ ok: true, valid: true, allowed: true, slug: SLUG, display_name: CLIENT, view: body.view, strict: true, active: true, protocol: 'syncview-client-entry-v1' });
    }
    if (u.pathname === '/functions/v1/thumbnail-folder-resolve') {
      let body = {}; try { body = JSON.parse(r.postData() || '{}'); } catch (e) {}
      calls.preview.push({ body, headers: r.headers() });
      if (folderIdOf(String(body.folder_url || '')) === folderIdOf(SHARED_URL)) return json({ ok: true, enabled: true, state: 'ok', count: FILE_IDS.length, has_video: false, first_file_id: FILE_IDS[0], ...(body.list ? { file_ids: FILE_IDS } : {}) });
      return json({ ok: true, enabled: true, state: 'not_shared', count: 0, has_video: false, first_file_id: '' });
    }
    if (r.method() !== 'GET' && r.method() !== 'HEAD') { calls.writes.push(u.pathname); return json({ ok: true }); }
    if (u.pathname === '/rest/v1/calendar_posts') return json(rows(SLUG));
    if (u.pathname === '/rest/v1/clients') return json([{ slug: SLUG, name: CLIENT, display_name: CLIENT, kind: 'client', active: true }]);
    if (u.pathname === '/rest/v1/syncview_runtime_flags') {
      const q = decodeURIComponent(u.search);
      const out = [];
      if (/prod_authority/.test(q)) out.push({ key: 'prod_authority', value: { video: 'linear', graphics: 'linear' } });
      if (/frame_viewer_clients/.test(q)) out.push({ key: 'frame_viewer_clients', value: { clients: [SLUG] } });
      return json(out);
    }
    if (/\/rest\/v1\//.test(u.pathname)) return json([]);
    if (/\/functions\/v1\/|\/webhook\//.test(u.pathname)) return json({});
    if (/docs\.google\.com/.test(u.host)) return route.fulfill({ status: 200, headers: CORS, contentType: 'text/csv', body: '' });
    return route.abort();
  });
}

let checks = 0;
const ok = (v, m) => { assert(v, m); checks++; };
const shot = async (page, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(250); await page.screenshot({ path: path.join(SHOTS, name + '.png'), animations: 'disabled' }); };

async function openClientMonth(browser, origin, { width, height }) {
  const calls = { preview: [], images: [], writes: [] };
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: width < 600, hasTouch: width < 600, colorScheme: 'light', reducedMotion: 'reduce' });
  await install(ctx, origin, calls);
  await ctx.addInitScript(() => localStorage.setItem('syncview_theme', 'light'));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message || e).slice(0, 200)));
  await page.goto(`${origin}/index.html?${new URLSearchParams({ c: CLIENT, t: TOKEN, v: 'calendar' })}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-cal-view=month]', { timeout: 20000 });
  await page.locator('[data-cal-view=month]').click();
  await page.waitForSelector('.cal-month-pill', { timeout: 20000 }).catch(async e => { console.log('ERR', errors); if (SHOTS) await page.screenshot({ path: path.join(SHOTS || '.', 'debug.png') }); throw e; });
  return { ctx, page, calls, errors };
}

(async () => {
  const server = await serve();
  const origin = 'http://127.0.0.1:' + server.address().port;
  let browser;
  try { browser = await chromium.launch(); }
  catch (e) { if (!fs.existsSync('/opt/pw-browsers/chromium')) throw e; browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] }); }
  try {
    // ---- 1. The client link (desktop and phone): the client is listed nowhere, and still gets the preview ----
    for (const [label, width, height] of [['desktop', 1280, 860], ['phone', 390, 844]]) {
      const { ctx, page, calls, errors } = await openClientMonth(browser, origin, { width, height });
      await page.waitForSelector('.cal-month-pill .sv-car-mini', { timeout: 15000 });
      ok(calls.preview.length >= 1 && calls.preview.every(c => c.body.action === 'folder_preview' && c.body.client === SLUG), label + ': the server was asked with the folder_preview action and the client slug');
      ok(!calls.preview.some(c => JSON.stringify(c.body).includes(TOKEN)), label + ': no token in the preview request body');
      // The shared folder: first image + count chip. The private one keeps the folder glyph. A client sees no note.
      const shared = page.locator('.cal-month-pill', { hasText: 'Carousel shared' });
      ok(await shared.locator('.cal-month-pill-thumb img').count() === 1, label + ': shared folder shows its first image in Month');
      if (width >= 1120) ok(await shared.locator('.cal-month-pill-thumb img').evaluate(img => getComputedStyle(img).objectFit === 'contain'), label + ': Month keeps the full cover inside its existing frame');
      ok((await shared.locator('.sv-car-mini').textContent()).trim() === String(FILE_IDS.length), label + ': count chip says how many images');
      ok(calls.images.includes(FILE_IDS[0]) && !calls.images.includes(FILE_IDS[1]), label + ': only the FIRST image by name is drawn');
      const priv = page.locator('.cal-month-pill', { hasText: 'Carousel private' });
      ok(await priv.locator('.cal-month-pill-thumb.is-frame').count() === 1, label + ': a folder that is not shared keeps the folder icon');
      ok(await priv.locator('.has-share-note').count() === 0, label + ': a client is not shown the share note');
      await shot(page, `client-${label}-month`);
      // Week view
      await page.locator('[data-cal-view=week]').click();
      if (!await page.locator('.cal-week-card').count()) { for (let i = 0; i < 6 && !await page.locator('.cal-week-card').count(); i++) await page.locator('.cal-nav-btn').last().click(); }
      // Opening the carousel from its thumbnail (Month): the card view with the stage.
      await page.locator('[data-cal-view=month]').click();
      await page.waitForSelector('.cal-month-pill', { timeout: 10000 });
      await page.locator('.cal-month-pill', { hasText: 'Carousel shared' }).locator('.cal-month-pill-thumb').click();
      await page.waitForSelector('#calNotesStage .sv-car-frame img', { timeout: 10000 });
      ok(await page.locator('#calNotesShell[data-video]').count() === 1, label + ': the card view takes the stage shape');
      const badge = (await page.locator('#calNotesStage .sv-car-pill').first().textContent()).trim();
      ok(/Carousel\s+·\s+1 of 3/.test(badge), label + ': badge reads "Carousel · 1 of 3" (got ' + badge + ')');
      // Flipping (OPEN_REPAIRS 876): the arrows change the picture and nothing else; the first one is back for the rest.
      const shown = n => page.waitForFunction(id => { const i = document.querySelector('#calNotesStage .sv-car-frame > img'); return i.src.includes(id) && i.complete && i.naturalWidth > 0 && !i.parentElement.matches('.is-turning'); }, FILE_IDS[n - 1], { timeout: 4000 }).then(() => true, () => false);
      const arrow = way => page.locator('#calNotesStage .sv-car-go.is-' + way);
      ok(await arrow('prev').isHidden() && await arrow('next').isVisible(), label + ': the first picture only offers the next one');
      await arrow('next').click();
      ok(await shown(2) && /2 of 3/.test(await page.locator('#calNotesStage .sv-car-pill').first().textContent()), label + ': the arrow shows the second picture');
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'notes-flip-' + label.replace(/\W+/g, '-') + '.png') });
      await arrow('next').click();
      ok(await shown(3) && await arrow('next').isHidden() && await page.locator('#calCommentsOverlay.open').count() === 1 && !await page.locator('.sv-tz.open').count(), label + ': the last one offers no next, and the window stays as it was');
      await arrow('prev').click(); await arrow('prev').click();
      ok(await shown(1), label + ': and back to the first');
      ok((await page.locator('#calNotesStage a.is-open').getAttribute('href')) === SHARED_URL, label + ': "Open in Drive" opens the folder');
      const first = page.locator('#calNotesStage .sv-car-frame button.cal-thumb-zoom');
      ok(await first.evaluate(b => {
        const frame = b.closest('.sv-car-frame');
        return b.getBoundingClientRect().bottom < frame.querySelector('a.is-open').getBoundingClientRect().top &&
          frame.querySelector('img').tabIndex < 0;
      }), label + ': picture zoom and the folder have separate controls and no duplicate tab stop');
      await first.press('Space');
      ok(await page.locator('#svThumbZoom.open .sv-tz-x:focus').count() === 1, label + ': Space opens the first picture and focuses Close');
      await page.keyboard.press('Escape');
      ok(await first.evaluate(button => button === document.activeElement) && await page.locator('#calCommentsOverlay.open').count() === 1, label + ': Escape returns to the picture with Notes still open');
      ok(await page.locator('#calCommentsModal .sv-car-about').count() === 1, label + ': About this post is in the Notes column');
      ok((await page.locator('.sv-car-about-cap').textContent()).includes('calmer morning'), label + ': About this post shows the caption');
      ok(await page.locator('.sv-car-about textarea, .sv-car-about input').count() === 0, label + ': About this post is read only');
      ok(await page.locator('.sv-car-more').count() === 1, label + ': a long caption offers Show more');
      const clamped = await page.locator('.sv-car-about-cap').evaluate(e => e.scrollHeight > e.clientHeight + 1);
      ok(clamped, label + ': the caption is cut at three lines');
      await shot(page, `client-${label}-carousel-card`);
      const stage = await page.locator('#calNotesStage .sv-car-frame img').elementHandle();
      const composer = await page.locator('#calCommentComposer').elementHandle();
      await page.locator('.sv-car-more').click();
      ok(await page.locator('.sv-car-about-cap.is-open').count() === 1 && (await page.locator('.sv-car-more').textContent()).trim() === 'Show less', label + ': Show more opens the whole caption');
      await shot(page, `client-${label}-about-this-post`);
      ok(await page.locator('.cal-comments-composer, #calCommentComposer').count() >= 1, label + ': the notes composer is still there');
      // order on phone: stage, About, feed
      const order = await page.evaluate(() => { const y = s => (document.querySelector(s) || { getBoundingClientRect: () => ({ top: -1 }) }).getBoundingClientRect().top; return [y('#calNotesStage'), y('.sv-car-about'), y('#calCommentsFeed')]; });
      ok(order[0] < order[1] && order[1] < order[2], label + ': stage, then About this post, then the notes');
      ok(await stage.evaluate(img => img.isConnected) && await composer.evaluate(el => el.isConnected), label + ': expanding the caption keeps the picture and draft editor mounted');
      await page.locator('.sv-car-more').press('Enter');
      ok(await page.locator('.sv-car-more:focus[aria-expanded="false"]').count() === 1, label + ': Enter collapses the caption and keeps focus');
      const updateCaption = caption => page.evaluate(value => {
        calState.posts.find(p => p.id === 'p_car_shared').caption = value;
        _calRefreshOpenNotesAfterLoad();
      }, caption);
      await updateCaption('First line\n' + 'W'.repeat(88) + '\nLast line');
      ok(await page.locator('.sv-car-more').isVisible(), label + ': three short lines that wrap can be expanded');
      await updateCaption('i'.repeat(151));
      ok(!await page.locator('.sv-car-more').isVisible(), label + ': narrow text that fits has no needless button');
      await page.locator('.sv-car-about-txt').evaluate(el => el.style.maxWidth = '94px');
      await page.locator('.sv-car-more').waitFor({ state: 'visible', timeout: 3000 });
      ok(await page.locator('.sv-car-more').isVisible(), label + ': a narrower column reveals Show more');
      await updateCaption(CAPTION);
      await page.locator('.cal-comments-close').click();
      await page.waitForTimeout(300);
      // A reel still opens its own player stage, never the carousel one.
      await page.locator('.cal-month-pill', { hasText: 'Reel with video' }).locator('.cal-month-pill-thumb').click();
      await page.waitForSelector('#calNotesStage .fv-player', { timeout: 10000 });
      ok(await page.locator('#calNotesStage .sv-car-frame').count() === 0, label + ': a reel keeps the video stage');
      ok(await page.locator('.sv-car-about').count() === 1, label + ': a reel also gets About this post');
      await shot(page, `client-${label}-reel-card`);
      await page.locator('.cal-comments-close').click();
      await page.waitForTimeout(300);
      // The private carousel opens the card view too, with the folder card and no note for a client.
      await page.locator('.cal-month-pill', { hasText: 'Carousel private' }).locator('.cal-month-pill-thumb').click();
      await page.waitForSelector('#calNotesStage .sv-car-folder', { timeout: 10000 });
      ok(await page.locator('#calNotesStage .sv-car-share-note').count() === 0, label + ': the client is not told to share the folder');
      ok(await page.locator('#calNotesStage a.sv-car-folder').getAttribute('href') === PRIVATE_URL, label + ': the folder card opens the folder');
      await shot(page, `client-${label}-private-card`);
      await page.locator('.cal-comments-close').click();
      ok(errors.length === 0, label + ': page errors ' + errors.join(' | '));
      await ctx.close();
    }

    // ---- 3. Staff Calendar: Month, Week and the card (Sheet) thumbnail ----
    {
      const calls = { preview: [], images: [], writes: [] };
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'light', reducedMotion: 'reduce' });
      await install(ctx, origin, calls);
      await seedStaffGate(ctx);
      await ctx.addInitScript(() => localStorage.setItem('syncview_theme', 'light'));
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(String(e.message || e).slice(0, 200)));
      await page.goto(origin + '/index.html#calendar', { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => typeof navTo === 'function');
      await page.evaluate(() => navTo('calendar'));
      await page.locator('#calView').waitFor();
      const setView = view => page.evaluate(({ posts, view, client }) => {
        _calInvalidateActiveLoad(); calState.loading = false; calState.error = ''; calState.client = client; calState.posts = posts;
        calState.view = view; calState.monthFilter = 'all'; calState.statusFilter = 'all'; _calSavePins([client]); _calRenderShell(); _calRenderBody();
      }, { posts: rows(SLUG).filter(r => r.name), view, client: CLIENT });
      await setView('month');
      await page.waitForSelector('.cal-month-pill .sv-car-mini', { timeout: 15000 });
      ok(calls.preview.every(c => c.body.action === 'folder_preview'), 'staff: preview asked with the action');
      const priv = page.locator('.cal-month-pill', { hasText: 'Carousel private' });
      await priv.locator('.has-share-note').waitFor({ timeout: 10000 });
      ok((await priv.locator('.has-share-note').getAttribute('data-tip')).includes('Anyone with the link'), 'staff: the not-shared folder icon carries the share note');
      await shot(page, 'staff-month');
      // An approved carousel shows its status on Month and Week although its video lane was never touched (Sidney,
      // 12 Nov); a plain picture card with the same lanes does not (it still owes a video).
      const approvedRows = rows(SLUG).filter(r => r.name).map(r => Object.assign({}, r, { video_status: 'In Progress', graphic_status: 'Approved', caption_status: 'Approved' }));
      const setApproved = view => page.evaluate(({ posts, view, client }) => {
        _calInvalidateActiveLoad(); calState.loading = false; calState.error = ''; calState.client = client; calState.posts = posts;
        calState.view = view; calState.monthFilter = 'all'; calState.statusFilter = 'all'; _calSavePins([client]); _calRenderShell(); _calRenderBody();
      }, { posts: approvedRows, view, client: CLIENT });
      await setApproved('month');
      const carPill = page.locator('.cal-month-pill', { hasText: 'Carousel shared' });
      await carPill.locator('.sv-car-mini').waitFor({ timeout: 10000 });
      await carPill.locator('.cal-tile-all.cal-fld-status-approved').waitFor({ timeout: 10000 });
      ok(await carPill.locator('.cal-tile-bars button').count() === 1, 'staff: an approved carousel shows one Approved bar on Month');
      ok((await page.locator('.cal-month-pill', { hasText: 'Plain picture no video' }).locator('.cal-tile-bars .cal-fld-substatus-label').allTextContents()).join(' ') === 'N/A Approved Approved', 'staff: a plain card still owing its video says so, a bar for each part');
      // The fixture cards sit on fixed days of the month, so open Week on the week that holds them (a Week view
      // that opens on today's week finds nothing when today is past the 13th; it failed on 21 Dec 2026).
      const openFixtureWeek = () => page.evaluate(iso => { calState.weekCursor = _calIsoMondayOf(new Date(iso + 'T12:00:00')); _calRenderBody(); }, monthDay(10));
      await setApproved('week');
      await openFixtureWeek();
      await page.waitForSelector('.cal-week-card', { timeout: 10000 });
      for (let i = 0; i < 6 && !await page.locator('.cal-week-card', { hasText: 'Carousel shared' }).count(); i++) { await page.locator('.cal-nav-btn').last().click().catch(() => {}); await page.waitForTimeout(200); }
      await page.locator('.cal-week-card', { hasText: 'Carousel shared' }).locator('.cal-tile-all.cal-fld-status-approved').waitFor({ timeout: 10000 });
      ok(true, 'staff: an approved carousel shows Approved on Week');
      await setView('week');
      await openFixtureWeek();
      await page.waitForSelector('.cal-week-card', { timeout: 10000 });
      for (let i = 0; i < 6 && !await page.locator('.cal-week-card-thumb .sv-car-mini').count(); i++) { await page.locator('.cal-nav-btn').last().click().catch(() => {}); await page.waitForTimeout(200); }
      ok(await page.locator('.cal-week-card-thumb .sv-car-mini').count() >= 1, 'staff: Week shows the count chip');
      ok(await page.locator('.cal-week-card', { hasText: 'Carousel shared' }).locator('.cal-week-card-thumb img').first().evaluate(img => getComputedStyle(img).objectFit === 'contain'), 'staff: desktop Week keeps the full cover inside its existing frame');
      await shot(page, 'staff-week');
      await setView('organizer');
      await page.waitForSelector('.cal-card-thumb .sv-car-bdg', { timeout: 10000 });
      ok(/Carousel\s+·\s+3 images/.test(await page.locator('.cal-card-thumb .sv-car-pill').first().textContent()), 'staff: the card thumbnail carries the Carousel badge');
      await page.locator('.cal-card-thumb .sv-car-share-note').first().waitFor({ timeout: 10000 });
      ok((await page.locator('.cal-card-thumb .sv-car-share-note').first().textContent()).includes('Anyone with the link'), 'staff: the not-shared folder card says it needs sharing');
      // A carousel has no video by design: no "No video linked" warning on it; a plain card with no video keeps its warning.
      const warnOf = async pid => { ok(await page.locator(`.cal-card[data-pid="${pid}"]`).count() === 1, 'staff: the card ' + pid + ' is on the Sheet'); return (await page.locator(`.cal-card[data-pid="${pid}"] .cal-smm-warn-overlay`).allTextContents()).join(' '); };
      ok(!/No (video|media) linked/.test(await warnOf('p_car_shared')), 'staff: a carousel card shows no "No video linked" warning');
      ok(!/No (video|media) linked/.test(await warnOf('p_car_private')), 'staff: an unshared carousel card shows no "No video linked" warning either');
      ok(/No (video|media) linked/.test(await warnOf('p_plain_pic')), 'staff: a plain card with no video keeps its warning');
      await shot(page, 'staff-card-dialog');
      // A folder can finish after typing starts, or after a newer lookup.
      // Hold each answer separately so the order is completely controlled.
      const held = [];
      await page.route('**/functions/v1/thumbnail-folder-resolve*', async route => {
        if (route.request().method() !== 'POST') return route.fallback();
        const { folder_url } = route.request().postDataJSON();
        if (folder_url !== SHARED_URL) return route.fallback();
        held.push(count => route.fulfill({ headers: CORS, json: { ok: true, state: 'ok', count, first_file_id: FILE_IDS[0] } }));
      });
      for (let i = 0; i < 2; i++) {
        const read = page.waitForRequest(r => r.method() === 'POST' && /thumbnail-folder-resolve/.test(r.url()) && r.postDataJSON().folder_url === SHARED_URL);
        await page.evaluate(() => { svCarouselForget(); _calRenderBody(); });
        await read;
      }
      const box = page.locator('.cal-card[data-pid="p_plain_pic"] textarea.cal-fld-cap').first();
      await box.focus();
      await page.keyboard.press('End');
      await page.keyboard.type(' New');
      const current = await box.elementHandle();
      const cover = page.locator('.cal-card[data-pid="p_car_shared"] .sv-car-long');
      await held[1](7);
      await page.waitForFunction(() => document.querySelector('.cal-card[data-pid="p_car_shared"] .sv-car-long')?.textContent.includes('7 images'));
      ok(await current.evaluate(el => el.isConnected && el === document.activeElement && el.value.includes(' New')), 'staff: a folder answer leaves the typing field, focus and text in place');
      ok(!/No (video|media) linked/.test(await warnOf('p_car_shared')), 'staff: the cover clears the missing media warning in place');
      const sheetImage = page.locator('.cal-card[data-pid="p_car_shared"] button.cal-thumb-zoom');
      ok(await sheetImage.evaluate(b => {
        const r = b.getBoundingClientRect();
        const link = b.parentElement.querySelector('a.is-open').getBoundingClientRect();
        return b.getAttribute('aria-label') && (r.right <= link.left || r.bottom <= link.top);
      }), 'staff: the Sheet zoom button has a name and its own space away from Drive');
      await sheetImage.press('Enter');
      const viewer = page.locator('#calLightbox.open');
      ok(await viewer.locator('.sv-tz-x:focus').count() === 1 && (await viewer.locator('img').getAttribute('src')).includes('w2400'), 'staff: Enter opens a screen-size picture with focus inside');
      await page.keyboard.press('Shift+Tab');
      ok(await viewer.locator('a:focus').getAttribute('href') === SHARED_URL, 'staff: the matching folder is reachable inside the viewer');
      await page.keyboard.press('Escape');
      ok(await sheetImage.evaluate(el => el === document.activeElement), 'staff: closing returns to the thumbnail');
      await held[0](2);
      await page.waitForTimeout(180);
      ok((await cover.textContent()).includes('7 images'), 'staff: a late older reply cannot replace the new cover count');
      await page.unroute('**/functions/v1/thumbnail-folder-resolve*');
      let attempts = 0;
      await page.route('**/functions/v1/thumbnail-folder-resolve*', route => {
        if (route.request().method() !== 'POST' || route.request().postDataJSON().folder_url !== SHARED_URL || route.request().postDataJSON().list) return route.fallback();
        attempts++;
        if (attempts > 1) return route.fallback();
        return route.fulfill({ headers: CORS, json: { ok: false } });
      });
      let broken = true;
      await page.route('https://drive.google.com/thumbnail*', route => {
        if (!broken || !route.request().url().includes('w1000')) return route.fallback();
        return route.fulfill({ contentType: 'image/png', body: 'bad image' });
      });
      await page.evaluate(() => { svCarouselForget(); openCalComments('p_car_shared'); });
      const retry = page.locator('#calNotesStage .sv-car-retry');
      await retry.waitFor({ timeout: 4000 });
      ok(!await page.locator('#calNotesStage [aria-busy="true"]').count() && await page.locator('#calNotesStage a').getAttribute('href') === SHARED_URL, 'staff: a failed read ends loading and offers the folder');
      await page.locator('#calCommentComposer').fill('Keep these words');
      await retry.press('Enter');
      await page.locator('#calNotesStage[data-car="ok"] .sv-car-retry').waitFor({ timeout: 4000 });
      ok(attempts === 2 && await page.locator('#calNotesStage a').getAttribute('href') === SHARED_URL, 'staff: an unreadable cover still offers the folder');
      broken = false;
      await retry.click();
      await page.waitForFunction(() => document.querySelector('#calNotesStage .sv-car-frame img')?.naturalWidth > 0);
      await page.locator('#calNotesStage .cal-thumb-zoom').press('Enter');
      ok(await page.locator('#svThumbZoom.open .sv-tz-x:focus').count() === 1, 'staff: the recovered picture can still be opened with the keyboard');
      await page.keyboard.press('Escape');
      ok(await page.locator('#calNotesStage .cal-thumb-zoom:focus').count() === 1, 'staff: closing returns focus to the recovered picture');
      ok(attempts === 2 && await page.locator('#calCommentComposer').inputValue() === 'Keep these words', 'staff: retrying the image keeps the draft and does not list the folder again');
      // A press before the list is here, and the list then fails at once: the first picture is back, not a skeleton.
      await page.locator('.cal-comments-close').click();
      await page.evaluate(() => {
        const real = window.fetch;
        window.fetch = function (url, init) {
          if (!/"list":true/.test(String(init && init.body))) return real.apply(this, arguments);
          return new Promise((resolve, reject) => { window.__failList = () => { window.fetch = real; reject(new Error('no list')); }; });
        };
        svCarouselForget(); openCalComments('p_car_shared');
      });
      const next = page.locator('#calNotesStage .sv-car-go.is-next');
      await next.waitFor({ timeout: 4000 });
      await page.waitForFunction(() => window.__failList && document.querySelector('#calNotesStage .sv-car-frame > img').complete);
      await next.evaluate(b => { b.click(); setTimeout(window.__failList, 20); });
      await next.waitFor({ state: 'detached', timeout: 4000 });
      await page.waitForTimeout(300);
      ok(await page.locator('#calNotesStage .sv-car-frame').evaluate(f => !f.classList.contains('is-turning') && getComputedStyle(f.querySelector('img')).opacity === '1'), 'staff: a list that fails right after a press leaves the first picture on show');
      await page.locator('.cal-comments-close').click();
      ok(errors.length === 0, 'staff: page errors ' + errors.join(' | '));
      // THE NEXT OPENING (24 Dec 2026): the cover is there before the server answers, and the server is still asked.
      const KEPT = 'syncview_carousel_covers_v1';
      await page.waitForFunction(([k, id]) => (localStorage.getItem(k) || '').includes(id), [KEPT, FILE_IDS[0]], { timeout: 5000 });
      ok(!(await page.evaluate(k => localStorage.getItem(k), KEPT)).includes(folderIdOf(PRIVATE_URL)), 'staff: only covers that could be shown are kept');
      const again = await ctx.newPage();
      const waiting = [];
      await again.route('**/functions/v1/thumbnail-folder-resolve*', route => (route.request().method() === 'POST' ? void waiting.push(route) : route.fallback()));
      await again.goto(origin + '/index.html#calendar', { waitUntil: 'domcontentloaded' });
      await again.waitForFunction(() => typeof navTo === 'function');
      await again.evaluate(() => navTo('calendar'));
      await again.locator('#calView').waitFor();
      await again.evaluate(({ posts, client }) => {
        _calInvalidateActiveLoad(); calState.loading = false; calState.error = ''; calState.client = client; calState.posts = posts;
        calState.view = 'month'; calState.monthFilter = 'all'; calState.statusFilter = 'all'; _calSavePins([client]); _calRenderShell(); _calRenderBody();
      }, { posts: rows(SLUG).filter(r => r.name), client: CLIENT });
      const mini = again.locator('.cal-month-pill', { hasText: 'Carousel shared' }).locator('.sv-car-mini');
      await mini.waitFor({ timeout: 10000 });
      ok((await mini.textContent()).includes('3') && waiting.some(r => r.request().postDataJSON().folder_url === SHARED_URL), 'staff: the next opening shows the cover while the server is still being asked');
      for (const r of waiting.splice(0)) await r.fulfill({ headers: CORS, json: r.request().postDataJSON().folder_url === SHARED_URL ? { ok: true, state: 'ok', count: 5, first_file_id: FILE_IDS[1] } : { ok: true, state: 'not_shared' } });
      await again.waitForFunction(() => [...document.querySelectorAll('.cal-month-pill .sv-car-mini')].some(m => m.textContent.includes('5')), null, { timeout: 5000 });
      ok(true, 'staff: a changed folder replaces the kept cover');
      await again.waitForFunction(([k, id]) => (localStorage.getItem(k) || '').includes(id), [KEPT, FILE_IDS[1]], { timeout: 5000 });
      // Signing out with the save still waiting its second, and then with an answer still on its way.
      const askAgain = () => again.evaluate(() => { svCarouselLook(calState.posts.find(p => p.name === 'Carousel shared'), true); });
      const answer = count => waiting.splice(0).forEach(r => r.fulfill({ headers: CORS, json: { ok: true, state: 'ok', count, first_file_id: FILE_IDS[1] } }));
      for (const late of ['a save still waiting', 'an answer still on its way']) {
        await askAgain();
        for (let i = 0; i < 50 && !waiting.length; i++) await again.waitForTimeout(50);
        ok(waiting.length > 0, 'staff: the folder is asked for again (' + late + ')');
        if (late === 'a save still waiting') {
          answer(7);
          await again.waitForFunction(() => svCarouselLook(calState.posts.find(p => p.name === 'Carousel shared')).count === 7, null, { timeout: 5000, polling: 50 });
          await again.evaluate(() => _syncviewStaffPurgeSensitiveState());
        } else {
          await again.evaluate(() => _syncviewStaffPurgeSensitiveState());
          answer(8);
        }
        await again.waitForTimeout(1500);
        ok(await again.evaluate(k => localStorage.getItem(k), KEPT) === null, 'staff: signing out forgets the covers, also with ' + late);
      }
      await again.close();
      await ctx.close();
    }

    // ---- 4. NARROW images (OPEN_REPAIRS 711): the badge and "Open in Drive" always sit inside the picture, never overlap ----
    {
      const boxesOk = async (page, wrapSel, label) => {
        const r = await page.evaluate(sel => {
          const out = [];
          document.querySelectorAll(sel).forEach(w => {
            const img = w.querySelector('img'); const bdg = w.querySelector('.sv-car-bdg');
            if (!img || !bdg) return;
            const ib = img.getBoundingClientRect();
            const pills = [...bdg.querySelectorAll(':scope > .sv-car-pill')].filter(p => p.getBoundingClientRect().width > 0);
            const bx = pills.map(p => p.getBoundingClientRect());
            const inside = bx.every(b => b.left >= ib.left - 0.5 && b.right <= ib.right + 0.5 && b.top >= ib.top - 0.5 && b.bottom <= ib.bottom + 0.5);
            const apart = bx.length < 2 || bx[0].right <= bx[1].left + 0.5;
            const clipped = pills.some(p => p.scrollWidth > p.clientWidth + 1);
            out.push({ w: Math.round(ib.width), inside, apart, clipped, n: bx.length, text: pills.map(p => p.textContent.trim()).join(' | '), openLabel: (bdg.querySelector('.is-open') || {}).dataset?.tip });
          });
          return out;
        }, wrapSel);
        ok(r.length > 0, label + ': a badge was drawn');
        r.forEach(x => ok(x.inside && x.apart && !x.clipped && x.n === 2 && x.openLabel === 'Open in Drive', label + ' at ' + x.w + ' px: both parts inside the picture, apart, not cut (' + JSON.stringify(x) + ')'));
        return r;
      };
      for (const theme of ['light', 'dark']) {
        const calls = { preview: [], images: [], writes: [] };
        const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: theme, reducedMotion: 'reduce' });
        await install(ctx, origin, calls);
        await seedStaffGate(ctx);
        await ctx.addInitScript(t => localStorage.setItem('syncview_theme', t), theme);
        const page = await ctx.newPage();
        await page.goto(origin + '/index.html#calendar', { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => typeof navTo === 'function');
        await page.evaluate(() => navTo('calendar'));
        await page.locator('#calView').waitFor();
        await page.evaluate(({ posts, client }) => {
          _calInvalidateActiveLoad(); calState.loading = false; calState.error = ''; calState.client = client; calState.posts = posts;
          calState.view = 'organizer'; calState.monthFilter = 'all'; calState.statusFilter = 'all'; _calSavePins([client]); _calRenderShell(); _calRenderBody();
        }, { posts: rows(SLUG).filter(r => r.name), client: CLIENT });
        await page.waitForSelector('.cal-card-thumb .sv-car-wrap .sv-car-bdg', { timeout: 15000 });
        await boxesOk(page, '.cal-card-thumb .sv-car-wrap', 'staff Sheet card (' + theme + ')');
        await shot(page, 'narrow-staff-card-' + theme);
        for (const w of [260, 190, 150, 110, 80]) {
          await page.addStyleTag({ content: `.sv-car-wrap > img { width: ${w}px !important; max-height: none !important; height: auto !important; }` });
          await page.waitForTimeout(120);
          await boxesOk(page, '.cal-card-thumb .sv-car-wrap', 'staff Sheet card forced (' + theme + ')');
          if (w === 110 || w === 190) await shot(page, `narrow-staff-card-${theme}-${w}`);
        }
        await ctx.close();
      }
      // client link: the card view's stage and the expanded thumbnail, at narrow widths, on a phone and on a desktop
      for (const [label, width, height] of [['desktop', 1280, 860], ['phone', 360, 780]]) {
        const { ctx, page } = await openClientMonth(browser, origin, { width, height });
        await page.waitForSelector('.cal-month-pill .sv-car-mini', { timeout: 15000 });
        await page.locator('.cal-month-pill', { hasText: 'Carousel shared' }).locator('.cal-month-pill-thumb').click();
        await page.waitForSelector('#calNotesStage .sv-car-frame img', { timeout: 10000 });
        for (const w of [260, 190, 150, 110, 80]) {
          await page.addStyleTag({ content: `.sv-car-frame > img { width: ${w}px !important; max-width: none !important; max-height: none !important; height: auto !important; }` });
          await page.waitForTimeout(120);
          await boxesOk(page, '#calNotesStage .sv-car-frame', 'client card view ' + label + ' forced');
        }
        await ctx.close();
      }
    }
    console.log(`carousel-preview-browser: ${checks} checks passed`);
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });
