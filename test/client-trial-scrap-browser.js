'use strict';
/*
 * A CLIENT SCRAPS A TRIAL CARD (Sidney, 21 Dec 2026, "yeah, go ahead"), IN A REAL BROWSER, fully offline (test/helpers/
 * client-trials-lib.js; fictional data). Scrap means the whole clip with all its versions, so the page asks the server's
 * card_scrap first (it closes the trial and marks the card N/A in one go), then sends the note that pings the team, then
 * today's one row save (src/index/197-client-scrap.js.part). Proves, on the Review board, Sheet, Month, Week and Trials
 * tab, at 1440 and 390:
 *   - Scrap clip is there on a trial that is still being made, and the box says how many versions go; not on one that is
 *     scheduled, on trial, or has its winner;
 *   - the clip is off the screen at the press, and "Clip scrapped." is only said once the server has it;
 *   - card_scrap, one note, one save, in that order, once each, with the press's own id, also after a double click;
 *   - a refusal (scheduled meanwhile, the team is changing it) puts the clip back, by name, and writes nothing;
 *   - a lost line before or after the server did it, a reload in the middle and a closed tab lose nothing and never do
 *     it twice; a note or save refused after the trial was closed does not bring the clip back;
 *   - a trial list that was not read yet, or that answers late, changes nothing; a card with no trial never asks;
 *   - a Trial only card never says it needs the client's OK and is not on the Review list, also when a version still waits.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { clientTrials, sleep } = require('./helpers/client-trials-lib.js');

const failures = []; let passed = 0;
const NAME = 'Why the first second matters';
const parts = {};

// The board's own button, and the two ways in on Month, Week and Trials: the bin on hover, the post's own window on a phone.
const press = {
  review: C => C.stage(r => r.querySelector('#cScrapBtn').click()),
  organizer: C => C.page.locator('.cal-card[data-pid="rs1"] .cal-card-scrap').click(),
  mini: async (C, id) => { const m = C.page.locator('[data-preview-post="' + (id || 'rs1') + '"]').first(); await m.scrollIntoViewIfNeeded(); await m.hover(); await m.locator('.cal-mini-scrap').click(); },
  // The card opens the review page for that one post, with the same button.
  box: async (C, id) => { await C.page.locator('[data-preview-post="' + (id || 'rs1') + '"]').locator('.cal-month-pill-meta, .cal-week-card-body').first().click(); await C.until(() => C.stage(r => { const b = r.querySelector('#cScrapBtn'); return !!b && !b.hidden && !!b.getClientRects().length; })); await press.review(C); },
};
const yes = C => C.page.locator('#confirmYes').click();
const shown = (C, id) => C.page.evaluate(x => !!document.querySelector('#calBody [data-preview-post="' + x + '"], #calBody .cal-card[data-pid="' + x + '"]'), id);
const chips = C => C.stage(r => [...r.querySelectorAll('.chipp[data-id]')].map(b => b.dataset.id).join(','));
const order = C => C.calls.filter(b => b.action === 'card_scrap').map(b => ['trial', b._at]).concat(C.noteAt.map(t => ['note', t]), (C.state.upsertAt || []).map(t => ['save', t])).sort((a, b) => a[1] - b[1]).map(x => x[0]).join(',');
// When each note reached the server (a reconcile is only a question).
const watch = C => { C.noteAt = []; C.page.on('request', q => { if (/\/production-write$/.test(q.url()) && q.method() === 'POST' && /scrapped this clip/.test(q.postData() || '') && !/"reconcile_only"\s*:\s*true/.test(q.postData() || '')) C.noteAt.push(Date.now()); }); return C; };

// ---- each screen, start to end ----------------------------------------------------------------------------------------
for (const [view, width, how] of [['review', 1440, 'review'], ['review', 390, 'review'], ['organizer', 1440, 'organizer'], ['organizer', 390, 'organizer'], ['month', 1440, 'mini'], ['month', 390, 'box'], ['week', 1440, 'mini'], ['week', 390, 'box'], ['trials', 1440, 'mini'], ['trials', 390, 'box']]) {
  parts[view + ' ' + width] = async (ok, go) => {
    const C = watch(await go({ view, width, trials: { rs1: { letters: 'ABC' } } }));
    if (/month|week/.test(view)) await C.page.evaluate(([d]) => { calState.monthCursor = d.slice(0, 8) + '01'; calState.weekCursor = d; _calRenderBody(); }, [C.card('rs1').scheduled_date]);
    C.hook = async b => (b.action === 'card_scrap' ? { wait: 1200 } : null);
    await press[how](C); await sleep(250);
    const q = await C.box();
    ok(q && q.title === 'Scrap this clip?' && /^All 3 versions of this trial reel will be marked N\/A/.test(q.text), 'the box asks, and says all 3 versions go (' + JSON.stringify(q) + ')');
    ok(!C.scraps().length && !C.state.upserts.length, 'nothing is sent before the yes');
    await C.shot('ask-' + view + '-' + width);
    await yes(C); await sleep(350);
    const gone = view === 'review' ? !(await chips(C)).split(',').includes('rs1') : !(await shown(C, 'rs1'));
    ok(gone && C.scraps().length === 1 && !C.na('rs1'), 'the clip is off the screen at once, while the server is still working');
    if (view === 'review') ok(!(await C.stage(r => (r.querySelector('.sd-t h2') || {}).textContent)).includes(NAME), 'and the board shows the next post');
    ok(!/scrapped/.test(await C.toast()), 'and it is not called scrapped yet');
    ok(await C.until(async () => /Clip scrapped\./.test(await C.toast())), '"Clip scrapped." once the server has it');
    ok(order(C) === 'trial,note,save', 'the trial is closed first, then the note, then the save, once each (' + order(C) + ')');
    const s = C.scraps()[0] || {};
    ok(s.post_id === 'rs1' && /^[A-Za-z0-9_-]{8,64}$/.test(s.request_id || '') && !C.models.rs1.enabled, 'the server closed the trial, with an id for this press (' + s.request_id + ')');
    ok(C.na('rs1') && C.notes('rs1').length === 1 && C.gateNotes().length === 1, 'the card is N/A with one note, which pings the team once');
    await sleep(700);
    ok(await C.off('rs1') && (view === 'review' || !(await shown(C, 'rs1'))) && await C.page.evaluate(() => localStorage.getItem('sv-client-scraps-v1')) === '{}', 'it stays off, and nothing is left to send');
    ok(!C.errors.length && !await C.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), 'no page errors, no sideways scroll ' + C.errors.join(' | '));
  };
}
parts['where it is not offered'] = async (ok, go) => {
  const C = await go({ view: 'trials', width: 1440, trials: { rs1: { letters: 'AB' }, rs3: { letters: 'AB', only: true, at: 'kasper' }, rs4: { letters: 'AB', only: true, at: 'done', closed: true }, rs5: { letters: 'AB', scheduled: true, at: 'done' },
    rs6: { letters: 'AB', onTrial: true, at: 'done' }, rs7: { letters: 'AB', winner: 'B', at: 'done' }, rf1: { letters: 'AB', at: 'done', closed: true }, rf2: { letters: 'AB', rules: 'v1', at: 'done' } } });
  const offered = await C.page.evaluate(() => Object.fromEntries(calState.posts.map(p => [p.id, _calClientScrapOffered(p)])));
  ok(['rs1', 'rs3', 'rf1', 'rf2', 'rf3'].every(x => offered[x]), 'offered: a trial being made, a Trial only one, an ended one that goes to the feed, an older one, a plain card (' + JSON.stringify(offered) + ')');
  ok(['rs4', 'rs5', 'rs6', 'rs7'].every(x => offered[x] === false), 'not offered: an ended Trial only test, scheduled, on trial, a picked winner');
};
parts['one version'] = async (ok, go) => {
  const C = await go({ view: 'organizer', trials: { rs1: { letters: 'A' } } });
  await press.organizer(C); await sleep(200);
  ok(/^The video, thumbnail and caption will be marked N\/A/.test((await C.box() || {}).text), 'a trial with one version is asked like any clip');
  await C.page.locator('#confirmOverlay .brief-action-btn:not(.primary)').click(); await sleep(300);
  ok(await shown(C, 'rs1') && !C.scraps().length, 'Cancel leaves it');
};
parts['an older trial card (v1)'] = async (ok, go) => {
  const C = watch(await go({ view: 'organizer', trials: { rs1: { letters: 'AB', rules: 'v1' } } }));
  await press.organizer(C); await yes(C);
  ok(await C.until(() => C.na('rs1') && C.state.upserts.length === 1) && order(C) === 'trial,note,save' && !C.models.rs1.enabled, 'is closed and scrapped the same way (' + order(C) + ')');
};
parts['a double click on yes'] = async (ok, go) => {
  const C = watch(await go({ view: 'organizer', trials: { rs1: { letters: 'ABC' } } }));
  await press.organizer(C); await sleep(200);
  await C.page.evaluate(() => { const b = document.getElementById('confirmYes'); b.click(); b.click(); });
  await C.until(async () => /Clip scrapped/.test(await C.toast())); await sleep(500);
  ok(order(C) === 'trial,note,save' && !await C.box(), 'does it once, with no second box (' + order(C) + ')');
};
parts['a plain card while trials are on'] = async (ok, go) => {
  const C = watch(await go({ view: 'organizer', trials: { rs3: { letters: 'AB' } } }));
  await press.organizer(C); await yes(C);
  ok(await C.until(() => C.na('rs1') && C.state.upserts.length === 1) && order(C) === 'note,save', 'never asks the trial function (' + order(C) + ')');
};

// ---- the server says no ------------------------------------------------------------------------------------------------
for (const [code, words, status] of [['card_scheduled', /scheduled, posted or changed in the meantime\. Please message your team/], ['swap_in_progress', /Your team is changing this post right now/],
  ['credentials_required', /Your link is an old one\. Ask your team for a fresh link/, 401]]) {
  parts['refused: ' + code] = async (ok, go) => {
    const C = watch(await go({ view: 'organizer', trials: { rs1: { letters: 'ABC' } } }));
    C.hook = b => (b.action === 'card_scrap' ? { status: status || 409, error: code } : null);
    await press.organizer(C); await yes(C);
    ok(await C.until(async () => /was not scrapped/.test((await C.box() || {}).title || '')), 'the client is told it was not scrapped');
    const q = await C.box();
    ok(q && q.text.startsWith('“' + NAME + '” is still on your calendar. ') && words.test(q.text), 'by name, and why (' + (q && q.text) + ')');
    ok(await shown(C, 'rs1') && !C.gateNotes().length && !C.state.upserts.length && !C.na('rs1'), 'the clip is back, and nothing was written');
    await yes(C); await sleep(200); C.hook = null;
    await press.organizer(C); await yes(C);
    ok(await C.until(() => C.na('rs1') && C.state.upserts.length === 1) && C.notes('rs1').length === 1, 'pressing again later works');
  };
}
parts['refused: scheduled since this page was opened'] = async (ok, go) => {
  const C = watch(await go({ view: 'organizer', trials: { rs1: { letters: 'ABC' } } }));
  const c = C.card('rs1'); c.status = c.video_status = c.graphic_status = c.caption_status = 'Scheduled';   // no refresh on the page yet
  await press.organizer(C); await yes(C);
  ok(await C.until(async () => /was not scrapped/.test((await C.box() || {}).title || '')) && !C.scraps().length && !C.gateNotes().length && !C.state.upserts.length, 'the server is asked first, so nothing is sent for it');
};

// ---- the line drops ------------------------------------------------------------------------------------------------------
parts['the line drops before the server hears it'] = async (ok, go) => {
  const C = watch(await go({ view: 'organizer', trials: { rs1: { letters: 'ABC' } } }));
  let n = 0;
  C.hook = b => (b.action === 'card_scrap' && ++n <= 2 ? { drop: true } : null);
  await press.organizer(C); await yes(C);
  ok(await C.until(async () => /We could not reach SyncView\. We will keep trying to scrap the clip\./.test(await C.toast())), 'the client is told it will be tried again');
  ok(!await shown(C, 'rs1') && !C.na('rs1') && !await C.box(), 'and the clip stays off the screen meanwhile');
  ok(await C.until(() => C.na('rs1') && C.state.upserts.length === 1, 16000), 'it goes through by itself');
  ok(new Set(C.scraps().map(b => b.request_id)).size === 1 && C.scraps().length === 3 && C.notes('rs1').length === 1 && C.gateNotes().length === 1, 'with one id for the press, one note (' + C.scraps().length + ' tries)');
  ok(await C.until(async () => /Clip scrapped/.test(await C.toast())), 'and then says so');
};
parts['the answer is lost after the server did it'] = async (ok, go) => {
  const C = watch(await go({ view: 'review', trials: { rs1: { letters: 'ABC' } } }));
  let n = 0;
  C.hook = b => (b.action === 'card_scrap' && !n++ ? { lose: true } : null);
  await press.review(C); await sleep(200); await yes(C);
  ok(await C.until(() => C.state.upserts.length === 1, 12000) && C.na('rs1'), 'the rest still goes out');
  ok(C.notes('rs1').length === 1 && C.gateNotes().length === 1 && !await C.box(), 'one note, and it is never called a failure');
};
parts['offline at the press, then back'] = async (ok, go) => {
  const C = watch(await go({ view: 'organizer', trials: { rs1: { letters: 'ABC' } } }));
  await C.ctx.setOffline(true);
  await press.organizer(C); await yes(C);
  ok(await C.until(async () => /No connection\. We will scrap the clip as soon as it is back\./.test(await C.toast())) && !await shown(C, 'rs1'), 'says there is no connection, with the clip off the screen');
  await sleep(3500);
  await C.ctx.setOffline(false);
  ok(await C.until(() => C.na('rs1') && C.state.upserts.length === 1, 9000) && order(C) === 'trial,note,save', 'goes out when the connection is back (' + order(C) + ')');
};
parts['the page is reloaded in the middle'] = async (ok, go) => {
  const C = watch(await go({ view: 'organizer', trials: { rs1: { letters: 'ABC' } } }));
  C.hook = b => (b.action === 'card_scrap' ? { hang: true } : null);
  await press.organizer(C); await yes(C);
  await C.until(() => C.scraps().length === 1);
  C.hook = null;
  await C.page.reload({ waitUntil: 'domcontentloaded' });
  await C.page.waitForFunction(() => typeof calState === 'object' && (calState.posts || []).length > 0, null, { timeout: 30000 });
  ok(await C.off('rs1'), 'the clip is still off after the reload');
  ok(await C.until(() => C.na('rs1') && C.state.upserts.length === 1, 12000) && C.notes('rs1').length === 1, 'and the scrap goes out by itself');
  ok(new Set(C.scraps().map(b => b.request_id)).size === 1, 'with the id of the first press');
};
// Closed right after "Yes, scrap it": the server has it without the page, and the next visit sends what was left, once.
const ids = C => new Set(C.scraps().map(b => b.request_id)).size;
const later = async (C, ok) => {
  await sleep(300); await C.go('organizer');
  ok(await C.off('rs1') && !await shown(C, 'rs1'), 'the next visit does not show the clip');
  ok(await C.until(() => C.notes('rs1').length === 1 && C.na('rs1') && C.state.upserts.length >= 1, 12000) && ids(C) <= 1, 'the team has the note, once (' + C.notes('rs1').length + ')');
  ok(await C.until(() => C.page.evaluate(() => localStorage.getItem('sv-client-scraps-v1') === '{}'), 6000) && !C.errors.length, 'and nothing is left to send ' + C.errors.join(' | '));
};
parts['closed right after the press'] = async (ok, go) => {
  const C = await go({ view: 'organizer', trials: { rs1: { letters: 'ABC' } } });
  await press.organizer(C); await yes(C); await C.shut();
  ok(await C.until(() => C.na('rs1') && !C.models.rs1.enabled, 5000) && ids(C) === 1, 'the trial is closed and the card is N/A without the page');
  await later(C, ok);
};
parts['closed right after the press, before the trial list was read'] = async (ok, go) => {
  const C = await go({ view: '', trials: { rs1: { letters: 'ABC' } } });
  C.hook = b => (b.action === 'list' ? { hang: true } : null);
  await C.go('organizer'); await press.organizer(C); await yes(C); await C.shut();
  ok(await C.until(() => C.na('rs1') && !C.models.rs1.enabled, 5000) && ids(C) === 1, 'the server decides, so the trial is closed too');
  C.hook = null; await later(C, ok);
};
parts['closed while an answer on the card is still saving'] = async (ok, go) => {
  const C = await go({ view: 'review', trials: { rs1: { letters: 'ABC' } } });
  C.hook = b => (b.action === 'answer' ? { wait: 1500 } : null);
  await C.stage(r => r.querySelector('[data-ok="video"]').click()); await sleep(100);
  await press.review(C); await yes(C); await sleep(60);
  ok(!C.scraps().length, 'the scrap waits for the answer'); await C.shut();
  ok(await C.until(() => C.na('rs1') && !C.models.rs1.enabled, 5000), 'and goes without waiting once the page closes'); await sleep(1600);
  ok(C.na('rs1'), 'the late answer does not bring the clip back');
  C.hook = null; await later(C, ok);
};
parts['closed right after the press, no trial'] = async (ok, go) => {
  const C = await go({ view: 'organizer', trials: { rs3: { letters: 'AB' } } });
  await press.organizer(C); await yes(C); await C.shut(); await later(C, ok);
  ok(!C.scraps().length, 'and no trial is asked for');
};
parts['the phone puts the page away right after the press'] = async (ok, go) => {
  const C = await go({ view: 'review', width: 390, trials: { rs1: { letters: 'ABC' } } });
  C.hook = b => (b.action === 'answer' ? { wait: 1500 } : null);
  await C.stage(r => r.querySelector('[data-ok="video"]').click()); await sleep(100);
  await press.review(C); await yes(C);
  await C.page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
  ok(await C.until(() => C.na('rs1') && !C.models.rs1.enabled, 1200), 'the scrap goes at once');
  ok(await C.until(() => C.page.evaluate(() => localStorage.getItem('sv-client-scraps-v1') === '{}'), 9000) && C.na('rs1') && C.notes('rs1').length === 1 && ids(C) === 1, 'and the page that lives on finishes it, once');
};
// The page goes away in the same moment as the yes: only what is sent then can still ask the server.
const gone = C => C.page.evaluate(() => {
  document.getElementById('confirmYes').click();
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
  document.dispatchEvent(new Event('visibilitychange'));
});
// The save's own rule (calendar-upsert): a card changed after the copy the page names is not written over.
const guard = C => C.ctx.route('**/functions/v1/calendar-upsert', route => {
  let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch (e) {}
  const row = b.post && C.card(b.post.id), base = String(b.comments_base_at || '');
  (C.saves || (C.saves = [])).push(b);
  if (!row || !base || !(String(row.updated_at) > base) || !Object.keys(b.post).some(k => /_status$/.test(k) && b.post[k] !== row[k])) return route.fallback();
  return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":false,"conflict":true,"error":"Not saved: someone else updated this card."}' });
});
const team = (C, word) => { const c = C.card('rs1'); ['video', 'graphic', 'caption'].forEach(k => { c[k + '_status'] = word; }); c.status = word; c.updated_at = new Date(Date.now() + 1000).toISOString(); };
parts['no trial, the team scheduled it while the client was deciding'] = async (ok, go) => {
  const C = await go({ view: 'organizer', trials: { rs3: { letters: 'AB' } } }); await guard(C);
  await press.organizer(C); await sleep(500); team(C, 'Scheduled'); await gone(C); await sleep(1500);
  ok((C.saves || []).length > 0 && C.saves.every(b => b.comments_base_at), 'the save says which copy of the card it means');
  ok(C.card('rs1').video_status === 'Scheduled' && C.card('rs1').caption_status === 'Scheduled', 'the card stays scheduled');
  ok(await C.until(async () => /not scrapped/.test(((await C.box()) || {}).title || '')), 'and the client is told');
};
parts['no trial, closed with older notes on the card'] = async (ok, go) => {
  const old = { id: 'old-note-1', parent_id: '', author: 'Client', role: 'client', body: 'An older note.', created_at: '2026-01-02T03:04:05.000Z', updated_at: '2026-01-02T03:04:05.000Z' };
  const C = await go({ view: 'organizer', trials: { rs3: { letters: 'AB' } }, prep: (s, card) => { card('rs1').video_tweaks = JSON.stringify([old]); } }); await guard(C);
  await press.organizer(C); await sleep(500); await gone(C);
  ok(await C.until(() => C.na('rs1')), 'the clip is scrapped');
  ok(C.saves[0].comments_base_at && /old-note-1/.test(C.saves[0].post.video_tweaks) && /scrapped this clip/.test(C.saves[0].post.video_tweaks), 'the older note goes along, so the server keeps it');
};
for (const closed of [false, true]) parts['the team brings the card back, ' + (closed ? 'after the page closed on it' : 'with the note still owed')] = async (ok, go) => {
  const C = watch(await go({ view: 'organizer', trials: { rs1: { letters: 'ABC' } } }));
  let on = !closed;
  await C.ctx.route('**/functions/v1/production-write', route => (on && route.request().method() === 'POST' ? route.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":false,"error":"fixture_refused"}' }) : route.fallback()));
  await press.organizer(C); await yes(C);
  if (!closed) await C.until(async () => /Clip scrapped/.test(await C.toast()));
  await C.shut(); on = false;
  ok(await C.until(() => C.na('rs1')), 'the clip was scrapped');
  await sleep(500); team(C, 'Client Approval'); C.models.rs1.enabled = true;
  await C.go('organizer');
  ok(await C.until(() => C.page.evaluate(() => localStorage.getItem('sv-client-scraps-v1') === '{}'), 9000), 'the next visit lets it go');
  await sleep(600);
  ok(C.card('rs1').video_status === 'Client Approval' && await shown(C, 'rs1'), 'and the card stays on the calendar (' + C.card('rs1').video_status + ')');
};
parts['closed trial, then the note is refused'] = async (ok, go) => {
  const C = watch(await go({ view: 'organizer', trials: { rs1: { letters: 'ABC' } } }));
  let on = true;
  await C.ctx.route('**/functions/v1/production-write', route => (on && route.request().method() === 'POST' ? route.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":false,"error":"fixture_refused"}' }) : route.fallback()));
  await press.organizer(C); await yes(C);
  ok(await C.until(async () => /Clip scrapped/.test(await C.toast())) && !await C.box() && !await shown(C, 'rs1') && C.na('rs1'), 'the clip is scrapped, so it does not come back and nobody is told otherwise');
  ok(!C.gateNotes().length, 'the note is still owed');
  on = false;
  ok(await C.until(() => C.gateNotes().length === 1 && C.state.upserts.length === 1, 9000) && C.notes('rs1').length === 1, 'and goes out on a later try, once');
};

// ---- the trial list --------------------------------------------------------------------------------------------------------
parts['the trial list never answered'] = async (ok, go) => {
  const C = watch(await go({ view: '', trials: { rs1: { letters: 'ABC' } } }));
  C.hook = b => (b.action === 'list' ? { hang: true } : null);
  await C.go('organizer');
  await press.organizer(C); await yes(C);
  ok(await C.until(() => C.na('rs1') && C.state.upserts.length === 1, 12000) && order(C) === 'trial,note,save' && !C.models.rs1.enabled, 'the server decides, so the trial is closed too (' + order(C) + ')');
};
parts['a list that answers late'] = async (ok, go) => {
  const C = watch(await go({ view: 'trials', trials: { rs1: { letters: 'ABC' }, rs3: { letters: 'AB', only: true, at: 'kasper' } } }));
  C.hook = b => (b.action === 'list' ? { wait: 2500 } : null);
  await C.page.evaluate(() => { window.__late = svTrialCall({ action: 'list', client: calClientSlug(calState.client), post_id: '' }).then(() => 1); });
  await press.mini(C); await yes(C);
  await C.until(async () => /Clip scrapped/.test(await C.toast()));
  await C.page.evaluate(() => window.__late); await sleep(800);
  ok(!await shown(C, 'rs1') && await shown(C, 'rs3'), 'does not bring the clip back');
};

// ---- Trial only cards never wait on the client ---------------------------------------------------------------------------
for (const width of [1440, 390]) parts['a Trial only card, ' + width] = async (ok, go) => {
  // asks: a version still at the client's step, as cards stood before the rule.
  const C = await go({ view: 'review', width, trials: { rs1: { letters: 'AB', only: true, asks: true }, rs3: { letters: 'AB' } } });
  ok(C.card('rs1').video_status === 'Client Approval' && C.shape('rs1').versions[0].waits.client, 'its version stands at the client\'s step, as before the rule');
  ok(!(await chips(C)).split(',').includes('rs1') && (await chips(C)).split(',').includes('rs3'), 'it is not on the Review list; a trial that goes to the feed is (' + await chips(C) + ')');
  await C.page.evaluate(() => onCalViewChange('trials')); await sleep(900);
  const at = await C.page.evaluate(() => ['rs1', 'rs3'].map(id => { const e = document.querySelector('#calBody [data-preview-post="' + id + '"]'); return [e.closest('[data-trials]').dataset.trials, e.querySelector('.cal-status').textContent, (e.querySelector('.trl-tag, [data-trl-tag]') || {}).textContent].join('|'); }));
  ok(/^work\|In progress\|/.test(at[0]) && /^wait\|Needs your OK\|/.test(at[1]), 'in Trials it reads In progress, the other one Needs your OK (' + at.join(' ; ') + ')');
  const waiting = await C.page.evaluate(() => [calState.posts.find(p => p.id === 'rs1'), calState.posts.find(p => p.id === 'rs3')].map(p => _calWaitsOn(p, 'client')));
  ok(waiting[0] === false && waiting[1] === true, 'and it is not counted as waiting on the client');
};

// CLIENT_TRIALS_QUICK=1 takes one part of each kind, for an ordinary pull request; the night run and a careful change take all.
const QUICK = /^(review 1440|trials 390|where it is not offered|refused: card_scheduled|the answer is lost after the server did it|closed right after the press|a plain card while trials are on)$/;

(async () => {
  const srv = await serveStatic(), origin = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();
  const only = process.env.SCRAP_ONLY ? new RegExp(process.env.SCRAP_ONLY) : process.env.CLIENT_TRIALS_QUICK ? QUICK : null;
  const queue = Object.keys(parts).filter(k => !only || only.test(k));
  const run = async name => {
    const lines = [], opened = [];
    const ok = (v, m) => { if (v) { passed++; lines.push('  ok  ' + m); } else { failures.push(name + ': ' + m); lines.push('FAIL  ' + m); } };
    try { await parts[name](ok, async o => { const C = await clientTrials(browser, origin, o); opened.push(C); return C; }); }
    catch (e) { failures.push(name + ' threw'); lines.push('FAIL  threw ' + String(e && e.stack || e).slice(0, 600)); }
    for (const C of opened) await C.close().catch(() => {});
    console.log('--- ' + name + ' ---\n' + lines.join('\n'));
  };
  // Independent parts, each in a browser context of its own, a few at a time.
  await Promise.all([0, 1, 2, 3].map(async () => { while (queue.length) await run(queue.shift()); }));
  await browser.close(); srv.close();
  console.log('\nclient-trial-scrap-browser: ' + passed + ' passed, ' + failures.length + ' failed' + (failures.length ? '\n  ' + failures.join('\n  ') : ''));
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
