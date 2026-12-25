'use strict';
/*
 * THE SMALL CARD OF MONTH, WEEK AND THE UNDATED ROWS IS ANOTHER WAY TO SEE THE SHEET'S CARD (Sidney, 21 and 22 Dec 2026).
 *
 * It shows the status of every part and does what the Sheet's card does without opening anything (180 _calMonthPillHtml).
 * This test keeps it that way when the Sheet changes:
 *  1. one bar when every part says the same (it opens Set all), a bar for each part when they differ, and the YouTube
 *     title as a small square; no word is cut short;
 *  2. a status picked on the small card sends what the Sheet sends, and one bar becomes three and back;
 *  3. the small card and the open post show a new status at the same time, whichever of the two it was changed on;
 *  4. a save that fails says so on the small card, and Retry there sends it again;
 *  5. a press on a bar never moves the card, a press on the name or the picture does;
 *  6. play and the notes sign open the video and the notes, not the post, and the sign follows the notes;
 *  7. on a phone the bars only show, and a finger on them opens the post; a client gets one label and no status to change.
 *
 * Real browser, fully offline, the shared mocked backend (one fictional client).
 * Run: node test/month-small-card-browser.js
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const F = require('./fixtures/review-stage-fixture.js');
const { CLIENT, SLUG, STAFF, FRAME, open, openClient, sleep } = F;

const failures = [];
let checks = 0;
function expect(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

const iso = date => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const near = days => { const d = new Date(); d.setDate(d.getDate() + days); return iso(d); };
const TODAY = near(0);
// The day next to today in the same week, so Month and Week both show it whatever today is.
const NEXT_DAY = near(new Date().getDay() === 6 ? -1 : 1);
const note = id => ({ id, parent_id: null, author: CLIENT, role: 'client', is_tweak: true, audience: 'client', body: 'Could the first line come sooner?', created_at: '2026-10-12T16:12:00.000Z', updated_at: '2026-10-12T16:12:00.000Z', done: false, done_at: '', done_by: '' });
const card = (id, order, name, day, [video, graphic, caption], extra) => Object.assign({
  id, client: SLUG, name, status: video, order_index: order, updated_at: '2026-10-10T12:00:00.000Z', scheduled_date: day,
  video_status: video, graphic_status: graphic, caption_status: caption, asset_url: FRAME, thumbnail_url: 'https://media.fixture.test/poster-p.png',
  caption: 'A caption.', cta: '', video_deliverable_id: 'del_' + id, graphic_deliverable_id: 'gra_' + id, linear_issue_id: '',
  video_tweaks: '[]', graphic_tweaks: '[]', caption_tweaks: '[]', comments: [], graphic_comments: [], caption_comments: [],
}, extra);
const cards = () => [
  card('s_same', 1, 'All the same', TODAY, ['For SMM Approval', 'For SMM Approval', 'For SMM Approval']),
  card('s_diff', 2, 'All different', TODAY, ['Kasper Approval', 'Approved', 'In Progress'], { video_tweaks: JSON.stringify([note('n1')]) }),
  card('s_title', 3, 'Only the title waits', TODAY, ['Approved', 'Approved', 'Approved'], { platforms: ['youtube'], title_status: 'Tweaks Needed' }),
  card('s_undated', 4, 'No day yet', '', ['Approved', 'Approved', 'Approved']),
];

async function visit(browser, origin, opt, view) {
  const t = await (opt.stage === 'client' ? openClient : open)(browser, origin, Object.assign({ flags: 'on', nativeReceipts: true, project: true,
    state: { cards: cards(), upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 } }, opt));
  if (opt.stage !== 'client') {
    await t.page.goto(origin + '/index.html?v=calendar', { waitUntil: 'domcontentloaded' });
    await t.page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
    await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} _calSavePins([name]); calState.client = name; navTo('calendar'); }, CLIENT);
  }
  await t.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && (calState.posts || []).length > 0, null, { timeout: 30000 });
  t.page.setDefaultTimeout(8000);
  await go(t, view);
  return t;
}
async function go(t, view) {
  await t.page.evaluate(v => onCalViewChange(v), view);
  await t.page.waitForFunction(v => calState.view === v && !!document.querySelector(v === 'organizer' ? '#calStrip .cal-card' : '#calBody .cal-tile[data-preview-post]'), view);
  await sleep(500);
}
const tile = id => `#calBody .cal-tile[data-preview-post="${id}"]`;
const onSheet = id => `#calStrip .cal-card[data-pid="${id}"]`;
const inWindow = id => `#calPreviewOverlay.open #calPreview .cal-card[data-pid="${id}"]`;
const bar = part => ` .cal-comp-${part} .cal-fld-substatus-trigger`;
// The bars from top to bottom, as a person reads them.
const says = (page, id) => page.locator(tile(id) + ' .cal-tile-bars').first().evaluate(n => [...n.querySelectorAll('.cal-fld-substatus-label, .cal-tile-all')].map(b => b.textContent.trim()).join(', '));
const quiet = page => page.waitForFunction(() => !svCalSaveBusy());
const pick = async (page, trigger, word) => { await page.locator(trigger).click(); await page.locator('.cal-fld-status-menu .cal-fld-status-item', { hasText: new RegExp('^' + word + '$') }).click(); if (word === 'Tweaks Needed') await page.locator('.tw-plain').click(); };
const yes = async page => { await sleep(300); if (await F.confirmText(page)) await page.locator('#confirmYes').click(); };
// The moment and the made-up id of a request differ from one run to the next; everything else must not.
const plain = sent => JSON.stringify(sent).replace(/\d{4}-\d\d-\d\dT[\d:._]+Z/g, 'time').replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{22}/g, 'id');
async function sentBy(t, act) {
  const from = [t.state.gateway.length, t.state.upserts.length];
  await act();
  await yes(t.page);
  await sleep(900);
  await quiet(t.page);
  return plain([t.state.gateway.slice(from[0]).map(body => JSON.parse(body)), t.state.upserts.slice(from[1])]);
}
async function carry(page, from, to) {
  const a = await page.locator(from).first().boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 12, a.y + a.height / 2 + 12, { steps: 4 });
  const b = await page.locator(to).boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + 30, { steps: 10 });
  await sleep(120);
  await page.mouse.up();
  await sleep(600);
  await page.keyboard.press('Escape');   // the menu, should the press have opened one
  await quiet(page);
}
const dayOf = (page, id) => page.evaluate(pid => String(calState.posts.find(p => p.id === pid).scheduled_date || '').slice(0, 10), id);

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  const staff = { stage: 'smm', staff: STAFF };
  const phone = { width: 390, height: 844, context: { isMobile: true, hasTouch: true } };

  const looksAndSaves = async view => {
    const [a, b] = await Promise.all([visit(browser, origin, staff, 'organizer'), visit(browser, origin, staff, view)]);
    const page = b.page;
    expect(await says(page, 's_same') === 'SMM' && await says(page, 's_diff') === 'Kasper, Approved, In progress', `${view}: one bar when every part says the same, three when they differ (${await says(page, 's_same')}; ${await says(page, 's_diff')})`);
    expect(await says(page, 's_title') === 'Approved, Approved, Approved' && await page.locator(tile('s_title') + ' .cal-tile-title.cal-fld-status-tweaks-needed').count() === 1, `${view}: when only the YouTube title waits, the three bars show and its square says so`);
    for (const width of [1120, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await sleep(250);
      const cut = await page.evaluate(() => [...document.querySelectorAll('#calBody .cal-tile :is(.cal-fld-substatus-label, .cal-tile-all)')].filter(n => n.scrollWidth > n.clientWidth).map(n => n.textContent));
      expect(!cut.length, `${view} at ${width}: no word on a bar is cut short (${cut.join(', ')})`);
    }

    let [sheet, small] = await Promise.all([sentBy(a, () => pick(a.page, onSheet('s_diff') + bar('graphic'), 'Tweaks Needed')), sentBy(b, () => pick(page, tile('s_diff') + bar('graphic'), 'Tweaks Needed'))]);
    expect(sheet.length > 40 && small === sheet, `${view}: a part's status sends the same save as on the Sheet` + (small === sheet ? '' : '\n        Sheet: ' + sheet.slice(0, 900) + '\n        small: ' + small.slice(0, 900)));
    [sheet, small] = await Promise.all([sentBy(a, () => pick(a.page, onSheet('s_same') + ' .cal-fld-setall', 'Approved')), sentBy(b, () => pick(page, tile('s_same') + ' .cal-tile-all', 'Approved'))]);
    expect(sheet.length > 40 && small === sheet, `${view}: the one bar sends what Set all sends on the Sheet` + (small === sheet ? '' : '\n        Sheet: ' + sheet.slice(0, 900) + '\n        small: ' + small.slice(0, 900)));
    expect(await says(page, 's_same') === 'Approved' && !await page.locator('#calPreviewOverlay.open').count(), `${view}: the bar shows it, and the post did not open`);
    expect(!a.errors.length && !b.errors.length, `${view}: no page errors (` + a.errors.concat(b.errors).slice(0, 2).join(' | ') + ')');
    await a.ctx.close();
    return b;
  };

  const rest = async t => {
    const { page, state } = t;
    await page.locator('#calBody .cal-tray-btn').click();   // folded until somebody opens it
    // Together: the post open in its window, and its small card behind it.
    state.writeDelay = 1500;
    await page.locator(tile('s_same') + ' .cal-tile-name').click();
    await pick(page, inWindow('s_same') + bar('video'), 'Kasper Approval');
    await sleep(150);
    expect(await says(page, 's_same') === 'Kasper, Approved, Approved', 'changed in the open post: its small card shows it before the save is back, and one bar becomes three');
    await quiet(page);
    await page.evaluate(id => document.querySelector(id).click(), tile('s_same') + bar('video'));   // the small card is under the window: another way to reach it, the same door
    await page.locator('.cal-fld-status-menu .cal-fld-status-item', { hasText: /^Approved$/ }).click();
    await sleep(150);
    expect(await says(page, 's_same') === 'Approved' && /Approved/i.test(await page.locator(inWindow('s_same') + bar('video')).textContent()), 'changed on the small card: the open post shows it at the same time, and three bars become one');
    await quiet(page);
    state.writeDelay = 0;
    await page.keyboard.press('Escape');
    expect(!await page.locator('#calPreviewOverlay.open').count() && await page.evaluate(sel => document.querySelector(sel).contains(document.activeElement), tile('s_same')), 'Escape closes the post and goes back to its small card');
    await page.keyboard.press('Enter');
    expect(await page.locator(inWindow('s_same')).count() === 1, 'Enter opens it again');
    await page.keyboard.press('Escape');

    // A save that fails.
    state.writeRefuse = 9; state.writeFail = 9;
    await pick(page, tile('s_diff') + bar('caption'), 'Approved');
    const line = page.locator(tile('s_diff') + ' .cal-tile-foot');
    await page.waitForFunction(sel => /failed/i.test(document.querySelector(sel).textContent), tile('s_diff') + ' .cal-tile-foot').catch(() => {});
    if (await F.confirmText(page)) await page.keyboard.press('Escape');
    const box = await page.evaluate(sel => { const c = document.querySelector(sel), r = c.getBoundingClientRect(); return [...c.querySelectorAll('.cal-tile-foot *')].every(n => { const q = n.getBoundingClientRect(); return q.right <= r.right + 1 && q.bottom <= r.bottom + 1; }); }, tile('s_diff'));
    expect(/Save failed.*Retry/i.test(await line.textContent()) && box, 'a save that fails says so on the small card, inside it (' + (await line.textContent()).trim() + ')');
    state.writeRefuse = 0; state.writeFail = 0;
    const before = state.upserts.length;
    await line.getByText(/Retry/).click();
    await sleep(700);
    await quiet(page);
    expect(state.upserts.length > before && !/failed/i.test(await line.textContent()) && !await page.locator('#calPreviewOverlay.open').count(), 'Retry there sends it again, and the post did not open');

    // Set all when the thumbnail is refused and the rest is saved: the thumbnail goes back at once, and is not shown as saved.
    await page.route('**/functions/v1/production-write', r => /"id":"gra_s_undated"/.test(r.request().postData() || '')
      ? r.fulfill({ status: 409, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":false,"error":"artifact_not_resolvable"}' }) : r.fallback());
    await pick(page, tile('s_undated') + ' .cal-tile-all', 'For SMM Approval');
    await page.waitForFunction(() => /deliverable link/.test(document.getElementById('confirmTitle')?.textContent || ''));
    expect(await says(page, 's_undated') === 'SMM, Approved, SMM', 'Set all with one part refused: that part shows its old status again, next to the message (' + await says(page, 's_undated') + ')');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(3000);
    await quiet(page);
    expect(await says(page, 's_undated') === 'SMM, Approved, SMM', 'and it stays that way once the rest is saved');
    await page.unroute('**/functions/v1/production-write');

    // Moving, on a window tall enough to have every day on screen.
    await page.setViewportSize({ width: 1440, height: 2000 });
    await sleep(300);
    const other = `#calBody [data-iso="${NEXT_DAY}"]`;
    await carry(page, tile('s_diff') + bar('graphic'), other);
    expect(await dayOf(page, 's_diff') === TODAY, 'a press on a status bar never moves the card');
    // The place of the press decides, not where the drag is by then. WebKit can leave out pointerdown, so only mousedown.
    const starts = await page.evaluate(() => {
      const card = document.querySelector('[data-cal-move="s_diff"]'), name = card.querySelector('.cal-tile-name'), bar = card.querySelector('.cal-tile-bars button');
      const went = (pressed, then) => {
        const r = then.getBoundingClientRect(), at = { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
        pressed.dispatchEvent(new MouseEvent('mousedown', at));
        const go = card.dispatchEvent(new DragEvent('dragstart', Object.assign(at, { dataTransfer: new DataTransfer() })));
        card.dispatchEvent(new DragEvent('dragend', { bubbles: true }));
        return go;
      };
      return { name: went(name, bar), bar: went(bar, name) };
    });
    expect(starts.name && !starts.bar, 'held by its name and pulled down over the bars it moves; held by a bar it does not (' + JSON.stringify(starts) + ')');
    await carry(page, tile('s_diff') + ' .cal-tile-name', other);
    expect(await dayOf(page, 's_diff') === NEXT_DAY, 'carried by its name, the card moves to the day it is dropped on');
    await carry(page, tile('s_undated') + ' .cal-tile-pic', other);
    expect(await dayOf(page, 's_undated') === NEXT_DAY, 'carried by its picture out of Unscheduled, too');

    // Play and notes.
    const sign = page.locator(tile('s_diff') + ' .cal-tile-notes');
    expect((await sign.textContent()).trim() === '1' && await sign.evaluate(n => n.classList.contains('is-on')), 'the notes sign counts the change that is open');
    await sign.click();
    await page.locator('#calCommentsOverlay.open').waitFor();
    expect(!await page.locator('#calPreviewOverlay.open').count(), 'it opens the notes, not the post');
    await page.keyboard.press('Escape');
    await page.evaluate(() => { const p = calState.posts.find(x => x.id === 's_diff'); _calCommentsForView(p, 'video').forEach(n => { n.done = true; }); _calRefreshCommentsBtn('s_diff'); });
    expect((await sign.textContent()).trim() === '' && !await sign.evaluate(n => n.classList.contains('is-on')), 'and goes quiet once the change is done');
    await page.locator(tile('s_same') + ' .cal-tile-pic').hover();
    await page.locator(tile('s_same') + ' .cal-thumb-play').click();
    await page.waitForFunction(() => { const v = document.querySelector('#calPreview .cal-card[data-pid="s_same"]') && document.querySelector('#calPreview video'); return v && !v.paused && v.currentTime > 0.2; });
    expect(!await page.locator('#calCommentsOverlay.open').count(), 'play opens the post with its video playing, not the notes');
    await page.keyboard.press('Escape');
    expect(!await page.locator('#calPreviewOverlay.open').count(), 'and Escape closes the post');
    expect(!t.errors.length, 'no page errors (' + t.errors.slice(0, 2).join(' | ') + ')');
    await t.ctx.close();
  };

  const onPhone = async () => {
    const t = await visit(browser, origin, { ...staff, ...phone }, 'month'), page = t.page;
    await page.locator(tile('s_diff')).scrollIntoViewIfNeeded();
    const seen = await page.evaluate(sel => { const c = document.querySelector(sel), words = [...c.querySelectorAll('.cal-fld-substatus-label')].filter(n => n.getBoundingClientRect().width > 2).map(n => n.textContent.trim());
      return { words, high: Math.round(c.getBoundingClientRect().height), name: Math.round(c.querySelector('.cal-tile-name').getBoundingClientRect().height), wide: document.documentElement.scrollWidth > innerWidth }; }, tile('s_diff'));
    expect(seen.words.join(', ') === 'Kasper, In progress' && seen.high <= 70 && seen.name >= 44 && !seen.wide, 'phone: a low row with the words of the parts that wait on someone, and a name a finger can hit (' + JSON.stringify(seen) + ')');
    await page.locator(tile('s_same') + ' .cal-thumb-play').tap();
    await page.waitForFunction(() => { const v = document.querySelector('#calPreview .cal-card[data-pid="s_same"]') && document.querySelector('#calPreview video'); return v && !v.paused && v.currentTime > 0.2; });
    expect(!await page.locator('#calCommentsOverlay.open').count(), 'phone: a tap on play opens the post with its video playing');
    await page.evaluate(() => closeCalPreview());
    await page.locator(tile('s_diff')).scrollIntoViewIfNeeded();
    const at = await page.locator(tile('s_diff') + bar('video')).boundingBox();
    await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
    await page.locator(inWindow('s_diff')).waitFor();
    expect(!await page.locator('.cal-fld-status-menu').count(), 'phone: a finger on a bar opens the post, where the status can be changed');
    expect(!t.errors.length, 'phone: no page errors (' + t.errors.slice(0, 2).join(' | ') + ')');
    await t.ctx.close();
  };

  const forClient = async () => {
    const t = await visit(browser, origin, { stage: 'client', collab: true }, 'month'), page = t.page;
    const got = await page.evaluate(() => [...document.querySelectorAll('#calBody .cal-month-cell .cal-tile[data-preview-post]')].map(c => [c.querySelectorAll('.cal-tile-bars .cal-status').length, c.querySelectorAll('.cal-tile-bars button').length].join()));
    expect(got.length === 3 && got.every(x => x === '1,0'), 'client: one label on a card and no status to change (' + got.join(' ') + ')');
    expect(!t.errors.length, 'client: no page errors (' + t.errors.slice(0, 2).join(' | ') + ')');
    await t.ctx.close();
  };

  try {
    const [month, week] = await Promise.all([looksAndSaves('month'), looksAndSaves('week')]);
    await week.ctx.close();
    await Promise.all([rest(month), onPhone(), forClient()]);
  } finally {
    await browser.close();
    server.close();
  }
  if (failures.length) { console.error('\n' + failures.length + ' of ' + checks + ' failed'); process.exit(1); }
  console.log('\nmonth-small-card-browser: ' + checks + ' checks passed');
})().catch(error => { console.error(error); process.exit(1); });
