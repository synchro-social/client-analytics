'use strict';
require('./helpers/closed-browser');
/* The organizer strip's drag: hovering the GAP between two cards proposes the slot at once, a release in a
   gap is a drop, Escape puts the cards back without a redraw, and the edge scroll speed does not depend on
   the frame rate (huddle, 30 Nov). Runs the real functions extracted from the fragment in a bare page. */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { extractFunction } = require('./helpers/extract-function.js');
const src = fs.readFileSync(path.join(__dirname, '..', 'src/index/180-calendar-native-post-media.js.part'), 'utf8');
let failures = 0;
function ok(c, m) { if (c) console.log('  ok  ' + m); else { failures++; console.error('FAIL  ' + m); } }
const fns = ['_calSheetDragPreview', '_calDragSlot', '_calPlaceDragged', '_calWireDragPlacement', '_calWireDragEdgeScroll', '_calWireDragOnCard']
  .map(n => extractFunction(src, n)).join('\n');
const html = `<!doctype html><style>
#calStrip{display:flex;gap:40px;overflow-x:auto;width:900px;padding:10px;border:1px solid #000}
.cal-card{flex:0 0 200px;height:120px;background:#ddd}.cal-card.dragging{opacity:.45}</style>
<div id="calStrip">${['a','b','c','d','e','f','g'].map(i => `<div class="cal-card" draggable="true" data-pid="${i}">${i}</div>`).join('')}</div>`;
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1000, height: 400 } });
  await page.setContent(html);
  await page.evaluate(`let _calDragPlace = null; let _calDragDropped = false; const _calRenderBody = () => { window.__redraws = (window.__redraws||0)+1; };
    ${fns}
    const strip = document.getElementById('calStrip');
    window.__drops = 0; strip.addEventListener('drop', () => { _calDragDropped = true; window.__drops++; });
    _calWireDragPlacement(strip); _calWireDragEdgeScroll(strip);
    strip.querySelectorAll('.cal-card').forEach(_calWireDragOnCard);
    window.order = () => Array.from(strip.children).map(c => c.dataset.pid).join('');`);
  const box = async id => page.locator(`[data-pid=${id}]`).boundingBox();
  // 1. drag a over the GAP between c and d, release there
  let a = await box('a'), c = await box('c'), d = await box('d');
  const gapX = (c.x + c.width + d.x) / 2, y = a.y + 60;
  await page.mouse.move(a.x + 50, y); await page.mouse.down();
  await page.mouse.move(a.x + 120, y, { steps: 4 });
  await page.mouse.move(gapX, y, { steps: 6 });
  await page.waitForTimeout(80);
  ok(await page.evaluate('order()') === 'bcadefg', 'hovering the gap between c and d proposes the slot right away (' + await page.evaluate('order()') + ')');
  await page.mouse.up();
  await page.waitForTimeout(80);
  ok(await page.evaluate('window.__drops') === 1, 'a release in the gap counts as a drop');
  ok(await page.evaluate('order()') === 'bcadefg', 'and the order stays');
  // 2. Escape puts the cards back without a redraw
  await page.evaluate('window.__redraws = 0');
  let b = await box('b'); const e = await box('e');
  await page.mouse.move(b.x + 50, y); await page.mouse.down();
  await page.mouse.move(b.x + 120, y, { steps: 4 });
  await page.mouse.move(e.x + 150, y, { steps: 8 });
  await page.waitForTimeout(80);
  const moved = await page.evaluate('order()');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.waitForTimeout(150);
  ok(moved !== 'bcadefg', 'the drag moved the card on screen (' + moved + ')');
  ok(await page.evaluate('order()') === 'bcadefg', 'Escape restores the order from before the drag (' + await page.evaluate('order()') + ')');
  ok(await page.evaluate('window.__redraws') === 0, 'without redrawing the board');
  // WebKit may report "move" on dragend after a card was released
  // outside the strip. No drop event means the order never went out.
  const cancelled = await page.evaluate(() => {
    const strip = document.getElementById('calStrip');
    const card = strip.firstElementChild;
    const move = new DataTransfer();
    card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: move }));
    strip.insertBefore(card, strip.children[3]);
    const proposed = window.order();
    // Chromium resets synthetic transfers to "none" on dispatch.
    const end = new Event('dragend', { bubbles: true });
    Object.defineProperty(end, 'dataTransfer', { value: { dropEffect: 'move' } });
    card.dispatchEvent(end);
    return { proposed, atEnd: window.order(), effect: end.dataTransfer.dropEffect, drops: window.__drops, paints: window.__redraws };
  });
  ok(cancelled.effect === 'move' && cancelled.proposed !== 'bcadefg' && cancelled.atEnd === 'bcadefg' &&
    cancelled.drops === 1 && !cancelled.paints, 'a move without a drop also restores the cards in place');
  // 3. holding at the right edge scrolls steadily, in pixels per second
  await page.evaluate('document.getElementById("calStrip").scrollLeft = 0');
  const f = await box('b'); const st = await page.locator('#calStrip').boundingBox();
  await page.mouse.move(f.x + 20, y); await page.mouse.down();
  await page.mouse.move(f.x + 60, y, { steps: 3 });
  await page.mouse.move(st.x + st.width - 20, y, { steps: 6 });
  const t0 = await page.evaluate('document.getElementById("calStrip").scrollLeft');
  for (let i = 0; i < 8; i++) { await page.mouse.move(st.x + st.width - 20 - (i % 2), y); await page.waitForTimeout(100); }
  const t1 = await page.evaluate('document.getElementById("calStrip").scrollLeft');
  await page.keyboard.press('Escape'); await page.mouse.up();
  ok(t1 - t0 > 150 && t1 - t0 < 1400, 'the edge scroll moves the strip at a steady pace (' + Math.round(t1 - t0) + ' px in 0.8 s)');
  // No animation frame between the last pointer move and the drop.
  const quick = await page.evaluate(({ gapX, y }) => {
    const strip = document.getElementById('calStrip');
    for (const id of 'abcdefg') strip.appendChild(strip.querySelector('[data-pid="' + id + '"]'));
    strip.scrollLeft = 0;
    const card = strip.firstElementChild;
    const drag = { clientX: gapX, clientY: y, bubbles: true, cancelable: true, dataTransfer: new DataTransfer() };
    card.dispatchEvent(new DragEvent('dragstart', drag));
    strip.dispatchEvent(new DragEvent('dragover', drag));
    strip.dispatchEvent(new DragEvent('drop', drag));
    card.dispatchEvent(new DragEvent('dragend', drag));
    return window.order();
  }, { gapX, y });
  ok(quick === 'bcadefg', 'a release before the next frame uses the final gap (' + quick + ')');
  await browser.close();
  if (failures) { console.error(failures + ' failed'); process.exit(1); }
  console.log('calendar-strip-drag-browser: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });
