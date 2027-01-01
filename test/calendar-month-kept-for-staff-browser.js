'use strict';
/*
 * THE MONTH A TEAM MEMBER WENT TO IS STILL THERE (1 Jan 2027). Counting the clicks: going to next month, looking at
 * another page and coming back opened this month again. The team now keeps it for the visit, as the client link
 * already did. Real browser, fully offline, the review stage fixture (fictional names).
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { open, CLIENT, STAFF, sleep } = require('./fixtures/review-stage-fixture.js');

const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    const t = await open(browser, origin, { stage: 'smm', staff: STAFF });
    const start = async () => {
      await t.page.waitForFunction(() => typeof navTo === 'function');
      await t.page.evaluate(name => { _syncviewStaffIdentityVerified = true; wlMergeClientsFromSheet([name]); _calSavePins([name]); calState.client = name; navTo('calendar'); }, CLIENT);
      await t.page.locator('#calView .cal-view-btn').first().waitFor({ timeout: 30000 });
      await sleep(900);
    };
    const month = () => t.page.evaluate(() => calState.monthCursor);
    await t.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
    await start();
    await t.page.evaluate(() => onCalViewChange('month'));
    await sleep(500);
    const now = await month();
    await t.page.evaluate(() => calMonthShift(1));
    await sleep(500);
    const next = await month();
    expect(next > now, 'the arrow went to next month (' + now + ' to ' + next + ')');
    await t.page.evaluate(() => navTo('templates'));
    await sleep(900);
    await t.page.evaluate(() => navTo('calendar'));
    await sleep(900);
    expect(await month() === next, 'it is still there after another page (' + await month() + ')');
    await t.page.reload({ waitUntil: 'domcontentloaded' });
    await start();
    expect(await month() === next, 'and after a refresh (' + await month() + ')');
    expect(!t.errors.length, 'no page errors: ' + t.errors.join(' | '));
    await t.ctx.close();
  } finally { await browser.close(); server.close(); }
  if (failures.length) process.exit(1);
  console.log('calendar-month-kept-for-staff-browser: all checks passed');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
