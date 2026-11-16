'use strict';
/*
 * KASPER'S CHANGE REQUEST DURING A BACKEND STALL REACHES THE CALENDAR CARD BY ITSELF (OPEN_REPAIRS 724).
 *
 * Live, 10 Nov 2026, Kasper's review board: he sent a round-2 change request during a backend-wide stall. The native
 * comment committed and the part went to Tweaks Needed, but the Calendar card save that follows got no answer within
 * the page's 20 s window. The dialog said "nothing will retry it", and nothing did: the card never got the note.
 *
 * The note was kept in this browser's repair journal, and the background replay (every minute, on focus, online, and
 * page load) is meant to write it. It could not: the replay holds the card's repair lock, then the Kasper persist
 * pushed the part's status again through the gateway, which asked for that same lock and waited on itself forever.
 * The lock stayed held, so every later replay was skipped.
 *
 * Real browser, fully offline (the shared review-stage fixture), Chromium and WebKit (CI can require WebKit with
 * KASPER_STALL_REQUIRE_WEBKIT=1):
 *   1. The stall: the comment and the status commit, the status answer is slow, and the card save never answers
 *      inside the page's 20 s window. The dialog promises the resend only because one will happen, the part shows no
 *      "Not saved" and no Try again (which would post the note twice), and the card does not have the note yet.
 *   2. The server answers again. With no click, no focus and no reload, the note reaches the card exactly once, the
 *      part reads Tweaks Needed there, no second comment is sent, the journal empties, and the page says it landed.
 *   3. (Chromium) The status itself fails: the dialog does not promise an automatic resend that will not happen.
 * On main, step 2 fails: the note never reaches the card.
 */
const { chromium, webkit } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { STAFF, CLIENT, open, inS, sleep } = require('./fixtures/review-stage-fixture.js');

const NOTE = 'Round two: trim the first second of the intro.';
const JOURNAL_KEY = 'syncview_write_ui_source_repairs_v1';
const failures = [];
let engineName = '';
function expect(value, message) {
  message = '[' + engineName + '] ' + message;
  if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message);
}

async function openBoard(type, origin) {
  const browser = await type.launch();
  const t = await open(browser, origin, { stage: 'kasper', flags: 'on', staff: STAFF, layout2: true, linkedParts: true, mergeComments: true, nativeReceipts: true, project: true });
  t.browser = browser;
  t.state.mode = 'healthy';
  t.state.comments = [];
  t.state.statusAnswers = 0;
  // The production-write leg as the live stall had it, switched at run time (t.state.mode):
  //   'stall'       the status commits but its answer comes back slowly; the card save then never answers (below)
  //   'statusFails' the status write fails on the server (a 500) and does not commit
  await t.page.route('**/functions/v1/production-write', async route => {
    let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch (e) {}
    if (b.operation === 'comment' && !b.reconcile_only) t.state.comments.push(String(b.request_id || ''));
    if (b.operation === 'status' && !b.reconcile_only) {
      if (t.state.mode === 'statusFails') return route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'internal_error' }) });
      if (t.state.mode === 'stall') await sleep(4000);
    }
    return route.fallback();
  });
  await t.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
  await t.page.evaluate(name => {
    try { _syncviewStaffIdentityVerified = true; } catch (e) {}
    try { wlMergeClientsFromSheet([name]); } catch (e) {}
    // Every dialog the page shows, in order.
    window.__notices = [];
    const title = document.getElementById('confirmTitle'), msg = document.getElementById('confirmMsg');
    new MutationObserver(() => window.__notices.push({ title: title.textContent, msg: msg.textContent })).observe(msg, { childList: true, characterData: true, subtree: true });
    navTo('kasper');
  }, CLIENT);
  await t.page.waitForFunction(() => { const h = document.getElementById('svReviewStage'); const r = h && h.shadowRoot; return !!(r && r.querySelector('[data-chg="video"]')); }, null, { timeout: 30000 });
  await sleep(1500);
  return t;
}
const card = t => t.state.cards.find(c => c.id === 'rs1');
const notesOnCard = t => JSON.parse(card(t).video_tweaks || '[]').filter(n => n && n.body === NOTE);
const notices = t => t.page.evaluate(() => window.__notices.slice());
const journal = t => t.page.evaluate(k => { try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch (e) { return null; } }, JOURNAL_KEY);
const partIssue = t => t.page.evaluate(() => {
  const r = document.getElementById('svReviewStage').shadowRoot;
  const err = r.querySelector('[data-err="video"]');
  return { err: err ? err.textContent.replace(/\s+/g, ' ').trim() : '', retry: !!r.querySelector('[data-retry="video"]') };
});
async function sendChange(t) {
  await inS(t.page, '[data-chg="video"]').first().click();
  await sleep(400);
  await inS(t.page, 'textarea').first().fill(NOTE);
  await inS(t.page, '#sendBtn').first().click();
}

async function runEngine(type, origin) {
  {
    const t = await openBoard(type, origin);
    try {
      // 1. The stall.
      t.state.mode = 'stall';
      t.state.writeHang = true;   // the card save never answers; the page gives up on it at 20 s
      await sendChange(t);
      for (let i = 0; i < 60 && !(await notices(t)).some(n => /Card sync incomplete/.test(n.title)); i++) await sleep(500);
      const during = await notices(t);
      const told = during.find(n => /Card sync incomplete/.test(n.title));
      expect(!!told, 'the stall: the page says the card sync is incomplete (' + JSON.stringify(during.map(n => n.title)) + ')');
      expect(told && /sends it again by itself/.test(told.msg) && !/nothing will retry/i.test(told.msg), 'the stall: it says SyncView sends the Calendar copy again by itself, not that nothing will retry it (' + JSON.stringify(told && told.msg) + ')');
      const issue = await partIssue(t);
      expect(!/Not saved/.test(issue.err) && !issue.retry, 'the stall: the part shows no "Not saved" and no Try again, which would post the note twice (' + JSON.stringify(issue) + ')');
      expect(notesOnCard(t).length === 0, 'the stall: the card does not have the note yet (the save got no answer)');
      expect(new Set(t.state.comments).size === 1, 'the stall: the note was committed once (' + t.state.comments.length + ' comment requests)');
      expect((await journal(t) || []).length >= 1, 'the stall: the note is kept in this browser to be sent again');

      // 2. The server answers again. Nothing is pressed, focused or reloaded.
      t.state.mode = 'healthy';
      t.state.writeHang = false;
      (t.state.hung || []).splice(0).forEach(release => release());
      for (let i = 0; i < 80 && !notesOnCard(t).length; i++) await sleep(1000);
      await sleep(1500);
      expect(notesOnCard(t).length === 1, 'recovered: the note reaches the Calendar card by itself, exactly once (' + notesOnCard(t).length + ')');
      expect(card(t).video_status === 'Tweaks Needed', 'recovered: the card reads Tweaks Needed (' + card(t).video_status + ')');
      expect(new Set(t.state.comments).size === 1, 'recovered: no second comment was sent (' + new Set(t.state.comments).size + ' distinct)');
      expect(Array.isArray(await journal(t)) && (await journal(t)).length === 0, 'recovered: nothing is left waiting in this browser');
      const after = await notices(t);
      expect(after.some(n => /Calendar card updated/.test(n.title)), 'recovered: the page says the note is on the Calendar card now (' + JSON.stringify(after.map(n => n.title)) + ')');
      expect(!t.errors.length, 'no page errors (' + t.errors.join(' | ') + ')');
    } finally { (t.state.hung || []).splice(0).forEach(release => release()); await t.browser.close(); }
  }
  // 3. The status itself fails: no promise of a resend that will not happen.
  if (engineName === 'chromium') {
    const t = await openBoard(type, origin);
    try {
      t.state.mode = 'statusFails';
      await sendChange(t);
      for (let i = 0; i < 60 && !(await notices(t)).some(n => /Card sync incomplete/.test(n.title)); i++) await sleep(500);
      const told = (await notices(t)).find(n => /Card sync incomplete/.test(n.title));
      expect(told && !/sends it again by itself/.test(told.msg) && /send the change again/.test(told.msg), 'status failed: the dialog asks for a resend instead of promising one (' + JSON.stringify(told && told.msg) + ')');
      expect(!t.errors.length, 'status failed: no page errors (' + t.errors.join(' | ') + ')');
    } finally { await t.browser.close(); }
  }
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  try {
    const only = String(process.env.KASPER_STALL_ENGINES || '').split(',').filter(Boolean);
    for (const [name, type] of [['chromium', chromium], ['webkit', webkit]]) {
      if (only.length && !only.includes(name)) continue;
      engineName = name;
      let probe = null;
      try { probe = await type.launch(); } catch (e) { probe = null; }
      if (!probe) {
        if (name === 'webkit' && process.env.KASPER_STALL_REQUIRE_WEBKIT === '1') expect(false, 'WebKit is required in this run but could not start');
        else console.log('(' + name + ' is not installed here: skipped)');
        continue;
      }
      await probe.close();
      console.log('===== ' + name + ' =====');
      await runEngine(type, origin);
    }
  } finally { server.close(); }
  if (failures.length) { console.error('\n' + failures.length + ' failure(s)'); process.exit(1); }
  console.log('\nkasper-tweak-stall-recovery-browser: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });
