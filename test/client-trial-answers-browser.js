'use strict';
/*
 * A CLIENT ANSWERS A TRIAL CARD ON THEIR REVIEW PAGE, IN A REAL BROWSER, fully offline (test/helpers/client-trials-lib.js;
 * fictional data). The versions of a trial card hold the statuses, so an answer saved on the card alone was put back a
 * second later: every client OK and change on a trial's thumbnail or caption was lost (found 21 Dec 2026). Now each answer
 * goes to that version's own part (src/index/194-review-trial-client.js.part). Proves, at 1440 and 390:
 *   - a trial card looks and works like any other card: three steps, the full-size video, no version names, "Trial reel"
 *     beside the date (on a phone, in the line with the post's name, where the Trials tab takes some of the video's height);
 *   - each part approved, changed and taken back alone, in any order: that part of the version says so, nothing else moves,
 *     and a reload does not ask again;
 *   - a change's words reach the team, with the version's name in front, which the client never sees;
 *   - once each: a double click, two changes in a row, a press before the list of trials was read, a lost line before or
 *     after the server had it, a reload in the middle. The page never goes back to asking while an answer is on its way;
 *   - a refusal says so, and work that is newer than what the client saw is shown again instead of approved unseen;
 *   - only the caption waiting, another version behind it, version B on the card, a scheduled card sent back, a posted one,
 *     a picked winner, a trial that ended, a Trial only card;
 *   - the client's own words in the caption are their OK too, once, also over a bad line;
 *   - "Request a change" in the Notes box moves the version too, once;
 *   - one post opened from Month, Week or Trials answers the same way, and a Trial only card asks for nothing there;
 *   - a page closed right after the press: every answer lands without it, or on the next visit;
 *   - a card with no trial saves as before, also when the list of trials cannot be read.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { clientTrials, sleep } = require('./helpers/client-trials-lib.js');

const failures = []; let passed = 0;
const parts = {};
const KEYS = ['video', 'graphic', 'caption'], PART = { video: 'video', graphic: 'thumbnail', caption: 'caption' };
const NAME = 'Why the first second matters', NEW = '2099-01-01T00:00:00.000Z';

const S = C => C.page.locator('#svReviewStage');
// Where the client's page says each part stands: "video:wait graphic:ok caption:chg".
const steps = C => C.stage(r => [...r.querySelectorAll('#stepper [data-step]')].map(b => b.dataset.step + ':' + (['wr', 'ok', 'chg'].find(k => b.classList.contains(k)) || 'wait')).join(' '));
const stepOf = async (C, k) => ((await steps(C)).split(' ').find(x => x.startsWith(k + ':')) || ':none').split(':')[1];
const words = (C, sel) => C.stage((r, q) => [...r.querySelectorAll(q)].filter(e => e.getClientRects().length).map(e => (e.innerText || '').replace(/\s+/g, ' ').trim()).join(' | '), sel);
const row = C => words(C, '#drow > *');   // the row itself has no box of its own on a phone (195 THE PHONE REVIEW)
const all = C => words(C, '.sd-t, .shead, #sdate, #pLine, #stepper, #drow > *, #chat, #convo, .side');
const chips = C => C.stage(r => [...r.querySelectorAll('.chipp[data-id]')].map(b => b.dataset.id).join(','));
// Another card can be the open one: a card that only its version puts on the list joins it once the versions are read.
const pick = async C => { if (!(await words(C, '.sd-t')).startsWith(NAME)) { await S(C).locator('.chipp[data-id="rs1"]').click(); await sleep(400); } };
const onStep = (C, k) => C.stage((r, q) => r.querySelector('#stepper [data-step="' + q + '"]').classList.contains('on'), k);
const open = async (C, k) => { if (await onStep(C, k)) return; await S(C).locator('[data-step="' + k + '"]').click(); await C.until(() => onStep(C, k), 3000); await sleep(120); };
const approve = async (C, k) => { await open(C, k); await S(C).locator('[data-ok="' + k + '"]').click(); };
const write = async (C, text) => { await S(C).locator('#ta').first().fill(text); await S(C).locator('#sendBtn').first().click(); };
// After a change the box stays open ("Sent. Add another change, or finish reviewing."); done() closes it. A notice on top
// (a dropped line, a newer version) is read into C.told and closed first, whenever it comes.
const done = async C => {
  C.told = '';
  for (let i = 0; i < 8; i++) {
    const box = await C.box();
    if (box) { C.told = box.title + ' ' + box.text; await C.page.locator('#confirmYes').click(); await C.until(async () => !await C.box(), 2000); }
    const x = S(C).locator('#cmpCancel, #chipX').first();
    if (!await x.count()) break;
    await x.click({ timeout: 800 }).catch(() => {});
  }
  await sleep(150);
};
const change = async (C, k, text, stay) => { await open(C, k); await S(C).locator('[data-chg="' + k + '"]').click(); await write(C, text); await sleep(60); if (!stay) await done(C); };
const mind = async (C, k, text) => { await open(C, k); await S(C).locator('[data-again="' + k + '"]').click(); await write(C, text); await sleep(60); await done(C); };
// What reached the server: the answers for the version, and the words for the team (the card's notes).
const answers = C => C.calls.filter(b => b.action === 'answer');
const notes = (C, id, k) => JSON.parse(C.card(id)[k + '_tweaks'] || '[]').filter(n => n.role === 'client').map(n => n.body);
const pings = (C, re) => C.state.gateway.map(x => { try { return JSON.parse(x); } catch (e) { return {}; } }).filter(b => !b.reconcile_only && b.operation === 'comment' && re.test(String((b.comment && b.comment.body) || b.body || '')));
const idle = C => () => C.page.evaluate(() => !Object.keys(_calReviewState.saving).some(x => _calReviewState.saving[x]));
const place = (C, id, letter) => KEYS.map(k => C.part(id, PART[k], letter)).join(' / ');
const col = (C, id) => KEYS.map(k => C.card(id)[k + '_status']).join(' / ');
// Every state a part passes through on the page, so a flash of asking again cannot hide between two looks.
const film = (C, k) => C.page.evaluate(q => {
  window.__film = [];
  window.__reel = setInterval(() => {
    const h = document.getElementById('svReviewStage'), b = h && h.shadowRoot && h.shadowRoot.querySelector('#stepper [data-step="' + q + '"]');
    const s = b ? ['wr', 'ok', 'chg'].find(x => b.classList.contains(x)) || 'wait' : 'none';
    if (window.__film[window.__film.length - 1] !== s) window.__film.push(s);
  }, 12);
}, k);
const cut = C => C.page.evaluate(() => { clearInterval(window.__reel); return window.__film.join(','); });
// The team made a new cut (or new words) on this part, and it waits for the client again.
const renew = (C, id, k, more) => { const v = C.version(id), p = v.parts[PART[k]]; Object.assign(p, { rev: (Number(p.rev) || 0) + 1, client_ok_at: null, change: null }); v.revision = (Number(v.revision) || 0) + 1; v.updated_at = NEW; if (more) more(C.card(id), v); };
const clean = (ok, C) => ok(!C.errors.length, 'no page errors ' + C.errors.join(' | '));

// ---- looks like any other card ----------------------------------------------------------------------------------------
for (const width of [1440, 390]) parts['looks, ' + width] = async (ok, go) => {
  // Read against the page's own height: the page measures where it starts while the calendar still slides in (195 _rsSizeTop),
  // so any two openings, of the same card too, can be a few pixels taller or shorter as a whole.
  const size = C => C.stage(r => { const h = e => e.getBoundingClientRect().height, v = r.querySelector('#view, .view'), app = r.querySelector('#rsApp');
    return Math.round(v.getBoundingClientRect().width) + ' wide, ' + (innerWidth > 860 ? Math.round(h(app) - h(v)) + ' less than the page' : Math.round(h(v)) + ' high'); });
  const T = await go({ width, trials: { rs1: { letters: 'ABC' } } }), P = await go({ width });
  await T.shot('answer-look-trial-' + width); await P.shot('answer-look-plain-' + width);
  ok(await steps(T) === await steps(P) && await row(T) === await row(P), 'the same steps and buttons as a card with no trial (' + await row(T) + ')');
  // The video takes its size once its picture is in, so both are read until they agree.
  // On a phone the Trials tab keeps the page's name above the tabs, so the video gives up that row's height.
  const alike = (a, b) => { const [w, h] = a.match(/\d+/g).map(Number), [w2, h2] = b.match(/\d+/g).map(Number); return w === w2 && (width > 860 ? a === b : h <= h2 && h2 - h <= 62); };
  ok(await T.until(async () => alike(await size(T), await size(P)), 5000), 'the same full-size video (' + await size(T) + ' and ' + await size(P) + ')');
  ok(!/Version|\bA\b/.test(await all(T)), 'no version names');
  const when = width > 860 ? '#sdate' : '#pLine';
  ok(/Trial reel/.test(await words(T, when)) && !/Trial/.test(await words(P, when)), '"Trial reel" beside the date, only on the trial (' + await words(T, when) + ')');
  ok(!await T.page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), 'no sideways scroll'); clean(ok, T);
};

// ---- each part alone ---------------------------------------------------------------------------------------------------
for (const width of [1440, 390]) for (const k of KEYS) {
  parts['approve the ' + k + ', ' + width] = async (ok, go) => {
    const C = await go({ width, trials: { rs1: { letters: 'ABC' } } });
    await film(C, k); await approve(C, k);
    ok(await C.until(() => C.part('rs1', PART[k]) === 'Approved'), 'the version has the OK (' + place(C, 'rs1') + ')');
    await C.until(async () => await stepOf(C, k) === 'ok'); await sleep(900);
    const a = answers(C);
    ok(a.length === 1 && a[0].part === PART[k] && a[0].letter === 'A' && a[0].kind === 'approve' && /^[A-Za-z0-9_-]{8,64}$/.test(a[0].request_id || ''), 'one answer, for that part alone, with an id for this press');
    ok(KEYS.filter(x => x !== k).every(x => C.part('rs1', PART[x]) === 'Client Approval' && C.card('rs1')[x + '_status'] === 'Client Approval') && C.card('rs1')[k + '_status'] === 'Approved', 'the other parts still ask, on the version and on the card (' + col(C, 'rs1') + ')');
    ok(C.part('rs1', PART[k], 'B') === 'Client Approval' || C.part('rs1', PART[k], 'B') === 'Approved', 'version B is not answered for them');
    ok(await cut(C) === 'wait,ok', 'the page says approved from the press on, and never asks again (' + await C.page.evaluate(() => window.__film.join(',')) + ')');
    ok(!C.state.upserts.some(u => KEYS.some(x => u[x + '_status'])), 'the card is not saved beside it, which is what used to be put back');
    ok(await idle(C)(), 'nothing is left sending');
    await C.go('review');
    ok(await steps(C) === KEYS.map(x => x + ':' + (x === k ? 'ok' : 'wait')).join(' '), 'after a reload it is still approved (' + await steps(C) + ')'); clean(ok, C);
  };
  parts['ask for a change on the ' + k + ', ' + width] = async (ok, go) => {
    const C = await go({ width, trials: { rs1: { letters: 'ABC' } } }), say = 'Softer, please.';
    await change(C, k, say);
    ok(await C.until(() => C.part('rs1', PART[k]) === 'Tweaks Needed'), 'the version has the change (' + place(C, 'rs1') + ')');
    await C.until(async () => await stepOf(C, k) === 'chg'); await sleep(900);
    const filed = 'Version A' + (k === 'video' ? '' : ', ' + PART[k]) + ': ' + say;
    ok(notes(C, 'rs1', k).filter(t => t === filed).length === 1, 'the team has the words once, filed under the version (' + notes(C, 'rs1', k).join(' ; ') + ')');
    if (k !== 'caption') ok(pings(C, /Softer/).length === 1, 'and is pinged once');
    const a = answers(C);
    ok(a.length === 1 && a[0].kind === 'change' && a[0].part === PART[k] && a[0].note === say && !C.state.upserts.some(u => KEYS.some(x => u[x + '_status'])), 'one answer, and the card is not saved beside it');
    ok(KEYS.filter(x => x !== k).every(x => C.part('rs1', PART[x]) === 'Client Approval') && C.card('rs1')[k + '_status'] === 'Tweaks Needed', 'the other parts still ask (' + col(C, 'rs1') + ')');
    const seen = await all(C);
    ok(seen.includes(say) && !/Version/.test(seen), 'the client reads their own words, without the version\'s name');
    await C.go('review'); await open(C, k);
    ok(await stepOf(C, k) === 'chg' && (await row(C)).includes(say) && !/Version/.test(await all(C)), 'after a reload too (' + await row(C) + ')'); clean(ok, C);
  };
}
for (const k of KEYS) parts['change my mind on the ' + k] = async (ok, go) => {
  const C = await go({ trials: { rs1: { letters: 'AB', parts: { [PART[k]]: 'done' } } } });
  ok(await stepOf(C, k) === 'ok', 'approved before');
  await mind(C, k, 'On second thought, brighter.');
  ok(await C.until(() => C.part('rs1', PART[k]) === 'Tweaks Needed'), 'the version reopens as a change (' + place(C, 'rs1') + ')');
  await sleep(900);
  ok(await stepOf(C, k) === 'chg' && notes(C, 'rs1', k).filter(t => /^Version A(, \w+)?: On second thought, brighter\.$/.test(t)).length === 1, 'the page says change asked, and the team has the words once');
  clean(ok, C);
};
for (const order of [['caption', 'graphic', 'video'], ['graphic', 'video', 'caption']]) parts['all three: ' + order.join(', ')] = async (ok, go) => {
  const C = await go({ trials: { rs1: { letters: 'AB', atB: 'done' } } });
  for (const k of order) await approve(C, k);   // as fast as they can be pressed
  ok(await C.until(() => place(C, 'rs1') === 'Approved / Approved / Approved'), 'the version is approved whole (' + place(C, 'rs1') + ')');
  await sleep(900);
  ok(answers(C).length === 3 && col(C, 'rs1') === 'Approved / Approved / Approved', 'three answers, and the card says the same');
  await C.stage(r => r.querySelector('#finBtn, [data-fin]') && r.querySelector('#finBtn, [data-fin]').click()); await sleep(900);
  await C.go('review');
  ok(!(await chips(C)).split(',').includes('rs1'), 'it is off the list (' + await chips(C) + ')'); clean(ok, C);
};

// ---- once each, and never lost -------------------------------------------------------------------------------------------
parts['a double click'] = async (ok, go) => {
  const C = await go({ trials: { rs1: { letters: 'AB' } } });
  C.hook = b => (b.action === 'answer' ? { wait: 500 } : null);
  await open(C, 'caption'); await S(C).locator('[data-ok="caption"]').dblclick(); await sleep(1500);
  ok(answers(C).length === 1 && C.part('rs1', 'caption') === 'Approved', 'one answer');
};
parts['two changes in a row'] = async (ok, go) => {
  const C = await go({ trials: { rs1: { letters: 'AB' } } });
  await change(C, 'graphic', 'First words.', true); await write(C, 'Second words.'); await done(C);   // the second while the first is on its way
  await C.until(() => notes(C, 'rs1', 'graphic').length >= 2, 15000); await sleep(1200);
  const n = notes(C, 'rs1', 'graphic'), said = answers(C).map(b => b.note);
  ok(n.join(' ; ') === 'Version A, thumbnail: First words. ; Version A, thumbnail: Second words.', 'the team has both, once each, in order (' + n.join(' ; ') + ')');
  ok(C.part('rs1', 'thumbnail') === 'Tweaks Needed' && said.length === 2 && await stepOf(C, 'graphic') === 'chg', 'and the change stands (' + said.join(' ; ') + ')'); clean(ok, C);
};
for (const [name, h] of [['the answer was lost', { lose: true }], ['it never left', { drop: true }]]) for (const kind of ['approve', 'change']) parts['a lost line, ' + name + ', ' + kind] = async (ok, go) => {
  const C = await go({ trials: { rs1: { letters: 'AB' } } });
  let n = 0;
  C.hook = b => (b.action === 'answer' && n++ < 2 ? h : null);
  await film(C, 'graphic');
  if (kind === 'approve') await approve(C, 'graphic'); else await change(C, 'graphic', 'Bigger words, please.');
  const want = kind === 'approve' ? 'Approved' : 'Tweaks Needed';
  await sleep(1200);
  ok(!/did not save|check your connection|try again/i.test(await all(C)), 'the page does not blame the client');
  // An approve asks first where the card stands, so one that had landed is not sent twice.
  ok(await C.until(() => C.part('rs1', 'thumbnail') === want && (n > 2 || (h.lose && kind === 'approve')), 45000), 'it goes again by itself, and lands (' + n + ' tries)');
  await C.until(idle(C), 45000); await sleep(600);
  ok(new Set(answers(C).map(b => b.request_id)).size === 1, 'every try has the id of the one press');
  ok(new RegExp(kind === 'approve' ? '^wait,ok$' : '^wait(,wr)?,chg$').test(await cut(C)), 'the page never went back to asking (' + await C.page.evaluate(() => window.__film.join(',')) + ')');
  if (kind === 'change') ok(notes(C, 'rs1', 'graphic').filter(t => /Bigger words/.test(t)).length === 1, 'the team has the words once');
  ok(await idle(C)(), 'nothing is left sending'); clean(ok, C);
};
// The version had the change, and the words for the team were lost on the way: by then the card reads Tweaks Needed.
for (const [name, how] of [['never left', C => { C.state.dropBefore = 2; }], ['landed, only the reply was lost', C => { C.state.dropAfter = 1; }]]) for (const k of KEYS) {
  if (/reply/.test(name) && k !== 'caption') continue;   // the fixture loses a reply on the card's own save only
  parts['the words for the team: the save ' + name + ', ' + k] = async (ok, go) => {
    const C = await go({ trials: { rs1: { letters: 'AB' } } });
    how(C);
    await change(C, k, 'Slower, please.');
    ok(await C.until(() => C.part('rs1', PART[k]) === 'Tweaks Needed') && C.card('rs1')[k + '_status'] === 'Tweaks Needed', 'the version has the change, and the card says so');
    ok(await C.until(() => notes(C, 'rs1', k).some(t => /Slower, please/.test(t)), 60000), 'the words go again by themselves, and land');
    await sleep(2500);
    ok(notes(C, 'rs1', k).filter(t => /Slower, please/.test(t)).length === 1 && await stepOf(C, k) === 'chg', 'once, and the page says change asked (' + notes(C, 'rs1', k).join(' ; ') + ')');
    const seen = await all(C) + ' / ' + await C.toast();
    ok(seen.includes('Slower, please.') && !/did not save|not saved|newer status|another change request/i.test(seen), 'the client reads them, and no false alarm (' + seen + ')'); clean(ok, C);
  };
}
// The reply of the first try was lost, so the change is confirmed by a second one. By then another part is still saving, and
// the card's own list of notes waits for that: the client's words must stay in the conversation all the way.
for (const trials of [{ rs1: { letters: 'AB' } }, {}]) parts['their words never leave the conversation, ' + (trials.rs1 ? 'trial' : 'plain card')] = async (ok, go) => {
  const C = await go({ trials });
  C.state.dropAfter = 1;
  C.hook = b => (b.action === 'answer' && b.kind === 'approve' ? { wait: 5000 } : null);
  await change(C, 'caption', 'Slower, please.');
  await C.page.evaluate(() => {
    window.__gone = 0;
    window.__reel = setInterval(() => { const r = document.getElementById('svReviewStage').shadowRoot; if (![...r.querySelectorAll('#chat, #convo, .side')].some(e => /Slower, please/.test(e.innerText))) window.__gone++; }, 12);
  });
  await approve(C, 'video');
  ok(await C.until(async () => await stepOf(C, 'caption') === 'chg' && !await C.page.evaluate(() => _calReviewState.saving[calState.posts.find(p => p.id === 'rs1').id + '|caption']), 20000), 'the change is confirmed by the second try');
  await sleep(1500);
  ok(await C.page.evaluate(() => { clearInterval(window.__reel); return window.__gone; }) === 0 && (await all(C)).split('Slower, please.').length === 2, 'the words were there all along, once'); clean(ok, C);
};
for (const k of KEYS) parts['the words for the team: a reload while their line is down, ' + k] = async (ok, go) => {
  const C = await go({ trials: { rs1: { letters: 'AB' } } });
  C.state.writeOffline = true;
  await change(C, k, 'Slower, please.');
  await C.until(() => C.part('rs1', PART[k]) === 'Tweaks Needed'); await sleep(500);
  await C.go('review');
  C.state.writeOffline = false;
  ok(await C.until(() => notes(C, 'rs1', k).some(t => /Slower, please/.test(t)), 60000), 'they land after the reload');
  await sleep(2000);
  ok(notes(C, 'rs1', k).filter(t => /^Version A(, \w+)?: Slower, please\.$/.test(t)).length === 1 && await stepOf(C, k) === 'chg' && C.part('rs1', PART[k]) === 'Tweaks Needed', 'once (' + notes(C, 'rs1', k).join(' ; ') + ')');
  clean(ok, C);
};
for (const kind of ['approve', 'change']) parts['a reload while the line is down, ' + kind] = async (ok, go) => {
  const C = await go({ trials: { rs1: { letters: 'AB' } } });
  let down = true;
  C.hook = b => (b.action === 'answer' && down ? { drop: true } : null);
  if (kind === 'approve') await approve(C, 'caption'); else await change(C, 'caption', 'Shorter, please.');
  await C.until(() => answers(C).length > 0); await sleep(300);
  await C.go('review');
  ok(await stepOf(C, 'caption') === (kind === 'approve' ? 'ok' : 'chg'), 'after the reload the answer still stands on the page (' + await steps(C) + ')');
  down = false;
  ok(await C.until(() => C.part('rs1', 'caption') === (kind === 'approve' ? 'Approved' : 'Tweaks Needed'), 45000), 'and it lands');
  await sleep(1200);
  ok(await stepOf(C, 'caption') === (kind === 'approve' ? 'ok' : 'chg'), 'and stays');
  if (kind === 'change') ok(notes(C, 'rs1', 'caption').filter(t => /Shorter, please/.test(t)).length === 1, 'the team has the words once'); clean(ok, C);
};
// The Sheet and Month do not load the review page's code by themselves: an answer kept on the last visit goes all the same.
for (const kind of ['approve', 'change']) for (const view of ['organizer', 'month']) parts['kept, and the next visit opens on ' + view + ', ' + kind] = async (ok, go) => {
  const C = await go({ trials: { rs1: { letters: 'AB' } } });
  C.hook = b => (b.action === 'answer' ? { drop: true } : null);
  if (kind === 'approve') await approve(C, 'graphic'); else await change(C, 'graphic', 'Shorter, please.');
  await C.until(() => answers(C).length > 0); await sleep(300); await C.shut();
  C.hook = null; await C.go(view);
  const want = kind === 'approve' ? 'Approved' : 'Tweaks Needed';
  ok(await C.until(() => C.part('rs1', 'thumbnail') === want, 20000), 'it lands (' + place(C, 'rs1') + ')'); await sleep(900);
  ok(C.card('rs1').graphic_status === want && new Set(answers(C).map(b => b.request_id)).size === 1, 'once, and the card says the same'); clean(ok, C);
};
for (const how of ['the answer was lost', 'the line was down', 'the line was down, then a reload']) for (const k of KEYS) parts['change my mind on the ' + k + ' while the OK is on its way: ' + how] = async (ok, go) => {
  const C = await go({ trials: { rs1: { letters: 'AB' } } });
  let down = true;
  C.hook = b => (b.action !== 'answer' || !down ? null : /lost/.test(how) ? (down = false, { lose: true }) : { drop: true });
  await approve(C, k); await C.until(() => answers(C).length > 0); await sleep(1500);   // the page has moved on to the next part by itself
  await mind(C, k, 'On second thought, brighter.');
  if (/reload/.test(how)) await C.go('review');
  down = false;
  ok(await C.until(() => C.part('rs1', PART[k]) === 'Tweaks Needed', 40000), 'the version has the change (' + place(C, 'rs1') + ')'); await sleep(2500);
  ok(C.part('rs1', PART[k]) === 'Tweaks Needed' && C.card('rs1')[k + '_status'] === 'Tweaks Needed' && await stepOf(C, k) === 'chg', 'and the old OK never comes after it');
  ok(notes(C, 'rs1', k).filter(t => /On second thought/.test(t)).length === 1, 'the team has the words once'); clean(ok, C);
};
parts['a change refused for a reason this page does not know'] = async (ok, go) => {
  const C = await go({ trials: { rs1: { letters: 'AB' } } });
  C.hook = b => (b.action === 'answer' ? { status: 422, error: 'fixture_new_reason' } : null);
  await change(C, 'graphic', 'Shorter, please.');
  ok(await C.until(() => answers(C).length > 0 && C.page.evaluate(() => !/"rs1"/.test(localStorage.getItem('syncview_trv_pending_v1') || '')), 6000), 'it is not sent again and again');
  ok(notes(C, 'rs1', 'graphic').some(t => /Shorter, please/.test(t)), 'and the team has the words'); clean(ok, C);
};
// The list of trials waits for the press itself (and a moment more), so a slow computer changes nothing.
const listAfter = pressed => async b => { while (b.action === 'list' && !pressed()) await sleep(50); return b.action === 'list' ? { wait: 700 } : null; };
for (const kind of ['approve', 'change']) for (const k of ['video', 'graphic', 'caption']) parts['a press before the list of trials was read, ' + kind + ' ' + k] = async (ok, go) => {
  const C = await go({ view: '', trials: { rs1: { letters: 'AB' } } });
  let pressed = false; C.hook = listAfter(() => pressed);
  await C.page.goto(C.url('review'), { waitUntil: 'domcontentloaded' });
  await S(C).locator('[data-step="' + k + '"]').waitFor({ timeout: 20000 });
  await film(C, k);
  if (kind === 'approve') await approve(C, k); else await change(C, k, 'Warmer, please.', true);
  const early = !answers(C).length; pressed = true;
  if (kind === 'change') await done(C);
  const want = kind === 'approve' ? 'Approved' : 'Tweaks Needed';
  ok(early, 'pressed before the list was here');
  ok(await C.until(() => C.part('rs1', PART[k]) === want, 20000), 'the version has it (' + place(C, 'rs1') + ')');
  await sleep(1500);
  ok(C.part('rs1', PART[k]) === want && C.card('rs1')[k + '_status'] === want, 'the card says the same, and stays (' + col(C, 'rs1') + ')');
  const f = await cut(C);
  // A change reads "asking" for a moment between its box closing and its save, on any card: the buttons are off by then.
  ok(new RegExp(kind === 'approve' ? '^(none,)?wait,ok$' : '^(none,)?wait,wr(,wait)?,chg$').test(f), 'the page never went back to asking (' + f + ')');
  if (kind === 'change') ok(notes(C, 'rs1', k).filter(t => /Warmer, please/.test(t)).length === 1, 'the team has the words once (' + notes(C, 'rs1', k).join(' ; ') + ')');
  await C.go('review');
  ok(await stepOf(C, k) === (kind === 'approve' ? 'ok' : 'chg'), 'after a reload too (' + await steps(C) + ')'); clean(ok, C);
};

// The first answer to land moves the version on; the ones pressed before it are not newer work for that.
parts['three presses before the list of trials was read'] = async (ok, go) => {
  const C = await go({ view: '', trials: { rs1: { letters: 'AB' } } });
  let pressed = false; C.hook = listAfter(() => pressed);
  await C.page.goto(C.url('review'), { waitUntil: 'domcontentloaded' });
  await S(C).locator('[data-step="caption"]').waitFor({ timeout: 20000 });
  await approve(C, 'caption'); await change(C, 'graphic', 'Warmer, please.'); await approve(C, 'video');
  const want = 'Approved / Tweaks Needed / Approved';
  ok(!answers(C).length, 'all three pressed before the list was here'); pressed = true;
  ok(await C.until(() => place(C, 'rs1') === want, 20000), 'the version has all three (' + place(C, 'rs1') + ')');
  await sleep(1500);
  ok(place(C, 'rs1') === want && col(C, 'rs1') === want, 'the card says the same, and stays (' + col(C, 'rs1') + ')');
  const box = await C.box();
  ok(!box && notes(C, 'rs1', 'graphic').filter(t => /Warmer, please/.test(t)).length === 1, 'nothing asks them to look again, and the team has the words once (' + (box ? box.title : notes(C, 'rs1', 'graphic').join(' ; ')) + ')');
  await C.go('review');
  ok(!(await chips(C)).split(',').includes('rs1'), 'after a reload nothing on it waits for them (' + await chips(C) + ')'); clean(ok, C);
};

// The page opened on a line that was already down: it does not know yet that this is a trial card.
parts['three presses while the line is down from the start'] = async (ok, go) => {
  const C = await go({ view: '', trials: { rs1: { letters: 'AB' } } });
  let down = true; C.state.writeOffline = true;
  C.hook = () => (down ? { drop: true } : null);
  await C.go('review');
  // A save that fails says so in a box, as on any other card. (The page moves on 0.45 s after a press, and takes no press on
  // a part that came up less than 0.35 s ago: nobody has seen it yet.)
  for (const k of ['caption', 'graphic', 'video']) { await approve(C, k); await sleep(1000); if (await C.box()) await C.page.locator('#confirmYes').click(); }
  await sleep(800);
  ok(await steps(C) === 'video:ok graphic:ok caption:ok' && place(C, 'rs1') === 'Client Approval / Client Approval / Client Approval', 'all three read approved, and nothing has left yet');
  down = false; C.state.writeOffline = false;
  await C.page.evaluate(() => window.dispatchEvent(new Event('online')));
  const all3 = 'Approved / Approved / Approved';
  ok(await C.until(() => place(C, 'rs1') === all3, 30000), 'the line is back: the version has all three (' + place(C, 'rs1') + ')');
  await sleep(1500);
  const box = await C.box();
  ok(!box && col(C, 'rs1') === all3, 'the card says the same, and nothing asks them to look again (' + (box ? box.title : col(C, 'rs1')) + ')'); clean(ok, C);
};

// ---- refusals and newer work ----------------------------------------------------------------------------------------------
parts['refused for good'] = async (ok, go) => {
  const C = await go({ trials: { rs1: { letters: 'AB' } } });
  C.hook = b => (b.action === 'answer' ? { status: 400, error: 'stage_invalid' } : null);
  await approve(C, 'graphic'); await C.until(async () => await stepOf(C, 'graphic') === 'wait'); await sleep(500); await open(C, 'graphic');
  ok(await stepOf(C, 'graphic') === 'wait' && C.part('rs1', 'thumbnail') === 'Client Approval', 'the part asks again');
  ok(/Not saved/.test(await row(C)) && !/stage_invalid|connection/i.test(await all(C)) && !await C.box(), 'and says so there, in words that fit, with no box on top (' + await row(C) + ')');
  C.hook = null; await S(C).locator('[data-retry="graphic"]').click();
  ok(await C.until(() => C.part('rs1', 'thumbnail') === 'Approved'), 'pressing again works');
};
for (const kind of ['approve', 'change']) parts['the team changed it a moment before, ' + kind] = async (ok, go) => {
  const C = await go({ trials: { rs1: { letters: 'AB' } } });
  renew(C, 'rs1', 'caption', c => { c.caption = 'New words from the team.'; });
  if (kind === 'approve') await approve(C, 'caption'); else await change(C, 'caption', 'Shorter, please.');
  await sleep(2500);
  if (kind === 'approve') ok(C.part('rs1', 'caption') === 'Client Approval' && await stepOf(C, 'caption') === 'wait', 'words they have not seen are not approved for them (' + place(C, 'rs1') + ')');
  else ok(notes(C, 'rs1', 'caption').some(t => /Shorter, please/.test(t)), 'their words reached the team');
  const box = await C.box(), told = [C.told, box && box.title + ' ' + box.text, await C.toast(), await row(C)].filter(Boolean).join(' | ');
  ok(/changed|new|newer|updated/i.test(told), 'and the page says it changed (' + told + ')'); clean(ok, C);
};

// ---- the odd cards ----------------------------------------------------------------------------------------------------------
parts['only the caption waits'] = async (ok, go) => {
  const C = await go({ trials: { rs1: { letters: 'AB', atA: '', parts: { video: 'done', thumbnail: 'done', caption: 'client' } } } });
  ok(await steps(C) === 'video:ok graphic:ok caption:wait' && await C.stage(r => r.querySelector('[data-step].on').dataset.step) === 'caption', 'the page opens on the caption; the rest reads approved (' + await steps(C) + ')');
  await approve(C, 'caption');
  ok(await C.until(() => col(C, 'rs1').startsWith('Approved / Approved / Approved')), 'one press finishes the card (' + col(C, 'rs1') + ')');
};
for (const kind of ['approve', 'change']) parts['another version is behind, ' + kind] = async (ok, go) => {
  const C = await go({ trials: { rs1: { letters: 'ABC', atB: 'smm', atC: 'kasper' } } }); await pick(C);
  ok(C.card('rs1').video_status !== 'Client Approval' && C.part('rs1', 'video') === 'Client Approval', 'the card reads its slowest version (' + col(C, 'rs1') + ')');
  ok((await chips(C)).split(',').includes('rs1') && await stepOf(C, 'video') === 'wait', 'the client is still asked for theirs (' + await steps(C) + ')');
  if (kind === 'approve') await approve(C, 'video'); else await change(C, 'video', 'Calmer start, please.');
  ok(await C.until(() => C.part('rs1', 'video') === (kind === 'approve' ? 'Approved' : 'Tweaks Needed')), 'their answer lands on theirs (' + place(C, 'rs1') + ')');
  ok(C.part('rs1', 'video', 'B') === 'For SMM Approval' && C.part('rs1', 'video', 'C') === 'Kasper Approval', 'the others stay with the team');
  await sleep(900);
  if (kind === 'change') ok(notes(C, 'rs1', 'video').filter(t => t === 'Version A: Calmer start, please.').length === 1, 'the team has the words once');
  ok(await stepOf(C, 'video') === (kind === 'approve' ? 'ok' : 'chg'), 'and the page says so (' + await steps(C) + ')'); clean(ok, C);
};
parts['version B is on the card'] = async (ok, go) => {
  const C = await go({ trials: { rs1: { letters: 'AB', letter: 'B' } } });
  await approve(C, 'video'); await change(C, 'graphic', 'Bluer, please.');
  ok(await C.until(() => C.part('rs1', 'video', 'B') === 'Approved' && C.part('rs1', 'thumbnail', 'B') === 'Tweaks Needed'), 'both answers are for B (' + place(C, 'rs1', 'B') + ')');
  await sleep(700);
  ok(notes(C, 'rs1', 'graphic').includes('Version B, thumbnail: Bluer, please.') && !/Version/.test(await all(C)), 'filed under B for the team, not named to the client');
};
parts['a scheduled card sent back to the client'] = async (ok, go) => {
  const C = await go({ trials: { rs1: { letters: 'AB', scheduled: true, at: 'done', parts: { video: 'client' } } } }); await pick(C);
  ok(await steps(C) === 'video:wait graphic:ok caption:ok', 'the video asks again (' + await steps(C) + ')');
  await approve(C, 'video');
  ok(await C.until(() => C.part('rs1', 'video') === 'Approved'), 'and the OK lands'); clean(ok, C);
};
// The caption they rewrote is theirs, so sending it is their OK too. It goes with the old words and the new ones: the server
// takes it only when the old ones were theirs to approve and the card holds the new ones.
const mine = 'My own words, thank you.';
const rewrite = async C => { await open(C, 'caption'); await S(C).locator('#editBtn').click(); await S(C).locator('#capTa').fill(mine); await S(C).locator('#capSave').click(); };
for (const [name, h] of [['', null], [', the answer was lost', { lose: true }], [', it never left', { drop: true }]]) parts['their own words in the caption' + name] = async (ok, go) => {
  const C = await go({ trials: { rs1: { letters: 'AB' } } }), old = C.card('rs1').caption;
  let n = 0;
  C.hook = b => (b.action === 'answer' && h && ++n === 1 ? h : null);
  await rewrite(C);
  ok(await C.until(() => C.card('rs1').caption === mine) && await C.until(() => C.part('rs1', 'caption') === 'Approved', 20000), 'the words are saved, and the version has their OK (' + place(C, 'rs1') + ')');
  await C.until(async () => answers(C).length === (h ? 2 : 1) && await idle(C)(), 12000);
  ok(answers(C).every(b => b.part === 'caption' && b.kind === 'approve' && b.edited_from === old && b.edited_to === mine && b.request_id === answers(C)[0].request_id) && answers(C).length === (h ? 2 : 1), 'one press, with the old words and the new (' + answers(C).length + ')');
  ok(await stepOf(C, 'caption') === 'ok' && !await C.box() && C.card('rs1').caption_status === 'Approved', 'nobody asks them again (' + await steps(C) + ')');
  ok(notes(C, 'rs1', 'caption').filter(t => t.includes(old.slice(0, 40))).length === 1, 'the team is told once, with the old words');
  await C.go('review'); await pick(C);
  ok(await stepOf(C, 'caption') === 'ok', 'after a reload neither'); clean(ok, C);
};
parts['their own words in the caption, and the team was quicker'] = async (ok, go) => {
  const C = await go({ trials: { rs1: { letters: 'AB' } } });
  C.hook = b => (b.action === 'answer' ? { status: 409, error: 'value_changed' } : null);
  await rewrite(C);
  ok(await C.until(() => answers(C).length === 1), 'asked once'); await C.until(idle(C), 6000); await sleep(500);
  ok(C.card('rs1').caption === mine && !await C.box() && await stepOf(C, 'caption') === 'ok' && answers(C).length === 1, 'the words stay, and they are not bothered with it (' + await steps(C) + ')'); clean(ok, C);
};
// Closed right after the press: nothing on the page is left to wait for an answer. held(): the first answer comes only then.
const once = C => new Set(answers(C).map(b => b.request_id)).size;
const held = (C, is) => { let free; const wait = new Promise(r => { free = r; }); C.hook = b => (b.action === 'answer' && is(b) ? wait : null); return free; };
parts['closed right after three presses'] = async (ok, go) => {
  const C = await go({ trials: { rs1: { letters: 'AB', atB: 'done' } } });
  const free = held(C, b => b.part === 'video');   // the other two would wait for this one
  await approve(C, 'video'); await approve(C, 'graphic'); await approve(C, 'caption');
  ok(answers(C).length === 1, 'two of the three had not left yet');
  await C.shut(); free();
  ok(await C.until(() => place(C, 'rs1') === 'Approved / Approved / Approved', 6000), 'all three land without the page (' + place(C, 'rs1') + ')');
  ok(once(C) === 3, 'three presses, no fourth');
  C.hook = null; await C.go('review');
  ok(!(await chips(C)).split(',').includes('rs1') && place(C, 'rs1') === 'Approved / Approved / Approved', 'the next visit does not ask again (' + await chips(C) + ')'); clean(ok, C);
};
parts['closed right after a change'] = async (ok, go) => {
  const C = await go({ trials: { rs1: { letters: 'AB' } } });
  const free = held(C, b => b.kind === 'approve');
  await approve(C, 'video'); await open(C, 'graphic');
  await S(C).locator('[data-chg="graphic"]').click(); await S(C).locator('#ta').first().fill('Bluer, please.');
  await S(C).locator('#sendBtn').first().click(); await sleep(30); await C.shut(); free();
  ok(await C.until(() => C.part('rs1', 'video') === 'Approved' && C.part('rs1', 'thumbnail') === 'Tweaks Needed', 6000), 'the OK and the change both land without the page (' + place(C, 'rs1') + ')');
  C.hook = null; await C.go('review'); await pick(C);
  ok(await stepOf(C, 'graphic') === 'chg' && await stepOf(C, 'video') === 'ok', 'and the next visit says so (' + await steps(C) + ')');
  ok(await C.until(() => notes(C, 'rs1', 'graphic').filter(t => /Bluer, please/.test(t)).length === 1, 15000), 'the team has the words once'); clean(ok, C);
};
// Pressed before the list of trials was read, and the page closed before it came: the next visit places it.
parts['closed before the list of trials was read'] = async (ok, go) => {
  const C = await go({ trials: { rs1: { letters: 'AB' } }, view: '' });
  C.hook = b => (['list', 'read'].includes(b.action) ? { wait: 60000 } : null);
  await C.go('review'); await approve(C, 'graphic');
  ok(await C.until(() => C.card('rs1').graphic_status === 'Approved'), 'the card has it, the version does not yet (' + place(C, 'rs1') + ')'); await sleep(300);
  await C.shut(); C.hook = null; await C.go('review');
  ok(await C.until(() => C.part('rs1', 'thumbnail') === 'Approved', 12000) && answers(C).length === 1, 'the next visit gives it to the version (' + place(C, 'rs1') + ')'); clean(ok, C);
};
// Nothing to sign off on these: they are not on the list, and the next card is the one that is open.
for (const [name, x] of [['posted by hand, its version never answered', { posted: true }], ['a picked winner', { winner: 'B' }], ['Trial only', { only: true }], ['Trial only, its version still waits', { only: true, asks: true }]]) parts['not asked for: ' + name] = async (ok, go) => {
  const C = await go({ trials: { rs1: Object.assign({ letters: 'AB' }, x) } });
  await C.until(() => C.calls.filter(b => b.action === 'list').length > 1); await sleep(500);
  const list = (await chips(C)).split(',');
  ok(!list.includes('rs1') && list.length > 1 && !(await words(C, '.sd-t')).startsWith(NAME), 'not on the list (' + list.join(' ') + ')');
  ok(!/Trial reel/.test(await all(C)), 'the open card is another one (' + await words(C, '.sd-t') + ')'); clean(ok, C);
};
// Sidney, 30 Dec 2026: Trial only skips the client, unless somebody on the team sends them a part by hand. Then they are asked, about that alone.
for (const width of [1440, 390]) parts['Trial only, asked by hand, ' + width] = async (ok, go) => {
  const C = await go({ width, trials: { rs1: { letters: 'A', only: true, hand: { A: ['video', 'caption'] } } } });
  await C.until(() => C.calls.filter(b => b.action === 'list').length > 1); await sleep(500);
  ok((await chips(C)).split(',').includes('rs1'), 'it is on their list (' + await chips(C) + ')');
  if (width > 600) await pick(C);
  ok(await stepOf(C, 'video') === 'wait' && await stepOf(C, 'caption') === 'wait' && await stepOf(C, 'graphic') !== 'wait', 'asked about the two parts that were sent, not the thumbnail (' + await steps(C) + ')');
  if (process.env.TRIAL_SHOTS) await C.page.screenshot({ path: process.env.TRIAL_SHOTS + '/client-asked-' + width + '.png' });
  await approve(C, 'video'); await approve(C, 'caption');
  ok(await C.until(() => C.part('rs1', 'video') === 'Approved' && C.part('rs1', 'caption') === 'Approved'), 'both answers land on the version (' + place(C, 'rs1') + ')'); await sleep(700);
  ok(answers(C).length === 2 && !!C.version('rs1').parts.video.client_ok_at, 'once each'); clean(ok, C);
};
parts['Trial only, two versions asked by hand'] = async (ok, go) => {
  const C = await go({ trials: { rs1: { letters: 'ABC', only: true, hand: { A: ['video'], B: ['video'] } } } });
  await C.until(() => C.calls.filter(b => b.action === 'list').length > 1); await sleep(500); await pick(C);
  if (process.env.TRIAL_SHOTS) await C.page.screenshot({ path: process.env.TRIAL_SHOTS + '/client-asked-two.png' });
  const seen = await words(C, 'button');
  ok(/Version A/.test(seen) && /Version B/.test(seen) && !/Version C/.test(seen), 'they see the two versions they were sent, not the third'); clean(ok, C);
};
// Found on the live site, 30 Dec 2026: with several versions sent to them, one press on the video also approved a caption they had not opened.
for (const width of [1440, 390]) parts['several versions, the video is approved alone, ' + width] = async (ok, go) => {
  const all3 = ['video', 'caption'], C = await go({ width, trials: { rs1: { letters: 'ABC', only: true, hand: { A: all3, B: all3, C: ['video'] } } } });
  await C.until(() => C.calls.filter(b => b.action === 'list').length > 1); await sleep(500); if (width > 600) await pick(C);
  const btn = () => words(C, '[data-ok], [data-okp]');
  ok(await btn() === "Approve Version A's video", 'the button says what it approves (' + await btn() + ')');
  await S(C).locator('[data-ok="video"]').click();
  ok(await C.until(() => C.part('rs1', 'video') === 'Approved'), 'the video is approved (' + place(C, 'rs1') + ')'); await sleep(1500);
  ok(C.part('rs1', 'caption') === 'Client Approval' && C.part('rs1', 'video', 'B') === 'Client Approval', 'its caption and the next version still ask');
  ok(answers(C).length === 1 && answers(C)[0].part === 'video', 'one answer, for the video');
  ok(await onStep(C, 'caption') && /Approve (Version )?A('s caption)?$/.test(await btn()), 'the caption of the same version comes next (' + await btn() + ')');
  await S(C).locator('[data-okp="caption"]').click();
  ok(await C.until(() => C.part('rs1', 'caption') === 'Approved'), 'then the caption, by its own press'); await sleep(1500);
  ok(await onStep(C, 'video') && await btn() === "Approve Version B's video", 'then version B, on its video (' + await btn() + ')');
  await S(C).locator('[data-ok="video"]').click(); await sleep(1500);
  await S(C).locator('[data-okp="caption"]').click(); await sleep(1500);
  ok(await btn() === 'Approve Version C', 'a version with only its video to answer keeps the short words (' + await btn() + ')');
  await S(C).locator('[data-ok="video"]').click();
  ok(await C.until(() => C.part('rs1', 'video', 'C') === 'Approved') && answers(C).length === 5, 'and all of it is answered, once each (' + answers(C).map(b => b.letter + ' ' + b.part).join(', ') + ')');
  await sleep(900); await C.go('review');
  ok(!(await chips(C)).split(',').includes('rs1'), 'nothing of it is left on their list (' + await chips(C) + ')'); clean(ok, C);
};
parts['several versions, no thumbnail on this post'] = async (ok, go) => {
  const C = await go({ view: '', trials: { rs1: { letters: 'AB', only: true, hand: { A: ['video'], B: ['video'] } } }, prep: (state, card) => { card('rs1').graphic_status = 'N/A'; } }), M = C.models.rs1;
  M.versions = C.rules.V.skipUnusedThumbnail(M.versions, C.card('rs1'), 'A');   // as every read of the function does
  await C.go('review');
  await C.until(() => C.calls.filter(b => b.action === 'list').length > 1); await sleep(500); await pick(C);
  const v = C.shape('rs1').versions[0];
  await S(C).locator('[data-chg="video"]').click(); await sleep(300);
  const picks = await words(C, '.trv-pt');
  ok(JSON.stringify(v.unused) === '["thumbnail"]' && picks === 'Video | Caption', 'a change is never offered on a thumbnail the post does not have (' + picks + ')'); clean(ok, C);
};
// The new phone interface shows a post's own video, so an answer about several versions was saved on the card alone and lost
// (found 30 Dec 2026). It asks about one version at a time instead.
parts['several versions, on the new phone interface'] = async (ok, go) => {
  const two = ['video', 'caption'], C = await go({ view: '', width: 390, height: 664, context: { isMobile: true, hasTouch: true }, trials: { rs1: { letters: 'ABC', only: true, hand: { A: two, B: two, C: ['video'] } } } });
  await C.page.addInitScript(() => { try { localStorage.setItem('sv-phone-ui', 'new'); } catch (e) {} });
  const films = []; C.page.on('request', r => { if (/\/frameio-view$/.test(r.url()) && r.method() === 'POST') try { films.push(JSON.parse(r.postData())); } catch (e) {} });
  await C.page.goto(C.url('review'), { waitUntil: 'domcontentloaded' });
  const CARD = '#svp .svp-rvc:not([inert]) ', at = () => C.page.evaluate(q => { const c = document.querySelector(q); return c ? c.dataset.id + ' ' + c.dataset.part + ' ' + ((c.innerText.match(/Version ([A-Z]) ·/) || [])[1] || 'none') : ''; }, CARD);
  const tap = sel => C.page.locator(CARD + sel).tap(), is = w => C.until(async () => await at() === w, 8000);
  await C.page.locator(CARD + '[data-r=yes]').waitFor({ timeout: 20000 });
  for (let i = 0; i < 9 && !(await at()).startsWith('rs1'); i++) { await tap('[data-r=on]'); await sleep(900); }
  ok(await is('rs1 video A'), 'the first version comes first, by its name (' + await at() + ')'); await sleep(1200);
  await tap('[data-r=yes]'); ok(await is('rs1 caption A'), 'then its caption (' + await at() + ')'); await sleep(1200);
  await tap('[data-r=yes]'); ok(await is('rs1 video B'), 'then version B, on its video (' + await at() + ')'); await sleep(1200);
  ok(!/changed this/.test(await C.page.locator(CARD).innerText()), 'which is not called a change of the first one');
  await tap('[data-r=play]');
  ok(await C.until(() => films.some(b => b.card_id === 'rs1' && b.link === C.version('rs1', 'B').frame_url), 6000), 'and plays its own video: the server is asked for that link, not only for the card (' + JSON.stringify(films.slice(-1)) + ')'); await sleep(600);
  await tap('[data-r=no]'); await sleep(500);
  await C.page.locator('.svp-askc textarea').fill('Slower, please.'); await C.page.locator('.svp-askc .svp-main1').tap();
  ok(await is('rs1 caption B') && /Version B own words/.test(await C.page.locator(CARD + '.svp-rvt').innerText()), 'a change goes on version B, and its own caption comes (' + await at() + ')');
  ok(!await C.page.locator('.svp-c-pen').count(), 'which they do not rewrite here: that would change the first one'); await sleep(1200);
  await tap('[data-r=yes]'); ok(await is('rs1 video C'), 'then version C (' + await at() + ')'); await sleep(1200);
  await tap('[data-r=yes]');
  ok(await C.until(() => C.part('rs1', 'video', 'C') === 'Approved'), 'and every answer reached its own version');
  const got = answers(C).map(b => b.letter + ' ' + b.part + ' ' + b.kind).join(', ');
  ok(got === 'A video approve, A caption approve, B video change, B caption approve, C video approve', 'once each (' + got + ')');
  ok(C.part('rs1', 'video', 'B') === 'Tweaks Needed' && notes(C, 'rs1', 'video').join() === 'Version B: Slower, please.', 'the team reads which version the words are about (' + notes(C, 'rs1', 'video').join(' ; ') + ')'); clean(ok, C);
};
parts['a trial that is over'] = async (ok, go) => {
  const C = await go({ trials: { rs1: { letters: 'AB', closed: true } } });
  await approve(C, 'graphic');
  ok(await C.until(() => C.card('rs1').graphic_status === 'Approved'), 'an ended one is a card like any other again: the card has the OK (' + col(C, 'rs1') + ')');
  await sleep(500); ok(!answers(C).length && !/Version/.test(await all(C)), 'and the versions are left alone');
};
parts['a comment is only a comment'] = async (ok, go) => {
  const C = await go({ trials: { rs1: { letters: 'AB' } } });
  await S(C).locator('#ta').first().fill('Love this one!');
  await S(C).locator('#cmtBtn').click();
  ok(await C.until(() => KEYS.some(k => notes(C, 'rs1', k).some(t => /Love this one!/.test(t)))), 'the team has it'); await sleep(600);
  ok(!answers(C).length && place(C, 'rs1') === 'Client Approval / Client Approval / Client Approval', 'and nothing is answered for them'); clean(ok, C);
};

// ---- from the Notes box -------------------------------------------------------------------------------------------------------
// The one place to speak on a card marked Trial only (it is not on the Review page). "Request a change" there is the
// version's answer too, under the note's own id.
const box = C => C.page.locator('.cal-comments-modal');
// The box is the Sheet's: a press on Month, Week or Trials opens the review page for that one post instead (its parts are below).
const openBox = C => C.page.evaluate(() => { if (calState.view !== 'organizer') editInOrganizerFromPreview('rs1'); openCalComments('rs1'); });
const say = async (C, k, text, kind) => {
  if (!await box(C).isVisible()) await openBox(C);
  await box(C).locator('[data-cm-toggle="comp"] [data-comp="' + k + '"]').click();
  await box(C).locator('[data-cm-toggle="tweak"] [data-tweak="' + (kind === 'comment' ? 0 : 1) + '"]').click();
  await box(C).locator('#calCommentComposer').fill(text);
  await box(C).locator('.cal-cm-send').first().click();
};
const heard = C => C.page.evaluate(() => { const e = document.querySelector('.cal-comments-modal'); return e ? e.innerText.replace(/\s+/g, ' ') : ''; });
const filedAs = k => 'Version A' + (k === 'video' ? '' : ', ' + PART[k]) + ': ';
for (const [name, x] of [['Trial only, with Kasper', { only: true, at: 'kasper' }], ['theirs to answer', {}]]) for (const k of KEYS) parts['from the Notes box, ' + name + ', ' + k] = async (ok, go) => {
  const C = await go({ view: x.only ? 'trials' : 'month', trials: { rs1: Object.assign({ letters: 'ABC' }, x) } });
  const before = place(C, 'rs1');
  await say(C, k, 'Slower, please.');
  ok(await C.until(() => C.part('rs1', PART[k]) === 'Tweaks Needed' && C.card('rs1')[k + '_status'] === 'Tweaks Needed'), 'the change is on the version and on the card (' + before + ' -> ' + place(C, 'rs1') + ')');
  await C.until(async () => await idle(C)() && /Slower, please/.test(await heard(C))); await sleep(900);
  const a = answers(C), kept = JSON.parse(C.card('rs1')[k + '_tweaks'] || '[]').filter(n => /Slower, please/.test(n.body));
  ok(a.length === 1 && a[0].kind === 'change' && a[0].part === PART[k] && a[0].letter === 'A' && a[0].note === 'Slower, please.', 'one answer, for that part alone');
  ok(kept.length === 1 && kept[0].body === filedAs(k) + 'Slower, please.' && kept[0].is_tweak && kept[0].id === a[0].request_id, 'the team has the words once, under the version, with the same id (' + kept.map(n => n.body).join(' ; ') + ')');
  if (k !== 'caption') ok(pings(C, /Slower/).length === 1, 'and is pinged once');
  ok(/Slower, please/.test(await heard(C)) && !/Version|not sent/i.test(await heard(C)), 'the client reads their own words, without the version\'s name');
  ok(KEYS.filter(q => q !== k).every(q => C.part('rs1', PART[q]) === before.split(' / ')[KEYS.indexOf(q)]), 'the other parts stay where they were');
  await C.go(x.only ? 'trials' : 'review');
  if (x.only) { await openBox(C); await C.until(async () => /Slower, please/.test(await heard(C))); ok(!/Version/.test(await heard(C)), 'after a reload too'); }
  else ok(await stepOf(C, k) === 'chg' && !/Version/.test(await all(C)), 'the Review page says change asked');
  clean(ok, C);
};
for (const [name, h] of [['the answer was lost', { lose: true }], ['it never left', { drop: true }]]) parts['from the Notes box, ' + name] = async (ok, go) => {
  const C = await go({ view: 'trials', trials: { rs1: { letters: 'AB', only: true, at: 'kasper' } } });
  let n = 0;
  C.hook = b => (b.action === 'answer' && n++ < 1 ? h : null);
  await say(C, 'video', 'Slower, please.');
  ok(await C.until(() => n === 2 && C.part('rs1', 'video') === 'Tweaks Needed', 15000), 'it goes again by itself (' + n + ' tries)');
  await C.until(() => notes(C, 'rs1', 'video').length > 0); await sleep(900);
  ok(new Set(answers(C).map(b => b.request_id)).size === 1 && notes(C, 'rs1', 'video').join(' ; ') === 'Version A: Slower, please.' && !/not sent/i.test(await heard(C)), 'one change, once with the team'); clean(ok, C);
};
// The box keeps a note until it has landed, and offers it again on the next visit.
for (const closed of [false, true]) parts['from the Notes box, ' + (closed ? 'closed right after sending' : 'the line stays down')] = async (ok, go) => {
  const C = await go({ view: 'trials', trials: { rs1: { letters: 'AB', only: true, at: 'kasper' } } });
  if (!closed) C.hook = b => (b.action === 'answer' ? { drop: true } : null);
  await say(C, 'graphic', 'Bluer, please.');
  if (closed) await C.shut();
  else ok(await C.until(async () => /not sent/i.test(await heard(C)), 30000) && /Bluer, please/.test(await heard(C)), 'the box says it was not sent, and keeps the words');
  C.hook = null;
  await C.go('trials'); await openBox(C); await sleep(900);
  ok(/Bluer, please/.test(await heard(C)) && !/Version/.test(await heard(C)), 'the next visit still has the words');
  const again = box(C).locator('button', { hasText: /retry/i }).first();
  if (await again.count()) await again.click();
  ok(await C.until(() => C.part('rs1', 'thumbnail') === 'Tweaks Needed', 15000), 'and sends them (' + place(C, 'rs1') + ')'); await sleep(1200);
  ok(notes(C, 'rs1', 'graphic').join(' ; ') === 'Version A, thumbnail: Bluer, please.' && new Set(answers(C).map(b => b.request_id)).size === 1, 'one change, once with the team (' + notes(C, 'rs1', 'graphic').join(' ; ') + ')'); clean(ok, C);
};
parts['from the Notes box, sent late, after a new cut'] = async (ok, go) => {
  const C = await go({ view: 'month', trials: { rs1: { letters: 'AB' } } });
  C.hook = b => (b.action === 'answer' ? { drop: true } : null);
  await say(C, 'graphic', 'Bluer, please.'); await C.until(() => answers(C).length > 0);
  renew(C, 'rs1', 'graphic'); C.hook = null;
  ok(await C.until(() => notes(C, 'rs1', 'graphic').some(t => /Bluer, please/.test(t)), 30000), 'the team has the words'); await sleep(900);
  ok(C.part('rs1', 'thumbnail') === 'Client Approval' && C.card('rs1').graphic_status === 'Client Approval', 'and the new cut still asks (' + place(C, 'rs1') + ')'); clean(ok, C);
};
parts['from the Notes box, before the list of trials was read'] = async (ok, go) => {
  const C = await go({ view: '', trials: { rs1: { letters: 'AB' } } });
  C.hook = b => (b.action === 'list' ? { wait: 3000 } : null);
  await C.go('month'); await say(C, 'graphic', 'Bluer, please.');
  ok(!C.calls.some(b => b.action === 'answer'), 'sent before the list was here');
  ok(await C.until(() => C.part('rs1', 'thumbnail') === 'Tweaks Needed', 12000), 'the version has it (' + place(C, 'rs1') + ')'); await sleep(900);
  ok(notes(C, 'rs1', 'graphic').length === 1 && answers(C).length === 1 && C.card('rs1').graphic_status === 'Tweaks Needed', 'once, and the card says so'); clean(ok, C);
};
// Words the versions have no use for: they stay a note, and the team reads it.
for (const [name, x, k, kind] of [['already out on trial', { only: true, at: 'done', onTrial: true }, 'video'], ['scheduled', { at: 'done', scheduled: true }, 'video'], ['a trial that is over', { closed: true, at: 'done' }, 'video'],
  ['only a comment', { only: true, at: 'kasper' }, 'video', 'comment'], ['a plain card', null, 'graphic'], ['the YouTube title', {}, 'title']]) parts['from the Notes box, ' + name] = async (ok, go) => {
  const title = (s, card) => { const c = card('rs1'); c.platforms = 'youtube'; c.title_status = 'Client Approval'; c.title_tweaks = '[]'; c.youtube_title = 'A fixture title'; };
  const C = await go(Object.assign({ view: x && x.only ? 'trials' : 'month', trials: x ? { rs1: Object.assign({ letters: 'AB' }, x) } : {} }, k === 'title' ? { prep: title } : {}));
  const before = x ? place(C, 'rs1') : '';
  await say(C, k, 'A word from the client.', kind);
  ok(await C.until(() => notes(C, 'rs1', k).some(t => /A word from the client\.$/.test(t))), 'the team has the words'); await sleep(900);
  ok(!answers(C).length && (!x || place(C, 'rs1') === before), 'no version moved (' + before + ')');
  // An ended trial, a plain card and the title are asked for on the card itself, as on any card.
  if (['a trial that is over', 'a plain card', 'the YouTube title'].includes(name)) ok(C.card('rs1')[k + '_status'] === 'Tweaks Needed' && !/Version/.test(notes(C, 'rs1', k).join()), 'the card itself has the change (' + notes(C, 'rs1', k).join(' ; ') + ')');
  ok(!/Version|not sent/i.test(await heard(C)), 'and the client reads them'); clean(ok, C);
};

// ---- one post, opened from Month, Week or Trials: the same page, for that post alone -------------------------------------------
const one = async (C, x) => { await C.page.evaluate(() => { openCalPreview('rs1'); }); await C.until(() => words(C, '#oneBar')); await sleep(400); return x; };
for (const view of ['month', 'week', 'trials']) for (const width of view === 'month' ? [1440, 390] : [1440]) parts['the window from ' + view + ', ' + width] = async (ok, go) => {
  const C = await go({ view, width, trials: { rs1: { letters: 'ABC' } } });
  await one(C);
  ok(await steps(C) === 'video:wait graphic:wait caption:wait' && /Trial reel/.test(await words(C, '#sdate')) && !/Version/.test(await all(C)), 'the three steps, "Trial reel", no version names (' + await steps(C) + ')');
  await approve(C, 'video'); await C.until(() => onStep(C, 'graphic')); await approve(C, 'caption'); await sleep(400); await change(C, 'graphic', 'Bluer, please.');
  ok(await C.until(() => place(C, 'rs1') === 'Approved / Tweaks Needed / Approved'), 'each answer is on the version (' + place(C, 'rs1') + ')');
  await C.until(idle(C)); await sleep(900);
  ok(answers(C).length === 3 && col(C, 'rs1') === 'Approved / Tweaks Needed / Approved' && notes(C, 'rs1', 'graphic').join(' ; ') === 'Version A, thumbnail: Bluer, please.', 'once each, the card agrees, and the team has the words (' + notes(C, 'rs1', 'graphic').join(' ; ') + ')');
  await C.page.keyboard.press('Escape'); await sleep(400); await one(C);
  ok(await steps(C) === 'video:ok graphic:chg caption:ok' && !/Version/.test(await all(C)), 'opened again it still says so (' + await steps(C) + ')'); clean(ok, C);
};
for (const [name, x, said, not] of [['with Kasper', { at: 'kasper' }, /In production.*It shows here when it is ready/, /You can review it here/], ['ready', { at: 'done' }, /^Approved$/, /Change my mind/], ['out on trial', { at: 'done', onTrial: true }, /^On trial$/, /Change my mind/]]) parts['the window on a Trial only card, ' + name] = async (ok, go) => {
  const C = await go({ view: 'trials', trials: { rs1: Object.assign({ letters: 'AB', only: true }, x) } });
  const before = place(C, 'rs1');
  await one(C);
  const line = await words(C, x.at === 'kasper' ? '#oneLock' : '#drow');
  ok(said.test(line) && !not.test(await words(C, '#oneLock, #drow')) && /Trial only/.test(await words(C, '#sdate')), 'it asks them for nothing (' + line + ')');
  await S(C).locator('#ta').first().fill('A word from the client.'); await S(C).locator('#cmtBtn').click();
  ok(await C.until(() => KEYS.some(k => notes(C, 'rs1', k).some(t => /A word from the client\.$/.test(t)))), 'their comment reaches the team'); await sleep(900);
  ok(!answers(C).length && place(C, 'rs1') === before && /A word from the client/.test(await all(C)) && !/Version/.test(await all(C)), 'moves nothing, and stays in the conversation'); clean(ok, C);
};

// ---- a card with no trial ---------------------------------------------------------------------------------------------------
for (const fails of [false, true]) parts['a plain card' + (fails ? ', the list of trials cannot be read' : ' beside a trial')] = async (ok, go) => {
  const C = await go({ view: '', trials: fails ? {} : { rs3: { letters: 'AB' } } });
  if (fails) C.hook = b => (b.action === 'list' ? { status: 503, error: 'fixture_down' } : null);
  await C.go('review');
  await approve(C, 'video'); await approve(C, 'caption'); await change(C, 'graphic', 'Bluer, please.');
  ok(await C.until(() => C.card('rs1').video_status === 'Approved' && C.card('rs1').caption_status === 'Approved' && C.card('rs1').graphic_status === 'Tweaks Needed', 15000), 'every answer is saved on the card (' + col(C, 'rs1') + ')');
  await sleep(900);
  ok(!answers(C).length && notes(C, 'rs1', 'graphic').includes('Bluer, please.') && await steps(C) === 'video:ok graphic:chg caption:ok', 'nothing goes to the versions, and no version name is added (' + notes(C, 'rs1', 'graphic').join(' ; ') + ')'); clean(ok, C);
};

// CLIENT_TRIALS_QUICK=1 takes one part of each kind, for an ordinary pull request; the night run and a careful change take all.
const QUICK = /^(several versions, .*|Trial only, asked by hand, 1440|Trial only, two versions asked by hand|looks, 390|approve the graphic, 1440|ask for a change on the caption, 390|a lost line, the answer was lost, approve|their own words in the caption|closed right after .*|from the Notes box, Trial only, with Kasper, video|not asked for: Trial only|a plain card beside a trial|the window from month, 390|the window on a Trial only card, ready)$/;

(async () => {
  const srv = await serveStatic(), origin = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();
  const only = process.env.ANSWERS_ONLY ? new RegExp(process.env.ANSWERS_ONLY) : process.env.CLIENT_TRIALS_QUICK ? QUICK : null;
  const queue = Object.keys(parts).filter(k => !only || only.test(k));
  const run = async name => {
    const lines = [], opened = [];
    const ok = (v, m) => { if (v) { passed++; lines.push('  ok  ' + m); } else { failures.push(name + ': ' + m); lines.push('FAIL  ' + m); } };
    try { await parts[name](ok, async o => { const C = await clientTrials(browser, origin, o); opened.push(C); return C; }); }
    catch (e) { failures.push(name + ' threw'); lines.push('FAIL  threw ' + String(e && e.stack || e).slice(0, 700)); }
    for (const C of opened) await C.close().catch(() => {});
    console.log('--- ' + name + ' ---\n' + lines.join('\n'));
  };
  // Independent parts, each in a browser context of its own, a few at a time.
  await Promise.all([0, 1, 2, 3].map(async () => { while (queue.length) await run(queue.shift()); }));
  await browser.close(); srv.close();
  console.log('\nclient-trial-answers-browser: ' + passed + ' passed, ' + failures.length + ' failed' + (failures.length ? '\n  ' + failures.join('\n  ') : ''));
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
