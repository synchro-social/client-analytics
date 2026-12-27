'use strict';
/*
 * Create Post keeps what was typed until it is made, and not a moment longer (23 Dec 2026), in a real browser with every
 * backend call answered here. Fixture names only.
 *
 *   C1  Create is pressed and the page refreshed while it works. The posts are made; opened again, the window is empty, so a
 *       second press cannot make them twice. On the Calendar and in Samples.
 *   C2  The same, and the window is opened again before the answer: the names are not offered beside the saved post's box.
 *   C3  Names typed after that press are other work: they stay.
 *   C4  Closed and opened again, or refreshed, before Create: the names are back, and so is who does the work ("Not
 *       assigned", "Me, with Claude", an editor picked by hand). Discard takes both away. A create sends what is shown.
 *   C5  A create that was refused keeps the names.
 *   C7  The answer is lost and the app sends it again by itself: the open window says it went through, and pressing Create
 *       again on the same post does not make it twice. A changed one is a new post. On the Calendar and in Samples.
 *   C8  What it makes ("Thumbnail only") and the earlier batch it goes to come back with the names, and the create sends them.
 *       A press on another choice while the batches are still being read does not lose the batch. Discard takes both away.
 *   C9  Two tabs, one client: Create in one tab leaves the names and the batch description being typed in the other.
 *   C10 Two tabs: a post saved in this browser is finished, or thrown away, in one. Its box leaves the other too.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffIdentity, markProductionWriteMocked } = require('../qa/staff-gate-seed.js');

const ADMIN = { id: 'qa_admin', name: 'QA Admin', role: 'admin', team: null };
const NAME = 'Fixture client', SLUG = 'fixtureclient', CLOCK = '2026-12-02T15:00:00.000Z';
const BATCHES = ['b_new', 'b_old'].map((id, i) => ({ id, client_slug: SLUG, team: null, name: 'Batch ' + id, status: 'active', purpose: 'calendar', created_at: `2026-12-0${2 - i}T10:00:00.000Z`, updated_at: CLOCK, linear_parent_ids: null }));
const EDITORS = [{ id: 'ed_a', name: 'Editor One', role: 'creative', team: 'video', active: true }, { id: 'ed_b', name: 'Editor Two', role: 'creative', team: 'video', active: true }];
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(check, ms = 8000) { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await check()) return true; return false; }

async function start(browser, origin, surface) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  const behave = {}, creates = [], made = new Map(), pageErrors = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const r = route.request(), u = new URL(r.url()), p = u.pathname, sp = u.searchParams;
    const json = (body, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) }).catch(() => {});
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (/key-verify/.test(p)) return json({ ok: true, role: 'admin', member: ADMIN });
    if (p === '/rest/v1/team_members') return json([{ ...ADMIN, active: true }, ...EDITORS]);
    if (p === '/rest/v1/clients') return json([{ slug: SLUG, display_name: NAME, active: true, kind: 'video' }]);
    if (p === '/rest/v1/syncview_runtime_flags') {
      const raw = sp.get('key') || '';
      const keys = /^in\.\(/.test(raw) ? raw.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') : [raw.replace(/^eq\./, '')];
      return json(keys.filter(k => k !== 'calendar_card_write_clients').map(k => ({ key: k, value: k === 'prod_authority' ? { video: 'syncview', graphics: 'syncview' }
        : k === 'native_intake_epochs' ? { video: { enabled: true, epoch: 'e1' }, graphics: { enabled: true, epoch: 'e1' } }
          : /_clients$/.test(k) ? { clients: [SLUG] } : { enabled: false } })));
    }
    if (p === '/rest/v1/batches' && behave.batches) { if (behave.batchesHeld) await behave.batchesHeld; return json(BATCHES); }
    if (/production-write/.test(p) && r.method() === 'POST') {
      const body = JSON.parse(r.postData() || '{}');
      if (body.operation !== 'intake_create') return json({ ok: true });
      creates.push(body);
      if (behave.lost) { made.set(body.request_id, 1); return route.abort('connectionreset'); }   // it arrived, its answer did not
      if (behave.refuse) return json({ ok: false, error: 'test_refused' }, 400);
      // The same request is the same posts, however often it is sent: the ids come from it.
      made.set(body.request_id, body.items.map(i => i.card_id));
      if (behave.hold) await behave.hold;
      return json({ ok: true, native_committed: true, mirror_pending: false, batch: { id: 'b_' + body.request_id, updated_at: CLOCK },
        items: body.items.map((i, n) => ({ item_index: n, id: 'del_' + body.request_id + '_' + n, team: i.team, card_id: i.card_id, video_number: i.videoNumber,
          status: 'todo', linear_issue_url: '', title: 'Video ' + i.videoNumber + (i.name ? ' \u00b7 ' + i.name : '') })) });
    }
    if (/-upsert$/.test(p)) { const body = JSON.parse(r.postData() || '{}'); const row = Object.assign({ updated_at: CLOCK }, body.post || body.sample); return json({ ok: true, post: row, sample: row }); }
    if (/\/rest\/v1\/rpc\//.test(p)) return json([]);
    return json(/\/rest\/v1\//.test(p) ? [] : {});
  });
  markProductionWriteMocked(ctx);
  await seedStaffIdentity(ctx, ADMIN);
  let page = await ctx.newPage();
  page.on('pageerror', e => pageErrors.push(String(e.message || e).slice(0, 200)));
  const view = surface === 'sxr' ? 'sample-reviews&sxr=1' : 'calendar';
  const show = async () => {
    await page.waitForFunction(() => typeof _calOpenNativePost === 'function' && typeof _syncviewStaffIdentityVerified !== 'undefined', null, { timeout: 30000 });
    await page.evaluate(([surface, name]) => {
      _syncviewStaffIdentityVerified = true;
      if (surface === 'sxr') { _sxrSavePins([name]); sxrState.client = name; navTo('sample-reviews'); } else { _calSavePins([name]); calState.client = name; navTo('calendar'); }
    }, [surface, NAME]);
  };
  const t = {
    get page() { return page; }, set page(next) { page = next; }, ctx, behave, creates, made, pageErrors,
    async load() { await page.goto(`${origin}/index.html?v=${view}`, { waitUntil: 'domcontentloaded' }); await show(); },
    async open() {
      await page.evaluate(([name, slug, surface]) => { _calOpenNativePost(name, slug, surface); }, [NAME, SLUG, surface]);
      await page.waitForSelector('#calNativePostCreate:not([disabled])', { timeout: 15000 });
      await page.waitForFunction(() => _calNativePostState.videoEditorStatus !== 'loading', null, { timeout: 15000 });
    },
    close: () => page.evaluate(() => _calCloseNativePost(true)),
    async name(...names) {
      if (names.length > 1) { await page.fill('#calNativePostCount', String(names.length)); await page.waitForFunction(n => document.querySelectorAll('.cal-native-name-input').length === n, names.length); }
      for (let i = 0; i < names.length; i++) await page.locator('.cal-native-name-input').nth(i).fill(names[i]);
    },
    names: () => page.evaluate(() => [...document.querySelectorAll('.cal-native-name-input')].map(i => i.value)),
    who: team => page.evaluate(team => document.querySelector(`input[name="calNativeWho-${team}"]:checked`)?.value || '', team),
    pick: (team, who) => page.locator(`input[name="calNativeWho-${team}"][value="${who}"]`).check({ force: true }),
    restored: async () => /Restored your unsaved text/.test(await page.locator('#calNativePostOverlay .cal-native-name-row').innerText()),
    waiting: () => page.evaluate(() => !!_linearIntakeRead()),
    async done(name) { expect(!pageErrors.length, name + ': no page errors (' + pageErrors.join(' | ') + ')'); await ctx.close(); },
  };
  await t.load();
  return t;
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const runs = [];
  for (const surface of ['calendar', 'sxr']) runs.push(async () => {
    const t = await start(browser, origin, surface), at = 'C1 ' + surface;
    await t.open(); await t.name('Alpha hook', 'Beta hook');
    let go; t.behave.hold = new Promise(done => { go = done; });
    await t.page.click('#calNativePostCreate');
    expect(await until(() => t.creates.length === 1), at + ': the create is on its way');
    await t.load();   // refreshed while it works; the server has it
    await t.open();
    expect((await t.names()).every(n => !n) && !await t.restored(), 'C2 ' + surface + ': opened before the answer, the names are not offered beside the saved post (' + (await t.names()).join('|') + ')');
    expect(/is saved in this browser/.test(await t.page.locator('#calNativeSavedSlot').innerText()), 'C2 ' + surface + ': the saved post is');
    t.behave.hold = null; go();
    expect(await until(async () => !await t.waiting(), 15000), at + ': the refreshed page finishes it');
    expect(await until(async () => !(await t.page.locator('#calNativeSavedSlot').innerText()).trim()), at + ': and the open window stops offering it');
    await t.load(); await t.open();
    expect((await t.names()).every(n => !n) && !await t.restored(), at + ': opened again, nothing is offered a second time (' + (await t.names()).join('|') + ')');
    expect(t.made.size === 1, at + ': one create in all (' + t.made.size + ')');
    await t.done(at);
  });
  runs.push(async () => {
    const t = await start(browser, origin, 'calendar');
    await t.open(); await t.name('Alpha hook');
    let go; t.behave.hold = new Promise(done => { go = done; });
    await t.page.click('#calNativePostCreate');
    await until(() => t.creates.length === 1);
    await t.load(); await t.open(); await t.name('Gamma hook');
    t.behave.hold = null; go();
    await until(async () => !await t.waiting(), 15000);
    await t.close(); await t.open();
    expect((await t.names())[0] === 'Gamma hook', 'C3: a name typed since then stays (' + await t.names() + ')');
    await t.done('C3');
  });
  runs.push(async () => {
    const t = await start(browser, origin, 'calendar');
    await t.open(); await t.name('Alpha hook');
    const usual = await t.who('video');
    await t.pick('video', 'none'); await t.pick('graphics', 'none');
    await t.close(); await t.open();
    expect((await t.names())[0] === 'Alpha hook' && await t.who('video') === 'none' && await t.who('graphics') === 'none', 'C4: closed and opened, "Not assigned" is still chosen (' + await t.who('video') + ', ' + await t.who('graphics') + ')');
    await t.load(); await t.open();
    expect(await t.who('video') === 'none' && await t.who('graphics') === 'none', 'C4: after a refresh too (' + await t.who('video') + ', ' + await t.who('graphics') + ')');
    await t.pick('graphics', 'self'); await t.load(); await t.open();
    expect(await t.who('graphics') === 'self' && await t.who('video') === 'none', 'C4: and "Me, with Claude"');
    await t.page.locator('#calNativePostOverlay [data-sv-draft-discard]').first().click();
    expect((await t.names()).every(n => !n) && await t.who('video') === usual && await t.who('graphics') === 'team', 'C4: Discard takes the names and the choice away');
    await t.close(); await t.open();
    expect(await t.who('video') === usual && !await t.restored(), 'C4: and they do not come back');
    await t.name('Beta hook'); await t.pick('video', 'none'); await t.load(); await t.open();
    await t.page.click('#calNativePostCreate');
    expect(await until(() => t.creates.length === 1), 'C4: created after a refresh');
    const video = t.creates[0].items.find(i => i.team === 'video');
    expect(video.unassigned === true && video.name === 'Beta hook', 'C4: the create carries what the window showed');
    expect(await until(() => t.page.evaluate(() => !document.getElementById('calNativePostOverlay')), 15000), 'C4: and it is made');
    // Without its client the card's link to its work counts as another client's: opening Notes took the two SyncLinear buttons away.
    const owner = await t.page.evaluate(() => calState.posts.filter(p => p.video_deliverable_id).map(p => p.client || ''));
    expect(owner.length === 1 && owner[0] === SLUG, 'C4: the new card knows its client (' + owner.join('|') + ')');
    await t.open();
    expect((await t.names()).every(n => !n) && await t.who('video') === usual, 'C4: a made post leaves neither name nor choice behind');
    await t.done('C4');
  });
  runs.push(async () => {
    const t = await start(browser, origin, 'calendar');
    t.behave.refuse = true;
    await t.open(); await t.name('Alpha hook');
    await t.page.click('#calNativePostCreate');
    expect(await until(() => t.page.evaluate(() => document.getElementById('calNativePostError')?.hidden === false)), 'C5: a refused create says so');
    await t.load(); await t.open();
    expect((await t.names())[0] === 'Alpha hook' && await t.restored(), 'C5: and its names are kept (' + await t.names() + ')');
    await t.done('C5');
  });
  for (const surface of ['calendar', 'sxr']) runs.push(async () => {
    const t = await start(browser, origin, surface), at = 'C6 ' + surface;
    const said = () => t.page.evaluate(() => [...document.querySelectorAll('.toast, .sv-toast, [class*="toast"], #confirmOverlay.active')].map(x => x.textContent.trim()).join('|'));
    await t.open();
    expect(await t.page.locator('#calNativePostTitle').innerText() === (surface === 'sxr' ? 'Create Sample' : 'Create Post'), at + ': the window is called what it makes');
    await t.name('Alpha hook', 'x'.repeat(159));
    expect(!/160 letters/.test(await said()), at + ': a name with room left says nothing');
    await t.page.locator('.cal-native-name-input').nth(1).press('End');
    await t.page.keyboard.type('yz');
    expect((await t.names())[1].length === 160 && await until(async () => /160 letters at most/.test(await said())), at + ': a name that is cut at 160 letters says so (' + await said() + ')');
    await t.page.locator('.cal-native-name-input').nth(1).fill('Beta hook');
    await t.page.click('#calNativePostCreate');
    expect(await until(async () => /The 2 videos and their thumbnails are saved/.test(await said()), 15000), at + ': two posts are said as two (' + await said() + ')');
    await t.done(at);
  });
  for (const surface of ['calendar', 'sxr']) for (const then of ['same', 'other']) runs.push(async () => {
    const t = await start(browser, origin, surface), at = 'C7 ' + surface + ', ' + then;
    const open = () => t.page.evaluate(() => !!document.getElementById('calNativePostOverlay'));
    const errorShown = () => t.page.evaluate(() => document.getElementById('calNativePostError')?.hidden === false);
    await t.open(); await t.name('Alpha hook');
    t.behave.lost = true;
    await t.page.click('#calNativePostCreate');
    expect(await until(errorShown), at + ': without an answer the window says it was not created');
    t.behave.lost = false;
    await t.page.evaluate(() => window.dispatchEvent(new Event('online')));
    expect(await until(async () => t.creates.length === 2 && !await t.waiting(), 15000), at + ': it goes again by itself');
    expect(await until(async () => /went through after all/.test(await t.page.locator('#calNativeSavedSlot').innerText())) && !await errorShown(), at + ': and the window says so');
    if (then === 'other') await t.name('Beta hook');
    await t.page.click('#calNativePostCreate');
    expect(await until(async () => !await open(), 15000), at + ': pressing Create again closes the window');
    expect(t.made.size === (then === 'same' ? 1 : 2), at + ': ' + (then === 'same' ? 'the same post is not made twice' : 'another post is made') + ' (' + t.made.size + ')');
    await t.done(at);
  });
  // The same press, finished by another tab: this window heard nothing, and still does not make it twice.
  runs.push(async () => {
    const t = await start(browser, origin, 'calendar'), at = 'C7 another tab';
    await t.open(); await t.name('Alpha hook');
    t.behave.lost = true;
    await t.page.click('#calNativePostCreate');
    await until(() => t.page.evaluate(() => document.getElementById('calNativePostError')?.hidden === false));
    t.behave.lost = false;
    await t.page.evaluate(() => { const id = _linearIntakeRead().payload.request_id; localStorage.removeItem('syncview_native_intake_pending_v1'); localStorage.setItem('syncview_native_intake_arrived_v1', JSON.stringify([id])); });
    await t.page.click('#calNativePostCreate');
    expect(await until(() => t.page.evaluate(() => !document.getElementById('calNativePostOverlay')), 15000) && t.made.size === 1 && t.creates.length === 1, at + ': the same press again sends nothing (' + t.creates.length + ' sent)');
    await t.done(at);
  });
  runs.push(async () => {
    const t = await start(browser, origin, 'calendar');
    const shown = () => t.page.evaluate(() => ({ mode: _calNativePostState.mode, batch: document.querySelector('input[name="calNativeBatchChoice"]:checked')?.value, id: document.getElementById('calNativePrevBatch')?.value || '' }));
    const is = (now, mode, batch, id) => now.mode === mode && now.batch === batch && now.id === id;
    t.behave.batches = true;
    await t.open(); await t.name('Alpha hook');
    await t.page.evaluate(() => _calSetNativePostMode('thumbnail'));
    await t.page.locator('#calNativePrevBatchRadio').check({ force: true });
    await t.page.evaluate(() => { const sel = document.getElementById('calNativePrevBatch'); sel.value = 'b_old'; _calNativePrevBatchPick(sel, true); });
    await t.close(); await t.open();
    let now = await shown();
    expect((await t.names())[0] === 'Alpha hook' && is(now, 'thumbnail', 'batch', 'b_old'), 'C8: closed and opened, it is still a thumbnail for the earlier batch (' + JSON.stringify(now) + ')');
    await t.load();
    let go; t.behave.batchesHeld = new Promise(done => { go = done; });
    await t.page.evaluate(([name, slug]) => { _calOpenNativePost(name, slug, 'calendar'); }, [NAME, SLUG]);
    await t.page.waitForSelector('.cal-native-name-input');
    await t.pick('graphics', 'none');
    expect(await t.page.locator('#calNativePostCreate').isDisabled(), 'C8: Create waits for the batches');
    t.behave.batchesHeld = null; go();
    await t.page.waitForSelector('#calNativePostCreate:not([disabled])');
    now = await shown();
    expect(is(now, 'thumbnail', 'batch', 'b_old') && await t.who('graphics') === 'none', 'C8: after a refresh too, with a press before the batches were there (' + JSON.stringify(now) + ')');
    await t.page.click('#calNativePostCreate');
    expect(await until(() => t.creates.length === 1), 'C8: created');
    const sent = t.creates[0];
    expect(sent.batch_id === 'b_old' && sent.items.length === 1 && sent.items[0].team === 'graphics' && sent.items[0].name === 'Alpha hook', 'C8: one thumbnail in that batch, no video (' + sent.batch_id + ', ' + sent.items.map(i => i.team) + ')');
    await until(() => t.page.evaluate(() => !document.getElementById('calNativePostOverlay')), 15000);
    await t.open();
    expect(is(await shown(), 'both', 'new', '') && !await t.restored(), 'C8: a made post leaves nothing behind');
    await t.name('Beta hook'); await t.page.evaluate(() => _calSetNativePostMode('video')); await t.close(); await t.open();
    expect((await shown()).mode === 'video', 'C8: "Video only" is kept too');
    await t.page.evaluate(() => document.querySelector('#calNativePostOverlay [data-sv-draft-discard]').click());   // the "saved" notice may still be over it
    expect((await shown()).mode === 'both', 'C8: Discard takes it away');
    await t.done('C8');
  });
  runs.push(async () => {
    const t = await start(browser, origin, 'calendar');
    const first = t.page, second = await t.ctx.newPage();
    const words = () => t.page.evaluate(() => _calNativeDescEntry(_calNativePostState, 'new').draft);
    const describe = text => t.page.evaluate(text => { const entry = _calNativeDescEntry(_calNativePostState, 'new'); entry.draft = text; entry.open = true; _calNativeDescKeep(_calNativePostState, 'new', entry); }, text);
    await t.open(); await t.name('Alpha hook'); await describe('First batch words');
    t.page = second; await t.load(); await t.open();
    await t.name('Gamma hook'); await describe('Second batch words');
    t.page = first; await t.page.click('#calNativePostCreate');
    expect(await until(() => t.page.evaluate(() => !document.getElementById('calNativePostOverlay')), 15000) && t.creates[0].items[0].name === 'Alpha hook', 'C9: the first tab makes its own post');
    t.page = second; await t.load(); await t.open();
    expect((await t.names())[0] === 'Gamma hook', 'C9: the names typed in the other tab survive its refresh (' + await t.names() + ')');
    expect(await words() === 'Second batch words', 'C9: and its batch description (' + await words() + ')');
    await t.page.click('#calNativePostCreate');
    await until(() => t.page.evaluate(() => !document.getElementById('calNativePostOverlay')), 15000);
    await t.open();
    expect(t.creates.length === 2 && (await t.names()).every(n => !n) && !await words(), 'C9: made as well, they are not offered again');
    await t.done('C9');
  });
  for (const how of ['sent', 'thrown away']) runs.push(async () => {
    const t = await start(browser, origin, 'calendar'), at = 'C10 ' + how;
    const first = t.page, second = await t.ctx.newPage();
    const box = () => t.page.evaluate(() => document.getElementById('calNativeSavedSlot').innerText.trim());
    await t.open(); await t.name('Alpha hook');
    t.behave.lost = true;
    await t.page.click('#calNativePostCreate');
    await until(() => t.page.evaluate(() => document.getElementById('calNativePostError')?.hidden === false));
    await t.load(); await t.open();
    expect(await until(async () => /is saved in this browser/.test(await box())), at + ': the first tab offers the saved post');
    t.page = second; await t.load(); await t.open();
    expect(await until(async () => /is saved in this browser/.test(await box())), at + ': so does the second');
    t.behave.lost = false;
    second.on('dialog', dialog => dialog.accept());
    await t.page.evaluate(how => { how === 'sent' ? _calNativeSavedSend() : _calNativeSavedDiscard(); }, how);
    expect(await until(async () => !await t.waiting(), 15000), at + ': the second tab settles it');
    t.page = first;
    expect(await until(async () => !await box()), at + ': and the box leaves the first tab (' + await box() + ')');
    await t.done(at);
  });
  try {
    const next = async () => { for (let run; (run = runs.shift());) { try { await run(); } catch (e) { expect(false, 'a check stopped: ' + String(e.message || e).split('\n').slice(0, 3).join(' ')); } } };
    await Promise.all([next(), next(), next(), next()]);
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error('\n' + failures.length + ' failed'); process.exit(1); }
  console.log('\nall good');
})();
