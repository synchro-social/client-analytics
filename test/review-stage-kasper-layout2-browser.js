'use strict';
/*
 * KASPER'S REVIEW SESSION, SECOND LAYOUT (owner request relayed 2026-10-20, session Easel).
 * Real browser, fully offline, the shared mocked backend of review-stage-browser.js (fictional client, cards, people).
 *
 * Once behind the runtime flag review_stage_kasper_layout2; permanent for staff since 2026-12-15 (the row is no longer read):
 *   - a window under 1360 wide: the strip page (the strip across the
 *     top with the list button, one part at a time under a step bar, Finish reviewing on a row of its own);
 *   - flag on: one always-visible list on the left (thumbnail, title, client, the status bubbles, the count at the
 *     top, its own scroll, the current card marked, Up / Down / Home / End move through it);
 *   - every preview remains visible. A single row acts on the selected part in both orientations.
 *   - Scrap clip and Close card at the top right. Finish appears when all answers have saved.
 *   - keyboard and pointer access to the part picker, the secondary choices and Close card.
 *   - Undo for the selected part, the editors' bell and no scroll jump on With the editors.
 *   - the saves are the old page's: approve, ask for a change, change my mind, finish, close.
 * EASEL_SHOTS=<dir> also writes screenshots (fixture data only).
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, STAFF, OTHER, open, inS, pickReviewPart, waitNew, readAgain, answerConfirm, sleep } = require('./fixtures/review-stage-fixture.js');

const SHOTS = process.env.EASEL_SHOTS || '';
const failures = [];
let checks = 0;
function expect(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
async function shot(t, name) { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await sleep(500); await t.page.screenshot({ path: path.join(SHOTS, name + '.png') }); }

async function openKasper(browser, origin, o, wait) {
  const t = await open(browser, origin, Object.assign({ stage: 'kasper', flags: 'on', staff: STAFF, expectNew: true, linkedParts: true, mergeComments: true, nativeReceipts: true }, o));
  await t.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
  await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([name]); } catch (e) {} navTo('kasper'); }, CLIENT);
  if (wait === 'old') await waitNew(t);
  else await t.page.waitForFunction(() => { const h = document.getElementById('svReviewStage'); const r = h && h.shadowRoot; return !!(r && r.querySelectorAll('#l2g .pn').length); }, null, { timeout: 30000 });
  await sleep(1800);
  return t;
}
// What the page looks like, from inside its shadow root.
function look(page) {
  return page.evaluate(() => {
    const r = document.getElementById('svReviewStage').shadowRoot;
    const vis = el => !!el && !el.closest('[hidden]') && el.getClientRects().length > 0 && el.getBoundingClientRect().width > 0 && getComputedStyle(el).visibility !== 'hidden';
    const box = el => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
    const q = s => r.querySelector(s);
    const panes = {};
    r.querySelectorAll('#l2g .pn').forEach(p => {
      const k = p.dataset.part, m = p.querySelector('.pn-m'), d = q('.rv-col[data-pd="' + k + '"], #l2bar [data-pd="' + k + '"]');
      const media = m.querySelector('.rs-fv:not([hidden]) .fv-player, .player.rs-novid, .bigthumb, .tcard');
      const ok = q('[data-ok="' + k + '"]'), ask = q('[data-chg="' + k + '"]'), frame = d && d.querySelector('[data-rpop="frame"]');
      panes[k] = { m: box(m), d: box(d), media: box(media), mediaVisible: vis(media), approve: vis(ok), okBox: box(ok), 
        askBox: box(ask), frameBox: box(frame), askName: ask?.innerText, approveVisible: vis(ok), askVisible: vis(ask),
        text: d ? d.innerText : '' };
    });
    const rows = Array.from(r.querySelectorAll('#qlList [data-id]')).map(b => ({
      id: b.dataset.id, cur: b.getAttribute('aria-current') === 'true', title: (b.querySelector('.cn') || {}).textContent || '',
      client: (b.querySelector('.cm > span:not(.ub)') || {}).textContent || '', img: !!b.querySelector('img[src]'), dots: b.querySelectorAll('.cd i').length,
      dotsOk: b.querySelectorAll('.cd i.ok').length, dotsChg: b.querySelectorAll('.cd i.chg').length, box: box(b), tab: b.getAttribute('tabindex'),
    }));
    const list = q('#qlList');
    const g = q('#l2g');
    const act = q('#l2a');
    return {
      l2: !!q('.rs.l2'), strip: !!q('#strip'), qBtn: !!q('#qBtn'), qPanel: !!q('#qPanel'), stepper: !!q('#stepper'), drow: !!q('#drow'), drow2: !!q('.drow2'),
      ql: vis(q('#ql')), qlBox: box(q('#ql')), count: (q('#qlHead') || {}).textContent || '', rows, list: list ? { sh: list.scrollHeight, ch: list.clientHeight, top: list.scrollTop, oy: getComputedStyle(list).overflowY } : null,
      heading: (q('#side h2') || {}).textContent || '', panes, orient: g ? (g.classList.contains('l2-land') ? 'land' : g.classList.contains('l2-port') ? 'port' : '') : '',
      dots: !!q('[data-rpop="card"], .rv-count'), scrap: box(q('#scrapBtn')), close: box(q('#closeBtn')), finish: box(q('#finishBtn')),
      finishText: q('#finishBtn')?.innerText || '', finishDisabled: !vis(q('#finishBtn')) || q('#finishBtn').disabled,
      act: box(act), card: box(q('.card')), sdate: box(q('#sdate')), h2: box(q('#side h2')), l2h: box(q('.l2h')), closeTip: (q('#closeBtnTip') || {}).textContent || '', closeDesc: (q('#closeBtn') || { getAttribute() { return ''; } }).getAttribute('aria-describedby'), stage: box(q('#stage')), chat: box(q('#chat')),
      focus: r.activeElement && r.activeElement.dataset ? r.activeElement.dataset.id || '' : '',
      css: Array.from(r.querySelectorAll('style')).map(s => s.textContent).join('').includes('.ql-h{'),
      pageScroll: { w: document.scrollingElement.scrollWidth, cw: document.scrollingElement.clientWidth },
      oneVisiblePart: !!q('#view') && !q('#stepper'),
    };
  });
}
async function titles(page) { return (await look(page)).heading; }

// Parts that still wait for an answer: those with an Approve to press.
const waits = L => Object.values(L.panes).filter(p => p && p.approve).length;
(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    // ---------- since 2026-12-15 the layout is permanent for staff: the switch row is no longer read ----------
    // Each row that used to bring the old page back at 1440 wide must now give the second layout.
    for (const [label, o] of [
      ['flag off', { layout2: false }],
      ['flag names someone else', { layout2: { staff: [OTHER.id] } }],
      ['flag in the wrong shape', { layout2: { staff: 'qa_marquee' } }],
    ]) {
      console.log('--- ' + label + ', 1440 wide ---');
      const t = await openKasper(browser, origin, Object.assign({ width: 1440, height: 900 }, o));
      const L = await look(t.page);
      expect(L.l2 && L.ql && L.css, label + ': the second layout is on the page (the list on the left, its styles) whatever the switch row says');
      expect(t.errors.length === 0, label + ': no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }

    // ---------- the window too narrow: the strip page ----------
    const olds = [
      ['flag on, window 1100 wide', { layout2: true }, 1100],
      ['flag on, phone 390 wide', { layout2: true }, 390],
    ];
    for (const [label, o, w] of olds) {
      console.log('--- ' + label + ' ---');
      const t = await openKasper(browser, origin, Object.assign({ width: w, height: w < 600 ? 844 : 900 }, o), 'old');
      const L = await look(t.page);
      expect(!L.l2 && !L.ql && !L.css, label + ': none of the second layout is on the page (no list, no extra styles)');
      expect(L.strip && L.qBtn && L.stepper && L.drow, label + ': the strip with its list button, the step bar and the decision row are there');
      expect(L.oneVisiblePart === false, label + ': one part at a time under the step bar');
      expect(L.drow2, label + ': Finish reviewing has its row, as today');
      expect(t.errors.length === 0, label + ': no page errors (' + t.errors.join(' | ') + ')');
      if (w === 1100) await shot(t, 'old-layout-1100');
      await t.ctx.close();
    }

    // ---------- the flag on, a vertical video, 1440 x 900 ----------
    console.log('--- flag on, vertical, 1440 x 900 ---');
    let t = await openKasper(browser, origin, { layout2: true, width: 1440, height: 900 });
    let L = await look(t.page);
    expect(L.l2 && L.ql, 'the second layout is on: the list shows');
    expect(!L.strip && !L.qBtn && !L.qPanel, 'no strip across the top and no "Waiting for your review" dropdown');
    expect(!L.stepper && !L.drow2, 'no step bar and no separate Finish row');
    // the list
    expect(/^7/.test(L.count.trim()) && /to review/.test(L.count), 'the count of cards left to review heads the list (' + L.count.trim() + ')');
    expect(L.rows.length === 7, 'every waiting card is a row (' + L.rows.length + ')');
    expect(L.rows.every(r => r.img && r.title && r.client === CLIENT && r.dots >= 2 && r.dots <= 3) && L.rows[0].dots === 3, 'each row has its thumbnail, title, client and the status bubbles (one per part)');
    expect(L.rows.filter(r => r.cur).length === 1 && L.rows.find(r => r.cur).title === L.heading.replace(CLIENT + ' · ', ''), 'exactly the card on stage is marked current (' + L.heading + ')');
    expect(L.rows.every(r => r.box.x >= L.qlBox.x && r.box.r <= L.qlBox.r + 1), 'the rows sit inside the list, which is at the left of the stage');
    expect(L.qlBox.r < L.card.x && L.chat.x > L.card.r - 1, 'the list is left of the card, the conversation right of it');
    expect(L.pageScroll.w <= L.pageScroll.cw, 'no sideways scroll');
    // all parts together
    const keys = Object.keys(L.panes);
    expect(keys.join(',') === 'video,graphic,caption', 'every part of the card is on stage (' + keys.join(',') + ')');
    expect(keys.every(k => L.panes[k].mediaVisible && L.panes[k].approveVisible && L.panes[k].askVisible) &&
      await inS(t.page, '#l2bar [data-ok]').count() === 3 && await inS(t.page, '#l2bar [data-chg]').count() === 3, 'all parts visible, each with its own Change and Approve');
    expect(!!L.panes.video.frameBox && !L.panes.graphic.frameBox && !L.panes.caption.frameBox, 'Frame tweaks sits with the video');
    expect(!/Video|Thumbnail|Caption/.test(keys.map(k => L.panes[k].text).join(' ')), 'no button repeats the name of the part above it');
    expect(L.orient === 'port' && L.panes.video.m.x < L.panes.graphic.m.x && L.panes.graphic.m.x < L.panes.caption.m.x, 'a vertical video: the parts side by side (' + L.orient + ')');
    expect(Math.abs(L.panes.video.m.y - L.panes.graphic.m.y) < 2 && keys.every(k => L.panes[k].m.b <= L.panes[k].d.y && Math.abs(L.panes[k].m.x - L.panes[k].d.x) < 2 && Math.abs(L.panes[k].m.w - L.panes[k].d.w) < 2), 'every part\'s buttons are right under it, as wide as it is');
    const aligned = l => ['graphic', 'caption'].every(k =>
      ['w', 'h', 'y'].every(dim => Math.abs(l.panes[k].media[dim] - l.panes.video.media[dim]) <= 1));
    expect(aligned(L), 'all three portrait frames have equal width, height and top edge');
    expect(L.panes.video.media.h > 430, 'the video is bigger than the old 385 px (' + Math.round(L.panes.video.media.h) + ' px tall)');
    expect(!L.dots && L.scrap && L.close && L.scrap.r < L.close.x && !L.finish, 'Scrap clip and Close card are at the top right, with no count and no menu, while Finish waits');
    expect(Math.abs(L.scrap.y - L.close.y) < 2 && L.close.y < L.panes.video.m.y, 'aligned above the parts');
    expect(L.card.r - L.close.r < 40 && L.close.r <= L.card.r, 'aligned to the right edge of the card');
    expect(waits(L) === 3 && L.finishDisabled && await inS(t.page, '#approveTogether').isVisible(), 'three parts wait, with a single whole-card approval');
    // round 2: the card's title in the panel's header, one compact row of buttons per part, the tooltip
    expect(L.h2 && L.sdate && L.l2h && L.h2.y >= L.l2h.y - 1 && L.sdate.y >= L.h2.b - 2 && L.sdate.y - L.h2.b < 12, 'the title is at the top left of the panel header with the date and round line just below it');
    expect(L.h2.x < L.scrap.x && L.h2.y < L.panes.video.m.y && L.h2.b <= L.panes.video.m.y && !(await inS(t.page, '.stage > .side').count()), 'the title is in the panel\'s own top row, not on a row above the panel');
    expect(/Back after tweaks|First review/.test(await inS(t.page, '#sdate').textContent()) && L.sdate.h < 24, 'the date and round text is one small line');
    for (const k of keys) {
      const P = L.panes[k];
      expect(P.okBox && P.askBox && P.askName.trim() === 'Change' && P.askBox.r < P.okBox.x, k + ': change then approve');
      expect(Math.abs(P.okBox.y - P.askBox.y) <= 1 && P.d.h < 60 && P.okBox.h === 38, k + ': both on one compact row');
      expect(k === 'video' ? P.frameBox && P.frameBox.r <= P.askBox.x && P.frameBox.y === P.okBox.y : !P.frameBox, k + ': Frame is specific to video');
    }
    expect(L.closeDesc === 'closeBtnTip' && /without approving or changing anything/.test(L.closeTip), 'Close card has a description: ' + L.closeTip);
    await inS(t.page, '#closeBtn').hover();
    await sleep(400);
    expect(await inS(t.page, '#closeBtnTip').isVisible(), 'the pointer on Close shows what it does');
    await t.page.mouse.move(5, 5); await sleep(400);
    expect(!await inS(t.page, '#closeBtnTip').isVisible(), 'and it goes when the pointer leaves');
    // the caption box's scrollbar (global, every review page): the thin rounded themed one, not the system's with arrows
    const sb = await inS(t.page, '.tc-main').first().evaluate(e => ({ sw: getComputedStyle(e).scrollbarWidth, w: getComputedStyle(e, '::-webkit-scrollbar').width, btn: getComputedStyle(e, '::-webkit-scrollbar-button').display, rad: getComputedStyle(e, '::-webkit-scrollbar-thumb').borderRadius }));
    expect(sb.sw === 'auto' && sb.w === '8px' && sb.btn === 'none' && parseFloat(sb.rad) > 20, 'the caption box scrollbar is the thin rounded one with no arrow buttons, and the standard scrollbar-width that would bring the system bar back is not set (' + JSON.stringify(sb) + ')');
    // the list: thumbnails are big, the selected card is a tint and a line, not an edge bracket
    const th = await inS(t.page, '#qlList .chipp .si').first().boundingBox();
    expect(th && th.height >= 70, 'the list thumbnails are bigger than the old 44 px (' + Math.round(th.height) + ' px)');
    const cs = await inS(t.page, '#qlList .chipp.cur').evaluate(e => { const c = getComputedStyle(e); return { bg: c.backgroundColor, sh: c.boxShadow }; });
    expect(cs.bg !== 'rgba(0, 0, 0, 0)' && /0px 0px 0px 1px inset/.test(cs.sh) && !/3px 0px 0px/.test(cs.sh), 'the selected card is a tinted rounded row with a fine line, no left bracket (' + cs.sh + ')');
    await shot(t, 'portrait-1440');

    // ---------- the list: click, keyboard, scroll ----------
    const second = L.rows[1];
    const rapid = await t.page.evaluate(() => {
      const r = document.getElementById('svReviewStage').shadowRoot;
      const other = r.querySelectorAll('#qlList [data-id]')[3].dataset.id;
      const derive = _calDeriveThumbInfo;
      return [2, 1, 0].map(i => {
        const row = r.querySelectorAll('#qlList [data-id]')[i];
        let visits = 0;
        try {
          _calDeriveThumbInfo = p => { if (p.id === other) visits++; return derive(p); };
          row.click();
        } finally { _calDeriveThumbInfo = derive; }
        const kept = row.isConnected && row.tabIndex === 0 && row.classList.contains('cur') &&
          r.querySelectorAll('#qlList [data-id][tabindex="0"]').length === 1;
        return { visits, kept, selected: r.querySelector('#qlList [aria-current="true"]').dataset.id === row.dataset.id &&
          r.querySelector('#side h2').innerText.endsWith(row.querySelector('.cn').textContent) };
      });
    });
    expect(rapid.every(p => p.selected), 'three quick picks change both the selected row and the open card immediately');
    expect(rapid.every(p => p.kept), 'each selected row stays connected and becomes the only list entry in the tab order');
    expect(rapid.every(p => p.visits <= 2), 'other cards are checked at most once for selection and once for display (' + rapid.map(p => p.visits) + ')');
    expect(t.state.writeAttempts === 0, 'rapid picks alone do not send any decisions');
    const more = k => inS(t.page, '[data-rpop="more-' + k + '"]'), item = k => inS(t.page, '[data-alt="aat"][data-for="' + k + '"]');
    const arrow = more('video'), menuItem = item('video'), redo = inS(t.page, '[data-redo="video"]');
    const focused = locator => locator.evaluate(b => b.getRootNode().activeElement === b);
    await arrow.click();
    expect(await focused(redo), 'opening More focuses Redo');
    await t.page.keyboard.press('ArrowDown');
    expect(await focused(menuItem), 'Down focuses Approve after tweaks');
    await t.page.keyboard.press('Escape');
    expect(!await menuItem.isVisible() && await focused(arrow), 'Escape closes More and returns to its trigger');
    await arrow.press('ArrowUp');
    expect(await menuItem.isVisible() && await focused(menuItem), 'Up opens the last option from the keyboard');
    await more('caption').click();
    expect(await item('caption').isVisible() && !await menuItem.isVisible(), 'each part has its own menu, one open at a time');
    await t.page.keyboard.press('Tab');
    expect(!await item('caption').isVisible(), 'Tab leaves the menu');
    await arrow.click();
    await inS(t.page, '#side h2').click();
    expect(!await menuItem.isVisible() && !t.state.writeAttempts, 'a click away dismisses without answering');
    await inS(t.page, '#qlList [data-id="' + second.id + '"]').click();
    await inS(t.page, '#qlList [data-id="' + second.id + '"][aria-current="true"]').waitFor();
    expect(!await inS(t.page, '#approveTogether').count(), 'an unlinked video cannot offer the approval shortcut');
    await sleep(700);
    L = await look(t.page);
    expect(L.heading.endsWith(second.title) && L.rows.find(r => r.cur).id === second.id, 'a click on a row opens that card and marks it (' + L.heading + ')');
    expect(L.rows.find(r => r.cur).tab === '0' && L.rows.filter(r => r.tab === '0').length === 1, 'only the current row is a tab stop');
    expect(L.panes.video.media.h > 560 && L.panes.video.media.h >= L.panes.video.m.h - 8, 'a two-part card: the video fills its box, bigger than the 527 px it was (' + Math.round(L.panes.video.media.h) + ' px of ' + Math.round(L.panes.video.m.h) + ')');
    await inS(t.page, '#qlList [data-id="' + second.id + '"]').focus();
    await t.page.keyboard.press('ArrowDown');
    await sleep(700);
    L = await look(t.page);
    expect(L.rows.find(r => r.cur).id === L.rows[2].id && L.heading.endsWith(L.rows[2].title), 'Down opens the next card (' + L.heading + ')');
    expect(L.focus === L.rows[2].id, 'and the keyboard stays on that row');
    await t.page.keyboard.press('ArrowUp');
    await t.page.keyboard.press('ArrowUp');
    await sleep(900);
    L = await look(t.page);
    expect(L.rows.find(r => r.cur).id === L.rows[0].id, 'Up twice goes back to the first card');
    await t.page.keyboard.press('ArrowUp');
    await sleep(400);
    L = await look(t.page);
    expect(L.rows.find(r => r.cur).id === L.rows[0].id, 'Up on the first card stays on it');
    await t.page.keyboard.press('End');
    await sleep(700);
    L = await look(t.page);
    expect(L.rows.find(r => r.cur).id === L.rows[L.rows.length - 1].id, 'End opens the last card');
    await t.page.keyboard.press('Home');
    await sleep(700);
    L = await look(t.page);
    expect(L.rows.find(r => r.cur).id === L.rows[0].id, 'Home opens the first card');
    expect(L.rows.every(r => !r.cur || r.id === L.rows[0].id) && waits(L) === 3, 'the first card is on stage again, nothing answered');
    await shot(t, 'list-1440');
    expect(t.errors.length === 0, 'vertical, 1440: no page errors (' + t.errors.join(' | ') + ')');

    // ---------- every save is the old page's ----------
    console.log('--- saves ---');
    let n0 = t.state.upserts.length;
    await inS(t.page, '[data-ok="video"]').click();
    for (let i = 0; i < 80 && !t.state.upserts.slice(n0).some(u => u.video_status === 'Client Approval'); i++) { await answerConfirm(t.page); await sleep(100); }
    expect(t.state.upserts.slice(n0).some(u => u.id === 'rs1' && u.video_status === 'Client Approval'), 'Approve the video saves the video on to the client');
    await sleep(900);
    L = await look(t.page);
    expect(/Approved/.test(L.panes.video.text) && waits(L) === 2, 'the approved video stays on stage, reads Approved, and the other two wait');
    expect([L.panes.graphic, L.panes.caption].every(p => p.approve) && L.heading.indexOf('first second') > 0, 'the other parts still wait and the same card stays on stage');
    // ask for a change on the thumbnail only: the box opens inside that part
    n0 = t.state.upserts.length;
    await pickReviewPart(t.page, 'graphic');
    await inS(t.page, '[data-chg="graphic"]').click();
    await sleep(400);
    L = await look(t.page);
    const ta = await inS(t.page, '#ta').boundingBox();
    expect(ta && ta.x >= L.panes.graphic.d.x - 4 && ta.x + ta.width <= L.panes.graphic.d.r + 4, 'Change opens the box for the thumbnail, under the parts');
    await inS(t.page, '#cmpCancel').click();
    await sleep(500);
    expect(t.state.upserts.length === n0, 'Cancel saves nothing');
    await pickReviewPart(t.page, 'graphic');
    await inS(t.page, '[data-chg="graphic"]').click();
    await inS(t.page, '#ta').fill('Make the title bigger, please.');
    await inS(t.page, '#sendBtn').click();
    for (let i = 0; i < 80 && !t.state.upserts.slice(n0).some(u => u.graphic_status === 'Tweaks Needed'); i++) { await answerConfirm(t.page); await sleep(100); }
    const chg = t.state.upserts.slice(n0).find(u => u.graphic_status === 'Tweaks Needed');
    expect(!!chg && /Make the title bigger/.test(String(chg.graphic_tweaks || '')), 'Send saves the change request, with its words, on the thumbnail');
    await sleep(900);
    L = await look(t.page);
    // Kasper's Review Session has the polish for every signed-in staff member (no switch since 2026-10-29): a sent
    // change keeps its box open on the part with "Sent", for the next one; closing it, the part reads Change asked.
    expect(/Sent/.test(L.panes.graphic.text) && await inS(t.page, '#ta').count() === 1, 'the change is Sent and its box stays open for the next one');
    await inS(t.page, '#cmpCancel').click();
    await sleep(500);
    L = await look(t.page);
    expect(/Change asked/.test(L.panes.graphic.text), 'the thumbnail reads Change asked');
    expect(/First review/.test(await inS(t.page, '.l2h').innerText()), 'his own change in this sitting does not make it "Back after tweaks, round 2"');
    expect(!L.panes.video.approve && L.panes.video.mediaVisible && !L.panes.graphic.approve && L.panes.caption.approve, 'approved picture stays, thumbnail sent back, caption waiting');
    // the caption
    n0 = t.state.upserts.length;
    await pickReviewPart(t.page, 'caption');
    await inS(t.page, '[data-ok="caption"]').click();
    for (let i = 0; i < 80 && !t.state.upserts.slice(n0).some(u => u.caption_status === 'Client Approval'); i++) { await answerConfirm(t.page); await sleep(100); }
    expect(t.state.upserts.slice(n0).some(u => u.caption_status === 'Client Approval'), 'Approve the caption saves it');
    await sleep(1200);
    L = await look(t.page);
    expect(L.finishDisabled === false && /Finish reviewing/.test(L.finishText), 'every part answered: Finish reviewing lights up on the same row');
    const cap = await t.page.evaluate(() => { const c = document.getElementById('svReviewStage').shadowRoot.querySelector('#tcard-caption .tc-text'); return { cut: getComputedStyle(c).webkitLineClamp !== 'none', chars: c.textContent.length }; });
    expect(!cap.cut && cap.chars > 80 && !await inS(t.page, '[data-exp="caption"]').count(), 'a long approved caption stays whole, not cut to three lines (' + cap.chars + ' characters)');
    const before = L.heading;
    await inS(t.page, '#finishBtn').click();
    await sleep(1200);
    L = await look(t.page);
    expect(L.heading !== before && L.rows.length === 6, 'Finish reviewing moves on to the next card and the list loses one (' + L.rows.length + ' left)');
    expect(/^6/.test(L.count.trim()), 'the count at the top follows (' + L.count.trim() + ')');
    // Close card
    await inS(t.page, '#closeBtn').hover(); await sleep(400);
    expect(await inS(t.page, '#closeBtnTip').isVisible(), 'the box says what Close does, before the press');
    await inS(t.page, '#closeBtn').click();
    await sleep(1200);
    L = await look(t.page);
    expect(L.rows.length === 5, 'Close card closes the card on stage (' + L.rows.length + ' left)');
    expect(!await inS(t.page, '#closeBtnTip').isVisible(), 'and its box does not stay open over the next card, with the pointer still there');
    await t.page.mouse.move(5, 5); await sleep(200); await inS(t.page, '#closeBtn').hover(); await sleep(400);
    expect(await inS(t.page, '#closeBtnTip').isVisible(), 'pointed at again, it shows again');
    await t.page.mouse.move(5, 5);
    const presses = await t.page.evaluate(() => JSON.parse(localStorage.getItem('syncview_review_counts_v1') || '{}'));
    const totals = Object.values(presses)[0] || {};
    expect(Object.keys(presses).length === 1 && /^\d{4}-\d\d-\d\d$/.test(Object.keys(presses)[0]) &&
      Object.entries(totals).every(([k, v]) => /^review\.(card|video|graphic|caption)\.\w+\.automated$/.test(k) && Number.isInteger(v)) &&
      totals['review.card.finishChanges.automated'] === 1 && totals['review.card.close.automated'] === 1 &&
      totals['review.graphic.request.automated'] === 1 && totals['review.caption.approve.automated'] === 1,
      'counts contain only a day, board, part, action, channel and totals, including Finish and Close');
    await inS(t.page, '[data-ok="caption"]').click();
    for (let i = 0; i < 80 && !(await inS(t.page, '[data-undo="caption"]').count()); i++) { await answerConfirm(t.page); await sleep(100); }
    expect(await inS(t.page, '[data-undo="caption"]').count() === 1 && !await inS(t.page, '[data-exp="caption"]').count(), 'a short approved caption is shown whole, with no Expand button');
    expect(t.errors.length === 0, 'saves: no page errors (' + t.errors.join(' | ') + ')');
    await t.ctx.close();

    // ---------- Undo after Approve (owner request 2026-10-20) ----------
    console.log('--- Undo ---');
    t = await openKasper(browser, origin, { layout2: true, width: 1440, height: 900 });
    expect(!(await inS(t.page, '[data-undo]').count()), 'no Undo before anything is approved');
    let u0 = t.state.upserts.length;
    await inS(t.page, '[data-ok="video"]').click();
    for (let i = 0; i < 80 && !t.state.upserts.slice(u0).some(u => u.video_status === 'Client Approval'); i++) { await answerConfirm(t.page); await sleep(100); }
    await inS(t.page, '[data-undo="video"]').waitFor({ timeout: 8000 });
    L = await look(t.page);
    expect(/Approved/.test(L.panes.video.text) && /Undo/.test(L.panes.video.text), 'the approved video reads Approved with an Undo beside it (' + L.panes.video.text + ')');
    expect(await inS(t.page, '[data-undo="video"]').getAttribute('aria-label') === 'Undo approving the video', 'the Undo button is named');
    expect(await t.page.locator('.sv-toast .sv-toast-action').count() === 1, 'the old page\'s toast Undo is up as well: one action, one time window');
    u0 = t.state.upserts.length;
    await inS(t.page, '[data-undo="video"]').click();
    for (let i = 0; i < 80 && !t.state.upserts.slice(u0).some(u => u.id === 'rs1' && u.video_status === 'Kasper Approval'); i++) { await answerConfirm(t.page); await sleep(100); }
    expect(t.state.upserts.slice(u0).some(u => u.id === 'rs1' && u.video_status === 'Kasper Approval'), 'Undo writes the video back to Kasper Approval');
    await sleep(1200);
    L = await look(t.page);
    expect(L.panes.video && L.panes.video.approve && !/Approved/.test(L.panes.video.text) && waits(L) === 3, 'the video is back to waiting for its answer: Approve is there again');
    expect(!(await inS(t.page, '[data-undo]').count()), 'the Undo button is gone after it is used');
    expect(await inS(t.page, '#approveTogether').count() === 1, 'every part waits again, so All is offered again');
    // two approvals inside one toast window: each Undo is its own decision's
    await pickReviewPart(t.page, 'graphic');
    await inS(t.page, '[data-ok="graphic"]').click();
    for (let i = 0; i < 80 && !(await inS(t.page, '[data-undo="graphic"]').count()); i++) { await answerConfirm(t.page); await sleep(100); }
    await pickReviewPart(t.page, 'caption');
    await inS(t.page, '[data-ok="caption"]').click();
    for (let i = 0; i < 80 && !t.state.upserts.some(u => u.id === 'rs1' && u.caption_status === 'Client Approval'); i++) { await answerConfirm(t.page); await sleep(100); }
    await inS(t.page, '[data-undo="caption"]').waitFor({ timeout: 8000 });
    expect(!(await inS(t.page, '[data-undo="graphic"]').count()), 'the first part\'s Undo gave way to the second\'s');
    u0 = t.state.upserts.length;
    await inS(t.page, '[data-undo="caption"]').click();
    for (let i = 0; i < 80 && !t.state.upserts.slice(u0).some(u => u.id === 'rs1' && u.caption_status === 'Kasper Approval'); i++) { await answerConfirm(t.page); await sleep(100); }
    await sleep(1200);
    const card = t.state.cards.find(c => c.id === 'rs1');
    expect(card.caption_status === 'Kasper Approval' && card.graphic_status === 'Client Approval', 'Undo on the second part reverted the second part only; the first stays approved (' + card.graphic_status + ' / ' + card.caption_status + ')');
    L = await look(t.page);
    expect(L.panes.caption && L.panes.caption.approve && /Approved/.test(L.panes.graphic.text), 'the caption is waiting again and the thumbnail still reads Approved');
    await pickReviewPart(t.page, 'caption');
    await inS(t.page, '[data-ok="caption"]').click();
    for (let i = 0; i < 80 && !(await inS(t.page, '[data-undo="caption"]').count()); i++) { await answerConfirm(t.page); await sleep(100); }
    // and with nobody pressing it, it goes when the toast does
    expect(await inS(t.page, '[data-undo="caption"]').count() === 1, 'approving the caption shows its own Undo');
    await sleep(7500);
    expect(!(await inS(t.page, '[data-undo]').count()) && await t.page.locator('.sv-toast').count() === 0, 'once the toast is gone the Undo is gone with it');
    expect(t.errors.length === 0, 'undo: no page errors (' + t.errors.join(' | ') + ')');
    await t.ctx.close();

    // ---------- With the editors: no scroll jump, the bell ----------
    console.log('--- With the editors ---');
    t = await openKasper(browser, origin, { layout2: true, width: 1440, height: 700, extraCards: 30 });
    await t.page.evaluate(() => {
      ['rs4', 'rs5'].forEach((id, i) => {
        const it = _kasperState.items.find(x => x.post.id === id);
        if (!it) return;
        const d = new Date(); d.setDate(d.getDate() - i); d.setHours(12, 0, 0, 0);
        it.post.video_status = 'Tweaks Needed'; it.post.graphic_status = 'Client Approval'; it.post.caption_status = 'Client Approval';
        it.post.kasper_finished_at = d.toISOString();
        it.post.linear_issue_id = ''; it.post.video_deliverable_id = 'del_' + id;
      });
      window.__pings = [];
      _kasperPaintReview();
    });
    await sleep(900);
    expect(!(await inS(t.page, '[data-ping]').count()), 'collapsed: no bell is on screen');
    await inS(t.page, '#qlList').evaluate(e => { e.scrollTop = 9999; });
    await sleep(300);
    const pos = () => t.page.evaluate(() => { const r = document.getElementById('svReviewStage').shadowRoot, l = r.querySelector('#qlList'), g = r.querySelector('#edTog'); return { top: l.scrollTop, tog: g ? Math.round(g.getBoundingClientRect().top) : null, open: g && g.getAttribute('aria-expanded') }; });
    const p0 = await pos();
    expect(p0.top > 100 && p0.tog !== null, 'the list is scrolled down to With the editors (' + p0.top + ')');
    await inS(t.page, '#edTog').click();
    await sleep(500);
    const p1 = await pos();
    expect(p1.open === 'true' && Math.abs(p1.top - p0.top) <= 1 && Math.abs(p1.tog - p0.tog) <= 1, 'expanding With the editors does not move the list (' + p0.top + ' to ' + p1.top + ', toggle ' + p0.tog + ' to ' + p1.tog + ')');
    const bells = await inS(t.page, '[data-ping]').count();
    expect(bells === 2, 'each card with the editors that can be pinged has a bell (' + bells + ')');
    const bb = await inS(t.page, '[data-ping]').first().boundingBox();
    const rowb = await inS(t.page, '.edw .chipp').first().boundingBox();
    expect(bb && bb.width < 40 && bb.x > rowb.x + rowb.width / 2 && /^Ping the editor about/.test(await inS(t.page, '[data-ping]').first().getAttribute('aria-label')), 'the bell is small, at the right of its row, and named');
    const col = await inS(t.page, '[data-ping]').first().evaluate(e => getComputedStyle(e).color);
    const orange = await t.page.evaluate(() => { const r = document.getElementById('svReviewStage').shadowRoot; const i = document.createElement('i'); i.style.color = 'var(--chg-fg)'; r.appendChild(i); const c = getComputedStyle(i).color; i.remove(); return c; });
    expect(col === orange, 'the bell is the page\'s orange (' + col + ')');
    const cur0 = (await look(t.page)).heading;
    // cancel: the real dispatcher asks first; cancelling leaves the bell ready, nothing marked sent
    await inS(t.page, '[data-ping]').first().click();
    await t.page.waitForFunction(() => document.getElementById('confirmOverlay').classList.contains('active'), null, { timeout: 5000 });
    await t.page.evaluate(() => dismissConfirm());
    await sleep(500);
    expect(await inS(t.page, '[data-ping]').count() === 2 && await inS(t.page, '[data-ping].sent').count() === 0 && !(await inS(t.page, '[data-ping]').first().isDisabled()), 'cancelling the confirmation leaves the bell active, not marked sent');
    // a refusal (the dispatcher puts its button back to URGENT) is retryable too
    // Keep the mocked request open until we have inspected it. A timer can finish before
    // Playwright's click returns, especially on a busy machine.
    await t.page.evaluate(() => {
      window._kasperSendUrgentSlack = function (e, id) {
        window.__pings.push(id);
        const b = e.currentTarget;
        b.disabled = true;
        b.textContent = 'Sending\u2026';
        window.__refusePing = () => { b.disabled = false; b.textContent = 'URGENT'; };
      };
    });
    await inS(t.page, '[data-ping]').first().click();
    await t.page.waitForFunction(() => typeof window.__refusePing === 'function', null, { timeout: 4000 });
    expect(await inS(t.page, '[data-ping]').first().isDisabled() && await inS(t.page, '[data-ping].sent').count() === 0, 'while it sends the bell waits');
    await t.page.evaluate(() => window.__refusePing());
    await sleep(500);
    expect(!(await inS(t.page, '[data-ping]').first().isDisabled()) && await inS(t.page, '[data-ping].sent').count() === 0, 'a refused or failed send leaves the bell active to try again');
    // success: the dispatcher marks its button sent
    await t.page.evaluate(() => { window._kasperSendUrgentSlack = function (e, id) { window.__pings.push(id); const b = e.currentTarget; b.disabled = true; b.textContent = 'Sending\u2026'; setTimeout(() => { b.textContent = 'Sent'; b.dataset.urgentSent = '1'; }, 200); }; });
    await inS(t.page, '[data-ping]').first().click();
    await sleep(700);
    expect(await t.page.evaluate(() => window.__pings.length) === 2, 'pressing it calls the existing urgent ping for that card');
    expect((await look(t.page)).heading === cur0, 'and does not open the card');
    expect(await inS(t.page, '[data-ping].sent').count() === 1 && await inS(t.page, '[data-ping].sent').isDisabled(), 'only a real send turns the bell into sent');
    await inS(t.page, '#edTog').click();
    await sleep(500);
    const p2 = await pos();
    expect(p2.open === 'false' && Math.abs(p2.tog - p0.tog) <= 1, 'collapsing it keeps the toggle where it was too (' + p0.tog + ' to ' + p2.tog + ')');
    expect(t.errors.length === 0, 'editors: no page errors (' + t.errors.join(' | ') + ')');
    await t.ctx.close();

    // ---------- a scrolling list ----------
    console.log('--- a short window: the list scrolls by itself ---');
    t = await openKasper(browser, origin, { layout2: true, width: 1440, height: 700, extraCards: 30 });
    L = await look(t.page);
    expect(L.list.oy === 'auto' && L.list.sh > L.list.ch, 'the list has its own scroll when the cards do not fit (' + L.list.sh + ' in ' + L.list.ch + ')');
    const stageBefore = L.card.y;
    await inS(t.page, '#qlList').evaluate(e => { e.scrollTop = 9999; });
    await sleep(200);
    L = await look(t.page);
    expect(L.list.top > 0 && L.card.y === stageBefore && L.pageScroll.w <= L.pageScroll.cw, 'scrolling it moves only the list');
    await inS(t.page, '#qlList [data-id]').last().focus();
    await t.page.keyboard.press('ArrowUp');
    await sleep(700);
    L = await look(t.page);
    const cur = L.rows.find(r => r.cur);
    expect(!!cur && cur.box.y >= L.qlBox.y && cur.box.b <= L.qlBox.b, 'keyboard moves keep the current row in view');
    await t.ctx.close();

    // ---------- a wide video: the video across the top ----------
    console.log('--- flag on, wide video ---');
    t = await openKasper(browser, origin, { layout2: true, width: 1440, height: 900, orient: 'l', thumbs: 'l' });
    L = await look(t.page);
    expect(L.orient === 'land', 'a wide video: the stacked layout');
    expect(L.panes.video.m.w > L.panes.graphic.m.w * 1.8 && L.panes.video.m.b <= L.panes.graphic.m.y + 1, 'the video is across the top, the thumbnail below it');
    expect(L.panes.graphic.m.x < L.panes.caption.m.x && Math.abs(L.panes.graphic.m.y - L.panes.caption.m.y) < 2, 'the thumbnail and the caption sit side by side under the video');
    for (const k of Object.keys(L.panes)) {
      await pickReviewPart(t.page, k);
      const panel = (await look(t.page)).panes[k];
      expect(panel.approveVisible && panel.askVisible && panel.mediaVisible, 'wide video, ' + k + ' has its actions');
      expect(panel.d.y >= panel.m.b - 1 && Math.abs(panel.d.x - panel.m.x) < 2 && Math.abs(panel.d.w - panel.m.w) < 2, 'wide video, ' + k + ': its buttons are right under it');
    }
    expect(L.panes.video.media.w > 480 && L.panes.video.media.h > 335, 'the video is big and bigger than the old 309 px (' + Math.round(L.panes.video.media.w) + ' x ' + Math.round(L.panes.video.media.h) + ')');
    expect(!!L.scrap && L.scrap.y < L.panes.video.m.y && L.card.r - L.close.r < 40, 'Scrap clip and Close card stay at the top right');
    await shot(t, 'landscape-1440');
    expect(t.errors.length === 0, 'wide, 1440: no page errors (' + t.errors.join(' | ') + ')');
    await t.ctx.close();

    // the video's own shape wins over the thumbnail's; with no player the thumbnail decides
    console.log('--- which shape decides ---');
    t = await openKasper(browser, origin, { layout2: true, width: 1440, height: 900, orient: 'l', thumbs: 'p' });
    await sleep(800);
    L = await look(t.page);
    expect(L.orient === 'land', 'a wide video with a vertical thumbnail: the video decides, wide');
    await t.ctx.close();
    t = await openKasper(browser, origin, { layout2: true, width: 1440, height: 900, orient: 'p', thumbs: 'l' });
    await sleep(800);
    L = await look(t.page);
    expect(L.orient === 'port', 'a vertical video with a wide thumbnail: the video decides, vertical');
    await t.ctx.close();
    t = await openKasper(browser, origin, { layout2: true, width: 1440, height: 900, frame: 'off', thumbs: 'l' });
    await sleep(800);
    L = await look(t.page);
    expect(L.orient === 'land', 'no player: the wide thumbnail decides, wide');
    await t.ctx.close();
    t = await openKasper(browser, origin, { layout2: true, width: 1440, height: 900, frame: 'off', thumbs: 'p' });
    await sleep(800);
    L = await look(t.page);
    expect(L.orient === 'port', 'no player: the vertical thumbnail decides, vertical');
    await t.ctx.close();
    t = await openKasper(browser, origin, { layout2: true, width: 1440, height: 900, youtube: true, thumbs: 'l', orient: 'l' });
    expect(!await inS(t.page, '#approveTogether').count(), 'no shortcut with the fourth title part');
    await sleep(800);
    L = await look(t.page);
    expect(L.orient === 'land' && Object.keys(L.panes).length === 4, 'a YouTube card: four parts, the video across the top (' + Object.keys(L.panes).join(',') + ')');
    expect(Object.keys(L.panes).every(k => L.panes[k].mediaVisible), 'every one of its parts shows');
    await t.ctx.close();

    // ---------- every button label is on ONE line, at every width, for one, two and three parts ----------
    console.log('--- one-line labels ---');
    const oneLine = page => page.evaluate(() => {
      const r = document.getElementById('svReviewStage').shadowRoot;
      const out = [];
      r.querySelectorAll('.rv-col').forEach(d => {
        const pr = d.getBoundingClientRect();
        d.querySelectorAll('.rv-acts > :is([data-ok],[data-chg]),[data-rpop="frame"]').forEach(b => {
          const k = b.hasAttribute('data-ok') ? 'approve' : b.hasAttribute('data-chg') ? 'ask' : 'frame';
          const bb = b.getBoundingClientRect();
          const text = Array.from(b.querySelectorAll('span:not(.spin)')).find(n => n.getClientRects().length && n.textContent.trim());
          const rg = document.createRange();
          if (text) rg.selectNodeContents(text);
          const lines = text ? new Set(Array.from(rg.getClientRects()).map(q => Math.round(q.top))).size : 0;
          const spill = !text || rg.getBoundingClientRect().right > bb.right + 1 || rg.getBoundingClientRect().left < bb.left - 1;
          out.push({ part: d.dataset.pd, k, w: Math.round(bb.width), h: Math.round(bb.height), lines, iconOnly: !text, spill,
            inRow: bb.x >= pr.x - 1 && bb.right <= pr.right + 1, aria: b.getAttribute('aria-label') || b.innerText });
        });
      });
      return out;
    });
    const FULL = { approve: /^Approve (video|thumbnail|caption)$/, ask: /^Request a change to the (video|thumbnail|caption)$/, frame: /^Tweaks are on Frame$/ };
    for (const [w, h] of [[1440, 900], [1920, 1080]]) {
      t = await openKasper(browser, origin, { layout2: true, width: w, height: h });
      const row3 = t.state.cards.find(c => c.id === 'rs3');
      Object.assign(row3, { graphic_status: 'Client Approval', caption_status: 'Client Approval', updated_at: new Date().toISOString() });
      await readAgain(t.page, 'kasper');
      await sleep(1500);
      for (const [label, id, parts] of [['three parts', 'rs1', 3], ['two parts', 'rs2', 2], ['one part', 'rs3', 1]]) {
        await inS(t.page, '#qlList [data-id="' + id + '"]').click();
        await sleep(1500);
        const B = await oneLine(t.page);
        const tag = w + 'x' + h + ', ' + label;
        expect(new Set(B.map(x => x.part)).size === parts, tag + ': ' + parts + ' part row(s) (' + B.length + ' buttons)');
        expect(B.every(x => x.iconOnly ? x.k === 'frame' : x.lines === 1 && !x.spill), tag + ': every visible label is on one line and inside its button (' + B.filter(x => !x.iconOnly && (x.lines !== 1 || x.spill)).map(x => x.part + '/' + x.k + ' ' + x.lines).join(', ') + ')');
        expect(B.every(x => x.iconOnly ? x.w <= 40 : x.h < 60), tag + ': no button grew tall');
        expect(B.every(x => FULL[x.k].test(x.aria)), tag + ': the long text is always the accessible name (' + B.map(x => x.aria).join(' | ') + ')');
        expect(B.every(x => x.inRow), tag + ': every button stays inside its part\'s row');
      }
      expect(t.errors.length === 0, w + ': no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }

    // ---------- 1280, 1920, dark ----------
    for (const [w, h, dark] of [[1366, 768, false], [1920, 1080, false], [1440, 900, true]]) {
      console.log('--- ' + w + ' x ' + h + (dark ? ' dark' : '') + ' ---');
      t = await openKasper(browser, origin, { layout2: true, width: w, height: h, dark });
      L = await look(t.page);
      expect(L.l2 && L.ql && Object.keys(L.panes).every(k => L.panes[k].mediaVisible) && aligned(L) && L.panes.video.approveVisible, w + (dark ? ' dark' : '') + ': aligned previews, buttons under each');
      expect(Object.keys(L.panes).every(k => L.panes[k].d.r <= L.card.r + 1 && L.panes[k].m.r <= L.card.r + 1) && L.pageScroll.w <= L.pageScroll.cw, w + (dark ? ' dark' : '') + ': nothing runs out of the card, no sideways scroll');
      await shot(t, 'portrait-' + w + (dark ? '-dark' : ''));
      if (w === 1920) {
        await t.ctx.close();
        t = await openKasper(browser, origin, { layout2: true, width: w, height: h, orient: 'l', thumbs: 'l' });
        await shot(t, 'landscape-' + w);
      }
      await t.ctx.close();
    }

    // ---------- the window crosses the limit ----------
    console.log('--- the window is resized across the limit ---');
    t = await openKasper(browser, origin, { layout2: true, width: 1440, height: 900 });
    L = await look(t.page);
    const open1 = L.rows[2];
    await inS(t.page, '#qlList [data-id="' + open1.id + '"]').click();
    await sleep(700);
    await t.page.setViewportSize({ width: 1000, height: 900 });
    await sleep(1500);
    L = await look(t.page);
    expect(!L.l2 && L.strip && L.stepper && L.heading.endsWith(open1.title), 'narrower than 1360: today\'s page, on the same card (' + L.heading + ')');
    await t.page.setViewportSize({ width: 1440, height: 900 });
    await sleep(1500);
    L = await look(t.page);
    expect(L.l2 && L.ql && L.heading.endsWith(open1.title) && L.rows.length === 7, 'wide again: the second layout, same card');
    expect(t.errors.length === 0, 'resize: no page errors (' + t.errors.join(' | ') + ')');
    await t.ctx.close();

    // ---------- a part that stops being returned is shown as what the card says it is ----------
    console.log('--- remembered parts that leave the list ---');
    for (const kind of ['removed', 'tweaks']) {
      t = await openKasper(browser, origin, { layout2: true, width: 1440, height: 900 });
      await inS(t.page, '[data-ok="video"]').click();
      for (let i = 0; i < 80 && !t.state.cards.find(c => c.id === 'rs1').video_status.startsWith('Client'); i++) { await answerConfirm(t.page); await sleep(100); }
      await sleep(900);
      L = await look(t.page);
      expect(/Approved/.test(L.panes.video.text) && waits(L) === 2, kind + ': the approved video is remembered on stage');
      const row = t.state.cards.find(c => c.id === 'rs1');
      if (kind === 'removed') Object.assign(row, { graphic_status: 'Kasper Approval', thumbnail_url: '', graphic_deliverable_id: '', graphic_url: '', updated_at: new Date().toISOString() });
      else Object.assign(row, { graphic_status: 'Tweaks Needed', updated_at: new Date().toISOString() });
      await readAgain(t.page, 'kasper');
      await sleep(1800);
      L = await look(t.page);
      const g = L.panes.graphic;
      if (kind === 'removed') {
        expect(!g || !/Approved/.test(g.text), 'removed: the thumbnail is not marked Approved');
        expect(waits(L) === 1 && !L.finish, 'removed: only the caption waits, and the card is not finished');
      } else {
        expect(!!g && /Change asked/.test(g.text) && !/Approved/.test(g.text), 'tweaks: the thumbnail shows its true state, not Approved (' + (g && g.text) + ')');
      }
      expect(t.errors.length === 0, kind + ': no page errors');
      await t.ctx.close();
    }
    // One press for every waiting part (OPEN_REPAIRS 866): one card save. No confirmation, second submission or automatic Finish.
    for (const [id, label, parts] of [['rs1', 'Approve all 3 parts', ['video', 'graphic', 'caption']], ['rs2', 'Approve all 2 parts', ['video', 'caption']]]) {
      t = await openKasper(browser, origin, { layout2: true, width: 1920, height: 934, project: true, linkSecondVideo: true });
      if (id !== 'rs1') await inS(t.page, '#qlList [data-id="' + id + '"]').click();
      const all = inS(t.page, '#approveTogether');
      await all.waitFor({ state: 'visible', timeout: 5000 });
      if (id === 'rs1') {
        await inS(t.page, '[data-chg="video"]').click();
        await inS(t.page, '#ta').fill('An unsent draft');
        expect(!await all.count(), 'never approve everything while composing a change');
        await inS(t.page, '#cmpCancel').click();
      }
      const remaining = () => inS(t.page, '#qlHead .num').innerText().then(Number);
      const initial = await remaining();
      expect((await all.innerText()).trim() === 'Approve all' && await all.getAttribute('aria-label') === label, label + ': the button says Approve all and its label spells out how many');
      t.state.writeDelay = 180;
      await all.evaluate(b => { b.click(); b.click(); });
      expect(!await inS(t.page, '#approveTogether, [data-ok]').count(), label + ' leaves nothing to press a second time');
      const c = t.state.cards.find(p => p.id === id);
      for (let j = 0; j < 180 && !parts.every(k => c[k + '_status'] === 'Client Approval'); j++) await sleep(100);
      await sleep(800);
      const updates = t.state.upserts.filter(u => u.id === id);
      const statuses = t.state.gateway.map(raw => JSON.parse(raw)).filter(b => b.operation === 'status' && !b.reconcile_only);
      const counts = await t.page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('syncview_review_counts_v1') || '{}'))[0] || {});
      expect(Object.keys(counts).length === 1 && counts['review.card.' + (parts.length === 2 ? 'both' : 'all') + '.automated'] === 1,
        label + ' counts just the one press, no per-part presses');
      expect(parts.every(k => c[k + '_status'] === 'Client Approval') && !c.kasper_finished_at, label + ' saves each waiting part and no finish');
      expect(updates.length === 1 && parts.every(k => updates[0][k + '_status'] === 'Client Approval') &&
        statuses.length === (id === 'rs1' ? 2 : 1) && new Set(statuses.map(b => b.id)).size === statuses.length, label + ' is one card save, and each part goes once');
      expect(!t.errors.length && await inS(t.page, '#moveOn').isVisible(), label + ' leaves the existing success receipt and waits for the reviewer');
      const tab = await t.page.locator('[data-kasper-count="review"]').first().textContent();
      expect(initial > 0 && await remaining() === initial - 1 && Number(tab) === initial - 1, label + ' excludes the receipt from both pending counts');
      await t.ctx.close();
    }
    // One part approved by itself: it says so where its button was, nothing else moves, and All answers the other two.
    t = await openKasper(browser, origin, { layout2: true, width: 1440, project: true, linkSecondVideo: true });
    await inS(t.page, '#approveTogether').waitFor({ state: 'visible', timeout: 5000 });
    const was = await look(t.page), allBox = await inS(t.page, '#approveTogether').boundingBox();
    await inS(t.page, '[data-ok="video"]').click();
    for (let j = 0; j < 130 && t.state.cards[0].video_status !== 'Client Approval'; j++) await sleep(100);
    await inS(t.page, '#approveTogether').waitFor({ state: 'visible', timeout: 5000 });
    L = await look(t.page);
    const said = await inS(t.page, '.rv-col[data-pd="video"] .rv-st').boundingBox(), allNow = await inS(t.page, '#approveTogether').boundingBox();
    expect(/Approved/.test(L.panes.video.text) && Math.abs(said.x + said.width / 2 - was.panes.video.okBox.x - was.panes.video.okBox.w / 2) < 3, 'an approved part says so exactly where Approve was pressed');
    expect(['graphic', 'caption'].every(k => Math.abs(L.panes[k].okBox.x - was.panes[k].okBox.x) < 1) && Math.abs(allNow.x - allBox.x) < 1, 'no other button moved');
    await inS(t.page, '#approveTogether').click();
    for (let j = 0; j < 130 && t.state.cards[0].caption_status !== 'Client Approval'; j++) await sleep(100);
    expect(['video', 'graphic', 'caption'].every(k => t.state.cards[0][k + '_status'] === 'Client Approval'), 'after a single approval, All answers the rest');
    // Frame tweaks asks first: nothing is sent by opening the box, Cancel or Escape; Yes sends the one change.
    await inS(t.page, '#qlList [data-id="rs2"]').click();
    const frame = inS(t.page, '[data-rpop="frame"]'), yes = inS(t.page, '[data-frame="video"]');
    const linked = t.state.cards.find(c => c.id === 'rs2'), attempts = t.state.writeAttempts;
    await frame.click();
    expect(await yes.isVisible() && /Send the video back for changes\?/.test(await inS(t.page, '#rsPop-frame').innerText()), 'Frame tweaks asks before it sends');
    await inS(t.page, '[data-rpop-close]').click();
    expect(!await yes.isVisible(), 'Cancel closes the question');
    await frame.click();
    await t.page.keyboard.press('Escape');
    await sleep(400);
    expect(!await yes.isVisible() && linked.video_status === 'Kasper Approval' && t.state.writeAttempts === attempts, 'nothing is sent without a yes');
    await frame.click();
    await yes.click();
    for (let j = 0; j < 130 && linked.video_status !== 'Tweaks Needed'; j++) { await answerConfirm(t.page); await sleep(100); }
    expect(linked.video_status === 'Tweaks Needed' && (linked.video_tweaks.match(/Tweaks are on Frame\./g) || []).length === 1, 'Yes sends the video back once');
    // While the card's trial read is out, the buttons are grey shapes and no loading word is on screen.
    await t.page.evaluate(() => { window.svTrialReviewPending = () => true; });
    await inS(t.page, '#qlList [data-id="rs3"]').click();
    await inS(t.page, '.rv-cols .sk-b').first().waitFor();
    expect(await inS(t.page, '.rv-cols .sk-b').count() === 6 && (await inS(t.page, '.rv-cols .rs-say').boundingBox()).width <= 1, 'waiting shows a skeleton, not a word');
    await t.ctx.close();
    // Failure on the second linked part, before it commits. The successful video stands. The caption waits.
    t = await openKasper(browser, origin, { layout2: true, width: 1360, project: true });
    let refused = 0;
    await t.page.route('**/functions/v1/production-write*', route => {
      const r = route.request(), b = r.method() === 'POST' && r.postDataJSON();
      if (!refused && b && b.operation === 'status' && b.id === t.state.cards[0].graphic_deliverable_id && !b.reconcile_only) {
        refused++;
        return route.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json',
          body: JSON.stringify({ ok: false, error: 'fixture_refused', message: 'The fixture refused this save.' }) });
      }
      return route.fallback();
    });
    await inS(t.page, '#approveTogether').click();
    const retry = inS(t.page, '#l2bar [data-retry="graphic"]');
    await retry.waitFor({ state: 'visible', timeout: 14000 });
    const partial = t.state.cards[0];
    expect(refused === 1 && partial.video_status === 'Client Approval' && partial.graphic_status === 'Kasper Approval' &&
      partial.caption_status === 'Kasper Approval' && !await inS(t.page, '#approveTogether, #finishBtn').count(), 'refusal leaves the video alone, marks the thumbnail, never tries the caption');
    await retry.click();
    for (let j = 0; j < 100 && partial.graphic_status !== 'Client Approval'; j++) await sleep(100);
    await sleep(800);
    const again = t.state.gateway.map(raw => JSON.parse(raw)).filter(b => b.operation === 'status' && b.id === partial.video_deliverable_id && !b.reconcile_only);
    expect(partial.graphic_status === 'Client Approval' && partial.caption_status === 'Client Approval' && again.length === 1 && !t.errors.length,
      'Try again sends what was left of the one press, never the video again');
    await t.ctx.close();

    // Opening the next card while it saves stops nothing. A caption the SMM edits in that second is not approved: he has not read it.
    for (const change of ['switch', 'edit']) {
      t = await openKasper(browser, origin, { layout2: true, width: 1440, project: true });
      const c = t.state.cards[0];
      let clash = 0;
      await t.page.route(/calendar-(upsert|card-write)/, route => change === 'edit' && route.request().method() === 'POST' && !clash++
        ? route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify({ ok: false, conflict: true, id: c.id }) })
        : route.fallback());
      t.state.gatewayDelay = 850;
      await inS(t.page, '#approveTogether').click();
      if (change === 'switch') await inS(t.page, '#qlList [data-id="rs2"]').click();
      else Object.assign(c, { caption: 'Changed during review', updated_at: new Date().toISOString() });
      for (let j = 0; j < 130 && c.graphic_status !== 'Client Approval'; j++) await sleep(100);
      await sleep(1700);
      const statuses = t.state.gateway.filter(g => JSON.parse(g).operation === 'status' && !JSON.parse(g).reconcile_only).length;
      expect(c.video_status === 'Client Approval' && c.graphic_status === 'Client Approval' && statuses === 2 && t.state.upserts.every(u => u.id === 'rs1') && !t.errors.length,
        change + ' during approval: the video and the thumbnail are approved, once each');
      if (change === 'switch') expect(c.caption_status === 'Client Approval', 'switch during approval: the caption is approved too');
      else expect(c.caption_status === 'Kasper Approval' && await inS(t.page, '#l2bar [data-ok="caption"]').isVisible()
        && /the caption was edited/.test(await t.page.locator('body').innerText()), 'edit during approval: the caption still waits for him, and the page says why');
      await t.ctx.close();
    }
  } catch (e) {
    expect(false, 'stopped: ' + String(e && e.stack || e).split('\n').slice(0, 4).join(' | '));
  }
  await browser.close();
  server.close();
  console.log('\nreview-stage-kasper-layout2: ' + checks + ' checks' + (failures.length ? ', ' + failures.length + ' FAILED' : ', all passed'));
  if (failures.length) { failures.forEach(f => console.error(' - ' + f)); process.exit(1); }
})();
