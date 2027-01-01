'use strict';
/*
 * THE EVERYDAY BASICS, ON EVERY MAIN PAGE (26 Dec 2026).
 *
 * On 25 Dec a speed change made one card a few pixels too tall. The page was then taller than the window, so the mouse
 * wheel scrolled the page instead of sliding the calendar's cards, and no test noticed. This one opens every main page
 * with made-up data and does what everybody does all day. On each page, at each window size below:
 *
 *   opens    it draws, with no page error and nothing left on a skeleton
 *   fits     it is not wider than the window, and nothing is out of reach: a control past the edge can be scrolled to
 *   wheel    a real turn of the mouse wheel over the page moves what is under the pointer, when there is more to see;
 *            on the calendar's Sheet it slides the cards sideways and leaves the page where it is
 *   free     no control on screen lies under another one, and no button's words are cut
 *
 * And once, at 1440 x 900: every tab of the top bar opens its page and is the one marked; Back and Forward go through
 * them; a refresh stays on the page; seven tabs pressed in a hurry end on the last one.
 *
 * Offline: an invented client and team, every backend call answered here. Chromium, the engine of Chrome, Edge and Opera.
 *   node test/everyday-basics-browser.js [--only=<page>] [--size=1440x900] [--shots=<dir>]
 */
const path = require('path');
const { createEnv, SLUG } = require('../docs/syncview-design/tests/lost-work-lib.js');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openClient, waitNew } = require('./fixtures/review-stage-fixture.js');
const { launchWorkloadHarness, waitForPlanSettled, issueRow, parentRow } = require('../docs/syncview-design/tests/workload-harness-lib.js');

// Playwright starts Chromium without scrollbars; people have them, and they take room.
const { chromium } = require('playwright');
const launch = chromium.launch.bind(chromium);
chromium.launch = opts => launch(Object.assign({}, opts, { ignoreDefaultArgs: ['--hide-scrollbars'] }));

const arg = name => (process.argv.find(a => a.startsWith('--' + name + '=')) || '').slice(name.length + 3);
const SIZES = (arg('size') || '1920x1080,1440x900,1366x768,1366x650').split(',').map(s => s.split('x').map(Number));
const ONLY = arg('only'), SHOTS = arg('shots');
const failures = [];
let checks = 0;
function expect(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } }

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' };
const THUMB = '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920"><rect width="1080" height="1920" fill="#c7b8ea"/></svg>';
const dayFromNow = n => { const d = new Date(Date.now() + n * 864e5); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); };
const agoIso = days => new Date(Date.now() - days * 864e5).toISOString();

/* A full working day: 30 posts in every status, short and long names and captions, and a task for each part. */
function fill(S) {
  const states = ['In Progress', 'For SMM Approval', 'Kasper Approval', 'Client Approval', 'Approved', 'Scheduled', 'Tweaks Needed'];
  const slugs = ['in_progress', 'smm_approval', 'kasper_approval', 'client_approval', 'approved', 'scheduled', 'tweak'];
  S.cards.length = 0; S.deliv.length = 0;
  for (let i = 0; i < 30; i++) {
    const at = states[i % 7], id = 'p_e' + i, on = agoIso(i % 9);
    S.cards.push({
      id, client: SLUG, order_index: i + 1, updated_at: on, name_set: true,
      name: i % 5 === 2 ? 'A test post with a long name that does not fit on one line of its card ' + i : 'Test post ' + i,
      status: at, video_status: at, graphic_status: states[(i + 2) % 7], caption_status: states[(i + 4) % 7], title_status: 'In Progress',
      video_status_at: on, graphic_status_at: on, caption_status_at: on, title_status_at: on,
      scheduled_date: i % 4 === 3 ? '' : dayFromNow(i - 12), platforms: 'instagram', cta: i % 3 ? 'Link in bio' : '',
      asset_url: i % 6 === 5 ? '' : 'https://example.invalid/video-' + i + '.mp4', thumbnail_url: i % 6 === 4 ? '' : 'https://example.invalid/thumb-' + i + '.png',
      caption: i % 4 === 0 ? '' : 'A made-up caption that runs over some lines. '.repeat(i % 4 * 3), youtube_title: i % 3 === 1 ? 'A test title' : '',
      video_deliverable_id: 'v' + i, graphic_deliverable_id: 'g' + i, comments: [], graphic_comments: [], caption_comments: [], title_comments: [],
    });
    for (const [team, kind, pre, who, k] of [['video', 'video', 'v', 'ed1', i % 7], ['graphics', 'graphic', 'g', 'des1', (i + 2) % 7]]) {
      S.deliv.push({
        id: pre + i, identifier: (team === 'video' ? 'VID-' : 'GRA-') + (100 + i), raw_project_id: 'proj1', client_slug: SLUG, team, kind, title: S.cards[i].name,
        status: slugs[k], status_at: on, assignee_id: i % 5 ? who : null, due_date: dayFromNow(i % 11 - 3), origin: 'calendar', card_id: id, batch_id: 'b1',
        brief: '', created_at: agoIso(20 + i), updated_at: on, sort_order: i,
      });
    }
  }
}

/* The Messages page: twenty posts with something written on them. */
const conversations = S => S.cards.slice(0, 20).map((c, i) => {
  const m = { id: 'n' + i, parent_id: null, root_id: 'n' + i, author: 'Fixture Colleague', author_member_id: 'm7', role: 'smm', audience: 'internal', is_tweak: false, component: 'video', body: 'A made-up message about this post. '.repeat(1 + i % 3), created_at: agoIso(i / 3) };
  return { post_id: c.id, client_slug: SLUG, client_name: SLUG, title: c.name, thumbnail_url: '', asset_url: '', status: c.status, messages: [m], last_at: m.created_at, last_author: m.author, last_author_member_id: 'm7', last_role: m.role, last_body: m.body, unread: i % 2 };
});

/* The Time Off page: a balance, some requests of one's own and some to answer. */
function leave() {
  const request = (i, status, who) => ({ id: 'req' + i, member_id: who, member_name: who === 'm1' ? 'Browser Staff' : 'Fixture Editor', type: 'wellness', start_date: dayFromNow(10 + i * 7), end_date: dayFromNow(11 + i * 7), days: 2, status, note: 'A made-up note', requested_at: agoIso(i) });
  return {
    ok: true, as_of_date: dayFromNow(0), holiday_date_min: dayFromNow(-300), holiday_date_max: dayFromNow(700), pto_enabled: true,
    balance: { pto_enabled: true, pto_start_date: dayFromNow(-200), eligibility_date: dayFromNow(-140), eligible: true, wellness_granted: 6, wellness_approved_used: 1, wellness_adjustment: 0, wellness_available: 5, sick_approved_used: 1, sick_adjustment: 0, sick_available: 2,
      floating_holiday_used: false, floating_holiday_pending: false, floating_holiday_status: '', next_accrual_date: dayFromNow(165), leave_year_start: dayFromNow(-200), leave_year_end: dayFromNow(164) },
    holidays: [{ observed_date: dayFromNow(6), name: 'A made-up holiday' }], members: [{ name: 'Browser Staff', wellness_available: 5, on_leave_today: false }, { name: 'Fixture Editor', wellness_available: 4, on_leave_today: false }],
    absences: [], my_requests: [0, 1, 2].map(i => request(i, 'approved', 'm1')), pending_requests: [3, 4, 5].map(i => request(i, 'pending', 'ed1')),
  };
}

/* The CRM's own answers: 40 made-up clients and 30 leads. */
function crmAnswers() {
  const day = n => new Date(Date.UTC(2025, 0, 1) + n * 864e5).toISOString().slice(0, 10), managers = ['Manager One', 'Manager Two'], groups = ['Ads', 'Referrals', 'Unknown'];
  const clients = Array.from({ length: 40 }, (x, i) => ({
    key: 'made-up-' + i, slug: null, name: 'Made-up Client ' + i, manager: managers[i % 2], current: i < 20, soon: false, start: day(i * 7), start_known: true,
    end: i < 20 ? null : day(i * 7 + 120), end_known: true, package: '8 videos a month', paid: i < 5 ? [[day(300 + i), 1000, 'Monthly']] : [], videos: [], undated_videos: 0,
    followers: i ? [] : [[day(300), 100], [day(500), 640]], handovers: [], signed: null, kickoff: null, shoot: null,
  }));
  const leads = Array.from({ length: 30 }, (x, i) => ({
    id: '00000000-0000-4000-8000-0000000000' + String(i).padStart(2, '0'), name: 'Made-up Lead ' + i, group: groups[i % 3], step: i % 6, came: day(400 + i), value: i % 6 === 5 ? 3000 : null, client: null,
    story: [[day(400 + i), 'Filled in the form', 'Made-up answer', '']],
  }));
  const person = (l, i) => ({
    id: l.id, display_name: l.name, instagram_handle: '', lead_type: 'ad_lead', niche: 'Made-up niche', stage: ['to_contact', 'contacted'][i % 2], owner: '', next_step: 'Made-up step', next_step_due: dayFromNow(i % 5 - 2),
    source_id: 's1', tags: [], state_version: 1, updated_at: agoIso(i),
  });
  const people = leads.map(person);
  return body => {
    if (body.action === 'hub') return { ok: true, hub: { today: day(530), clients, leads, paid_by_month: { [day(300).slice(0, 7)]: 5000 }, managers, groups, first_day: day(0), unplaced_by_month: {}, payments_from: day(300), payments_to: day(520), videos_from: day(460) }, reading_payments: false };
    if (body.action === 'list') return { ok: true, people, sources: [{ id: 's1', name: 'Made-up batch', kind: 'csv_import' }], truncated: false };
    if (body.action === 'get') return { ok: true, person: people.find(p => p.id === body.id) || people[0], source: null, events: [] };
    if (body.action === 'today') return { ok: true, due_people: people.slice(0, 14), calls_passed: [], sends_today: [] };
    if (body.action === 'sequences') return { ok: true, sequences: [], n8n: [] };
    if (body.action === 'ads') return { ok: true, rows: [] };
    if (body.action === 'report') return { ok: true, sources: [], rows: [] };
    return { ok: true, groups: [] };
  };
}

// name, address, the element that proves it drew, and (sideways) the strip that a plain wheel slides.
const CAL = view => async page => { await page.evaluate(v => document.querySelector('#calView .cal-view-btn[data-cal-view="' + v + '"]').click(), view); };
const PAGES = [
  ['today', '/today', '[data-tdy-key]'],
  ['calendar sheet', '/calendar', '#calStrip > .cal-card', { before: CAL('organizer'), sideways: '#calStrip' }],
  ['calendar month', '/calendar', '#calView .cal-month-header', { before: CAL('month') }],
  ['calendar week', '/calendar', '#calView', { before: CAL('week'), slides: true }],
  ['calendar trials', '/calendar', '#calView', { before: CAL('trials') }],
  ['post', '/post', '#content > *'],
  ['synclinear list', '/synclinear', '[data-prod-row]'],
  ['synclinear item', '/synclinear/v3', '#content textarea, #content [data-prod-detail], .prod-detail'],
  ['submit', '/submit', '#linearClientSearch'],
  ['kasper review', '/kasper', '#kasperContent, #svReviewStage'],
  ['kasper replies', '/kasper/replies', '#kasperContent'],
  ['kasper time off', '/kasper/time-off', '#kasperContent'],
  ['kasper onboarding', '/kasper/onboarding', '#kasperContent'],
  ['messages', '/messages', '#msgPage .msg-conv', { before: page => page.locator('#msgPage button', { hasText: /^All/ }).click() }],
  ['templates', '/templates', '#content > *'],
  ['filming plans', '/filming-plans', '#content > *'],
  ['client credentials', '/client-credentials', '#content > *'],
  ['onboarding', '/onboarding', '#content > *'],
  ['time off', '/time-off', '#content [id^=pto]'],
  ['weekly reports', '/smm-weekly-reports', '#content > *'],
  ['crm clients', '/crm', '#crmHubCanvas'],
  ['crm leads', '/crm/leads', '#crmPage > *'],
  ['crm list', '/crm/list', '#crmPage > *'],
  ['crm today', '/crm/today', '#crmPage > *'],
  ['crm report', '/crm/report', '#crmPage > *'],
];

/* Runs in the page. What a person cannot reach, cannot read or cannot press. */
function look() {
  const out = { side: document.documentElement.scrollWidth - document.documentElement.clientWidth, unreachable: [], covered: [], cut: [] };
  const name = el => (el.id ? '#' + el.id : el.tagName.toLowerCase() + '.' + String(el.getAttribute('class') || '').trim().split(/\s+/).slice(0, 2).join('.')) + ' "' + String(el.getAttribute('aria-label') || el.innerText || el.value || el.placeholder || '').trim().replace(/\s+/g, ' ').slice(0, 30) + '"';
  const up = el => el.assignedSlot || el.parentElement || (el.getRootNode().host || null);
  const chain = el => { const a = []; for (let n = el; n; n = up(n)) a.push(n); return a; };
  const all = [];
  (function walk(root) {
    for (const el of root.querySelectorAll('*')) {
      if (el.shadowRoot) walk(el.shadowRoot);
      if (el.matches('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab]')) all.push(el);
    }
  })(document);
  const hit = (x, y) => { let e = document.elementFromPoint(x, y); while (e && e.shadowRoot) { const i = e.shadowRoot.elementFromPoint(x, y); if (!i || i === e) break; e = i; } return e; };
  for (const el of all) {
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true, contentVisibilityAuto: true })) continue;
    const line = chain(el), styles = line.map(n => getComputedStyle(n));
    if (styles.some(s => s.pointerEvents === 'none') || line.some(n => n.getAttribute('aria-hidden') === 'true' || n.inert)) continue;
    // Where it shows: its box, cut by every box around it that clips; and whether one of those can be scrolled to it.
    let box = { l: r.left, t: r.top, r: r.right, b: r.bottom }, scrollX = false, scrollY = false, fixed = false;
    for (let i = 1; i < line.length && !fixed; i++) {
      if (styles[i - 1].position === 'fixed') { fixed = true; break; }
      const s = styles[i], n = line[i];
      if (n === document.body || n === document.documentElement) continue;
      const b = n.getBoundingClientRect();
      const clipX = s.overflowX !== 'visible', clipY = s.overflowY !== 'visible';
      if (/auto|scroll/.test(s.overflowX) && n.scrollWidth > n.clientWidth + 1) scrollX = true;
      if (/auto|scroll/.test(s.overflowY) && n.scrollHeight > n.clientHeight + 1) scrollY = true;
      if (clipX) { box.l = Math.max(box.l, b.left); box.r = Math.min(box.r, b.right); }
      if (clipY) { box.t = Math.max(box.t, b.top); box.b = Math.min(box.b, b.bottom); }
    }
    const root = getComputedStyle(document.documentElement).overflowY, body = getComputedStyle(document.body).overflowY;
    const pageScrolls = !fixed && root !== 'hidden' && body !== 'hidden' && document.documentElement.scrollHeight > innerHeight + 1;
    const x = (Math.max(box.l, 0) + Math.min(box.r, innerWidth)) / 2, y = (Math.max(box.t, 0) + Math.min(box.b, innerHeight)) / 2;
    const seenW = Math.min(box.r, innerWidth) - Math.max(box.l, 0), seenH = Math.min(box.b, innerHeight) - Math.max(box.t, 0);
    if (r.bottom <= 0 || r.right <= 0) continue;                                             // scrolled past, or parked off screen
    if ((seenH < Math.min(8, r.height / 2) && !scrollY && !pageScrolls) || (seenW < Math.min(8, r.width / 2) && !scrollX)) { out.unreachable.push(name(el)); continue; }
    if (seenH < 6 || seenW < 6) continue;
    if (/^(BUTTON|A)$/.test(el.tagName) && el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflowX !== 'visible' && !chain(el).slice(0, 1).concat([...el.querySelectorAll('*')]).some(n => getComputedStyle(n).textOverflow === 'ellipsis')) out.cut.push(name(el));
    if (seenH < r.height * 0.6 || seenW < r.width * 0.6) continue;                            // half scrolled away: a bar over it is right
    const h = hit(x, y);
    if (!h || h === el || chain(h).includes(el) || line.includes(h)) continue;
    const label = el.closest && el.closest('label'); if (label && chain(h).includes(label)) continue;
    if (el.id && h.closest && h.closest('label') && h.closest('label').htmlFor === el.id) continue;
    const cover = h.closest('button, a[href], input, select, textarea, [role=button]') || h;
    // A bar that stays while the page scrolls under it is meant to cover what goes by.
    if (chain(h).some(n => /sticky|fixed/.test(getComputedStyle(n).position)) && !line.some(n => /sticky|fixed/.test(getComputedStyle(n).position)) && (scrollY || pageScrolls || scrollX)) continue;
    out.covered.push(name(el) + ' under ' + name(cover));
  }
  for (const k of ['unreachable', 'covered', 'cut']) out[k] = [...new Set(out[k])];
  return out;
}

/* Runs in the page: everything at this point that could still scroll down (or up), and where it stands. */
function scrollersAt([x, y]) {
  let el = document.elementFromPoint(x, y);
  while (el && el.shadowRoot && el.shadowRoot.elementFromPoint(x, y)) el = el.shadowRoot.elementFromPoint(x, y);
  const list = [];
  for (let n = el; n; n = n.assignedSlot || n.parentElement || n.getRootNode().host) {
    if (n === document.body || n === document.documentElement) continue;
    if (/auto|scroll/.test(getComputedStyle(n).overflowY) && n.scrollHeight - n.clientHeight - n.scrollTop > 2) list.push(n);
  }
  const canPage = document.documentElement.scrollHeight - innerHeight - scrollY > 2 && ![document.body, document.documentElement].some(n => getComputedStyle(n).overflowY === 'hidden');
  window.__basics = { list, tops: list.map(n => n.scrollTop), y: scrollY, over: el ? el.tagName + '.' + String(el.getAttribute('class') || '').slice(0, 40) : '' };
  return { room: list.length > 0 || canPage, over: window.__basics.over };
}
const moved = () => scrollY !== window.__basics.y || window.__basics.list.some((n, i) => n.scrollTop !== window.__basics.tops[i]);

async function wheelWorks(page, L, opt, [w, h]) {
  if (opt.slides) {
    // Week: a plain wheel goes on to the next days (its own rule, 160).
    // Across New Year the header names both years: "28 Dec 2026 – 3 Jan 2027".
    const week = () => page.evaluate(() => (document.querySelector('#calView').innerText.match(/\d+ \w+(?: \d{4})? – [^\n]+/) || [''])[0]);
    const a = await week();
    await page.mouse.move(w / 2, h * 0.5); await page.mouse.wheel(0, 300); await page.waitForTimeout(700);
    const b = await week();
    expect(a && b && a !== b, L + 'the mouse wheel over the days goes on to the next ones (' + a + ', ' + b + ')');
    return;
  }
  if (opt.sideways) {
    // In a short window the cards cannot fit at this size, and the wheel scrolls the page (since 31 Oct).
    if (h < 850 && await page.evaluate(() => document.documentElement.scrollHeight > innerHeight + 1)) return wheelWorks(page, L, {}, [w, h]);
    const at = () => page.evaluate(q => [document.querySelector(q).scrollLeft, scrollY], opt.sideways);
    for (const fx of [0.25, 0.5, 0.8]) {
      await page.mouse.move(w * fx, h * 0.35);
      const a = await at(); await page.mouse.wheel(0, 240); await page.waitForTimeout(250); const b = await at();
      await page.mouse.wheel(0, -240); await page.waitForTimeout(250); const c = await at();
      expect(b[0] - a[0] >= 200 && b[1] === a[1] && Math.abs(c[0] - a[0]) <= 1, L + 'the mouse wheel slides the cards right and back, and not the page (' + JSON.stringify([a, b, c]) + ')');
    }
    return;
  }
  for (const [fx, fy] of [[0.2, 0.5], [0.5, 0.35], [0.5, 0.75], [0.8, 0.5]]) {
    const x = Math.round(w * fx), y = Math.round(h * fy);
    await page.mouse.move(x, y); await page.waitForTimeout(60);
    const s = await page.evaluate(scrollersAt, [x, y]);
    if (!s.room) continue;
    await page.mouse.wheel(0, 200);
    const ok = await page.waitForFunction(moved, null, { timeout: 1500 }).then(() => true, () => false);
    expect(ok, L + 'the mouse wheel at ' + Math.round(fx * 100) + '% across, ' + Math.round(fy * 100) + '% down moves the page (over ' + s.over + ')');
    await page.mouse.wheel(0, -4000); await page.waitForTimeout(80);
  }
}

async function basics(page, name, opt) {
  for (const [w, h] of SIZES) {
    const L = name + ', ' + w + 'x' + h + ': ';
    await page.setViewportSize({ width: w, height: h });
    await page.mouse.move(1, 1);
    await page.waitForTimeout(500);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name.replace(/\W+/g, '-') + '-' + w + 'x' + h + '.png') });
    const s = await page.evaluate(look);
    expect(s.side <= 0, L + 'the page is not wider than the window (' + s.side + 'px over)');
    expect(!s.unreachable.length, L + 'every control can be reached, but not: ' + s.unreachable.slice(0, 6).join(' | '));
    expect(!s.covered.length, L + 'no control lies under another: ' + s.covered.slice(0, 6).join(' | '));
    expect(!s.cut.length, L + 'no button cuts its words: ' + s.cut.slice(0, 6).join(' | '));
    await wheelWorks(page, L, opt, [w, h]);
  }
}

async function appEnv() {
  const S = await createEnv();
  fill(S);
  const crm = crmAnswers();
  await S.ctx.route(u => u.origin === S.origin && !/\.[a-z0-9]+$/i.test(u.pathname) && u.pathname !== '/', async route => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const page = await route.fetch({ url: S.origin + '/index.html' });
    return route.fulfill({ response: page });
  });
  await S.ctx.route(u => u.hostname === 'example.invalid' && /thumb/.test(u.pathname), route => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: THUMB }));
  await S.ctx.route(/\/functions\/v1\/crm-leads/, route => route.request().method() === 'OPTIONS' ? route.fulfill({ status: 204, headers: CORS, body: '' })
    : route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(crm(JSON.parse(route.request().postData() || '{}'))) }));
  await S.ctx.route(/\/rest\/v1\/syncview_runtime_flags/, async route => {
    const url = new URL(route.request().url()), key = url.searchParams.get('key') || '';
    if (route.request().method() === 'OPTIONS') return route.fallback();
    const names = /^in\.\(/.test(key) ? key.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') : key ? [key.replace(/^eq\./, '')] : ['leads_hub_v1', 'sheet_fit_v1', 'trial_versions_v2', 'prod_authority'];
    const value = k => k === 'pto_v1' ? { mode: 'on' } : k === 'calendar_samples' ? { all: true, enabled: true, old_page_closed: true } : k === 'prod_authority' ? { video: 'syncview', graphics: 'syncview' } : k === 'leads_hub_v1' ? { staff: ['m1'] } : k === 'client_hubspot_sync' ? { enabled: false } : /_clients$/.test(k) ? { clients: [SLUG] } : { all: true, enabled: true };
    return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(names.filter(k => k !== 'client_comment_gateway_enabled').map(k => ({ key: k, value: value(k) }))) });
  });
  const answer = body => ({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
  await S.ctx.route(/\/rest\/v1\/clients(\?|$)/, route => route.request().method() === 'OPTIONS' ? route.fallback()
    : route.fulfill(answer([SLUG, 'secondclient', 'thirdclient'].map((slug, i) => ({ slug, display_name: slug, active: true, kind: 'video', linear_project_ids: i ? [] : [{ id: 'proj1' }] })))));
  await S.ctx.route(/\/functions\/v1\/pto/, route => route.request().method() === 'OPTIONS' ? route.fulfill({ status: 204, headers: CORS, body: '' }) : route.fulfill(answer(leave())));
  await S.ctx.route(/\/functions\/v1\/production-comments/, route => {
    const r = route.request(), body = r.method() === 'GET' ? { action: new URL(r.url()).searchParams.get('action') } : JSON.parse(r.postData() || '{}');
    return body.action === 'inbox' ? route.fulfill(answer({ ok: true, scope: 'all', conversations: conversations(S) })) : route.fallback();
  });
  await S.ctx.addInitScript(client => {
    try { localStorage.setItem('syncview_calendar_prefs', JSON.stringify({ zoom: 'm', view: 'organizer' })); } catch (e) {}
    const wait = setInterval(() => { if (typeof _calSavePins !== 'function') return; clearInterval(wait); try { if (!window.__pinned) { window.__pinned = 1; _calSavePins([client]); } } catch (e) {} }, 5);
  }, SLUG);
  return S;
}

async function open(S, page, url) {
  await page.goto(S.origin + url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof navTo === 'function' && typeof _syncviewStaffCan === 'function', null, { timeout: 30000 });
}

async function onePage(S, [name, url, proof, opt = {}]) {
  const page = await S.newPage();
  try {
    await page.setViewportSize({ width: SIZES[0][0], height: SIZES[0][1] });
    await open(S, page, url);
    if (/^calendar/.test(name)) await page.waitForSelector('#calView .cal-view-btn', { timeout: 20000 });
    if (opt.before) await opt.before(page);
    const drew = await page.locator(proof).filter({ visible: true }).first().waitFor({ timeout: 15000 }).then(() => true, () => false);
    expect(drew, name + ': the page draws (' + proof + ')');
    await page.waitForTimeout(900);
    await basics(page, name, opt);
    expect(!page.errors.length, name + ': no page errors: ' + page.errors.join(' / '));
  } catch (e) { expect(false, name + ': ' + String(e.message || e).split('\n')[0]); }
  await page.close();
}

async function workload() {
  const issues = [parentRow()];
  for (let i = 0; i < 40; i++) issues.push(issueRow({ id: 'w' + i, identifier: 'VID-' + (200 + i), title: 'Made-up task ' + i, client_name: 'Client ' + 'ABC'[i % 3], assignee_id: ['ed-1', 'ed-2'][i % 2], assignee_name: ['editor-1', 'editor-2'][i % 2], due_date: '2026-09-' + (14 + i % 5) }));
  const rig = await launchWorkloadHarness({ issues, nativeSnapshot: true });
  try {
    await waitForPlanSettled(rig.page);
    await basics(rig.page, 'workload', {});
    expect(!rig.state.pageErrors.length, 'workload: no page errors: ' + rig.state.pageErrors.join(' / '));
  } catch (e) { expect(false, 'workload: ' + String(e.message || e).split('\n')[0]); }
  await rig.close();
}

/* What a client sees behind their link: the review page, then their Sheet and Month. */
async function client() {
  const server = await serveStatic(), browser = await chromium.launch();
  const t = await openClient(browser, 'http://127.0.0.1:' + server.address().port, { flags: 'on' });
  try {
    await waitNew(t);
    await basics(t.page, 'client review', {});
    for (const view of ['Sheet', 'Month']) {
      await t.page.getByRole('button', { name: view, exact: true }).filter({ visible: true }).first().click();
      await t.page.waitForTimeout(900);
      await basics(t.page, 'client ' + view, {});
    }
    expect(!t.errors.length, 'client link: no page errors: ' + t.errors.join(' / '));
  } catch (e) { expect(false, 'client link: ' + String(e.message || e).split('\n')[0]); }
  await browser.close(); await new Promise(r => server.close(r));
}

/* The tabs of the top bar, Back, Forward, refresh, and tabs pressed in a hurry. */
async function tabs(S) {
  const page = await S.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(S, page, '/today');
  await page.waitForTimeout(800);
  const ids = await page.evaluate(() => [...document.querySelectorAll('#headerNav > .header-nav-btn')].filter(b => b.checkVisibility()).map(b => b.id));
  expect(ids.length >= 6, 'tabs: the top bar has its tabs (' + ids.join(', ') + ')');
  const where = () => page.evaluate(() => ({ on: [...document.querySelectorAll('#headerNav > .header-nav-btn.active')].filter(b => b.checkVisibility()).map(b => b.id).join(), at: location.pathname, blank: !document.getElementById('content').innerText.trim() && !document.querySelector('#svReviewStage:not([hidden])') }));
  // Kasper's page has no top bar, so it goes last.
  const order = ids.filter(i => i !== 'navKasper' && i !== 'navToday').concat('navToday'), seen = [];
  for (const id of order) {
    await page.click('#' + id); await page.waitForTimeout(700);
    const w = await where(); seen.push([id, w.at]);
    expect(w.on === id && !w.blank, 'tabs: ' + id + ' opens its page and is marked (' + JSON.stringify(w) + ')');
  }
  expect(new Set(seen.map(s => s[1])).size === seen.length, 'tabs: each has its own address (' + seen.map(s => s[1]).join(', ') + ')');
  for (let i = seen.length - 2; i >= 0; i--) {
    await page.goBack(); await page.waitForTimeout(500);
    const w = await where(); expect(w.on === seen[i][0] && w.at === seen[i][1] && !w.blank, 'tabs: Back goes to ' + seen[i][0] + ' (' + JSON.stringify(w) + ')');
  }
  for (let i = 1; i < seen.length; i++) {
    await page.goForward(); await page.waitForTimeout(500);
    const w = await where(); expect(w.on === seen[i][0] && w.at === seen[i][1] && !w.blank, 'tabs: Forward goes to ' + seen[i][0] + ' (' + JSON.stringify(w) + ')');
  }
  for (const [id, at] of seen) {
    await page.click('#' + id); await page.waitForTimeout(200);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(want => document.querySelector('#headerNav > .header-nav-btn.active')?.id === want, id, { timeout: 15000 }).catch(() => {});
    const w = await where(); expect(w.on === id && w.at === at, 'tabs: a refresh stays on ' + id + ' (' + JSON.stringify(w) + ')');
  }
  for (const id of ['navCalendar', 'navProd', 'navWorkload', 'navLinear', 'navToday', 'navProd', 'navCalendar']) await page.click('#' + id, { noWaitAfter: true });
  await page.waitForTimeout(2500);
  const last = await where();
  expect(last.on === 'navCalendar' && last.at.startsWith('/calendar') && await page.locator('#calView').count() === 1, 'tabs: seven tabs in a hurry end on the last (' + JSON.stringify(last) + ')');
  expect(!page.errors.length, 'tabs: no page errors: ' + page.errors.join(' / '));
  await page.close();
}

if (require.main !== module) module.exports = { appEnv, open, CAL, look };
else (async () => {
  const want = name => !ONLY || name.includes(ONLY);
  const S = await appEnv();
  try {
    const list = PAGES.filter(p => want(p[0]));
    const next = async () => { while (list.length) await onePage(S, list.shift()); };
    await Promise.all([next(), next(), want('workload') ? workload() : null]);
    if (want('client link')) await client();
    if (want('tabs')) await tabs(S);
  } finally { await S.close(); }
  console.log(failures.length ? `everyday basics: ${failures.length} of ${checks} checks failed` : `everyday basics: ${checks} checks passed`);
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
