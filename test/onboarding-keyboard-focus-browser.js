'use strict';
/* onboarding-keyboard-focus-browser.js -- the onboarding form used with the keyboard. Fully offline.
 *   1  The answer chips and the on/off switches show a ring when Tab reaches them. */
require('./helpers/closed-browser');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet } = require('../qa/calendar-scroll-perf/measure.js');

let failures = 0;
const ok = (value, message) => { if (value) console.log('  ok  ' + message); else { failures++; console.error('FAIL  ' + message); } };

(async () => {
  const server = await serveStatic(), browser = await chromium.launch();
  try {
    const { page, errors } = await openSheet(browser, `http://127.0.0.1:${server.address().port}`, 3, {});
    // The class the form's own address puts on the page: it carries the form's colours.
    await page.evaluate(() => { document.body.classList.add('onboarding-mode'); navTo('onboarding'); });
    await page.waitForSelector('.ob-pill-opt input', { state: 'attached', timeout: 30000 });
    const seen = {};
    for (let i = 0; i < 200 && !(seen.chip && seen.switch); i++) {
      await page.keyboard.press('Tab');
      const at = await page.evaluate(async () => {
        const e = document.activeElement;
        const kind = e?.closest?.('.ob-pill-opt') ? 'chip' : e?.closest?.('.ob-switch') ? 'switch' : null;
        if (!kind) return null;
        const drawn = kind === 'chip' ? e.closest('.ob-pill-opt') : e.nextElementSibling;
        await new Promise(done => setTimeout(done, 300)); // the chip fades its look in
        const s = getComputedStyle(drawn);
        return { kind, ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2 };
      });
      if (at && !(at.kind in seen)) seen[at.kind] = at.ring;
    }
    ok(seen.chip === true, '1: an answer chip shows where the keyboard is (' + seen.chip + ')');
    ok(seen.switch === true, '1: a switch shows where the keyboard is (' + seen.switch + ')');
    ok(!errors.length, 'no page errors ' + JSON.stringify(errors));
  } catch (e) { ok(false, 'stopped: ' + String(e.message || e).slice(0, 400)); }
  finally { await browser.close(); server.close(); }
  if (failures) process.exit(1);
})();
