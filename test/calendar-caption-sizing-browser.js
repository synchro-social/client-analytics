'use strict';
/*
 * Caption and notes boxes on the staff Calendar Sheet are sized together, not one at a time (owner, 2026-11-26: a
 * Sheet with about 118 cards froze for seconds on every redraw and on every drag). Sizing one box at a time made the
 * browser lay the whole page out once per box; now each redraw lets every box take its natural height, reads them
 * all, then sizes them all.
 *
 * A full redraw of 118 cards lays the page out a handful of times, not once per box; the boxes end up exactly as the
 * one-at-a-time way leaves them (heights, clipping, Show more); a caption pinned open keeps its open height and its
 * inner scroll place through a resize of every box; the hidden "Refreshing" pill's spinner does not keep turning out
 * of sight, and turns when the pill shows.
 * Fully offline, fictional client and cards.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet, cards } = require('../qa/calendar-scroll-perf/measure.js');

const failures = [];
let checks = 0;
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else { checks++; } }
const N = 118;
const BOXES = '#calStrip .cal-fld-cap, #calStrip .cal-fld-tweaks';
const snap = page => page.evaluate(sel => [...document.querySelectorAll(sel)].map(t => {
  const w = t.closest('.cal-cap-wrap'); const b = w && w.querySelector('.cal-cap-toggle');
  return [t.style.height, t.style.overflowY, w ? w.className : '', b ? b.hidden : null].join('|');
}), BOXES);

(async () => {
  const server = await serveStatic();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  try {
    // Captions of every length, some empty, so some boxes clip and some do not.
    const list = cards(N).map((c, i) => ({ ...c, caption: i % 5 === 0 ? '' : ('A line of caption text that wraps. '.repeat(1 + i % 9) + '\n\n#tag').trim() }));
    const { ctx, page, errors } = await openSheet(browser, origin, N, { cards: list, flags: {} });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Performance.enable');
    const layouts = async () => (await cdp.send('Performance.getMetrics')).metrics.find(m => m.name === 'LayoutCount').value;

    const boxes = await page.evaluate(sel => document.querySelectorAll(sel).length, BOXES);
    expect(boxes >= N, `the Sheet holds a caption box per card (${boxes})`);

    // A full redraw, with everything it sets off afterwards (the zoom pass, the resize watcher).
    let n0 = await layouts();
    await page.evaluate(() => { _calRenderBody(); void document.body.offsetHeight; });
    await page.waitForTimeout(800);
    const redraw = (await layouts()) - n0;
    expect(redraw <= 12, `a full redraw of ${N} cards lays the page out a handful of times, not once per box (${redraw})`);
    const together = await snap(page);

    // The one-at-a-time way, for comparison: the same result, at one or two layouts per box.
    n0 = await layouts();
    await page.evaluate(sel => { document.querySelectorAll(sel).forEach(t => _calRefreshCaption(t, false)); void document.body.offsetHeight; }, BOXES);
    const oneByOne = (await layouts()) - n0;
    const single = await snap(page);
    expect(JSON.stringify(together) === JSON.stringify(single), 'sized together, every box ends up exactly as sized one at a time');
    expect(oneByOne >= boxes, `(the one-at-a-time way really is one layout or more per box: ${oneByOne})`);
    const clipped = together.filter(x => /is-clamped/.test(x)).length;
    expect(clipped > 0 && clipped < boxes, `long captions clip and show Show more, short ones do not (${clipped} of ${boxes})`);
    const visible = await page.locator('#calStrip .cal-cap-toggle:visible').count();
    expect(visible === clipped, `only overflowing captions show an arrow (${visible} visible for ${clipped} long captions)`);
    const arrow = page.locator('#calStrip .cal-cap-toggle:visible').first();
    await arrow.click();
    expect(await arrow.getAttribute('aria-expanded') === 'true' && await arrow.textContent().then(s => s.includes('Show less')), 'the open caption announces the collapse action');
    await arrow.click();
    expect(await arrow.getAttribute('aria-expanded') === 'false' && await arrow.textContent().then(s => s.includes('Show more')), 'the closed caption announces the expand action');

    // A caption pinned open keeps its open height and its inner scroll place when every box is sized again.
    const pinned = await page.evaluate(() => {
      const ta = [...document.querySelectorAll('#calStrip textarea.cal-fld-cap')].find(t => t.closest('.cal-cap-wrap').classList.contains('is-clamped'));
      ta.value = Array.from({ length: 120 }, (_, i) => 'Line ' + i).join('\n');
      const wrap = ta.closest('.cal-cap-wrap'); wrap.classList.add('expanded'); _calRefreshCaption(ta, false);
      ta.scrollTop = 300;
      const before = { h: ta.style.height, top: ta.scrollTop, flow: ta.style.overflowY };
      _calAutosizeTextareas(document.getElementById('calStrip'));
      _calApplyZoom();
      return { before, after: { h: ta.style.height, top: ta.scrollTop, flow: ta.style.overflowY }, collapsed: _calCapCollapsedH(ta) };
    });
    expect(pinned.before.top > 0 && pinned.before.flow === 'auto', `(the pinned caption scrolls inside itself: ${JSON.stringify(pinned.before)})`);
    expect(pinned.after.h === pinned.before.h && parseFloat(pinned.after.h) > pinned.collapsed, `a pinned-open caption keeps its open height (${JSON.stringify(pinned)})`);
    expect(pinned.after.top === pinned.before.top, `a pinned-open caption keeps its inner scroll place (${pinned.before.top} then ${pinned.after.top})`);
    const resize = async height => {
      await page.setViewportSize({ width: 1440, height });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    };
    await resize(1000);
    const resized = await page.locator('#calStrip .cal-cap-wrap.expanded textarea').first().evaluate(t => ({
      height: t.offsetHeight, max: _calCapOpenMaxH(t), top: t.scrollTop,
    }));
    expect(resized.height === resized.max && resized.top === pinned.before.top, 'a pinned caption uses a taller window without losing the current line');

    // The hidden "Refreshing" pill: nothing animates out of sight; shown, its spinner turns.
    const spin = await page.evaluate(async () => {
      const pill = document.getElementById('calRefreshing');
      const running = () => document.getAnimations().filter(a => a.playState === 'running' && pill.contains(a.effect && a.effect.target)).length;
      const wasHidden = pill.hidden; pill.hidden = true; void pill.offsetWidth; const hidden = running();
      pill.hidden = false; void pill.offsetWidth; const shown = running();
      pill.hidden = wasHidden;
      return { hidden, shown };
    });
    expect(spin.hidden === 0, `the hidden Refreshing pill animates nothing (${spin.hidden})`);
    expect(spin.shown > 0, `the Refreshing pill's spinner turns when the pill shows (${spin.shown})`);

    // The same caption grows, scrolls and shrinks while typing. A steady
    // key should not have to collapse and rebuild the box to find its size.
    const editor = page.locator('#calStrip textarea.cal-fld-cap:not([readonly])').first();
    await editor.fill('Short');
    const read = () => editor.evaluate(t => {
      const btn = t.closest('.cal-cap-wrap').querySelector('.cal-cap-toggle');
      return {
        height: t.offsetHeight, min: _calCapCollapsedH(t), max: _calCapOpenMaxH(t),
        more: !btn.hidden, open: btn.getAttribute('aria-expanded') === 'true',
        scroll: t.scrollHeight - t.clientHeight, focused: t === document.activeElement,
      };
    });
    const short = await read();
    expect(short.height === short.min && !short.more && short.focused, 'a short edit stays at the resting height');
    await editor.fill('Line\n'.repeat(7) + 'Rest');
    const medium = await read();
    expect(medium.height > short.height && medium.open && medium.more, 'the caption grows and shows the collapse action');
    const long = 'Longer line\n'.repeat(60) + 'End';
    await editor.fill(long);
    const tall = await read();
    expect(tall.height === tall.max && tall.scroll > 100 && tall.focused, 'a long edit stops at the window limit');
    const steady = await editor.evaluate(t => {
      const observer = new MutationObserver(() => {});
      observer.observe(t.closest('.cal-cap-wrap'), { attributes: true, subtree: true, attributeFilter: ['style', 'aria-expanded'] });
      t.setRangeText('!', t.value.length, t.value.length, 'end');
      t.dispatchEvent(new InputEvent('input', { data: '!', inputType: 'insertText', bubbles: true }));
      const writes = observer.takeRecords().length;
      observer.disconnect();
      return { native: CSS.supports('field-sizing', 'content'), writes };
    });
    expect(!steady.native || steady.writes === 0, `typing in a full caption leaves its size and arrow alone (${steady.writes} writes)`);
    await editor.press('Control+a');
    await editor.press('Backspace');
    const empty = await read();
    expect(empty.height === short.height && !empty.more && empty.focused, 'clearing the text shrinks the same editor');
    await editor.press('Control+z');
    expect(await editor.inputValue() === long + '!' && (await read()).height === tall.height, 'Undo restores the long caption and size');
    await editor.press('Control+End');
    await resize(800);
    const end = await editor.evaluate(t => ({
      fits: Math.abs(t.getBoundingClientRect().bottom - (innerHeight - 24)) <= 1,
      tail: t.scrollHeight - t.clientHeight - t.scrollTop,
      caret: document.activeElement === t && t.selectionStart === t.value.length,
    }));
    expect(end.fits && end.tail < 20 && end.caret, 'the last line stays visible when the window gets shorter');
    await resize(1000);
    await editor.evaluate(t => {
      // Choose a line that is fully visible before the window shrinks.
      const style = getComputedStyle(t);
      const visible = (t.clientHeight - parseFloat(style.paddingTop)) / parseFloat(style.lineHeight);
      const at = 'Longer line\n'.repeat(Math.floor(visible) - 4).length;
      t.setSelectionRange(at, at);
      t.scrollTop = 0;
    });
    await resize(800);
    const beforeKey = await editor.evaluate(t => t.scrollTop);
    await editor.press('ArrowRight');
    const afterKey = await editor.evaluate(t => t.scrollTop);
    expect(beforeKey > 0 && Math.abs(beforeKey - afterKey) < 2, 'the next key in the middle of the caption does not jump after resizing');
    await resize(1000);
    await editor.press('Control+End');
    await editor.evaluate(t => { t.scrollTop = 0; });
    await resize(800);
    expect(await editor.evaluate(t => !t.scrollTop), 'resizing leaves the reader at the top after scrolling away from the cursor');
    await editor.press('Escape');
    const closed = await read();
    expect(!closed.focused && !closed.open && closed.more && closed.height === short.height, 'Escape returns to the resting height and Show more');

    expect(!errors.length, `no page error (${errors.join(' | ')})`);
    await ctx.close();
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error(`\n${failures.length} check(s) failed, ${checks} passed.`); process.exit(1); }
  console.log(`\ncalendar caption sizing: ${checks} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
