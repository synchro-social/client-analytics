'use strict';
/*
 * THE CLIENT TEMPLATES PAGE: PLAIN LABELS, SQUARE TAGS (1 Jan 2027). The video look read "Hook-colour", and the
 * editor brief's tags were pills. Real browser, fully offline.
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
    await page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof _tplSpecList === 'function');
    const seen = await page.evaluate(() => {
      const box = document.createElement('div');
      box.innerHTML = _tplSpecList('hook-colour=#ffffff; caption_shadow=soft') + '<div class="tpl-brief-label">Written hook</div>';
      document.body.appendChild(box);
      return { keys: [...box.querySelectorAll('.tpl-spec-k')].map(e => e.textContent), radius: getComputedStyle(box.querySelector('.tpl-brief-label')).borderTopLeftRadius };
    });
    expect(seen.keys.join('|') === 'Hook colour|Caption shadow', 'labels read as words: ' + seen.keys.join('|'));
    expect(seen.radius === '7px', 'the tag has square corners: ' + seen.radius);
  } finally { await browser.close(); server.close(); }
  if (failures.length) process.exit(1);
  console.log('templates-plain-labels-browser: all checks passed');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
