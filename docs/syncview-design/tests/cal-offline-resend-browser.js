'use strict';
/* cal-offline-resend-browser.js -- session Gauntlet, 2026-10-18.
 *
 * A Calendar card edit made while the network is down fails with
 * "Save failed · Retry". When the browser came back online nothing resent it:
 * the card stayed red and the text stayed unsaved until the person found and
 * clicked Retry (measured live on the test client, twice). Now coming back
 * online presses Retry for every card whose save failed for lack of a network,
 * and for nothing else: a save the server refused still waits for the person.
 *
 * Fully mocked (lost-work-lib.js); nothing reaches a live backend. Runs once
 * per card writer: calendar-upsert and calendar-card-write.
 */
const { createEnv, sleep } = require('./lost-work-lib');
const failures = [];
const check = (c, m) => { console.log((c ? '  ok  ' : 'FAIL  ') + m); if (!c) failures.push(m); };

async function typeCaption(page, pid, text) {
  return page.evaluate(([id, v]) => {
    const ta = document.querySelector(`textarea.cal-fld-cap[data-pid="${id}"]`);
    if (!ta) return 'no-caption';
    ta.focus();
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, v);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.blur();
    return 'ok';
  }, [pid, text]);
}
const markOf = (page, pid) => page.evaluate((id) => {
  const tag = document.querySelector(`[data-saving="${id}"]`);
  return tag && tag.classList.contains('is-error') ? 'error' : 'ok';
}, pid);
async function waitFor(fn, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await sleep(200); }
  return false;
}

async function run(cardWrite) {
  const lane = cardWrite ? 'calendar-card-write' : 'calendar-upsert';
  const S = await createEnv({ cardWrite });
  try {
    const A = await S.newPage(); await S.openCalendar(A);
    // 1. Offline: the save fails and says so.
    S.offline = true;
    await A.evaluate(() => window.dispatchEvent(new Event('offline')));
    check(await typeCaption(A, 'p_t1', 'Typed while offline') === 'ok', lane + ': caption typed while offline');
    check(await waitFor(async () => await markOf(A, 'p_t1') === 'error', 8000), lane + ': the card says the save failed');
    check(S.card('p_t1').caption === 'A fictional caption.', lane + ': nothing reached the server while offline');
    // 2. Back online: it is resent with no click.
    S.offline = false;
    const before = S.upserts.length;
    await A.evaluate(() => window.dispatchEvent(new Event('online')));
    const landed = await waitFor(async () => S.card('p_t1').caption === 'Typed while offline', 8000);
    check(landed, lane + ': back online, the caption reaches the server with no click (' + (S.upserts.length - before) + ' write(s))');
    check(await waitFor(async () => await markOf(A, 'p_t1') === 'ok', 5000), lane + ': the red mark clears');

    // 2b. A teammate changes OTHER fields while this tab is offline. The resend carries only
    //     what this person changed (the caption), never this tab's older copy of the rest.
    S.offline = true;
    await A.evaluate(() => window.dispatchEvent(new Event('offline')));
    check(await typeCaption(A, 'p_t1', 'Second offline text') === 'ok', lane + ': a second caption typed while offline');
    check(await waitFor(async () => await markOf(A, 'p_t1') === 'error', 8000), lane + ': that save fails and says so');
    S.setCardField('p_t1', { name: 'Renamed by a teammate', scheduled_date: '2026-10-12', asset_url: 'https://example.invalid/teammate.mp4' }, 'teammate');
    S.offline = false;
    const before2 = S.upserts.length;
    await A.evaluate(() => window.dispatchEvent(new Event('online')));
    check(await waitFor(async () => S.card('p_t1').caption === 'Second offline text', 8000), lane + ': back online, the second caption lands');
    const resent = S.upserts.slice(before2).map(u => Object.keys(u.post).filter(k => k !== 'id').sort().join(','));
    check(resent.length > 0 && resent.every(k => !/(^|,)(name|scheduled_date|asset_url)(,|$)/.test(k)), lane + ': the resend carries only the caption (' + JSON.stringify(resent) + ')');
    const c2 = S.card('p_t1');
    check(c2.name === 'Renamed by a teammate' && c2.scheduled_date === '2026-10-12' && c2.asset_url === 'https://example.invalid/teammate.mp4', lane + ': the teammate\'s name, date and video link survive (' + [c2.name, c2.scheduled_date, c2.asset_url].join(' | ') + ')');
    await waitFor(async () => await markOf(A, 'p_t1') === 'ok', 5000);

    // 2c. A refresh lands BEFORE the browser is back online (a realtime echo of a teammate's caption edit).
    //     The resend must still carry this person's text, not the teammate's value the refresh put on the card
    //     (Codex review of #2209).
    S.offline = true;
    await A.evaluate(() => window.dispatchEvent(new Event('offline')));
    check(await typeCaption(A, 'p_t1', 'Third offline text') === 'ok', lane + ': a third caption typed while offline');
    check(await waitFor(async () => await markOf(A, 'p_t1') === 'error', 8000), lane + ': that save fails and says so');
    S.setCardField('p_t1', { name: 'Renamed again by a teammate' }, 'teammate');
    S.offline = false;
    const logMark = S.log.length;
    await S.realtime();
    await sleep(4000);
    const before3 = S.upserts.length;
    await A.evaluate(() => window.dispatchEvent(new Event('online')));
    check(await waitFor(async () => S.card('p_t1').caption === 'Third offline text', 8000),
      lane + ': after a refresh and then back online, this person\'s caption lands (' + S.card('p_t1').caption + ', ' + (S.upserts.length - before3) + ' write(s))');
    await waitFor(async () => await markOf(A, 'p_t1') === 'ok', 5000);

    // 3. A save the SERVER refused is not resent by coming online.
    S.behave['cal-upsert'] = { mode: 'http', status: 400, body: { ok: false, error: 'Refused by the server for this test' }, commit: false, times: 1 };
    check(await typeCaption(A, 'p_t1', 'Refused text') === 'ok', lane + ': a second caption, refused by the server');
    const refusedSent = await waitFor(async () => S.upserts.some(u => u.post.caption === 'Refused text'), 8000);
    await sleep(600);
    check(refusedSent && await markOf(A, 'p_t1') === 'error', lane + ': the card says that save failed');
    const mark = S.upserts.length;
    await A.evaluate(() => window.dispatchEvent(new Event('online')));
    await sleep(2500);
    check(S.upserts.length === mark, lane + ': coming online does not resend a refused save (' + (S.upserts.length - mark) + ' write(s))');

    // 4. Words and a status that wait for the connection belong to who made them. That person signs out, and somebody
    //    else signs in on the same page: nothing of it goes out by itself under the second name. It goes as soon as
    //    the first person is back.
    const signIn = id => A.evaluate(id => {
      _syncviewStaffIdentitySave({ key: 'k-' + id, role: 'admin', member: { id, name: 'Person ' + id, role: 'admin' }, verified_at: new Date().toISOString() });
      _syncviewAcceptStaffVerification();
    }, id);
    const keys = [];
    A.on('request', r => {
      if (r.method() === 'POST' && /\/functions\/v1\/(calendar-upsert|calendar-card-write|production-write|deliverable-write)/.test(r.url())) keys.push(r.headers()['x-syncview-key'] || 'nobody');
    });
    for (const [failed, mine, status] of [[true, 'Mine, not theirs', 'For SMM Approval'], [false, 'Mine again', 'In Progress']]) {
      const before = S.card('p_t1').video_status;
      await signIn('m1');
      S.offline = true;
      await A.evaluate(() => window.dispatchEvent(new Event('offline')));
      check(await typeCaption(A, 'p_t1', mine) === 'ok', lane + ': a caption typed while offline, before signing out (' + mine + ')');
      await A.evaluate(to => _calStatusPick('p_t1', to, 'video'), status);
      check(await waitFor(async () => await markOf(A, 'p_t1') === 'error', 8000), lane + ': it is not saved yet');
      // Both ways round: the status has failed too when they sign out, or it is still on its way.
      if (failed) check(await waitFor(() => A.evaluate(() => !_calSaveInFlight.p_t1 && !_calPendingEdits.p_t1), 15000), lane + ': the status has failed too');
      await A.evaluate(() => _syncviewStaffSignOut());
      keys.length = 0;
      // The connection comes back with somebody else signed in already, or with nobody.
      if (failed) await signIn('m2');
      S.offline = false;
      if (!failed) {
        await A.evaluate(() => window.dispatchEvent(new Event('online')));
        await sleep(2500);
        check(!keys.length, lane + ': signed out, nothing goes out without a name (' + keys.join(',') + ')');
        await signIn('m2');
      }
      await A.evaluate(() => window.dispatchEvent(new Event('online')));
      await sleep(3000);
      check(!keys.length && S.card('p_t1').video_status === before, lane + ': nothing goes out under the name of somebody else (' + keys.join(',') + ')');
      await A.evaluate(() => _syncviewStaffSignOut());
      await A.evaluate(() => { _syncviewOpenStaffIdentity(); });   // the real sign-in form this time
      await A.waitForSelector('#staffIdentityKey');
      await A.evaluate(() => {
        document.getElementById('staffIdentityMember').value = 'm1';
        document.getElementById('staffIdentityKey').value = 'k-m1';
        document.getElementById('staffIdentityKey').form.requestSubmit();
      });
      check(await waitFor(async () => S.card('p_t1').caption === mine && S.card('p_t1').video_status === status, 9000),
        lane + ': the first person is back, and both are saved (' + S.card('p_t1').caption + ', ' + S.card('p_t1').video_status + ')');
      check(keys.length > 0 && keys.every(k => k === 'k-m1'), lane + ': under their own name (' + [...new Set(keys)].join(',') + ')');
    }
    check(A.errors.length === 0, lane + ': no page errors ' + JSON.stringify(A.errors));
  } finally { await S.close(); }
}

// 5. Each change answers for itself: a failure of one is never read as the failure, or the success, of another.
async function apart() {
  const fresh = async (what, go) => {
    const S = await createEnv({});
    try {
      const A = await S.newPage();
      await S.openCalendar(A);
      await go(S, A);
      check(A.errors.length === 0, what + ': no page errors ' + JSON.stringify(A.errors));
    } finally { await S.close(); }
  };
  const idle = A => waitFor(() => A.evaluate(() => !_calSaveInFlight.p_t1 && !_calPendingEdits.p_t1), 20000);
  const put = (A, field, value) => A.evaluate(([field, value]) => {
    const post = calState.posts.find(p => p.id === 'p_t1');
    post[field] = value;
    (_calPendingEdits.p_t1 = _calPendingEdits.p_t1 || {})[field] = value;
    _calFlushCardSave('p_t1');
  }, [field, value]);

  // The server refused a link while its person was signing out, and a teammate has set a newer one since.
  await fresh('refused while signing out', async (S, A) => {
    S.behave['cal-upsert'] = { delay: 1500, mode: 'http', status: 400, body: { ok: false, error: 'refused' }, commit: false, times: 1 };
    await put(A, 'asset_url', 'https://example.invalid/older.mp4');
    await waitFor(async () => S.upserts.length > 0, 8000);
    const identity = await A.evaluate(() => { const was = _syncviewStaffIdentityLoad(); _syncviewStaffSignOut(); return was; });
    await idle(A);
    S.setCardField('p_t1', { asset_url: 'https://example.invalid/newer.mp4' }, 'teammate later');
    await S.realtime();
    await sleep(3000);
    await A.evaluate(was => { _syncviewStaffIdentitySave(was); _syncviewAcceptStaffVerification(); _calUnsentSignedIn(); }, identity);
    await sleep(2500);
    check(S.card('p_t1').asset_url === 'https://example.invalid/newer.mp4', 'refused while signing out: the newer link stays (' + S.card('p_t1').asset_url + ')');
  });

  // A caption note whose card save failed while another change on the card waited its turn.
  await fresh('caption note', async (S, A) => {
    S.behave['cal-upsert'] = { delay: 1500, mode: 'reject', times: 2 };
    await A.evaluate(() => {
      const now = new Date().toISOString();
      _noteOutboxPut({ id: 'cmt_cap_1', surface: 'notes', kind: 'note', pid: 'p_t1', comp: 'caption', parent_id: null, body: 'Caption note words', author: 'x', role: 'smm', audience: 'internal', is_tweak: false, created_at: now, at: Date.now(), state: 'sending' });
      _noteOutboxSend('cmt_cap_1').then(ok => { window.noteSent = ok; });
    });
    await waitFor(async () => S.upserts.length > 0, 8000);
    await put(A, 'cta', 'Queued behind the note');
    await waitFor(() => A.evaluate(() => 'noteSent' in window), 15000);
    const kept = await A.evaluate(() => [window.noteSent, (_noteOutboxGet('cmt_cap_1') || {}).state]);
    check(kept[0] === false && kept[1] === 'failed', 'caption note: not saved, so it is kept and says so (' + kept.join(', ') + ')');
  });

  // Words for one trial version move no status: an older status the server refused is not theirs.
  await fresh('words only', async (S, A) => {
    S.behave['gw:status'] = { mode: 'http', status: 409, body: { ok: false, error: 'invalid_transition' }, commit: false, times: 5 };
    await A.evaluate(() => _calStatusPick('p_t1', 'For SMM Approval', 'video'));
    await waitFor(async () => await markOf(A, 'p_t1') === 'error', 8000);
    await idle(A);
    delete S.behave['gw:status'];
    await A.evaluate(() => { _calReviewState.drafts['p_t1|video'] = 'Shorten the intro'; _calReviewRequestTweak('p_t1', 'video', { keepStatus: true }); });
    await waitFor(async () => /Shorten the intro/.test(S.card('p_t1').video_tweaks || ''), 15000);
    await waitFor(() => A.evaluate(() => !_calReviewState.saving['p_t1|video']), 15000);
    const now = await A.evaluate(() => [_calReviewState.errors['p_t1|video'] || '', _calReviewState.drafts['p_t1|video'] || '']);
    check(/Shorten the intro/.test(S.card('p_t1').video_tweaks || '') && !now[0] && !now[1], 'words only: saved, and shown as saved (' + now.join(' | ') + ')');
  });
}

(async () => {
  await run(false);
  await run(true);
  await apart();
  if (failures.length) { console.error('\ncal-offline-resend: ' + failures.length + ' FAILED\n- ' + failures.join('\n- ')); process.exit(1); }
  console.log('\ncal-offline-resend: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });
