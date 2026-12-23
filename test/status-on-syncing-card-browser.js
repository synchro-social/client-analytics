'use strict';
/*
 * A STATUS PRESSED WHILE AN EARLIER SAVE OF THE CARD IS STILL BEING FINISHED IS NEVER LOST (big check on the real site,
 * 23 Dec 2026, OPEN_REPAIRS 912; src/index/290 _writeUiReplayJournalGroupOwned, _writeUiJournalCoversRepairRefs,
 * _writeUiNewSinceRepair, 120 _writeUiTab and _writeUiOtherTabSaving, 170 and 280 the card saves).
 *
 * Real browser, real tabs of one browser, fully offline, fictional data:
 *   1. a card that says "Saved, syncing" for a save whose note is gone: the next status is sent and saved, and the words go;
 *   2. the same with that save's note still there, beside a pointer to one that is gone;
 *   3. a status pressed while this page is asking the server about the older save: the newer one stays and is saved;
 *   4. a tab leaves the fresh note of another open tab alone, and finishes it at once when that tab is closed;
 *   5. a status pressed in one tab 0.3 to 2.5 seconds after the other: saved, or the card asks which one to keep;
 *   6. a duplicated tab gets a name of its own, and a refreshed one keeps its name.
 */
const H = require('./helpers/trialcheck-lib');

const failures = [];
const expect = (value, message) => { console.log((value ? '  ok  ' : 'FAIL  ') + message); if (!value) failures.push(message); };
const until = async (fn, ms) => { for (const t = Date.now(); Date.now() - t < ms; await H.sleep(100)) if (await fn()) return true; return false; };
const NOTES = 'syncview_write_ui_source_repairs_v1';

async function stage(tabs) {
  const E = await H.staffEnv(), { S } = E, pages = [];
  for (let i = 0; i < tabs; i++) pages.push(await E.open(1440, 900));
  const t = { E, S, pages, asks: [], answer: null, bump: null, gateway: 0, card: 0, landed: new Map() };
  const item = team => S.deliv.find(d => d.card_id === 'p_t1' && d.team === team);
  const from = r => { try { return pages.indexOf(r.frame().page()); } catch (e) { return -1; } };
  // As production-write answers "did this one land?": its own receipt, and nothing is written.
  await S.ctx.route('**/functions/v1/production-write*', async route => {
    const body = route.request().postDataJSON?.() || {};
    if (body.operation !== 'status') return route.fallback();
    if (body.reconcile_only) {
      t.asks.push(from(route.request()));
      if (t.answer) await t.answer;
      const d = S.deliv.find(x => x.id === body.id), done = t.landed.has(body.request_id);
      return route.fulfill({ status: 200, contentType: 'application/json', headers: H.CORS, body: JSON.stringify({ ok: true, complete: done, native_committed: done,
        outcome: done ? 'committed_exact' : 'absent', row: { ...d, card_id: 'p_t1' } }) }).catch(() => {});
    }
    await H.sleep(t.gateway);
    t.landed.set(body.request_id, body.status);
    // The server puts either part's status on the card's row at once; the shared offline server does it for the video only.
    if (body.id === item('graphics').id) S.card('p_t1').graphic_status = body.status.split('_').map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
    if (t.bump) setTimeout(t.bump, 300);
    return route.fallback();
  });
  await S.ctx.route('**/functions/v1/calendar-upsert*', async route => {
    if (route.request().method() === 'POST') { if (t.cardFails) return route.abort().catch(() => {}); await H.sleep(t.card); if (t.bump) setTimeout(t.bump, 300); }
    return route.fallback();
  });
  t.press = (page, word, part) => page.evaluate(([s, c]) => _calStatusPick('p_t1', s, c), [word, part || '']);
  t.saved = (word, slug, all) => { const c = S.card('p_t1'); return c.video_status === word && item('video').status === slug
    && (!all || c.graphic_status === word && c.caption_status === word && item('graphics').status === slug); };
  t.shown = page => page.evaluate(() => { const p = calState.posts.find(p => p.id === 'p_t1');
    return { video: p.video_status, chip: !!p._saveError || !!p._writeUiRetrySourceAt, held: Object.keys(p._writeUiHeldSourceEdits || {}).length }; });
  t.notes = page => page.evaluate(k => JSON.parse(localStorage.getItem(k) || '[]').length, NOTES);
  t.now = () => S.card('p_t1').video_status + ', ' + item('video').status;
  return t;
}
// The card as a browser keeps it when its earlier save was finished by somebody else: it still points at that save.
const stillSyncing = page => page.evaluate(() => {
  const p = calState.posts.find(p => p.id === 'p_t1');
  Object.assign(p, { _writeUiRetrySourceAt: new Date(Date.now() + 5000).toISOString(), _writeUiRetryPrincipal: _writeUiPrincipalKey(), _writeUiPrecommittedNative: true,
    _writeUiRetryEdits: { video_status: p.video_status, status: p.status }, _writeUiRepairRefs: [{ key: 'gone', token: 'gone' }], _saveError: 'Source repair pending' });
});
async function scene(name, tabs, fn) {
  console.log('\n' + name);
  const t = await stage(tabs);
  try { await fn(t); expect(!t.E.errors.length, 'no page errors (' + t.E.errors.join(' | ') + ')'); } finally { await t.S.close(); }
}

(async () => {
  await scene('1. An earlier save whose note is gone', 1, async t => {
    const [a] = t.pages;
    await stillSyncing(a);
    await t.press(a, 'Kasper Approval', 'video');
    expect(await until(() => t.saved('Kasper Approval', 'kasper_approval'), 5000), 'the status is sent and saved (' + t.now() + ')');
    expect(await until(async () => !(await t.shown(a)).chip && !(await t.notes(a)), 4000), 'and the card no longer says "Saved, syncing"');
  });

  await scene('2. Its note is there, beside a pointer to one that is gone', 1, async t => {
    const [a] = t.pages;
    t.cardFails = true;
    await t.press(a, 'Client Approval', 'video');
    expect(await until(async () => t.landed.size && await a.evaluate(() => !!calState.posts.find(p => p.id === 'p_t1')._saveError), 6000), 'the status landed and the card did not: "Saved, syncing"');
    await a.evaluate(() => { calState.posts.find(p => p.id === 'p_t1')._writeUiRepairRefs.unshift({ key: 'gone', token: 'gone' }); _calSyncRetryState.clear(); });
    t.cardFails = false;
    await t.press(a, 'Kasper Approval', 'video');
    expect(await until(() => t.saved('Kasper Approval', 'kasper_approval'), 6000), 'the next status is sent and saved (' + t.now() + ')');
    expect(await until(async () => !(await t.shown(a)).chip && !(await t.notes(a)), 6000), 'and nothing is left to finish');
  });

  await scene('3. Pressed while the page asks about the older save', 1, async t => {
    const [a] = t.pages;
    t.cardFails = true;
    await t.press(a, 'Client Approval');
    await until(async () => t.landed.size === 2 && await a.evaluate(() => !!calState.posts.find(p => p.id === 'p_t1')._saveError), 6000);
    await a.evaluate(() => _calSyncRetryState.clear());
    t.cardFails = false;
    let answer; t.answer = new Promise(done => { answer = done; });
    await a.evaluate(() => { _writeUiResumeSourceRepairs(); });
    expect(await until(() => t.asks.length, 4000), 'the page asks whether the older one landed');
    await t.press(a, 'Kasper Approval');
    await H.sleep(500);
    answer();
    expect(await until(() => t.saved('Kasper Approval', 'kasper_approval', true), 8000), 'the newer one is saved on every part (' + t.now() + ')');
    expect((await t.shown(a)).video === 'Kasper Approval', 'and it is what the card shows');
    expect(await until(async () => !(await t.shown(a)).chip && !(await t.notes(a)), 6000), 'and nothing is left to finish');
  });

  await scene('4. A note of another tab', 2, async t => {
    const [a, b] = t.pages;
    t.cardFails = true;
    await t.press(a, 'Client Approval', 'video');
    await until(() => t.landed.size, 5000);
    await a.evaluate(() => _calSyncRetryState.forEach(s => { clearTimeout(s.timer); }));
    for (let i = 0; i < 4; i++) { await b.evaluate(() => { _writeUiResumeSourceRepairs(); }); await H.sleep(200); }
    expect(!t.asks.includes(1), 'while that tab is open the other one leaves it alone');
    t.cardFails = false;
    await a.close();
    expect(await until(async () => { await b.evaluate(() => { _writeUiResumeSourceRepairs(); }); return t.asks.includes(1); }, 4000) && await until(async () => !(await t.notes(b)), 5000), 'once it is closed the other one finishes it');
    expect(t.saved('Client Approval', 'client_approval'), 'and the status is on the card (' + t.now() + ')');
  });

  for (const gaps of [[300, 1300], [800, 2500]]) await Promise.all(gaps.map(async gap => {
    const t = await stage(2), [a, b] = t.pages;
    try {
      t.gateway = 600; t.card = 600;
      t.bump = () => t.pages.forEach(p => p.evaluate(() => { loadCalendarPosts({ background: true }); }).catch(() => {}));
      await t.press(a, 'Client Approval');
      await H.sleep(gap);
      await b.evaluate(() => window.dispatchEvent(new Event('focus')));
      await t.press(b, 'Kasper Approval');
      await H.sleep(6500);
      const asked = await b.evaluate(() => Object.keys(_calConflicts.p_t1?.fields || {}));
      const c = t.S.card('p_t1');
      const kept = ['video', 'graphic', 'caption'].every(k => c[k + '_status'] === 'Kasper Approval' || asked.includes(k + '_status'));
      expect(kept, '5. pressed ' + gap + ' ms after the other tab: ' + (asked.length ? 'the card asks about ' + asked.join(', ') + ', the rest is saved' : 'saved') + ' (' + t.now() + ')');
      expect(!(await t.notes(b)), '   and no note is left');
    } finally { await t.S.close(); }
  }));

  await scene('6. The name of a tab', 1, async t => {
    const [a] = t.pages;
    const name = p => p.evaluate(async () => { _writeUiTab(); await _writeUiTabReady; return _writeUiTab(); });
    const first = await name(a);
    // A duplicated tab starts with a copy of the other one's own storage.
    const copy = await t.S.newPage();
    await copy.addInitScript(id => sessionStorage.setItem('sv_typed_tab', id), first);
    await t.S.openCalendar(copy);
    expect(await name(copy) !== first, 'a duplicated tab takes a name of its own');
    await t.S.openCalendar(a);
    expect(await name(a) === first, 'a refreshed one keeps its name');
  });
})().then(() => {
  if (failures.length) { console.error('\n' + failures.length + ' failed'); process.exit(1); }
  console.log('\nA status on a card that is still syncing is never lost');
}).catch(e => { console.error(e); process.exit(1); });
