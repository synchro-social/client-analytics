'use strict';
/*
 * The history of a card (Sidney, 23 Dec 2026; src/index/199-card-history.js.part, docs/ops/SITE_LOGGING.md).
 *
 *  - The clock on a card opens it: beside the picture in the card's window, a sheet of its own from the Sheet and on a phone.
 *  - One press is one line, in plain words, with the person; a change nobody's name is on says so without guessing.
 *  - A client's request and the status it set are one line. Text from people is text, never markup.
 *  - It reads only when it is opened. A failed read can be tried again; before its migration it says so.
 *  - A client link has no clock.
 *
 * Fully offline, fictional cards, the page's clock pinned. CARD_HISTORY_SHOT_DIR saves screenshots.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet, cards } = require('../qa/calendar-scroll-perf/measure.js');

const SHOTS = process.env.CARD_HISTORY_SHOT_DIR || '';
let checks = 0;
const failures = [];
const expect = (value, message) => { if (value) { checks++; console.log('  ok  ' + message); } else { failures.push(message); console.error('FAIL  ' + message); } };
const NOW = new Date('2026-12-23T18:00:00Z');
const row = (at, who, role, kind, part, was, now, note) => ({ at: '2026-12-' + at + 'Z', who, role, kind, part, was, now, note, source: 'x' });
const ROWS = [
  row('23T15:42:03', 'Ana Ruiz', 'smm', 'status', 'caption', 'In Progress', 'Client Approval'),
  row('23T15:42:02', 'Ana Ruiz', 'smm', 'status', 'graphic', 'In Progress', 'Client Approval'),
  row('23T15:42:01', 'Ana Ruiz', 'smm', 'status', 'video', 'In Progress', 'Client Approval'),
  row('23T15:40:30', 'Ana Ruiz', 'smm', 'field', 'scheduled_date', '2026-12-23', '2026-12-24'),
  row('23T15:40:00', 'Ana Ruiz', 'smm', 'field', 'scheduled_date', '2026-12-22', '2026-12-23'),
  row('22T17:08:05', 'Tom Silva', 'admin', 'status', 'video', 'Client Approval', 'Tweaks Needed'),
  row('22T17:08:01', 'someone', 'client', 'note', 'video', null, 'client', 'Longer end card <img src=x onerror="window.__bad=1">'),
  row('22T16:00:00', 'Tom Silva', 'creative', 'field', 'asset_url', 'https://next.frame.io/share/a', 'https://next.frame.io/share/b'),
  row('22T15:59:00', 'Tom Silva', 'creative', 'field', 'thumbnail_url', 'javascript:alert(1)', 'https://drive.google.com/x'),
  row('21T17:00:00', null, 'system', 'trial', 'video', 'waiting', 'trial_start', 'Video A'),
  row('21T16:00:00', null, null, 'field', 'scheduled_date', '2026-12-20', '2026-12-22'),
  row('21T15:30:00', 'Ana Ruiz', 'smm', 'made_up_later', 'video', null, 'x'),
  row('21T15:20:00', 'Ana Ruiz', 'smm', 'trial', 'graphic', null, 'status', 'Video C: Kasper Approval'),
  row('21T15:10:00', 'Ana Ruiz', 'smm', 'trial', 'video', null, 'status', 'Video B: In Progress'),
  row('21T15:00:00', 'Tom Silva', 'smm', 'created', null, null, 'In Progress'),
];

async function open(browser, origin, o) {
  const T = { status: 200, answer: { ok: true, available: true, rows: ROWS }, asked: [] };
  const out = await openSheet(browser, origin, 4, Object.assign({ width: 1440, height: 900, zoom: 's', cards: cards(4), before: async page => {
    await page.clock.setFixedTime(NOW);
    await page.route(/functions\/v1\/caption-generate\?action=card_history/, route => {
      T.asked.push(new URL(route.request().url()).searchParams);
      return route.fulfill({ status: T.status, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(T.answer) });
    });
  } }, o));
  return Object.assign(out, { T });
}
const lines = page => page.$$eval('.svh-e .svh-d', els => els.map(e => e.innerText.replace(/\s+/g, ' ').trim()));

(async () => {
  const server = await serveStatic(), origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  try {
    {
      const { ctx, page, errors, T } = await open(browser, origin);
      expect(await page.locator('.cal-card[data-pid="c1"] .cal-card-hist').count() === 1 && !T.asked.length, 'a card has the clock, and nothing is read before it is pressed');
      await page.hover('.cal-card[data-pid="c1"]');
      await page.click('.cal-card[data-pid="c1"] .cal-card-hist');
      await page.waitForSelector('#svhOverlay .svh-ul');
      expect(T.asked.length === 1 && T.asked[0].get('post') === 'c1' && T.asked[0].get('surface') === 'calendar' && T.asked[0].get('client'), 'it asks once, for this card');
      const L = await lines(page);
      expect(/^Ana Ruiz sent the video, thumbnail and caption to .+ Approval$/.test(L[0]), 'one press on three parts is one line (' + L[0] + ')');
      expect(L[1] === 'Ana Ruiz moved the post from Tue 22 Dec to Thu 24 Dec', 'two moves in a row are one, from the first day to the last (' + L[1] + ')');
      expect(/\(client\) asked for a change to the video Tweaks Needed Longer end card <img/.test(L[2]) && !L.some(x => /Tom Silva set/.test(x)), "a client's request and its status are one line (" + L[2] + ')');
      expect(!await page.evaluate(() => window.__bad) && !await page.locator('.svh-q img').count(), "a note's text is text");
      expect(L[3] === 'Tom Silva added a new video See the one before' && await page.getAttribute('.svh-lk[href]', 'href') === 'https://next.frame.io/share/a', 'a new video links to the one before');
      expect(L[4] === 'Tom Silva added a new thumbnail', 'an address that is not a web link is not a link (' + L[4] + ')');
      expect(L[5] === 'SyncView (automatic) started the trial of Video A', 'what SyncView did by itself says so');
      expect(L[6] === 'The post was moved from Sun 20 Dec to Tue 22 Dec', 'a change without a name is told without one');
      expect(L[7] === "Ana Ruiz sent Video C's thumbnail to Kasper Approval" && L[8] === 'Ana Ruiz set Video B to In Progress', 'a trial video says which part and which status (' + L[7] + '; ' + L[8] + ')');
      expect(L[9] === 'Tom Silva created the card' && L.length === 10, 'a kind this page does not know is left out');
      expect((await page.$$eval('.svh-day', e => e.map(x => x.textContent))).join() === 'Today,Yesterday,Mon 21 Dec', 'grouped by day');
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, 'sheet.png') }); }
      await page.keyboard.press('Escape');
      expect(!await page.locator('#svhOverlay').count() && await page.evaluate(() => document.activeElement.matches('.cal-card-hist')), 'Escape closes it and gives the keyboard back to the clock');

      // A note kept on the card is signed by the team; the person beside it is named, as in the Notes window.
      const notes = T.answer.rows;
      T.answer.rows = [
        row('23T16:10:01', 'Ana Ruiz', 'smm', 'status', 'caption', 'In Progress', 'Tweaks Needed'),
        row('23T16:10:00', 'Synchro Social', 'smm', 'note', 'caption', null, 'team', 'Shorter, please'),
        row('23T16:05:00', 'Synchro Social', 'smm', 'note', 'caption', null, 'team', 'Looks good'),
        row('23T16:00:00', 'Synchro Social', 'smm', 'note', 'caption', null, 'team', 'An old note'),
      ];
      await page.evaluate(() => {
        const me = _syncviewStaffIdentityForHeaders().member;
        calState.posts.find(p => p.id === 'c1').caption_comments = [{ id: 'n1', author: 'Synchro Social', role: 'smm', author_member_id: me.id, created_at: '2026-12-23T16:05:00.000Z', body: 'Looks good' }];
      });
      const mine = await page.evaluate(() => _syncviewStaffIdentityForHeaders().member.name);
      await page.hover('.cal-card[data-pid="c1"]');
      await page.click('.cal-card[data-pid="c1"] .cal-card-hist');
      await page.waitForSelector('#svhOverlay .svh-ul');
      const who = await lines(page);
      expect(/^Ana Ruiz asked for a change to the caption/.test(who[0]), 'a change asked on the caption names who asked (' + who[0] + ')');
      expect(mine && who[1].startsWith(mine + ' left a note on the caption'), 'a caption note names its writer (' + who[1] + ')');
      expect(/^Synchro Social left a note/.test(who[2]), 'an old note without a writer keeps the team\'s name (' + who[2] + ')');
      T.answer.rows = notes;
      await page.keyboard.press('Escape');

      // The card's window: beside the picture, over the fields.
      await page.evaluate(() => openCalPreview('c2'));
      await page.click('#calPreview [data-card-hist]');
      await page.waitForSelector('#calPreview .svh-in .svh-ul');
      const at = await page.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(), p = r('.svh-in'), b = r('#calPreview .cal-card-body'), t = r('#calPreview .cal-card-thumb');
        return { covers: Math.abs(p.left - b.left) <= 1 && Math.abs(p.right - b.right) <= 1, clear: p.left >= t.right - 1 }; });
      expect(at.covers && at.clear, 'in the window it covers the fields and leaves the picture (' + JSON.stringify(at) + ')');
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'window.png') });
      await page.click('#calPreview [data-card-hist]');
      expect(!await page.locator('.svh-in').count() && await page.locator('#calPreview .cal-card').count() === 1, 'the clock closes it again, the window stays');

      // A failed read, tried again; and an answer from before the migration.
      T.status = 500; T.answer = { ok: false };
      await page.click('#calPreview [data-card-hist]');
      await page.waitForSelector('.svh-again');
      T.status = 200; T.answer = { ok: true, available: false, rows: [] };
      await page.click('.svh-again');
      await page.waitForFunction(() => /not switched on yet/.test(document.querySelector('.svh-body').textContent));
      expect(!await page.evaluate(() => /loading/i.test(document.querySelector('.svh-in').innerHTML)), 'a failed read can be tried again; before the migration it says so');
      await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
      expect(!await page.evaluate(() => document.querySelector('#calPreviewOverlay').classList.contains('open')), 'a second Escape closes the window');
      expect(!errors.length, 'no page errors (' + errors.join(' | ') + ')');
      await ctx.close();
    }
    {
      const { ctx, page, errors } = await open(browser, origin, { width: 390, height: 844, hasTouch: true });
      await page.getByText('Test card 1', { exact: true }).first().click();
      await page.waitForSelector('.sv-phone-card-more');
      await page.locator('.sv-phone-card-more:visible').first().click();
      await page.locator('dialog[open] .cal-card-hist').click();
      await page.waitForSelector('#svhOverlay .svh-ul');
      const at = await page.evaluate(() => { const b = document.getElementById('svhBox').getBoundingClientRect(), x = document.querySelector('.svh-x').getBoundingClientRect(), l = document.querySelector('.svh-body'); return { w: b.width, h: b.height, x: x.width, wide: l.scrollWidth <= l.clientWidth }; });
      expect(at.w === 390 && at.h === 844 && at.x >= 44 && at.wide && !await page.locator('dialog[open]').count(), 'phone: from Card actions, the whole screen, nothing cut off (' + JSON.stringify(at) + ')');
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'phone.png') });
      expect(!errors.length, 'phone: no page errors (' + errors.join(' | ') + ')');
      await ctx.close();
    }
  } finally { await browser.close(); server.close(); }
  const src = fs.readFileSync(path.join(__dirname, '../src/index/199-card-history.js.part'), 'utf8');
  expect(/function svCardHistoryBtnHtml\([^)]*\) \{\s*if \(_isClientLink\) return '';/.test(src) && /if \(open \|\| _isClientLink \|\| !pid\) return;/.test(src), 'a client link has no clock and cannot open it');
  console.log(failures.length ? `\ncard-history-browser: ${failures.length} FAILED` : `\ncard-history-browser: ${checks} checks passed`);
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
