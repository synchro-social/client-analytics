'use strict';
/* hidden-numbers-and-kept-edits-browser.js -- four faults found pressing through the staff pages (26 Dec 2026), fully offline.
 *
 *   1  While Analytics is hidden, a staff page asks for the client list alone and never downloads the big Metrics
 *      Sheet; the list still arrives. With Analytics shown, or the switch unreadable, the numbers load as before.
 *   2  /templates/<client id> shows the client's name as the title, also for a client only the database knows.
 *   3  Changes typed on a client's profile survive a refresh, can be discarded, and leave once saved. A field that
 *      somebody else changed meanwhile is named, not quietly put back over their change.
 *   4  Post: the cover line names the network that is open, and the Clients page centres "Recently opened".
 *
 * Every backend answer is local. Made-up people and clients only.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffIdentity } = require('../qa/staff-gate-seed.js');

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const ADMIN = { id: '00000000-0000-4000-8000-000000000401', name: 'Kit Admin', role: 'admin', team: null, active: true };
const SLUG = 'fixtureonlyindatabase', NAME = 'Fixture Only In Database';
const METRICS = `"date","client_name","ig_followers"\n"2026-01-02","${NAME}","555001"\n`;
let failures = 0;
const ok = (value, message) => { if (value) console.log('  ok  ' + message); else { failures++; console.error('FAIL  ' + message); } };

async function open(browser, analytics) {
  const st = { asked: [], sheets: [], saves: [], row: { slug: SLUG, display_name: NAME, email: 'a@example.invalid', keywords: 'old words', extra: {}, source: 'syncview', archived_at: null, created_at: '2026-09-25T06:00:00Z', updated_at: '2026-09-25T06:00:00Z' }, errors: [] };
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 }, serviceWorkers: 'block' });
  await seedStaffIdentity(context, ADMIN);
  await context.addInitScript(() => sessionStorage.setItem('syncview_kasper_unlocked', 'ok'));
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const r = route.request(), url = new URL(r.url()), at = url.pathname;
    const reply = (body, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: cors, body: JSON.stringify(body) }).catch(() => {});
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    let body = {};
    try { body = r.method() === 'POST' ? JSON.parse(r.postData() || '{}') : {}; } catch (e) {}
    if (/key-verify/.test(at)) return reply({ ok: true, mode: 'permissive', role: 'admin', member: ADMIN });
    if (/syncview_runtime_flags/.test(at)) {
      const asked = decodeURIComponent(url.search);
      if (analytics === 'unreadable' && /analytics_hidden/.test(asked)) return reply({}, 500);
      return reply([['analytics_mirror_read_enabled', { enabled: true, roster: 'database' }], ['analytics_hidden', { hidden: analytics !== 'shown' }], ['post_networks_v1', { all: true }]]
        .filter(([key]) => asked.includes(key)).map(([key, value]) => ({ key, value })));
    }
    if (/analytics-read$/.test(at)) {
      if (body.scope !== 'overview') return reply({ ok: true, principal: 'staff', authority: { source: 'syncview' }, clients: [st.row] });
      st.asked.push(body);
      if (st.slow) await new Promise(done => setTimeout(done, st.slow));   // the list comes after the page is drawn
      // The numbers in the database are old, as they are live: the page then goes to the Sheet for them.
      return reply({ ok: true, principal: 'staff', scope: 'overview', latest_metrics_date: null, receipts: {}, data: { metrics: { columns: ['date', 'client_name', 'ig_followers'], rows: [] }, client_profiles: [st.row] } });
    }
    if (/client-profile-write$/.test(at)) {
      if (body.action === 'list_managers') return reply({ ok: true, managers: [{ slug: 'one', name: 'Manager One' }], assignments: {} });
      if (body.action !== 'update_client_profile') return reply({ ok: true, edits: [], manager_moves: [] });
      st.saves.push(body.changes);
      if (st.hold) await st.hold;
      Object.assign(st.row, body.changes, { updated_at: '2026-09-26T06:00:00Z' });
      return reply({ ok: true, native: true, row: st.row });
    }
    if (/docs\.google\.com/.test(url.host)) {
      const tab = url.searchParams.get('sheet');
      st.sheets.push(tab);
      return route.fulfill({ status: 200, headers: cors, contentType: 'text/csv', body: tab === 'Metrics' ? METRICS : '' });
    }
    return reply(/\/rest\/v1\//.test(at) ? [] : {});
  });
  const page = await context.newPage();
  page.on('pageerror', e => st.errors.push(e.message));
  return { st, page, context };
}

(async () => {
  const server = await serveStatic(), base = `http://127.0.0.1:${server.address().port}`, browser = await chromium.launch();
  const listed = page => page.waitForFunction(name => typeof clientMap !== 'undefined' && !!clientMap[name], NAME, { timeout: 20000 }).then(() => true, () => false);
  try {
    // ── 1 The numbers nobody sees ──
    for (const analytics of ['hidden', 'shown', 'unreadable']) {
      const { st, page, context } = await open(browser, analytics);
      await page.goto(base + '/#calendar', { waitUntil: 'domcontentloaded' });
      ok(await listed(page), `1: ${analytics}: the client list arrives`);
      const alone = st.asked.length > 0 && st.asked.every(b => b.metrics === false), sheet = st.sheets.includes('Metrics');
      if (analytics === 'hidden') ok(alone && !sheet, `1: hidden: the list is asked for alone and the Metrics Sheet is not downloaded (alone ${alone}, sheet ${sheet})`);
      else ok(!alone && sheet && await page.evaluate(() => allData.some(r => r.ig_followers === '555001')), `1: ${analytics}: the numbers load as before (alone ${alone}, sheet ${sheet})`);
      ok(!st.errors.length, `1: ${analytics}: no page errors: ` + st.errors.join('; '));
      await context.close();
    }

    const { st, page, context } = await open(browser, 'hidden');
    // ── 2 Templates by the client's id ──
    st.slow = 2500;
    await page.goto(base + '/#templates/' + SLUG, { waitUntil: 'domcontentloaded' });
    await listed(page);
    st.slow = 0;
    await page.waitForTimeout(800);
    const shown = await page.evaluate(([id, name]) => { const t = document.getElementById('mainWrap').innerText; return { id: t.includes(id), name: t.includes(name) }; }, [SLUG, NAME]);
    ok(shown.name && !shown.id, '2: the client\'s name is the title, not the id from the address: ' + JSON.stringify(shown));

    // ── 3 A client's profile ──
    const clients = async () => {
      await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => typeof window.svArea === 'function', null, { timeout: 30000 });
      await page.evaluate(() => window.svArea('kasper'));
      await page.waitForFunction(() => typeof window._caSelect === 'function' && _syncviewStaffCan('clients-admin'), null, { timeout: 30000 });
      await page.evaluate(() => { navTo('kasper', false); _kasperGotoTab('clients'); });
      await page.waitForSelector('.ca-land', { timeout: 15000 });
    };
    const email = '#caIn_email', words = '#caIn_keywords', note = '[data-sv-draft-note]';
    await clients();
    await page.evaluate(s => _caSelect(s), SLUG);
    await page.click('.ca-edit-btn');
    await page.fill(email, 'typed@example.invalid');
    await page.fill(words, 'typed words');
    await clients();
    ok(await page.evaluate(() => getComputedStyle(document.querySelector('.ca-recent')).justifyContent) === 'center', '4: "Recently opened" sits in the middle, like the rest of the page');
    await page.evaluate(s => _caSelect(s), SLUG);
    const back = await page.waitForSelector(email, { timeout: 4000 }).then(() => true, () => false);
    ok(back && await page.inputValue(email) === 'typed@example.invalid' && await page.inputValue(words) === 'typed words' && await page.locator(note).count() === 1, '3: after a refresh the typed changes are back, and it says so');
    if (back) {
      ok(!/since/.test(await page.textContent(note)), '3: nothing is said to have changed when nothing did');
      st.row.keywords = 'words from somebody else';
      await clients();
      await page.evaluate(s => _caSelect(s), SLUG);
      const says = await page.textContent(note);
      ok(/someone changed Keywords since/.test(says) && await page.inputValue(words) === 'typed words' && await page.locator(words + '.is-conflict').count() === 1 && !await page.locator(email + '.is-conflict').count(), '3: a field somebody else changed meanwhile is named and marked: ' + says);
      await page.fill(words, 'words from somebody else');
      await page.click('.ca-save');
      await page.waitForSelector('.ca-edit-btn', { timeout: 5000 });
      ok(st.saves.length === 1 && JSON.stringify(st.saves[0]) === '{"email":"typed@example.invalid"}', '3: only what is really different is saved: ' + JSON.stringify(st.saves));
      await clients();
      await page.evaluate(s => _caSelect(s), SLUG);
      ok(await page.locator('.ca-edit-btn').count() === 1 && await page.locator(note).count() === 0, '3: once saved, nothing comes back');
      await page.click('.ca-edit-btn');
      await page.fill(email, 'thrown-away@example.invalid');
      await clients();
      await page.evaluate(s => _caSelect(s), SLUG);
      await page.click('[data-sv-draft-discard]');
      await clients();
      await page.evaluate(s => _caSelect(s), SLUG);
      ok(await page.locator('.ca-edit-btn').count() === 1 && st.saves.length === 1, '3: Discard drops them for good and saves nothing');
      // A slow save, left and come back to, with more typed before it answers: only what it carried is let go.
      let answer; st.hold = new Promise(done => { answer = done; });
      await page.click('.ca-edit-btn');
      await page.fill(email, 'in-the-save@example.invalid');
      await page.click('.ca-save');
      page.once('dialog', d => d.accept());   // leaving asks first
      await page.evaluate(s => { _caSelect(''); _caSelect(s); }, SLUG);
      await page.fill(words, 'typed after the save');
      answer(); st.hold = null;
      await page.waitForFunction(() => [...document.querySelectorAll('body *')].some(e => !e.children.length && e.textContent.trim() === 'Saved'), null, { timeout: 5000 });
      await clients();
      await page.evaluate(s => _caSelect(s), SLUG);
      ok(await page.locator(words).count() === 1 && await page.inputValue(words) === 'typed after the save', '3: words typed while an older save was on its way are still kept after it');
      await page.click('[data-sv-draft-discard]');
    }

    // ── 4 Post ──
    await page.evaluate(() => navTo('tiktok-upload', false));
    await page.click('#tkPlatYoutube');
    await page.waitForSelector('#igPreviewCard', { timeout: 10000 });
    const post = await page.textContent('#igPreviewCard');
    ok(/YouTube picks the first frame/.test(post) && !/Instagram/.test(post), '4: on YouTube the cover line names YouTube: ' + post.replace(/\s+/g, ' ').trim());
    ok(!st.errors.length, 'no page errors: ' + st.errors.join('; '));
    await context.close();
  } finally { await browser.close(); server.close(); }
  if (failures) { console.error(`hidden-numbers-and-kept-edits-browser: ${failures} failed`); process.exit(1); }
  console.log('hidden-numbers-and-kept-edits-browser: PASS');
})().catch(e => { console.error(e); process.exit(1); });
