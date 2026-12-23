'use strict';

// The Clients page (097-clients-page, switch clients_page_staff): who gets it,
// what counts as ready, where a bar stops, and the way in and back.
// Fully offline: every read is answered here with made-up clients.
//   --shots=<dir>  also saves the list and one client, computer and phone, light and dark.

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serveStatic } = require('./prod-test-utils');

const failures = [];
function check(cond, msg) { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) failures.push(msg); }

const shots = (process.argv.find(a => a.startsWith('--shots=')) || '').slice(8);
let shotFonts = async () => {};
if (process.env.SHOT_FONTS) shotFonts = require(process.env.SHOT_FONTS);

const NOW = new Date('2026-12-23T15:00:00');
const day = n => { const d = new Date(2026, 11, 23 + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const NAMES = ['Otto Lind', 'Nina Park', 'Dr. Drew Hall', 'Maya Torres', 'Priya Anand', 'Tom Reyes', 'Lena Fischer', 'Sam Okafor', 'Grace Bell', 'Hugo Marsh', 'Vera Quinn'];
const slug = n => n.toLowerCase().replace(/[^a-z]/g, '');
const CLIENTS = NAMES.map(n => ({ slug: slug(n), display_name: n, active: true, kind: 'client' }))
  .concat([{ slug: 'leftfixture', display_name: 'Left Fixture', active: false, kind: 'client' }, { slug: 'testfixture', display_name: 'Test Fixture', active: true, kind: 'test' }]);

let id = 0;
const card = (name, n, status, more) => ({
  id: 'p' + (++id), client: slug(name), scheduled_date: n == null ? '' : day(n), status, video_status: status, graphic_status: status, caption_status: status,
  video_deliverable_id: 'v' + id, graphic_deliverable_id: 'g' + id, ...more
});
const POSTS = [
  card('Otto Lind', null, 'Approved'), card('Otto Lind', 1, 'In Progress'),                                    // nothing with a date
  card('Nina Park', 2, 'Approved'), card('Nina Park', 10, 'Approved'),                                         // eight empty days: stops at 2
  card('Dr. Drew Hall', 0, 'Posted'), card('Dr. Drew Hall', 4, 'Scheduled'), card('Dr. Drew Hall', 8, 'Client Approval'), card('Dr. Drew Hall', 12, 'Client Approval'),
  card('Maya Torres', 3, 'Approved'), card('Maya Torres', 8, 'Approved', { graphic_status: 'N/A' }), card('Maya Torres', 12, 'Approved', { caption_status: 'Client Approval' }),
  card('Priya Anand', 7, 'Approved'), card('Priya Anand', 11, 'Approved', { graphic_deliverable_id: '', graphic_status: 'In Progress' }), // a week apart is fine; no thumbnail behind it does not hold it back
  card('Tom Reyes', 6, 'Approved'), card('Tom Reyes', 13, 'Approved'), card('Tom Reyes', 18, 'Approved', { video_status: 'Tweaks Needed' }),
  card('Lena Fischer', 5, 'Approved'), card('Lena Fischer', 12, 'Approved'), card('Lena Fischer', 19, 'Approved'),
  card('Sam Okafor', 6, 'Approved'), card('Sam Okafor', 13, 'Approved'), card('Sam Okafor', 20, 'Scheduled'),
  card('Grace Bell', 7, 'Approved'), card('Grace Bell', 14, 'Approved'), card('Grace Bell', 21, 'Approved'), card('Grace Bell', 28, 'Approved'), card('Grace Bell', 35, 'Approved'),
  card('Hugo Marsh', 1, 'N/A'), card('Hugo Marsh', 9, 'In Progress'),   // never posted and nothing ready: quiet
  card('Test Fixture', 3, 'Approved')
];
const MANAGERS = [{ slug: 'tess', name: 'Tess Smm', email: 'tess@example.test', active: true, source_clients: ['Nina Park', 'Maya Torres', 'Vera Quinn'] }];

const PEOPLE = {
  boss: { role: 'admin', member: { id: 'm1', name: 'Boss Admin', role: 'admin', team: null }, email: 'boss@example.test' },
  tess: { role: 'smm', member: { id: 'm2', name: 'Tess Smm', role: 'smm', team: 'smm' }, email: 'tess@example.test' }
};

(async () => {
  const server = await serveStatic();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true });

  async function open(who, address, opts = {}) {
    const me = PEOPLE[who], phone = !!opts.phone;
    const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1360, height: 860 }, deviceScaleFactor: shots ? 2 : 1, isMobile: phone, hasTouch: phone, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await context.clock.setFixedTime(NOW);
    await context.addInitScript(([m, role, theme, at]) => {
      localStorage.setItem('syncview_staff_identity_v1', JSON.stringify({ key: 'k', role, member: m, verified_at: at }));
      sessionStorage.setItem('syncview_staff_identity_prompted_v1', '1');
      localStorage.setItem('syncview_theme', theme);
    }, [me.member, me.role, opts.theme || 'light', NOW.toISOString()]);
    const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(body) });
    const sent = [];
    await context.route('**/*', route => {
      const req = route.request(), u = decodeURIComponent(req.url());
      // The host answers every clean address with the app page (_redirects); this server only has files.
      if (/^\/clients(\/|$)/.test(new URL(req.url()).pathname) && u.startsWith(origin)) return route.fulfill({ path: path.join(__dirname, '../../../index.html'), contentType: 'text/html' });
      if (u.startsWith(origin)) return route.continue();
      if (req.method() !== 'GET' && req.method() !== 'OPTIONS' && u.includes('/rest/v1/')) sent.push(u);
      if (u.includes('key-verify')) return json(route, { ok: true, role: me.role, member: me.member });
      if (u.includes('/rest/v1/syncview_runtime_flags')) return json(route, u.includes('clients_page_staff') ? [{ key: 'clients_page_staff', value: opts.on === false ? { staff: ['someone-else'] } : { staff: [me.member.id] } }] : []);
      if (u.includes('/rest/v1/team_members')) return json(route, u.includes('select=email') ? [{ email: me.email }] : [me.member]);
      if (u.includes('/rest/v1/clients')) return json(route, CLIENTS);
      if (u.includes('smm-weekly-reports')) return json(route, { ok: true, managers: MANAGERS, also_sees: [], covers: [] });
      if (u.includes('/rest/v1/calendar_posts')) {
        if (opts.broken) return json(route, { message: 'down' }, 500);
        if (u.includes('select=client&')) return json(route, ['Vera Quinn', 'Otto Lind'].map(n => ({ client: slug(n) })));
        if (u.includes('scheduled_date.is.null')) return json(route, POSTS.filter(p => !p.scheduled_date));
        if (u.includes('scheduled_date=gte.') && u.includes('video_status')) return json(route, POSTS.filter(p => p.scheduled_date));
        return json(route, []);
      }
      if (u.includes('/rest/v1/')) return json(route, []);
      if (u.includes('/functions/v1/')) return json(route, { ok: true });
      return route.abort();
    });
    await shotFonts(context);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    page.errors = [];
    page.on('pageerror', e => page.errors.push(e.message));
    await page.goto(origin + '/index.html' + address);
    return { page, context, sent };
  }
  const rows = page => page.$$eval('#clnRoot a.cln-row', els => els.map(e => ({ name: e.querySelector('b').textContent, label: e.querySelector('em').textContent, red: e.classList.contains('soon'), tip: e.getAttribute('data-tip') })));
  const shot = async (page, name) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.mouse.move(2, 500); await page.waitForTimeout(400); await page.screenshot({ path: `${shots}/${name}.png` }); } };

  try {
    /* An admin who runs no clients: everyone, no switch. */
    let s = await open('boss', '#clients');
    await s.page.waitForSelector('#clnRoot a.cln-row');
    const list = await rows(s.page), by = Object.fromEntries(list.map(r => [r.name, r]));
    check(await s.page.textContent('#clnRoot h1') === '4 clients run out this week.', 'the headline counts the clients that run out within seven days');
    check(list.slice(0, 4).every(r => r.red) && list.slice(4).every(r => !r.red), 'the red ones come first');
    check(by['Otto Lind'].label === 'Nothing ready' && by['Otto Lind'].tip.includes('1 approved with no date'), 'an approved post with no date never fills the bar, and is said');
    check(by['Nina Park'].label === 'Dec 25', 'the bar stops at a gap longer than a week');
    check(by['Dr. Drew Hall'].label === 'Dec 27' && by['Dr. Drew Hall'].tip === '2 approved. 2 more are waiting for the client.', 'today\'s post counts, and waiting posts are only in the hover text');
    check(by['Maya Torres'].label === 'Dec 31' && !by['Maya Torres'].red, 'a part marked N/A does not hold a post back, a caption with the client does');
    check(by['Priya Anand'].label === 'Jan 3', 'posts exactly a week apart carry on, a thumbnail nobody asked for does not hold a post back');
    check(by['Tom Reyes'].label === 'Jan 5', 'a post with tweaks is not ready');
    check(by['Grace Bell'].label === 'Jan 27', 'past the four weeks the date is still the real one');
    check(!by['Hugo Marsh'] && /right now: Hugo Marsh/.test(await s.page.textContent('.cln-quiet')), 'a client who has not posted and has nothing ready is quiet, not red');
    check(by['Vera Quinn'].label === 'Nothing ready' && by['Vera Quinn'].red, 'a client who posted lately and has nothing ready is red');
    check(!list.some(r => /Fixture/.test(r.name)), 'a client who left and a test client are not listed');
    check(await s.page.locator('.cln-seg').count() === 0, 'no Mine and Everyone for an admin who runs no clients');
    check(await s.page.isVisible('#navClients.active'), 'the Clients tab is in the bar and lit');
    check(await s.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing sticks out sideways');
    await shot(s.page, 'list-light');

    await s.page.click('a.cln-row:has-text("Drew Hall")');
    await s.page.waitForSelector('.cln-one');
    check(await s.page.evaluate(() => svRoute.hash()) === '#clients/drdrewhall' && await s.page.textContent('.cln-h h1') === 'Dr. Drew Hall', 'a line opens that client\'s own page and address');
    check(/Dec 27.*Ready until.*2.*Approved.*2.*Waiting for the client/s.test(await s.page.textContent('.cln-facts')), 'the page says until when, how many approved and how many wait');
    check(await s.page.locator('.cln-bar.big i.w').count() === 1, 'the waiting posts show behind the approved ones there');
    await shot(s.page, 'one-light');
    await s.page.click('[data-cln-back]');
    await s.page.waitForSelector('a.cln-row');
    check(await s.page.evaluate(() => svRoute.hash()) === '#clients', 'Back returns to the list');
    await s.page.goForward();
    await s.page.waitForSelector('.cln-one');
    await s.page.reload();
    await s.page.waitForSelector('.cln-one');
    check(await s.page.textContent('.cln-h h1') === 'Dr. Drew Hall', 'Forward and a reload keep the client');
    await s.page.click('#navClients');
    await s.page.waitForSelector('a.cln-row');
    check(true, 'pressing the tab from a client opens the list');
    await s.page.click('a.cln-row:has-text("Maya Torres")');
    await s.page.click('[data-cln-cal]');
    await s.page.waitForFunction(() => currentNav === 'calendar');
    check(await s.page.evaluate(() => svSharedClientGet()) === 'Maya Torres', 'Open calendar opens that client\'s calendar');
    check(!s.sent.length, 'nothing was written');
    check(!s.page.errors.length, 'no script errors ' + s.page.errors.join(' | '));
    await s.context.close();

    /* An account manager: their own first, everyone one press away, remembered. */
    s = await open('tess', '#clients');
    await s.page.waitForSelector('a.cln-row');
    check((await rows(s.page)).map(r => r.name).join() === 'Vera Quinn,Nina Park,Maya Torres', 'an account manager starts on their own clients');
    await s.page.click('[data-cln-scope="all"]');
    check((await rows(s.page)).length === 10, 'Everyone shows all of them');
    await s.page.reload();
    await s.page.waitForSelector('a.cln-row');
    check((await rows(s.page)).length === 10, 'and the choice is remembered');
    await shot(s.page, 'list-manager');
    await s.context.close();

    /* Not named by the switch: no tab, and the address lands on Today. */
    s = await open('tess', '#clients', { on: false });
    await s.page.waitForSelector('#tdyRoot');
    check(await s.page.evaluate(() => currentNav) === 'today' && !await s.page.isVisible('#navClients'), 'without the switch there is no tab and the address opens Today');
    await s.context.close();

    /* A failed read says so and can be tried again. */
    s = await open('boss', '#clients', { broken: true });
    await s.page.waitForSelector('[data-cln-again]', { timeout: 15000 });
    check(true, 'a failed read says so, with Try again');
    await s.context.close();

    /* Phone. */
    s = await open('boss', '#clients', { phone: true });
    await s.page.waitForSelector('a.cln-row');
    check(await s.page.textContent('.pocket-staff-title') === 'Clients', 'the phone has its own title row');
    check(await s.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.cln-bar em')].every(e => e.getBoundingClientRect().right <= innerWidth)), 'every date fits on the phone');
    await shot(s.page, 'list-phone');
    await s.page.tap('a.cln-row:has-text("Drew Hall")');
    await s.page.waitForSelector('.cln-one');
    check(await s.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the client page fits on the phone');
    await shot(s.page, 'one-phone');
    await s.context.close();

    if (shots) for (const [a, name] of [['#clients', 'list-dark'], ['#clients/drdrewhall', 'one-dark']]) {
      s = await open('boss', a, { theme: 'dark' });
      await s.page.waitForSelector(a === '#clients' ? 'a.cln-row' : '.cln-one');
      await shot(s.page, name);
      await s.context.close();
    }
  } finally { await browser.close(); server.close(); }
  console.log(failures.length ? `\n${failures.length} failed` : '\nall passed');
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
