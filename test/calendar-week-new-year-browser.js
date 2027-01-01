'use strict';
/* A week across New Year names both years; any other week names one. */
require('./helpers/closed-browser');
const assert = require('assert');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');
(async () => {
  const S = await createEnv();
  try {
    const page = await S.newPage();
    await page.clock.setFixedTime(new Date('2027-01-01T12:00:00'));
    await page.setViewportSize({ width: 1024, height: 768 });
    await S.openCalendar(page);
    await page.getByRole('button', { name: 'Week', exact: true }).first().click(); await sleep(500);
    const title = () => page.locator('.cal-week-year').first().evaluate(el => el.parentElement.textContent.replace(/\s+/g, ' ').trim());
    assert.match(await title(), /^28 Dec 2026 – 3 Jan 2027( Nothing|$)/);
    await page.screenshot({ path: process.env.OUT || '/tmp/week-new-year.png', clip: { x: 0, y: 0, width: 1024, height: 320 } });
    await page.locator('[aria-label="Next week"]').first().click(); await sleep(500);
    assert.match(await title(), /^4 Jan – 10 Jan 2027( Nothing|$)/);
    console.log('ok - week title across New Year');
  } finally { await S.close(); }
})().catch(e => { console.error(e); process.exit(1); });
