'use strict';
/*
 * The Trials tab and the calmer client calendar (Sidney, 21 Dec 2026), IN A REAL BROWSER, fully offline
 * (test/fixtures/review-stage-fixture.js; fictional data):
 *   - a trial only card leaves the Sheet, Month and Week (its undated list too) and shows in the Trials tab;
 *   - a trial that also goes to the feed shows in both places; an ended trial is an ordinary post again;
 *   - the tab groups by what happens next, and is not offered to a client without a trial;
 *   - the client's Month says "Needs your OK" or "In progress" on a post that is not approved; staff see no new label;
 *   - "Not scheduled yet" folds behind one row at every width;
 *   - the first paint of a return visit already leaves trial only cards off Month, and a failed trial read keeps that;
 *   - staff: "Open in Sheet" on a trial only card opens it on the Sheet, and the Trials list offers no drag;
 *   - a trial that is out says "On trial", not "Scheduled", and sits under On trial now; one that ran and ended sits under
 *     Trial ended; the client's "Trial reel" tag opens
 *     Review only while the card waits for them, and otherwise is a label (with a finger too);
 *   - the client's calendar reads its trials once for all of it, and hears a change on a trial at once;
 *   at 1440 and 390, on the client link's new page and its old one, no sideways scroll, no page errors.
 * TRIALS_SHOTS=<dir> saves the pictures.
 */
const path = require('node:path');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const F = require('./fixtures/review-stage-fixture.js');
const { CLIENT, SLUG, TOKEN, STAFF, open, inS, sleep } = F;

let passed = 0; const failures = [];
const ok = (c, m) => { if (c) { passed++; console.log('  ok  ' + m); } else { failures.push(m); console.error('FAIL  ' + m); } };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const now = new Date();
const iso = day => now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0');

let order = 0;
const card = (id, name, day, status) => ({ id, client: SLUG, name, status, order_index: ++order, updated_at: '2026-10-10T12:00:00.000Z', scheduled_date: day ? iso(day) : '',
  video_status: status, graphic_status: status, caption_status: status, asset_url: '', thumbnail_url: 'https://media.fixture.test/poster-p.png', caption: 'A caption.',
  video_tweaks: '[]', graphic_tweaks: '[]', caption_tweaks: '[]', comments: [], graphic_comments: [], caption_comments: [] });
const cards = () => [
  card('p_ok', 'Plain approved', 10, 'Approved'), card('p_wait', 'Plain waiting', 11, 'Client Approval'), card('p_work', 'Plain in work', 12, 'In Progress'),
  card('p_only_ok', 'Only approved', 13, 'Approved'), card('p_only_wait', 'Only waiting', 14, 'Client Approval'), card('p_only_done', 'Only posted', 9, 'Posted'),
  card('p_only_undated', 'Only undated', 0, 'In Progress'), card('p_both', 'Trial and feed', 15, 'Client Approval'), card('p_ended', 'Ended trial', 16, 'Approved'),
  card('p_only_won', 'Only with winner', 17, 'Approved'), card('p_only_end', 'Only ended', 18, 'Approved'), card('p_only_scrap', 'Only scrapped', 19, 'N/A'),
  card('p_undated', 'Plain undated', 0, 'In Progress'), { id: 'p_cal_settings', client: SLUG, caption: JSON.stringify({ collab_mode: true }) }];
// Clients answer a version, not the card: `asks` is one whose video waits on the client (its waits, as trial-reels answers).
const asks = letter => Object.assign(v(letter, 'waiting'), { ready: true, waits: { smm: false, kasper: false, client: true }, parts: { video: 'Client Approval' } });
const v = (letter, status) => ({ letter, status: status || 'approved', frame_url: 'https://f.io/fixture-' + letter, revision: 0 });
const shape = extra => Object.assign({ enabled: true, rules: 'v2', winner_letter: null, versions: [v('A'), v('B')] }, extra);
const trials = () => ({ p_only_ok: shape({ trial_only: true }), p_only_wait: shape({ trial_only: true, versions: [asks('A')] }), p_only_done: shape({ trial_only: true, versions: [asks('A')] }),
  p_only_undated: shape({ trial_only: true }), p_both: shape({ versions: [asks('A'), v('B')] }), p_ended: shape({ trial_closed: true }),
  p_only_won: shape({ trial_only: true, winner_letter: 'A', versions: [v('A', 'winner'), v('B')] }), p_only_end: shape({ trial_only: true, trial_closed: true }),
  p_only_scrap: shape({ trial_only: true }) });   // every part N/A: a client never sees it, not in Trials either (839)

(async () => {
  const srv = await serveStatic(), origin = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();
  const T = { cards: trials(), fail: false, delay: 0 };
  const visit = async (opt) => {
    const t = await open(browser, origin, Object.assign({ stage: 'client', state: { cards: cards(), upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 },
      flagValues: { trial_reels_pages: { all: true }, trial_versions_v2: { all: true } } }, opt));
    await t.ctx.route('**/functions/v1/trial-reels', async route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
      const b = JSON.parse(route.request().postData() || '{}');
      if (b.action === 'list') T.lists = (T.lists || 0) + 1;
      if (T.lags && T.lags.length && b.action === 'list') await sleep(T.lags.shift());
      if (T.delay) await sleep(T.delay);
      if (T.fail) return route.fulfill({ status: 500, contentType: 'application/json', headers: CORS, body: '{"ok":false,"error":"fixture"}' });
      const body = b.action === 'list_many' ? { ok: true, clients: Object.fromEntries((b.clients || []).map(c => [c, { cards: T.cards }])) }
        : b.action === 'list' ? { ok: true, cards: T.cards } : Object.assign({ ok: true }, T.cards[b.post_id] || { enabled: false, versions: [] });
      return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
    });
    if (opt.live) await t.ctx.route(u => /supabase-js/.test(u.href), route => route.fulfill({ status: 200, contentType: 'application/javascript', headers: CORS, body: opt.live }));
    if (opt.staff) {
      await t.page.goto(origin + '/index.html?v=calendar', { waitUntil: 'domcontentloaded' });
      await t.page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
      await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} _calSavePins([name]); calState.client = name; navTo('calendar'); }, CLIENT);
    }
    else await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
    await t.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && (calState.posts || []).length > 0, null, { timeout: 30000 });
    return t;
  };
  const go = async (t, view, wait) => {
    await t.page.evaluate(([x, d]) => { calState.monthCursor = d.slice(0, 8) + '01'; calState.weekCursor = d; onCalViewChange(x); }, [view, iso(10)]);
    await sleep(wait === undefined ? 700 : wait);
  };
  const names = (t, scope) => t.page.evaluate(s => [...document.querySelectorAll('#calBody ' + s + ' [data-preview-post]')].map(e => e.dataset.previewPost).sort().join(','), scope || '');
  const wide = t => t.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  const shot = (t, name) => process.env.TRIALS_SHOTS ? t.page.screenshot({ path: path.join(process.env.TRIALS_SHOTS, name + '.png'), fullPage: true }) : null;
  const OFF = ['p_only_ok', 'p_only_wait', 'p_only_done', 'p_only_undated', 'p_only_end'];

  for (const width of [1440, 390]) for (const flags of ['on', 'off']) {
    const L = `client ${width} ${flags === 'on' ? 'new page' : 'old page'}`;
    T.cards = trials(); T.fail = false;
    const t = await visit({ width, height: 900, flags, context: process.env.TRIALS_SHOTS ? { deviceScaleFactor: 2 } : undefined });
    await sleep(1500);
    await go(t, 'month');
    const tab = flags === 'on' ? inS(t.page, '#rsTabs [data-tab="trials"]') : t.page.locator('.cal-view-btn[data-cal-view="trials"]');
    ok(await tab.isVisible(), L + ': the Trials tab shows');
    let got = await names(t);
    ok(!OFF.some(x => got.includes(x)) && ['p_ok', 'p_wait', 'p_work', 'p_both', 'p_ended', 'p_only_won', 'p_undated'].every(x => got.includes(x)), L + ' month: trial only cards are gone, the rest stay (' + got + ')');
    const label = id => t.page.evaluate(x => { const e = document.querySelector('#calBody [data-preview-post="' + x + '"] .cal-status'); return e ? e.textContent : ''; }, id);
    ok(await label('p_wait') === 'Needs your OK' && await label('p_work') === 'In progress' && await label('p_ok') === 'Approved', L + ' month: each post says where it stands');
    const list = t.page.locator('.cal-notyet-list');
    ok(await t.page.locator('.cal-notyet-tog').isVisible() && !(await list.isVisible()), L + ' month: the undated posts start folded');
    ok(!(await wide(t)), L + ' month: no sideways scroll');
    await shot(t, 'month-' + width + '-' + flags);
    await t.page.locator('.cal-notyet-tog').click();
    ok(await list.isVisible(), L + ' month: the row opens them');
    await t.page.locator('.cal-notyet-tog').click();
    await go(t, 'week');
    got = await names(t);
    ok(!OFF.some(x => got.includes(x)) && got.includes('p_ok'), L + ' week: trial only cards are gone (' + got + ')');
    await go(t, 'organizer');
    const sheet = await t.page.evaluate(() => { calState.monthFilter = 'all'; calState.statusFilter = 'all'; _calRenderBody(); return [...document.querySelectorAll('#calBody .cal-card[data-pid]')].map(e => e.dataset.pid).join(','); });
    ok(!OFF.some(x => sheet.includes(x)) && sheet.includes('p_ok') && sheet.includes('p_both'), L + ' sheet: trial only cards are gone (' + sheet + ')');
    await tab.click(); await sleep(600);
    ok(await t.page.evaluate(() => calState.view) === 'trials', L + ': the tab opens the Trials view');
    const g = async k => names(t, '[data-trials="' + k + '"]');
    ok(await g('wait') === 'p_both' && await g('work') === 'p_only_undated,p_only_wait' && await g('ready') === 'p_only_ok' && await g('posted') === 'p_only_done' && await g('ended') === 'p_only_end',
      L + ' trials: grouped by what happens next (' + [await g('wait'), await g('work'), await g('ready'), await g('posted'), await g('ended')].join(' | ') + ')');
    ok(!(await wide(t)), L + ' trials: no sideways scroll');
    ok(await t.page.evaluate(() => { const a = [...document.querySelectorAll('#calBody .cal-trials .cal-status')]; return a.length > 0 && a.every(e => parseFloat(getComputedStyle(e).borderTopLeftRadius) <= e.offsetHeight / 3); }), L + ' trials: no label is a pill shape');
    // Clients do not review trials (Sidney, 8 Dec 2026): a Trial only card never asks for an OK, also when its version waits.
    const asked = await t.page.evaluate(() => [...document.querySelectorAll('#calBody .cal-trials [data-preview-post]')].filter(e => /Needs your OK/i.test((e.querySelector('.cal-status') || {}).textContent || '')).map(e => e.dataset.previewPost).join(','));
    ok(asked === 'p_both' && /^posted$/i.test(await label('p_only_done')), L + ' trials: only the trial that also goes to the feed asks for an OK (' + asked + '; posted card says ' + await label('p_only_done') + ')');
    // A client may scrap a trial that is still being made (test/client-trial-scrap-browser.js); a posted one and an ended one are over.
    const bins = await t.page.evaluate(() => [...document.querySelectorAll('#calBody .cal-trials .cal-mini-scrap')].map(e => e.closest('[data-preview-post]').dataset.previewPost).sort().join(','));
    ok(bins === 'p_both,p_only_ok,p_only_undated,p_only_wait', L + ' trials: the scrap bin is on every trial that is still being made, and on no other (' + bins + ')');
    ok(await t.page.evaluate(() => [...document.querySelectorAll('#calBody .cal-trials .cal-status')].every(e => e.scrollWidth <= e.clientWidth + 1)), L + ' trials: no label is cut short');
    await shot(t, 'trials-' + width + '-' + flags);
    await t.page.locator('#calBody [data-preview-post="p_only_ok"] .cal-tile-name').click(); await sleep(300);
    // The new page opens a post in the client's Review page for just that post (OPEN_REPAIRS 851), the old one in the Sheet's card.
    ok(flags === 'on' ? await t.page.locator('#svReviewStage #oneBar .cal-preview-close').isVisible() : await t.page.locator('#calPreviewOverlay.open').count() === 1, L + ' trials: a trial opens like a post');
    await t.page.evaluate(() => closeCalPreview());
    if (flags === 'on' && width === 1440) {
      // A return visit whose trial read is slow, then fails: the last answer stands from the first paint.
      T.fail = true; T.delay = 1500;
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await t.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && (calState.posts || []).length > 0, null, { timeout: 30000 });
      await go(t, 'month', 50);
      got = await names(t);
      ok(got.includes('p_ok') && !OFF.some(x => got.includes(x)), L + ' return visit: no trial only card flashes on Month (' + got + ')');
      await sleep(2500);
      got = await names(t);
      ok(!OFF.some(x => got.includes(x)), L + ' return visit: a failed trial read does not bring them back');
      T.fail = false; T.delay = 0;
    }
    ok(!t.errors.length, L + ': no page errors ' + t.errors.join(' | '));
    await t.ctx.close();
  }

  // Month open while the trials are still being read: the label follows the versions once they are in, not the card's older
  // status (review of PR 127). The tags, the Trials tab and the review page share that one read.
  {
    T.lags = [3000]; T.lists = 0;
    const state = cards(); state.find(c => c.id === 'p_both').video_status = state.find(c => c.id === 'p_both').graphic_status = state.find(c => c.id === 'p_both').caption_status = 'In Progress';
    const t = await visit({ width: 1440, height: 900, flags: 'on', state: { cards: state, upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 } });
    await go(t, 'month'); await sleep(4500);
    const said = await t.page.evaluate(() => { const e = document.querySelector('#calBody [data-preview-post="p_both"] .cal-status'); return e ? e.textContent : ''; });
    ok(/Needs your OK/i.test(said) && !T.lags.length, 'client month, a slow trial read: a waiting version says Needs your OK (' + said + ')');
    ok(T.lists === 1, 'client: one read of the trials serves the whole page (' + T.lists + ')');
    T.lags = [];
    await t.ctx.close();
  }

  // A trial that is out, the tag, and a change heard at once.
  const outCards = () => cards().concat([card('p_out', 'Out as a trial', 20, 'Scheduled'), card('p_sched', 'Trial with a date', 21, 'Scheduled'), card('p_last', 'Out, one left', 19, 'Scheduled'), card('p_old', 'Older trial, posted', 8, 'Posted')])
    .map(c => /_cal_settings$/.test(c.id) ? c : Object.assign(c, { video_deliverable_id: 'v_' + c.id, graphic_deliverable_id: 'g_' + c.id }));
  const out = letter => Object.assign(v(letter, 'on trial'), { posted_at: new Date(Date.now() - 2 * 86400000).toISOString() });
  const outTrials = () => Object.assign(trials(), { p_out: shape({ scheduled: true, versions: [out('A'), out('B')] }), p_last: shape({ scheduled: true, versions: [v('A', 'dropped'), out('B')] }), p_sched: shape({ scheduled: true }),
    p_old: shape({ rules: 'v1', versions: ['A', 'B', 'C', 'D'].map(l => v(l, 'waiting')) }) });
  const LIVE = `window.__rt = []; window.supabase = { createClient: () => ({ removeChannel: () => Promise.resolve(), channel: name => { const ch = { name, cbs: [], on: (t, f, cb) => { ch.cbs.push(cb); return ch; }, subscribe: () => { window.__rt.push(ch); return ch; }, unsubscribe() {} }; return ch; } }) };`;
  const hear = (t, id) => t.page.evaluate(h => window.__rt.filter(c => c.name === 'trial-reels').forEach(c => c.cbs.forEach(cb => cb({ event: 'changed', payload: { h } }))), require('node:crypto').createHash('sha256').update(id).digest('hex').slice(0, 12));
  for (const [who, width] of [['client', 1440], ['client', 390], ['staff', 1440]]) {
    const L = who + ' ' + width + ', a trial that is out', client = who === 'client';
    T.cards = outTrials(); T.lists = 0;
    const t = await visit(Object.assign({ width, height: 900, flags: client ? 'on' : 'off', live: LIVE, state: { cards: outCards(), upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 } },
      client ? {} : { stage: 'smm', staff: STAFF }, width < 600 ? { context: { hasTouch: true, isMobile: true } } : {}));
    await sleep(client ? 1500 : 2500);
    const label = id => t.page.evaluate(x => (document.querySelector('#calBody [data-preview-post="' + x + '"] .cal-status') || {}).textContent || '', id);
    for (const view of ['month', 'week']) {
      await go(t, view); if (view === 'week') { await t.page.evaluate(d => { calState.weekCursor = _calIsoMondayOf(d); _calRenderBody(); }, iso(20)); await sleep(400); }
      ok(await label('p_out') === 'On trial', L + ' ' + view + ': says On trial (' + await label('p_out') + ')');
      if (view === 'month') ok(await label('p_sched') === 'Scheduled', L + ' ' + view + ': one that is still to go out says Scheduled (' + await label('p_sched') + ')');
    }
    await go(t, 'trials');
    const g = async k => names(t, '[data-trials="' + k + '"]');
    ok(await g('out') === 'p_last,p_out' && /p_old/.test(await g('posted')) && /p_sched/.test(await g('ready')), L + ' trials: it is under On trial now, also with one version left, not under what is still to be posted (' + await g('out') + ' | ' + await g('posted') + ' | ' + await g('ready') + ')');
    const order = await t.page.evaluate(() => [...document.querySelectorAll('#calBody [data-trials]')].map(e => e.dataset.trials).join(','));
    ok(order === (client ? 'wait,out,work,ready,posted,ended' : 'out,wait,work,ready,posted,ended'), L + ' trials: ' + (client ? 'what needs their OK comes first, then ' : '') + 'what is out now comes first (' + order + ')');
    ok(await label('p_out') === (client ? 'On trial' : 'On trial, day 3'), L + ' trials: ' + (client ? 'it says On trial' : 'and says which day it is on') + ' (' + await label('p_out') + ')');
    ok(await label('p_last') === (client ? 'On trial' : 'On trial, day 3'), L + ' trials: one with a single version left says it too (' + await label('p_last') + ')');
    const ended = await t.page.evaluate(() => document.querySelector('#calBody [data-preview-post="p_only_end"] .cal-tile-bars').textContent);
    ok(/Trial ended$/.test(ended.replace(/Trial only$/, '')) && !/Approved/.test(ended), L + ' trials: an ended one says so, not Approved (' + ended + ')');
    await shot(t, 'trials-out-' + who + '-' + width);
    if (client) {
      const tag = id => t.page.evaluate(x => { const e = document.querySelector('#calBody .cal-card[data-pid="' + x + '"] .cal-trial-tag, #calBody [data-preview-post="' + x + '"] .cal-trial-tag'); return e ? e.tagName + ' ' + e.textContent + (e.hasAttribute('onclick') ? ' opens' : '') : ''; }, id);
      ok(await tag('p_old') === 'SPAN Trial reel' && await tag('p_out') === 'SPAN Trial reel' && await tag('p_both') === 'SPAN Trial reel opens' && await tag('p_only_wait') === 'SPAN Trial only',
        L + ' trials: only the card that waits for them has a tag that opens Review, and a posted one asks nothing (' + [await tag('p_old'), await tag('p_out'), await tag('p_both'), await tag('p_only_wait')].join(' | ') + ')');
      await go(t, 'organizer');
      await t.page.evaluate(() => { calState.monthFilter = 'all'; calState.statusFilter = 'all'; _calRenderBody(); });
      const chips = await t.page.evaluate(() => [...document.querySelectorAll('#calBody .cal-card[data-pid="p_out"] [data-comp-pill]')].map(e => e.textContent).join(', '));
      ok(chips === 'Video: On trial, Thumbnail: On trial, Caption: On trial', L + ' sheet: every part says On trial (' + chips + ')');
      ok(await tag('p_both') === 'BUTTON Trial reel opens' && await tag('p_sched') === 'SPAN Trial reel', L + ' sheet: the tag is a button only while the card waits for them (' + await tag('p_both') + ' | ' + await tag('p_sched') + ')');
      const words = () => t.page.evaluate(() => (document.querySelector('.trl-hover') || {}).textContent || '');
      const quiet = t.page.locator('#calBody .cal-card[data-pid="p_sched"] .cal-trial-tag');
      await quiet.scrollIntoViewIfNeeded();
      await (width < 600 ? quiet.tap() : quiet.hover()); await sleep(300);
      ok(/^Trial reel.*several versions/.test(await words()) && await t.page.evaluate(() => calState.view) === 'organizer', L + ' sheet: the quiet tag says what a trial reel is, and stays here (' + (await words()).slice(0, 40) + ')');
      if (width < 600) {
        await t.page.touchscreen.tap(180, 500); await sleep(200);
        ok(!(await words()), L + ' sheet: the next touch takes the words away');
        await go(t, 'month');
        await t.page.locator('#calBody [data-preview-post="p_both"] .cal-trial-tag').tap(); await sleep(700);
        ok(await t.page.evaluate(() => calState.view) === 'review' && !(await words()), L + ' month: a tap on a waiting card\'s tag opens Review, with nothing left over it');
      }
      // The team takes the dated trial off the feed, puts it out, and makes an ordinary post a trial: heard, not waited for.
      await go(t, 'month');
      const n0 = T.lists;
      T.cards.p_sched = shape({ scheduled: true, versions: [v('A', 'on trial'), v('B', 'on trial')] });
      T.cards.p_ok = shape();
      await hear(t, 'p_none'); await sleep(400);
      ok(T.lists === n0, L + ': a change on another client\'s card reads nothing');
      const t0 = Date.now(); await hear(t, 'p_ok');
      await t.page.waitForFunction(() => !!document.querySelector('#calBody [data-preview-post="p_ok"] .cal-trial-tag'), null, { timeout: 5000 }).catch(() => {});
      ok(await tag('p_ok') === 'SPAN Trial reel' && await label('p_sched') === 'On trial' && T.lists === n0 + 1, L + ' month: a post that became a trial and a trial that went out show at once (' + (Date.now() - t0) + ' ms, ' + (T.lists - n0) + ' read)');
    }
    ok(!t.errors.length, L + ': no page errors ' + t.errors.join(' | '));
    await t.ctx.close();
  }

  T.cards = {};
  for (const flags of ['on', 'off']) {
    const t = await visit({ width: 1440, height: 900, flags });
    await sleep(1500); await go(t, 'month');
    const tab = flags === 'on' ? inS(t.page, '#rsTabs [data-tab="trials"]') : t.page.locator('.cal-view-btn[data-cal-view="trials"]');
    ok(!(await tab.isVisible()) && (await names(t)).includes('p_only_ok'), 'client without trials (' + flags + '): no Trials tab, every post on Month');
    await t.ctx.close();
  }

  T.cards = Object.assign(trials(), { p_only_ok: shape({ trial_only: true, versions: ['A', 'B', 'C', 'D', 'E'].map(l => v(l)) }), p_only_wait: { enabled: true, rules: 'v2', winner_letter: null, trial_only: true, versions: [] } });
  for (const width of [1440, 390]) {
    const L = 'staff ' + width;
    const t = await visit({ width, height: 900, stage: 'smm', staff: STAFF, flags: 'off' });
    await sleep(2500); await go(t, 'month');
    let got = await names(t);
    ok(!OFF.some(x => got.includes(x)) && got.includes('p_ok'), L + ' month: trial only cards are gone (' + got + ')');
    ok(await t.page.evaluate(() => !document.querySelector('#calBody [data-preview-post="p_work"] .cal-status')), L + ' month: no new label for the team');
    if (width > 767) ok(await t.page.locator('.cal-view-btn[data-cal-view="trials"]').isVisible(), L + ': the Trials tab shows');
    else {
      await t.page.locator('.thumb-calendar-view').click(); await sleep(300);
      ok((await t.page.locator('.thumb-view-rows').innerText()).includes('Trials'), L + ': the Calendar menu offers Trials');
      await t.page.locator('.thumb-view-rows button', { hasText: 'Trials' }).click();
    }
    await go(t, 'trials');
    got = await names(t);
    ok(OFF.every(x => got.includes(x)) && got.includes('p_both') && !got.includes('p_ended') && !got.includes('p_only_won'), L + ' trials: every running trial and every trial only card is listed, none with a winner (' + got + ')');
    ok(await t.page.locator('#calBody .cal-trials [draggable="true"], #calBody .cal-trials .cal-move-grip').count() === 0, L + ' trials: nothing to drag');
    ok(!(await wide(t)), L + ' trials: no sideways scroll');
    const cut = await t.page.evaluate(() => [...document.querySelectorAll('#calBody .cal-trials :is(.cal-status, .cal-tile-all, .trl-only-tag, .cal-tile-name)')]
      .filter(e => { const r = e.getBoundingClientRect(), s = e.closest('.cal-tile').getBoundingClientRect(); return r.right > s.right || e.scrollWidth > e.clientWidth + 1; }).map(e => e.textContent).join(', '));
    ok(!cut, L + ' trials: no word is cut, also with five versions (' + cut + ')');
    await shot(t, 'trials-staff-' + width);
    await t.page.evaluate(() => editInOrganizerFromPreview('p_only_ok')); await sleep(900);
    ok(await t.page.locator('.cal-card[data-pid="p_only_ok"]').count() === 1, L + ': Open in Sheet shows the trial only card');
    // A return visit whose first list read is refused (500): the kept answer stands and is not wiped.
    T.fail = true;
    await t.page.reload({ waitUntil: 'domcontentloaded' });
    await t.page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
    await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} calState.client = name; navTo('calendar'); }, CLIENT);
    await t.page.waitForFunction(() => !calState.loading && (calState.posts || []).length > 0, null, { timeout: 30000 });
    await sleep(2500); await go(t, 'month');
    got = await names(t);
    const kept = await t.page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('syncview_trial_kinds_v1') || '{}')).reduce((n, c) => n + Object.keys(c).length, 0));
    ok(got.includes('p_ok') && !OFF.some(x => got.includes(x)) && kept > 0, L + ' return visit: a refused list read keeps the last answer (' + got + ', kept ' + kept + ')');
    T.fail = false;
    ok(!t.errors.length, L + ': no page errors ' + t.errors.join(' | '));
    await t.ctx.close();
  }

  await browser.close(); srv.close();
  console.log(`\ntrials-tab-browser: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
