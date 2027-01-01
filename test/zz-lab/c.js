require('../helpers/closed-browser');
const { chromium } = require('playwright');
const { serveStatic } = require('../../docs/syncview-design/tests/prod-test-utils.js');
const F = require('../fixtures/review-stage-fixture.js');
const { CLIENT, STAFF, open, sleep } = F;
const { mk } = require('./forty');
(async () => {
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port, browser = await chromium.launch();
  const seed = { cards: [F.cards('kasper')[0]], upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 };
  mk(seed);
  for (const c of seed.cards) c.graphic_deliverable_id = 'dv_g' + c.id;
  const t = await open(browser, origin, { stage: 'kasper', staff: STAFF, linkedParts: true, mergeComments: true, nativeReceipts: true, state: seed, width: 390, height: 664, context: { isMobile: true, hasTouch: true } }), page = t.page;
  await t.ctx.addInitScript(() => { try { localStorage.setItem('sv-phone-ui', 'new'); } catch (e) {} });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(origin + '/index.html'); await page.waitForFunction(() => typeof navTo === 'function');
  await page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([name]); } catch (e) {} navTo('kasper'); }, CLIENT);
  await sleep(4000);
  await page.locator('#svp .svp-rvc:not([inert]) .svp-pair [data-r="no"]').first().tap(); await sleep(1200); await page.screenshot({ path: '/tmp/k/ask1.png' }); await page.keyboard.type('Wrong part words'); await sleep(500); await page.screenshot({ path: '/tmp/k/ask2.png' }); await page.goBack(); await sleep(1200); await page.locator('#svp .svp-rvc:not([inert]) .svp-tabs button').nth(1).tap(); await sleep(900); await page.screenshot({ path: '/tmp/k/ask3.png' }); await browser.close(); server.close(); return; let taps = 0, stuck = 0, last = '', t0 = Date.now();
  for (let i = 0; i < 140; i++) {
    const s = await page.evaluate(() => { const c = [...document.querySelectorAll('#svp .svp-rvc:not([inert])')].pop(); return c ? c.querySelector('h2')?.innerText + '|' + c.dataset.part : ''; });
    if (!s) break;
    if (s === last) { if (++stuck > 3) { console.log('stuck at', s); break; } } else stuck = 0; last = s;
    const b = page.locator('#svp .svp-rvc:not([inert]) .svp-pair [data-r="yes"], #svp .svp-rvc:not([inert]) .svp-pair [data-r="next"]').first();
    if (!await b.count()) break;
    await sleep(700); await b.tap({ timeout: 5000 }).catch(() => {}); taps++; await sleep(500);
  }
  console.log('taps', taps, 'secs', (Date.now() - t0) / 1000, 'last', last, 'errors', errs.join('; '));
  await sleep(2000); await page.screenshot({ path: '/tmp/k/end390.png' });
  await browser.close(); server.close();
})();
