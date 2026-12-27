'use strict';
require('../../../test/helpers/closed-browser');
/* crm-tabs-browser.js -- the Ads, Report and Automations tabs in a real browser,
 * fully offline: every crm-leads answer is local and made up (example.invalid).
 *
 * Checks, on a computer and at 390px: an ad link that arrived with Facebook's
 * placeholder says "Ad name missing"; a call nobody marked says so; a call from
 * the old records shows its day and no invented hour; a first read that fails
 * can be tried again on every tab; an old copy on screen says it is old; the
 * Report's source names are words, not codes; Automations says which day its
 * wording was copied; an ad shows who came from it, a line of the Report opens
 * its people, and a person says when the call is (also on their clock), what they
 * answered on the form, and asks Showed only once there was a call; nothing is
 * wider than the window.
 *
 * Run: node docs/syncview-design/tests/crm-tabs-browser.js [--shots=<dir>]
 */
const fs = require('fs');
const http = require('http');
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }
const { seedStaffIdentity, STAFF_GATE_MEMBER } = require('../../../qa/staff-gate-seed.js');

const root = path.resolve(__dirname, '..', '..', '..');
const shotsArg = process.argv.find(a => a.startsWith('--shots='));
const SHOTS = shotsArg ? shotsArg.slice(8) : '';
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
function serve() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const file = decodeURIComponent(!path.extname(url.pathname) ? '/index.html' : url.pathname);
    const full = path.join(root, path.normalize(file));
    if (!full.startsWith(root) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': mime[path.extname(full).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(full).pipe(res);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r(server)));
}

const iso = days => new Date(Date.now() + days * 864e5).toISOString();
const ad = (n, over) => Object.assign({
  id: 'ad' + n, name: 'Made-up Person ' + n, email: 'made.up.person' + n + '@example.invalid', calendar: 'Doctor', ad: 'Static | Made-up angle ' + (n % 3), ad_missing: false, campaign: 'Made-up campaign',
  booked_at: iso(-n), call_at: null, status: 'form_only', instagram: '', test: false, answers: [],
}, over);
const ADS = [
  ad(1, { ad: '', ad_missing: true, status: 'booked', call_at: iso(3), instagram: 'made.up', answers: [{ q: 'Instagram handle', a: '@made.up' }, { q: 'When do you want to start?', a: 'Now' }] }),
  ad(2, { status: 'unmarked', call_at: iso(-1) }), ad(3), ad(4, { status: 'cancelled', call_at: iso(-2) }), ad(5, { ad: '', calendar: 'Educator' }),
  ad(6, { status: 'no_show', call_at: '2026-08-26', booked_at: '2026-08-20T15:00:00Z', ad: 'Video - Made-up pitch' }), ad(7, { status: 'won', call_at: iso(-9) }), ad(8, { status: 'call_done', call_at: iso(-10), ad: 'Static - Made-up angle 2' }), ad(9, { test: true, ad: 'Made-up test ad' }),
  
];
const SOURCES = [['s1', 'doctors-ad'], ['s2', 'educators-ad'], ['s3', 'spiritual-ad'], ['s4', 'relationship-ad'], ['s5', 'kasper-1on1'], ['s6', 'consultation'], ['s7', 'iclosed-ads'], ['s8', 'Dream 100 - made-up list']].map(([id, name]) => ({ id, name, kind: 'ad' }));
const REPORT = [['s1', 102, 102, 26, 5, 3], ['s8', 60, 0, 4, 2, 1], ['s2', 31, 31, 9, 4, 1], ['s3', 12, 12, 5, 2, 0], ['s4', 6, 6, 2, 1, 0], ['s5', 5, 0, 5, 5, 2], ['s6', 4, 4, 1, 0, 0], ['s7', 2, 2, 2, 1, 0]]
  .map(([source_id, people, form, booked, showed, won]) => ({ source_id, people, form, booked, showed, won, won_value: 0 }));
const PERIODS = { month: { from: '2026-12-01', rows: REPORT.slice(0, 2).map(r => ({ ...r, people: 9, form: 9, booked: 2, showed: 1, won: 1 })) }, quarter: { from: '2026-10-01', rows: [] } };
const person = (n, name) => ({ id: '00000000-0000-4000-8000-00000000000' + n, display_name: name, instagram_handle: '', lead_type: 'ad_lead', niche: '', stage: 'to_contact', owner: '', next_step: '', next_step_due: null, source_id: n % 2 ? 's1' : 's5', tags: [], state_version: 1, updated_at: '2026-01-01T10:00:00Z' });
/* Two people to open: a call still to come, booked by someone three hours ahead of us, and a call that is over. */
const FORM = { event: 'form_submit', q1: 'Phone Number', a1: '+1 555 0100', q2: 'Instagram handle (e.g. @yourhandle)', a2: '@made.up', q3: 'When do you want to start?', a3: 'Now, <b>soon</b>', q4: 'Specialty', a4: '' };
const OPEN = {
  ad1: { person: Object.assign(person(1, 'Made-up Person 1'), { id: 'ad1', stage: 'call1_booked', call_at: '2028-01-05T20:00:00Z', timezone: 'America/Sao_Paulo' }), events: [{ id: 'e1', kind: 'imported', occurred_at: '2026-01-01T10:00:00Z', detail: FORM }] },
  ad2: { person: Object.assign(person(2, 'Made-up Person 2'), { id: 'ad2', stage: 'call1_booked', call_at: iso(-1), timezone: 'America/Costa_Rica' }), events: [] },
  ad3: { person: Object.assign(person(3, 'Made-up Person 3'), { id: 'ad3', stage: 'to_contact', call_at: null }), events: [] },
};
const msg = (label, channel) => ({ label, channel, when: 'Made-up moment', sender: 'Made-up sender', subject: channel === 'email' ? 'Made-up subject line' : null, text: 'Hi {first_name}, made-up wording.', live: true });
const N8N = [['after_form_doctors', 'Right after the form: doctors'], ['after_form_educators', 'Right after the form: educators'], ['didnt_book_doctors', "Didn't book: doctors"], ['left_early_doctors', 'Left the form early: doctors'], ['didnt_book_consult', "Didn't book: consultation"],
  ['booked_confirmation', 'Booked: confirmation'], ['booked_ai', 'Booked: AI intro call'], ['before_call_doctors', 'Before the call: doctors'], ['before_call_educators', 'Before the call: educators'], ['after_call_ai', 'After the call: AI next steps'], ['after_sign_contract', 'Agreement and first invoice'], ['after_sign_onboarding', 'Onboarding email']]
  .map(([key, name], i) => ({ key, name, description: 'Made-up line about who gets this.', stops_when: 'They book or opt out.', workflow_name: 'Made-up workflow', active: true, position: i * 10, synced_at: '2026-10-' + (i < 6 ? '27' : '28') + 'T18:00:00Z', messages: [msg('Email', 'email'), msg('Text', 'sms')] }));

let checks = 0; const failures = [];
function expect(v, m) { checks++; if (!v) { failures.push(m); console.error('FAIL  ' + m); } else console.log('  ok  ' + m); }

async function run(browser, origin, viewport) {
  const label = viewport.width + 'px', phone = viewport.width < 500;
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'block', hasTouch: phone, deviceScaleFactor: SHOTS ? 2 : 1, timezoneId: 'America/Costa_Rica' });
  const page = await ctx.newPage(); page.setDefaultTimeout(10000);
  const errors = []; page.on('pageerror', e => errors.push(String(e.message || e).slice(0, 200)));
  await seedStaffIdentity(page, STAFF_GATE_MEMBER);
  const state = { fail: new Set(), sync: { added: 0, failed: 0 }, merges: [], oldReport: true };
  await page.route('**/*', async route => {
    const r = route.request(), u = new URL(r.url()), p = u.pathname;
    if (r.url().startsWith(origin)) return route.continue();
    const json = (b, st) => route.fulfill({ status: st || 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(b) });
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    if (p === '/functions/v1/key-verify') return json({ ok: true, role: 'admin', member: STAFF_GATE_MEMBER });
    if (p === '/rest/v1/syncview_runtime_flags') return json([{ key: 'leads_hub_v1', value: { staff: [STAFF_GATE_MEMBER.id] } }]);
    if (p === '/functions/v1/crm-leads') {
      const body = JSON.parse(r.postData() || '{}'), a = body.action;
      if (state.fail.has(a)) return route.abort();   // the connection is gone
      if (a === 'ads') return json({ ok: true, rows: ADS, sync: state.sync });
      if (a === 'report') return json({ ok: true, sources: SOURCES, rows: REPORT, ...(state.oldReport ? {} : { periods: PERIODS, undated: 60 }) });
      if (a === 'n8n_changes') return state.changes ? json({ ok: true, ...state.changes }) : json({ ok: false, error: 'bad_action' }, 400);
      if (a === 'duplicates') return json({ ok: true, groups: state.merges.length ? [] : [[person(1, 'Made-up Twice'), person(2, 'Made-up Twice')]] });
      if (a === 'get' && OPEN[body.id]) return json({ ok: true, source: null, ...OPEN[body.id] });
      if (a === 'merge') { state.merges.push(body); return json({ ok: true, person: person(1, 'Made-up Twice') }); }
      if (a === 'sequences') return json({ ok: true, sequences: [], n8n: N8N });
      if (a === 'list') return json({ ok: true, people: [person(1, 'Made-up Twice')], sources: SOURCES, truncated: false });
      if (a === 'today') return json({ ok: true, due_people: [], calls_passed: [], sends_today: [] });
      return json({ ok: false, error: 'server_error' }, 500);
    }
    if (/\/rest\/v1\//.test(p)) return json([]);
    if (/\/functions\/v1\/|\/webhook\//.test(p)) return json({});
    if (/docs\.google\.com/.test(u.host)) return route.fulfill({ status: 200, headers: CORS, contentType: 'text/csv', body: '' });
    return route.abort();
  });
  const shoot = async (name, full) => { if (!SHOTS) return; for (const theme of ['light', 'dark']) { await page.evaluate(t => document.documentElement.setAttribute('data-theme', t), theme); await page.waitForTimeout(250); await page.screenshot({ path: path.join(SHOTS, (phone ? 'phone-' : '') + name + '-' + theme + '.png'), fullPage: !!full }); } await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light')); };
  const fits = async name => { const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); expect(over <= 0, label + ': ' + name + ' is no wider than the window (' + over + ')'); };
  const go = async (tab, first) => { await page.locator('#crmTop [data-crm-nav="' + tab + '"]').click(); await page.waitForSelector(first); };

  // Every first read fails, then "Try again" brings the tab back.
  for (const [url, action, box, good] of [['ads', 'ads', '#crmAds', '#crmAds .crm-ad-row'], ['report', 'report', '#crmReport', '#crmReport tbody tr'], ['automations', 'sequences', '#crmSeqs', '#crmSeqs .crm-auto-tile'], ['today', 'today', '#crmToday', '#crmToday']]) {
    state.fail = new Set([action]);
    if (page.url().startsWith(origin)) await page.evaluate(() => { for (const st of [localStorage, sessionStorage]) Object.keys(st).filter(k => /crm/.test(k)).forEach(k => st.removeItem(k)); });   // nothing kept from before
    await page.goto(origin + '/crm/' + url, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector(box + ' .crm-empty button', { timeout: 15000 });
    expect(/connection/i.test(await page.locator(box).innerText()), label + ': ' + url + ' with no connection says so');
    if (url === 'ads') await shoot('offline');
    state.fail = new Set();
    await page.locator(box + ' .crm-empty button').click();
    const back = await page.waitForFunction(([b, g]) => !document.querySelector(b + ' .crm-empty button') && document.querySelector(g), [box, good], { timeout: 4000 }).then(() => true, () => false);
    expect(back, label + ': Try again brings ' + url + ' back');
  }

  // Ads.
  await go('ads', '#crmAds tbody tr');
  const row = n => page.locator('#crmAds .crm-ad-row', { hasText: 'Made-up Person ' + n });
  expect(await page.locator('#crmAds .crm-ad-row').count() === 8, label + ': Ads leaves test people out');
  expect(/Ad name missing/.test(await row(1).innerText()) && !/\{\{/.test(await page.locator('#crmAds').innerText()), label + ': a placeholder from Facebook shows as "Ad name missing"');
  expect(!/Ad name missing/.test(await row(5).innerText()), label + ': a lead with no ad link at all is simply blank');
  expect(/Not marked yet/.test(await row(2).innerText()), label + ': a passed call nobody marked says so');
  /* One line per ad: the same ad written with a bar or a dash is one, people whose ad is unknown go last, and nobody who is a test counts. */
  const per = await page.locator('#crmAds .crm-ad-results tbody tr').evaluateAll(l => l.map(r => Array.from(r.children).map(c => c.textContent)));
  expect(JSON.stringify(per) === JSON.stringify([['Static | Made-up angle 1', '2', '2', '1', '1'], ['Static | Made-up angle 2', '2', '2', '1', ''], ['Video - Made-up pitch', '1', '1', '', ''], ['Static | Made-up angle 0', '1', '', '', ''], ['Ad not known', '2', '1', '', '']]), label + ': results per ad add up (' + JSON.stringify(per) + ')');
  const old = await row(6).innerText();
  expect(/26/.test(old) && /Aug/.test(old) && !/25|:00|[AP]M/.test(old), label + ': an old call shows its own day and no hour (' + old.replace(/\s+/g, ' ') + ')');
  await fits('Ads'); await shoot('ads');
  const hidden = await page.evaluate(() => { const b = document.getElementById('crmAds'), r = b.getBoundingClientRect(); return Array.from(b.querySelectorAll('.crm-ad-row > *')).filter(n => n.getBoundingClientRect().right > Math.min(innerWidth, r.right) + 1).length; });
  expect(!hidden, label + ': no part of an Ads row is cut off (' + hidden + ')');
  /* No word is broken over two lines: "Showe d up" was, on a phone, and Ads ran off a half-screen window. An email may break. */
  const broken = async box => page.evaluate(sel => Array.from(document.querySelectorAll(sel + ' th,' + sel + ' td')).filter(c => c.offsetParent && !/@/.test(c.textContent)).flatMap(c => {
    const out = [], walk = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
    for (let n; (n = walk.nextNode());) for (const m of n.data.matchAll(/[A-Za-z]+/g)) { const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); if (new Set(Array.from(r.getClientRects(), q => Math.round(q.top))).size > 1) out.push(m[0]); }
    return out;
  }), box);
  expect(!(await broken('#crmAds')).length, label + ': no word in Ads is broken over two lines (' + (await broken('#crmAds')).join(', ') + ')');
  /* The headings stop at the very top while the list goes under them: 60px lower, rows showed above and below them. */
  if (!phone) { const top = await page.evaluate(() => { const h = document.querySelector('#crmAds .crm-ads thead th') || document.querySelector('#crmAds table:last-of-type thead th'); return getComputedStyle(h).position + ' ' + getComputedStyle(h).top; }); expect(top === 'sticky 0px', label + ': the headings of Ads stay at the top edge (' + top + ')'); }
  if (!phone) { const full = page.viewportSize(); for (const width of [1000, 860, 740]) { await page.setViewportSize({ width, height: 900 }); await fits('Ads at ' + width + 'px'); expect(!(await broken('#crmAds')).length, label + ': nor at ' + width + 'px (' + (await broken('#crmAds')).join(', ') + ')'); } await page.setViewportSize(full); }
  await row(1).locator('button').click();
  expect(/When do you want to start/.test(await page.locator('#crmAds .crm-ad-answers').innerText()), label + ': a name opens the answers');
  await fits('Ads with answers open'); await shoot('ads-open');
  await row(1).locator('button').click();
  expect(!(await page.locator('#crmAds .crm-ad-answers').count()), label + ': and closes them');
  // An ad narrows the people below to its own, and lets go again.
  await page.locator('#crmAds [data-crm-ad]', { hasText: 'Made-up angle 2' }).click();
  expect(await page.locator('#crmAds .crm-ad-row').count() === 2 && /2 people from Static . Made-up angle 2/.test(await page.locator('#crmAds .crm-ad-pick').innerText()), label + ': an ad shows only who came from it');
  expect(await page.evaluate(() => document.activeElement.getAttribute('aria-pressed') === 'true'), label + ': the picked ad is marked and keeps the keyboard');
  await fits('Ads, one ad picked'); await shoot('ads-picked');
  await page.locator('#crmAds .crm-ad-pick button').click();
  expect(await page.locator('#crmAds .crm-ad-row').count() === 8 && !(await page.locator('#crmAds .crm-ad-pick').count()), label + ': and Show everyone brings the others back');
  await page.locator('#crmAds [data-crm-ad]', { hasText: 'Ad not known' }).click();
  expect(await page.locator('#crmAds .crm-ad-row').count() === 2, label + ': the people whose ad is not known are one click away too');
  await page.locator('#crmAds [data-crm-ad]', { hasText: 'Ad not known' }).click();
  expect(await page.locator('#crmAds .crm-ad-row').count() === 8, label + ': the same ad again lets go');

  // From an ad lead to their page: when the call is, what they told us, and no question about a call that is still to come.
  await row(1).locator('button').click();
  await page.locator('#crmAds .crm-ad-answers button', { hasText: 'Open their page' }).click();
  await page.waitForSelector('#crmPanel .crm-told');
  const ahead = await page.locator('#crmPanel').innerText();
  expect(/Call with Kasper\s+Wed, Jan 5, 2028, 2:00\sPM \(5:00\sPM for them\)/.test(ahead), label + ': a person says when the call is, on our clock and theirs (' + ahead.replace(/\s+/g, ' ').slice(0, 220) + ')');
  expect(!/Showed for the call|Won/.test(ahead), label + ': before the call nobody is asked how it went');
  const told = await page.locator('#crmPanel .crm-told').innerText();
  expect(/When do you want to start\?\s+Now, <b>soon<\/b>/.test(told) && !/Phone|Instagram|Specialty/.test(told), label + ': what they answered on the form is on their page, as text (' + told.replace(/\s+/g, ' ') + ')');
  await fits('A person before the call'); await shoot('person-before', true);
  await page.goBack(); await page.waitForSelector('#crmAds .crm-ad-row');
  await page.evaluate(() => _crmOpenProfile('ad2')); await page.waitForFunction(() => /Person 2/.test(document.getElementById('crmPanel').innerText) && /Showed for the call/.test(document.getElementById('crmPanel').innerText));
  const after = await page.locator('#crmPanel').innerText();
  expect(!/for them/.test(after) && !/What they told us/.test(after) && /Follow-up/.test(after), label + ': once the call is over it asks how it went; the same clock and no answers add nothing');
  await page.goBack(); await page.waitForSelector('#crmAds .crm-ad-row');
  await page.evaluate(() => _crmOpenProfile('ad3')); await page.waitForFunction(() => /Person 3/.test(document.getElementById('crmPanel').innerText));
  expect(!/Showed for the call|Call with Kasper/.test(await page.locator('#crmPanel').innerText()), label + ': someone who never booked is not asked about a call');
  await page.goBack(); await page.waitForSelector('#crmAds .crm-ad-row');
  state.sync = { error: 'iclosed_500' };
  await go('report', '#crmReport tbody tr'); await go('ads', '#crmAds tbody tr');
  await page.waitForFunction(() => /iClosed did not answer/.test(document.getElementById('crmAds').innerText), null, { timeout: 4000 }).catch(() => {});
  expect(/iClosed did not answer/.test(await page.locator('#crmAds').innerText()), label + ': when iClosed does not answer, Ads says the newest bookings may be missing');
  state.sync = { added: 0, failed: 0 }; state.fail = new Set(['ads', 'report']);

  state.oldReport = false;
  // Report, with the connection gone after a good read.
  await go('report', '#crmReport tbody tr');
  await page.waitForFunction(() => /could not be refreshed/.test(document.getElementById('crmReport').innerText), null, { timeout: 4000 }).catch(() => {});
  expect(/could not be refreshed/.test(await page.locator('#crmReport').innerText()) && await page.locator('#crmReport tbody tr').count() === 8, label + ': an old Report stays on screen and says it is old');
  expect(!(await page.locator('#crmReport .crm-seg').count()), label + ': an answer without dates shows no date buttons');
  await shoot('report-old');
  state.fail = new Set();
  await page.locator('#crmReport .crm-old button').click();
  await page.waitForFunction(() => !document.querySelector('#crmReport .crm-old'));
  const rep = await page.locator('#crmReport').innerText();
  expect(/Ads for educators/.test(rep) && /Ads for spiritual teachers/.test(rep) && /1:1 call with Kasper/.test(rep) && !/-ad\b|1on1|iclosed-ads/.test(rep), label + ': the Report names sources in words');
  expect(/All\s+157\s+54\s+20\s+7\s+222/.test(rep), label + ': the last line adds up the lines above (' + rep.replace(/\s+/g, ' ').slice(-160) + ')');
  await fits('Report'); await shoot('report', true);
  expect(!(await broken('#crmReport')).length, label + ': no word in the Report is broken over two lines (' + (await broken('#crmReport')).join(', ') + ')');
  /* Dates: only the people who came in then, said in words, and back to everybody. */
  await page.locator('#crmReport .crm-seg-btn', { hasText: 'This month' }).click();
  const month = await page.locator('#crmReport').innerText();
  expect(/since .*1/.test(month) && /60 people with no known date/.test(month) && /All\s+18\s+4\s+2\s+2\s+18/.test(month), label + ': This month counts only who came in this month, and says so (' + month.replace(/\s+/g, ' ').slice(0, 330) + ')');
  expect(await page.locator('#crmReport .crm-seg-btn[aria-pressed="true"]').innerText() === 'This month' && await page.evaluate(() => /This month/.test(document.activeElement.textContent)), label + ': the chosen one is marked and keeps the keyboard');
  await fits('Report, this month'); await shoot('report-month', true);
  await page.locator('#crmReport .crm-seg-btn', { hasText: 'Last 3 months' }).click();
  expect(/Nobody has come in yet/.test(await page.locator('#crmReport').innerText()), label + ': a period with nobody says so');
  await page.locator('#crmReport .crm-seg-btn', { hasText: 'All time' }).click();
  expect(/222/.test(await page.locator('#crmReport tfoot').innerText()), label + ': and All time brings everybody back');
  // A line opens the list of its people, and Back returns.
  await page.locator('#crmReport tbody button', { hasText: 'Ads for doctors' }).click();
  await page.waitForSelector('#crmBoard .crm-lead');
  expect(/\/crm\/list$/.test(page.url()) && await page.locator('#crmBoard .crm-lead').count() === 1 && (phone || /Ads for doctors/.test(await page.locator('[data-crm-col="src"]').innerText())), label + ': a line of the Report opens the list of its people');
  await page.goBack(); await page.waitForSelector('#crmReport tbody tr');
  await page.locator('#crmReport .crm-btn', { hasText: 'Merge' }).click();
  expect(!state.merges.length, label + ': Merge asks once first');
  await page.locator('#crmReport .crm-btn', { hasText: 'Yes, merge' }).click();
  await page.waitForFunction(() => !document.querySelector('#crmReport .crm-dup'));
  expect(state.merges.length === 1, label + ': and merges once');

  // Automations.
  await go('sequences', '#crmSeqs .crm-auto-tile');
  expect(/Copied from n8n on .*27/.test(await page.locator('#crmSeqs .crm-auto-head').innerText()), label + ': Automations says which day the wording was copied, the oldest one');
  expect(!/changed|check/i.test(await page.locator('#crmSeqs .crm-auto-head').innerText()), label + ': when nothing answers about changes, only the day of the copy is said');
  state.changes = { changed: { after_form_doctors: '2026-12-30T15:00:00Z' }, unread: [] };
  await go('ads', '#crmAds .crm-ad-row'); await go('sequences', '#crmSeqs .crm-auto-tile');
  await page.waitForFunction(() => /changed in n8n since/.test(document.querySelector('#crmSeqs .crm-auto-head').innerText), null, { timeout: 4000 }).catch(() => {});
  expect(/1 has changed in n8n since/.test(await page.locator('#crmSeqs .crm-auto-head').innerText()), label + ': an automation changed in n8n after the copy is counted');
  await fits('Automations'); await shoot('automations', true);
  const steps = await page.locator('#crmSeqs [data-crm-nav^="step:"]').count();
  for (let i = 0; i < steps; i++) {
    await page.locator('#crmSeqs [data-crm-nav^="step:"]').nth(i).click();
    await page.waitForSelector('#crmSeqs [data-crm-nav^="n8n:"]');
    if (!i) await shoot('automation-step', true);
    const n = await page.locator('#crmSeqs [data-crm-nav^="n8n:"]').count();
    for (let k = 0; k < n; k++) {
      const name = await page.locator('#crmSeqs [data-crm-nav^="n8n:"]').nth(k).getAttribute('data-crm-nav');
      await page.locator('#crmSeqs [data-crm-nav^="n8n:"]').nth(k).click();
      await page.waitForSelector('#crmSeqs .crm-seq.is-n8n');
      const t = await page.locator('#crmSeqs').innerText();
      if (!/made-up wording/.test(t) || !/Copied from n8n/.test(t)) expect(false, label + ': ' + name + ' shows its wording and its day');
      if (/after_form_doctors/.test(name)) expect(/Changed in n8n on .*30/.test(t), label + ': and it says on which day');
      if (/after_form_educators/.test(name)) expect(!/Changed in n8n/.test(t), label + ': the others do not');
      if (!i && !k) { await fits('One automation'); await shoot('automation-one'); }
      await page.goBack(); await page.waitForSelector('#crmSeqs [data-crm-nav^="n8n:"]');
    }
    await page.goBack(); await page.waitForSelector('#crmSeqs [data-crm-nav^="step:"]');
  }
  expect(steps === 4, label + ': every step and every automation opens, and Back returns (' + steps + ' steps)');
  expect(!/loading/i.test(await page.locator('#crmPage').innerText()), label + ': the word Loading is nowhere');
  expect(!errors.length, label + ': no page errors' + (errors.length ? ' (' + errors.join(' | ') + ')' : ''));
  await ctx.close();
}

(async () => {
  const server = await serve(); const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try { await Promise.all([run(browser, origin, { width: 1440, height: 900 }), run(browser, origin, { width: 390, height: 844 })]); }
  catch (e) { failures.push(String(e && e.message || e)); console.error(e); }
  await browser.close(); server.close();
  console.log((failures.length ? 'FAILED ' + failures.length + ' of ' : 'crm-tabs-browser: all ') + checks + ' checks' + (failures.length ? '' : ' passed'));
  process.exit(failures.length ? 1 : 0);
})();
