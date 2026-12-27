'use strict';
/* lost-work-drafts-browser.js -- OPEN_REPAIRS 314, item 3.
 *
 * Captions, notes, comments, descriptions and Create Post names must keep what
 * the person typed if the tab closes or a save fails, and must NOT bring back
 * text that was already saved or sent.
 *
 * Fully mocked, stateful (lost-work-lib.js); nothing reaches a live backend.
 *   C   Calendar caption: closed before the save left; failed save then reload;
 *       saved then reload (nothing stale); changed elsewhere meanwhile (notice, no overwrite)
 *   N   Calendar note: new tab restores it; sent and acknowledged is not restored;
 *       a note that was on its way when the page went away is not offered twice if it is in the thread
 *   P   Production comment and reply: restored after a reload; failed save kept; saved not restored
 *   D   Production description: restored into the editor; saved / cancelled not restored
 *   X   Create Post names restored; created names not restored
 *   S   storage that throws: every surface still works
 */
const { createEnv, sleep } = require('./lost-work-lib');
const CARD = '.cal-card[data-pid="p_t1"]';
const CAP = CARD + ' textarea.cal-fld-cap';
const failures = [];
const check = (c, m) => { console.log((c ? '  ok  ' : 'FAIL  ') + m); if (!c) failures.push(m); };
const draftKeys = (page) => page.evaluate(() => { try { return Object.keys(localStorage).filter(k => /^sv_draft_v1:/.test(k)); } catch (e) { return ['(storage unreadable)']; } });
const noteText = (page, scope) => page.evaluate((sel) => { const n = document.querySelector((sel || '') + ' [data-sv-draft-note]'); return n ? n.textContent.trim().replace(/\s+/g, ' ') : null; }, scope || '');
const capBox = (page) => page.evaluate(() => document.querySelector('.cal-card[data-pid="p_t1"] textarea.cal-fld-cap').value);
const banner = (page) => page.evaluate(() => { const b = document.querySelector('.cal-card[data-pid="p_t1"] [data-cal-conflict]'); return b ? b.textContent.trim().replace(/\s+/g, ' ') : null; });
const leave = async (page) => { await page.goto('about:blank'); await sleep(200); };
async function section(name, fn) {   // one block that throws must not hide the others
  try { await fn(); } catch (e) { check(false, name + ' stopped early: ' + String(e.message || e).split('\n')[0].slice(0, 160)); }
}
const dismiss = (page) => page.evaluate(() => { const o = document.getElementById('confirmOverlay'); if (o && o.classList.contains('active')) document.getElementById('confirmYes').click(); });
async function openNotes(S, page) {
  await S.openCalendar(page);
  await page.click(CARD + ' .cal-comments-btn'); await page.waitForSelector('#calCommentComposer', { timeout: 8000 }); await sleep(600);
}
async function openProd(S, page) {
  await S.openProduction(page); await page.evaluate(() => _prodOpenDeliverable('del_vid_1')); await sleep(1800);
}

(async () => {
  // ================= C: Calendar caption =================
  await section('block 1', async () => {
    const S = await createEnv(); const A = await S.newPage(); await S.openCalendar(A);
    await A.fill(CAP, 'Caption typed just before closing');
    await leave(A);     // closed before the autosave or the blur could send anything
    check(S.card('p_t1').caption === 'A fictional caption.', 'C1: nothing had reached the server');
    const B = await S.newPage(); await S.openCalendar(B);
    check((await capBox(B)) === 'Caption typed just before closing', 'C1: reopened in a new tab, the typed caption is back in the box');
    const n = await noteText(B, CARD);
    check(!!n && /Caption not saved yet/.test(n), 'C1: a small "Caption not saved yet" line shows with Discard and Save (' + n + ')');
    const height = await B.locator(CARD).evaluate(el => el.offsetHeight);
    await B.click(CAP);
    await B.click(CARD + ' [data-sv-draft-discard]'); await sleep(400);
    check((await capBox(B)) === 'A fictional caption.' && (await draftKeys(B)).length === 0 && (await noteText(B, CARD)) === null, 'C1: Discard brings back the saved caption and forgets the draft');
    check(S.card('p_t1').caption === 'A fictional caption.', 'C1: Discard sent nothing');
    check(!(await banner(B)) && await B.locator(CARD).evaluate(el => el.offsetHeight) === height,
      'C1: pressing Discard from the focused box leaves no false conflict and never grows a card');
    check(B.errors.length === 0, 'C1: no page errors ' + JSON.stringify(B.errors));
    await S.close();
  });
  await section('Another card saves meanwhile', async () => {
    // That save stores the whole calendar for the next visit, the words still being typed here included.
    const S = await createEnv();
    const other = 'p_t2';
    S.cards.push({ ...S.cards[0], id: other, name: 'Test card two', order_index: 2, scheduled_date: '2026-10-10', video_deliverable_id: '', graphic_deliverable_id: '' });
    try {
      const A = await S.newPage(); await S.openCalendar(A);
      S.behave['cal-upsert'] = { delay: 700, times: 1 };
      await A.fill('.cal-card[data-pid="' + other + '"] [data-fld="name"]', 'Renamed next door');
      await A.click(CAP);
      let kept = false;
      for (let i = 0; i < 60 && !kept; i++) {   // keep typing, so this caption is not sent yet
        await A.fill(CAP, 'Still typing this one ' + i); await sleep(100);
        kept = await A.evaluate(() => Object.keys(localStorage).some(k => /calCache/.test(k) && localStorage[k].includes('Still typing this one')));
      }
      check(kept, 'C1b: the other card was stored together with the words still being typed');
      const typed = await capBox(A);
      await leave(A);
      check(S.card(other).name === 'Renamed next door' && S.card('p_t1').caption === 'A fictional caption.', 'C1b: only the other card had been saved');
      S.behave['read:calendar_posts'] = { delay: 1500 };   // the stored copy is on screen first, as on a normal line
      const B = await S.newPage(); await S.openCalendar(B); await sleep(2000);
      check((await capBox(B)) === typed && /Caption not saved yet/.test(await noteText(B, CARD) || ''), 'C1b: the typed caption is back, and says it is not saved yet');
      await B.click(CAP); await B.click('.cal-card[data-pid="' + other + '"] [data-fld="name"]'); await sleep(3000);
      check(S.card('p_t1').caption === typed && !(await draftKeys(B)).length, 'C1b: leaving the box saves it, and the draft is gone');
    } finally { await S.close(); }
  });
  await section('Sheet title and call to action', async () => {
    const S = await createEnv();
    try {
      for (const field of ['name', 'cta']) {
        const input = CARD + ' [data-fld="' + field + '"]';
        const initial = S.card('p_t1')[field];
        const text = 'A new ' + field + ' ☀️';
        const A = await S.newPage(); await S.openCalendar(A);
        await A.fill(input, text);
        await leave(A);
        const B = await S.newPage(); await S.openCalendar(B);
        check(await B.inputValue(input) === text && S.card('p_t1')[field] === initial,
          field + ' returns only in its own input before a save');
        const discard = B.locator(CARD + ' [data-draft-field="' + field + '"]');
        check(await discard.isVisible(), 'the restored ' + field + ' has its own Discard button');
        await B.click(input);
        await discard.click();
        check(await B.inputValue(input) === (initial || '') && !(await banner(B)) && !(await draftKeys(B)).length
          && S.card('p_t1')[field] === initial, 'discard leaves the stored ' + field + ' alone');
        await leave(B);
      }
    } finally { await S.close(); }
  });
  await section('Alternate caption', async () => {
    const S = await createEnv();
    try {
      const A = await S.newPage(); await S.openCalendar(A);
      const box = CARD + ' [data-fld="caption_alt"]';
      const tab = CARD + ' [data-captab="alt"]';
      await A.click(CARD + ' .cal-altcap-add');
      await A.click('.cal-cap-tab-menu-item:has-text("Instagram")');
      await A.fill(box, 'Still writing');
      await leave(A);
      const B = await S.newPage(); await S.openCalendar(B);
      check(await B.innerText(tab) === 'Instagram' && await B.inputValue(box) === 'Still writing',
        'the unsaved platform and text return together');
      check(!S.card('p_t1').caption_alt && !S.card('p_t1').caption_alt_platform,
        'opening the restored tab never writes either part');
      await B.click(CARD + ' .cal-cap-tab-x');
      await B.click('#confirmYes');
      await sleep(300);
      check(!(await noteText(B, CARD)) && !(await draftKeys(B)).length && !await B.locator(tab).count(),
        'removing a restored alternate caption clears its text, tab and message');
      await leave(B);
      const C = await S.newPage(); await S.openCalendar(C);
      check(!await C.locator(tab).count() && !S.card('p_t1').caption_alt, 'a removed draft stays gone');
    } finally { await S.close(); }
  });
  await section('block 2', async () => {
    const S = await createEnv(); const A = await S.newPage(); await S.openCalendar(A);
    S.offline = true;
    await A.fill(CAP, 'Caption that could not be saved'); await A.evaluate(() => document.querySelector('.cal-card[data-pid="p_t1"] textarea.cal-fld-cap').blur());
    await sleep(2500);
    check((await draftKeys(A)).length === 1, 'C2: the failed save keeps the draft');
    S.offline = false; await dismiss(A);
    await leave(A);
    const B = await S.newPage(); await S.openCalendar(B);
    check((await capBox(B)) === 'Caption that could not be saved', 'C2: after a failed save and a reload the typed caption is back');
    await B.evaluate(() => { const t = document.querySelector('.cal-card[data-pid="p_t1"] textarea.cal-fld-cap'); t.focus(); t.blur(); }); await sleep(3000);
    check(S.card('p_t1').caption === 'Caption that could not be saved', 'C2: leaving the box saves the restored caption');
    check((await draftKeys(B)).length === 0, 'C2: the confirmed save clears the draft');
    check(!(await noteText(B, CARD)), 'C2: the restored message is gone in this tab too');
    await leave(B);
    const C = await S.newPage(); await S.openCalendar(C);
    check((await capBox(C)) === 'Caption that could not be saved' && (await noteText(C, CARD)) === null, 'C2: reload after the save restores nothing');
    await S.close();
  });
  await section('block 3', async () => {
    const S = await createEnv(); const A = await S.newPage(); await S.openCalendar(A);
    await A.fill(CAP, 'Saved normally'); await A.evaluate(() => document.querySelector('.cal-card[data-pid="p_t1"] textarea.cal-fld-cap').blur()); await sleep(3000);
    check(S.card('p_t1').caption === 'Saved normally' && (await draftKeys(A)).length === 0, 'C3: a normal save clears the draft');
    await leave(A);
    const B = await S.newPage(); await S.openCalendar(B);
    check((await capBox(B)) === 'Saved normally' && (await noteText(B, CARD)) === null, 'C3: reload after a normal save shows the saved caption, no restored line');
    await S.close();
  });
  await section('block 4', async () => {
    const S = await createEnv(); const A = await S.newPage(); await S.openCalendar(A);
    await A.fill(CAP, 'Mine, typed before closing');
    await leave(A);
    S.setCardField('p_t1', { caption: 'Teammate rewrote it' }, 'teammate');
    const B = await S.newPage(); await S.openCalendar(B);
    const text = await banner(B);
    check(!!text && /Teammate rewrote it/.test(text) && /Mine, typed before closing/.test(text), 'C4: the caption changed elsewhere meanwhile: the two-choice notice shows both (' + text + ')');
    check(S.card('p_t1').caption === 'Teammate rewrote it' && (await capBox(B)) === 'Teammate rewrote it', 'C4: nothing was sent and the box shows the teammate\'s caption');
    await B.click(CARD + ' [data-conflict-theirs]'); await sleep(400);
    await leave(B);
    const C = await S.newPage(); await S.openCalendar(C);
    const aside = await banner(C);
    check(!!aside && /set aside/i.test(aside) && /Mine, typed before closing/.test(aside), 'C4: Use theirs keeps mine recoverable across a reload (' + aside + ')');
    await C.click(CARD + ' [data-conflict-restore]'); await sleep(3000);
    check(S.card('p_t1').caption === 'Mine, typed before closing', 'C4: Put mine back saves it');
    await S.close();
  });
  // ================= N: Calendar note =================
  await section('interrupted team change request', async () => {
    const S = await createEnv();
    let release;
    const waiting = new Promise(resolve => { release = resolve; });
    try {
      const text = 'Keep this request through a reload';
      const old = { id: 'older', body: text, is_tweak: true, role: 'smm', audience: 'internal', created_at: '2026-01-01T00:00:00Z' };
      S.card('p_t1').caption_tweaks = JSON.stringify([old]);
      const A = await S.newPage();
      await openNotes(S, A);
      await A.click('#calCommentsModal [data-comp="caption"]');
      let held = false;
      await A.route('**/functions/v1/calendar-upsert', async route => {
        if (route.request().method() !== 'POST') return route.fallback();
        held = true;
        await waiting;
        return route.abort('failed').catch(() => {});
      });
      await A.fill('#calCommentComposer', text);
      await A.click('#calCommentsModal .cal-cm-send');
      for (let i = 0; !held && i < 50; i++) await sleep(100);
      check(held, 'N4: the main team request reached the held save');
      const requestId = await A.evaluate(() => _calReviewState.sendingNotes['p_t1|caption']?.id);
      check(!!requestId, 'N4: the request has a unique identity');
      await leave(A);
      release();
      const B = await S.newPage();
      await openNotes(S, B);
      check(await B.inputValue('#calCommentComposer') === text && await B.isVisible('#calCommentsModal [data-sv-draft-note]'),
        'N4: the interrupted request is recoverable even with an older identical request');
      check(await B.isVisible('#calCommentsModal [data-comp="caption"].is-active'), 'N4: the request is still about the caption');
      check(S.upserts.length === 0, 'N4: restoring does not resend');
      await B.evaluate(note => {
        const p = calState.posts.find(x => x.id === 'p_t1');
        p.caption_comments = [note, { ...note, id: 'another-request' }];
        _calRefreshOpenNotesAfterLoad();
      }, old);
      check(await B.inputValue('#calCommentComposer') === text, 'N4: another request with the same words does not erase the draft');
      await B.evaluate(note => {
        calState.posts.find(x => x.id === 'p_t1').caption_comments.push(note);
        _calRefreshOpenNotesAfterLoad();
      }, { ...old, id: requestId });
      check(!await B.inputValue('#calCommentComposer') && (await draftKeys(B)).length === 0,
        'N4: when the actual request arrives later the untouched draft is retired');
      check(!B.errors.length, 'N4: no errors on return');
    } finally { release(); await S.close(); }
  });
  await section('team request refused after an audience switch', async () => {
    const S = await createEnv();
    let release;
    const waiting = new Promise(resolve => { release = resolve; });
    try {
      const A = await S.newPage();
      const input = '#calCommentComposer';
      const text = 'Fictional team feedback';
      await openNotes(S, A);
      await A.click('#calCommentsModal [data-comp="caption"]');
      await A.route('**/functions/v1/calendar-upsert', async route => {
        if (route.request().method() !== 'POST') return route.fallback();
        await waiting;
        return route.abort('failed').catch(() => {});
      });
      await A.fill(input, text);
      await A.press(input, 'Enter');
      await A.click('#calCommentsModal .cal-cm-aud-icon');
      release();
      await A.waitForFunction(() => _calReviewState.errors['p_t1|caption'] && !_calReviewState.saving['p_t1|caption']);
      await sleep(300);
      check(await A.isVisible('#calCommentsModal .cal-cm-composer.is-to-client') && !await A.inputValue(input),
        'N5: a failed request for the team stays out of the box addressed to the client');
      await leave(A);
      const B = await S.newPage();
      await openNotes(S, B);
      check(await B.inputValue(input) === text && await B.isVisible('#calCommentsModal .cal-cm-send.is-tweak'),
        'N5: the failed request comes back team only');
      await B.fill(input, text + ' edited');
      check(!await B.isVisible('#calCommentsModal [data-sv-draft-note]'), 'N5: editing retires the old warning');
      await leave(B);
      const C = await S.newPage();
      await openNotes(S, C);
      check(await C.inputValue(input) === text + ' edited' && await C.isVisible('#calCommentsModal [data-comp="caption"].is-active'),
        'N5: the replacement draft keeps its part on the next reload');
      await C.click('#calCommentsModal [data-sv-draft-discard]');
      check(!(await draftKeys(C)).length && !await C.inputValue(input) && !S.upserts.length, 'N5: Discard leaves no older copy and sends nothing');
    } finally { release(); await S.close(); }
  });
  await section('block 5', async () => {
    const S = await createEnv(); const A = await S.newPage(); await openNotes(S, A);
    await A.fill('#calCommentComposer', 'A note I did not send');
    await leave(A);
    const B = await S.newPage(); await openNotes(S, B);
    const val = await B.evaluate(() => document.getElementById('calCommentComposer').value);
    const n = await noteText(B, '#calCommentsOverlay');
    check(val === 'A note I did not send' && !!n, 'N1: a NEW tab restores the unsent note with the Restored line (' + val + ' / ' + n + ')');
    // Since 2026-12-16 (#64) the staff main button is Request change; a plain note is "Comment" in the arrow menu.
    await B.evaluate(() => document.querySelector('#calCommentsModal .cal-cm-send-menu button').click()); await sleep(3500);
    check(S.comments.some(c => c.body === 'A note I did not send'), 'N1: sending works');
    check((await draftKeys(B)).length === 0, 'N1: the acknowledged note leaves no draft');
    await leave(B);
    const C = await S.newPage(); await openNotes(S, C);
    check((await C.evaluate(() => document.getElementById('calCommentComposer').value)) === '' && (await noteText(C, '#calCommentsOverlay')) === null, 'N1: reload after the send restores nothing');
    await S.close();
  });
  await section('block 6', async () => {
    const S = await createEnv(); const A = await S.newPage(); await openNotes(S, A);
    await A.fill('#calCommentComposer', 'On its way when the tab closed');
    S.behave['gw:comment'] = { delay: 15000 };
    await A.evaluate(() => document.querySelector('#calCommentsModal .cal-cm-send-menu button').click());
    for (let i = 0; i < 40 && !S.log.some(l => l.key === 'gw:comment'); i++) await sleep(100);
    await leave(A); delete S.behave['gw:comment'];
    check(S.comments.filter(c => c.body === 'On its way when the tab closed').length === 1, 'N2: the server did receive the note once');
    // the thread is loaded on the next open and holds the note: it must not come back as a draft
    const B = await S.newPage(); await S.openCalendar(B);
    await B.evaluate(() => { const p = calState.posts.find(x => x.id === 'p_t1'); p.comments = (p.comments || []).concat([{ id: 'sent-1', author: 'Browser Staff', role: 'smm', body: 'On its way when the tab closed', created_at: new Date().toISOString(), updated_at: new Date().toISOString(), audience: 'internal' }]); });
    await B.click(CARD + ' .cal-comments-btn'); await B.waitForSelector('#calCommentComposer', { timeout: 8000 }); await sleep(600);
    const v = await B.evaluate(() => document.getElementById('calCommentComposer').value);
    check(v === '' && (await draftKeys(B)).length === 0, 'N2: the note is already in the thread, so it is NOT offered again (' + JSON.stringify(v) + ')');
    await S.close();
  });
  await section('block 7', async () => {
    const S = await createEnv(); const A = await S.newPage(); await openNotes(S, A);
    await A.fill('#calCommentComposer', 'Unknown whether it arrived');
    S.behave['gw:comment'] = { delay: 15000, commit: false };
    await A.evaluate(() => document.querySelector('#calCommentsModal .cal-cm-send-menu button').click());
    for (let i = 0; i < 40 && !S.log.some(l => l.key === 'gw:comment'); i++) await sleep(100);
    await leave(A); delete S.behave['gw:comment'];
    S.cannotTell = true;   // asked whether it landed, the server has no answer
    const B = await S.newPage(); await openNotes(S, B);
    // Since the note outbox (2026-10-15) a sent note leaves the box at the
    // click and waits in the thread: a note the thread does not show comes
    // back THERE, with its words, as "Not sent" with Tap to retry (the retry
    // reuses its id, so a note that did arrive is not doubled).
    await sleep(600);
    const n3 = await B.evaluate(() => {
      const row = [...document.querySelectorAll('#calCommentsOverlay .cal-cm-row')].find(r => r.textContent.includes('Unknown whether it arrived'));
      return { box: document.getElementById('calCommentComposer').value, failed: !!(row && row.classList.contains('is-outbox-failed')), retry: !!(row && row.querySelector('.sv-note-outbox-retry')) };
    });
    check(n3.failed && n3.retry && n3.box === '', 'N3: when the thread does not show it, the note comes back in the thread as "Not sent" with Tap to retry (' + JSON.stringify(n3) + ')');
    S.cannotTell = false;
    await B.click('#calCommentsOverlay .cal-cm-row.is-outbox-failed .sv-note-outbox-retry');
    for (let i = 0; i < 60 && !S.comments.some(c => c.body === 'Unknown whether it arrived'); i++) await sleep(100);
    check(S.comments.filter(c => c.body === 'Unknown whether it arrived').length === 1, 'N3: Retry sends it, once');
    await S.close();
  });
  await section('block 7b', async () => {
    const S = await createEnv(); const A = await S.newPage(); await openNotes(S, A);
    await A.fill('#calCommentComposer', 'The server says it never came');
    S.behave['gw:comment'] = { delay: 15000, commit: false };
    await A.evaluate(() => document.querySelector('#calCommentsModal .cal-cm-send-menu button').click());
    for (let i = 0; i < 40 && !S.log.some(l => l.key === 'gw:comment'); i++) await sleep(100);
    await leave(A); delete S.behave['gw:comment'];
    const B = await S.newPage(); await openNotes(S, B);
    const there = () => S.comments.filter(c => c.body === 'The server says it never came').length;
    for (let i = 0; i < 60 && !there(); i++) await sleep(100);
    await sleep(1500);
    check(there() === 1, 'N3: when the server says it never arrived, it goes by itself, once');
    await S.close();
  });
  // ================= P: Production comment and reply =================
  await section('block 8', async () => {
    const S = await createEnv(); const A = await S.newPage(); await openProd(S, A);
    await A.fill('.prod-composer-input', 'A comment I did not post');
    await leave(A);
    const B = await S.newPage(); await openProd(S, B);
    const v = await B.evaluate(() => (document.querySelector('.prod-composer-input') || {}).value);
    check(v === 'A comment I did not post' && !!(await noteText(B, '')), 'P1: Production comment restored after a reload with the Restored line');
    S.behave['gw:comment'] = { mode: 'http', status: 500, body: { ok: false, error: 'write_failed' }, commit: false, times: 1 };
    S.behave['gw:comment'].status = 400;   // refused for good; a passing server error is retried by itself
    await B.click('.prod-composer-submit'); await sleep(1500);
    const failedRow = pg => pg.evaluate(() => { const r = document.querySelector('.prod-comment.is-outbox-failed'); return r ? r.textContent : ''; });
    check(S.comments.length === 0 && /A comment I did not post/.test(await failedRow(B)) && /Not sent/.test(await failedRow(B)), 'P1: a refused comment stays in the thread as Not sent');
    await leave(B);
    const C = await S.newPage(); await openProd(S, C);
    check(/A comment I did not post/.test(await failedRow(C)), 'P1: refused, then reload: it is still there');
    await C.click('.prod-comment.is-outbox-failed .sv-note-outbox-retry'); await sleep(2000);
    check(S.comments.some(c => c.body === 'A comment I did not post') && (await draftKeys(C)).length === 0, 'P1: posting works and clears the draft');
    await leave(C);
    const D = await S.newPage(); await openProd(S, D);
    check(((await D.evaluate(() => (document.querySelector('.prod-composer-input') || {}).value)) || '') === '' && (await noteText(D, '')) === null, 'P1: reload after the post restores nothing');
    // reply composer
    const rid = S.comments[0].id;
    await D.evaluate((id) => _prodCommentBegin('del_vid_1', 'add', id), rid); await sleep(500);
    await D.fill('.prod-composer-input', 'A reply I did not post');
    await leave(D);
    Object.assign(S.comments[0], { can_edit: true, can_resolve: true, can_delete: true });
    const E = await S.newPage(); await openProd(S, E);
    const rv = await E.evaluate(() => ({ v: (document.querySelector('.prod-composer-input') || {}).value, ctx: (document.querySelector('.prod-composer-form') || {}).textContent }));
    check(rv.v === 'A reply I did not post' && /Replying to thread/.test(rv.ctx || ''), 'P2: a reply draft comes back still marked as a reply');
    // Opened by its number, as shared links do: the buttons under a comment work the same (24 Dec 2026).
    await E.evaluate(() => { _prodDraftDiscard('del_vid_1'); _prodState.openId = 'VID-T1'; _prodRender(); }); await sleep(500);
    const under = '[data-prod-comment-id="' + rid + '"] .prod-comment-action';
    await E.click(under + ':text-is("Reply")'); await sleep(300);
    check(/Replying to thread/.test(await E.evaluate(() => (document.querySelector('.prod-composer-form') || {}).textContent || '')), 'P3: Reply works on a task opened by its number');
    const calls = await E.evaluate(() => [...document.querySelectorAll('.prod-comment-action')].map(b => b.getAttribute('onclick')));
    check(calls.length >= 4 && calls.every(c => c.includes('del_vid_1')), 'P3: Reply, Edit, Resolve and Delete carry the row id, not the number (' + calls.length + ' buttons)');
    const asked = E.waitForRequest(r => r.method() === 'POST' && /resolve/.test(r.postData() || '') && (r.postData() || '').includes(rid), { timeout: 5000 }).then(() => true, () => false);
    await E.click(under + ':text-is("Resolve")', { timeout: 5000 }).catch(() => {});
    check(await asked, 'P3: Resolve reaches the server on a task opened by its number');
    check(E.errors.length === 0, 'P3: no page errors ' + JSON.stringify(E.errors));
    await S.close();
  });
  // ================= D: Production description =================
  await section('block 9', async () => {
    const S = await createEnv(); const A = await S.newPage(); await openProd(S, A);
    await A.click('.prod-description-action'); await sleep(400); await A.click('.prod-description-action[onclick*="source"]');
    await A.waitForSelector('.prod-description-textarea', { timeout: 5000 });
    await A.fill('.prod-description-textarea', 'Description text typed before closing');
    await leave(A);
    check(S.deliv[0].brief === 'Original description', 'D1: nothing had reached the server');
    const B = await S.newPage(); await openProd(S, B); await sleep(1200);
    const box = await B.evaluate(() => { const t = document.querySelector('.prod-description-textarea'); const r = document.querySelector('.prod-description-rich'); return t ? t.value : (r ? r.textContent : null); });
    check(box === 'Description text typed before closing' && !!(await noteText(B, '')), 'D1: the editor reopens on the typed description with the Restored line (' + box + ')');
    // Refused for good: a passing server error is sent again by itself (test/prod-save-line.js).
    S.behave['gw:description'] = { mode: 'http', status: 400, body: { ok: false, error: 'write_failed' }, commit: false, times: 1 };
    await B.click('.prod-description-save'); await sleep(2500);
    check(S.deliv[0].brief === 'Original description' && (await draftKeys(B)).length === 1, 'D1: a refused save keeps the draft');
    await leave(B);
    const C = await S.newPage(); await openProd(S, C); await sleep(1200);
    check((await C.evaluate(() => { const t = document.querySelector('.prod-description-textarea'); const r = document.querySelector('.prod-description-rich'); return t ? t.value : (r ? r.textContent : null); })) === 'Description text typed before closing', 'D1: refused save then reload: the text is back');
    await C.click('.prod-description-save'); await sleep(3000);
    check(S.deliv[0].brief === 'Description text typed before closing' && (await draftKeys(C)).length === 0, 'D1: saving works and clears the draft');
    await leave(C);
    const D = await S.newPage(); await openProd(S, D); await sleep(1200);
    check((await D.evaluate(() => !document.querySelector('.prod-description-textarea') && !document.querySelector('.prod-description-rich'))) && (await noteText(D, '')) === null, 'D1: reload after the save opens no editor and restores nothing');
    // cancel forgets
    await D.click('.prod-description-action'); await sleep(400); await D.click('.prod-description-action[onclick*="source"]'); await D.waitForSelector('.prod-description-textarea');
    await D.fill('.prod-description-textarea', 'Typed then cancelled');
    await D.click('[data-prod-description-control="cancel"]'); await sleep(500);
    check((await draftKeys(D)).length === 0, 'D2: Cancel is a deliberate discard and forgets the draft');
    await S.close();
  });
  // ================= X: Create Post names =================
  await section('block 10', async () => {
    const S = await createEnv(); const A = await S.newPage(); await S.openCalendar(A);
    await A.evaluate(() => _calOpenNativePost()); await A.waitForSelector('#calNativePostCreate', { timeout: 10000 }); await sleep(1500);
    await A.fill('#calNativePostOverlay input.cal-native-name-input', 'My typed post name');
    await leave(A);
    const B = await S.newPage(); await S.openCalendar(B);
    await B.evaluate(() => _calOpenNativePost()); await B.waitForSelector('#calNativePostCreate', { timeout: 10000 }); await sleep(1500);
    const nm = await B.evaluate(() => (document.querySelector('#calNativePostOverlay input.cal-native-name-input') || {}).value);
    check(nm === 'My typed post name' && !!(await noteText(B, '#calNativePostOverlay')), 'X1: the Create Post dialog reopens with the typed name and the Restored line (' + nm + ')');
    await B.click('#calNativePostCreate'); await sleep(4000);
    check(!!S.lastIntake && (await draftKeys(B)).length === 0, 'X1: creating works and clears the draft');
    await B.evaluate(() => _calOpenNativePost()); await B.waitForSelector('#calNativePostCreate', { timeout: 10000 }); await sleep(1500);
    check(((await B.evaluate(() => (document.querySelector('#calNativePostOverlay input.cal-native-name-input') || {}).value)) || '') === '' && (await noteText(B, '#calNativePostOverlay')) === null, 'X1: the next dialog starts empty');
    await S.close();
  });
  // ================= F: the SyncLinear list keeps its filters through a refresh =================
  await section('SyncLinear filters', async () => {
    const S = await createEnv(); const A = await S.newPage(); await S.openProduction(A);
    const rows = (p) => p.locator('[data-prod-row]').count();
    const all = await rows(A);
    const status = await A.evaluate(() => _prodFilterFields().status.values()[0]);
    const client = await A.evaluate(() => _prodFilterFields().client.values()[0]);
    await A.evaluate(([s, c]) => { _prodToggleFilterValue('status', s); _prodToggleFilterValue('client', c); }, [status, client]);
    const kept = await rows(A);
    await S.openProduction(A);   // a full load in the same tab, as Refresh is
    check(await A.locator('[data-prod-filter-pill]').count() === 2 && await rows(A) === kept, 'F1: both filters are still on after a refresh, with the same ' + kept + ' of ' + all + ' rows');
    await A.evaluate(() => _prodClearFilters());
    await S.openProduction(A);   // a full load in the same tab, as Refresh is
    check(await A.locator('[data-prod-filter-pill]').count() === 0, 'F1: cleared filters stay cleared');
    await A.evaluate((s) => _prodToggleFilterValue('status', s), status);
    const B = await S.newPage(); await S.openProduction(B);
    check(await B.locator('[data-prod-filter-pill]').count() === 0 && await rows(B) === all, 'F1: a new tab starts with the whole list');
    // Signing out with no Workload board on screen forgets both pages' filters.
    const left = await A.evaluate(() => {
      sessionStorage.setItem('syncview_workloadFilters_v1', JSON.stringify({ team: 'all', editor: 'all', client: 'Fixture' }));
      const before = !!sessionStorage.getItem('syncview_prod_filters_v1');
      _syncviewStaffPurgeSensitiveState();
      return [before, sessionStorage.getItem('syncview_workloadFilters_v1'), sessionStorage.getItem('syncview_prod_filters_v1')].join();
    });
    check(left === 'true,,', 'F1: signing out forgets the filters of both pages, with no Workload board on screen (' + left + ')');
    check(A.errors.length === 0 && B.errors.length === 0, 'F1: no page errors ' + JSON.stringify(A.errors.concat(B.errors)));
    await S.close();
  });
  // ================= S: storage that throws =================
  await section('block 11', async () => {
    const S = await createEnv();
    // Every read, write and removal of a draft throws, as it does when storage is blocked or full.
    await S.ctx.addInitScript(() => {
      const guard = (name) => { const orig = Storage.prototype[name]; Storage.prototype[name] = function (k) { if (typeof k === 'string' && k.indexOf('sv_draft_v1:') === 0) throw new Error('storage blocked'); return orig.apply(this, arguments); }; };
      ['getItem', 'setItem', 'removeItem'].forEach(guard);
    });
    const A = await S.newPage();
    await S.openCalendar(A).catch(() => {});
    const open = await A.evaluate(() => typeof calState !== 'undefined' && calState.posts.length > 0).catch(() => false);
    check(open, 'S1: the Calendar still opens when storage throws');
    if (open) {
      await A.fill(CAP, 'Typed while storage is blocked'); await A.evaluate(() => document.querySelector('.cal-card[data-pid="p_t1"] textarea.cal-fld-cap').blur()); await sleep(3000);
      check(S.card('p_t1').caption === 'Typed while storage is blocked', 'S1: a caption still saves');
      await A.click(CARD + ' .cal-comments-btn'); await A.waitForSelector('#calCommentComposer', { timeout: 8000 });
      await A.fill('#calCommentComposer', 'Note with storage blocked'); await A.evaluate(() => document.querySelector('#calCommentsModal .cal-cm-send-menu button').click()); await sleep(3000);
      check(S.comments.some(c => c.body === 'Note with storage blocked'), 'S1: a note still sends');
    }
    const P = await S.newPage();
    await S.openProduction(P).catch(() => {});
    await P.evaluate(() => _prodOpenDeliverable('del_vid_1')).catch(() => {}); await sleep(1800);
    await P.fill('.prod-composer-input', 'Comment with storage blocked').catch(() => {});
    await P.click('.prod-composer-submit').catch(() => {}); await sleep(2500);
    check(S.comments.some(c => c.body === 'Comment with storage blocked'), 'S1: a Production comment still posts');
    check(A.errors.filter(e => !/storage blocked/.test(e)).length === 0 && P.errors.filter(e => !/storage blocked/.test(e)).length === 0, 'S1: no page errors beyond the blocked storage itself ' + JSON.stringify(A.errors.concat(P.errors)));
    await S.close();
  });
  if (failures.length) { console.error('\nlost-work-drafts: ' + failures.length + ' FAILED\n- ' + failures.join('\n- ')); process.exit(1); }
  console.log('\nlost-work-drafts: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });
