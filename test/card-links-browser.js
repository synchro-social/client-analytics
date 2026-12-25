'use strict';
/*
 * LINKS THAT OPEN ONE CARD (Sidney, 23 Dec 2026: "the highlight disappears, I don't know which card it was").
 *
 * On a computer a card link opens the card in the big window over Month, the card stays marked behind it, and a refresh
 * brings the same picture back. The mark survives a redraw of the card, a change to another card and a click anywhere
 * else; it ends on Escape, with a filter, with another client. "Open in Sheet" puts the card in the middle of the Sheet,
 * marked, and one press goes back to the window. Every link button (Sheet, window, Samples) offers the team's link and
 * the client's; the client's opens on that post: their Review page when it waits for them, the post's window otherwise.
 * A phone keeps its full-screen card. Kasper's ping opens the Review Session on that card. An archived card says so.
 *
 * Real browser, fully offline, the shared mocked backend (fictional cards; the public test client for staff).
 * Run: node test/card-links-browser.js
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium, devices } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const F = require('./fixtures/review-stage-fixture.js');
const { CLIENT, SLUG, TOKEN, STAFF, FRAME, open, sleep } = F;
const TEAM_SLUG = 'sidneylaruel';

const failures = [];
let checks = 0;
function expect(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const card = (slug, i, status, extra) => Object.assign({
  id: 'k' + i, client: slug, name: 'Post number ' + i, status, order_index: i, updated_at: '2026-10-10T12:00:00.000Z', scheduled_date: day(i - 12),
  video_status: status, graphic_status: status, caption_status: status, asset_url: FRAME, thumbnail_url: 'https://media.fixture.test/poster-p.png',
  caption: 'A caption.', cta: 'Save this.', video_deliverable_id: 'del_k' + i, graphic_deliverable_id: 'gra_k' + i, linear_issue_id: '',
  video_tweaks: '[]', graphic_tweaks: '[]', caption_tweaks: '[]', comments: [], graphic_comments: [], caption_comments: [],
}, extra);
const board = slug => Array.from({ length: 24 }, (_, n) => card(slug, n + 1, n === 13 || n === 14 ? 'Client Approval' : n < 6 ? 'Posted' : 'In Progress'))
  .concat(card(slug, 40, 'In Progress', { scheduled_date: day(62), name: 'Two months away' }), card(slug, 41, 'In Progress', { scheduled_date: '', name: 'No date yet' }),
    card(slug, 42, 'Archived', { name: 'Put away' }),
    card(slug, 43, 'N/A', { name: 'Only the title waits', platforms: 'youtube', title: 'A title', title_status: 'Client Approval' }), card(slug, 44, 'N/A', { name: 'Scrapped' }));
const sample = (slug, i, status) => ({ id: 'sr_' + i, client: slug, name: 'Sample ' + i, status, order_index: i, updated_at: '2026-10-20T12:00:00.000Z', asset_url: FRAME,
  thumbnail_url: 'https://media.fixture.test/poster-p.png', video_status: status, graphic_status: status, caption_status: status, caption: 'A caption.', comments: [], graphic_comments: [], caption_comments: [] });
const state = cards => ({ cards, upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 });

async function page(browser, origin, address, opt) {
  const client = opt && opt.client, slug = client ? SLUG : TEAM_SLUG;
  const t = await open(browser, origin, Object.assign({ stage: 'smm', flags: 'on', polish: true, nativeReceipts: true, project: true, samples: true, state: state(board(slug)) },
    client ? { stage: 'client', collab: true } : { staff: STAFF }, opt));
  t.page.setDefaultTimeout(15000);
  await t.ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin }).catch(() => {});
  const samples = Array.from({ length: 12 }, (_, i) => sample(slug, i + 1, i === 9 ? 'Client Approval' : 'In Progress'));
  t.asked = [];
  await t.ctx.route('**/rest/v1/sample_reviews*', r => r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(samples) }));
  await t.ctx.route('**/functions/v1/client-review-link*', r => { if (r.request().method() === 'OPTIONS') return r.fallback(); t.asked.push(r.request().postData()); return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify({ ok: true, token: 'fixture-one-post-token' }) }); });
  // The host serves the app page itself at these addresses (_redirects), so a refresh keeps the history entry.
  const app = fs.readFileSync(path.join(__dirname, '..', 'index.html'));
  await t.ctx.route(u => u.origin === origin && /^\/(calendar|sample-reviews|kasper)\//.test(u.pathname), r => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: app }));
  await t.page.goto(origin + address, { waitUntil: 'domcontentloaded' });
  return t;
}
// What a person sees: which card carries the ring, where it is, what is open.
const look = t => t.page.evaluate(() => {
  const ringed = [...document.querySelectorAll('#calBody .cal-card, #calBody .cal-tile, #sxrBody .cal-card, #sxrBody .cal-review-card')].filter(el => /0px 0px 0px 3px/.test(getComputedStyle(el).boxShadow));
  const el = ringed[0], b = el && el.getBoundingClientRect(), phone = document.querySelector('.sv-phone-card-open, .pocket-staff-card-open');
  return { ring: ringed.map(x => x.dataset.pid || x.dataset.previewPost || x.dataset.calReviewPid), mid: b ? Math.round(b.left + b.width / 2) : 0, inView: !!b && b.top < innerHeight && b.bottom > 0 && b.left < innerWidth && b.right > 0, wide: innerWidth,
    view: calState.view, open: calState.previewId || '', path: location.pathname + location.hash, saved: (JSON.parse(localStorage.getItem(CAL_PREFS_KEY) || '{}')).view,
    toast: [...document.querySelectorAll('.toast, .sv-toast, [class*="toast"]')].map(x => x.textContent.trim()).join('|'), notice: document.querySelector('#confirmOverlay.active') ? document.getElementById('confirmTitle').textContent : '', phone: !!phone };
});
async function until(t, wanted) { let s = null; for (let i = 0; i < 120; i++) { s = await look(t).catch(() => null); if (s && wanted(s)) return s; await sleep(100); } return Object.assign({ late: true }, s); }
const LINK = '/calendar/' + TEAM_SLUG + '/';

async function staffLink(browser, origin) {
  const t = await page(browser, origin, LINK + 'k15');
  let s = await until(t, x => x.open === 'k15' && x.ring.length);
  expect(s.open === 'k15' && s.view === 'month', 'a card link opens the card in the big window over Month: ' + JSON.stringify(s));
  s = await until(t, x => x.ring.length && x.inView);   // the page is brought to the card in the frame after the window opens
  expect(s.ring.join() === 'k15' && s.inView, 'and the same card is ringed behind it, on screen');
  expect(s.path === LINK + 'k15', 'the address keeps the card: ' + s.path);
  await t.page.keyboard.press('Escape');
  s = await until(t, x => !x.open);
  expect(s.ring.join() === 'k15', 'closing the window leaves the card marked');
  await t.page.evaluate(() => { calState.posts.find(p => p.id === 'k15').name = 'Renamed meanwhile'; _calRenderBody({ preserveScroll: true }); calState.posts.find(p => p.id === 'k3').name = 'Another'; _calRenderBody({ preserveScroll: true }); });
  await t.page.mouse.click(4, 400);
  await sleep(400);
  s = await look(t);
  expect(s.ring.join() === 'k15', 'a redraw of that card, of another one, and a click elsewhere do not take the mark away');
  await t.page.reload({ waitUntil: 'domcontentloaded' });
  s = await until(t, x => x.ring.length);
  await sleep(500); s = await look(t);
  expect(s.ring.join() === 'k15' && !s.open && s.view === 'month', 'a refresh shows the same picture: marked, window still closed: ' + JSON.stringify(s));
  await t.page.keyboard.press('Escape');
  s = await until(t, x => !x.ring.length);
  expect(!s.ring.length && s.path === '/calendar/' + TEAM_SLUG, 'Escape ends the mark and the address drops the card: ' + s.path);
  expect(s.saved !== 'month', 'the visit did not change the view this person works in (' + s.saved + ')');
  await t.page.goto(origin + '/calendar/' + TEAM_SLUG, { waitUntil: 'domcontentloaded' });
  s = await until(t, () => true); await t.page.waitForFunction(() => calState.posts.length > 0); s = await look(t);
  expect(s.view === 'organizer', 'opening the Calendar later is their own view again: ' + s.view);
  expect(!t.errors.length, 'no page errors: ' + t.errors.join(' | '));
  await t.ctx.close();
}
async function staffPlaces(browser, origin) {
  let t = await page(browser, origin, LINK + 'k40');
  let s = await until(t, x => x.open === 'k40' && x.ring.length);
  expect(s.ring.join() === 'k40' && s.inView, 'a card two months away: Month is on its month and the card is marked');
  await t.ctx.close();
  t = await page(browser, origin, LINK + 'k41');
  s = await until(t, x => x.open === 'k41' && x.ring.length);
  expect(s.open === 'k41' && s.ring.join() === 'k41', 'a card with no date: the unscheduled row is open and the card is marked: ' + JSON.stringify(s));
  await t.page.evaluate(() => closeCalPreview());
  const before = (await look(t)).saved;
  await t.page.locator('.cal-view-btn.active[data-cal-view="month"]').click();
  const after = (await look(t)).saved;
  expect(before !== 'month' && after === 'month', 'pressing Month during a visit makes it their view: ' + before + ' to ' + after);
  await t.ctx.close();
  t = await page(browser, origin, LINK + 'k42');
  s = await until(t, x => x.notice);
  expect(s.notice === 'This card was archived', 'an archived card says so: ' + s.notice);
  s = await until(t, x => x.path === '/calendar/' + TEAM_SLUG);
  expect(s.path === '/calendar/' + TEAM_SLUG, 'and the address lets go of it, so a refresh does not say it again: ' + s.path);
  await t.ctx.close();
  t = await page(browser, origin, LINK + 'nothere');
  s = await until(t, x => x.notice);
  expect(s.notice === 'Card not found', 'a card that never existed says so: ' + s.notice);
  await t.ctx.close();
}
async function openInSheet(browser, origin) {
  const t = await page(browser, origin, LINK + 'k15');
  await until(t, x => x.open === 'k15');
  await t.page.locator('#calPreview').getByRole('button', { name: 'Open in Sheet' }).first().click();
  let s = await until(t, x => x.view === 'organizer' && x.ring.length && Math.abs(x.mid - x.wide / 2) < 40);
  expect(s.view === 'organizer' && !s.open && s.ring.join() === 'k15', 'Open in Sheet: the Sheet, with that card marked: ' + JSON.stringify(s));
  expect(Math.abs(s.mid - s.wide / 2) < 40, 'in the middle of the screen (' + s.mid + ' of ' + s.wide + ')');
  await sleep(1500); s = await look(t);
  expect(Math.abs(s.mid - s.wide / 2) < 40 && s.ring.join() === 'k15', 'and it is still there once everything has loaded');
  await t.page.getByRole('button', { name: 'Back to Month' }).click();
  s = await until(t, x => x.view === 'month' && x.open === 'k15');
  expect(s.view === 'month' && s.open === 'k15', '"Back to Month" returns to the same open post');
  // The mark follows to the next post opened.
  await t.page.evaluate(() => { closeCalPreview(); openCalPreview('k16'); });
  s = await until(t, x => x.open === 'k16');
  expect(s.ring.join() === 'k16', 'opening another post moves the mark to it');
  // A press on Back closes the window and does not write the card into the page it returns to.
  await t.ctx.close();
}
async function copyMenus(browser, origin) {
  const t = await page(browser, origin, LINK + 'k15');
  await until(t, x => x.open === 'k15');
  const clip = () => t.page.evaluate(() => navigator.clipboard.readText());
  const pick = async who => { await t.page.locator('#cardLinkMenu [data-link-for="' + who + '"]').click(); await t.page.waitForFunction(() => /copied/.test(document.body.textContent)); await sleep(200); return clip(); };
  await t.page.locator('#calPreview [data-bar="link"]').click();
  expect(await t.page.locator('#cardLinkMenu').isVisible(), 'the window: the link button offers a choice');
  let url = await pick('client');
  const q = new URL(url).searchParams;
  expect(q.get('post') === 'k15' && q.get('v') === 'calendar' && !!q.get('t'), 'the client link names the post');
  await t.page.locator('#calPreview [data-bar="link"]').click();
  url = await pick('team');
  expect(new URL(url).pathname === LINK + 'k15' && !new URL(url).search, 'the team link is the card address: ' + url);
  await t.page.locator('#calPreview').getByRole('button', { name: 'Open in Sheet' }).first().click();
  await until(t, x => x.view === 'organizer' && x.ring.length);
  await sleep(1200);
  const button = t.page.locator('#calBody .cal-card[data-pid="k15"] .cal-card-link');
  await button.click();
  expect(await t.page.locator('#cardLinkMenu [role="menuitem"]').count() === 2, 'the Sheet card: the same choice');
  await t.page.keyboard.press('Escape');
  expect(!(await t.page.locator('#cardLinkMenu').count()) && (await look(t)).ring.join() === 'k15', 'Escape closes the menu and keeps the mark');
  await t.page.evaluate(() => { const c = document.querySelector('#calBody .cal-card[data-pid="k17"]'); c.scrollIntoView({ inline: 'center' }); });
  await sleep(300);
  await t.page.locator('#calBody .cal-card[data-pid="k17"] .cal-card-link').click();
  const no = t.page.locator('#cardLinkMenu [data-link-for="client"]');
  expect(await no.getAttribute('aria-disabled') === 'true' && /see it yet/.test(await no.innerText()), 'a post the client cannot see yet offers no client link, and says why');
  const ink = await no.evaluate(el => { const s = getComputedStyle(el.querySelector('.card-link-why')); return [s.color, getComputedStyle(el).opacity].join(' '); });
  expect(ink === 'rgb(107, 107, 103) 1', 'the reason is dark enough to read: ' + ink);
  const offer = id => t.page.evaluate(pid => {
    const b = document.querySelector('#calBody .cal-card[data-pid="' + pid + '"] .cal-card-link'); b.click();
    const el = document.querySelector('#cardLinkMenu [data-link-for="client"]'), was = [el.getAttribute('aria-disabled') || '', el.textContent]; b.click(); return was.join(' ');
  }, id);
  await t.page.keyboard.press('Escape');
  const scrapped = await offer('k44'), title = await offer('k43');
  expect(/^true .*Scrapped/.test(scrapped), 'a scrapped post offers no client link: ' + scrapped);
  expect(!/true|Scrapped/.test(title), 'a post whose title alone waits for the client does offer one: ' + title);
  expect(!t.errors.length, 'no page errors: ' + t.errors.join(' | '));
  await t.ctx.close();
}
async function samples(browser, origin) {
  const t = await page(browser, origin, '/sample-reviews/' + TEAM_SLUG + '/sr_10?sxr=1');
  let s = await until(t, x => x.ring.length && Math.abs(x.mid - x.wide / 2) < 60);
  expect(s.ring.join() === 'sr_10' && s.inView, 'a sample link marks that sample: ' + JSON.stringify(s));
  await t.page.mouse.click(4, 500);
  await t.page.evaluate(() => _sxrRenderBody({ preserveScroll: true }));
  s = await look(t);
  expect(s.ring.join() === 'sr_10', 'and the mark stays after a click and a redraw');
  await t.page.locator('#sxrBody .cal-card[data-pid="sr_10"] .cal-card-link').click();
  await t.page.locator('#cardLinkMenu [data-link-for="client"]').click();
  await t.page.waitForFunction(() => /Client link copied/.test(document.body.textContent));
  const q = new URL(await t.page.evaluate(() => navigator.clipboard.readText())).searchParams;
  expect(q.get('post') === 'sr_10' && q.get('v') === 'sample-reviews', 'the client link for a sample names it');
  expect(!t.errors.length, 'no page errors: ' + t.errors.join(' | '));
  await t.ctx.close();
}
const clientAddress = (post, view) => '/?' + new URLSearchParams(Object.assign({ c: CLIENT, v: view || 'calendar' }, view ? { sxr: '1' } : {}, { t: TOKEN }, post ? { post } : {}));
async function clientLink(browser, origin) {
  let t = await page(browser, origin, clientAddress('k15'), { client: true });
  await t.page.waitForFunction(() => { const r = document.getElementById('svReviewStage')?.shadowRoot; return /Post number 15/.test(r?.querySelector('.sd-t h2')?.textContent || ''); }).catch(() => {});
  let title = await t.page.evaluate(() => document.getElementById('svReviewStage')?.shadowRoot?.querySelector('.sd-t h2')?.textContent || '');
  expect(/Post number 15/.test(title), "a client's link for a post that waits for them opens their Review page on it, not on the first one: " + title);
  expect(!/post=/.test(await t.page.evaluate(() => location.href)), 'the address does not keep the post');
  await t.ctx.close();
  t = await page(browser, origin, clientAddress('k10'), { client: true });
  let s = await until(t, x => x.open === 'k10');
  expect(s.open === 'k10' && s.view === 'month', 'a post with nothing to answer opens in their Month: ' + JSON.stringify(s));
  await t.ctx.close();
  t = await page(browser, origin, clientAddress('nothere'), { client: true });
  s = await until(t, x => x.notice);
  expect(s.notice === 'This post is not ready to look at yet', 'a post they may not see says so kindly: ' + s.notice);
  await t.ctx.close();
  t = await page(browser, origin, clientAddress('sr_10', 'sample-reviews'), { client: true });
  s = await until(t, x => x.ring.length);
  expect(s.ring.join() === 'sr_10', "a client's link for a sample marks it: " + JSON.stringify(s));
  await t.ctx.close();
  t = await page(browser, origin, clientAddress('<x>'), { client: true });
  await sleep(1500);
  expect(!(await t.page.evaluate(() => typeof calState === 'object' && calState.posts.length)), 'a post that is not an id is refused with the whole link');
  await t.ctx.close();
}
async function phone(browser, origin) {
  const context = Object.assign({}, devices['iPhone 13']); delete context.defaultBrowserType;
  const t = await page(browser, origin, LINK + 'k15', { context });
  await t.page.waitForFunction(() => calState.focusPid === 'k15' && calState.view === 'organizer');
  await sleep(1200);
  const s = await look(t);
  expect(!s.open && !s.ring.length && s.path === LINK + 'k15', 'a phone keeps its full-screen card, without a ring: ' + JSON.stringify(s));
  expect(!t.errors.length, 'no page errors: ' + t.errors.join(' | '));
  await t.ctx.close();
}
async function kasper(browser, origin) {
  const make = () => Array.from({ length: 6 }, (_, i) => card(SLUG, i + 1, 'Kasper Approval'));
  const opt = { stage: 'kasper', layout2: true, expectNew: true, linkedParts: true, mergeComments: true, width: 1440, height: 900 };
  const on = t => t.page.evaluate(() => { const r = document.getElementById('svReviewStage')?.shadowRoot; return [r?.querySelector('.sd-t h2, .ttl h2, h2')?.textContent || '', location.pathname].join(' @ '); });
  let t = await page(browser, origin, '/kasper/review/k4', Object.assign({ state: state(make()) }, opt));
  let said = ''; for (let i = 0; i < 150 && !/Post number 4/.test(said); i++) { await sleep(100); said = await on(t).catch(() => ''); }
  expect(/Post number 4/.test(said), "Kasper's ping opens the Review Session on that card: " + said);
  await t.ctx.close();
  // Far down a long list: the row is in view too, wherever the first draws left the list.
  const many = Array.from({ length: 44 }, (_, i) => card(SLUG, i + 1, 'Kasper Approval'));
  // The list fills in two steps, as it does live: the rest of the cards arrive after the first draw.
  const first = state(many.slice(-3));
  t = await page(browser, origin, '/kasper/review/k44', Object.assign({ state: first }, opt));
  await t.page.waitForFunction(() => document.getElementById('svReviewStage')?.shadowRoot?.querySelector('#qlList [aria-current="true"]'), null, { timeout: 15000 });
  await sleep(500);
  first.cards.unshift(...many.slice(0, -3));
  await F.readAgain(t.page, 'kasper'); await sleep(1500);
  const row = () => t.page.evaluate(() => {
    const l = document.getElementById('svReviewStage').shadowRoot.querySelector('#qlList'), c = l.querySelector('[aria-current="true"]');
    const a = l.getBoundingClientRect(), b = c.getBoundingClientRect();
    return { id: c.dataset.id, top: Math.round(l.scrollTop), max: l.scrollHeight - l.clientHeight, seen: b.top >= a.top - 1 && b.bottom <= a.bottom + 1 };
  });
  const r = await row();
  expect(r.id === 'k44' && r.max > 200 && r.seen, "Kasper's list shows the row of the card the ping opened: " + JSON.stringify(r));
  await t.ctx.close();
  t = await page(browser, origin, '/kasper/review/gone', Object.assign({ state: state(make()) }, opt));
  const words = await t.page.waitForFunction(() => /not waiting for you any more/.test(document.getElementById('svReviewStage')?.shadowRoot?.textContent || ''), null, { timeout: 15000 }).then(() => true, () => false);
  expect(words, 'a card answered meanwhile: the page says so');
  await t.ctx.close();
}

(async () => {
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port, browser = await chromium.launch();
  const only = process.argv[2];
  for (const f of [staffLink, staffPlaces, openInSheet, copyMenus, samples, clientLink, phone, kasper]) {
    if (only && f.name !== only) continue;
    console.log('\n' + f.name);
    try { await f(browser, origin); } catch (e) { failures.push(f.name + ': ' + e.message); console.error('FAIL  ' + f.name + ': ' + e.message.slice(0, 600)); }
  }
  await browser.close(); server.close();
  if (failures.length) { console.error('\ncard-links-browser: ' + failures.length + ' failed of ' + checks); process.exit(1); }
  console.log('\ncard-links-browser: ' + checks + ' checks passed');
})();
