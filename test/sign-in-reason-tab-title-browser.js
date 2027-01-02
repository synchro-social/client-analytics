'use strict';
/*
 * The sign-in box says why it appeared when a stored sign-in is refused, and a client link names its browser tab after
 * the calendar (1 Jan 2027). Real browser, every backend call answered locally, fictional names.
 */
require('./helpers/closed-browser');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const F = require('./fixtures/review-stage-fixture.js');

const failures = [];
const expect = (v, what) => { if (!v) failures.push(what); console.log((v ? 'ok   ' : 'FAIL ') + what); };
const WHY = 'Your sign-in no longer works. Sign in again, or ask an Admin.';

(async () => {
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port, browser = await chromium.launch();
  try {
    const client = await F.openClient(browser, origin, { flags: 'on', width: 1440 });
    await client.page.waitForFunction(() => / content calendar$/.test(document.title), null, { timeout: 30000 }).catch(() => {});
    const title = await client.page.title();
    expect(title === F.CLIENT + ' content calendar', 'the client tab names the calendar: ' + title);
    await client.ctx.close();

    const staff = await F.open(browser, origin, { stage: 'smm', staff: F.STAFF });
    await staff.page.route(/key-verify/, r => r.request().method() === 'OPTIONS' ? r.fallback()
      : r.fulfill({ status: 401, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: '{"ok":false}' }));
    await staff.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
    const intro = staff.page.locator('#staffIdentityIntro');
    await intro.waitFor({ timeout: 30000 });
    const said = (await intro.innerText()).trim();
    expect(said === WHY, 'a refused sign-in is explained: ' + said);
    await staff.ctx.close();
  } finally { await browser.close(); server.close(); }
  console.log(failures.length ? failures.length + ' FAILED' : 'all passed');
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
