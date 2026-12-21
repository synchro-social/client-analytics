'use strict';
/* Exercise both desktop boards with a held staff check, full calendar and handoff read.
   Everything runs against the local fixture. The early card must never authorize a save. */
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, STAFF, open, inS } = require('./fixtures/review-stage-fixture.js');

function gate() {
  let release;
  const waiting = new Promise(resolve => { release = resolve; });
  return { waiting, release };
}

async function exercise(browser, origin, graphic) {
  const t = await open(browser, origin, { stage: 'kasper', layout2: true, flags: 'on', linkedParts: true,
    staff: STAFF, width: 1600, height: 950, dark: graphic, mergeComments: true });
  const { page, ctx, state } = t;
  state.cards = state.cards.slice(0, 1);
  const card = state.cards[0];
  if (graphic) {
    card.status = card.graphic_status = 'Rocio Approval';
    card.video_status = card.caption_status = 'Approved';
    card.graphic_url = card.thumbnail_url;
  }
  const board = graphic ? 'graphic' : 'main';
  const part = graphic ? 'graphic' : 'video';
  const url = origin + '/index.html' + (graphic ? '?board=rocio' : '') + '#kasper';
  page.setDefaultTimeout(12500);
  await page.addInitScript(name => {
    const roster = setInterval(() => {
      if (typeof wlMergeClientsFromSheet !== 'function') return;
      clearInterval(roster);
      wlMergeClientsFromSheet([name]);
    }, 10);
    function frame() {
      const r = document.getElementById('svReviewStage')?.shadowRoot;
      if (!document.documentElement.classList.contains('sv-kboot') && r?.querySelector('.sd-t h2')?.offsetWidth) {
        window.firstCardAt = Math.round(performance.now());
      } else requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }, CLIENT);
  const reads = [];
  let check, full, order, started, sorting, verifying;
  await page.route('**/functions/v1/key-verify*', async r => {
    if (r.request().method() === 'POST') { verifying.release(); await check.waiting; }
    await r.fallback();
  });
  await page.route('**/rest/v1/calendar_posts?*', async r => {
    const q = new URL(r.request().url()).searchParams;
    if (r.request().method() === 'GET' && q.get('select') === '*' && !q.has('client') && !q.has('id')) {
      const preview = q.getAll('or').find(x => x.includes('_status.eq.'));
      if (preview) reads.push(preview);
      else { started.release(); await full.waiting; }
    }
    await r.fallback();
  });
  await page.route('**/rest/v1/calendar_post_events?*', async r => {
    const q = new URL(r.request().url()).searchParams;
    if (q.has('to_status') && q.has('post_id')) { sorting.release(); await order.waiting; }
    await r.fallback();
  });
  const blocked = async () => {
    await inS(page, '[data-k-checking]').waitFor();
    // The full button is there from the first paint, and All saves nothing until the list is checked.
    assert.equal(await inS(page, '#approveTogether').count(), graphic ? 0 : 1, 'All is drawn with the first card');
    if (!graphic) {
      await inS(page, '#approveTogether').click();
      await page.getByText(/checking what changed/i).first().waitFor({ state: 'visible' });
      assert.equal(state.writeAttempts, 0, 'All is held while the list is checked');
    }
    await inS(page, '[data-ok="' + part + '"]').first().click();
    await page.getByText(/checking what changed/i).first().waitFor({ state: 'visible' });
    assert.equal(state.writeAttempts, 0);
  };
  const deadline = async promise => {
    let timer;
    try {
      await Promise.race([promise, new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('Expected a board read')), 12000);
      })]);
    } finally { clearTimeout(timer); }
  };
  try {
    for (const saved of [false, true]) {
      check = gate(); full = gate(); order = gate(); started = gate(); sorting = gate(); verifying = gate();
      if (saved) card.name = 'Updated while away';
      await (saved ? page.reload({ waitUntil: 'domcontentloaded' }) : page.goto(url, { waitUntil: 'domcontentloaded' }));
      await deadline(verifying.waiting);
      assert.equal(await inS(page, '.sd-t h2').count(), 0, 'nothing exposed before staff verification');
      assert.equal(reads.length, +saved);
      check.release();
      await deadline(started.waiting);
      await page.waitForFunction(() => !!window.firstCardAt);
      const ms = await page.evaluate(() => window.firstCardAt);
      console.log(board, saved ? 'saved' : 'first', ms, 'ms including held staff check');
      assert.equal(reads.length, 1, 'the saved list needs no extra read');
      assert.match(reads[0], graphic ? /^\(graphic_status\.eq\.Rocio Approval\)$/ : /video_status\.eq\.Kasper Approval/);
      assert.equal(await page.evaluate(() => _kasperState.items.length), +saved, 'partial rows are display only');
      assert.notEqual((await inS(page, '.sd-t h2').innerText()).includes('Updated while away'), true);
      await blocked();
      full.release();
      await deadline(sorting.waiting);
      assert.equal(await page.evaluate(() => _kasperState.oldList), true, 'handoff still pending');
      order.release();
      await page.waitForFunction(() => !_kasperState.loading && _kasperState.lastLoaded && !_kasperState.oldList && !_kasperState.freshUnpainted);
      await inS(page, '[data-k-checking]').waitFor({ state: 'detached' });
      assert.ok((await inS(page, '.sd-t h2').innerText()).includes(card.name));
      assert.equal(state.writeAttempts, 0, 'no held decision was replayed');
    }
    const sent = page.waitForResponse(r => /\/(calendar-upsert|calendar-card-write|production-write)$/.test(r.url()) && r.request().method() === 'POST');
    await inS(page, '[data-ok="' + part + '"]').first().click();
    await sent;
    await page.waitForFunction(() => !_kasperState.items.some(it => Object.values(it._saving || {}).some(Boolean)));
    assert.ok(state.writeAttempts > 0, 'a new press on the confirmed card reaches the existing writer');
    assert.deepEqual(t.errors, []);
  } finally {
    check?.release(); full?.release(); order?.release();
    await ctx.close();
  }
}

(async () => {
  const server = await serveStatic();
  const browser = await chromium.launch();
  try {
    const origin = 'http://127.0.0.1:' + server.address().port;
    await exercise(browser, origin, false);
    await exercise(browser, origin, true);
    console.log('Desktop review first card checks passed');
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
