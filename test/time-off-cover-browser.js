'use strict';
/*
 * Cover for an account manager who is away (Sidney, 23 Dec 2026), on the real page.
 *
 *  - Time Off (admin): approving an account manager's time off asks who covers and puts the picker one key away; the
 *    choice is saved on that time off, can be changed or taken back, and goes back to what is saved when a save fails.
 *    Time off of someone who runs no clients asks nothing.
 *  - The person who covers: "Covering for ... until ..." in the client menu and on Today, under their own clients, with
 *    the away person's work counted on Today. A kept copy that has ended is not shown.
 *  - Searching any client says who runs it, and who covers for them.
 *  - A client given to another account manager (25 Dec 2026): pages that stay open follow within five minutes.
 *
 * Fully offline, invented people and clients; no hosted credentials. COVER_SHOT_DIR saves pictures.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');

const SHOTS = process.env.COVER_SHOT_DIR || '';
const failures = [];
let checks = 0;
const expect = (value, message) => { if (value) checks++; else { failures.push(message); console.error('FAIL  ' + message); } };
// Every day is counted from today, so no month or year is written down here.
const day = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); };
// How the page writes a day ("Tue 29 Dec" or "Tue, 29 Dec") depends on the browser, so the browser is asked, not Node.
let dayWords = {};
const words = iso => dayWords[iso];
async function readDayWords(browser) {
  const page = await browser.newPage();
  dayWords = await page.evaluate(list => Object.fromEntries(list.map(iso => [iso, new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })])), Array.from({ length: 60 }, (_, i) => day(i - 10)));
  await page.close();
}
const ADMIN = { id: '00000000-0000-4000-8000-000000000301', name: 'Kit Admin', role: 'admin', team: null, active: true };
const ANA = { id: '00000000-0000-4000-8000-000000000302', name: 'Ana Fixture', role: 'smm', team: null, active: true };
const MAYA = { id: '00000000-0000-4000-8000-000000000303', name: 'Maya Fixture', role: 'smm', team: null, active: true };
const EDITOR = { id: '00000000-0000-4000-8000-000000000304', name: 'Eli Fixture', role: 'editor', team: 'video', active: true };
const ROBOT = { id: '00000000-0000-4000-8000-000000000306', name: 'Fixture Robot', role: 'smm', team: null, active: true };   // in no list of people
const MINE = ['Maya Torres', 'Nina Park', 'Otto Lind'], ANAS = ['Dr. Drew Hall', 'Lena Fischer', 'Priya Nair'];
const slug = n => n.toLowerCase().replace(/[^a-z]/g, '') + 'fixture';
const CLIENTS = [...MINE, ...ANAS, 'Sam Rivers'].map(n => ({ slug: slug(n), display_name: n, active: true, kind: 'client' }));
const MANAGERS = [{ slug: 'maya', name: MAYA.name, email: '', active: true, source_clients: MINE }, { slug: 'ana', name: ANA.name, email: '', active: true, source_clients: ANAS }];
const COVER = { viewer_member_id: MAYA.id, viewer_name: MAYA.name, manager_slug: 'ana', away_name: ANA.name, from: day(-1), until: day(3) };

const request = (id, who, from, to, status) => ({ id, member_id: who.id, member_name: who.name, type: 'wellness', start_date: from, end_date: to, days: 3, status, note: '', source: 'syncview', requested_at: day(-3) + 'T12:00:00Z' });
function timeOff() {
  const ana = { ...request('req-ana', ANA, day(5), day(8), 'pending'), note: 'https://example.com/' + 'a'.repeat(260) }, eli = request('req-eli', EDITOR, day(6), day(6), 'pending');
  return { ok: true, as_of_date: day(0), pto_enabled: true, balance: { pto_enabled: true, wellness_available: 5, sick_available: 3 }, holidays: [], members: [], absences: [], my_requests: [],
    pending_requests: [ana, eli], upcoming_approved_requests: [], recent_requests: [], cover_requests: [],
    cover_people: [{ member_id: ADMIN.id, name: ADMIN.name, away: [] }, { member_id: ANA.id, name: ANA.name, away: [] }, { member_id: MAYA.id, name: MAYA.name, away: [] }, { member_id: '00000000-0000-4000-8000-000000000305', name: 'Rob Fixture', away: [[day(8), day(9)]] }, { member_id: ROBOT.id, name: ROBOT.name, away: [] }],
    admin_members: [ADMIN, ANA, MAYA, EDITOR, ROBOT].map(m => ({ member_id: m.id, name: m.name, role: m.role, pto_start_date: day(-400), pto_enabled: true, wellness_available: 5, sick_available: 3 })) };
}

async function open(browser, origin, who, opts = {}) {
  const context = await browser.newContext({ viewport: { width: opts.width || 1360, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, colorScheme: 'light' });
  const page = await context.newPage(), errors = [], writes = [], state = { overview: timeOff(), refuse: '' };
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(({ who, keep, dark }) => {
    localStorage.setItem('syncview_staff_identity_v1', JSON.stringify({ key: 'fixture-key', role: who.role, member: who, verified_at: new Date().toISOString() }));
    sessionStorage.setItem('syncview_kasper_unlocked', 'ok');
    if (dark) localStorage.setItem('syncview_theme', 'dark'); else localStorage.removeItem('syncview_theme');
    if (keep) localStorage.setItem('sv_my_clients_v1', JSON.stringify(keep));
  }, { who, keep: opts.keep || null, dark: !!opts.dark });
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.hostname === '127.0.0.1') return route.continue();
    const reply = (status, data) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(data) });
    const at = decodeURIComponent(url.pathname), q = decodeURIComponent(url.search);
    if (req.method() === 'OPTIONS') return reply(200, {});
    if (at.endsWith('/key-verify')) return reply(200, { ok: true, mode: 'permissive', role: who.role, member: who });
    if (at.endsWith('/syncview_runtime_flags')) return reply(200, /pto_v1/.test(q) ? [{ key: 'pto_v1', value: { mode: 'on' } }] : []);
    if (at.endsWith('/smm-weekly-reports')) { if (opts.slowRoster) await new Promise(r => setTimeout(r, opts.slowRoster)); return reply(200, { ok: true, current_week_start: day(0), managers: opts.managers || MANAGERS, also_sees: [], covers: opts.covers || [] }); }
    if (at.endsWith('/rest/v1/clients')) return reply(200, CLIENTS);
    if (at.endsWith('/rest/v1/team_members')) return reply(200, /id=eq\./.test(q) ? [{ email: '' }] : [ADMIN, ANA, MAYA, EDITOR]);
    if (at.endsWith('/production_deliverables_browser_v1') && /smm_approval/.test(q) && !/raw_issue_parent_id/.test(q)) return reply(200, [...MINE, ...ANAS, 'Sam Rivers'].map((n, i) => ({ id: 'd' + i, client_slug: slug(n), team: 'video', kind: 'video', title: 'Video ' + (i + 1), status: 'smm_approval', status_at: new Date().toISOString(), assignee_id: null, due_date: day(1), origin: 'calendar', card_id: null, linear_issue_uuid: null })));
    if (at.endsWith('/functions/v1/pto')) {
      const body = req.method() === 'POST' ? req.postDataJSON() : {}, action = url.searchParams.get('action') || body.action, ov = state.overview;
      if (action === 'overview') return reply(200, ov);
      writes.push(body);
      if (action === 'decide') {
        const row = ov.pending_requests.find(r => r.id === body.request_id);
        ov.pending_requests = ov.pending_requests.filter(r => r !== row); row.status = body.decision; ov.upcoming_approved_requests.push(row);
        if (row.member_id === ANA.id) ov.cover_requests.push({ ...row, cover_member_id: null });
        return reply(200, { ok: true, request: row });
      }
      if (action === 'set_cover') {
        if (state.refuse) return reply(503, { ok: false, error: state.refuse });
        const row = ov.cover_requests.find(r => r.id === body.request_id), person = ov.cover_people.find(p => p.member_id === body.cover_member_id);
        row.cover_member_id = body.cover_member_id || null;
        return reply(200, { ok: true, request_id: row.id, cover_member_id: row.cover_member_id, cover_name: person ? person.name : '' });
      }
      return reply(400, { ok: false, error: 'unexpected' });
    }
    if (at.includes('/rest/v1/')) return reply(200, []);
    if (['font', 'stylesheet'].includes(req.resourceType()) && SHOTS) return route.continue();
    if (['font', 'stylesheet', 'script', 'image'].includes(req.resourceType())) return route.abort();
    return reply(200, {});
  });
  await page.goto(`${origin}/index.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.navTo === 'function' && typeof window._ptoSetFlagValue === 'function' && typeof svClientPopToggle === 'function');
  await page.evaluate(({ who, names }) => {
    _syncviewStaffIdentityVerified = true;
    _syncviewStaffIdentitySave({ key: 'fixture-key', role: who.role, member: who, verified_at: new Date().toISOString() });
    names.forEach(n => { clientMap[n] = { client_name: n }; if (!WL_CLIENT_NAMES.includes(n)) WL_CLIENT_NAMES.push(n); });
  }, { who, names: CLIENTS.map(c => c.display_name) });
  return { context, page, errors, writes, state };
}
const shot = async (page, name, clip) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.waitForTimeout(500); await page.screenshot({ path: path.join(SHOTS, name + '.png'), ...(clip ? { clip } : {}) }); } };
const menu = page => page.evaluate(() => [...document.querySelectorAll('#svClientResults .sv-client-list')].map(l => ({ label: document.getElementById(l.id + '-label')?.textContent || '', names: [...l.querySelectorAll('[data-sv-client]')].map(r => r.dataset.svClient) })));

async function main() {
  const server = await serveStatic(), origin = `http://127.0.0.1:${server.address().port}`, browser = await chromium.launch();
  await readDayWords(browser);
  try {
    // ── The admin approves and is asked ──
    {
      const { context, page, errors, writes, state } = await open(browser, origin, ADMIN, { dark: process.env.COVER_DARK === '1' });
      await page.evaluate(() => { _ptoSetFlagValue({ mode: 'on' }); _kasperState.tab = 'time-off'; navTo('kasper', false); });
      await page.waitForSelector('[data-pto-request-id="req-ana"]', { timeout: 15000 });
      expect(!(await page.$('[data-pto-cover]')), 'nothing is asked while no account manager has approved time off');
      // A day box is a button, which centres what is in it unless told not to: the numbers floated mid-box.
      const tops = await page.$$eval('button.pto-cal-day', days => [...new Set(days.filter(d => d.offsetParent).map(d => Math.round(d.firstElementChild.getBoundingClientRect().top - d.getBoundingClientRect().top)))]);
      expect(tops.length === 1, 'every day number sits at the top of its box on the team calendar: ' + tops.join());
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'a long pasted link in a note wraps instead of widening the page');
      const oneDay = await page.textContent('[data-pto-request-id="req-eli"]');
      expect(!/[A-Z][a-z]{2} \d+ – [A-Z]/.test(oneDay), 'a one day request names the day once: ' + oneDay.replace(/\s+/g, ' '));
      await page.click('[data-pto-request-id="req-eli"] button.approve');
      await page.waitForFunction(() => !document.querySelector('[data-pto-request-id="req-eli"]'));
      expect(!(await page.$('[data-pto-cover]')), 'approving an editor asks nothing');
      await page.click('[data-pto-request-id="req-ana"] button.approve');
      await page.waitForSelector('[data-pto-cover="req-ana"]', { timeout: 5000 });
      await page.waitForFunction(() => /Who covers for Ana\?/.test(document.querySelector('.sv-toast')?.textContent || ''), null, { timeout: 4000 }).catch(() => {});
      expect(/Approved\. Who covers for Ana\?/.test(await page.evaluate(() => document.querySelector('.sv-toast')?.textContent || '')), 'approving an account manager asks who covers');
      expect(await page.evaluate(() => document.activeElement?.id === 'ptoCoverreqanaBtn'), 'and the picker has the focus');
      await page.waitForTimeout(500);
      await page.click('#ptoCoverreqanaBtn');
      const options = await page.$$eval('#ptoCoverreqanaMenu [data-sv-select-option]', els => els.map(e => e.textContent.trim()));
      expect(options.join() === 'Nobody yet,Kit Admin,Maya Fixture,Rob FixtureAway too', 'it offers everyone who can cover but the person away, and says who is away too: ' + options.join());
      expect(await page.evaluate(n => document.body.textContent.includes('Eli Fixture') && !document.body.textContent.includes(n), ROBOT.name), 'a robot is not among the people of Time Off');
      await shot(page, 'time-off-who-covers' + (process.env.COVER_DARK === '1' ? '-dark' : ''));
      await page.click(`#ptoCoverreqanaMenu [data-value="${MAYA.id}"]`);
      await page.waitForFunction(() => /Maya covers for Ana/.test(document.querySelector('.sv-toast')?.textContent || ''), null, { timeout: 4000 }).catch(() => {});
      const sent = writes.filter(w => w.action === 'set_cover');
      expect(sent.length === 1 && sent[0].request_id === 'req-ana' && sent[0].cover_member_id === MAYA.id && sent[0].actor_member_id === ADMIN.id, 'one press saves it on that time off, signed as the admin');
      const label = () => page.textContent('#ptoCoverreqanaLabel');
      expect(await label() === 'Maya Fixture', 'the row shows who covers');
      state.refuse = 'cover_not_ready';
      await page.click('#ptoCoverreqanaBtn'); await page.click(`#ptoCoverreqanaMenu [data-value="${ADMIN.id}"]`);
      await page.waitForFunction(() => /Nothing was saved/.test(document.querySelector('.sv-toast')?.textContent || ''), null, { timeout: 4000 }).catch(() => {});
      expect(await label() === 'Maya Fixture' && await page.isEnabled('#ptoCoverreqanaBtn'), 'a save that fails says so and goes back to who is saved');
      state.refuse = '';
      await page.click('#ptoCoverreqanaBtn'); await page.click('#ptoCoverreqanaMenu [data-value=""]');
      await page.waitForFunction(() => /Nobody covers for Ana/.test(document.querySelector('.sv-toast')?.textContent || ''), null, { timeout: 4000 }).catch(() => {});
      expect(state.overview.cover_requests[0].cover_member_id === null && await label() === 'Nobody yet', 'it can be taken back');
      expect(!errors.length, 'no page errors on Time Off: ' + errors.join('; '));
      await context.close();
    }
    // ── The person who covers ──
    for (const dark of SHOTS ? [false, true] : [false]) {
      const { context, page, errors } = await open(browser, origin, MAYA, { covers: [COVER], dark });
      await page.evaluate(() => navTo('today'));
      const until = 'Covering for Ana until ' + words(COVER.until);
      await page.waitForFunction(t => document.getElementById('tdyRoot')?.textContent.includes(t), until, { timeout: 15000 }).catch(() => {});
      const groups = await page.$$eval('.tdy-clients .tdy-cl-g', els => els.map(e => ({ label: e.querySelector('.tdy-cl-lab').textContent, names: [...e.querySelectorAll('.tdy-cl-n')].map(n => n.textContent) })));
      expect(JSON.stringify(groups) === JSON.stringify([{ label: 'Your clients', names: MINE }, { label: until, names: ANAS }]), 'Today lists their own clients, then the ones they cover for, with the last day: ' + JSON.stringify(groups));
      const rows = await page.$$eval('#tdyRoot .tdy-rw .tdy-tt', els => els.map(e => e.textContent));
      expect(rows.length === 6 && !rows.includes('Video 7'), "Today counts Ana's work too, and nobody else's: " + rows.join());
      await shot(page, 'today-covering' + (dark ? '-dark' : ''));
      await page.click('#svClientBadge');
      await page.waitForFunction(t => document.getElementById('svClientResults')?.textContent.includes(t), until, { timeout: 5000 }).catch(() => {});
      const secs = await menu(page);
      expect(JSON.stringify(secs) === JSON.stringify([{ label: 'My clients', names: MINE }, { label: until, names: ANAS }]), 'the client menu has the same two groups: ' + JSON.stringify(secs));
      await shot(page, 'menu-covering' + (dark ? '-dark' : ''), { x: 0, y: 0, width: 760, height: 460 });
      await page.fill('#svClientSearch', 'len');
      const said = await page.$$eval('#svClientResults .sv-client-row', els => els.map(e => e.querySelector('.sv-client-row-name').textContent + ' | ' + (e.querySelector('.sv-client-row-who')?.textContent || '')));
      expect(said.join() === 'Lena Fischer | Ana, Maya covers', 'searching says who runs a client and who covers: ' + said.join());
      await shot(page, 'menu-search' + (dark ? '-dark' : ''), { x: 0, y: 0, width: 760, height: 300 });
      await page.fill('#svClientSearch', 'sam');
      expect(!(await page.$('#svClientResults .sv-client-row-who')), 'a client nobody runs says nothing');
      expect(!errors.length, 'no page errors for the person who covers: ' + errors.join('; '));
      await context.close();
    }
    // ── Nobody covers, and a copy kept from last week ──
    {
      const keep = { id: MAYA.id + '|smm|' + MAYA.name, names: MINE, covers: [{ away: 'Ana', until: day(-1), names: ANAS }] };
      const { context, page } = await open(browser, origin, MAYA, { keep, slowRoster: 2500 });
      await page.evaluate(() => navTo('calendar'));
      await page.click('#svClientBadge');
      const early = await menu(page);
      expect(early.length && early[0].names.join() === MINE.join() && !early.some(s => /Covering/.test(s.label)), 'a cover that has ended is not shown from the kept copy: ' + JSON.stringify(early));
      await page.waitForTimeout(3200);
      expect(!(await menu(page)).some(s => /Covering/.test(s.label)), 'and not once the list is read again');
      await context.close();
    }
    // ── A client changes account manager while the page of the new one stays open ──
    {
      const opts = {}, { context, page, errors } = await open(browser, origin, MAYA, opts);
      const list = async () => { await page.click('#svClientBadge'); await page.waitForTimeout(700); const m = await menu(page); await page.keyboard.press('Escape'); await page.waitForTimeout(150); return (m.find(s => s.label === 'My clients') || { names: [] }).names.join(); };
      const later = min => page.evaluate(ms => { const now = Date.now; Date.now = () => now() + ms; }, min * 60 * 1000);
      await page.evaluate(() => navTo('today'));
      await page.waitForSelector('.tdy-clients', { timeout: 15000 });
      expect(await list() === MINE.join(), 'the menu starts with their own clients');
      opts.managers = [{ ...MANAGERS[0], source_clients: [...MINE, 'Lena Fischer'] }, { ...MANAGERS[1], source_clients: ANAS.filter(n => n !== 'Lena Fischer') }];
      await later(6); await list();   // opening it reads the list again behind what is shown
      expect((await list()).includes('Lena Fischer'), 'a client given to them shows in My clients without a refresh: ' + await list());
      await page.click('#svClientBadge'); await page.fill('#svClientSearch', 'len');
      expect(await page.evaluate(() => document.querySelector('#svClientResults .sv-client-row-who')?.textContent) === 'Maya', 'and the search names the new account manager');
      await page.keyboard.press('Escape');
      await page.evaluate(() => navTo('calendar')); await page.evaluate(() => navTo('today'));
      await page.waitForFunction(() => /Lena Fischer/.test(document.querySelector('.tdy-clients')?.textContent || ''), null, { timeout: 5000 }).catch(() => {});
      expect(/Lena Fischer/.test(await page.textContent('.tdy-clients')), 'and so does Today at its next opening');
      opts.managers = null; await later(6);
      await page.route('**/smm-weekly-reports*', r => r.fulfill({ status: 503, body: '{}' }));
      await list();
      expect((await list()).includes('Lena Fischer'), 'a read that fails keeps the list that is there');
      // A slow older read that ends after a newer one does not bring the old list back.
      const slow = await page.evaluate(async () => {
        const real = window.fetch, answers = [];
        window.fetch = (u, o) => /smm-weekly-reports/.test(String(u && u.url || u)) ? new Promise(r => answers.push(r)) : real(u, o);
        const reply = name => new Response(JSON.stringify({ ok: true, managers: [{ slug: 'maya', name, source_clients: [] }], also_sees: [], covers: [] }));
        const older = _tdyRoster(true), newer = _tdyRoster(true);
        await new Promise(r => setTimeout(r, 50));
        answers[1](reply('newer')); await newer; answers[0](reply('older')); await older;
        window.fetch = real;
        return _srpState.managers[0].name;
      });
      expect(slow === 'newer', 'the newest read of who runs which client wins: ' + slow);
      expect(!errors.length, 'no page errors when a client changes hands: ' + errors.join('; '));
      await context.close();
    }
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error(`time-off-cover-browser: ${failures.length} failed, ${checks} passed`); process.exit(1); }
  console.log(`time-off-cover-browser: PASS (${checks} checks)`);
}
main().catch(e => { console.error(e); process.exit(1); });
