'use strict';
// A client's templates opened by its address: the top chip and "Back to calendar" follow that client, not the last one.
require('./helpers/closed-browser');
const assert = require('node:assert/strict');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');

(async () => {
  const S = await createEnv();
  try {
    const page = await S.newPage();
    await S.openCalendar(page);
    await page.evaluate(() => localStorage.setItem('syncview_shared_client', 'otherfixture'));
    const origin = new URL(page.url()).origin;
    await page.goto(origin + '/index.html?x=1#templates/fixtureclient', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof svSharedClientGet === 'function' && typeof currentNav !== 'undefined' && currentNav === 'templates', null, { timeout: 30000 });
    await sleep(2000);
    assert.equal(await page.evaluate(() => _templatesSelected), 'fixtureclient', 'the address opens that client');
    assert.equal(await page.evaluate(() => svSharedClientGet()), 'fixtureclient', 'the top chip and Back to calendar follow the client on screen');
    console.log('PASS: templates opened directly on a client make it the current client');
  } finally { await S.close(); }
})().catch(e => { console.error(e); process.exit(1); });
