'use strict';
/*
 * OPEN_REPAIRS 639 (session Reviewguard, 2026-11-02): the content Calendar sends the same reports Kasper's review
 * board, the client link (OPEN_REPAIRS 626) and the Workload calendar send, so the scheduled watcher sees the
 * Calendar's problems too. Built by extending _writeUiRecordFailure's path (the shared beacon), not by a copy.
 *
 * Mocked end to end on the shared staff-Calendar harness (docs/syncview-design/tests/lost-work-lib.js; a fictional
 * test client and card, nothing reaches a live backend). Each case drives the Calendar's own card-save funnel
 * (_calFlushCardSave, the path every field edit, status pick and date move takes):
 *   1. a refused card save is reported with board calendar, and the same card's next save that lands is reported as
 *      landed_after_retry under the refused save's own action, so the watcher can tell a failure that recovered (also
 *      after a status that committed while the card's own save failed, status_committed_source_failed);
 *   2. a reload while a card save was on its way is reported once the Calendar is back (calendar_reload_mid_save);
 *   3. a press dropped because the same part is still saving is reported (calendar_double_click / save_in_flight);
 *   4. an uncaught error while the Calendar is open is reported by kind and place, never by its message;
 *   6. on a page without a report of its own (Templates) an error is reported once under that page's name; a browser
 *      extension's error and a read that found no connection are not;
 *   7. a tab that died is reported when it opens again, and a plain reload or a copied tab is not;
 *   5. no report carries the card's title or any words (ids and the client slug only).
 * Case 2 holds back the split build's later parts on the reload: the reload check once ran before the part that says
 * whether this is a client link, and the report was dropped.
 * On main every case fails (no Calendar report carries a board, and 1's landing, 2, 3 and 4 send nothing).
 */
const assert = require('assert/strict');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib.js');

async function until(fn, what, ms = 10000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out: ' + what);
    await sleep(40);
  }
}
async function env() {
  const S = await createEnv();
  const reports = [];
  await S.ctx.route('**/functions/v1/write-diagnostics', route => {
    try { reports.push(JSON.parse(route.request().postData() || '{}')); } catch (e) {}
    return route.fulfill({ status: 202, contentType: 'application/json', body: '{"ok":true}' });
  });
  const page = await S.openCalendar(await S.newPage());
  return { S, page, reports };
}
const edit = (page, text) => page.evaluate(t => {
  _calPendingEdits.p_t1 = Object.assign(_calPendingEdits.p_t1 || {}, { caption: t });
  return _calFlushCardSave('p_t1');
}, text);
const ops = (reports, op) => reports.filter(r => r.operation === op);
function noWords(reports) {
  const text = JSON.stringify(reports);
  // The fixture's client name is its slug, which reports may carry (the server hashes it), so it is not in this list.
  for (const word of ['Test card one', 'A fictional caption', 'first try words', 'retry words', 'slow words', 'boom-secret']) {
    assert(!text.includes(word), 'a report carries "' + word + '"');
  }
}
const ok = m => console.log('  ok  ' + m);
// The split build's parts written in after the one holding the Calendar's own code (none in a single-file build).
// The list is the page's own (self.__svLoad), not index.html's: the test helper serves Node a single-file index.
async function laterParts(page) {
  const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
  const parts = await page.evaluate(() => (self.__svLoad && self.__svLoad.mode === 'parts' && self.__svLoad.files) || []);
  const at = parts.findIndex(f => { try { return fs.readFileSync(path.join(root, f), 'utf8').includes('syncview_cal_inflight_v1'); } catch (e) { return false; } });
  return at < 0 ? [] : parts.slice(at + 1);
}

(async () => {
  // 1. A refused card save, then the same card's save that lands.
  {
    const { S, page, reports } = await env();
    try {
      S.behave['cal-upsert'] = { mode: 'http', status: 503, times: 1 };
      await edit(page, 'first try words');
      const fail = await until(() => ops(reports, 'status').find(r => !(r.env && r.env.code === 'landed_after_retry')), 'the refused save is reported');
      assert.equal(fail.surface, 'calendar');
      assert.equal(fail.env && fail.env.board, 'calendar', 'a refused Calendar save names its board');
      assert.equal(fail.identifiers && fail.identifiers.card, 'p_t1');
      ok('a refused card save is reported with board calendar');
      await edit(page, 'retry words');
      const landed = await until(() => ops(reports, 'status').find(r => r.env && r.env.code === 'landed_after_retry'), 'the save that landed is reported');
      assert.equal(landed.env.board, 'calendar');
      assert.equal(landed.identifiers && landed.identifiers.card, 'p_t1');
      ok('the same card\'s next save that lands is reported as landed_after_retry');
      await edit(page, 'third words');
      await sleep(300);
      assert.equal(ops(reports, 'status').filter(r => r.env && r.env.code === 'landed_after_retry').length, 1, 'a landing is reported once');
      // A status that committed while the card's own save failed is logged under its own kind; the card's next save
      // that lands is that failure's recovery, reported under the same kind so the signature read can pair them.
      await page.evaluate(() => _writeUiQueueDiagnostic('calendar', 'ui_write_failure',
        { kind: 'status_committed_source_failed', card: 'p_t1', client_slug: 'sidneylaruel' }, new Error('source save failed')));
      await edit(page, 'fourth words');
      const rec = await until(() => ops(reports, 'status_committed_source_failed').find(r => r.env && r.env.code === 'landed_after_retry'), 'the recovery of a committed status is reported under its own kind');
      assert.equal(rec.env.board, 'calendar');
      assert.equal(rec.identifiers && rec.identifiers.card, 'p_t1');
      ok('a status that committed while the card save failed, then a save that lands, is reported as that kind\'s landed_after_retry');
      noWords(reports);
    } finally { await S.close(); }
  }

  // 2. A reload while a card save is on its way.
  {
    const { S, page, reports } = await env();
    try {
      S.behave['cal-upsert'] = { delay: 8000 };
      page.evaluate(() => { _calPendingEdits.p_t1 = { caption: 'slow words' }; _calFlushCardSave('p_t1'); }).catch(() => {});
      await until(() => S.upserts.length >= 1 || null, 'the card save is sent');
      // With the split build the parts after the Calendar's own arrive later than it on a slow line, and the reload
      // check once ran before the part that says whether this is a client link, so the report was dropped (seen under
      // load: 4 runs in 6). Hold those later parts back on the reload so this case shows it every run.
      const later = await laterParts(page); let held = 0;
      if (later.length) {
        await page.route(u => later.some(f => u.pathname.endsWith("/" + f)), async route => { held++; await sleep(1500); try { await route.fallback(); } catch (e) {} });
      }
      await S.openCalendar(page);
      assert(!later.length || held > 0, "the later parts were held back on the reload");
      const r = await until(() => ops(reports, 'calendar_reload_mid_save')[0], 'the reload during the save is reported');
      assert.equal(r.env && r.env.board, 'calendar');
      assert.equal(r.env.code, 'card_save');
      assert.equal(String(r.identifiers && r.identifiers.card || ''), 'p_t1', 'the report names the card (OPEN_REPAIRS 704)');
      ok('a reload while a card save was on its way is reported (calendar_reload_mid_save)');
      await sleep(400);
      assert.equal(ops(reports, 'calendar_reload_mid_save').filter(x => x.env.code === 'card_save').length, 1, 'reported once');
      const lnd = await until(() => ops(reports, 'calendar_reload_mid_save').find(x => x.env.code === 'landed_after_retry'), 'the cut-off save is said to have landed', 40000);
      assert.equal(lnd.identifiers && lnd.identifiers.card, 'p_t1');
      ok('the cut-off save is followed by landed_after_retry on the same card (704)');
      noWords(reports);
    } finally { await S.close(); }
  }

  // 2b. The landing watch reads the Calendar's cards again when a cut-off save does not show (OPEN_REPAIRS 704). The
  // import of the reader was once missing there: a ReferenceError the watch's own try/catch swallowed, so nothing
  // failed. A note whose save started "in the future" can never look landed, so the watch must reach its reread.
  {
    const { S, page, reports } = await env();
    try {
      await page.evaluate(() => sessionStorage.setItem('syncview_cal_inflight_v1', JSON.stringify({ at: Date.now() + 600000, n: 1, cards: ['p_t1'] })));
      await S.openCalendar(page);
      await until(() => ops(reports, 'calendar_reload_mid_save')[0], 'the reload is reported');
      await sleep(2500);
      const reads = () => S.log.filter(l => l.key === 'READ calendar_posts').length;
      const base = reads();
      await until(() => reads() > base || null, 'the watch reads the cards again', 20000);
      assert.equal(ops(reports, 'calendar_reload_mid_save').filter(x => x.env.code === 'landed_after_retry').length, 0, 'never said to have landed when it does not show');
      ok('a cut-off save that does not show is read for again, and never said to have landed (704)');
    } finally { await S.close(); }
  }

  // 3. A press dropped because the same part is still saving; 4. an uncaught error while the Calendar is open.
  {
    const { S, page, reports } = await env();
    try {
      await page.evaluate(() => { _calReviewState.saving['p_t1|video'] = true; _calReviewApplyApprove('p_t1', 'video', 'client'); });
      const drop = await until(() => ops(reports, 'calendar_double_click')[0], 'the dropped press is reported');
      assert.equal(drop.env && drop.env.board, 'calendar');
      assert.equal(drop.env.code, 'save_in_flight');
      assert.equal(drop.env.part, 'video');
      assert.equal(drop.identifiers && drop.identifiers.card, 'p_t1');
      ok('a press dropped while the same part is saving is reported (calendar_double_click, save_in_flight)');
      await page.evaluate(() => { delete _calReviewState.saving['p_t1|video']; });

      await page.evaluate(() => { setTimeout(() => { throw new TypeError('boom-secret'); }, 0); });
      await page.evaluate(() => { Promise.reject(new RangeError('boom-secret')); });
      const err = await until(() => ops(reports, 'calendar_uncaught').find(r => r.env && r.env.code === 'uncaught_error'), 'the uncaught error is reported');
      const rej = await until(() => ops(reports, 'calendar_uncaught').find(r => r.env && r.env.code === 'unhandled_rejection'), 'the rejection is reported');
      assert.equal(err.env.board, 'calendar'); assert.equal(rej.env.board, 'calendar');
      assert(!JSON.stringify([err, rej]).includes('boom-secret'), 'the error message is not in the report');
      ok('an uncaught error and an unhandled rejection on the Calendar are reported by kind, never by message');
      // OPEN_REPAIRS 645: a frameless rejection used to read "TypeError at <page>:0:0"; an off-site frame keeps only its
      // scheme, host and file name.
      await page.evaluate(() => { const e = new TypeError('Failed to fetch'); e.stack = 'TypeError: Failed to fetch'; Promise.reject(e); });
      await page.evaluate(() => { const e = new TypeError('boom-secret is not a function'); e.stack = 'TypeError: x\n    at Object.f (https://cdn.example.net/npm/lib/dist/lib.min.js?token=boom-secret#frag:2:3)'; Promise.reject(e); });
      const fl = await until(() => ops(reports, 'calendar_uncaught').find(r => r.message === 'TypeError failed_to_fetch'), 'the frameless rejection says what it is');
      const off = await until(() => ops(reports, 'calendar_uncaught').find(r => r.message === 'TypeError not_a_function at https cdn.example.net lib.min.js'), 'the off-site rejection says where');
      assert(fl && off && !/:0:0|token|frag|boom-secret/.test(JSON.stringify(ops(reports, 'calendar_uncaught'))), 'no invented place, query, fragment or message');
      ok('a frameless rejection says what it is and an off-site one says where, with no query and no message');
      noWords(reports);
    } finally { await S.close(); }
  }

  // 6. Every other page reports an error under its own name.
  {
    const { S, page, reports } = await env();
    try {
      await page.evaluate(() => navTo('templates'));
      await until(() => page.evaluate(() => /^\/templates/.test(location.pathname) && !document.querySelector('#calView')), 'Templates is open');
      await page.evaluate(() => {
        const fail = (message, stack) => { const e = new TypeError(message); if (stack) e.stack = stack; Promise.reject(e); };
        fail('Failed to fetch', 'TypeError: Failed to fetch');
        fail('x is not a function', 'TypeError: x\n    at f (chrome-extension://abcdef/content.js:2:3)');
        setTimeout(() => { throw new TypeError('boom-secret'); }, 0);
      });
      await until(() => ops(reports, 'templates_uncaught').length, 'the error on Templates is reported');
      await sleep(400);
      const errors = reports.filter(r => /_uncaught$/.test(r.operation));
      assert.deepEqual(errors.map(r => [r.operation, r.env.code, r.env.board]), [['templates_uncaught', 'uncaught_error', undefined]], 'once, under the page\'s own name, and nothing for the extension or the lost connection');
      ok('an error on a page without a report of its own is reported once, under that page\'s name');
      noWords(reports);
    } finally { await S.close(); }
  }
  ok('no report carries the card\'s title or any words');
  // 7. A tab that died is reported when it opens again; a plain reload and a copied tab are not (30 Dec 2026).
  {
    const { S, page, reports } = await env();
    try {
      const note = pg => pg.evaluate(() => sessionStorage.getItem('syncview_tab_open_v1'));
      const died = () => reports.filter(r => /_tab_died$/.test(r.operation || ''));
      const ready = pg => pg.waitForFunction(() => sessionStorage.getItem('syncview_tab_open_v1'), null, { timeout: 15000 });
      await ready(page);
      await S.openCalendar(page); await ready(page); await sleep(3500);
      assert.equal(died().length, 0, 'a plain reload is not a dead tab');
      ok('a plain reload reports nothing');
      // A copied tab starts with the first one's note while the first is still open.
      const copied = await note(page);
      const copy = await S.newPage();
      await copy.addInitScript(n => { if (!window.name) { window.name = 'x'; sessionStorage.setItem('syncview_tab_open_v1', n); sessionStorage.setItem('sv_typed_tab', JSON.parse(n).tab); } }, copied);
      await S.openCalendar(copy); await copy.waitForFunction(n => { const now = sessionStorage.getItem('syncview_tab_open_v1'); return now && JSON.parse(now).tab !== JSON.parse(n).tab; }, copied, { timeout: 15000 });
      await sleep(3500);
      assert.equal(died().length, 0, 'a copied tab is not a dead tab');
      await copy.close();
      ok('a copied tab reports nothing');
      // A page that is killed never takes its note away. Its report also waits for the split build's later parts, held
      // back here: one of them says whether this is a client link.
      const later = await laterParts(page); let held = 0;
      if (later.length) await page.route(u => later.some(f => u.pathname.endsWith('/' + f)), async route => { held++; await sleep(1500); try { await route.fallback(); } catch (e) {} });
      await page.evaluate(() => { Storage.prototype.removeItem = () => {}; });
      await S.openCalendar(page);
      const r = await until(() => died()[0], 'the dead tab is reported');
      assert(!later.length || held > 0, 'the later parts were held back');
      assert.equal(r.operation, 'calendar_tab_died');
      assert.equal(r.env && r.env.code, 'tab_died');
      assert.match(r.message, /^Tab died on \w+( after \w+)?, open \d+ s, (Chrome \d+|other browser)$/);
      ok('a tab that died is reported once it opens again: ' + r.message);
      await S.openCalendar(page); await ready(page); await sleep(3500);
      assert.equal(died().length, 1, 'and only once');
      noWords(reports);
    } finally { await S.close(); }
  }
  console.log('calendar-reports-browser: the Calendar reports refused saves that recovered, reloads mid-save, dropped presses and uncaught errors, with no words ✅');
})().catch(e => { console.error(e); process.exit(1); });
