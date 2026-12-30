'use strict';
/* lost-work-conflict-browser.js -- OPEN_REPAIRS 314, item 2.
 *
 * Two people (or two tabs) on one Calendar card. A stale tab that changed a
 * status or typed a caption used to overwrite the other person's value with no
 * word to anyone. Now, right before a field is saved, the page reads that one
 * field fresh. If ANOTHER writer changed it since this page last saw it, the
 * save of that field is held and the card shows both values with two buttons:
 * "Keep mine" saves anyway, "Use theirs" takes theirs and sets mine aside.
 * Nothing is sent for that field until the person picks.
 *
 * Fully mocked, stateful (lost-work-lib.js); nothing reaches a live backend.
 *   T1  stale tab changes a status someone else changed      -> notice, nothing overwritten, both buttons work
 *   T2  stale tab edits a caption someone else edited        -> same
 *   T3  the person's OWN sequences                            -> NO notice
 *         status then caption, caption then status, two quick status changes,
 *         continued typing across autosaves, a blur with no change, the status
 *         bridge bumping updated_at after the person's own write
 *   T4  other writer changed a DIFFERENT field, or the same value -> NO notice
 *   T5  offline and slow reads                                 -> save behaves as before
 *   T6  Create Post left open while its batch moved (OPEN_REPAIRS 844)
 *         only the clock moved, or a different named post landed -> goes through by itself, once
 *         the same name, an unnamed post after another post, a renamed batch -> stops and says so;
 *         the next press in the same window works
 *   T7  the day, the two links and the platforms                -> the same question, on the card
 *         in Month a move that lost says so at the bottom, with one button for the person's own day;
 *         platforms picked by two people are put together, without a question;
 *         their own quick moves, an undo, and a day they left alone never ask;
 *         platforms tapped quickly while the first tap is still being saved are all kept
 */
const { createEnv, sleep } = require('./lost-work-lib');
const CARD = '.cal-card[data-pid="p_t1"]';
const failures = [];
const check = (c, m) => { console.log((c ? '  ok  ' : 'FAIL  ') + m); if (!c) failures.push(m); };

const pick = async (page, nth, slug) => {
  await page.click(CARD + ' .cal-fld-substatus-trigger >> nth=' + nth);
  await page.click('.cal-fld-status-item.cal-fld-status-' + slug);
  if (slug === 'tweaks-needed') await page.click('.tw-plain');   // it asks what to change first (199-ask-tweak)
};
const typeCaption = async (page, text) => { await page.fill(CARD + ' textarea.cal-fld-cap', text); };
const blurCaption = async (page) => { await page.evaluate(() => document.querySelector('.cal-card[data-pid="p_t1"] textarea.cal-fld-cap').blur()); };
const banner = (page) => page.evaluate(() => { const b = document.querySelector('.cal-card[data-pid="p_t1"] [data-cal-conflict]'); return b ? b.textContent.trim().replace(/\s+/g, ' ') : null; });
const pills = (page) => page.evaluate(() => [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .cal-fld-substatus-trigger')].map(b => b.textContent.trim().replace(/\s+/g, ' ')));
const capBox = (page) => page.evaluate(() => document.querySelector('.cal-card[data-pid="p_t1"] textarea.cal-fld-cap').value);
const upserts = (S, from) => S.log.slice(from).filter(l => l.key === 'cal-upsert');
const dismiss = (page) => page.evaluate(() => { const o = document.getElementById('confirmOverlay'); if (o && o.classList.contains('active')) document.getElementById('confirmYes').click(); });

async function twoTabs() {
  const S = await createEnv();
  const A = await S.newPage(); await S.openCalendar(A);
  const B = await S.newPage(); await S.openCalendar(B);     // B gets no realtime echo: a stale tab
  return { S, A, B };
}

(async () => {
  // T0: a client suggestion can have an empty stored status behind
  // "In Progress". Compare the same value the person saw on the card.
  for (const kind of ['suggestion', 'mixed', 'legacy change']) {
    const S = await createEnv();
    try {
      const card = S.card('p_t1');
      Object.assign(card, {
        video_deliverable_id: '', graphic_deliverable_id: '', caption_status: null,
        video_status: kind === 'mixed' ? 'Tweaks Needed' : null, graphic_status: null,
        status: kind === 'mixed' ? 'Tweaks Needed' : 'In Progress'
      });
      S.deliv.length = 0;
      const A = await S.newPage();
      await S.openCalendar(A);
      check((await pills(A)).includes('Caption In Progress'), 'T0/' + kind + ': the caption starts at In Progress');
      if (kind === 'legacy change') S.setCardField(card.id, { status: 'Approved' });
      // Model the narrow read exactly. The default mock returns the whole row.
      await A.route('**/rest/v1/calendar_posts?*', async route => {
        const params = new URL(route.request().url()).searchParams;
        if (!params.has('id') || !params.has('select')) return route.fallback();
        const row = Object.fromEntries(params.get('select').split(',').map(f => [f, card[f]]));
        return route.fulfill({ json: [row], headers: { 'access-control-allow-origin': '*' } });
      });
      const mark = S.upserts.length;
      await pick(A, 2, 'n-a');
      await A.waitForFunction(() => document.querySelector('[data-cal-conflict]')
        || !Object.keys(_calSaveInFlight).length && !Object.keys(_calPendingEdits).length);
      if (kind === 'legacy change') {
        check(/Approved/.test(await banner(A)) && S.upserts.length === mark, 'T0: a changed overall on a legacy row stays protected');
        await A.click(CARD + ' [data-conflict-theirs]');
        check(/set aside/i.test(await banner(A)), 'T0: the replaced status can be recovered');
        await pick(A, 2, 'tweaks-needed');
        await A.waitForFunction(() => !Object.keys(_calSaveInFlight).length && !Object.keys(_calPendingEdits).length);
        check(card.caption_status === 'Tweaks Needed' && (await banner(A)) === null,
          'T0: choosing a new status retires the older offer to put the last choice back');
      } else {
        check((await banner(A)) === null && card.caption_status === 'N/A', 'T0/' + kind + ': a first caption status saves without a false warning');
      }
    } finally { await S.close(); }
  }

  // ---------------- T1 status ----------------
  for (const choice of ['mine', 'theirs']) {
    const { S, A, B } = await twoTabs();
    await pick(A, 0, 'for-smm-approval'); await sleep(3500);
    check(S.card('p_t1').video_status === 'For SMM Approval', 'T1/' + choice + ': tab A saved For SMM Approval');
    const mark = S.log.length;
    await pick(B, 0, 'tweaks-needed'); await sleep(3500);
    const text = await banner(B);
    check(!!text && /Video/.test(text) && /For SMM Approval/.test(text) && /Tweaks Needed/.test(text), 'T1/' + choice + ': stale tab B gets a notice naming the field and both values (' + text + ')');
    check(S.card('p_t1').video_status === 'For SMM Approval' && !S.log.slice(mark).some(l => l.key === 'gw:status'), 'T1/' + choice + ': nothing was sent and the server still holds tab A\'s status');
    check((await pills(B))[0] === 'Video For SMM Approval', 'T1/' + choice + ': tab B shows the server\'s status while it waits (' + (await pills(B))[0] + ')');
    await B.click(CARD + ' [data-cal-conflict] [data-conflict-' + choice + ']'); await sleep(3500);
    if (choice === 'mine') {
      check(S.card('p_t1').video_status === 'Tweaks Needed', 'T1/mine: Keep mine saves tab B\'s status');
      check((await pills(B))[0] === 'Video Tweaks Needed', 'T1/mine: tab B shows it');
    } else {
      check(S.card('p_t1').video_status === 'For SMM Approval' && (await pills(B))[0] === 'Video For SMM Approval', 'T1/theirs: Use theirs leaves everything as tab A set it');
    }
    if (choice === 'mine') check((await banner(B)) === null, 'T1/mine: the notice is gone after the choice');
    else {
      const aside = await banner(B);
      check(!!aside && /set aside/i.test(aside) && /Tweaks Needed/.test(aside), 'T1/theirs: the open question is closed and the set-aside choice stays recoverable (' + aside + ')');
      await B.click(CARD + ' [data-cal-conflict] [data-conflict-restore]'); await sleep(3500);
      check(S.card('p_t1').video_status === 'Tweaks Needed' && (await banner(B)) === null, 'T1/theirs: Put mine back saves it and clears the line');
    }
    check(B.errors.length === 0 && A.errors.length === 0, 'T1/' + choice + ': no page errors ' + JSON.stringify(B.errors.concat(A.errors)));
    await S.close();
  }
  // ---------------- T9: they save again while the question is open ----------------
  {
    const { S, A, B } = await twoTabs();
    await typeCaption(A, 'Their first words'); await blurCaption(A); await sleep(3000);
    await typeCaption(B, 'Mine'); await blurCaption(B); await sleep(3500);
    check(/Their first words/.test(await banner(B)), 'T9: tab B is asked');
    await typeCaption(A, 'Their second words'); await blurCaption(A); await sleep(3000);
    await B.click(CARD + ' [data-cal-conflict] [data-conflict-theirs]'); await sleep(4000);
    check((await capBox(B)) === 'Their second words' && S.card('p_t1').caption === 'Their second words',
      'T9: Use theirs ends on what they have now, not on what the question showed (' + await capBox(B) + ')');
    check(B.errors.length === 0, 'T9: no page errors ' + JSON.stringify(B.errors));
    await S.close();
  }
  // ---------------- T8: they wrote over words this page had just saved ----------------
  {
    const { S, A } = await twoTabs();
    await typeCaption(A, 'Mine, saved a moment ago'); await blurCaption(A); await sleep(3000);
    check(S.card('p_t1').caption === 'Mine, saved a moment ago', 'T8: the caption is saved');
    S.setCardField('p_t1', { caption: 'Theirs, written right after' });
    // The time a save protects its own words is nearly over.
    await A.evaluate(() => { _calLocalRecentSaves.set('p_t1', Date.now() - CAL_CONFLICT_WINDOW_MS + 4000); return loadCalendarPosts({ background: true, quiet: true }); });
    check((await capBox(A)) === 'Mine, saved a moment ago', 'T8: right after a save the page keeps the words it saved');
    await sleep(8000);
    check((await capBox(A)) === 'Theirs, written right after', 'T8: then it shows the newer words by itself (' + (await capBox(A)) + ')');
    check((await banner(A)) === null && A.errors.length === 0, 'T8: no question and no errors ' + JSON.stringify(A.errors));
    await S.close();
  }
  // ---------------- T2 caption ----------------
  for (const choice of ['mine', 'theirs']) {
    const { S, A, B } = await twoTabs();
    await typeCaption(A, 'Caption from tab A'); await blurCaption(A); await sleep(3000);
    check(S.card('p_t1').caption === 'Caption from tab A', 'T2/' + choice + ': tab A saved its caption');
    const mark = S.log.length;
    await typeCaption(B, 'Caption from tab B'); await blurCaption(B); await sleep(3500);
    const text = await banner(B);
    check(!!text && /Caption/.test(text) && /Caption from tab A/.test(text) && /Caption from tab B/.test(text), 'T2/' + choice + ': stale tab B gets a notice naming the field and both texts (' + text + ')');
    check(S.card('p_t1').caption === 'Caption from tab A' && upserts(S, mark).length === 0, 'T2/' + choice + ': nothing was sent; the server keeps tab A\'s caption');
    check((await capBox(B)) === 'Caption from tab B', 'T2/' + choice + ': the typed text is still in the box while it waits');
    await B.click(CARD + ' [data-cal-conflict] [data-conflict-' + choice + ']'); await sleep(3000);
    if (choice === 'mine') check(S.card('p_t1').caption === 'Caption from tab B', 'T2/mine: Keep mine saves tab B\'s caption');
    else {
      check(S.card('p_t1').caption === 'Caption from tab A' && (await capBox(B)) === 'Caption from tab A', 'T2/theirs: Use theirs shows tab A\'s caption and leaves the server alone');
      const set = await banner(B);
      check(!!set && /Caption from tab B/.test(set) && /set aside/i.test(set), 'T2/theirs: the typed text stays recoverable (' + set + ')');
      await B.click(CARD + ' [data-cal-conflict] [data-conflict-restore]'); await sleep(500);
      check((await capBox(B)) === 'Caption from tab B', 'T2/theirs: Put mine back restores the typed text');
    }
    check(B.errors.length === 0, 'T2/' + choice + ': no page errors');
    await S.close();
  }
  // ---------------- T3 own sequences: no notice ----------------
  {
    const S = await createEnv(); const A = await S.newPage(); await S.openCalendar(A);
    // status, then caption (the bridge bumped updated_at after the status write)
    await pick(A, 0, 'for-smm-approval'); await sleep(3500);
    await typeCaption(A, 'Own caption one'); await blurCaption(A); await sleep(3000);
    check((await banner(A)) === null && S.card('p_t1').caption === 'Own caption one' && S.card('p_t1').video_status === 'For SMM Approval', 'T3: status then caption: both saved, no notice');
    // caption, then status
    await pick(A, 0, 'tweaks-needed'); await sleep(3500);
    check((await banner(A)) === null && S.card('p_t1').video_status === 'Tweaks Needed', 'T3: caption then status: saved, no notice');
    // two quick status changes (second pick while the first is still saving)
    S.behave['gw:status'] = { delay: 1500, times: 1 };
    await pick(A, 0, 'for-smm-approval'); await sleep(200); await pick(A, 0, 'kasper-approval'); await sleep(7000);
    check((await banner(A)) === null && S.card('p_t1').video_status === 'Kasper Approval', 'T3: two quick status changes: last one wins, no notice (' + S.card('p_t1').video_status + ')');
    // continued typing across autosaves (debounced saves while typing)
    await A.click(CARD + ' textarea.cal-fld-cap');
    await A.keyboard.type(' plus more words', { delay: 15 }); await sleep(1500);
    await A.keyboard.type(' and even more', { delay: 15 }); await sleep(2500);
    await blurCaption(A); await sleep(2500);
    check((await banner(A)) === null && /and even more$/.test(S.card('p_t1').caption || ''), 'T3: typing across several autosaves: all saved, no notice (' + S.card('p_t1').caption + ')');
    // a blur with no change
    const mark = S.log.length;
    await A.click(CARD + ' textarea.cal-fld-cap'); await blurCaption(A); await sleep(2000);
    check((await banner(A)) === null, 'T3: focusing and leaving the caption without a change: no notice');
    check(A.errors.length === 0, 'T3: no page errors ' + JSON.stringify(A.errors));
    await S.close();
  }
  // a teammate changed the caption; this tab only focuses and leaves the box (no edit): nothing is overwritten, no notice
  {
    const { S, A, B } = await twoTabs();
    S.setCardField('p_t1', { caption: 'Teammate wrote this' }, 'teammate');
    await B.click(CARD + ' textarea.cal-fld-cap'); await blurCaption(B); await sleep(2500);
    check((await banner(B)) === null && S.card('p_t1').caption === 'Teammate wrote this', 'T3b: a blur with no edit does not overwrite a teammate\'s caption and shows no notice');
    await S.close();
  }
  // ---------------- T4 different field / same value ----------------
  {
    const { S, A, B } = await twoTabs();
    await typeCaption(A, 'Only the caption changed'); await blurCaption(A); await sleep(3000);
    await pick(B, 0, 'tweaks-needed'); await sleep(3500);
    check((await banner(B)) === null && S.card('p_t1').video_status === 'Tweaks Needed' && S.card('p_t1').caption === 'Only the caption changed', 'T4: another writer changed a different field: no notice, both changes kept');
    await S.close();
  }
  {
    const { S, A, B } = await twoTabs();
    await pick(A, 0, 'tweaks-needed'); await sleep(3500);
    await pick(B, 0, 'tweaks-needed'); await sleep(3000);
    check((await banner(B)) === null && S.card('p_t1').video_status === 'Tweaks Needed', 'T4: the other writer chose the same value: no notice');
    await S.close();
  }
  // ---------------- T5 offline and slow ----------------
  {
    const S = await createEnv(); const A = await S.newPage(); await S.openCalendar(A);
    S.offline = true; await pick(A, 0, 'tweaks-needed'); await sleep(2500);
    check((await banner(A)) === null && (await pills(A))[0] === 'Video In Progress', 'T5: offline: no notice, the failed save behaves as before');
    S.offline = false; await dismiss(A); await sleep(300);
    await A.evaluate(() => _calRetrySave('p_t1')); await sleep(4000);
    check((await banner(A)) === null && S.card('p_t1').video_status === 'Tweaks Needed', 'T5: Retry after offline: saved, no notice');
    await S.close();
  }
  {
    const S = await createEnv(); const A = await S.newPage(); await S.openCalendar(A);
    S.behave['read:calendar_posts'] = { delay: 6000, times: 1 };
    const t0 = Date.now();
    await pick(A, 0, 'tweaks-needed');
    for (let i = 0; i < 40 && S.card('p_t1').video_status !== 'Tweaks Needed'; i++) await sleep(250);
    const took = Date.now() - t0;
    check(S.card('p_t1').video_status === 'Tweaks Needed' && took < 6000, 'T5: a slow fresh read is cut off and the save goes ahead (' + took + ' ms)');
    check((await banner(A)) === null, 'T5: slow read: no notice');
    await S.close();
  }
  // ---------------- T6 Create Post into a batch that moved ----------------
  const openPost = async (page, name) => {
    await page.evaluate(() => _calOpenNativePost());
    await page.waitForFunction(() => typeof _calNativePostState !== 'undefined' && _calNativePostState && !_calNativePostState.batchesPending && _calNativePostState.videoEditorStatus !== 'loading');
    await page.locator('input[name="calNativeBatchChoice"][value="batch"]').check({ force: true });
    await page.fill('#calNativePostOverlay input.cal-native-name-input', name);
  };
  // Press Create and wait until the window closed or gave the button back.
  const create = async (page) => {
    await page.click('#calNativePostCreate');
    await page.waitForFunction(() => { const o = document.getElementById('calNativePostOverlay'); return !o || !o.dataset.busy || o.dataset.busy === '0'; }, null, { timeout: 25000 });
    await sleep(200);
    return page.evaluate(() => {
      const box = document.getElementById('calNativePostError');
      return { open: !!document.getElementById('calNativePostOverlay'), error: box && !box.hidden ? box.textContent : '' };
    });
  };
  const sends = (S, from) => S.log.slice(from).filter(l => l.key === 'gw:intake_create');
  const videos = (S) => S.deliv.filter(d => d.batch_id === 'b1' && d.team === 'video' && /^Video /.test(d.title)).map(d => d.title);
  const touch = (S, patch) => Object.assign(S.batches[0], { updated_at: new Date(Date.parse(S.batches[0].updated_at) + 60000).toISOString() }, patch || {});
  {
    const { S, A, B } = await twoTabs();
    await openPost(B, 'Second'); await openPost(A, 'First');
    check(!(await create(A)).open && videos(S).length === 1, 'T6: the first window creates its post');
    const mark = S.log.length;
    const r = await create(B);
    const sent = sends(S, mark).map(l => JSON.parse(l.summary));
    check(!r.open && JSON.stringify(videos(S)) === JSON.stringify(['Video 1 \u2014 First', 'Video 2 \u2014 Second']),
      'T6: a window opened before that post still creates its own, once: ' + JSON.stringify([r, videos(S)]));
    check(sent.length === 2 && sent[0].req === sent[1].req && sent[0].expected !== sent[1].expected,
      'T6: the second send kept the request id and only moved the clock: ' + JSON.stringify(sent));
    await S.close();
  }
  {
    const { S, A, B } = await twoTabs();
    await openPost(B, 'Same post'); await openPost(A, 'Same post');
    await create(A);
    let mark = S.log.length;
    let r = await create(B);
    check(r.open && /already in this batch/.test(r.error) && sends(S, mark).length === 1 && videos(S).length === 1,
      'T6: the same post from a second window is not created twice: ' + JSON.stringify([r, videos(S)]));
    mark = S.log.length;
    r = await create(B);
    check(!r.open && sends(S, mark).length === 1 && videos(S).length === 2, 'T6: pressing Create again in that window is a choice, and works: ' + JSON.stringify(r));
    await S.close();
  }
  {
    const { S, A, B } = await twoTabs();
    await openPost(B, ''); await openPost(A, 'First');
    await create(A);
    let r = await create(B);
    check(r.open && /Another post was added/.test(r.error) && videos(S).length === 1, 'T6: an unnamed post stops when another post landed meanwhile: ' + JSON.stringify(r));
    r = await create(B);
    check(!r.open && videos(S).length === 2, 'T6: and goes through on the next press: ' + JSON.stringify(r));
    await S.close();
  }
  {
    const S = await createEnv(); const A = await S.newPage(); await S.openCalendar(A);
    await openPost(A, ''); touch(S);   // what adding a thumbnail to a post already there does
    let mark = S.log.length;
    let r = await create(A);
    check(!r.open && sends(S, mark).length === 2 && videos(S).length === 1, 'T6: only the clock moved: the post goes through by itself: ' + JSON.stringify(r));
    await dismiss(A);
    await openPost(A, 'Third'); touch(S, { name: 'Renamed batch' });
    mark = S.log.length; r = await create(A);
    check(r.open && /was changed while this window was open/.test(r.error) && sends(S, mark).length === 1 && videos(S).length === 1, 'T6: a renamed batch stops: ' + JSON.stringify(r));
    // Someone keeps changing the batch: one automatic second try, never a loop.
    touch(S); S.behave['gw:intake_create'] = { mode: 'http', status: 409, body: { ok: false, error: 'write_conflict', conflict: true }, commit: false };
    mark = S.log.length; r = await create(A);
    check(r.open && !!r.error && sends(S, mark).length === 2 && videos(S).length === 1, 'T6: a second refusal is not tried a third time: ' + JSON.stringify(r));
    delete S.behave['gw:intake_create'];
    // The batch cannot be read again: refused as before, nothing sent blind.
    touch(S); await A.route('**/rest/v1/batches?*', route => route.abort('failed'));
    mark = S.log.length; r = await create(A);
    check(r.open && !!r.error && sends(S, mark).length === 1 && videos(S).length === 1, 'T6: an unreadable batch is not retried: ' + JSON.stringify(r));
    check(!A.errors.length, 'T6: no page errors ' + JSON.stringify(A.errors));
    await S.close();
  }
  // ---------------- T7 day, links, platforms ----------------
  const now = new Date(), day = (n, month = 0) => { const d = new Date(now.getFullYear(), now.getMonth() + month, n, 12); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const dated = async (view) => {
    const S = await createEnv();
    S.card('p_t1').scheduled_date = day(10);
    const B = await S.newPage(); await S.openCalendar(B);
    if (view) { await B.evaluate(v => onCalViewChange(v), view); await sleep(500); }
    return { S, B };
  };
  const typeLink = async (page, field, text) => {
    await page.evaluate(([f, v]) => {
      const el = document.querySelector('.cal-card[data-pid="p_t1"] input[data-fld="' + f + '"]');
      el.focus(); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.blur();
    }, [field, text]);
  };
  const linkBox = (page, field) => page.evaluate(f => document.querySelector('.cal-card[data-pid="p_t1"] input[data-fld="' + f + '"]').value, field);
  const pickDay = (page, iso) => page.evaluate(v => { const el = document.querySelector('.cal-card[data-pid="p_t1"] input[data-fld="scheduled_date"]'); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }, iso);
  const shownDay = (page) => page.evaluate(() => String(calState.posts.find(p => p.id === 'p_t1').scheduled_date || '').slice(0, 10));
  const words = (page, iso) => page.evaluate(v => _calDayWords(v), iso);
  const move = (page, iso) => page.evaluate(v => { _calMovePostToDate('p_t1', v); }, iso);
  const toasts = (page, from = 0) => page.evaluate(n => window.__seen.filter(s => s.kind === 'toast').slice(n), from);
  const kept = (page) => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('sv_typed_boxes_v1:')).length);
  for (const [field, label] of [['asset_url', 'Video link'], ['thumbnail_url', 'Thumbnail link']]) for (const choice of ['mine', 'theirs']) {
    const { S, B } = await dated(), theirs = 'https://example.invalid/theirs.mp4', mine = 'https://example.invalid/mine.mp4', tag = 'T7/' + field + '/' + choice;
    S.setCardField('p_t1', { [field]: theirs }, 'teammate');
    const mark = S.log.length;
    await typeLink(B, field, mine); await sleep(3000);
    const text = await banner(B);
    check(!!text && text.includes(label) && text.includes(theirs) && text.includes(mine), tag + ': the card asks and shows both links (' + text + ')');
    check(S.card('p_t1')[field] === theirs && !upserts(S, mark).length && (await linkBox(B, field)) === theirs, tag + ': nothing was sent, and the card shows the link that is saved');
    await typeLink(B, field, theirs); await sleep(1500);
    check(!!(await banner(B)) && !upserts(S, mark).length, tag + ': leaving the box as it is answers nothing');
    await B.click(CARD + ' [data-cal-conflict] [data-conflict-' + choice + ']'); await sleep(2500);
    if (choice === 'theirs') {
      check(S.card('p_t1')[field] === theirs && /set aside/i.test(await banner(B)), tag + ': theirs stays, and mine can be put back');
      await B.click(CARD + ' [data-cal-conflict] [data-conflict-restore]'); await sleep(2500);
    }
    check(S.card('p_t1')[field] === mine && (await linkBox(B, field)) === mine && (await banner(B)) === null, tag + ': my link is saved and the question is gone (' + S.card('p_t1')[field] + ')');
    check((await kept(B)) === 0 && !B.errors.length, tag + ': nothing left waiting, no page errors ' + JSON.stringify(B.errors));
    await S.close();
  }
  {
    // Own typing over several saves, then a link nobody else touched.
    const { S, B } = await dated();
    for (const n of [1, 2, 3]) { await typeLink(B, 'asset_url', 'https://example.invalid/own-' + n + '.mp4'); await sleep(n === 1 ? 300 : 1500); }
    await sleep(2500);
    check((await banner(B)) === null && S.card('p_t1').asset_url === 'https://example.invalid/own-3.mp4', 'T7: three links of my own in a row: the last one is saved, no question');
    await S.close();
  }
  for (const [name, mineDay] of [['this month', day(20)], ['next month', day(5, 1)]]) {
    const { S, B } = await dated(), theirs = day(14), tag = 'T7/day on the Sheet, ' + name;
    S.setCardField('p_t1', { scheduled_date: theirs }, 'teammate');
    const mark = S.log.length;
    await pickDay(B, mineDay); await sleep(3000);
    const text = await banner(B);
    check(!!text && /Date/.test(text) && text.includes(await words(B, theirs)) && text.includes(await words(B, mineDay)), tag + ': the card stays in view and asks, with both days in words (' + text + ')');
    check(S.card('p_t1').scheduled_date === theirs && !upserts(S, mark).length && (await shownDay(B)) === theirs, tag + ': nothing was sent and the card is on their day');
    await B.click(CARD + ' [data-cal-conflict] [data-conflict-mine]'); await sleep(2500);
    check(S.card('p_t1').scheduled_date === mineDay && (await shownDay(B)) === mineDay && (await banner(B)) === null, tag + ': Keep mine moves it');
    check((await kept(B)) === 0 && !B.errors.length, tag + ': nothing left waiting, no page errors ' + JSON.stringify(B.errors));
    await S.close();
  }
  {
    // Picking another day while the card asks is the answer.
    const { S, B } = await dated();
    S.setCardField('p_t1', { scheduled_date: day(14) }, 'teammate');
    await pickDay(B, day(20)); await sleep(3000);
    await pickDay(B, day(21)); await sleep(3000);
    check(S.card('p_t1').scheduled_date === day(21) && (await banner(B)) === null, 'T7: another day picked while the card asks is the answer (' + S.card('p_t1').scheduled_date + ')');
    // The server can say the same day with a time behind it.
    S.setCardField('p_t1', { scheduled_date: day(21) + 'T00:00:00+00:00' }, 'teammate');
    await pickDay(B, day(22)); await sleep(3000);
    check(S.card('p_t1').scheduled_date === day(22) && (await banner(B)) === null, 'T7: the same day written another way is no question');
    await S.close();
  }
  {
    const { S, B } = await dated('month'), from = (await toasts(B)).length;
    S.setCardField('p_t1', { scheduled_date: day(14) }, 'teammate');
    const mark = S.log.length;
    await move(B, day(20)); await sleep(3000);
    const last = (await toasts(B, from)).pop();
    check(/Someone else changed the day/.test(last.a) && last.a.includes(await words(B, day(14))) && last.b === 'Move it to ' + (await words(B, day(20))), 'T7/Month: a move that lost says so, with one button (' + JSON.stringify(last) + ')');
    check(S.card('p_t1').scheduled_date === day(14) && !upserts(S, mark).length && (await shownDay(B)) === day(14), 'T7/Month: the post is on their day');
    await B.getByRole('button', { name: last.b }).click(); await sleep(2500);
    check(S.card('p_t1').scheduled_date === day(20) && (await shownDay(B)) === day(20) && (await kept(B)) === 0, 'T7/Month: the button moves it to mine (' + S.card('p_t1').scheduled_date + ')');
    check(!B.errors.length, 'T7/Month: no page errors ' + JSON.stringify(B.errors));
    // My own quick moves, the first save still on its way, then Undo.
    const n = (await toasts(B)).length;
    S.behave['cal-upsert'] = { delay: 1500, times: 1 };
    await move(B, day(21)); await sleep(400); await move(B, day(22)); await sleep(4500);
    check(S.card('p_t1').scheduled_date === day(22), 'T7/Month: two quick moves of my own: the last one counts (' + S.card('p_t1').scheduled_date + ')');
    await B.getByRole('button', { name: 'Undo' }).click(); await sleep(2500);
    check(S.card('p_t1').scheduled_date === day(21) && !(await toasts(B, n)).some(t => /Someone else/.test(t.a)), 'T7/Month: Undo goes back one, and nothing of my own is taken for somebody else\'s');
    await S.close();
  }
  {
    // Several moved at once with Select: one message for those that lost, and one button for them all.
    const S = await createEnv();
    Object.assign(S.card('p_t1'), { scheduled_date: day(10) });
    for (const n of [2, 3]) S.cards.push({ ...S.card('p_t1'), id: 'p_t' + n, name: 'Test card ' + n, order_index: n, video_deliverable_id: '', graphic_deliverable_id: '', scheduled_date: day(10 + n) });
    const B = await S.newPage(); await S.openCalendar(B);
    await B.evaluate(() => onCalViewChange('month')); await sleep(500);
    const from = (await toasts(B)).length;
    S.setCardField('p_t1', { scheduled_date: day(24) }, 'teammate'); S.setCardField('p_t2', { scheduled_date: day(25) }, 'teammate');
    await B.evaluate(([a, b, c]) => { _calMovePostToDate('p_t1', a); _calMovePostToDate('p_t2', b); _calMovePostToDate('p_t3', c); }, [day(16), day(17), day(18)]); await sleep(3500);
    const said = (await toasts(B, from)).filter(t => /someone else/i.test(t.a));
    check(said.length === 1 && /^2 posts/.test(said[0].a) && S.card('p_t3').scheduled_date === day(18) && S.card('p_t1').scheduled_date === day(24), 'T7: of three moved, the two that lost are one message, and the third is saved (' + JSON.stringify(said) + ')');
    await B.getByRole('button', { name: 'Use my days' }).click(); await sleep(3000);
    check(S.card('p_t1').scheduled_date === day(16) && S.card('p_t2').scheduled_date === day(17), 'T7: one press puts both on my days');
    await S.close();
  }
  {
    const { S, B } = await dated(), toggle = k => B.evaluate(key => _calTogglePostPlatform(null, 'p_t1', key), k);
    const lit = () => B.evaluate(() => [...document.querySelectorAll('[data-platforms-strip="p_t1"] .is-active')].map(b => b.dataset.platform).sort().join());
    await B.evaluate(() => { calState.settings = Object.assign({}, calState.settings, { enabled_platforms: ['instagram', 'tiktok', 'youtube', 'facebook'] }); _calRenderBody(); });
    S.setCardField('p_t1', { platforms: 'instagram,tiktok' }, 'teammate');
    await toggle('youtube'); await sleep(3500);
    check(S.card('p_t1').platforms.split(',').sort().join() === 'instagram,tiktok,youtube' && (await lit()) === 'instagram,tiktok,youtube' && (await banner(B)) === null, 'T7: both people\'s platforms are kept, no question (' + S.card('p_t1').platforms + ')');
    S.setCardField('p_t1', { platforms: 'instagram,tiktok,youtube,facebook' }, 'teammate');
    await toggle('instagram'); await toggle('tiktok'); await sleep(3500);
    check(S.card('p_t1').platforms.split(',').sort().join() === 'facebook,youtube' && (await lit()) === 'facebook,youtube', 'T7: what I took off is off, what they added stays (' + S.card('p_t1').platforms + ')');
    check((await kept(B)) === 0 && !B.errors.length, 'T7: platforms: nothing left waiting, no page errors ' + JSON.stringify(B.errors));
    await S.close();
  }
  {
    // Three taps, each while the one before is still being checked on a slow line: none is lost.
    const { S, B } = await dated(), toggle = k => B.evaluate(key => _calTogglePostPlatform(null, 'p_t1', key), k);
    await B.evaluate(() => { calState.settings = Object.assign({}, calState.settings, { enabled_platforms: ['instagram', 'tiktok', 'youtube', 'facebook'] }); _calRenderBody(); });
    const had = S.card('p_t1').platforms || 'instagram';
    await B.route('**/rest/v1/calendar_posts?*', async route => { if (new URL(route.request().url()).searchParams.get('id')) await sleep(2500); return route.fallback(); });
    await toggle('tiktok'); await sleep(1500); await toggle('youtube'); await sleep(1800); await toggle('facebook');
    const want = [...new Set(had.split(',').concat('tiktok', 'youtube', 'facebook'))].sort().join(), now = () => S.card('p_t1').platforms.split(',').sort().join();
    for (let i = 0; i < 150 && now() !== want; i++) await sleep(100);
    await sleep(1500);
    check(now() === want, 'T7: three platforms tapped quickly on a slow line are all saved (' + now() + ')');
    await S.close();
  }
  {
    // A refresh while the card asks: it asks again, and theirs is still what is saved.
    const { S, B } = await dated();
    S.setCardField('p_t1', { asset_url: 'https://example.invalid/theirs.mp4' }, 'teammate');
    await typeLink(B, 'asset_url', 'https://example.invalid/mine.mp4'); await sleep(3000);
    await S.openCalendar(B); await sleep(1500);
    const asked = await B.evaluate(() => { const o = document.querySelector('#confirmOverlay.active'); return o ? o.textContent.replace(/\s+/g, ' ') : ''; });
    check(/mine\.mp4/.test(asked) && /theirs\.mp4/.test(asked) && S.card('p_t1').asset_url === 'https://example.invalid/theirs.mp4', 'T7: refreshed before answering: the page asks again (' + asked.slice(0, 200) + ')');
    await S.close();
  }
  if (failures.length) { console.error('\nlost-work-conflict: ' + failures.length + ' FAILED\n- ' + failures.join('\n- ')); process.exit(1); }
  console.log('\nlost-work-conflict: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });
