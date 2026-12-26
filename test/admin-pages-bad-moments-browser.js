'use strict';
/* admin-pages-bad-moments-browser.js -- the admin pages when something goes wrong halfway, in a real browser, fully offline.
 *
 *   1  Sales Intake: while an agreement is being sent, leaving the page and coming back does not offer Send again (a
 *      second press is a second real contract). A lost line says it may have gone out; a plain refusal says it did not.
 *      Leaving right after typing keeps the form.
 *   2  Time Off (admin): approving one request keeps the note typed on another and the half-filled forms, and empties
 *      only the form that was sent. Coming back to the tab shows a request made meanwhile.
 *   3  Client Credentials: a refresh that fails keeps the list on screen and offers Try again. Closing the Add or Edit
 *      box with something typed asks first.
 *   4  Clients: a line that drops while a client is created, moved or edited never says "Nothing was made" or "Nothing
 *      was changed": nobody knows yet.
 *
 *   5  Time Off (admin): a request says the days left and who else is away then, and says nothing about days it was not told.
 *
 * Every backend answer is local; the live Sales Intake address is never reached. Made-up people and clients only.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffIdentity } = require('../qa/staff-gate-seed.js');

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const ADMIN = { id: '00000000-0000-4000-8000-000000000301', name: 'Kit Admin', role: 'admin', team: null, active: true };
const day = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); };
// A Monday far enough on that Monday to Wednesday holds no paid holiday the page is told about.
const monday = (n => { while (new Date(day(n) + 'T12:00:00').getDay() !== 1) n++; return n; })(12);
const PEOPLE = [['302', 'Ana Fixture'], ['303', 'Ben Fixture'], ['304', 'Cleo Fixture']].map(([n, name]) => ({ member_id: '00000000-0000-4000-8000-000000000' + n, name, role: 'editor', team: 'video', pto_enabled: true, pto_start_date: day(-400), wellness_available: 5, sick_available: 3 }));
const request = (id, who, from) => ({ id, member_id: who.member_id, member_name: who.name, type: 'wellness', start_date: day(from), end_date: day(from), days: 1, status: 'pending', note: '', source: 'syncview', requested_at: day(-3) + 'T12:00:00Z' });
const LOGIN = { id: 'c1', client_slug: 'fixtureclient', client_name: 'Fixture Client', platform: 'instagram', label: '', handle: '@fixture', password: 'made-up-pass', status: 'active', notes: '', source: 'manual', raw_import: null };
const CLIENT = { slug: 'fixtureclient', display_name: 'Fixture Client', email: 'a@example.invalid', extra: {}, source: 'syncview', archived_at: null, created_at: '2026-09-25T06:00:00Z', updated_at: '2026-09-25T06:00:00Z' };
let failures = 0;
const ok = (value, message) => { if (value) console.log('  ok  ' + message); else { failures++; console.error('FAIL  ' + message); } };

(async () => {
  const server = await serveStatic(), browser = await chromium.launch(), errors = [];
  const st = { sent: [], intake: 'wait', release: null, creds: 'ok', saved: 0, drop: false, stray: [],
    pto: { ok: true, as_of_date: day(0), pto_enabled: true, holidays: [], members: [], absences: [], my_requests: [], upcoming_approved_requests: [], recent_requests: [], cover_requests: [], cover_people: [], admin_members: PEOPLE, pending_requests: [request('r1', PEOPLE[0], 5), request('r2', PEOPLE[1], 9)] } };
  try {
    const context = await browser.newContext({ viewport: { width: 1360, height: 900 }, serviceWorkers: 'block' });
    await seedStaffIdentity(context, ADMIN);
    await context.addInitScript(() => sessionStorage.setItem('syncview_kasper_unlocked', 'ok'));
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
      const r = route.request(), url = new URL(r.url()), at = url.pathname;
      const reply = (body, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: cors, body: JSON.stringify(body) }).catch(() => {});
      if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const body = r.method() === 'POST' ? JSON.parse(r.postData() || '{}') : {};
      if (/sales-intake/.test(at)) {
        st.sent.push(body);
        if (st.intake === 'wait') await new Promise(done => { st.release = done; });
        if (st.intake === 'drop') return route.abort();
        if (st.intake === 'refuse') return reply({ error: 'bad' }, 400);
        return reply({ ok: true, contract_id: 'made-up' });
      }
      if (/key-verify/.test(at)) return reply({ ok: true, mode: 'permissive', role: 'admin', member: ADMIN });
      if (/syncview_runtime_flags/.test(at)) return reply(/pto_v1/.test(decodeURIComponent(url.search)) ? [{ key: 'pto_v1', value: { mode: 'on' } }] : []);
      if (/functions\/v1\/pto$/.test(at)) {
        const action = url.searchParams.get('action');
        if (action === 'decide') st.pto.pending_requests = st.pto.pending_requests.filter(x => x.id !== body.request_id);
        return reply(action === 'overview' ? st.pto : { ok: true });
      }
      if (/client-credentials$/.test(at)) {
        if (body.action === 'upsert') st.saved++;
        if (body.action === 'list') return st.creds === 'ok' ? reply({ ok: true, credentials: [LOGIN] }) : reply({ ok: false, error: 'read_failed' }, 503);
        return reply({ ok: true });
      }
      if (/analytics-read$/.test(at)) return reply({ ok: true, principal: 'staff', authority: { source: 'syncview' }, clients: [CLIENT] });
      if (/client-profile-write$/.test(at)) {
        if (body.action === 'list_managers') return reply({ ok: true, managers: [{ slug: 'one', name: 'Manager One' }, { slug: 'two', name: 'Manager Two' }], assignments: { fixtureclient: 'one' } });
        return st.drop ? route.abort() : reply({ ok: true, edits: [], manager_moves: [] });
      }
      return reply(/\/rest\/v1\//.test(at) ? [] : {});
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.svArea === 'function', null, { timeout: 30000 });
    await page.evaluate(() => window.svArea('kasper'));
    await page.waitForFunction(() => typeof window._siSubmit === 'function' && _syncviewStaffCan('credentials'), null, { timeout: 30000 });
    await page.evaluate(() => { window._ptoSetFlagValue({ mode: 'on' }); navTo('kasper', false); });
    const go = async (tab, seen) => { await page.evaluate(t => _kasperGotoTab(t), tab); await page.waitForSelector(seen, { timeout: 15000 }); };
    const toast = () => page.evaluate(() => document.querySelector('.sv-toast')?.textContent || '');

    // ── 1 Sales Intake ──
    await go('sales-intake', '#siForm');
    const fill = () => page.evaluate(() => {
      const set = (k, v) => { const e = document.querySelector(`[data-si="${k}"]`); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); };
      const pick = (k, v) => { const e = document.querySelector(`[data-si-radio="${k}"] input[value="${v}"]`); e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); };
      pick('payment_processor', 'stripe'); pick('billing_type', 'monthly'); pick('termination_clause_type', 'regular');
      set('client_name', 'Fixture Person'); set('instagram', '@fixture'); set('client_email', 'fixture@example.invalid'); set('client_phone', '+1 555 010 0199'); set('deliverables', 'Made-up work');
    });
    await fill();
    await page.fill('[data-si="deliverables"]', 'Made-up work, last words');
    await go('time-off', '.pto-request-card');
    await page.waitForTimeout(800);
    await go('sales-intake', '#siForm');
    ok(await page.inputValue('[data-si="client_name"]') === 'Fixture Person' && await page.inputValue('[data-si="deliverables"]') === 'Made-up work, last words', '1: leaving right after typing keeps the whole form');
    await fill();
    await page.waitForTimeout(800);
    await page.click('#siSubmit');
    await page.waitForTimeout(300);
    ok(st.sent.length === 1, '1: one press sends once (' + st.sent.length + ') ' + await page.textContent('#siErr'));
    await go('time-off', '.pto-request-card');
    await go('sales-intake', '#siForm');
    const again = await page.isEnabled('#siSubmit');
    await page.evaluate(() => _siSubmit());
    await page.waitForTimeout(300);
    ok(!again && st.sent.length === 1, '1: coming back while it is being sent does not offer Send again, nor send twice (' + st.sent.length + ' sent)');
    st.intake = 'ok'; st.release();
    await page.waitForSelector('.si-done', { timeout: 5000 }).catch(() => {});
    ok(await page.locator('.si-done').count() === 1, '1: and the answer lands on the page');
    await go('time-off', '.pto-request-card'); await go('sales-intake', '#siForm');
    ok(await page.isEnabled('#siSubmit') && !await page.inputValue('[data-si="client_name"]'), '1: afterwards a new, empty form can be sent');
    for (const [how, may] of [['drop', true], ['refuse', false]]) {
      st.intake = how; await fill(); await page.click('#siSubmit');
      await page.waitForFunction(() => document.getElementById('siErr').style.display === 'block' && !document.getElementById('siSubmit').disabled, null, { timeout: 5000 });
      const said = await page.textContent('#siErr');
      ok(/may have gone out/.test(said) === may, `1: ${how === 'drop' ? 'a lost line says it may have gone out' : 'a refusal does not'}: ${said}`);
    }

    // ── 2 Time Off ──
    await go('time-off', '[data-pto-request-id="r2"]');
    // ── 5 What a request says beside its dates ──
    const says = id => page.locator(`[data-pto-request-id="${id}"] [data-pto-context]`).allTextContents();
    ok((await says('r1')).join() === 'Nobody else away', '5: no days are named when the server sent none: ' + (await says('r1')).join());
    const [mon, wed] = [monday, monday + 2], plain = st.pto.pending_requests;
    st.pto.pending_requests = [{ ...request('r1', PEOPLE[0], mon), end_date: day(wed), days: 3, available: 5 }, { ...request('r2', PEOPLE[1], wed), type: 'sick', available: 0.5 }];
    st.pto.absences = [{ member_name: PEOPLE[2].name, start_date: day(mon - 3), end_date: day(mon + 9) }, { member_name: PEOPLE[1].name, start_date: day(mon + 30), end_date: day(mon + 30) }];
    await page.evaluate(() => _ptoLoadAdmin(true));
    await page.waitForFunction(() => document.querySelectorAll('[data-pto-context]').length === 4);
    const short = await page.evaluate(iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), day(wed));
    ok((await says('r1')).join(' | ') === `5 wellness days left, 2 after this | Also away: Cleo Fixture, Ben Fixture ${short} (asked, not approved)`, '5: days left, and who is away on which of those days: ' + (await says('r1')).join(' | '));
    ok((await says('r2')).join(' | ') === '0.5 sick days left, not enough for this | Also away: Cleo Fixture, Ana Fixture (asked, not approved)', '5: too few days is said: ' + (await says('r2')).join(' | '));
    st.pto.pending_requests = plain; st.pto.absences = [];
    await page.evaluate(() => _ptoLoadAdmin(true));
    await page.waitForFunction(() => document.querySelectorAll('[data-pto-context]').length === 2);
    const note = '[data-pto-request-id="r2"] [data-pto-decision-note]';
    await page.fill(note, 'Please hand over first');
    await page.fill('#ptoAdjustReason', 'Carried over');
    await page.fill('#ptoAdjustDelta', '1.5');
    await page.fill('#ptoLogNote', 'Called in sick');
    await page.click('#ptoLogMemberBtn'); await page.click(`#ptoLogMemberMenu [data-value="${PEOPLE[2].member_id}"]`);
    await page.click('[data-pto-request-id="r1"] button.approve');
    await page.waitForFunction(() => document.querySelector('[data-pto-request-id="r2"]') && !document.querySelector('[data-pto-request-id="r1"]'), null, { timeout: 5000 });
    const typed = async () => [await page.inputValue(note), await page.inputValue('#ptoAdjustReason'), await page.inputValue('#ptoAdjustDelta'), await page.inputValue('#ptoLogNote'), (await page.textContent('#ptoLogMemberLabel')).trim()].join(' | ');
    const all = 'Please hand over first | Carried over | 1.5 | Called in sick | Cleo Fixture';
    ok(await typed() === all, '2: approving one request keeps what was typed elsewhere: ' + await typed());
    st.pto.pending_requests.push(request('r3', PEOPLE[2], 12));
    await go('sales-intake', '#siForm'); await go('time-off', note);
    await page.waitForSelector('[data-pto-request-id="r3"]', { timeout: 5000 }).catch(() => {});
    ok(await page.locator('[data-pto-request-id="r3"]').count() === 1, '2: coming back to the tab shows a request made meanwhile');
    await page.fill(note, 'Please hand over first'); await page.fill('#ptoAdjustReason', 'Carried over'); await page.fill('#ptoAdjustDelta', '1');
    await page.click('#ptoAdjustMemberBtn'); await page.click(`#ptoAdjustMemberMenu [data-value="${PEOPLE[0].member_id}"]`);
    await page.click('#ptoAdjustReason >> xpath=ancestor::form >> button[type=submit]');
    await page.waitForFunction(() => document.getElementById('ptoAdjustReason')?.value === '' && document.querySelector('[data-pto-request-id="r2"]'), null, { timeout: 5000 }).catch(() => {});
    ok(await page.inputValue('#ptoAdjustReason') === '' && await page.inputValue('#ptoAdjustDelta') === '' && await page.inputValue(note) === 'Please hand over first', '2: the form that was sent is empty again, the note stays');

    // ── 3 Client Credentials ──
    await go('client-credentials', '#ccKasperBody .cc-card');
    st.creds = 'down';
    await page.click('.cc-card-toggle');
    await page.evaluate(() => _ccOpenEdit('c1', 'kasper'));
    await page.click('#ccEditCancel');
    ok(await page.locator('#ccEditSave').count() === 0, '3: an untouched box closes at once');
    await page.evaluate(() => _ccOpenEdit('c1', 'kasper'));
    await page.fill('#ccEditHandle', '@typed');
    await page.click('#ccEditCancel');
    await page.waitForTimeout(200);
    const asks = await page.locator('#ccEditSave').count() === 1;
    ok(asks, '3: a box with something typed asks before it closes');
    if (!asks) await page.evaluate(() => _ccOpenEdit('c1', 'kasper'));
    else await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    ok(await page.locator('#ccEditSave').count() === 1 && (!asks || await page.inputValue('#ccEditHandle') === '@typed'), '3: and saying no keeps what was typed');
    await page.click('#ccEditSave');
    await page.waitForFunction(() => !document.getElementById('ccEditSave'));
    await page.waitForTimeout(500);
    ok(st.saved === 1 && await page.locator('#ccKasperBody .cc-card').count() === 1, '3: a refresh that fails keeps the list on screen');
    st.creds = 'ok';
    const retry = page.locator('#ccKasperBody button', { hasText: 'Try again' });
    ok(await retry.count() === 1, '3: with Try again');
    if (await retry.count()) { await retry.click(); await page.waitForTimeout(400); ok(await retry.count() === 0, '3: which clears it'); }

    // ── 4 Clients ──
    await go('clients', '#kasperContent .ca-wrap, #kasperContent [class^=ca-]');
    await page.waitForFunction(() => typeof window._caSelect === 'function');
    await page.evaluate(() => _caSelect('fixtureclient'));
    await page.waitForTimeout(500);
    st.drop = true;
    await page.evaluate(() => _caMgrPick('two'));
    await page.waitForTimeout(500);
    const mgr = await toast();
    ok(/manager/.test(mgr) && !/Nothing was/.test(mgr) && /check/i.test(mgr), '4: a manager change on a lost line says to check it: ' + mgr);
    ok(!errors.length, 'no page errors: ' + errors.join('; '));
  } finally { await browser.close(); server.close(); }
  if (failures) { console.error(`admin-pages-bad-moments-browser: ${failures} failed`); process.exit(1); }
  console.log('admin-pages-bad-moments-browser: PASS');
})().catch(e => { console.error(e); process.exit(1); });
