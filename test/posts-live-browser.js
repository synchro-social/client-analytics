'use strict';
// The live post of a card: icons that open it, and its views, likes and comments (src/index/198, supabase/functions/posts-live-read).
// Offline, made-up clients. Proves:
//   1. the team's Sheet: a Posted card gets the networks on its date line, each a link to the post itself, and its numbers in the
//      foot; it gets no taller; a card with no post, or an address that is not Instagram's or TikTok's, looks as before;
//   2. Month and Week: one number and two numbers, with the icons, inside the small card;
//   3. the client's Sheet: the numbers stand under the card, every card is as high as the next, and a caption opened to read makes
//      only its own card taller; the read is made with the link's own token, and never asks the Post page anything;
//   4. phones: the client's rows and the team's open post have them, big enough for a finger;
//   5. a read that fails shows nothing and says nothing.
// LIVE_SHOT_DIR saves pictures.
const assert = require('assert/strict');
const path = require('path');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet, cards } = require('../qa/calendar-scroll-perf/measure.js');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');
const { SLUG, CLIENT, TOKEN, FRAME, open } = require('./fixtures/review-stage-fixture.js');

const SHOTS = process.env.LIVE_SHOT_DIR || '';
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
const IG = 'https://www.instagram.com/p/Fixture0001/', TT = 'https://www.tiktok.com/@fixture/video/7000000000000000001';
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const posted = { status: 'Posted', video_status: 'Posted', graphic_status: 'Posted', caption_status: 'Posted' };
// c1 is on both networks, c2 on Instagram without a view count, c3 was not found, c4 has an address that is neither.
const RESULT = {
  ok: true,
  live: { c1: { tiktok: TT, instagram: IG }, c2: { instagram: IG }, c4: { instagram: 'https://example.invalid/x' } },
  stats: { c1: { instagram: { views: 12430, likes: 832, comments: 41, day: '2027-01-04' }, tiktok: { views: 8120, likes: 604, comments: 17, day: '2027-01-03' } }, c2: { instagram: { likes: 468, comments: 0 } }, c4: { instagram: { views: 5 } } },
};
const NAMES = ['The first one', 'Three habits that keep you stuck', 'What nobody tells you about rest', 'The question I ask every morning', 'A letter to my younger self'];
const LONG = Array(12).fill('Most people try harder when they feel stuck. Try smaller instead.').join('\n\n');

(async () => {
  const server = await serveStatic(), origin = `http://127.0.0.1:${server.address().port}`, browser = await chromium.launch();
  let checks = 0;
  const ok = (v, m) => { assert.ok(v, m); checks++; }, same = (a, b, m) => { assert.deepEqual(a, b, m); checks++; };
  const shot = async (page, name) => { if (SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
  const answer = (to, asked = [], body = RESULT, status = 200) => to.route('**/functions/v1/posts-live-read', (route) => {
    const r = route.request();
    if (r.method() === 'POST') asked.push({ body: JSON.parse(r.postData() || '{}'), token: r.headers()['x-syncview-client-token'] || '', key: !!r.headers()['x-syncview-key'] });
    return route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) });
  });
  const teamSheet = (body, status, asked) => {
    const list = cards(5);
    NAMES.forEach((name, i) => Object.assign(list[i], posted, { name, scheduled_date: day(0) }));
    return openSheet(browser, origin, 5, { width: 1440, height: 900, zoom: 's', cards: list, before: (page) => answer(page, asked, body, status) });
  };
  const view = async (page, v) => { await page.evaluate((x) => { onCalViewChange(x); if (x === 'month') calMonthToday(); if (x === 'week') calWeekToday(); }, v); await page.waitForSelector(v === 'month' ? '.cal-month-pill' : '.cal-week-card'); await sleep(500); };
  const tile = (page) => page.evaluate(() => {
    const t = [...document.querySelectorAll('.cal-tile[data-preview-post="c1"]')].find((x) => x.offsetHeight), box = t.getBoundingClientRect();
    return { nums: [...t.querySelectorAll('.cp-tile-nums > span')].map((x) => x.textContent.trim()), links: [...t.querySelectorAll('.cp-tile-doors a')].map((a) => a.href), inside: [...t.querySelectorAll('.cp-tile *')].every((x) => { const r = x.getBoundingClientRect(); return r.left >= box.left && r.right <= box.right + 1 && r.bottom <= box.bottom + 1; }) };
  });
  try {
    {
      // 1 and 2. THE TEAM
      const asked = [], { ctx, page, errors } = await teamSheet(RESULT, 200, asked);
      await page.waitForSelector('.cp-live', { timeout: 15000 });
      const of = (id) => page.evaluate((pid) => { const c = document.querySelector(`#calStrip .cal-card[data-pid="${pid}"]`); return { links: [...c.querySelectorAll('.cp-live')].map((a) => a.href), nums: [...c.querySelectorAll('.cp-stats > span')].map((x) => x.textContent.trim()), say: c.querySelector('.cp-stats')?.dataset.tip || '', h: c.offsetHeight, wide: c.scrollWidth > c.clientWidth }; }, id);
      const [a, b, c, d] = [await of('c1'), await of('c2'), await of('c3'), await of('c4')];
      same(a.links, [IG, TT]); same(b.links, [IG]);
      same(a.nums, ['21K', '1.4K', '58'], 'the two networks added up');
      same(a.say, 'Instagram on Jan 4: 12,430 views, 832 likes, 41 comments. TikTok on Jan 3: 8,120 views, 604 likes, 17 comments', 'each network on hover, with the day it was counted');
      same(b.nums, ['468', '0'], 'views Instagram does not give are left out, a real zero is said');
      ok(!c.links.length && !c.nums.length, 'a post nobody found looks as before');
      ok(!d.links.length && !d.nums.length, 'only Instagram and TikTok addresses are links');
      ok(a.h === c.h && b.h === c.h && !a.wide, 'the card gets no taller and nothing sticks out');
      ok(asked.length === 1 && asked[0].key && !asked[0].token, 'asked once, as the team');
      await shot(page, 'team-sheet');
      await view(page, 'month'); let t = await tile(page);
      same(t.nums, ['21K']); same(t.links, [IG, TT]); ok(t.inside, 'Month: inside the small card'); await shot(page, 'team-month');
      await view(page, 'week'); t = await tile(page);
      same(t.nums, ['21K', '1.4K']); same(t.links, [IG, TT]); ok(t.inside, 'Week: inside the small card'); await shot(page, 'team-week');
      same(errors, []); await ctx.close();
    }
    for (const [body, status] of [[{ ok: false, error: 'read_failed' }, 503], [{}, 200]]) {
      // 5. NO ANSWER
      const asked = [], { ctx, page, errors } = await teamSheet(body, status, asked);
      for (let i = 0; i < 50 && !asked.length; i++) await sleep(100);
      await sleep(700);
      ok(asked.length && !await page.locator('.cp-live, .cp-stats, .cp-result').count(), 'no answer: nothing is shown');
      same(errors, []); await ctx.close();
    }
    for (const phone of [false, true]) {
      // 3 and 4. THE CLIENT
      const list = NAMES.map((name, i) => { const st = i && i < 4 ? 'Posted' : 'Client Approval'; return { id: 'c' + i, client: SLUG, name, status: st, order_index: i, updated_at: '2026-10-10T12:00:00.000Z', scheduled_date: day(0), video_status: st, graphic_status: st, caption_status: st, asset_url: FRAME, thumbnail_url: 'https://media.fixture.test/poster-p.png?' + i, caption: i === 1 ? LONG : 'Rest is part of the work.', cta: i % 2 ? 'Comment HABITS' : '', video_deliverable_id: 'd' + i, graphic_deliverable_id: 'g' + i, linear_issue_id: '', video_tweaks: '[]', graphic_tweaks: '[]', caption_tweaks: '[]', comments: [], graphic_comments: [], caption_comments: [] }; });
      const { page } = await open(browser, origin, { stage: 'client', collab: true, flags: 'on', polish: true, nativeReceipts: true, project: true, width: phone ? 390 : 1440, height: phone ? 844 : 900, context: phone ? { isMobile: true, hasTouch: true } : {}, state: { cards: list, upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 } });
      const asked = [], errors = [], postPage = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('request', (r) => { if (/instagram-upload/.test(r.url())) postPage.push(r.url()); });
      await answer(page, asked);
      if (phone) await page.addInitScript(() => { try { localStorage.setItem('sv-phone-ui', 'new'); } catch (e) {} });
      await page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => typeof calState === 'object' && !calState.loading && calState.posts.length > 0, null, { timeout: 30000 });
      if (phone) {
        await page.evaluate(() => { calState.view = 'organizer'; window.svpTell('cal'); });
        const nums = page.locator('#svp .svp-c-row[data-id="c1"] .svp-rownums').first();
        await nums.waitFor({ timeout: 15000 });
        same(await nums.locator(':scope > span').allTextContents(), ['21K', '1.4K', '58'], "the client's phone: all three beside Posted");
        ok(await nums.evaluate((e) => e.getBoundingClientRect().right <= innerWidth), 'on the screen');
        ok(!await page.locator('#svp .svp-c-row[data-id="c3"] .svp-rownums').count(), 'none on a post nobody found');
        await shot(page, 'client-phone');
        await page.locator('#svp .svp-c-row[data-id="c1"]').first().click();
        const line = page.locator('#svp .svp-rvw:has(.svp-live):visible').first(); await line.waitFor({ timeout: 15000 }); await sleep(600);
        same(await line.locator('.svp-live').evaluateAll((a) => a.map((x) => x.href)), [IG, TT], 'the open post has the way to it');
        same(await line.locator('.svp-rownums > span').allTextContents(), ['21K', '1.4K', '58']);
        ok(await line.locator('.svp-live').evaluateAll((a) => a.every((x) => { const r = x.getBoundingClientRect(); return r.width >= 44 && r.height >= 44 && r.right <= innerWidth; })), 'big enough for a finger, and on the screen');
        await shot(page, 'client-phone-post');
      } else {
        await page.evaluate(() => onCalViewChange('organizer'));
        await page.waitForSelector('.cp-result', { timeout: 15000 }); await sleep(800);
        const look = () => page.evaluate(() => [...document.querySelectorAll('#calStrip > .cal-card[data-pid]')].map((c) => { const r = c.querySelector('.cp-result'), b = c.getBoundingClientRect(), q = r && r.getBoundingClientRect(); return { id: c.dataset.pid, h: c.offsetHeight, under: q ? q.top >= b.bottom && q.left >= b.left && q.right <= b.right : null, words: r ? r.querySelector('.cp-result-nums').innerText.replace(/\s+/g, ' ').trim() : '', links: r ? [...r.querySelectorAll('a')].map((a) => a.href) : [] }; }));
        const one = async (id) => (await look()).find((c) => c.id === id), all = await look(), high = all[0].h;
        ok(all.length === 5 && all.every((c) => c.h === high), 'every card is as high as the next: ' + all.map((c) => c.h));
        same((({ under, words, links }) => ({ under, words, links }))(await one('c1')), { under: true, words: '21K views 1.4K likes 58 comments', links: [IG, TT] }, 'under the card, with words');
        same((await one('c2')).words, '468 likes 0 comments');
        ok((await one('c3')).under === null && (await one('c4')).under === null, 'nothing under a card without a post');
        ok(!await page.locator('#calStrip .cp-stats').count(), 'not a second time inside the card');
        await shot(page, 'client-sheet');
        const more = page.locator('#calStrip .cal-card[data-pid="c1"] .cal-cap-toggle:visible');
        await more.click(); await sleep(400);
        const opened = await look();
        ok(opened.find((c) => c.id === 'c1').h > high + 100 && opened.filter((c) => c.id !== 'c1').every((c) => c.h === high), 'a caption opened to read makes only its own card taller: ' + opened.map((c) => c.h));
        ok((await one('c1')).under, 'its numbers go down with it');
        await shot(page, 'client-sheet-opened');
        await more.click(); await sleep(400);
        ok((await look()).every((c) => c.h === high), 'and back');
        await view(page, 'month'); let t = await tile(page);
        same(t.nums, ['21K']); same(t.links, [IG, TT]); ok(t.inside); await shot(page, 'client-month');
        await view(page, 'week'); t = await tile(page);
        same(t.nums, ['21K', '1.4K']); ok(t.inside); await shot(page, 'client-week');
      }
      ok(asked.length >= 1 && asked.every((x) => x.token === TOKEN && !x.key && x.body.client === SLUG), "asked with the link's own token, for its own client");
      same(postPage, [], 'a client link never asks the Post page'); same(errors, []);
      await page.context().close();
    }
    {
      // 4. THE TEAM'S OPEN POST ON A PHONE
      const S = await createEnv({ context: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } }), pid = 'p_t1';
      Object.assign(S.card(pid), posted, { scheduled_date: day(-2), name: NAMES[2] });
      await answer(S.ctx, [], { ok: true, live: { [pid]: RESULT.live.c1 }, stats: { [pid]: RESULT.stats.c1 } });
      const page = await S.newPage(), errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.addInitScript(() => { try { localStorage.setItem('sv-phone-ui', 'new'); } catch (e) {} });
      await S.openCalendar(page); await sleep(2500);
      await page.evaluate((p) => { svpCalShow(p); svpOpen(p, false, null); }, pid);
      const links = page.locator('#svp .svp-open .svp-live');
      await links.first().waitFor({ timeout: 15000 }); await sleep(600);
      same(await links.evaluateAll((a) => a.map((x) => x.href)), [IG, TT]);
      ok(await links.evaluateAll((a) => a.every((x) => { const r = x.getBoundingClientRect(); return r.width >= 44 && r.height >= 44 && r.right <= innerWidth; })), 'big enough for a finger, and on the screen');
      same(await page.locator('#svp .svp-open .svp-nums > span').allTextContents(), ['21K', '1.4K', '58']);
      await shot(page, 'team-phone-post');
      same(errors, []); await S.close();
    }
  } finally { await browser.close(); server.close(); }
  console.log(`posts-live-browser: ${checks} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
