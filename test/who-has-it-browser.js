'use strict';
/*
 * Who has it, on the card (Sidney, 24 Dec 2026; src/index/199-who-has-it.js.part), in a real browser with every backend
 * call answered here. Fixture names only.
 *
 *   W1  The first name stands beside the part's icon while it is In Progress or Tweaks Needed, "Nobody yet" where nobody
 *       has it. A bot keeps its whole name, two people with one first name get an initial. The status stays on the right.
 *       Other statuses, the caption, a card without work items and somebody who left the roster keep the part's word.
 *   W2  The icon says its part when somebody points at it, the name says the whole name.
 *   W3  A new status puts the name away and back at once. One read for the whole calendar, only for parts being made.
 *   W4  Opened again: the names stand there at once, from this browser, and somebody new shows after the read.
 *   W5  A read that fails leaves the words, with no error; the next one after 30 seconds brings the names.
 *   W7  "To do" (24 Dec 2026): a task nobody started reads To do, in the bar, its tooltip, the window over the video and
 *       the small card of Month. Started, unread, or another status keeps the card's own word. What the card stores and the
 *       menu's own words do not change, and picking In Progress on a To do starts the task.
 *   W8  Archiving asks with who has already started what; nothing is said about work that waits.
 *   W9  Starting a task that way leaves nothing behind that a later visit would send again, also when the answer is lost.
 *   W10 Set all to In Progress starts the parts that say To do.
 *   W11 Archiving on a page whose server has not parked the tasks: the page does, and keeps nothing to send again.
 *   W12 Work given to somebody else while the card stands open: the name follows within a minute, by itself.
 *   W6  The window over a video keeps the dot and the word. A client link reads and shows no name.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openClient } = require('./fixtures/review-stage-fixture.js');
const { seedStaffIdentity, markProductionWriteMocked } = require('../qa/staff-gate-seed.js');

const ADMIN = { id: 'qa_admin', name: 'QA Admin', role: 'admin', team: null };
const NAME = 'Fixture client', SLUG = 'fixtureclient', CLOCK = '2026-12-02T15:00:00.000Z';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(check, ms = 8000) { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await check()) return true; return false; }

const PEOPLE = [['e1', 'Wim Northwind', 'editor'], ['e2', 'Zed Alder', 'editor'], ['e3', 'Zed Quill', 'editor'], ['b1', 'Cutter Bot', 'editor'], ['g1', 'Ulla Marsh', 'designer']]
  .map(([id, name, role]) => ({ id, name, role, team: null, active: true }));
const card = (id, video, graphic, more) => Object.assign({ id, client: SLUG, name: 'Video ' + id.slice(1), status: 'In Progress', video_status: video, graphic_status: graphic,
  caption_status: 'In Progress', video_deliverable_id: 'v-' + id, graphic_deliverable_id: 'g-' + id, order_index: Number(id.slice(1)), updated_at: CLOCK }, more);
const CARDS = [
  card('c1', 'In Progress', 'In Progress'),
  card('c2', 'Tweaks Needed', 'Client Approval'),
  card('c3', 'In Progress', 'Approved'),
  card('c4', 'In Progress', 'In Progress', { video_deliverable_id: null, graphic_deliverable_id: null }),
  card('c5', 'In Progress', 'Tweaks Needed'),
];
const OWN = { 'v-c1': 'e1', 'g-c1': null, 'v-c2': 'e2', 'g-c2': 'g1', 'v-c3': 'b1', 'g-c3': 'g1', 'v-c5': 'gone', 'g-c5': 'g1' };

const TASK = { 'v-c1': 'todo', 'g-c1': 'backlog', 'v-c2': 'tweak', 'v-c3': 'in_progress', 'v-c5': 'in_progress', 'g-c5': 'tweak' };

async function start(browser, origin, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 }, serviceWorkers: 'block' });
  const pushes = [], saves = [], behave = { own: { ...OWN }, task: { ...TASK }, fail: !!opts.fail }, reads = [], pageErrors = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const r = route.request(), u = new URL(r.url()), p = u.pathname, sp = u.searchParams;
    const json = (body, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) }).catch(() => {});
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (/key-verify/.test(p)) return json({ ok: true, role: 'admin', member: ADMIN });
    if (p === '/rest/v1/team_members') return json([{ ...ADMIN, active: true }, ...PEOPLE]);
    if (p === '/rest/v1/clients') return json([{ slug: SLUG, display_name: NAME, active: true, kind: 'video' }]);
    if (p === '/rest/v1/calendar_posts') return json(CARDS);
    if (p === '/rest/v1/production_deliverables_browser_v1' && sp.get('select') === 'id,assignee_id,created_at,status') {
      const ids = sp.get('id').replace(/^in\.\(|\)$/g, '').split(',');
      reads.push(ids);
      return behave.fail ? json({ message: 'no' }, 500) : json(ids.filter(id => id in behave.own).map(id => ({ id, assignee_id: behave.own[id], created_at: CLOCK, status: behave.task[id] || 'in_progress' })));
    }
    if (p === '/rest/v1/syncview_runtime_flags') {
      const raw = sp.get('key') || '', keys = /^in\.\(/.test(raw) ? raw.replace(/^in\.\(|\)$/g, '').split(',') : [raw.replace(/^eq\./, '')];
      return json(keys.filter(k => k !== 'calendar_card_write_clients').map(key => ({ key, value: key === 'prod_authority' ? { video: 'syncview', graphics: 'syncview' }
        : /_clients$/.test(key) ? { clients: [SLUG] } : { enabled: false } })));
    }
    if (/production-write/.test(p) && r.method() === 'POST') { pushes.push(JSON.parse(r.postData() || '{}')); const body = pushes[pushes.length - 1];
      return behave.lost ? route.abort('connectionreset') : json(body.operation === 'status' ? { ok: true, native_committed: true, mirror_pending: false, row: { id: body.id, status: body.status, updated_at: new Date().toISOString() } } : { ok: true }); }
    if (/-upsert$/.test(p)) { const body = JSON.parse(r.postData() || '{}'); saves.push(body); return json({ ok: true, post: Object.assign({ updated_at: CLOCK }, body.post) }); }
    return json(/\/rest\/v1\//.test(p) ? [] : {});
  });
  markProductionWriteMocked(ctx);
  if (!opts.client) await seedStaffIdentity(ctx, ADMIN);
  // What the page does once a minute happens here every second and a half.
  await ctx.addInitScript(() => { const every = window.setInterval; window.setInterval = (fn, ms, ...rest) => every(fn, ms === 60000 ? 1500 : ms, ...rest); });
  const page = await ctx.newPage();
  page.on('pageerror', e => pageErrors.push(String(e.message || e).slice(0, 200)));
  const t = {
    page, behave, reads, pushes, saves,
    async load() {
      await page.goto(`${origin}/index.html?v=calendar`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
      await page.evaluate(name => { _syncviewStaffIdentityVerified = true; _calSavePins([name]); calState.client = name; navTo('calendar'); }, NAME);
      await page.waitForFunction(() => document.querySelectorAll('#calStrip .cal-fld-substatus-wrap').length > 0, null, { timeout: 20000 });
    },
    // What a person sees at the left and at the right of one bar.
    bar: (id, part) => page.evaluate(([id, part]) => {
      const wrap = document.querySelector(`#calStrip .cal-fld-substatus-wrap[data-substatus-pid="${id}"][data-substatus-comp="${part}"]`);
      const name = wrap.querySelector('.cal-who-name'), word = wrap.querySelector('.cal-fld-substatus-comp'), label = wrap.querySelector('.cal-fld-substatus-label');
      const box = x => x.getBoundingClientRect();
      return { left: name ? name.textContent : word.textContent, named: !!name, hidden: word.classList.contains('sr-only'), word: word.textContent, status: label.textContent,
        right: box(label).left >= box(name || word).right && box(label).right > box(wrap).right - 40,
        icon: wrap.querySelector('.cal-who-ic').dataset.tip, tip: name ? name.dataset.tip : '', fill: getComputedStyle(wrap.querySelector('button')).backgroundColor, edge: getComputedStyle(wrap.querySelector('button')).boxShadow, nobody: wrap.querySelector('button').classList.contains('is-nobody'), waits: wrap.querySelector('button').classList.contains('is-waiting'), says: label.dataset.tip, height: Math.round(box(wrap).height) };
    }, [id, part]),
    left: async (id, part) => (await t.bar(id, part)).left,
    async done(name) { expect(!pageErrors.length, name + ': no page errors (' + pageErrors.join(' | ') + ')'); await ctx.close(); },
  };
  await t.load();
  return t;
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  try {
    const t = await start(browser, origin);
    expect(await until(async () => await t.left('c1', 'video') === 'Wim'), 'W1: the first name of the person who has the video');
    const seen = {};
    for (const [id, part] of [['c1', 'video'], ['c1', 'graphic'], ['c1', 'caption'], ['c2', 'video'], ['c2', 'graphic'], ['c3', 'video'], ['c3', 'graphic'], ['c4', 'video'], ['c5', 'video'], ['c5', 'graphic']]) seen[id + part] = await t.bar(id, part);
    expect(seen.c1graphic.left === 'Nobody yet' && seen.c1graphic.nobody && !seen.c1video.nobody, 'W1: "Nobody yet" where nobody has it');
    expect(seen.c1graphic.fill === seen.c3video.fill && seen.c1graphic.fill !== seen.c1video.fill && seen.c1graphic.edge === 'none', 'W1: and its bar is filled like In Progress, no outline, while a To do somebody has is paler (' + [seen.c1graphic.fill, seen.c3video.fill, seen.c1video.fill, seen.c1graphic.edge] + ')');
    expect(seen.c2video.left === 'Zed A.' && seen.c3video.left === 'Cutter Bot' && seen.c5graphic.left === 'Ulla', 'W1: an initial for a shared first name, a bot in full');
    expect(['c1caption', 'c2graphic', 'c3graphic', 'c4video', 'c5video'].every(k => !seen[k].named && !seen[k].hidden), 'W1: the caption, other statuses, a card without work items and a person who left keep the word');
    expect(Object.values(seen).every(b => b.right && b.status) && seen.c1video.status === 'To do' && seen.c2video.status === 'Tweaks Needed', 'W1: the status word is there, on the right');
    expect(new Set(Object.values(seen).map(b => b.height)).size === 1, 'W1: every bar is as high as the others (' + Object.values(seen).map(b => b.height) + ')');
    expect(seen.c1video.icon === 'Video' && seen.c1graphic.icon === 'Thumbnail' && seen.c1caption.icon === 'Caption' && seen.c1video.hidden && seen.c1video.word === 'Video', 'W2: the icon says its part, and a screen reader still reads it');
    expect(seen.c1video.tip === 'Video: Wim Northwind' && seen.c1graphic.tip === 'Nobody has the thumbnail yet', 'W2: pointing at the name says the whole name');

    expect(t.reads.length === 1 && t.reads[0].slice().sort().join() === 'g-c1,g-c5,v-c1,v-c2,v-c3,v-c5', 'W3: one read, only for the parts being made (' + JSON.stringify(t.reads) + ')');
    expect(seen.c1video.waits && seen.c1video.says === 'To do' && seen.c1graphic.status === 'To do' && seen.c1graphic.waits, 'W7: nobody started it, so it says To do');
    expect(seen.c3video.status === 'In Progress' && !seen.c3video.waits && !seen.c2video.waits && ['c1caption', 'c4video'].every(k => seen[k].status === 'In Progress' || seen[k].status === 'N/A') && !seen.c4video.waits, 'W7: started work, a caption and a card without a task keep their word');
    expect(await t.page.evaluate(() => calState.posts.find(p => p.id === 'c1').video_status === 'In Progress' && document.querySelector('[data-substatus-pid="c1"][data-substatus-comp="video"]').dataset.val === 'In Progress'), 'W7: the card itself still stores In Progress');
    const asks = async run => { await t.page.evaluate(run); const words = await t.page.locator('[role=dialog]:visible, [role=alertdialog]:visible').last().innerText(); await t.page.keyboard.press('Escape'); await sleep(250); return words; };
    expect(!/started/.test(await asks(() => archiveCalPost('c1'))), 'W8: archiving work that waits says nothing more');
    expect(/Cutter Bot has already started the video\. /.test(await asks(() => archiveCalPost('c3'))), 'W8: archiving says who has started what');
    const five = await asks(() => archiveCalPost('c5'));
    expect(/Work on the video has already started\. Ulla has already started the thumbnail\. /.test(five), 'W8: two parts, one with a person who left (' + five.replace(/\s+/g, ' ') + ')');
    const many = await asks(() => { calState.selected = new Set(['c1', 'c3']); calState.selectMode = true; _calArchiveSelected(); });
    expect(/Work has already started on \u201cVideo 3\u201d\. /.test(many), 'W8: several cards name the ones that were started (' + many.replace(/\s+/g, ' ') + ')');
    await t.page.evaluate(() => { calState.selectMode = false; calState.selected = new Set(); _calRenderBody({}); });

    const pick = status => t.page.evaluate(status => { calState.posts.find(p => p.id === 'c1').video_status = status; _calPaintStatusNow('c1'); }, status);
    await pick('Kasper Approval');
    expect(!(await t.bar('c1', 'video')).named && await t.left('c1', 'video') === 'Video', 'W3: sent on for approval, the name goes at once');
    await pick('Tweaks Needed');
    expect(await t.left('c1', 'video') === 'Wim', 'W3: back with tweaks, the name is back at once');

    await t.page.evaluate(() => { calState.posts.find(p => p.id === 'c2').graphic_status = 'Tweaks Needed'; _calUpdateCardStatusDisplay('c2'); });
    expect(await until(async () => await t.left('c2', 'graphic') === 'Ulla') && t.reads.length === 2 && t.reads[1].includes('g-c2'), 'W3: a part that comes back from the client is read then, and gets its name');

    await pick('In Progress');
    expect((await t.bar('c1', 'video')).status === 'To do', 'W7: back at In Progress before anybody started, it says To do again');
    await t.page.evaluate(() => document.querySelector('#calStrip [data-substatus-pid="c1"][data-substatus-comp="video"] button').click());
    const menu = await t.page.evaluate(() => [...document.querySelectorAll('.cal-fld-status-menu .cal-fld-status-item')].map(b => b.textContent.trim() + (b.classList.contains('active') ? '<' : '')));
    expect(menu.includes('In Progress') && !menu.some(x => /</.test(x) || x === 'To do'), 'W7: the menu has its own words, none ticked (' + menu + ')');
    await t.page.locator('.cal-fld-status-menu .cal-fld-status-item', { hasText: /^In Progress$/ }).click();
    expect((await t.bar('c1', 'video')).status === 'In Progress' && !(await t.bar('c1', 'video')).waits, 'W7: In Progress picked on a To do shows at once');
    expect(await until(() => t.pushes.some(b => b.status === 'in_progress' && JSON.stringify(b).includes('v-c1'))), 'W7: and starts the task (' + JSON.stringify(t.pushes).slice(0, 300) + ')');
    const kept = () => t.page.evaluate(() => _writeUiRepairJournalRead().rows.length);
    await sleep(500);
    expect(await kept() === 0, 'W9: nothing of it is kept to be sent again (' + await kept() + ')');
    t.behave.task['v-c1'] = 'smm_approval';
    const sent = t.pushes.length;
    await t.load();
    await sleep(1500);
    expect(t.pushes.length === sent && await kept() === 0, 'W9: opened again with the task further along, nothing is sent (' + JSON.stringify(t.pushes.slice(sent)).slice(0, 300) + ')');
    t.behave.task['v-c1'] = t.behave.task['g-c1'] = 'todo';
    await t.page.evaluate(() => { const now = Date.now; Date.now = () => now() + 31000; _calRenderBody({}); });
    expect(await until(async () => (await t.bar('c1', 'video')).status === 'To do' && (await t.bar('c1', 'graphic')).status === 'To do'), 'W10: both parts wait again');
    await t.page.evaluate(() => _calSetAllStatus('c1', 'In Progress'));
    expect(await until(() => ['v-c1', 'g-c1'].every(id => t.pushes.slice(sent).some(b => b.status === 'in_progress' && b.id === id))), 'W10: Set all to In Progress starts both tasks (' + JSON.stringify(t.pushes.slice(sent)).slice(0, 400) + ')');
    expect((await t.bar('c1', 'video')).status === 'In Progress' && (await t.bar('c1', 'graphic')).status === 'In Progress', 'W10: and both say so');
    await sleep(500);
    expect(await kept() === 0 && t.pushes.length === sent + 2, 'W10: each is sent once, and nothing is kept');
    t.behave.task['v-c1'] = t.behave.task['g-c1'] = 'todo';

    t.behave.own['v-c1'] = 'g1';
    let hold; const wait = new Promise(r => { hold = r; });
    await t.page.route(/production_deliverables_browser_v1\?select=id,assignee_id,created_at,status/, async route => { await wait; await route.fallback(); });
    await t.load();
    expect(await t.left('c1', 'video') === 'Wim' && await t.left('c1', 'graphic') === 'Nobody yet', 'W4: opened again, the names stand there before the read');
    hold();
    expect(await until(async () => await t.left('c1', 'video') === 'Ulla'), 'W4: somebody new shows after it');

    // The work is given to somebody else while the card stands open: nobody touches the page, and the name follows.
    const reads = t.reads.length;
    t.behave.own['v-c1'] = 'e2';
    await t.page.evaluate(() => { const now = Date.now; Date.now = () => now() + 31000; });
    expect(await until(async () => await t.left('c1', 'video') === 'Zed A.') && t.reads.length === reads + 1, 'W12: given to another editor, the open card has the new name within a minute, with one read');

    await t.page.evaluate(() => { openCalComments('c1'); });
    expect(await until(() => t.page.evaluate(() => !!document.querySelector('.cal-notes-status .cal-fld-substatus-dot'))) && await t.page.evaluate(() => !document.querySelector('.cal-notes-status .cal-who')), 'W6: the window with the notes keeps the dot and the word');
    await t.page.evaluate(() => { closeCalComments && closeCalComments(); });
    await t.page.evaluate(day => { calState.posts.forEach(p => { p.scheduled_date = day; }); calState.view = 'month'; calState.monthCursor = day.slice(0, 7) + '-01'; _calRenderShell(); _calRenderBody({}); }, CLOCK.slice(0, 10));
    const small = id => t.page.evaluate(id => { const box = document.querySelector(`.cal-tile[data-preview-post="${id}"] .cal-tile-bars`); return box ? [...box.querySelectorAll('.cal-fld-substatus-trigger')].map(b => (b.querySelector('.cal-fld-substatus-label') || b).textContent.trim() + (b.classList.contains('is-waiting') ? '*' : '')).join() : ''; }, id);
    expect(await until(async () => await small('c1') === 'To do*'), 'W7: the small card\'s one bar says To do when neither task was started (' + await small('c1') + ')');
    await t.done('W1 to W4, W7, W8');

    const f = await start(browser, origin, { fail: true });
    await until(() => f.reads.length > 0);
    await sleep(300);
    expect(await f.left('c1', 'video') === 'Video' && await f.left('c1', 'graphic') === 'Thumbnail', 'W5: a read that fails leaves the words');
    f.behave.fail = false;
    await f.page.evaluate(() => { const now = Date.now; Date.now = () => now() + 31000; _calRenderBody({}); });
    expect(await until(async () => await f.left('c1', 'video') === 'Wim'), 'W5: the next drawing after 30 seconds reads again');
    await f.done('W5');

    const a = await start(browser, origin);
    await a.page.evaluate(() => { const p = calState.posts.find(x => x.id === 'c3'); return _calArchiveOne('c3', 'fixtureclient', p); });
    await sleep(500);
    expect(['v-c3', 'g-c3'].every(id => a.pushes.some(b => b.id === id && b.status === 'backlog')), 'W11: the page parks both tasks when the server has not (' + a.pushes.map(b => b.id + ' ' + b.status) + ')');
    const rows = await a.page.evaluate(() => _writeUiRepairJournalRead().rows.length), before = a.pushes.length; const saves = a.saves.length;
    await a.load();
    await sleep(1500);
    expect(rows === 0 && a.pushes.length === before && a.saves.length === saves, 'W11: and keeps nothing to park again later (' + rows + ' kept, ' + (a.pushes.length - before) + ' sent, saved ' + JSON.stringify(a.saves.slice(saves)).slice(0, 400) + ')');
    await a.done('W11');

    const l = await start(browser, origin);
    await until(async () => (await l.bar('c1', 'video')).status === 'To do');
    l.behave.lost = true;
    await l.page.evaluate(() => _calStatusPick('c1', 'In Progress', 'video'));
    expect(await until(async () => l.pushes.length > 0 && (await l.bar('c1', 'video')).status === 'To do', 60000), 'W9: an answer that is lost puts To do back');
    expect(await l.page.evaluate(() => _writeUiRepairJournalRead().rows.length) === 0, 'W9: and keeps nothing either');
    await l.done('W9');

    const c = await openClient(browser, origin, { flags: 'off', collab: true, finished: true, linkedParts: true });
    let asked = 0;
    c.page.on('request', r => { if (/production_deliverables_browser_v1.*select=id,assignee_id,created_at,status/.test(r.url())) asked++; });
    await c.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && (calState.posts || []).length > 0, null, { timeout: 30000 });
    await sleep(600);
    expect(!asked && await c.page.evaluate(() => !document.querySelector('.cal-who')), 'W6: a client link asks for no names and shows none');
    await c.ctx.close();
  } finally { await browser.close(); server.close(); }
  console.log(failures.length ? '\n' + failures.length + ' failed' : '\nall passed');
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
