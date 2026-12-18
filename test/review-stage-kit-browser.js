/* Scope and delivery of review changes. Fictional data, all reads and writes answered by the local fixture. */
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, STAFF, open, inS, sleep, pickReviewPart } = require('./fixtures/review-stage-fixture.js');

const launched = async (browser, origin, board, dark = false, width = 1440) => {
  const { GRAPHIC_BOT_ID } = await import('../supabase/functions/graphic-bot-wake/logic.mjs');
  const t = await open(browser, origin, { stage: 'kasper', staff: STAFF, layout2: true, flags: 'on', nativeReceipts: true,
    linkedParts: true, project: true, mergeComments: true, dark, width, height: 900 });
  const { page, state } = t;
  const side = board !== 'kasper', graphic = board === 'rocio';
  for (const c of state.cards) {
    if (side) {
      c.status = graphic ? 'Rocio Approval' : 'Alfred Review';
      c.video_status = c.caption_status = graphic ? 'Approved' : c.status;
      c.graphic_status = c.status;
      c.graphic_url = c.thumbnail_url;
    }
    const row = state.nativeRows[c.graphic_deliverable_id];
    if (graphic) Object.assign(row, { status: 'rocio_approval', kind: 'thumbnail', assignee_id: GRAPHIC_BOT_ID });
  }
  page.setDefaultTimeout(9000);
  await page.addInitScript(name => {
    const merge = setInterval(() => { try { wlMergeClientsFromSheet([name]); clearInterval(merge); } catch (e) {} }, 10);
  }, CLIENT);
  t.row = state.nativeRows[state.cards[0].graphic_deliverable_id];
  t.card = state.cards[0];
  t.q = s => inS(page, s);
  t.writes = () => state.writeAttempts;
  t.reads = 0;
  page.on('request', r => {
    if (r.method() === 'GET' && /\/rest\/v1\/deliverables\?[^#]*assignee_id/.test(r.url())) t.reads++;
  });
  await page.goto(origin + '/index.html' + (side ? '?board=' + board : '') + '#kasper', { waitUntil: 'domcontentloaded' });
  t.ready = async () => {
    await t.q('[data-chg="' + (graphic ? 'graphic' : 'video') + '"]').waitFor({ state: 'visible', timeout: 20000 });
    await page.waitForFunction(() => !_kasperState.loading && !_kasperState.oldList && !_kasperState.freshUnpainted);
    await sleep(350);
  };
  await t.ready();
  t.start = async () => t.q('[data-chg="' + (graphic ? 'graphic' : 'video') + '"]').click();
  t.end = async () => { assert.deepEqual(t.errors, []); await t.ctx.close(); };
  return t;
};

async function run(browser, origin) {
  const command = 'Keep titles away from the lower edge.';
  const prefix = 'KIT CHANGE: ';
  for (const dark of [false, true]) {
    const t = await launched(browser, origin, 'rocio', dark, dark ? 1360 : 1920);
    const { q, page } = t;
    const height = (await q('.card').boundingBox()).height;
    assert.equal(await q('#approveTogether, #scrapBtn, [data-alt="aat"]').count(), 0);
    // The real review stage lives inside a shadow root. Moving from one
    // control to another in there does not send a mouseover to the document.
    const menu = q('[data-rpop="more"]'), redo = q('[data-redo="graphic"]');
    const tip = page.locator('#globalTooltip');
    assert.match(await q('#closeTip').textContent(), /on this screen only/);
    assert.equal(await page.locator('[title]').count(), 0, 'no native tooltips at rest, including in the stage');
    await menu.click();
    await redo.locator('small').hover();
    await tip.waitFor();
    assert.match(await tip.textContent(), /Nothing to write/);
    assert.equal(await redo.getAttribute('title'), null);
    assert.equal(await page.locator('[role="tooltip"]:visible').count(), 1);
    await menu.hover();
    await tip.waitFor({ state: 'hidden' });
    await page.keyboard.press('Escape');
    await menu.press('ArrowDown');
    assert(await redo.evaluate(el => el.matches(':focus')));
    await tip.waitFor();
    assert.match(await tip.textContent(), /Nothing to write/);
    await page.keyboard.press('Escape');
    await tip.waitFor({ state: 'hidden' });
    assert.equal(await menu.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('[title]').count(), 0, 'leaving and Escape never restore native titles');
    await t.start();
    assert.equal(await q('#scopeItem').getAttribute('aria-pressed'), 'true');
    assert.equal(await q('#scopeItem').innerText(), 'This thumbnail only');
    assert.equal(t.reads, 0, 'a regular change needs no assignment read');
    await q('#ta').fill('Only on this cover');
    await q('#scopeKit').click();
    assert.equal(await q('#kitText').inputValue(), '');
    await q('#kitText').fill(command);
    await q('#kitText').press('Enter');
    assert.equal(t.writes(), 0, 'Enter in a kit never sends');
    await page.keyboard.press('Escape');
    assert.equal(await q('#ta').inputValue(), 'Only on this cover');
    await q('#ta').fill('Please check. kit change: ' + command);
    await q('#ta').press('Enter');
    await q('#sendBtn').click();
    assert(await q('#kitGuard').isVisible());
    assert.equal(t.writes(), 0, 'a marker anywhere blocks the one-off route');
    await q('#ta').fill('');
    await q('#scopeKit').click();
    assert.equal((await q('#kitText').inputValue()).trim(), command);
    await q('#kitNext').click();
    await q('#kitSummary').waitFor();
    assert((await q('#compose').innerText()).includes(CLIENT));
    assert.equal(await q('#kitSummary').innerText(), command);
    assert.equal(t.writes(), 0, 'Review alone is read-only');
    assert(Math.abs(height - (await q('.card').boundingBox()).height) < 1, 'confirmation keeps card height');
    await page.keyboard.press('Escape');
    assert(await q('#kitText').evaluate(x => x.matches(':focus')));
    assert.equal(t.writes(), 0);
    await q('#kitNext').click();
    await q('#kitSummary').waitFor();
    if (dark) {
      t.row.assignee_id = 'fixture_reassigned';
      await q('#kitNext').click();
      await q('#kitStatus').filter({ hasText: 'Nothing was sent' }).waitFor();
      assert.equal(t.writes(), 0, 'reassignment since confirmation blocks delivery');
      assert.equal(t.reads, 3);
    } else {
      t.state.gatewayDelay = 240;
      await q('#kitNext').evaluate(b => { b.click(); b.click(); });
      assert.equal(await q('#rsToast').count(), 0, 'no early success');
      await q('#rsToast').filter({ hasText: 'Kit change requested' }).waitFor();
      const sends = JSON.parse(t.card.graphic_tweaks).filter(n => n.is_tweak);
      assert.equal(sends.length, 1);
      assert.equal(sends[0].body, prefix + command);
      assert.notEqual(sends[0].audience, 'client');
      assert.equal(t.row.status, 'tweak');
      assert.equal(t.card.graphic_status, 'Tweaks Needed');
      assert.equal(await q('#l2g .pn').count(), 1, 'a receipt stays graphics-only');
      assert.deepEqual(t.state.gateway.map(x => JSON.parse(x).operation), ['comment', 'status']);
      assert(!/kit updated/i.test(await q('.card').innerText()));
    }
    await t.end();
  }
  console.log('Graphic kit scope, separate drafts, confirmation, current owner, delivery and card size passed');

  {
    const t = await launched(browser, origin, 'rocio');
    await t.start();
    await t.q('#ta').fill('Make just this one bigger');
    await t.page.evaluate(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === 'syncview_review_counts_v1') throw new DOMException('Blocked', 'SecurityError');
        return set.call(this, key, value);
      };
    });
    await t.q('#sendBtn').click();
    await t.q('#cpSt').filter({ hasText: 'Sent' }).waitFor();
    for (let i = 0; i < 100 && !JSON.parse(t.card.graphic_tweaks).some(n => n.is_tweak); i++) await sleep(80);
    assert.equal(t.card.graphic_status, 'Tweaks Needed');
    assert.equal(t.row.status, 'tweak');
    assert.equal(JSON.parse(t.card.graphic_tweaks).filter(n => n.is_tweak)[0].body, 'Make just this one bigger');
    assert.equal(t.reads, 0);
    await t.end();
  }
  {
    const t = await launched(browser, origin, 'rocio');
    await t.start();
    await t.q('#ta').fill(prefix + command);
    await t.q('#scopeKit').click();
    assert.equal(await t.q('#kitText').inputValue(), command);
    await t.q('#kitNext').click();
    await t.q('#kitSummary').waitFor();
    let refused = 0;
    await t.page.route('**/functions/v1/production-write*', route => {
      const req = route.request();
      if (!refused && req.method() === 'POST' && req.postDataJSON().operation === 'comment') {
        refused++;
        return route.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' },
          json: { ok: false, error: 'fixture_refused', message: 'Unable to save this request.' } });
      }
      return route.fallback();
    });
    await t.q('#kitNext').click();
    await t.q('[data-err="graphic"]').waitFor();
    assert.equal(refused, 1);
    assert.equal(t.state.upserts.length, 0);
    assert.equal(await t.q('#rsToast').count(), 0, 'refusal has no success');
    await t.page.locator('#confirmOverlay.active #confirmYes').click();
    await t.q('[data-retry="graphic"]').click();
    assert.equal(await t.q('#kitText').inputValue(), command);
    assert.equal(t.writes(), 0, 'Retry restores the request for a new confirmation');
    await t.end();
  }
  console.log('Ordinary requests, typed prefixes and refusal recovery passed');

  {
    const t = await launched(browser, origin, 'kasper', true);
    const { q, page } = t;
    await t.start();
    assert.equal(await q('#scopeItem').innerText(), 'This video only');
    await q('#ta').fill('Just this cut');
    await q('#scopeKit').click();
    assert((await q('#compose').innerText()).includes('cannot apply it yet'));
    await q('#kitText').fill('Leave one beat after the introduction.');
    await page.evaluate(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith('syncview_review_draft_v1:')) {
          Storage.prototype.setItem = set;
          throw new DOMException('Full', 'QuotaExceededError');
        }
        return set.call(this, key, value);
      };
    });
    await q('#kitNext').click();
    assert.match(await q('#kitStatus').innerText(), /Could not save/);
    assert.equal(await q('#kitClear').isVisible(), false);
    await q('#kitNext').click();
    assert.match(await q('#kitStatus').innerText(), /Draft saved on this browser/);
    assert.equal(t.writes(), 0);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await t.ready();
    assert.equal(await q('#approveTogether').count(), 0, 'an unsent item draft prevents a bulk approval on reload');
    await t.start();
    assert.equal(await q('#ta').inputValue(), 'Just this cut');
    await q('#scopeKit').click();
    assert.equal(await q('#kitText').inputValue(), 'Leave one beat after the introduction.');
    // A second tab updating the same client's draft must not be overwritten by a stale editor.
    const entry = await page.evaluate(() => {
      const key = Object.keys(localStorage).find(k => k.startsWith('syncview_review_draft_v1:'));
      const value = localStorage.getItem(key);
      localStorage.setItem(key, JSON.stringify({ text: 'KIT CHANGE: Newer rule', at: Date.now() }));
      return { key, value };
    });
    assert.equal(JSON.parse(entry.value).text, prefix + 'Leave one beat after the introduction.');
    await q('#kitNext').click();
    assert.match(await q('#kitStatus').innerText(), /draft changed/);
    await q('#kitClear').click();
    assert.match(await q('#kitStatus').innerText(), /before deleting/);
    assert.match(await page.evaluate(k => localStorage.getItem(k), entry.key), /Newer rule/);
    await page.evaluate(({ key, value }) => {
      localStorage.setItem(key, value);
      const remove = Storage.prototype.removeItem;
      Storage.prototype.removeItem = function (k) {
        if (k === key) {
          Storage.prototype.removeItem = remove;
          throw new DOMException('Blocked', 'SecurityError');
        }
        return remove.call(this, k);
      };
    }, entry);
    await q('#kitClear').click();
    assert.match(await q('#kitStatus').innerText(), /Could not delete/);
    assert.equal(await q('#kitText').inputValue(), 'Leave one beat after the introduction.');
    await q('#kitClear').click();
    assert.equal(await q('#kitText').inputValue(), '');
    await q('#kitBack').click();
    await q('#cmpCancel').click();
    assert(await q('#approveTogether').isVisible(), 'Cancel discards the one-off draft');
    await pickReviewPart(page, 'graphic');
    await q('[data-chg="graphic"]').click();
    assert.equal(await q('#scopeKit').count(), 0, 'no graphics settings in the video review');
    await q('#cmpCancel').click();
    await pickReviewPart(page, 'caption');
    await q('[data-chg="caption"]').click();
    assert.equal(await q('#scopeKit').count(), 0, 'no kit on a caption');
    assert.equal(t.writes(), 0, 'a video draft never sends a request or a bot command');
    await t.end();
  }
  {
    const t = await launched(browser, origin, 'alfred');
    await t.start();
    assert.equal(await t.q('#scopeKit').count(), 0);
    assert.equal(await t.q('#approveTogether, #scrapBtn').count(), 0);
    await t.end();
  }
  console.log('Video draft isolation, reload, deletion, board and part exclusions passed');
}

(async () => {
  const server = await serveStatic();
  const browser = await chromium.launch();
  try { await run(browser, 'http://127.0.0.1:' + server.address().port); }
  finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
