'use strict';
/*
 * The due date follows a moved post (Sidney, 23 Dec 2026; src/index/199-dates-follow.js.part).
 *
 *  - Moving a post whose thumbnail is still being made says the date it is still due, and one press moves it by the
 *    same number of days. Undo stays beside it. Ignored, nothing is written.
 *  - Nothing is said for work that is with a reviewer or done, for a due date after the old day, for a move that was
 *    not saved, or on a client link.
 *  - The same from the card's own date box and from "Set days" on several cards.
 *  - Work due after the post goes out is said too, also when the post gets its first day; one press makes it the day
 *    before (Sidney, 24 Dec 2026).
 *  - A due date that something else touched since is written on top of that change; a refused one says so and can be
 *    tried again.
 *
 * Fully offline, fictional cards. DATES_FOLLOW_SHOT_DIR saves screenshots.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet, cards } = require('../qa/calendar-scroll-perf/measure.js');

const SHOTS = process.env.DATES_FOLLOW_SHOT_DIR || '';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const failures = [];
let checks = 0;
const expect = (value, message) => { if (value) checks++; else { failures.push(message); console.error('FAIL  ' + message); } };
// Every day is counted from today, so no month or year is written down here.
const day = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); };
// How the page writes a day ("Tue 29 Dec" or "Tue, 29 Dec") depends on the browser, so the browser is asked, not Node.
let dayWords = {};
const words = iso => dayWords[iso];
async function readDayWords(browser) {
  const page = await browser.newPage();
  dayWords = await page.evaluate(list => Object.fromEntries(list.map(iso => [iso, new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })])), Array.from({ length: 60 }, (_, i) => day(i - 10)));
  await page.close();
}
const AT = '2026-10-08T12:00:00.000Z';

async function open(browser, origin, items, opts = {}) {
  const list = cards(4).map((c, i) => Object.assign(c, { name: 'Video ' + (i + 1), scheduled_date: (opts.undated || []).includes('c' + (i + 1)) ? '' : day(10 + i), video_deliverable_id: 'vid' + (i + 1), graphic_deliverable_id: 'gra' + (i + 1) }));
  const rows = new Map(Object.entries(items).map(([id, [status, due]]) => [id, { id, client_slug: 'fixtureclient', team: id.startsWith('vid') ? 'video' : 'graphics', status, due_date: due, updated_at: AT }]));
  const writes = [], state = { refuse: opts.refuse || 0, saveFails: false, lose: opts.lose || 0 };
  const got = await openSheet(browser, origin, 4, { width: opts.width || 1440, height: 900, zoom: 'm', cards: list, flags: { calendar_upsert_ef_clients: { clients: ['fixtureclient', 'testclient'] } }, before: async page => {
    await page.route('**/rest/v1/production_deliverables_browser_v1*', r => {
      const ids = (new URL(r.request().url()).searchParams.get('id') || '').replace(/^in\.\(|\)$/g, '').split(',');
      return r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify([...rows.values()].filter(x => ids.includes(x.id))) });
    });
    await page.route('**/functions/v1/calendar-upsert*', async r => {
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
      if (state.saveFails) return r.fulfill({ status: 400, headers: CORS, contentType: 'application/json', body: '{"ok":false,"error":"refused"}' });
      if (opts.slowSave) await new Promise(done => setTimeout(done, opts.slowSave));   // as on the real site
      const sent = r.request().postDataJSON(), post = sent.post || sent, mine = list.find(c => c.id === post.id);
      Object.assign(mine || {}, post, { updated_at: new Date().toISOString() });
      if (opts.touch && rows.has(opts.touch)) rows.get(opts.touch).updated_at = new Date().toISOString();
      return r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ ok: true, post: mine }) });
    });
    await page.route('**/functions/v1/production-write*', async r => {
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
      const b = r.request().postDataJSON(), row = rows.get(b.id), answer = (status, body) => r.fulfill({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
      if (b.operation !== 'due') return answer(200, { ok: true });
      writes.push(b);
      if (state.refuse > 0) { state.refuse--; return answer(503, { ok: false, error: 'authority_unavailable' }); }
      if (opts.behind && b.expected_updated_at === AT) { row.updated_at = '2026-10-08T12:30:00.000Z'; }
      if (b.expected_updated_at !== row.updated_at) return answer(409, { ok: false, error: 'write_conflict', conflict: true, row });
      Object.assign(row, { due_date: b.due_date, updated_at: new Date(Date.now() + writes.length).toISOString() });
      if (state.lose > 0) { state.lose--; return r.abort(); }
      return answer(200, { ok: true, native_committed: true, authority: 'syncview', row });
    });
  } });
  return Object.assign(got, { rows, writes, state });
}
const toast = page => page.evaluate(() => { const t = document.querySelector('.sv-toast'); return t ? { text: t.querySelector('.sv-toast-msg').textContent, buttons: [...t.querySelectorAll('button')].map(b => b.textContent) } : null; });
const said = (page, part) => page.waitForFunction(w => (document.querySelector('.sv-toast .sv-toast-msg')?.textContent || '').includes(w), part, { timeout: 6000 }).then(() => true, () => false);
const move = (page, id, iso) => page.evaluate(([i, d]) => _calMovePostToDate(i, d), [id, iso]);
const press = (page, label) => page.locator('.sv-toast button', { hasText: label }).click({ timeout: 4000 });
async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(SHOTS, name + '.png') });
}

(async () => {
  const server = await serveStatic();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  await readDayWords(browser);
  const run = async (name, items, opts, fn) => {
    const t = await open(browser, origin, items, opts);
    try { await fn(t); } catch (e) { expect(false, name + ': ' + String(e.message).split('\n')[0]); }
    expect(!t.errors.length, name + ': no page errors ' + t.errors.join(' | '));
    await t.ctx.close();
  };
  try {
    await run('one part', { vid1: ['approved', day(5)], gra1: ['in_progress', day(6)] }, {}, async ({ page, writes, rows }) => {
      await move(page, 'c1', day(17));
      expect(await said(page, 'Its thumbnail is still due ' + words(day(6)) + '.'), 'the message says the thumbnail is still due on its old day');
      const t = await toast(page);
      expect(t.text.startsWith('Video 1 moved to ' + words(day(17)) + '. '), 'it still says where the post went: ' + t.text);
      expect(t.buttons.join('|') === 'Make it ' + words(day(13)) + '|Undo', 'the new day keeps the same number of days, and Undo stays: ' + t.buttons.join('|'));
      expect(!writes.length, 'nothing is written before the press');
      await shot(page, 'one-part');
      await press(page, 'Make it');
      expect(await said(page, 'The thumbnail is now due ' + words(day(13)) + '.'), 'the press says what it did');
      expect(writes.length === 1 && writes[0].id === 'gra1' && writes[0].due_date === day(13) && writes[0].expected_updated_at === AT, 'one due date is written, for the thumbnail only');
      await press(page, 'Undo');
      expect(await said(page, 'The thumbnail is due ' + words(day(6)) + ' again.') && rows.get('gra1').due_date === day(6), 'Undo puts the old due date back');
    });
    await run('undo the move', { gra1: ['todo', day(6)] }, {}, async ({ page, writes }) => {
      await move(page, 'c1', day(17));
      await said(page, 'still due');
      await press(page, 'Undo');
      expect(await said(page, 'moved to ' + words(day(10))), 'Undo beside the offer puts the post back');
      await page.waitForTimeout(900);
      expect(!/due/.test((await toast(page))?.text || '') && !writes.length, 'and then no due date is offered or written');
    });
    await run('on the way to Undo', { gra1: ['todo', day(6)] }, { slowSave: 900 }, async ({ page, writes }) => {
      await move(page, 'c1', day(17));
      const box = await page.locator('.sv-toast button', { hasText: 'Undo' }).boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.waitForTimeout(2200);
      expect((await toast(page))?.buttons.join() === 'Undo', 'the message does not change under the mouse: ' + (await toast(page))?.buttons.join('|'));
      await page.mouse.down(); await page.mouse.up();
      expect(await said(page, 'moved to ' + words(day(10))) && !writes.length, 'the press is the Undo it was meant to be');
      await move(page, 'c1', day(17));
      const again = await page.locator('.sv-toast button', { hasText: 'Undo' }).boundingBox();
      await page.mouse.move(again.x + 5, again.y + 5);
      await page.waitForTimeout(1800);
      await page.mouse.move(5, 5);
      expect(await said(page, 'still due'), 'and the due date is said once the mouse leaves');
    });
    await run('both parts', { vid1: ['tweak', day(6)], gra1: ['todo', day(6)], vid2: ['backlog', day(4)], gra2: ['in_progress', day(7)] }, {}, async ({ page, writes }) => {
      await move(page, 'c1', day(12));
      expect(await said(page, 'Its video and thumbnail are still due ' + words(day(6)) + '.'), 'both parts on one day are said once');
      await press(page, 'Make it ' + words(day(8)));
      expect(await said(page, 'The video and thumbnail are now due ' + words(day(8)) + '.') && writes.length === 2, 'one press moves both');
      await page.evaluate(() => document.querySelector('.sv-toast')?.remove());
      await page.mouse.move(5, 5);   // a person who drags the next card has left the message
      await move(page, 'c2', day(2));
      expect(await said(page, 'Its video is still due ' + words(day(4)) + ' and its thumbnail ' + words(day(7)) + '.'), 'two different days are both said');
      expect((await toast(page)).buttons[0] === 'Move them too', 'with one button for both');
      await press(page, 'Move them too');
      expect(await said(page, 'The video and thumbnail are now due ' + words(day(0)) + '.') && writes.slice(2).every(w => w.due_date === day(0)), 'never on a day that is over: today at the earliest');
    });
    await run('nothing to say', { vid1: ['smm_approval', day(5)], gra1: ['posted', day(5)], vid2: ['in_progress', day(20)], gra2: ['todo', null], vid3: ['in_progress', day(5)] }, {}, async ({ page, state }) => {
      for (const [id, to, why] of [['c1', day(20), 'work that is with a reviewer or done'], ['c2', day(25), 'a due date after the old day, or none']]) {
        await move(page, id, to);
        await page.waitForTimeout(1200);
        const t = await toast(page);
        expect(t && !/due/.test(t.text) && t.buttons.join() === 'Undo', 'no offer for ' + why);
      }
      state.saveFails = true;
      await move(page, 'c3', day(20));
      await page.waitForTimeout(2500);
      expect(!/due/.test((await toast(page))?.text || ''), 'no offer for a move that was not saved');
    });
    await run('date box', { gra1: ['todo', day(6)], vid2: ['approved', day(6)] }, {}, async ({ page, writes }) => {
      const pick = (id, iso) => page.evaluate(([i, d]) => { const el = document.querySelector(`.cal-fld-date-input[data-pid="${i}"]`); el.value = d; el.dispatchEvent(new Event('change', { bubbles: true })); }, [id, iso]);
      await pick('c2', day(14));
      await page.waitForTimeout(900);
      expect(!(await toast(page)), 'the card\'s date box stays quiet when nothing is left behind');
      await pick('c1', day(11));
      expect(await said(page, 'Its thumbnail is still due'), 'the card\'s date box offers it too');
      expect((await toast(page)).buttons.length === 1, 'without an Undo of its own');
      await press(page, 'Make it');
      expect(await said(page, 'now due ' + words(day(7))) && writes[0].due_date === day(7), 'and moves it');
    });
    await run('due after the post', { vid1: ['in_progress', day(15)], gra1: ['todo', day(15)], vid2: ['todo', day(20)], gra2: ['tweak', day(18)], vid3: ['todo', day(8)], gra3: ['approved', day(20)], vid4: ['todo', day(5)], gra4: ['todo', day(16)] }, { undated: ['c1', 'c3'] }, async ({ page, writes, rows }) => {
      const pick = (id, iso) => page.evaluate(([i, d]) => { const el = document.querySelector(`.cal-fld-date-input[data-pid="${i}"]`); el.value = d; el.dispatchEvent(new Event('change', { bubbles: true })); }, [id, iso]);
      await pick('c1', day(14));
      expect(await said(page, 'Video 1 goes out on ' + words(day(14)) + '. Its video and thumbnail are due ' + words(day(15)) + ', after that.'), 'a first date says that the work is due after it: ' + (await toast(page))?.text);
      expect((await toast(page))?.buttons.join() === 'Make it ' + words(day(13)), 'and offers the day before');
      expect(!writes.length, 'nothing is written before the press');
      await shot(page, 'due-after');
      await press(page, 'Make it');
      expect(await said(page, 'The video and thumbnail are now due ' + words(day(13)) + '.') && writes.length === 2, 'one press moves both');
      await press(page, 'Undo');
      expect(await said(page, 'due ' + words(day(15)) + ' again.') && rows.get('gra1').due_date === day(15), 'Undo puts both back');
      await page.evaluate(() => document.querySelector('.sv-toast')?.remove());
      await pick('c3', day(8));
      await page.waitForTimeout(900);
      expect(!(await toast(page)), 'work due on the day itself, or approved, is not said');
      await move(page, 'c2', day(16));
      expect(await said(page, 'Its video is due ' + words(day(20)) + ' and its thumbnail ' + words(day(18)) + ', after that.'), 'a moved post says it too, both days');
      expect((await toast(page)).buttons.join('|') === 'Make both ' + words(day(15)) + '|Undo', 'one button for both, and Undo');
      await move(page, 'c4', day(0));
      expect(await said(page, 'still due'), 'one left behind and one after: both are said');
      await press(page, 'Move them too');
      expect(await said(page, 'now due') && rows.get('gra4').due_date === day(0) && rows.get('vid4').due_date === day(0), 'a post that goes out today gives today');
    });
    await run('several, due after', { vid1: ['todo', day(30)], gra2: ['todo', day(30)] }, {}, async ({ page, rows }) => {
      await page.evaluate(() => { calState.selectMode = true; calState.selected = new Set(['c1', 'c2']); _calRenderBody(); });
      await page.evaluate(() => { const b = document.querySelector('[data-pick="days"]'); b.disabled = false; b.click(); });
      await page.evaluate(iso => { const i = document.querySelector('#pickFirst'); i.value = iso; i.dispatchEvent(new Event('change')); }, day(15));
      await page.locator('.pick-row', { hasText: 'Every day' }).first().click();
      expect(await said(page, '2 due dates are after the post goes out.'), 'several cards at once are counted');
      await press(page, 'Make them earlier');
      expect(await said(page, '2 due dates moved too.') && rows.get('vid1').due_date === day(14) && rows.get('gra2').due_date === day(15), 'each to the day before its own post');
    });
    await run('several cards', { gra1: ['todo', day(6)], vid2: ['in_progress', day(7)], gra3: ['approved', day(7)] }, { }, async ({ page, writes }) => {
      await page.evaluate(() => { calState.selectMode = true; calState.selected = new Set(['c1', 'c2', 'c3']); _calRenderBody(); });
      await page.evaluate(() => { const b = document.querySelector('[data-pick="days"]'); b.disabled = false; b.click(); });
      await page.evaluate(iso => { const i = document.querySelector('#pickFirst'); i.value = iso; i.dispatchEvent(new Event('change')); }, day(15));
      await page.locator('.pick-row', { hasText: 'Every day' }).first().click();
      expect(await said(page, '2 due dates have not moved.'), 'several cards at once are counted');
      expect((await toast(page)).buttons.join('|') === 'Move them too|Undo', 'with one button for all, and Undo');
      await shot(page, 'several');
      await press(page, 'Move them too');
      expect(await said(page, '2 due dates moved too.') && writes.map(w => w.id + w.due_date).join() === ['gra1' + day(11), 'vid2' + day(12)].join(), 'each keeps its own distance: ' + writes.map(w => w.id + w.due_date).join());
    });
    await run('changed meanwhile', { gra1: ['todo', day(6)] }, { behind: true }, async ({ page, writes, rows }) => {
      await move(page, 'c1', day(17));
      await said(page, 'still due');
      await press(page, 'Make it');
      expect(await said(page, 'now due') && writes.length === 2 && rows.get('gra1').due_date === day(13), 'another change on the work item since is not a refusal');
    });
    await run('refused', { gra1: ['todo', day(6)] }, { refuse: 1 }, async ({ page, rows }) => {
      await move(page, 'c1', day(17));
      await said(page, 'still due');
      await press(page, 'Make it');
      expect(await said(page, 'The due date did not save.') && rows.get('gra1').due_date === day(6), 'a refused due date says so');
      await press(page, 'Try again');
      expect(await said(page, 'now due') && rows.get('gra1').due_date === day(13), 'and can be tried again');
    });
    await run('answer lost', { gra1: ['todo', day(6)] }, { lose: 1 }, async ({ page, rows }) => {
      await move(page, 'c1', day(17));
      await said(page, 'still due');
      await press(page, 'Make it');
      expect(await said(page, 'The due date did not save.') && rows.get('gra1').due_date === day(13), 'saved, but the answer never came');
      await press(page, 'Try again');
      expect(await said(page, 'now due ' + words(day(13))), 'trying again finds it saved');
      await press(page, 'Undo');
      expect(await said(page, 'again.') && rows.get('gra1').due_date === day(6), 'and Undo still puts the old day back');
    });
    await run('phone width', { vid1: ['todo', day(5)], gra1: ['in_progress', day(6)] }, { width: 700 }, async ({ page }) => {
      await move(page, 'c1', day(17));
      await said(page, 'still due');
      const fits = await page.evaluate(() => { const t = document.querySelector('.sv-toast'), r = t.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && [...t.children].every(c => c.scrollWidth <= c.clientWidth + 1); });
      expect(fits, 'the message fits a narrow window');
      await shot(page, 'narrow');
    });
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error(`\n${failures.length} failed, ${checks} passed`); process.exit(1); }
  console.log(`dates-follow-browser: ${checks} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
