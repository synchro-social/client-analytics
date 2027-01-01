require('../helpers/closed-browser');
const { chromium } = require('playwright');
const { serveStatic } = require('../../docs/syncview-design/tests/prod-test-utils.js');
const F = require('../fixtures/review-stage-fixture.js');
const { CLIENT, STAFF, open, sleep, readAgain } = F;
exports.go = async (fn, width) => {
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port, browser = await chromium.launch();
  const seed = { cards: [F.cards('kasper')[0]], upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 };
  const base = seed.cards[0];
  const mk = i => Object.assign(JSON.parse(JSON.stringify(base)), { id: 'u' + i, name: 'Post ' + i, order_index: i, video_deliverable_id: 'dv_u' + i, graphic_deliverable_id: 'dg_u' + i, scheduled_date: '2026-11-' + String(1 + (i % 28)).padStart(2, '0') });
  seed.cards = [0, 1, 2, 3, 4].map(mk);
  const t = await open(browser, origin, { stage: 'kasper', flags: 'on', staff: STAFF, expectNew: true, linkedParts: true, mergeComments: true, nativeReceipts: true, polish: true, width: width || 1440, state: seed }), p = t.page;
  await p.goto(origin + '/index.html'); await p.waitForFunction(() => typeof navTo === 'function');
  await p.evaluate(n => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([n]); } catch (e) {} navTo('kasper'); }, CLIENT);
  await p.locator('#svReviewStage #approveTogether').waitFor({ timeout: 30000 }); await sleep(1500);
  const see = async l => console.log(l, JSON.stringify(await p.evaluate(() => { const r = document.getElementById('svReviewStage').shadowRoot, v = e => e.offsetHeight; return { h: r.querySelector('.sd-t h2')?.innerText, sub: r.querySelector('.sd-t h2')?.parentElement.innerText.split('\n').slice(1).join(' '), n: r.querySelector('#qlHead')?.innerText.replace(/\n/g, ' '), foot: [...r.querySelectorAll('.rv-row, .l2-bar, .dst')].filter(v).map(e => e.innerText.replace(/\n/g, ' ')).join(' ; ').slice(0, 200), toast: [...document.querySelectorAll('.sv-toast'), ...r.querySelectorAll('#rsToast.on')].map(e => e.innerText.replace(/\n/g, ' ')).join(), notes: [...r.querySelectorAll('.stale, .notice, .banner, [role=status]')].filter(v).map(e => e.innerText.replace(/\n/g, ' ').slice(0, 120)).join(' ; ') }; })));
  const touch = (id, over) => Object.assign(seed.cards.find(c => c.id === id), { updated_at: new Date().toISOString() }, over);
  try { await fn({ p, t, seed, see, touch, mk, read: () => readAgain(p, 'kasper'), sleep }); } finally { await browser.close(); server.close(); }
};
