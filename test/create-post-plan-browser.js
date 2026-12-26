'use strict';
/*
 * Create posts from the filming plan (Sidney, 23 Dec 2026; src/index/242-create-post-plan.js.part), in a real browser with
 * every backend call answered here. Fixture names only.
 *
 *   P1  The window opens on the plan's newest part with nothing ticked and nothing to create. A video that has a card is
 *       grey, whatever number its card has. Tick, change a name and a text, create: each post carries the plan's own
 *       number, the name and the text, and the thumbnail's text stays empty for the automatic title.
 *   P2  Another part of the plan, tick all, one part at a time. Added to a batch, the posts count from 1 and the batch
 *       numbers them.
 *   P3  What was ticked and written is there after a refresh, Discard takes it away, and a made post leaves nothing behind.
 *       A look at "Type them" loses nothing either: both halves are kept, and a create drops only the half it made.
 *   P4  A create that never got out is restored with its own names and texts.
 *   P5  No plan, or a plan with no videos: the window as it always was. A plan that can't be opened says so, and trying
 *       again works. Samples never offer the plan.
 *   P7  The Doc is edited meanwhile, with the window open or between two visits: a video that was renamed or renumbered
 *       keeps its tick and its rewritten text, one that is gone stays as it was, and a lost tick is said.
 *   P6  "Type them" is one press away, what was typed there survives, and the choice is remembered.
 *
 * CREATE_POST_PLAN_SHOT_DIR saves screenshots.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffIdentity, markProductionWriteMocked } = require('../qa/staff-gate-seed.js');

const SHOTS = process.env.CREATE_POST_PLAN_SHOT_DIR || '';
const ADMIN = { id: 'qa_admin', name: 'QA Admin', role: 'admin', team: null };
const NAME = 'Fixture client', SLUG = 'fixtureclient', CLOCK = '2026-12-02T15:00:00.000Z';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(check, ms = 8000) { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await check()) return true; return false; }

const DOC = 'https://docs.google.com/document/d/DOC/edit';
const video = (number, name) => ({ number, name, brief: '**Format:** Talking head\n\n**Script:** Text of ' + name + '.' });
const PLAN = { ok: true, url: DOC, tabs: [
  { id: 't.1', title: 'January', url: DOC + '?tab=t.1', videos: [video(1, 'Three signs you are running on empty'), video(2, 'The five minute reset before a hard talk'), video(3, 'Why rest feels like guilt'), video(4, 'My morning, honestly')] },
  { id: 't.2', title: 'December', url: DOC + '?tab=t.2', videos: Array.from({ length: 60 }, (_, i) => video(i + 1, 'December idea ' + 'abcdefghijklmnopqrstuvwxyz'[i % 26] + i)) },
] };
const BATCH = { id: 'batch-1', client_slug: SLUG, team: null, name: 'Fixture batch', status: 'active', purpose: 'production', created_at: CLOCK, updated_at: CLOCK, linear_parent_ids: { video: 'lv', graphics: 'lg' } };

async function start(browser, origin, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: opts.width || 1280, height: 900 }, serviceWorkers: 'block' });
  const behave = { plan: opts.plan === undefined ? PLAN : opts.plan, planStatus: 200 }, creates = [], reads = [], pageErrors = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const r = route.request(), u = new URL(r.url()), p = u.pathname, sp = u.searchParams;
    const json = (body, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) }).catch(() => {});
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (/key-verify/.test(p)) return json({ ok: true, role: 'admin', member: ADMIN });
    if (/filming-plan-tabs/.test(p)) { reads.push({ client: sp.get('videos'), key: !!r.headers()['x-syncview-key'] }); return json(behave.plan, behave.planStatus); }
    if (p === '/rest/v1/team_members') return json([{ ...ADMIN, active: true }]);
    if (p === '/rest/v1/clients') return json([{ slug: SLUG, display_name: NAME, active: true, kind: 'video' }]);
    if (p === '/rest/v1/calendar_posts') return json([{ id: 'c1', client: SLUG, name: 'Video 12: Why rest feels like guilt', status: 'In Progress', order_index: 0, updated_at: CLOCK }]);
    if (p === '/rest/v1/batches') return json(opts.batch ? [BATCH] : []);
    if (p === '/rest/v1/syncview_runtime_flags') {
      const raw = sp.get('key') || '';
      const keys = /^in\.\(/.test(raw) ? raw.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') : [raw.replace(/^eq\./, '')];
      return json(keys.filter(k => k !== 'calendar_card_write_clients').map(k => ({ key: k, value: k === 'prod_authority' ? { video: 'syncview', graphics: 'syncview' }
        : k === 'native_intake_epochs' ? { video: { enabled: true, epoch: 'e1' }, graphics: { enabled: true, epoch: 'e1' } }
          : /_clients$/.test(k) ? { clients: [SLUG] } : { enabled: false } })));
    }
    if (/production-write/.test(p) && r.method() === 'POST') {
      const body = JSON.parse(r.postData() || '{}');
      if (body.operation !== 'intake_create') return json({ ok: true });
      creates.push(body);
      if (behave.down) return route.abort();
      return json({ ok: true, native_committed: true, mirror_pending: false, batch: { id: 'b_' + body.request_id, updated_at: CLOCK },
        items: body.items.map((i, n) => ({ item_index: n, id: 'del_' + body.request_id + '_' + n, team: i.team, card_id: i.card_id, video_number: i.videoNumber,
          status: 'todo', linear_issue_url: '', title: (i.team === 'video' ? 'Video ' : 'Thumbnail ') + i.videoNumber + (i.name ? ' \u2014 ' + i.name : '') })) });
    }
    if (/-upsert$/.test(p)) { const body = JSON.parse(r.postData() || '{}'); const row = Object.assign({ updated_at: CLOCK }, body.post || body.sample); return json({ ok: true, post: row, sample: row }); }
    return json(/\/rest\/v1\//.test(p) ? [] : {});
  });
  markProductionWriteMocked(ctx);
  await seedStaffIdentity(ctx, ADMIN);
  const page = await ctx.newPage();
  page.on('pageerror', e => pageErrors.push(String(e.message || e).slice(0, 200)));
  const t = {
    page, behave, creates, reads,
    async load() {
      await page.goto(`${origin}/index.html?v=calendar`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => typeof _calOpenNativePost === 'function' && typeof _syncviewStaffIdentityVerified !== 'undefined', null, { timeout: 30000 });
      await page.evaluate(name => { _syncviewStaffIdentityVerified = true; _calSavePins([name]); calState.client = name; navTo('calendar'); }, NAME);
      await page.waitForFunction(() => calState.posts.length > 0, null, { timeout: 15000 });
    },
    async open(surface) {
      await page.evaluate(([name, slug, surface]) => { if (surface === 'sxr') sxrState.client = name; _calOpenNativePost(name, slug, surface); }, [NAME, SLUG, surface || 'calendar']);
      await page.waitForFunction(() => { const s = _calNativePostState; return s && s.videoEditorStatus !== 'loading' && !s.batchesPending && !(s.plan && s.plan.status === 'wait'); }, null, { timeout: 15000 });
    },
    close: () => page.evaluate(() => _calCloseNativePost(true)),
    tick: i => page.click('#calPlanTick' + i),
    ticked: () => page.evaluate(() => [...document.querySelectorAll('#calPlanScroll input[type=checkbox]:checked')].map(x => Number(x.id.replace('calPlanTick', '')))),
    button: () => page.evaluate(() => { const b = document.getElementById('calNativePostCreate'); return b.textContent + (b.disabled ? ' (off)' : ''); }),
    onPlan: () => page.evaluate(() => !!document.getElementById('calNativePlanSlot')),
    offered: () => page.evaluate(() => !!document.querySelector('.cal-plan-toggle')),
    text: () => page.locator('#calNativePostOverlay .cal-import-body').innerText(),
    gone: () => until(() => page.evaluate(() => !document.getElementById('calNativePostOverlay')), 15000),
    shot: name => SHOTS ? page.screenshot({ path: SHOTS + '/' + name + '.png' }) : null,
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
  runs.push(async () => {
    const t = await start(browser, origin), p = t.page;
    await t.open();
    expect(await t.onPlan() && t.reads.length === 1 && t.reads[0].client === SLUG && t.reads[0].key, 'P1: the client\'s plan is read once, with the staff key');
    expect((await t.ticked()).length === 0 && await t.button() === 'Create posts (off)', 'P1: nothing is ticked and nothing can be created (' + await t.button() + ')');
    expect(/0 of 4 videos/.test(await t.text()) && /On the calendar/.test(await p.locator('.cal-plan-row.is-taken').innerText()) && await p.locator('.cal-plan-row.is-taken').count() === 1, 'P1: only the video that has a card is grey');
    await t.tick(0); await t.tick(3);
    expect(await t.button() === 'Create 2 posts' && await p.evaluate(() => document.getElementById('calPlanAll').indeterminate), 'P1: the button counts, and the top box is half ticked');
    await p.click('#calPlanOpen1');
    expect(/Video 2 in the filming plan/.test(await p.locator('#calPlanBrief').innerText()) && /Text of The five minute/.test(await p.locator('#calPlanBrief').innerText()), 'P1: opened, it shows what the editor gets');
    await p.fill('#calPlanName', 'The five minute reset');
    expect(await t.button() === 'Create 3 posts', 'P1: a changed video is ticked');
    await p.click('#calPlanBrief'); await p.keyboard.press('Control+End'); await p.keyboard.type(' Keep it short.');
    await t.shot('open');
    await t.tick(3);
    expect(/Keep it short\./.test(await p.locator('#calPlanBrief').innerText()) && await p.inputValue('#calPlanName') === 'The five minute reset', 'P1: another tick leaves the typed words alone');
    await t.tick(3);
    expect(/Video 4\s*— My morning, honestly/.test(await p.locator('#calNativeReceipt').innerText()) && /6 sub-issues/.test(await p.locator('#calNativeReceipt').innerText()), 'P1: "Creates" says the same numbers');
    await p.click('#calNativePostCreate');
    expect(await t.gone(), 'P1: made');
    const items = t.creates[0].items, videos = items.filter(i => i.team === 'video'), thumbs = items.filter(i => i.team === 'graphics');
    expect(JSON.stringify(videos.map(i => [i.videoNumber, i.name])) === JSON.stringify([[1, 'Three signs you are running on empty'], [2, 'The five minute reset'], [4, 'My morning, honestly']]), 'P1: the plan\'s numbers and names (' + JSON.stringify(videos.map(i => [i.videoNumber, i.name])) + ')');
    expect(videos[0].brief === '**Video 1 in the filming plan** [Open](' + DOC + '?tab=t.1)\n\n' + PLAN.tabs[0].videos[0].brief, 'P1: the text of the plan goes to the editor, with a link to it');
    expect(/Keep it short\.$/.test(videos[1].brief), 'P1: with what was added');
    expect(thumbs.length === 3 && thumbs.every(i => i.brief === ''), 'P1: the thumbnail is left for its automatic title');
    await t.open();
    expect((await t.ticked()).length === 0 && !/Restored your unsaved/.test(await t.text()), 'P3: a made post leaves nothing behind');
    expect(await p.locator('.cal-plan-row.is-taken').count() >= 3, 'P1: and its videos are grey now');
    await t.done('P1');
  });
  runs.push(async () => {
    const t = await start(browser, origin, { batch: true }), p = t.page;
    await t.open(); await t.tick(0);
    await p.click('#calPlanTabBtn'); await p.locator('#calPlanTabWrap [role=option]').nth(1).click();
    expect(/0 of 60 videos/.test(await t.text()) && await t.button() === 'Create posts (off)', 'P2: another part of the plan starts empty');
    await p.click('#calPlanAll');
    expect((await t.ticked()).length === 50 && await t.button() === 'Create 50 posts' && await p.locator('#calPlanTick55').isDisabled(), 'P2: tick all stops at what one create can hold');
    await p.click('input[name="calNativeModeChoice"][value="video"]', { force: true });
    expect(!await p.locator('#calPlanTick55').isDisabled(), 'P2: videos alone leave room for more');
    await p.click('#calPlanAll'); await p.click('#calPlanAll');
    if ((await t.ticked()).length) await p.click('#calPlanAll');
    await t.tick(6); await t.tick(8);
    await p.click('#calNativePrevBatchRadio', { force: true });
    expect((await t.ticked()).join() === '6,8', 'P2: choosing the batch keeps the ticks');
    await p.click('#calNativePostCreate');
    expect(await until(() => t.creates.length === 1), 'P2: sent');
    const sent = t.creates[0];
    expect(sent.batch_id === 'batch-1' && sent.items.map(i => i.videoNumber).join() === '1,2' && /Video 7 in the filming plan/.test(sent.items[0].brief), 'P2: the batch numbers them, the text still says which video of the plan it is');
    await t.done('P2');
  });
  runs.push(async () => {
    const t = await start(browser, origin), p = t.page;
    await t.open(); await t.tick(0); await p.click('#calPlanOpen3'); await p.fill('#calPlanName', 'My evening');
    await t.load(); await t.open();
    expect((await t.ticked()).join() === '0,3' && /My evening/.test(await t.text()) && /Restored your unsaved/.test(await t.text()), 'P3: ticks and names are back after a refresh (' + await t.ticked() + ')');
    await p.locator('#calNativePostOverlay [data-sv-draft-discard]').first().click();
    expect(!(await t.ticked()).length && /My morning, honestly/.test(await t.text()), 'P3: Discard takes them away');
    await t.close(); await t.open();
    expect(!(await t.ticked()).length, 'P3: for good');
    // Both halves are kept, whichever is open.
    const press = half => p.click('input[name="calNativeSource"][value="' + half + '"]', { force: true });
    await t.tick(0); await p.click('#calPlanOpen1'); await p.click('#calPlanBrief'); await p.keyboard.press('Control+End'); await p.keyboard.type(' Own words.');
    await press('type');
    await t.load(); await t.open();
    expect(!await t.onPlan(), 'P3: it opens on the half that was open');
    await p.fill('.cal-native-name-input', 'Typed by hand');
    await t.load(); await t.open(); await press('plan');
    expect((await t.ticked()).join() === '0,1', 'P3: the ticks outlive a look at "Type them", a typed name and two refreshes (' + await t.ticked() + ')');
    await p.click('#calPlanOpen1');
    expect(/Own words\.$/.test((await p.locator('#calPlanBrief').innerText()).trim()), 'P3: and so does a rewritten text');
    await press('type'); await p.click('#calNativePostCreate');
    expect(await t.gone() && t.creates[0].items[0].name === 'Typed by hand', 'P3: the typed post is made');
    await t.load(); await t.open();
    expect(await t.onPlan() && (await t.ticked()).join() === '0,1', 'P3: what waits in the plan half is still there');
    await press('type');
    expect(!await p.inputValue('.cal-native-name-input'), 'P3: the made name is not');
    await p.fill('.cal-native-name-input', 'Second by hand'); await press('plan');
    await p.click('#calNativePostCreate');
    expect(await t.gone() && /Own words\.$/.test(t.creates[1].items.filter(i => i.team === 'video')[1].brief), 'P3: then the ticked ones, with the text');
    await t.load(); await t.open();
    expect(!await t.onPlan() && await p.inputValue('.cal-native-name-input') === 'Second by hand', 'P3: and the typed name waits');
    await t.done('P3');
  });
  runs.push(async () => {
    const t = await start(browser, origin), p = t.page;
    await t.open(); await p.click('#calPlanOpen1'); await p.click('#calPlanBrief'); await p.keyboard.press('Control+End'); await p.keyboard.type(' Own words.');
    t.behave.down = true;
    await p.click('#calNativePostCreate');
    expect(await until(() => p.evaluate(() => document.getElementById('calNativePostError')?.hidden === false)), 'P4: a create that got no answer says so');
    await t.load(); await t.open();
    await p.click('#calNativeSavedBox .linear-saved-btn.primary');
    expect(await until(async () => /Saved post/.test(await p.locator('#calNativePlanSlot').innerText().catch(() => ''))) && (await t.ticked()).join() === '0' && await t.button() === 'Create 1 post', 'P4: restored as a list of its own');
    t.behave.down = false;
    const before = t.creates.length;
    await p.click('#calNativePostCreate');
    expect(await until(() => t.creates.length > before), 'P4: sent');
    const again = t.creates[t.creates.length - 1].items.find(i => i.team === 'video');
    expect(/Own words\.$/.test(again.brief) && again.videoNumber === 2, 'P4: with its own text and number');
    await t.done('P4');
  });
  runs.push(async () => {
    const edited = videos => ({ ...PLAN, tabs: [{ ...PLAN.tabs[0], videos }, PLAN.tabs[1]] }), [one, two, three, four] = PLAN.tabs[0].videos;
    const own = async i => { await t.page.click('#calPlanOpen' + i); await t.page.click('#calPlanBrief'); await t.page.keyboard.press('Control+End'); await t.page.keyboard.type(' Own words.'); };
    const rows = () => t.page.evaluate(() => [...document.querySelectorAll('#calPlanScroll .cal-plan-row')].map(r => (r.querySelector('input').checked ? '+' : '-') + r.innerText.replace(/\s+/g, ' ').trim()));
    const t = await start(browser, origin);
    await t.open(); await t.tick(0); await own(1); await t.page.click('#calPlanOpen1');
    // Between two visits: 1 is renamed, a new one comes before 2.
    t.behave.plan = edited([{ ...one, name: 'Four signs you are running on empty' }, video(2, 'A new idea'), { ...two, number: 3 }, { ...three, number: 4 }, { ...four, number: 5 }]);
    await t.load(); await t.open();
    let now = await rows();
    expect(now[0] === '+1 Four signs you are running on empty' && now[1] === '-2 A new idea' && /^\+3 The five minute/.test(now[2]), 'P7: renamed and renumbered videos keep their ticks (' + now.join(' / ') + ')');
    await t.page.click('#calPlanOpen2');
    expect(/Own words\.$/.test((await t.page.locator('#calPlanBrief').innerText()).trim()), 'P7: and the rewritten text');
    // With the window open: both are taken out of the Doc.
    t.behave.plan = edited([video(2, 'A new idea'), { ...three, number: 4 }, { ...four, number: 5 }]);
    await t.page.evaluate(() => svPlanLoad(_calNativePostState, true));
    now = await rows();
    expect(/^\+1 Four signs.* Not in the plan now$/.test(now[0]) && /^\+3 .*Not in the plan now$/.test(now[2]) && now.length === 5, 'P7: gone from the Doc, they stay as they were (' + now.join(' / ') + ')');
    expect(/Own words\.$/.test((await t.page.locator('#calPlanBrief').innerText()).trim()), 'P7: the open text too');
    await t.shot('gone');
    // Next visit: the rewritten one is there with its words, the other had only a tick.
    await t.load(); await t.open();
    now = await rows();
    expect((await t.ticked()).length === 1 && /^\+3 .*Not in the plan now$/.test(now[1]) && /“Four signs you are running on empty” is not in the plan any more, so it is not ticked\./.test(await t.text()), 'P7: a tick that can\'t be kept is said (' + now.join(' / ') + ')');
    // 2 is not mistaken for the one that took its number.
    t.behave.plan = PLAN; await t.page.locator('#calNativePostOverlay [data-sv-draft-discard]').first().click(); await t.close();
    await t.load(); await t.open(); await t.tick(1);
    t.behave.plan = edited([one, { ...three, number: 2 }, { ...four, number: 3 }]);
    await t.load(); await t.open();
    expect(!(await t.ticked()).length, 'P7: another video with the same number is never ticked instead');
    // An empty plan, read again with work in the window, takes nothing off the screen.
    await t.tick(0); t.behave.plan = { ok: true, url: DOC, tabs: [] };
    await t.page.evaluate(() => svPlanLoad(_calNativePostState, true));
    expect((await t.ticked()).join() === '0', 'P7: an emptied plan takes nothing off the screen');
    await t.done('P7');
  });
  runs.push(async () => {
    for (const [plan, status, what] of [[{ ok: true, url: '', tabs: [] }, 200, 'no plan'], [{ ok: false, error: 'docs parameter required' }, 400, 'an older function']]) {
      const t = await start(browser, origin, { plan }); t.behave.planStatus = status;
      await t.open();
      expect(!await t.offered() && await t.page.locator('#calNativePostCount').count() === 1 && await t.button() === 'Create post', 'P5: ' + what + ': the window as it was');
      await t.done('P5 ' + what);
    }
    const t = await start(browser, origin, { plan: { ok: false, error: 'plan_unreadable', url: DOC } }), p = t.page; t.behave.planStatus = 502;
    await t.open();
    expect(/can’t open this filming plan/.test(await t.text()) && await t.button() === 'Create posts (off)', 'P5: a closed plan says so');
    await t.shot('closed');
    t.behave.plan = PLAN; t.behave.planStatus = 200;
    await p.click('.cal-plan-closed button');
    expect(await until(async () => /0 of 4 videos/.test(await t.text())), 'P5: Try again reads it');
    await t.close();
    const reads = t.reads.length;
    await t.open('sxr');
    expect(!await t.offered() && t.reads.length === reads, 'P5: Samples never ask for the plan');
    await t.done('P5');
  });
  runs.push(async () => {
    const t = await start(browser, origin), p = t.page;
    await t.open(); await t.tick(0);
    await p.click('input[name="calNativeSource"][value="type"]', { force: true });
    expect(!await t.onPlan() && await t.button() === 'Create post', 'P6: typing is one press away');
    await p.click('#calNativePostCountUp');
    expect(await t.button() === 'Create 2 posts', 'P6: two typed posts: the button counts them (' + await t.button() + ')');
    await p.click('#calNativePostCountDown');
    expect(await t.button() === 'Create post', 'P6: back to one');
    await p.fill('.cal-native-name-input', 'Typed by hand');
    await p.click('input[name="calNativeSource"][value="plan"]', { force: true });
    expect((await t.ticked()).join() === '0', 'P6: the ticks waited');
    await t.tick(0);
    await p.click('input[name="calNativeSource"][value="type"]', { force: true });
    expect(await p.inputValue('.cal-native-name-input') === 'Typed by hand', 'P6: and so did the typed name');
    await p.click('#calNativePostCreate');
    expect(await t.gone() && t.creates[0].items.length === 2 && t.creates[0].items[0].name === 'Typed by hand' && !t.creates[0].items[0].brief, 'P6: a typed post is made as ever');
    await t.open();
    expect(await t.offered() && !await t.onPlan(), 'P6: the next one opens on "Type them"');
    await t.done('P6');
  });
  runs.push(async () => {
    const t = await start(browser, origin, { width: 390 });
    await t.open(); await t.tick(0);
    const wide = await t.page.evaluate(() => { const b = document.querySelector('#calNativePostOverlay .cal-import-body'); return b.scrollWidth - b.clientWidth; });
    expect(wide <= 0, 'P1 phone: nothing sticks out sideways (' + wide + ')');
    await t.shot('phone');
    await t.done('P1 phone');
  });
  for (const run of runs) { try { await run(); } catch (e) { failures.push(String(e && e.message || e)); console.error(e); } }
  await browser.close(); server.close();
  if (failures.length) { console.error('\ncreate-post-plan-browser: ' + failures.length + ' failed'); process.exit(1); }
  console.log('\ncreate-post-plan-browser: ok');
})();
