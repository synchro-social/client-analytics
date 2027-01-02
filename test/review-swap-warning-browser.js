/* A part is swapped while a computer review page is open, Kasper's or a client's: it says so, shows the new one, and
 * the first Approve only asks for a look. Fully offline. SHOTS=dir keeps pictures. */
require('./helpers/closed-browser');
const path = require('path');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const F = require('./fixtures/review-stage-fixture.js');
const { CLIENT, STAFF, open, openClient, sleep, readAgain } = F;
const SHOTS = process.env.SHOTS || '';
let failed = 0;
const ok = (c, what) => { console.log((c ? 'ok   ' : 'FAIL ') + what); if (!c) failed++; };
const line = page => page.evaluate(() => document.getElementById('svReviewStage').shadowRoot.getElementById('rsSwapped')?.innerText || '');
const shot = (page, n) => SHOTS && page.screenshot({ path: path.join(SHOTS, n + '.png') });
// Their own new caption is not news; a new thumbnail is.
async function own(who, page, state, first) {
  const card = state.cards.find(c => c.id === first), s = '#svReviewStage ';
  await page.locator(s + 'button[data-ok="video"]:visible').first().waitFor({ timeout: 30000 });
  await sleep(1200);
  if (who === 'client') {   // only a client can edit a caption on this page
    for (const step of await page.locator(s + '.stp').all()) { await step.click(); await sleep(500); if (await page.locator(s + '[data-edit="caption"]:visible').count()) break; }
    await page.locator(s + '[data-edit="caption"]:visible').first().click();
    await page.locator(s + '#capTa').fill('My own new caption.');
    await page.locator(s + '#capSave').click(); await sleep(2500);
    await readAgain(page, who); await sleep(1000);
    ok(await line(page) === '', who + ': their own caption edit is not called a change: ' + await line(page));
  }
  Object.assign(card, { thumbnail_url: 'https://media.fixture.test/poster-l.png', thumb_rev: 'swapped-2', updated_at: new Date().toISOString() });
  await readAgain(page, who); await sleep(1200);
  const said = await line(page);
  ok(/The (thumbnail|visual) just changed\s+Check it before you approve\./.test(said), who + ': a new thumbnail is said: ' + said);
}
// With the cursor still in a box the page is not drawn again (nothing moves under a hand that types), so the swap has
// not been said yet when Approve is pressed: that press must still only ask for a look. `sent`: the plain page puts the
// cursor back in the box after every message, with nothing in it.
async function typed(label, browser, origin, opt, sentFirst, who = 'client') {
  const t = who === 'client' ? await openClient(browser, origin, Object.assign({ flags: 'on', width: 1440, polish: true, mergeComments: true }, opt))
    : await open(browser, origin, { stage: 'kasper', flags: 'on', staff: STAFF, expectNew: true, linkedParts: true, mergeComments: true, nativeReceipts: true, polish: true, width: 1440 });
  if (who === 'kasper') {
    await t.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
    await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
    await t.page.evaluate(n => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([n]); } catch (e) {} navTo('kasper'); }, CLIENT);
  }
  const page = t.page, box = page.locator('#svReviewStage #ta'), video = page.locator('#svReviewStage button[data-ok="video"]:visible').first();
  await video.waitFor({ timeout: 30000 });
  await sleep(1500);
  await box.fill('Half a note');
  if (sentFirst) { await page.locator('#svReviewStage #cmtBtn').click(); await sleep(900); }
  else await box.focus();
  Object.assign(t.state.cards[0], { asset_url: 'https://f.io/FixtureClip2', updated_at: new Date().toISOString() });
  await readAgain(page, who); await sleep(1500);
  const status = () => t.state.cards[0].video_status;
  await video.click(); await sleep(2500);
  const before = who === 'client' ? 'Client Approval' : 'Kasper Approval', after = who === 'client' ? 'Approved' : 'Client Approval';
  ok(status() === before, label + ': the first Approve after a swap nobody was shown approves nothing (' + status() + ')');
  ok(/The video just changed/.test(await line(page)), label + ': and the swap is said: ' + await line(page));
  if (!sentFirst) ok(await box.inputValue() === 'Half a note', label + ': the words in the box are still there');
  await video.click(); await sleep(2500);
  ok(status() === after, label + ': the next one approves (' + status() + ')');
  await t.ctx.close();
}
async function run(who, page, state, first) {
  const card = state.cards.find(c => c.id === first), btn = part => page.locator('#svReviewStage button[data-ok="' + part + '"]:visible').first();
  const asked = [];
  page.on('request', r => asked.push(r.url() + ' ' + (r.postData() || '')));
  await btn('video').waitFor({ timeout: 30000 }).catch(async e => { console.log(await page.evaluate(() => [...document.getElementById('svReviewStage').shadowRoot.querySelectorAll('button')].filter(b => b.offsetHeight).map(b => b.innerText + JSON.stringify(b.dataset)).join(' | '))); throw e; });
  await sleep(1500);
  await readAgain(page, who); await sleep(800);
  ok(await line(page) === '', who + ': nothing is said when nothing changed');
  await shot(page, who + '-before');
  const at = asked.length;
  Object.assign(card, { asset_url: 'https://f.io/FixtureClip2', caption: 'Brand new words for this one.', updated_at: new Date().toISOString() });
  await readAgain(page, who); await sleep(1200);
  const said = await line(page);
  ok(/The video and caption just changed\s+Check them before you approve\./.test(said), who + ': the swap is said: ' + said);
  // A client's player asks for the video by post, not by link: either way a fresh ask goes out after the swap.
  ok(asked.slice(at).some(x => /frameio-view/.test(x) && (who === 'client' ? /card_id/ : /FixtureClip2/).test(x)), who + ': the player asks for the video again');
  await shot(page, who + '-after');
  await page.locator('#svReviewStage .stp').last().click().catch(() => {});
  await sleep(800);
  ok(await page.evaluate(() => document.getElementById('svReviewStage').shadowRoot.textContent.includes('Brand new words for this one.')), who + ': the new caption is the one shown');
  await page.locator('#svReviewStage .stp').first().click().catch(() => {});
  await sleep(1200);
  const sent = () => state.upserts.length + state.gateway.length;
  const n = sent();
  await btn('video').click(); await sleep(1500);
  ok(sent() === n, who + ': the first Approve sends nothing');
  await btn('video').click(); await sleep(2000);
  ok(sent() > n, who + ': the second one approves');
  await shot(page, who + '-done');
  const look = await page.evaluate(() => { const r = document.getElementById('svReviewStage').shadowRoot, b = r.getElementById('rsSwapped'), t = r.querySelector('.toast.on:not(.swapped)'); return { done: !!t, line: b ? getComputedStyle(b).visibility : 'gone', clicks: b ? getComputedStyle(b).pointerEvents : 'gone' }; });
  ok(!look.done || look.line === 'hidden' || look.line === 'gone', who + ': the line does not sit on the Done message: ' + JSON.stringify(look));
  ok(look.clicks === 'none' || look.clicks === 'gone', who + ': the line never takes a click');
}
(async () => {
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port, browser = await chromium.launch();
  try {
    const k = await open(browser, origin, { stage: 'kasper', flags: 'on', staff: STAFF, expectNew: true, linkedParts: true, mergeComments: true, nativeReceipts: true, polish: true, width: 1440 });
    await k.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
    await k.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
    await k.page.evaluate(n => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([n]); } catch (e) {} navTo('kasper'); }, CLIENT);
    await run('kasper', k.page, k.state, k.state.cards[0].id);
    await k.ctx.close();
    for (const who of ['kasper', 'client']) {
      const t = who === 'client' ? await openClient(browser, origin, { flags: 'on', width: 1440 })
        : await open(browser, origin, { stage: 'kasper', flags: 'on', staff: STAFF, expectNew: true, linkedParts: true, mergeComments: true, nativeReceipts: true, polish: true, width: 1440 });
      if (who === 'kasper') {
        await t.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
        await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
        await t.page.evaluate(n => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([n]); } catch (e) {} navTo('kasper'); }, CLIENT);
      }
      await t.page.waitForFunction(() => document.getElementById('svReviewStage')?.shadowRoot, null, { timeout: 30000 });
      await own(who, t.page, t.state, t.state.cards[0].id);
      await t.ctx.close();
    }
    const c = await openClient(browser, origin, { flags: 'on', width: 1440 });
    await c.page.waitForFunction(() => document.getElementById('svReviewStage')?.shadowRoot, null, { timeout: 30000 });
    await run('client', c.page, c.state, c.state.cards[0].id);
    await c.ctx.close();
    await typed('words typed in the box', browser, origin, {}, false);
    await typed('simpler page, just sent a message', browser, origin, { plain: { clients: [F.SLUG], staff: [] }, tab: 'review' }, true);
    await typed('Kasper with words in the box', browser, origin, {}, false, 'kasper');
  } finally { await browser.close(); server.close(); }
  console.log(failed ? failed + ' FAILED' : 'all passed');
  process.exit(failed ? 1 : 0);
})();
