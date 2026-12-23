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
 *   6. a duplicated tab gets a name of its own, and a refreshed one keeps its name;
 *   7. words that were held before that press, and that the card still shows, go with it;
 *   8. two presses on one part, then a refresh while the first is still being saved: the second one wins (OPEN_REPAIRS 919), on one part and
 *      for Set all;
 *   9. somebody changed several parts and this screen is still from before: a press on one part asks, and the other parts show
 *      what the server says at once (OPEN_REPAIRS 924).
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
  if (process.env.SYNCING_ONLY && !name.startsWith(process.env.SYNCING_ONLY)) return;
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

  if (!process.env.SYNCING_ONLY) for (const gaps of [[300, 1300], [800, 2500]]) await Promise.all(gaps.map(async gap => {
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

  await scene('7. An earlier press that was held', 1, async t => {
    const [a] = t.pages;
    await stillSyncing(a);
    await a.evaluate(() => { const p = calState.posts.find(p => p.id === 'p_t1');
      p.caption = 'Words that were held'; p._writeUiHeldSourceEdits = { video_status: p.video_status, caption: p.caption, name: 'An older name' }; });
    const name = t.S.card('p_t1').name;
    await t.press(a, 'Kasper Approval', 'video');
    expect(await until(() => t.saved('Kasper Approval', 'kasper_approval') && t.S.card('p_t1').caption === 'Words that were held', 6000), 'the held words are saved with the status (' + t.now() + ', ' + t.S.card('p_t1').caption + ')');
    expect(t.S.card('p_t1').name === name, 'but not a held value the card no longer shows');
    expect(!(await t.shown(a)).held, 'and nothing is held any more');
  });

  for (const gap of [150, 800, 1500]) await scene('8. Two presses, then a refresh ' + gap + ' ms after the second', 1, async t => {
    const [a] = t.pages;
    t.gateway = 1500;
    await t.press(a, 'Kasper Approval', 'video');
    await H.sleep(200);
    await t.press(a, 'Client Approval', 'video');
    await H.sleep(gap);
    await t.S.openCalendar(a);
    expect(await until(() => t.saved('Client Approval', 'client_approval'), 15000), 'the second press is what is saved (' + t.now() + ')');
    await H.sleep(2500);
    expect(t.saved('Client Approval', 'client_approval') && (await t.shown(a)).video === 'Client Approval', 'and it stays, on the card too (' + t.now() + ', ' + (await t.shown(a)).video + ')');
  });
  for (const gap of [150, 900]) await scene('8. Set all twice, then a refresh ' + gap + ' ms after the second', 1, async t => {
    const [a] = t.pages;
    t.gateway = 1200;
    await t.press(a, 'Client Approval');
    await H.sleep(300);
    await t.press(a, 'Kasper Approval');
    await H.sleep(gap);
    await t.S.openCalendar(a);
    expect(await until(() => t.saved('Kasper Approval', 'kasper_approval', true), 20000), 'the second one is saved on every part (' + t.now() + ', ' + t.S.card('p_t1').graphic_status + ', ' + t.S.card('p_t1').caption_status + ')');
  });

  await scene('9. A press on a screen from before', 1, async t => {
    const [a] = t.pages, c = t.S.card('p_t1');
    const words = () => a.evaluate(() => { const p = calState.posts.find(p => p.id === 'p_t1'); return [p.video_status, p.graphic_status, p.caption_status, p.status].join(); });
    Object.assign(c, { video_status: 'N/A', graphic_status: 'N/A', caption_status: 'N/A', status: 'N/A', updated_at: new Date().toISOString() });
    await t.press(a, 'Kasper Approval', 'graphic');
    expect(await until(() => a.evaluate(() => !!_calConflicts.p_t1?.fields.graphic_status), 6000), 'the card asks which one to keep');
    expect(await words() === 'N/A,N/A,N/A,N/A', 'and every other part already says what the server says (' + await words() + ')');
    c.scheduled_date = '2031-03-04'; c.updated_at = new Date().toISOString();
    await a.evaluate(() => loadCalendarPosts({ background: true })); await H.sleep(800);
    expect(await a.evaluate(() => calState.posts.find(p => p.id === 'p_t1').scheduled_date) === '2031-03-04', 'the next read brings in the rest of the card');
    expect(c.video_status === 'N/A' && c.graphic_status === 'N/A', 'and nothing of theirs was saved over');
    await t.S.openCalendar(a);
    const box = a.locator('#confirmOverlay.active');
    expect(await until(() => box.count(), 8000) && /Set it to “Kasper Approval”/.test(await box.innerText()), 'a refresh does not lose the question: the page asks it again');
    await a.locator('#confirmOverlay.active').getByRole('button', { name: 'Set it', exact: true }).click();
    expect(await until(() => c.graphic_status === 'Kasper Approval', 8000) && c.video_status === 'N/A' && c.caption_status === 'N/A', 'Set it saves that part only (' + [c.video_status, c.graphic_status, c.caption_status].join() + ')');
  });

  for (const gap of [100, 700]) await scene('10. Dragged to one day and then another, then a refresh ' + gap + ' ms after the second', 1, async t => {
    const [a] = t.pages, c = t.S.card('p_t1');
    t.card = 900;
    const [one, two] = [3, 4].map(d => '2031-03-0' + d);
    await a.evaluate(iso => _calMovePostToDate('p_t1', iso), one);
    await H.sleep(300);
    await a.evaluate(iso => _calMovePostToDate('p_t1', iso), two);
    await H.sleep(gap);
    await t.S.openCalendar(a);
    expect(await until(() => c.scheduled_date === two, 12000), 'the post is on the second day (' + c.scheduled_date + ')');
    await H.sleep(2000);
    expect(c.scheduled_date === two && await a.evaluate(() => calState.posts.find(p => p.id === 'p_t1').scheduled_date) === two, 'and stays there');
  });
  await scene('11. A day the server refuses', 1, async t => {
    const [a] = t.pages, c = t.S.card('p_t1'), was = c.scheduled_date;
    await t.S.ctx.route('**/functions/v1/calendar-upsert*', route => route.request().method() === 'POST'
      ? route.fulfill({ status: 403, headers: H.CORS, contentType: 'application/json', body: '{"ok":false,"error":"forbidden"}' }) : route.fallback());
    await a.evaluate(() => _calMovePostToDate('p_t1', '2031-03-05'));
    expect(await until(() => a.evaluate(w => calState.posts.find(p => p.id === 'p_t1').scheduled_date === w, was), 8000), 'the post is back on its day');
    expect(await a.evaluate(() => !Object.keys(localStorage).some(k => /^sv_typed_boxes/.test(k) && /2031-03-05/.test(localStorage.getItem(k)))), 'and the refused day is not tried again after a refresh');
  });
})().then(() => {
  if (failures.length) { console.error('\n' + failures.length + ' failed'); process.exit(1); }
  console.log('\nA status on a card that is still syncing is never lost');
}).catch(e => { console.error(e); process.exit(1); });
