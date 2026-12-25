'use strict';
/* typed-words-survive-refresh-browser.js -- words typed in a box that saves by itself are never lost to a refresh,
 * in a real browser, fully offline (OPEN_REPAIRS 906).
 *
 *   T1  Every such box: a sample's title, creative direction, video and thumbnail link, and a calendar card's video and
 *       thumbnail link. The page is refreshed right after the last letter. The words are stored and in the box.
 *   T2  The save never got through (no connection), then a refresh: the words are back and saved.
 *   T3  A box emptied right before the refresh stays empty.
 *   T4  A box left open with no connection is tried once. Somebody else changed it meanwhile: nothing is written over theirs. The page asks, and does what it is told.
 *   T5  Another person signed in: the first person's words are not sent, and not dropped either.
 *   T6  Leaving the page while the "is saving on" read is still open: the save goes out at once, and can outlive the
 *       page (keepalive). With saving paused nothing goes out.
 *   T7  Words that were saved leave nothing behind, and a newer link put in another way is not undone.
 *   T8  Samples, Review tab: a typed note is in its box after a refresh and is never sent by itself; a sent one is not
 *       offered again, also when the page closed before it heard back.
 *   T9  A status set on a calendar card or a sample, refreshed at once (OPEN_REPAIRS 897): it is saved and shown. One that
 *       had left and never arrived is sent again; one that arrived without its card's save is put on the card. One
 *       somebody changed meanwhile, or older than ten minutes, is asked about. One the server refused is not tried again.
 *  T10  Words typed in a caption, a status pressed and a refresh at once: while the status is still being saved again, the words
 *       show in their box with the "not saved yet" line, not only at the next opening.
 *
 * One made-up client; every backend answer is local. No request leaves the machine. Fixture names only.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffGate } = require('../qa/staff-gate-seed.js');

const A = { name: 'Fixture Alpha', slug: 'fixturealpha' };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' };
const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(check, ms = 8000) { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await check()) return true; return false; }

async function open(browser, origin, kind, extra) {
  const id = kind === 'sxr' ? 's1' : 'a1', table = kind === 'sxr' ? 'sample_reviews' : 'calendar_posts';
  const stored = Object.assign({
    id, client: A.slug, name: 'Alpha item', status: 'In Progress', order_index: 1, updated_at: '2026-09-20T12:00:00.000Z',
    scheduled_date: null, video_status: 'In Progress', graphic_status: 'In Progress', caption_status: 'In Progress',
    caption: '', cta: '', creative_direction: '', thumbnail_url: '', asset_url: '', video_deliverable_id: '', graphic_deliverable_id: '',
    linear_issue_id: '', graphic_linear_issue_id: '', comments: [], graphic_comments: [], caption_comments: [],
  }, extra || {});
  const behave = {}, writes = [], pageErrors = [], landed = new Set(), asked = [], items = {};
  for (const [comp, team] of [['video', 'video'], ['graphic', 'graphics']]) {
    const link = stored[comp + '_deliverable_id'], long = '2026-09-20T12:00:00.000Z';
    if (link) items[link] = { id: link, card_id: id, client_slug: A.slug, team, status: 'in_progress', status_at: long, updated_at: long };
  }
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  // Saves that left the page and have no answer yet, the ones that outlive it too.
  const isSave = r => r.method() === 'POST' && /-upsert$/.test(r.url());
  const saves = { left: 0, open: 0 };
  ctx.on('request', r => { if (isSave(r)) { saves.left++; saves.open++; } });
  for (const over of ['requestfinished', 'requestfailed']) ctx.on(over, r => { if (isSave(r)) saves.open--; });
  page.on('pageerror', e => pageErrors.push(String(e.message || e).slice(0, 200)));
  await seedStaffGate(page);
  // Which saves asked to outlive the page.
  await page.addInitScript(() => {
    const real = window.fetch;
    window.__saves = [];
    window.fetch = function (url, init) { if (/-upsert$/.test(String(url))) window.__saves.push({ at: Date.now(), keepalive: !!(init && init.keepalive) }); return real.apply(this, arguments); };
  });
  await page.route('**/*', async route => {
    const r = route.request(), u = new URL(r.url());
    if (r.url().startsWith(origin)) return route.continue();
    const json = (body, status) => route.fulfill({ status: status || 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {});
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const p = u.pathname, sp = u.searchParams;
    if (p === '/functions/v1/key-verify') return json({ ok: true, role: 'admin', member: { id: 'm1', name: 'Browser Staff', role: 'admin', team: null } });
    if (r.method() === 'POST' && (p === '/functions/v1/calendar-upsert' || p === '/functions/v1/sample-review-upsert')) {
      if (behave.offline) return route.abort('internetdisconnected');
      if (behave.refuse) return json({ ok: false, error: 'not_allowed' }, 409);
      if (behave.hold) await behave.hold;
      const body = JSON.parse(r.postData() || '{}'), patch = body.post || body.sample || {};
      writes.push(patch);
      for (const k of Object.keys(patch)) stored[k] = patch[k] === '__CLEAR_LINK__' ? '' : patch[k];
      for (const [cell, list] of [['video_tweaks', 'comments'], ['graphic_tweaks', 'graphic_comments']]) if (patch[cell]) stored[list] = JSON.parse(patch[cell]);
      stored.updated_at = new Date().toISOString();
      if (behave.silent) return route.abort('connectionreset');   // stored, but the page never hears so
      return json({ ok: true, post: stored, sample: stored });
    }
    // The work items: a status that arrives is on them at once, and "did this one land?" is answered from what arrived.
    if (p === '/functions/v1/production-write') {
      const body = JSON.parse(r.postData() || '{}'), item = items[body.id];
      if (body.operation !== 'status' || !item) return json({ ok: true, native_committed: true });
      if (body.reconcile_only && behave.slowReceipt) await sleep(behave.slowReceipt);
      if (body.reconcile_only) return json({ ok: true, outcome: landed.has(body.request_id) ? 'committed_exact' : 'absent', row: item });
      if (behave.lost) return behave.lost();
      landed.add(body.request_id); asked.push(body.status);
      Object.assign(item, { status: body.status, status_at: new Date().toISOString() });
      return json({ ok: true, native_committed: true, row: item });
    }
    if (p === '/rest/v1/deliverables' && items[(sp.get('id') || '').slice(3)]) return json([items[sp.get('id').slice(3)]]);
    if (r.method() === 'POST') return json({ ok: true, native_committed: true });
    if (p === '/rest/v1/clients') return json([{ slug: A.slug, display_name: A.name, active: true, kind: 'video' }]);
    if (p === '/rest/v1/team_members') return json([{ id: 'm1', name: 'Browser Staff', role: 'admin', team: null, active: true }]);
    if (p === '/rest/v1/syncview_runtime_flags') {
      const raw = sp.get('key') || '';
      const keys = /^in\.\(/.test(raw) ? raw.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') : [raw.replace(/^eq\./, '')];
      if (behave.flagHeld && keys.length === 1 && keys[0] === 'sample_review_ef_clients') await behave.flagHeld;
      return json(keys.filter(k => k !== 'calendar_card_write_clients').map(k => ({ key: k, value: k === 'prod_authority' ? { video: 'syncview', graphics: 'syncview' } : (/_clients$/.test(k) ? { clients: behave.paused ? [] : [A.slug] } : { enabled: false }) })));
    }
    if (p === '/rest/v1/' + table) return json(stored.status === 'Archived' ? [] : [stored]);
    if (/\/rest\/v1\//.test(p)) return json([]);
    if (/\/functions\/v1\/|\/webhook\//.test(p)) return json({});
    if (/docs\.google\.com/.test(u.host)) return route.fulfill({ status: 200, headers: CORS, contentType: 'text/csv', body: 'client_name,date\n' + A.name + ',2026-12-01\n' });
    return route.abort();
  });
  const card = `.cal-card[data-pid="${id}"]`;
  const show = async () => {
    await page.waitForFunction(() => typeof _syncviewStaffCan === 'function' && typeof _calSavePins === 'function' && typeof _sxrSavePins === 'function', null, { timeout: 30000 });
    await page.evaluate(({ kind, name }) => {
      _syncviewStaffIdentityVerified = true;
      if (kind === 'sxr') { _sxrSavePins([name]); sxrState.client = name; navTo('sample-reviews'); }
      else { _calSavePins([name]); calState.client = name; navTo('calendar'); }
    }, { kind, name: A.name });
  };
  // A page that is only starting has neither state yet: it is not ready, that is all.
  const ready = () => page.waitForFunction(({ kind, id }) => {
    if (typeof sxrState !== 'object' || typeof calState !== 'object') return false;
    const s = kind === 'sxr' ? sxrState : calState;
    return !s.loading && !s.fromCache && s.posts.some(p => p.id === id);
  }, { kind, id }, { timeout: 20000 });
  await page.goto(`${origin}/index.html?v=${kind === 'sxr' ? 'sample-reviews&sxr=1' : 'calendar'}`, { waitUntil: 'domcontentloaded' });
  await show(); await ready(); await page.waitForSelector(card, { timeout: 20000 });
  return {
    page, ctx, saves, asked, items, stored, behave, writes, pageErrors, id, card, ready,
    box: sel => page.locator(`${card} ${sel}`).first(),
    async type(sel, words) {
      const box = page.locator(`${card} ${sel}`).first();
      if (!await box.isVisible()) await page.locator(card + ' ' + sel.replace('.cal-link-input', '.cal-link-edit')).first().click();
      await box.click(); await page.keyboard.press('Control+A');
      if (words) await page.keyboard.type(words); else await page.keyboard.press('Delete');
    },
    async refresh() { await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => typeof sxrState === 'object' && typeof calState === 'object'); await ready(); },
    // Closed with no connection at all, so nothing gets out on the way; then opened again, with one.
    async comeBack() {
      const at = page.url(); behave.offline = true; await page.goto('about:blank');
      // A save sent while leaving outlives the page: it has to be refused too before the connection is back.
      await sleep(150); await until(() => saves.open <= 0);
      behave.offline = false; await page.goto(at, { waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => typeof sxrState === 'object' && typeof calState === 'object'); await ready(); },
    question: () => page.evaluate(() => document.querySelector('#confirmOverlay.active') ? document.getElementById('confirmTitle').textContent + ' ' + document.getElementById('confirmMsg').textContent : ''),
    // True once no save is written down as unfinished (290).
    settled: () => page.evaluate(() => !JSON.parse(localStorage.getItem('syncview_write_ui_source_repairs_v1') || '[]').length),
    kept: () => page.evaluate(() => Object.keys(localStorage).filter(k => /^sv_typed_boxes_v1:/.test(k) || /review-note/.test(decodeURIComponent(k))).length),
    async done(name) { expect(!pageErrors.length, name + ': no page errors (' + pageErrors.join(' | ') + ')'); await ctx.close(); },
  };
}

const CD = '.sxr-cd-input', VIDEO = '.cal-link-post .cal-link-input', THUMB = '.cal-link-thumb .cal-link-input';
const BOXES = [
  ['sxr', 'name', '.cal-fld-name', 'A brand new title'], ['sxr', 'creative_direction', CD, 'Warm light, slow zoom'],
  ['sxr', 'asset_url', VIDEO, 'https://f.io/new-cut'], ['sxr', 'thumbnail_url', THUMB, 'https://f.io/new-thumb'],
  ['cal', 'asset_url', VIDEO, 'https://f.io/new-cut'], ['cal', 'thumbnail_url', THUMB, 'https://f.io/new-thumb'],
];

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const runs = [];
  const start = (kind, extra) => open(browser, origin, kind, extra);

  for (const [kind, field, sel, words] of BOXES) runs.push(async () => {
    const what = 'T1: ' + (kind === 'sxr' ? 'sample ' : 'calendar ') + field;
    let t = await start(kind);
    await t.type(sel, words);
    await t.refresh();
    expect(await until(() => t.stored[field] === words), what + ' typed right before a refresh is stored (' + t.stored[field] + ')');
    expect(await t.box(sel).inputValue() === words, what + ' is in its box after the refresh');
    expect(await until(async () => !await t.kept()), what + ': nothing is left waiting once it is saved');
    expect(t.stored.name === (field === 'name' ? words : 'Alpha item') && !await t.question(), what + ': the rest of the card is untouched, with nothing to answer');
    await t.done(what);

    const lost = 'T2: ' + (kind === 'sxr' ? 'sample ' : 'calendar ') + field;
    t = await start(kind);
    t.behave.offline = true;
    await t.type(sel, words);
    await sleep(900);
    expect(!t.stored[field] || field === 'name', lost + ': nothing got through');
    await t.comeBack();
    expect(await until(() => t.stored[field] === words), lost + ' that could not be saved is saved after the refresh (' + t.stored[field] + ')');
    expect(await t.box(sel).inputValue() === words, lost + ' is in its box');
    await t.done(lost);
  });

  runs.push(async () => {
    const t = await start('sxr', { creative_direction: 'Old words', asset_url: 'https://f.io/old-cut' });
    t.behave.offline = true;
    await t.type(CD, '');
    await t.page.evaluate(() => document.activeElement.blur());
    await sleep(1200);   // its save fails and redraws the card
    await t.type(VIDEO, '');
    await t.comeBack();
    expect(await until(() => t.stored.creative_direction === '' && t.stored.asset_url === ''), 'T3: boxes emptied right before a refresh stay empty (' + JSON.stringify([t.stored.creative_direction, t.stored.asset_url]) + ')');
    await t.done('T3');
  });

  for (const [answer, button] of [['mine', '#confirmYes'], ['theirs', '#confirmOverlay .brief-action-btn:not(.primary)']]) runs.push(async () => {
    const t = await start('sxr', { creative_direction: 'Old words' }), name = 'T4 (' + answer + ')';
    t.behave.offline = true;
    await t.type(CD, 'My words');
    await sleep(900);
    t.stored.creative_direction = 'A teammate wrote this';
    // The box is still open. A save that fails redraws it, and a redraw is not leaving it: this went out thirty times a second.
    await sleep(600);
    expect(t.saves.left === 1, name + ': an open box with no connection is tried once, not over and over (' + t.saves.left + ')');
    await t.comeBack();
    expect(await until(t.question), name + ': the page asks which words to keep');
    const asked = await t.question();
    expect(/My words/.test(asked) && /A teammate wrote this/.test(asked) && /creative direction/.test(asked), name + ': and shows both (' + asked + ')');
    await sleep(900);
    expect(t.stored.creative_direction === 'A teammate wrote this' && !t.writes.length, name + ': nothing is written before the answer');
    await t.page.locator(button).click();
    const want = answer === 'mine' ? 'My words' : 'A teammate wrote this';
    expect(await until(async () => t.stored.creative_direction === want && !await t.kept()), name + ': the answer is done (' + t.stored.creative_direction + ')');
    expect(await t.box(CD).inputValue() === want, name + ': and is in the box');
    await t.refresh();
    await sleep(700);
    expect(!await t.question(), name + ': it does not ask again');
    await t.done(name);
  });

  runs.push(async () => {
    const t = await start('sxr', { creative_direction: 'Old words' });
    t.behave.offline = true;
    await t.type(CD, 'Words of the first person');
    await t.page.evaluate(() => document.activeElement.blur());
    await sleep(900);
    await t.page.evaluate(() => { for (const k of Object.keys(localStorage)) if (/^sv_typed_boxes_v1:/.test(k)) localStorage.setItem(k, localStorage.getItem(k).replace(/"owner":"[^"]*"/, '"owner":"staff:somebody-else:smm"')); });
    await t.comeBack();
    await sleep(1200);
    expect(!t.writes.length && t.stored.creative_direction === 'Old words' && !await t.question(), 'T5: another person\'s words are not sent');
    expect(await t.kept() === 1, 'T5: and wait for the one who typed them');
    await t.done('T5');
  });

  runs.push(async () => {
    const t = await start('sxr');
    let answer; t.behave.flagHeld = new Promise(done => { answer = done; });
    await t.type(CD, 'Said on the way out');
    await t.page.evaluate(() => document.activeElement.blur());
    await sleep(300);
    expect(!t.writes.length, 'T6: the save waits for its "is saving on" read');
    await t.page.evaluate(() => { window.dispatchEvent(new PageTransitionEvent('pagehide')); });
    expect(await until(() => t.stored.creative_direction === 'Said on the way out', 2000), 'T6: leaving the page sends it at once');
    const sent = await t.page.evaluate(() => window.__saves);
    expect(sent.length === 1 && sent[0].keepalive, 'T6: once, as a request that can outlive the page (' + JSON.stringify(sent) + ')');
    answer(); await sleep(400);
    expect(t.writes.length === 1, 'T6: and not again when the read answers');
    await t.done('T6');
  });
  runs.push(async () => {
    const t = await start('sxr');
    t.behave.paused = true;
    await t.refresh();
    await t.type(CD, 'Typed while saving is paused');
    await t.page.evaluate(() => { window.dispatchEvent(new PageTransitionEvent('pagehide')); });
    await sleep(800);
    expect(!t.writes.length, 'T6: with saving paused nothing goes out');
    t.behave.paused = false;
    await t.refresh();
    expect(await until(() => t.stored.creative_direction === 'Typed while saving is paused'), 'T6: and it is saved once saving is back');
    await t.done('T6 (paused)');
  });

  runs.push(async () => {
    const t = await start('sxr', { asset_url: 'https://f.io/first' });
    t.behave.offline = true;
    await t.type(VIDEO, 'https://f.io/second');
    await sleep(900);
    t.behave.offline = false;
    // The link is then set another way (a filled part, a moved link): through the card's own save, not the box.
    await t.page.evaluate(() => { const p = sxrState.posts.find(x => x.id === 's1'); p.asset_url = 'https://f.io/third'; _sxrPendingEdits.s1 = { asset_url: 'https://f.io/third' }; return _sxrFlushCardSave('s1'); });
    expect(await until(() => t.stored.asset_url === 'https://f.io/third'), 'T7: the newer link is saved');
    await t.refresh();
    await sleep(900);
    expect(t.stored.asset_url === 'https://f.io/third' && !await t.kept() && !await t.question(), 'T7: and the older typed one does not come back (' + t.stored.asset_url + ')');
    await t.done('T7');
  });

  runs.push(async () => {
    const t = await start('sxr', { video_status: 'For SMM Approval', status: 'For SMM Approval', asset_url: 'https://f.io/cut' });
    const note = t.page.locator('.cal-review-card[data-cal-review-pid="s1"] .cal-review-panel[data-comp="video"] .cal-review-textarea');
    const review = async () => {
      await t.page.evaluate(() => { onSxrViewChange('review'); });
      await t.page.waitForSelector('.cal-review-card[data-cal-review-pid="s1"]');
      if (!await note.count()) await t.page.evaluate(() => _sxrReviewToggleCard('s1'));
      await note.waitFor();
    };
    await review();
    await note.click(); await t.page.keyboard.type('Please trim the start');
    await t.refresh(); await review();
    expect(await note.inputValue() === 'Please trim the start', 'T8: a note typed on the Review tab is in its box after a refresh (' + await note.inputValue() + ')');
    expect(!t.writes.length, 'T8: and was not sent by itself');
    await t.page.locator('.cal-review-panel[data-comp="video"] .cal-review-comment-btn').click();
    expect(await until(() => t.stored.comments.some(c => c.body === 'Please trim the start')), 'T8: pressing Comment sends it');
    expect(await until(async () => !await t.kept()), 'T8: the copy goes once it is saved');
    await t.refresh(); await review();
    expect(await note.inputValue() === '', 'T8: and it is not offered again');
    t.behave.silent = true;
    await note.click(); await t.page.keyboard.type('And brighten it');
    await t.page.locator('.cal-review-panel[data-comp="video"] .cal-review-comment-btn').click();
    await until(() => t.stored.comments.some(c => c.body === 'And brighten it'));
    t.behave.silent = false;
    await t.refresh(); await review();
    expect(await note.inputValue() === '' && !await t.kept(), 'T8: nor one that arrived without the page hearing so (' + await note.inputValue() + ')');
    await note.click(); await t.page.keyboard.type('Never mind'); await t.page.keyboard.press('Control+A'); await t.page.keyboard.press('Delete');
    expect(!await t.kept(), 'T8: a note emptied again leaves nothing');
    await t.done('T8');
  });

  // Pressed as the menu presses it, and the page refreshed in the same moment.
  const pick = (t, status, comp) => t.page.evaluate(([kind, id, status, comp]) => {
    (kind === 'sxr' ? _sxrStatusPick : _calStatusPick)(id, status, comp);
  }, [t.id === 's1' ? 'sxr' : 'cal', t.id, status, comp]);
  const pickAndRefresh = async (t, status, comp) => {
    await t.page.evaluate(([kind, id, status, comp]) => {
      (kind === 'sxr' ? _sxrStatusPick : _calStatusPick)(id, status, comp);
      window.__left = true;
      setTimeout(() => location.reload(), 0);
    }, [t.id === 's1' ? 'sxr' : 'cal', t.id, status, comp]).catch(() => {});
    // On a slow machine the page that is being left still answers for a while, and it is ready: wait for the new one.
    await t.page.waitForFunction(() => !window.__left && typeof sxrState === 'object' && typeof calState === 'object'); await t.ready();
  };
  const linked = { video_deliverable_id: '11111111-1111-4111-8111-111111111111', asset_url: 'https://f.io/cut' };
  for (const [kind, comp, extra] of [['cal', 'caption', { caption: 'Some words' }], ['cal', 'video', linked], ['sxr', 'video', linked]]) runs.push(async () => {
    const name = 'T9: ' + (kind === 'sxr' ? 'sample ' : 'calendar ') + comp + ' status', key = comp + '_status';
    const t = await start(kind, extra);
    await pickAndRefresh(t, 'Tweaks Needed', comp);
    expect(await until(() => t.stored[key] === 'Tweaks Needed'), name + ' set right before a refresh is stored (' + t.stored[key] + ')');
    expect(await t.page.evaluate(([kind, key]) => (kind === 'sxr' ? sxrState : calState).posts[0][key], [kind, key]) === 'Tweaks Needed', name + ' shows after the refresh');
    expect(await until(async () => !await t.kept()), name + ': nothing is left waiting once it is saved');
    expect(!await t.question(), name + ': with nothing to answer');
    // Cut off on its way, the first try leaves a note. The next look closes it, with what the work item says by then.
    await t.page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect(await until(t.settled), name + ': and no unfinished note stays');
    const n = t.writes.length, m = t.asked.length;
    await t.refresh(); await sleep(700);
    expect(t.writes.length === n && t.asked.length === m, name + ': and it is not sent again at the next opening');
    await t.done(name);
  });
  runs.push(async () => {
    const t = await start('cal', { caption: 'Old words', video_deliverable_id: linked.video_deliverable_id });
    const box = t.box('textarea.cal-fld-cap');
    await box.click(); await t.page.keyboard.press('Control+A'); await t.page.keyboard.type('New words');
    let go; t.behave.hold = new Promise(done => { go = done; });
    await pickAndRefresh(t, 'Tweaks Needed', 'caption');
    const saving = () => t.page.evaluate(id => typeof _calSaveInFlight !== 'undefined' && !!_calSaveInFlight[id], t.id);
    expect(await until(saving), 'T10: the status is being saved again after the refresh');
    expect(await until(async () => await box.inputValue() === 'New words', 2000) && await saving(), 'T10: the words are in their box while it is (' + await box.inputValue() + ')');
    expect(/Caption not saved yet/.test(await t.page.locator(t.card).innerText()), 'T10: and the card says they are not saved');
    go(); t.behave.hold = null;
    expect(await until(() => t.stored.caption_status === 'Tweaks Needed'), 'T10: the status lands');
    await t.done('T10');
  });
  // It had left for the work item, and the refresh cut it off before it arrived.
  for (const kind of ['cal', 'sxr']) runs.push(async () => {
    const t = await start(kind, linked), name = 'T9: ' + (kind === 'sxr' ? 'sample' : 'calendar') + ' status that never arrived';
    let left; const leaving = new Promise(go => { left = go; });
    t.behave.lost = () => { left(); return new Promise(() => {}); };
    await pick(t, 'Tweaks Needed', 'video');
    await leaving;
    t.behave.lost = null;
    await t.refresh();
    expect(await until(() => t.stored.video_status === 'Tweaks Needed'), name + ' is sent again after the refresh (' + t.stored.video_status + ')');
    expect(t.asked.length === 1 && Object.values(t.items)[0].status === t.asked[0], name + ': its work item has it too, once (' + t.asked.join() + ')');
    expect(await until(async () => !await t.kept()), name + ': nothing is left waiting');
    // The first try's note is closed by the next look, which a return to the window starts too.
    await t.page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect(await until(t.settled), name + ': and the first try is closed');
    expect(t.asked.length === 1 && t.stored.video_status === 'Tweaks Needed' && !await t.question(), name + ': with nothing sent twice and nothing to answer');
    await t.done(name);
  });
  // It arrived at the work item, the card's own save did not. The list is read again while the page asks about it.
  for (const [kind, refused] of [['cal', false], ['sxr', false], ['cal', true], ['sxr', true]]) runs.push(async () => {
    const t = await start(kind, linked), name = 'T9: ' + (kind === 'sxr' ? 'sample' : 'calendar') + ' status that arrived without its card' + (refused ? ', twice' : '');
    t.behave.offline = true;
    await pick(t, 'Tweaks Needed', 'video');
    await until(() => t.asked.length); await t.page.goto('about:blank'); await until(() => t.saves.open <= 0);
    Object.assign(t.behave, { offline: refused, slowReceipt: 1200 });
    await t.page.goBack({ waitUntil: 'domcontentloaded' }); await t.page.waitForFunction(() => typeof sxrState === 'object' && typeof calState === 'object'); await t.ready();
    const read = () => t.page.evaluate(k => { (k === 'sxr' ? loadSxrCards : loadCalendarPosts)({ background: true }); }, kind);
    await sleep(300); await read(); await sleep(300); await read();
    if (refused) { await until(() => t.saves.left > 1); await sleep(500); t.behave.offline = false; await t.page.evaluate(() => window.dispatchEvent(new Event('focus'))); }
    expect(await until(() => t.stored.video_status === 'Tweaks Needed'), name + ' is put on the card (' + t.stored.video_status + ')');
    expect(await until(async () => await t.page.evaluate(k => { const p = (k === 'sxr' ? sxrState : calState).posts[0]; return !p._saveError && !p._writeUiHeldSourceEdits; }, kind) && await t.settled()), name + ': the card says nothing of a failed save, and nothing is left waiting');
    expect(t.asked.length === 1, name + ': the work item is asked once (' + t.asked.join() + ')');
    await t.done(name);
  });
  for (const [answer, button] of [['mine', '#confirmYes'], ['theirs', '#confirmOverlay .brief-action-btn:not(.primary)']]) runs.push(async () => {
    const t = await start('cal', { caption: 'Some words' }), name = 'T9 (' + answer + ')';
    t.behave.offline = true;
    // Ten minutes and more ago, and never sent (one that was sent may have landed, so it is not asked about).
    await pick(t, 'Tweaks Needed', 'caption');
    await sleep(900);
    await t.page.evaluate(() => { for (const k of Object.keys(localStorage)) if (/^sv_typed_boxes_v1:/.test(k)) localStorage.setItem(k, localStorage.getItem(k).replace(/"at":(\d+)/, (_, at) => '"at":' + (at - 11 * 60 * 1000)).replace(/"sent":\[[^\]]*\]/, '"sent":[]')); });
    const at = t.page.url();
    await t.page.goto('about:blank'); t.behave.offline = false;
    if (answer === 'theirs') t.stored.caption_status = 'Kasper Approval';
    await t.page.goto(at, { waitUntil: 'domcontentloaded' }); await t.page.waitForFunction(() => typeof calState === 'object'); await t.ready();
    expect(await until(t.question), name + ': the page asks before setting an older one');
    const asked = await t.question();
    expect(/Tweaks Needed/.test(asked) && /caption status/.test(asked) && (answer === 'mine' ? /In Progress/ : /Kasper Approval/).test(asked), name + ': and says what it is now (' + asked + ')');
    expect(!t.writes.length, name + ': nothing is written before the answer');
    await t.page.locator(button).click();
    const want = answer === 'mine' ? 'Tweaks Needed' : 'Kasper Approval';
    expect(await until(async () => t.stored.caption_status === want && !await t.kept()), name + ': the answer is done (' + t.stored.caption_status + ')');
    await t.done(name);
  });
  runs.push(async () => {
    const t = await start('cal', { caption: 'Some words' });
    t.behave.refuse = true;
    await pick(t, 'Tweaks Needed', 'caption');
    expect(await until(async () => !await t.kept()), 'T9: a status the server refused does not wait here');
    t.behave.refuse = false;
    await t.refresh(); await sleep(900);
    expect(!t.writes.length && !await t.question(), 'T9: and is not tried again by itself');
    // Landed, then moved on by somebody else, without this page hearing of either.
    t.behave.silent = true;
    await pick(t, 'Tweaks Needed', 'caption');
    await until(() => t.stored.caption_status === 'Tweaks Needed');
    t.behave.silent = false;
    t.stored.caption_status = 'Approved';
    const n = t.writes.length;
    await t.refresh(); await sleep(900);
    expect(t.stored.caption_status === 'Approved' && t.writes.length === n && !await t.question() && !await t.kept(), 'T9: one that landed and moved on is left alone (' + t.stored.caption_status + ')');
    await t.done('T9 (refused)');
  });

  try {
    const only = process.env.ONLY ? runs.filter((_, i) => process.env.ONLY.split(',').includes(String(i))) : runs;
    const next = async () => { for (let run; (run = only.shift());) { try { await run(); } catch (e) { expect(false, 'a check stopped: ' + String(e.message || e).split('\n').slice(0, 3).join(' ')); } } };
    await Promise.all([next(), next(), next(), next()]);
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error('\n' + failures.length + ' failed'); process.exit(1); }
  console.log('\nall good');
})();
