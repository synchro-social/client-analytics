'use strict';
/*
 * Back after days away, with the tab left open the whole time (25 Dec 2026), on the real page.
 *
 * The page is opened on Tuesday 15 December and looked at again on Monday 4 January, with no reload in between.
 *  - Today reads again who runs which client and who covers for whom; when that read fails the old answer stands.
 *  - Day went by: Today lists the posts whose day passed and that never went out, with who has each one.
 *  - Calendar's Month and Week, and Workload, move to the new week; a month or week the reader had gone to stays.
 *  - Time Off reads again who is away.
 *  - A client link opened afresh in January starts on January, also after a press on a Month arrow in December; a refresh
 *    within the visit still keeps the month the client was on.
 *
 * The page's clock is pinned, so the days written here do not age. Fully offline, invented people and clients.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const fixture = require('./fixtures/review-stage-fixture.js');

const LEFT = new Date('2026-12-15T10:00:00'), BACK = new Date('2027-01-04T10:00:00');
const failures = [];
let checks = 0;
const expect = (value, message) => { if (value) checks++; else { failures.push(message); console.error('FAIL  ' + message); } };
const same = (got, want, message) => expect(JSON.stringify(got) === JSON.stringify(want), message + ' (' + JSON.stringify(got) + ')');

const MAYA = { id: '00000000-0000-4000-8000-000000000303', name: 'Maya Fixture', role: 'smm', team: null, active: true };
const ANA = { id: '00000000-0000-4000-8000-000000000302', name: 'Ana Fixture', role: 'smm', team: null, active: true };
const slug = n => n.toLowerCase().replace(/[^a-z]/g, '') + 'fixture';
const NAMES = ['Maya Torres', 'Nina Park', 'Lena Fischer'];
const CLIENTS = NAMES.map(n => ({ slug: slug(n), display_name: n, active: true, kind: 'client' }));
const manager = (who, key, clients) => ({ slug: key, name: who.name, email: '', active: true, source_clients: clients });

async function openStaff(browser, origin) {
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 }, colorScheme: 'light' });
  await context.clock.install({ time: LEFT });
  const page = await context.newPage(), errors = [];
  const state = { mine: ['Maya Torres'], covers: [], rosterDown: false, rosterReads: 0, overviewReads: 0, away: '' };
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(who => {
    localStorage.setItem('syncview_staff_identity_v1', JSON.stringify({ key: 'fixture-key', role: who.role, member: who, verified_at: new Date().toISOString() }));
  }, MAYA);
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.hostname === '127.0.0.1') return route.continue();
    const reply = (status, data) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(data) });
    const at = decodeURIComponent(url.pathname), q = decodeURIComponent(url.search);
    if (req.method() === 'OPTIONS') return reply(200, {});
    if (at.endsWith('/key-verify')) return reply(200, { ok: true, mode: 'permissive', role: MAYA.role, member: MAYA });
    if (at.endsWith('/syncview_runtime_flags')) return reply(200, /pto_v1/.test(q) ? [{ key: 'pto_v1', value: { mode: 'on' } }] : []);
    if (at.endsWith('/smm-weekly-reports')) {
      state.rosterReads++;
      if (state.rosterDown) return reply(503, { ok: false });
      return reply(200, { ok: true, current_week_start: '2026-12-14', managers: [manager(MAYA, 'maya', state.mine), manager(ANA, 'ana', NAMES.filter(n => !state.mine.includes(n)))], also_sees: [], covers: state.covers });
    }
    if (at.endsWith('/rest/v1/clients')) return reply(200, CLIENTS);
    if (at.endsWith('/rest/v1/team_members')) return reply(200, /id=eq\./.test(q) ? [{ email: '' }] : [ANA, MAYA]);
    if (at.endsWith('/production_deliverables_browser_v1') && /smm_approval/.test(q) && !/raw_issue_parent_id/.test(q)) {
      return reply(200, NAMES.map((n, i) => ({ id: 'd' + i, client_slug: slug(n), team: 'video', title: 'Post for ' + n, status: 'smm_approval', updated_at: '2026-12-14T10:00:00Z' })));
    }
    if (at.endsWith('/functions/v1/pto')) {
      state.overviewReads++;
      return reply(200, { ok: true, as_of_date: state.away ? '2027-01-04' : '2026-12-15', pto_enabled: true, balance: { pto_enabled: true, wellness_available: 5, sick_available: 3 }, holidays: [], members: [], absences: [],
        my_requests: [], pending_requests: [], upcoming_approved_requests: [], recent_requests: [], cover_requests: [], cover_people: [], admin_members: [] });
    }
    if (at.endsWith('/rest/v1/calendar_posts') && /scheduled_date=lt\./.test(q) && state.past) { state.pastAsked = q; return reply(200, state.past); }
    if (at.includes('/rest/v1/')) return reply(200, []);
    if (['font', 'stylesheet', 'script', 'image'].includes(req.resourceType())) return route.abort();
    return reply(200, {});
  });
  await page.goto(`${origin}/index.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.navTo === 'function' && typeof window._ptoSetFlagValue === 'function' && typeof calState === 'object' && typeof wlState === 'object');
  await page.evaluate(({ who, names }) => {
    _syncviewStaffIdentityVerified = true;
    _syncviewStaffIdentitySave({ key: 'fixture-key', role: who.role, member: who, verified_at: new Date().toISOString() });
    names.forEach(n => { clientMap[n] = { client_name: n }; if (!WL_CLIENT_NAMES.includes(n)) WL_CLIENT_NAMES.push(n); });
  }, { who: MAYA, names: NAMES });
  return { context, page, errors, state };
}
// Three weeks pass with nobody at the tab, then somebody looks at it.
async function comeBack(page) {
  await page.clock.setSystemTime(BACK);
  await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); });
}
const until = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 8000 }).then(() => true, () => false);
const todayText = page => page.evaluate(() => document.getElementById('tdyRoot').textContent);

async function main() {
  const server = await serveStatic(), origin = `http://127.0.0.1:${server.address().port}`, browser = await chromium.launch();
  try {
    console.log('--- Today ---');
    {
      const { context, page, errors, state } = await openStaff(browser, origin);
      await page.evaluate(() => navTo('today', false));
      expect(await until(page, () => /Maya Torres/.test(document.body.innerText)), 'Today shows the client Maya runs');
      expect(!/Nina Park/.test(await todayText(page)), 'and not the client Ana runs');
      const read = state.rosterReads;
      state.rosterDown = true;
      await comeBack(page);
      for (const began = Date.now(); state.rosterReads === read && Date.now() - began < 8000;) await page.waitForTimeout(50);
      expect(state.rosterReads > read, 'back in January the client list is read again');
      await page.waitForTimeout(300);
      expect(/Maya Torres/.test(await todayText(page)), 'a client list that cannot be read leaves the old one standing');
      state.rosterDown = false;
      state.mine = ['Maya Torres', 'Nina Park'];
      state.covers = [{ viewer_member_id: MAYA.id, viewer_name: MAYA.name, manager_slug: 'ana', away_name: ANA.name, from: '2027-01-04', until: '2027-01-08' }];
      await page.clock.setSystemTime(new Date(BACK.getTime() + 20 * 60 * 1000));
      await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); });
      expect(await until(page, () => /Nina Park/.test(document.body.innerText)), 'the client given to Maya meanwhile is there');
      expect(await until(page, () => /Covering for Ana until/.test(document.getElementById('tdyRoot').textContent)), 'and so is the cover that started meanwhile');
      same(errors, [], 'no page errors on Today');
      await context.close();
    }
    console.log('--- Day went by ---');
    {
      const { context, page, errors, state } = await openStaff(browser, origin);
      const rings = () => page.$$eval('.tdy-rg', els => els.map(e => e.getAttribute('aria-label')));
      await page.evaluate(() => navTo('today', false));
      await until(page, () => document.querySelector('.tdy-rg'));
      expect(!(await rings()).some(l => /Day went by/.test(l)), 'there is no such ring while there is nothing to show');
      const post = (id, client, name, scheduled_date, status) => ({ id, client: slug(client), name, scheduled_date, status, video_status: status, graphic_status: status, caption_status: 'Approved', caption: 'Words', asset_url: 'https://example.com/v', thumbnail_url: 'https://example.com/t', video_deliverable_id: null, graphic_deliverable_id: null });
      state.past = [post('c1', 'Maya Torres', 'With them', '2026-12-14', 'Client Approval'), post('c2', 'Maya Torres', 'Ready one', '2026-12-10', 'Approved'),
        post('c3', 'Nina Park', 'Not mine', '2026-12-12', 'Approved'), post('c4', 'Maya Torres', 'For today', '2026-12-15', 'Approved')];
      await page.evaluate(() => { tdyState.freshAt = 0; navTo('calendar', false); navTo('today', false); });
      expect(await until(page, () => /Day went by/.test(document.getElementById('tdyRoot')?.textContent || '')), 'the ring comes once a day went by');
      same((await rings())[0], 'Day went by: 2', "first of the rings: the person's own clients, and not today's post");
      expect(/scheduled_date=gte\.2026-11-15&scheduled_date=lt\.2026-12-15&status=not\.in\.\(Archived,Posted,Scheduled,N\/A\)/.test(state.pastAsked), 'asked for the last 30 days, without what went out or is booked (' + state.pastAsked + ')');
      await page.click('[data-tdy-key="job-past"]');
      const rows = await page.$$eval('#tdyRoot .tdy-rw', els => els.map(e => [e.querySelector('.tdy-tt').textContent, e.querySelector('.tdy-dp').className, e.querySelector('.tdy-go-s').firstChild.textContent, e.querySelector('.tdy-b').textContent.trim()].join(' | ')));
      same(rows, ['Ready one | tdy-dp red | Not scheduled yet | Schedule', 'With them | tdy-dp red | With the client | Remind client'], 'longest ago first, with who has it and the one thing to press');
      const opened = await page.evaluate(() => { let url = ''; window.open = u => { url = u; }; document.querySelector('#tdyRoot .tdy-tt').click(); return url; });
      expect(/mayatorresfixture\/c2$/.test(opened), 'a row opens its card (' + opened + ')');
      same(errors, [], 'no page errors with Day went by');
      await context.close();
    }
    console.log('--- Calendar ---');
    {
      const { context, page, errors } = await openStaff(browser, origin);
      const cursors = () => page.evaluate(() => [calState.monthCursor, calState.weekCursor]);
      await page.evaluate(name => { navTo('calendar', false); onCalClientChange(name); }, NAMES[0]);
      await until(page, () => calState.client && !calState.loading && document.getElementById('calBody'));
      await page.evaluate(() => onCalViewChange('month'));
      expect(await until(page, () => /December 2026/.test(document.getElementById('calBody').innerText + document.body.innerText)), 'Month opens on December');
      same(await cursors(), ['2026-12-01', '2026-12-14'], 'December, week of the 14th');
      await comeBack(page);
      await until(page, () => calState.monthCursor === '2027-01-01');
      same(await cursors(), ['2027-01-01', '2027-01-04'], 'back in January the open tab is on this month and this week');
      expect(await until(page, () => /January 2027/.test(document.body.innerText)), 'and Month is drawn again with January');
      same(errors, [], 'no page errors on Calendar');
      await context.close();
    }
    {
      const { context, page } = await openStaff(browser, origin);
      await page.evaluate(name => { navTo('calendar', false); onCalClientChange(name); }, NAMES[0]);
      await until(page, () => calState.client && !calState.loading && document.getElementById('calBody'));
      await page.evaluate(() => { onCalViewChange('month'); calMonthShift(-1); });
      await comeBack(page);
      await page.waitForTimeout(400);
      same(await page.evaluate(() => [calState.monthCursor, calState.weekCursor]), ['2026-11-01', '2027-01-04'], 'a month the reader had gone to stays; the week they had not touched moves');
      await context.close();
    }
    console.log('--- Workload ---');
    {
      const { context, page } = await openStaff(browser, origin);
      const week = () => page.evaluate(() => [wlState.weekStart, wlState.year, wlState.month]);
      await page.evaluate(() => navTo('workload', false));
      await until(page, () => wlState.weekStart && document.querySelector('.workload-view'));
      same(await week(), ['2026-12-14', 2026, 11], 'Workload opens on the week of the 14th');
      await comeBack(page);
      await page.evaluate(() => { navTo('today', false); navTo('workload', false); });
      await until(page, () => wlState.weekStart === '2027-01-04');
      same(await week(), ['2027-01-04', 2027, 0], 'back in January it is on this week');
      await context.close();
    }
    console.log('--- Time Off ---');
    {
      const { context, page, state } = await openStaff(browser, origin);
      await page.evaluate(() => { _ptoSetFlagValue({ mode: 'on' }); navTo('time-off', false); });
      expect(await until(page, () => document.getElementById('ptoRoot') && _ptoState.overview && !_ptoState.loading), 'Time Off opens');
      const read = state.overviewReads;
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await page.waitForTimeout(300);
      same(state.overviewReads, read, 'looking at it again the same day reads nothing');
      state.away = 'x';
      await comeBack(page);
      expect(await until(page, () => _ptoState.overview.as_of_date === '2027-01-04'), 'on a later day who is away is read again');
      await context.close();
    }
    console.log('--- A client link ---');
    {
      const t = await fixture.openClient(browser, origin, { flags: 'on', finished: true });
      const ready = p => p.waitForFunction(() => typeof calState === 'object' && calState.client && !calState.loading && document.getElementById('calBody'), null, { timeout: 20000 });
      const month = p => p.evaluate(() => calState.monthCursor);
      await ready(t.page);
      const now = await month(t.page);
      await t.page.evaluate(() => { onCalViewChange('month'); calMonthShift(-1); });
      const before = await month(t.page);
      expect(before < now, 'the client goes a month back');
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await ready(t.page);
      same(await month(t.page), before, 'a refresh keeps that month');
      // The same browser, a new visit: what is kept for good is still there, what was kept for the visit is not.
      await t.page.evaluate(() => sessionStorage.clear());
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await ready(t.page);
      same(await month(t.page), now, 'the next visit starts on the current month');
      await t.ctx.close();
    }
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error(`\n${failures.length} failed, ${checks} passed`); process.exit(1); }
  console.log(`\nAll ${checks} checks passed`);
}
main().catch(e => { console.error(e); process.exit(1); });
