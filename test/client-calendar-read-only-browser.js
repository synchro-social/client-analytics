'use strict';
/*
 * THE CLIENT LINK'S CALENDAR IS READ ONLY (BUT FOR THE CAPTION IN COLLABORATIVE MODE), AND ITS VIDEO DOOR OPENS THE
 * IN-APP VIEWER. Session Pane, 2026-10-18; caption reopened by session Capedit, 2026-10-27.
 * A real browser against the real page and a mocked backend (fictional client, cards and tokens), fully offline.
 *
 * Owner decisions, 2026-10-18, for the CLIENT LINK only (?c=...&t=...):
 *   1. A client cannot edit a call to action or a date on the Sheet (Collaborative mode or not), and cannot drag a
 *      post on Month or Week (nor from the "Unscheduled" list). Notes still work. The review page's own caption edit
 *      (for a post waiting on the client) is a different path and is covered by review-stage-browser.js.
 *      Owner, 2026-10-27: with Collaborative mode ON a client may type the caption on an existing card, and it saves;
 *      with it OFF the caption stays read only.
 *   2. The Sheet's video button opens the in-app viewer (video on the left, notes on the right) like the SMM
 *      Calendar, behind the same frame_viewer_clients switch; switched off it is the old link.
 * The staff Calendar must not change at all: its caption and call to action stay editable, its Month and Week still
 * drag, and its thumbnail keeps the play icon.
 * CLIENT_READONLY_SHOTS=<dir> also writes the screenshots used in the PR.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, STAFF, open, openClient, sleep } = require('./fixtures/review-stage-fixture.js');

const SHOTS = process.env.CLIENT_READONLY_SHOTS || '';
const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
async function shot(t, name) { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await sleep(700); await t.page.screenshot({ path: path.join(SHOTS, name + '.png') }); }

async function ready(t, tab) {
  await t.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && (calState.posts || []).length > 0, null, { timeout: 30000 });
  if (tab) {
    await t.page.evaluate(x => onCalViewChange(x), tab);
    await t.page.waitForFunction(x => calState.view === x, tab, { timeout: 15000 });
  }
  await sleep(1500);
}
async function openStaff(browser, origin, opt) {
  const t = await open(browser, origin, Object.assign({ stage: 'smm', staff: STAFF, finished: true }, opt));
  await t.page.goto(origin + '/index.html?v=calendar', { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
  await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} _calSavePins([name]); calState.client = name; navTo('calendar'); }, CLIENT);
  await ready(t);
  return t;
}
const textWrites = (t, from) => t.state.upserts.slice(from).filter(u => 'caption' in u || 'cta' in u || 'caption_alt' in u || 'scheduled_date' in u);

// On 22 Dec 2026 this walk stopped answering on GitHub four times and took the whole job to its 15 minute limit, without
// a word about where. It takes about 2.5 minutes, so after 6 it says how far it got and fails (the lane tries it once more).
let last = 'the start';
const say = console.log;
console.log = (...a) => { last = a.join(' ').trim(); say(...a); };
setTimeout(() => { console.error('FAIL  no answer for too long. The last line before it: ' + last); process.exit(1); }, 6 * 60000).unref();

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    // ---------- the client Sheet: the caption opens in Collaborative mode, everything else stays read only ----------
    for (const collab of [true, false]) {
      console.log('--- client Sheet, Collaborative mode ' + (collab ? 'on' : 'off') + ' ---');
      const t = await openClient(browser, origin, { flags: 'off', collab, unscheduled: true, finished: true });
      // A call to action with no words is not drawn on a client's card (26 Dec 2026), so these cards have some.
      t.state.cards.forEach(c => { c.cta = c.cta || 'Link in bio'; });
      await t.page.reload();
      await ready(t, 'organizer');
      const label = 'collab ' + (collab ? 'on' : 'off');
      const sheet = await t.page.evaluate(() => {
        const caps = Array.from(document.querySelectorAll('textarea[data-fld="caption"]'));
        const ctas = Array.from(document.querySelectorAll('input[data-fld="cta"]'));
        const dates = Array.from(document.querySelectorAll('.cal-fld-date-wrap'));
        return {
          caps: caps.length, capsRo: caps.every(e => e.readOnly), capsRw: caps.every(e => !e.readOnly),
          ctas: ctas.length, ctasRo: ctas.every(e => e.readOnly),
          dates: dates.length, datesRo: dates.every(e => e.classList.contains('is-readonly') && !e.querySelector('input[type="date"]')),
          capCursor: caps[0] && getComputedStyle(caps[0]).cursor, ctaCursor: ctas[0] && getComputedStyle(ctas[0]).cursor,
        };
      });
      if (collab) {
        expect(sheet.caps > 0 && sheet.capsRw, label + ': every caption box is editable (' + sheet.caps + ')');
        expect(sheet.capCursor === 'text', label + ': a text cursor over the caption (' + sheet.capCursor + ')');
      } else {
        expect(sheet.caps > 0 && sheet.capsRo, label + ': every caption box is read only (' + sheet.caps + ')');
        expect(sheet.capCursor !== 'text', label + ': no text cursor over the caption (' + sheet.capCursor + ')');
      }
      expect(sheet.ctas > 0 && sheet.ctasRo, label + ': every call-to-action box is read only (' + sheet.ctas + ')');
      expect(sheet.dates > 0 && sheet.datesRo, label + ': every date is a plain chip with no date picker (' + sheet.dates + ')');
      expect(sheet.ctaCursor !== 'text', label + ': no text cursor over the call to action (' + sheet.ctaCursor + ')');
      await shot(t, 'after-client-sheet-1440-light' + (collab ? '-collab' : ''));

      // Every way in: the keyboard, a paste, a drop, a blur, and the page's own handlers called directly.
      const n0 = t.state.upserts.length;
      const pid = await t.page.evaluate(() => document.querySelector('.cal-card textarea[data-fld="caption"]').dataset.pid);
      const before = Object.assign({}, t.state.cards.find(c => c.id === pid));
      const cap = t.page.locator(`.cal-card[data-pid="${pid}"] textarea[data-fld="caption"]`).first();
      const cta = t.page.locator(`.cal-card[data-pid="${pid}"] input[data-fld="cta"]`).first();
      await cap.click(); await t.page.keyboard.press('Control+End'); await t.page.keyboard.type(' Typed by a client.'); await t.page.keyboard.press('Control+V');
      await cta.click(); await t.page.keyboard.type('typed by a client'); await t.page.keyboard.press('Tab');
      await sleep(2500);
      const typed = t.state.upserts.slice(n0).filter(u => u.id === pid && 'caption' in u);
      if (collab) {
        expect(typed.some(u => String(u.caption).endsWith(' Typed by a client.')), label + ': the typed caption is saved (' + typed.length + ' save(s))');
        expect(t.state.cards.find(c => c.id === pid).caption.endsWith(' Typed by a client.'), label + ': the card now has the client\'s caption');
        await cap.click(); await shot(t, 'after-client-sheet-1440-light-collab-typed');
      } else {
        expect(typed.length === 0, label + ': typing in the caption saves nothing');
      }
      const n1 = t.state.upserts.length;
      await t.page.evaluate(([pid, collabOn]) => {
        const ta = document.querySelector(`.cal-card[data-pid="${pid}"] textarea[data-fld="caption"]`), ci = document.querySelector(`.cal-card[data-pid="${pid}"] input[data-fld="cta"]`);
        const di = document.createElement('input'); di.type = 'date'; di.dataset.pid = pid; di.dataset.fld = 'scheduled_date';
        const data = new DataTransfer(); data.setData('text/plain', 'dropped text');
        if (!collabOn) {
          ta.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
          ta.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
          // The page's own handlers, as a script or an extension would call them with a value forced in.
          ta.value = 'forced caption'; _calOnCaptionInput(ta); _calOnCaptionBlur(ta);
        }
        ci.value = 'forced cta'; _calOnFieldInput(ci); _calOnFieldBlur(ci);
        di.value = '2026-12-01'; _calOnDateChange(di); _calOnFieldBlur(di);
        const alt = document.createElement('textarea'); alt.dataset.pid = pid; alt.dataset.fld = 'caption_alt'; alt.value = 'forced alt'; _calOnAltCapInput(alt); _calOnFieldBlur(alt);
      }, [pid, collab]);
      await sleep(2500);
      const blocked = t.state.upserts.slice(collab ? n1 : n0).filter(u => 'cta' in u || 'caption_alt' in u || 'scheduled_date' in u || (!collab && 'caption' in u));
      expect(blocked.length === 0, label + ': the call to action, date' + (collab ? '' : ', caption') + ' and alt caption save nothing, however they are reached (' + JSON.stringify(blocked).slice(0, 160) + ')');
      const card = t.state.cards.find(c => c.id === pid);
      if (!collab) expect(card.caption === before.caption, label + ': the card still has its caption');
      expect(String(card.cta || '') === String(before.cta || '') && String(card.scheduled_date || '') === String(before.scheduled_date || '') && String(card.caption_alt || '') === String(before.caption_alt || ''), label + ': the card still has its call to action, date and alt caption');
      expect(t.errors.length === 0, label + ': no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }

    // ---------- with the new review page on, the Sheet and its video door behave the same ----------
    {
      console.log('--- client Sheet, new review page on ---');
      const t = await openClient(browser, origin, { flags: 'on', collab: true, finished: true });
      t.state.cards.forEach(c => { c.cta = c.cta || 'Link in bio'; });
      await t.page.reload();
      await ready(t, 'organizer');
      const ro = await t.page.evaluate(() => { const c = Array.from(document.querySelectorAll('textarea[data-fld="caption"]')), f = Array.from(document.querySelectorAll('input[data-fld="cta"]')); return { c: c.length, rw: c.every(e => !e.readOnly), n: f.length, ro: f.every(e => e.readOnly) }; });
      expect(ro.c > 0 && ro.rw, 'review page on, collab on: the caption is editable (' + ro.c + ')');
      expect(ro.n > 0 && ro.ro, 'review page on, collab on: the call to action is read only (' + ro.n + ')');
      await t.page.locator('.cal-card[data-pid="rf1"] .cal-link-post a.cal-link-pill-open').first().click();
      await t.page.locator('.fv-player').first().waitFor({ timeout: 20000 });
      expect(await t.page.locator('#calNotesStage .fv-player').count() === 1, 'review page on: the Video button opens the in-app viewer');
      await t.ctx.close();
    }

    // ---------- Notes still work on the client Sheet ----------
    {
      console.log('--- client Sheet, notes ---');
      const t = await openClient(browser, origin, { flags: 'off', collab: true });
      await ready(t, 'organizer');
      const notes = t.page.locator('.cal-card[data-pid="rs1"] .cal-comments-btn');
      await notes.click();
      const box = t.page.locator('#calCommentsOverlay textarea, .cal-comments-overlay textarea, .cal-cm-input textarea, textarea[id*="omment"]').first();
      await box.waitFor({ timeout: 15000 });
      expect(await box.isEditable(), 'notes: the client can type in the Notes box');
      const req = [];
      t.page.on('request', r => { if (r.method() === 'POST' && /production-comments|calendar-upsert|calendar-card-write|production-write/.test(r.url())) req.push(r.postData() || ''); });
      await box.fill('A note from the client.');
      // A quiet refresh can replace the button under the open dialog.
      await t.page.evaluate(() => _calRenderBody({ preserveScroll: true }));
      await t.page.keyboard.press('Escape');
      expect(await notes.evaluate(el => el === document.activeElement), 'notes: Escape returns focus to the same card after a refresh');
      await notes.click();
      expect(await box.inputValue() === 'A note from the client.' && !req.some(b => /A note from the client/.test(b)),
        'notes: closing keeps the unsent draft on its own card');
      await box.focus();
      await t.page.keyboard.press('Enter');
      for (let i = 0; i < 50 && !req.some(b => /A note from the client/.test(b)); i++) await sleep(100);
      expect(req.some(b => /A note from the client/.test(b)), 'notes: sending a note reaches the backend');
      await t.ctx.close();
    }

    // ---------- the video door ----------
    for (const frame of ['on', 'off']) {
      console.log('--- client Sheet, video door, viewer switch ' + frame + ' ---');
      const t = await openClient(browser, origin, { flags: 'off', frame, collab: true });
      await ready(t, 'organizer');
      const door = t.page.locator('.cal-card[data-pid="rs1"] .cal-link-post a.cal-link-pill-open').first();
      expect(await door.count() === 1, 'door ' + frame + ': the Video button is on the card');
      expect(await door.evaluate(e => e.hasAttribute('data-fv-on')) === (frame === 'on'), 'door ' + frame + ': marked for the viewer only when the switch is on');
      if (frame === 'on') {
        let popup = false; t.page.context().on('page', () => { popup = true; });
        await door.click();
        await t.page.locator('.fv-player').first().waitFor({ timeout: 20000 });
        await sleep(800);
        const lay = await t.page.evaluate(() => {
          const p = document.getElementById('calNotesStage').getBoundingClientRect();
          const n = document.querySelector('#calNotesShell textarea').getBoundingClientRect();
          return { pl: Math.round(p.left), pr: Math.round(p.right), nl: Math.round(n.left), nr: Math.round(n.right) };
        });
        expect(lay.pr <= lay.nl + 2, 'door on: the video is on the left and the notes on the right (' + JSON.stringify(lay) + ')');
        expect(!popup, 'door on: no new tab opens');
        await shot(t, 'after-client-door-1440-light');
      } else {
        const [pop] = await Promise.all([t.page.waitForEvent('popup', { timeout: 10000 }).catch(() => null), door.click()]);
        expect(!!pop, 'door off: the old link still opens in a new tab');
        expect(!(await t.page.locator('.fv-player').count()), 'door off: no in-app player');
      }
      expect(t.errors.length === 0, 'door ' + frame + ': no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }

    // ---------- a click before the viewer switch has been read ----------
    // The click is held at most 0.7 s for the switch (a link opened later than that can be blocked as a popup):
    // The switch is asked as the page opens, so the slow one answers long after the cards are in and the click is made.
    // a switch that answers within that opens the viewer; a slower one opens the link at once (Codex review of PR 2209).
    for (const [delay, wantViewer] of [[300, true], [6000, false]]) {
      console.log('--- client Sheet, video door clicked before the switch is read (switch answers in ' + delay + ' ms) ---');
      const t = await openClient(browser, origin, { flags: 'off', collab: true, frameDelay: delay });
      await ready(t, 'organizer');
      let popup = false; t.page.context().on('page', () => { popup = true; });
      await t.page.locator('.cal-card[data-pid="rs1"] .cal-link-post a.cal-link-pill-open').first().click();
      if (wantViewer) {
        await t.page.locator('#calNotesStage .fv-player').first().waitFor({ timeout: 20000 });
        expect(!popup, 'early click, quick switch: the viewer opens and the old link does not');
      } else {
        for (let i = 0; i < 30 && !popup; i++) await sleep(100);
        expect(popup, 'early click, slow switch: the link opens within a second instead of waiting');
        expect(!(await t.page.locator('#calNotesStage .fv-player').count()), 'early click, slow switch: no viewer opens on top as well');
      }
      await t.ctx.close();
    }

    // ---------- a post the client is suggesting (Collaborative mode on) can still be finished ----------
    {
      console.log('--- client Sheet, suggesting a post ---');
      const t = await openClient(browser, origin, { flags: 'off', collab: true, finished: true });
      await ready(t, 'organizer');
      const add = t.page.locator('.cal-card-add');
      await add.click();
      await add.click();
      expect(await t.page.locator('.cal-card.is-blank').count() === 1, 'suggest: repeated clicks reuse the empty suggestion');
      await t.page.keyboard.press('Escape');
      expect(!await t.page.locator('.cal-card.is-blank').count() && !t.state.upserts.length
        && await add.evaluate(el => el === document.activeElement), 'suggest: Escape leaves a blank without a write and returns to the button');
      await add.click();
      await t.page.keyboard.type('My suggested');
      await sleep(1100);   // longer than a normal autosave
      await t.page.keyboard.type(' post');
      await t.page.keyboard.press('Enter');
      for (let i = 0; i < 40 && !t.state.upserts.length; i++) await sleep(100);
      expect(t.state.upserts.length === 1 && t.state.upserts[0].name === 'My suggested post',
        'suggest: a pause in the middle of the title still saves one complete name');
      const created = t.page.locator('.cal-card[data-pid^="p_"]:not(.is-blank)').first();
      expect(!await created.locator('.cal-fld-name').isEditable(), 'suggest: the saved title is read only straight away');
      expect(await created.locator('.cal-card-del').count() === 0, 'suggest: a newly saved post has no staff-only Archive action');
      const mine = t.page.locator('.cal-card[data-pid^="p_"]:not(.is-blank) textarea[data-fld="caption"]').first();
      await mine.click(); await t.page.keyboard.type('Caption typed after the name saved');
      await t.page.locator('body').click({ position: { x: 5, y: 5 } });
      for (let i = 0; i < 40 && !t.state.upserts.some(u => u.caption === 'Caption typed after the name saved'); i++) await sleep(100);
      expect(t.state.upserts.some(u => u.caption === 'Caption typed after the name saved'), 'suggest: a caption typed after the name has saved still saves');
      await t.page.waitForFunction(() => !Object.keys(_calSaveInFlight).length);
      await t.page.evaluate(() => { calState.posts = []; _calRenderBody(); });
      await add.click();
      await t.page.keyboard.type('A');
      await t.page.keyboard.press('Backspace');
      await t.page.keyboard.press('Escape');
      expect(await t.page.locator('#calStrip.is-empty .cal-card-add-hero:focus').count() === 1
        && await t.page.evaluate(() => !Object.keys(_calPendingEdits).length),
        'suggest: cancelling the first blank restores the empty board invitation');
      await t.ctx.close();
    }

    // Start a second suggestion from the first one's date. A pending quiet
    // refresh and the first save reply can both arrive while naming it.
    {
      const t = await openClient(browser, origin, { flags: 'off', collab: true, finished: true, width: 1440 });
      await ready(t, 'organizer');
      const add = t.page.locator('.cal-card-add');
      const name = t.page.locator('.cal-card.is-blank .cal-fld-name');
      const writes = /\/functions\/v1\/calendar-(upsert|card-write)$/;
      let release;
      const gate = new Promise(resolve => { release = resolve; });
      await t.page.route(writes, async route => {
        if (route.request().method() === 'POST') await gate;
        await route.fallback();
      });
      await add.click();
      await name.fill('First suggestion');
      const started = t.page.waitForRequest(r => r.method() === 'POST' && writes.test(r.url()));
      await t.page.keyboard.press('Tab');
      await started;
      await t.page.evaluate(() => { _calSetPendingBackgroundRender(true); _calSchedulePendingRender(); });
      await add.click();
      await t.page.keyboard.type('Second');
      await sleep(180);
      const current = () => t.page.evaluate(() => {
        const el = document.activeElement;
        return el.matches('.cal-card.is-blank .cal-fld-name') && el.value;
      });
      expect(await current() === 'Second', 'suggest: the next title takes immediate typing and survives a pending refresh');
      release();
      await t.page.waitForFunction(() => !Object.keys(_calSaveInFlight).length);
      expect(await current() === 'Second', 'suggest: the first reply keeps the next title and caret in place');
      await t.page.keyboard.type(' suggestion');
      await t.page.keyboard.press('Tab');
      for (let i = 0; i < 40 && t.state.upserts.length < 2; i++) await sleep(100);
      expect(t.state.upserts.length === 2 && t.state.upserts[0].name === 'First suggestion'
        && t.state.upserts[1].name === 'Second suggestion' && t.state.upserts[0].id !== t.state.upserts[1].id,
        'suggest: each title saves on its own card exactly once');
      expect(t.errors.length === 0, 'suggest: no page errors during consecutive suggestions');
      await t.ctx.close();
    }

    // ---------- the Sheet's own reorder (a separate, earlier decision) still saves with Collaborative mode on ----------
    {
      console.log('--- client Sheet, reorder ---');
      const t = await openClient(browser, origin, { flags: 'off', collab: true, finished: true });
      await ready(t, 'organizer');
      const reorders = []; t.page.on('request', r => { if (r.method() === 'POST' && /calendar-reorder/.test(r.url())) reorders.push(r.postData() || ''); });
      const cards = t.page.locator('.cal-card[draggable="true"]');
      // The cards slide to the pointer as it passes over them (the Sheet places the dragged card on animation frames), so
      // the drag is made with the mouse in steps and a beat between them; a one-shot dragTo drops before any card moved.
      const gripBox = await cards.nth(0).locator('.cal-card-grip').boundingBox();
      const toBox = await cards.nth(2).boundingBox();
      await t.page.mouse.move(gripBox.x + gripBox.width / 2, gripBox.y + gripBox.height / 2);
      await t.page.mouse.down();
      const sx = gripBox.x + gripBox.width / 2, sy = gripBox.y + gripBox.height / 2, ex = toBox.x + toBox.width * 0.7, ey = toBox.y + toBox.height / 2;
      for (let i = 1; i <= 12; i++) { await t.page.mouse.move(sx + (ex - sx) * i / 12, sy + (ey - sy) * i / 12); await sleep(60); }
      await sleep(250);
      await t.page.mouse.up();
      for (let i = 0; i < 30 && !reorders.length; i++) await sleep(100);
      expect(reorders.length > 0, 'reorder: dragging a card by its grip on the Sheet still sends the new order');
      await t.ctx.close();
    }

    // ---------- Month and Week: nothing drags ----------
    for (const collab of [true, false]) {
      console.log('--- client Month and Week, Collaborative mode ' + (collab ? 'on' : 'off') + ' ---');
      const t = await openClient(browser, origin, { flags: 'off', collab, unscheduled: collab ? true : 'approved', finished: true });
      for (const v of ['month', 'week']) {
        await ready(t, v);
        const label = v + ' collab ' + (collab ? 'on' : 'off');
        const m = await t.page.evaluate(() => ({
          pills: document.querySelectorAll('.cal-month-pill, .cal-week-card, .cal-week-pill').length,
          movable: document.querySelectorAll('[data-cal-move]').length, draggable: document.querySelectorAll('.cal-body [draggable="true"]').length,
          grips: document.querySelectorAll('.cal-move-grip').length, unsched: document.querySelectorAll('.cal-unscheduled').length,
        }));
        expect(m.pills > 0, label + ': the posts show (' + m.pills + ')');
        expect(m.movable === 0 && m.draggable === 0 && m.grips === 0, label + ': nothing is draggable and no drag grip shows');
        expect(m.unsched === 0, label + ': no "Unscheduled ... drag onto a day" list');
        // The undated post comes back as a read-only list (owner decision 2026-10-18): same pills, nothing to drag or date.
        const ny = await t.page.evaluate(() => {
          const box = document.querySelector('.cal-notyet');
          const pills = box ? Array.from(box.querySelectorAll('.cal-month-pill')) : [];
          return {
            has: !!box, heading: box ? box.querySelector('.cal-notyet-h').textContent.trim() : '', pills: pills.length,
            names: pills.map(b => b.textContent), buttons: pills.every(b => { const name = b.querySelector('.cal-tile-name'); return name && name.tagName === 'BUTTON' && name.tabIndex >= 0; }),
            drag: box ? box.querySelectorAll('[draggable="true"], [data-cal-move], .cal-move-grip, input, textarea, select, [data-iso]').length : -1,
            dated: document.querySelectorAll('.cal-notyet [data-iso]').length,
          };
        });
        expect(ny.has && /^Not scheduled yet \(1\)$/.test(ny.heading), label + ': the "Not scheduled yet" list shows with one post (' + ny.heading + ')');
        expect(ny.pills === 1 && /An undated idea/.test(ny.names[0]), label + ': the list holds the undated post');
        expect(ny.buttons, label + ': the name of each post in the list is a button the keyboard can reach');
        expect(ny.drag === 0, label + ': the list has no drag handle, drop target, date control or input');
        const nyPill = t.page.locator('.cal-notyet .cal-month-pill').first();
        // Since 21 Dec 2026 the list folds behind its row at every width (and stays open for the visit once opened).
        if (!(await t.page.locator('.cal-notyet.is-open').count())) {
          expect(!(await nyPill.isVisible()), label + ': the list starts folded');
          await t.page.locator('.cal-notyet-tog').click();
        }
        await nyPill.locator('.cal-tile-name').focus();
        expect(await nyPill.evaluate(e => e.contains(document.activeElement)), label + ': the post takes keyboard focus');
        const n1 = t.state.upserts.length;
        // The picture inside the post starts no drag of the browser's own. When it did, the browser tool could miss the
        // browser's late word about it and then wait for ever (OPEN_REPAIRS 865).
        const pics = await t.page.evaluate(() => {
          window.__ownDrags = 0; window.addEventListener('dragstart', e => { if (e.isTrusted) window.__ownDrags++; }, true);
          return Array.from(document.querySelectorAll('.cal-month-pill img, .cal-week-card img')).map(i => i.draggable);
        });
        expect(pics.length > 0 && pics.every(d => d === false), label + ': no picture in a post can be dragged (' + pics.length + ')');
        const pb = await nyPill.boundingBox();
        await t.page.mouse.move(pb.x + pb.width / 2, pb.y + pb.height / 2); await t.page.mouse.down();
        await t.page.mouse.move(720, 600, { steps: 8 }); await t.page.mouse.up();
        await sleep(1200);
        expect(textWrites(t, n1).length === 0 && !(await t.page.evaluate(() => (calState.posts.find(p => p.id === 'ru1') || {}).scheduled_date)), label + ': dragging the undated post does nothing and saves nothing');
        expect(await t.page.evaluate(() => window.__ownDrags) === 0, label + ': and the browser starts no drag of its own');
        // The browser's own drag events too (an image inside the post can start a native drag), dropped on a day: still nothing, and no save of ANY kind (a reorder or a status write would not touch the text fields above).
        await t.page.evaluate(() => {
          const pill = document.querySelector('.cal-notyet .cal-month-pill'), cell = document.querySelector('[data-iso]');
          const dt = new DataTransfer(); dt.setData('text/plain', 'ru1');
          const ev = type => new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt });
          pill.dispatchEvent(ev('dragstart')); cell.dispatchEvent(ev('dragover')); cell.dispatchEvent(ev('drop')); pill.dispatchEvent(ev('dragend'));
          cell.dispatchEvent(ev('drop'));
        });
        await sleep(800);
        expect(t.state.upserts.length === n1 && t.state.gateway.length === 0 && !(await t.page.evaluate(() => (calState.posts.find(p => p.id === 'ru1') || {}).scheduled_date)), label + ': a drag and drop sent by the browser changes nothing and sends no save at all');
        await nyPill.locator('.cal-tile-name').press('Enter');
        await t.page.locator('#calPreviewOverlay, .cal-preview-overlay, [id*="calPreview"]').first().waitFor({ timeout: 10000 }).catch(() => {});
        const opened = await t.page.evaluate(() => /An undated idea/.test(document.body.innerText) && !!document.querySelector('[id*="alPreview"], .cal-preview, .cal-preview-card, .cal-pv'));
        expect(opened, label + ': opening the undated post shows it the way a dated post opens');
        expect(t.state.upserts.length === n1 && t.state.gateway.length === 0, label + ': opening it saves nothing');
        await t.page.keyboard.press('Escape');
        await sleep(400);
        if (collab && v === 'month') await shot(t, 'after-client-notyet-month-1440-light');
        if (collab && v === 'week') await shot(t, 'after-client-notyet-week-1440-light');
        const n0 = t.state.upserts.length;
        await t.page.evaluate(() => {
          const day = document.querySelector('[data-cal-day], .cal-month-cell, .cal-week-col');
          const data = new DataTransfer(); data.setData('text/plain', 'rs1');
          if (day) { day.dispatchEvent(new DragEvent('dragover', { dataTransfer: data, bubbles: true, cancelable: true })); day.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true })); }
        });
        await sleep(1500);
        expect(textWrites(t, n0).length === 0, label + ': a forced drop saves nothing');
        if (collab) await shot(t, 'after-client-' + v + '-1440-light');
      }
      expect(t.errors.length === 0, 'month/week: no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }

    // ---------- an undated post follows the same rule as a dated one: shown while it waits for the client, never while it is made ----------
    {
      console.log('--- client Month and Week, Collaborative mode off, undated post not finished ---');
      const t = await openClient(browser, origin, { flags: 'off', collab: false, unscheduled: true, finished: true });
      t.state.cards.push(Object.assign({}, t.state.cards.find(c => c.id === 'ru1'), { id: 'ru2', name: 'An undated draft', status: 'In Progress', video_status: 'In Progress', graphic_status: 'In Progress', caption_status: 'In Progress' }));
      await t.page.reload();
      for (const v of ['month', 'week']) {
        await ready(t, v);
        const list = await t.page.locator('.cal-notyet').textContent({ timeout: 5000 }).catch(() => '');
        expect(/An undated idea/.test(list), v + ': an undated post that waits for the client shows while Collaborative mode is off (' + list.replace(/\s+/g, ' ') + ')');
        expect(!/An undated draft/.test(list), v + ': one the team still makes stays hidden, like a dated one');
      }
      await t.ctx.close();
    }

    // ---------- no undated posts: no list at all ----------
    {
      console.log('--- client Month and Week, no undated posts ---');
      const t = await openClient(browser, origin, { flags: 'off', collab: true, finished: true });
      for (const v of ['month', 'week']) {
        await ready(t, v);
        expect(await t.page.locator('.cal-notyet').count() === 0, v + ': no "Not scheduled yet" list when every post has a date');
      }
      await t.ctx.close();
    }

    // ---------- phone widths: the list folds behind one row, opens, wraps inside the page, and opens a post ----------
    for (const width of [390, 430]) {
      console.log('--- client Month and Week at ' + width + ' ---');
      const t = await openClient(browser, origin, { flags: 'off', collab: true, unscheduled: true, finished: true, width, height: 844 });
      for (const v of ['month', 'week']) {
        await ready(t, v);
        const r = await t.page.evaluate(() => {
          const box = document.querySelector('.cal-notyet'); const b = box && box.getBoundingClientRect();
          return { has: !!box, left: b && Math.round(b.left), right: b && Math.round(b.right), vw: innerWidth, sw: document.documentElement.scrollWidth, drag: document.querySelectorAll('.cal-notyet [draggable="true"], .cal-notyet .cal-move-grip').length, h: b && Math.round(b.height) };
        });
        expect(r.has && r.left >= 0 && r.right <= r.vw && r.sw <= r.vw, v + ' ' + width + ': the list fits the screen (' + JSON.stringify(r) + ')');
        expect(r.drag === 0, v + ' ' + width + ': nothing in it drags');
        // On a phone the list folds behind one "Not scheduled yet" row (session Linkpolish, OPEN_REPAIRS 618); it stays
        // open for the visit once opened, so Week finds it open after Month.
        expect(await t.page.locator('.cal-notyet-tog').isVisible(), v + ' ' + width + ': the list sits behind one "Not scheduled yet" row');
        if (!(await t.page.locator('.cal-notyet.is-open').count())) await t.page.locator('.cal-notyet-tog').click();
        await t.page.locator('.cal-notyet .cal-month-pill').first().click();
        await sleep(800);
        expect(await t.page.evaluate(() => /An undated idea/.test(document.body.innerText)), v + ' ' + width + ': tapping the post opens it');
        await t.page.keyboard.press('Escape');
        await sleep(300);
        await t.page.evaluate(() => { if (document.querySelector('#calCommentsOverlay.open')) closeCalComments(); });
        await sleep(300);
        if (width === 390) await shot(t, 'after-client-notyet-' + v + '-390-light');
        if (width === 430 && v === 'month') await shot(t, 'after-client-notyet-month-430-light');
      }
      expect(t.errors.length === 0, width + ': no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }

    // ---------- the new review page is still the client's way to edit a caption ----------
    // (covered end to end by test/review-stage-browser.js: "a caption edit saves the new caption on the card")

    // ---------- phone width ----------
    for (const collab of [true, false]) {
      console.log('--- client Sheet at 390, Collaborative mode ' + (collab ? 'on' : 'off') + ' ---');
      const t = await openClient(browser, origin, { flags: 'off', collab, finished: true, width: 390, height: 844 });
      await ready(t, 'organizer');
      const ro = await t.page.evaluate(() => ({
        cap: Array.from(document.querySelectorAll('textarea[data-fld="caption"]')).map(e => e.readOnly),
        cta: Array.from(document.querySelectorAll('input[data-fld="cta"]')).every(e => e.readOnly),
      }));
      expect(ro.cap.length > 0 && ro.cap.every(r => r === !collab), 'phone, collab ' + (collab ? 'on: the caption is editable' : 'off: the caption is read only'));
      expect(ro.cta, 'phone, collab ' + (collab ? 'on' : 'off') + ': the call to action is read only');
      if (collab && SHOTS) { const c = t.page.locator('textarea[data-fld="caption"]').first(); await c.scrollIntoViewIfNeeded(); await c.click(); await t.page.keyboard.press('Control+End'); await t.page.keyboard.type(' Typed by a client.'); }
      await shot(t, 'after-client-sheet-390-light' + (collab ? '-collab' : ''));
      await t.ctx.close();
    }

    // ---------- the staff Calendar is unchanged ----------
    for (const collab of [false, true]) {
      console.log('--- staff Calendar (unchanged), Collaborative mode ' + (collab ? 'on' : 'off') + ' ---');
      const t = await openStaff(browser, origin, { collab, unscheduled: true });
      await ready(t, 'organizer');
      const sheet = await t.page.evaluate(() => ({
        capRw: Array.from(document.querySelectorAll('textarea[data-fld="caption"]')).some(e => !e.readOnly),
        ctaRw: Array.from(document.querySelectorAll('input[data-fld="cta"]')).some(e => !e.readOnly),
        play: document.querySelectorAll('.cal-thumb-play').length,
        door: document.querySelectorAll('.cal-link-post a.cal-link-pill-open').length,
      }));
      expect(sheet.capRw && sheet.ctaRw, 'staff: caption and call to action stay editable');
      expect(sheet.play > 0, 'staff: the thumbnail keeps its play icon (' + sheet.play + ')');
      expect(sheet.door === 0, 'staff: the Video button is still the staff one, not the client link');
      const n0 = t.state.upserts.length;
      const cap = t.page.locator('textarea[data-fld="caption"]').first();
      await cap.click(); await cap.fill('Staff edit stays.'); await cap.blur();
      for (let i = 0; i < 40 && !textWrites(t, n0).some(u => u.caption === 'Staff edit stays.'); i++) await sleep(100);
      expect(textWrites(t, n0).some(u => u.caption === 'Staff edit stays.'), 'staff: typing a caption still saves it');
      for (const v of ['month', 'week']) {
        await ready(t, v);
        const m = await t.page.evaluate(() => ({ movable: document.querySelectorAll('[data-cal-move]').length, unsched: document.querySelectorAll('.cal-unscheduled').length }));
        expect(m.movable > 0, 'staff ' + v + ': posts still drag (' + m.movable + ')');
        expect(m.unsched > 0, 'staff ' + v + ': the Unscheduled list is still offered');
        expect(await t.page.locator('.cal-notyet').count() === 0, 'staff ' + v + ': the client-only "Not scheduled yet" list is not added');
      }
      expect(t.errors.length === 0, 'staff: no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  if (failures.length) { console.error('\n' + failures.length + ' check(s) failed:\n - ' + failures.join('\n - ')); process.exit(1); }
  console.log('\nAll checks passed.');
})().catch(e => { console.error(e); process.exit(1); });
