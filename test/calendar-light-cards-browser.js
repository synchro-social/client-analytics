'use strict';
/*
 * Light cards on the staff Calendar Sheet, behind the runtime switch cal_light_cards_v1 (owner, 2026-11-25: sideways
 * scrolling lags on a Sheet with many cards). A card nobody is using rests: its real body stays in the page, hidden,
 * and a light read-only copy stands in its place. It wakes when the pointer moves onto it or the keyboard reaches it.
 *
 * Switch on: every plain card rests and is exactly as tall as before; moving the pointer onto a card wakes it and
 * the real fields take typing; moving on puts it back to rest with the new text showing; Tab reaches a resting card
 * and lands in its title; a change made to a resting card behind the scenes shows on its copy; a wheel scroll under
 * a still pointer wakes nothing; a card with a failed save never rests; select mode rests nothing.
 * Switch off (missing, or someone else named): no card rests and no copy exists.
 * Fully offline, fictional client and cards. Speed is measured by qa/calendar-scroll-perf/measure.js, not here.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet } = require('../qa/calendar-scroll-perf/measure.js');

const failures = [];
let checks = 0;
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else { checks++; } }
const settle = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 80)))));
const state = page => page.evaluate(() => {
  const cards = [...document.querySelectorAll('#calStrip .cal-card[data-pid]')];
  return { cards: cards.length, resting: cards.filter(c => c.classList.contains('is-rest')).length, copies: document.querySelectorAll('#calStrip .cal-card-rest').length,
    heights: cards.map(c => c.offsetHeight), awake: cards.filter(c => !c.classList.contains('is-rest')).map(c => c.dataset.pid) };
});
// The pointer leaves the cards but stays on the Sheet: the gap just left of the first card.
const park = async page => {
  const g = await page.evaluate(() => { const r = document.querySelector('#calStrip .cal-card').getBoundingClientRect(); const s = document.getElementById('calStrip').getBoundingClientRect(); return { x: Math.max(s.left + 1, r.left - 3), y: r.top + 300 }; });
  await page.mouse.move(g.x, g.y + 5); await page.mouse.move(g.x, g.y);
};
const centre = (page, pid, part) => page.evaluate(([id, sel]) => {
  const el = document.querySelector(`#calStrip .cal-card[data-pid="${id}"] ${sel}`); const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}, [pid, part]);

(async () => {
  const server = await serveStatic();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  try {
    // Switch off, and switch on for somebody else: today's page.
    let heightsOff = null;
    for (const [label, flags] of [['no switch row', {}], ['someone else named', { cal_light_cards_v1: { staff: ['somebody-else'] } }]]) {
      const { ctx, page, errors } = await openSheet(browser, origin, 9, { flags });
      await settle(page);
      const s = await state(page);
      expect(s.cards === 9 && s.resting === 0 && s.copies === 0, `${label}: no card rests and no copy exists (${JSON.stringify(s)})`);
      expect(!errors.length, `${label}: no page error (${errors.join(' | ')})`);
      heightsOff = s.heights;
      await ctx.close();
    }

    const { ctx, page, errors } = await openSheet(browser, origin, 9, { flags: { cal_light_cards_v1: { all: true } } });
    await park(page);
    await settle(page);
    let s = await state(page);
    expect(s.resting === 9 && s.copies === 9, `on: every plain card rests (${JSON.stringify(s)})`);
    expect(JSON.stringify(s.heights) === JSON.stringify(heightsOff), `on: every card is as tall as with the switch off (${s.heights} vs ${heightsOff})`);
    const copyText = pid => page.evaluate(id => document.querySelector(`#calStrip .cal-card[data-pid="${id}"] > .cal-card-rest`).textContent, pid);
    expect(/Test card 2/.test(await copyText('c2')) && /A test caption/.test(await copyText('c2')) && /Approved/.test(await copyText('c2')), 'on: the copy shows the title, the caption and the statuses');
    expect(await page.evaluate(() => !document.querySelector('#calStrip .cal-card-rest [data-pid], #calStrip .cal-card-rest input, #calStrip .cal-card-rest textarea, #calStrip .cal-card-rest button, #calStrip .cal-card-rest [onclick]')),
      'on: a copy holds no field, no button and nothing a save could mistake for the real card');

    // Kept in sight on a resting card (owner, 2026-11-25): "Set all to", the Notes button with its count, and the urgent
    // ping beside a status. The copy shows whatever the real card shows there, and nothing in it can be pressed.
    expect(/Set all to/i.test(await copyText('c2')) && /Notes/.test(await copyText('c2')), 'on: the copy shows "Set all to" and the Notes button');
    await page.evaluate(() => {
      const body = document.querySelector('#calStrip .cal-card[data-pid="c8"] > .cal-card-body');
      const wrap = body.querySelector('.cal-fld-substatus-wrap.cal-comp-caption');
      wrap.insertAdjacentHTML('beforeend', '<button type="button" class="cal-urgent-btn" data-urgent-pid="c8" onclick="void 0" style="position:absolute;right:0;top:0">Ping</button>');
      body.querySelector('.cal-comments-btn').insertAdjacentHTML('beforeend', '<span class="cal-comments-count" style="position:absolute">3</span>');
    });
    await settle(page);
    expect(await page.evaluate(() => { const r = document.querySelector('#calStrip .cal-card[data-pid="c8"] > .cal-card-rest'); const u = r && r.querySelector('.cal-urgent-btn'); return !!u && u.tagName === 'SPAN' && !u.hasAttribute('onclick') && !u.hasAttribute('data-urgent-pid') && /3/.test(r.querySelector('.cal-comments-btn').textContent); }),
      'on: an urgent ping and a notes count on the real card show on its copy, as plain pieces');
    expect(await page.evaluate(() => !document.querySelector('#calStrip .cal-card-rest [data-pid], #calStrip .cal-card-rest [data-urgent-pid], #calStrip .cal-card-rest button, #calStrip .cal-card-rest [onclick], #calStrip .cal-card-rest [onpointerenter]')),
      'on: with those in sight a copy still holds no button and no handler');

    // The pointer moves onto a card: it wakes, and only it.
    let at = await centre(page, 'c2', '.cal-card-rest');
    await page.mouse.move(at.x - 30, at.y - 30); await page.mouse.move(at.x, at.y, { steps: 3 });
    await settle(page);
    s = await state(page);
    expect(s.awake.join() === 'c2', `pointer on card 2: only card 2 is awake (${s.awake})`);
    expect(JSON.stringify(s.heights) === JSON.stringify(heightsOff), 'pointer on card 2: no card changed height');
    // Typing goes to the real field and reaches the card's data.
    await page.click('#calStrip .cal-card[data-pid="c2"] input.cal-fld-name');
    await page.keyboard.press('End'); await page.keyboard.type(' edited');
    expect(await page.evaluate(() => calState.posts.find(p => p.id === 'c2').name) === 'Test card 2 edited', 'typing in the woken card reaches the card\'s data');
    // With the caret in it the card stays awake even when the pointer leaves.
    at = await centre(page, 'c4', '.cal-card-rest');
    await page.mouse.move(at.x, at.y, { steps: 3 });
    await settle(page);
    s = await state(page);
    expect(s.awake.includes('c2') && s.awake.includes('c4'), `the card being typed in stays awake when the pointer moves to card 4 (${s.awake})`);
    // Focus leaves and the pointer is elsewhere. This offline page cannot save, so the card now shows "Save failed":
    // a card with something to say never rests.
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await park(page);
    await page.waitForSelector('#calStrip .cal-card[data-pid="c2"] .cal-card-saving.is-error', { timeout: 10000 }).catch(() => {});
    await settle(page);
    s = await state(page);
    expect(s.awake.join() === 'c2', `the card whose save failed stays whole, the others rest (${s.awake})`);
    await page.evaluate(() => { const p = calState.posts.find(x => x.id === 'c2'); delete p._saveError; delete p._writeUiRetrySourceAt; _calRenderBody(); });
    await settle(page);
    s = await state(page);
    expect(s.resting === 9, `once the failed save is cleared every card rests again (${s.awake})`);
    expect(/Test card 2 edited/.test(await copyText('c2')), 'the rested card\'s copy shows the edited title');
    // Woken by the pointer, changed, left: the copy made on leaving shows what the field holds now.
    at = await centre(page, 'c3', '.cal-card-rest');
    await page.mouse.move(at.x - 20, at.y, { steps: 2 }); await page.mouse.move(at.x, at.y, { steps: 2 });
    await page.evaluate(() => { document.querySelector('#calStrip .cal-card[data-pid="c3"] textarea.cal-fld-cap').value = 'Rewritten while awake'; });
    await park(page);
    await settle(page);
    s = await state(page);
    expect(s.resting === 9 && /Rewritten while awake/.test(await copyText('c3')), `a card left by the pointer rests with what its fields hold now (${s.awake})`);

    // A change made behind the scenes to a resting card shows on its copy.
    await page.evaluate(() => { const i = document.querySelector('#calStrip .cal-card[data-pid="c1"] input.cal-fld-cta'); i.value = 'Changed behind'; i.setAttribute('data-touched', '1'); });
    await settle(page);
    expect(/Changed behind/.test(await copyText('c1')), 'a change to a resting card\'s real body shows on its copy');

    // A background repaint that replaces a card: the new card rests too.
    await page.evaluate(() => { calState.posts.find(p => p.id === 'c5').cta = 'From a repaint'; _calRenderBody({ preserveScroll: true }); });
    await settle(page);
    s = await state(page);
    expect(s.resting === 9 && /From a repaint/.test(await copyText('c5')), `after a background repaint every card rests and shows the news (${s.awake})`);

    // The keyboard reaches a resting card: it wakes with the caret in its title.
    await page.evaluate(() => document.querySelector('#calStrip .cal-card[data-pid="c1"] > .cal-card-rest').focus());
    await settle(page);
    expect(await page.evaluate(() => { const a = document.activeElement; return !!a && a.matches('input.cal-fld-name') && a.dataset.pid === 'c1'; }), 'keyboard focus on a resting card lands in its title');
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await settle(page);

    // A wheel scroll under a still pointer wakes nothing.
    at = await centre(page, 'c2', '.cal-card-rest');
    await park(page); await settle(page);
    const before = (await state(page)).awake.join();
    await page.evaluate(() => { document.getElementById('calStrip').scrollLeft = 600; });
    await page.evaluate(() => document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, movementX: 0, movementY: 0 })));
    await settle(page);
    s = await state(page);
    expect(s.awake.join() === before && await page.evaluate(() => !!document.querySelector('#calStrip .cal-card.is-rest:hover')), `a scroll that brings a resting card under a still pointer wakes nothing (${before} -> ${s.awake})`);
    await page.evaluate(() => { _calRenderBody(); });
    await settle(page);

    // A card with a failed save shows its Retry button and never rests.
    await page.evaluate(() => { calState.posts.find(p => p.id === 'c6')._saveError = 'Save failed'; _calRenderBody({ preserveScroll: true }); });
    await settle(page);
    s = await state(page);
    expect(s.awake.join() === 'c6', `a card with a failed save stays whole (${s.awake})`);

    // Select mode: nothing rests.
    await page.evaluate(() => { _calToggleSelectMode(); });
    await settle(page);
    s = await state(page);
    expect(s.resting === 0 && s.copies === 0, `select mode: no card rests (${JSON.stringify({ r: s.resting, c: s.copies })})`);
    expect(!errors.length, `on: no page error (${errors.join(' | ')})`);
    await ctx.close();
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error(`\n${failures.length} check(s) failed, ${checks} passed.`); process.exit(1); }
  console.log(`\ncalendar light cards: ${checks} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
