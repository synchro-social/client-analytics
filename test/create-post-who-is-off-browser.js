'use strict';
/*
 * Who is off, in Create Post (Sidney, 24 Dec 2026; src/index/199-who-is-off.js.part), in a real browser with every backend
 * call answered here. Fixture names only. The clock stands on Thursday 24 December 2026, so new work is due on the 31st.
 *
 *   O1  The least busy editor is off on the due day: the suggestion goes to the next one, the list says who is off and
 *       when, picking somebody who is off says it under the list, and so does the designer. The post goes to the person shown.
 *   O2  One day off in the middle of the week is said, and does not cost anybody the suggestion. Not approved, over, or
 *       after the due day: nothing is said (the server sends approved days only, the rest is the page's own filter).
 *   O3  Everybody is off: the order stays as it was, and the line says it.
 *   O4  Time Off is switched off, fails, or answers late: the window opens as it always did. A late answer only adds words.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffIdentity, markProductionWriteMocked } = require('../qa/staff-gate-seed.js');

const ADMIN = { id: 'qa_admin', name: 'QA Admin', role: 'admin', team: null };
const NAME = 'Fixture client', SLUG = 'fixtureclient', CLOCK = '2026-12-24T15:00:00.000Z';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(check, ms = 8000) { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await check()) return true; return false; }
const EDITORS = [{ id: 'e1', name: 'Wim Northwind', openCount: 1 }, { id: 'e2', name: 'Zed Alder', openCount: 4 }];
const off = (member_name, start_date, end_date) => ({ member_name, start_date, end_date });

async function start(browser, origin, opts) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  const creates = [], asked = [], pageErrors = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const r = route.request(), u = new URL(r.url()), p = u.pathname, sp = u.searchParams;
    const json = (body, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) }).catch(() => {});
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (/key-verify/.test(p)) return json({ ok: true, role: 'admin', member: ADMIN });
    if (/functions\/v1\/pto$/.test(p)) {
      asked.push(sp.get('action') + ' ' + sp.get('member_id') + ' ' + !!r.headers()['x-syncview-key']);
      if (opts.slow) await sleep(opts.slow);
      return opts.fail ? json({ ok: false, error: 'down' }, 500) : json({ ok: true, as_of_date: '2026-12-24', absences: opts.off || [] });
    }
    if (p === '/rest/v1/team_members') return json([{ ...ADMIN, active: true }, { id: 'g1', name: 'Ulla Marsh', role: 'designer', team: 'graphics', active: true }, { id: 'g2', name: 'Picture Bot', role: 'designer', team: 'graphics', active: true }]);
    if (p === '/rest/v1/clients') return json([{ slug: SLUG, display_name: NAME, active: true, kind: 'video' }]);
    if (p === '/rest/v1/calendar_posts') return json([{ id: 'c1', client: SLUG, name: 'Video 1', status: 'In Progress', order_index: 0, updated_at: CLOCK }]);
    if (p === '/rest/v1/syncview_runtime_flags') {
      const raw = sp.get('key') || '';
      const keys = /^in\.\(/.test(raw) ? raw.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') : [raw.replace(/^eq\./, '')];
      return json(keys.filter(k => k !== 'calendar_card_write_clients').map(k => ({ key: k, value: k === 'prod_authority' ? { video: 'syncview', graphics: 'syncview' }
        : k === 'native_intake_epochs' ? { video: { enabled: true, epoch: 'e1' }, graphics: { enabled: true, epoch: 'e1' } }
          : k === 'pto_v1' ? { mode: opts.mode || 'on' } : /_clients$/.test(k) ? { clients: [SLUG] } : { enabled: false } })));
    }
    if (/production-write/.test(p) && r.method() === 'POST') {
      const body = JSON.parse(r.postData() || '{}');
      if (body.action === 'intake_editor_options') return json({ ok: true, complete: true, contract: 'intake-editor-options-v1', lane: 'native', team: 'video', surface: body.surface, client_slug: body.client_slug, editors: EDITORS });
      if (body.operation !== 'intake_create') return json({ ok: true });
      creates.push(body);
      return json({ ok: true, native_committed: true, mirror_pending: false, batch: { id: 'b1', updated_at: CLOCK },
        items: body.items.map((i, n) => ({ item_index: n, id: 'del_' + n, team: i.team, card_id: i.card_id, video_number: i.videoNumber, status: 'todo', linear_issue_url: '', title: 'Video 1' })) });
    }
    if (/-upsert$/.test(p)) { const body = JSON.parse(r.postData() || '{}'); return json({ ok: true, post: Object.assign({ updated_at: CLOCK }, body.post) }); }
    return json(/\/rest\/v1\//.test(p) ? [] : {});
  });
  markProductionWriteMocked(ctx);
  await seedStaffIdentity(ctx, ADMIN);
  const page = await ctx.newPage();
  await page.clock.install({ time: new Date(CLOCK) });
  page.on('pageerror', e => pageErrors.push(String(e.message || e).slice(0, 200)));
  await page.goto(`${origin}/index.html?v=calendar`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof _calOpenNativePost === 'function' && typeof _syncviewStaffIdentityVerified !== 'undefined', null, { timeout: 30000 });
  await page.evaluate(name => { _syncviewStaffIdentityVerified = true; _calSavePins([name]); calState.client = name; navTo('calendar'); }, NAME);
  await page.waitForFunction(() => calState.posts.length > 0, null, { timeout: 15000 });
  await page.evaluate(([name, slug]) => { _calOpenNativePost(name, slug, 'calendar'); }, [NAME, SLUG]);
  await page.waitForFunction(() => { const s = _calNativePostState; return s && s.videoEditorStatus !== 'loading' && !s.batchesPending; }, null, { timeout: 15000 });
  const t = {
    page, creates, asked,
    // The list of editors, who is chosen, and the lines that say who is off.
    list: () => page.evaluate(() => [...document.querySelectorAll('#calNativeVideoWho [role=option]')].map(o => o.innerText.trim() || o.textContent.trim()).filter(Boolean)),
    chosen: () => page.evaluate(() => _calNativePostState.videoEditorId),
    lines: () => page.evaluate(() => [...document.querySelectorAll('.cal-native-who-line.is-off')].map(e => (e.closest('#calNativeVideoWho') ? 'video: ' : 'thumb: ') + e.textContent)),
    async done(name) { expect(!pageErrors.length, name + ': no page errors (' + pageErrors.join(' | ') + ')'); await ctx.close(); },
  };
  return t;
}
const has = (list, name) => list.find(words => words.startsWith(name)) || '';

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  try {
    let t = await start(browser, origin, { off: [off('Wim Northwind', '2026-12-28', '2026-12-31'), off('Ulla Marsh', '2026-12-30', '2027-01-04')] });
    expect(await until(async () => (await t.lines()).length === 1), 'O1: the designer who is off is named');
    expect((await t.lines())[0] === 'thumb: Ulla is off Dec 30 to Jan 4, and this is due Dec 31.', 'O1: with the days and the due day (' + await t.lines() + ')');
    let list = await t.list();
    expect(await t.chosen() === 'e2' && /suggested/.test(has(list, 'Zed')) && !/suggested/.test(has(list, 'Wim')), 'O1: the suggestion goes to the editor who is working (' + list + ')');
    expect(/off Dec 28 to 31/.test(has(list, 'Wim')) && !/off/.test(has(list, 'Zed')), 'O1: the list says who is off and when');
    expect(t.asked.length === 1 && t.asked[0] === 'overview qa_admin true', 'O1: one read, as the signed-in person (' + t.asked + ')');
    await t.page.evaluate(() => document.getElementById('calNativePostCreate').click());
    expect(await until(() => t.creates.length === 1) && t.creates[0].items.find(i => i.team === 'video').assignee_id === 'e2', 'O1: the post goes to the person who was shown (' + JSON.stringify((t.creates[0] || {}).items) + ')');
    await t.done('O1');

    t = await start(browser, origin, { off: [off('Wim Northwind', '2026-12-29', '2026-12-29'), off('Zed Alder', '2027-01-04', '2027-01-08'), off('Zed Alder', '2026-12-21', '2026-12-23')] });
    list = await t.list();
    expect(await t.chosen() === 'e1' && /off Dec 29/.test(has(list, 'Wim')) && !/off/.test(has(list, 'Zed')), 'O2: one day is said and keeps the suggestion, other weeks say nothing (' + list + ')');
    expect(await until(async () => (await t.lines()).join() === 'video: Wim is off Dec 29, and this is due Dec 31.'), 'O2: the line under the list says it (' + await t.lines() + ')');
    await t.done('O2');

    t = await start(browser, origin, { off: [off('Wim Northwind', '2026-12-28', '2026-12-31'), off('Zed Alder', '2026-12-28', '2026-12-31')] });
    expect(await t.chosen() === 'e1' && (await t.lines())[0] === 'video: Wim is off Dec 28 to 31, and this is due Dec 31.', 'O3: everybody off, the first one stays and the line says it');
    await t.done('O3');

    t = await start(browser, origin, { mode: 'off', off: [off('Wim Northwind', '2026-12-28', '2026-12-31')] });
    await sleep(300);
    expect(!t.asked.length && await t.chosen() === 'e1' && !(await t.lines()).length, 'O4: with Time Off switched off nothing is asked and nothing is said');
    await t.done('O4 off');
    t = await start(browser, origin, { fail: true });
    await sleep(300);
    expect(t.asked.length === 1 && await t.chosen() === 'e1' && !(await t.lines()).length, 'O4: a failed read says nothing');
    await t.done('O4 fails');
    t = await start(browser, origin, { slow: 4000, off: [off('Wim Northwind', '2026-12-28', '2026-12-31')] });
    expect(await t.chosen() === 'e1' && !(await t.lines()).length, 'O4: a slow answer does not hold the window');
    expect(await until(async () => (await t.lines()).length === 1) && await t.chosen() === 'e1', 'O4: when it comes the line says it, and nobody is swapped');
    await t.done('O4 late');
  } finally { await browser.close(); server.close(); }
  console.log(failures.length ? '\n' + failures.length + ' failed' : '\nall passed');
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
