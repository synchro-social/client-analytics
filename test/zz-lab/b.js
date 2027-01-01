require('../helpers/closed-browser');
const { chromium } = require('playwright');
const { serveStatic } = require('../../docs/syncview-design/tests/prod-test-utils.js');
const F = require('../fixtures/review-stage-fixture.js');
const { CLIENT, STAFF, open, sleep } = F;
(async () => {
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port, browser = await chromium.launch();
  for (const width of [390]) {
    const t = await open(browser, origin, { stage: 'kasper', flags: 'on', staff: STAFF, expectNew: true, linkedParts: true, mergeComments: true, nativeReceipts: true, polish: true, layout2: width === 1440, width });
    for (const c of t.state.cards) for (const k of ['status', 'video_status', 'graphic_status', 'caption_status']) c[k] = 'Alfred Review';
    await t.page.goto(origin + '/index.html?board=alfred'); await t.page.waitForFunction(() => typeof navTo === 'function');
    await t.page.evaluate(n => { _syncviewStaffIdentityVerified = true; wlMergeClientsFromSheet([n]); navTo('kasper'); }, CLIENT);
    await t.page.locator('#svReviewStage button.b-ok').first().waitFor({ timeout: 30000 }); await sleep(1500);
    const see = () => t.page.evaluate(() => { const r = document.getElementById('svReviewStage').shadowRoot, v = e => e.offsetHeight; return [r.querySelector('.sd-t h2')?.innerText, [...r.querySelectorAll('.stp, [data-rpop="parts"]')].filter(v).map(e => e.innerText.replace(/\n/g, ' ')).join('/'), [...r.querySelectorAll('button.b-ok, #moveOn, #approveTogether')].filter(v).map(e => e.innerText.replace(/\n/g, ' ')).join('/'), [...document.querySelectorAll('.sv-toast')].map(e => e.innerText.replace(/\n/g, ' ')).join(), [...r.querySelectorAll('#rsToast.on')].map(e => e.innerText)].join(' | '); });
    let taps = 0;
    for (let i = 0; i < 8; i++) { console.log(width, await see()); const b = t.page.locator('#svReviewStage #moveOn:visible, #svReviewStage button.b-ok:visible').first(); if (!await b.count()) break; await b.click().catch(e => console.log(e.message.slice(0, 80))); taps++; await sleep(1800); if (i === 6) await t.page.screenshot({ path: '/tmp/k/al' + width + '.png' }); }
    console.log(await t.page.evaluate(() => JSON.stringify({ e: Object.values(_kasperState.saveAlerts || {}).map(a => a.text), items: _kasperState.items.map(i => [i.post.name, i.post.video_status, Object.values(i._saving || {}).join()]) }))); console.log(width, 'taps', taps, t.state.cards.slice(0, 3).map(c => [c.video_status, c.graphic_status, c.caption_status].join('/')).join('  '));
    await t.ctx.close();
  }
  await browser.close(); server.close();
})();
