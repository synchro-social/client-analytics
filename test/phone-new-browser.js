'use strict';
/*
 * The new phone interface (src/index 002, 02x-phone, 400 to 480; session Phone Redesign), IN A REAL BROWSER, fully offline
 * (docs/syncview-design/tests/lost-work-lib.js; fictional data). What must hold whatever it looks like:
 *   - it is OFF by itself: on a phone and on a computer nobody gets it, its layer is not there, none of its files is
 *     asked for, and an opened card has its row of tools;
 *   - with ?phone=new a phone gets it, the key leaves the address, and a computer still does not;
 *   - a status and a caption changed in it go through the app's own saves; Back closes one layer at a time and keeps the
 *     words; a save that is refused says so, also after a refresh, and Try again sends it;
 *   - a pull from the left edge brings the menu or slides a post away, following the finger, and a Back the browser drew
 *     itself (an iPhone's swipe) gets no second movement of ours; a tap there still presses what lies under it;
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

  // The left edge is ours (an iPhone starts its own Back there): refused at the first touch, then it follows the finger.
  const touch = (type, x, y = 420) => page.evaluate(([type, x, y]) => {
    const el = type === 'touchstart' ? (window._edge = document.elementFromPoint(x, y)) : window._edge, end = /end|cancel/.test(type), one = [{ identifier: 1, target: el, clientX: x, clientY: y }];
    return !el.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches: end ? [] : one, targetTouches: end ? [] : one, changedTouches: one }));
  }, [type, x, y]);
  const pull = async (to, end = 'touchend') => { const no = await touch('touchstart', 5); for (let i = 1; i <= 8; i++) { await touch('touchmove', 5 + (to - 5) * i / 8); await sleep(16); } if (end) await touch(end, to); return no; };
  const steps = () => page.evaluate(() => svpStep.size()), menus = () => page.evaluate(() => document.querySelectorAll('#svp .svp-menu').length);
  ok(await pull(200, '') && await menus() === 1, 'a pull from the left edge brings the menu, and the browser gets nothing of it');
  await touch('touchcancel', 200);
  ok(await menus() === 0 && await page.evaluate(() => !document.querySelector('#svp .svp-main').style.transform), 'taken by the browser half way: the menu is away at once');
  await page.evaluate((p) => svpOpen(p), pid); await sleep(700);
  await pull(110, ''); await sleep(120);
  ok(await page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('#svp .svp-open')).transform).m41 > 60), 'an opened post follows the finger');
  await touch('touchend', 110); await sleep(500);
  ok(await layers() === 1 && await steps() === 1, 'let go early, it stands again');
  await pull(260); await sleep(900);
  ok(await layers() === 0 && await steps() === 0 && await page.evaluate(() => svpHere() === 'calendar' && !history.state?.svp), 'let go further, it is closed, one step back');
  // Back by the browser's own swipe has slid the page already: ours goes at once, without a second movement.
  await page.evaluate((p) => { svpOpen(p); Object.defineProperty(PopStateEvent.prototype, 'hasUAVisualTransition', { configurable: true, get: () => true }); const slid = svpStep.slid; svpStep.slid = (e) => { svpStep.slid = slid; setTimeout(() => { window._left = document.querySelectorAll('#svp .svp-open').length; }); return slid(e); }; }, pid); await sleep(700);
  await page.goBack(); await page.waitForFunction(() => window._left != null, null, { timeout: 5000 }).catch(() => {});
  const left = await page.evaluate(() => window._left);
  ok(left === 0, `a Back the browser drew itself closes the post at once (${left} left)`);
  await page.evaluate(() => { delete PopStateEvent.prototype.hasUAVisualTransition; });
  // What lies under those 20 px still hears a tap.
  const me = await page.evaluate(() => { const r = document.querySelector('#svp .svp-me').getBoundingClientRect(); return r.top + r.height / 2; });
  await touch('touchstart', 16, me); await touch('touchend', 16, me); await sleep(500);
  ok(await menus() === 1, 'a tap there presses the button under it');
  await page.goBack(); await sleep(700);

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
