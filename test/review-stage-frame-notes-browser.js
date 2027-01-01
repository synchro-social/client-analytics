'use strict';
/*
 * NOTES ON THE VIDEO, CUT AFTER CUT (Sidney, 23 Dec 2026; docs/ops/repairs/2026-12-23-notes-on-the-video.md).
 * Real browser, fully offline: the mocked backend of review-stage-fixture.js with a mocked frame-notes function.
 *   - Kasper and the SMM read what was asked on the version before this one, with the editor's ticks; a client never.
 *   - Kasper writes notes at their second on the video. They stay on the card until sent, are one change request, and go
 *     on Frame.io from a queue that survives a refusal and a reload.
 * FN_SHOTS=<dir> also writes screenshots (fixture data only).
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, STAFF, open, openClient, inS, waitNew, answerConfirm, confirmText, sleep } = require('./fixtures/review-stage-fixture.js');

const SHOTS = process.env.FN_SHOTS || '';
const failures = [];
let checks = 0;
function expect(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
async function shot(t, name) { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await sleep(400); await t.page.screenshot({ path: path.join(SHOTS, name + '.png') }); }
async function until(fn, ms) { for (const end = Date.now() + (ms || 6000); Date.now() < end; await sleep(60)) if (await fn()) return true; return false; }

const C = (id, text, t, author) => ({ id, author: author || STAFF.name, text, time_seconds: t, created_at: '2026-10-12T10:00:00.000Z', done: false });
const asked = () => ({ ok: true, can_tick: true, versions: 2,
  current: { version: 2, file_id: 'f1', comments: [] },
  previous: { version: 1, file_id: 'f0', comments: [C('c1', 'Change the written hook, and cut it earlier.', 0), C('c2', 'Show the study full screen.', 4.5), C('c3', 'Pauses make it feel slow.', 8), C('c4', 'Try it at 1.1x speed.', null)] },
  ticks: { c1: { state: 'done', reason: '', by: 'Fixture Editor', at: '' }, c2: { state: 'done', reason: '', by: 'Fixture Editor', at: '' }, c4: { state: 'not_done', reason: 'the words got hard to follow', by: 'Fixture Editor', at: '' } } });

// The mocked function: what it was asked, and what it answers.
async function notes(t, data) {
  const f = { calls: [], data, postFail: 0, postRefuse: false, hold: null };
  await t.ctx.route('**/functions/v1/frame-notes', async route => {
    const r = route.request(), head = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: head });
    const b = JSON.parse(r.postData() || '{}'); f.calls.push(b);
    const json = (body, status) => route.fulfill({ status: status || 200, headers: head, contentType: 'application/json', body: JSON.stringify(body) });
    if (b.action === 'asked' && f.hold) await f.hold;
    if (b.action === 'asked') return json(f.data || { ok: true, can_tick: true, versions: 1, current: { version: 1, file_id: 'f1', comments: [] }, previous: null, ticks: {} });
    if (f.postRefuse) return json({ ok: false, error: 'wrong_file' }, 409);
    if (f.postFail > 0) { f.postFail--; return json({ ok: false, error: 'frame_unavailable' }, 502); }
    return json({ ok: true, posted: b.notes.length, already: 0 });
  });
  return f;
}
const posts = f => f.calls.filter(b => b.action === 'post');
const words = t => t.state.gateway.map(g => JSON.parse(g)).filter(b => b.operation === 'comment' && !b.reconcile_only);
async function openKasper(browser, origin, o, data) {
  const t = await open(browser, origin, Object.assign({ stage: 'kasper', flags: 'on', staff: STAFF, linkedParts: true, mergeComments: true, nativeReceipts: true, layout2: true, width: 1500 }, o));
  t.fn = await notes(t, data);
  await kasper(t, origin);
  return t;
}
async function kasper(t, origin) {
  await t.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
  await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([name]); } catch (e) {} navTo('kasper'); }, CLIENT);
  await waitNew(t);
  await until(() => video(t, v => v.readyState > 0), 8000);
  await sleep(1200);
}
const video = (t, fn, arg) => t.page.evaluate(([src, arg]) => { const v = document.getElementById('svReviewStage').shadowRoot.querySelector('.fv-player video'); return v ? (0, eval)('(' + src + ')')(v, arg) : null; }, [String(fn), arg]);
const seek = async (t, s) => { await video(t, (v, s) => { v.currentTime = s; }, s); await until(async () => Math.abs(await video(t, v => v.currentTime) - s) < 0.1); await sleep(150); };
const text = async (t, sel) => (await inS(t.page, sel).allInnerTexts()).join(' | ').replace(/\s+/g, ' ');

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  let t;
  try {
    // ---- the notes take a moment: a skeleton, never "no messages", and the next post's are read ahead
    {
      let free; const held = new Promise(r => { free = r; });
      const w = await open(browser, origin, { stage: 'kasper', flags: 'on', staff: STAFF, linkedParts: true, mergeComments: true, nativeReceipts: true, layout2: true, width: 1500 });
      w.fn = await notes(w, asked()); w.fn.hold = held;
      for (const c of w.state.cards) for (const k of ['comments', 'graphic_comments', 'caption_comments']) c[k] = [];
      w.state.cards[1].asset_url = 'https://f.io/FixtureClip2';
      await kasper(w, origin);
      await until(async () => await inS(w.page, '#tscroll .fv-ask-sk').count() > 0);
      expect(await inS(w.page, '#tscroll .fv-ask-sk').count() === 1 && !/No messages/.test(await text(w, '#tscroll')), 'while the notes are on their way there is a skeleton and no "No messages" line');
      await shot(w, '0-notes-on-their-way');
      free(); w.fn.hold = null;
      expect(await until(async () => await inS(w.page, '#tscroll .fv-ask').count() > 0) && !await inS(w.page, '#tscroll .fv-ask-sk').count(), 'and the list takes its place');
      expect(await until(async () => w.fn.calls.some(b => b.action === 'asked' && /FixtureClip2$/.test(b.link))), 'the next post\u2019s notes are read before it is opened');
      await w.ctx.close();
    }

    // ---- what was asked last time
    t = await openKasper(browser, origin, {}, asked());
    await until(async () => await inS(t.page, '#tscroll .fv-ask').count() > 0);
    let list = await text(t, '#tscroll .fv-ask');
    expect(/What you asked last time/.test(list) && /2 of 4 done, ticked by Fixture/.test(list), 'Kasper reads his notes on the version before, and how many are done: ' + list.slice(0, 90));
    expect(/0:04 Show the study/.test(list) && /All Try it at 1\.1x speed\. Not done: the words got hard to follow/.test(list), 'each note has its second, and a note not done says why');
    expect(await inS(t.page, '#tscroll .fv-ask-m.is-done').count() === 2 && await inS(t.page, '#tscroll .fv-ask-m.is-not').count() === 1 && !await inS(t.page, '#tscroll .fv-ask-b').count(), 'ticks are shown, never offered, to the reviewer');
    expect(await inS(t.page, '.fv-mark').count() === 3, 'the notes that have a second are marked on the player');
    expect(await inS(t.page, '#tscroll').evaluate(el => el.scrollTop) === 0, 'the conversation opens on the list');
    await inS(t.page, '[data-fn-at="4.5"] .fv-ask-w').click();
    expect(await until(async () => Math.abs(await video(t, v => v.currentTime) - 4.5) < 0.3), 'a press on a note goes to its second');
    await shot(t, '1-asked-last-time');
    expect(t.fn.calls.filter(b => b.action === 'asked').length === 1, 'the notes are read once for the card');

    // ---- notes at their second
    await seek(t, 5);
    await inS(t.page, '[data-chg="video"]').click();
    await inS(t.page, '.ch-foot #ta').waitFor();
    expect(/At 0:05/.test(await text(t, '#fnLine')) && await inS(t.page, '[data-fn-send]').isDisabled(), 'Change opens the box beside the video, at the second on screen');
    await video(t, v => { v.muted = true; return v.play(); });
    await t.page.keyboard.type('Cut');
    const at = await video(t, v => [v.paused, v.currentTime]);
    expect(at[0], 'the video waits at the first letter');
    await t.page.keyboard.type(' this pause');
    await t.page.keyboard.press('Enter');
    expect(await until(async () => !(await video(t, v => v.paused))), 'and plays on once the note is added');
    expect(/0:05 Cut this pause/.test(await text(t, '.fv-ask-round')) && !t.state.gateway.length && !posts(t.fn).length, 'Enter adds the note to the round and sends nothing');
    await video(t, v => v.pause());
    await seek(t, 2);
    await t.page.keyboard.type('Bigger subtitles');
    await t.page.keyboard.press('Enter');
    await inS(t.page, '#fnAll').click();
    await t.page.keyboard.type('Warmer music');
    expect(/whole video/.test(await text(t, '#fnLine')) && /^At 0:02$/.test(await text(t, '#fnAll')) && /Send 3 changes/.test(await text(t, '[data-fn-send]')), 'a note can be about the whole video, and Send counts the words in the box');
    await shot(t, '2-notes-this-round');
    await t.page.keyboard.press('Enter');
    list = await text(t, '.fv-ask-round .fv-ask-r');
    expect(/^0:02 Bigger subtitles \| 0:05 Cut this pause \| All Warmer music$/.test(list), 'the round is in the order of the video: ' + list);
    expect(await inS(t.page, '.fv-mark').count() === 5, 'the new notes are marked on the player too');

    // edit and remove
    await inS(t.page, '[data-fn-edit="0"]').click();
    expect(await inS(t.page, '#ta').inputValue() === 'Bigger subtitles' && /At 0:02/.test(await text(t, '#fnLine')), 'a press on a note puts it back in the box at its second');
    await t.page.keyboard.type(', please');
    await t.page.keyboard.press('Enter');
    await inS(t.page, '[data-fn-drop="2"]').click();
    list = await text(t, '.fv-ask-round .fv-ask-r');
    expect(/^0:02 Bigger subtitles, please \| 0:05 Cut this pause$/.test(list), 'its cross removes a note: ' + list);

    // Cancel keeps them, a reload keeps them, Approve asks
    await inS(t.page, '[data-fn-cancel]').click();
    expect(/Change · 2/.test(await text(t, '[data-chg="video"]')), 'Cancel closes the box, and Change says two notes wait');
    await kasper(t, origin);
    expect(/Change · 2/.test(await text(t, '[data-chg="video"]')), 'a reload keeps them');
    await inS(t.page, '[data-ok="video"]').click();
    expect(/Approve without your 2 notes/.test(await confirmText(t.page) || '') && !t.state.gateway.length, 'Approve asks before it drops them');
    await t.page.locator('#confirmOverlay .brief-action-btn').first().click();

    // Send: one change request here, the notes on Frame.io, which is down at first
    await inS(t.page, '[data-chg="video"]').click();
    t.fn.postFail = 1;
    await inS(t.page, '[data-fn-send]').click();
    expect(await until(() => words(t).length === 1), 'Send saves one change request');
    expect(words(t)[0].comment.body === '0:02 Bigger subtitles, please\n0:05 Cut this pause', 'with a line for each note: ' + JSON.stringify((words(t)[0] || { comment: {} }).comment.body));
    expect(await until(() => posts(t.fn).length === 1) && !await inS(t.page, '#compose.timed').count(), 'the box closes');
    expect(await t.page.evaluate(() => JSON.parse(localStorage.getItem('syncview_frame_out_v1') || '[]').length) === 1, 'Frame.io is down: the notes wait in this browser');
    expect(await until(() => posts(t.fn).length === 2, 9000), 'and are sent again');
    const p = posts(t.fn)[1];
    expect(p.file_id === 'f1' && p.member_id === STAFF.id && p.notes.length === 2 && Math.abs(p.notes[0].seconds - 2) < 0.2 && p.notes[1].text === 'Cut this pause', 'each note at its second, on the version he watched');
    expect(await until(() => t.page.evaluate(() => !localStorage.getItem('syncview_frame_out_v1'))) && t.state.cards[0].video_status === 'Tweaks Needed', 'then the queue is empty and the video is with the editor');
    await sleep(500);
    expect(words(t).length === 1 && !t.errors.length, 'one request, no page errors: ' + t.errors.join(' / '));
    await shot(t, '3-sent');
    await t.ctx.close();

    // ---- a refused save keeps the words; lines with their own second are notes of their own
    t = await openKasper(browser, origin, {}, null);
    expect(!await inS(t.page, '#tscroll .fv-ask').count(), 'a first version shows no list');
    await seek(t, 3);
    await inS(t.page, '[data-chg="video"]').click();
    await t.page.keyboard.type('One');
    await t.page.keyboard.press('Enter');
    await inS(t.page, '#fnAll').click();
    await t.page.keyboard.type('Two');
    await kasper(t, origin);
    await seek(t, 6);
    if (!await inS(t.page, '#ta').count()) await inS(t.page, '[data-chg="video"]').click();
    expect(await inS(t.page, '#ta').inputValue() === 'Two' && /whole video/.test(await text(t, '#fnLine')) && /0:03 One/.test(await text(t, '.fv-ask-round')), 'a refresh keeps the words in the box and what they are about');
    t.state.writeRefuse = 9;
    await inS(t.page, '[data-fn-send]').click();
    await t.page.getByText('Write not saved').waitFor({ timeout: 15000 });
    await t.page.getByRole('button', { name: 'OK' }).click();
    expect(/0:03 One\s+Whole video: Two/.test(await inS(t.page, '#l2bar details').evaluate(d => d.textContent)), 'refused: the page keeps every word, with Try again');
    expect(!posts(t.fn).length && await t.page.evaluate(() => JSON.parse(localStorage.getItem('syncview_frame_out_v1') || '[]').length) === 1, 'and a refused change shows nothing on Frame.io: its notes are held');
    t.state.writeRefuse = 0;
    await inS(t.page, '#l2bar').getByRole('button', { name: 'Try again' }).click();
    expect(await until(() => words(t).length === 1) && words(t)[0].comment.body === '0:03 One\nWhole video: Two', 'and they go');
    expect(await until(() => posts(t.fn).length === 1) && posts(t.fn)[0].notes.length === 2 && Math.abs(posts(t.fn)[0].notes[0].seconds - 3) < 0.2 && posts(t.fn)[0].notes[1].seconds === null, 'then on Frame.io, once');
    expect(await until(() => t.page.evaluate(() => !localStorage.getItem('syncview_frame_out_v1'))) && posts(t.fn).length === 1, 'and nothing is left waiting');
    await t.ctx.close();

    // ---- nobody leaves a note unsent without knowing it (Alfred's helper reviews on Kasper's sign-in)
    t = await openKasper(browser, origin, {}, null);
    await inS(t.page, '[data-chg="video"]').click();
    await t.page.keyboard.type('Typed without playing it');
    expect(await inS(t.page, '#fnAdd').getAttribute('data-tip') === 'Send (Enter)', 'the video was not played: Enter sends, and the button says so');
    await t.page.keyboard.press('Enter');
    expect(await until(() => words(t).length === 1) && words(t)[0].comment.body === 'Typed without playing it' && await until(() => posts(t.fn).length === 1) && !await inS(t.page, '#compose.timed').count(), 'one press of Enter sends the change, as in every other box');
    await t.ctx.close();
    t = await openKasper(browser, origin, {}, null);
    await seek(t, 3);
    await inS(t.page, '[data-chg="video"]').click();
    await t.page.keyboard.type('Left behind');
    expect(await inS(t.page, '#fnAdd').getAttribute('data-tip') === 'Add the note (Enter)', 'played: Enter adds');
    await t.page.keyboard.press('Enter');
    const first = await inS(t.page, '.chipp.cur').getAttribute('data-id');
    await inS(t.page, '.chipp:not(.cur)').first().click();
    const said = t.page.locator('.sv-toast.show');
    expect(await until(async () => /1 note on .+ is not sent yet/.test((await said.allInnerTexts()).join(' '))), 'going to another card says that a note is not sent');
    await shot(t, '5-not-sent-yet');
    await said.locator('.sv-toast-action').click();
    expect(await until(async () => await inS(t.page, '.chipp.cur').getAttribute('data-id') === first) && /Change · 1/.test(await text(t, '[data-chg="video"]')), 'and Show goes back to it');
    await t.ctx.close();

    // ---- Approve with notes left, and a permanent refusal from Frame.io
    t = await openKasper(browser, origin, {}, null);
    await inS(t.page, '[data-chg="video"]').click();
    await inS(t.page, '#ta').fill('0:03 One\n1:10 Two\nand more\nWhole video: Three');
    expect(/Send 3 changes/.test(await text(t, '[data-fn-send]')), 'pasted lines that start with a second are notes of their own');
    await inS(t.page, '#ta').fill('');
    await seek(t, 2);
    await inS(t.page, '#ta').fill('Never mind');
    await t.page.keyboard.press('Enter');
    await inS(t.page, '[data-fn-cancel]').click();
    await inS(t.page, '[data-ok="video"]').click();
    await answerConfirm(t.page);
    expect(await until(() => t.state.cards[0].video_status === 'Client Approval') && !words(t).length && !posts(t.fn).length, 'Approve after the question approves and sends no note');
    await t.ctx.close();

    // ---- the strip page (a narrower window) has the same box under the video
    t = await openKasper(browser, origin, { width: 1280, layout2: false }, asked());
    await inS(t.page, '[data-chg="video"]').click();
    t.fn.postRefuse = true;
    await t.page.keyboard.type('Narrow');
    expect(/Send 1 change/.test(await text(t, '.compose [data-fn-send]')), 'narrow window: Send stands in the box');
    await shot(t, '4-narrow');
    await inS(t.page, '.compose [data-fn-send]').click();
    expect(await until(() => words(t).length === 1) && await until(() => posts(t.fn).length === 1), 'and works');
    expect(await until(async () => /Frame\.io did not take them/.test(await t.page.locator('body').innerText())), 'a refusal by Frame.io is said, and the request stays');
    await t.ctx.close();

    // ---- the SMM reads the list; a client link never asks for it
    t = await open(browser, origin, { stage: 'smm', flags: 'on', staff: STAFF, width: 1500 });
    t.fn = await notes(t, Object.assign(asked(), { previous: Object.assign(asked().previous, { comments: [C('c1', 'OTHER: Shorter.', 1, 'Other Reviewer')] }) }));
    await t.page.goto(origin + '/index.html?v=calendar', { waitUntil: 'domcontentloaded' });
    await t.page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
    await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} _calSavePins([name]); calState.client = name; navTo('calendar'); }, CLIENT);
    await t.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && (calState.posts || []).length > 0, null, { timeout: 30000 });
    await t.page.evaluate(() => onCalViewChange('smmreview'));
    const smm = await until(async () => await inS(t.page, '#tscroll .fv-ask').count() > 0, 12000);
    expect(smm && /What was asked last time/.test(await text(t, '#tscroll .fv-ask')) && /Other Reviewer Shorter/.test(await text(t, '#tscroll .fv-ask')), 'the account manager sees what was asked, and who asked, once (a note that starts with its writer\u2019s name does not say it twice)');
    await t.ctx.close();

    t = await openClient(browser, origin, { flags: 'on', tab: 'review' });
    t.fn = await notes(t, asked());
    await waitNew(t);
    await sleep(2500);
    expect(!t.fn.calls.length && !await inS(t.page, '.fv-ask').count(), 'a client link never asks for the team’s notes');
    await t.ctx.close();
  } catch (e) {
    expect(false, 'stopped: ' + String(e && e.stack || e).split('\n').slice(0, 5).join(' | '));
    if (t && SHOTS) await t.page.screenshot({ path: path.join(SHOTS, 'stopped.png') }).catch(() => {});
  }
  await browser.close();
  server.close();
  console.log('\nreview-stage-frame-notes: ' + checks + ' checks' + (failures.length ? ', ' + failures.length + ' FAILED' : ', all passed'));
  if (failures.length) { failures.forEach(f => console.error(' - ' + f)); process.exit(1); }
})();
