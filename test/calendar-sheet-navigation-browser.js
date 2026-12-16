'use strict';
/* Changing the size or the view while scrolled.
   Real Chromium events, local staff gate, fictional cards, all replies mocked. */
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet } = require('../qa/calendar-scroll-perf/measure.js');

(async () => {
  const server = await serveStatic();
  const browser = await chromium.launch();
  try {
    const { page, errors } = await openSheet(browser, 'http://127.0.0.1:' + server.address().port, 36, {
      width: 1280, height: 800, flags: { sheet_fit_v1: { all: true } },
    });
    const settle = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    // Leave and return before the old 200 ms scroll timer could fire.
    const offset = await page.evaluate(async () => {
      const strip = document.getElementById('calStrip');
      await new Promise(r => { strip.addEventListener('scroll', r, { once: true }); strip.scrollLeft = 3132; });
      const left = strip.scrollLeft;
      onCalViewChange('month');
      onCalViewChange('organizer');
      return left;
    });
    await settle();
    const scroll = () => page.locator('#calStrip').evaluate(el => el.scrollLeft);
    assert.equal(await scroll(), offset, 'return to the same position on the Sheet');
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => _calGetSavedScroll(calClientSlug(calState.client))), offset, 'detached strip cannot overwrite position');

    // A resize should keep the same card under the middle of the window.
    const center = () => page.evaluate(() => [...document.querySelectorAll('#calStrip .cal-card')].find(c => {
      const r = c.getBoundingClientRect();
      return r.left <= innerWidth / 2 && r.right >= innerWidth / 2;
    })?.dataset.pid);
    const here = await center();
    assert(here, 'middle of the strip has a card');
    for (const id of ['Out', 'Out', 'In', 'In', 'In', 'Out']) {
      await page.locator('#calZoom' + id).click();
      await settle();
      assert.equal(await center(), here, 'zoom keeps the same card in view');
    }
    await page.locator('#calStrip').evaluate(strip => { strip.scrollLeft = 0; });
    await settle();
    await page.locator('#calZoomOut').click();
    assert.equal(await scroll(), 0, 'the first card stays on the left edge');
    await page.locator('#calZoomIn').click();

    // A different client cannot inherit a queued scroll. Read before
    // and after the debounce to cover both immediate return and reload.
    const pos = await page.evaluate(async () => {
      const strip = document.getElementById('calStrip');
      const original = calClientSlug(calState.client), other = 'Another example';
      localStorage.setItem('syncview_cal_scroll_' + calClientSlug(other), '143');
      await new Promise(r => { strip.addEventListener('scroll', r, { once: true }); strip.scrollLeft = 2345; });
      onCalClientChange(other);
      const read = () => [original, calClientSlug(other)].map(_calGetSavedScroll);
      const fast = read();
      await new Promise(r => setTimeout(r, 500));
      return [fast, read(), document.getElementById('calStrip').scrollLeft];
    });
    assert.deepEqual(pos, [[2345, 143], [2345, 143], 143], 'a delayed scroll belongs to the original client');
    assert.deepEqual(errors, []);
    console.log('Calendar Sheet navigation passed');
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
