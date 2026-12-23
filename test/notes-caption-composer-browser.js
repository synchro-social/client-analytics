'use strict';
/*
 * STAFF CAN WRITE TO THE CLIENT ABOUT THE CAPTION ON A PRODUCTION-LINKED CARD (session Notesfix, 2026-10-27).
 * Real browser, fully mocked (docs/syncview-design/tests/lost-work-lib.js: one fictional card whose Video and
 * Thumbnail are linked to Production deliverables, its Caption not).
 *
 * In the staff Notes composer a linked Video or Thumbnail is team only (its canonical thread; no eye button). The
 * Caption has no canonical thread, so picking it must offer the client audience at once, without the dialog being
 * redrawn by something else; and picking Video again takes the eye button away. A draft in the box survives the switch.
 * On main before this fix, clicking Caption only moved the highlight: the eye button never appeared.
 */
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');
const failures = [];
const check = (c, m) => { console.log((c ? '  ok  ' : 'FAIL  ') + m); if (!c) failures.push(m); };
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(100); } return false; };

(async () => {
  const S = await createEnv();
  try {
    // The card's link lookup (the crosswalk) asks for its deliverables by `id=in.(...)`.
    await S.ctx.route('**/rest/v1/deliverables**', route => {
      const raw = new URL(route.request().url()).searchParams.get('id') || '';
      const ids = raw.replace(/^(in\.\(|eq\.)/, '').replace(/\)$/, '').split(',').map(x => x.replace(/"/g, '')).filter(Boolean);
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(S.deliv.filter(d => !ids.length || ids.includes(d.id))) });
    });
    const page = await S.newPage();
    await S.openCalendar(page);
    await page.evaluate(() => { openCalComments('p_t1'); });
    await page.waitForSelector('#calCommentsModal .cal-cm-composer');
    const box = () => page.evaluate(() => ({
      comp: (document.querySelector('#calCommentsModal [data-cm-toggle="comp"] .cal-cm-aud-btn.is-active') || {}).textContent || '',
      team: (document.querySelector('#calCommentsModal .cal-cm-aud-icon') || { getAttribute() {} }).getAttribute('aria-pressed') === 'false',
      eye: !!document.querySelector('#calCommentsModal .cal-cm-aud-icon'),
      lock: !!document.querySelector('#calCommentsModal .cal-cm-lock[aria-label]'),
      quiet: (document.querySelector('#calCommentsModal [data-cm-quiet]') || {}).textContent || '',
      draft: (document.getElementById('calCommentComposer') || {}).value || '',
    }));
    // The linked Video: its canonical read settles, and the box is team only.
    check(await until(async () => { const b = await box(); return b.comp === 'Video' && b.team; }), 'the linked Video starts as team only');
    await page.fill('#calCommentComposer', 'Fixture draft about the caption');
    await page.click('#calCommentsModal [data-cm-toggle="comp"] .cal-cm-aud-btn[data-comp="caption"]');
    await sleep(150);
    const c1 = await box();
    console.log('     ' + JSON.stringify(c1));
    check(c1.comp === 'Caption' && c1.eye, 'picking Caption shows the eye button at once');
    check(c1.quiet === '', 'team only needs no words under the box, the lock says it (' + c1.quiet + ')');   // Sidney, 21 Dec 2026: less noise
    check(c1.draft === 'Fixture draft about the caption', 'the draft in the box survives the switch');
    await page.click('#calCommentsModal .cal-cm-aud-icon');
    const c2 = await box();
    check(c2.quiet === 'The client will see this', 'the eye button switches the Caption note to the client (' + c2.quiet + ')');
    await page.click('#calCommentsModal [data-cm-toggle="comp"] .cal-cm-aud-btn[data-comp="video"]');
    await sleep(150);
    const c3 = await box();
    // Since 23 Dec 2026 (OPEN_REPAIRS 919) the client can be picked on a linked part too, so the reader picked for these
    // words stays with them and is said, as it always was between two parts without a work item.
    check(c3.comp === 'Video' && !c3.team && c3.quiet === 'The client will see this', 'picking the linked Video keeps the reader picked for these words, and says so (' + c3.quiet + ')');
    await page.click('#calCommentsModal .cal-cm-aud-icon');
    const c4 = await box();
    check(c4.team && c4.quiet === '', 'the eye button makes it team only again (' + c4.quiet + ')');
    const note = page.locator('#calCommentComposer');
    const height = () => note.evaluate(el => el.clientHeight);
    const short = await height();
    const long = Array.from({ length: 18 }, (_, i) => 'A line of the draft ' + (i + 1)).join('\n');
    await note.fill(long);
    check(await height() === 160, 'a long draft scrolls within the editor');
    await note.press('Escape');
    await page.locator('#calStrip .cal-comments-btn').first().click({ timeout: 3000 });
    const restored = await note.evaluate(el => ({
      text: el.value,
      caret: document.activeElement === el && el.selectionStart === el.value.length && el.selectionEnd === el.value.length,
      gap: el.scrollHeight - el.clientHeight - el.scrollTop,
    }));
    check(restored.text === long && restored.caret && restored.gap < 16, 'reopening shows the last line at the caret');
    await page.keyboard.press('PageUp');
    // Use a single insertion. The browser can group separate key presses
    // into two Undo steps even without a refresh.
    await page.keyboard.insertText('abc');
    const held = await note.evaluate(el => {
      const state = () => [el.value, el.selectionStart, el.selectionEnd, el.scrollTop];
      const before = state();
      _calRenderCommentsModal({ keepFocus: true });
      return el === document.activeElement && before[1] < el.value.length && JSON.stringify(before) === JSON.stringify(state());
    });
    check(held, 'a thread refresh keeps the middle of the draft in view');
    await page.keyboard.press('Control+z');
    check(await note.inputValue() === long, 'native Undo still works after reading the thread');
    await note.fill('Short again');
    check(await height() === short, 'shortening the note releases space for the thread');
    await note.fill('');
    check(await page.locator('#calCommentsModal .cal-cm-send').isDisabled(), 'an empty draft cannot send');
    check(!page.errors.length, 'no page errors ' + JSON.stringify(page.errors));
  } catch (e) {
    failures.push(String(e && e.stack || e));
    console.error(e);
  } finally {
    await S.close();
  }
  if (failures.length) { console.log('\nnotes-caption-composer-browser: ' + failures.length + ' failed'); process.exit(1); }
  console.log('\nnotes-caption-composer-browser: all checks passed');
})();
