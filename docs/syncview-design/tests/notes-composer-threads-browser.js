'use strict';
/* notes-composer-threads-browser.js -- Notes, Step 1 (docs/plans/2026-10-13-notes-messages.md).
 *
 * Drives the real Calendar Notes dialog, fully mocked (lost-work-lib.js), and
 * proves the owner-approved composer and threads:
 *   A  the staff composer is the message box: no
 *      "Who sees this?" or "This is a..." rows, and since 2026-12-21 no words
 *      under it for a team-only note (its lock says so); the default is a comment to
 *      Kasper / the team; since 2026-12-16 the orange main button (and Enter)
 *      is "Request change" and a plain comment sits behind the arrow
 *   B  the lock/eye icon switches to the client: the box turns blue, the quiet
 *      line says so, the "Request change" arrow is switched off, and the note
 *      is saved with audience client
 *   C  the orange main button's "Request change" sends a team-only change request on
 *      the selected part and moves only that part to Tweaks Needed
 *   D  a reply carries no audience icon and no arrow (it inherits its thread)
 *   E  threads fold with the rail to "n replies" and open again
 *   F  Escape closes the Send menu
 * Nothing reaches a live backend.
 */
const { createEnv, sleep } = require('./lost-work-lib');
const failures = [];
const check = (c, m) => { console.log((c ? '  ok  ' : 'FAIL  ') + m); if (!c) failures.push(m); };
const parse = v => { try { return Array.isArray(v) ? v : JSON.parse(v || '[]'); } catch (e) { return []; } };
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(100); } return false; };

(async () => {
  const S = await createEnv();
  try {
    const page = await S.newPage();
    await S.openCalendar(page);
    await page.evaluate(() => { openCalComments('p_t1'); });
    await page.waitForSelector('#calCommentsModal .cal-cm-composer');
    await page.evaluate(() => _calSetComposeComp('caption'));

    // A
    const shape = await page.evaluate(() => ({
      rows: document.querySelectorAll('#calCommentsModal [data-cm-toggle="audience"], #calCommentsModal [data-cm-toggle="tweak"]').length,
      icon: !!document.querySelector('#calCommentsModal .cal-cm-aud-icon'),
      quiet: (document.querySelector('#calCommentsModal [data-cm-quiet]') || {}).textContent,
      more: !!document.querySelector('#calCommentsModal .cal-cm-send-more'),
    }));
    check(shape.rows === 0, 'A: no audience or type rows above the box');
    check(shape.icon && shape.more, 'A: audience icon inside the box and the Send arrow are there');
    check(shape.quiet === '', 'A: a team-only note has no words under the box, the lock says it');
    check(await page.getAttribute('#calCommentComposer', 'placeholder') === 'Request a change…',
      'A: the empty team box explains the default action');
    await page.fill('#calCommentComposer', 'Please move the heading to the left.\n'.repeat(12));
    await page.click('#calCommentsModal .cal-cm-send-more');
    check(await page.evaluate(() => {
      const bounds = s => document.querySelector('#calCommentsModal ' + s).getBoundingClientRect();
      const menu = bounds('.cal-cm-send-menu');
      const more = bounds('.cal-cm-send-more'), box = bounds('.cal-cm-composer');
      return menu.width > 0 && menu.top >= 0 && menu.bottom <= box.top && box.top - menu.bottom <= 12
        && Math.abs(menu.right - more.right) <= 2 && menu.bottom <= bounds('textarea').top;
    }), 'A: the open menu sits just above the box, lined up with its arrow, and never covers the draft');
    await page.keyboard.press('Escape');
    await page.fill('#calCommentComposer', 'Fixture team note');
    for (const init of [{ isComposing: true }, { keyCode: 229 }]) {
      await page.dispatchEvent('#calCommentComposer', 'keydown', { key: 'Enter', code: 'Enter', cancelable: true, ...init });
      check(await page.inputValue('#calCommentComposer') === 'Fixture team note'
        && !await page.isVisible('#calCommentsFeed .is-sending') && !S.upserts.length,
        'A: choosing a word with the keyboard leaves it in the box and sends nothing');
    }
    check(await page.evaluate(() => document.querySelector('#calCommentsModal .cal-cm-send').classList.contains('is-tweak')), 'A: the main button is the orange Request change');
    await page.click('#calCommentsModal .cal-cm-send-more');
    await page.click('#calCommentsModal .cal-cm-send-menu button');
    check(await until(() => parse(S.card('p_t1').caption_tweaks || S.card('p_t1').caption_comments).some(c => c.body === 'Fixture team note')), 'A: Comment in the arrow menu sends the note');
    const a = parse(S.card('p_t1').caption_tweaks || S.card('p_t1').caption_comments).find(c => c.body === 'Fixture team note') || {};
    check(a.audience === 'internal' && a.is_tweak === false, 'A: saved as a team-only comment');
    check(S.card('p_t1').caption_status === 'In Progress', 'A: a comment changes no status');

    // B
    await page.click('#calCommentsModal .cal-cm-aud-icon');
    await page.fill('#calCommentComposer', 'Fixture client note');
    const b = await page.evaluate(() => ({
      blue: document.querySelector('#calCommentsModal .cal-cm-composer').classList.contains('is-to-client'),
      quiet: document.querySelector('#calCommentsModal [data-cm-quiet]').textContent,
      moreOff: document.querySelector('#calCommentsModal .cal-cm-send-more').disabled,
      plain: !document.querySelector('#calCommentsModal .cal-cm-send').classList.contains('is-tweak'),
    }));
    check(b.plain, 'B: to the client the main button is a plain Send');
    check(b.blue, 'B: the box turns blue');
    check(await page.getAttribute('#calCommentComposer', 'placeholder') === 'Message to the client…',
      'B: the client prompt follows the audience');
    check(b.quiet === 'The client will see this', 'B: quiet line says the client will see it');
    check(b.moreOff, 'B: Request change is off when writing to the client');
    await page.click('#calCommentsModal .cal-cm-send');
    check(await until(() => parse(S.card('p_t1').caption_tweaks || S.card('p_t1').caption_comments).some(c => c.body === 'Fixture client note')), 'B: the note is sent');
    const bn = parse(S.card('p_t1').caption_tweaks || S.card('p_t1').caption_comments).find(c => c.body === 'Fixture client note') || {};
    check(bn.audience === 'client' && bn.is_tweak === false, 'B: saved with audience client');
    await page.click('#calCommentsModal .cal-cm-aud-icon');
    check(await page.isDisabled('#calCommentsModal .cal-cm-send-more'), 'B: changing audience does not enable an empty request');

    // D + E
    await page.evaluate(() => { const p = calState.posts.find(x => x.id === 'p_t1'); const root = (p.caption_comments || []).find(c => c.body === 'Fixture client note'); _calBeginReply(root.id); });
    const d = await page.evaluate(() => ({ icon: !!document.querySelector('#calCommentsModal .cal-cm-aud-icon'), more: !!document.querySelector('#calCommentsModal .cal-cm-send-more'), quiet: !!document.querySelector('#calCommentsModal [data-cm-quiet]') }));
    check(!d.icon && !d.more && !d.quiet, 'D: a reply has no audience icon, arrow or quiet line');
    await page.fill('#calCommentComposer', 'Fixture reply');
    await page.dispatchEvent('#calCommentComposer', 'keydown', { key: 'Escape', keyCode: 229, cancelable: true });
    check(await page.isVisible('#calCommentComposer') && await page.inputValue('#calCommentComposer') === 'Fixture reply',
      'D: dismissing a keyboard suggestion leaves the reply alone');
    await page.press('#calCommentComposer', 'Escape');
    check(await page.isVisible('#calCommentsModal .cal-cm-aud-icon') && !await page.inputValue('#calCommentComposer'),
      'D: Escape leaves just the reply and returns to a separate draft in Notes');
    await page.evaluate(id => _calBeginReply(id), bn.id);
    check(await page.inputValue('#calCommentComposer') === 'Fixture reply', 'D: returning to the reply restores what was typed');
    await page.press('#calCommentComposer', 'Enter');
    await until(() => page.evaluate(() => !!document.querySelector('#calCommentsModal .cal-cm-rail')));
    const rootId = await page.evaluate(() => document.querySelector('#calCommentsModal .cal-cm-rail').closest('[data-thread]').getAttribute('data-thread'));
    const notice = await page.evaluate(() => { const o = document.getElementById('confirmOverlay'); return o && o.classList.contains('active') ? document.getElementById('confirmTitle').textContent + ' / ' + document.getElementById('confirmMsg').textContent : ''; });
    check(!notice, 'D: no notice after the reply ' + notice);
    await page.click(`#calCommentsModal [data-thread="${rootId}"] .cal-cm-rail`);
    const e1 = await page.evaluate(id => { const t = document.querySelector(`#calCommentsModal [data-thread="${id}"]`); return { folded: t.classList.contains('is-collapsed'), link: (t.querySelector('.cal-cm-more-replies') || {}).textContent, replies: t.querySelectorAll('.cal-cm-row.is-reply').length }; }, rootId);
    check(e1.folded && e1.link === '1 reply' && e1.replies === 0, 'E: the rail folds the thread to "1 reply"');
    await page.click(`#calCommentsModal [data-thread="${rootId}"] .cal-cm-more-replies`);
    const e2 = await page.evaluate(id => document.querySelectorAll(`#calCommentsModal [data-thread="${id}"] .cal-cm-row.is-reply`).length, rootId);
    check(e2 === 1, 'E: "1 reply" opens it again');
    // C + F
    await page.fill('#calCommentComposer', 'Fixture change request');
    await page.evaluate(() => {
      document.getElementById('calCommentComposer').setSelectionRange(3, 9, 'backward');
      _calRefreshOpenNotesAfterLoad();
    });
    const selected = () => page.evaluate(() => {
      const ta = document.getElementById('calCommentComposer');
      return ta === document.activeElement && ta.selectionStart === 3 && ta.selectionEnd === 9 && ta.selectionDirection === 'backward';
    });
    check(await selected(), 'C: refreshing during an edit keeps the same selection');
    await page.press('#calCommentComposer', 'Control+End');
    await page.keyboard.insertText(' extra');
    const editor = await page.$('#calCommentComposer');
    await page.evaluate(() => _calRefreshOpenNotesAfterLoad());
    check(await editor.evaluate(el => el === document.activeElement && el.isConnected), 'C: the focused editor stays mounted through a background read');
    await page.press('#calCommentComposer', 'Control+z');
    check(await page.inputValue('#calCommentComposer') === 'Fixture change request', 'C: Undo still removes only the last words');
    await page.click('#calCommentsModal .cal-cm-send-more');
    check(await page.isVisible('#calCommentsModal .cal-cm-send-menu'), 'C: the arrow opens the menu');
    await page.evaluate(() => _calRefreshOpenNotesAfterLoad());
    check(await page.isVisible('#calCommentsModal .cal-cm-send-menu button:focus'), 'C: a new read leaves the open menu and its focus intact');
    await page.keyboard.press('Escape');
    check(!(await page.isVisible('#calCommentsModal .cal-cm-send-menu')), 'F: Escape closes the menu');
    check(await page.isVisible('#calCommentsModal .cal-cm-send-more:focus'), 'F: Escape returns to the arrow while Notes stays open');
    await page.keyboard.press('ArrowDown');
    check(await page.isVisible('.cal-cm-send-menu button:focus'), 'F: Down opens Comment from the arrow');
    await page.keyboard.press('Shift+Tab');
    check(!await page.isVisible('.cal-cm-send-menu') && await page.isVisible('.cal-cm-send-more:focus'),
      'F: backwards Tab returns to the arrow and closes the menu');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Tab');
    check(!await page.isVisible('.cal-cm-send-menu') && await page.isVisible('#calNotesShell :focus'),
      'F: Tab leaves the menu and stays inside the dialog');
    await page.keyboard.press('Shift+Tab');
    check(await page.isVisible('.cal-cm-send-more:focus'), 'F: backwards Tab from the first control goes to the last');
    await page.locator('#calCommentsModal .cal-comments-close').focus();
    await page.evaluate(() => _calRefreshOpenNotesAfterLoad());
    check(await page.isVisible('#calCommentsModal .cal-comments-close:focus'), 'F: background updates keep focus on Close');
    await page.evaluate(() => window.dispatchEvent(new Event('sv-staff-names')));
    check(await page.isVisible('#calCommentsModal .cal-comments-close:focus'), 'F: loading author names keeps focus on Close');
    // Block the reply rather than assuming the server is slow enough.
    let release;
    const held = new Promise(resolve => { release = resolve; });
    await page.route('**/functions/v1/calendar-upsert', async route => {
      if (route.request().method() === 'POST') await held;
      return route.fallback();
    });
    const changeRows = page.locator('#calCommentsFeed .cal-cm-row', { hasText: 'Fixture change request' });
    const staged = () => page.evaluate(() => JSON.parse(localStorage.getItem('syncview_linear_outbox_v1') || '[]')
      .filter(r => r.transport === 'source_only' && r.source_gate?.post_id === 'p_t1' && r.source_gate.component === 'caption').length);
    await page.press('#calCommentComposer', 'Enter');
    try {
      check(await changeRows.count() === 1 && await changeRows.locator('.sv-note-outbox.is-sending').count() === 1,
        'C: one pending request is visible before the server can answer');
      check(await changeRows.locator('.is-team, .svu-lock').count() === 1 && !await changeRows.locator('.cal-cm-action').count(),
        'C: the pending row is team only with no actions on the unsaved note');
      await page.evaluate(() => _calRefreshOpenNotesAfterLoad());
      check(await changeRows.count() === 1 && await changeRows.locator('.sv-note-outbox.is-sending').count() === 1,
        'C: redrawing the local thread while saving does not double the request or remove its mark');
      await page.fill('#calCommentComposer', 'The next one');
      await page.evaluate(() => document.getElementById('calCommentComposer').setSelectionRange(3, 9, 'backward'));
      check(await page.isDisabled('#calCommentsModal .cal-cm-send') && await page.isEnabled('#calCommentsModal .cal-cm-send-more'),
        'C: a second request for this part waits while ordinary notes stay available');
      check(await until(async () => await staged() === 1), 'C: this request is kept for confirmation while the reply is held');
    } finally { release(); }
    check(await until(() => S.card('p_t1').caption_status === 'Tweaks Needed'), 'C: Request change moves the caption to Tweaks Needed');
    check(await until(async () => await changeRows.count() === 1 && !await changeRows.locator('.sv-note-outbox').count()),
      'C: confirmation leaves exactly one saved note');
    check(await until(async () => await staged() === 0), 'C: reading the saved staff request clears its pending entry');
    check(!await page.isVisible('#confirmOverlay.active') &&
      !S.log.some(x => x.key === 'write-diagnostics' && x.summary.includes('legacy_tweak_confirmation_pending')),
      'C: a verified save does not raise a failure notice');
    check(await page.inputValue('#calCommentComposer') === 'The next one' && await selected(),
      'C: the earlier reply leaves the next words and their selection alone');
    check(await page.isEnabled('#calCommentsModal .cal-cm-send'), 'C: the main change request works again after confirmation');
    const cn = parse(S.card('p_t1').caption_tweaks || S.card('p_t1').caption_comments).find(c => c.body === 'Fixture change request') || {};
    check(cn.audience === 'internal' && cn.is_tweak === true, 'C: saved as a team-only change request');
    check(S.card('p_t1').video_status === 'In Progress' && S.card('p_t1').graphic_status === 'In Progress', 'C: other parts keep their status');

    check(!page.errors.length, 'no page errors ' + JSON.stringify(page.errors));
  } catch (e) {
    failures.push(String(e && e.stack || e));
    console.error(e);
  } finally {
    await S.close();
  }
  if (failures.length) { console.log('\nnotes-composer-threads-browser: ' + failures.length + ' failed'); process.exit(1); }
  console.log('\nnotes-composer-threads-browser: all checks passed');
})();
