'use strict';
/*
 * A card knows what the Post page did with it (Sidney, 23 Dec 2026; src/index/198-card-posts.js.part).
 *
 *  - Scheduled, posted and failed posts show on the card's own date line, with the networks; the card gets no taller.
 *  - A card the Post page never sent looks exactly as before, and nothing is said about a post made by hand.
 *  - Red only for a failure, gone once the card is Posted. A post on another day keeps the card's day on the line.
 *  - "Try again" is checked where the Post page is: test/post-from-card-browser.js, section 11.
 *  - A post still to go out to an Instagram that is signed out says so, with the way to connect it again.
 *  - Month and Week say "Didn't go out" in red where they said Scheduled.
 *  - Changes asked on a card that is set to go out: it asks if that post should be cancelled too, for every network.
 *  - A change asked on the client's link after the post was made: red on the card, Month and Week, until somebody answers.
 *  - A failed or old answer changes nothing.
 *
 * Fully offline, fictional cards, the page's clock pinned. CARD_POSTS_SHOT_DIR saves screenshots.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet, cards } = require('../qa/calendar-scroll-perf/measure.js');

const SHOTS = process.env.CARD_POSTS_SHOT_DIR || '';
let checks = 0;
const failures = [];
const expect = (value, message) => { if (value) { checks++; console.log('  ok  ' + message); } else { failures.push(message); console.error('FAIL  ' + message); } };
const NOW = new Date('2026-12-23T18:00:00Z');   // noon in the time zone the posts were scheduled in
const TZ = 'America/Costa_Rica';
const net = (name, status, due, more) => Object.assign({ name, side: name === 'tiktok' ? 'tiktok' : 'instagram', status, due, tz: TZ, posted: '', error: '', made: '2026-12-20T10:00:00.000Z' }, more);
const DAYS = ['2026-12-21', '2026-12-23', '2026-12-23', '2026-12-24', '2026-12-22', '2026-12-22', '2026-12-28', '2026-12-23'];
const ANSWER = {
  c1: [net('instagram', 'posted', '2026-12-21T15:00:00Z', { posted: '2026-12-21T15:01:00Z' }), net('tiktok', 'posted', '2026-12-21T15:00:00Z', { posted: '2026-12-21T15:01:00Z' })],
  c2: [net('instagram', 'scheduled', '2026-12-24T00:00:00Z'), net('tiktok', 'scheduled', '2026-12-24T00:00:00Z')],   // 6 PM on the 23rd there
  c3: [net('instagram', 'failed', '2026-12-23T15:00:00Z', { error: 'The video is too long <b>' })],
  c5: [net('instagram', 'posted', '2026-12-22T15:00:00Z', { posted: '2026-12-22T15:01:00Z' }), net('tiktok', 'failed', '2026-12-22T15:00:00Z')],
  c6: [net('tiktok', 'failed', '2026-12-22T15:00:00Z')],
  c7: [net('instagram', 'scheduled', '2026-12-26T15:00:00Z')],
};
// The same answers while that Instagram is signed out: the server marks what is still to go out there.
const OUT = Object.fromEntries(Object.entries(ANSWER).map(([id, nets]) => [id, nets.map(n => (n.name === 'instagram' && n.status === 'scheduled' ? Object.assign({ signed_out: true }, n) : n))]));

const line = (page, id) => page.evaluate(pid => {
  const card = document.querySelector(`#calStrip .cal-card[data-pid="${pid}"]`), wrap = card.querySelector('.cal-fld-date-wrap'), chip = wrap.querySelector('.cal-date-chip');
  return { text: chip.querySelector('.cal-date-txt').textContent, cut: chip.querySelector('.cal-date-txt').scrollWidth > chip.querySelector('.cal-date-txt').clientWidth, icons: wrap.querySelectorAll('.cp-nets svg').length,
    again: !!wrap.querySelector('.cp-again'), chevron: !!wrap.querySelector('.cal-chev'), red: card.classList.contains('cal-card-notout'), tip: chip.dataset.tip || '',
    height: Math.round(wrap.getBoundingClientRect().height * 10) / 10, card: Math.round(card.getBoundingClientRect().height) };
}, id);

async function open(browser, origin, o) {
  const T = { answer: { ok: true, cards: (o && o.answer) || (o && o.signedOut ? OUT : ANSWER) }, asked: 0, cancels: [], back: [] }, list = cards(8);
  list.forEach((c, i) => { c.scheduled_date = DAYS[i]; if (i === 0 || i === 5) Object.assign(c, { status: 'Posted', video_status: 'Posted', graphic_status: 'Posted', caption_status: 'Posted' });
    if (i === 1 || i === 2 || i === 4 || i === 6) Object.assign(c, { status: 'Scheduled', video_status: 'Scheduled', graphic_status: 'Scheduled', caption_status: 'Scheduled' }); });
  if (o && o.edit) o.edit(list);
  const out = await openSheet(browser, origin, 8, Object.assign({ width: 1440, height: 900, zoom: 's', cards: list, before: async page => {
    await page.clock.setFixedTime(NOW);
    await page.route('**/functions/v1/tiktok-upload-cancel', route => {
      if (route.request().method() === 'OPTIONS') return route.fallback();
      T.cancels.push('tiktok:' + JSON.parse(route.request().postData()).id);
      if (T.bad) return route.fulfill({ status: 409, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: '{"ok":false,"error":"This post was already posted."}' });
      return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: '{"ok":true,"code":"cancelled"}' });
    });
    await page.route('**/functions/v1/instagram-upload', route => {
      const b = JSON.parse(route.request().postData() || '{}');
      if (b.action === 'cancel') { T.cancels.push('instagram:' + b.id); if (T.bad) return route.abort(); return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: '{"ok":true}' }); }
      if (b.action === 'card_unscheduled') T.back.push(b.id);
      if (b.action === 'let_go') { T.letGo = (T.letGo || []).concat(b.cardClient + '/' + b.cardId); if (T.dead) return route.abort(); return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: '{"ok":true,"posts":1}' }); }
      if (b.action !== 'card_posts') return route.fallback();
      T.asked++; T.slug = b.cardClient;
      return route.fulfill({ status: T.status || 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(T.answer) });
    });
  } }, o));
  return Object.assign(out, { T });
}

(async () => {
  const server = await serveStatic(), origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  try {
    {
      const { ctx, page, errors, T } = await open(browser, origin);
      await page.waitForSelector('.cp-nets', { timeout: 10000 });
      const L = {};
      for (const id of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8']) L[id] = await line(page, id);
      expect(T.asked === 1 && T.slug, 'the queues are asked once for the client, not on every draw (' + T.asked + ')');
      expect(L.c1.text === 'Posted Mon 12/21, 9:01 AM' && L.c1.icons === 2 && !L.c1.red, 'posted: when, and on which networks (' + L.c1.text + ')');
      expect(L.c2.text === 'Goes out today, 6:00 PM' && L.c2.icons === 2, 'scheduled: the time where it was scheduled, not here (' + L.c2.text + ')');
      expect(L.c3.text === "Didn't go out, 9:00 AM" && L.c3.again && L.c3.red && !L.c3.icons, 'failed: red, with a way back (' + L.c3.text + ')');
      expect(L.c3.tip.includes('The video is too long <b>'), 'and the reason in the tip, as text');
      expect(!/Posted|Goes|go out/.test(L.c4.text) && L.c4.chevron && !L.c4.icons && !L.c4.red && !L.c4.tip, 'a card the Post page never sent is as it was (' + L.c4.text + ')');
      expect(L.c5.text === "TikTok didn't go out" && L.c5.again && L.c5.red && /Instagram: Posted/.test(L.c5.tip), 'one network failed: it is named, the tip has the rest (' + L.c5.text + ')');
      expect(!L.c6.red && !L.c6.again && L.c6.chevron && !L.c6.icons, 'marked Posted by hand: no red, no guess (' + L.c6.text + ')');
      expect(!/Goes/.test(L.c7.text) && /28/.test(L.c7.text) && L.c7.icons === 1 && /Goes out Sat 12\/26/.test(L.c7.tip), "a post on another day: the card keeps its own day, the tip has the post's (" + L.c7.text + ')');
      expect(new Set(Object.values(L).map(x => x.height)).size === 1 && new Set(Object.values(L).map(x => x.card)).size === 1, 'no line and no card got taller (' + [...new Set(Object.values(L).map(x => x.height + '/' + x.card))] + ')');
      expect(!Object.values(L).some(x => x.cut), 'no line is cut off (' + Object.entries(L).filter(([, x]) => x.cut).map(([k]) => k) + ')');

      // Archiving a card whose post is still to go out says so; a posted one does not.
      for (const [id, said] of [['c2', true], ['c1', false]]) {
        await page.evaluate(i => archiveCalPost(i), id);
        await page.locator('#confirmOverlay.active').waitFor();
        const msg = await page.locator('#confirmMsg').innerText();
        expect(/archiving does not cancel that/.test(msg) === said, 'the archive question ' + (said ? 'says the post still goes out' : 'says nothing of a post') + ' (' + msg + ')');
        if (said) await page.screenshot({ path: '/tmp/shots/archive-scheduled.png' });
        await page.keyboard.press('Escape');
        await page.locator('#confirmOverlay.active').waitFor({ state: 'detached' }).catch(() => {});
        await page.waitForTimeout(400);
      }

      // The line still opens the day picker, by mouse, and Try again does not.
      await page.click('#calStrip .cal-card[data-pid="c2"] .cal-date-chip');
      expect(await page.locator('.dp-popup').isVisible(), 'the line still opens the day picker');
      await page.keyboard.press('Escape');

      // A read that fails leaves the lines; the next good one updates them.
      T.status = 500; T.answer = { ok: false };
      await page.clock.setFixedTime(new Date(NOW.getTime() + 4 * 60000));
      await page.evaluate(() => loadCalendarPosts({ background: true, quiet: true }));
      await page.waitForTimeout(400);
      expect(T.asked === 2 && (await line(page, 'c2')).text === 'Goes out today, 6:00 PM', 'a failed read changes nothing (' + T.asked + ')');
      T.status = 200; T.answer = { ok: true, cards: Object.assign({}, ANSWER, { c3: [net('instagram', 'posted', '2026-12-23T15:00:00Z', { posted: '2026-12-23T17:30:00Z' })] }) };
      await page.clock.setFixedTime(new Date(NOW.getTime() + 8 * 60000));
      await page.evaluate(() => loadCalendarPosts({ background: true, quiet: true }));
      await page.waitForFunction(() => !document.querySelector('#calStrip .cal-card[data-pid="c3"].cal-card-notout'), null, { timeout: 5000 });
      expect((await line(page, 'c3')).text === 'Posted today, 11:30 AM', 'after a retry the red is gone by itself');

      // A new date on a card whose post is scheduled does not move the post, and the page says so.
      await page.evaluate(() => { const el = document.querySelector('#calStrip .cal-card[data-pid="c2"] .cal-fld-date-input'); el.value = '2027-01-20'; el.dispatchEvent(new Event('change', { bubbles: true })); });
      await page.waitForFunction(() => /still goes out/.test(document.body.innerText), null, { timeout: 5000 }).catch(() => {});
      expect(await page.evaluate(() => /The post still goes out/.test(document.body.innerText)), 'a moved card says its post still goes out');
      await page.waitForTimeout(600);
      await page.screenshot({ path: '/tmp/shots/moved-still-goes.png' });

      // Nor does a new caption: the post keeps the words it was scheduled with.
      const cap = page.locator('#calStrip .cal-card[data-pid="c2"] textarea[data-fld="caption"]').first();
      await cap.click(); await cap.fill('New words for this one'); await cap.blur();
      await page.waitForFunction(() => /with the old caption/.test(document.body.innerText), null, { timeout: 5000 }).catch(() => {});
      expect(await page.evaluate(() => /still goes out[\s\S]*with the old caption/.test(document.body.innerText)), 'a changed caption says the post keeps the old one');
      await page.waitForTimeout(600);
      await page.screenshot({ path: '/tmp/shots/caption-still-old.png' });


      expect(!errors.length, 'no page errors (' + errors.join(' | ') + ')');
      await ctx.close();
    }
    // An Instagram that is signed out: said on every card still to go out there, and only there.
    {
      const { ctx, page, errors, T } = await open(browser, origin, { signedOut: true });
      await page.waitForSelector('a.cp-again', { timeout: 10000 });
      const c2 = await line(page, 'c2'), c7 = await line(page, 'c7'), c1 = await line(page, 'c1'), c3 = await line(page, 'c3'), c4 = await line(page, 'c4');
      expect(c2.text === 'Instagram signed out' && c2.again && !c2.cut && !c2.red && /cannot go out until/.test(c2.tip) && /Goes out/.test(c2.tip), 'signed out: the card still to go out says so, uncut (' + c2.text + ')');
      expect(c7.text === 'Instagram signed out' && c7.again, 'also when the post is on another day than the card');
      expect(/^Posted/.test(c1.text) && /^Didn't go out/.test(c3.text) && !c4.again, 'a posted, a failed and an unsent card say what they said');
      expect(new Set([c1, c2, c3, c4, c7].map(x => x.height + '/' + x.card)).size === 1, 'and no card got taller');
      const link = await page.evaluate(() => { const a = document.querySelector('.cal-card[data-pid="c2"] a.cp-again'); return { text: a.textContent, href: a.href, rel: a.rel, target: a.target }; });
      expect(link.text === 'Reconnect' && link.href === 'https://www.postforme.dev/' && link.target === '_blank' && link.rel === 'noopener', 'Reconnect opens Post for Me in a new tab');
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.waitForTimeout(400); await page.screenshot({ path: path.join(SHOTS, 'signed-out.png') }); }
      T.answer = { ok: true, cards: ANSWER };
      await page.clock.setFixedTime(new Date(NOW.getTime() + 4 * 60000));
      await page.evaluate(() => loadCalendarPosts({ background: true, quiet: true }));
      await page.waitForFunction(() => !document.querySelector('a.cp-again'), null, { timeout: 5000 });
      expect((await line(page, 'c2')).text === 'Goes out today, 6:00 PM', 'connected again: the line goes back by itself');
      expect(!errors.length, 'signed out: no page errors (' + errors.join(' | ') + ')');
      await ctx.close();
    }
    // Month and Week: the bar of a card whose post did not go out.
    {
      const { ctx, page, errors, T } = await open(browser, origin);
      await page.waitForSelector('.cp-nets', { timeout: 10000 });
      for (const view of ['month', 'week']) {
        await page.evaluate(v => { calState.monthCursor = '2026-12-01'; calState.weekCursor = '2026-12-21'; onCalViewChange(v); }, view);
        await page.waitForSelector('.cal-tile-notout', { timeout: 10000 });
        const bars = await page.evaluate(() => [...document.querySelectorAll('.cal-tile-notout')].map(b => ({ id: b.closest('[data-preview-post]').dataset.previewPost, text: b.textContent.trim(), tip: b.dataset.tip, h: b.offsetHeight, all: Math.max(...[...document.querySelectorAll('.cal-tile-all:not(.cal-tile-notout)')].map(x => x.offsetHeight)) })));
        expect(bars.map(b => b.id).sort().join() === 'c3,c5' && bars.every(b => b.text === "Didn't go out" && b.h === b.all), view + ': red on the two that failed, no taller; not on the one marked Posted (' + JSON.stringify(bars.map(b => [b.id, b.text, b.h, b.all])) + ')');
        expect(/too long <b>/.test(bars.find(b => b.id === 'c3').tip), view + ': the reason is in the tip');
        if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.waitForTimeout(400); await page.screenshot({ path: path.join(SHOTS, view + '-notout.png') }); }
      }
      T.answer = { ok: true, cards: Object.assign({}, ANSWER, { c3: [], c5: [] }) };
      await page.clock.setFixedTime(new Date(NOW.getTime() + 4 * 60000));
      await page.evaluate(() => loadCalendarPosts({ background: true, quiet: true }));
      await page.waitForFunction(() => !document.querySelector('.cal-tile-notout'), null, { timeout: 5000 });
      expect(true, 'sent again: the red goes by itself');
      expect(!errors.length, 'Month and Week: no page errors (' + errors.join(' | ') + ')');
      await ctx.close();
    }
    // Changes asked on a card whose post is set to go out.
    {
      const both = [net('instagram', 'scheduled', '2026-12-24T00:00:00Z', { id: 'row1' }), net('facebook', 'scheduled', '2026-12-24T00:00:00Z', { id: 'row1' }), net('tiktok', 'scheduled', '2026-12-24T00:00:00Z', { id: 'row2' })];
      const { ctx, page, errors, T } = await open(browser, origin, { flags: { calendar_upsert_ef_clients: { clients: ['testclient'] }, calendar_card_write_clients: { clients: ['testclient'] } }, answer: { c2: both, c7: [net('tiktok', 'scheduled', '2026-12-26T15:00:00Z', { id: 'row3' })], c3: ANSWER.c3 } });
      await page.waitForSelector('.cp-nets', { timeout: 10000 });
      const ask = (id, to) => page.evaluate(([p, st]) => { _calStatusPick(p, st, 'caption'); }, [id, to || 'Tweaks Needed']);
      const box = () => page.evaluate(() => { const o = document.getElementById('confirmOverlay'); return o.classList.contains('active') ? o.textContent.replace(/\s+/g, ' ').trim() : ''; });
      await ask('c2');
      await page.waitForFunction(() => document.getElementById('confirmOverlay').classList.contains('active'), null, { timeout: 15000 });
      const said = await box();
      expect(/Cancel the scheduled post too\?/.test(said) && /Test card 2 is set to go out on Instagram, Facebook and TikTok today, 6:00 PM/.test(said) && /Let it go out/.test(said) && /Cancel the post/.test(said), 'it asks, naming the networks and the time (' + said + ')');
      expect(!T.cancels.length, 'nothing is cancelled before the answer');
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.waitForTimeout(400); await page.screenshot({ path: path.join(SHOTS, 'ask-cancel.png') }); }
      await page.click('#confirmOverlay >> text="Cancel the post"');
      await page.waitForFunction(() => /cancelled/.test(document.body.innerText), null, { timeout: 5000 });
      expect(T.cancels.join() === 'instagram:row1,tiktok:row2', 'each post is cancelled once, on its own side (' + T.cancels + ')');
      expect(T.back.length === 1, 'and the card is told once (' + T.back + ')');

      await ask('c7');
      await page.waitForFunction(() => /Test card 7/.test(document.getElementById('confirmOverlay').textContent) && document.getElementById('confirmOverlay').classList.contains('active'), null, { timeout: 15000 });
      await page.click('#confirmOverlay >> text="Let it go out"');
      await page.waitForTimeout(300);
      await ask('c7', 'Approved'); await page.waitForTimeout(1500); await ask('c7');
      await page.waitForTimeout(2500);
      expect(T.cancels.length === 2 && !(await box()), 'Let it go out: nothing is cancelled, and it does not ask again for the same post');
      await ask('c4'); await ask('c3');
      await page.waitForTimeout(2500);
      expect(!(await box()), 'a card with no post on its way asks nothing');
      // The line is dead for one network, and the other went out meanwhile: it says so for each, and asks again next time.
      T.bad = true; T.cancels.length = T.back.length = 0;
      const day = '2026-12-26T15:00:00Z';
      T.answer = { ok: true, cards: { c7: [net('instagram', 'scheduled', day, { id: 'row4' }), net('tiktok', 'scheduled', day, { id: 'row5' })] } };
      const again = async () => { await ask('c7', 'Approved'); await page.waitForTimeout(1500); await ask('c7'); await page.waitForFunction(() => /Cancel the scheduled post too/.test(document.getElementById('confirmOverlay').textContent) && document.getElementById('confirmOverlay').classList.contains('active'), null, { timeout: 15000 }); await page.click('#confirmOverlay >> text="Cancel the post"'); };
      await again();
      await page.waitForFunction(() => /The post was not cancelled/.test(document.body.innerText), null, { timeout: 5000 });
      const words = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
      expect(/Instagram is still set to go out\. Cancel it on the Post page, or try again there\./.test(words) && /TikTok went out already\./.test(words), 'a dead line and a post that went out: each is named');
      expect(T.cancels.join() === 'instagram:row4,tiktok:row5' && !T.back.length, 'and the card is not told that a post is gone (' + T.cancels + ')');
      T.bad = false; await page.keyboard.press('Escape'); await page.waitForTimeout(400);
      T.answer.cards.c7.pop();
      await again();
      await page.waitForFunction(() => /The scheduled post is cancelled/.test(document.body.innerText), null, { timeout: 5000 });
      expect(T.cancels.join() === 'instagram:row4,tiktok:row5,instagram:row4' && T.back.join() === 'row4', 'changes asked again: it asks again, and this time it is cancelled (' + T.cancels + ')');
      expect(!errors.length, 'asking to cancel: no page errors (' + errors.join(' | ') + ')');
      await ctx.close();
    }
    // The client asked for a change on their link after the post was made: the old version still goes out.
    {
      const said = at => JSON.stringify([{ id: 'n1', role: 'client', author: 'Client', audience: 'client', is_tweak: true, body: 'Please change the first line', created_at: at }]);
      const edit = list => {
        list[3].video_tweaks = JSON.stringify([Object.assign(JSON.parse(said('2026-12-23T16:00:00Z'))[0], { deleted: true, canonical: true })]);   // c4, asked and taken back
        Object.assign(list[1], { status: 'Tweaks Needed', video_status: 'Tweaks Needed', video_tweaks: said('2026-12-23T16:00:00Z') });   // c2, asked today
        Object.assign(list[6], { status: 'Scheduled', caption_tweaks: said('2026-12-19T16:00:00Z') });                                      // c7, asked before the post was made
        Object.assign(list[7], { status: 'Approved', video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved', video_tweaks: said('2026-12-23T15:00:00Z') });   // c8, fixed since
      };
      const at = '2026-12-24T00:00:00Z', answer = { c4: [net('tiktok', 'scheduled', '2026-12-26T15:00:00Z', { id: 'row4' })], c2: [net('instagram', 'scheduled', at, { id: 'row1' }), net('tiktok', 'scheduled', at, { id: 'row2' })], c7: ANSWER.c7, c8: [net('tiktok', 'scheduled', '2026-12-26T15:00:00Z', { id: 'row8' })] };
      const { ctx, page, errors, T } = await open(browser, origin, { edit, answer });
      await page.waitForSelector('.cp-again', { timeout: 10000 });
      const c2 = await line(page, 'c2'), c7 = await line(page, 'c7'), c8 = await line(page, 'c8');
      expect(c2.text === 'Still goes out 6:00 PM' && c2.red && c2.again && !c2.cut && /The client asked for changes/.test(c2.tip) && /TikTok: Goes out/.test(c2.tip), 'client change on a scheduled post: the card says it still goes out, in red (' + JSON.stringify(c2) + ')');
      expect(c8.text === 'Still goes out Sat 12/26' && c8.red && !c8.cut, 'fixed and approved again: the post is still the old one, so it still says so (' + c8.text + ')');
      expect(!(await line(page, 'c4')).red, 'a request that was taken back: nothing, as Today says');
      expect(!c7.red && !c7.again, 'a change asked before the post was made: nothing (' + c7.text + ')');
      expect(new Set([c2, c7, c8].map(x => x.height + '/' + x.card)).size === 1, 'no taller than a card with the same notes that says nothing (' + [c2, c7, c8].map(x => x.height + '/' + x.card) + ')');
      expect(!(await page.evaluate(() => document.getElementById('confirmOverlay').classList.contains('active'))), 'and nothing pops up by itself');
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.evaluate(() => { document.getElementById('calStrip').scrollLeft = 0; }); await page.waitForTimeout(400); await page.screenshot({ path: path.join(SHOTS, 'still-sheet.png') }); }
      for (const view of ['month', 'week']) {
        await page.evaluate(v => { calState.monthCursor = '2026-12-01'; calState.weekCursor = '2026-12-21'; onCalViewChange(v); }, view);
        await page.waitForSelector('.cal-tile-notout', { timeout: 10000 });
        const bars = await page.evaluate(() => [...document.querySelectorAll('.cal-tile-notout')].map(b => b.closest('[data-preview-post]').dataset.previewPost + ':' + b.textContent.trim()).sort().join());
        expect(bars === 'c2:Still goes out,c8:Still goes out', view + ': the same in red (' + bars + ')');
        if (SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: path.join(SHOTS, 'still-' + view + '.png') }); }
      }
      const box = () => page.waitForFunction(() => document.getElementById('confirmOverlay').classList.contains('active'), null, { timeout: 5000 });
      await page.click('[data-preview-post="c2"] .cal-tile-notout'); await box();
      const asks = await page.evaluate(() => document.getElementById('confirmOverlay').textContent.replace(/\s+/g, ' '));
      expect(/Cancel the scheduled post\?/.test(asks) && /Test card 2 is set to go out on Instagram and TikTok today, 6:00 PM\. The client asked for changes/.test(asks), 'the red bar opens the question, and says who asked (' + asks.trim() + ')');
      if (SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: path.join(SHOTS, 'still-ask.png') }); }
      // The line is dead: the answer is not taken as given.
      T.dead = true;
      await page.click('#confirmOverlay >> text="Let it go out"');
      await page.waitForFunction(() => /Your answer was not saved/.test(document.body.innerText), null, { timeout: 5000 });
      expect(await page.locator('[data-preview-post="c2"] .cal-tile-notout').count() === 1, 'an answer that was not saved: it says so, and the red stays');
      await page.keyboard.press('Escape'); await page.waitForTimeout(400);
      T.dead = false;
      await page.click('[data-preview-post="c2"] .cal-tile-notout'); await box();
      await page.click('#confirmOverlay >> text="Let it go out"');
      await page.waitForFunction(() => !document.querySelector('[data-preview-post="c2"] .cal-tile-notout'), null, { timeout: 5000 });
      expect(T.letGo.length === 2 && T.letGo[0] === T.letGo[1] && /\/c2$/.test(T.letGo[1]) && !T.cancels.length, 'Let it go out: kept on the server for everybody, nothing is cancelled, the red goes');
      T.answer = { ok: true, cards: { c2: answer.c2.map(n => Object.assign({}, n, { let_go: NOW.toISOString() })) } };
      await page.click('[data-preview-post="c8"] .cal-tile-notout'); await box();
      await page.click('#confirmOverlay >> text="Cancel the post"');
      await page.waitForFunction(() => !document.querySelector('.cal-tile-notout'), null, { timeout: 5000 });
      expect(T.cancels.join() === 'tiktok:row8' && T.back.join() === 'row8', 'Cancel the post: cancelled once, the card is told, the red goes (' + T.cancels + ')');
      // What Today asks for: when the server could only read the failed posts, the ones known to go out still stay.
      const kept = await page.evaluate(async () => {
        const real = window.fetch, say = body => { window.fetch = async () => new Response(JSON.stringify(body), { status: 200 }); };
        try {
          const known = [{ id: 'old', still: true }, { id: 'gone' }];
          say({ ok: true, cards: [{ id: 'f' }] }); const part = await svCardsNotOut(known);
          say({ ok: true, cards: [], changed: [{ id: 'n' }] }); const whole = await svCardsNotOut(known);
          return part.map(f => f.id) + '|' + whole.map(f => f.id + ':' + f.still);
        } finally { window.fetch = real; }
      });
      expect(kept === 'f,old|n:true', 'half an answer keeps the other half as it was (' + kept + ')');
      expect(!errors.length, 'still going out: no page errors (' + errors.join(' | ') + ')');
      await ctx.close();
    }
    // A phone: the Sheet is small tiles there, and the card opens from one.
    {
      const { ctx, page, errors } = await open(browser, origin, { width: 390, height: 844, hasTouch: true });
      await page.getByText('Test card 5', { exact: true }).first().click();
      await page.waitForSelector('.cp-again', { timeout: 10000 });
      const at = await page.evaluate(() => { const b = document.querySelector('.cp-again'), w = b.closest('.cal-fld-date-wrap'), t = w.querySelector('.cal-date-txt'); return { text: t.textContent, cut: t.scrollWidth > t.clientWidth, right: b.getBoundingClientRect().right, tall: b.getBoundingClientRect().height }; });
      expect(at.text === "TikTok didn't go out" && !at.cut && at.right <= 390 && at.tall >= 28, 'phone: the opened card says it, uncut, with the button in reach (' + JSON.stringify(at) + ')');
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.waitForTimeout(400); await page.screenshot({ path: path.join(SHOTS, 'phone.png') }); }
      expect(!errors.length, 'phone: no page errors (' + errors.join(' | ') + ')');
      await ctx.close();
    }
    if (SHOTS) for (const [name, dark] of [['desk', 0], ['desk-dark', 1]]) {
      const { ctx, page } = await open(browser, origin);
      await page.waitForSelector('.cp-nets', { timeout: 10000 });
      if (dark) await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      await page.evaluate(() => { document.getElementById('calStrip').scrollLeft = 0; });
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(SHOTS, name + '.png') });
      await ctx.close();
    }
  } finally { await browser.close(); server.close(); }
  console.log(failures.length ? `\ncard-posts-browser: ${failures.length} FAILED` : `\ncard-posts-browser: ${checks} checks passed`);
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
