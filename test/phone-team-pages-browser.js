'use strict';
/*
 * THE TEAM'S OTHER PHONE PAGES (Today, one post, Workload, Submit, Leads), with the new phone interface on. Each check here
 * is a fault that was found by using the page on a phone, not a walk of the whole page: test/phone-new-browser.js does that.
 * Real browser, fully offline: a fictional admin, every request that leaves the page is answered here, nothing is sent.
 * PHONE_NEW_ENGINE=webkit runs it in WebKit. Run: node test/phone-team-pages-browser.js
 */
const fs = require('fs'), path = require('path');
const playwright = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffIdentity, STAFF_GATE_MEMBER, analyticsReplyFromTable } = require('../qa/staff-gate-seed.js');

const failures = [];
let checks = 0;
function ok(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
const LEAD = { id: '00000000-0000-4000-8000-000000000001', display_name: 'Made-up Studio', instagram_handle: 'madeup.studio', lead_type: 'dream100', niche: 'Fitness', stage: 'to_contact', owner: 'Made Up Owner', next_step: 'First DM', next_step_due: '2026-10-20', source_id: 's1', tags: [], state_version: 1, updated_at: '2026-10-20T10:00:00Z' };

async function open(browser, origin, address, { dark = false, width = 390, first = async () => {} } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 664 }, isMobile: true, hasTouch: true, colorScheme: dark ? 'dark' : 'light', serviceWorkers: 'block' });
  const page = await ctx.newPage(), errors = [];
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(String(e.message || e).slice(0, 200)));
  await seedStaffIdentity(page, STAFF_GATE_MEMBER);
  await page.addInitScript(theme => { try { localStorage.setItem('sv-phone-ui', 'new'); localStorage.setItem('syncview_theme', theme); } catch (e) {} }, dark ? 'dark' : 'light');
  await page.route('**/*', async route => {
    const r = route.request(), u = new URL(r.url());
    if (r.url().startsWith(origin)) return route.continue();
    const json = body => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const p = u.pathname;
    if (p === '/functions/v1/key-verify') return json({ ok: true, role: 'admin', member: STAFF_GATE_MEMBER });
    if (p === '/functions/v1/crm-leads') {
      const b = JSON.parse(r.postData() || '{}');
      if (b.action === 'list') return json({ ok: true, people: [LEAD], sources: [{ id: 's1', name: 'Made-up batch', kind: 'csv_import' }], truncated: false });
      if (b.action === 'get') return json({ ok: true, person: Object.assign({ email: 'made-up@example.invalid', phone: '555 010 0000', lost_reason: null }, LEAD), source: { id: 's1', name: 'Made-up batch' }, events: [] });
      return json({ ok: true, due_people: [], calls_passed: [], sends_today: [], sequences: [], n8n: [], rows: [], sources: [], groups: [] });
    }
    if (p === '/rest/v1/clients') return json([{ slug: 'maplelanecoffee', display_name: 'Maple Lane Coffee', kind: 'client', active: true }]);
    if (/\/rest\/v1\//.test(p)) return json([]);
    if (/\/functions\/v1\/|\/webhook\//.test(p)) return json({ ok: true });
    if (/docs\.google\.com/.test(u.host)) return route.fulfill({ status: 200, headers: CORS, contentType: 'text/csv', body: '' });
    return route.abort();
  });
  await first(page);   // answers that must be in place before the first request: the later route wins
  await page.goto(origin + address, { waitUntil: 'domcontentloaded' });
  return { page, ctx, errors };
}

/* The box somebody is typing in can be told from the page around it: a fill or a border of its own. */
const seenBox = page => page.evaluate(() => {
  const el = document.activeElement, rgba = v => (v.match(/[\d.]+/g) || []).map(Number);
  let back = el.parentElement;
  while (back && rgba(getComputedStyle(back).backgroundColor)[3] === 0) back = back.parentElement;
  const s = getComputedStyle(el), own = rgba(s.backgroundColor), page = rgba(getComputedStyle(back || document.body).backgroundColor);
  const fill = own[3] !== 0 && [0, 1, 2].some(i => Math.abs(own[i] - page[i]) > 8);
  const line = parseFloat(s.borderTopWidth) >= 1 && rgba(s.borderTopColor)[3] !== 0 || s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 1;
  return { id: el.id, seen: fill || line, own: s.backgroundColor, page: getComputedStyle(back || document.body).backgroundColor };
});

async function lead(browser, origin, opt) {
  const t = await open(browser, origin, '/leads?v=pipeline', opt);
  await t.page.locator('#crmPage .crm-lead-name', { hasText: LEAD.display_name }).first().tap();
  await t.page.locator('#crmPanel .crm-edit').waitFor();
  return t;
}

// The panel of a lead: a field turned as white as the page the moment it was tapped, and the note box had no edge at all.
async function leadBoxes(browser, origin) {
  for (const dark of [false, true]) {
    for (const [open_, box, words] of [['button:has-text("Add a note")', '#crmPNote', 'the box for a note'], ['.crm-edit', '#crmPStep', 'the box for the next step']]) {
      const t = await lead(browser, origin, { dark }), theme = dark ? 'dark' : 'light';
      await t.page.locator('#crmPanel ' + open_).tap();
      await t.page.locator(box).tap(); await sleep(400);
      const m = await seenBox(t.page);
      ok('#' + m.id === box && m.seen, `Leads, ${theme}: ${words} is seen while it is typed in (${JSON.stringify(m)})`);
      ok(!t.errors.length, `Leads, ${theme}: no page errors (${t.errors})`);
      await t.ctx.close();
    }
  }
}

// Submit: "No filming plan found for this client" stood there while the name was still being typed.
async function submitHalfName(browser, origin) {
  const t = await open(browser, origin, '/submit'), plan = () => t.page.evaluate(() => document.getElementById('linearFilmingPlansDisplay').textContent.replace(/\s+/g, ' ').trim());
  await t.page.locator('#linearClientSearch').tap(); await t.page.locator('#linearClientSearch').pressSequentially('Ma');
  await t.page.locator('.linear-search-suggestion', { hasText: 'Maple Lane Coffee' }).waitFor(); await sleep(1200);
  const half = await plan();
  ok(half === 'Found from the client you pick', `Submit: nothing is said of a filming plan before a client is picked (${half})`);
  await t.page.locator('.linear-search-suggestion', { hasText: 'Maple Lane Coffee' }).tap(); await sleep(1500);
  const picked = await plan();
  ok(/No filming plan found|Could not load|https?:/.test(picked), `Submit: once one is picked, the plan is looked up (${picked})`);
  ok(!t.errors.length, `Submit: no page errors (${t.errors})`);
  await t.ctx.close();
}

// Publish a post, narrow phone: "Upcoming 0" ran out of its own tab, past the mark that shows which list is open.
async function postTabs(browser, origin) {
  const t = await open(browser, origin, '/post', { width: 320 });
  const tabs = t.page.locator('#content .tk-q-tabs:not(.tk-platform-switch) .tk-q-tab:visible'); await tabs.first().waitFor(); await sleep(800);
  const look = () => tabs.evaluateAll(all => all.map(e => ({ words: e.textContent.trim().replace(/\s+/g, ' '), room: e.clientWidth, needs: e.scrollWidth })));
  let m = await look();
  ok(m.length === 3 && m.every(x => x.needs <= x.room), `Publish a post, 320 wide: each list's name and number fit its tab (${JSON.stringify(m)})`);
  await tabs.locator('b').evaluateAll(all => all.forEach(b => { b.textContent = '24'; }));
  m = await look();
  ok(m.every(x => x.needs <= x.room), `Publish a post, 320 wide: also with two figures (${JSON.stringify(m)})`);
  ok(!t.errors.length, `Publish a post: no page errors (${t.errors})`);
  await t.ctx.close();
}

// Today, a phone set to larger text (its system letters are 23px instead of 17): a row's words and its button shared a
// line, and the words were cut ("Not schedu...").
async function todayLargeText(browser, origin) {
  const larger = () => {
    const can = CSS.supports.bind(CSS), css = window.getComputedStyle.bind(window);
    CSS.supports = (...a) => a[1] === '-apple-system-body' || can(...a);
    window.getComputedStyle = (el, p) => el === document.documentElement && !document.body ? { fontSize: '23px' } : css(el, p);
  };
  for (const width of [320, 390]) {
    const t = await open(browser, origin, '/today', { width, first: page => page.addInitScript(larger) });
    await t.page.waitForFunction(() => typeof _svpTdyRow === 'function' && !!document.querySelector('#svp .svp-scroll')); await sleep(800);
    const m = await t.page.evaluate(() => {
      const box = document.createElement('div');
      box.innerHTML = _svpTdyRow({ k: 'made-up', slug: '', id: '', client: 'Made-up client', name: 'Made-up post', when: 'Tomorrow', tags: [['Not scheduled', 'In Progress']], act: 'schedule' });
      const row = box.firstChild; row.style.margin = '0 var(--svp-side)'; document.querySelector('#svp .svp-scroll').prepend(row);   // the list's own side room
      const tag = row.querySelector('.svp-tag'), b = row.querySelector('.svp-ta').getBoundingClientRect();
      return { big: document.documentElement.classList.contains('svp-big'), cut: tag.scrollWidth > tag.clientWidth + 1, clear: tag.getBoundingClientRect().bottom <= b.top + 10, on: b.left >= 0 && b.right <= innerWidth + 1, tall: Math.round(b.height) };
    });
    ok(m.big && !m.cut && m.on && m.tall >= 44, `Today, ${width} wide, larger text: the row's words are whole beside its button (${JSON.stringify(m)})`);
    ok(!t.errors.length, `Today, larger text: no page errors (${t.errors})`);
    await t.ctx.close();
  }
}

// Publish a post: the one client the upload forms can be filled in for, and made-up accounts for it.
const TEST_CLIENT = (fs.readFileSync(path.join(__dirname, '..', 'src', 'index', '070-core-client-names.js.part'), 'utf8').match(/'[^']+'/g) || [])
  .map(q => q.slice(1, -1)).find(n => n.toLowerCase().replace(/[^a-z]/g, '') === 'sidneylaruel');
const ACCOUNTS = 'client_name,postforme_account_id,postforme_instagram_account_id\r\n"' + TEST_CLIENT + '","spc_fixtureTikTok0001","spc_fixtureInstagram01"\r\n';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const WORDS = 'Made-up words for a post';

// Every request of the upload forms is answered here; `drop` names the one that the internet loses.
async function publish(browser, origin) {
  const creates = [], net = { drop: '', hold: false, lose: false };
  const put = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'PUT,OPTIONS' };
  const t = await open(browser, origin, '/post', { first: async page => {
    await page.route('https://storage.postforme.test/**', route => net.lose && route.request().method() === 'PUT' ? route.abort('internetdisconnected') : net.hold && route.request().method() === 'PUT' ? null : route.fulfill({ status: route.request().method() === 'OPTIONS' ? 204 : 200, headers: put, body: '' }));
    // As live: TikTok uploads go through the function (tiktok_upload_source).
    await page.route('**/rest/v1/syncview_runtime_flags*', route => route.request().method() === 'OPTIONS' ? route.fallback() : route.fulfill({ status: 200, headers: CORS, contentType: 'application/json',
      body: JSON.stringify(/tiktok_upload_source/.test(route.request().url()) ? [{ key: 'tiktok_upload_source', value: { source: 'supabase' } }] : []) }));
    await page.route('**/functions/v1/analytics-read', route => route.request().method() === 'OPTIONS' ? route.fallback() : route.fulfill(analyticsReplyFromTable(route.request(), ACCOUNTS, CORS)));
    await page.route(/functions\/v1\/(tiktok|instagram)-upload/, async route => {
      const r = route.request(); if (r.method() === 'OPTIONS') return route.fallback();
      const b = JSON.parse(r.postData() || '{}');
      if (b.action === net.drop) return route.abort('internetdisconnected');
      const answer = body => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
      if (b.action === 'mint') return answer({ ok: true, upload_url: 'https://storage.postforme.test/put/x', media_url: 'https://data.postforme.dev/up/x' });
      if (b.action === 'create') { creates.push(b); await sleep(600); return answer({ ok: true, id: 'row_1', status: 'scheduled', row: { id: 'row_1', status: 'scheduled', client_name: b.clientName, title: b.title, created_at: new Date().toISOString() } }); }
      return answer({ ok: true, posts: [], uploads: [], rows: [], items: [] });
    });
  } });
  await t.page.locator('#tkClientInput').waitFor(); await sleep(800);
  return Object.assign(t, { creates, net });
}
// The button and what is said about it: each on its own lines, on a ground of their own (the bar floats over the form).
const barLook = (page, col) => page.locator(col + ' .tk-submit-bar').evaluate(bar => {
  const btn = bar.querySelector('.tk-submit-btn').getBoundingClientRect(), said = bar.querySelector(':scope > :is(.tk-error, .tk-step-note)');
  const b = said && said.getBoundingClientRect(), ground = (getComputedStyle(bar).backgroundColor.match(/[\d.]+/g) || []).map(Number);
  return { wide: Math.round(btn.width), bar: Math.round(bar.getBoundingClientRect().width), tall: Math.round(btn.height), apart: !b || b.bottom <= btn.top + 1 || b.top >= btn.bottom - 1, solid: ground.length === 3 || ground[3] === 1 };
});
const barReads = m => m.wide >= m.bar - 2 && m.tall <= 60 && m.apart && m.solid;
const errorWords = (page, col) => page.locator(col + ' .tk-error').first().innerText();

// A lost connection was said as the browser says it ("Failed to fetch"), or by naming a button that is not there
// (Submit, on a button that says Post) and a column a phone does not have ("on the right").
async function postLostNet(browser, origin) {
  const video = { name: 'made-up.mp4', mimeType: 'video/mp4', buffer: PNG };
  let t = await publish(browser, origin);
  await t.page.locator('#tkPlatInstagram').tap();
  await t.page.locator('#igClientBtn').tap();
  await t.page.locator('#igClientMenu').getByText(TEST_CLIENT, { exact: true }).tap();
  await t.page.locator('#igFile').setInputFiles(video);
  await t.page.locator('#igTitle').fill(WORDS);
  t.net.drop = 'mint';
  await t.page.locator('#igSubmit').tap();
  let said = await errorWords(t.page, '#igFormCol');
  ok(/nothing was sent/i.test(said) && !/fetch|load failed/i.test(said), `Instagram, no internet: said in plain words (${said})`);
  ok(await t.page.locator('#igTitle').inputValue() === WORDS && !t.creates.length, 'Instagram, no internet: the words are still there and nothing was made');
  let bar = await barLook(t.page, '#igFormCol');
  ok(barReads(bar), `Instagram: what went wrong does not squash the button or lie over the form (${JSON.stringify(bar)})`);
  t.net.drop = '';
  // While the video is on its way: the line that fills is on the screen, under the button.
  t.net.hold = true;
  await t.page.locator('#igSubmit').tap();
  await t.page.locator('#igAbort').waitFor(); await sleep(500);
  const line = await t.page.locator('#igFormCol .tk-progress').evaluate(e => { const r = e.getBoundingClientRect(), b = document.getElementById('igSubmit').getBoundingClientRect(); return { top: Math.round(r.top), button: Math.round(b.bottom), tall: r.height, window: innerHeight, track: getComputedStyle(e).backgroundColor }; });
  ok(line.top >= line.button && line.top < line.window && line.tall >= 3 && line.track !== 'rgba(0, 0, 0, 0)', `Instagram, while it uploads: the progress line is on the screen (${JSON.stringify(line)})`);
  await t.page.locator('#igAbort').tap(); await sleep(500);
  t.net.hold = false;
  // Two quick taps of the button make one post.
  const at = await t.page.locator('#igSubmit').boundingBox();
  await t.page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
  await t.page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
  await sleep(2500);
  ok(t.creates.length === 1, `Instagram: two quick taps send one post (${t.creates.length})`);
  bar = await barLook(t.page, '#igFormCol');
  ok(barReads(bar), `Instagram: nor does the word that it was sent (${JSON.stringify(bar)})`);
  ok(!t.errors.length, `Publish a post, Instagram: no page errors (${t.errors})`);
  await t.ctx.close();

  t = await publish(browser, origin);
  await t.page.locator('#tkClientInput').fill(TEST_CLIENT);
  await t.page.locator('[data-tk-client-pick]').first().tap();
  await t.page.locator('input[name="tkMediaType"][value="photo"]').check({ force: true });
  await t.page.locator('#tkPhotoFile').setInputFiles([1, 2].map(n => ({ name: `photo_${n}.png`, mimeType: 'image/png', buffer: PNG })));
  await t.page.locator('#tkTitle').fill(WORDS);
  t.net.drop = 'mint';
  await t.page.locator('#tkSubmit').tap();
  said = await errorWords(t.page, '#tkFormCol');
  ok(/nothing was sent/i.test(said) && !/fetch|load failed/i.test(said), `TikTok photos, no internet: said in plain words (${said})`);
  // Tapped from the top of the form, where the button floats: what went wrong must not be somewhere further down.
  t.net.drop = 'mint';
  await t.page.evaluate(() => document.querySelector('#content .tk-error')?.remove());
  await t.page.locator('#content .tk-platform-switch').evaluate(e => e.scrollIntoView({ block: 'start' })); await sleep(300);
  await t.page.locator('#tkSubmit').tap(); await sleep(800);
  const seen = await t.page.locator('#tkFormCol .tk-error').evaluate(e => { const r = e.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), window: innerHeight }; });
  ok(seen.top >= 0 && seen.bottom <= seen.window - 60, `TikTok: what went wrong is on the screen after the tap (${JSON.stringify(seen)})`);
  // The line drops while a video is going up: no word about where it was going.
  await t.page.locator('input[name="tkMediaType"][value="video"]').check({ force: true });
  await t.page.locator('label:has(input[name="tkSrcMode"][value="files"])').tap({ timeout: 4000 }).catch(() => {});
  await t.page.locator('#tkFile').setInputFiles(video);
  await t.page.locator('#tkTitle').fill(WORDS);
  t.net.drop = ''; t.net.lose = true;
  await t.page.locator('#tkSubmit').tap();
  await t.page.locator('#tkFormCol .tk-error', { hasText: 'uploading the video' }).waitFor();
  said = await errorWords(t.page, '#tkFormCol');
  ok(!/storage/i.test(said), `TikTok, the line drops on the video: said in plain words (${said})`);
  t.net.lose = false;
  await t.page.locator('input[name="tkMediaType"][value="photo"]').check({ force: true });
  await t.page.locator('#tkTitle').fill(WORDS);
  t.net.drop = 'create';
  await t.page.locator('#tkSubmit').tap();
  await t.page.locator('#tkFormCol .tk-error', { hasText: 'could not be reached' }).waitFor();
  said = await errorWords(t.page, '#tkFormCol');
  ok(/tap the button again/i.test(said) && !/submit|n8n/i.test(said), `TikTok, the last answer lost: it names the button that is there (${said})`);
  ok(await t.page.locator('#tkTitle').inputValue() === WORDS, 'TikTok, the last answer lost: the words are still there');
  ok(!t.errors.length, `Publish a post, TikTok: no page errors (${t.errors})`);
  await t.ctx.close();
}

// Today, an editor's "Skip": the row left the top of the list without a word, as if it were gone.
async function todaySkip(browser, origin) {
  const t = await open(browser, origin, '/today');
  await t.page.waitForFunction(() => typeof _svpTdyRow === 'function' && !!document.querySelector('#svp .svp-scroll')); await sleep(800);
  await t.page.evaluate(() => {
    const x = { k: 'made-up', sync: 'made-up-id', slug: '', id: '', client: 'Made-up client', name: 'Made-up post', when: 'Tomorrow', tags: [['Changes asked', 'Tweaks Needed']], act: 'skip' };
    _svpTdy.rows.set(x.k, x);
    const box = document.createElement('div'); box.innerHTML = _svpTdyRow(x); document.querySelector('#svp .svp-scroll').prepend(box.firstChild);
  });
  await t.page.locator('#svp .svp-tr[data-k="made-up"] [data-act="skip"]').tap(); await sleep(500);
  const words = () => t.page.evaluate(() => [...document.querySelectorAll('.sv-toast, #svp [role=status]')].map(n => n.textContent.trim()).filter(Boolean).join(' | '));
  const said = await words();
  ok(/Moved to the end of your list/.test(said) && (await t.page.evaluate(() => tdyState.skipped.join())) === 'made-up-id', `Today, Skip says where the post went (${said})`);
  await t.page.locator('button:has-text("Undo")').first().tap({ timeout: 4000 }).catch(() => {}); await sleep(500);
  ok((await t.page.evaluate(() => tdyState.skipped.join())) === '', 'Today, Skip can be undone');
  ok(!t.errors.length, `Today, Skip: no page errors (${t.errors})`);
  await t.ctx.close();
}

// Today, "Skip" of a missed network and "Cancel the post": nothing at all showed until the server answered, so on a slow
// line it was tapped again.
async function todayAnswers(browser, origin) {
  const due = new Date(Date.now() + 864e5).toISOString(), was = new Date(Date.now() - 36e5).toISOString(), zone = 'America/Guatemala';
  const post = { client: 'maplelanecoffee', at: was };
  const missed = Object.assign({ card: 'made-up-1', name: 'Made-up clip', key: { side: 'instagram', id: 'm1' }, missing: ['linkedin'], nets: [{ name: 'instagram', side: 'instagram', status: 'posted', due: was, posted: was, tz: zone }] }, post);
  const still = Object.assign({ id: 'made-up-2', name: 'Made-up reel', still: true, by: 'client', text: 'Made-up change', nets: [{ id: 's1', name: 'instagram', side: 'instagram', status: 'scheduled', due, tz: zone }] }, post);
  const sent = [];
  const t = await open(browser, origin, '/today', { first: page => page.route('**/functions/v1/instagram-upload', async route => {
    const r = route.request(); if (r.method() === 'OPTIONS') return route.fallback();
    const b = JSON.parse(r.postData() || '{}');
    if (b.action === 'skip_networks' || b.action === 'cancel') { sent.push(b.action); await sleep(5000); }
    return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ ok: true, cards: [still], missed: [missed], loose: [] }) }).catch(() => {});
  }) });
  const said = () => t.page.evaluate(() => [...document.querySelectorAll('.sv-toast, #svp [role=status]')].map(n => n.textContent.trim()).filter(Boolean).join(' | '));
  await t.page.locator('#svp [data-act="missskip"]').tap(); await sleep(700);
  const skip = await said();
  ok(sent[0] === 'skip_networks' && /Saving your answer/.test(skip), `Today, Skip of a missed platform answers the tap (${skip})`);
  await sleep(5200);
  await t.page.locator('#svp [data-act="stop"]').tap();
  await sleep(900);   // the question ignores a press that comes with the tap that opened it
  await t.page.locator('.confirm-overlay.active button', { hasText: 'Cancel the post' }).tap(); await sleep(700);
  const stop = await said();
  ok(sent[1] === 'cancel' && /Cancelling the post/.test(stop), `Today, Cancel the post says it is on its way (${stop})`);
  ok(!t.errors.length, `Today, answers: no page errors (${t.errors})`);
  await t.ctx.close();
}

// Publish a post: nothing is dragged on a phone, so a copy from Frame that fails does not say "drop it here".
async function frameWords(browser, origin) {
  const t = await publish(browser, origin);
  const said = await t.page.evaluate(() => {
    const cards = state => { _igCardSource('Made-up client'); Object.assign(_igCardSource('Made-up client').read, { state, tries: 9, at: Date.now() }); return svPostSourceCardHtml('tk', { mode: 'card' }, 'Made-up client', false, ''); };
    return [_svPostSourceFail({ status: 500, json: null }), _svPostSourceFail({ status: 0, aborted: true, json: null }), cards('failed'), cards('done')].join(' | ').replace(/<[^>]+>/g, ' ');
  });
  ok(!/\bdrop/i.test(said) && /choose it here/.test(said) && (said.match(/pick the file/g) || []).length === 2, `Publish a post: nothing says to drop a file (${said})`);
  ok(!t.errors.length, `Publish a post: no page errors (${t.errors})`);
  await t.ctx.close();
}

// Workload: when a new due date was refused, the phone spoke of a "native" date and an "authority".
async function workloadDateWords() {
  const F = require('../docs/syncview-design/tests/workload-calm-fixture.js');
  const engine = { launch: async o => {
    const b = await playwright[process.env.PHONE_NEW_ENGINE || 'chromium'].launch(o), nc = b.newContext.bind(b);
    b.newContext = async () => { const c = await nc({ viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true }); await c.addInitScript(() => { try { localStorage.setItem('sv-phone-ui', 'new'); } catch (e) {} }); return c; };
    return b;
  } };
  for (const [what, answer] of [
    ['someone else changed it', id => ({ ok: false, error: 'write_conflict', row: { id, client_slug: '', team: 'video', due_date: '2026-09-19', updated_at: '2026-09-14T16:00:00.000Z' } })],
    ['the server could not tell who saves it', () => ({ ok: false, error: 'authority_unavailable' })],
  ]) {
    const h = await F.launchCalmBoard({ calm: true, engine }), p = h.page;
    await h.context.route('**/functions/v1/production-write*', route => route.fulfill({ status: 409, headers: CORS, contentType: 'application/json', body: JSON.stringify(answer(JSON.parse(route.request().postData() || '{}').id)) }));
    await p.locator('[data-thumb-wl-person]').first().tap(); await sleep(600);
    await p.locator('.thumb-wl-item').first().tap(); await sleep(800);
    await p.locator('#wlPopover [data-wl-due-issue] button').first().tap(); await sleep(800);
    await p.locator('.dp-popup').getByText('23', { exact: true }).first().tap(); await sleep(1500);
    const said = await p.evaluate(() => [...document.querySelectorAll('.confirm-overlay.active, dialog[open], [role=alertdialog]')].map(e => e.innerText.replace(/\s+/g, ' ')).join(' '));
    ok(/date/i.test(said) && !/native|authority|reload/i.test(said), `Workload, ${what}: it is said in plain words (${said.slice(0, 140)})`);
    ok(!h.state.pageErrors.length, `Workload, ${what}: no page errors (${h.state.pageErrors})`);
    await h.close();
  }
}

(async () => {
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await playwright[process.env.PHONE_NEW_ENGINE || 'chromium'].launch();
  try { for (const part of (process.env.ONLY ? [{ leadBoxes, submitHalfName, postTabs, postLostNet, todayLargeText, frameWords, todaySkip, todayAnswers, workloadDateWords }[process.env.ONLY]] : [leadBoxes, submitHalfName, postTabs, postLostNet, todayLargeText, frameWords, todaySkip, todayAnswers, workloadDateWords])) await part(browser, origin); } finally { await browser.close(); server.close(); }
  console.log(failures.length ? `\n${failures.length} of ${checks} failed` : `\nall ${checks} checks passed`);
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
