'use strict';
/*
 * A TRIAL CARD'S STATUS IN THE VIDEO WINDOW (Sidney, 2026-12-21; src/index/198-notes-status.js.part, 189).
 *
 * The window's status follows the version on screen. In a real browser, fully offline (test/helpers/trialcheck-lib.js:
 * one fictional card with Versions A, B and C, the trial rules answered by their own modules), on a computer and on a
 * phone:
 *   - with Version B on screen the bar reads "Video B" with B's own status, never the card's;
 *   - a pick there goes to Version B only, shows at once, and the saving line runs round the window;
 *   - after two quick picks the line ends with the second save, not with the first;
 *   - a refused pick puts the old status back, says why, and leaves no line running;
 *   - "Save failed, Retry" of the card itself stays while a version's status is saved, and so does "Saved, syncing",
 *     with the line running as usual;
 *   - with the card's own save on its way too, the line ends with the last of the two, whichever that is;
 *   - Version C brings C's status; a caption that follows Version A cannot be opened, as on the card;
 *   - a version that cannot play here (a Drive link) keeps the versions and the status at the top of the same window,
 *     which stays inside the screen (the versions used to stand beside it, over the page, and squeezed it on a phone).
 * A normal card's status is in notes-status-browser.js. SHOTS=<folder> also saves pictures.
 */
const path = require('node:path');
const H = require('./helpers/trialcheck-lib');

const failures = [];
const expect = (value, message) => { console.log((value ? '  ok  ' : 'FAIL  ') + message); if (!value) failures.push(message); };
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await H.sleep(80); } return false; };
const BAR = '#calNotesShell .cal-notes-status .cal-fld-substatus-trigger', ITEM = '.cal-fld-status-item';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const CLIP = require('node:fs').readFileSync(path.join(__dirname, 'fixtures', 'frameio-viewer-clip-vertical.webm'));

async function walk(label, w, h) {
  const E = await H.staffEnv({ flags: { frame_viewer_clients: { all: true } } });
  const { M, S, R } = E, V = letter => M.versions.find(v => v.letter === letter);
  try {
    H.seed(E, ['A', 'B', 'C']);
    const ok = new Date().toISOString(), part = o => Object.assign(R.V.emptyPart(), o || {});
    V('A').parts = { video: part({ smm_ok_at: ok }), thumbnail: part({ smm_ok_at: ok }), caption: part({ smm_ok_at: ok }) };
    V('B').parts = { video: part(), thumbnail: part(), caption: part({ smm_ok_at: ok }) };
    V('C').parts = { video: part(), thumbnail: part(), caption: part() };
    V('C').frame_url = 'https://drive.google.com/file/d/00000000fixture/view';
    // Every Frame.io link plays the fixture clip; the Drive link has nothing to play.
    const media = 'https://media.fixture.test/clip.webm';
    await S.ctx.route('**/functions/v1/frameio-view*', route => route.fulfill({ status: 200, contentType: 'application/json', headers: H.CORS, body: JSON.stringify({ ok: true, comments: [], comments_error: '', open_url: 'https://next.frame.io/share/fixture', fetched_at: ok,
      video: { url: media, renditions: { efficient: media, high_quality: media, original: media }, expires_at: new Date(Date.now() + 3600000).toISOString(), name: 'clip.webm', file_id: 'fixture', duration_seconds: 12, fps: 24 } }) }));
    await S.ctx.route('https://media.fixture.test/**', route => route.fulfill({ status: 200, headers: Object.assign({ 'accept-ranges': 'bytes' }, H.CORS), contentType: 'video/webm', body: CLIP }));
    await S.ctx.route('https://drive.google.com/**', route => route.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
    const page = await E.open(w, h);
    page.setDefaultTimeout(8000);
    await page.evaluate(() => { svTrialTab('p_t1', 'B'); openCalComments('p_t1'); });
    await page.waitForSelector(BAR);
    await until(() => page.evaluate(() => document.getElementById('calNotesShell').hasAttribute('data-video')));
    const see = () => page.evaluate(bar => {
      const box = e => { if (!e || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), b: Math.round(r.bottom) }; };
      const all = document.querySelectorAll(bar), b = all[0], shell = document.getElementById('calNotesShell');
      return { n: all.length, text: b ? b.textContent.replace(/\s+/g, ' ').trim() : '', disabled: !!b?.disabled, tip: b?.dataset.tip || '', bar: box(b), versions: box(shell.querySelector('.trl-notes-sw')),
        shell: box(shell), player: box(shell.querySelector('.fv-player')), notes: box(document.getElementById('calCommentsModal')), type: box(document.getElementById('calCommentComposer')), word: ((document.querySelector('#calCommentsModal h3') || {}).textContent || '').trim() };
    }, BAR);
    const shot = async name => { if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'trial-' + label + '-' + name + '.png') }); };
    const version = l => page.locator('#calNotesShell .trl-notes-sw .cal-cm-aud-btn', { hasText: new RegExp('^\\s*' + l + '\\s*$') }).click();
    let s = await see();
    expect(s.n === 1 && /^Video B ?For SMM Approval$/i.test(s.text) && !s.disabled, label + ': Version B on screen shows B\'s own status (' + s.text + ')');
    expect(s.player && s.versions && s.versions.y >= s.player.b - 2 && s.bar.y >= s.versions.b, label + ': the versions under the video, the status under them');
    expect(s.shell.b <= h && s.notes.b <= h, label + ': the window stays inside the screen');
    await shot('b');

    // A pick is Version B's.
    await page.evaluate(() => { window.__line = []; new MutationObserver(list => list.forEach(m => { for (const x of ['saving', 'saved', 'error']) if (m.target.classList.contains('cal-save-frame') && m.target.classList.contains('is-' + x)) window.__line.push(x); })).observe(document.getElementById('calCommentsOverlay'), { attributes: true, attributeFilter: ['class'], subtree: true }); });
    M.calls.length = 0; M.delay = 500;
    await page.click(BAR); await page.waitForSelector(ITEM);
    await page.locator(ITEM, { hasText: 'Kasper Approval' }).first().click();
    expect(await until(async () => /^Video B ?Kasper Approval$/i.test((await see()).text), 400), label + ': the pick shows at once');
    expect(await until(() => M.calls.some(c => c.letter === 'B')), label + ': it goes to Version B');
    expect(M.calls.length === 1 && M.calls[0].part === 'video', label + ': once, for the video only (' + JSON.stringify(M.calls.map(c => [c.action, c.letter, c.part, c.status])) + ')');
    expect(await until(() => !!V('B').parts.video.smm_ok_at) && !V('C').parts.video.smm_ok_at, label + ': the server has it on B, not on C');
    const line = () => page.evaluate(() => window.__line.filter((w, i, all) => w !== all[i - 1]).join(', '));
    expect(await until(async () => await line() === 'saving, saved'), label + ': the saving line runs round the window and ends green (' + await line() + ')');
    // Two picks before the first is saved: they go one after the other.
    await H.sleep(1700); M.calls.length = 0;
    await page.evaluate(() => { window.__line = []; for (const word of ['Tweaks Needed', 'Kasper Approval']) svTrialPartPick('p_t1', 'B', 'video', word); });
    expect(await until(() => M.calls.length === 2) && await line() === 'saving', label + ': when the first of two picks is saved the line still runs (' + await line() + ')');
    expect(await until(async () => await line() === 'saving, saved'), label + ': it ends green with the second (' + await line() + ')');
    M.delay = 0; await H.sleep(900);
    expect(/^Video B ?Kasper Approval$/i.test((await see()).text), label + ': and it stays');

    // Refused: the reason in the page's own message, the old word back, no line left running.
    M.refuse = b => b.action === 'version_status_set' && 'conflict';
    await page.click(BAR); await page.waitForSelector(ITEM);
    await page.locator(ITEM, { hasText: 'Tweaks Needed' }).first().click();
    await page.waitForSelector('#confirmOverlay.active');
    expect(/did not save/.test(await page.evaluate(() => document.getElementById('confirmOverlay').innerText)), label + ': a refused status says so');
    await page.keyboard.press('Escape'); await H.sleep(300);
    expect(await until(async () => /^Video B ?Kasper Approval$/i.test((await see()).text)) && await page.evaluate(() => !document.querySelector('.is-saving') && document.getElementById('calCommentsOverlay').classList.contains('open')), label + ': the old one is back, no line runs, the window is still open');
    M.refuse = null;

    // The card's own save failed (its name, say; put on by hand here). A version's status is another save: it goes
    // through, and the card still offers Retry.
    await page.evaluate(() => { calState.posts.find(p => p.id === 'p_t1')._saveError = 'synthetic'; _calRenderBody({ preserveScroll: true }); window.__line = []; });
    const retry = () => page.evaluate(() => [...document.querySelectorAll('[data-saving="p_t1"]')].map(e => e.hidden ? '' : e.textContent.trim()));
    const before = await retry();
    await page.click(BAR); await page.waitForSelector(ITEM); M.calls.length = 0;
    await page.locator(ITEM, { hasText: 'Tweaks Needed' }).first().click();
    expect(await until(() => M.calls.length === 1) && await until(async () => /^Video B ?Tweaks Needed$/i.test((await see()).text)), label + ': with the card\'s own save failed, a version\'s status still saves');
    await H.sleep(500);
    expect(before.length === (label === 'computer' ? 2 : 1) && before.every(w => /Retry/.test(w)) && JSON.stringify(await retry()) === JSON.stringify(before) && !/saved/.test(await line()), label + ': and Retry stays, in the window and on the card (' + (await retry()).join(', ') + ')');
    await page.evaluate(() => { calState.posts.find(p => p.id === 'p_t1')._saveError = null; _calRenderBody({ preserveScroll: true }); });
    await page.click(BAR); await page.waitForSelector(ITEM); await page.locator(ITEM, { hasText: 'Kasper Approval' }).first().click();
    await until(async () => /^Video B ?Kasper Approval$/i.test((await see()).text)); await H.sleep(400);

    // "Saved, syncing" is no failure: the line runs and ends green, and the card's words stay.
    await page.evaluate(() => { Object.assign(calState.posts.find(p => p.id === 'p_t1'), { _saveError: 'synthetic', _writeUiRetrySourceAt: new Date().toISOString() }); _calRenderBody({ preserveScroll: true }); window.__line = []; });
    const syncing = await retry();
    await page.evaluate(() => { svTrialPartPick('p_t1', 'B', 'video', 'Tweaks Needed'); });
    expect(await until(async () => await line() === 'saving, saved') && syncing.length === before.length && syncing.every(w => /^Saved, syncing/.test(w)) && JSON.stringify(await retry()) === JSON.stringify(syncing),
      label + ': on a card that is still syncing the line runs too, and its words stay (' + await line() + '; ' + syncing.join(' | ') + ')');
    await page.evaluate(() => { const p = calState.posts.find(x => x.id === 'p_t1'); p._saveError = null; delete p._writeUiRetrySourceAt; _calRenderBody({ preserveScroll: true }); });
    // The card's own save and a version's status on their way together.
    const going = () => page.evaluate(() => [_calSaveInFlight.p_t1 && 'the card', svTrialStatusSaving('p_t1') && 'the version'].filter(Boolean).join(' and '));
    for (const [last, cardMs, versionMs, platforms, word] of [['the version', 200, 1500, 'instagram,tiktok', 'Kasper Approval'], ['the card', 1500, 200, 'instagram', 'Tweaks Needed']]) {
      await H.sleep(1700); S.behave['cal-upsert'] = { delay: cardMs }; M.delay = versionMs;
      await page.evaluate(([platforms, word]) => { window.__line = []; _calPendingEdits.p_t1 = { platforms }; _calFlushCardSave('p_t1'); svTrialPartPick('p_t1', 'B', 'video', word); }, [platforms, word]);
      expect(await going() === 'the card and the version' && await until(async () => await going() === last) && await line() === 'saving', label + ': with ' + last + ' still on its way the line runs on (' + await line() + ')');
      expect(await until(async () => await line() === 'saving, saved') && !await going(), label + ': and ends green with it (' + await line() + ')');
    }
    delete S.behave['cal-upsert']; M.delay = 0;
    await page.evaluate(() => { svTrialPartPick('p_t1', 'B', 'video', 'Kasper Approval'); });
    await until(async () => /^Video B ?Kasper Approval$/i.test((await see()).text)); await H.sleep(400);

    // A caption that follows Version A.
    await page.locator('#calCommentsModal [data-cm-toggle="comp"] .cal-cm-aud-btn', { hasText: 'Caption' }).click(); await H.sleep(250);
    const onCard = await page.evaluate(() => { const b = document.querySelector('.cal-card[data-pid="p_t1"] .trl-part[data-part="caption"] .cal-fld-substatus-trigger'); return b && { disabled: b.disabled, word: b.querySelector('.cal-fld-substatus-label').textContent.trim() }; });
    s = await see();
    expect(/^Caption B/i.test(s.text) && (!onCard || s.disabled === onCard.disabled && s.text.toLowerCase().includes(onCard.word.toLowerCase())), label + ': About the Caption shows B\'s caption as the card does (' + s.text + (s.disabled ? ', follows Version A' : '') + ')');

    // A version that cannot play here.
    await page.locator('#calCommentsModal [data-cm-toggle="comp"] .cal-cm-aud-btn', { hasText: 'Video' }).click();
    await version('C');
    await until(async () => /^Video C/i.test((await see()).text)); await H.sleep(500);
    s = await see();
    expect(/^Video C ?For SMM Approval$/i.test(s.text) && !s.player, label + ': Version C brings its own status, with nothing to play (' + s.text + ')');
    expect(s.versions && s.versions.x >= s.shell.x && s.versions.y >= s.shell.y && s.bar.y >= s.versions.b && s.notes.y >= s.bar.b, label + ': the versions and the status are the top of the same window');
    expect(s.shell.x >= 0 && s.shell.x + s.shell.w <= w && s.shell.b <= h && s.notes.w >= Math.min(w, 560) - 2 && s.type && s.type.w > 150, label + ': the notes keep their width (' + s.notes.w + ')');
    await shot('drive');
    await version('A'); await until(async () => /^Video A/i.test((await see()).text)); await H.sleep(500);
    s = await see();
    expect(/^Video A ?Kasper Approval$/i.test(s.text) && !!s.player, label + ': back to Version A, its video and its status (' + s.text + ')');
    expect(!E.errors.length, label + ': no page errors (' + E.errors.join(' | ') + ')');
  } finally { await S.close(); }
}

(async () => {
  await Promise.all([walk('computer', 1440, 900), walk('phone', 390, 844)]);
  if (failures.length) { console.error('\n' + failures.length + ' failure(s)'); process.exit(1); }
  console.log('\nA trial card\'s status in the video window: all passed');
})().catch(e => { console.error(e); process.exit(1); });
