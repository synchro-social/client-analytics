'use strict';
// A video that leaves out a network its client uses is said in two places (supabase/functions/_shared/missed-networks.mjs has the
// rule; here is the page). Opens the real page offline and proves:
//   1. Post page: the line stands on that post in the list, on no other, and names the network; a post that is out says so;
//   2. Add opens that network for that client, with the card picked and the same day and hour, and posts nothing;
//      a card already Posted is picked too; a video made from a file fills in the day and says to pick the file again;
//   3. Skip is kept for that post; one that was not saved stays and says so; the line goes when it is saved;
//      a post just sent has the line beside the button too, with the same two answers;
//   4. Today, on a computer and in the phone interface: the row, apart from "Didn't go out", with both answers.
// Nothing is ever posted: every function is answered here. MISSED_SHOT_DIR saves pictures.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffIdentity } = require('../qa/staff-gate-seed.js');

const ADMIN = { id: 'qa_admin', name: 'QA Admin', role: 'admin', team: null };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
const CLIENT = (fs.readFileSync(path.join(__dirname, '..', 'src', 'index', '070-core-client-names.js.part'), 'utf8').match(/'[^']+'/g) || [])
  .map((q) => q.slice(1, -1)).find((n) => n.toLowerCase().replace(/[^a-z]/g, '') === 'sidneylaruel');
const SLUG = 'sidneylaruel', TZ = 'America/New_York', DAY = 86400000;
const CLIENTS_CSV = `client_name,postforme_account_id,postforme_instagram_account_id,postforme_facebook_account_id\r\n"${CLIENT}","spc_fixtureTikTok0001","spc_fixtureInstagram01",\r\n`;
// Noon there, three days on; and two days ago.
const soon = (() => { const d = new Date(Date.now() + 3 * DAY); d.setUTCHours(17, 0, 0, 0); return d; })(), past = new Date(Date.now() - 2 * DAY);
const net = (status, at) => ({ name: 'tiktok', side: 'tiktok', id: 'x', status, due: at.toISOString(), tz: TZ, posted: status === 'posted' ? at.toISOString() : '', error: '', made: past.toISOString() });
const miss = (id, name, card, status, at) => ({ client: SLUG, key: { side: 'tiktok', id }, posts: [id], card, name, nets: [net(status, at)], missing: ['linkedin'], out: status === 'posted', at: at.toISOString() });
const row = (id, title, status, at) => ({ id, client: CLIENT, title, status, scheduled_for: at.toISOString(), timezone: TZ, created_at: past.toISOString(), updated_at: past.toISOString(), posted_at: status === 'posted' ? at.toISOString() : '', error: '' });
const ROWS = [row('t1', 'Three habits that keep you stuck', 'scheduled', soon), row('t2', 'What nobody tells you about rest', 'scheduled', new Date(+soon + DAY)), row('t3', 'Made from a file', 'scheduled', new Date(+soon + 2 * DAY)), row('t4', 'The question I ask every morning', 'posted', past)];
const approved = { video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved', status: 'Approved' }, posted = { video_status: 'Posted', graphic_status: 'Posted', caption_status: 'Posted', status: 'Posted' };
const iso = (d) => new Date(d).toISOString().slice(0, 10);
const POSTS = [
  { id: 'p1', client: SLUG, name: 'Video 15', scheduled_date: iso(soon), order_index: 1, asset_url: 'https://f.io/a', caption: 'Three habits', ...approved },
  { id: 'p4', client: SLUG, name: 'Video 12', scheduled_date: iso(past), order_index: 2, asset_url: 'https://f.io/b', caption: 'The question', ...posted },
];
const SHOTS = process.env.MISSED_SHOT_DIR || '';

(async () => {
  const server = await serveStatic(), base = `http://127.0.0.1:${server.address().port}`, browser = await chromium.launch();
  let checks = 0;
  const ok = (v, m) => { assert.ok(v, m); checks++; };
  const open = async (opts = {}) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, ...opts.context });
    const T = { skips: [], refuse: false, missed: [miss('t1', 'Video 15', 'p1', 'scheduled', soon), miss('t3', 'Made from a file', '', 'scheduled', new Date(+soon + 2 * DAY)), miss('t4', 'Video 12', 'p4', 'posted', past)] };
    await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => {
      const req = route.request(), url = req.url(), json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      if (/key-verify/.test(url)) return json({ ok: true, role: 'admin', member: ADMIN });
      if (!opts.as && /\/gviz\/tq/.test(url)) return route.fulfill({ status: 200, contentType: 'text/csv', headers: cors, body: new URL(url).searchParams.get('sheet') === 'Clients Info' ? CLIENTS_CSV : 'col\r\n' });
      if (/\/rest\/v1\/syncview_runtime_flags/.test(url)) return json([['tiktok_upload_source', { source: 'supabase' }], ['post_sources_v1', { all: true }], ['post_networks_v1', { all: true }], ...(opts.phone ? [['phone_ui_v1', { all: true }]] : [])].filter(([key]) => url.includes(key)).map(([key, value]) => ({ key, value })));
      if (/\/rest\/v1\/clients/.test(url)) return json([{ slug: opts.as ? 'fixtureclient' : SLUG, display_name: opts.as || CLIENT, active: true, kind: 'client' }]);
      if (/\/rest\/v1\/calendar_posts\b/.test(url) && /[?&]client=eq\./.test(url)) return json(POSTS);
      if (/functions\/v1\/post-source\b/.test(url)) return json({ ok: true, media_url: 'https://data.postforme.dev/v/1', file_name: 'video.mp4', rendition: 'original', bytes: 28291416, width: 1080, height: 1920, duration_seconds: 57, thumb_url: '', thumb_note: '', metadata_fields: [] });
      if (/functions\/v1\/(instagram|tiktok)-upload(\?|$)/.test(url)) {
        const b = JSON.parse(req.postData() || '{}');
        assert.ok(b.action !== 'cancel' && (b.action !== 'create' || opts.sends), 'the page must not post or cancel');
        if (b.action === 'create') { T.sent = b.idempotencyKey; T.missed = [miss(T.sent, 'Video 15', 'p1', 'scheduled', soon)]; return json({ ok: true, id: T.sent, status: 'scheduled' }); }
        if (b.action === 'missed_networks') return json({ ok: true, missed: T.missed });
        if (b.action === 'failed_cards') return json({ ok: true, cards: [{ client: 'fixtureclient', id: 'p9', name: 'Video 9', date: iso(past), nets: [{ ...net('failed', past), error: 'Too long' }] }], changed: [], loose: [], missed: T.missed.filter((f) => f.out).map((f) => ({ ...f, client: 'fixtureclient' })) });   // Today leaves the test client out
        if (b.action === 'skip_networks') { T.skips.push([b.side, b.id, b.networks].join(':')); if (T.refuse) return json({ ok: false }, 500); T.missed = T.missed.filter((f) => f.key.id !== b.id); return json({ ok: true }); }
        if (b.action === 'list') return json({ ok: true, rows: /tiktok-upload/.test(url) ? ROWS : [] });
      }
      return json(/\/rest\/v1\//.test(url) ? [] : {});
    });
    await seedStaffIdentity(context, ADMIN);
    const page = await context.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    return { context, page, T, errors };
  };
  const shot = async (page, name, clip) => { if (SHOTS) { await page.waitForTimeout(500); await (clip ? page.locator(clip).first() : page).screenshot({ path: path.join(SHOTS, name + '.png') }); } };
  const post = async (page) => {
    await page.goto(base + '/post', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#tkClientInput', { timeout: 20000 });
    await page.fill('#tkClientInput', CLIENT); await page.press('#tkClientInput', 'Enter');
    await page.waitForSelector('#tkQueueCol .tk-miss', { timeout: 10000 });
  };
  const item = (page, title) => page.locator('#tkQueueCol .tk-queue-item', { hasText: title });
  const closeBox = (page) => page.evaluate(() => { document.getElementById('confirmOverlay')?.classList.remove('active'); document.querySelectorAll('dialog[open]').forEach((d) => d.close()); });
  const form = (page) => page.evaluate(() => ({ side: tkState.platform, client: igState.client, card: igState.source.cardId, s: igState.schedule }));
  const wanted = (at) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: '2-digit' }).formatToParts(at).map((x) => [x.type, x.value])); return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute} ${p.dayPeriod}`; };
  try {
    {
      const { context, page, T, errors } = await open();
      await post(page);
      ok(await page.locator('#tkQueueCol .tk-miss').count() === 2, 'one line on each post that leaves something out');
      ok(/^LinkedIn isn't scheduled for this video\s*Add LinkedIn\s*Skip$/.test((await item(page, 'Three habits').locator('.tk-miss').innerText()).trim()), 'it says which network');
      ok(!await item(page, 'What nobody').locator('.tk-miss').count(), 'and nothing on the others');
      await shot(page, 'post-page');
      await page.setViewportSize({ width: 390, height: 844 });
      ok(await page.evaluate(() => [...document.querySelectorAll('.tk-miss')].every((m) => m.scrollWidth <= m.clientWidth + 1)), 'it fits on a phone');
      await page.setViewportSize({ width: 1440, height: 900 });

      // SKIP
      T.refuse = true;
      await item(page, 'Made from a file').getByRole('button', { name: 'Skip' }).click();
      await page.getByText('That was not saved').waitFor();
      ok(await page.locator('#tkQueueCol .tk-miss').count() === 2, 'not saved: it stays');
      T.refuse = false; await closeBox(page);
      const kept = T.missed;
      await item(page, 'Made from a file').getByRole('button', { name: 'Skip' }).click();
      await item(page, 'Made from a file').locator('.tk-miss').waitFor({ state: 'detached' });
      assert.deepEqual(T.skips, ['tiktok:t3:linkedin', 'tiktok:t3:linkedin']); checks++;
      T.missed = kept;

      // ADD, from a card still to go out: its day and hour come along
      await item(page, 'Three habits').getByRole('button', { name: 'Add LinkedIn' }).click();
      await page.waitForFunction(() => igState.source && igState.source.cardId === 'p1' && igState.source.state === 'ready', null, { timeout: 10000 });
      let f = await form(page);
      ok(f.side === 'linkedin' && f.client === CLIENT, 'Add opens LinkedIn for that client');
      assert.equal(`${f.s.date} ${f.s.hour}:${f.s.minute} ${f.s.ampm}`, wanted(soon)); checks++;
      ok(f.s.tz === TZ && !f.s.postNow, 'where it was scheduled, and not right away');
      await shot(page, 'post-page-after-add');
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }
    {
      // From a file: no card to pick.
      const { context, page, errors } = await open();
      await post(page);
      await item(page, 'Made from a file').getByRole('button', { name: 'Add LinkedIn' }).click();
      await page.getByText('Pick the video again').waitFor();
      await page.waitForFunction(() => !!igState.schedule.date);
      const f = await form(page);
      ok(f.side === 'linkedin' && !f.card, 'no card is guessed');
      assert.equal(`${f.s.date} ${f.s.hour}:${f.s.minute} ${f.s.ampm}`, wanted(new Date(+soon + 2 * DAY))); checks++;
      // One that is out already, from the Done list.
      await closeBox(page);
      await page.click('#tkPlatTiktok');
      await page.click('#tkQueueCol .tk-q-tab:nth-child(3)');
      ok(/This video isn't on LinkedIn/.test(await item(page, 'The question').locator('.tk-miss').innerText()), 'a post that is out says so');
      await item(page, 'The question').getByRole('button', { name: 'Add LinkedIn' }).click();
      await page.waitForFunction(() => igState.source && igState.source.cardId === 'p4', null, { timeout: 10000 }); checks++;   // the card is Posted, and its day is over
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }
    {
      // JUST SENT: beside the button, without a scroll to the list.
      const { context, page, T, errors } = await open({ sends: true });
      await post(page);
      ok(await page.locator('.tk-miss-sent:visible').count() === 0, 'nothing beside the button before');
      await page.evaluate(() => { document.getElementById('tkSrcCardBtn').click(); });
      await page.click('#tkSrcCardMenu [data-sv-select-option][data-value="p1"]');
      await page.waitForSelector('#tkSrcReady');
      await page.evaluate((day) => { tkState.schedule.at = day + 'T12:00'; }, iso(soon));
      await page.click('#tkSubmit');
      const beside = page.locator('#tkFormCol .tk-miss-sent .tk-miss');
      await beside.waitFor({ timeout: 10000 });
      await closeBox(page);
      assert.match(await beside.innerText(), /LinkedIn isn't scheduled for the last video/); checks++;
      await shot(page, 'post-page-just-sent');
      await page.setViewportSize({ width: 390, height: 844 });
      ok(await beside.evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1), 'it fits on a phone');
      await page.setViewportSize({ width: 1440, height: 900 });
      await beside.getByRole('button', { name: 'Skip' }).click();
      await beside.waitFor({ state: 'detached' });
      assert.deepEqual(T.skips, ['tiktok:' + T.sent + ':linkedin']); checks++;
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }
    {
      // TODAY
      const { context, page, T, errors } = await open({ as: 'Fixture client' });
      await page.goto(base + '/#today', { waitUntil: 'domcontentloaded' });
      const it = page.locator('.tdy-rw[data-k^="m:"]');
      await page.locator('.tdy-rw[data-k^="f:"]').waitFor({ timeout: 20000 });
      ok(await it.count() === 0, "not among the posts that didn't go out");
      await page.locator('.tdy-rg', { hasText: 'Missed a platform' }).click();
      await it.first().waitFor({ timeout: 5000 });
      ok(await it.count() === 1, 'a heading of its own');
      assert.match(await it.innerText(), /Video 12[\s\S]*Posted, but not on LinkedIn[\s\S]*On TikTok since/); checks++;
      assert.deepEqual(await it.locator('.tdy-pair button').allInnerTexts(), ['Add LinkedIn', 'Skip']); checks++;
      await shot(page, 'today');
      await it.getByRole('button', { name: /^Skip/ }).click();
      await it.waitFor({ state: 'detached', timeout: 10000 });
      assert.deepEqual(T.skips, ['tiktok:t4:linkedin']); checks++;
      ok(!await page.locator('.tdy-rg', { hasText: 'Missed a platform' }).count(), 'and its heading goes with it');
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }
    {
      const { context, page, T, errors } = await open({ as: 'Fixture client', phone: true, context: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } });
      await page.goto(base + '/#today', { waitUntil: 'domcontentloaded' });
      const it = page.locator('#svp .svp-tr', { hasText: 'Not on LinkedIn' });
      await it.first().waitFor({ timeout: 20000 });
      assert.deepEqual(await page.locator('#svp .svp-tr b').allInnerTexts(), ['Video 9', 'Video 12']); checks++;   // what did not go out at all comes first
      assert.match(await it.innerText(), /Video 12[\s\S]*Not on LinkedIn[\s\S]*On TikTok since[\s\S]*Add LinkedIn[\s\S]*Skip/); checks++;
      await shot(page, 'today-phone');
      await it.locator('[data-act=missskip]').click();
      await it.waitFor({ state: 'detached', timeout: 10000 });
      assert.deepEqual(T.skips, ['tiktok:t4:linkedin']); checks++;
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }
  } finally { await browser.close(); server.close(); }
  console.log(`missed-networks-browser: ${checks} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
