'use strict';
/*
 * SAMPLES IN THE CALENDAR (repairs, samples-in-the-calendar), in a real browser with every backend call answered
 * here. Fixture names only.
 *
 *   C  Create Post: "This is a sample" is there with the switch only; ticked, the words, the task names, the batch name and
 *      the calendar card all say sample, and it survives a refresh. Unticked, nothing about a create changes.
 *   K  The card: "Sample" where the day was, no caption, no Scheduled or Posted, both parts at once in Set all; made into a
 *      post and back; a post already booked, or one nobody could check, cannot become one; a refresh keeps the press; it stands on the Sheet in every month until approved, never on Month or Week, never in the Post page's list.
 *   R  The client reviews it as a post and is told that nothing gets posted.
 *   S  The Samples page's + points to the calendar, with the switch only.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffIdentity, markProductionWriteMocked } = require('../qa/staff-gate-seed.js');
const F = require('./fixtures/review-stage-fixture.js');

const SHOTS = process.env.SAMPLES_SHOTS || '';
const ADMIN = { id: 'qa_admin', name: 'QA Admin', role: 'admin', team: null };
const NAME = 'Fixture client', SLUG = 'fixtureclient', CLOCK = '2026-12-02T15:00:00.000Z';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(check, ms = 8000) { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await check()) return true; return false; }
async function shot(page, name) { if (SHOTS) { require('fs').mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: SHOTS + '/' + name + '.png' }); } }

async function creator(browser, origin, on, surface, closed) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', deviceScaleFactor: SHOTS ? 2 : 1 });
  const creates = [], cards = [], errors = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const r = route.request(), u = new URL(r.url()), p = u.pathname;
    const json = (body, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) }).catch(() => {});
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (/key-verify/.test(p)) return json({ ok: true, role: 'admin', member: ADMIN });
    if (p === '/rest/v1/team_members') return json([{ ...ADMIN, active: true }, { id: 'ed_a', name: 'Editor One', role: 'creative', team: 'video', active: true }]);
    if (p === '/rest/v1/clients') return json([{ slug: SLUG, display_name: NAME, active: true, kind: 'video' }]);
    if (p === '/rest/v1/syncview_runtime_flags') {
      const raw = u.searchParams.get('key') || '';
      const keys = /^in\.\(/.test(raw) ? raw.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') : [raw.replace(/^eq\./, '')];
      return json(keys.map(k => ({ key: k, value: k === 'prod_authority' ? { video: 'syncview', graphics: 'syncview' }
        : k === 'native_intake_epochs' ? { video: { enabled: true, epoch: 'e1' }, graphics: { enabled: true, epoch: 'e1' } }
          : k === 'calendar_samples' ? { staff: on ? [ADMIN.id] : ['someone-else'], ...(closed ? { old_page_closed: true } : {}) }
            : /_clients$/.test(k) ? { clients: [SLUG] } : { enabled: false } })));
    }
    if (/production-write/.test(p) && r.method() === 'POST') {
      const body = JSON.parse(r.postData() || '{}');
      if (body.operation !== 'intake_create') return json({ ok: true });
      creates.push(body);
      return json({ ok: true, native_committed: true, mirror_pending: false, batch: { id: 'b_' + body.request_id, updated_at: CLOCK },
        items: body.items.map((i, n) => ({ item_index: n, id: 'del_' + body.request_id + '_' + n, team: i.team, card_id: i.card_id, video_number: i.videoNumber,
          status: 'todo', linear_issue_url: '', title: 'Video ' + i.videoNumber + (i.name ? ' \u00b7 ' + i.name : '') })) });
    }
    if (/\/functions\/v1\/(calendar-upsert|calendar-card-write)$/.test(p)) { const post = JSON.parse(r.postData() || '{}').post || {}; cards.push({ fn: p.split('/').pop(), ...post }); return json({ ok: true, post: { updated_at: CLOCK, ...post } }); }
    if (/\/rest\/v1\/rpc\//.test(p)) return json([]);
    return json(/\/rest\/v1\//.test(p) ? [] : {});
  });
  markProductionWriteMocked(ctx);
  await seedStaffIdentity(ctx, ADMIN);
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(String(e.message || e).slice(0, 200)));
  const load = async () => {
    await page.goto(`${origin}/index.html?v=${surface === 'sxr' ? 'sample-reviews&sxr=1' : 'calendar'}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof _calOpenNativePost === 'function' && typeof _syncviewStaffIdentityVerified !== 'undefined', null, { timeout: 30000 });
    await page.evaluate(([surface, name]) => {
      _syncviewStaffIdentityVerified = true;
      if (surface === 'sxr') { _sxrSavePins([name]); sxrState.client = name; navTo('sample-reviews'); } else { _calSavePins([name]); calState.client = name; navTo('calendar'); }
    }, [surface, NAME]);
    await page.evaluate(() => svRsFlagsReady());
  };
  await load();
  return { ctx, page, creates, cards, errors, load, open: async () => {
    await page.evaluate(([name, slug]) => { _calOpenNativePost(name, slug, 'calendar'); }, [NAME, SLUG]);
    await page.waitForSelector('#calNativePostCreate:not([disabled])', { timeout: 15000 });
    await page.waitForFunction(() => _calNativePostState.videoEditorStatus !== 'loading', null, { timeout: 15000 });
  } };
}
const words = t => t.page.locator('#calNativePostOverlay').innerText();

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    console.log('--- C: Create Post ---');
    {
      const t = await creator(browser, origin, true);
      await t.open();
      await t.page.locator('#calNativeSample').check();
      const said = await words(t);
      expect(/Create sample/i.test(said) && /How many samples/i.test(said) && /Sample name/i.test(said), 'C1: ticked, the window speaks of samples');
      await t.page.fill('#calNativePostCount', '2');
      await t.page.waitForFunction(() => document.querySelectorAll('.cal-native-name-input').length === 2);
      await t.page.locator('.cal-native-name-input').nth(0).fill('Soft light');
      await shot(t.page, 'create');
      await t.load(); await t.open();
      expect(await t.page.locator('#calNativeSample').isChecked() && await t.page.locator('.cal-native-name-input').nth(0).inputValue() === 'Soft light', 'C2: after a refresh it is still a sample, with its name (' + await t.page.evaluate(() => JSON.stringify([_calNativePostState.sample, _calNativePostState.postNames, document.querySelector('#calNativeSample')?.checked, [...document.querySelectorAll('.cal-native-name-input')].map(i => i.value)])) + ')');
      await t.page.click('#calNativePostCreate');
      expect(await until(() => t.cards.length >= 2, 15000), 'C3: two cards are saved (' + t.cards.length + ')');
      const names = [...new Set((t.creates[0] || { items: [] }).items.map(i => i.name))];
      expect(names.join('|') === 'Sample: Soft light|Sample', 'C3: the tasks are called samples (' + names.join('|') + ')');
      expect(/Samples/.test(JSON.stringify(t.creates[0].batch_title || t.creates[0].batch || t.creates[0])), 'C3: and so is the batch');
      expect(t.cards.every(c => c.fn === 'calendar-card-write' && c.sample === '1' && c.caption_status === 'N/A' && !c.scheduled_date), 'C3: the cards are marked from their first save, with no caption step (' + JSON.stringify(t.cards.map(c => [c.fn, c.name, c.sample, c.caption_status])) + ')');
      // The cards are counted when they arrive; the window closes a moment later, and a busy one ignores another open.
      await t.page.waitForSelector('#calNativePostOverlay', { state: 'detached', timeout: 15000 });
      await t.open();
      expect(!await t.page.locator('#calNativeSample').isChecked(), 'C4: the next post is a post again');
      expect(!t.errors.length, 'C: no page errors ' + t.errors.join(' | '));
      await t.ctx.close();
    }
    {
      const t = await creator(browser, origin, true);
      await t.open();
      const look = () => t.page.evaluate(() => { const box = document.getElementById('calNativeSample'), track = document.querySelector('.cal-native-sample-track'); return [getComputedStyle(box).opacity, track && track.offsetWidth, getComputedStyle(track, '::after').left]; });
      const before = await look();
      await t.page.locator('.cal-native-sample-words').click({ force: true });
      await t.page.waitForFunction(() => getComputedStyle(document.querySelector('.cal-native-sample-track'), '::after').left === '18px', null, { timeout: 5000 }).catch(() => {});
      const after = await look();
      expect(before[0] === '0' && before[1] === 36 && before[2] === '2px' && after[2] === '18px' && await t.page.locator('#calNativeSample').isChecked(), 'C5: it is a switch, not the browser’s own box, and pressing its row moves it (' + JSON.stringify([before, after]) + ')');
      const plain = await t.page.evaluate(() => { const i = document.createElement('input'); i.type = 'checkbox'; document.body.append(i); const c = getComputedStyle(i); const r = [c.appearance, c.width]; i.remove(); return r; });
      expect(plain.join() === 'none,16px', 'C5: a plain tick box anywhere is drawn by SyncView (' + plain + ')');
      await t.page.locator('.cal-native-sample-words').click({ force: true });
      await t.page.locator('.cal-native-name-input').first().fill('A post');
      await t.page.click('#calNativePostCreate');
      await until(() => t.cards.length >= 1, 15000);
      expect(t.cards.length && t.cards.every(c => !('sample' in c) && c.caption_status === 'In Progress') && t.creates[0].items.every(i => i.name === 'A post'), 'C5: not ticked, a post is made as before (' + JSON.stringify([t.cards, t.creates[0].items.map(i => i.name)]) + ')');
      await t.ctx.close();
      const off = await creator(browser, origin, false);
      await off.open();
      expect(await off.page.locator('#calNativeSample').count() === 0, 'C6: without the switch there is nothing to tick');
      await off.ctx.close();
    }
    console.log('--- K: the card ---');
    const card = (id, extra) => ({ id, client: F.SLUG, name: id, status: 'For SMM Approval', order_index: 1, updated_at: '2026-10-10T12:00:00.000Z', scheduled_date: '', video_status: 'For SMM Approval', graphic_status: 'For SMM Approval', caption_status: 'N/A', title_status: '',
      asset_url: F.FRAME, thumbnail_url: '', caption: '', cta: '', platforms: 'instagram', platform: 'instagram', video_deliverable_id: 'dv_' + id, graphic_deliverable_id: 'dg_' + id, video_tweaks: '[]', graphic_tweaks: '[]', caption_tweaks: '[]', title_tweaks: '[]', comments: [], graphic_comments: [], caption_comments: [], ...extra });
    const fresh = extra => ({ cards: extra, upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 });
    const flags = { calendar_samples: { staff: [F.STAFF.id] }, calendar_card_write_clients: { all: true }, trial_reels_pages: { all: true }, trial_versions_v2: { all: true } };
    {
      const now = new Date(), month = now.toISOString().slice(0, 7);
      const state = fresh([card('sm1', { name: 'Sample: soft light', sample: '1' }), card('sm2', { name: 'Sample: done', sample: '1', status: 'Approved', video_status: 'Approved', graphic_status: 'Approved', order_index: 2 }),
        card('po1', { name: 'A dated post', scheduled_date: month + '-15', caption: 'Words', caption_status: 'In Progress', order_index: 3 }), card('po2', { name: 'An undated post', caption_status: 'Approved', status: 'Approved', video_status: 'Approved', graphic_status: 'Approved', order_index: 4 })]);
      const t = await F.open(browser, origin, { stage: 'smm', staff: F.STAFF, state, flagValues: flags, creates: true, width: 1600, context: { deviceScaleFactor: SHOTS ? 2 : 1 } });
      const page = t.page;
      let booked = {};   // what the Post page's queues say; null: they cannot be read
      await t.ctx.route(/functions\/v1\/instagram-upload/, r => (r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: CORS })
        : r.fulfill({ status: booked ? 200 : 503, contentType: 'application/json', headers: CORS, body: JSON.stringify(booked ? { ok: true, cards: booked } : { ok: false }) })));
      const load = async () => {
      await page.goto(origin + '/index.html?v=calendar', { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
      await page.evaluate(name => { _syncviewStaffIdentityVerified = true; _calSavePins([name]); calState.client = name; navTo('calendar'); }, F.CLIENT);
      await page.waitForFunction(() => !calState.loading && (calState.posts || []).length > 0, null, { timeout: 30000 });
      await page.evaluate(() => svRsFlagsReady());
      };
      await load();
      const on = async (view, month) => { await page.evaluate(([v, m]) => { if (m) calState.monthFilter = m; onCalViewChange(v); _calRenderBody(); }, [view, month]); await sleep(700); };
      const sheet = () => page.evaluate(() => [...document.querySelectorAll('#calStrip .cal-card[data-pid]')].map(c => c.dataset.pid).filter(x => /^(sm|po)/.test(x)).join());
      await on('organizer', month);
      expect(await sheet() === 'sm1,po1', 'K1: a sample that is not approved stands on the Sheet in the month on screen (' + await sheet() + ')');
      await on('organizer', 'all');
      expect(await sheet() === 'sm1,sm2,po1,po2', 'K1: all months shows both (' + await sheet() + ')');
      const el = page.locator('.cal-card[data-pid="sm1"]');
      const text = await el.innerText();
      expect(/Sample/.test(await el.locator('.cal-sample-chip').innerText()) && !/Add date/.test(text), 'K2: it says Sample where the day was');
      expect(!/caption/i.test(text) && !/call to action/i.test(text) && await el.locator('.cal-capblock, .cal-fld-cta').count() === 0, 'K2: no caption and no call to action (' + text.replace(/\n+/g, ' | ').slice(0, 300) + ')');
      expect(await el.locator('.trl-tab-add').count() === 0, 'K2: and no trial to add');
      const h = await page.evaluate(() => ['sm1', 'po1'].map(id => Math.round(document.querySelector(`.cal-card[data-pid="${id}"]`).getBoundingClientRect().height)));
      expect(h[0] <= h[1], 'K2: it is no taller than a post (' + h + ')');
      await shot(page, 'sheet');
      const menu = async () => { const x = await page.locator('.cal-fld-status-menu').innerText(); await page.keyboard.press('Escape'); await sleep(150); return x; };
      await el.locator('.cal-fld-substatus-wrap[data-substatus-comp="video"] button, .cal-fld-substatus-trigger').first().click();
      const m = await menu();
      expect(/approved/i.test(m) && !/scheduled|posted/i.test(m), 'K3: a part of it is never Scheduled or Posted (' + m.replace(/\n+/g, ',') + ')');
      await page.evaluate(() => _calSetAllStatus('sm1', 'Posted')); await sleep(300);
      expect(state.cards[0].video_status === 'For SMM Approval' && !/Posted/.test(await el.innerText()), 'K3: not from Set all either');
      await page.evaluate(() => { try { dismissConfirm(); } catch (e) {} document.querySelectorAll('.overlay.active,.notify-overlay.active').forEach(x => x.classList.remove('active')); });

      for (const view of ['month', 'week']) { await on(view, month); const b = await page.locator('#calView').innerText(); expect(!/Sample: /.test(b), 'K4: ' + view + ' holds no sample'); }
      await on('organizer', month);
      await el.locator('.cal-sample-chip').click();
      await page.locator('#confirmTitle', { hasText: 'Make this a normal post?' }).waitFor({ timeout: 5000 }); await sleep(300); await shot(page, 'to-post');
      await page.click('#confirmYes');
      expect(await until(() => state.cards[0].sample === ''), 'K5: pressed, it becomes a post');
      expect(state.cards[0].caption_status === 'In Progress' && await until(async () => /Add date/.test(await el.innerText())) && await el.locator('.cal-capblock').count() === 1, 'K5: with a day to set and a caption');
      expect(/sm1/.test(await sheet()), 'K5: and it stays in sight in the month on screen, though it has no day (' + await sheet() + ')');
      const po = () => state.cards.find(c => c.id === 'po1');
      const title = page.locator('#confirmTitle'), toSample = async () => {
        await page.locator('.cal-card[data-pid="po1"] [data-date-display="po1"]').click();
        await page.locator('[data-dp-act="sample"]').click();
        await title.filter({ hasText: 'Make this a sample?' }).waitFor({ timeout: 5000 });
      };
      const shut = async () => { await page.evaluate(() => { try { dismissConfirm(); } catch (e) {} document.querySelectorAll('.overlay.active,.notify-overlay.active').forEach(x => x.classList.remove('active')); }); await sleep(200); };
      booked = null; await toSample(); await page.click('#confirmYes');
      expect(await until(async () => /Nothing was changed/.test(await title.innerText())) && !po().sample && po().scheduled_date, 'K6: when the booked posts cannot be read, nothing changes');
      await shut();
      booked = { po1: [{ name: 'instagram', side: 'instagram', id: 'ig1', status: 'scheduled', due: new Date(Date.now() + 864e5).toISOString(), made: new Date().toISOString(), tz: 'UTC' }] };
      await toSample(); await page.click('#confirmYes');
      expect(await until(async () => /cannot be a sample/.test(await title.innerText())) && !po().sample && po().scheduled_date, 'K6: a post booked meanwhile stays a post');
      await shut(); booked = {}; await page.evaluate(s => svCardPostsFresh(s).then(() => _calRenderBody()), F.SLUG);
      await page.locator('.cal-card[data-pid="po1"] [data-date-display="po1"]').click();
      await page.locator('[data-dp-act="sample"]').waitFor(); await shot(page, 'to-sample');
      await page.locator('[data-dp-act="sample"]').click();
      state.writeOffline = true; const tries = state.writeAttempts;
      await page.click('#confirmYes');
      await until(() => state.writeAttempts > tries);
      expect(!po().sample, 'K6: the save has not landed');
      state.writeOffline = false; await load(); await on('organizer', 'all');
      expect(await until(() => po().sample === '1'), 'K6: a post is made a sample under its day, and a refresh before the save landed does not lose it');
      expect(await until(() => po().scheduled_date === '' && po().caption_status === 'N/A') && po().caption === 'Words', 'K6: it loses its day, not its words');
      await page.evaluate(() => { calState.posts.find(p => p.id === 'po2').video_status = 'Posted'; _calSampleAsk('po2', true); }); await sleep(200);
      expect(!state.cards.find(c => c.id === 'po2').sample && /cannot be a sample/.test(await page.locator('#confirmTitle').innerText()), 'K6: a post that is out cannot be one');
      expect(!t.errors.length, 'K: no page errors ' + t.errors.join(' | '));
      await t.ctx.close();
    }
    console.log('--- R: the client ---');
    {
      const W = 'Client Approval';
      const state = fresh([card('sm1', { name: 'Sample: soft light', sample: '1', status: W, video_status: W, graphic_status: W, thumbnail_url: 'https://media.fixture.test/a.png' })]);
      const t = await F.open(browser, origin, { stage: 'client', flags: 'on', polish: true, state, flagValues: flags, creates: true, context: { deviceScaleFactor: SHOTS ? 2 : 1 } });
      await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: F.CLIENT, v: 'calendar', t: F.TOKEN }), { waitUntil: 'domcontentloaded' });
      const said = () => t.page.evaluate(() => { const h = document.getElementById('svReviewStage'); return h && h.shadowRoot ? h.shadowRoot.textContent : ''; });
      expect(await until(async () => /nothing gets posted/.test(await said()), 20000), 'R1: the client is told that nothing gets posted');
      expect(!/on to be posted/.test(await said()), 'R1: and never that approving posts it');
      await sleep(800); await shot(t.page, 'client');
      const foot = await t.page.evaluate(() => { const p = Object.assign({}, calState.posts[0], { caption: 'Words', caption_status: 'Approved' }); return [_calClientCompPillsHtml(p), _calClientCompPillsHtml(Object.assign({}, p, { sample: '' }))].map(h => /caption/i.test(h)); });
      expect(!foot[0] && foot[1], 'R2: a sample says nothing about a caption, a post still does ' + foot);
      expect(!t.errors.length, 'R: no page errors ' + t.errors.join(' | '));
      await t.ctx.close();
    }
    console.log('--- S: the Samples page ---');
    for (const on of [true, false]) {
      const t = await creator(browser, origin, on, 'sxr');
      await t.page.evaluate(() => { addSxrBlankCard(); });
      const asked = await until(() => t.page.locator('#confirmOverlay.active').count(), on ? 5000 : 1500);
      expect(!!asked === on, on ? 'S1: its + says that samples are made in the calendar' : 'S2: without the switch it makes samples as before');
      if (on) { await t.page.click('#confirmYes'); expect(await until(() => t.page.evaluate(n => currentNav === 'calendar' && calState.client === n, NAME)), 'S1: and opens that client\u2019s calendar'); }
      expect(!t.errors.length, 'S: no page errors ' + t.errors.join(' | '));
      await t.ctx.close();
    }
    console.log('--- C: the old Samples page is closed ---');
    for (const closed of [true, false]) {
      const t = await creator(browser, origin, true, 'cal', closed);
      const tab = () => t.page.evaluate(() => getComputedStyle(document.getElementById('navSxr')).display !== 'none');
      expect(await until(async () => await tab() !== closed), closed ? 'C1: the Samples tab is gone' : 'C2: without it the tab stays');
      if (closed) {
        await t.load();
        expect(!await tab(), 'C1: and is not there after a reload either');
        await t.page.evaluate(name => { sxrState.client = name; navTo('sample-reviews'); }, NAME);
        expect(await until(() => t.page.evaluate(() => /Samples are in the calendar now/.test(document.body.innerText))), 'C1: its address says where samples are');
      }
      expect(!t.errors.length, 'C: no page errors ' + t.errors.join(' | '));
      await t.ctx.close();
    }
    for (const closed of [true, false]) {
      const state = fresh([card('sm1', { name: 'Sample: soft light', sample: '1', status: 'Client Approval', video_status: 'Client Approval', graphic_status: 'Client Approval' })]);
      const t = await F.open(browser, origin, { stage: 'client', flags: 'on', polish: true, state, flagValues: { ...flags, calendar_samples: { all: true, ...(closed ? { old_page_closed: true } : {}) } }, creates: true });
      await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: F.CLIENT, v: 'samples', t: F.TOKEN }), { waitUntil: 'domcontentloaded' });
      const said = () => t.page.evaluate(() => { const h = document.getElementById('svReviewStage'); return h && h.shadowRoot ? h.shadowRoot.textContent : ''; }).catch(() => '');
      if (closed) expect(await until(async () => /nothing gets posted/.test(await said()), 20000) && /[?&]v=calendar/.test(t.page.url()) && !/sxr=/.test(t.page.url()), 'C3: an old samples link opens the client\u2019s calendar on the sample');
      else expect(await until(() => /v=sample-reviews/.test(t.page.url())) && !/nothing gets posted/.test(await said()), 'C4: without it the old link opens as before');
      expect(!t.errors.length, 'C: no page errors ' + t.errors.join(' | '));
      await t.ctx.close();
    }
  } finally { await browser.close(); server.close(); }
  console.log(failures.length ? '\n' + failures.length + ' FAILED\n' + failures.join('\n') : '\nAll passed');
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
