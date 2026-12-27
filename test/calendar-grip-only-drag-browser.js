'use strict';
require('./helpers/closed-browser');
/* A calendar card moves only when it is picked up by its grip. Click-dragging across the title, the call to
   action or any other text selects it and leaves the card where it is; the grip still carries the card; and a
   picture inside the card cannot carry it either. Runs the real code from the fragments in a bare page. */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { extractFunction } = require('./helpers/extract-function.js');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'src/index', f), 'utf8');
const s180 = read('180-calendar-native-post-media.js.part');
const s170 = read('170-calendar-links-status.js.part');
const start = s180.indexOf('(function setupGripOnlyCardDrag()');
const end = s180.indexOf('})();', start) + 5;
if (start < 0) { console.error('FAIL  the grip-only drag block is missing'); process.exit(1); }
const iife = s180.slice(start, end);
const fns = ['_calSheetDragPreview', '_calDragSlot', '_calPlaceDragged', '_calWireDragPlacement', '_calWireDragEdgeScroll', '_calWireDragOnCard']
  .map(n => extractFunction(s180, n)).concat([extractFunction(s170, '_calCaptionDragLock')]).join('\n');
let failures = 0;
function ok(c, m) { if (c) console.log('  ok  ' + m); else { failures++; console.error('FAIL  ' + m); } }
const card = i => `<div class="cal-card" draggable="true" data-pid="${i}"><span class="cal-card-grip" style="display:inline-block;width:24px;height:24px;background:#999"><svg width="12" height="12"></svg></span>
  <div class="t">Title of card ${i} goes here</div><div class="cta">Call to action text for ${i}</div>
  <img alt="" width="40" height="40" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="><textarea rows="1" onfocus="_calCaptionDragLock(this,true)" onblur="_calCaptionDragLock(this,false)"></textarea></div>`;
const html = `<!doctype html><style>
#calStrip{display:flex;gap:40px;overflow-x:auto;width:900px;padding:10px;border:1px solid #000}
.cal-card{flex:0 0 200px;height:160px;background:#ddd}.cal-card.dragging{opacity:.45}</style>
<div id="calStrip">${['a','b','c','d'].map(card).join('')}</div>`;
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1000, height: 400 } });
  await page.setContent(html);
  await page.evaluate(`let _calDragPlace = null; let _calDragDropped = false; const _calRenderBody = () => {};
    ${iife}
    ${fns}
    const strip = document.getElementById('calStrip');
    strip.addEventListener('drop', () => { _calDragDropped = true; });
    _calWireDragPlacement(strip);
    strip.querySelectorAll('.cal-card').forEach(_calWireDragOnCard);
    window.order = () => Array.from(strip.children).map(c => c.dataset.pid).join('');
    window.attr = id => document.querySelector('[data-pid=' + id + ']').getAttribute('draggable');`);
  const box = async sel => page.locator(sel).first().boundingBox();
  // 1. press on the call to action and drag across to the next cards: text is selected, no card moves
  const cta = await box('[data-pid=a] .cta'), cd = await box('[data-pid=d]');
  await page.mouse.move(cta.x + 150, cta.y + 8); await page.mouse.down();
  ok(await page.evaluate('attr("a")') === 'false', 'pressing on text switches the card off while the button is down');
  await page.mouse.move(cta.x + 40, cta.y + 8, { steps: 5 });
  const picked = await page.evaluate('String(getSelection())');
  ok(picked.length > 3, 'the text under the pointer gets selected');
  await page.mouse.move(cd.x + 30, cta.y + 8, { steps: 8 });
  await page.waitForTimeout(80);
  ok(await page.evaluate('order()') === 'abcd', 'dragging across text moves no card (' + await page.evaluate('order()') + ')');
  await page.mouse.up();
  ok(await page.evaluate('attr("a")') === 'true', 'the card can be picked up by its grip again once the button is up');
  // 2. the same on the title
  await page.evaluate('getSelection().removeAllRanges()');
  const ti = await box('[data-pid=b] .t');
  await page.mouse.move(ti.x + 150, ti.y + 6); await page.mouse.down();
  await page.mouse.move(ti.x + 10, ti.y + 6, { steps: 5 });
  await page.mouse.move(ti.x + 10, ti.y + 60, { steps: 5 });
  await page.waitForTimeout(60); await page.mouse.up();
  ok(await page.evaluate('order()') === 'abcd', 'dragging across the title moves no card');
  // 3. a picture inside the card cannot carry it
  const im = await box('[data-pid=a] img'); const dd = await box('[data-pid=d]');
  await page.mouse.move(im.x + 10, im.y + 10); await page.mouse.down();
  await page.mouse.move(im.x + 60, im.y + 10, { steps: 4 });
  await page.mouse.move(dd.x + 100, im.y + 10, { steps: 8 });
  await page.waitForTimeout(80); await page.mouse.up(); await page.waitForTimeout(60);
  ok(await page.evaluate('order()') === 'abcd', 'dragging a picture does not move the card');
  // 4. the grip carries the card
  const gr = await box('[data-pid=a] .cal-card-grip'); const d2 = await box('[data-pid=c]');
  await page.mouse.move(gr.x + 10, gr.y + 10); await page.mouse.down();
  await page.mouse.move(gr.x + 70, gr.y + 10, { steps: 4 });
  const c3 = await box('[data-pid=c]'), d3 = await box('[data-pid=d]');
  await page.mouse.move((c3.x + c3.width + d3.x) / 2, gr.y + 10, { steps: 10 });
  await page.waitForTimeout(100);
  const mid = await page.evaluate('order()');
  await page.mouse.up(); await page.waitForTimeout(80);
  ok(mid !== 'abcd', 'dragging by the grip moves the card (' + mid + ')');
  ok(await page.evaluate('order()') !== 'abcd', 'and a drop keeps the new order (' + await page.evaluate('order()') + ')');
  // 5. the caption's own lock still works, and gives back the right value
  await page.evaluate('document.getElementById("calStrip").insertBefore(document.querySelector("[data-pid=a]"), document.getElementById("calStrip").firstChild)');
  const ta = await box('[data-pid=a] textarea');
  await page.mouse.click(ta.x + 10, ta.y + 5);
  ok(await page.evaluate('attr("a")') === 'false', 'a focused caption keeps its card still after the click ends');
  await page.mouse.click(cta.x + 400, 380);
  await page.evaluate('document.activeElement && document.activeElement.blur()');
  ok(await page.evaluate('attr("a")') === 'true', 'and the card is draggable again after the caption loses focus');
  // 6. a card that is not draggable stays that way
  await page.evaluate('document.querySelector("[data-pid=d]").setAttribute("draggable","false")');
  const t4 = await box('[data-pid=d] .t'); await page.mouse.click(t4.x + 5, t4.y + 5);
  ok(await page.evaluate('attr("d")') === 'false', 'a card that cannot be reordered stays that way');
  await browser.close();
  if (failures) { console.error(failures + ' failed'); process.exit(1); }
  console.log('calendar-grip-only-drag-browser: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });
