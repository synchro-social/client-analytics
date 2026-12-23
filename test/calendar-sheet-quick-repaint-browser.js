'use strict';
/*
 * A background repaint of the staff Calendar Sheet swaps only the cards that changed, without reading the whole
 * board's markup into the browser again (owner, 2026-12-05: after a status pick a Sheet of about 126 cards froze for
 * about half a second while the old and the new markup of every card were compared).
 *
 * The Sheet builds its markup one card at a time, so the repaint compares those pieces as text. This suite holds
 * that: the quick way is the one used (the slow comparison is not called); only the changed card's node is replaced
 * and every other card keeps its own node; the board then reads exactly as a full repaint would draw it; a card in
 * use is left alone by a patch-only repaint and drawn later. New cards can be inserted into an otherwise matching
 * strip. Structural changes such as removing or moving an existing card still fall back to a full repaint.
 *
 * When many cards change at once (a late answer after a refresh changes every card), their caption boxes are sized
 * together after the last swap, not card by card: sizing inside each swap made the browser lay the whole page out
 * again for every card, and a Sheet of 164 cards froze for about 1.7 seconds (owner, 2026-12-15).
 * Fully offline, fictional client and cards.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet, cards } = require('../qa/calendar-scroll-perf/measure.js');

const checkSheetNavigation = require('./helpers/calendar-sheet-navigation.js');

const failures = [];
let checks = 0;
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else { checks++; } }
const N = 40;

// One rule that ends in "* + *" (or "* ~ *") makes the browser restyle everything after any card that is swapped: a status
// press on 120 cards went from about 50 ms to 95 (OPEN_REPAIRS 919).
for (const f of require('fs').readdirSync(__dirname + '/../src/index').filter(f => /\.css\.part$/.test(f))) {
  const css = require('./helpers/strip-comments.js').stripBlockComments(require('fs').readFileSync(__dirname + '/../src/index/' + f, 'utf8'));
  expect(!/\*\s*[+~]\s*\*/.test(css), f + ': no "* + *" rule');
}

(async () => {
  const server = await serveStatic();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  try {
    const { ctx, page, errors } = await openSheet(browser, origin, N, { flags: {} });
    // Count the slow comparison, and tag every card node so a replaced one shows.
    await page.evaluate(() => {
      window.__slow = 0;
      const slow = _calPatchBody;
      window._calPatchBody = function () { window.__slow++; return slow.apply(this, arguments); };
      window.__tag = () => document.querySelectorAll('#calStrip .cal-card').forEach(c => { c.__kept = true; });
      window.__replaced = () => [...document.querySelectorAll('#calStrip .cal-card')].filter(c => !c.__kept).map(c => c.dataset.pid);
      // What a full repaint draws, with the parts that differ run to run (none expected) left as they are.
      window.__full = () => { const t = document.createElement('div'); t.innerHTML = _calCardStatusStripHtml() + renderCalOrganizer(); return t.querySelectorAll('.cal-card').length + '|' + [...t.querySelectorAll('.cal-fld-substatus-wrap')].map(w => w.getAttribute('data-val')).join(','); };
      window.__live = () => { const b = document.getElementById('calBody'); return b.querySelectorAll('.cal-card').length + '|' + [...b.querySelectorAll('.cal-fld-substatus-wrap')].map(w => w.getAttribute('data-val')).join(','); };
      _calRenderBody();   // a first full paint the quick way can start from
      window.__tag();
    });

    // 1. One card's status changes; a background repaint follows.
    let r = await page.evaluate(() => {
      const p = calState.posts.find(x => x.id === 'c7');
      p.caption_status = 'Tweaks Needed'; p.status = computeOverallStatus(p);
      const answer = _calRenderBody({ preserveScroll: true });
      return { answer, slow: window.__slow, replaced: window.__replaced(), same: window.__live() === window.__full(),
        val: document.querySelector('.cal-fld-substatus-wrap[data-substatus-pid="c7"][data-substatus-comp="caption"]').getAttribute('data-val'),
        drag: document.querySelector('#calStrip .cal-card[data-pid="c7"]').dataset.dragWired || '' };
    });
    expect(r.answer === true, 'the repaint reports everything drawn');
    expect(r.slow === 0, `the whole board's markup is not read in again (${r.slow} slow comparisons)`);
    expect(r.replaced.length === 1 && r.replaced[0] === 'c7', `only the changed card is replaced (${r.replaced.join(',')})`);
    expect(r.val === 'Tweaks Needed', 'the card shows its new status');
    expect(r.same, 'the board reads as a full repaint would draw it');
    expect(!!r.drag, 'the new card can be dragged like the one it replaced');

    // 2. Nothing changed: nothing is touched.
    r = await page.evaluate(() => { window.__tag(); const answer = _calRenderBody({ preserveScroll: true }); return { answer, slow: window.__slow, replaced: window.__replaced() }; });
    expect(r.answer === true && r.slow === 0 && r.replaced.length === 0, 'an unchanged board is left alone');

    // 3. Two cards change, one of them in use: a patch-only repaint draws the other and waits with the one in use.
    r = await page.evaluate(() => {
      window.__tag();
      const ta = document.querySelector('#calStrip .cal-card[data-pid="c9"] textarea.cal-fld-cap');
      ta.focus();
      for (const id of ['c9', 'c12']) { const p = calState.posts.find(x => x.id === id); p.video_status = 'Kasper Approval'; p.status = computeOverallStatus(p); }
      const answer = _calRenderBody({ preserveScroll: true, patchOnly: true });
      const first = { answer, slow: window.__slow, replaced: window.__replaced(), focus: document.activeElement === ta };
      ta.blur();
      const again = _calRenderBody({ preserveScroll: true });
      return { first, again, slow: window.__slow, replaced: window.__replaced(), same: window.__live() === window.__full() };
    });
    expect(r.first.answer === false, 'a patch-only repaint says something is left for later');
    expect(r.first.replaced.join(',') === 'c12', `the card in use is left alone (${r.first.replaced.join(',')})`);
    expect(r.first.focus, 'the cursor stays where it was');
    expect(r.again === true && r.replaced.sort().join(',') === 'c12,c9', 'the waiting card is drawn once it is free');
    expect(r.slow === 0, 'still without the slow comparison');
    expect(r.same, 'and the board reads as a full repaint would draw it');

    // 4. The scroll place of the strip is kept through a quick repaint.
    r = await page.evaluate(async () => {
      const strip = document.getElementById('calStrip');
      strip.scrollLeft = 900; const before = strip.scrollLeft;
      const p = calState.posts.find(x => x.id === 'c20'); p.graphic_status = 'Approved'; p.status = computeOverallStatus(p);
      _calRenderBody({ preserveScroll: true });
      await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)));
      return { before, after: document.getElementById('calStrip').scrollLeft, sameNode: document.getElementById('calStrip') === strip };
    });
    expect(r.sameNode && r.before > 0 && Math.abs(r.after - r.before) <= 2, `the strip stays where it was scrolled to (${r.before} then ${r.after})`);

    // 5. Inserting a card preserves the existing cards and the Add button.
    r = await page.evaluate(() => {
      window.__tag();
      const src = calState.posts[0], add = document.querySelector('#calStrip .cal-card-add');
      const ta = document.querySelector('#calStrip [data-pid="c9"] textarea.cal-fld-cap');
      const img = document.querySelector('#calStrip [data-pid="c5"] img');
      ta.focus({ preventScroll: true });
      ta.setSelectionRange(3, 7);
      const slow = window.__slow;
      calState.posts.push({ ...src, id: 'c_new', name: 'A new card', order_index: 999, comments: [] });
      _calRenderBody({ preserveScroll: true });
      const inserted = add.previousElementSibling;
      const fast = window.__slow === slow && add.isConnected && inserted?.dataset.pid === 'c_new';
      const held = document.activeElement === ta && ta.selectionStart === 3 && ta.selectionEnd === 7 && img?.isConnected;
      const ready = !!inserted?.dataset.dragWired && !!inserted.querySelector('textarea.cal-fld-cap').style.height;
      ta.blur();
      const kept = [...document.querySelectorAll('#calStrip .cal-card')].filter(c => c.__kept).length;
      const one = calState.posts.find(x => x.id === 'c3'); one.caption_status = 'Posted'; one.status = computeOverallStatus(one);
      window.__tag(); const slowBefore = window.__slow;
      _calRenderBody({ preserveScroll: true });
      return { cards: document.querySelectorAll('#calStrip .cal-card').length, kept, fast, held, ready, quickAfter: window.__slow === slowBefore, replaced: window.__replaced(), same: window.__live() === window.__full() };
    });
    expect(r.cards === N + 1 && r.kept === N && r.fast, `one insertion keeps the existing cards (${r.cards} cards, ${r.kept} old nodes kept)`);
    expect(r.held, 'the caret, selection and other pictures survive the insertion');
    expect(r.ready, 'the new card supports dragging and its caption is sized');
    expect(r.quickAfter && r.replaced.join(',') === 'c3' && r.same, 'and the quick way works again from that paint');

    // 5b. Multiple insertion points, two adjacent cards and an unrelated
    // title change. Check the exact order and preserve the removal fallback.
    r = await page.evaluate(() => {
      const ids = root => [...root.querySelectorAll('#calStrip .cal-card')].map(c => c.dataset.pid).join();
      const extra = [4.5, 4.75, 7.5, 1000].map((order_index, i) => ({
        ...calState.posts[0], order_index, id: 'added' + i, name: 'Extra ' + i,
      }));
      window.__tag();
      const slow = window.__slow;
      calState.posts.push(...extra);
      calState.posts.find(p => p.id === 'c10').name = 'Updated together';
      _calRenderBody({ preserveScroll: true });
      const reference = document.createElement('div');
      reference.innerHTML = renderCalOrganizer();
      const fast = window.__slow === slow && ids(document) === ids(reference);
      const changed = window.__replaced().sort().join();
      const title = document.querySelector('#calStrip [data-pid="c10"] .cal-fld-name').value;
      window.__tag();
      calState.posts = calState.posts.filter(p => !extra.includes(p));
      _calRenderBody({ preserveScroll: true });
      return { fast, changed, title, fallback: window.__slow > slow && window.__replaced().length === calState.posts.length,
        same: window.__live() === window.__full() };
    });
    expect(r.fast && r.changed === 'added0,added1,added2,added3,c10' && r.title === 'Updated together',
      `only additions and the independent edit change (${r.changed})`);
    expect(r.fallback && r.same, 'removals still use a full repaint and match the original renderer');

    // 6. Every card changes at once: all are swapped, and their caption boxes are sized in one go.
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Performance.enable');
    const layouts = async () => (await cdp.send('Performance.getMetrics')).metrics.find(m => m.name === 'LayoutCount').value;
    const sizes = () => page.evaluate(() => [...document.querySelectorAll('#calStrip textarea.cal-fld-cap')].map(t => t.style.height + '/' + t.style.overflowY).join(','));
    await page.evaluate(() => { _calRenderBody(); window.__tag(); });
    await page.waitForTimeout(200);
    const sizedByFull = await sizes();
    const laidOutBefore = await layouts();
    r = await page.evaluate(() => {
      calState.posts.forEach(p => { p.video_status = 'Tweaks Needed'; p.status = computeOverallStatus(p); });
      const answer = _calRenderBody({ preserveScroll: true });
      void document.body.offsetHeight;
      return { answer, slow: window.__slow, replaced: window.__replaced().length, cards: document.querySelectorAll('#calStrip .cal-card').length, same: window.__live() === window.__full() };
    });
    const laidOut = (await layouts()) - laidOutBefore;
    expect(r.answer === true && r.replaced === r.cards && r.cards === N + 1, `every card is swapped the quick way (${r.replaced} of ${r.cards})`);
    expect(r.same, 'and the board reads as a full repaint would draw it');
    expect(laidOut <= 12, `the page is laid out a few times for the whole repaint, not once per card (${laidOut} layouts for ${r.cards} cards)`);
    const sizedBySwap = await sizes();
    expect(/\d+px\/hidden/.test(sizedBySwap) && sizedBySwap === sizedByFull, 'every caption box has the size a full repaint gives it');

    // Local status updates may use the previous card strings. A separate
    // incoming change and a shift of the next-post marker must still show.
    r = await page.evaluate(() => {
      const pick = calState.posts.find(p => p.id === 'c7');
      const other = calState.posts.find(p => p.id === 'c8');
      const draw = window._calRenderInlineCard, calls = [];
      window._calRenderInlineCard = function (p) { calls.push(p.id); return draw.apply(this, arguments); };
      try {
        pick.caption_status = 'Approved';
        pick.status = computeOverallStatus(pick);
        _calRenderBody({ preserveScroll: true, statusPost: pick });
        const drawn = calls.splice(0);
        const first = window.__live() === window.__full();
        other.caption_status = 'In Progress';
        _calRenderBody({ preserveScroll: true });
        const incoming = window.__live() === window.__full();
        pick.status = 'Posted';
        _calRenderBody({ preserveScroll: true, statusPost: pick });
        const current = document.querySelector('#calStrip .cal-card-current')?.dataset.pid;
        calState.cardStatusFilter = { mode: 'hide', picks: ['Posted'] };
        _calRenderBody({ preserveScroll: true, statusPost: pick });
        const filtered = !document.querySelector('#calStrip [data-pid="c7"]') && window.__live() === window.__full();
        return { drawn, first, incoming, current, filtered };
      } finally { window._calRenderInlineCard = draw; }
    });
    expect(r.drawn.join() === 'c7' && r.first, 'a local pick builds just its own card and matches a full repaint');
    expect(r.incoming, 'another card still updates on an independent refresh');
    expect(r.current === 'c8', 'posting also updates the next card marker');
    expect(r.filtered, 'a status filter still removes a matching card');

    // Collect the live inputs and Notes buttons once for each refresh.
    // A just-pasted video URL should count before its save finishes.
    r = await page.evaluate(() => {
      const card = document.querySelector('#calStrip .cal-card');
      const pid = card.dataset.pid, post = calState.posts.find(p => p.id === pid);
      const input = card.querySelector('[data-fld="asset_url"]');
      const before = input.value;
      input.value = 'https://f.io/fixture';
      const notes = card.querySelector('[data-comments-btn]');
      const old = document.querySelector;
      let reads = 0;
      document.querySelector = function (sel) {
        if (/^\.(cal-card\[data-pid|cal-foot-tweaks\[data-comments-wrap)/.test(sel)) reads++;
        return old.call(this, sel);
      };
      try {
        const t = document.createElement('template');
        t.innerHTML = renderCalOrganizer();
        const btn = t.content.querySelector('.cal-card .cal-cap-gen');
        _calRefreshAllCommentsBtns();
        const held = notes.isConnected;
        notes.textContent = 'An outdated label';
        _calRefreshAllCommentsBtns();
        return { reads, held, restored: !notes.isConnected && !!card.querySelector('[data-comments-btn]'),
          canGenerate: !btn.disabled && !btn.dataset.tip && !/f\.io|frame\.io/i.test(post.asset_url) };
      } finally { document.querySelector = old; input.value = before; }
    });
    expect(r.reads === 0, 'no separate page search for each card, URL or Notes button');
    expect(r.canGenerate, 'a video link that is still in the field counts for Generate');
    expect(r.held && r.restored, 'unchanged Notes buttons keep their place and changed ones refresh');

    // A new document handler per redraw kept every detached strip alive.
    // Count the handlers on the actual document instead of relying on GC.
    const debug = await ctx.newCDPSession(page);
    const doc = (await debug.send('Runtime.evaluate', { expression: 'document' })).result;
    const countEnds = async () => (await debug.send('DOMDebugger.getEventListeners', {
      objectId: doc.objectId, depth: 0,
    })).listeners.filter(l => l.type === 'dragend').length;
    const starts = await countEnds();
    await page.evaluate(() => { for (let i = 0; i < 3; i++) _calRenderBody(); });
    expect(await countEnds() === starts, 'replacing the Sheet does not accumulate document drag handlers');
    await debug.detach();
    expect(errors.length === 0, 'no page errors: ' + errors.join(' | '));
    await ctx.close();
    // The same local server and browser, fresh contexts. A fast repaint
    // must also keep the scroll, menus and unfinished fields on the page.
    await checkSheetNavigation(browser, origin);
    await require('./helpers/calendar-sheet-reorder.js')(browser, origin);
    await require('./helpers/calendar-sheet-selection.js')(browser, origin);
    await require('./helpers/calendar-sheet-archive.js')(browser, origin);
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error(`\n${failures.length} check(s) failed`); process.exit(1); }
  console.log(`calendar-sheet-quick-repaint-browser: ${checks} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
