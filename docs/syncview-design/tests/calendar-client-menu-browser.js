'use strict';
/* calendar-client-menu-browser.js -- the Calendar's globe menu, fully offline, on made-up clients.
 *
 *   Order: the client's own profiles first, then Filming plan and Templates, which have no tab in the top bar.
 *   Filming plan opens that client's Google Doc in a new tab in one click, also before the list of plans is in.
 *   A client with no Doc says "Not linked yet" and opens the Filming plans page. Templates opens that client's page.
 *   Both pages have a Back button to the calendar. Profiles that arrive late join an open menu without closing it.
 *
 * Run: node docs/syncview-design/tests/calendar-client-menu-browser.js
 */
const { chromium } = require('playwright');
const { serveStatic } = require('./prod-test-utils.js');
const { seedStaffGate } = require('../../../qa/staff-gate-seed.js');

const WITH = 'Maya Torres', WITHOUT = 'Otto Lind';
const PLAN = 'https://docs.google.com/document/d/made-up-plan/edit';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const slug = n => n.toLowerCase().replace(/\s/g, '');
const failures = [];
const check = (v, m) => { if (v) console.log('  ok  ' + m); else { failures.push(m); console.error('FAIL  ' + m); } };

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();

  async function open(phone, plansWait) {
    const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 860 }, isMobile: !!phone, hasTouch: !!phone, reducedMotion: 'reduce', serviceWorkers: 'block' });
    const page = await ctx.newPage(); const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await seedStaffGate(page);
    await ctx.route('**/*', async route => {
      const r = route.request(), u = new URL(r.url()), p = u.pathname;
      if (r.url().startsWith(origin)) return route.continue();
      const json = b => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(b) });
      if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      if (u.host === 'docs.google.com' && r.isNavigationRequest()) return route.fulfill({ status: 200, contentType: 'text/html', body: 'the doc' });
      if (p === '/functions/v1/key-verify') return json({ ok: true, role: 'admin', member: { id: 'm1', name: 'Browser Staff', role: 'admin', team: null } });
      if (p === '/functions/v1/filming-plans') {
        if (plansWait) await new Promise(done => setTimeout(done, plansWait));
        return json({ ok: true, plans: [{ client_slug: slug(WITH), client_name: WITH, doc_url: PLAN }] });
      }
      if (p === '/rest/v1/clients') return json([WITH, WITHOUT].map(n => ({ slug: slug(n), display_name: n, active: true, kind: 'video' })));
      if (p === '/rest/v1/calendar_posts') return json([{ id: 'c1', client: slug(WITH), name: 'Video 1', status: 'In Progress', video_status: 'In Progress', graphic_status: 'In Progress', caption_status: 'In Progress', order_index: 1, scheduled_date: '', updated_at: '2026-12-01T00:00:00Z' }]);
      if (/\/rest\/v1\//.test(p)) return json([]);
      if (/\/functions\/v1\//.test(p)) return json({ ok: true });
      if (u.host === 'docs.google.com') return route.fulfill({ status: 200, headers: CORS, contentType: 'text/csv', body: '' });
      return route.abort();
    });
    await page.goto(origin + '/index.html?v=calendar', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function');
    await page.evaluate(names => { _syncviewStaffIdentityVerified = true; names.forEach(n => { if (!WL_CLIENT_NAMES.includes(n)) WL_CLIENT_NAMES.push(n); }); _calSavePins(names); calState.client = names[0]; navTo('calendar'); }, [WITH, WITHOUT]);
    await page.waitForSelector('#calView', { timeout: 20000 });
    await page.waitForSelector('#calClientLinksWrap', { state: 'attached', timeout: 20000 });
    await page.waitForTimeout(500);
    return { ctx, page, errors };
  }
  const rows = page => page.locator('#calClientLinksMenu .cal-client-link-name').allTextContents();
  const row = (page, k) => page.locator(`#calClientLinksMenu [data-cal-client-page="${k}"]`);

  try {
    let s = await open(false, 700), page = s.page;
    check(await page.locator('#navTemplates, #navFilmingPlans').count() === 0, 'no Templates or Filming tab in the top bar');
    await page.click('#calClientLinksBtn');
    check((await rows(page)).join() === 'Filming plan,Templates', 'with no profiles on file the menu holds the plan and Templates');
    // Clicked before the plans are in.
    let [doc] = await Promise.all([s.ctx.waitForEvent('page'), row(page, 'plan').click()]);
    await doc.waitForURL(PLAN); await doc.close();
    check(true, 'a click before the plans are in still opens the Doc');
    await page.click('#calClientLinksBtn');
    await page.evaluate(n => { clientMap[n] = Object.assign({}, clientMap[n], { instagram_handle: 'maya', tiktok_handle: 'maya' }); _calSyncClientLinks(); }, WITH);
    check(await page.locator('#calClientLinksMenu.open').count() === 1 && (await rows(page)).join() === 'Instagram,TikTok,Filming plan,Templates', 'late profiles go first, and the open menu stays open');
    check(await row(page, 'plan').getAttribute('href') === PLAN && await row(page, 'plan').getAttribute('target') === '_blank', 'Filming plan is a plain link to the Doc');
    [doc] = await Promise.all([s.ctx.waitForEvent('page'), row(page, 'plan').click()]);
    await doc.close();
    check(await page.locator('#calClientLinksMenu.open').count() === 0, 'and the menu closes');

    await page.click('#calClientLinksBtn');
    await row(page, 'templates').click();
    await page.waitForSelector('.tpl-view .tpl-client-name');
    check(await page.textContent('.tpl-client-name') === WITH && /[/#]templates\/Maya%20Torres(\?|$)/.test(page.url()), 'Templates opens this client, with its address');
    check(await page.locator('#headerNav > .header-nav-btn.active').count() === 0, 'no tab is lit there');
    await page.getByRole('button', { name: 'Back to calendar' }).click();
    await page.waitForSelector('#calView');
    check(await page.evaluate(() => calState.client) === WITH, 'Back returns to the same calendar');

    await page.evaluate(n => onCalClientChange(n), WITHOUT);
    await page.waitForFunction(n => document.getElementById('calClientLinksWrap')?.dataset.client === n, WITHOUT);
    await page.click('#calClientLinksBtn');
    check(/Not linked yet/.test(await row(page, 'plan').textContent()), 'a client with no Doc says so');
    await row(page, 'plan').click();
    await page.waitForSelector('.fp-view');
    check(await page.inputValue('#fpSearchInput') === WITHOUT, 'and opens the Filming plans page on that client');
    await page.getByRole('button', { name: 'Back to calendar' }).click();
    await page.waitForSelector('#calView');
    check(!s.errors.length, 'no script errors ' + s.errors.join(' | '));

    // The keyboard jump still knows both pages.
    const jump = await page.evaluate(() => ['templates', 'filming'].map(q => svQuickJumpOptions('maya ' + q).some(o => o.client && o.tab.page.startsWith(q))));
    check(jump.every(Boolean), 'the quick jump still offers Templates and Filming Plans');
    await s.ctx.close();

    s = await open(true, 0); page = s.page;
    await page.locator('#calView [data-staff-menu=more]').first().tap();
    const dialog = page.locator('#calView dialog[open]');
    await dialog.getByText('Profiles, plan and templates', { exact: true }).tap();
    await row(page, 'templates').tap();
    await page.waitForSelector('.tpl-view .tpl-client-name');
    check(await page.textContent('#pocketStaffBar .pocket-staff-title') === 'Templates', 'phone: the page keeps its title bar');
    await page.getByRole('button', { name: 'Back to calendar' }).tap();
    await page.waitForSelector('#calView');
    check(await page.locator('#pocketStaffBar').count() === 0, 'phone: and drops it back on the calendar');
    check(!s.errors.length, 'phone: no script errors ' + s.errors.join(' | '));
    await s.ctx.close();
  } catch (e) { failures.push(e.message); console.error(e); }
  await browser.close(); server.close();
  console.log(failures.length ? `\n${failures.length} failure(s)` : '\ncalendar-client-menu: all passed');
  process.exit(failures.length ? 1 : 0);
})();
