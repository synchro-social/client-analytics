'use strict';
/*
 * What the next person sees when the last one is done (24 Dec 2026, posts walked through every role), in a real browser
 * with every backend call answered here. Fixture names only.
 *
 *   H1  Calendar: a cursor left in a card's box, nothing typed, does not hold back the editor's new file and status; the
 *       cursor stays where it was. While somebody types, the card waits as before. A colleague's new title is never
 *       overwritten by the old one still standing in the box.
 *   H2  Samples: the same.
 *   H3  Samples: the account manager's approve goes to Kasper, whose list has the sample. Alfred's board shows no samples,
 *       so nothing sends one there. On the Calendar Alfred still comes first.
 *   H4  A change the account manager asks carries who asked, on the Calendar and in Samples, and the letters on the card
 *       are that person's.
 *   H5  Client link: a new cut arrives while the empty change box stands under the old one: the page moves on to the part
 *       that is left. A box with words in it stays.
 *   H6  Kasper approves his part of a card whose other part somebody else sent back: the line does not say that he sent
 *       it to the editors.
 *   H7  "Tweaks Needed" asks what to change, on a calendar card and on a sample: by name, in the menu's place. Escape
 *       changes nothing and keeps the words; "Ask for the change" sends words and status together, once; "Set without a
 *       note" is the old pick; a refused one says so and has the words again. Not for Set all.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const F = require('./fixtures/review-stage-fixture.js');
const { seedStaffIdentity, markProductionWriteMocked } = require('../qa/staff-gate-seed.js');

const SMM = { id: 'qa_smm', name: 'Quill Manager', role: 'smm', team: null };
const NAME = 'Fixture client', SLUG = 'fixtureclient', CLOCK = '2026-12-02T15:00:00.000Z';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(check, ms = 12000) { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await check()) return true; return false; }
const VIDEO = 'https://f.io/fixture-cut', COVER = 'https://drive.google.com/file/d/fixture-cover-000000000000/view';

const card = more => Object.assign({ id: 'c1', client: SLUG, name: 'Video 1', status: 'In Progress', video_status: 'In Progress', graphic_status: 'In Progress',
  caption_status: 'In Progress', asset_url: '', thumbnail_url: '', video_deliverable_id: 'v-1', graphic_deliverable_id: 'g-1', order_index: 1, updated_at: CLOCK }, more);

const MAKER = { id: 'qa_editor', name: 'Rowan Cutter', role: 'creative', team: 'video' };
async function start(browser, origin, where, first, opts = {}) {
  const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1500, height: 900 }, serviceWorkers: 'block', colorScheme: opts.dark ? 'dark' : 'light' });
  const rows = [card(first)], sent = [], pageErrors = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const r = route.request(), p = new URL(r.url()).pathname;
    const json = body => route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) }).catch(() => {});
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (/key-verify/.test(p)) return json({ ok: true, role: 'smm', member: SMM });
    if (p === '/rest/v1/team_members') return json([{ ...SMM, active: true }, { ...MAKER, active: true }]);
    if (p === '/rest/v1/production_deliverables_browser_v1') return json([{ id: 'v-1', assignee_id: MAKER.id, status: 'smm_approval' }]);
    if (p === '/rest/v1/clients') return json([{ slug: SLUG, display_name: NAME, active: true, kind: 'video' }]);
    if (p === (where === 'samples' ? '/rest/v1/sample_reviews' : '/rest/v1/calendar_posts')) return json(rows);
    if (p === '/rest/v1/syncview_runtime_flags') {
      const asked = decodeURIComponent(new URL(r.url()).searchParams.get('key') || '').replace(/^eq\.|^in\.\(|\)$/g, '').split(',');
      return json([{ key: 'alfred_review_staff', value: { all: true } }, { key: 'sample_review_ef_clients', value: { clients: [SLUG] } },
        { key: 'calendar_upsert_ef_clients', value: { clients: [SLUG] } },
        ...(opts.work ? [{ key: 'write_ui_reroute_clients', value: { clients: [SLUG] } }, { key: 'prod_authority', value: { video: 'syncview', graphics: 'syncview' } }] : [])].filter(row => !asked[0] || asked.includes(row.key)));
    }
    if (r.method() === 'POST') sent.push(r.postData() || '');
    if (opts.work && p === '/functions/v1/production-write') {
      const b = JSON.parse(r.postData() || '{}'), row = opts.work;
      if (opts.refuse) return route.fulfill({ status: 400, headers: CORS, contentType: 'application/json', body: '{"ok":false,"error":"fixture_refused"}' });
      if (b.reconcile_only) return json({ ok: true, outcome: 'absent', row });
      row.updated_at = new Date().toISOString();
      if (b.operation === 'status') row.status = b.status;
      if (b.operation === 'comment') opts.asked = (opts.asked || []).concat(b.comment);
      return json({ ok: true, native_committed: true, complete: true, row, ...(b.operation === 'comment' ? { comment: { ...b.comment, id: b.comment.native_comment_id, deliverable_id: row.id, created_at: b.source_edited_at, updated_at: b.source_edited_at, source_comment_id: b.comment.id } } : {}) });
    }
    if (/-upsert$|\/calendar-card-write$/.test(p)) { const body = JSON.parse(r.postData() || '{}'), saved = Object.assign(rows[0], body.post || body.sample, { updated_at: new Date().toISOString() }); return json({ ok: true, post: saved }); }
    return json(/\/rest\/v1\//.test(p) ? [] : {});
  });
  if (opts.work) markProductionWriteMocked(ctx);
  await seedStaffIdentity(ctx, SMM);
  const page = await ctx.newPage();
  page.on('pageerror', e => pageErrors.push(String(e.message || e).slice(0, 200)));
  await page.goto(`${origin}/index.html?v=calendar`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
  await page.evaluate(([name, where]) => {
    _syncviewStaffIdentityVerified = true; _calSavePins([name]);
    if (where === 'samples') { _sxrSavePins([name]); sxrState.client = name; navTo('samples'); } else { calState.client = name; navTo('calendar'); }
  }, [NAME, where]);
  const body = where === 'samples' ? '#sxrBody' : '#calBody';
  await page.waitForSelector(body + ' [data-fld="name"]', { timeout: 20000 });
  await page.waitForFunction(() => svRsFlagsLoaded(), null, { timeout: 20000 });
  return { ctx, page, rows, sent, body, opts,
    // Another person's save arrives.
    async arrive(change) {
      Object.assign(rows[0], change, { updated_at: new Date().toISOString() });
      await page.evaluate(where => { if (where === 'samples') loadSxrCards({ background: true }); else loadCalendarPosts({ background: true, forceMeta: true, quiet: true }); }, where);
    },
    see: () => page.evaluate(body => {
      const a = document.activeElement, link = [...document.querySelectorAll(body + ' input')].find(i => /Video URL/.test(i.placeholder));
      return { file: link ? link.value : '', at: a.dataset.fld || '', from: a.selectionStart, value: a.value };
    }, body),
    async done(name) { expect(!pageErrors.length, name + ': no page errors (' + pageErrors.join(' | ') + ')'); await ctx.close(); } };
}

async function cursor(browser, origin, where, name) {
  const t = await start(browser, origin, where);
  const box = t.page.locator(t.body + ' [data-fld="name"]').first();
  await box.click();
  await box.evaluate(b => b.setSelectionRange(3, 3));
  await t.arrive({ video_status: 'For SMM Approval', asset_url: VIDEO });
  expect(await until(async () => (await t.see()).file === VIDEO), name + ': the editor\'s file shows while the cursor rests in the title');
  const seen = await t.see();
  expect(seen.at === 'name' && seen.from === 3, name + ': the cursor stands where it stood (' + JSON.stringify(seen) + ')');
  // Somebody at work in the box: a key every second, and nothing is redrawn under them.
  await box.press('End');
  await t.arrive({ asset_url: VIDEO + '-2', name: 'Named by a colleague' });
  for (let i = 0; i < 7; i++) { await sleep(1000); await box.press(i % 2 ? 'ArrowLeft' : 'ArrowRight'); }
  expect((await t.see()).file === VIDEO, name + ': a card somebody is working in waits');
  expect(await until(async () => (await t.see()).file === VIDEO + '-2'), name + ': and is brought up to date once they rest');
  const last = await t.see();
  expect(last.value === 'Named by a colleague' && !t.sent.some(b => /"name":"Video 1"/.test(b)), name + ': a colleague\'s new title is shown, and the old one is not saved over it (' + JSON.stringify([last.value, t.sent.length]) + ')');
  // A title typed here and saved, the cursor still in it: what Create Post leaves behind. The next file shows as well.
  await box.click(); await box.press('End'); await t.page.keyboard.type(' again');
  await sleep(2500);
  await t.arrive({ asset_url: VIDEO + '-3', name: 'Named by a colleague again' });
  const typed = await until(async () => (await t.see()).file === VIDEO + '-3') && await t.see();
  expect(!!typed && typed.at === 'name' && typed.value === 'Named by a colleague again', name + ': after typing a title and leaving the cursor in it, the next file shows too (' + JSON.stringify(typed) + ')');
  await t.done(name);
}

async function samplesApprove(browser, origin) {
  const t = await start(browser, origin, 'samples', { video_status: 'For SMM Approval', graphic_status: 'For SMM Approval', asset_url: VIDEO, thumbnail_url: COVER });
  const r = await t.page.evaluate(() => {
    document.querySelector('#sxrBody .cal-fld-substatus-trigger').click();
    const menu = [...document.querySelectorAll('.cal-fld-status-menu button')].map(b => b.textContent);
    return { on: svAlfredReviewOn(), sample: _sxrSmmApproveTo('kasper', 'For SMM Approval'), post: _calSmmApproveTo('kasper', 'For SMM Approval', null), menu };
  });
  expect(r.on && r.sample === 'Kasper Approval', 'H3: an approved sample goes to Kasper (' + r.sample + ')');
  expect(r.menu.some(x => /kasper/i.test(x)) && !r.menu.some(x => /alfred/i.test(x)), 'H3: the sample\'s status menu does not offer Alfred (' + r.menu.join(', ') + ')');
  expect(r.post === 'Alfred Review', 'H3: a calendar post still goes to Alfred first');
  await t.page.keyboard.press('Escape');
  await t.page.locator('button', { hasText: /^\s*Review/ }).first().click();
  await t.page.locator('.cal-review-card').first().click();
  expect(await until(async () => (await t.page.locator('.cal-ap-route').allTextContents()).join() === 'Kasper,Kasper'), 'H3: the green button names Kasper');
  await t.done('H3');
}

async function whoAsked(browser, origin, where) {
  // The save is answered as the live server does. Unanswered, the page takes the note back, and this passed only when it looked in time.
  const t = await start(browser, origin, where, { video_status: 'For SMM Approval', graphic_status: 'For SMM Approval', asset_url: VIDEO, thumbnail_url: COVER },
    { work: { id: 'v-1', card_id: 'c1', client_slug: SLUG, team: 'video', status: 'smm_approval', updated_at: CLOCK } });
  await t.page.evaluate(where => {
    if (where === 'samples') { _sxrReviewState.drafts['c1|video'] = 'Shorter intro'; sxrState.view = 'smmreview'; _sxrReviewRequestTweak('c1', 'video'); }
    else { _calReviewState.drafts['c1|video'] = 'Shorter intro'; calState.view = 'smmreview'; _calReviewRequestTweak('c1', 'video'); }
  }, where);
  const note = () => t.page.evaluate(where => {
    const p = (where === 'samples' ? sxrState : calState).posts[0];
    const c = (where === 'samples' ? _sxrCommentsFor : _calCommentsFor)(p, 'video').find(x => x.body === 'Shorter intro');
    return c ? { id: c.author_member_id, tweak: c.is_tweak, name: _calNoteAuthorName(c, 'Team') } : null;
  }, where);
  await until(async () => !!(await note()));
  await sleep(1500);   // and it stays
  const n = await note();
  expect(!!n && n.tweak && n.id === SMM.id && n.name === SMM.name, 'H4 ' + where + ': the change says who asked for it (' + JSON.stringify(n) + ')');
  await t.done('H4 ' + where);
}

async function askWhat(browser, origin, where) {
  const name = 'H7 ' + where, shots = process.env.HANDOFFS_SHOT_DIR;
  const t = await start(browser, origin, where, { video_status: 'For SMM Approval', graphic_status: 'For SMM Approval', asset_url: VIDEO, thumbnail_url: COVER, video_deliverable_id: 'v-1', graphic_deliverable_id: '' },
    { work: { id: 'v-1', card_id: 'c1', client_slug: SLUG, team: 'video', status: 'smm_approval', updated_at: CLOCK } });
  const p = t.page, comp = where === 'samples' ? 'sxr' : 'cal';
  const open = async () => {
    await p.evaluate(sel => document.querySelector(sel + ' .cal-fld-substatus-trigger').click(), t.body);
    await p.locator('.cal-fld-status-menu .cal-fld-status-item', { hasText: /tweak/i }).click();
    await p.waitForSelector('.tw-ask');
  };
  const card = () => p.evaluate(k => { const post = (k === 'sxr' ? sxrState : calState).posts[0], list = (k === 'sxr' ? _sxrCommentsFor : _calCommentsFor)(post, 'video');
    return { status: post.video_status, notes: list.map(c => [c.body, !!c.is_tweak]), bar: document.querySelector((k === 'sxr' ? '#sxrBody' : '#calBody') + ' .cal-fld-substatus-wrap').innerText }; }, comp);
  const saves = () => t.sent.filter(b => /"post"/.test(b) && /video_status|video_tweaks/.test(b)).length;
  await open();
  expect(await until(() => p.locator('.tw-q', { hasText: 'What should Rowan change?' }).count()), name + ': the question names who has the video (' + await p.locator('.tw-q').textContent() + ')');
  expect(await p.evaluate(() => document.activeElement.className) === 'tw-text' && await p.locator('.tw-send').isDisabled(), name + ': the cursor is in the box, and an empty change can\'t be sent');
  await p.keyboard.type('Start on the hook');
  if (shots) await p.screenshot({ path: shots + '/ask-' + where + '.png' });
  await p.keyboard.press('Escape');
  await sleep(300);
  expect(!await p.locator('.cal-fld-status-menu').count() && (await card()).status === 'For SMM Approval' && !saves(), name + ': Escape changes nothing');
  await open();
  expect(await p.locator('.tw-text').inputValue() === 'Start on the hook', name + ': and the words are there again');
  t.opts.refuse = true;
  await p.locator('.tw-send').click();
  expect(await until(async () => /not sent/i.test(await p.evaluate(() => document.body.innerText)), 20000), name + ': a refused change says so');
  t.opts.refuse = false;
  expect(await until(async () => (await card()).status === 'For SMM Approval'), name + ': and the part keeps its status');
  if (shots) { await sleep(1500); await p.screenshot({ path: shots + '/refused-' + where + '.png' }); }
  await p.keyboard.press('Escape');
  await p.evaluate(() => [...document.querySelectorAll('button')].filter(b => /^(ok|got it|close)$/i.test(b.textContent.trim()) && b.offsetParent).forEach(b => b.click()));
  await open();
  expect(await p.locator('.tw-text').inputValue() === 'Start on the hook', name + ': a refused change is in the box again');
  const half = value => p.evaluate(([k, value]) => { const s = k === 'sxr' ? _sxrReviewState : _calReviewState, was = s.drafts['c1|video']; if (value) s.drafts['c1|video'] = value; return was; }, [comp, value]);
  await half('Half a thought');
  await p.keyboard.press('Control+Enter');
  expect(await until(async () => (await card()).status === 'Tweaks Needed'), name + ': sent, the part is at Tweaks Needed');
  expect(await until(() => t.rows[0].video_status === 'Tweaks Needed' && JSON.parse(t.rows[0].video_tweaks || '[]').map(c => c.body).join() === 'Start on the hook'), name + ': words and status are saved, the words once (' + JSON.stringify([await p.evaluate(k => (k === 'sxr' ? _sxrReviewState : _calReviewState).errors, comp), t.sent.slice(-4).map(b => b.slice(0, 300))]) + ')');
  expect((t.opts.asked || []).length === 1 && t.opts.asked[0].is_tweak !== false && t.opts.work.status === 'tweak', name + ': the editor\'s task has them, once (' + JSON.stringify([t.opts.asked, t.opts.work.status]) + ')');
  expect(await until(async () => await half() === 'Half a thought'), name + ': words half written on the review page are still there (' + await half() + ')');
  await sleep(600);
  const c = await card();
  expect(JSON.stringify(c.notes) === '[["Start on the hook",true]]' && /tweak/i.test(c.bar), name + ': the card shows both, once (' + JSON.stringify(c) + ')');
  await t.done(name);
}
async function askNothing(browser, origin, where) {
  const name = 'H7 ' + where + ', no note', shots = process.env.HANDOFFS_SHOT_DIR, dark = where === 'samples';
  const t = await start(browser, origin, where, { video_status: 'For SMM Approval', asset_url: VIDEO, video_deliverable_id: 'v-1', graphic_deliverable_id: '' },
    { work: { id: 'v-1', card_id: 'c1', client_slug: SLUG, team: 'video', status: 'smm_approval', updated_at: CLOCK }, dark });
  const p = t.page;
  const row = await p.evaluate(sel => { const b = document.querySelector(sel + ' .cal-fld-substatus-trigger'); b.click(); return document.querySelectorAll('.cal-fld-status-menu .cal-fld-status-item').length; }, t.body);
  expect(row > 4, name + ': the menu is as it was (' + row + ' choices)');
  await p.locator('.cal-fld-status-menu .cal-fld-status-item', { hasText: /tweak/i }).click();
  await p.waitForSelector('.tw-ask');
  await sleep(300);
  const fits = await p.evaluate(() => { const r = document.querySelector('.cal-fld-status-menu').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && document.activeElement.className === 'tw-text'; });
  expect(fits, name + ': the box is on the screen, with the cursor in it');
  if (shots) await p.screenshot({ path: shots + '/plain-' + where + '.png' });
  await p.locator('.tw-plain').click();
  expect(await until(() => t.opts.work.status === 'tweak' || t.rows[0].video_status === 'Tweaks Needed'), name + ': the status is set (' + JSON.stringify([t.opts.work, t.rows[0].video_status, t.sent.slice(-3).map(b => b.slice(0, 260)), await p.evaluate(sel => document.querySelector(sel).innerText.slice(0, 300), t.body)]) + ')');
  await sleep(800);
  expect(!t.opts.asked && !await p.locator('.cal-fld-status-menu').count(), name + ': and nothing is written');
  await t.done(name);
}

async function changeBox(browser, origin, words) {
  const cards = F.cards('client'), name = 'H5 ' + (words ? 'words written' : 'empty box');
  cards[0].graphic_status = 'Client Approval';
  const t = await F.openClient(browser, origin, { flags: 'on', polish: true, width: 1440, height: 900, tab: 'review',
    state: { cards, upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 } });
  await F.waitNew(t); await sleep(800);
  await F.inS(t.page, '[data-chg="video"]').first().click();
  const see = () => t.page.evaluate(() => { const r = document.getElementById('svReviewStage').shadowRoot, on = r.querySelector('.compose.chg'), ta = on && on.querySelector('#ta');
    return { box: !!on, words: ta ? ta.value : '', focus: (r.activeElement || {}).id || '', video: !!r.querySelector('[data-chg="video"]') }; });
  expect(await until(async () => { const s = await see(); return s.box && s.focus === 'ta'; }), name + ': the change box is open under the video, with the cursor in it');
  if (words) await t.page.keyboard.type(words);
  t.state.cards[0].video_status = 'For SMM Approval'; t.state.cards[0].updated_at = new Date().toISOString();
  await F.readAgain(t.page, 'client');
  await sleep(1500);
  const s = await see();
  if (words) expect(s.box && s.words === words, name + ': the words stay where they are (' + JSON.stringify(s) + ')');
  else expect(!s.box && !s.video, name + ': the box closes with the part it stood under (' + JSON.stringify(s) + ')');
  expect(!t.errors.length, name + ': no page errors (' + t.errors.join(' | ') + ')');
  await t.ctx.close();
}

async function kasperLine(browser, origin) {
  const cards = F.cards('kasper').slice(0, 1);
  Object.assign(cards[0], { graphic_status: 'Tweaks Needed', caption_status: 'Approved' });
  const t = await F.open(browser, origin, { stage: 'kasper', flags: 'on', staff: F.STAFF, expectNew: true, linkedParts: true, layout2: true,
    state: { cards, upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 } });
  await t.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
  await t.page.evaluate(name => { _syncviewStaffIdentityVerified = true; wlMergeClientsFromSheet([name]); navTo('kasper'); }, F.CLIENT);
  await F.waitNew(t); await sleep(1000);
  const words = () => t.page.evaluate(() => document.getElementById('svReviewStage').shadowRoot.querySelector('.app, main, div').parentNode.textContent.replace(/\s+/g, ' '));
  await F.inS(t.page, '[data-ok="video"]').first().click();
  const line = async () => (/[^.]*so it has left your list[^.]*\./.exec(await words()) || [''])[0].trim();
  await until(async () => !!(await line()));
  expect(/Approved, sent to/.test(await line()) && !/Sent to the editors/.test(await line()), 'H6: he approved, and that is what it says (' + (await line()).slice(-120) + ')');
  expect(!t.errors.length, 'H6: no page errors (' + t.errors.join(' | ') + ')');
  await t.ctx.close();
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  try {
    const jobs = { H1: () => cursor(browser, origin, 'calendar', 'H1'), H2: () => cursor(browser, origin, 'samples', 'H2'), H3: () => samplesApprove(browser, origin),
      H4: async () => { await whoAsked(browser, origin, 'calendar'); await whoAsked(browser, origin, 'samples'); },
      H7: () => askWhat(browser, origin, 'calendar'), H7s: () => askWhat(browser, origin, 'samples'),
      H7p: () => askNothing(browser, origin, 'calendar'), H7q: () => askNothing(browser, origin, 'samples'),
      H5: async () => { await changeBox(browser, origin, ''); await changeBox(browser, origin, 'Shorter end'); }, H6: () => kasperLine(browser, origin) };
    const only = (process.argv.find(a => a.startsWith('--only=')) || '').slice(7);
    await Promise.all(Object.keys(jobs).filter(k => !only || only.split(',').includes(k)).map(k => jobs[k]().catch(e => { failures.push(k); console.error('FAIL  ' + k + ': ' + String(e.message).split('\n')[0]); })));
  } finally { await browser.close(); server.close(); }
  console.log(failures.length ? '\n' + failures.length + ' failed' : '\nall passed');
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
