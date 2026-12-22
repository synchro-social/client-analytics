'use strict';
/*
 * NOTHING A CLIENT WRITES ON THE SHEET IS LOST (thread "Make the client's pages fast and solid", 22 Dec 2026).
 * Real browser, fully offline, the review page's own fixture (fictional client, cards and token), Collaborative mode on.
 * A caption on a post of theirs to edit:
 *   refresh  a refresh right after the last key: the words are in the box again and saved;
 *   offline  the line drops: "Waiting to save", and the words go by themselves once it is back;
 *   closed   the tab closed while the line was down: they go on the next visit;
 *   busy     a server that answers "busy" twice: they go by themselves;
 *   team     the team rewrote the caption meanwhile: nothing is written over, both texts are there to choose from;
 *   taken    the team took the caption back meanwhile: the words go to them as a note.
 * A post the client suggests:
 *   suggest  title, Enter, caption: one post with both;
 *   sdown    the same with the line down, on this page and on the next visit: one post, back on the Sheet at once;
 *   sbusy    a busy server while another suggestion is being written: the first goes by itself, the second keeps its box;
 *   slost    the post was made and only the answer was lost, then the team worked on it: one post, their work stays;
 *   sgone    the same, but the team archived it: it stays archived and leaves the Sheet;
 *   stitle   on a phone too, a pause in the middle of a title does not save half of it.
 * And "still": a press into a caption and out of it moves nothing on the card, and Organize can be read with a filter on.
 * Every part but "suggest" and "slost" fails on main. Run some: --only=offline,sdown
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const F = require('./fixtures/review-stage-fixture.js');

const ONLY = (process.argv.find(a => a.startsWith('--only=')) || '').slice(7);
const run = k => !ONLY || ONLY.split(',').includes(k);
const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
const { sleep } = F;
const url = origin => origin + '/index.html?' + new URLSearchParams({ c: F.CLIENT, v: 'calendar', t: F.TOKEN });
const ID = 'rs1', WAS = 'Most people decide in the first second.';
const row = (t, id) => t.state.cards.find(c => c.id === (id || ID));
const suggested = t => t.state.cards.filter(c => /^p_/.test(c.id) && c.id !== 'p_cal_settings');
async function until(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < (ms || 12000)) { if (await fn()) return true; await sleep(60); } return false; }
async function toSheet(t) {
  await F.waitNew(t);
  await t.page.evaluate(() => onCalViewChange('organizer'));
  await t.page.locator('#calStrip .cal-card[data-pid="' + ID + '"]').waitFor({ state: 'visible' });
  await sleep(300);
}
async function openIt(browser, origin, o) {
  const t = await F.open(browser, origin, Object.assign({ stage: 'client', flags: 'on', polish: true, collab: true, creates: true, linkedParts: true, mergeComments: true, nativeReceipts: true, project: true, width: 1440, height: 900 }, o));
  row(t).caption = WAS;
  await t.page.goto(url(origin), { waitUntil: 'domcontentloaded' });
  await toSheet(t);
  return t;
}
const again = async (t, origin) => { await t.page.goto(url(origin), { waitUntil: 'domcontentloaded' }); await toSheet(t); };
const back = t => { t.state.writeOffline = false; return t.page.evaluate(() => window.dispatchEvent(new Event('online'))).catch(() => {}); };
const leave = t => t.page.evaluate(() => document.activeElement && document.activeElement.blur());
const box = (t, id) => t.page.locator('#calStrip .cal-card[data-pid="' + (id || ID) + '"] textarea.cal-fld-cap');
async function write(t, words) { await box(t).click(); await t.page.keyboard.press('Control+End'); await t.page.keyboard.type(words); }
const chip = (t, id) => t.page.evaluate(i => { const e = document.querySelector('#calStrip .cal-card[data-pid="' + i + '"] .cal-card-saving'); return e && !e.hidden ? e.textContent.trim() : ''; }, id || ID);
const onSheet = (t, title) => t.page.evaluate(n => [...document.querySelectorAll('#calStrip .cal-card')].filter(c => { const i = c.querySelector('.cal-fld-name'); return i && i.value === n; }).map(c => ({ id: c.dataset.pid, caption: (c.querySelector('textarea.cal-fld-cap') || {}).value || '' })), title);
async function suggest(t, title, caption) {
  await t.page.locator('#calStrip .cal-card-add').click();
  await t.page.waitForFunction(() => document.activeElement && document.activeElement.matches('.cal-card.is-blank .cal-fld-name'));
  await t.page.keyboard.type(title);
  if (caption == null) return;
  await t.page.keyboard.press('Enter');
  await t.page.waitForFunction(() => document.activeElement && document.activeElement.matches('textarea.cal-fld-cap'));
  await t.page.keyboard.type(caption);
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const part = async (name, fn, o) => {
    if (!run(name)) return;
    const log = [], say = (ok, m) => log.push([ok, m]);
    const t = await openIt(browser, origin, o);
    try { await fn(t, say); say(!t.errors.length, 'no page errors (' + t.errors.join(' | ') + ')'); }
    catch (e) { say(false, 'stopped: ' + String(e && e.message || e).split('\n')[0]); }
    finally { await t.ctx.close(); }
    console.log('--- ' + name + ' ---');
    log.forEach(([ok, m]) => expect(ok, name + ': ' + m));
  };

  const caption = [
    ['refresh', async (t, say) => {
      await write(t, ' R1');
      await again(t, origin);
      say(await box(t).inputValue() === WAS + ' R1', 'the words are in the box after the refresh');
      say(await until(() => row(t).caption === WAS + ' R1'), 'and saved');
    }],
    ['offline', async (t, say) => {
      t.state.writeOffline = true;
      await write(t, ' R2'); await leave(t);
      say(await until(async () => await chip(t) === 'Waiting to save', 8000), 'the card says it waits: ' + await chip(t));
      say(!await t.page.locator('#calStrip .cal-card[data-pid="' + ID + '"] .sv-save-ind.is-error').count(), 'with no red mark beside its title');
      await back(t);
      say(await until(() => row(t).caption === WAS + ' R2'), 'the words go once the line is back');
      say(await until(async () => !await chip(t)), 'and the card is quiet again');
    }],
    ['closed', async (t, say) => {
      t.state.writeOffline = true;
      await write(t, ' R3'); await leave(t); await sleep(500);
      await t.page.goto('about:blank');
      t.state.writeOffline = false;
      await again(t, origin);
      say(await box(t).inputValue() === WAS + ' R3', 'the next visit shows the words');
      say(await until(() => row(t).caption === WAS + ' R3'), 'and saves them');
    }],
    ['busy', async (t, say) => {
      t.state.writeFail = 2;
      await write(t, ' R4'); await leave(t);
      say(await until(() => row(t).caption === WAS + ' R4', 16000), 'the words go by themselves');
    }],
    ['team', async (t, say) => {
      t.state.writeOffline = true;
      await write(t, ' R5'); await leave(t); await sleep(500);
      Object.assign(row(t), { caption: 'The team wrote this instead.', updated_at: new Date().toISOString() });
      await back(t); await sleep(2500);
      say(row(t).caption === 'The team wrote this instead.', 'the team\'s caption is not written over');
      const card = await t.page.locator('#calStrip .cal-card[data-pid="' + ID + '"]').innerText();
      say(/The team wrote this instead/.test(card + await box(t).inputValue()) && (card + await box(t).inputValue()).includes('R5'), 'both texts are on the card');
    }],
    ['taken', async (t, say) => {
      t.state.writeOffline = true;
      await write(t, ' R6'); await leave(t); await sleep(500);
      await t.page.goto('about:blank');
      Object.assign(row(t), { caption_status: 'In Progress', updated_at: new Date().toISOString() });
      t.state.writeOffline = false;
      await again(t, origin);
      const note = () => JSON.parse(row(t).caption_tweaks || '[]').filter(n => String(n.body).includes(WAS + ' R6'));
      say(await until(() => note().length === 1), 'the words reach the team as one note');
      say(row(t).caption === WAS, 'and the caption stays as the team has it');
    }],
  ];
  const TITLE = 'A post idea', TEXT = 'What it would say.';
  const post = [
    ['suggest', async (t, say) => {
      await suggest(t, TITLE, TEXT); await leave(t);
      say(await until(() => suggested(t).length === 1 && suggested(t)[0].caption === TEXT), 'saved with its caption');
      say(suggested(t)[0].name === TITLE && suggested(t)[0].order_index > 0, 'under its title, in its place');
    }],
    ['sdown', async (t, say) => {
      t.state.writeOffline = true;
      await suggest(t, TITLE, TEXT); await leave(t);
      const [one] = await onSheet(t, TITLE);
      say(await until(async () => await chip(t, one.id) === 'Waiting to save'), 'the card says it waits: ' + await chip(t, one.id));
      await t.page.goto('about:blank');
      t.state.writeOffline = false;
      await again(t, origin);
      say(await until(() => suggested(t).length === 1 && suggested(t)[0].caption === TEXT), 'the next visit saves it');
      say(suggested(t)[0].id === one.id && suggested(t)[0].status === 'In Progress' && suggested(t)[0].order_index > 0, 'whole, as the same post');
      say(await until(async () => (await onSheet(t, TITLE)).length === 1), 'and it is on the Sheet, once');
      t.state.writeOffline = true;
      await suggest(t, TITLE + ' two', TEXT); await leave(t); await sleep(600);
      await back(t);
      say(await until(() => suggested(t).length === 2 && suggested(t)[1].caption === TEXT), 'on the same page it goes once the line is back');
      await sleep(4200);
      say(suggested(t).length === 2, 'once');
    }],
    ['sbusy', async (t, say) => {
      t.state.writeFail = 3;
      await suggest(t, TITLE, TEXT); await leave(t); await sleep(300);
      await suggest(t, 'Second', null);
      say(await until(() => suggested(t).length === 1 && suggested(t)[0].caption === TEXT, 16000), 'the first goes by itself');
      await t.page.keyboard.type(' idea');
      say(await t.page.evaluate(() => document.activeElement.matches('.is-blank .cal-fld-name') && document.activeElement.value) === 'Second idea', 'and the second is still being written');
      await leave(t);
      say(await until(() => suggested(t).some(c => c.name === 'Second idea')), 'and saved');
    }],
    ['slost', async (t, say) => {
      t.state.dropAfter = 1;
      await suggest(t, TITLE, null); await leave(t);
      await until(() => suggested(t).length === 1);
      Object.assign(suggested(t)[0], { video_status: 'Client Approval', status: 'Client Approval', updated_at: new Date().toISOString() });
      const [one] = await onSheet(t, TITLE);
      await box(t, one.id).click(); await t.page.keyboard.type(TEXT); await leave(t);
      say(await until(() => suggested(t)[0].caption === TEXT), 'the caption written after it arrives');
      say(suggested(t).length === 1 && suggested(t)[0].video_status === 'Client Approval', 'there is one post and the team\'s work on it stays');
    }],
    ['sgone', async (t, say) => {
      t.state.dropAfter = 1;
      await suggest(t, TITLE, null); await leave(t);
      await until(() => suggested(t).length === 1);
      Object.assign(suggested(t)[0], { status: 'Archived', updated_at: new Date().toISOString() });
      say(await until(async () => !(await onSheet(t, TITLE)).length), 'it leaves the Sheet');
      say(suggested(t).length === 1 && suggested(t)[0].status === 'Archived', 'and stays archived');
    }],
  ];
  const still = [['still', async (t, say) => {
    const look = () => t.page.evaluate(id => { const c = document.querySelector('#calStrip .cal-card[data-pid="' + id + '"]'), r = c.querySelector('textarea.cal-fld-cap').getBoundingClientRect();
      return JSON.stringify([c.getBoundingClientRect().height, r.top, r.height, c.querySelectorAll('button').length]); }, ID);
    const was = await look();
    await box(t).click(); await sleep(150); await leave(t); await sleep(500);
    say(await look() === was, 'the card is as it was: ' + was + ' then ' + await look());
    const org = t.page.locator('.cal-organize .dropdown-trigger');
    await org.click();
    await t.page.locator('.cal-organize .dropdown-item[data-org-month]:not(.active), .cal-organize .dropdown-item:not(.active)').first().click(); await sleep(400);
    const c = await org.evaluate(e => { const s = getComputedStyle(e); return [e.className, s.color, s.backgroundColor]; });
    const lum = v => { const [r, g, b, a] = (v.match(/[\d.]+/g) || []).map(Number); return a === 0 ? null : (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
    say(/is-filtered/.test(c[0]), 'a filter is on: ' + c[0]);
    say(lum(c[2]) != null && Math.abs(lum(c[1]) - lum(c[2])) > 0.5, 'and Organize can be read: ' + c[1] + ' on ' + c[2]);
  }]];
  const phone = [['stitle', async (t, say) => {
    await t.page.locator('#calStrip .cal-card-add').scrollIntoViewIfNeeded();
    await suggest(t, 'Half a', null);
    await sleep(1500);
    await t.page.keyboard.type(' title'); await leave(t);
    say(await until(() => suggested(t).length === 1), 'the post is saved');
    say(suggested(t)[0].name === 'Half a title', 'with its whole title: ' + suggested(t)[0].name);
  }, { width: 390, height: 844, context: { hasTouch: true, isMobile: true } }]];

  // Three pages at a time: each part has its own page and its own server state.
  const parts = [...caption, ...post, ...still, ...phone].filter(p => run(p[0]));
  await Promise.all([0, 1, 2].map(async () => { while (parts.length) { const p = parts.shift(); await part(...p); } }));
  await browser.close(); server.close();
  console.log(failures.length ? '\n' + failures.length + ' failure(s)' : '\nclient-sheet-never-lost-browser: all passed');
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
