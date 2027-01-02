'use strict';
/*
 * The new phone interface (src/index 002, 02x-phone, 400 to 480; session Phone Redesign), IN A REAL BROWSER, fully offline
 * (docs/syncview-design/tests/lost-work-lib.js; fictional data). What must hold whatever it looks like:
 *   - it is OFF by itself: on a phone and on a computer nobody gets it, its layer is not there, none of its files is
 *     asked for, and an opened card has its row of tools;
 *   - with ?phone=new a phone gets it, the key leaves the address, and a computer still does not;
 *   - a status and a caption changed in it go through the app's own saves; Back closes one layer at a time and keeps the
 *     words; a save that is refused says so, also after a refresh, and Try again sends it;
 *   - a choice counts from the tap: written down at once, the last one wins over an older save on its way, Undo too;
 *     signing out with something not saved asks first; a refused archive of picked posts is kept, and Undo of a change
 *     that was not saved leaves nothing of it to send;
 *   - a pull from the left edge brings the menu or slides a post away, following the finger, and a Back the browser drew
 *     itself (an iPhone's swipe) gets no second movement of ours; a tap there still presses what lies under it;
 *   - one finger is followed, the one that began, also when what it touched is taken away or Back is pressed under it;
 *   - a post on the finger stays solid, a tab stands whole at once, a double tap does one thing, a tap that is meant
 *     always counts, Back finds the client before;
 *   - what follows a finger goes by its last movement, can be taken hold of on its way, and follows with reduced motion too;
 *   - a post opened from a message closes to Messages in one Back; the home screen icon keeps the choice;
 *   - once open it stays what it is: a key that is lost, the live switch or a choice in another tab count from the next opening;
 *   - the page itself never scrolls, on no page, so nothing pulls it to refresh; an old page scrolls inside it and keeps its place;
 *   - an opened post pulled past its end shows more panel, never the picture; its name is never cut by the header;
 *   - the picture of an opened post pulled down closes it; a post that did not go out says so, on its card and open;
 *   - on a slow line the kept posts stand before the app's files are here, and a tap on them is done when it can be;
 *   - one look: every place and sheet has the same side margin, every button the same corner and height, no sign stands for two
 *     things in one list, and a small message stands just above what lies at the bottom and ends without a full stop;
 *   - a client's kept answer that is refused later says so on its part, words and all, also after closing twice;
 *   - a day two people changed asks once, platforms they both picked are put together, another tab of the same person is
 *     nobody else, an open Platforms sheet follows the post; a teammate's change that lands while ours is being checked asks too, also when she leaves the Calendar meanwhile;
 *   - the newest choice wins while an older one is sent again, Try again takes every post, and what had no internet goes out at the next opening;
 *   - what the server never got is kept through every try and a closed app, a quick Undo never sends the whole post, and a lost or refused save costs no platform, also with another field saved in between;
 *   - Try again for several names the one a teammate changed too, a change of a post that is gone is told and let go, and
 *     In Progress picked without internet on a part nobody started is kept and starts it later;
 *   - a place the app draws itself stands at the tap with its name in grey, and Archived posts is a sheet like the others;
 *   - a filming plan saved late never touches the page the person is on by then;
 *   - Time off stays with its half filled form when its switch cannot be read, and a request or an answer whose answer was lost
 *     is looked up before it goes out again, never sent twice; every old page has the same left edge;
 *   - Sales intake never sends a second time by itself or by a plain tap after an unclear answer, and a client saved with a lost answer is looked up;
 *   - a late answer of the Sales intake leaves the form of the next client alone, and Today fills by itself after signing out and in;
 *   - work that went out by itself after a lost line is never made twice by pressing again, and its form has ended;
 *   - a calendar card that is a sample says so, has no caption, day, Scheduled or Posted, and a day that waited is given up and told;
 *   - a post made a sample shows and keeps it at the press, before the bookings are read, and stays a post when it is booked; a client still finds the sample they approved;
 *   - a browser without checkVisibility (Safari before 17.4) runs without page errors and sends one Sales intake for one press;
 *   - Scrap is kept from the press on and an approval from just before it stays here, and Try again on a half saved change
 *     leaves a teammate's newer answer alone; Scrap wins over his own answers, half saved or just landed,
 *     and never over a teammate's, and a refused status is never shown as done, also after closing;
 *   - a note on a lead whose answer was lost is there once, also after a second press and after the app was closed; and words
 *     typed while the person is read again stay in the order they were typed;
 *   - a change of one tab that was cut off never goes over a newer one from the second tab;
 *   - a post held in Month or Week is carried to another day by the finger, also over a turned month, with its Undo; let go beside the days changes nothing;
 *   - a post somebody else moves while it hangs on the finger is never written over without a tap, and one that is planned already says when it still goes out;
 *   - in the client form Save is in reach from the first field, and what a teammate put in the same field is named;
 *   - Back from a job in SyncLinear, Today is read again;
 *   - an editor opens the same post as everyone, with what to change, the brief and the raw footage on it, and hands it in with one press; nobody else sees any of that;
 *   - a tap on a person in the Agenda of Workload opens that day's work, with the rest one tap further;
 *   - ?phone=old goes back to the page as it was, with its cards drawn; no page errors.
 */
const fs = require('fs'), path = require('path');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');

const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }

(async () => {
  // It takes over ten minutes in one go, so the checks run it in four parts side by side: node test/phone-new-browser.js 2/4. Without that, all of it.
  const [turn, turns] = (process.argv[2] || '1/1').split('/').map(Number);
  if (turns !== 1 && (turns !== 4 || !(turn >= 1 && turn <= 4))) throw new Error('Which part? 1/4, 2/4, 3/4 or 4/4');
  const here = (part) => turns === 1 || part === turn;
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

  const pid = 'p_t1';
  let refuse = false;      // true: the server refuses every save of a card
  await S.ctx.route('**/functions/v1/calendar-card-write', (route) => refuse && route.request().method() === 'POST' ? route.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":false,"error":"refused"}' }) : route.fallback());
  await S.ctx.route('**/functions/v1/calendar-upsert', (route) => refuse && route.request().method() === 'POST' ? route.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":false,"error":"refused"}' }) : route.fallback());
  if (here(1)) {      // the opening walk, on one page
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
  // A new client's form, also after a reload (its address is rewritten by then): no title bar, search or tabs of the team over it.
  // It opens as its list of steps (485, test/phone-form-browser.js); until that is there the long page stands, with its boxes.
  for (const to of ['/?onboarding=1', '/onboarding_form', '/ai_onboarding_form']) {
    const page = await S.newPage();
    page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    await page.route((u) => /onboarding_form$/.test(u.pathname), async (r) => r.fulfill({ response: await r.fetch({ url: S.origin + '/index.html' }) }));
    await page.addInitScript(() => { try { localStorage.setItem('sv-phone-ui', 'new'); } catch (e) {} });
    await page.setViewportSize({ width: 390, height: 664 });
    await page.goto(S.origin + to, { waitUntil: 'domcontentloaded' }); await sleep(1200); await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => [...document.querySelectorAll('.svf-row')].some((n) => n.offsetWidth), null, { timeout: 15000 }).catch(() => {});
    const form = await page.evaluate(() => { const n = [...document.querySelectorAll('.svf-row')].find((x) => x.offsetWidth); return { at: location.pathname, step: !!n && getComputedStyle(n).visibility, on: document.documentElement.classList.contains('sv-phone-new'), layer: getComputedStyle(document.getElementById('svp')).display }; });
    ok(form.step === 'visible' && !form.on && form.layer === 'none', `the onboarding form is only the form, also after a reload (${to}: ${JSON.stringify(form)})`);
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
  const post = (k) => page.evaluate(([p, f]) => calState.posts.find((x) => x.id === p)[f], [pid, k]);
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

  // Words the app writes: the box waits quietly, and words a person typed meanwhile stay.
  {
    const own = String(S.card(pid).caption);
    await page.route(/functions\/v1\/caption-generate/, async (route) => { await sleep(route.request().method() === 'POST' ? 1500 : 0); await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify({ ok: true, caption: 'From the app.' }) }); });
    await page.evaluate((p) => svpText(p), pid); await sleep(500);
    ok(await page.evaluate(() => document.querySelector('#svp .svp-foot').textContent) === 'Rewrite or copy', 'a caption can be rewritten or copied');
    const box = page.locator('#svp .svp-write textarea');
    await box.fill(''); await sleep(1500); await page.locator('#svp .svp-foot button').click(); await sleep(450);
    if (await page.locator('#svp .svp-wsheet [data-a=go]').isDisabled()) await page.locator('#svp .svp-wsheet [data-f=transcript]').fill('What is said in it.');
    await page.locator('#svp .svp-wsheet [data-a=go]').click(); await sleep(500);
    ok(/^Writing the caption/.test(await page.evaluate(() => document.querySelector('#svp .svp-foot').textContent)) && await page.evaluate(() => !document.querySelector('#svp .svp-waits').hidden), 'while the app writes, the page says so, with grey lines');
    await box.fill(own); await sleep(3200);
    ok(await box.inputValue() === own && S.card(pid).caption === own, 'words typed meanwhile are never replaced');
    await page.goBack(); await sleep(700); await page.unroute(/functions\/v1\/caption-generate/);
  }
  // Behind More: the platforms, saved at the tap.
  {
    const was = String(S.card(pid).platforms || '');
    await page.evaluate((p) => svpPlatforms(p), pid); await sleep(450);
    const n = await page.locator('#svp .svp-sheet .svp-sw').count();
    if (n) { await page.locator('#svp .svp-sheet .svp-sw').first().click(); await sleep(1400); ok(String(S.card(pid).platforms || '') !== was, `a platform is switched and saved (${was} to ${S.card(pid).platforms})`); await page.locator('#svp .svp-sheet .svp-sw').first().click(); await sleep(1200); }
    else ok(/Choose them in Calendar settings/.test(await page.evaluate(() => document.querySelector('#svp .svp-sheet').textContent)), 'without platforms the sheet says where they are chosen');
    await page.goBack(); await sleep(500);
  }
  // Several posts: a finger that stays on a card picks it, and Back leaves that without a change.
  {
    const hold = () => page.evaluate(async (p) => { const el = document.querySelector(`#svp .svp-card[data-id="${p}"] .svp-pic`), b = el.getBoundingClientRect(), o = { bubbles: true, cancelable: true, isPrimary: true, pointerType: 'touch', pointerId: 7, clientX: b.x + 60, clientY: b.y + 60 }; el.dispatchEvent(new PointerEvent('pointerdown', o)); await new Promise((r) => setTimeout(r, 600)); el.dispatchEvent(new PointerEvent('pointerup', o)); el.dispatchEvent(new MouseEvent('click', o)); }, pid);
    const said = () => page.evaluate(() => document.querySelector('#svp .svp-sev.is-top span')?.textContent || '');
    await hold(); await sleep(200);
    ok(await said() === '1 post picked' && !await layers(), 'a long press picks a post and opens nothing');
    await page.goBack(); await sleep(400);
    ok(!await said() && await page.evaluate(() => svpHere() === 'calendar' && !calState.selectMode), 'Back leaves it, on the same page');
    const color = String(S.card(pid).color || '');
    await hold(); await sleep(200); await page.locator('#svp .svp-sev button', { hasText: 'Colour' }).click(); await sleep(450);
    await page.locator('#svp .svp-sheet .svp-row', { hasText: 'Green' }).click(); await sleep(1200);
    ok(S.card(pid).color === 'emerald' && !await said(), `a colour for what was picked is saved, and it is over (${S.card(pid).color})`);
    await page.locator('.sv-toast-action', { hasText: 'Undo' }).click(); await sleep(1200);
    ok(String(S.card(pid).color || '') === color, 'and Undo takes it back');
  }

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
  // The picture of an opened post pulled down hangs on the finger too, and goes back into its card.
  await page.evaluate((p) => svpOpen(p), pid); await sleep(800);
  const down = async (to, end) => { if (!end) await touch('touchstart', 200, 150); for (let i = 1; i <= 8; i++) { await touch('touchmove', 200, 150 + (to - 150) * i / 8); await sleep(16); } await sleep(120); await touch('touchmove', 200, to); };
  await down(230);
  const hung = await page.evaluate(() => [new DOMMatrix(getComputedStyle(document.querySelector('#svp .svp-media')).transform).m42 > 40, +getComputedStyle(document.querySelector('#svp .svp-bgd')).opacity < 1, document.querySelector('#svp .svp-pan').scrollTop < 1].join());      // its panel is down, as it opens (28 December 2026)
  await touch('touchend', 200, 230); await sleep(700);
  ok(hung === 'true,true,true' && await layers() === 1 && await page.evaluate(() => getComputedStyle(document.querySelector('#svp .svp-media')).transform === 'none'), `the picture of an opened post follows the finger down, and let go early it stands again (${hung})`);
  await down(420); await touch('touchend', 200, 420); await sleep(700);
  ok(await layers() === 0 && await steps() === 0 && await page.evaluate(() => svpHere() === 'calendar'), 'pulled further down, it is closed, one step back');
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

  refuse = true;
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

  // A post that did not go out says so on its card and when it is open, and the way on opens Publish a post. Its own words choose their side.
  await S.ctx.route('**/functions/v1/instagram-upload', (route) => /card_posts/.test(route.request().postData() || '') ? route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: true, cards: { [pid]: [{ name: 'instagram', side: 'instagram', status: 'failed', due: new Date(Date.now() - 36e5).toISOString(), error: 'Signed out.' }] } }) }) : route.fallback());
  const high = await page.evaluate((p) => document.querySelector(`#svp .svp-card[data-id="${p}"] .svp-pic`).offsetHeight, pid);
  await page.evaluate(() => svCardPostSent(calState.client, 'instagram', 'x')); await sleep(1500);
  ok(/Didn't go out/.test(await day()) && high === await page.evaluate((p) => document.querySelector(`#svp .svp-card[data-id="${p}"] .svp-pic`).offsetHeight, pid), `a post that did not go out says so on its card, which stays as it is (${await day()})`);
  await page.evaluate((p) => svpOpen(p, false, null), pid); await sleep(800);
  await page.locator('#svp .svp-open [data-went]').click(); await sleep(500);
  ok(/Signed out\./.test(await page.locator('#svp .svp-sheet').innerText()), 'the open post says why');
  ok(await page.evaluate(() => getComputedStyle(document.querySelector('#svp .svp-words p')).unicodeBidi === 'plaintext' && document.querySelector('#svp .svp-in h1 button').dir === 'auto'), 'a name and a caption choose their own side');
  await page.goBack(); await sleep(400); await page.goBack(); await sleep(700);
  // What a person chose counts from the tap: written down on the phone before the sheet is even away, and the last choice
  // is the one that is kept while an older save of the same thing is still on its way. Undo is drawn, and kept, at its tap too.
  let hold = 0;
  await S.ctx.route('**/functions/v1/calendar-upsert', async (route) => { if (hold && route.request().method() === 'POST') await sleep(hold); return route.fallback(); });
  const kept = () => page.evaluate(() => { const all = JSON.parse(localStorage.getItem('svp_unsaved_v1') || '{}'); return Object.values(all).map((x) => x.edits?.caption_status).filter(Boolean).join(); });
  const pick = (words) => page.evaluate((w) => { const b = [...document.querySelectorAll('#svp .svp-pick .svp-st')].find((x) => x.textContent.trim() === w); b.click(); const all = JSON.parse(localStorage.getItem('svp_unsaved_v1') || '{}'); return Object.values(all).map((x) => x.edits?.caption_status).join(); }, words);
  const sheet = async () => { await page.locator(`#svp .svp-card[data-id="${pid}"] [data-part=caption]`).click(); await sleep(450); };
  hold = 1800;
  await sheet(); const first = await pick('Approved'); await sleep(500);
  await sheet(); const second = await pick('In Progress'); await sleep(200);
  ok(first === 'Approved' && second === 'In Progress' && await kept() === 'In Progress', `a choice is written down in the tap itself, and the last one counts (${first}, ${second}, ${await kept()})`);
  await page.waitForFunction(() => !localStorage.getItem('svp_unsaved_v1'), null, { timeout: 15000 }).catch(() => {});
  ok(S.card(pid).caption_status === 'In Progress' && !await kept(), `and it is let go once the server has it (${S.card(pid).caption_status})`);
  await sheet(); await pick('Approved'); await sleep(400);
  await page.locator('.sv-toast button', { hasText: 'Undo' }).click(); await sleep(60);
  const undone = await page.locator(`#svp .svp-card[data-id="${pid}"] [data-part=caption]`).textContent();
  ok(/In Progress/i.test(undone) && await kept() === 'In Progress', `Undo shows at once, while the save is still on its way (${undone}, ${await kept()})`);
  await page.waitForFunction(() => !localStorage.getItem('svp_unsaved_v1'), null, { timeout: 15000 }).catch(() => {});
  ok(S.card(pid).caption_status === 'In Progress', `and that is what is saved (${S.card(pid).caption_status})`);
  hold = 0;
  // Signing out with something that is not saved asks first, and nothing is cleared.
  refuse = true;
  await sheet(); await pick('Approved'); await sleep(1500);
  await page.evaluate(() => _syncviewStaffSignOut()); await sleep(900);
  const asks = await page.evaluate(() => document.querySelector('#svp .svp-sheet')?.innerText.replace(/\s+/g, ' ') || '');
  ok(/1 change not saved yet/.test(asks) && /Sign out anyway/.test(asks) && await page.evaluate(() => !!localStorage.getItem('syncview_staff_identity_v1')), `signing out with a change that is not saved asks first (${asks})`);
  const whose = await page.evaluate((p) => { const who = _syncviewStaffIdentityForHeaders().member, me = who.id, mine = !!svpUnsaved(p); who.id = 'someone-else'; const theirs = !!svpUnsaved(p); who.id = me; return [mine, theirs]; }, pid);
  ok(whose[0] && !whose[1], `what is kept on this phone is that person's only: another one signed in has nothing of it to send (${JSON.stringify(whose)})`);
  refuse = false;
  await page.goBack(); await sleep(500);
  await page.locator(`#svp .svp-card[data-id="${pid}"] .svp-day`).click(); await sleep(2500);
  ok(S.card(pid).caption_status === 'Approved', `and it can still be saved after that (${S.card(pid).caption_status})`);

  // Several posts archived at once: refused, it stays on this phone and says so; Try again archives, and Undo brings it back.
  {
    const toast = () => page.evaluate(() => [...document.querySelectorAll('.sv-toast')].map((e) => e.innerText.replace(/\s+/g, ' ')).join(' / ')), press = (t) => page.locator('.sv-toast-action', { hasText: t }).last().click();
    const pickAll = () => page.evaluate(async (p) => { const el = document.querySelector(`#svp .svp-card[data-id="${p}"] .svp-pic`), b = el.getBoundingClientRect(), o = { bubbles: true, cancelable: true, isPrimary: true, pointerType: 'touch', pointerId: 7, clientX: b.x + 60, clientY: b.y + 60 }; el.dispatchEvent(new PointerEvent('pointerdown', o)); await new Promise((r) => setTimeout(r, 700)); el.dispatchEvent(new PointerEvent('pointerup', o)); }, pid);
    const gone = () => /archived/i.test(String(S.card(pid).status)), left = () => page.evaluate(() => /archived/.test(localStorage.getItem('svp_unsaved_v1') || ''));
    refuse = true;
    await pickAll(); await sleep(200); await page.locator('.svp-sev [data-s=archive]').click(); await sleep(500); await page.locator('#svp .svp-sheet .svp-main1', { hasText: 'Archive' }).click(); await sleep(2500);
    ok(!gone() && await left() && /not archived/i.test(await toast()), `a refused archive of picked posts is kept and says so (${await toast()})`);
    refuse = false;
    await press('Try again'); await sleep(2500);
    const there = () => page.evaluate((p) => !!document.querySelector(`#svp .svp-card[data-id="${p}"]`)?.checkVisibility(), pid);
    ok(gone() && !await left() && !await there(), `Try again archives it (${S.card(pid).status}, kept ${await left()}, on screen ${await there()})`);
    await press('Undo'); await sleep(2500);
    ok(!gone() && await there(), `and Undo brings it back (${S.card(pid).status}, ${await toast()})`);
    // Undo of a day that could not be saved: it is over, and nothing of it goes later.
    const day = String(S.card(pid).scheduled_date || ''); refuse = true; hold = 2500;
    await page.evaluate((p) => { _calMovePostToDate(p, '2031-05-06'); }, pid); await sleep(900);
    const tried = await page.evaluate((p) => svpWish(calState.posts.find((x) => x.id === p), 'scheduled_date'), pid);
    await press('Undo'); await sleep(3000); refuse = false; hold = 0; await sleep(3000);
    ok(String(tried) === '2031-05-06' && String(S.card(pid).scheduled_date || '') === day && !await page.evaluate(() => localStorage.getItem('svp_unsaved_v1')), `Undo of a day while its save is refused: nothing of it is left or sent (${tried}, ${S.card(pid).scheduled_date}, ${await toast()})`);
    // The app asks before it says that somebody else changed this: words this person sent a moment ago are their own.
    const own = await page.evaluate((p) => { const key = [_writeUiPrincipalKey(), calClientSlug(calState.client), p].join('|'); localStorage.setItem('svp_unsaved_v1', JSON.stringify({ [key]: { client: calState.client, name: 'x', edits: { caption: 'Two' }, was: { caption: 'Zero' }, mine: { caption: ['One'] }, at: Date.now(), no: 0 } })); dispatchEvent(new StorageEvent('storage', { key: 'svp_unsaved_v1', newValue: 'x' })); const said = ['One', 'Two', 'Three'].map((w) => svpWasMine(p, 'caption', w)).join(); localStorage.removeItem('svp_unsaved_v1'); dispatchEvent(new StorageEvent('storage', { key: 'svp_unsaved_v1', newValue: 'x' })); return said; }, pid);
    ok(own === 'true,true,false', `own words of a moment ago are not somebody else's (${own})`);
  }

  // An opened post at its end: what an iPhone shows when it is pulled further is panel too.
  await page.evaluate((p) => svpOpen(p, false, null), pid); await sleep(900);
  const end = await page.evaluate(async () => {
    const pan = document.querySelector('#svp .svp-pan'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
    pan.scrollTop = 1e5; await wait(300);
    for (const c of pan.children) c.style.translate = '0 -120px';
    const under = document.elementsFromPoint(innerWidth / 2, innerHeight - 40).map((n) => n.className), floor = document.querySelector('#svp .svp-floor').getBoundingClientRect(), panel = document.querySelector('#svp .svp-panel').getBoundingClientRect();
    for (const c of pan.children) c.style.translate = '';
    document.querySelector('.svp-words').classList.remove('is-cut'); document.querySelector('.svp-words p').textContent = 'word '.repeat(900);
    const cut = [];
    for (let y = pan.scrollTop; y < pan.scrollHeight - pan.clientHeight && cut.length < 40; y += 25) {
      pan.scrollTop = y; await wait(40);
      const h = document.querySelector('.svp-in h1 span').getBoundingClientRect(), head = document.querySelector('.svp-head').getBoundingClientRect().bottom, named = document.querySelector('.svp-open').classList.contains('is-named');
      cut.push(h.top >= head - 1 ? !named : named);
    }
    return { over: getComputedStyle(pan).overscrollBehaviorY, covers: floor.top < panel.bottom && floor.bottom >= innerHeight - 1, seen: getComputedStyle(document.querySelector('#svp .svp-floor')).visibility, cut: cut.filter((x) => !x).length, steps: cut.length, under: under.length };
  });
  ok(end.over === 'none' && end.covers && end.seen === 'visible', `a post pulled past its end shows more panel (${JSON.stringify(end)})`);
  ok(end.steps > 10 && !end.cut, `its name stands in the panel or in the header, never half under it (${end.cut} of ${end.steps})`);
  await page.evaluate(() => { document.querySelector('#svp .svp-pan').scrollTop = 1e5; }); await page.setViewportSize({ width: 390, height: 460 }); await sleep(300);
  await page.evaluate(() => { document.querySelector('.svp-words p').textContent = 'word'; }); await page.setViewportSize({ width: 390, height: 844 }); await sleep(500);
  const name = await page.evaluate(() => [document.querySelector('.svp-in h1 span').getBoundingClientRect().top >= document.querySelector('.svp-head').getBoundingClientRect().bottom - 1, document.querySelector('.svp-open').classList.contains('is-named')]);
  ok(name[0] !== name[1], `also after the keyboard came and went (${name})`);
  await page.goBack(); await sleep(700);

  // The page itself stands still on every page: the body scrolls inside it, and keeps its place on Back.
  const still = [];
  for (const to of ['time-off', 'linear', 'templates', 'filming-plans', 'today', 'messages', 'calendar']) {
    await page.evaluate((n) => navTo(n), to); await sleep(700);
    still.push(await page.evaluate((n) => {
      const de = document.documentElement, css = getComputedStyle(de); de.scrollTop = 90;
      const r = [n, de.scrollTop, css.overflowY, css.overscrollBehaviorY, de.scrollHeight <= innerHeight + 1, Math.round(document.querySelector('#svp .svp-bar').getBoundingClientRect().bottom) <= innerHeight];
      return r;
    }, to));
  }
  ok(still.every((r) => r[1] === 0 && r[2] === 'hidden' && r[3] === 'none' && r[4] && r[5]), `the page itself never scrolls (${JSON.stringify(still.filter((r) => r[1] || !r[4]))})`);
  ok(!await page.evaluate(() => document.querySelector('.svp-pull')), 'and no list of ours is pulled to refresh');
  await page.evaluate(() => navTo('linear')); await sleep(900);
  const tall = () => page.evaluate(() => { const b = document.createElement('div'); b.style.height = '3000px'; b.id = 'tall'; document.getElementById('content').append(b); });
  await tall(); await page.evaluate(() => { let n = 0; addEventListener('scroll', () => { n++; }); window.__n = () => n; window.scrollTo(0, 500); }); await sleep(300);
  const stood = await page.evaluate(() => [window.scrollY, pageYOffset, document.scrollingElement.scrollTop, __n() > 0, document.documentElement.scrollTop]);
  ok(stood[0] === 500 && stood[1] === 500 && stood[2] === 500 && stood[3] && stood[4] === 0, `an old page scrolls inside it, and hears it (${JSON.stringify(stood)})`);
  await page.evaluate(() => navTo('templates')); await sleep(600);
  const top = await page.evaluate(() => scrollY);
  await page.goBack(); await sleep(150); await tall(); await sleep(900);
  ok(top === 0 && await page.evaluate(() => scrollY) === 500, `another page opens at its top, and Back stands where it was (${top}, ${await page.evaluate(() => scrollY)})`);
  // A finger on the header or the bar takes hold of nothing; in a list it scrolls.
  const held = await page.evaluate(() => {
    const drag = (el) => { const t = (y) => { const x = new Event(y ? 'touchmove' : 'touchstart', { bubbles: true, cancelable: true, composed: true }); x.touches = [{ clientX: 200, clientY: 100 + y, target: el }]; return x; }; el.dispatchEvent(t(0)); const m = t(30); el.dispatchEvent(m); return m.defaultPrevented; };
    return [drag(document.querySelector('#svp .svp-top')), drag(document.querySelector('#svp .svp-bar')), drag(document.getElementById('content'))];
  });
  ok(held[0] && held[1] && !held[2], `a finger on the header or the bar does not move the page (${held})`);
  // What Today reads after its posts gets its room at once: grey rows from its place down, and nothing on screen moves when it comes.
  const later = await page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms)), ask = _msgLoad, had = _msgState.conversations;
    const rows = () => [...document.querySelectorAll('#svp .svp-tls > [data-k]')].map((n) => n.dataset.k);
    _msgLoad = () => {}; Object.assign(_msgState, { loaded: false, loading: false, error: '', conversations: [] });
    navTo('today'); await wait(700);
    tdyState.data = { posts: [], open: [], done: [], names: {}, capTweaks: [], mine: { mode: 'mine', own: [{ slug: 'one', name: 'One' }] } }; tdyState.error = '';
    Object.assign(_svpTdy, { known: false, till: 0, html: '', full: false }); svpTodayPaint();
    const first = rows(), at = document.querySelector('#svp .svp-tls [data-k=wait]')?.offsetTop;
    Object.assign(_msgState, { loaded: true, conversations: had.length ? had : [] }); svpTodayPaint(); await wait(200);
    const then = rows(), next = document.querySelectorAll('#svp .svp-tls > [data-k]')[first.indexOf('wait')]?.offsetTop;
    _msgLoad = ask;
    return { first, then, at, next };
  });
  ok(later.first.at(-1) === 'wait' && !later.then.includes('wait') && later.then.includes('c:one') && later.first.slice(0, -1).every((k, i) => k === later.then[i]) && later.next <= later.at && later.at - later.next < 30, `Today keeps the room of what comes later (${JSON.stringify(later)})`);
  await page.evaluate(() => navTo('calendar')); await sleep(1200);

  // A page opened again is itself from the first moment: its own name and its own grey blocks, before the app's parts are in.
  {
    const p3 = await S.newPage(), seen = [];
    await p3.setViewportSize({ width: 390, height: 844 });
    await p3.route((url) => !/\.\w+$/.test(url.pathname), async (route) => route.request().isNavigationRequest() ? route.fulfill({ response: await route.fetch({ url: new URL('/index.html', route.request().url()).href }) }) : route.fallback());
    await p3.addInitScript(() => {
      localStorage.setItem('sv-phone-ui', 'new');
      // the header the moment it is written, and the grey blocks with it
      new MutationObserver((list, all) => {
        const name = document.querySelector('#svp .svp-who span'); if (!name) return;
        all.disconnect(); window.__first = [name.textContent, document.querySelectorAll('.svp-grey > *').length];
      }).observe(document, { childList: true, subtree: true });
    });
    await p3.goto(new URL('/index.html?v=calendar', page.url()).href); await p3.waitForFunction(() => typeof navTo === 'function' && typeof _syncviewStaffCan === 'function'); await p3.evaluate(() => { _syncviewStaffIdentityVerified = true; });
    for (const [to, name] of [['filming-plans', 'Filming plans'], ['templates', 'Templates'], ['tiktok-upload', 'Publish a post'], ['workload', 'Workload']]) {
      await p3.evaluate((n) => navTo(n), to); await sleep(400); await p3.reload({ waitUntil: 'commit' }); await p3.waitForFunction(() => window.__first && !document.querySelector('.svp-grey'), null, { timeout: 12000 }).catch(() => {});
      seen.push([name, ...await p3.evaluate(() => [...window.__first, document.querySelectorAll('.svp-grey').length])]);
    }
    ok(seen.every((x) => x[1] === x[0] && x[2] > 4 && !x[3]), `a page opened again shows its own name and grey blocks at once (${JSON.stringify(seen)})`);
    await p3.close();
  }

  // A slow line: the kept posts stand before the app's files are here, in the app's own words, and a tap meanwhile is done when it can be.
  {
    const p6 = await S.newPage(); let free; const gate = new Promise((r) => { free = r; });
    await p6.setViewportSize({ width: 390, height: 844 });
    await p6.addInitScript(() => localStorage.setItem('sv-phone-ui', 'new'));
    await S.openCalendar(p6); await p6.waitForFunction(() => document.querySelector('#svp .svp-card .svp-name'), null, { timeout: 15000 }); await sleep(900);
    // The old pages' questions about the whole page, asked as classes: every rule moved, every class true, also after a change.
    await p6.waitForFunction(() => svpHas.done, null, { timeout: 15000 }).catch(() => {});
    const has = await p6.evaluate(async () => {
      const all = [['body', '.pocket-staff-bar', 'sv-has-bar'], ['body', '#calView[data-pocket-staff-phone]', 'sv-has-cal'], ['body', '#sxrView[data-pocket-staff-samples]', 'sv-has-sxr'], ['.cal-card-thumb', '.sv-phone-card-tools', 'sv-has-tools']];
      const wrong = () => all.filter(([h, q, c]) => { const a = [...document.querySelectorAll(`${h}:has(${q})`)], b = [...document.querySelectorAll('.' + c)]; return a.length !== b.length || a.some((x) => !b.includes(x)); }).map((x) => x[2]).join();
      const seen = [wrong()]; for (const to of ['templates', 'sample-reviews', 'calendar']) { navTo(to); await new Promise((r) => setTimeout(r, 700)); seen.push(wrong()); }
      let left = 0; const walk = (l) => { for (const r of l) { if (/body:has\((\.pocket-staff-bar|#calView\[|#sxrView\[)/.test(r.selectorText || '')) left++; if (r.cssRules) walk(r.cssRules); } }; for (const x of document.styleSheets) try { walk(x.cssRules); } catch (e) {}
      return { done: svpHas.done, left, wrong: seen.join('') };
    });
    ok(has.done > 700 && !has.left && !has.wrong, `the costly questions of the old pages are classes, and true ones (${JSON.stringify(has)})`);
    const cards = () => p6.evaluate(() => [...document.querySelectorAll('#svp .svp-strip > .svp-card')].filter((c) => c.firstChild).slice(0, 2).map((c) => [c.dataset.id, ...['.svp-name', '.svp-day', '.svp-bars'].map((q) => (q === '.svp-day' ? c.querySelector(q).firstChild : c.querySelector(q)).textContent)].join(' ')).join(' | '));
    await p6.evaluate(() => svpCalShow(calState.posts[0].id)); await sleep(700);
    await p6.route((url) => !/\.\w+$/.test(url.pathname), async (route) => route.request().isNavigationRequest() ? route.fulfill({ response: await route.fetch({ url: new URL('/index.html', route.request().url()).href }) }) : route.fallback());
    await p6.route(/\/js\/sv-\d+-core/, async (route) => { await gate; await route.fallback().catch(() => {}); });
    await p6.evaluate(() => navTo('calendar')); await sleep(300); p6.reload({ waitUntil: 'commit' }).catch(() => {});
    await p6.waitForFunction(() => window.svpEarly?.strip?.querySelector('.svp-name'), null, { timeout: 12000 }).catch(() => {}); await sleep(300);
    const early = await cards(), here = await p6.evaluate(() => { window.__strip = svpEarly.strip; return svpEarly.ids[svpEarly.here]; });
    await p6.locator(`#svp .svp-card[data-id="${here}"] [data-part=caption]`).click().catch(() => {});
    const held = await p6.evaluate(() => [document.querySelectorAll('#svp .is-held').length, document.querySelectorAll('#svp .svp-sheet').length, typeof calState].join());
    free(); await p6.waitForFunction(() => document.querySelector('#svp .svp-sheet'), null, { timeout: 15000 }).catch(() => {}); await sleep(500);
    ok(early && early === await cards() && await p6.evaluate(() => window.__strip && __strip === document.querySelector('#svp .svp-strip')), `the first cards stand before the app's files, and are the ones it goes on with (${early} -> ${await cards()})`);
    ok(held === '1,0,undefined' && await p6.evaluate(() => document.querySelectorAll('#svp .svp-sheet').length === 1 && !document.querySelector('#svp .is-held')), `a status tapped before that waits, says so, and then opens its sheet (${held})`);
    // Nobody signed in: nothing that was kept is shown.
    await p6.addInitScript(() => { localStorage.removeItem('syncview_staff_identity_v1'); });
    await p6.route(/\/js\/sv-\d+-/, () => {}); p6.reload({ waitUntil: 'commit' }).catch(() => {}); await sleep(2500);
    ok(await p6.evaluate(() => !!window.svpEarly && !svpEarly.strip && !document.querySelector('#svp .svp-card .svp-name') && Object.keys(localStorage).some((k) => /^syncview_calCache_v2/.test(k))), 'without a sign in no kept post is shown');
    await p6.close();
  }

  // The app's files do not come: said in plain words, a tap is answered, never a reload in a loop, and it goes on by itself when they can come.
  // Then its Settings: the two lines of Google sign in (101) are there, and what they open lies over our screen, one Back deep.
  {
    const p7 = await S.newPage(); let lost = false, loads = 0;
    await p7.setViewportSize({ width: 390, height: 844 });
    await p7.addInitScript(() => localStorage.setItem('sv-phone-ui', 'new'));
    await p7.route(/staff_google_sign_in/, (route) => route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify([{ key: 'staff_google_sign_in', value: { mode: 'on', client_id: 'made-up' } }]) }));
    await p7.route(/accounts\.google\.com/, (route) => route.fulfill({ contentType: 'text/javascript', body: "window.google = { accounts: { id: { initialize() {}, renderButton(el) { el.innerHTML = '<b>Google</b>'; } } } };" }));
    await S.openCalendar(p7); await p7.waitForFunction(() => document.querySelector('#svp .svp-card .svp-name'), null, { timeout: 15000 }).catch(() => {}); await sleep(900);
    await p7.route((url) => !/\.\w+$/.test(url.pathname), async (route) => { if (!route.request().isNavigationRequest()) return route.fallback(); loads++; return route.fulfill({ response: await route.fetch({ url: new URL('/index.html', route.request().url()).href }) }); });
    await p7.route(/\/js\/sv-\d+-|version\.json/, (route) => lost ? route.abort() : route.fallback());
    lost = true; p7.reload({ waitUntil: 'commit' }).catch(() => {});
    const told = () => p7.evaluate(() => [...document.querySelectorAll('.sv-toast')].map((x) => x.textContent).join(' | ')).catch(() => '');
    await p7.waitForFunction(() => /not ready yet/.test(document.querySelector('.sv-toast')?.textContent || ''), null, { timeout: 12000 }).catch(() => {}); await sleep(2500);
    const words = await told(), before = loads;
    ok(/This page is not ready yet\.\s*Try again/.test(words) && before === 1, `files that do not come are said in plain words, with Try again, and no reload by itself (${words}, ${before} load)`);
    lost = false; await p7.evaluate(() => dispatchEvent(new Event('online'))).catch(() => {});
    await p7.waitForFunction(() => typeof svpCalShow === 'function' && document.querySelector('#svp .svp-card .svp-name'), null, { timeout: 20000 }).catch(() => {}); await sleep(900);
    ok(loads - before <= 1 && !await told() && await p7.evaluate(() => document.querySelectorAll('#svp .svp-card .svp-name').length > 0 && typeof svpSettings === 'function'), `with the line back it goes on by itself (${loads - before} load, "${await told()}")`);
    await p7.evaluate(() => svpSettings()); await p7.waitForSelector('#svp [data-a=staffGoogleMenuItem]', { timeout: 6000 }).catch(() => {}); await sleep(400);
    await p7.locator('#svp [data-a=staffGoogleMenuItem]').click({ timeout: 4000 }).catch(() => {}); await p7.waitForSelector('#staffGoogleButton b', { timeout: 6000 }).catch(() => {}); await sleep(400);
    ok(await p7.evaluate(() => { const b = document.querySelector('#staffGoogleButton b')?.getBoundingClientRect(); return !!b && !!document.elementFromPoint(b.x + 2, b.y + 2)?.closest('#staffGoogleButton'); }), 'Sign in with Google is in Settings, and its card lies over the page');
    await p7.goBack().catch(() => {}); await sleep(600);
    ok(await p7.evaluate(() => !document.querySelector('.staff-auth-overlay') && document.querySelectorAll('#svp .svp-card .svp-name').length > 0), 'Back closes that card');
    await p7.close();
  }

  // Nothing changes it under a person's hands: a key that is lost, or a choice made in another tab, while someone signs in.
  await page.evaluate(() => { localStorage.setItem('sv-phone-ui', 'old'); localStorage.removeItem('sv-phone-ui-seen'); document.documentElement.setAttribute('data-staff-role', 'x'); svPhoneNewSync(); }); await sleep(900);
  ok((await look(page)).on, 'a store that changes meanwhile does not bring the old page');
  await page.evaluate(() => { localStorage.removeItem('sv-phone-ui'); });
  ok(/sv-phone-ui=new/.test(await page.evaluate(() => document.cookie)), 'the choice is kept a second time');
  await page.setViewportSize({ width: 1000, height: 800 }); await sleep(1500);
  const back = await look(page);
  ok(!back.on && !back.layer && back.old > 0 && await page.evaluate(() => getComputedStyle(document.documentElement).overflowY !== 'hidden'), `a window made wide draws the page as it was (${JSON.stringify(back)})`);
  await page.close();
  }
  if (here(1)) {
    // The key in the address: kept as a choice, and gone before anything reads the address (a client link refuses a key it does not know).
    const p2 = await S.newPage(), u = 'https://phone.test/calendar?client=x&phone=new&tab=month';
    await p2.route('https://phone.test/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><meta name="viewport" content="width=device-width">' + fs.readFileSync(path.join(__dirname, '..', 'src/index/002-phone-switch.html.part'), 'utf8') + '</head><body></body></html>' }));
    await p2.setViewportSize({ width: 390, height: 844 }); await p2.goto(u);
    const r = await p2.evaluate(() => [location.pathname + location.search, svPhoneNew(), localStorage.getItem('sv-phone-ui')]);
    ok(r[0] === '/calendar?client=x&tab=month' && r[1] && r[2] === 'new', `?phone=new is kept and leaves the address (${JSON.stringify(r)})`);
    // Kept twice: a store that lost it gets it back, and ?phone=auto forgets both.
    await p2.evaluate(() => localStorage.clear()); await p2.goto('https://phone.test/calendar');
    ok(await p2.evaluate(() => svPhoneNew() && localStorage.getItem('sv-phone-ui') === 'new'), 'a store that lost the choice gets it back');
    await p2.goto('https://phone.test/calendar?phone=old'); ok(!await p2.evaluate(() => svPhoneNew()), '?phone=old acts at once');
    await p2.goto('https://phone.test/calendar?phone=new'); await p2.goto('https://phone.test/calendar?phone=auto');
    ok(await p2.evaluate(() => !svPhoneNew() && !localStorage.getItem('sv-phone-ui') && !/sv-phone-ui/.test(document.cookie)), '?phone=auto forgets it everywhere');
    await p2.goto(u);
    // The home screen icon starts with an empty storage: the choice goes along in the address it opens.
    const icon = () => p2.evaluate(() => document.querySelector('link[rel=manifest]')?.getAttribute('href') || '');
    const start = JSON.parse(fs.readFileSync(path.join(__dirname, '..', await icon() || 'package.json'), 'utf8')).start_url;
    ok(start === '/?phone=new', `the icon opens it too (${start})`);
    await p2.goto('https://phone.test/calendar?c=x&t=y'); await sleep(100);
    ok(await icon() === '', 'a client\'s link keeps its own address on the home screen');
    await p2.close();
  }

  if (here(1)) {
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
  if (here(1)) {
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
    // An admin page is a place of its own: the review in the menu is always the review, after such a page and after a reload on it.
    const tapMenu = async (q) => { await p5.locator('#svp .svp-top button').first().click(); await sleep(700); for (const x of q) { await p5.locator(x).filter({ visible: true }).last().click({ timeout: 8000 }); await sleep(800); } await sleep(700); };
    const place5 = async () => (await text('#svp .svp-top')).join().trim() + ' ' + await p5.evaluate(() => location.pathname.replace(/^.*(\/kasper)/, '$1'));
    await tapMenu(['[data-m=places]', '[data-kasper=hiring-process]']);
    const hiring = await place5(); await tapMenu(['[data-svp-go=kasper]']); const review = await place5();
    await tapMenu(['[data-m=places]', '[data-kasper=sales-intake]']); const off = await place5();
    await S.openCalendar(p5); await p5.waitForSelector('#svp .svp-top button', { timeout: 15000 }); await sleep(2000); await tapMenu(['[data-svp-go=kasper]']);   // the app opened anew still keeps the last admin page
    ok(/ Hiring \/kasper\/hiring-process$/.test(hiring) && / Kasper's review \/kasper$/.test(review) && / Sales intake /.test(off) && await place5() === review, `the review and the admin's pages are places of their own (${[hiring, review, off, await place5()].join(' | ')})`);
    // Schedule on Today names the post it brings along.
    const brought = await p5.evaluate(async () => { navTo('calendar'); await new Promise((r) => setTimeout(r, 900)); const c = svSharedClientGet(), id = calState.posts.find((p) => p.name).id; svCardPostSchedule(c, id); return svCardPostWanted(c) === id; });
    ok(brought, 'Schedule brings the post along to Publish a post');
    await sleep(900); await p5.evaluate(() => { dismissConfirm(); navTo('kasper'); }); await sleep(1500);   // the made-up client is not on the form's list, which is said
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
    // His list gives no number before posts and samples are both counted, a post nobody can save says so, and the box for a change shows one row of buttons at a time.
    const calm = await p5.evaluate(async () => {
      const head = () => document.querySelector('#svp .svp-kbox h1'), was = _sxrKasperState.loaded, wait = (ms) => new Promise((r) => setTimeout(r, ms));
      _svpK.now.waiting = [{ client: 'x', post: { ...calState.posts[0], id: 'wait1', video_status: 'Kasper Approval' } }];
      _sxrKasperState.loaded = false; _svpKPaint(); const early = head()?.innerText.trim(), grey = !!head()?.querySelector('.svp-skel');
      _sxrKasperState.loaded = true; _svpKPaint(); const known = head()?.innerText; _sxrKasperState.loaded = was;
      const box = svpAskChange({ post: calState.posts[0], title: 'What should change?', quick: [['Ready answer', () => {}]], moments: { list: () => [], set() {}, now: () => ({ seconds: 4 }) }, send() {} }); await wait(500);
      const ta = document.querySelector('.svp-askc textarea'), row = () => [...document.querySelectorAll('.svp-askc .svp-chip')].filter((b) => b.offsetHeight).map((b) => b.textContent).join('/');
      ta.blur(); await wait(200); const empty = row(); ta.value = 'x'; ta.dispatchEvent(new Event('input', { bubbles: true })); await wait(100); const typed = row(); box.close(); await wait(500);
      // He goes back with a change to a post whose last approval took it off the list.
      _svpK.sent.set('wait1', _svpK.now.waiting[0]); const back = !!_svpKAgain('wait1'); _kasperState.items = _kasperState.items.filter((x) => x.post.id !== 'wait1'); _svpK.sent.clear();
      return { back, early, grey, known, empty, typed, stuck: svpPlain('This card was not saved. native_link_required Reload the card and decide again.') };
    });
    ok(calm.grey && !calm.early && /waiting/.test(calm.known), `no number over his list before the samples are counted too (${JSON.stringify(calm)})`);
    ok(calm.back, 'a post he answered in full comes back to his list when he asks for a change on it after all');
    ok(calm.empty === 'Ready answer' && calm.typed === 'At 0:04/Keep it, watch on', 'the box for a change shows ready answers first, the second of the video with his words');
    // The second of the video is a switch: the same words, a check while it goes along and a plus when a tap would add it.
    const second = await p5.evaluate(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms)), sent = [], seen = [];
      for (const taps of [0, 1, 2]) {
        const box = svpAskChange({ post: calState.posts[0], title: 'What should change?', words: 'x', moments: { list: () => [], set() {}, now: () => ({ seconds: 4 }) }, send: (text, x) => sent.push(x.notes[0].t) }); await wait(400);
        const chip = document.querySelector('.svp-askc [data-k=when]'); for (let i = 0; i < taps; i++) chip.click();
        seen.push([chip.textContent, chip.querySelector('svg').dataset.n, chip.getAttribute('aria-pressed')].join(' ')); document.querySelector('.svp-askc .svp-main1').click(); await wait(500);
      }
      return { sent, seen };
    });
    ok(second.seen.join() === 'At 0:04 check true,At 0:04 plus false,At 0:04 check true' && JSON.stringify(second.sent) === '[4,null,4]', `the box for a change shows whether the second of the video goes along (${JSON.stringify(second)})`);
    ok(/team has to repair/.test(calm.stuck) && !/_/.test(calm.stuck), 'a post that cannot be saved says so without a code');
    // Approve all: each part is compared with what he saw by itself, one that was looked at says nothing about the next.
    const each = await p5.evaluate(async () => {
      const p = { ...calState.posts[0], id: 'fits1', caption: 'Words', video_status: 'Kasper Approval', graphic_status: 'Kasper Approval', caption_status: 'Kasper Approval', thumbnail_url: 'https://example.com/a.jpg' }, all = ['video', 'graphic', 'caption'], was = _kasperReadOne;
      const now = { ...p }, press = { slug: 'x', pid: p.id, comps: all, checked: 1, at: new Date().toISOString(), seen: Object.fromEntries(all.map((c) => [c, _kasperPartSeen(p, c)])) };
      let reads = 0; _kasperReadOne = async () => { reads++; return { post: now }; };
      const fits = _kasperFits(press, () => 'Client Approval', 'your approval'), go = (c) => fits([c]).then(() => 'goes', (e) => /thumbnail changed/.test(e.message) ? 'held' : e.message);
      try { const video = await go('video'); now.thumbnail_url = 'https://example.com/b.jpg'; const first = [video, await go('graphic'), await go('caption'), await go('video'), reads]; Object.assign(press, { checked: Date.now() - 700, again: 500 }); return [...first, await go('graphic')].join(); } finally { _kasperReadOne = was; }
    });
    ok(each === 'goes,held,goes,goes,3,held', `Approve all holds a thumbnail that was replaced after the video was looked at, also when the last look is under a second old (${each})`);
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
  if (here(1)) {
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

  if (here(1)) {
    // The pages the old app draws, under the new header (Sidney's walk, 24 Dec 2026).
    const p5 = await at(390, 844, 'new'), go = async (x) => { await p5.evaluate((n) => navTo(n), x); await sleep(1500); };
    const head = () => p5.evaluate(() => [document.querySelector('#svp .svp-who span').textContent, document.querySelector('#svp .svp-who small')?.textContent || '', document.querySelector('#svp .svp-me').dataset.svp].join(' / '));
    const shown = (sel) => p5.evaluate((q) => [...document.querySelectorAll(q)].filter((e) => e.checkVisibility({ visibilityProperty: true })).length, sel);
    const client = await p5.evaluate(() => svSharedClientGet()), names = { templates: 'Templates', 'filming-plans': 'Filming plans', 'tiktok-upload': 'Publish a post', 'sample-reviews': 'Samples', 'client-credentials': 'Client logins' };
    for (const [place, word] of Object.entries(names)) {
      await go(place);
      if (place === 'tiktok-upload') { await p5.evaluate((c) => svpOldPick(c), client); await sleep(400); }   // the form of Post keeps its own client
      ok(await head() === `${client} / ${word} / menu`, `${word}: the client is the title, its own name stands under it (${await head()})`);
      ok(!await shown('#content :is(.tpl-client-name, .back-btn, #fpSearchInput, #tkClientInput, #ccKasperSearch), #sxrView .thumb-workspace'), `${word}: no second title, search or step for the client`);
      if (place === 'tiktok-upload') {
        for (const w of [320, 390, 430]) {
          await p5.setViewportSize({ width: w, height: 844 }); await sleep(200);
          const gap = await p5.evaluate(() => { document.querySelectorAll('.tk-platform-switch .tk-q-tab').forEach((b) => { b.hidden = false; }); const r = [...document.querySelectorAll('.tk-platform-switch .tk-q-tab')].map((b) => { const x = document.createRange(); x.selectNodeContents(b); return x.getBoundingClientRect(); }); return r.length === 5 && r[0].left >= 0 && r[4].right <= innerWidth ? Math.min(...r.slice(1).map((x, i) => x.left - r[i].right)) : -1; });
          ok(gap >= 10, `the five places of Post have room at ${w} (${Math.round(gap)} px between the words)`);
        }
        await p5.setViewportSize({ width: 390, height: 844 });
      }
    }
    await p5.locator('#svp .svp-who').click(); await sleep(500);
    await p5.locator('#svp .svp-clist [data-c=""]').click(); await sleep(700);
    ok(await head() === 'All clients / Client logins / menu' && await shown('#ccKasperSearch') === 1, `every client is the first row of the sheet, and brings the search back (${await head()})`);

    // Words typed in a form of an old page stay on the phone until they are saved: never a password.
    await p5.route(/functions\/v1\/client-credentials/, (route) => route.fulfill({ status: 500, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: '{"ok":false,"error":"lab_refused"}' }));
    const login = () => p5.evaluate(() => { document.querySelector('#ccEditClose')?.closest('.cal-import-overlay')?.remove(); _ccOpenEdit(null, 'kasper', 'one'); });
    await login(); await p5.fill('#ccEditHandle', '@typed'); await p5.fill('#ccEditPassword', 'secret-word');
    await p5.click('#ccEditSave'); await sleep(900);
    const refused = await p5.evaluate(() => [document.querySelector('.cal-import-overlay .svp-notsaved')?.innerText || '', document.querySelector('#ccEditSave').textContent, JSON.stringify(localStorage).includes('secret-word')].join(' | '));
    ok(/^Not saved\. [^_]+\| Try again \| false$/.test(refused), `a login the server refused says so in plain words, and its password is not kept (${refused})`);
    await login();
    ok(await p5.evaluate(() => document.querySelector('#ccEditHandle').value === '@typed' && !document.querySelector('#ccEditPassword').value && !!document.querySelector('#ccEditDiscard')), 'the form opened again has the typed words, with Discard');
    await p5.click('#ccEditDiscard'); await sleep(200);
    ok(await p5.evaluate(() => { const v = document.querySelector('#ccEditHandle').value; document.querySelector('#ccEditClose').click(); return v === '' && !svpKept('login', 'new one'); }), 'Discard lets them go');

    await go('workload');
    ok(await shown('#wlView .svp-oldfail, .workload-view .svp-oldfail') === 1 && !await shown('.thumb-wl-header'), 'Workload that did not load says so once, without empty dates over it');
    // The lab has no board, so it gets one that loaded, with one piece of work today.
    // At a weekend its Week opens on the coming work week, so the work of the Week is on that Monday then.
    const board = (week) => p5.evaluate((week) => { const now = wlWorkloadTodayISO(), first = wlDefaultWeekStartISO(now), day = week && first > now ? first : now; wlState.error = null; wlState.loading = false; wlState.planStatus = 'ready'; const work = { id: 'w1', identifier: 'VID-1', title: 'One video', assigneeId: 'e1', assigneeName: 'Editor One', clientName: 'Client One', teamKey: 'VID', teamName: 'Video', dueDate: day, workloadUnits: 1 }; wlState.allActiveSubs = [work]; wlState.calendarByDate = new Map([[day, [work]]]); renderWorkloadAll(); }, week);
    await board(); await sleep(300);
    const agenda = await p5.evaluate(() => { const c = document.querySelector('.thumb-wl-content'), w = document.querySelector('.thumb-wl-week'), a = document.querySelector('.thumb-wl-agenda'), y = () => Math.round(w.getBoundingClientRect().top), row = document.querySelector('.thumb-wl-person').innerText.replace(/\s+/g, ' '), was = y();
      a.insertAdjacentHTML('beforeend', '<div class="lab-tall" style="order:9;flex:none;height:1500px"></div>'); c.scrollTop = 40; const at = [c.scrollTop, y()]; c.scrollTop = 1e6; at.push(y()); a.querySelector('.lab-tall').remove(); c.scrollTop = 0; return { row, was, at }; });
    ok(agenda.at[0] === 40 && agenda.at[1] === agenda.was && agenda.at[2] === agenda.was, `the days of Workload stay under the week while the list goes by (${JSON.stringify(agenda)})`);
    ok(/Editor One 1 planned/.test(agenda.row) && agenda.row.match(/\d+/g).length === 1, 'a person in it has one number, and it says what it counts');
    await p5.evaluate(() => { const w = wlState.allActiveSubs[0]; wlState.allActiveSubs = [w, { ...w, id: 'w2', identifier: 'VID-2', title: 'Later video', dueDate: wlAddDays(w.dueDate, 9), planDate: '' }]; wlPhoneRender(); document.querySelector('.thumb-wl-agenda .thumb-wl-person').click(); }); await sleep(300);
    const mine = () => p5.evaluate(() => [...document.querySelectorAll('.thumb-wl-agenda .thumb-wl-item strong')].map((n) => n.textContent).join()), dayOnly = await mine();
    await p5.evaluate(() => document.querySelector('.thumb-wl-rest')?.click()); await sleep(200);
    ok(dayOnly === 'One video' && await mine() === 'One video,Later video', `a tap on a person's day opens the work of that day, and all other open work is one tap further (${dayOnly} | ${await mine()})`);
    await p5.goBack(); await sleep(500);
    await p5.evaluate(() => document.querySelector('[data-thumb-wl-mode=week]').click()); await board(true); await sleep(400);
    ok(await shown('.wl-week .thumb-wl-person') === 1 && await shown('.thumb-wl-header') === 1, 'a day with work shows who does it, one line each, under the dates');
    const wl = await p5.evaluate(() => { const y = (q) => document.querySelector(q)?.getBoundingClientRect(); return { tabs: y('.thumb-wl-nav')?.top, week: document.querySelector('.thumb-wl-header strong').textContent, boxes: document.querySelectorAll('.workload-day').length, at: document.querySelector('.thumb-wl-content')?.scrollTop }; });
    ok(wl.tabs >= 44 && wl.tabs < 120 && /\d+( [A-Z][a-z]+)? to \d+/.test(wl.week) && !wl.boxes && !wl.at, `the Week of Workload opens from the top, with its tabs and its dates, and no empty boxes (${JSON.stringify(wl)})`);
    await p5.locator('[data-thumb-wl-step="1"]').click(); await sleep(400);
    ok(await p5.evaluate((w) => document.querySelector('.thumb-wl-header strong').textContent !== w, wl.week) && await shown('.thumb-wl-now') === 1, 'its arrow goes a week on, and Today is there to come back');

    await p5.locator('.thumb-wl-now').click(); await sleep(400); await board(true); await p5.evaluate(() => document.querySelector('.wl-week .thumb-wl-person').click()); await sleep(600);
    const tabs = S.ctx.pages().length, link = await p5.evaluate(() => { const a = [...document.querySelectorAll('.workload-popover.open a[target=_blank]')].find((e) => /prod=1/.test(e.href)); a?.click(); return !!a; });
    await sleep(900);
    ok(link && S.ctx.pages().length === tabs && await p5.evaluate(() => currentNav) === 'production', 'a piece of work in the Week opens in place, not in a second app');
    ok(!await p5.evaluate(() => document.querySelectorAll('[onclick*=_prodOpenArchiveRepair]').length), 'SyncLinear on a phone has no button for the office tool');
    const team = await p5.evaluate(() => { _prodOpenTeamScopeMenu({ preventDefault() {}, stopPropagation() {}, currentTarget: document.body, target: document.body }); const n = document.querySelector('.prod-pop'), t = [n?.innerText.replace(/\s+/g, ' '), n?.querySelectorAll('svg[data-n]').length].join(' / '); _prodClearLayer(); return t; });
    ok(team === 'Team All teams Video Graphics / 3', `its sheet for the team has our words and signs (${team})`);

    await go('sample-reviews'); await p5.locator('#sxrView [aria-label="More options"]').filter({ visible: true }).first().click(); await sleep(500);
    const dots = await p5.evaluate(() => [...document.querySelectorAll('#svp > .svp-sheet .svp-row')].map((n) => n.innerText).join(' / '));
    ok(/Copy the link for the client/.test(dots) && !/mode|colours|size|out/i.test(dots) && !await p5.evaluate(() => document.querySelector('dialog[open]')), `the three dots of Samples open a short sheet (${dots})`);
    await p5.goBack(); await sleep(500);
    await p5.evaluate(() => _sxrToggleSelectMode()); await sleep(400); await p5.locator('#sxrView .thumb-tile').first().click(); await sleep(200);
    const pick = await p5.evaluate(() => [sxrState.selected.size, document.querySelector('.cal-select-archive')?.getBoundingClientRect().bottom < innerHeight - 60].join()); await p5.goBack(); await sleep(500);
    ok(pick === '1,true' && await p5.evaluate(() => !sxrState.selectMode && currentNav === 'sample-reviews'), `samples are picked on their small pictures, and Back stops it (${pick})`);

    let dead = true;
    await p5.route(/functions\/v1\/crm-leads/, (route) => route.fulfill({ status: dead ? 500 : 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(dead ? { ok: false } : { ok: true, people: [], due_people: [], calls_passed: [], sends_today: [], sequences: [], n8n: [], sources: [],
      rows: /"ads"/.test(route.request().postData() || route.request().url()) ? [{ id: 'a1', name: 'A Very Long Made Up Name That Goes On', email: 'made.up@example.invalid', calendar: 'One Strategy Call', ad: 'Ad 1', booked_at: '2026-12-20T10:00:00Z', call_at: '2026-12-22T10:00:00Z', status: 'booked', instagram: '', test: false, answers: [] }]
        : /"report"/.test(route.request().postData() || route.request().url()) ? [{ source_id: null, people: 40, form: 30, booked: 20, showed: 10, won: 5 }] : [] }) }));
    await go('leads');
    const leads = () => p5.evaluate(() => ({ fails: document.querySelectorAll('#crmPage [role=alert], .crm-sad').length, asks: /\?/.test(document.querySelector('.crm-home-tiles').textContent), high: [...document.querySelectorAll('.crm-home-tile')].map((b) => Math.round(b.offsetHeight)).join() }));
    const bad = await leads(); dead = false;
    ok(bad.fails === 1 && !bad.asks, `Leads that did not load say so once, without question marks (${JSON.stringify(bad)})`);
    await p5.locator('.crm-sad button').click(); await sleep(1200);
    const good = await leads();
    ok(!good.fails && good.high === bad.high, `Try again fills the same tiles, in the same size (${JSON.stringify(good)})`);
    ok(await p5.evaluate(() => { const n = document.querySelector('.crm-crumbs'); return n.scrollWidth <= n.clientWidth + 4 || n.hasAttribute('data-more-right'); }), 'its sections fit, or fade where they go on');
    const lead = async (tab) => { await p5.evaluate((t) => _crmGo(t), tab); await sleep(900); return p5.evaluate(() => { const m = document.querySelector('#crmPage'); return { words: m.innerText.replace(/\s+/g, ' '), tables: m.querySelectorAll('table').length, wide: [...m.querySelectorAll('.crm-ad *, .crm-src *')].filter((e) => e.getBoundingClientRect().right > innerWidth).length }; }); };
    const ads = await lead('ads'), report = await lead('report');
    ok(/Booked Call with Kasper/.test(ads.words) && /Ad 1, came in/.test(ads.words) && !ads.tables && !ads.wide, 'Ads is one row per person, with the status, the call and the ad, nothing cut');
    ok(/40 people/.test(report.words) && /10 Showed up|Showed up 10/.test(report.words) && /Became a client/.test(report.words) && !report.tables && !report.wide, 'Report is one block per source, all four steps in sight');

    // A review (455), given its posts by hand: the next post hangs beside this one under the finger, a second quick push counts,
    // 'on' goes to the part that still waits before it leaves the post, and the box for a change keeps its width above a keyboard.
    const rv = await p5.evaluate(async () => {
      const base = calState.posts.find((p) => p.name), wait = (ms) => new Promise((r) => setTimeout(r, ms)), part = (key) => ({ key, st: 'wait' });
      const items = [1, 2, 3, 4].map((n) => ({ id: 'rv' + n, post: { ...base, id: 'rv' + n, asset_url: '', caption: 'Words ' + n }, name: 'Post ' + n, parts: [part('graphic'), part('caption')] }));
      const r = window.__rv = svpReview({ look: 'card', auto: false, list: () => items, approve: async () => '', change: async () => '' }); await wait(900);
      const el = r.el, card = () => el.querySelector('.svp-rvc:not([inert])'), x = (n) => n && Math.round(n.getBoundingClientRect().left);
      const fire = (type, at) => card().querySelector('h2').dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: at, clientY: 90, pointerId: 5, pointerType: 'touch', isPrimary: true }));
      const push = async (hold) => { fire('pointerdown', 300); for (const at of [280, 250, 210, 170]) { await wait(16); fire('pointermove', at); } if (hold) return; fire('pointerup', 170); };
      await push(true); const mid = [x(card()), x(el.querySelector('.svp-rvc[inert]')), el.querySelector('.svp-rvc[inert] h2')?.textContent, innerWidth]; fire('pointerup', 170);
      await wait(60); await push(); await wait(700); const two = r.id;
      r.go('rv3', 'caption'); await wait(500); r.next(false); await wait(200);
      return { mid, two, on: [r.id, r.part], cards: el.querySelectorAll('.svp-rvc').length };
    });
    ok(rv.mid[0] < -60 && rv.mid[2] === 'Post 2' && Math.abs(rv.mid[1] - rv.mid[0] - rv.mid[3] - 4) < 2, `the next post is there under the finger (${JSON.stringify(rv.mid)})`);
    ok(rv.two === 'rv3' && rv.cards === 1, `two quick pushes go two posts on (${rv.two}, ${rv.cards})`);
    ok(rv.on.join() === 'rv3,graphic', `on: the part that still waits comes first (${rv.on})`);
    // A post that just came: Approve waits until it was seen, a tap on the other button opens its box at once.
    await p5.evaluate(() => { __rv.go('rv4', 'graphic'); }); await sleep(450);
    const ask = await p5.evaluate(() => { const r = document.querySelector('#svp .svp-rvc:not([inert]) [data-r=no]').getBoundingClientRect(); __rv.next(false); __rv.go('rv4', 'graphic'); return [r.left + r.width / 2, r.top + r.height / 2]; });
    await sleep(430); await p5.mouse.click(...ask); await sleep(400);
    ok(await p5.evaluate(() => !!document.querySelector('#svp .svp-askc')), 'a change can be asked for as soon as the post is there');
    await p5.goBack(); await sleep(500);
    await p5.evaluate(() => { __rv.ask(); }); await p5.setViewportSize({ width: 390, height: 360 }); await sleep(500);
    const box = await p5.evaluate(() => document.querySelector('#svp .svp-askc textarea').offsetWidth); await p5.setViewportSize({ width: 390, height: 844 });
    ok(box > 300, `the box for a change stays wide above a keyboard (${box})`);
    await p5.goBack(); await sleep(400); await p5.goBack(); await sleep(400);
    // Its film: a tap on it stops it, the next one plays on. Started without sound only (Safari after a reload): it says so, and
    // the big button is not over a running film. While it plays the time bar stands beside Notes, never over it.
    const clip = fs.readFileSync(path.join(__dirname, 'fixtures', 'frameio-viewer-clip-vertical.webm')), open = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    let noFile = false; await p5.route('https://film.example/**', (r) => r.fulfill(noFile ? { status: 403, headers: open, body: '' } : { status: 200, contentType: 'video/webm', headers: open, body: clip }));
    await p5.route(/functions\/v1\/frameio-view/, (r) => { const part = JSON.parse(r.request().postData() || '{}').part; return r.fulfill({ status: 200, contentType: 'application/json', headers: open, body: JSON.stringify(part === 'comments' ? { ok: true, comments: [] } : { ok: true, video: { url: 'https://film.example/a.webm', renditions: { high_quality: 'https://film.example/a.webm' }, expires_at: new Date(Date.now() + 36e5).toISOString() } }) }); });
    const film = () => p5.evaluate(() => { const c = document.querySelector('#svp .svp-rvc:not([inert])'), v = c.querySelector('video'); return { runs: !!v && !v.paused, muted: !!v?.muted, button: c.querySelector('.svp-rvp').getAttribute('aria-label'), at: v ? +v.currentTime.toFixed(2) : -1 }; });
    const tapFilm = async () => { await p5.touchscreen?.tap(195, 260).catch(() => p5.mouse.click(195, 260)); await sleep(700); };
    await p5.evaluate(() => {
      const real = window.__play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { return this.muted ? real.call(this) : Promise.reject(new DOMException('no', 'NotAllowedError')); };
      const base = calState.posts.find((p) => p.name), items = [1, 2, 3].map((n) => ({ id: 'rf' + n, post: { ...base, id: 'rf' + n, asset_url: 'https://f.io/fixture-' + n }, name: 'Post ' + n, parts: [{ key: 'video', st: 'wait' }] }));
      window.__rv = svpReview({ list: () => items, notes() {}, more() {}, approve: async () => '', change: async () => '' });
    });
    await p5.waitForFunction(() => document.querySelector('#svp .svp-rvc:not([inert]) video')?.currentTime > .2, null, { timeout: 15000 }).catch(() => {}); await sleep(300);
    const quiet = await film(), said = await p5.evaluate(() => [...document.querySelectorAll('.sv-toast')].map((n) => n.innerText).join(' '));
    ok(quiet.runs && quiet.muted && quiet.button === 'Pause' && /without sound/.test(said), `a film that may only start without sound runs, and says so (${JSON.stringify(quiet)}, ${said.replace(/\s+/g, ' ')})`);
    // The bar takes a moment to go to its place; a slow machine is given the time, the place itself is checked below.
    await p5.waitForFunction(() => document.querySelector('#svp .svp-rvc:not([inert])')?.classList.contains('is-clear'), null, { timeout: 8000 }).catch(() => {}); await sleep(900);
    const bars = await p5.evaluate(() => { const c = document.querySelector('#svp .svp-rvc:not([inert])'), q = (s) => c.querySelector(s).getBoundingClientRect(), n = q('.svp-rvi'); return { clear: c.classList.contains('is-clear'), gap: Math.round(n.left - q('.svp-scrub').right), notes: document.elementFromPoint(q('[data-r=notes]').left + 20, n.top + 20)?.closest('button')?.dataset.r }; });
    ok(bars.clear && bars.gap >= 0 && bars.notes === 'notes', `while it plays Notes is where it was, the time bar beside it (${JSON.stringify(bars)})`);
    await tapFilm(); const off = await film(); await sleep(400); const still = await film(); await tapFilm(); const on = await film();
    ok(!off.runs && off.button === 'Play' && still.at === off.at && on.runs && on.at > off.at, `a tap on the film stops it and the next one plays on (${JSON.stringify([off, still, on])})`);
    const back = await p5.evaluate(async () => { const wait = (ms) => new Promise((r) => setTimeout(r, ms)); __rv.go('rf2'); await wait(400); const undo = __rv.drop('rf2'); await wait(400); undo(true); await wait(400); HTMLMediaElement.prototype.play = window.__play; return document.querySelector('#svp .svp-rvc:not([inert]) .svp-rvo').textContent + ' ' + __rv.id; });
    ok(back === '2 of 3 rf2', `a post that is closed and taken back has its old place (${back})`);
    await p5.goBack(); await sleep(400);
    // A film whose file is refused, twice (its address is asked again once by itself): said, with the way out, and Try again plays it.
    noFile = true;
    await p5.evaluate(() => { const base = calState.posts.find((p) => p.name); window.__rv = svpReview({ auto: false, list: () => [{ id: 'rf9', post: { ...base, id: 'rf9', asset_url: 'https://f.io/fixture-9' }, name: 'Post 9', parts: [{ key: 'video', st: 'wait' }] }], approve: async () => '', change: async () => '' }); });
    await sleep(900); await tapFilm();
    const no = await p5.waitForFunction(() => /The video did not open\s+Try again\s+Open the link/.test([...document.querySelectorAll('.sv-toast')].map((n) => n.innerText).join(' ')), null, { timeout: 8000 }).then(() => true, () => false);
    ok(no, 'a film whose file is refused says so, with Try again and Open the link');
    noFile = false; await p5.locator('.sv-toast button', { hasText: 'Try again' }).click({ timeout: 3000 }).catch(() => {});
    ok(await p5.waitForFunction(() => { const v = document.querySelector('#svp .svp-rvc:not([inert]) video'); return v && !v.paused && v.currentTime > .2; }, null, { timeout: 8000 }).then(() => true, () => false), 'Try again plays it when the file is there');
    await p5.goBack(); await sleep(400);
    // A side board is the old page with its own buttons at the bottom: the bar of places stays away from them.
    const bar = () => p5.evaluate(() => getComputedStyle(document.querySelector('#svp .svp-bar')).display);
    const was = await bar(); await p5.evaluate(() => { window.__svAlfredBoard = true; navTo('home'); navTo('kasper'); }); await sleep(900);
    ok(was !== 'none' && await bar() === 'none', `a side board has no bar of places over its buttons (${was}, ${await bar()})`);
    const high = await p5.evaluate(() => { document.documentElement.classList.add('sv-rs-kasper'); showToast('Video approved.', { actionLabel: 'Undo', onAction() {} }); return document.querySelector('.sv-toast').offsetHeight; });
    ok(high < 120, `its message is a line, not the whole screen (${high})`);
    await p5.close();
  }

  // What follows a finger (svpHang, 410). points: [x, y, ms after the one before].
  if (here(1)) {
    const p6 = await at(390, 844, 'new');
    await p6.waitForFunction(() => document.querySelector('#svp .svp-card .svp-name'), null, { timeout: 15000 }).catch(() => {});
    await p6.evaluate((p) => svpCalShow(p), pid); await sleep(400);
    const finger = (...points) => p6.evaluate(async (points) => {
      let [x, y] = points[0]; const el = document.elementFromPoint(x, y);
      const say = (touch, pointer, end) => {
        const o = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y }, one = [{ identifier: 1, target: el, clientX: x, clientY: y }];
        el.dispatchEvent(new PointerEvent(pointer, { ...o, pointerId: 1, pointerType: 'touch', isPrimary: true }));
        el.dispatchEvent(Object.assign(new Event(touch, o), { touches: end ? [] : one, targetTouches: end ? [] : one, changedTouches: one }));
      };
      say('touchstart', 'pointerdown');
      for (const [tx, ty, ms] of points.slice(1)) { const sx = x, sy = y, n = Math.max(1, Math.round(ms / 16)); for (let i = 1; i <= n; i++) { await new Promise((r) => setTimeout(r, 16)); x = sx + (tx - sx) * i / n; y = sy + (ty - sy) * i / n; say('touchmove', 'pointermove'); } }
      say('touchend', 'pointerup', true);
    }, points);
    const layers6 = () => p6.evaluate(() => window.svpStep.size());
    const top = () => p6.evaluate(() => document.querySelector('#svp .svp-sheet')?.getBoundingClientRect().top ?? null), left = (q) => p6.evaluate((q) => Math.round(document.querySelector(q)?.getBoundingClientRect().left ?? -999), q);
    await p6.locator(`#svp .svp-card[data-id="${pid}"] [data-part=caption]`).click(); await sleep(600);
    const y = await top() + 14;
    await finger([195, y], [195, y + 200, 240], [195, y + 110, 64]); await sleep(500);
    ok(Math.abs(await top() + 14 - y) < 1, `a sheet pulled far down and thrown back up stays (${await top()})`);
    // Its first place under a second finger: where the first one left it, not at its end.
    await finger([195, y], [195, y + 90, 300]); const mid = await top() + 14; await finger([195, mid], [195, mid + 1, 160]); const held = await top() + 14;
    ok(held > y + 8, `on its way back it can be taken hold of where it is (${Math.round(mid - y)}, ${Math.round(held - y)} px down)`);
    await sleep(500); await finger([195, y], [195, y + 60, 64]); await sleep(500);
    ok(await top() === null, 'a short quick flick closes it');
    await p6.locator('#svp [data-svp=menu]').first().click(); await sleep(500);
    await p6.evaluate(() => document.querySelector('#svp .svp-mscrim').click()); await sleep(70);
    await finger([5, 300], [190, 300, 130]); await sleep(600);
    ok(await left('#svp .svp-menu') === 0 && await left('#svp .svp-main') > 200, `the menu pulled again while it closes opens whole, the page at its edge (${await left('#svp .svp-menu')}, ${await left('#svp .svp-main')})`);
    await p6.goBack(); await sleep(500);
    // One finger is followed, the one that began, and its end is heard wherever it lifts.
    const down = () => p6.evaluate(() => {
      const el = document.querySelector('#svp .svp-sheet .svp-grab') || document.querySelector('#svp .svp-menu'), b = el.getBoundingClientRect(), x = b.x + Math.min(200, b.width / 2), y = b.y + Math.min(400, b.height / 2);
      const say = (kind, dx, dy, id) => { const o = { bubbles: true, cancelable: true, composed: true, clientX: x + dx, clientY: y + dy, pointerId: id, pointerType: 'touch', isPrimary: id === 1 }; el.dispatchEvent(new PointerEvent('pointer' + kind, o)); };
      window.svpTestSay = say; say('down', 0, 0, 1);
    }), move = (...a) => p6.evaluate((a) => window.svpTestSay(...a), a);
    await p6.locator(`#svp .svp-card[data-id="${pid}"] [data-part=caption]`).click(); await sleep(600);
    await down(); for (const n of [12, 30, 50]) { await move('move', 0, n, 1); await sleep(20); }
    const one = await top(); await move('down', 0, 200, 2); await move('move', 0, 230, 2); const two = await top(); await move('up', 0, 230, 2); await sleep(450);
    ok(one > y - 14 + 20 && two === one && await top() === one, `a second finger moves nothing and closes nothing (${one}, ${two}, ${await top()})`);
    await move('up', 0, 50, 1); await sleep(100); if (await top() !== null) await p6.goBack(); await sleep(500);
    await p6.evaluate(async () => {
      const b = document.querySelector('#svp .svp-card .svp-name').getBoundingClientRect(), y = b.y + b.height / 2, el = document.elementFromPoint(60, y), box = document.createElement('i'); el.append(box);
      const say = (kind, x) => { const one = [{ identifier: 4, target: box, clientX: x, clientY: y }]; box.dispatchEvent(Object.assign(new Event(kind, { bubbles: true, cancelable: true }), { touches: kind === 'touchend' ? [] : one, changedTouches: one })); };
      // Not over the strip: its cards go sideways themselves.
      document.querySelector('#svp .svp-top').append(box);
      say('touchstart', 40); say('touchmove', 60); say('touchmove', 90); box.remove(); await new Promise((r) => setTimeout(r, 40)); say('touchmove', 260); say('touchend', 260);
    }); await sleep(600);
    ok(await left('#svp .svp-menu') === 0 && await layers6() === 1, `what the finger touched is taken away: the menu still follows it and opens whole (${await left('#svp .svp-menu')})`);
    await down(); for (const n of [-12, -40, -90]) { await move('move', n, 0, 1); await sleep(20); }
    await p6.goBack(); await sleep(30); await move('move', -95, 0, 1); await move('up', -95, 0, 1); await sleep(600);
    ok(await left('#svp .svp-menu') === -999 && await left('#svp .svp-main') === 0 && !await layers6(), `Back while a finger pushes the menu: it goes, and nothing stays behind (${await left('#svp .svp-main')})`);
    await p6.locator('#svp [data-tab=month]').click(); await sleep(600);
    const month = () => p6.evaluate(() => calState.posts && document.querySelector('#svp .svp-calmonth .svp-mw-grid').dataset.at), on = (iso, n) => { const [a, b] = iso.split('-').map(Number), d = new Date(Date.UTC(a, b - 1 + n, 1)); return d.toISOString().slice(0, 10); };
    const was = await month();
    await finger([320, 300], [200, 300, 120]); await sleep(40); await finger([320, 300], [200, 300, 120]); await sleep(600);
    ok(await month() === on(was, 2), `two quick pushes go two months on (${was}, ${await month()})`);
    // A day that is held is the day that is shown, with its posts ticked.
    const kept = await p6.evaluate(async (p) => {
      const day = String(svpPost(p).scheduled_date).slice(0, 10), of = (q) => document.querySelector(`#svp .svp-calmonth .svp-mw-grid:not(.is-side) .svp-mw-day${q}`), wait = (ms) => new Promise((r) => setTimeout(r, ms));
      svpMonthDay(day); await wait(300); of(':not(.has)').click(); await wait(300);        // an empty day is shown
      const to = of(`[data-d="${day}"]`), other = !to.classList.contains('is-sel');
      const b = to.getBoundingClientRect(), o = { bubbles: true, cancelable: true, isPrimary: true, pointerType: 'touch', pointerId: 7, clientX: b.x + 20, clientY: b.y + 20 };
      to.dispatchEvent(new PointerEvent('pointerdown', o)); await new Promise((r) => setTimeout(r, 600)); to.dispatchEvent(new PointerEvent('pointerup', o));
      return [day, document.querySelector('#svp .svp-mw-day.is-sel')?.dataset.d, document.querySelectorAll('#svp .svp-calmonth .svp-mw-row.is-picked').length, calState.selected.size, other];
    }, pid);
    ok(kept[4] && kept[0] === kept[1] && kept[2] > 0 && kept[2] === kept[3], `a held day opens below with its posts ticked (${kept})`);
    await p6.goBack(); await sleep(500);
    // Movement that must not be there: a post on the finger that pulses, a page that fades in over nothing, a double tap that opens what lay under.
    await p6.evaluate(() => { document.querySelector('#svp [data-tab=sheet]').click(); }); await sleep(500);
    await p6.evaluate((p) => { svpCalShow(p); svpOpen(p); }, pid); await sleep(900);
    const [solid] = await Promise.all([p6.evaluate(async () => { const e = document.querySelector('#svp .svp-open'), all = new Set(); let hung = 0; for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 16)); hung = Math.max(hung, e.querySelector('.svp-media').getBoundingClientRect().top); all.add(getComputedStyle(e).opacity + ' ' + getComputedStyle(e).animationName); } return [hung > 20, [...all].join('|')]; }), finger([195, 200], [195, 260, 160], [195, 262, 700], [195, 205, 160])]);
    ok(solid.join() === 'true,1 none', `the picture of a post on the finger stays solid (${solid})`);
    await sleep(500); if (await layers6()) await p6.goBack(); await sleep(700);
    const shown = await p6.evaluate(async () => { const all = []; for (const t of ['month', 'week', 'sheet']) { document.querySelector(`#svp [data-tab=${t}]`).click(); await new Promise((r) => requestAnimationFrame(r)); const e = document.querySelector('#svp .svp-cal' + t); all.push(e.hidden ? 'hidden' : getComputedStyle(e).opacity); await new Promise((r) => setTimeout(r, 300)); } return all.join(); });
    ok(shown === '1,1,1', `another tab stands there whole from its first picture, no white in between (${shown})`);
    await p6.evaluate((p) => svpCalShow(p), pid); await sleep(500);
    await p6.locator(`#svp .svp-card[data-id="${pid}"] [data-part=caption]`).click(); await sleep(700);
    const open6 = await layers6();
    await p6.mouse.click(195, 90); await sleep(300); await p6.mouse.click(195, 90); await sleep(700);
    const tab6 = await p6.evaluate(() => _svpCal.tab);
    ok(open6 === 1 && await layers6() === 0 && tab6 === 'sheet', `a second tap beside a sheet that just closed opens nothing (${[open6, tab6]})`);
    // The same however late the box closes (a day closes its sheet after 130 ms), and for a box of the old app.
    const twice = async (sel, n = 0, gap = 420) => { const b = await p6.locator(sel).nth(n).boundingBox(), x = b.x + b.width / 2, y = b.y + Math.min(b.height / 2, 34); await p6.mouse.click(x, y); await sleep(gap); await p6.mouse.click(x, y); await sleep(700); };
    // A post opens with its panel down; a tap on the panel's grip brings it up.
    const openUp = async (p, id) => { await p.evaluate((x) => svpOpen(x), id); await sleep(800); await p.locator('#svp .svp-open .svp-panel > .svp-grab').click(); await sleep(700); };
    await openUp(p6, pid);
    await p6.locator('#svp .svp-open [data-a=day]').click(); await sleep(700);
    await twice('#svp .svp-sheet [data-d]', 10);
    ok(await layers6() === 1, 'a day tapped twice closes its sheet and opens nothing on the post under it');
    // The other way round: what came up under the finger saves at once, so the second half of a double tap chooses nothing there, nor in a question that took the place of the rows.
    const day6 = () => p6.evaluate((p) => { const q = svpPost(p); return [q.scheduled_date, q.video_status, q.caption_status].join(); }, pid), day0 = await day6(), stay6 = [];
    for (const a of ['[data-part=video]', '[data-part=caption]', '[data-a=day]']) { await twice('#svp .svp-open ' + a, 0, 370); stay6.push(await layers6()); await p6.goBack(); await sleep(600); }
    ok(stay6.join() === '2,2,2' && await day6() === day0, `a status bar or the day tapped twice opens its sheet and chooses nothing (${stay6})`);
    // A tap that is meant counts at the beat of a quick thumb (450 ms): the row over the finger, a header button after Back, the next bar after a choice.
    const beat = async (...steps) => { for (const [i, s] of steps.entries()) { if (i) await sleep(450); const b = typeof s === 'string' ? await p6.locator(s).last().boundingBox() : await s(); await p6.mouse.click(b.x + b.width / 2, b.y + b.height / 2); } await sleep(700); return p6.evaluate(() => [...document.querySelectorAll('#svp > :is(.svp-sheet, .svp-page, .svp-open)')].filter((e) => e.dataset.gone === undefined).map((e) => e.getAttribute('aria-label') || '').slice(-1)[0] || ''); };
    const same = '#svp .svp-sheet:not([data-gone]) .svp-pick [aria-pressed=true]';
    await beat('#svp .svp-open [data-part=caption]', same);
    ok(await layers6() === 1, 'a row of the sheet that came up over the finger takes the next tap');
    const find = await beat('#svp .svp-open [data-svp=back]', '#svp .svp-top [data-svp=search]');
    ok(await layers6() === 1 && /search/i.test(find), `after Back a button of the header takes the next tap (${find})`);
    await p6.goBack(); await sleep(700); await p6.evaluate((p) => svpCalShow(p), pid); await sleep(500);
    const card6 = `#svp .svp-card[data-id="${pid}"] `, next6 = await beat(card6 + '[data-part=video]', same, card6 + '[data-part=caption]');
    ok(await layers6() === 1 && /^Caption/.test(next6), `after a choice the next bar takes the next tap (${next6})`);
    await p6.goBack(); await sleep(600); await openUp(p6, pid);
    // What a finger came to close may close by itself on the way: the pull is over then. The post stays, and so does the place.
    const late = () => p6.evaluate(async () => {
      const rim = document.getElementById('svpRim'), say = (type, x, end) => { const one = [{ identifier: 1, target: rim, clientX: x, clientY: 300 }]; rim.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches: end ? [] : one, targetTouches: end ? [] : one, changedTouches: one })); }, wait = (ms) => new Promise((r) => setTimeout(r, ms)), n = history.length;
      say('touchstart', 6); for (let i = 1; i <= 10; i++) { if (i === 4) document.querySelector('#svp .svp-scrim:not([data-gone])').click(); say('touchmove', 6 + 20 * i); await wait(16); }
      say('touchend', 206, true); await wait(900);
      return [svpStep.size(), svpHere(), document.querySelectorAll('#svp .svp-menu').length, n === history.length].join();
    });
    await p6.locator('#svp .svp-open [data-a=day]').click(); await sleep(700);
    const kept1 = await late();
    ok(kept1 === '1,calendar,0,true', `a sheet that closes during a pull from the edge does not take the post with it (${kept1})`);
    await p6.goBack(); await sleep(700);
    await p6.evaluate((p) => svpCalShow(p), pid); await sleep(500);
    await p6.locator(`#svp .svp-card[data-id="${pid}"] [data-part=caption]`).click(); await sleep(700);
    const kept2 = await late();
    ok(kept2 === '0,calendar,0,true', `nor does it leave the place (${kept2})`);
    await p6.evaluate(() => svpBack()); await sleep(400);
    ok(await p6.evaluate(() => svpHere()).catch(() => 'left') === 'calendar', 'closing with nothing open does nothing');
    await p6.evaluate(() => _arxOpen('cal')); await sleep(700);
    await twice('#arxOverlay', 0, 280);
    ok(await layers6() === 0 && await p6.evaluate(() => svpStep.size() === 0 && !document.getElementById('arxOverlay')), 'the Archived sheet tapped twice beside it closes, and opens nothing');
    // Another client is a step of its own: Back is the client before, on the same page.
    const back = await p6.evaluate(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms)), was = calState.client, root = document.querySelector('#svp [data-v=calendar]'), next = getClientRoster().find((n) => _svCanon(n) !== was && calClientSlug(n) !== calClientSlug(was));
      svpPickClient(next); await wait(900); const there = calState.client; history.back(); await wait(900);
      return [there !== was, calState.client === was, svSharedClientGet() === was, root.isConnected && !root.hidden];
    });
    ok(back.join() === 'true,true,true,true', `Back after a change of client is the client before, the page stays (${back})`);
    // The first drawing names the client in the address, not the one that was open last; nothing when this phone does not know it.
    const named = await p6.evaluate(() => {
      const was = calState.client, at = location.pathname, next = svRecentClients().find((n) => calClientSlug(n) !== calClientSlug(was)), who = (slug) => { history.replaceState(history.state, '', '/calendar/' + slug); return svpEarly.who(); };
      const out = [who(calClientSlug(next)) === next, who('nobodyhere') === '', who(calClientSlug(was)) === was]; history.replaceState(history.state, '', at); return out.join();
    });
    ok(named === 'true,true,true', `the first drawing names the client in the address (${named})`);
    const codes = await p6.evaluate(() => ['write_conflict', 'identity_repair_required', 'authority_unavailable', 'some_new_code'].map((c) => svpPlain('Not saved: your video decision did not go through. ' + c + ' Reload the card and decide again.')));
    ok(codes.every((x) => x && !/_|Reload the card/.test(x)), `Kasper reads no program codes (${codes.join(' / ')})`);
    // A sheet that a row of the menu opened, and the left edge pulled while the menu still slides away under it.
    await p6.evaluate(() => { document.querySelector('#svp .svp-me').click(); }); await sleep(700);
    await p6.evaluate(() => { svpStep.leave(() => svpCalSettings(calState.client)); }); await sleep(70);
    await finger([14, 360], [40, 360, 80]); await sleep(700);
    ok(await p6.evaluate(() => svpStep.size() === 1 && !document.querySelector('#svp .svp-menu') && !document.querySelector('#svp .svp-calset').inert), 'a menu that slides away is not pulled back over the sheet it opened');
    while (await layers6()) { await p6.goBack(); await sleep(500); }
    await p6.waitForFunction(() => document.querySelector('#svp .svp-card .svp-name'), null, { timeout: 15000 }).catch(() => {}); await p6.evaluate(() => { document.querySelector('#svp [data-tab=month]').click(); }); await sleep(700);
    await p6.emulateMedia({ reducedMotion: 'reduce' }); await sleep(100);
    const [far] = await Promise.all([p6.evaluate(async () => { const g = document.querySelector('#svp .svp-calmonth .svp-mw-grid'); let far = 0; /* while the finger is down */ for (let i = 0; i < 14 && g.isConnected; i++) { far = Math.min(far, g.getBoundingClientRect().left); await new Promise((r) => requestAnimationFrame(r)); } return far; }), finger([320, 300], [200, 300, 300])]);
    ok(far < -30 && far > -130, `with reduced motion the month still follows the finger (${Math.round(far)} px)`);
    await p6.close();
  }

  // A manager's day.
  if (here(1)) {
    const p7 = await at(390, 844, 'new');
    await p7.waitForFunction(() => document.querySelector('#svp .svp-card .svp-name'), null, { timeout: 15000 }).catch(() => {});
    const sheets = () => p7.evaluate(() => document.querySelectorAll('#svp .svp-sheet').length);
    await p7.locator('#svp [data-svp=menu]').first().click(); await sleep(500);
    await p7.locator('#svp [data-m=links]').click(); await sleep(500);
    await p7.locator('#svp .svp-sheet [data-a=several]').click(); await sleep(900);
    const sel = await p7.evaluate(() => ({ on: !!calState.selectMode, menu: document.querySelector('#svp .svp-menu')?.getBoundingClientRect().right > 0 && !!document.querySelector('#svp .svp-mscrim')?.getClientRects().length }));
    ok(sel.on && !sel.menu && !await sheets(), `Select posts in the menu closes the menu and its sheet (${JSON.stringify(sel)})`);
    await p7.goBack(); await sleep(500);
    await p7.evaluate(() => _calOpenCaptionPromptModal()); await sleep(900);
    const words = await p7.evaluate(() => document.getElementById('calPromptModal').innerText);
    ok(/Prompt for captions/.test(words) && !/\u2014|card/.test(words), 'the prompt of a client says it our way, without "card" or a long dash');
    const foot = await p7.evaluate(() => { const b = document.getElementById('calPromptSaveBtn').getBoundingClientRect(), x = document.querySelector('#calPromptModal .cal-prompt-close').getBoundingClientRect(); return [b.height, x.width, x.height].map(Math.round).join(' '); });
    ok(foot === '46 44 44', `its buttons are those of every sheet (${foot})`);
    await p7.goBack(); await sleep(500);
    ok(!await p7.evaluate(() => document.getElementById('calPromptOverlay')?.classList.contains('open')), 'Back closes the prompt');
  }
  // One look.
  if (here(2)) {
    const p7 = await at(390, 664, 'new'), pid = await p7.locator('#svp .svp-card').first().getAttribute('data-id');
    const say = (words) => p7.evaluate(async (words) => { svpSay(words); await new Promise((r) => setTimeout(r, 350)); const box = document.querySelector('body > .sv-toast'), foot = document.querySelector('#svp > .svp-sheet:last-of-type, #svp > .svp-page > .svp-foot'); return [Math.round(foot.getBoundingClientRect().top - box.getBoundingClientRect().bottom), box.querySelector('.sv-toast-msg').textContent]; }, words);
    await p7.evaluate((id) => svpText(id), pid); await sleep(700);
    const page = await say('No internet. Not saved yet.');
    ok(page[0] >= 0 && page[0] < 20 && page[1] === 'No internet. Not saved yet', `on the page of a caption a small message stands just above the words at its foot (${page.join(', ')})`);
    await p7.goBack(); await sleep(700);
    await p7.evaluate((id) => svpPostMore(id), pid); await sleep(700);
    const more = await p7.evaluate(() => { const el = document.querySelector('#svp .svp-moresheet'), all = [...el.querySelectorAll('.svp-tiles svg, .svp-row > svg')].map((x) => x.dataset.n), last = el.querySelector('[data-a=archive]').getBoundingClientRect(); return { twice: all.filter((n, i) => all.indexOf(n) !== i), n: all.length, last: Math.round(el.getBoundingClientRect().bottom - last.bottom), side: Math.round(el.querySelector('.svp-row > svg').getBoundingClientRect().left - el.getBoundingClientRect().left) }; });
    ok(more.n > 7 && !more.twice.length && more.last >= 0, `everything of More is in sight, each with a sign of its own (${more.n}, twice: ${more.twice.join(' ') || 'none'}, ${more.last} px under Archive)`);
    const dots = await p7.evaluate(() => { const all = [...document.querySelectorAll('#svp .svp-colors [data-color]')].map((b) => b.getBoundingClientRect()); return [Math.min(...all.map((r) => r.width)), Math.min(...all.slice(1).map((r, i) => r.left - all[i].left)), Math.min(...all.map((r) => r.height))].join(); });
    ok(dots === '44,44,44', `each colour has 44 px of its own for the finger (${dots})`);
    const sheet = await say('Saved');
    ok(sheet[0] >= 0 && sheet[0] < 20, `with a sheet open it stands just above the sheet (${sheet[0]} px)`);
    await p7.locator('#svp .svp-moresheet [data-a=archive]').click(); await sleep(600);
    const ask = await p7.evaluate(() => [...document.querySelectorAll('#svp .svp-sheet:last-of-type .svp-ask button')].map((b) => [b.offsetHeight, getComputedStyle(b).borderRadius, b.textContent].join(' ')).join(', '));
    ok(ask === '46 14px Archive, 46 14px Not now' && !await p7.locator('#confirmOverlay.active').count(), `the app's question about the archive stands in our own sheet (${ask})`);
    await p7.goBack(); await sleep(500);
    await p7.evaluate(() => svpPlaces()); await sleep(600);
    const side = await p7.evaluate(() => Math.round(document.querySelector('#svp .svp-places .svp-row > svg').getBoundingClientRect().left));
    ok(side === 18 && more.side === 18, `a page and a sheet begin at the same side margin (${side}, ${more.side})`);
    await p7.goBack(); await sleep(500);
    await p7.locator('#svp .svp-tabs button', { hasText: 'Month' }).click(); await sleep(700);
    const grid = await p7.evaluate(() => { const d = document.querySelectorAll('#svp .svp-mw-grid .svp-mw-day'), g = document.querySelector('#svp .svp-mw-grid').getBoundingClientRect(), s = getComputedStyle(document.querySelector('#svp .svp-mw-grid')); return [g.left + parseFloat(s.paddingLeft) + 2, innerWidth - g.right + parseFloat(s.paddingRight) + 2, Math.min(...[...d].map((x) => x.offsetWidth)) >= 44].join(' '); });
    ok(grid === '18 18 true', `the pictures of the month end on the line of its title (${grid})`);
    const words = await p7.evaluate(() => { const y = new Date().getFullYear(); return _calDayWords(y + '-06-15'); });
    ok(/^[A-Z][a-z]{2} 15 Jun$/.test(words), `a day in a message has no comma, on an iPhone too (${words})`);
    await p7.close();
  }

  // The manager's review keeps what she typed, and never says sent when it was not.
  if (here(2)) {
    const p8 = await at(390, 844, 'new'), box = '#svp .svp-askc textarea', no = '#svp .svp-rvc:not([inert]) [data-r=no]';
    await p8.evaluate(() => { const p = calState.posts[0]; p.video_status = 'For SMM Approval'; p.asset_url ||= 'https://example.com/v.mp4'; svpSmmReview(p.id, 'video'); }); await sleep(1500);
    await p8.locator(no).click(); await sleep(700);
    await p8.locator(box).first().fill('Shorter start please'); await sleep(200);
    await p8.goBack(); await sleep(700);
    ok(!await p8.locator(box).count() || !await p8.locator(box).first().isVisible(), 'Back closes the box for a change');
    await p8.locator(no).click(); await sleep(700);
    ok(await p8.locator(box).first().inputValue() === 'Shorter start please', 'words typed in the review stand in the box again');
    ok(await p8.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('sv-phone-review-words'))).every((k) => k.startsWith(_writeUiPrincipalKey() + '|'))), 'kept for the person who typed them');
    await p8.goBack(); await sleep(700);
    const said = await p8.evaluate(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms)), was = calState.client, posts = calState.posts; let sent = 0;
      _calReadFreshCardStamp = async () => { await wait(700); return null; }; svCalReviewApproveKeeping = () => { sent++; };
      document.querySelector('#svp .svp-rvc:not([inert]) [data-r=yes]').click(); await wait(300);
      calState.client = 'Another client'; calState.posts = []; await wait(1400);
      const out = [sent, document.querySelector('.sv-toast-msg')?.textContent, Object.values(JSON.parse(localStorage.getItem('sv-phone-smm-out') || '{}')).filter((e) => e.left).length];
      calState.client = was; calState.posts = posts; return out;
    });
    ok(said[0] === 0 && /not sent/.test(said[1]) && said[2] === 1, `another client opened before the check came back: nothing goes out, and she is told (${said.join(', ')})`);
    await p8.close();
  }
  if (here(2)) {
    const p8 = await at(390, 844, 'new');
    await p8.evaluate(() => { const p = calState.posts[0]; p.video_status = 'For SMM Approval'; p.asset_url ||= 'https://example.com/v.mp4'; svpSmmReview(p.id, 'video'); }); await sleep(1500);
    // Slow line, the words arrive and the status is refused: that message stays, with its question, and is not replaced by "not saved".
    const half = await p8.evaluate(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms)), S = _calReviewState, p = calState.posts.find((x) => svpOne('#svp .svp-rvc:not([inert])').dataset.id === String(x.id)), k = p.id + '|video', stamp = _calReadFreshCardStamp, ask = window._calReviewRequestTweak, was = p.video_status;
      _calReadFreshCardStamp = async () => ({ video_status: was }); hideToast();
      window._calReviewRequestTweak = () => { S.saving[k] = true; setTimeout(() => { p.video_comments = [{ id: 'slow1', author: 'Lab', role: 'smm', is_tweak: true, audience: 'internal', round: 1, body: 'Slow words', created_at: new Date().toISOString() }]; S.errors[k] = 'This card changed'; S.saving[k] = false; }, 1500); };
      document.querySelector('#svp .svp-rvc:not([inert]) [data-r=no]').click(); await wait(700);
      const ta = document.querySelector('#svp .svp-askc textarea'); ta.value = 'Slow words'; ta.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#svp .svp-askc .svp-main1').click(); await wait(3200);
      const said = document.querySelector('.sv-toast-msg')?.textContent, note = Object.keys(JSON.parse(localStorage.getItem('sv-phone-smm-out') || '{}')).includes(_writeUiPrincipalKey() + '|' + k);
      document.querySelector('.sv-toast-action')?.click(); await wait(700);
      const out = [said, note, [...document.querySelectorAll('#svp .svp-ask .svp-main1')].some((b) => /Set to Tweaks Needed/.test(b.textContent))];
      _calReadFreshCardStamp = stamp; window._calReviewRequestTweak = ask; localStorage.removeItem('sv-phone-smm-out'); return out;
    });
    ok(/half saved/.test(half[0]) && half[1] && half[2], `on a slow line a half saved change says so, and its button asks for Tweaks Needed (${half.join(', ')})`);
    await p8.close();
  }

  // An answer of hers that was cut off: told when the client opens again, also when the phone's file comes after the posts, one after the other.
  if (here(2)) {
    const p8 = await at(390, 844, 'new'), id = await p8.evaluate(() => calState.posts.find((p) => p.name).id), now = Date.now(), was = { ...S.card(id) }, body = 'Half of this change';
    S.setCardField(id, { video_status: 'For SMM Approval', graphic_status: 'For SMM Approval', video_tweaks: JSON.stringify([{ id: 'half1', author: 'Lab', role: 'smm', is_tweak: true, audience: 'internal', round: 1, body, created_at: new Date(now).toISOString() }]) }, 'teammate');
    await p8.evaluate(([id, body, at]) => localStorage.setItem('sv-phone-smm-out', JSON.stringify(Object.fromEntries([['video', body], ['graphic', 'Never arrived']].map(([c, words]) => [_writeUiPrincipalKey() + '|' + id + '|' + c, { id, c, words, client: calState.client, was: 'For SMM Approval', page: 'gone', at }])))), [id, body, now]);
    await p8.route(/\/sv-\d+-phone-/, async (r) => { await sleep(2500); await r.fallback().catch(() => {}); });
    await S.openCalendar(p8);
    const told = async (re) => { for (let i = 0; i < 120; i++) { const w = await p8.evaluate(() => document.querySelector('.sv-toast-msg')?.textContent || '').catch(() => ''); if (re.test(w)) return w; await sleep(250); } return ''; };
    const lost = await told(/was not sent/), left = await p8.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('sv-phone-smm-out'))).length);
    await p8.evaluate(() => hideToast());
    const half = await told(/half saved/), none = await p8.evaluate(() => localStorage.getItem('sv-phone-smm-out'));
    ok(lost && left === 1 && half && none === '{}', `two answers that were cut off are both told, on a slow line too (${lost}, ${left} left, ${half}, ${none})`);
    await p8.locator('.sv-toast-action').click(); await sleep(700);
    ok(await p8.locator('#svp .svp-ask .svp-main1', { hasText: 'Set to Tweaks Needed' }).isVisible(), 'and the half saved one offers Set to Tweaks Needed');
    await p8.close(); S.setCardField(id, { video_status: was.video_status, graphic_status: was.graphic_status, video_tweaks: was.video_tweaks }, 'teammate');
  }

  // Two people at once (170): the day and a link ask once, here; the platforms both picked are put together without a question.
  if (here(2)) {
    const p9 = await at(390, 844, 'new'), pid = await p9.evaluate(() => calState.posts.find((p) => p.name).id), mine = '2027-01-12', theirs = '2027-01-20';
    await p9.evaluate(() => { window.__says = []; new MutationObserver(() => { const w = document.querySelector('.sv-toast')?.innerText; if (w && __says.at(-1) !== w) __says.push(w); }).observe(document.body, { childList: true, subtree: true, characterData: true }); });
    for (const keep of [true, false]) {
      S.setCardField(pid, { scheduled_date: theirs }, 'teammate'); await p9.evaluate(() => { __says = []; });
      await p9.evaluate(([id, d]) => svpSetDay(id, d), [pid, mine]); await sleep(1200);
      const asked = await p9.evaluate(() => __says.filter((w) => /someone else/i.test(w)).length), held = S.card(pid).scheduled_date === theirs;
      await p9.locator('.sv-toast button').last().click(); await sleep(700);
      await p9.locator('#svp .svp-pair ' + (keep ? '.svp-main1' : '.svp-main2')).click(); await sleep(1500);
      const want = keep ? mine : theirs;
      ok(asked === 1 && held && S.card(pid).scheduled_date === want && await p9.evaluate(([id, d]) => svpPost(id).scheduled_date === d && !svpTrouble(id), [pid, want]), `a day that two people changed asks once and does what is answered (${keep ? 'mine' : 'theirs'}: ${asked}, ${held}, ${S.card(pid).scheduled_date})`);
      S.setCardField(pid, { scheduled_date: '2027-01-02' }, 'teammate'); await p9.evaluate(([id]) => { svpPost(id).scheduled_date = '2027-01-02'; }, [pid]);
    }
    const nets = await p9.evaluate((id) => { const has = _calPostPlatforms(svpPost(id)); return { has, free: CAL_PLATFORMS.map((x) => x.key).filter((k) => !has.includes(k)) }; }, pid);
    S.setCardField(pid, { platforms: nets.has.concat(nets.free[0]).join() }, 'teammate');
    await p9.evaluate(([id, k]) => { _calTogglePostPlatform(null, id, k); svpLanded(id); }, [pid, nets.free[1]]); await sleep(2500);
    ok([nets.free[0], nets.free[1], ...nets.has].every((k) => S.card(pid).platforms.split(',').includes(k)) && await p9.evaluate((id) => !svpTrouble(id) && !svpUnsaved(id), pid), `platforms picked by two people are put together, and nothing is left unsaved (${S.card(pid).platforms})`);
    // The switches of an open sheet follow a teammate, and a tap means what the switch showed.
    await p9.evaluate((id) => svpPlatforms(id), pid); await sleep(600);
    const sw = p9.locator(`#svp .svp-sheet [data-a="p:${nets.has[0]}"]`), shown = () => sw.getAttribute('aria-checked'), first = await shown();
    await p9.evaluate(([id, k]) => { const p = svpPost(id); p.platforms = _calPostPlatforms(p).filter((x) => x !== k).join(); }, [pid, nets.has[0]]); await sleep(500);
    const off = await shown(); await sw.click(); await sleep(900);
    ok(first === 'true' && off === 'false' && await shown() === 'true' && S.card(pid).platforms.split(',').includes(nets.has[0]), `an open Platforms sheet follows the post, and a tap does what its switch says (${first}, ${off}, ${S.card(pid).platforms})`);
    await p9.goBack(); await sleep(600);
    // Another tab of the same person is not someone else, also when it has not heard of the first day.
    const tab = await at(390, 844, 'new'); await p9.bringToFront();
    await tab.evaluate(() => { window.__says = []; new MutationObserver(() => { const w = document.querySelector('.sv-toast')?.innerText; if (w && __says.at(-1) !== w) __says.push(w); }).observe(document.body, { childList: true, subtree: true, characterData: true }); });
    const before = await tab.evaluate((id) => svpPost(id).scheduled_date, pid);
    await p9.evaluate((id) => svpSetDay(id, '2027-02-03'), pid); await sleep(1500); await tab.bringToFront();
    await tab.evaluate(([id, d]) => { __says = []; svpPost(id).scheduled_date = d; svpSetDay(id, '2027-02-04'); }, [pid, before]); await sleep(1500);
    ok(S.card(pid).scheduled_date === '2027-02-04' && await tab.evaluate((id) => !svpTrouble(id) && !__says.some((w) => /someone else/i.test(w)), pid), `a day the same person set in another tab is not someone else's (${S.card(pid).scheduled_date})`);
    // A teammate's day shows at the next read, also an own older one that they put back. A row from before the own save never does.
    const reads = async (day, old) => { S.setCardField(pid, { scheduled_date: day }, 'teammate'); if (old) S.card(pid).updated_at = new Date(Date.now() - 60000).toISOString(); await tab.evaluate(() => loadCalendarPosts({ background: true, quiet: true, skipCache: true })); await sleep(600); return tab.evaluate((id) => svpPost(id).scheduled_date, pid); };
    const stale = await reads('2027-02-03', true), again = await reads('2027-02-03'), newer = await reads('2027-02-20');
    ok(stale === '2027-02-04' && again === '2027-02-03' && newer === '2027-02-20', `a teammate's day shows also after an own save, a row from before that save does not (${stale}, ${again}, ${newer})`);
    // The check before a save reads on a slow line, and a teammate's change comes in live before its answer: asked. One from before the answer changes nothing.
    for (const [ms, day] of [[-60000, '2027-03-05'], [60000, '2027-03-09']]) {
      const n = S.log.filter((l) => /^(?!DB).*(upsert|card-write)/.test(l.key)).length;
      S.behave['read:calendar_posts'] = { delay: 900, times: 1 };
      await tab.evaluate(([id, d]) => { __says = []; svpSetDay(id, d); }, [pid, day]); await sleep(300);
      await tab.evaluate((row) => __rtChannels.forEach((ch) => ch._cbs.forEach((c) => c.f?.table === 'calendar_posts' && c.cb({ eventType: 'UPDATE', new: row }))), { ...S.card(pid), scheduled_date: '2027-03-20', updated_at: new Date(Date.now() + ms).toISOString() });
      await sleep(2200);
      const sent = S.log.filter((l) => /^(?!DB).*(upsert|card-write)/.test(l.key)).length - n, trouble = await tab.evaluate((id) => svpTrouble(id), pid);
      ok(ms > 0 ? !sent && trouble === 'ask' : sent === 1 && !trouble && S.card(pid).scheduled_date === day, `a change that comes in live while ours is checked ${ms > 0 ? 'is asked about, nothing is sent' : 'and is older than the answer changes nothing'} (${sent} sent, ${trouble || 'no trouble'})`);
    }
    await tab.evaluate((id) => svpFix(id), pid); await sleep(700); await tab.locator('#svp .svp-pair .svp-main1').click(); await sleep(1800);
    ok(S.card(pid).scheduled_date === '2027-03-09' && await tab.evaluate((id) => !svpTrouble(id) && !svpUnsaved(id), pid), `and the answer Keep mine is sent, nothing is left unsaved (${S.card(pid).scheduled_date})`);
    // She leaves the Calendar while that check runs, and only then does the teammate's change come in: asked all the same, nothing is sent, and the channel goes after it.
    const live = (day) => tab.evaluate((row) => __rtChannels.forEach((ch) => ch._cbs.forEach((c) => c.f?.table === 'calendar_posts' && c.cb({ eventType: 'UPDATE', new: row }))), { ...S.card(pid), scheduled_date: day, updated_at: new Date(Date.now() + 90000).toISOString() });
    const left = S.log.filter((l) => /^(?!DB).*(upsert|card-write)/.test(l.key)).length;
    S.behave['read:calendar_posts'] = { delay: 900, times: 1 };
    await tab.evaluate((id) => { svpSetDay(id, '2027-04-06'); }, pid); await sleep(200);
    await tab.evaluate(() => svpGo('today')); await sleep(300); await live('2027-04-20'); await sleep(2600);
    const away = [S.log.filter((l) => /^(?!DB).*(upsert|card-write)/.test(l.key)).length - left, await tab.evaluate((id) => svpTrouble(id), pid), await tab.evaluate(() => _calV2Late.size + _calLiveRows.size)].join();
    ok(away === '0,ask,0', `a teammate's change that comes in after she left the Calendar, before her save goes, is asked about too (${away})`);
    // The open question says what the server says now, and Keep mine is for that.
    S.setCardField(pid, { scheduled_date: '2027-04-21' }, 'teammate');
    await tab.evaluate((id) => svpFix(id), pid); await sleep(1200);
    const box = () => tab.locator('#svp .svp-clash').innerText(), one = await box();
    S.setCardField(pid, { scheduled_date: '2027-04-22' }, 'teammate'); await tab.locator('#svp .svp-pair .svp-main1').click(); await sleep(1500);
    const other = [S.card(pid).scheduled_date, await tab.evaluate((id) => svpTrouble(id), pid)].join();
    await tab.evaluate((id) => svpFix(id), pid); await sleep(1200); const two = await box(); await tab.locator('#svp .svp-pair .svp-main2').click(); await sleep(900);
    ok(/21 Apr/.test(one) && other === '2027-04-22,ask' && /22 Apr/.test(two) && await tab.evaluate((id) => svpPost(id).scheduled_date === '2027-04-22' && !svpTrouble(id), pid), `the question shows their newest day, and Keep mine never goes over one it did not show (${one.replace(/\n+/g, ' ')}; ${other}; ${two.replace(/\n+/g, ' ')})`);
    await tab.close();
    await p9.close();
  }

  // The newest choice wins while an older one is sent again; Try again takes every post, also of another client; a new pick ends an old question;
  // and what had no internet when the app was closed is said and goes out when it is opened again.
  if (here(2)) {
    S.cards.push({ ...S.card('p_t1'), id: 'p_t2', name: 'Test card two', scheduled_date: '2026-10-10', video_deliverable_id: '', graphic_deliverable_id: '' });
    let p9 = await at(390, 844, 'new');
    const one = 'p_t1', two = 'p_t2', day = (id) => String(S.card(id).scheduled_date || '').slice(0, 10), was = day(one), state = S.card(one).caption_status;
    const set = (id, d) => p9.evaluate(([id, d]) => void svpSetDay(id, d), [id, d]), left = () => p9.evaluate(() => localStorage.getItem('svp_unsaved_v1') || ''), said = () => p9.evaluate(() => document.querySelector('.sv-toast-msg')?.textContent || '');
    refuse = true; await set(one, '2027-05-04'); await sleep(2500); refuse = false;
    S.behave['read:calendar_posts'] = { delay: 1200, times: 1 };
    await p9.evaluate((id) => void svpFix(id), one); await sleep(400); await set(one, was || '2027-05-05'); await sleep(4000);
    ok(day(one) === (was || '2027-05-05') && !await left(), `the day a person goes back to while an older one is sent again is the one that counts (${day(one)}, ${await left() || 'nothing left'})`);
    // The first one gets in but its answer is lost, and she is back at the old day before that is known: the app would take that for no change.
    S.behave['cal-upsert'] = { delay: 1200, mode: 'reject', commit: true, times: 1 }; const n = S.upserts.length;
    await set(one, '2027-05-08'); await sleep(700); await set(one, was || '2027-05-05'); await sleep(4000); delete S.behave['cal-upsert'];
    ok(S.upserts[n]?.post.scheduled_date === '2027-05-08' && day(one) === (was || '2027-05-05') && !await left(), `also when the first one got in and only its answer was lost (${S.upserts.slice(n).map((u) => u.post.scheduled_date)}, ${day(one)})`);
    // Refused again with a newer day picked meanwhile: the question names the newest, that one goes, and no message says it a second time.
    await p9.evaluate((id) => svpOpen(id), one); await sleep(800); refuse = true; await set(one, '2027-05-11'); await sleep(2500);
    await p9.evaluate((id) => void svpFix(id), one); await sleep(200); await set(one, '2027-05-12'); await sleep(4000);
    const still = await p9.evaluate(() => [document.querySelector('#svp .svp-clash')?.innerText.replace(/\s+/g, ' ') || 'no question', document.querySelector('.sv-toast-msg')?.textContent || ''].join('|')); refuse = false;
    await p9.locator('#svp .svp-pair .svp-main1').click({ timeout: 3000 }).catch(() => {}); await sleep(2500);
    ok(/12 May/.test(still) && still.endsWith('|') && day(one) === '2027-05-12' && !await left(), `a question about a save that failed twice names the newest choice, which is what goes (${still}; ${day(one)})`);
    await p9.goBack(); await sleep(600);
    refuse = true; await set(one, '2027-05-06'); await sleep(300); await set(two, '2027-05-07'); await sleep(2500);
    const both = await said(), next = await p9.evaluate(() => { const was = calState.client; WL_CLIENT_NAMES.push(was); svpPickClient(getClientRoster().find((n) => calClientSlug(n) !== calClientSlug(was))); return was; }); await sleep(1500); refuse = false;      // the lab gives every client the same posts: the client decides, not the id
    await p9.locator('.sv-toast-action', { hasText: 'Try again' }).click(); await sleep(6000);
    ok(/^2 posts/.test(both) && day(one) === '2027-05-06' && day(two) === '2027-05-07' && !await left() && await p9.evaluate((was) => calState.client === was, next), `Try again on another client sends both posts (${both}; ${day(one)}, ${day(two)})`);
    S.setCardField(one, { caption_status: 'Posted' }, 'teammate'); const theirs = state === 'Approved' ? 'Kasper Approval' : 'Approved';
    await p9.evaluate(([id, v]) => void svpSetStatus(id, 'caption', v), [one, theirs]); await sleep(2500); const asked = await p9.evaluate((id) => svpTrouble(id), one);
    await p9.evaluate((id) => void svpSetStatus(id, 'caption', 'Client Approval'), one); await sleep(3000);
    ok(asked === 'ask' && S.card(one).caption_status === 'Client Approval' && !await p9.evaluate((id) => svpTrouble(id), one), `another status picked while a question stands is the answer (${asked}, ${S.card(one).caption_status}, ${await p9.evaluate((id) => svpTrouble(id), one) || 'no question'})`);
    await S.ctx.setOffline(true); S.offline = true; await set(one, '2027-06-01'); await sleep(300); await set(two, '2027-06-02'); await sleep(1500); const none = day(one) !== '2027-06-01';
    await p9.close(); await S.ctx.setOffline(false); S.offline = false;
    S.ctx.once('page', (p) => p.addInitScript(() => { window.__says = []; new MutationObserver(() => { const w = document.querySelector('.sv-toast-msg')?.textContent; if (w && __says.at(-1) !== w) __says.push(w); }).observe(document, { childList: true, subtree: true, characterData: true }); }));
    p9 = await at(390, 844, 'new');
    await sleep(3000); const words = await p9.evaluate(() => __says.join());
    ok(none && /^(2 posts saved|Saved: Test card (one|two))$/.test(words) && day(one) === '2027-06-01' && day(two) === '2027-06-02' && !await left(), `closed without internet: opened again both days go out by themselves, one of them perhaps by the other open tab, and it says so (${words}; ${day(one)}, ${day(two)})`);
    await p9.close(); S.setCardField(one, { scheduled_date: was, caption_status: state }, 'teammate'); S.cards.splice(S.cards.findIndex((c) => c.id === two), 1);
  }

  // Changed again while the first save still reads the server: nothing is lost. The last choice wins over an older one that waits,
  // also with several posts. And an Undo takes a status out of a save that is still being tried.
  if (here(2)) {
    const p10 = await at(390, 844, 'new'), id = 'p_t1', c = S.card(id), old = { platforms: c.platforms, video_status: c.video_status, graphic_status: c.graphic_status, caption_status: c.caption_status, color: c.color || '' };
    const nets = () => String(S.card(id).platforms || '').split(',').sort().join(), slow = (t) => { S.behave['read:calendar_posts'] = { delay: 900, times: t }; S.behave['cal-upsert'] = { delay: 900, times: t }; };
    const several = (to) => p10.evaluate(([i, to]) => { calState.selectMode = true; calState.selected = new Set([i]); _pickSetStatus(to); }, [id, to]);
    const theirs = async (o) => { S.setCardField(id, o, 'teammate'); await sleep(300); await p10.evaluate(() => void loadCalendarPosts({ background: true, skipCache: true })); await sleep(1500); };
    await p10.evaluate((i) => svpCalShow(i), id);
    await theirs({ caption_status: 'Client Approval' });      // first: without a save of this post a moment ago
    refuse = true; await several('Scheduled'); await sleep(150); await p10.evaluate(() => svpGo('today')); await sleep(4200); S.setCardField(id, { color: 'amber' }, 'teammate');
    // Let go with hold, never with unroute: a read still held then goes on by itself, past the made-up server, and WebKit calls its failure a page error.
    let hold = true; const row = /calendar_posts.*[?&]id=eq\./, late = async (route) => { if (hold) await sleep(1800); await route.fallback().catch(() => {}); };
    await p10.route(row, late); await p10.evaluate(() => svpGo('calendar')); await sleep(900);      // refused twice; the list is read again, and behind it the save goes again: it reads the post first
    const again = await p10.evaluate((i) => !!svpPost(i)._writeUiRetrySourceAt, id);
    await p10.locator('.sv-toast-action', { hasText: 'Undo' }).click(); await sleep(400); refuse = false; await sleep(3000); hold = false; await sleep(8000);
    const seen = await p10.evaluate((i) => svpWish(svpPost(i), 'caption_status'), id);
    ok(again && S.card(id).caption_status === 'Client Approval' && seen === 'Client Approval', `Undo of several posts takes the status out of a save that is tried again (${again}, ${S.card(id).caption_status}, ${seen})`);
    await theirs({ platforms: 'instagram' }); slow(3);
    for (const [n, ms] of [['tiktok', 800], ['youtube', 1000], ['facebook', 0]]) { await p10.evaluate(([i, n]) => void _calTogglePostPlatform({ stopPropagation() {}, preventDefault() {} }, i, n), [id, n]); await sleep(ms); }
    await sleep(6500); delete S.behave['read:calendar_posts']; delete S.behave['cal-upsert'];
    ok(nets() === 'facebook,instagram,tiktok,youtube', `three platforms tapped after each other on a slow line are all kept (${nets()})`);
    await theirs({ caption_status: 'Approved' });
    refuse = true; await p10.evaluate((i) => void svpSetStatus(i, 'caption', 'Kasper Approval'), id); await sleep(2500); refuse = false;
    const waits = await p10.evaluate((i) => svpWish(svpPost(i), 'caption_status'), id);
    await several('Approved'); await sleep(2500);
    const mark = await p10.evaluate((i) => svpTrouble(i) + (svpUnsaved(i) ? 'kept' : ''), id);
    ok(waits === 'Kasper Approval' && S.card(id).caption_status === 'Approved' && !mark, `several posts set to what the server has gives up an older choice that waits (${waits}, ${S.card(id).caption_status}, ${mark || 'nothing left'})`);
    await p10.close(); S.setCardField(id, old, 'teammate');
  }

  // What is chosen is only "in" when the server has it: a day beside a status outlives the tries and a closed app. An Undo of a status
  // a teammate just changed sends nothing. And a platform they added while our first save got lost stays, with both of ours.
  if (here(2)) {
    let p11 = await at(390, 844, 'new'); const id = 'p_t1', c = S.card(id), old = { platforms: c.platforms, video_status: c.video_status, graphic_status: c.graphic_status, caption_status: c.caption_status, status: c.status, scheduled_date: c.scheduled_date, name: c.name, color: c.color };
    await p11.evaluate((i) => { CAL_SYNC_RETRY_DELAYS_MS.splice(0, 3, 300, 400, 500); svpCalShow(i); }, id); refuse = true;
    await p11.evaluate((i) => void svpSetStatus(i, 'video', svpPost(i).video_status === 'Approved' ? 'Kasper Approval' : 'Approved'), id); await sleep(700);
    await p11.evaluate((i) => void svpSetDay(i, '2027-07-07'), id); await sleep(9000);
    const noted = await p11.evaluate((i) => svpUnsaved(i)?.edits.scheduled_date || '', id); await p11.close(); await sleep(800); refuse = false;
    p11 = await at(390, 844, 'new'); await sleep(3500);
    const kept = await p11.evaluate((i) => svpUnsaved(i)?.edits.scheduled_date || '', id), day = String(S.card(id).scheduled_date).slice(0, 10);
    ok(noted === '2027-07-07' && (kept === noted || day === noted), `a day the tries did not bring in stays written down, also after closing the app (${noted || 'nothing'}, kept ${kept || 'nothing'}, saved ${day})`);
    if (kept) await p11.evaluate((i) => svpFix(i), id); await sleep(3000);
    ok(String(S.card(id).scheduled_date).slice(0, 10) === '2027-07-07' && !await p11.evaluate((i) => svpTrouble(i), id), `and it goes out (${S.card(id).scheduled_date})`);

    const sizes = [], write = /functions\/v1\/calendar-(card-write|upsert)/, watch = (r) => { if (r.method() === 'POST' && write.test(r.url())) sizes.push(Object.keys((r.postDataJSON() || {}).post || {}).length); }; p11.on('request', watch);
    S.behave['read:calendar_posts'] = { delay: 1500, times: 4 }; S.setCardField(id, { graphic_status: 'Kasper Approval' }, 'teammate'); await sleep(100);
    await p11.evaluate((i) => void svpSetStatus(i, 'graphic', 'For SMM Approval'), id); await sleep(300); Object.assign(S.card(id), { name: 'Name by a teammate', updated_at: new Date().toISOString() });
    await p11.locator('.sv-toast-action', { hasText: 'Undo' }).click(); await sleep(8000); delete S.behave['read:calendar_posts']; p11.off('request', watch);
    ok(S.card(id).name === 'Name by a teammate' && sizes.every((n) => n < 9), `a quick Undo never sends the whole post (${S.card(id).name}; fields sent: ${sizes.join() || 'none'})`);

    S.setCardField(id, { platforms: 'instagram' }, 'teammate'); await sleep(300); await p11.evaluate(() => void loadCalendarPosts({ background: true, skipCache: true })); await sleep(2500);
    let lost = 1; await p11.route(write, async (r) => { if (r.request().method() !== 'POST' || !lost) return r.fallback(); lost--; await sleep(300); return r.abort(); });
    const tap = (n) => p11.evaluate((n) => document.querySelector(`#svp .svp-sheet [data-a="p:${n}"]`).click(), n);
    await p11.evaluate((i) => { calState.settings = { ...calState.settings, enabled_platforms: ['instagram', 'tiktok', 'facebook', 'youtube', 'linkedin'] }; svpPlatforms(i); }, id); await sleep(600);
    Object.assign(S.card(id), { platforms: 'instagram,linkedin', updated_at: new Date().toISOString() }); S.behave['read:calendar_posts'] = { delay: 600, times: 2 }; await tap('facebook'); await sleep(250); await tap('youtube'); await sleep(900); await tap('instagram'); await sleep(7000); delete S.behave['read:calendar_posts'];
    const nets = String(S.card(id).platforms).split(',').sort().join();
    ok(nets === 'facebook,linkedin,youtube', `a lost first save costs no platform, theirs or ours (${nets})`);
    // One tap refused (one put on, one taken off), then something else saved, then another one tapped.
    S.setCardField(id, { platforms: 'instagram,tiktok', color: '' }, 'teammate'); await sleep(300); await p11.evaluate(() => void loadCalendarPosts({ background: true, skipCache: true })); await sleep(2500);
    const start = await p11.evaluate((i) => svpWish(svpPost(i), 'platforms'), id);
    refuse = true; await tap('facebook'); await sleep(900); await tap('tiktok'); await sleep(900); refuse = false;
    await p11.evaluate((i) => _calSetCardColor(null, i, 'red'), id); await sleep(1500);
    const marked = await p11.evaluate((i) => svpTrouble(i), id), between = [S.card(id).platforms, S.card(id).color].join(' '); await tap('youtube'); await sleep(2500);
    const all = String(S.card(id).platforms).split(',').sort().join();
    ok(marked === 'fail' && between === 'instagram,tiktok red' && all === 'facebook,instagram,youtube' && !await p11.evaluate((i) => svpTrouble(i), id), `platforms that were refused are still meant after another field is saved (${start}; ${between}, ${marked || 'no mark'}; ${all})`);
    await p11.close(); S.setCardField(id, old, 'teammate');
  }

  // Try again for several says which one a teammate changed too; a change of a post that is gone is told once and let go, but
  // never because a list or an answer did not come.
  if (here(3)) {
    S.cards.push({ ...S.card('p_t1'), id: 'p_t2', name: 'Test card two', scheduled_date: '2026-10-10', video_deliverable_id: '', graphic_deliverable_id: '' });
    let p9 = await at(390, 844, 'new');
    const one = 'p_t1', two = 'p_t2', was = S.card(one).scheduled_date, said = () => p9.evaluate(() => document.querySelector('.sv-toast-msg')?.textContent || ''), left = () => p9.evaluate(() => localStorage.getItem('svp_unsaved_v1') || '');
    const set = (id, d) => p9.evaluate(([id, d]) => void svpSetDay(id, d), [id, d]), press = (w) => p9.locator('.sv-toast-action', { hasText: w }).click();
    refuse = true; await set(one, '2027-07-04'); await sleep(300); await set(two, '2027-07-05'); await sleep(2500); refuse = false;
    const both = await said(); S.setCardField(one, { scheduled_date: '2027-08-01' }, 'teammate'); await p9.evaluate(() => loadCalendarPosts({ background: true, skipCache: true })); await sleep(1500);
    await press('Try again'); await sleep(2500); const words = await said();
    ok(/^2 posts/.test(both) && words === 'Changed by two people: Test card one' && String(S.card(two).scheduled_date).slice(0, 10) === '2027-07-05' && S.card(one).scheduled_date === '2027-08-01', `Try again for several says which one a teammate changed too (${both}; ${words})`);
    await p9.evaluate((id) => svpLetGo(id), one);
    await S.ctx.setOffline(true); S.offline = true; await set(two, '2027-07-09'); await sleep(1500); await p9.close(); await S.ctx.setOffline(false); S.offline = false;
    const gone = S.cards.splice(S.cards.findIndex((c) => c.id === two), 1);
    const row = /calendar_posts.*[?&]id=eq\./, no = (route) => route.abort('failed');
    await S.ctx.route(row, no); p9 = await at(390, 844, 'new'); await sleep(1500); await p9.evaluate((id) => void svpFix(id), two); await sleep(1500);
    const first = await said(), kept = !!await left(); await S.ctx.unroute(row, no); await press('Try again'); await sleep(2000);
    ok(gone.length && /^Not saved: Test card two/.test(first) && kept && !await left() && await said() === 'Test card two is not on this Calendar any more', `a change of a post that is gone is told and let go, not when the server did not answer (${first}, ${kept}; ${await left() || 'nothing left'}, ${await said()})`);
    S.setCardField(one, { scheduled_date: was }, 'teammate'); await p9.close();
  }

  // A place the app draws itself stands at the tap with its name and grey lines, never the last place, and lets go when it is drawn.
  if (here(3)) {
    const p9 = await at(390, 844, 'new');
    const see = () => p9.evaluate(() => [[...document.querySelectorAll('#svp .svp-main > .svp-v:not([hidden])')].map((v) => v.dataset.v).join('+'), document.querySelector('#svp .svp-who span').textContent, document.querySelectorAll('#svp [data-v=wait] .svp-skel').length > 5].join());
    const first = await p9.evaluate(() => { svpGo('workload'); const v = [...document.querySelectorAll('#svp .svp-main > .svp-v:not([hidden])')]; return v.map((x) => x.dataset.v).join('+') + ',' + document.querySelector('#svp .svp-who span').textContent + ',' + (v[0].querySelectorAll('.svp-skel').length > 5); });
    ok(first === 'wait,Workload,true', `another place shows its name and grey lines at the tap, not the Calendar (${first})`);
    for (let i = 0; i < 100 && await p9.locator('#svp [data-v=wait]').count(); i++) await sleep(100);
    ok(await p9.locator('#svp [data-v=wait]').count() === 0 && await p9.evaluate(() => document.documentElement.getAttribute('data-sv-page')) === 'workload', 'and the grey goes when the place is there');
    await p9.evaluate(() => { svpGo('leads'); }); await p9.goBack().catch(() => {}); await sleep(1500);
    const back = await see();
    ok(!/wait/.test(back) && !/Leads/.test(back), `Back while it is grey leaves no grey and no wrong name (${back})`);
    await p9.close();
  }

  // Archived posts is a sheet like the others: its edges, its grab line, its round x, and it goes down before it is gone.
  if (here(3)) {
    const p9 = await at(390, 844, 'new');
    await p9.evaluate(() => _arxOpen('cal')); await sleep(1500);
    const m = await p9.evaluate(() => { const o = document.getElementById('arxOverlay'), b = o.querySelector('.arx-modal'), r = b.getBoundingClientRect(), x = o.querySelector('.cal-prompt-close'), g = getComputedStyle(b, '::before'); return [r.left, innerWidth - r.right, innerHeight - r.bottom, g.width, x.offsetWidth, x.offsetHeight, getComputedStyle(x).borderRadius].join(); });
    ok(m === '8,8,8,38px,44,44,50%', `Archived posts has the margin, grab line and round x of every sheet (${m})`);
    const gone = await p9.evaluate(async () => { document.querySelector('#arxOverlay .cal-prompt-close').click(); const o = document.getElementById('arxOverlay'), going = !!o && 'gone' in o.dataset; await new Promise((r) => setTimeout(r, 700)); return [going, !!document.getElementById('arxOverlay')].join(); });
    ok(gone === 'true,false', `its x lets it go down, and then it is gone (${gone})`);
    await p9.close();
  }

  // Time off: a switch that cannot be read throws nobody out, and nothing is asked or answered twice.
  if (here(3)) {
    const sent = [], cors = { 'access-control-allow-origin': '*' }, json = (body) => ({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    let lose = '', deaf = false;
    const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), start = day(7 + (8 - new Date(Date.now() + 7 * 864e5).getUTCDay()) % 7), done = (id) => sent.find((x) => x.request_id === id);
    const person = (id, name) => ({ id, member_id: id, member_name: name, type: 'sick', start_date: day(3), end_date: day(3), days: 1, status: 'pending' });
    const flag = (u) => /syncview_runtime_flags\?.*eq\.pto_v1/.test(decodeURIComponent(u.href)), all = '**/functions/v1/pto**';
    await S.ctx.route(flag, (route) => deaf ? route.abort() : route.fulfill(json([{ value: { mode: 'on' } }])));
    await S.ctx.route(all, (route) => {
      const r = route.request(); if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
      if (r.method() === 'GET') return deaf ? route.abort() : route.fulfill(json({ ok: true, as_of_date: day(0), balance: { pto_enabled: true, pto_start_date: '2020-01-15', wellness_available: 5.5, wellness_granted: 6, sick_available: 2 }, holidays: [],
        my_requests: sent.filter((x) => x.action === 'request').map((x) => ({ ...x, id: 'new', status: 'pending' })), pending_requests: [person('q1', 'First Person'), person('q2', 'Second Person')].filter((x) => !done(x.id)), recent_requests: ['q1', 'q2'].filter(done).map((id) => ({ ...person(id, 'x'), status: done(id).decision })),
        admin_members: [{ member_id: 'm1', name: 'First Person', pto_enabled: true, wellness_adjustment: sent.filter((x) => x.action === 'adjust').reduce((n, x) => n + x.delta, 0) }] }));
      const how = lose; lose = '';
      if (how === 'before') return route.abort();
      sent.push(r.postDataJSON()); return how === 'error' ? route.fulfill({ ...json({ ok: false, error: 'pto_service_failed' }), status: 500 }) : how ? route.abort() : route.fulfill(json({ ok: true }));
    });
    const p9 = await at(390, 844, 'new'), at2 = () => p9.evaluate(() => document.documentElement.getAttribute('data-sv-page')), said = () => p9.evaluate(() => [document.getElementById('ptoFormError').textContent, document.getElementById('ptoSubmit').textContent, document.getElementById('ptoSubmit').disabled].join());
    await p9.evaluate(() => window.dispatchEvent(new Event('focus'))); await sleep(700);
    await p9.evaluate(() => svpGo('time-off')); await p9.waitForSelector('#ptoRequestForm', { timeout: 8000 });
    ok(await p9.locator('.pto-left').innerText().then((w) => /5\.5 days left\s+2 sick days left/.test(w)) && !await p9.locator('.pto-more dl').isVisible(), 'Time off: what is left, the form, the other numbers behind Details');
    await p9.locator('#ptoNote').fill('With family');
    await p9.evaluate((d) => { for (const id of ['ptoStartDate', 'ptoEndDate']) { const e = document.getElementById(id); e.disabled = false; e.value = d; e.dispatchEvent(new Event('change', { bubbles: true })); } }, start); await sleep(200);
    deaf = true; await p9.evaluate(() => window.dispatchEvent(new Event('focus'))); await sleep(700);
    ok(await at2() === 'time-off' && await p9.locator('#ptoNote').inputValue() === 'With family', `Time off: a switch that cannot be read leaves the form where it is (${await at2()})`);
    await S.ctx.setOffline(true); await p9.locator('#ptoSubmit').click(); await sleep(500);
    const off = await said(); await S.ctx.setOffline(false);
    ok(off === 'Not saved. You have no internet.,Try again,false' && !sent.length, `Time off: without internet the request says so and its button works (${off})`);
    deaf = false; lose = 'after'; await p9.locator('#ptoSubmit').click(); await sleep(700); const maybe = await said();
    await p9.locator('#ptoSubmit').click(); await sleep(1200);
    ok(/^Maybe not saved/.test(maybe) && sent.length === 1 && await p9.locator('#ptoNote').inputValue() === '', `Time off: a request whose answer was lost is looked up, not sent again (${maybe}, ${sent.length} sent)`);
    const left = [];
    for (const place of ['workload', 'leads', 'smm-weekly-reports', 'tiktok-upload', 'sample-reviews']) { await p9.evaluate((g) => svpGo(g), place); await sleep(900); left.push(await p9.evaluate(() => { const el = document.querySelector('#content :is(.tk-page, #sxrView)') || document.getElementById('mainWrap'); return [getComputedStyle(el).paddingLeft, document.body.scrollWidth > innerWidth ? 'wide' : ''].join(''); })); }
    ok(left.every((x) => x === '18px'), `every old page has the edge of Calendar and Today (${left})`);
    if (await p9.evaluate(() => svpCan('pto-admin') && _kasperRealAdmin())) {
      sent.length = 0; await p9.evaluate(() => svpGoAdmin('time-off')); const card = p9.locator('.pto-request-card').first(); await card.waitFor({ timeout: 8000 });
      await card.locator('[data-pto-decision-note]').pressSequentially('Enjoy'); await p9.evaluate(() => _ptoLoadAdmin(true)); await sleep(500);
      lose = 'before'; await card.locator('.approve').click(); await sleep(600);
      const kept = [await card.locator('.pto-notice span').innerText(), await card.locator('[data-pto-decision-note]').inputValue(), await card.locator('.approve').isDisabled()].join();
      lose = 'after'; await card.locator('.pto-notice button').click(); await sleep(700);
      const b = await card.locator('.approve').boundingBox(); await p9.mouse.dblclick(b.x + 30, b.y + 20, { delay: 10 }); await sleep(1200);
      ok(kept === 'Maybe not saved.,Enjoy,false' && sent.length === 1 && sent[0].request_id === 'q1' && sent[0].decision_note === 'Enjoy' && await p9.locator('.pto-request-card').count() === 1, `Time off requests: the note stays, one answer goes out once and nobody else is answered (${kept}, ${JSON.stringify(sent.map((x) => x.request_id))})`);
      sent.length = 0; await p9.evaluate(() => _ptoLoadAdmin(true)); await sleep(500);
      await p9.evaluate(() => { for (const [id, v] of [['ptoAdjustMember', 'm1'], ['ptoAdjustDelta', '1'], ['ptoAdjustReason', 'Worked a Sunday']]) { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); } });
      const save = p9.locator('form:has(#ptoAdjustReason) [type=submit]'), typed = () => p9.evaluate(() => ['ptoAdjustMember', 'ptoAdjustDelta', 'ptoAdjustReason', 'ptoAdjustError'].map((id) => { const e = document.getElementById(id); return e.value ?? e.textContent; }).join());
      lose = 'error'; await save.click(); await sleep(700); await p9.evaluate(() => _ptoLoadAdmin(true)); await sleep(500);
      const half = await typed(); await save.click(); await sleep(1000);
      ok(/^m1,1,Worked a Sunday,Maybe not saved/.test(half) && sent.length === 1 && await typed() === ',,,', `Correct a balance: the words stay, and what the server had already is not sent again (${half}, ${sent.length} sent)`);
      await p9.locator('#ptoAdjustReason').fill('One two'); await p9.evaluate(() => { window.__box = document.activeElement; _ptoInvalidateOverviewCaches(); }); await p9.evaluate(() => _ptoLoadAdmin(true)); await p9.keyboard.type(' three');
      ok(await p9.evaluate(() => document.activeElement === window.__box && window.__box.isConnected && window.__box.value) === 'One two three', 'Time off requests: the page read again leaves the box somebody types in');
    }
    await p9.close(); await S.ctx.unroute(flag); await S.ctx.unroute(all);
  }

  // Sales intake: a send without a clear answer goes again under the same number, which the receiver makes only once. Clients: a lost answer is looked up.
  if (here(3)) {
    const sent = [], cors = { 'access-control-allow-origin': '*' }, pre = { status: 204, headers: { ...cors, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } }, json = (body, status = 200) => ({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    const intake = '**/webhook/sales-intake-submit**', read = '**/functions/v1/analytics-read**', write = '**/functions/v1/client-profile-write**';
    const row = { slug: 'madeupclient', display_name: 'Made Up Client', email: 'old@example.invalid', updated_at: 'T1', extra: {} }; let status = 504, lost = 'after', saves = 0;
    await S.ctx.route(intake, (route) => { if (route.request().method() === 'OPTIONS') return route.fulfill(pre); sent.push(route.request().postDataJSON()); return route.fulfill(json({ ok: status === 200 }, status)); });
    await S.ctx.route(read, (route) => route.request().method() === 'OPTIONS' ? route.fulfill(pre) : /list_client_profiles/.test(route.request().postData() || '') ? route.fulfill(json({ ok: true, clients: [{ ...row }], authority: { source: 'syncview' } })) : route.fallback());
    await S.ctx.route(write, (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill(pre);
      const b = route.request().postDataJSON(); if (b.action !== 'update_client_profile') return route.fulfill(json({ ok: true, managers: [], assignments: {}, edits: [] }));
      if (lost === 'mate') return route.fulfill(json({ ok: false, error: 'client_profile_version_conflict', row }, 409));
      saves++; if (lost === 'before') return route.fulfill(json({ ok: false, error: 'write_failed' }, 500));
      Object.assign(row, b.changes, { updated_at: 'T' + (saves + 1) }); return route.abort();
    });
    const p9 = await at(390, 844, 'new');
    if (await p9.evaluate(() => svpCan('clients-admin') && _kasperRealAdmin())) {
      const typed = { client_name: 'Made Up Client', closed_by: 'Kasper', instagram: '@madeup', client_email: 'made.up@example.invalid', client_phone: '+1 555 010 0100', contract_start_date: '2026-12-28', deliverables: '8 reels', billing_type: 'one_time', invoice_amount: '1500', payment_processor: 'stripe', payment_link_choice: 'custom', payment_link_custom: 'https://buy.stripe.com/example', termination_clause_type: 'regular', referred_by: '' };
      await p9.evaluate((d) => localStorage.setItem('syncview_sales_intake_draft_v1', JSON.stringify(d)), typed);
      await p9.evaluate(() => svpGoAdmin('sales-intake')); const go = p9.locator('#siSubmit'), says = () => p9.evaluate(() => [document.getElementById('siErr')?.textContent.slice(0, 31), document.getElementById('siSubmit')?.textContent, !!document.querySelector('.confirm-overlay.active')].join());
      await go.click(); await sleep(700); const first = await says(); await go.click(); await sleep(500); const again = await says(), id = (n) => sent[n]?.submission?.send_id;
      ok(first === 'No clear answer came, so this m,Send again,false' && again === first && sent.length === 2 && !!id(0) && id(0) === id(1), `Sales intake: after no clear answer it says so, and Send again carries the same number, so nothing is made twice (${first} / ${again}, ${sent.length} sent)`);
      status = 200; await go.click(); await sleep(700);
      ok(sent.length === 3 && id(2) === id(0) && await p9.locator('.si-done').count() === 1 && await p9.evaluate(() => localStorage.getItem('syncview_sales_intake_unsure_v1')) === '[]', 'Sales intake: once a clear answer came it is over');
      // The next client is typed while the answer of the first is on its way.
      let free; const wait = new Promise((r) => { free = r; }); await S.ctx.route(intake, async (route) => { if (route.request().method() !== 'OPTIONS') await wait; return route.fallback(); });
      await p9.evaluate((d) => localStorage.setItem('syncview_sales_intake_draft_v1', JSON.stringify(d)), typed); await p9.evaluate(() => svpGoAdmin('clients')); await sleep(400); await p9.evaluate(() => svpGoAdmin('sales-intake')); await go.click(); await sleep(400);
      await p9.locator('[data-si=client_name]').fill('Second Person'); await p9.locator('[data-si=client_email]').fill('second@example.invalid'); await sleep(700); free(); await sleep(900);
      const kept = await p9.evaluate(() => [document.querySelector('[data-si=client_name]')?.value, JSON.parse(localStorage.getItem('syncview_sales_intake_draft_v1') || '{}').client_name, document.getElementById('siSubmit')?.disabled, document.querySelector('.sv-toast-msg')?.textContent].join());
      ok(sent.length === 4 && id(3) !== id(0) && kept === 'Second Person,Second Person,false,Intake sent for Made Up Client', `Sales intake: a late answer leaves the form of somebody else alone (${kept}, ${sent.length} sent)`);
      await p9.evaluate(() => svpGoAdmin('clients')); await p9.waitForFunction(() => typeof _caSelect === 'function' && document.querySelector('.ca-land')); await p9.evaluate(() => _caSelect('madeupclient'));
      const change = async (to) => { await p9.evaluate(() => _caEditStart('madeupclient')); await p9.locator('#caIn_email').fill(to); await p9.locator('.ca-save').click(); await sleep(900); };
      await change('new@example.invalid'); const over = await p9.locator('.ca-save').count(); lost = 'before'; await change('third@example.invalid');
      const bar = await p9.evaluate(() => { const m = document.querySelector('.ca-editbar .ca-msg'), b = document.querySelector('.ca-save'); return [m?.textContent, Math.round(b.getBoundingClientRect().top - m?.getBoundingClientRect().bottom) < 30, document.getElementById('caIn_email').value].join(); });
      ok(!over && saves === 2 && row.email === 'new@example.invalid' && bar === 'Not saved. Your changes are still here.,true,third@example.invalid', `Clients: a lost answer is looked up, a failed save says so at its button (${over}, ${saves} saves, ${bar})`);
      // The buttons stay in reach on the long form, and what a teammate put in the same field is said before it is written over.
      const reach = await p9.evaluate(() => { window.scrollTo(0, 0); document.querySelector('#caIn_email').scrollIntoView({ block: 'center' }); const b = document.querySelector('.ca-save').getBoundingClientRect(), nav = [...document.querySelectorAll('#svp *')].filter((n) => n.checkVisibility?.() !== false && getComputedStyle(n).position !== 'static').map((n) => n.getBoundingClientRect()).filter((r) => r.height > 30 && r.height < 120 && r.bottom > innerHeight - 40 && r.width > 200)[0]; return [b.top > 0, b.bottom <= (nav ? nav.top : innerHeight)].join(); });
      ok(reach === 'true,true', `Clients: Save stands in view while the first field is typed (${reach})`);
      Object.assign(row, { email: 'mate@example.invalid', updated_at: 'M1' }); lost = 'mate'; await change('fourth@example.invalid');
      const clash = await p9.evaluate(() => [document.querySelector('.ca-editbar .ca-msg')?.textContent, document.getElementById('caIn_email').value].join());
      ok(row.email === 'mate@example.invalid' && clash === 'Not saved. Someone else changed this a moment ago: Email is now “mate@example.invalid”. Save again to put yours there.,fourth@example.invalid', `Clients: what a teammate put in the same field is named, and nothing is written over (${clash})`);
    }
    await p9.close(); for (const u of [intake, read, write]) await S.ctx.unroute(u);
  }

  // A filming plan saved slowly for another client: the answer never touches the page the person is on by then.
  if (here(3)) {
    const all = '**/functions/v1/filming-plans**', cors = { 'access-control-allow-origin': '*' }; let refuse = false;
    await S.ctx.route(all, async (route) => {
      const r = route.request(); if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
      const b = r.postDataJSON?.() || {}, saves = !!(b.clientName || b.docUrl); if (saves) await sleep(1200);
      await route.fulfill({ status: saves && refuse ? 500 : 200, contentType: 'application/json', headers: cors, body: JSON.stringify(saves ? { ok: !refuse, plan: { client_name: b.clientName, client_slug: b.clientSlug, doc_url: b.docUrl } } : { ok: true, plans: [], rows: [] }) }).catch(() => {});
    });
    const p9 = await at(390, 844, 'new'), at2 = () => p9.evaluate(() => [svSharedClientGet(), !!document.querySelector('#content .fp-view')].join()), was = await p9.evaluate(() => svSharedClientGet());
    if (await p9.evaluate(() => svpCan('onboarding'))) {
      const other = await p9.evaluate((w) => getClientRoster().find((n) => n !== w), was);
      const add = async (name) => { await p9.evaluate(() => svpGo('filming-plans')); await p9.waitForSelector('#content .fp-empty, #content .fp-list'); if (!await p9.locator('#fpAddClient').count()) await p9.evaluate(() => _fpToggleAdd()); await p9.locator('#fpAddClient').fill(name); await p9.locator('#fpAddDoc').fill('https://example.invalid/plan'); await p9.locator('.fp-add-card .fp-btn.primary').click(); };
      await add(other); await p9.evaluate(() => svpGo('templates')); await sleep(2200); const away = await at2();
      ok(away === was + ',false', `a filming plan saved late leaves the other page and its client alone (${away === was + ',false'})`);
      refuse = true; await add(other); await p9.evaluate(() => svpGo('templates')); await sleep(2200); const said = await p9.locator('.sv-toast').last().innerText().catch(() => ''); await p9.evaluate(() => svpGo('filming-plans')); await sleep(900);
      ok(/not saved/.test(said) && await p9.locator('#fpAddDoc').inputValue() === 'https://example.invalid/plan', `one that was refused says so there, and its form is open on return (${said})`);
      refuse = false; await add('Nobody On The List'); await sleep(2200);
      ok(await p9.evaluate(() => svSharedClientGet()) === was, 'a name that is not on the list becomes nobody\'s page');
    }
    await p9.close(); await S.ctx.unroute(all);
  }

  // "Tweaks needed" asks what to change (199-ask-tweak), and keeps what is typed.
  if (here(3)) {
    const p9 = await at(390, 844, 'new'), pid = await p9.evaluate(() => { const p = calState.posts.find((x) => _calCompLinked(x, 'video')); p.video_status = 'Client Approval'; p.asset_url ||= 'https://example.com/v.mp4'; return p.id; }), box = '#svp .svp-askc textarea'; S.card(pid).video_status = 'Client Approval';
    const ask = async () => { await p9.evaluate((id) => svpStatusSheet(id, 'video'), pid); await sleep(600); await p9.locator('#svp .svp-st[data-s="Tweaks Needed"]').click(); await sleep(800); };
    await ask();
    ok(/^What should/.test(await p9.locator('#svp .svp-askc .svp-sh').innerText()) && await p9.locator('#svp .svp-askc [data-k=plain]').count() === 1, '"Tweaks needed" asks what should change, or sets it without a note');
    await p9.locator(box).fill('Shorter start'); await p9.goBack(); await sleep(600);
    ok(await p9.evaluate((id) => svpPost(id).video_status, pid) === 'Client Approval', 'Back changes nothing');
    await ask();
    ok(await p9.locator(box).inputValue() === 'Shorter start', 'and what was typed is in the box again');
    // It is one choice, kept like every other (413): said at once without internet, sent whole when that is back, once.
    const kept = () => p9.evaluate((id) => { const k = svpUnsaved(id); return [svpTrouble(id), k?.edits.video_status || '', k?.asks?.video?.body || '', svpPost(id).video_status].join(); }, pid), notes = () => JSON.parse(S.card(pid).video_tweaks || '[]').filter((n) => n.body === 'Shorter start').length;
    await S.ctx.setOffline(true); await p9.locator('#svp .svp-askc .svp-main1').click(); await sleep(900);
    ok(await kept() === 'fail,Tweaks Needed,Shorter start,Client Approval' && /Not saved/.test(await p9.locator('.sv-toast').last().innerText()), `without internet a change that is asked for is kept with its words and says it is not saved (${await kept()})`);
    await S.ctx.setOffline(false);
    for (let i = 0; i < 40 && S.card(pid).video_status !== 'Tweaks Needed'; i++) await sleep(250);
    await sleep(600);
    ok(S.card(pid).video_status === 'Tweaks Needed' && notes() === 1 && await kept() === ',,,Tweaks Needed', `back online the words and the status go out together, once (${S.card(pid).video_status}, ${notes()} note, ${await kept()})`);
    S.card(pid).caption_status = 'Client Approval';   // what the page is given next is what the server has
    const both = await p9.evaluate(async (id) => { const p = svpPost(id), box = 'cal|' + calClientSlug(calState.client) + '|' + id + '|caption'; p.caption_status = 'Client Approval';
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false }); await svpAskSend(id, 'caption', 'Shorter words', ''); svpKeepEdit(id, { caption: 'New words' }, { caption: p.caption }); svpLetGo(id, ['caption']);
      const still = svpUnsaved(id)?.asks?.caption?.body; svpSetStatus(id, 'caption', 'Approved'); await new Promise((r) => setTimeout(r, 300));
      return [still, svpPost(id).caption_status, !!svpUnsaved(id)?.asks?.caption, svpRvKept(box)].join(); }, pid);
    ok(both === 'Shorter words,Approved,false,Shorter words', `new words of the caption do not take the note away, a later status does and its words are in the box again (${both})`);
    await p9.close();
  }

  // A client's own link: an answer they were told is kept, refused when it goes out (500), stays on its part with its words, also after closing twice.
  if (here(3)) {
    const F = require('./fixtures/review-stage-fixture.js'), server = await require('../docs/syncview-design/tests/prod-test-utils.js').serveStatic(), origin = 'http://127.0.0.1:' + server.address().port;
    const t = await F.open(S.ctx.browser(), origin, { stage: 'client', flags: 'on', polish: true, linkedParts: true, mergeComments: true, nativeReceipts: true, project: true, width: 390, height: 844 });
    let net = 'ok', p = t.page;
    await t.ctx.addInitScript(() => { try { localStorage.setItem('sv-phone-ui', 'new'); } catch (e) {} });
    await t.ctx.route(/\/(production-write|calendar-upsert|calendar-card-write)/, (route) => net === 'ok' || route.request().method() !== 'POST' ? route.fallback() : net === 'off' ? route.abort() : route.fulfill({ status: 500, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":false,"error":"write_failed"}' }));
    const card = '#svp .svp-c-rev .svp-rvc:not([inert]) ', shut = card + '[data-r=no]';
    const open = async () => { await p.goto(origin + '/index.html?' + new URLSearchParams({ c: F.CLIENT, v: 'calendar', t: F.TOKEN }), { waitUntil: 'domcontentloaded' }); await p.waitForSelector(shut, { timeout: 20000 }); };
    const again = async () => { const q = await t.ctx.newPage(); q.on('pageerror', (e) => errs.push(String(e && e.message || e))); await p.close(); p = q; await open(); await sleep(3500); };
    await open(); await sleep(800);
    const at = await p.evaluate(() => { const c = document.querySelector('#svp .svp-c-rev .svp-rvc:not([inert])'); return { id: c.dataset.id, part: c.querySelector('.svp-tabs [aria-current]').dataset.p }; });
    const see = () => p.evaluate(({ id, part }) => svpCItem(svpPost(id)).parts.find((x) => x.key === part), at);
    net = 'off'; await p.locator(shut).click(); await sleep(700); await p.locator('#svp .svp-askc textarea').fill('Start with the second sentence'); await p.locator('#svp .svp-askc .svp-main1').click(); await sleep(1500);
    net = 'bad'; await again(); const first = await see(); await again(); const second = await see();
    ok([first, second].every((x) => x.st === 'wait' && x.bad && /not sent\. Your words are kept/.test(x.say)), `client: a kept request that was refused says so on its part, also after a second close (${second.say})`);
    ok(await p.evaluate(({ id, part }) => svpCWords(id + '|' + part), at) === 'Start with the second sentence', 'client: and its words are in the box');
    net = 'ok'; const why = await p.evaluate(({ id, part }) => svpCChange(id, part, svpCWords(id + '|' + part)), at), then = await see();
    ok(!why && then.st === 'chg' && !then.bad && !await p.evaluate(({ id, part }) => svpCWords(id + '|' + part), at), `client: sent again it is over, and the box is empty (${why || then.st})`);
    // What is with the team never shows, also when they answered it in this visit: no picture, no words, no slides.
    const team = await p.evaluate(async ({ id, part }) => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms)), q = svpPost(id), hold = () => svpCItem(svpPost(id)).parts.find((x) => x.key === part)?.hold || '', asked = hold();
      q[part + '_status'] = 'In Progress'; q.caption = 'Half written'; q.caption_status = 'In Progress'; q.thumbnail_url = 'https://drive.google.com/drive/folders/aaaaaaaaaaaaaaaaaaaaaaaaa'; q.graphic_status = 'For SMM Approval'; q.graphic_deliverable_id = q.graphic_deliverable_id || 'g';
      const view = calState.view; calState.view = 'organizer'; const parts = svpCItem(q).parts.map((x) => x.hold), seen = [_calClientPartLocked(q, 'caption'), svpPicUrl(q)];
      calState.view = view; await wait(50); return [asked, parts.every(Boolean), seen.join()];
    }, at);
    ok(/Your team is making the change/.test(team[0]) && team[1] && team[2] === 'true,', `client: a part that is with the team is shut, also one they answered just now (${team.join(' / ')})`);
    // The team took the caption back a moment before the approval, and this phone has not heard of it: its new words stay off the screen.
    const row = (route) => /[?&]id=eq\./.test(route.request().url()) && /select=[^&]*caption_status/.test(route.request().url()) ? route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify([{ id: decodeURIComponent(route.request().url().match(/[?&]id=eq\.([^&]+)/)[1]), status: 'In Progress', video_status: 'Approved', graphic_status: 'Approved', caption_status: 'In Progress', caption: 'Unfinished team words' }]) }) : route.fallback();
    await t.ctx.route(/\/rest\/v1\/calendar_posts\?/, row);
    const back = await p.evaluate(async () => {
      const q = svpCMine().find((x) => !x.ref && String(x.caption || '').trim()) || svpCMine()[0]; q.caption = 'Words they read'; q.caption_status = 'Client Approval'; svpTell('cal'); await new Promise((r) => setTimeout(r, 300));
      let seen = 0; const look = setInterval(() => { if (/Unfinished team words/.test(document.body.innerText)) seen++; }, 15), why = await svpCApprove(q.id, 'caption');
      const part = svpCItem(svpPost(q.id)).parts.find((x) => x.key === 'caption'); await new Promise((r) => setTimeout(r, 600)); clearInterval(look);
      return [why, !!part && !part.hold, seen];
    });
    await t.ctx.unroute(/\/rest\/v1\/calendar_posts\?/, row);
    ok(back[0] === 'Your team changed this post' && !back[1] && !back[2], `client: a caption taken back just before the approval is not approved, and its new words do not show (${back.join(' / ')})`);
    // A sample they approved stays in sight under Samples, and never on a day of the month.
    const sample = await p.evaluate(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms)), q = calState.posts.find((x) => svpCItem(x)), text = () => { const v = document.querySelector('#svp .svp-c-cal') || document.querySelector('#svp .svp-main > .svp-v:not([hidden])'); return v.innerText.replace(/\s+/g, ' '); };
      Object.assign(q, { sample: '1', scheduled_date: '', caption_status: 'N/A', status: 'Approved', video_status: 'Approved', graphic_status: 'Approved' }); svpCGo('calendar'); await wait(700);
      const list = text(); [...document.querySelectorAll('#svp button')].find((b) => b.textContent.trim() === 'Month').click(); await wait(500);
      return [/Samples .* Sample .*Approved/.test(list), !/Sample/.test(text()), list.slice(-160)];
    });
    ok(sample[0] && sample[1], `client: a sample they approved is still under Samples, and not in the month (${sample.join(' / ')})`);
    // A full phone: refused before anything goes out, so there is never half an answer.
    let out = 0; p.on('request', (r) => { if (r.method() === 'POST' && /\/(production-write|calendar-upsert|calendar-card-write)/.test(r.url())) out++; });
    const full = await p.evaluate(async () => {
      const q = svpCMine().find((x) => svpCParts(x).some((y) => y[1] === 'wait')), part = q && svpCParts(q).find((y) => y[1] === 'wait')[0]; if (!q) return ['no post waits'];
      const put = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (String(v).length > String(this.getItem(k) || '').length) throw new DOMException('full', 'QuotaExceededError'); return put.call(this, k, v); };
      try { return [await svpCChange(q.id, part, 'Words on a full phone'), svpCState(svpPost(q.id), part), svpCWords(q.id + '|' + part)]; } finally { Storage.prototype.setItem = put; }
    });
    ok(/phone is full/.test(full[0]) && full[1] === 'wait' && full[2] === 'Words on a full phone' && !out, `client: a full phone says so before anything is sent, and keeps the words (${full.join(' / ')}, ${out} sent)`);
    await t.ctx.close(); server.close();
  }

  // A client's own link, the line gone between two answers: the task of the first has it, its post not yet. The second reaches its task too.
  if (here(3)) {
    const F = require('./fixtures/review-stage-fixture.js'), server = await require('../docs/syncview-design/tests/prod-test-utils.js').serveStatic(), origin = 'http://127.0.0.1:' + server.address().port;
    const t = await F.open(S.ctx.browser(), origin, { stage: 'client', flags: 'on', polish: true, linkedParts: true, mergeComments: true, nativeReceipts: true, project: true, width: 390, height: 844 }), p = t.page, told = [];
    p.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    let cut = false; const door = /\/(functions|rest)\/v1\//, saves = /\/(production-write|calendar-upsert|calendar-card-write)/;      // chromium still answers a mocked request offline
    await t.ctx.addInitScript(() => { try { localStorage.setItem('sv-phone-ui', 'new'); } catch (e) {} });
    await t.ctx.route(door, (route) => {
      if (cut) return route.abort();
      if (route.request().method() !== 'POST' || !saves.test(route.request().url())) return route.fallback();
      const b = JSON.parse(route.request().postData() || '{}'), task = /production-write/.test(route.request().url());
      if (!task) { cut = true; return route.abort(); }
      if (b.operation === 'status' && !b.reconcile_only) told.push(b.id); return route.fallback();
    });
    await p.goto(origin + '/index.html?' + new URLSearchParams({ c: F.CLIENT, v: 'calendar', t: F.TOKEN }), { waitUntil: 'domcontentloaded' }); await p.waitForSelector('#svp .svp-c-rev .svp-rvc:not([inert])', { timeout: 20000 }); await sleep(800);
    const it = await p.evaluate(() => { const q = svpCMine().find((x) => ['video', 'graphic'].every((k) => x[k + '_status'] === 'Client Approval' && x[k + '_deliverable_id'])); return q && { id: q.id, video: q.video_deliverable_id, graphic: q.graphic_deliverable_id }; });
    if (it) { await p.evaluate(({ id }) => { svpCApprove(id, 'video'); }, it); for (let i = 0; i < 60 && !cut; i++) await sleep(50); await t.ctx.setOffline(true); await sleep(300); await p.evaluate(({ id }) => { svpCApprove(id, 'graphic'); }, it); await sleep(2500); }
    await t.ctx.unroute(door); await t.ctx.route(saves, (route) => { const b = JSON.parse(route.request().postData() || '{}'); if (/production-write/.test(route.request().url()) && b.operation === 'status' && !b.reconcile_only) told.push(b.id); return route.fallback(); });
    await t.ctx.setOffline(false); for (let i = 0; it && i < 60 && !told.includes(it.graphic); i++) await sleep(250); await sleep(2500);
    const end = it && await p.evaluate(({ id }) => ['video', 'graphic'].map((k) => svpPost(id)[k + '_status']).join(), it);
    ok(it && told.includes(it.video) && told.includes(it.graphic) && end === 'Approved,Approved', `client: two answers with the line gone between them both reach their task (${it ? [told.filter((x) => x === it.video).length, told.filter((x) => x === it.graphic).length, end] : 'no such post'})`);
    await t.ctx.close(); server.close();
  }

  // A change the server refused, and a teammate on the same post meanwhile: a platform that is not in yet comes along with the next save,
  // and the app finishing an older status by itself never puts it over a teammate's newer one.
  if (here(3)) {
    const q = await at(390, 844, 'new'), id = await q.evaluate(() => calState.posts.find((p) => p.name).id), c = S.card(id), d = S.deliv.find((x) => x.id === c.video_deliverable_id), kept = { platforms: c.platforms, caption: c.caption, video_status: c.video_status, color: c.color, work: d.status };
    let bad = false, half = false, cut = false, slow = 0; const door = /functions\/v1\/(calendar-card-write|calendar-upsert|production-write)/;
    const rule = async (route) => { if (route.request().method() !== 'POST') return route.fallback(); if (cut) return route.abort(); if (bad || half && !/production-write/.test(route.request().url())) return route.fulfill({ status: 500, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":false,"error":"write_failed"}' }); if (slow) await sleep(slow); return route.fallback(); };
    await S.ctx.route(door, rule);
    const has = await q.evaluate((x) => _calPostPlatforms(svpPost(x)), id), free = await q.evaluate((h) => CAL_PLATFORMS.map((x) => x.key).filter((k) => !h.includes(k)), has), tap = (k) => q.locator(`#svp .svp-sheet [data-a="p:${k}"]`).click();
    await q.evaluate(([x, on]) => { calState.settings = Object.assign({}, calState.settings, { enabled_platforms: on }); svpPlatforms(x); }, [id, has.concat(free.slice(0, 2))]); await sleep(600);
    bad = true; await tap(free[0]); await sleep(1200); bad = false;
    // Read again, then another own save is out for a moment while the next platform is tapped.
    const read = () => q.evaluate(() => loadCalendarPosts({ background: true, skipCache: true }));
    S.setCardField(id, { caption: 'Words of a teammate' }, 'teammate'); await read(); await sleep(600);
    slow = 900; await q.evaluate((x) => { svpPost(x).color = 'red'; (_calPendingEdits[x] ||= {}).color = 'red'; _calFlushCardSave(x); }, id); await sleep(150); await tap(free[1]); await sleep(4500); slow = 0;
    const now = String(S.card(id).platforms).split(',');
    ok([...has, free[0], free[1]].every((k) => now.includes(k)) && await q.evaluate((x) => !svpTrouble(x), id), `a platform that was refused goes in with the next one, also after the post was read again and beside another save (${now})`);
    // Two statuses of his own, the second refused; then a teammate's. The app finishes the first by itself when the line is back.
    await q.evaluate((x) => svpSetStatus(x, 'video', 'Kasper Approval'), id); await sleep(1800);
    bad = true; await q.evaluate((x) => svpSetStatus(x, 'video', 'Client Approval'), id); await sleep(1500);
    d.status = 'smm_approval'; d.status_at = d.updated_at = new Date().toISOString(); S.setCardField(id, { video_status: 'For SMM Approval' }, 'teammate');
    bad = false; await S.ctx.setOffline(true); await sleep(600); await S.ctx.setOffline(false); await read(); await sleep(5000);
    const end = [S.card(id).video_status, d.status, await q.evaluate((x) => svpTrouble(x), id)];
    ok(end.join() === 'For SMM Approval,smm_approval,ask', `a status that was refused asks before it goes over a teammate's newer one (${end})`);
    // His status is in, the save of the post itself is not, and a teammate moves the part on: his next change goes out without that status.
    await q.evaluate((x) => { svpLetGo(x); }, id); S.setCardField(id, { video_status: 'Kasper Approval' }, 'teammate'); d.status = 'kasper_approval'; await read(); await sleep(1500);
    half = true; await q.evaluate((x) => svpSetStatus(x, 'video', 'Client Approval'), id); await sleep(1000); const took = d.status;
    S.setCardField(id, { video_status: 'Client Approval', video_status_at: new Date().toISOString() }, 'trigger'); await sleep(50);
    d.status = 'smm_approval'; d.status_at = d.updated_at = new Date().toISOString(); S.setCardField(id, { video_status: 'For SMM Approval', video_status_at: d.status_at }, 'teammate'); half = false;
    await q.evaluate((x) => { svpPost(x).color = 'indigo'; (_calPendingEdits[x] ||= {}).color = 'indigo'; _calFlushCardSave(x); }, id); await sleep(3500);
    const next = [took, S.card(id).video_status, S.card(id).color, await q.evaluate((x) => svpPost(x).video_status + ' ' + svpTrouble(x), id)];
    ok(next.join() === 'client_approval,For SMM Approval,indigo,For SMM Approval ', `the next change on a post leaves out an older status a teammate moved on (${next})`);
    // An older status that is still being finished never goes out behind the newer one the same person picked, also when the app looks at it
    // while that one is on its way. And back to an earlier one is a pick of its own, not the receipt of the first.
    await q.evaluate((x) => { svpLetGo(x); }, id); await read(); await sleep(1200);
    half = true; await q.evaluate((x) => svpSetStatus(x, 'video', 'Approved'), id); await sleep(900); half = false; slow = 700;
    let hold = true; const reads = /\/rest\/v1\/calendar_posts\?/, late = async (route) => { if (hold) await sleep(500); return route.fallback().catch(() => {}); };      // let go with hold, as above await S.ctx.route(reads, late);
    await q.evaluate(async (x) => { svpSetStatus(x, 'video', 'Kasper Approval'); for (let i = 0; i < 400 && !_calSaveInFlight[x]; i++) await new Promise((r) => setTimeout(r, 5)); _calRetrySave(x); }, id); await sleep(6000); slow = 0; hold = false;
    const last = [S.card(id).video_status, d.status, await q.evaluate((x) => svpPost(x).video_status + ' ' + svpTrouble(x), id)];
    half = true; for (const w of ['Approved', 'Client Approval', 'Approved']) { await q.evaluate(([x, w]) => { svpSetStatus(x, 'video', w); }, [id, w]); await sleep(900); } half = false; await sleep(5000);
    const aba = [S.card(id).video_status, d.status];
    ok(last.join() === 'Kasper Approval,kasper_approval,Kasper Approval ' && aba.join() === 'Approved,approved', `an older status never comes back over the newer one, and a way back is sent (${last} / ${aba})`);
    // The line cut a change off, and the same person's second tab saved another one: back online this tab does not send its old one over it.
    const paint = kept.color === 'amber' ? 'red' : 'amber', theirs = kept.color === 'emerald' ? 'indigo' : 'emerald';
    cut = true; await q.evaluate(([x, v]) => { svpPost(x).color = v; (_calPendingEdits[x] ||= {}).color = v; _calFlushCardSave(x); }, [id, paint]); await sleep(1500); cut = false;
    const held = await q.evaluate((x) => svpUnsaved(x)?.edits.color, id); S.setCardField(id, { color: theirs }, 'teammate');
    await q.evaluate(() => { localStorage.removeItem('svp_unsaved_v1'); dispatchEvent(new StorageEvent('storage', { key: 'svp_unsaved_v1' })); }); await read(); await sleep(600);
    await S.ctx.setOffline(true); await sleep(500); await S.ctx.setOffline(false); await sleep(4000);
    ok(held === paint && S.card(id).color === theirs, `a change of this tab that was cut off never goes over a newer one from the second tab (${held}, ${S.card(id).color})`);
    await S.ctx.unroute(door, rule); await q.evaluate((x) => svpLetGo(x), id); await q.close(); S.setCardField(id, { platforms: kept.platforms, caption: kept.caption, video_status: kept.video_status, color: kept.color || '' }, 'teammate'); d.status = kept.work;
  }

  // From the app itself: a part nobody started says To do, and In Progress is then a real choice that starts its task; a post
  // that still goes out after a change was asked says so on its card and on Today, with both answers. And held sideways the
  // message after a save lies on nothing that can be pressed.
  if (here(3)) {
    const c = S.card(pid), d = S.deliv.find((x) => x.id === c.video_deliverable_id), later = new Date(Date.now() + 864e5).toISOString(), net = { side: 'instagram', id: 'n1', name: 'instagram', status: 'scheduled', due: later, made: new Date(Date.now() - 864e5).toISOString() };
    Object.assign(c, { status: 'In Progress', video_status: 'In Progress', scheduled_date: later.slice(0, 10), updated_at: new Date().toISOString() }); d.status = 'todo';
    let let_go = 0;
    await S.ctx.route(/rest\/v1\/clients/, (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify([{ slug: c.client, display_name: 'Fixture Client', active: true, kind: 'client' }]) }));      // Today leaves a test client out
    // The library answers one id at a time; the app asks for several at once.
    await S.ctx.route(/production_deliverables_browser_v1.*id=in\./, (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(S.deliv.filter((x) => decodeURIComponent(route.request().url()).includes(x.id))) }));
    await S.ctx.route('**/functions/v1/instagram-upload', (route) => {
      const a = JSON.parse(route.request().postData() || '{}').action, send = (b) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: true, ...b }) });
      if (a === 'let_go') { let_go++; return send({}); }
      return a === 'failed_cards' ? send({ cards: [], changed: let_go ? [] : [{ id: pid, client: c.client, name: c.name, by: 'client', text: 'Use the new logo', nets: [net] }] }) : a === 'card_posts' ? send({ cards: {} }) : route.fallback();
    });
    const p = await at(390, 844, 'new'), bar = () => p.evaluate((id) => document.querySelector(`#svp .svp-card[data-id="${id}"] [data-part=video]`)?.textContent.trim(), pid);
    await p.evaluate((id) => svpCalShow(id), pid); await sleep(1500);
    ok(await bar() === 'VideoTo do', `a part nobody started says To do (${await bar()})`);
    await p.locator(`#svp .svp-card[data-id="${pid}"] [data-part=video]`).click(); await sleep(500);
    const ticked = await p.locator('#svp .svp-pick [aria-pressed=true]').count();
    await p.locator('#svp .svp-pick .svp-st', { hasText: 'In Progress' }).click(); await sleep(1500);
    ok(!ticked && await bar() === 'VideoIn Progress' && d.status === 'in_progress', `nothing is ticked there, and In Progress starts its task (${ticked}, ${await bar()}, ${d.status})`);
    // Set all to In Progress without internet starts it when the internet is back; and back from Approved it never says To do.
    d.status = 'todo'; await p.evaluate(([c, id]) => svWhoStarted(svpPost(id), c, false), ['video', pid]); await sleep(400); const todo = await bar();
    await S.ctx.setOffline(true); S.offline = true; await p.evaluate((id) => svpSetAll(id), pid); await sleep(500); await p.locator('#svp .svp-pick .svp-st', { hasText: 'In Progress' }).click(); await sleep(1500);
    const off = [d.status, await p.evaluate((id) => svpTrouble(id), pid)].join(); await S.ctx.setOffline(false); S.offline = false; await sleep(3500);
    ok(todo === 'VideoTo do' && off === 'todo,fail' && d.status === 'in_progress' && await bar() === 'VideoIn Progress' && !await p.evaluate((id) => svpTrouble(id), pid), `Set all statuses to In Progress without internet is kept and starts the task later (${todo}, ${off}; ${d.status}, ${await bar()}, ${await p.evaluate((id) => svpTrouble(id) + JSON.stringify(svpUnsaved(id)?.edits || {}), pid)})`);
    d.status = 'todo'; await p.evaluate(([c, id]) => svWhoStarted(svpPost(id), c, false), ['video', pid]);
    await p.evaluate((id) => void svpSetStatus(id, 'video', 'Approved'), pid); await sleep(1500); await p.locator('.sv-toast-action', { hasText: 'Undo' }).click(); await sleep(300); const back = await bar(); await sleep(1500);
    ok(back === 'VideoIn Progress' && await bar() === back && d.status === 'in_progress', `a part put back on In Progress says so at once, not To do (${back}, ${await bar()}, ${d.status})`);
    await p.setViewportSize({ width: 844, height: 390 }); await sleep(900); await p.evaluate((id) => svpCalShow(id), pid); await sleep(900);
    const over = async () => p.evaluate(() => { const t = document.querySelector('body > .sv-toast.show')?.getBoundingClientRect(); return !t ? 'no message' : [...document.querySelectorAll('#svp .svp-strip .svp-st, #svp .svp-strip [data-play], #svp .svp-bar button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width && r.left < t.right && r.right > t.left && r.top < t.bottom && r.bottom > t.top; }).map((b) => b.textContent.trim()).join(); });
    for (const [w, h] of [[844, 390], [667, 375]]) { await p.setViewportSize({ width: w, height: h }); await sleep(700); await p.evaluate(() => svpSay('Video: In Progress', 'Undo', () => {})); await sleep(600); const on = await over(); ok(on === '', `held sideways (${w}x${h}) the message lies on no status and no button (${on})`); }
    await p.setViewportSize({ width: 390, height: 844 });
    await p.evaluate(() => svpGo('today')); await sleep(3500);
    const row = p.locator('#svp .svp-tr').first(), words = await row.innerText();
    ok(/Still going out/.test(words) && /Client: Use the new logo/.test(words) && /Let it go out/.test(words) && /Cancel post/.test(words), `Today: a post that still goes out says what was asked, with both answers (${words.replace(/\n+/g, ' / ')})`);
    await p.setViewportSize({ width: 320, height: 568 }); await sleep(500);
    const at3 = await row.evaluate((el) => { const t = el.querySelector('.svp-tn.is-at span'), b = t.getBoundingClientRect(), c = t.parentNode.getBoundingClientRect(); return [t.textContent, b.right <= c.right + 1 && b.bottom <= c.bottom + 1].join(); });
    ok(/^\w+ \d+ \w+ \d+:\d\d [AP]M,true$/.test(at3.replace(/\u202f/g, ' ')) , `its day and hour are read in full on a small phone too (${at3})`);
    await p.setViewportSize({ width: 390, height: 844 }); await sleep(400);
    await row.locator('[data-act=letgo]').click(); await sleep(2500);
    ok(let_go === 1 && !/Still going out/.test(await p.evaluate(() => document.querySelector('#svp .svp-tls').textContent)), `and Let it go out is kept once, then the row goes (${let_go})`);
    // Signed out on Today and in again: it reads by itself.
    await S.ctx.route('**/functions/v1/staff-sign-in', async (route) => route.request().method() === 'OPTIONS' ? route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } }) : route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: true, pass: 'svp_made_up', role: who.role, member: who.member }) }));
    const who = await p.evaluate(() => _syncviewStaffIdentityLoad());
    await p.evaluate(() => { _syncviewStaffSignOut(); }); await p.waitForSelector('#staffIdentityKey', { timeout: 8000 }); await p.locator('#staffIdentityKey').fill('svp_made_up_code'); await p.locator('#staffIdentitySubmit').click();
    await p.waitForFunction(() => document.querySelector('#svp .svp-tls h1') && !document.querySelector('#svp .svp-tls .svp-skel'), null, { timeout: 9000 }).catch(() => {});
    ok(await p.evaluate(() => svpHere() === 'today' && !!document.querySelector('#svp .svp-tls h1') && !document.querySelector('#svp .svp-tls .svp-skel')), 'signed out on Today and in again, Today fills by itself');
    await S.ctx.unroute('**/functions/v1/staff-sign-in');
    // Two quick taps on one spot.
    const twice = await p.evaluate(async (id) => {
      svpGo('calendar'); await new Promise((r) => setTimeout(r, 900)); svpCalShow(id); await new Promise((r) => setTimeout(r, 700));
      return !!document.querySelector(`#svp .svp-card[data-id="${id}"] [data-part=video]`);
    }, pid);
    if (twice) {
      const b = await p.locator(`#svp .svp-card[data-id="${pid}"] [data-part=caption]`).boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2, was = c.caption_status;
      await p.mouse.click(x, y); await sleep(200); await p.mouse.click(x, y); await sleep(1200);
      ok(c.caption_status === was && await p.locator('#svp .svp-sheet').count() === 1, 'a status bar tapped twice on one spot opens its sheet and chooses nothing');
    }
    await p.close();
  }

  if (here(3)) {
    // Kasper's last answer counts, and what he is told about Scrap is what happens.
    const p = await at(390, 844, 'new');
    const last = await p.evaluate(async () => {
      const read = _calReadFreshCardStamp, send = _kasperSend, wait = _kasperSendCard;
      const go = async (theirs) => {
        const post = { ...calState.posts[0], id: 'last1', video_status: 'Tweaks Needed' };
        post._patchBase = { ..._kasperPatchSnapshot(post), video_status: theirs };
        _calReadFreshCardStamp = async () => ({ ...post, video_status: theirs });
        let sent = 0;        // the first is the look at the card, what comes after it goes out
        _kasperSend = async (send) => { if (!sent++) return send(); throw new Error('goes'); };
        _kasperSendCard = async () => { throw new Error('goes'); };
        return _kasperPersistPostWrite({ slug: 'x', post, _overtaken: { keys: ['video_status'], base: { video_status: 'Kasper Approval' } } }, { comps: ['video'], answered: { video: 'Client Approval' } }).then(() => 'goes', (e) => e._kasperConflict ? 'asked' : 'goes');
      };
      try { return [await go('Client Approval'), await go('Approved')].join(); } finally { _calReadFreshCardStamp = read; _kasperSend = send; _kasperSendCard = wait; }
    });
    ok(last === 'goes,asked', `his change on a part goes out over his own approval that landed late, and a teammate's answer still stops it (${last})`);
    // The line drops while the card is read again between two saves; and a refused answer on one part, taken back while another part was answered.
    const kept = await p.evaluate(async () => {
      const read = _calReadFreshCardStamp, send = _kasperSend, wait = _kasperSendCard;
      const post = { ...calState.posts[0], id: 'last2', video_status: 'Tweaks Needed' };
      post._patchBase = { ..._kasperPatchSnapshot(post), video_status: 'Client Approval' };
      let reads = 0, looked = 0;
      _calReadFreshCardStamp = async (a, b, c, loud) => { reads++; if (reads < 3) { if (loud) throw new TypeError('Failed to fetch'); return null; } return { ...post, video_status: 'Client Approval' }; };
      _kasperSend = async (go, ...rest) => { if (!looked++) return send(go, ...rest); throw new Error('goes'); };
      _kasperSendCard = async () => { throw new Error('goes'); };
      let went;
      try { went = await _kasperPersistPostWrite({ slug: 'x', post, _overtaken: { keys: ['video_status'], base: { video_status: 'Kasper Approval' } } }, { comps: ['video'], answered: { video: 'Client Approval' } }).then(() => 'goes', (e) => e._kasperConflict ? 'asked' : 'goes'); }
      finally { _calReadFreshCardStamp = read; _kasperSend = send; _kasperSendCard = wait; }
      const prev = { video_status: 'Kasper Approval', kasper_approved_after_tweaks: '', kasper_seen: '', kasper_approved_at: '' }, made = { video_status: 'Tweaks Needed', graphic_status: 'Kasper Approval', kasper_approved_after_tweaks: 'video', kasper_seen: '', kasper_approved_at: '' };
      const card = { ...made, graphic_status: 'Client Approval', kasper_approved_after_tweaks: 'video,graphic', kasper_seen: 'graphic', kasper_approved_at: 'now' };
      _kasperPutBack(card, prev, made);
      return [went, reads, card.video_status, card.kasper_approved_after_tweaks, card.kasper_seen, card.kasper_approved_at].join();
    });
    ok(kept === 'goes,3,Kasper Approval,graphic,graphic,now', `a line that drops between his two saves is waited for, and taking back one part leaves the answer on another (${kept})`);
    const scrap = await p.evaluate(async () => {
      const was = [_calPostLinearComment, _kasperPersistPost, _calCompLinked, _kasperReadOne], says = () => document.querySelector('.sv-toast')?.textContent || '', rest = (ms) => new Promise((r) => setTimeout(r, ms));
      const item = (id) => { const it = { slug: 'x', client: 'x', post: { ...calState.posts[0], id, video_status: 'Kasper Approval', graphic_status: 'Kasper Approval', caption_status: 'Kasper Approval' } }; _kasperState.items.push(it); const there = { post: { ...it.post } }; _kasperReadOne = async () => there; };
      let tries = 0; _calCompLinked = () => true; _kasperPersistPost = async () => {};
      const kept = (id) => (localStorage.syncview_write_ui_source_repairs_v1 || '').includes(id);
      try {
        _calPostLinearComment = async () => { if (++tries < 2) throw new TypeError('Failed to fetch'); return { skipped: true }; };
        item('scrap1'); const run = _kasperScrapRun('scrap1', {}); await rest(500);
        const early = says(), away = _kasperScrapping.has('scrap1'), done = await run, out = [tries, away, done, /not scrapped/.test(early)];
        // Refused: he is told, and what was written down for a later resend goes too.
        _calPostLinearComment = async () => { localStorage.syncview_write_ui_source_repairs_v1 = JSON.stringify([{ key: 'k', token: 't', surface: 'calendar', client_slug: 'x', post_id: 'scrap2', principal: 'p', edits: {}, intents: [{ key: 'i', comment: { id: 'note2' } }], source_at: new Date().toISOString(), created_at: Date.now() }]); throw Object.assign(new Error('no'), { status: 409 }); };
        const rows = _writeUiRepairJournalRead; item('scrap2'); const no = await _kasperScrapRun('scrap2', { noteId: 'note2' }); await rest(100);
        return [...out, no, /not scrapped/.test(says()), kept('note2'), !rows().unknown].join();
      } finally { [_calPostLinearComment, _kasperPersistPost, _calCompLinked, _kasperReadOne] = was; _kasperState.items = _kasperState.items.filter((x) => !/^scrap/.test(x.post.id)); localStorage.removeItem('syncview_write_ui_source_repairs_v1'); }
    });
    ok(scrap === '2,true,true,false,false,true,false,true', `Scrap without internet waits and says nothing false; refused it says so, and nothing scraps the clip later (${scrap})`);
    const order = await p.evaluate(async () => {
      const was = [_kasperReadOne, _kasperApproveComp, _kasperScrapClip], went = [];
      const post = { ...calState.posts[0], id: 'order1', video_status: 'Kasper Approval', graphic_status: 'Kasper Approval', caption_status: 'Kasper Approval' }, it = { slug: 'x', client: 'x', post };
      _kasperState.items.push(it); _kasperReadOne = async () => ({ post: { ...post } });
      const approve = _kasperPressKeep({ act: 'approve', pid: 'order1', slug: 'x', client: 'x', name: 'x', comps: ['video'], seen: { video: _kasperPartSeen(post, 'video') } });
      const scrap = window._kasperScrapKeep('order1');
      try {
        const down = !!localStorage['syncview_kasper_press_v1:' + scrap.id] || Object.values({ ...localStorage }).some((v) => v.includes(scrap.noteId));
        const out = await _kasperFits(approve, () => 'Client Approval', 'Approve')(['video'], 1).then(() => 'goes', (e) => e._kasperScrapped ? 'stays' : 'other');
        _kasperApproveComp = async () => { went.push('approve'); }; _kasperScrapClip = async () => { went.push('scrap'); };
        await _kasperResumeCard([approve, scrap], it);
        return [down, out, went.join('+')].join();
      } finally { [_kasperReadOne, _kasperApproveComp, _kasperScrapClip] = was; _kasperPressDone(approve); _kasperPressDone(scrap); _kasperState.items = _kasperState.items.filter((x) => x !== it); }
    });
    ok(order === 'true,stays,scrap', `Scrap is written down at the press, and an approval from just before it does not reach the client any more, also after closing (${order})`);
    // Two kept notes of his on one post, all approved and then scrapped: the older one says nothing any more. A part the manager brought back since stays back.
    const notes = await p.evaluate(() => {
      const K = 'Kasper Approval', C = 'Client Approval', N = 'N/A', at = '2027-03-01T10:00:00.000Z';
      const row = (key, source_at, was, to) => ({ key, source_at, edits: { video_status: to }, was: { video_status: was } });
      const ask = (now, since, rows) => {
        const group = { records: rows, edits: Object.assign({}, ...rows.map((r) => r.edits)), intents: [{ operation: 'status', component: 'video', _repair_key: rows[0].key }] };
        const ahead = _writeUiNewerThanNote(group, { video_status: now, video_status_at: since });
        return [ahead.video_status || group.edits.video_status, !!group.intents[0].over].join(':');
      };
      const yes = row('yes', at, K, C), scrap = row('scrap', '2027-03-01T10:00:02.000Z', C, N);
      return [ask(C, at, [scrap, yes].reverse()), ask(N, at, [yes, scrap]), ask(N, at, [yes]), ask(K, at, [yes]), ask(K, '2027-03-01T10:09:00.000Z', [yes, scrap]), ask('Approved', at, [yes])].join();
    });
    ok(notes === 'N/A:true,N/A:true,N/A:true,Client Approval:false,Kasper Approval:true,Approved:true', `an older kept answer of Kasper never comes over a newer one at the next opening (${notes})`);
    const again = await p.evaluate(async () => {
      const was = [_kasperReadOne, _kasperPersistPost, _calPostLinearComment], out = [], says = () => [...document.querySelectorAll('.sv-toast')].pop();
      try {
        _calPostLinearComment = async () => ({ native_committed: true });
        for (const theirs of ['Approved', 'Kasper Approval']) {
          const post = { ...calState.posts[0], id: 'half1', video_status: theirs }; let saved = 0;
          _kasperReadOne = async () => ({ slug: 'x', client: 'x', post: { ...post }, _saving: {}, _errors: {} }); _kasperPersistPost = async () => { saved++; };
          document.querySelectorAll('.sv-toast').forEach((x) => x.remove());
          const press = _kasperPressKeep({ act: 'change', pid: 'half1', slug: 'x', client: 'x', name: 'x', comps: ['video'], note: { id: 'half1n', body: 'Bigger' }, seen: { video: _kasperPartSeen({ ...post, video_status: 'Kasper Approval' }, 'video') } });
          press.half = 'status'; _kasperPressDone(press);
          _svpKHalfSay(press); says().querySelector('button').click(); await new Promise((r) => setTimeout(r, 700));
          out.push(saved, /Someone else just changed the video/.test(document.body.innerText) ? 'moved' : /Saved/.test(document.body.innerText) ? 'saved' : 'nothing', Object.values({ ...localStorage }).some((v) => v.includes('half1n')) ? 'kept' : 'over');
        }
        return out.join();
      } finally { [_kasperReadOne, _kasperPersistPost, _calPostLinearComment] = was; }
    });
    ok(again === '0,moved,over,1,saved,over', `Try again on a half saved change leaves a teammate's newer answer alone and says so (${again})`);
    // Undo of Approve all, and the client was faster with the video: his answer stays, the rest goes back, and Kasper is told.
    const undo = await p.evaluate(async () => {
      const was = [_kasperReadOne, _kasperPersistPost], K = 'Kasper Approval', C = 'Client Approval', out = [];
      try {
        for (const theirs of [C, 'Tweaks Needed']) {
          const made = { video_status: C, graphic_status: C, caption_status: C }, prev = { video_status: K, graphic_status: K, caption_status: K }, sent = [];
          const it = { slug: 'x', client: 'x', post: { ...calState.posts[0], id: 'undo1', ...made }, _saving: {}, _errors: {} };
          it.post._patchBase = _kasperPatchSnapshot(it.post); _kasperState.items.push(it); _kasperReadOne = async () => ({ slug: 'x', client: 'x', post: { ...it.post, ...made, video_status: theirs }, _saving: {}, _errors: {} });
          _kasperPersistPost = async (x, how) => { sent.push(how.comps.map((c) => c + '<' + how.expected(c) + '>' + x.post[c + '_status']).join('+')); };
          document.querySelectorAll('.sv-toast').forEach((x) => x.remove());
          await _kasperUndoApprove('undo1', { item: it, comps: ['video', 'graphic', 'caption'], prev, made, idx: 0, entry: { id: 'undo1' }, at: 0 });
          out.push(sent.join('/'), it.post.video_status, /just changed\. The rest is undone/.test(document.querySelector('.sv-toast')?.textContent) ? 'told' : /Approval undone/.test(document.querySelector('.sv-toast')?.textContent) ? 'undone' : 'nothing');
          _kasperState.items = _kasperState.items.filter((x) => x.post.id !== 'undo1');
        }
        return out.join();
      } finally { [_kasperReadOne, _kasperPersistPost] = was; _kasperState.items = _kasperState.items.filter((x) => x.post.id !== 'undo1'); }
    });
    const [g, c] = ['graphic', 'caption'].map((x) => x + '<Client Approval>Kasper Approval');
    ok(undo === `video<Client Approval>Kasper Approval+${g}+${c},Kasper Approval,undone,${g}+${c},Tweaks Needed,told`, `Undo of an approval leaves the client's newer answer alone, takes back the rest and says so (${undo})`);
    // Undo on a sample. Its two saves go one after the other: an answer that lands in between, or just as the second one goes, stays (the server refuses
    // a save made on an older time with an answer 200, as sample-review-upsert does), and "undone" is said only when the server has it.
    const undoS = await p.evaluate(async () => {
      const was = [_sxrKasperReadFresh, _sxrPressReadSample, _sxrUpsertFetch, _sxrPushStatusToLinear, _writeUiResumeSourceRepairs], K = 'Kasper Approval', C = 'Client Approval', out = [];
      try {
        for (const how of ['plain', 'between', 'late', 'refused']) {
          const row = { id: 'undo2', client: 'x', name: 'x', status: C, video_status: C, graphic_status: C, updated_at: '2027-03-01T10:00:00.000Z' }, work = []; let n = 0;
          const put = (o) => Object.assign(row, o, { updated_at: '2027-03-01T10:00:0' + ++n + '.000Z' }), client = () => put({ video_status: 'Approved', client_video_approved_at: 'x' });
          _sxrKasperReadFresh = _sxrPressReadSample = async () => ({ ...row });
          _sxrPushStatusToLinear = async (url, status, o) => { work.push(status + '<' + o.expectedStatus); if (how === 'between' && work.length === 1) client(); return { native_committed: true }; };
          _sxrUpsertFetch = async (c, { sample, comments_base_at: base }) => {
            if (how === 'refused') return new Response('{}', { status: 403 });
            if (how === 'late' && row.video_status === C) client();
            if (base && row.updated_at > base && sample.video_status !== row.video_status) return Response.json({ ok: false, conflict: true });
            put(sample); return Response.json({ ok: true, sample: row });
          };
          _writeUiResumeSourceRepairs = async () => {};
          document.querySelectorAll('.sv-toast').forEach((x) => x.remove());
          const it = { slug: 'x', client: 'x', post: { ...row } };
          await _sxrKasperUndoApprove(it, 'video', K);
          const said = [...document.querySelectorAll('.sv-toast')].pop()?.textContent || '';
          out.push(how, row.video_status, work.join('+'), /^Not undone\. The client/.test(said) ? 'told' : /^Not undone/.test(said) ? 'not undone' : /^Approval undone/.test(said) ? 'undone' : said, _kasperState.saveAlerts?.undo2 ? 'red' : 'calm');
          delete it.post._writeUiKasperRepair; _kasperAckAlert('undo2');
          _sxrKasperState.items = _sxrKasperState.items.filter((x) => x.post.id !== 'undo2'); _kasperState.sxrRepairs = (_kasperState.sxrRepairs || []).filter((x) => x.id !== 'undo2');
        }
        return out.join();
      } finally { [_sxrKasperReadFresh, _sxrPressReadSample, _sxrUpsertFetch, _sxrPushStatusToLinear, _writeUiResumeSourceRepairs] = was; }
    });
    ok(undoS === ['plain,Kasper Approval,U,undone,calm', 'between,Approved,U+T,told,calm', 'late,Approved,U+T,told,calm', 'refused,Client Approval,U,not undone,red'].join().replaceAll('U', 'Kasper Approval<Client Approval').replaceAll('T', 'Approved<Kasper Approval'), `Undo on a sample: the client's answer between its two saves stays, and it is undone only when the server says so (${undoS})`);
    // What the server has, what he did, what somebody else did.
    const whose = await p.evaluate(async () => {
      const was = [_kasperReadOne, _kasperPersistPost, _calPostLinearComment, _calCompLinked], out = [], K = 'Kasper Approval', C = 'Client Approval';
      const make = (id) => { const post = { ...calState.posts[0], id, asset_url: 'https://x.test/a', thumbnail_url: 'https://x.test/b', caption: 'Words', video_status: K, graphic_status: K, caption_status: K }; post._patchBase = _kasperPatchSnapshot(post); return { slug: 'x', client: 'x', post, _saving: {}, _errors: {} }; };
      const scrapAs = async (it, server) => {          // which of these statuses of the video the scrap takes for nobody else's, in its look and in its save
        let sent = null; _kasperReadOne = async () => ({ post: { ...it.post, ...server } }); _kasperPersistPost = async (x, how) => { sent = how.answered; };
        const press = window._kasperScrapKeep(it.post.id, it), done = await _kasperScrapClip(it.post.id, press);
        return done + ':' + (sent ? sent.video.includes(server.video_status) : 'none');
      };
      try {
        _calCompLinked = () => true; _calPostLinearComment = async () => ({ native_committed: true });
        // All approved, stopped by the scrap when only the video was in.
        const all = make('whose1'); _kasperState.items.push(all);
        _kasperPersistPost = async () => { throw Object.assign(new Error('scrapped'), { _kasperScrapped: true, _kasperPushed: { video_status: C } }); };
        await _kasperApproveComp('whose1', ['video', 'graphic'], 'client');
        out.push([all.post.video_status, all.post._patchBase.video_status, all.post.graphic_status].join('/') === [C, C, K].join('/'), await scrapAs(all, { video_status: C }));
        // The approval took the post off his list while he read the question.
        const gone = make('whose2'); gone.post.video_status = gone.post._patchBase.video_status = C;
        out.push(await scrapAs(gone, { video_status: C }), await scrapAs(Object.assign(make('whose3')), { video_status: 'Approved' }));
        // His words arrived, the status was refused: the part is where the server has it, the change is kept for the next opening, and he can scrap.
        const half = make('whose4'); _kasperState.items.push(half);
        _kasperPersistPost = async () => { throw Object.assign(new Error('no'), { status: 409, _kasperStatusUncommitted: true }); };
        const change = window._kasperKeepNote(half, 'video', 'Bigger', { change: true });
        await _kasperRequestTweakComp('whose4', 'video', false, { kept: change });
        const key = Object.keys(localStorage).find((k) => k.endsWith(change.id)), left = async (page) => { if (!key) return 'not kept'; localStorage[key] = JSON.stringify({ ...JSON.parse(localStorage[key]), page }); return (await _kasperPressesLeft()).some((x) => x.id === change.id); }, mine = change.page;
        out.push(half.post.video_status === K, !!half._errors.video, await left('gone'), await left(mine), await scrapAs(half, { video_status: K }), key in localStorage);
        return out.join();
      } finally { [_kasperReadOne, _kasperPersistPost, _calPostLinearComment, _calCompLinked] = was; _kasperState.items = _kasperState.items.filter((x) => !/^whose/.test(x.post.id)); _kasperState.saveAlerts = {}; }
    });
    ok(whose === 'true,true:true,true:true,false:none,true,true,true,false,true:true,false', `Scrap wins over his own answers, half saved or just landed, and never over somebody else's; a refused status is not shown as done and is sent at the next opening (${whose})`);
    await p.close();
  }
  // Submit work sent by itself after a lost line is never made a second time by pressing again, and the form it came from has ended.
  if (here(3)) {
    const p = await at(390, 844, 'new'), before = S.intakeCount || 0, made = () => (S.intakeCount || 0) - before;
    const gate = '**/functions/v1/production-write**'; let cut = false; const line = async (up) => { cut = !up; await S.ctx.setOffline(!up); };      // chromium still answers a mocked request offline
    await S.ctx.route(gate, (route) => cut ? route.abort() : route.fallback());
    await p.evaluate(() => svpGo('linear')); await p.waitForSelector('#linearClientSearch');
    const fill = async (link) => {
      if (!await p.locator('#linearClientSearch').inputValue()) { const name = await p.evaluate(() => calState.client); await p.locator('#linearClientSearch').click(); await p.keyboard.type(name.slice(0, 5), { delay: 20 }); await sleep(500); await p.locator('#linearSearchResults').getByText(/^fixture ?client$/i).first().click(); await sleep(400); }
      await p.locator('#linearGeneralDrive').fill('https://drive.google.com/made-up-folder'); await p.locator('#vid_main_1').fill(link); await sleep(500);
    };
    const waits = async (n) => { for (let i = 0; i < 40 && made() < n; i++) await sleep(250); await sleep(900); };
    await fill('https://drive.google.com/made-up-1');
    await line(false); await p.locator('#linearSubmitBtn').click(); await sleep(1500);
    const off = made(); await line(true); await waits(1);
    const left = await p.evaluate(() => document.getElementById('vid_main_1')?.value || ''), own = made();
    if (await p.locator('#linearSubmitBtn').isVisible()) { await p.locator('#linearSubmitBtn').click(); await sleep(1500); }
    ok(off === 0 && own === 1 && !left && made() === 1, `work that went out by itself ends its form, and pressing again makes nothing twice (${[off, own, left, made()]})`);
    // Changed since: the line says the first went out, and nothing is made until it is pressed again.
    await fill('https://drive.google.com/made-up-2'); await line(false); await p.locator('#linearSubmitBtn').click(); await sleep(1500);
    await p.locator('#vid_main_1').fill('https://drive.google.com/made-up-3'); await line(true); await waits(2); await sleep(600);
    const two = made(), kept = await p.evaluate(() => [document.getElementById('vid_main_1')?.value, document.getElementById('linearStatus')?.innerText]);
    ok(two === 2 && /made-up-3$/.test(kept[0]) && /sent|made/i.test(kept[1]), `changed meanwhile, the first is made once and the line over the changed form says so (${[two, ...kept]})`);
    // Changed while it is on its way: what was sent ends, the change stays and the line says it is not part of it.
    const slow = async (route) => { await sleep(2500); return route.fallback(); }; await S.ctx.route(gate, slow);
    await fill('https://drive.google.com/made-up-4'); await p.locator('#linearSubmitBtn').click(); await sleep(700);
    await p.locator('#vid_main_1').fill('https://drive.google.com/made-up-5'); await waits(3); await sleep(1500);
    const three = made(), stays = await p.evaluate(() => [document.getElementById('vid_main_1')?.value, document.getElementById('linearStatus')?.innerText]);
    ok(three === 3 && /made-up-5$/.test(stays[0]) && /not part of it/.test(stays[1]), `a change typed while the work is being sent stays, with words (${[three, ...stays]})`);
    await S.ctx.unroute(gate);
    // The number of videos somebody chose stays, also when the added ones are still empty and another place was opened.
    await p.locator('#linearCountPlus').click(); await p.locator('#linearCountPlus').click(); await p.evaluate(() => svpGo('today')); await sleep(700); await p.evaluate(() => svpGo('linear')); await sleep(900);
    const videos = await p.evaluate(() => document.querySelectorAll('[id^="videoCard_"]').length);
    ok(videos === 3, `Submit work: the chosen number of videos stays after Today and back (${videos})`);
    // Signed out, signed in on this same page, something filled in, signed out: nothing of it stands there for the next person.
    const next = await p.evaluate(async () => {
      const key = 'syncview_staff_identity_v1', me = localStorage.getItem(key), pause = (ms) => new Promise((r) => setTimeout(r, ms));
      const now = async (value) => { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); dispatchEvent(new StorageEvent('storage', { key, newValue: value, storageArea: localStorage })); await pause(700); };
      const main = () => document.getElementById('vid_main_1'), first = [];
      await now(null); first.push(main().value); await now(me); main().value = 'https://drive.google.com/made-up-6'; main().dispatchEvent(new Event('input', { bubbles: true })); await now(null);
      return [...first, main().value, /made-up-6/.test(Object.values(localStorage).join())].join();
    });
    ok(next === ',,false', `Submit work: a form that was not sent is not there for the next person (${next})`);
    await p.close();
  }
  // What main brought on 25 and 26 December: a box with typed words asks once, midnight passes over an open app and moves nobody,
  // Today shows what missed its day, and what is opened over the lead paths goes with Back.
  if (here(3)) {
    const p = await S.newPage(); p.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    await p.addInitScript(() => { localStorage.setItem('sv-phone-ui', 'new'); const R = Date; let off = 0; window.Date = class extends R { constructor(...a) { if (a.length) super(...a); else super(R.now() + off); } static now() { return R.now() + off; } }; window.__shift = (ms) => { off += ms; }; });
    await p.setViewportSize({ width: 390, height: 844 }); await S.openCalendar(p); await sleep(1200);
    const box = () => p.evaluate(() => [!!document.getElementById('ccEditHandle'), !!document.querySelector('.confirm-overlay.active')].join());
    await p.evaluate(async () => { await svArea('kasper').catch(() => {}); _ccOpenEdit('', 'kasper', 'made-up'); }); await sleep(500); await p.locator('#ccEditHandle').fill('@typed'); await p.goBack().catch(() => {}); await sleep(700);
    const asked = await box(); await p.locator('.confirm-overlay.active button', { hasText: 'Close it' }).click(); await sleep(700); const end = await box();
    ok(asked === 'true,true' && end === 'false,false', `a login with typed words asks once when Back is pressed, and then it is closed (${asked} / ${end})`);
    const days = () => p.evaluate(() => [...document.querySelectorAll('.svp-calmonth h2')].map((x) => x.innerText).join());
    await p.locator('#svp').getByText('Month', { exact: true }).filter({ visible: true }).first().click(); await sleep(900); const now = await days(); await p.locator('.svp-calmonth [data-m="1"]').click(); await sleep(900);
    const was = await days(), heard = await p.evaluate(() => { window.__days = 0; svpHear.push((k) => { if (k === 'day') window.__days++; return false; }); __shift(864e5); document.dispatchEvent(new Event('visibilitychange')); return window.__days; }); await sleep(500);
    // A month is named with its year only when that is not this year: on 31 December "January 2027" is rightly "January" a day later.
    const stays = was.replace(' ' + await p.evaluate(() => new Date().getFullYear()), ''), stood = await days();
    ok(heard === 1 && was && was !== now && stood === stays, `a new day is told once to an open app, and the month somebody went to stays (${heard}, ${was}, then ${stood})`);
    const past = await p.evaluate(() => { const v = document.createElement('div'), names = {}; return typeof _svpTdyTop === 'function' ? _svpTdyTop({ first: 'Made' }, { loaded: true }, [], 'post', 2) + '' : 'none'; });
    ok(/missed their day/.test(past) && !/All clear/.test(past), `Today does not say All clear over posts that missed their day (${past.slice(0, 80)})`);
    await p.evaluate(() => svpGo('templates')); await sleep(1200);
    const side = () => p.evaluate(() => (document.querySelector('.crm-hub-side:not([hidden])')?.innerText || '').replace(/\s+/g, ' '));
    const at2 = await p.evaluate(async () => {
      await svArea('leads').catch(() => {}); const el = document.createElement('div'); el.id = 'crmHub'; document.getElementById('content').prepend(el); const look = document.createElement('style'); look.textContent = CRM_HUB_CSS; document.head.append(look); const day = '2026-10-10', lead = (n) => ({ id: 'l' + n, name: 'Made-up Lead ' + n, group: 'Ads', step: 0, came: day, value: null, client: null, story: [[day, 'Filled in the form', '', '']] });
      crmHubMount(el, { view: 'paths', key: '', go() {}, raw: { today: '2026-12-26', clients: [], leads: [lead(1), lead(2)], paid_by_month: {}, managers: [], groups: ['Ads'], first_day: day, payments_from: day, payments_to: day, videos_from: day } });
      await new Promise((r) => setTimeout(r, 1200)); const r = document.getElementById('crmHubCanvas').getBoundingClientRect(); return [r.left + 20, r.top + r.height / 2];
    });
    await p.mouse.click(...at2); await sleep(700); const list = await side(); await p.evaluate(() => document.querySelector('[data-hub-lead]')?.click()); await sleep(500); const lead = await side(); await p.goBack().catch(() => {}); await sleep(700); const back = await side(); await p.goBack().catch(() => {}); await sleep(700);
    const none = await side(), here = await p.evaluate(() => document.documentElement.getAttribute('data-sv-page'));
    ok(/Ads.*Lead 1/.test(list) && /Filled in/.test(lead) && back === list && !none && here === 'templates', `over the lead paths Back closes the lead, then the list, and stays on the page (${[list, lead, back, none, here].join(' | ')})`);
    await p.mouse.click(...at2); await p.waitForFunction(() => document.querySelector('.crm-hub-side:not([hidden]) [data-hub-lead]')); await p.goBack().catch(() => {}); await sleep(700);
    ok(!await side() && await p.evaluate(() => document.documentElement.getAttribute('data-sv-page')) === 'templates', 'over the lead paths Back right after the tap closes the list, and stays on the page');
    await p.close();
  }
  // A calendar card that is a sample: it says so where the day stands, has no caption and is never offered Scheduled or Posted.
  // A day that still waited here when a teammate made it a sample can never be saved: it is given up, and that is said.
  if (here(3)) {
    const p = await at(390, 844, 'new'), id = await p.evaluate(() => String(calState.posts.find((x) => !svTrialVersionsCarryStatus(x)).id));
    await S.ctx.setOffline(true); await p.evaluate((id) => svpKeepEdit(id, { scheduled_date: '2027-05-05' }, { scheduled_date: svpPost(id).scheduled_date || '' }), id); await sleep(300);
    const waits = await p.evaluate((id) => svpUnsaved(id)?.edits.scheduled_date, id);
    S.setCardField(id, { sample: '1', scheduled_date: '', caption_status: 'N/A' }, 'teammate'); await S.ctx.setOffline(false);
    await p.evaluate((id) => svpRetry(id), id); await sleep(900);
    const after = await p.evaluate((id) => [svpTrouble(id), svpPost(id).scheduled_date, document.querySelector('.sv-toast')?.innerText].join(), id);
    ok(waits === '2027-05-05' && after === ',,Someone made this a sample, so it has no day' && !S.card(id).scheduled_date, `a day that waited goes when a teammate made the post a sample, and that is said (${waits} / ${after})`);
    const card = await p.evaluate((id) => { const c = document.querySelector(`.svp-strip .svp-card[data-id="${id}"]`); return [c.querySelector('.svp-day').innerText, /caption/i.test(c.querySelector('.svp-bars').textContent)].join(); }, id);
    await p.evaluate((id) => svpStatusSheet(id, 'video'), id); await sleep(500);
    const list = await p.locator('#svp .svp-sheet').last().innerText();
    ok(card === 'Sample,false' && /Approved/i.test(list) && !/Scheduled|Posted/i.test(list), `a sample says so in place of the day, without a caption, and is not offered Scheduled or Posted (${card} / ${list.replace(/\s+/g, ' ')})`);
    // Made a sample while the bookings take long to come: on the card and written down at the press. Booked after all, it stays a post, and nothing of the mark is sent.
    const held = [], marks = [], booked = (route) => { if (!/card_posts/.test(route.request().postData() || '')) return route.fallback(); held.push(route); }, seen = (r) => { if (r.method() === 'POST' && /"sample":"1"/.test(r.postData() || '')) marks.push(1); };
    S.setCardField(id, { sample: '', scheduled_date: '2027-05-05', video_status: 'In Progress', graphic_status: 'N/A', caption_status: 'In Progress', status: 'In Progress' }, 'teammate');
    await p.evaluate(() => { svpBack(); return loadCalendarPosts({ background: true, skipCache: true }); }); await sleep(900);
    await S.ctx.route('**/functions/v1/instagram-upload', booked); p.on('request', seen);
    await p.evaluate((id) => _calSampleAsk(id, true), id); await sleep(500); await p.locator('#confirmYes').click(); await sleep(300);
    const press = await p.evaluate((id) => [svpWish(svpPost(id), 'sample'), JSON.parse(localStorage.getItem('svp_unsaved_v1') || '{}')[Object.keys(JSON.parse(localStorage.getItem('svp_unsaved_v1') || '{}')).find((k) => k.endsWith('|' + id))]?.edits.sample, document.querySelector(`.svp-strip .svp-card[data-id="${id}"] .svp-day`)?.textContent].join(), id);
    for (let i = 0; i < 40 && !held.length; i++) await sleep(100);
    for (const r of held.splice(0)) await r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: true, cards: { [id]: [{ id: 'q1', side: 'client', name: 'instagram', status: 'scheduled', due: new Date(Date.now() + 864e5).toISOString() }] } }) });
    await sleep(1200);
    const stays = await p.evaluate((id) => [svpPost(id).sample || '', !!svpUnsaved(id), document.querySelector('.sv-toast')?.innerText.trim()].join(), id);
    ok(/^1,1,(Sample)?$/.test(press) && !marks.length && stays === ',false,This stays a post. It is already scheduled or posted', `a sample is shown and kept at the press, and a booked post stays a post (${press} / ${stays} / ${marks.length} sent)`);
    await S.ctx.unroute('**/functions/v1/instagram-upload', booked); p.off('request', seen);
    await p.close();
  }
  // After a fast push of ours to the side the very next tap counts (Android let its own unseen fling eat it), on Month, in
  // the menu pulled out from the middle, on an old page that scrolls and from the header.
  if (here(4) && (!process.env.PHONE_NEW_ENGINE || process.env.PHONE_NEW_ENGINE === 'chromium')) {
    const p = await at(390, 844, 'new'), cdp = await S.ctx.newCDPSession(p), touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y, id: 1 }] });
    const flick = async (x, y, dx, dy = 0) => { await touch('touchStart', x, y); for (let i = 1; i <= 5; i++) { await sleep(16); await touch('touchMove', x + dx * i / 5, y + dy * i / 5); } await touch('touchEnd'); };
    const taps = async (s) => { await sleep(350); const r = await p.evaluate((s) => { window.__hit = false; addEventListener('click', (e) => { if (e.target.closest(s)) window.__hit = true; }, { capture: true, once: true }); const e = [...document.querySelectorAll(s)].find((e) => e.getClientRects().length), b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }, s); await touch('touchStart', ...r); await sleep(40); await touch('touchEnd'); await sleep(250); return p.evaluate(() => window.__hit); };
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await p.locator('#svp [data-tab=month]').click(); await sleep(900); const name = () => p.locator('#svp .svp-mw-head h2').first().innerText(), was = await name();
    await flick(300, 420, -170); const month = await taps('#svp [data-tab=week]'); await sleep(700);
    await p.locator('#svp [data-tab=month]').click(); await sleep(900); const now = await name();
    await p.evaluate(() => svpGo('today')); await sleep(1200); await flick(80, 420, 240); const menu = await taps('#svp .svp-menu [data-m=settings]'); await p.goBack(); await sleep(700);
    await p.evaluate(() => svpGo('linear')); await sleep(1500); await flick(300, 420, -220); const old = await taps('#svp .svp-bar [data-svp-go=today]'); await sleep(1000);
    await flick(300, 30, -200, 160); const head = await taps('#svp .svp-bar [data-svp-go=messages]');
    ok(month && menu && old && head && now !== was, `after a fast push to the side the next tap counts, on Month, in the menu, on an old page and slanted from the header (${[month, menu, old, head, was, now]})`);
    await p.close();
  }
  // No rule may ask for a [style] inside :has(): then each letter and each step of a finger costs the style of the whole page.
  if (here(4)) {
    const p = await at(390, 844, 'new'), slow = await p.evaluate(() => { const out = [], walk = (o) => { for (const r of o.cssRules) { if (/:has\([^{]*\[style/.test(r.selectorText || '')) out.push(r.selectorText.slice(0, 80)); else if (r.cssRules) walk(r); } }; for (const x of document.styleSheets) try { walk(x); } catch (e) {} return out; });
    ok(!slow.length, `no rule asks for a style inside :has() (${slow[0] || 'none'})`); await p.close();
  }
  // A browser without Element.checkVisibility (Safari before 17.4): the phone runs without errors, and one press on a computer sends one intake and says so.
  if (here(4)) {
    const old = () => { delete Element.prototype.checkVisibility; }, was = errs.length, p = await S.newPage(); p.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    await p.addInitScript(old); await p.addInitScript(() => localStorage.setItem('sv-phone-ui', 'new')); await p.setViewportSize({ width: 390, height: 844 }); await S.openCalendar(p); await sleep(900);
    for (const to of ['today', 'linear', 'time-off', 'calendar']) { await p.evaluate((x) => svpGo(x), to); await sleep(700); }
    ok(errs.length === was, `without checkVisibility the new phone interface has no page errors (${errs.slice(was, was + 2).join(' | ')})`); await p.close();
    const d = await S.newPage(); let sent = 0; await d.addInitScript(old); await d.setViewportSize({ width: 1280, height: 800 });
    const intake = '**/webhook/sales-intake-submit**', cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    await S.ctx.route(intake, (route) => { if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors }); sent++; return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: '{"ok":true}' }); });
    await S.openCalendar(d);
    const end = await d.evaluate(async (typed) => { localStorage.setItem('syncview_sales_intake_draft_v1', JSON.stringify(typed)); navTo('kasper'); await new Promise((r) => setTimeout(r, 900)); _kasperGotoTab('sales-intake'); await new Promise((r) => setTimeout(r, 1200)); document.getElementById('siSubmit').click(); await new Promise((r) => setTimeout(r, 1800)); return [!document.getElementById('siSubmit'), document.getElementById('siCard')?.innerText.replace(/\s+/g, ' ').slice(0, 40)]; },
      { client_name: 'Made Up Client', closed_by: 'kasper', instagram: '@madeup', client_email: 'made.up@example.invalid', client_phone: '+1 555 010 0100 22', contract_start_date: '2026-12-28', deliverables: '8 reels a month', billing_type: 'one_time', invoice_amount: '1500', payment_processor: 'stripe', payment_link_choice: 'custom', payment_link_custom: 'https://buy.stripe.com/lab123', termination_clause_type: 'regular', referred_by: '' });
    ok(sent === 1 && end[0] && /Intake sent/.test(end[1]), `and a sent Sales intake says it is sent and leaves no button to send it again (${[sent, ...end]})`);
    await S.ctx.unroute(intake); await d.close();
  }

  // LEADS: a note whose answer never came is looked for before it is sent again, and typing goes on while the person is drawn again.
  if (here(4)) {
    const p = await S.newPage(), notes = [], runs = []; let lose = false, blind = false, slow = 0, n = 0; p.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    const url = /functions\/v1\/crm-leads/, cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    const person = { id: 'lead1', display_name: 'Made Up Lead', stage: 'new', state_version: 1, created_at: '2026-12-01T10:00:00Z', external_ids: {} };
    const leads = async (route) => {
      const r = route.request(); if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const b = r.postDataJSON() || {}; let out = { ok: true, people: [person], due_people: [], calls_passed: [], sends_today: [], sequences: [], n8n: [], sources: [], rows: [] };
      if (b.action === 'note') { notes.push({ id: 'n' + (++n), kind: 'note', actor: 'Browser Staff', detail: { text: b.note }, occurred_at: '2026-12-20T10:00:00Z' }); person.state_version++; out = { ok: true, person }; if (lose) { lose = false; return route.abort(); } }
      if (b.action === 'get') { if (slow) await sleep(slow); if (blind && notes.length) return route.abort(); out = { ok: true, person, events: [...notes].reverse(), enrolments: runs }; }
      if (b.action === 'enrolment' && b.op === 'pause') return undefined;   // no answer
      if (b.action === 'enrolment') { runs[0].status = 'stopped'; out = { ok: true, enrolment: runs[0] }; }
      return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(out) }).catch(() => {});
    };
    await S.ctx.route(url, leads);
    await p.addInitScript(() => localStorage.setItem('sv-phone-ui', 'new')); await p.setViewportSize({ width: 390, height: 844 });
    const open = async () => { await S.openCalendar(p); await sleep(700); await p.evaluate(() => navTo('leads')); await sleep(1300); await p.evaluate(() => { _crmOpenPerson('lead1'); }); await sleep(400); };
    const save = async () => { await p.getByText('Save note', { exact: true }).filter({ visible: true }).click(); await sleep(1300); };
    const box = () => p.evaluate(() => document.getElementById('crmPNote')?.value || ''), say = () => p.evaluate(() => [...document.querySelectorAll('.sv-toast, .svp-say')].map((e) => e.innerText).join(' '));
    slow = 1500; await open(); await p.getByText('Add a note', { exact: true }).filter({ visible: true }).click(); await p.keyboard.type('one two three four five', { delay: 100 }); slow = 0; await sleep(500);
    const typed = await box(); ok(typed === 'one two three four five', `a note typed while the person is still being read keeps its order (${typed})`);
    lose = blind = true; await save(); const first = await say(), kept = await box(); await save();
    ok(notes.length === 1 && kept === typed && !/not added|not saved|no internet/i.test(first.replace(/maybe not (added|saved)/ig, '')), `a note whose answer was lost keeps its words, says truly that it is not known, and a second press does not add it twice (${[notes.length, kept, first]})`);
    await open(); blind = false; await p.evaluate(() => { _crmOpenPerson('lead1'); }); await sleep(1200);
    ok(notes.length === 1 && !await box() && /added/.test(await say()), `after the app was closed the note is found, and its words are let go of (${[notes.length, await box(), await say()]})`);
    runs.push({ id: 'e1', person_id: 'lead1', sequence_id: 'q1', status: 'active', paused: false, sent_step_keys: [], skipped_step_keys: [] }); await open(); await sleep(800);
    const press = (words) => p.locator('.crm-enrol button').filter({ hasText: words }).click(); await press('Pause'); await sleep(200);
    const off = await p.evaluate(() => [...document.querySelectorAll('.crm-enrol button')].map((b) => b.innerText + (b.disabled ? ' off' : '')).join()); await press('Stop'); await p.locator('#confirmOverlay.active #confirmYes').click(); await sleep(900);   // Stop asks first
    ok(off === 'Pause off,Stop' && runs[0].status === 'stopped' && /Stopped/.test(await say()), `Stop on a lead's automation goes out while Pause still waits for its answer (${[off, runs[0].status, await say()]})`);
    await S.ctx.unroute(url, leads); await p.close();
  }

  // HIRING: a button whose press got lost while somebody else changed the application is not "Saved"; one that did arrive is.
  if (here(4)) {
    const p = await S.newPage(); let drop = true, tries = 0; p.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    const url = /functions\/v1\/hiring-applications/, cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    const a = { id: '11111111-1111-4111-8111-111111111111', name: 'Made Up Applicant', email: 'made.up@example.invalid', status: 'new', role_slug: 'client-success-content-manager', state_version: 1, submitted_at: '2026-12-01T10:00:00Z', answers: [], invites_enabled: true, invite_state: null, invite_preview: { recipient: 'made.up@example.invalid', subject: 'Interview', body: 'Hello' } };
    const hiring = async (route) => {
      const r = route.request(); if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const b = r.postDataJSON() || {}; let out = { ok: true, applications: [a], application: a };
      if (b.action === 'queue_invite') { tries++; a.state_version++; if (!drop) { a.invite_state = 'queued'; a.status = 'reviewing'; } return route.abort(); }   // drop: only a colleague's change is in
      return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(out) }).catch(() => {});
    };
    await S.ctx.route(url, hiring);
    await p.addInitScript(() => localStorage.setItem('sv-phone-ui', 'new')); await p.setViewportSize({ width: 390, height: 844 }); await S.openCalendar(p); await sleep(700);
    await p.evaluate(async () => { navTo('kasper'); await new Promise((r) => setTimeout(r, 900)); _kasperGotoTab('hiring-process'); }); await sleep(1300);
    await p.getByText('Made Up Applicant').filter({ visible: true }).first().click(); await sleep(900);
    p.on('dialog', (d) => d.accept());   // the invitation asks before an email goes
    const press = async () => { await p.getByText('Send interview invite', { exact: true }).filter({ visible: true }).click(); await sleep(1300); return p.evaluate(() => [...document.querySelectorAll('#hpDetailBody .hp-action-status, #hpDetailBody .hp-error')].map((e) => e.innerText).join(' ')); };
    const lost = await press(); drop = false; const kept = await press();
    ok(tries === 2 && /Not saved\. This application changed meanwhile/.test(lost) && /queued/.test(kept) && !/ot saved/.test(kept), `an invitation that got lost while the application changed is not called saved, one that arrived is (${[tries, lost, kept]})`);
    await S.ctx.unroute(url, hiring); await p.close();
  }

  // THE NEXT STEP IS THE BIG ONE. While Alfred looks first, Kasper picked by an account manager offers Alfred; what waits to be scheduled is not green; words have a Done; Month marks the days that wait for an answer.
  if (here(4)) {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, json = (body) => ({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(body) }), who = { id: 'm1', name: 'Browser Staff', role: 'smm', team: null };
    const flags = (u) => /syncview_runtime_flags\?.*alfred_review_staff/.test(decodeURIComponent(u.href)), key = '**/functions/v1/key-verify', on = async (route) => { const r = await S.flags(route.request().url()); return route.fulfill(json([...r, { key: 'alfred_review_staff', value: { all: true } }])); };
    S.flags = (u) => decodeURIComponent(u).match(/key=in\.\(([^)]*)/)?.[1].split(',').filter((k) => k !== 'alfred_review_staff' && !/_clients$/.test(k)).map((k) => ({ key: k, value: { enabled: false } })) || [];
    const verify = (route) => route.fulfill(json({ ok: true, role: 'smm', member: who }));
    await S.ctx.route(flags, on); await S.ctx.route(key, verify);
    S.setCardField('p_t1', { video_status: 'For SMM Approval', graphic_status: 'Approved', caption_status: 'Approved', title_status: 'Approved', status: 'For SMM Approval' }, 'teammate');
    const p = await S.newPage(); p.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    await p.addInitScript(() => { localStorage.setItem('sv-phone-ui', 'new'); for (const s of [localStorage, sessionStorage]) for (const k of Object.keys(s)) { const v = s.getItem(k); if (/Browser Staff/.test(v)) s.setItem(k, v.replace(/"role":"admin"/g, '"role":"smm"')); } });
    await p.setViewportSize({ width: 390, height: 844 }); await S.openCalendar(p); await sleep(1500);
    const press = async (words) => { await p.locator('#svp .svp-sheet').getByText(words, { exact: true }).last().click(); await sleep(700); };
    await p.evaluate(() => svpStatusSheet('p_t1', 'video')); await sleep(600); await press('Kasper Approval');
    const asks = await p.evaluate(() => ['.svp-main1', '.svp-main2'].map((q) => document.querySelector('#svp .svp-sheet ' + q)?.textContent).join());
    ok(asks === 'Send to Alfred,Send to Kasper anyway', `Alfred first: the usual step is the big button, the way past it the small one (${asks})`);
    await press('Send to Alfred'); await sleep(900);
    ok(S.card('p_t1').video_status === 'Alfred Review', `and it is with Alfred (${S.card('p_t1').video_status})`);
    await p.evaluate(() => svpStatusSheet('p_t1', 'video')); await sleep(600); await press('Kasper Approval'); if (await p.locator('#svp .svp-sheet').count()) await press('Send to Kasper anyway'); else await p.getByText('Send to Kasper anyway', { exact: true }).filter({ visible: true }).click(); await sleep(1500);
    ok(S.card('p_t1').video_status === 'Kasper Approval', `the way past it works too (${S.card('p_t1').video_status})`);
    // Month: the day of that post has its mark, in the colour of the status, and says it.
    await p.evaluate(() => document.querySelector('#svp [data-tab=month]').click()); await sleep(500); await p.evaluate((d) => svpMonthDay(d), S.card('p_t1').scheduled_date); await sleep(800);
    const mark = () => p.evaluate((d) => { const b = document.querySelector(`#svp .svp-mw-day[data-d="${d}"]`); return [!!b.querySelector('s'), /waits for /.test(b.getAttribute('aria-label'))].join(); }, String(S.card('p_t1').scheduled_date).slice(0, 10));
    const waits = await mark(); await p.evaluate(() => svpSetStatus('p_t1', 'video', 'Approved')); await sleep(1500);
    ok(waits === 'true,true' && await mark() === 'false,false', `Month marks a day that waits for an answer, and no longer when it is given (${[waits, await mark()]})`);
    // The caption: Done closes the page and the words are saved, as with Back.
    await p.evaluate(() => svpText('p_t1')); await sleep(600); await p.keyboard.type(' By Done.'); await p.locator('#svp .svp-write').getByText('Done', { exact: true }).click(); await sleep(1600);
    ok(/By Done\.$/.test(String(S.card('p_t1').caption)) && !await p.locator('#svp .svp-write').count() && /Caption saved/.test(await p.evaluate(() => document.body.innerText)), 'the caption has a Done, which saves, closes and says so');
    // Today: a finished post without a time, days from now, is work to do and can be scheduled from its row.
    const soon = await p.evaluate(() => _calAddDaysISO(svpIso(new Date()), 5)); S.setCardField('p_t1', { video_status: 'Approved', status: 'Approved', scheduled_date: soon }, 'teammate');
    await p.close(); await S.ctx.unroute(flags, on); await S.ctx.unroute(key, verify);
    const people = /rest\/v1\/clients/, real = (route) => route.fulfill(json([{ slug: S.card('p_t1').client, display_name: 'Fixture Client', active: true, kind: 'client' }]));      // Today leaves a test client out
    await S.ctx.route(people, real); const t = await at(390, 844, 'new'); await t.evaluate(() => svpGo('today')); await sleep(3500);
    const row = await t.evaluate(() => { const r = [...document.querySelectorAll('#svp .svp-tr')].find((n) => /Not scheduled/.test(n.innerText)); return r ? [!/approved/.test(r.querySelector('.svp-tag').getAttribute('style')), r.querySelector('[data-act]')?.dataset.act].join() : 'no row'; });
    ok(row === 'true,schedule', `Today: not scheduled is not in the green of Approved, and Schedule is offered days before too (${row})`);
    await t.close(); await S.ctx.unroute(people, real);
  }

  // An upright phone with its keyboard open is low but not wide: the statuses of an opened post stay whole, one under the other. And a change of a thumbnail goes to the designer, not the editor.
  if (here(4)) {
    const p = await at(390, 380, 'new');
    await p.evaluate(() => svpOpen('p_t1')); await sleep(900);
    const rows = await p.evaluate(() => { const b = [...document.querySelectorAll('#svp .svp-open .svp-bars > *')].filter((n) => n.getClientRects().length); return [b.length, new Set(b.map((n) => Math.round(n.getBoundingClientRect().left))).size].join(); });
    ok(/^[3-9],1$/.test(rows), `with the keyboard open each status has the whole width (${rows})`);
    const said = {}; for (const c of ['video', 'graphic']) { await p.evaluate((c) => svpAskTweak('p_t1', c), c); await sleep(600); said[c] = await p.evaluate(() => (document.querySelector('#svp').innerText.match(/The (\w+) gets this in Slack/) || [])[1]); await p.goBack(); await sleep(700); }
    ok(said.video === 'editor' && said.graphic === 'designer', `a change is said to go to who gets it (${JSON.stringify(said)})`);
    await p.close();
  }

  // A FINGER THAT HOLDS A POST CARRIES IT: to another day in Month and in Week, the month turned on the way, Undo, and let go beside the days it changes nothing.
  if (here(4)) {
    const p = await at(390, 844, 'new'), id = 'p_t1', on = () => String(S.card(id).scheduled_date || '').slice(0, 10), was = on(), of = (d) => `${was.slice(0, 8)}${d}`;
    const tab = async (t) => { await p.evaluate((t) => document.querySelector(`#svp [data-tab=${t}]`).click(), t); await sleep(700); };
    // hold what `from` names, go to each place in turn (a rest on each), let go on the last; answers what was on show just before
    const carry = (from, ...to) => p.evaluate(async ([from, to]) => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms)), at = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return [b.x + b.width / 2, b.y + Math.min(b.height / 2, 60)]; };
      const send = (n, [x, y]) => (document.elementFromPoint(x, y) || document.body).dispatchEvent(new PointerEvent(n, { bubbles: true, cancelable: true, isPrimary: true, pointerType: 'touch', pointerId: 9, clientX: x, clientY: y }));
      let here = at(from); send('pointerdown', here); await wait(600);
      for (const [where, rest] of to) { const go = Array.isArray(where) ? where : at(where); for (let i = 1; i <= 8; i++) { send('pointermove', [here[0] + (go[0] - here[0]) * i / 8, here[1] + (go[1] - here[1]) * i / 8]); await wait(16); } here = go; await wait(rest || 60); }
      const seen = [document.querySelectorAll('#svp .svp-drag').length, document.querySelector('#svp .svp-dragsay')?.textContent || '', document.querySelector('#svp .is-drop')?.dataset.d || ''].join();
      send('pointerup', here); await wait(60);
      return seen + ',' + document.querySelectorAll('#svp .svp-drag, #svp .svp-dragsay, #svp .is-drop').length;
    }, [from, to]);
    const day = (d) => `#svp .svp-calmonth .svp-mw-day[data-d="${d}"]`;
    await tab('month'); await p.evaluate((d) => svpMonthDay(d), was); await sleep(700);
    const seen = await carry(day(was), [day(of('21'))]); await sleep(1500);
    ok(/^1,Move to \w+ 21 \w+( \(passed\))?,/.test(seen) && seen.endsWith(`${of('21')},0`) && on() === of('21') && !await p.evaluate(() => svpSevOn()), `a post held in Month and carried to another day is on that day, which was named and marked on the way (${[seen, on()]})`);
    await p.locator('.sv-toast-action', { hasText: 'Undo' }).click(); await sleep(1500);
    ok(on() === was, `and Undo brings it back (${on()})`);
    await p.evaluate((d) => svpMonthDay(d), was); await sleep(700);
    const beside = await carry(day(was), [[195, 30]]); await sleep(900);
    ok(/^1,Move to a day,,0$/.test(beside) && on() === was && !await p.evaluate(() => svpSevOn()), `let go where no day is, it stays on its day and nothing is left picked (${[beside, on()]})`);
    const next = `${was.slice(0, 5)}${String(+was.slice(5, 7) + 1).padStart(2, '0')}-11`;
    // A day that has passed is said while it is carried and after: the day before today, in the month that has it.
    const passed = await p.evaluate(() => _calAddDaysISO(svpIso(new Date()), -1));
    await p.evaluate(([id, d]) => { svpSetDay(id, _calAddDaysISO(d, d.endsWith('-01') ? 1 : d.slice(8) > '15' ? -2 : 2)); }, [id, passed]); await sleep(1500);
    const from = on(); await p.evaluate((d) => svpMonthDay(d), from); await sleep(700);
    if (from.slice(0, 7) === passed.slice(0, 7)) {
      const old = await carry(day(from), [day(passed)]); await sleep(700);
      const told = await p.evaluate(() => [...document.querySelectorAll('.sv-toast')].map((n) => n.innerText).join());
      ok(/ \(passed\),/.test(old) && on() === passed && /which has passed/.test(told) && /Undo/.test(told), `a post let go on a day that has passed says so, with Undo (${[old, told]})`);
    }
    await p.evaluate(([id, d]) => svpSetDay(id, d), [id, was]); await sleep(1500); await p.evaluate((d) => svpMonthDay(d), was); await sleep(700);
    await carry(day(was), [[384, 330], 1300], [[195, 330]], [day(next)]); await sleep(1500);
    ok(on() === next, `held at the side the next month comes, and the post is let go there (${on()})`);
    // Two people at once, and what is booked already.
    const say = () => p.evaluate(() => [...document.querySelectorAll('.sv-toast')].map((n) => n.innerText.replace(/\s+/g, ' ')).join('|')), press = (t) => p.locator('.sv-toast-action', { hasText: t }).click();
    const hold = async (d) => { await p.evaluate((d) => svpMonthDay(d), d); await sleep(700); }, mate = (d) => { S.setCardField(id, { scheduled_date: d }, 'teammate'); const { scheduled_date, updated_at } = S.card(id); return p.evaluate(([id, row]) => { setTimeout(() => Object.assign(calState.posts.find((x) => x.id === id), row), 760); }, [id, { scheduled_date, updated_at }]); };
    const base = on(), to = (d) => `${base.slice(0, 8)}${d}`;
    await hold(base); await mate(to('17')); await carry(day(base), [day(to('24')), 600]); await sleep(1200); const held = await say();
    ok(/^Someone else just moved it to \w+ 17 \w+ ?Move anyway/.test(held) && on() === to('17'), `a post somebody else moved while it hung on the finger is not written over: it says where it is now (${[held, on()]})`);
    await press('Move anyway'); await sleep(1500);
    ok(on() === to('24'), `and Move anyway puts it where it was let go (${on()})`);
    const second = 'p_t2', stop = async () => { if (await p.evaluate(() => svpSevOn())) { await p.goBack(); await sleep(500); } }; S.cards.push({ ...S.card(id), id: second, name: 'Test card two', video_deliverable_id: '', graphic_deliverable_id: '' });
    await p.evaluate(() => loadCalendarPosts({ background: true, quiet: true, skipProductionReconcile: true })); await sleep(1200);
    const both = () => [id, second].map((x) => String(S.card(x).scheduled_date || '').slice(0, 10)).join();
    await hold(to('24')); await mate(to('17')); await carry(day(to('24')), [day(to('25')), 600]); await sleep(1200);
    ok(/^Someone else just moved one of these/.test(await say()) && both() === `${to('17')},${to('24')}`, `the same with several picked: none of them is moved (${[await say(), both()]})`);
    await stop(); await p.evaluate(([id, d]) => svpSetDay(id, d), [id, to('24')]); await sleep(1500);
    const writes = /\/functions\/v1\/calendar-(card-write|upsert)/, no = (route) => route.request().method() === 'POST' && route.request().postData().includes(second) ? route.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":false,"error":"refused"}' }) : route.fallback();
    await S.ctx.route(writes, no); await hold(to('24')); await carry(day(to('24')), [day(to('25'))]); await sleep(3500);
    ok(both() === `${to('25')},${to('24')}` && /not saved/i.test(await say()), `two carried and one refused: it goes on saying that one is not saved (${[await say(), both()]})`);
    await S.ctx.unroute(writes, no); await stop(); await p.evaluate(([a, b, d]) => { svpSetDay(a, d); svpSetDay(b, d); }, [id, second, to('24')]); await sleep(1800);
    await S.ctx.route('**/functions/v1/instagram-upload', (route) => /card_posts/.test(route.request().postData() || '') ? route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: true, cards: { [id]: [{ name: 'instagram', side: 'instagram', status: 'scheduled', due: new Date(Date.now() + 9 * 864e5).toISOString() }] } }) }) : route.fallback());
    await p.evaluate(() => svCardPostSent(calState.client, 'instagram', 'x')); await p.waitForFunction((id) => svCardPostState(calState.posts.find((x) => x.id === id)), id, { timeout: 15000 });
    await p.evaluate(([id, d]) => svpSetDay(id, d), [second, to('26')]); await sleep(1500);
    await hold(to('24')); await carry(day(to('24')), [day(to('25'))]); await sleep(1500);
    ok(/^Moved to \w+ 25 \w+(, which has passed)?\. It still goes out \w+ \d+ \w+/.test(await say()) && on() === to('25'), `a post that is planned on Instagram already says that it still goes out on that day (${await say()})`);
    // Changes asked after it was planned: it still goes out as it is, and a move says so too.
    const calm = S.card(id).video_status; await p.evaluate((id) => { svpPost(id).video_status = 'Tweaks Needed'; }, id);
    const still = await p.evaluate((id) => [svCardPostState(svpPost(id))?.text, svpStillOut(svpPost(id))].join('|'), id); await p.evaluate(([id, v]) => { svpPost(id).video_status = v; }, [id, calm]);
    ok(/^Still goes out (\w+ \d+ \w+.*)\|\1$/.test(still), `also when changes were asked after it was planned (${still})`);
    await S.ctx.unroute('**/functions/v1/instagram-upload'); S.cards.splice(S.cards.findIndex((c) => c.id === second), 1);
    const [mon, wed] = await p.evaluate((id) => { const d = _calAddDaysISO(_calIsoMondayOf(svpIso(new Date())), 7); svpSetDay(id, d); return [d, _calAddDaysISO(d, 2)]; }, id); await sleep(1500);
    await tab('week'); await p.evaluate(() => document.querySelector('#svp .svp-calweek [data-m="1"]').click()); await sleep(900);
    const sect = (d) => `#svp .svp-mw-week:not(.is-side) section[data-d="${d}"]`, week = await carry(`${sect(mon)} .svp-pic`, [sect(wed)]); await sleep(1500);
    ok(week.endsWith(`,${wed},0`) && on() === wed, `in Week the same (${[week, on()]})`);
    await p.close();
  }

  // Back from a job in SyncLinear, Today is asked again (what was finished there is no longer first), and what waits for the internet is said there in whole.
  if (here(4)) {
    const p = await at(390, 844, 'new'), read = []; p.on('request', (r) => { if (/production_deliverables/.test(r.url())) read.push(Date.now()); });
    await p.evaluate(() => svpGo('today')); await sleep(1800);
    await p.evaluate(() => svpWorkOpen('del_vid_1')); await p.waitForSelector('#prodRoot .prod-detail-top', { timeout: 9000 }); await sleep(1200);
    const line = await p.evaluate(() => {
      const top = document.querySelector('#prodRoot .prod-detail-top'), n = document.createElement('div'); n.className = 'prod-freshness'; n.dataset.prodFreshness = 'unsaved'; n.innerHTML = '<span class="prod-freshness-age">No connection. 12 changes will be saved when it is back</span>'; top.querySelector('.prod-freshness')?.remove(); top.append(n);
      const s = n.firstChild, r = [s.scrollWidth <= s.clientWidth + 1 || getComputedStyle(s).display === 'inline', s.getBoundingClientRect().right <= innerWidth, getComputedStyle(s).whiteSpace].join(); n.remove(); return r;
    });
    ok(line === 'true,true,normal', `what is not saved yet is said in whole over a job (${line})`);
    // As if what stands there was read a moment ago, which by itself is not asked again for 20 seconds.
    await p.evaluate(() => { Object.assign(tdyState, { data: tdyState.data || { posts: [], open: [], done: [], names: {}, capTweaks: [] }, who: _tdyWho(_tdyIdentity()), day: _tdyIso(_tdyDays(0)), error: '', freshAt: Date.now() }); });
    const known = await p.evaluate(() => _tdyRecent(tdyState.who)), n = await p.evaluate(() => tdyState.seq); await p.goBack(); await sleep(2000);
    const after = await p.evaluate(() => [svpHere(), tdyState.seq]);
    ok(known && after[0] === 'today' && after[1] > n, `Back from a job Today is read again at once (${[known, n, after]})`);
    await p.evaluate(() => svpWorkOpen('del_vid_1')); await p.waitForSelector('#prodRoot .prod-detail-top', { timeout: 9000 }); await sleep(900);
    await p.locator('#svp .svp-top [data-svp=oldback]').click(); await sleep(1500); const arrow = await p.evaluate(() => svpHere());
    ok(arrow === 'today', `and the arrow on top goes there too, not to the batch of the job (${arrow})`);
    await p.close();
  }

  // Words that were not saved, met again after a refresh: Done saves them like typed words, the arrow back leaves them.
  if (here(4)) {
    const p = await at(390, 844, 'new'), was = S.cards[0].caption, has = () => S.cards[0].caption === 'Words from before the refresh';
    const open = async () => { await p.evaluate((id) => svpText(id), pid); await sleep(700); return p.evaluate(() => !document.querySelector('.svp-write .svp-kept').hidden && document.querySelector('.svp-write textarea').value); };
    await p.evaluate((id) => svpKeepEdit(id, { caption: 'Words from before the refresh' }), pid);
    const first = await open(); await p.locator('.svp-write [data-svp=back]').first().click(); await sleep(1500); const after = has(), again = await open();
    await p.locator('.svp-write .svp-okay').click(); for (let i = 0; i < 40 && !has(); i++) await sleep(150);
    ok(first === 'Words from before the refresh' && !after && again === first && has() && !await p.evaluate((id) => svpTrouble(id), pid), `Done saves the words that were not saved yet (${[first, after, again, S.cards[0].caption]})`);
    await p.close(); Object.assign(S.cards[0], { caption: was, updated_at: new Date().toISOString() });
  }

  // The post of an editor (431): what to change over the statuses, the brief and its raw footage under them, one press to hand it in. Everybody else has the page as it was.
  if (here(4)) {
    const BRIEF = 'Cut the first second.\n' + 'One more line.\n'.repeat(12) + '\nRaw footage: https://drive.google.com/drive/folders/made-up-raw', cors = { 'access-control-allow-origin': '*' }; let bad = true, notHis = false, asked = 0;
    for (const q of S.ctx.pages()) await q.close();      // one browser is one person: a manager's tab further up writes its own sign-in over the editor's
    const p = await at(390, 844, 'new');
    await p.route(/rest\/v1\/(deliverables|production_deliverables_browser_v1)\?.*id=in/, (route) => { const q = decodeURIComponent(route.request().url()); return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(S.deliv.filter((d) => q.includes(d.id))) }); });      // the shared library answers with every row
    await p.route('**/functions/v1/production-write', (route) => { const sent = route.request().postData() || ''; if (notHis && /"status"/.test(sent)) return route.fulfill({ status: notHis, contentType: 'application/json', headers: cors, body: notHis === 403 ? '{"ok":false,"error":"assignment_scope_forbidden"}' : '{"ok":false}' }); if (!/description_read/.test(sent)) return route.fallback(); asked++; return bad ? route.fulfill({ status: 500, headers: cors, body: '{}' }) : route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ ok: true, complete: true, row: { id: 'del_vid_1', client_slug: JSON.parse(route.request().postData()).client_slug, team: 'video', brief: BRIEF } }) }); });
    const post = () => p.evaluate(() => { const at = (q) => { const n = document.querySelector('.svp-open ' + q); return n && n.checkVisibility() ? Math.round(n.getBoundingClientRect().top) : 0; }; return { ask: at('.svp-jb-ask'), bars: at('.svp-bars'), brief: at('.svp-jb'), words: document.querySelector('.svp-jb-ask')?.innerText || '', text: document.querySelector('.svp-jb-brief')?.innerText || '', raw: document.querySelector('.svp-jb-files a[href*="made-up-raw"]')?.innerText || '' }; });
    const was = JSON.parse(JSON.stringify(S.cards[0]));
    S.comments.length = 0;      // a note from further up stands on the card only, and then the app keeps the card's own list (legacy_retained)
    Object.assign(S.cards[0], { video_status: 'Tweaks Needed', video_tweaks: '[]', graphic_tweaks: '[]', updated_at: new Date().toISOString() }); S.deliv.find((d) => d.id === 'del_vid_1').due_date = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const T = new Date().toISOString(); S.comments.push({ id: 'c_job', deliverable_id: 'del_vid_1', component: 'video', body: 'Hold the end card', role: 'client', author: 'Client', author_name: 'Client', audience: 'client', is_tweak: true, round: 1, resolved: false, deleted: false, version: 1, created_at: T, updated_at: T, row_updated_at: T, native_comment_id: 'n_c_job' }); S.comments.push({ ...S.comments.at(-1), id: 'c_day', deliverable_id: 'del_gra_1', component: 'graphic', body: 'Which day is this', is_tweak: false, native_comment_id: 'n_c_day' });
    await S.openCalendar(p); await sleep(1500);
    await p.evaluate((id) => svpOpen(id), pid); await sleep(1200);
    const smm = await post(); ok(smm.bars && !smm.ask && !smm.brief && !asked, `a manager has the post as it was, and no brief is asked for (${JSON.stringify([smm.ask, smm.brief, asked])})`);
    await p.evaluate((id) => svpNotes(id), pid); await sleep(1500);
    const said = await p.evaluate(() => [...document.querySelectorAll('.svp-nt')].map((n) => n.innerText.replace(/\s+/g, ' ')).filter((t) => /Hold the end|Which day/.test(t)));
    ok(said.length === 2 && /Video/.test(said.find((t) => /Hold/.test(t))) && !/Thumbnail/.test(said.join()), `a note names the part it asks to change, and a general note names none (${said.join(' | ')})`);
    await p.goBack(); await sleep(500);
    await p.goBack(); await sleep(800);
    await p.route('**/functions/v1/key-verify', (route) => route.request().method() === 'OPTIONS' ? route.fallback() : route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ ok: true, role: 'creative', member: { id: 'm1', name: 'Browser Staff', role: 'creative', team: 'video' } }) }));
    await p.evaluate(() => { const key = Object.keys(localStorage).find((k) => /staff.*identity/i.test(k)), v = JSON.parse(localStorage.getItem(key)); v.role = 'creative'; Object.assign(v.member, { role: 'creative', team: 'video' }); localStorage.setItem(key, JSON.stringify(v)); });
    // As the server does (staffTargetAllowed): the thumbnail's notes are not for an editor of videos.
    await p.route('**/functions/v1/production-comments', (route) => /del_gra_1/.test(route.request().postData() || '') ? route.fulfill({ status: 403, contentType: 'application/json', headers: cors, body: '{"ok":false,"error":"forbidden"}' }) : route.fallback());
    await S.openCalendar(p); await sleep(1500);
    await p.evaluate((id) => svpNotes(id), pid); await sleep(2000);
    const half = await p.evaluate(() => [/notes did not open/.test(document.querySelector('#svp').innerText), [...document.querySelectorAll('.svp-nt')].some((n) => /Hold the end/.test(n.innerText)), [...document.querySelectorAll('#svp .svp-seg [data-comp]')].map((n) => n.innerText).join()].join('|'));
    ok(half.startsWith('false|true|') && !/Thumbnail/.test(half), `an editor's notes open, and the other half is not said to have failed nor offered (${half})`);
    await p.goBack(); await sleep(800);
    await p.evaluate((id) => svpOpen(id), pid); await p.waitForSelector('.svp-jb-brief [data-a=brief]', { timeout: 8000 }).catch(() => {}); await sleep(600);
    const one = await post(); ok(one.ask && one.ask < one.bars && one.bars < one.brief && /Hold the end card/.test(one.words), `an editor sees what to change first, then the statuses, then the brief (${JSON.stringify(one)})`);
    ok(/did not open/.test(one.text), `a brief that does not come says so (${one.text})`);
    bad = false; await p.evaluate(() => document.querySelector('.svp-jb-brief [data-a=brief]').click()); await sleep(900);
    const two = await post(); ok(/Cut the first second/.test(two.text) && /Raw footage/.test(two.raw), `Try again brings it, with the raw footage as a file of its own (${JSON.stringify([two.text, two.raw])})`);
    const cut = await p.evaluate(async () => { const b = document.querySelector('.svp-jb-brief'), h = () => b.getBoundingClientRect().height, one = h(); document.querySelector('.svp-jb-more').click(); const all = h(), o = document.querySelector('.svp-open'); o.scrollTop = 200; document.querySelector('.svp-jb-files .svp-row').scrollIntoView(); return { one, all, at: o.scrollTop }; });
    ok(cut.one < 160 && cut.all > cut.one + 60 && !cut.at, `Show all opens a long brief, and nothing pushes the open post off the screen (${JSON.stringify(cut)})`);
    const hand = async () => { await p.evaluate(() => document.querySelector('.svp-open .svp-bars [data-part=video]').click()); await sleep(700); await p.evaluate(() => document.querySelector('.svp-pick .svp-st[data-s="For SMM Approval"]').click()); await sleep(1500); };
    // It is someone else's: the reason says so and the change is given up, for no second try can bring it in.
    notHis = 403; await hand();
    const his = await p.evaluate((id) => ({ why: /Only the person it is assigned to/.test(document.body.innerText), left: svpTrouble(id), line: !!document.querySelector('.svp-open .svp-fixes .svp-notsaved'), word: svpWish(svpPost(id), 'video_status') }), pid);
    ok(his.why && !his.left && !his.line && his.word === 'Tweaks Needed', `a status that is not theirs to set says who can, and nothing asks for another try (${JSON.stringify(his)})`);
    await p.evaluate(() => { [...document.querySelectorAll('button')].find((b) => /^(OK|Got it|Close)$/.test(b.textContent.trim()) && b.checkVisibility())?.click(); }); await sleep(600);
    // The server is away: what did not save has a line of its own under the two days, wide enough to read and to press.
    notHis = 503; await hand();
    const no = await p.evaluate(() => { const n = document.querySelector('.svp-open .svp-fixes .svp-notsaved'), r = n?.getBoundingClientRect(), d = document.querySelector('.svp-open [data-a=day]'), [a, b] = n ? [...n.children].map((x) => x.getBoundingClientRect()) : []; return { two: !!d.querySelector('b'), wide: Math.round(r?.width || 0), end: Math.round(r?.right || 0), under: !!r && r.top >= d.getBoundingClientRect().bottom - 1, apart: !!a && a.right <= b.left }; });
    ok(no.two && no.wide > 280 && no.end <= 390 && no.under && no.apart, `under two days Try again can be read and pressed (${JSON.stringify(no)})`);
    notHis = false; await p.evaluate(() => { [...document.querySelectorAll('button')].find((b) => /^(OK|Got it|Close)$/.test(b.textContent.trim()) && b.checkVisibility())?.click(); }); await sleep(500);
    await p.evaluate(() => document.querySelector('.svp-open .svp-fixes .svp-notsaved')?.click()); await sleep(1500);
    const three = await post(); ok(S.cards[0].video_status === 'For SMM Approval' && !three.ask && !(await p.evaluate(() => !!document.querySelector('.svp-ask'))), `one press hands it in, and nothing is left to change (${[S.cards[0].video_status, three.ask]})`);
    // It turns out to be a trial: its versions have a status of their own, handed in in SyncLinear. The brief and the files stay, and the way there is with them.
    const ver = (letter) => ({ id: 'v' + letter, letter, status: 'in_progress', frame_url: 'https://f.io/' + letter }), cards = { [pid]: { enabled: true, rules: 'v2', card_letter: 'A', winner_letter: null, versions: [ver('A'), ver('B')] } };
    await p.route('**/functions/v1/trial-reels', (route) => { if (route.request().method() !== 'POST') return route.fallback(); const b = JSON.parse(route.request().postData()); return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(b.action === 'list_many' ? { ok: true, clients: Object.fromEntries([].concat(b.clients).map((c) => [c, { cards }])) } : b.action === 'list' ? { ok: true, cards } : { ok: true, ...cards[pid] }) }); });
    await p.route('**/rest/v1/syncview_runtime_flags*', (route) => { const q = decodeURIComponent(route.request().url()), on = ['trial_reels_pages', 'trial_versions_v2'].filter((k) => q.includes(k)); return on.length ? route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(on.map((key) => ({ key, value: { all: true } }))) }) : route.fallback(); });
    await S.openCalendar(p); await sleep(1500); await p.evaluate((id) => svpOpen(id), pid); await sleep(1800);
    const four = await p.evaluate((id) => [svTrialVersionsCarryStatus(svpPost(id)), /Cut the first/.test(document.querySelector('.svp-jb-brief')?.innerText), !!document.querySelector('.svp-jb-files [data-a=asset_url]'), !!document.querySelector('.svp-jb-files [data-a=job]')].join(), pid);
    await p.evaluate(() => document.querySelector('.svp-jb-files [data-a=job]')?.click()); await sleep(1800); const there = await p.evaluate(() => svpHere());
    ok(four === 'true,true,false,true' && there === 'production', `on a trial the brief and the files stay, with the way to its page in SyncLinear (${[four, there]})`);
    // From Today a trial goes on to SyncLinear. The Calendar was only looked at on the way: one Back is Today.
    await p.evaluate(() => svpGo('today')); await sleep(1500);
    await p.evaluate((id) => svpPostFrom({ pid: id, slug: calState.client.toLowerCase().replace(/[^a-z0-9]+/g, ''), name: calState.client, sync: 'del_vid_1' }), pid);
    for (let i = 0; i < 60 && await p.evaluate(() => svpHere()) !== 'production'; i++) await sleep(150); await sleep(900);
    const went = await p.evaluate(() => svpHere()); await p.goBack(); await sleep(1500); const home = await p.evaluate(() => svpHere());
    ok(went === 'production' && home === 'today', `a trial opened from Today: one Back is Today again (${[went, home]})`);
    // Words and a link typed for version B when the page was refreshed: the post says so, and they are in the box again.
    const typed = async (open, w) => { await p.evaluate(open, pid); await sleep(700); await p.locator('.svp-write textarea').fill(w); const done = await p.locator('.svp-write .svp-okay').count(); await sleep(200); await p.reload(); await sleep(2500); if (!await p.evaluate(() => typeof svpOpen === 'function' && svpHere() === 'calendar')) { await S.openCalendar(p); } await sleep(1500); await p.evaluate((id) => { if (!document.querySelector('.svp-open')) svpOpen(id); }, pid); await sleep(1500);
      const says = await p.evaluate(() => document.querySelector('.svp-open .svp-fixes')?.innerText.replace(/\s+/g, ' ').trim()); await p.locator('.svp-open .svp-fixes [data-kept]').click({ timeout: 4000 }).catch(() => {}); await sleep(700);
      return [done, says, await p.evaluate(() => document.querySelector('.svp-write textarea')?.value)].join('|'); };
    const words = await typed((id) => svpVersionText(id, 'B', 'caption'), 'Words for B');
    ok(/^1\|Caption B not saved.*\|Words for B$/.test(words), `the words for version B are still there after a refresh, and the post says so (${words})`);
    await p.locator('.svp-write textarea').fill(''); await p.locator('.svp-write .svp-okay').click(); await sleep(900);
    const link = await typed((id) => svpVersionLink(id, 'B'), 'https://f.io/newer');
    ok(/^1\|Video B link not saved.*\|https:\/\/f\.io\/newer$/.test(link), `so is a pasted link, and its page has Done (${link})`);
    await p.locator('.svp-write textarea').fill('https://f.io/B'); await p.locator('.svp-write .svp-okay').click(); await sleep(900);
    const none = await p.evaluate(() => document.querySelector('.svp-open .svp-fixes')?.innerText.trim()); ok(none === '', `and with nothing left to save it says nothing (${none})`);
    // The client need not see version B: what is chosen as their approval is approved at once, and that is what is said.
    await p.route('**/functions/v1/trial-reels', (route) => { const b = JSON.parse(route.request().postData() || '{}'); if (b.action !== 'version_status_set') return route.fallback(); cards[pid].versions[1].part_words[b.part] = 'Approved'; return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ ok: true, ...cards[pid] }) }); });
    await p.route('**/functions/v1/key-verify', (route) => route.request().method() === 'OPTIONS' ? route.fallback() : route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ ok: true, role: 'smm', member: { id: 'm1', name: 'Browser Staff', role: 'smm' } }) }));
    await p.evaluate(() => { const key = Object.keys(localStorage).find((k) => /staff.*identity/i.test(k)), v = JSON.parse(localStorage.getItem(key)); v.role = v.member.role = 'smm'; localStorage.setItem(key, JSON.stringify(v)); });
    Object.assign(cards[pid].versions[1], { card_status: 'Kasper Approval', part_words: { video: 'Kasper Approval', thumbnail: 'Approved', caption: 'Approved' } });
    await S.openCalendar(p); await sleep(1500); await p.evaluate((id) => { svpOpen(id); }, pid); await sleep(900);
    await p.evaluate((id) => { svpVersionStatus(id, 'B', 'video'); }, pid); await sleep(600);
    const pick = async () => p.evaluate(() => { const b = document.querySelector('.svp-pick .svp-st[data-s="Client Approval"]'); if (b) b.click(); return !!b; }), had = await pick(); await sleep(500); await p.evaluate(() => document.querySelector('.svp-ask .svp-main1')?.click()); await sleep(1500);
    const told = await p.evaluate(() => [...document.querySelectorAll('.sv-toast')].map((n) => n.innerText.replace(/\s+/g, ' ')).join('|'));
    ok(had && /Video B: Approved/.test(told || ''), `a version that needs no client is said to be approved (${[had, told, await p.evaluate(() => document.querySelector('.svp-pick')?.innerText.slice(0, 200))]})`);
    S.comments.splice(-2); for (const k of Object.keys(S.cards[0])) if (!(k in was)) delete S.cards[0][k]; Object.assign(S.cards[0], was, { updated_at: new Date().toISOString() });
    await p.close();
  }

  ok(!errs.length, 'no page errors (' + errs.slice(0, 3).join(' | ') + ')');
  await S.ctx.close();
  if (failures.length) { console.error(`\n${failures.length} check(s) failed`); process.exit(1); }
  console.log(`\nphone-new-browser: ${passed} checks passed`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
