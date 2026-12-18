'use strict';
/*
 * KASPER'S APPROVE CUT OFF BY A RELOAD (owner, 7 Dec 2026). An Approve whose save never reached the server because the page
 * reloaded used to just be reported, and the part came back waiting. Now it is sent again, once, when the cards read after
 * the reload still show it waiting. Real browser, offline, the shared review-stage backend, Kasper's board.
 *  1. The save never reaches the server, the page reloads: the Approve is sent again by itself, exactly once, and lands.
 *  2. The server did get it and finishes after the reload: nothing is sent a second time.
 *  3. The reload cuts off the replay too: it is not sent a third time (never twice by itself).
 *  4. He presses Approve again himself right after the reload: one more save, not two.
 *  5. He leaves the board before the replay is due: nothing is pressed off screen.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, STAFF, open, inS, sleep } = require('./fixtures/review-stage-fixture.js');
const failures = [];
function expect(v, m) { if (!v) { failures.push(m); console.error('FAIL  ' + m); } else console.log('  ok  ' + m); }
const KASPER = { stage: 'kasper', flags: 'on', staff: STAFF, layout2: true, fast: true, expectNew: true, linkedParts: true, mergeComments: true, nativeReceipts: true, project: true };
const part = p => '.rv-row[data-pd="' + p + '"]';
const card = t => t.state.cards.find(c => c.id === 'rs1');
// Writes as the server applied them: one per request id, and never a reconcile read. The page resends a save it
// could not confirm with the SAME request id (the server treats that as one save), and after a reload it also asks the
// server whether the save landed (reconcile_only); on a slow machine both can show up, and neither is a second press.
const statusWrites = t => { const seen = new Set(); return t.state.gateway.map(b => { try { return JSON.parse(b); } catch (e) { return {}; } }).filter(b => { if (b.operation !== 'status' || b.reconcile_only) return false; if (b.request_id) { if (seen.has(b.request_id)) return false; seen.add(b.request_id); } return true; }); };
async function until(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(250); } return false; }
async function goKasper(t, origin) {
  await t.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
  await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([name]); } catch (e) {} navTo('kasper'); }, CLIENT);
  await t.page.waitForFunction(() => { const h = document.getElementById('svReviewStage'); const r = h && h.shadowRoot; return !!(r && r.querySelectorAll('#l2g .pn').length); }, null, { timeout: 30000 });
  await sleep(1500);
}
async function openKasper(browser, origin) { const t = await open(browser, origin, KASPER); await goKasper(t, origin); return t; }
function countSends(t) {
  t.sends = [];
  const ids = new Set();   // a resend of one save carries the same request id: that is one send, not two presses
  t.ctx.on('request', r => { if (r.method() === 'POST' && /production-write/.test(r.url())) { try { const b = JSON.parse(r.postData() || '{}'); if (b.operation === 'status' && !b.reconcile_only && !(b.request_id && ids.has(b.request_id))) { if (b.request_id) ids.add(b.request_id); t.sends.push(b.status); } } catch (e) {} } });
}
async function release(t) { t.state.gatewayHang = false; const h = t.state.hung || []; t.state.hung = []; h.forEach(f => f()); }

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    console.log('--- 1. the save never reaches the server ---');
    let t = await openKasper(browser, origin);
    t.state.gatewayHang = true;
    await inS(t.page, part('video') + ' [data-ok]').first().click();
    await sleep(700);
    const wasWaiting = card(t).video_status === 'Kasper Approval';
    await goKasper(t, origin);
    await release(t);   // the old page's held request is dropped; the server never saw it
    expect(wasWaiting && statusWrites(t).length === 0, '1: the server has seen no status write yet');
    expect(await until(() => card(t).video_status !== 'Kasper Approval', 40000), '1: the Approve was sent again by itself and landed (' + card(t).video_status + ')');
    await sleep(2500);
    expect(statusWrites(t).filter(b => b.status === 'client_approval').length === 1, '1: exactly one status write reached the server (' + statusWrites(t).length + ')');
    await t.ctx.close();

    console.log('--- 2. the server got it and finishes after the reload ---');
    t = await openKasper(browser, origin);
    Object.assign(t.state, { gatewayDelay: 3000 });
    await inS(t.page, part('video') + ' [data-ok]').first().click();
    await sleep(600);
    await goKasper(t, origin);
    await until(() => card(t).video_status !== 'Kasper Approval', 15000);
    await sleep(20000);   // past the replay's 12 s look and its fresh read
    expect(statusWrites(t).filter(b => b.status === 'client_approval').length === 1, '2: the slow save landed and nothing was sent a second time (' + statusWrites(t).length + ')');
    await t.ctx.close();

    console.log('--- 3. the reload cuts the replay off too ---');
    t = await openKasper(browser, origin);
    countSends(t);
    t.state.gatewayHang = true;
    await inS(t.page, part('video') + ' [data-ok]').first().click();
    await sleep(700);
    await goKasper(t, origin);
    await sleep(15000);   // the replay has been pressed and is being held by the hung server
    await goKasper(t, origin);   // and the page reloads again
    await release(t);
    await sleep(22000);
    expect(t.sends.length === 2, '3: the press and its one replay were sent, never a third time (' + t.sends.length + ' sends)');
    await t.ctx.close();

    console.log('--- 4. he presses Approve again himself right after the reload ---');
    t = await openKasper(browser, origin);
    t.state.gatewayHang = true;
    await inS(t.page, part('video') + ' [data-ok]').first().click();
    await sleep(700);
    await goKasper(t, origin);
    await release(t);
    await inS(t.page, part('video') + ' [data-ok]').first().click();
    await until(() => card(t).video_status !== 'Kasper Approval', 15000);
    await sleep(16000);
    expect(statusWrites(t).filter(b => b.status === 'client_approval').length === 1, '4: one Approve reached the server (' + statusWrites(t).length + ')');
    await t.ctx.close();
    console.log('--- 5. he leaves the board before the replay is due ---');
    t = await openKasper(browser, origin);
    countSends(t);
    t.state.gatewayHang = true;
    await inS(t.page, part('video') + ' [data-ok]').first().click();
    await sleep(700);
    await goKasper(t, origin);
    await release(t);
    await t.page.evaluate(() => { try { navTo('calendar'); } catch (e) {} });
    await sleep(24000);
    expect(t.sends.length === 1 && card(t).video_status === 'Kasper Approval', '5: nothing was sent from a board he had left (' + t.sends.length + ' sends, ' + card(t).video_status + ')');
    await t.ctx.close();
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error('\n' + failures.length + ' failure(s)'); process.exit(1); }
  console.log('\nall passed');
})().catch(e => { console.error(e); process.exit(1); });
