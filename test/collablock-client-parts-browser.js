'use strict';
/*
 * COLLABLOCK: ON THE CLIENT LINK, WITH COLLABORATIVE MODE ON, A PART THE CLIENT MAY NOT SEE YET IS LOCKED.
 * Owner, 20 Nov 2026: clients keep seeing every card, its title and its date, but a part (video, thumbnail, caption)
 * that has not reached them yet (Client Approval, Approved, Scheduled, Posted) cannot be viewed:
 *   - its picture is blurred and a click does not open it full screen;
 *   - its video has no link and no player;
 *   - its caption is hidden behind one neutral line ("In production"), and cannot be typed in.
 * Once the part reaches the client it shows as before. Collaborative mode off and staff pages: unchanged.
 *
 * A real browser against the real page and a mocked backend (test/fixtures/review-stage-fixture.js: fictional client,
 * cards and tokens), fully offline. The page clock is pinned so Month and Week open on the cards' own week.
 * Cards: lk1 every part In Progress, lk2 every part at Client Approval (beside it on the Sheet), lk3 mixed (video at
 * Client Approval, thumbnail In Progress, caption Approved), lk4 no thumbnail of its own and its video In Progress,
 * lk5 finished (Approved), the only one a client sees with Collaborative mode off.
 * COLLABLOCK_SHOTS=<dir> also writes the screenshots used in the merge request.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { SLUG, TOKEN, CLIENT, STAFF, FRAME, open, sleep } = require('./fixtures/review-stage-fixture.js');

const SHOTS = process.env.COLLABLOCK_SHOTS || '';
const TODAY = new Date('2026-11-18T10:00:00');   // a Wednesday; the cards sit on Wed to Sat of the same week
const POSTER = 'https://media.fixture.test/poster-p.png';
const SECRET = { lk1: 'A draft caption nobody outside the team should read yet.', lk3: 'An approved caption for the mixed card.', lk2: 'A caption that is ready for the client.' };
const failures = [];
let passed = 0;
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else { passed++; console.log('  ok  ' + message); } }

const card = (id, name, day, st, extra) => Object.assign({
  id, client: SLUG, name, status: st.video, order_index: Number(id.slice(2)), updated_at: '2026-11-10T12:00:00.000Z', scheduled_date: '2026-11-' + day,
  video_status: st.video, graphic_status: st.graphic, caption_status: st.caption, asset_url: FRAME, thumbnail_url: POSTER,
  video_deliverable_id: 'del_' + id, graphic_deliverable_id: 'gra_' + id,
  caption: 'A fixture caption.', cta: 'Link in bio', video_tweaks: '[]', graphic_tweaks: '[]', caption_tweaks: '[]', comments: [], graphic_comments: [], caption_comments: [],
}, extra || {});
function cards() {
  const IP = 'In Progress', CA = 'Client Approval';
  return [
    card('lk1', 'Still being made', '18', { video: IP, graphic: IP, caption: IP }, { caption: SECRET.lk1, cta: 'A draft call to action' }),
    card('lk2', 'Ready for your review', '18', { video: CA, graphic: CA, caption: CA }, { caption: SECRET.lk2 }),
    card('lk3', 'Video ready, thumbnail not', '19', { video: CA, graphic: IP, caption: 'Approved' }, { caption: SECRET.lk3 }),
    card('lk4', 'No thumbnail yet', '20', { video: IP, graphic: CA, caption: CA }, { thumbnail_url: '' }),
    card('lk5', 'A finished post', '21', { video: 'Approved', graphic: 'Approved', caption: 'Approved' }),
  ];
}
const freshState = () => ({ cards: cards(), upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 });

async function openClientAt(browser, origin, { collab, width }) {
  const t = await open(browser, origin, { stage: 'client', collab, state: freshState(), width, height: width < 600 ? 844 : 900 });
  await t.ctx.clock.setFixedTime(TODAY);
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
  return t;
}
async function ready(t, view) {
  await t.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && (calState.posts || []).length > 0, null, { timeout: 30000 });
  if (view) {
    await t.page.evaluate(x => onCalViewChange(x), view);
    await t.page.waitForFunction(x => calState.view === x, view, { timeout: 15000 });
  }
  await sleep(1500);
  await t.page.evaluate(() => Promise.all([...document.images].map(i => (i.complete ? null : new Promise(r => { i.onload = i.onerror = r; setTimeout(r, 3000); })))));
}
async function shot(t, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await sleep(600);
  await t.page.screenshot({ path: path.join(SHOTS, name + '.png') });
}

// What the visible Sheet card for pid lets a reader see.
const sheetLook = (t, pid) => t.page.evaluate((pid) => {
  const c = [...document.querySelectorAll(`.cal-card[data-pid="${pid}"]`)].filter(x => x.offsetParent).pop();
  if (!c) return null;
  const img = [...c.querySelectorAll('.cal-card-thumb img')].find(i => i.getBoundingClientRect().width > 1);
  const ta = c.querySelector('textarea[data-fld="caption"]');
  return {
    title: (() => { const r = c.querySelector('.cal-title-row'); if (!r) return ''; const i = r.querySelector('input, textarea'); return (i ? i.value + ' ' : '') + r.textContent; })(),
    date: !!c.querySelector('.cal-meta-row') && c.querySelector('.cal-meta-row').textContent.trim().length > 0,
    img: !!img, blur: img ? getComputedStyle(img).filter : '',
    videoLink: !!c.querySelector('.cal-link-post a.cal-link-pill-open, .cal-link-post a[href]'),
    videoLocked: !!c.querySelector('[data-cl-locked="video"]'),
    caption: ta ? ta.value : null, captionRo: ta ? ta.readOnly : null,
    captionLocked: (c.querySelector('[data-cl-locked="caption"]') || {}).textContent || '',
    cta: !!c.querySelector('input[data-fld="cta"]'),
    text: c.innerText,
    html: c.innerHTML,
  };
}, pid);
const blurred = f => /blur\(/.test(f || '');

async function checkSheet(t, label) {
  const lk1 = await sheetLook(t, 'lk1'), lk2 = await sheetLook(t, 'lk2'), lk3 = await sheetLook(t, 'lk3'), lk4 = await sheetLook(t, 'lk4'), lk5 = await sheetLook(t, 'lk5');
  expect(lk1 && /Still being made/.test(lk1.title) && lk1.date, label + ': the card with every part In Progress is on the Sheet, with its title and date');
  if (!lk1) return;
  expect(lk1.img && blurred(lk1.blur), label + ': its thumbnail is blurred (' + lk1.blur + ')');
  expect(!lk1.videoLink && lk1.videoLocked, label + ': its video has no link, only "In production"');
  expect(lk1.caption === null && /In production/.test(lk1.captionLocked), label + ': its caption is hidden behind "In production"');
  expect(!lk1.text.includes(SECRET.lk1) && !lk1.html.includes(SECRET.lk1), label + ': the caption\'s words are nowhere on the card');
  expect(!lk1.cta && !lk1.text.includes('A draft call to action'), label + ': its call to action, approved with the caption, is not shown either');
  expect(lk2 && lk2.img && !blurred(lk2.blur) && lk2.videoLink && lk2.caption === SECRET.lk2 && !lk2.videoLocked, label + ': the card at Client Approval shows its thumbnail, video link and caption as before');
  expect(lk2 && lk2.captionRo === false, label + ': and its caption can still be typed in (Collaborative mode)');
  expect(lk3 && blurred(lk3.blur) && lk3.videoLink && lk3.caption === SECRET.lk3, label + ': mixed card: thumbnail In Progress is blurred, the video at Client Approval opens, the Approved caption shows');
  expect(lk4 && !lk4.videoLink && lk4.videoLocked && lk4.caption !== null, label + ': no-thumbnail card: its In Progress video is locked, its caption at Client Approval shows');
  expect(lk4 && (!lk4.img || blurred(lk4.blur)), label + ': no-thumbnail card: no picture taken from the locked video is shown unblurred');
  expect(lk5 && !blurred(lk5.blur) && lk5.videoLink && lk5.caption !== null, label + ': the finished card is unchanged');
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    // ---------- desktop, Collaborative mode on ----------
    {
      console.log('--- client link, Collaborative mode on, 1440 ---');
      const t = await openClientAt(browser, origin, { collab: true, width: 1440 });
      await ready(t, 'organizer');
      await checkSheet(t, '1440 collab on');
      // A post they suggested keeps showing their own words, read only, until the team changes them (1 Jan 2027).
      await t.page.evaluate(words => localStorage.setItem('sv-client-own-words-v1', JSON.stringify({ lk1: words, lk3: 'Older words of theirs' })), SECRET.lk1);
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await ready(t, 'organizer');
      const own = await sheetLook(t, 'lk1');
      expect(own && own.captionLocked.trim() === SECRET.lk1 && own.caption === null, 'their own unchanged words show after a refresh, with nothing to type in: ' + (own && own.captionLocked));
      expect(own && blurred(own.blur) && own.videoLocked, 'and the other parts stay locked');
      await t.page.evaluate(() => localStorage.setItem('sv-client-own-words-v1', JSON.stringify({ lk1: 'Words the team has since changed' })));
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await ready(t, 'organizer');
      const changed = await sheetLook(t, 'lk1');
      expect(changed && /In production/.test(changed.captionLocked) && !changed.html.includes(SECRET.lk1), 'once the team changed the words they read "In production"');
      await shot(t, 'client-sheet-1440-collab-on');

      // The picture does not open full screen; the one at Client Approval still does.
      expect(await t.page.locator('.cal-card[data-pid="lk1"] .cal-card-thumb img').first().evaluate(img => img.tabIndex < 0), 'a locked thumbnail offers no keyboard action');
      expect(!await t.page.locator('.cal-card[data-pid="lk1"] .cal-thumb-zoom').count(), 'no zoom control is exposed for a locked picture');
      await t.page.locator('.cal-card[data-pid="lk1"] .cal-card-thumb img').first().click({ force: true });
      await sleep(400);
      expect(!(await t.page.evaluate(() => document.getElementById('calLightbox').classList.contains('open'))), '1440 collab on: a click on the blurred thumbnail opens nothing');
      await t.page.locator('.cal-card[data-pid="lk2"] .cal-card-thumb img').first().click();
      await sleep(400);
      expect(await t.page.evaluate(() => document.getElementById('calLightbox').classList.contains('open')), '1440 collab on: a click on the thumbnail at Client Approval opens it full screen, as before');
      await t.page.evaluate(() => closeCalLightbox());
      const picture = t.page.locator('.cal-card[data-pid="lk2"] button.cal-thumb-zoom');
      await picture.press('Enter');
      await t.page.keyboard.press('Tab');
      await t.page.keyboard.press('Shift+Tab');
      expect(await t.page.locator('#calLightbox.open .cal-lightbox-close:focus').count() === 1, 'Tab in either direction stays in the client picture viewer');
      await t.page.keyboard.press('Escape');
      expect(await t.page.locator('#calLightbox.open').count() === 0 && await picture.evaluate(button => button === document.activeElement), 'Escape closes the client picture and returns to its thumbnail');

      // The caption cannot be typed in, however it is reached.
      const n0 = t.state.upserts.length;
      await t.page.evaluate(() => {
        const ta = document.createElement('textarea'); ta.dataset.pid = 'lk1'; ta.dataset.fld = 'caption'; ta.value = 'forced by a script';
        document.body.appendChild(ta); _calOnCaptionInput(ta); _calOnCaptionBlur(ta); ta.remove();
      });
      await sleep(2500);
      expect(!t.state.upserts.slice(n0).some(u => u.id === 'lk1' && 'caption' in u), '1440 collab on: a locked caption saves nothing, even through the page\'s own handler');
      expect(t.state.cards.find(c => c.id === 'lk1').caption === SECRET.lk1, '1440 collab on: the card keeps its caption');

      // Notes: the locked video does not play beside the notes; the one at Client Approval does.
      await t.page.evaluate(() => openCalComments('lk1'));
      await sleep(2000);
      expect(await t.page.locator('#calNotesStage .fv-player').count() === 0, '1440 collab on: Notes on the locked card shows no player');
      expect(!(await t.page.evaluate(() => (document.getElementById('calNotesShell') || document.body).innerText.includes('A draft caption nobody'))), '1440 collab on: Notes on the locked card shows no caption');
      await t.page.evaluate(() => closeCalComments());
      await sleep(300);
      await t.page.evaluate(() => openCalComments('lk2'));
      await t.page.locator('#calNotesStage .fv-player').first().waitFor({ timeout: 20000 }).catch(() => {});
      expect(await t.page.locator('#calNotesStage .fv-player').count() === 1, '1440 collab on: Notes on the card at Client Approval plays its video, as before');
      await t.page.evaluate(() => closeCalComments());
      await sleep(300);

      // Month: the picture is blurred, a click opens the post in its window (never the player), which hides what is locked.
      await ready(t, 'month');
      const pill = id => t.page.locator(`.cal-month-pill[onclick*="openCalPreview('${id}')"]`).first();
      const pillBlur = id => pill(id).locator('img').first().evaluate(i => getComputedStyle(i).filter).catch(() => 'none');
      expect(blurred(await pillBlur('lk1')), 'Month: the locked card\'s picture is blurred');
      expect(!blurred(await pillBlur('lk2')), 'Month: the picture at Client Approval is not');
      await shot(t, 'client-month-1440-collab-on');
      await pill('lk1').locator('img').first().click();
      await sleep(800);
      const prev = await t.page.evaluate(() => { const o = document.getElementById('calPreviewOverlay'); const b = document.getElementById('calPreview'); return { open: o.classList.contains('open'), text: b.innerText, html: b.innerHTML, links: [...b.querySelectorAll('a[href]')].map(a => a.textContent.trim()), blur: (() => { const i = b.querySelector('.cal-card-thumb img'); return i ? getComputedStyle(i).filter : ''; })() }; });
      expect(prev.open && await t.page.locator('#calNotesStage .fv-player').count() === 0, 'Month: a click on the locked picture opens the small preview, not the player');
      expect(!prev.html.includes(SECRET.lk1) && !prev.text.includes('A draft call to action'), 'Month preview: no caption or call to action of the locked card');
      expect(!prev.links.length && /In production/.test(prev.text), 'Month preview: no video or thumbnail link, "In production" instead (' + prev.links.join(', ') + ')');
      expect(blurred(prev.blur), 'Month preview: the picture is blurred');
      await shot(t, 'client-month-preview-1440-collab-on');
      await t.page.evaluate(() => closeCalPreview());
      await t.page.evaluate(() => openCalPreview('lk2'));
      await sleep(400);
      const prev2 = await t.page.evaluate(() => { const b = document.getElementById('calPreview'); return { caption: b.querySelector('.cal-fld-cap').value, links: [...b.querySelectorAll('a[href]')].map(a => a.textContent.trim()) }; });
      expect(prev2.caption.includes(SECRET.lk2) && prev2.links.includes('Video'), 'Month preview: the card at Client Approval shows its caption and video link, as before');
      await t.page.evaluate(() => closeCalPreview());

      // Week.
      await ready(t, 'week');
      const wk = id => t.page.locator(`.cal-week-card[onclick*="openCalPreview('${id}')"] img`).first().evaluate(i => getComputedStyle(i).filter).catch(() => 'none');
      expect(blurred(await wk('lk1')) && !blurred(await wk('lk2')), 'Week: the locked picture is blurred, the one at Client Approval is not');
      expect(t.errors.length === 0, '1440 collab on: no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }

    // ---------- phone, Collaborative mode on ----------
    {
      console.log('--- client link, Collaborative mode on, 390 ---');
      const t = await openClientAt(browser, origin, { collab: true, width: 390 });
      await ready(t, 'organizer');
      await checkSheet(t, '390 collab on');
      await t.page.evaluate(() => { const c = document.querySelector('.cal-card[data-pid="lk1"]'); if (c) c.scrollIntoView({ block: 'start' }); });
      await shot(t, 'client-sheet-390-collab-on');
      await t.page.evaluate(() => { const c = document.querySelector('.cal-card[data-pid="lk2"]'); if (c) c.scrollIntoView({ block: 'start' }); });
      await shot(t, 'client-sheet-390-collab-on-ready-card');
      expect(!(await t.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), '390 collab on: no sideways scroll');
      expect(t.errors.length === 0, '390 collab on: no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }

    // ---------- Collaborative mode off: unchanged (unfinished cards stay hidden, finished ones show whole) ----------
    {
      console.log('--- client link, Collaborative mode off, 1440 ---');
      const t = await openClientAt(browser, origin, { collab: false, width: 1440 });
      await ready(t, 'organizer');
      const shown = await t.page.evaluate(() => [...document.querySelectorAll('.cal-card[data-pid]')].filter(c => c.offsetParent).map(c => c.dataset.pid));
      expect(!shown.includes('lk1') && !shown.includes('lk2'), 'collab off: unfinished cards stay hidden, as before (' + shown.join(',') + ')');
      const lk5 = await sheetLook(t, 'lk5');
      expect(lk5 && !blurred(lk5.blur) && lk5.videoLink && lk5.caption === 'A fixture caption.' && !lk5.videoLocked && !lk5.captionLocked, 'collab off: the finished card shows its thumbnail, video and caption, as before');
      expect(!(await t.page.evaluate(() => document.querySelector('[data-cl-thumb-lock], [data-cl-locked]'))), 'collab off: nothing is locked anywhere');
      await shot(t, 'client-sheet-1440-collab-off');
      await t.ctx.close();
    }

    // ---------- the client's Review tab queue: a video not yet at client review keeps its picture blurred ----------
    for (const collab of [true, false]) {
      console.log('--- client link, Review tab queue, Collaborative mode ' + (collab ? 'on' : 'off') + ' ---');
      const state = freshState();
      // rv1: video In Progress, thumbnail and caption at Client Approval (so it is in the queue). rv2: every part at Client Approval.
      state.cards.push(card('rv1', 'Video still in production', '22', { video: 'In Progress', graphic: 'Client Approval', caption: 'Client Approval' }));
      state.cards.push(card('rv2', 'Everything ready', '23', { video: 'Client Approval', graphic: 'Client Approval', caption: 'Client Approval' }));
      const t = await open(browser, origin, { stage: 'client', collab, state, width: 1440, height: 900 });
      await t.ctx.clock.setFixedTime(TODAY);
      await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
      await ready(t, 'review');
      const rv = id => t.page.evaluate(id => {
        const c = document.querySelector(`.cal-review-card[data-cal-review-pid="${id}"]`);
        const th = c && c.querySelector('.kcard-thumb');
        const img = th && th.querySelector('img');
        return { card: !!c, img: !!img, blur: img ? getComputedStyle(img).filter : '', locked: !!(th && th.hasAttribute('data-cl-thumb-lock')), zoom: !!(th && th.hasAttribute('data-tz')) };
      }, id);
      const a = await rv('rv1'), b = await rv('rv2');
      const tag = 'Review tab, collab ' + (collab ? 'on' : 'off');
      expect(a.card && b.card, tag + ': the cards at Client Approval are in the queue');
      if (collab) {
        expect(a.img && blurred(a.blur) && a.locked && !a.zoom, tag + ': the picture of a video still In Progress is blurred and does not zoom (' + a.blur + ')');
        expect(b.img && !blurred(b.blur) && !b.locked && b.zoom, tag + ': the picture of a video at Client Approval is not blurred and still zooms');
        await t.page.locator('.cal-review-card[data-cal-review-pid="rv1"] .kcard-thumb img').first().click({ force: true });
        await sleep(400);
        expect(!(await t.page.evaluate(() => svThumbZoomIsOpen())), tag + ': a click on the blurred picture opens nothing');
        await shot(t, 'client-review-queue-collab-on');
      } else {
        expect(a.img && !blurred(a.blur) && !a.locked && b.img && !blurred(b.blur), tag + ': nothing is blurred');
      }
      expect(t.errors.length === 0, tag + ': no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }

    // ---------- the staff Calendar: unchanged ----------
    {
      console.log('--- staff Calendar ---');
      const t = await open(browser, origin, { stage: 'smm', staff: STAFF, collab: true, state: freshState() });
      await t.ctx.clock.setFixedTime(TODAY);
      await t.page.goto(origin + '/index.html?v=calendar', { waitUntil: 'domcontentloaded' });
      await t.page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
      await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} _calSavePins([name]); calState.client = name; navTo('calendar'); }, CLIENT);
      await ready(t, 'organizer');
      const lk1 = await sheetLook(t, 'lk1');
      expect(lk1 && !blurred(lk1.blur) && lk1.caption === SECRET.lk1 && !lk1.videoLocked && !lk1.captionLocked, 'staff: the In Progress card shows its thumbnail, video and caption as always');
      await t.ctx.close();
    }
  } catch (e) {
    failures.push('crashed'); console.error('FAIL  crashed: ' + String(e && e.stack || e).slice(0, 800));
  } finally {
    await browser.close();
    server.close();
  }
  console.log(`\ncollablock-client-parts-browser: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})();
