'use strict';
/*
 * THE NEW PHONE INTERFACE AS THE OWNER WANTED IT AFTER TRYING IT ON A REAL PHONE (28 Dec 2026; src/index 027, 028a, 028d, 028e, 030, 425, 430, 450, 455, 460).
 *   - the calendar button of the bottom bar fills in like the others, and only on its own page;
 *   - a post opens with its panel down; the picture has the place and size its video plays in, and the panel never lies over it;
 *   - the client list has the same three dots as the menu; the whole menu fits a phone with Safari's bars;
 *   - Week: each day its date and its posts, no sentences; a free day can still be used; Month: the day's name and one button;
 *   - Kasper's review opens on the first post at once, the bottom bar stays under it and takes a tap, nothing of the next post
 *     shows, the number is the way to it, Back is the list and stays the list;
 *   - what stands over a playing video has a dark ground, so it is read over a white one too.
 * Real browser, fully offline, made-up people and cards. PHONE_NEW_ENGINE=webkit runs it in WebKit.
 * Run: node test/phone-feedback-dec28-browser.js
 */
const playwright = require('playwright');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { open, CLIENT, STAFF } = require('./fixtures/review-stage-fixture.js');

const ENGINE = process.env.PHONE_NEW_ENGINE ? { engine: process.env.PHONE_NEW_ENGINE } : {};
const failures = [];
let checks = 0;
function ok(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
const useNew = () => {
  try { localStorage.setItem('sv-phone-ui', 'new'); } catch (e) {}
  // Safari's engine says a size that changes while sizes are being told as a page error, Chromium only here.
  addEventListener('error', e => { if (/ResizeObserver/.test(e.message)) console.log('size loop: ' + e.message); });
};
const loops = (page, errors) => page.on('console', m => { if (m.text().startsWith('size loop')) errors.push(m.text()); });

async function calendar() {
  const S = await createEnv(ENGINE), page = await S.newPage();
  await S.ctx.route('https://example.invalid/t.jpg*', route => route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1600"><rect width="900" height="1600" fill="tomato"/></svg>' }));
  loops(page, page.errors); await page.addInitScript(useNew); await page.setViewportSize({ width: 390, height: 664 }); await S.openCalendar(page);
  await page.waitForFunction(() => document.querySelector('#svp .svp-card .svp-name'), null, { timeout: 20000 }); await sleep(600);
  const filled = () => page.evaluate(() => [...document.querySelectorAll('#svp .svp-bar:not(.svp-c-bar) button')].filter(b => [...b.querySelectorAll('.svp-fill')].some(f => getComputedStyle(f).display !== 'none' && f.getBoundingClientRect().height > 12)).map(b => b.innerText.trim()).join());
  const cal = await filled(); await page.locator('#svp .svp-bar [data-svp-go=today]').click(); await sleep(900); const today = await filled();
  ok(cal === 'Calendar' && today === 'Today', `the button of the page that is open is filled in, the calendar's too (${cal}, ${today})`);
  await page.locator('#svp .svp-bar [data-svp-go=calendar]').click(); await sleep(900);

  // A post.
  const id = await page.evaluate(() => { const p = calState.posts[0]; svpOpen(p.id); return p.id; });
  await sleep(1200);
  const at = () => page.evaluate(() => { const o = document.querySelector('#svp .svp-open'), r = q => { const b = o.querySelector(q).getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); }; return { low: o.classList.contains('is-low'), y: Math.round(o.querySelector('.svp-pan').scrollTop), pic: r('.svp-mfit > .svp-pic'), vid: r('.svp-mfit > .svp-vid'), panel: r('.svp-panel')[1], fit: getComputedStyle(o.querySelector('.svp-mfit .svp-pic img') || o.querySelector('.svp-pic')).objectFit }; });
  let m = await at();
  ok(m.low && m.y === 0, `a post opens with its panel down (${m.y})`);
  ok(m.pic.join() === m.vid.join() && m.fit === 'contain', `the cover stands where its video plays, whole (${JSON.stringify(m)})`);
  ok(m.pic[3] <= m.panel + 1, 'and the panel does not lie over it');
  await page.locator('#svp .svp-open .svp-panel > .svp-grab').click(); await sleep(900); m = await at();
  ok(m.y > 100 && m.pic[3] <= m.panel + 1 && m.pic[1] >= 0 && m.pic.join() === m.vid.join(), `up, it stands smaller above the panel, not under it (${JSON.stringify(m)})`);
  await page.locator('#svp .svp-open .svp-panel > .svp-grab').click(); await sleep(900); m = await at();
  ok(m.y === 0 && m.low, 'the grip puts the panel down again');
  await page.goBack(); await sleep(800);

  // The client list, and the menu.
  await page.evaluate(() => svpClients()); await sleep(700);
  const dots = page.locator('#svp .svp-clist [data-m=links]'), n = await dots.count(), size = n && await dots.first().boundingBox();
  ok(n === 1 && size.width >= 44 && size.height >= 44, `the client on show has the three dots in the list too, a finger wide (${n}, ${JSON.stringify(size)})`);
  await dots.first().click(); await sleep(800);
  ok(await page.evaluate(() => /link/i.test([...document.querySelectorAll('#svp .svp-sheet')].pop()?.innerText || '')), 'and they open the links of that client');
  for (let i = 0; i < 4 && await page.evaluate(() => window.svpStep.size()); i++) { await page.goBack(); await sleep(600); }
  await page.locator('#svp .svp-top button').first().click(); await sleep(700);
  const menu = await page.evaluate(() => { const e = document.querySelector('#svp .svp-menu'), all = [...e.querySelectorAll('button')].filter(b => b.offsetHeight), last = all.at(-1).getBoundingClientRect(); return { last: Math.round(last.bottom), low: Math.min(...all.map(b => b.offsetHeight)), wide: [...e.querySelectorAll('*')].some(x => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).overflowX === 'visible' && getComputedStyle(x).display !== 'inline') }; });
  ok(menu.last <= 664 && menu.low >= 44, `the whole menu stands on the screen, every row a finger high (${JSON.stringify(menu)})`);
  await page.goBack(); await sleep(700);

  // Week and Month.
  const on = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);      // today, which is in the week that opens
  await page.evaluate(([id, day]) => { const p = calState.posts.find(x => x.id === id); Object.assign(p, { scheduled_date: day }); document.querySelector('#svp [data-tab=week]').click(); }, [id, on]); await sleep(900);
  const week = await page.evaluate(() => { const w = document.querySelector('#svp .svp-mw-week'), s = [...w.querySelectorAll('section')]; return { title: document.querySelector('#svp .svp-calweek h2').innerText, days: s.map(x => x.querySelector('.svp-mw-name').innerText.replace(/\s+/g, ' ').trim()), free: s.filter(x => x.classList.contains('is-none')).map(x => x.offsetHeight), posts: w.querySelectorAll('.svp-mw-row').length, say: s.filter(x => x.classList.contains('is-none')).map(x => x.innerText.replace(/\s+/g, ' ').trim()) }; });
  ok(/^[A-Z][a-z]+( \d{4})?$/.test(week.title) && week.days.length === 7 && week.days.every(d => /^[A-Z][a-z]{2} \d{1,2}$/.test(d)), `the week is its month and seven dates, no more words (${JSON.stringify(week)})`);
  ok(week.free.length && week.free.every(h => h >= 44 && h <= 56) && week.free.length === 6 && week.posts === 1 && week.say.every(x => /^[A-Z][a-z]{2} \d{1,2}$/.test(x)), 'a free day is one thin row with nothing but its date');
  await page.evaluate(() => { calState.selectMode = false; document.querySelector('#svp [data-tab=month]').click(); }); await sleep(900);
  const month = await page.evaluate(async () => {
    const free = [...document.querySelectorAll('#svp .svp-mw-day:not(.has)')].at(-1); free.click(); await new Promise(r => setTimeout(r, 500));
    const s = document.querySelector('#svp .svp-mw-pick'); return { say: s.innerText.trim(), d: free.dataset.d, buttons: [...s.querySelectorAll('button')].map(b => b.getAttribute('aria-label')), name: _svpDayName(free.dataset.d) };
  });
  ok(new RegExp('^[A-Z][a-z]+day ' + +month.d.slice(8) + '$').test(month.say) && month.buttons.length <= 1, `under the month a free day is its name, and one button at most (${JSON.stringify(month)})`);
  ok(!page.errors.length, `no page errors (${page.errors})`);
  await S.close();
}

async function review(browser, origin) {
  const t = await open(browser, origin, { stage: 'kasper', staff: STAFF, linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } }), page = t.page;
  page.setDefaultTimeout(10000); loops(page, t.errors); await page.addInitScript(useNew);
  await page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
  await page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([name]); } catch (e) {} navTo('kasper'); }, CLIENT);
  const CARD = '#svp .svp-rvc:not([inert]) ';
  await page.waitForFunction(q => document.querySelector(q + '.svp-pair button'), CARD, { timeout: 30000 }); await sleep(900);
  const m = await page.evaluate(q => {
    const rv = document.querySelector('#svp .svp-rv.is-page'), r = rv.getBoundingClientRect(), bar = document.querySelector('#svp .svp-bar:not(.svp-c-bar)').getBoundingClientRect(), next = document.querySelector('#svp .svp-rvc.is-next')?.getBoundingClientRect(), no = document.querySelector(q + '.svp-rvo');
    const hit = document.elementFromPoint(bar.left + bar.width * .6, bar.top + bar.height / 2), n = no.getBoundingClientRect(), after = getComputedStyle(no, '::after');
    return { at: _svpK.rv?.id, first: _svpK.now.urgent.concat(_svpK.now.waiting)[0]?.post.id, low: Math.round(r.bottom), bar: Math.round(bar.top), next: next ? Math.round(next.top) : null, free: !!hit?.closest('.svp-bar'), inert: !!document.querySelector('#svp .svp-bar[inert]'), no: no.innerText.trim(), tag: no.tagName, high: n.height - parseFloat(after.top) - parseFloat(after.bottom) };
  }, CARD);
  ok(m.at && m.at === m.first, `the review page opens on the first post by itself (${m.at}, ${m.first})`);
  ok(m.low <= m.bar && m.free && !m.inert, `the bottom bar stays under it and takes a tap (${JSON.stringify(m)})`);
  ok(m.next === null || m.next >= m.low, `nothing of the next post shows below it (${m.next}, ${m.low})`);
  ok(/^1 of \d+$/.test(m.no) && m.tag === 'BUTTON' && m.high >= 40, `the number is a button, a finger high (${m.no}, ${m.high})`);
  // Over a white video.
  const ground = await page.evaluate(q => {
    const c = document.querySelector(q), was = [c.className, c.dataset.part]; c.classList.add('is-clear', 'is-playing'); c.dataset.part = 'video';
    const dark = e => { const p = (getComputedStyle(e).backgroundColor.match(/[\d.]+/g) || []).map(Number); return p.length === 4 ? p[3] >= .6 && Math.max(...p.slice(0, 3)) < 60 : false; }, out = [...c.querySelectorAll('.svp-scrub, .svp-rvi')].filter(e => e.offsetHeight).map(e => dark(e)); c.className = was[0]; c.dataset.part = was[1]; return out;
  }, CARD);
  ok(ground.every(Boolean), `what stands over a playing video has a dark ground of its own (${ground})`);
  await page.locator(CARD + '.svp-rvo').tap(); await sleep(1200);
  const second = await page.evaluate(q => ({ at: _svpK.rv?.id, no: document.querySelector(q + '.svp-rvo').innerText.trim(), scrolled: document.querySelector('#svp .svp-rv').scrollTop }), CARD);
  ok(second.at !== m.at && /^2 of/.test(second.no) && !second.scrolled && !t.state.upserts.length, `a tap on the number goes to the next post, and answers nothing (${JSON.stringify(second)})`);
  // Back is the list, and it stays the list when it is painted again.
  await page.goBack(); await sleep(900); await page.evaluate(() => _svpKPaint()); await sleep(500);
  const list = await page.evaluate(() => ({ open: !!document.querySelector('#svp .svp-rv.is-page:not([data-gone])'), rows: document.querySelectorAll('#svp .svp-krow').length, here: svpHere() }));
  ok(!list.open && list.rows > 0 && list.here === 'kasper', `Back is the list, and nothing opens over it again (${JSON.stringify(list)})`);
  await page.evaluate(() => navTo('calendar')); await sleep(900); await page.evaluate(() => navTo('kasper')); await sleep(1200);
  const again = await page.evaluate(() => _svpK.rv?.id); await page.locator('#svp .svp-bar [data-svp-go=calendar]').tap(); await sleep(1000);
  const gone = await page.evaluate(() => [svpHere(), document.querySelectorAll('#svp .svp-rv.is-page:not([data-gone])').length, window.svpStep.size()].join());
  ok(!!again && gone === 'calendar,0,0', `coming back it is open at once again, and the bar leaves it in one tap (${again}, ${gone})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

(async () => {
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port, browser = await playwright[process.env.PHONE_NEW_ENGINE || 'chromium'].launch();
  try { await Promise.all([calendar(), review(browser, origin)]); } finally { await browser.close(); server.close(); }
  console.log(failures.length ? `\n${failures.length} of ${checks} failed` : `\nall ${checks} checks passed`);
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
