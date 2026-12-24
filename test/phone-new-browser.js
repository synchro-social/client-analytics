'use strict';
/*
 * The new phone interface (src/index 002, 02x-phone, 400 to 480; session Phone Redesign), IN A REAL BROWSER, fully offline
 * (docs/syncview-design/tests/lost-work-lib.js; fictional data). What must hold whatever it looks like:
 *   - it is OFF by itself: on a phone and on a computer nobody gets it, its layer is not there, none of its files is
 *     asked for, and an opened card has its row of tools;
 *   - with ?phone=new a phone gets it, the key leaves the address, and a computer still does not;
 *   - a status and a caption changed in it go through the app's own saves; Back closes one layer at a time and keeps the
 *     words; a save that is refused says so, also after a refresh, and Try again sends it;
 *   - a post opened from a message closes to Messages in one Back; the home screen icon keeps the choice;
 *   - ?phone=old goes back to the page as it was, with its cards drawn; no page errors.
 */
const fs = require('fs'), path = require('path');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');

const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }

(async () => {
  const S = await createEnv(process.env.PHONE_NEW_ENGINE ? { engine: process.env.PHONE_NEW_ENGINE } : {});
  const errs = [];
  const at = async (w, h, choice) => {
    const page = await S.newPage();
    page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    await page.addInitScript((c) => { try { if (c) localStorage.setItem('sv-phone-ui', c); else localStorage.removeItem('sv-phone-ui'); } catch (e) {} }, choice || '');
    await page.setViewportSize({ width: w, height: h });
    await S.openCalendar(page);
    await sleep(1200);
    return page;
  };
  const look = (page) => page.evaluate(() => ({ on: document.documentElement.classList.contains('sv-phone-new'), layer: getComputedStyle(document.getElementById('svp')).display !== 'none', cards: document.querySelectorAll('#svp .svp-card').length, old: [...document.querySelectorAll('#content .cal-card')].filter((c) => c.getClientRects().length).length }));

  for (const [w, h, name] of [[390, 844, 'a phone'], [1280, 800, 'a computer']]) {
    const page = await at(w, h), s = await look(page);
    const files = await page.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name).filter((n) => /sv-[^/]*phone/.test(n)));
    ok(!files.length, `${name} without the choice asks for none of its files (${files})`);
    if (w === 390) {
      await page.evaluate((pid) => openCalPreview(pid), await page.evaluate(() => calState.posts[0].id)); await sleep(900);
      ok(await page.evaluate(() => !!document.querySelector('#calPreview .sv-phone-card-tools .sv-phone-card-more')), 'a card opened later has its row of tools, with the "..." button');
      await page.evaluate(() => closeCalPreview()); await sleep(300);
    }
    ok(!s.on && !s.layer && !s.cards && s.old > 0, `${name} without the choice keeps the page as it is (${JSON.stringify(s)})`);
    await page.close();
  }
  {
    const page = await at(1280, 800, 'new'), s = await look(page);
    ok(!s.on && !s.layer && s.old > 0, `a computer never gets it, chosen or not (${JSON.stringify(s)})`);
    await page.close();
  }

  const page = await at(390, 844, 'new');
  await page.waitForFunction(() => document.querySelector('#svp .svp-card .svp-name'), null, { timeout: 15000 }).catch(() => {});
  const s = await look(page);
  ok(s.on && s.layer && s.cards > 0, `a phone that chose it gets the cards (${JSON.stringify(s)})`);
  ok(await page.evaluate(() => getComputedStyle(document.getElementById('mainWrap')).visibility === 'hidden'), 'the page under it stays in place, not on show');
  const pid = 'p_t1', post = (k) => page.evaluate(([p, f]) => calState.posts.find((x) => x.id === p)[f], [pid, k]);
  const layers = () => page.evaluate(() => document.querySelectorAll('#svp .svp-open, #svp .svp-sheet, #svp .svp-page').length);
  await page.evaluate((p) => svpCalShow(p), pid); await sleep(400);

  await page.locator(`#svp .svp-card[data-id="${pid}"] [data-part=caption]`).click(); await sleep(450);
  ok(await layers() === 1, 'a status opens its sheet');
  await page.locator('#svp .svp-pick .svp-st', { hasText: 'Approved' }).last().click(); await sleep(1500);
  ok(S.card(pid).caption_status === 'Approved', `the status is saved (${S.card(pid).caption_status})`);

  await page.locator(`#svp .svp-card[data-id="${pid}"] .svp-pic`).click({ position: { x: 40, y: 60 } }); await sleep(600);
  await page.evaluate((p) => svpText(p), pid); await sleep(400);
  ok(await layers() === 2, 'an opened post, and its caption over it');
  await page.keyboard.type(' Kept.'); await page.goBack(); await sleep(1500);
  ok(await layers() === 1, 'Back closes the caption only');
  ok(/Kept\.$/.test(String(S.card(pid).caption)), 'and the words are saved');
  await page.goBack(); await sleep(700);
  ok(await layers() === 0 && await page.evaluate(() => svpHere() === 'calendar'), 'Back again closes the post, on the same page');

  // A post opened from another page is one step: Back is that page, and the post does not come again.
  await page.evaluate(() => navTo('messages')); await sleep(600);
  await page.evaluate((p) => svpPostFrom({ pid: p, name: calState.client, talk: p }), pid);
  await page.waitForFunction(() => document.querySelector('#svp .svp-open'), null, { timeout: 8000 }).catch(() => {}); await sleep(600);
  ok(await layers() === 1 && await page.evaluate(() => svpHere() === 'calendar'), 'a message opens its post');
  await page.goBack(); await sleep(1200);
  ok(await page.evaluate(() => svpHere() === 'messages' && !document.querySelector('#svp .svp-open')), 'one Back is Messages again, without the post');
  await page.evaluate(() => navTo('calendar')); await sleep(1500);

  let refuse = true;
  await S.ctx.route('**/functions/v1/calendar-card-write', (route) => refuse && route.request().method() === 'POST' ? route.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":false,"error":"refused"}' }) : route.fallback());
  await S.ctx.route('**/functions/v1/calendar-upsert', (route) => refuse && route.request().method() === 'POST' ? route.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":false,"error":"refused"}' }) : route.fallback());
  await page.locator(`#svp .svp-card[data-id="${pid}"] [data-part=caption]`).click(); await sleep(450);
  // "There is a new version" (350) sits on the page, so a sheet over the page is over that line too: a tap on Refresh must never choose a status.
  const line = await page.evaluate(() => {
    const css = document.createElement('style'), bar = document.createElement('div');
    css.textContent = '#svUpdateBar{position:fixed;left:50%;bottom:22px;z-index:2147483000}'; bar.id = 'svUpdateBar'; bar.innerHTML = '<button>Refresh</button>';
    document.head.prepend(css); svpOne(':scope > .svp-bar').before(bar);
    const r = bar.firstChild.getBoundingClientRect(), sheet = !!document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2)[0]?.closest('.svp-sheet, .svp-scrim'), z = getComputedStyle(bar).zIndex;
    bar.remove(); css.remove();
    return [sheet, z, Math.round(r.height)];
  });
  ok(line[0] && line[1] === 'auto' && line[2] > 0, `the line about a new version is behind an open sheet (${JSON.stringify(line)})`);
  await page.locator('#svp .svp-pick .svp-st', { hasText: 'Posted' }).click(); await sleep(2500);
  const day = () => page.locator(`#svp .svp-card[data-id="${pid}"] .svp-day`).textContent();
  ok(/Not saved/.test(await day()), `a refused save says so on the card (${await day()})`);
  await S.openCalendar(page); await sleep(1500);
  await page.evaluate((p) => svpCalShow(p), pid); await sleep(500);
  ok(/Not saved/.test(await day()) && S.card(pid).caption_status !== 'Posted', `also after a refresh, and nothing went out by itself (${await day()}, ${S.card(pid).caption_status})`);
  refuse = false;
  await page.locator(`#svp .svp-card[data-id="${pid}"] .svp-day`).click(); await sleep(2500);
  ok(S.card(pid).caption_status === 'Posted' && !/Not saved/.test(await day()), `Try again saves it (${S.card(pid).caption_status})`);

  await page.evaluate(() => { localStorage.setItem('sv-phone-ui', 'old'); svPhoneNewSync(); }); await sleep(1500);
  const back = await look(page);
  ok(!back.on && !back.layer && back.old > 0, `going back draws the page as it was (${JSON.stringify(back)})`);
  await page.close();
  {
    // The key in the address: kept as a choice, and gone before anything reads the address (a client link refuses a key it does not know).
    const p2 = await S.newPage(), u = 'https://phone.test/calendar?client=x&phone=new&tab=month';
    await p2.route('https://phone.test/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><meta name="viewport" content="width=device-width">' + fs.readFileSync(path.join(__dirname, '..', 'src/index/002-phone-switch.html.part'), 'utf8') + '</head><body></body></html>' }));
    await p2.setViewportSize({ width: 390, height: 844 }); await p2.goto(u);
    const r = await p2.evaluate(() => [location.pathname + location.search, svPhoneNew(), localStorage.getItem('sv-phone-ui')]);
    ok(r[0] === '/calendar?client=x&tab=month' && r[1] && r[2] === 'new', `?phone=new is kept and leaves the address (${JSON.stringify(r)})`);
    // The home screen icon starts with an empty storage: the choice goes along in the address it opens.
    const icon = () => p2.evaluate(() => document.querySelector('link[rel=manifest]')?.getAttribute('href') || '');
    const start = JSON.parse(fs.readFileSync(path.join(__dirname, '..', await icon() || 'package.json'), 'utf8')).start_url;
    ok(start === '/?phone=new', `the icon opens it too (${start})`);
    await p2.goto('https://phone.test/calendar?c=x&t=y'); await sleep(100);
    ok(await icon() === '', 'a client\'s link keeps its own address on the home screen');
    await p2.close();
  }

  {
    // Turned, or made smaller: every picture is cut anew, not only the first.
    const p3 = await at(390, 844, 'new'), cuts = () => p3.evaluate(() => [...document.querySelectorAll('#svp .svp-card .svp-pic')].map((b) => b.style.getPropertyValue('--y')).join());
    await p3.evaluate(() => document.querySelectorAll('#svp .svp-card .svp-pic').forEach((b) => { b._svpTiny ||= { ratio: .5, rows: [1] }; b.style.setProperty('--y', '-7%'); }));
    await p3.setViewportSize({ width: 390, height: 520 }); await sleep(700);
    ok(!/-7%/.test(await cuts()), `a turn of the phone cuts every picture anew (${await cuts()})`);
    // Notes half written in the app's own window go on in the new one when the window is made narrow.
    await p3.setViewportSize({ width: 1000, height: 800 }); await sleep(1500);
    await p3.evaluate((p) => openCalComments(p), pid); await sleep(900);
    await p3.locator('#calCommentComposer').click(); await p3.keyboard.type('Half a note');
    await p3.setViewportSize({ width: 390, height: 844 }); await sleep(1800);
    ok(await p3.evaluate(() => document.querySelector('#svp .svp-notes textarea')?.value === 'Half a note' && !document.body.classList.contains('cal-modal-open')), 'a note half written in the old window goes on in the new one');
    await p3.close();
  }
  {
    // Words and first impressions (the owner's points of 24 December 2026).
    const marks = (u) => /syncview_runtime_flags\?.*eq\.calendar_(marks|placeholders)/.test(decodeURIComponent(u.href));      // day labels (for clients too) and planned posts switched on
    await S.ctx.route(marks, (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '[{"value":{"enabled":true,"all":true,"clients":true}}]' }));
    const p5 = await at(390, 844, 'new'), text = (q) => p5.evaluate((s) => [...document.querySelectorAll(s)].map((n) => n.innerText.replace(/\s*\n\s*/g, ' / ').trim()), q);
    await p5.waitForFunction(() => document.querySelector('#svp .svp-card .svp-name'), null, { timeout: 15000 }).catch(() => {});
    await p5.locator('#svp .svp-top button').first().click(); await sleep(600);
    const menu = (await text('#svp .svp-mplaces button')).join(' | ');
    ok(/Kasper's review/.test(menu) && /Publish a post/.test(menu) && !/(^|\| )(Post|Review)( \||$)/.test(menu), `the menu says whose review it is, and what Post does (${menu})`);
    await p5.locator('#svp .svp-mplaces button', { hasText: 'Publish a post' }).click(); await sleep(1200);
    ok(/Publish a post/.test((await text('#svp .svp-top')).join()), 'that page has the same name');
    // Kasper's list, seen by another admin: whose it is, what each post outside it waits for, and the folded line stays under the finger.
    await p5.evaluate(() => navTo('kasper')); await sleep(2000);
    ok(/Kasper's review/.test((await text('#svp .svp-top')).join()), 'the review page says whose it is');
    const fold = await p5.evaluate(async () => {
      const posts = calState.posts.filter((p) => p.name).slice(0, 3), box = () => document.querySelector('#svp .svp-kbox'), line = () => box().querySelector('.svp-ksent'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
      _svpK.now = { urgent: [], waiting: [], tweaks: Array.from({ length: 12 }, (_, i) => ({ client: 'x', post: { ...posts[i % posts.length], id: 'fold' + i, video_status: 'Tweaks Needed' } })) };
      _svpKPaint(); box().style.height = '300px'; box().style.flex = 'none'; await wait(100);
      const run = async () => { const at = line().getBoundingClientRect().top, seen = []; line().click(); for (let i = 0; i < 12; i++) { await wait(40); seen.push(Math.abs(line().getBoundingClientRect().top - at)); } return Math.max(...seen); };
      box().scrollTop = 9e3; const say = line().innerText, a = await run(); box().scrollTop += line().getBoundingClientRect().top - box().getBoundingClientRect().top; await wait(60);
      const rows = box().querySelectorAll('.svp-krow').length, tag = box().querySelector('.svp-krow .svp-tag')?.innerText, b = await run();
      return { say: say.replace(/\s+/g, ' '), rows, tag, a, b, left: box().querySelectorAll('.svp-krow').length };
    });
    ok(/^Sent back to the team 12/.test(fold.say) && fold.rows === 12 && /tweaks needed/i.test(fold.tag) && !fold.left && fold.a < 2 && fold.b < 2, `the folded list says what it is, and opens and shuts under the finger (${JSON.stringify(fold)})`);
    // A day: a label and a planned post are two things, in those words, and the sheet says what comes where.
    await p5.evaluate(() => { navTo('calendar'); }); await sleep(900);
    await p5.locator('#svp .svp-tabs button', { hasText: 'Week' }).click(); await sleep(900);
    await p5.waitForFunction(() => document.querySelector('#svp .svp-mw-week [data-menu]'), null, { timeout: 8000 }).catch(() => {});
    await p5.locator('#svp .svp-mw-week [data-menu]').first().click(); await sleep(500);
    const dayMenu = (await text('#svp .svp-sheet')).join();
    ok(/(Add a|Change the) label/.test(dayMenu) && /Plan a post/.test(dayMenu) && !/an idea|day's note/i.test(dayMenu), `a day offers a label or a planned post (${dayMenu.slice(0, 160)})`);
    await p5.locator('#svp .svp-sheet button', { hasText: /(Add a|Change the) label/ }).first().click(); await sleep(600);
    ok(/Shown with the date\. The client sees it too/.test((await text('#svp .svp-sheet')).join()), 'and its sheet says where the label comes, and who sees it');
    await p5.goBack(); await sleep(700);
    // Sign in: small dots, a box that makes no iPhone zoom in, the button in reach of the thumb, nothing that moves while the key is looked up.
    await p5.evaluate(() => { _syncviewStaffIdentityClear(); }).catch(() => {});
    await p5.evaluate(() => { void _syncviewOpenStaffIdentity({ entry: true }); }); await p5.waitForSelector('#staffIdentityKey', { timeout: 8000 }); await sleep(700);
    const places = () => p5.evaluate(() => ['staffIdentityTitle', 'staffIdentityKey', 'staffIdentitySubmit'].map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return [Math.round(r.top), Math.round(r.height)]; }).join(' '));
    const dots = await p5.evaluate(() => { const k = getComputedStyle(document.getElementById('staffIdentityKey')); return { family: k.fontFamily.split(',')[0].replace(/["']/g, ''), size: parseFloat(k.fontSize), loaded: [...document.fonts].some((f) => /SV Dots/.test(f.family) && f.status === 'loaded'), low: innerHeight - document.getElementById('staffIdentitySubmit').getBoundingClientRect().bottom }; });
    ok(dots.family === 'SV Dots' && dots.loaded && dots.size >= 16 && dots.low >= 0 && dots.low < 60, `a hidden key shows small dots in a box of 16px or more, the button at the bottom (${JSON.stringify(dots)})`);
    let answer; const held = new Promise((r) => { answer = r; });
    await p5.route('**/functions/v1/key-verify', async (route) => { if (route.request().method() === 'OPTIONS') return route.fallback(); await held; return route.fulfill({ status: 401, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":false}' }); });
    await p5.locator('#staffIdentityMemberBtn').click(); await sleep(300); await p5.locator('.cc-select-option').first().click(); await sleep(200);
    await p5.locator('#staffIdentityKey').fill('not-a-key'); const before5 = await places();
    await p5.locator('#staffIdentitySubmit').click(); await sleep(400);
    const during = await places(), busy = await p5.evaluate(() => document.getElementById('staffIdentitySubmit').classList.contains('is-busy'));
    answer(); await sleep(700);
    ok(busy && before5 === during && during === await places(), `looking up the key moves nothing (${before5} | ${during} | ${await places()})`);
    ok(/does not fit this name/.test((await text('#staffIdentityError')).join()), 'a wrong key says so in plain words');
    await S.ctx.unroute(marks); await p5.close();
  }
  {
    // Its first file does not answer: the old page opens without it. Something else comes in its place: asked for once more, then left in peace.
    for (const [how, answer] of [['never comes', () => {}], ['is a web page', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><p>x</p>' })]]) {
      const p4 = await S.newPage(), before = errs.length; let asked = 0;
      p4.on('pageerror', () => { asked++; });
      await p4.addInitScript(() => localStorage.setItem('sv-phone-ui', 'new'));
      await p4.route(/sv-phone-start/, answer);
      await p4.setViewportSize({ width: 390, height: 844 });
      await S.openCalendar(p4); await sleep(2500);
      const o = await look(p4);
      ok(!o.on && o.old > 0 && await p4.evaluate(() => document.readyState) === 'complete' && asked < 4, `when its first file ${how}, the old page opens (${JSON.stringify(o)}, ${asked} errors)`);
      await p4.close(); errs.length = before;
    }
  }

  ok(!errs.length, 'no page errors (' + errs.slice(0, 3).join(' | ') + ')');
  await S.ctx.close();
  if (failures.length) { console.error(`\n${failures.length} check(s) failed`); process.exit(1); }
  console.log(`\nphone-new-browser: ${passed} checks passed`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
