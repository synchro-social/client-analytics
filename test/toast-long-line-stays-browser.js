'use strict';
/*
 * A LONG LINE STAYS LONG ENOUGH TO READ (1 Jan 2027). Every note without its own time left after 3.2 seconds, the
 * long ones too. Real browser, fully offline.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');

const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.route('**/*', r => r.request().url().startsWith(origin) ? r.continue() : r.abort());
    await page.clock.install();
    await page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof showToast === 'function');
    const shows = () => page.evaluate(() => !!document.querySelector('.sv-toast.show'));
    const say = async (words, wait) => {
      await page.evaluate(w => showToast(w), words);
      await page.clock.runFor(wait);
      return shows();
    };
    const long = 'You are offline. What you changed is kept here and goes as soon as you are back.';
    expect(await say(long, 4800), 'a long line is still there after almost five seconds');
    await page.clock.runFor(1500);
    expect(!await shows(), 'and then leaves');
    expect(await say('Link copied', 2800), 'a short one is there as before');
    await page.clock.runFor(1000);
    expect(!await shows(), 'and leaves as before');
  } finally { await browser.close(); server.close(); }
  if (failures.length) process.exit(1);
  console.log('toast-long-line-stays-browser: all checks passed');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
