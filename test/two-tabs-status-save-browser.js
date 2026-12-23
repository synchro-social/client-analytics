'use strict';
/*
 * A STATUS PRESSED WITH THE SAME CLIENT OPEN IN A SECOND TAB IS SAVED (big check, 22 Dec 2026, OPEN_REPAIRS 904;
 * src/index/290 _writeUiReplayJournalGroupOwned, 170 _calFlushCardSave).
 *
 * A save writes itself down in the browser until its card is saved too. A second tab that refreshed meanwhile found that
 * note, took the card's lock and finished the save again; when its own list was replaced under it, it sent the statuses
 * again and waited for the lock it held itself, for good. The next press in the first tab waited behind it with no error.
 * Real browser, two real tabs of one browser (one localStorage, one set of locks), fully offline, fictional data:
 *   1. "Set all" in one tab while the other refreshes over and over, then "Set all" again: both are saved, on the card and
 *      on its work items, no lock is left behind and the journal is empty;
 *   2. the second tab never sends a status of its own, so it cannot put an older one back;
 *   3. a lock that another tab really does not let go of (one still on an older version): the press ends as not saved and
 *      says to close the other tab, and Retry saves it once the lock is free.
 */
const H = require('./helpers/trialcheck-lib');

const failures = [];
const expect = (value, message) => { console.log((value ? '  ok  ' : 'FAIL  ') + message); if (!value) failures.push(message); };
const until = async (fn, ms) => { for (const t = Date.now(); Date.now() - t < ms; await H.sleep(100)) if (await fn()) return true; return false; };
const LOCK = 'syncview-source-repair-flight:calendar|fixtureclient|p_t1';

(async () => {
  const E = await H.staffEnv(), { S } = E;
  try {
    const a = await E.open(1440, 900), b = await E.open(1440, 900);
    const item = team => S.deliv.find(d => d.card_id === 'p_t1' && d.team === team);
    // As production-write answers "did this one land?": its own receipt, and nothing is written.
    const landed = new Map();
    await S.ctx.route('**/functions/v1/production-write*', async route => {
      const body = route.request().postDataJSON?.() || {};
      if (body.operation !== 'status') return route.fallback();
      if (!body.reconcile_only) { landed.set(body.request_id, body.status); return route.fallback(); }
      await H.sleep(500);
      const d = S.deliv.find(x => x.id === body.id), done = landed.has(body.request_id);
      return route.fulfill({ status: 200, contentType: 'application/json', headers: H.CORS, body: JSON.stringify({ ok: true, complete: done, native_committed: done,
        outcome: done ? 'committed_exact' : 'absent', row: { ...d, card_id: 'p_t1' } }) });
    });
    const fromB = [];
    b.on('request', r => { if (/production-write/.test(r.url()) && r.method() === 'POST') { const q = r.postDataJSON(); if (q.operation === 'status' && !q.reconcile_only) fromB.push(q.status); } });
    let slow = 1;
    await S.ctx.route('**/functions/v1/calendar-upsert*', async route => {
      if (route.request().method() === 'POST' && slow) { slow = 0; await H.sleep(4000); }
      return route.fallback();
    });
    const setAll = status => a.evaluate(s => _calStatusPick('p_t1', s), status);
    const saved = (word, slug) => { const c = S.card('p_t1'); return c.video_status === word && c.graphic_status === word && c.caption_status === word && item('video').status === slug && item('graphics').status === slug; };
    const idle = () => a.evaluate(async () => !_calSaveInFlight.p_t1 && !_calPendingEdits.p_t1 && !(await navigator.locks.query()).held.some(l => /flight/.test(l.name)) && !JSON.parse(localStorage.getItem('syncview_write_ui_source_repairs_v1') || '[]').length);

    await setAll('Client Approval');
    await until(() => landed.size === 2, 5000);
    for (let i = 0; i < 10; i++) { await b.evaluate(() => { loadCalendarPosts({ background: true }); }); await H.sleep(300); }
    expect(await until(() => saved('Client Approval', 'client_approval'), 8000), 'the first press is saved, on the card and its work items');
    await setAll('Kasper Approval');
    expect(await until(() => saved('Kasper Approval', 'kasper_approval'), 10000), 'pressed again with the other tab open, the second is saved too (' + S.card('p_t1').video_status + ', ' + item('video').status + ')');
    expect(await until(idle, 10000), 'nothing is left waiting: no save, no lock, no unfinished note');
    expect(!fromB.length, 'the other tab sent no status of its own (' + fromB.join(', ') + ')');
    await H.sleep(1500);
    expect(saved('Kasper Approval', 'kasper_approval'), 'and it stays');

    if (failures.length) return;   // the rest needs a free lock
    await b.evaluate(name => new Promise(held => { navigator.locks.request(name, () => { held(); return new Promise(free => { window.freeLock = free; }); }); }), LOCK);
    await a.clock.install();
    await setAll('Approved');
    await H.sleep(1500);
    expect(await a.evaluate(() => !calState.posts.find(p => p.id === 'p_t1')._saveError), 'a lock another tab keeps is waited for');
    await a.clock.fastForward(61000);
    expect(await until(() => a.evaluate(() => !!calState.posts.find(p => p.id === 'p_t1')._saveError), 8000), 'after a minute the press ends as not saved, instead of waiting for good');
    const said = await a.evaluate(() => [document.getElementById('confirmOverlay').innerText, calState.posts.find(p => p.id === 'p_t1')._saveError].join(' | '));
    expect((said.match(/another SyncView tab/gi) || []).length === 2, 'and says that another SyncView tab is in the way, in the notice and on the card (' + said.replace(/\s+/g, ' ').slice(0, 300) + ')');
    await b.evaluate(() => freeLock());
    await a.evaluate(() => _calRetrySave('p_t1'));
    expect(await until(() => saved('Approved', 'approved'), 10000), 'Retry saves it once the other tab lets go (' + S.card('p_t1').video_status + ', ' + item('video').status + ')');
    expect(!E.errors.length, 'no page errors (' + E.errors.join(' | ') + ')');
  } finally { await S.close(); }
})().then(() => {
  if (failures.length) { console.error('\n' + failures.length + ' failed'); process.exit(1); }
  console.log('\nTwo tabs on one client: every press is saved');
}).catch(e => { console.error(e); process.exit(1); });
