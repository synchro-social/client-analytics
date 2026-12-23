'use strict';
/*
 * "REQUEST CHANGE" IN THE VIDEO WINDOW ASKS IT OF THE VERSION ON SCREEN (big check, 22 Dec 2026, OPEN_REPAIRS 901;
 * src/index/190 _calSubmitComposerAsTweak, 189 svTrialStaffChange and svTrialStaffAsk).
 *
 * On a trial card each version holds its own statuses. The team's words went to the card's work item and the card went to
 * Tweaks Needed, while the version stayed For SMM Approval: its old cut could still be approved. Real browser, fully
 * offline (test/helpers/trialcheck-lib.js: one fictional card, the trial rules answered by their own modules):
 *   - Version B on screen, words and Enter: B's video is at Tweaks Needed with those words; A and C are not touched, the
 *     card's own statuses are not written, and the note reads "Version B: ..." once;
 *   - the same for a caption that B shares: it is asked of Version A, whose words they are, and shows with B's notes;
 *   - Whole post means the version on the card;
 *   - refused (a teammate changed B meanwhile): the words are back in the box, nothing was noted, and sending again works;
 *   - no connection for the version, then a refresh: the words come back for Version B, also with C on screen;
 *   - an editor's sign-in may not answer for a version: its words still reach the team;
 *   - the new cut is ready (OPEN_REPAIRS 903): the version goes back to the SMM and this page does not move the card as
 *     well, a second move that could come up later as "Someone else changed this" over everybody's approvals.
 */
const H = require('./helpers/trialcheck-lib');

const failures = [];
const expect = (value, message) => { console.log((value ? '  ok  ' : 'FAIL  ') + message); if (!value) failures.push(message); };
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await H.sleep(60); } return false; };

async function walk(label, w, h) {
  const E = await H.staffEnv({ flags: { frame_viewer_clients: { all: true } } });
  const { M, S, R } = E, V = letter => M.versions.find(v => v.letter === letter);
  try {
    H.seed(E, ['A', 'B', 'C']);
    const ok = new Date().toISOString(), part = o => Object.assign(R.V.emptyPart(), o || {});
    for (const v of M.versions) v.parts = { video: part(), thumbnail: part(), caption: part(v.letter === 'A' ? { smm_ok_at: ok } : {}) };
    const page = await E.open(w, h);
    page.setDefaultTimeout(8000);
    const show = async letter => {
      await page.waitForFunction(() => typeof svTrialRouted === 'function' && svTrialRouted(calState.posts.find(p => p.id === 'p_t1')));
      await page.evaluate(l => { closeCalComments(); svTrialNotesPick('p_t1', l); openCalComments('p_t1'); }, letter);
      await page.waitForSelector('#calCommentComposer');
    };
    const about = name => page.locator('#calCommentsModal [data-cm-toggle="comp"] .cal-cm-aud-btn', { hasText: name }).click();
    const write = async words => { await page.fill('#calCommentComposer', words); await page.press('#calCommentComposer', 'Enter'); };
    const change = (letter, p = 'video') => { const c = (V(letter).parts[p] || {}).change; return c ? c.note : null; };
    const noted = words => page.evaluate(words => { const p = calState.posts.find(x => x.id === 'p_t1'); return ['video', 'graphic', 'caption'].flatMap(c => _calCommentsFor(p, c)).filter(n => n.body.endsWith(words)).map(n => n.body + (n.is_tweak ? ' (change)' : '')).join(' / '); }, words);
    const box = () => page.locator('#calCommentComposer').inputValue();
    const listed = () => page.evaluate(() => document.getElementById('calCommentsModal').innerText);
    const asks = () => M.calls.filter(c => c.action === 'answer').length;
    const settled = () => page.waitForFunction(() => !Object.values(_calReviewState.saving).some(Boolean));

    await show('B');
    await write('Cut the first second');
    expect(await until(() => change('B') === 'Cut the first second'), label + ': Version B has the change (' + change('B') + ')');
    await settled();
    expect(!change('A') && !change('C') && asks() === 1, label + ': asked once, of Version B only');
    expect(await until(async () => await noted('Cut the first second') === 'Version B: Cut the first second (change)'), label + ': the note says which version, once (' + await noted('Cut the first second') + ')');
    expect(await until(() => page.evaluate(() => /Tweaks Needed/i.test(document.querySelector('.cal-notes-status')?.textContent || ''))), label + ': the bar in the window says Tweaks Needed');
    expect(S.upserts.length > 0 && !S.upserts.some(u => 'video_status' in u.post || 'status' in u.post), label + ': the card\'s own status is left to its versions');

    await show('B'); await about('Caption');
    await write('Shorter caption');
    expect(await until(() => change('A', 'caption') === 'Shorter caption') && !change('B', 'caption'), label + ': words on a shared caption go to Version A, whose it is (' + change('A', 'caption') + ')');
    await settled();
    expect(/Shorter caption/.test(await listed()), label + ': and are listed with Version B, which shows it');
    await show('C'); await about('Video');
    expect(!/Cut the first second/.test(await listed()), label + ': Version B\'s words are not listed with Version C');

    await show('*'); await about('Video');
    await write('Louder music');
    expect(await until(() => change('A') === 'Louder music'), label + ': Whole post is the version on the card (' + change('A') + ')');
    await settled();

    await show('C'); await about('Video');
    M.refuse = b => b.action === 'answer' && 'conflict';
    await write('Warmer light');
    await page.waitForSelector('#confirmOverlay.active');
    const why = await page.evaluate(() => document.getElementById('confirmOverlay').innerText);
    expect(/Change request not sent/.test(why) && /changed this version/.test(why), label + ': a refusal says so (' + why.replace(/\s+/g, ' ').slice(0, 120) + ')');
    await page.keyboard.press('Escape');
    expect(await box() === 'Warmer light' && !await noted('Warmer light') && !change('C'), label + ': the words are back in the box, and nothing was sent');
    M.refuse = null;
    await page.press('#calCommentComposer', 'Enter');
    expect(await until(() => change('C') === 'Warmer light') && await until(async () => await noted('Warmer light') === 'Version C: Warmer light (change)'), label + ': sent again, it goes');
    await settled();

    M.versions.find(v => v.letter === 'B').parts.video = part();
    await show('B'); await about('Video');
    M.delay = 60000;
    await write('Add the logo');
    await H.sleep(300);
    M.delay = 0;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await S.openCalendar(page);
    await show('C');
    expect(await box() === 'Add the logo', label + ': refreshed before it was saved, the words are back (' + await box() + ')');
    await page.press('#calCommentComposer', 'Enter');
    expect(await until(() => change('B') === 'Add the logo') && change('C') === 'Warmer light', label + ': and still go to the version they were written for (' + change('B') + ')');
    await settled();

    await show('C'); await about('Video');
    M.refuse = b => b.action === 'answer' && { status: 403, error: 'role_not_allowed' };
    await write('From an editor');
    expect(await until(async () => await noted('From an editor') === 'Version C: From an editor (change)'), label + ': an editor\'s words still reach the team (' + await noted('From an editor') + ')');
    await settled();

    for (const v of M.versions) v.parts = { video: part(v.letter === 'A' ? { change: { note: 'x', by: 'smm', at: ok } } : { smm_ok_at: ok }), thumbnail: part({ smm_ok_at: ok }), caption: part({ smm_ok_at: ok }) };
    M.versions.forEach(v => { v.status = v.letter === 'A' ? 'change asked' : 'waiting'; });
    Object.assign(S.card('p_t1'), { video_status: 'Tweaks Needed', status: 'Tweaks Needed' });
    M.refuse = null;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await S.openCalendar(page);
    await page.waitForFunction(() => typeof svTrialRouted === 'function' && svTrialRouted(calState.posts.find(p => p.id === 'p_t1')));
    S.upserts.length = 0;
    await page.evaluate(() => svTrialNewCut('p_t1', 'A'));
    await page.waitForFunction(() => /Version A is ready: the card goes back to the SMM/.test(document.body.innerText));
    await H.sleep(1200);
    expect(!change('A') && !S.upserts.some(u => 'video_status' in u.post), label + ': a new cut goes back to the SMM on its version, and the card is not moved a second time (' + S.upserts.length + ' card saves)');
    expect(!E.errors.length, label + ': no page errors (' + E.errors.join(' | ') + ')');
  } finally { await S.close(); }
}

(async () => {
  await Promise.all([walk('computer', 1440, 900), walk('phone', 390, 844)]);
  if (failures.length) { console.error('\n' + failures.length + ' failure(s)'); process.exit(1); }
  console.log('\nA change asked in the video window reaches the version: all passed');
})().catch(e => { console.error(e); process.exit(1); });
