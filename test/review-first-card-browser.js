'use strict';
/* Exercise both desktop boards with a held staff check and a held read of the cards.
   Everything runs against the local fixture. On a first visit nothing is drawn before the board's one read of its own cards is in, and that list is
   the checked one. An early card (the list saved in this browser, or on a first visit the cards sorted by status alone while the trial versions are
   slow) must never authorize a save: a press on it is kept, runs once on the checked list if the card is unchanged, and is dropped with a word when
   it changed. */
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
  let check, full, started, verifying, reads;
  await page.route('**/functions/v1/key-verify*', async r => {
    if (r.request().method() === 'POST') { verifying.release(); await check.waiting; }
    await r.fallback();
  });
  await page.route('**/rest/v1/calendar_posts?*', async r => {
    const q = new URL(r.request().url()).searchParams;
    if (r.request().method() === 'GET' && q.get('select') === '*' && !q.has('client') && !q.has('id')) {
      reads.push(q.getAll('or').join(' and '));
      started.release();
      await full.waiting;
    }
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
    assert.match(await busy.getAttribute('aria-label') || await busy.innerText(), all ? /^Approving all$/ : /^Approving (video|thumbnail)$/);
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
      check = gate(); full = gate(); started = gate(); verifying = gate(); reads = [];
      if (saved && !same && !typing) Object.assign(card, { name: 'Updated while away', updated_at: new Date().toISOString() });
      await (saved ? page.reload({ waitUntil: 'domcontentloaded' }) : page.goto(url, { waitUntil: 'domcontentloaded' }));
      await deadline(verifying.waiting);
      assert.equal(await inS(page, '.sd-t h2').count(), 0, 'nothing exposed before staff verification');
      assert.deepEqual(reads, [], 'no card is asked for before staff verification');
      check.release();
      await deadline(started.waiting);
      if (!saved) {
        assert.equal(await inS(page, '.sd-t h2').count(), 0, 'no card before the read is in');
        full.release();
      }
      await page.waitForFunction(() => !!window.firstCardAt);
      const ms = await page.evaluate(() => window.firstCardAt);
      console.log(board, all ? 'all' : 'one', saved ? 'saved' : 'first', ms, 'ms including held staff check');
      assert.equal(reads.length, 1, 'one read of the cards');
      assert.match(reads[0], graphic ? / and \(graphic_status\.ilike\.\*Rocio Approval\*,status\.ilike\.\*Rocio Approval\*\)$/
        : / and \(video_status\.ilike\.\*Kasper Approval\*,video_status\.ilike\.\*Tweaks Needed\*,/, 'and of this board\'s own');
      assert.equal(await page.evaluate(() => _kasperState.items.length), 1);
      assert.equal(await page.evaluate(() => !!_kasperState.oldList), saved, 'only a saved list still has to be checked');
      if (!saved) { assert.equal(await inS(page, '[data-k-checking]').count(), 0); continue; }
      if (!same && !typing) assert.notEqual((await inS(page, '.sd-t h2').innerText()).includes('Updated while away'), true);
      if (typing) {
        // The fresh list lands while he types: it is in, not drawn, and a press then is on the OLD card.
        await inS(page, 'textarea:visible').first().click();
        await page.keyboard.type('half a note');
      } else await kept();
      if (typing) { card.caption = 'Changed during the check'; card.updated_at = new Date().toISOString(); }
      full.release();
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
      if (typing) await inS(page, 'textarea:visible').first().fill('');   // his words would be back after the next reload (866)
    }
    // The unchanged card: the one early press was enough.
    const done = graphic ? 'For SMM Approval' : 'Client Approval';   // Rocio's board hands on to the SMM
    const keys = all ? ['video', 'graphic', 'caption'] : [part];
    for (let i = 0; i < 100 && !keys.every(k => card[k + '_status'] === done); i++) await page.waitForTimeout(100);
    assert.ok(keys.every(k => card[k + '_status'] === done), 'the kept press approves: ' + keys.map(k => card[k + '_status']));
    await page.waitForTimeout(500);
    const saves = state.upserts.filter(u => keys.some(k => u[k + '_status'] === done));
    assert.ok(saves.length === 1 && keys.every(k => saves[0][k + '_status'] === done), 'one save, with every part');
    assert.deepEqual(t.errors, []);
  } finally {
    check?.release(); full?.release();
    await ctx.close();
  }
}

/* A first visit while the trial versions are slow: his cards are drawn from their own status, read only. A press is kept until the versions are in.
   When they come later than the board waits for them, the cards are read again with them. */
async function slowVersions(browser, origin) {
  const t = await open(browser, origin, { stage: 'kasper', layout2: true, flags: 'on', linkedParts: true, flagValues: { trial_reels_pages: { all: true } },
    staff: STAFF, width: 1600, height: 950, mergeComments: true });
  const { page, ctx, state } = t;
  state.cards = state.cards.slice(0, 1);
  const card = state.cards[0];
  page.setDefaultTimeout(12500);
  await page.addInitScript(name => {
    localStorage.removeItem('syncview_kasper_review_cache_v1');
    const roster = setInterval(() => {
      if (typeof wlMergeClientsFromSheet !== 'function') return;
      clearInterval(roster);
      wlMergeClientsFromSheet([name]);
    }, 10);
  }, CLIENT);
  let versions, reads = 0;
  await page.route('**/functions/v1/trial-reels', async r => {
    if (r.request().method() !== 'POST') return r.fallback();
    await versions.waiting;
    await r.fulfill({ headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify({ ok: true, all: true, clients: {} }) });
  });
  await page.route('**/rest/v1/calendar_posts?*', async r => {
    if (/ilike/.test(r.request().url())) reads++;
    await r.fallback();
  });
  const early = async button => {
    versions = gate(); reads = 0;
    await page.goto(origin + '/index.html?visit=' + button.replace(/\W/g, '') + '#kasper', { waitUntil: 'domcontentloaded' });
    await inS(page, '[data-k-checking]').waitFor();
    assert.deepEqual(await page.evaluate(() => [_kasperState.items.length, _kasperState.oldList]), [0, true], 'cards without their versions are display only');
    await inS(page, button).first().click();   // the answer itself is a skeleton until the versions are in, two seconds at most
    await inS(page, '.b-ok.busy[aria-busy="true"]').waitFor();
    assert.equal(await page.evaluate(() => svReviewSaveBusy()), true, 'the page counts as saving');
  };
  const checked = () => page.waitForFunction(() => !_kasperState.loading && _kasperState.lastLoaded && !_kasperState.oldList && !_kasperState.freshUnpainted);
  try {
    await early('[data-ok="video"]');
    card.caption = 'Changed during the check'; card.updated_at = new Date().toISOString();
    await page.waitForTimeout(4500);   // past KASPER_TRIAL_WAIT_MS (330)
    assert.equal(reads, 1);
    assert.equal(await page.evaluate(() => _kasperState.oldList), true, 'still read only');
    versions.release();
    await checked();
    assert.equal(reads, 2, 'read again with the versions');
    await page.getByText(/this card just changed/i).first().waitFor({ state: 'visible' });
    assert.equal(await page.evaluate(() => svReviewSaveBusy()), false);
    assert.equal(state.writeAttempts, 0, 'a press on a card that changed is dropped');

    await early('#approveTogether');
    assert.equal(state.writeAttempts, 0);
    versions.release();
    await checked();
    const keys = ['video', 'graphic', 'caption'];
    for (let i = 0; i < 100 && !keys.every(k => card[k + '_status'] === 'Client Approval'); i++) await page.waitForTimeout(100);
    await page.waitForTimeout(500);
    const saves = state.upserts.filter(u => keys.some(k => u[k + '_status'] === 'Client Approval'));
    assert.ok(saves.length === 1 && keys.every(k => saves[0][k + '_status'] === 'Client Approval'), 'the kept press approves every part in one save');
    assert.deepEqual(t.errors, []);
    console.log('main, slow versions: a press is kept until they are in');
  } finally {
    versions?.release();
    await ctx.close();
  }
}

(async () => {
  const server = await serveStatic();
  const browser = await chromium.launch();
  try {
    const origin = 'http://127.0.0.1:' + server.address().port;
    await Promise.all([exercise(browser, origin, false), exercise(browser, origin, true), exercise(browser, origin, false, true), slowVersions(browser, origin)]);
    console.log('Desktop review first card checks passed');
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
