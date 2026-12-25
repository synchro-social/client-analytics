'use strict';
/*
 * MONTH IS ANOTHER WAY TO SEE THE SHEET (Sidney, 21 Dec 2026).
 *
 * A post opened from Month, Week or Trials is the Sheet's own card in a window (190 openCalPreview). This test keeps it
 * that way when the Sheet changes. It opens the same posts on the Sheet and in the window and compares:
 *  1. the controls: whatever a person can use on the Sheet's card is in the window too, for staff and for the client, on a
 *     computer and on a phone, and the window adds only its own four (Previous, Next, Open in Sheet, Close);
 *  2. the saves: a part's status, Set all, the date, the title, the caption and the call to action send the same requests.
 * Then what only a window has to get right: the card's menus open above it, the calendar behind it follows, what is on top
 * closes first, play plays the video in the picture's place with nothing of the card over it and Notes carries it on,
 * words being typed outlive a refresh and are saved on the way to the next post, a long caption does not jump
 * under the person typing, and the bar stays in reach on a phone.
 * A control added to the Sheet's card that is missing or does not work in Month turns this red.
 *
 * Real browser, fully offline, the shared mocked backend (one fictional client).
 * Run: node test/month-window-same-as-sheet-browser.js
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const F = require('./fixtures/review-stage-fixture.js');
const { CLIENT, SLUG, STAFF, FRAME, open, openClient, sleep } = F;

const failures = [];
let checks = 0;
function expect(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

const iso = date => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const near = days => { const d = new Date(); d.setDate(d.getDate() + days); return iso(d); };
// The day next to today in the same week, so Month and Week both show it whatever today is.
const NEXT_DAY = near(new Date().getDay() === 6 ? -1 : 1);
const note = (id, body) => ({ id, parent_id: null, author: CLIENT, role: 'client', is_tweak: true, audience: 'client', body, created_at: '2026-10-12T16:12:00.000Z', updated_at: '2026-10-12T16:12:00.000Z', done: false, done_at: '', done_by: '' });
const card = (id, order, name, day, [video, graphic, caption], extra) => Object.assign({
  id, client: SLUG, name, status: video, order_index: order, updated_at: '2026-10-10T12:00:00.000Z', scheduled_date: day,
  video_status: video, graphic_status: graphic, caption_status: caption, asset_url: FRAME, thumbnail_url: 'https://media.fixture.test/poster-p.png',
  caption: 'A caption long enough to be folded, on the Sheet and in the window. '.repeat(20).trim(), cta: 'Save this for later.',
  video_deliverable_id: 'del_' + id, graphic_deliverable_id: 'gra_' + id, linear_issue_id: '',
  video_tweaks: '[]', graphic_tweaks: '[]', caption_tweaks: '[]', comments: [], graphic_comments: [], caption_comments: [],
}, extra);
const cards = () => [
  card('w_full', 1, 'Everything filled', near(0), ['Client Approval', 'Approved', 'Client Approval'], { video_tweaks: JSON.stringify([note('n1', 'Could the first line come sooner?')]) }),
  card('w_empty', 2, 'Nothing in it yet', NEXT_DAY, ['In Progress', 'In Progress', 'In Progress'], { asset_url: '', thumbnail_url: '', caption: '', cta: '', video_deliverable_id: '', graphic_deliverable_id: '' }),
  card('w_done', 3, 'Scheduled already', near(0), ['Scheduled', 'Scheduled', 'Scheduled']),
  card('w_undated', 4, 'No day yet', '', ['Approved', 'Approved', 'Approved']),
  card('w_trial', 5, 'A trial, never on the feed', near(0), ['Approved', 'Approved', 'Approved']),
];
const version = letter => ({ letter, status: 'approved', frame_url: 'https://f.io/fixture-' + letter, revision: 0 });
const TRIALS = { w_trial: { enabled: true, rules: 'v2', winner_letter: null, trial_only: true, versions: [version('A'), version('B')] } };

// The Promo switch beside the call to action (193), on as it is on the real site.
const MARKS = { calendar_marks: { enabled: true, all: true, clients: true } };

async function visit(browser, origin, opt, view) {
  const t = await (opt.stage === 'client' ? openClient : open)(browser, origin, Object.assign({ flags: 'on', nativeReceipts: true, project: true,
    state: { cards: cards(), upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 } }, opt, { flagValues: { ...MARKS, ...opt.flagValues } }));
  t.page.on('request', sent => { if (sent.method() === 'POST' && sent.url().endsWith('/calendar-placeholder-write')) t.state.upserts.push(JSON.parse(sent.postData())); });
  // The cards' own work items exist. Otherwise a pointer that comes to rest on Notes or play (it reads the notes early)
  // takes the card's SyncLinear buttons away, on the Sheet or in the window, whichever it was.
  await t.ctx.route('**/rest/v1/deliverables?*', route => {
    const asked = new URL(route.request().url()).searchParams.get('id') || '';
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(Object.values(t.state.nativeRows).filter(row => asked.includes(row.id)).map(row => ({ ...row, origin: 'calendar' }))) });
  });
  // Marks, trials and the player's switch are asked for once a card is drawn. quiet() waits until every answer is in.
  const asking = new Set();
  t.page.on('request', sent => asking.add(sent));
  for (const end of ['requestfinished', 'requestfailed']) t.page.on(end, sent => asking.delete(sent));
  t.quiet = async () => { for (let still = 0; still < 4; still++) { await sleep(120); if (asking.size) still = -1; } };
  if (opt.trials) await t.ctx.route('**/functions/v1/trial-reels', route => {
    const b = JSON.parse(route.request().postData() || '{}');
    const body = b.action === 'list_many' ? { clients: Object.fromEntries((b.clients || []).map(c => [c, { cards: TRIALS }])) } : b.action === 'list' ? { cards: TRIALS } : TRIALS[b.post_id] || { enabled: false, versions: [] };
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(Object.assign({ ok: true }, body)) });
  });
  if (opt.stage !== 'client') {
    await t.page.goto(origin + '/index.html?v=calendar', { waitUntil: 'domcontentloaded' });
    await t.page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
    await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} _calSavePins([name]); calState.client = name; navTo('calendar'); }, CLIENT);
  }
  await t.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && (calState.posts || []).length > 0, null, { timeout: 30000 });
  t.page.setDefaultTimeout(8000);
  // A client gets this window only on a post they are writing themselves; any other opens in their Review page
  // (month-client-review-browser).
  if (opt.stage === 'client' && !opt.review) await t.page.evaluate(() => calState.posts.forEach(p => _calClientOwnNew.add(p.id)));
  await go(t, view);
  return t;
}
async function go(t, view) {
  await t.page.evaluate(v => onCalViewChange(v), view);
  await t.page.waitForFunction(v => calState.view === v && !!document.querySelector(v === 'organizer' ? '#calStrip .cal-card' : '#calBody [data-preview-post]'), view);
  await sleep(700);
}
const WINDOW = '#calPreviewOverlay.open #calPreview';
const onSheet = id => `#calStrip .cal-card[data-pid="${id}"]`;
const inWindow = id => `${WINDOW} .cal-card[data-pid="${id}"]`;

/* ---- 1. the controls ---- */
// What a person can press or type in, on screen or shown on hover: what it is, what it says, what it does, and if it is off.
const controls = (t, sel) => t.quiet().then(() => t.page.evaluate(q => [...document.querySelectorAll(q + ' :is(button, a[href], input, textarea, select, summary, [role="button"], [tabindex="0"], [onclick])')]
  .filter(n => n.checkVisibility({ visibilityProperty: true }) && n.getBoundingClientRect().width > 0)
  .map(n => [n.tagName.toLowerCase(), n.getAttribute('aria-label') || n.dataset.tip || n.placeholder || n.textContent.replace(/\s+/g, ' ').trim(), n.getAttribute('onclick') || n.dataset.fld || '', n.disabled || n.readOnly ? 'off' : ''].join(' | ')), sel));
const OWN = /^button \| (Previous post|Next post|Open in Sheet|Close) \| (_calPreviewStep|editInOrganizerFromPreview|closeCalPreview)\(/;

// The card's menus stand on the page, not inside the card, so each one has to rise above the window.
const MENU_BUTTONS = ':is([aria-haspopup], .cal-card-color-tag, .cal-fld-substatus-trigger, .cal-fld-setall, .cal-altcap-add)';
const MENUS = '.cal-fld-status-menu, .cal-files-menu.open, .cal-card-color-picker, .dp-popup, .sv-phone-card-menu[open]';
async function menusOnTop(t, id, label) {
  await t.page.evaluate(pid => openCalPreview(pid), id);
  const buttons = t.page.locator(`${inWindow(id)} ${MENU_BUTTONS}`), hidden = [];
  let opened = 0;
  for (let i = 0; i < await buttons.count(); i++) {
    if (!await buttons.nth(i).isVisible()) continue;
    await buttons.nth(i).click();
    const menu = t.page.locator(MENUS).filter({ visible: true });
    await menu.first().waitFor();
    await sleep(350);   // a menu slides into place on a phone
    const onTop = await menu.first().evaluate(n => { const r = n.getBoundingClientRect(); return [[r.left + 12, r.top + 12], [r.right - 12, r.top + 12], [r.left + 12, r.bottom - 12], [r.right - 12, r.bottom - 12]].every(at => n.contains(document.elementFromPoint(...at))); });
    opened++;
    if (!onTop) hidden.push(await buttons.nth(i).evaluate(n => n.getAttribute('aria-label') || n.className));
    await t.page.keyboard.press('Escape');
    await menu.first().waitFor({ state: 'hidden' });
  }
  expect(opened > 6 && !hidden.length && await t.page.locator(inWindow(id)).count() === 1, `${label}: the card's ${opened} menus open above the window, and Escape closes only the menu` + (hidden.length ? '\n        behind it: ' + hidden.join(', ') : ''));
  await t.page.evaluate(() => closeCalPreview());
}

/* Play stays in the window (Sidney, 22 Dec 2026): the video where the picture was, nothing of the card over it, still
   playing when the card is drawn again, carried on by Notes, and gone with the post. */
const video = page => page.evaluate(() => { const v = document.querySelector('#calPreview video'); return v ? { t: v.currentTime, on: !v.paused } : null; });
const playing = page => page.waitForFunction(() => { const v = document.querySelector('#calPreview video'); return v && !v.paused && v.currentTime > 0.2; });
async function playsHere(t, id, label) {
  const { page } = t, play = page.locator(inWindow(id) + ' .cal-thumb-play'), notes = page.locator('#calCommentsOverlay.open');
  await page.evaluate(pid => openCalPreview(pid), id);
  await play.click();
  await playing(page);
  const covered = await page.evaluate(() => {
    const on = document.querySelector('#calPreview .fv-player'), r = on.getBoundingClientRect(), over = [];
    for (let x = r.left + 10; x < r.right - 8; x += 12) for (let y = r.top + 10; y < r.bottom - 8; y += 12) { const n = document.elementFromPoint(x, y); if (!on.contains(n) && y < innerHeight) over.push(n && (n.getAttribute('aria-label') || n.className)); }
    return { over: [...new Set(over)], files: [...document.querySelectorAll('#calPreview .cal-linear-btn')].filter(n => n.checkVisibility({ visibilityProperty: true })).length, full: !!on.querySelector('.fv-full').getClientRects().length };
  });
  expect(!await notes.count() && !covered.over.length && covered.files === 3 && covered.full, `${label}: play plays in the window, with nothing over the player, its full screen button and the three file buttons in sight (${JSON.stringify(covered)})`);
  await page.evaluate(pid => { document.querySelector('#calPreview video').mark = true; calState.posts.find(p => p.id === pid).graphic_status = 'Tweaks Needed'; _calRenderBody({ preserveScroll: true }); }, id);
  expect(await page.evaluate(() => { const v = document.querySelector('#calPreview video'); return !!v.mark && !v.paused; }) && /Tweaks/.test(await page.locator(inWindow(id) + ' .cal-comp-graphic').textContent()), `${label}: it keeps playing when a status on the card changes`);
  await page.locator('#calPreview .fv-mute').click();
  const left = (await video(page)).t;
  await page.locator(inWindow(id) + ' .cal-comments-btn').click();
  await notes.waitFor();
  await page.waitForFunction(at => { const v = document.querySelector('#calNotesStage video'); return v && !v.paused && v.currentTime >= at; }, left);
  const there = await page.evaluate(() => { const v = document.querySelector('#calNotesStage video'); return { t: v.currentTime, muted: v.muted }; });
  expect(there.muted && !await video(page), `${label}: Notes plays on from the same second, with the sound still off (${left.toFixed(2)}, ${JSON.stringify(there)})`);
  await page.keyboard.press('Escape');
  await page.waitForFunction(at => { const v = document.querySelector('#calPreview video'); return v && !v.paused && v.muted && v.currentTime >= at; }, there.t);
  expect(!await notes.count() && await page.locator(inWindow(id)).count() === 1, `${label}: Escape closes Notes, and the video plays on in the window from there`);
  await page.locator('#calPreview .fv-play').click();
  await page.locator(inWindow(id) + ' .cal-comments-btn').click();
  await page.waitForFunction(() => document.querySelector('#calNotesStage video')?.readyState >= 2);
  expect(await page.evaluate(() => document.querySelector('#calNotesStage video').paused), `${label}: a paused video stays paused in Notes`);
  await page.keyboard.press('Escape');
  await notes.waitFor({ state: 'hidden' });
  await page.locator('#calPreview [data-step]:enabled').first().click();
  expect(!await video(page) && !await page.locator('#calPreview .cal-preview-stage').isVisible(), `${label}: another post stops it`);
  await page.evaluate(pid => { closeCalPreview(); openCalPreview(pid); }, id);
  await play.click();
  await playing(page);
  await page.evaluate(() => { window.played = document.querySelector('#calPreview video'); closeCalPreview(); });
  expect(await page.evaluate(() => window.played.paused && !document.querySelector('#calPreview video')), `${label}: closing the window stops it`);
}

async function sameControls(browser, origin, label, opt, views, ids) {
  const t = await visit(browser, origin, opt, 'organizer');
  const sheet = {};
  for (const id of ids) {
    if (opt.trials) await t.page.evaluate(pid => { calState.focusPid = pid; _calRenderBody(); }, id);   // a trial only card is on the Sheet when asked for
    const rowOnPhone = opt.staff && opt.width < 768 && t.page.locator(onSheet(id)).getByRole('button', { name: /^Open / });
    if (rowOnPhone) await rowOnPhone.click();
    sheet[id] = await controls(t, onSheet(id));
    if (rowOnPhone) { await t.page.goBack(); await rowOnPhone.waitFor(); }
  }
  for (const view of views) {
    await go(t, view);
    for (const id of ids) {
      await t.page.evaluate(pid => openCalPreview(pid), id);
      await t.page.locator(inWindow(id)).waitFor();
      const found = await controls(t, WINDOW);
      const missing = sheet[id].filter(c => !found.includes(c)), extra = found.filter(c => !sheet[id].includes(c) && !OWN.test(c));
      expect(sheet[id].length > 3 && !missing.length && !extra.length && found.filter(c => OWN.test(c)).length === 4,
        `${label}, ${view}, ${id}: the window has the ${sheet[id].length} controls of the Sheet's card and its own four`
        + (missing.length ? '\n        missing: ' + missing.join('\n                 ') : '') + (extra.length ? '\n        extra: ' + extra.join('\n               ') : ''));
      await t.page.evaluate(() => closeCalPreview());
    }
  }
  if (opt.staff && !opt.trials) { await menusOnTop(t, ids[0], label); await playsHere(t, ids[0], label); }
  if (opt.trials) {
    // Another version's own call to action and the Promo switch are added after the card is drawn, in either order.
    await t.page.evaluate(id => openCalPreview(id), ids[0]);
    const asked = [];
    t.page.on('request', sent => { if (sent.method() === 'POST' && /fixture-[AB]/.test(sent.postData() || '')) asked.push(sent.postData().match(/fixture-([AB])/)[1]); });
    await t.page.locator(inWindow(ids[0]) + ' .cal-thumb-play').click();
    await playing(t.page);
    await t.page.locator(inWindow(ids[0])).getByRole('button', { name: /^Version B/ }).first().click();
    expect(!await video(t.page) && !asked.includes('B'), `${label}: play plays the version picked on the card, and picking another stops it (${asked})`);
    await t.page.locator(inWindow(ids[0]) + ' .cal-thumb-play').click();
    await playing(t.page);
    expect(asked.includes('B'), `${label}: then play plays that one (${asked})`);
    const apart = [];
    for (const status of ['In Progress', 'Approved', 'In Progress']) {
      await t.page.evaluate(([id, word]) => { calState.posts.find(p => p.id === id).caption_status = word; _calRenderBody({ preserveScroll: true }); }, [ids[0], status]);
      await sleep(300);
      apart.push(await t.page.locator(inWindow(ids[0])).evaluate(card => { const [a, b] = ['.trl-cta-in', '.sv-pm-sw'].map(q => card.querySelector(q).getBoundingClientRect()); return Math.round(Math.abs(a.top - b.top)); }));
    }
    expect(Math.max(...apart) < 4, `${label}: the Promo switch stays beside the call to action of the version on show (${apart.join(', ')} px apart)`);
  }
  if (opt.width) {
    const bar = await t.page.evaluate(id => {
      openCalPreview(id);
      const inner = document.querySelector('#calPreview .cal-preview-card'), close = document.querySelector('#calPreview .cal-preview-close');
      const before = close.getBoundingClientRect().top;
      inner.scrollTop = 1e6;
      const now = close.getBoundingClientRect();
      return { scrolled: inner.scrollTop, moved: now.top - before, onScreen: now.top >= 0 && now.right <= innerWidth, size: Math.min(now.width, now.height), wide: document.documentElement.scrollWidth - innerWidth };
    }, ids[0]);
    expect(bar.scrolled > 100 && !bar.moved && bar.onScreen && bar.size >= 44 && bar.wide <= 1, `${label}: the card scrolls under its bar, Close stays in reach (${JSON.stringify(bar)})`);
  }
  expect(!t.state.upserts.length && !t.state.gateway.length && !t.errors.length, `${label}: looking changes nothing (${t.errors.slice(0, 2).join(' | ')})`);
  await t.ctx.close();
}

/* ---- 2. the saves ---- */
const pick = async (page, trigger, word) => { await page.locator(trigger).click(); await page.locator('.cal-fld-status-menu .cal-fld-status-item', { hasText: new RegExp('^' + word + '$') }).click(); if (word === 'Tweaks Needed') await page.locator('.tw-plain').click(); };
const EDITS = {
  'the video status': (page, box) => pick(page, box + ' .cal-comp-video .cal-fld-substatus-trigger', 'Tweaks Needed'),
  'the caption status': (page, box) => pick(page, box + ' .cal-comp-caption .cal-fld-substatus-trigger', 'Approved'),
  'the caption': async (page, box) => { await page.locator(box + ' .cal-fld-cap').click(); await page.keyboard.press('Control+End'); await page.keyboard.type(' One more line.'); await page.locator(box + ' .cal-fld-cta').click(); },
  'the call to action': async (page, box) => { await page.locator(box + ' .cal-fld-cta').fill('Comment START'); await page.locator(box + ' .cal-fld-name').click(); },
  'the Promo switch': (page, box) => page.locator(box + ' .sv-pm-sw').click(),
  'the title': async (page, box) => { await page.locator(box + ' .cal-fld-name').fill('A better title'); await page.locator(box + ' .cal-fld-cta').click(); },
  'the video link': async (page, box) => {
    await page.locator(box + ' .cal-link-post .cal-link-edit').click();
    const link = page.locator(box + ' .cal-link-post .cal-link-input');
    // Off to another window to copy the link: the browser says the box was left while it is still the focused one.
    await link.evaluate(input => input.dispatchEvent(new FocusEvent('blur')));
    expect(await link.isVisible(), 'a link box stays open while another window is in front');
    await page.waitForFunction(() => !svCalSaveBusy());   // Enter while that save still runs sends the new link twice, on the Sheet too
    await link.fill('https://f.io/new-cut');
    await page.keyboard.press('Enter');
  },
  'Set all': (page, box) => pick(page, box + ' .cal-fld-setall', 'Approved'),
  'the date': (page, box) => page.locator(box + ' .cal-fld-date-input').evaluate((input, day) => { input.value = day; input.dispatchEvent(new Event('change', { bubbles: true })); }, NEXT_DAY),
};
// The moment and the made-up id of a request differ from one run to the next; everything else must not.
const plain = sent => JSON.stringify(sent).replace(/\d{4}-\d\d-\d\dT[\d:._]+Z/g, 'time').replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{22}/g, 'id').replace(/"thumb_rev":"\w+"/g, '"thumb_rev":"time"');
async function edit(t, box) {
  const sent = {};
  for (const [name, act] of Object.entries(EDITS)) {
    const from = [t.state.gateway.length, t.state.upserts.length];
    await act(t.page, box);
    await sleep(900);
    if (await F.confirmText(t.page)) { await t.page.locator('#confirmYes').click(); await sleep(700); }
    await t.quiet();
    sent[name] = plain([t.state.gateway.slice(from[0]).map(body => JSON.parse(body)), t.state.upserts.slice(from[1])]);
  }
  return sent;
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  const staff = { stage: 'smm', staff: STAFF }, client = { stage: 'client', collab: true };
  const phone = { width: 390, height: 844, context: { isMobile: true, hasTouch: true } };
  const all = ['w_full', 'w_empty', 'w_done', 'w_undated'];
  try {
    console.log('--- the same controls ---');
    await Promise.all([
      sameControls(browser, origin, 'staff', staff, ['month', 'week'], all),
      sameControls(browser, origin, 'client', client, ['month', 'week'], all),
    ]);
    await Promise.all([
      sameControls(browser, origin, 'staff on a phone', { ...staff, ...phone }, ['month'], all),
      sameControls(browser, origin, 'client on a phone', { ...client, ...phone }, ['month'], all),
      sameControls(browser, origin, 'staff', { ...staff, trials: true, flagValues: { trial_reels_pages: { all: true }, trial_versions_v2: { all: true } } }, ['trials'], ['w_trial']),
    ]);

    console.log('--- the same saves ---');
    const [a, b] = await Promise.all([visit(browser, origin, staff, 'organizer'), visit(browser, origin, staff, 'month')]);
    await b.page.locator('#calBody [data-preview-post="w_full"] .cal-tile-name').click();
    const [fromSheet, fromWindow] = await Promise.all([edit(a, onSheet('w_full')), edit(b, inWindow('w_full'))]);
    for (const name of Object.keys(EDITS)) expect(fromSheet[name].length > 40 && fromWindow[name] === fromSheet[name],
      `${name} sends the same save` + (fromWindow[name] === fromSheet[name] ? '' : '\n        Sheet:  ' + fromSheet[name].slice(0, 900) + '\n        window: ' + fromWindow[name].slice(0, 900)));

    console.log('--- what only a window has to get right ---');
    const page = b.page, post = inWindow('w_full'), up = sel => page.locator(sel).count();
    expect(await page.locator('#calBody [data-preview-post="w_full"]').evaluate(n => n.closest('[data-iso]').dataset.iso) === NEXT_DAY, 'a new date moves the post to its day, behind the open window');
    await page.locator(post + ' .cal-comp-video .cal-fld-substatus-trigger').click();
    await page.locator('.cal-fld-status-menu').waitFor();
    await page.keyboard.press('Escape');
    expect(!await up('.cal-fld-status-menu') && await up(post) === 1, 'Escape closes an open status menu and leaves the window');
    await page.locator(post + ' .cal-comments-btn').click();
    await page.locator('#calCommentsOverlay.open').waitFor();
    await page.keyboard.press('Escape');
    expect(!await up('#calCommentsOverlay.open') && await up(post) === 1, 'Notes opens above the window, and Escape closes Notes first');

    const caption = page.locator(post + ' .cal-fld-cap'), scrolled = () => page.locator(WINDOW + ' .cal-card-body').evaluate(n => Math.round(n.scrollTop));
    await caption.click();
    await caption.fill(Array(60).fill('One of the many lines of a long caption').join('\n'));
    const place = await scrolled();
    await caption.evaluate(n => n.setSelectionRange(1600, 1600));   // a line further up that is still on screen
    await page.keyboard.type('abc');
    expect(place > 200 && await scrolled() === place, `the card stays in place while someone types in the middle of a long caption (${place}, then ${await scrolled()})`);
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' Half a sent');
    // Somebody else changes the post meanwhile: the light refresh that waits for a card in use, then a full repaint.
    await page.evaluate(() => { calState.posts.find(p => p.id === 'w_full').graphic_status = 'Tweaks Needed'; _calRenderBody({ preserveScroll: true, patchOnly: true }); _calRenderBody({ preserveScroll: true }); });
    await page.keyboard.type('ence.');
    expect((await caption.inputValue()).endsWith(' Half a sentence.') && /Tweaks/.test(await page.locator(post + ' .cal-comp-graphic').textContent()), 'a refresh shows what changed and keeps the words being typed');
    await page.locator(WINDOW).getByRole('button', { name: 'Next post' }).click();
    await sleep(900);
    expect(b.state.upserts.some(sent => String(sent.caption || '').endsWith(' Half a sentence.')), 'going to the next post saves them');
    const next = await page.evaluate(() => calState.previewId);
    expect(next !== 'w_full' && await up(inWindow(next)) === 1 && !await up(post), 'and opens the next post');
    await page.keyboard.press('Escape');
    expect(!await up(WINDOW) && await page.evaluate(id => document.activeElement.closest('[data-preview-post]')?.dataset.previewPost === id, next), 'Escape closes the window and goes back to that post on the calendar');

    await page.evaluate(() => openCalPreview('w_full'));
    await page.locator(WINDOW).getByRole('button', { name: 'Archive' }).click();
    await page.locator('#confirmYes').click();
    await page.waitForFunction(() => !document.querySelector('#calPreviewOverlay.open') && !document.querySelector('[data-preview-post="w_full"]')).catch(() => {});
    expect(!await up(WINDOW) && !await up('[data-preview-post="w_full"]'), 'an archived post leaves the calendar and its window closes');
    const note = page.locator('.sv-toast.show');
    await note.waitFor().catch(() => {});
    expect(await note.count() === 1 && /is archived/.test(await note.textContent()) && await note.getByRole('button', { name: 'Undo' }).count() === 1, 'and one small note says so, with Undo');

    // The same post changed by somebody else while it is open here, found by the quiet refresh of the calendar.
    const elsewhere = (t, id, change) => { Object.assign(t.state.cards.find(c => c.id === id), change, { updated_at: new Date().toISOString() }); return t.page.evaluate(() => loadCalendarPosts({ background: true })); };
    await page.evaluate(() => openCalPreview('w_done'));
    await page.locator(inWindow('w_done') + ' .cal-fld-cap').click();
    const saved = b.state.upserts.length;
    await elsewhere(b, 'w_done', { status: 'Archived' });
    expect(!await up(WINDOW) && /no longer on the calendar/.test(await note.textContent()) && b.state.upserts.length === saved, 'archived by a teammate: the window closes, says why and saves nothing');
    // The Sheet leaves a card in use on screen. What is typed in it then must not be saved as a brand-new card over the archived one.
    const row = id => JSON.stringify(a.state.cards.find(p => p.id === id)), left = id => a.page.locator(onSheet(id)).count(), caret = id => a.page.locator(onSheet(id) + ' .cal-fld-cap').click();
    await caret('w_done');
    await elsewhere(a, 'w_done', { status: 'Archived' });
    const kept = row('w_done'), stays = await left('w_done');
    await a.page.keyboard.type('x');
    await sleep(1200);
    expect(stays === 1 && row('w_done') === kept && !await left('w_done') && /no longer on the calendar/.test(await a.page.locator('.sv-toast').textContent()), 'archived by a teammate with its caption open on the Sheet: typing in it says so and leaves the archived post as it was');
    await caret('w_undated');
    await a.ctx.route('**/rest/v1/calendar_posts?*id=eq.w_undated*', async route => { await sleep(1500); await route.fallback(); });   // a slow line: the save is still reading when the person archives
    await a.page.keyboard.type('x');
    await a.page.locator(onSheet('w_undated')).getByRole('button', { name: 'Archive' }).click();
    await a.page.locator('#confirmYes').click();
    await a.page.waitForFunction(() => !svCalSaveBusy());
    await sleep(300);
    const archived = a.state.cards.find(p => p.id === 'w_undated');
    expect(archived.status === 'Archived' && archived.name && archived.asset_url && !await left('w_undated'), 'archived here while its words are still being saved: the archived post keeps its name and video');
    // The calendar left and opened again while words are being saved: until its list is read the post is missing, not gone.
    await a.page.locator('.sv-toast').waitFor({ state: 'detached', timeout: 15000 });   // the note with Undo stays for 8 s
    const THE_POST = '**/rest/v1/calendar_posts?*id=eq.w_full*', THE_LIST = /calendar_posts\?select=\*&or=/;
    for (const copy of ['no saved copy', 'a saved copy without the post']) {
      let opened, answered;
      const reopened = new Promise(done => { opened = done; }), checked = new Promise(done => { answered = done; });
      await a.ctx.route(THE_POST, async route => { await reopened; await route.fallback(); setTimeout(answered, 300); });   // the save reads the post first
      await a.ctx.route(THE_LIST, async route => { await checked; await route.fallback(); });
      const length = a.state.cards.find(p => p.id === 'w_full').caption.length;
      await caret('w_full');
      await a.page.keyboard.type('x');
      await a.page.evaluate(none => {
        document.activeElement.blur();
        const key = Object.keys(localStorage).find(k => k.startsWith('syncview_calCache_v2:')), saved = JSON.parse(localStorage.getItem(key));
        if (none) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify({ ...saved, posts: saved.posts.filter(p => p.id !== 'w_full') }));
        navTo('home'); navTo('calendar');
      }, copy === 'no saved copy');
      const missing = await a.page.evaluate(() => !calState.posts.some(p => p.id === 'w_full'));
      opened();
      await a.page.waitForFunction(() => !calState.loading && !calState.fromCache && !svCalSaveBusy());
      const now = a.state.cards.find(p => p.id === 'w_full');
      expect(missing && now.caption.length === length + 1 && now.name && now.asset_url && !await a.page.locator('.sv-toast').count(), 'the calendar left and opened again during a save, ' + copy + ': the words are saved once the list is read, and nothing says the post is gone');
      await a.ctx.unroute(THE_POST); await a.ctx.unroute(THE_LIST);
    }
    const c = await visit(browser, origin, { stage: 'client', collab: false, review: true }, 'month');
    await c.page.locator('#calBody [data-preview-post="w_done"] .cal-month-pill-name').click();
    const shown = c.page.locator('#svReviewStage #oneBar .cal-preview-day'), day = await shown.textContent();
    // A newer read of the calendar can take over from the one asked for here, so what it brings can be a moment later.
    const settles = check => c.page.waitForFunction(check).catch(() => {});
    await elsewhere(c, 'w_done', { scheduled_date: near(60) });
    await settles(`!!document.querySelector('#svReviewStage #oneBar .cal-preview-day') && calState.posts.find(p => p.id === 'w_done')?.scheduled_date === '${near(60)}'`);
    expect(await c.page.evaluate(() => calState.previewId) === 'w_done' && await shown.textContent() !== day, 'moved to another month by the team: the client still has it open, with its new day');
    await elsewhere(c, 'w_done', { video_status: 'Tweaks Needed' });
    await settles('!calState.previewId');
    await shown.waitFor({ state: 'hidden' }).catch(() => {});   // the review page redraws a frame after the calendar lets go of the post
    expect(!await c.page.evaluate(() => calState.previewId) && !await shown.isVisible(), 'taken back by the team: it leaves the client\'s calendar and the window closes');
    expect(!a.errors.length && !b.errors.length && !c.errors.length, 'no page errors (' + a.errors.concat(b.errors, c.errors).slice(0, 2).join(' | ') + ')');
  } finally {
    await browser.close();
    server.close();
  }
  if (failures.length) { console.error('\n' + failures.length + ' of ' + checks + ' failed'); process.exit(1); }
  console.log('\nmonth-window-same-as-sheet-browser: ' + checks + ' checks passed');
})().catch(error => { console.error(error); process.exit(1); });
