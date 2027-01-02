'use strict';
/*
 * THE SIMPLER PAGES, SECOND ROUND (the owner, 1 January 2027; switch review_plain_chat, src/index/188 svPlainOn). Offline, the shared fixture:
 *   - a client reads Image, never Visual; Approve is the last button on the right; a pencil on the caption opens its editor;
 *   - Month: a bar without frames, cards without frames, the picture at the side, no card outside its day;
 *   - the client's Sheet: the picture plays the video in the Viewer, Notes opens it too; a message there asks what should change,
 *     an answer is a change on that part, and a message on a part already approved is never turned into a change by silence;
 *   - account managers: Notes is a chat with one box; "Who should read this?" comes after the arrow and nothing is sent before the
 *     answer, by Enter either; each answer goes to the right place;
 *   - with the switch off, none of it.
 * ONLY=words runs the parts whose name holds them.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { open, openClient, waitNew, inS, CLIENT, SLUG, STAFF, sleep } = require('./fixtures/review-stage-fixture.js');

const failures = []; let checks = 0;
function expect(v, m) { checks++; if (!v) { failures.push(m); console.error('FAIL  ' + m); } else console.log('  ok  ' + m); }
async function until(fn, ms) { for (const end = Date.now() + (ms || 9000); Date.now() < end; await sleep(80)) { try { if (await fn()) return true; } catch (e) {} } return false; }
const card = (t, id) => t.state.cards.find(c => c.id === (id || 'rs1'));
const notes = (t, part, id) => { const c = card(t, id); let l = []; try { l = JSON.parse(c[part + '_tweaks'] || '[]'); } catch (e) {} return l.concat((part === 'video' ? c.comments : c[part + '_comments']) || []); };
const said = (t, part, words, id) => notes(t, part, id).filter(n => n.body === words);
const NAME = CLIENT.split(' ')[0], BOX = '#calCommentComposer', SEND = '#calCommentsModal .cal-cm-send';

async function client(b, o, opt) {
  const t = await openClient(b, o, Object.assign({ flags: 'on', polish: true, plain: { clients: [SLUG], staff: [STAFF.id] }, tab: 'review', mergeComments: true }, opt));
  await waitNew(t); await sleep(600);
  return t;
}
const view = async (t, v) => { await t.page.evaluate(x => { if (x === 'month') calState.monthCursor = String(calState.posts.find(p => p.id === 'rs1').scheduled_date || '').slice(0, 7) + '-01'; onCalViewChange(x); }, v); await sleep(900); };
async function staff(b, o, opt) {
  const t = await open(b, o, Object.assign({ stage: 'smm', staff: STAFF, flags: 'on', linkedParts: true, mergeComments: true, plain: { clients: [SLUG], staff: [STAFF.id] } }, opt));
  t.page.setDefaultTimeout(8000);
  await t.page.goto(o + '/index.html?v=calendar', { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
  await t.page.evaluate(n => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} _calSavePins([n]); calState.client = n; navTo('calendar'); }, CLIENT);
  await t.page.waitForFunction(() => !calState.loading && (calState.posts || []).length > 0, null, { timeout: 30000 });
  await t.page.evaluate(() => onCalViewChange('organizer'));
  await t.page.evaluate(() => openCalComments('rs1'));
  await t.page.waitForSelector('#calCommentsOverlay.open ' + BOX); await sleep(500);
  return t;
}
// Every button of the Month and Week bar, pressed for real (a handler missing from window only shows on a press).
async function bar(t, says) {
  const at = () => t.page.evaluate(() => calState.view + ' ' + (calState.view === 'month' ? calState.monthCursor : calState.weekCursor)), press = async q => { await t.page.locator('#calBody ' + q).first().click(); await sleep(350); return at(); };
  for (const v of ['month', 'week']) {
    await t.page.evaluate(x => onCalViewChange(x), v); await sleep(600);
    const a = await at(), b = await press('[aria-label="Next ' + v + '"]'), c = await press('[aria-label="Previous ' + v + '"]'), d = await press('[aria-label="Previous ' + v + '"]'), e = await press('.cal-today-btn');
    expect(b !== a && c === a && d !== a && d !== b && /^\w+ \d{4}-/.test(e) && e !== d, says + ', ' + v + ': next, previous and Today move it (' + [a, b, c, d, e].join(', ') + ')');
  }
}
const viewer = t => inS(t.page, '#rsApp.viewer').count();

const runs = {
  async 'client: words, buttons, pencil'(b, o) {
    const t = await client(b, o, { thread: true });
    const text = () => inS(t.page, '#rsApp').innerText();
    expect(/\bImage\b/.test(await text()) && !/\bVisual\b/i.test(await text()), 'the steps say Image, never Visual');
    const order = await t.page.evaluate(() => [...document.getElementById('svReviewStage').shadowRoot.querySelectorAll('[data-ok="video"], [data-chg="video"]')].filter(x => x.getClientRects().length).map(x => ({ ok: x.hasAttribute('data-ok'), x: x.getBoundingClientRect().right })).sort((a, c) => a.x - c.x));
    expect(order.length > 1 && order[order.length - 1].ok, 'Approve is the last one on the right: ' + JSON.stringify(order));
    await inS(t.page, '#stepper [data-step="caption"]').click(); await sleep(500);
    await inS(t.page, '.tpen').first().click();
    expect(await until(() => inS(t.page, 'textarea:visible').evaluateAll(l => l.some(x => x.id !== 'ta' && x.value.length > 20))), 'the pencil opens the caption to edit');
    return t;
  },
  // On the real site the switches came back before the page knew its client, and the old pages stayed (2 Jan 2027).
  async 'client: the switches answer first'(b, o) {
    const t = await client(b, o, { tokenDelay: 2500, plain: { clients: [SLUG] } });
    const on = () => t.page.evaluate(() => document.documentElement.classList.contains('sv-plain') && localStorage.getItem('sv-plain') === '1');
    expect(await until(on, 5000) && /\bImage\b/.test(await inS(t.page, '#rsApp').innerText()), 'the new pages, also when the client is known last');
    await view(t, 'month');
    expect(await t.page.evaluate(() => { const q = [...document.querySelectorAll('#calBody .cal-month-header button')].map(x => x.textContent); return q.indexOf('Today') > 0; }), 'Month too');
    return t;
  },
  // Three finds on the live pages (2 Jan 2027): a tablet upright had Approve first, a long name was cut, a name's tip stayed.
  async 'client: a tablet, a long name, Escape'(b, o) {
    const name = 'The one morning habit that quietly changed things';
    const t = await client(b, o, { width: 820, height: 1180 });
    t.state.cards.forEach(c => { c.name = name; }); await t.page.reload(); await until(() => t.page.evaluate(() => !!document.getElementById('svReviewStage')?.shadowRoot?.querySelector('.dec .b-ok')));
    const x = k => t.page.evaluate(k => document.getElementById('svReviewStage').shadowRoot.querySelector('.dec ' + k).getBoundingClientRect().left, k);
    expect(await x('.b-ask') < await x('.b-ok'), 'Approve is last on a tablet held upright');
    await t.page.setViewportSize({ width: 1280, height: 720 }); await t.page.reload(); await until(() => t.page.evaluate(() => !!document.getElementById('svReviewStage')?.shadowRoot?.querySelector('.dec .b-ok')));
    expect(await until(() => t.page.evaluate(() => { const r = document.getElementById('svReviewStage').shadowRoot, h = r.querySelector('#side h2'), d = r.querySelector('.card>.sdate');
      return h.scrollWidth <= h.clientWidth && h.scrollHeight <= h.clientHeight + 1 && (d.hidden || d.getBoundingClientRect().top + d.getBoundingClientRect().height / 2 >= h.getBoundingClientRect().bottom + 6); }), 4000), 'a long name is whole, above its day');
    await view(t, 'month');
    await t.page.locator('#calBody [data-preview-post]:visible .cal-tile-name').first().click(); await t.page.waitForTimeout(1200);
    await t.page.mouse.move(5, 5); await t.page.keyboard.press('Escape'); await t.page.waitForTimeout(700);
    expect(await t.page.evaluate(() => document.activeElement?.classList.contains('cal-tile-name') && ![...document.querySelectorAll('[role=tooltip]')].some(e => e.getClientRects().length && getComputedStyle(e).opacity !== '0')), 'after Escape the name has the focus and no tip stays');
    return t;
  },
  async 'client: Month'(b, o) {
    const t = await client(b, o);
    await view(t, 'month');
    const s = await t.page.evaluate(() => { const bar = document.querySelector('.cal-period'), line = e => parseFloat(getComputedStyle(e).borderTopWidth) && !/, 0\)$|transparent/.test(getComputedStyle(e).borderTopColor);
      const tiles = [...document.querySelectorAll('#calBody [data-preview-post]')].filter(e => e.getClientRects().length);
      return { bar: !!bar, framed: bar ? [bar, ...bar.querySelectorAll('button')].filter(line).length : -1, tiles: tiles.length, side: tiles.every(e => { const p = e.querySelector('.cal-tile-pic').getBoundingClientRect(), r = e.getBoundingClientRect(); return p.width < r.width * .7; }),
        wide: tiles.every(e => { const r = e.getBoundingClientRect(); return [...e.querySelectorAll('.cal-tile-pic, .cal-tile-side *')].every(x => x.getBoundingClientRect().right <= r.right + 1); }), tall: Math.max(...tiles.map(e => e.getBoundingClientRect().height)) }; });
    expect(s.bar && s.framed === 0, 'the month bar has no frames: ' + JSON.stringify(s));
    expect(s.tiles > 0 && s.side && s.wide && s.tall <= 125, 'cards: picture at the side, nothing outside, no taller than before');
    const v = t.page.viewportSize();   // a tablet on its side cut the label to "Needs you..." (2 Jan 2027)
    for (const width of [1180, 1240]) {
      await t.page.setViewportSize({ width, height: v.height }); await t.page.waitForTimeout(200);
      expect(await t.page.evaluate(() => [...document.querySelectorAll('#calBody .cal-month-pill .cal-status')].every(e => e.scrollWidth <= e.clientWidth)), 'the labels are whole at ' + width);
    }
    await t.page.setViewportSize(v);
    await t.page.evaluate(() => calMonthToday()); await bar(t, 'client');
    return t;
  },
  async 'client: Sheet, play, what should change'(b, o) {
    const t = await client(b, o, { collab: true, nativeReceipts: true, project: true });
    await view(t, 'organizer');
    expect(await t.page.evaluate(() => /\bImage\b/i.test(document.getElementById('calBody').innerText) && !/\bVisual\b/i.test(document.getElementById('calBody').innerText)), 'the Sheet says Image too');
    const c = t.page.locator('.cal-card-thumb').first(); await c.hover();
    expect(!await t.page.locator('.cal-card-thumb .cal-thumb-zoom:visible').count(), 'no zoom sign on the picture');
    await c.locator('.cal-thumb-play').click();
    expect(await until(() => viewer(t)), 'the picture opens the Viewer');
    expect(await inS(t.page, '#stepper:visible').count() === 0 && await inS(t.page, '[data-ok]:visible').count() === 0, 'without steps or Approve');
    await inS(t.page, '#ta').fill('A nicer picture please'); await inS(t.page, '#cmtBtn').click();
    await inS(t.page, '.pm-q').waitFor();
    expect(/Should we change something\?[\s\S]*The video[\s\S]*The image[\s\S]*just a comment/.test(await inS(t.page, '.pm-q').innerText()), 'the message asks what should change');
    await inS(t.page, '[data-want-yes][data-to="graphic"]').click();
    expect(await until(() => card(t).graphic_status === 'Tweaks Needed' && said(t, 'graphic', 'A nicer picture please').some(n => n.is_tweak)) && card(t).video_status === 'Client Approval', 'The image: a change on the image alone');
    return t;
  },
  async 'client: Viewer, silence after approval'(b, o) {
    const t = await client(b, o, { clock: true });
    card(t).video_status = 'Approved'; await t.page.evaluate(() => { calState.posts.find(p => p.id === 'rs1').video_status = 'Approved'; });
    await view(t, 'organizer'); await t.page.evaluate(() => openCalComments('rs1'));
    expect(await until(() => viewer(t)), 'Notes opens the Viewer');
    await inS(t.page, '#ta').fill('So good'); await inS(t.page, '#cmtBtn').click(); await sleep(400);
    await t.page.clock.fastForward(62000);
    expect(await until(() => said(t, 'video', 'So good').length + said(t, 'graphic', 'So good').length + said(t, 'caption', 'So good').length > 0), 'the words are saved');
    expect(!['video', 'graphic', 'caption'].some(k => said(t, k, 'So good').some(n => n.is_tweak)) && card(t).video_status === 'Approved', 'as a comment, and the approval stands');
    return t;
  },
  async 'staff: who should read this'(b, o) {
    const t = await staff(b, o), p = t.page;
    const s = await p.evaluate(() => ({ rows: document.querySelectorAll('#calCommentsModal .cal-cm-audience').length, ask: !!document.querySelector('.cal-cm-plain-ask'), hint: document.getElementById('calCommentComposer').placeholder, about: document.querySelectorAll('.cal-cm-about [data-sv-select-option]').length }));
    expect(!s.rows && !s.ask && s.hint === 'Message' && s.about > 1, 'one box, no rows of choices: ' + JSON.stringify(s));
    await p.fill(BOX, 'Words one'); await p.press(BOX, 'Enter'); await sleep(700);
    expect(await p.locator('.cal-cm-plain-ask button').allInnerTexts().then(l => l.join('|')) === NAME + '|Team, to change it|Team, just a note', 'the arrow asks who reads it');
    await p.press(BOX, 'Enter'); await sleep(900);
    expect(await p.inputValue(BOX) === 'Words one' && !said(t, 'video', 'Words one').length, 'nothing is sent before the answer, and the words stay');
    await p.click('[data-plain-send="client"]');
    expect(await until(() => said(t, 'video', 'Words one').some(n => n.audience === 'client' && !n.is_tweak)), 'the client: a message the client can read');
    expect(card(t).video_status !== 'Tweaks Needed', 'and the status stays');
    expect(await until(() => p.locator('#calCommentsModal .cal-cm-row.is-mine', { hasText: 'Words one' }).count()), 'their own message is the bubble on the right');
    await p.fill(BOX, 'Changed my mind'); await p.click(SEND); await p.waitForSelector('.cal-cm-plain-ask');
    await p.fill(BOX, ''); await p.evaluate(() => _calRenderCommentsModal({ keepFocus: true })); await p.fill(BOX, 'Words two'); await p.press(BOX, 'Enter');
    expect(await until(() => p.locator('.cal-cm-plain-ask').count(), 2000), 'the box emptied and drawn again: the next Enter asks again');
    await p.fill(BOX, 'Words two'); await p.click('[data-plain-send="note"]');
    expect(await until(() => said(t, 'video', 'Words two').some(n => n.audience !== 'client' && !n.is_tweak)) && card(t).video_status !== 'Tweaks Needed', 'just a note: team only, the status stays');
    await p.click('#calCmAboutBtn'); await p.locator('.cal-cm-about [data-sv-select-option]', { hasText: 'thumbnail' }).click(); await p.fill(BOX, 'Words three'); await p.click(SEND);
    expect(/thumbnail/.test(await p.locator('#calCmAboutBtn').innerText()), 'the part picked stays picked');
    await p.click('[data-plain-send="change"]');
    expect(await until(() => card(t).graphic_status === 'Tweaks Needed' && said(t, 'graphic', 'Words three').some(n => n.is_tweak && n.audience !== 'client')), 'to change it: a team change on that part');
    return t;
  },
  async 'staff: reply, and another card'(b, o) {
    const t = await staff(b, o, { thread: true }), p = t.page;
    await p.fill(BOX, 'Left open'); await p.click(SEND); await p.waitForSelector('.cal-cm-plain-ask');
    await p.evaluate(() => openCalComments('rs3')); await sleep(900);
    expect(!await p.locator('.cal-cm-plain-ask').count() && !said(t, 'video', 'Left open').length && !said(t, 'video', 'Left open', 'rs3').length, 'another card: no question there, nothing sent');
    await p.evaluate(() => openCalComments('rs1')); await sleep(900);
    expect(await p.inputValue(BOX) === 'Left open', 'and the words wait on their own card');
    const reply = p.locator('#calCommentsModal .cal-cm-action', { hasText: 'Reply' }).first();
    if (await reply.count()) { await reply.evaluate(e => e.click()); await sleep(300); await p.fill(BOX, 'A reply'); await p.press(BOX, 'Enter');
      expect(await until(() => ['video', 'graphic', 'caption'].some(k => said(t, k, 'A reply').length)), 'a reply goes at once, to whoever reads the thread'); }
    return t;
  },
  async 'switch off: as before'(b, o) {
    const t = await staff(b, o, { plain: false });
    expect(!await t.page.locator('.cal-cm-about, .cal-cm-plain-ask').count() && await t.page.locator('#calCommentsModal .cal-cm-audience').count() > 0, 'the team\'s box as it was');
    await t.ctx.close();
    const c = await client(b, o, { plain: false });
    expect(/\bVisual\b/.test(await inS(c.page, '#rsApp').innerText()), 'the client\'s page as it was');
    await bar(c, 'switch off');
    return c;
  },
};
(async () => {
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port, browser = await chromium.launch();
  const names = Object.keys(runs).filter(n => n.includes(process.env.ONLY || ''));
  const next = async () => { for (let n; (n = names.shift());) {
    try { const t = await runs[n](browser, origin); expect(!t.errors.length, n + ': no page errors ' + t.errors.join(' | ')); await t.ctx.close(); }
    catch (e) { failures.push(n + ': ' + e.message); console.error('FAIL  ' + n + ': ' + String(e.message).split('\n').slice(0, 4).join(' ')); }
  } };
  await Promise.all([next(), next(), next()]);
  await browser.close(); server.close();
  console.log(failures.length ? failures.length + ' of ' + checks + ' checks failed' : 'simpler-pages-two: ' + checks + ' checks passed');
  process.exit(failures.length ? 1 : 0);
})();
