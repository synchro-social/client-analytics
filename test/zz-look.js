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
 *     signing out with something not saved asks first;
 *   - a pull from the left edge brings the menu or slides a post away, following the finger, and a Back the browser drew
 *     itself (an iPhone's swipe) gets no second movement of ours; a tap there still presses what lies under it;
 *   - what follows a finger goes by its last movement, can be taken hold of on its way, and follows with reduced motion too;
 *   - a post opened from a message closes to Messages in one Back; the home screen icon keeps the choice;
 *   - once open it stays what it is: a key that is lost, the live switch or a choice in another tab count from the next opening;
 *   - the page itself never scrolls, on no page, so nothing pulls it to refresh; an old page scrolls inside it and keeps its place;
 *   - an opened post pulled past its end shows more panel, never the picture; its name is never cut by the header;
 *   - the picture of an opened post pulled down closes it; a post that did not go out says so, on its card and open;
 *   - on a slow line the kept posts stand before the app's files are here, and a tap on them is done when it can be;
 *   - one look: every place and sheet has the same side margin, every button the same corner and height, no sign stands for two
 *     things in one list, and a small message stands just above what lies at the bottom and ends without a full stop;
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
  // One look.
  {
    const p7 = await at(390, 664, 'new'), pid = await p7.locator('#svp .svp-card').first().getAttribute('data-id');
    const say = (words) => p7.evaluate(async (words) => { svpSay(words); await new Promise((r) => setTimeout(r, 350)); const box = document.querySelector('body > .sv-toast'), foot = document.querySelector('#svp > .svp-sheet:last-of-type, #svp > .svp-page > .svp-foot'); return [Math.round(foot.getBoundingClientRect().top - box.getBoundingClientRect().bottom), box.querySelector('.sv-toast-msg').textContent]; }, words);
    await p7.evaluate((id) => svpText(id), pid); await sleep(700);
    const page = await say('No internet. Not saved yet.');
    ok(page[0] >= 0 && page[0] < 20 && page[1] === 'No internet. Not saved yet', `on the page of a caption a small message stands just above the words at its foot (${page.join(', ')})`);
    await p7.goBack(); await sleep(700);
    await p7.evaluate((id) => svpPostMore(id), pid); await sleep(700);
    const more = await p7.evaluate(() => { const el = document.querySelector('#svp .svp-moresheet'), all = [...el.querySelectorAll('.svp-tiles svg, .svp-row > svg')].map((x) => x.dataset.n), last = el.querySelector('[data-a=archive]').getBoundingClientRect(); return { twice: all.filter((n, i) => all.indexOf(n) !== i), n: all.length, last: Math.round(el.getBoundingClientRect().bottom - last.bottom), side: Math.round(el.querySelector('.svp-row > svg').getBoundingClientRect().left - el.getBoundingClientRect().left) }; });
    ok(more.n > 7 && !more.twice.length && more.last >= 0, `everything of More is in sight, each with a sign of its own (${more.n}, twice: ${more.twice.join(' ') || 'none'}, ${more.last} px under Archive)`);
    const sheet = await say('Saved');
    ok(sheet[0] >= 0 && sheet[0] < 20, `with a sheet open it stands just above the sheet (${sheet[0]} px)`);
    await p7.locator('#svp .svp-moresheet [data-a=archive]').click(); await sleep(600);
    const ask = await p7.evaluate(() => [...document.querySelectorAll('#confirmOverlay .brief-action-btn')].filter((b) => b.offsetHeight).map((b) => [b.offsetHeight, getComputedStyle(b).borderRadius, b.textContent].join(' ')).join(', '));
    ok(ask === '52 14px Not now, 52 14px Archive', `the app's own question has our buttons (${ask})`);
    await p7.goBack(); await sleep(500);
    await p7.evaluate(() => svpPlaces()); await sleep(600);
    const side = await p7.evaluate(() => Math.round(document.querySelector('#svp .svp-places .svp-row > svg').getBoundingClientRect().left));
    ok(side === 18 && more.side === 18, `a page and a sheet begin at the same side margin (${side}, ${more.side})`);
    await p7.close();
  }

  ok(!errs.length, 'no page errors (' + errs.slice(0, 3).join(' | ') + ')');
  await S.ctx.close();
  if (failures.length) { console.error(`\n${failures.length} check(s) failed`); process.exit(1); }
  console.log(`\nphone-new-browser: ${passed} checks passed`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
