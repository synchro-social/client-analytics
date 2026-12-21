'use strict';
/* Exercise both desktop boards with a held staff check, full calendar and handoff read.
   Everything runs against the local fixture. The early card must never authorize a save: a press on it is kept, runs once on the checked list if the
   card is unchanged, and is dropped with a word when it changed. */
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, STAFF, open, inS } = require('./fixtures/review-stage-fixture.js');

function gate() {
  let release;
  const waiting = new Promise(resolve => { release = resolve; });
  return { waiting, release };
}

async function exercise(browser, origin, graphic, all) {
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
  const press = () => inS(page, all ? '#approveTogether' : '[data-ok="' + part + '"]').first().click();
  const kept = async () => {
    await inS(page, '[data-k-checking]').waitFor();
    // The full button is there from the first paint.
    assert.equal(await inS(page, '#approveTogether').count(), graphic ? 0 : 1, 'All is drawn with the first card');
    await press();
    const busy = inS(page, '.b-ok.busy[aria-busy="true"]');
    await busy.waitFor();
    assert.match(await busy.innerText(), all ? /^Approving all$/ : /^Approving (video|thumbnail)$/);
    assert.equal(await page.evaluate(() => svReviewSaveBusy()), true, 'the page counts as saving');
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
    for (const [saved, same, typing] of [[false, false], [true, false], [true, false, true], [true, true]]) {
      check = gate(); full = gate(); order = gate(); started = gate(); sorting = gate(); verifying = gate();
      if (saved && !same && !typing) card.name = 'Updated while away';
      await (saved ? page.reload({ waitUntil: 'domcontentloaded' }) : page.goto(url, { waitUntil: 'domcontentloaded' }));
      await deadline(verifying.waiting);
      assert.equal(await inS(page, '.sd-t h2').count(), 0, 'nothing exposed before staff verification');
      assert.equal(reads.length, +saved);
      check.release();
      await deadline(started.waiting);
      await page.waitForFunction(() => !!window.firstCardAt);
      const ms = await page.evaluate(() => window.firstCardAt);
      console.log(board, all ? 'all' : 'one', saved ? 'saved' : 'first', ms, 'ms including held staff check');
      assert.equal(reads.length, 1, 'the saved list needs no extra read');
      assert.match(reads[0], graphic ? /^\(graphic_status\.eq\.Rocio Approval\)$/ : /video_status\.eq\.Kasper Approval/);
      assert.equal(await page.evaluate(() => _kasperState.items.length), +saved, 'partial rows are display only');
      if (!same && !typing) assert.notEqual((await inS(page, '.sd-t h2').innerText()).includes('Updated while away'), true);
      if (typing) {
        // The fresh list lands while he types: it is in, not drawn, and a press then is on the OLD card.
        await inS(page, 'textarea:visible').first().click();
        await page.keyboard.type('half a note');
      } else await kept();
      if (!saved || typing) { card.caption = 'Changed during the check' + (typing ? ' again' : ''); card.updated_at = new Date().toISOString(); }
      full.release();
      await deadline(sorting.waiting);
      assert.equal(await page.evaluate(() => _kasperState.oldList), true, 'handoff still pending');
      order.release();
      if (typing) {
        await page.waitForFunction(() => !_kasperState.loading && !_kasperState.oldList && _kasperState.freshUnpainted);
        // A DOM click keeps the caret in the box, as a keyboard or assistive press does.
        await inS(page, all ? '#approveTogether' : '[data-ok="' + part + '"]').first().evaluate(b => b.click());
      }
      await page.waitForFunction(() => !_kasperState.loading && _kasperState.lastLoaded && !_kasperState.oldList && !_kasperState.freshUnpainted);
      await inS(page, '[data-k-checking]').waitFor({ state: 'detached' });
      assert.ok((await inS(page, '.sd-t h2').innerText()).includes(card.name));
      if (!same) {
        await page.getByText(/this card just changed/i).first().waitFor({ state: 'visible' });
        assert.equal(state.writeAttempts, 0, 'a press on a card that changed is dropped');
        assert.equal(await page.evaluate(() => svReviewSaveBusy()), false);
      }
    }
    // The unchanged card: the one early press was enough.
    const done = graphic ? 'For SMM Approval' : 'Client Approval';   // Rocio's board hands on to the SMM
    const keys = all ? ['video', 'graphic', 'caption'] : [part];
    for (let i = 0; i < 100 && !keys.every(k => card[k + '_status'] === done); i++) await page.waitForTimeout(100);
    assert.ok(keys.every(k => card[k + '_status'] === done), 'the kept press approves: ' + keys.map(k => card[k + '_status']));
    await page.waitForTimeout(500);
    assert.equal(state.upserts.filter(u => keys.some(k => u[k + '_status'] === done)).length, keys.length, 'once per part');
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
    await Promise.all([exercise(browser, origin, false), exercise(browser, origin, true), exercise(browser, origin, false, true)]);
    console.log('Desktop review first card checks passed');
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
