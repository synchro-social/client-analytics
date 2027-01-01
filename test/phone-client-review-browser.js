'use strict';
/*
 * THE NEW PHONE INTERFACE, WHAT A CLIENT AND KASPER NEED WITHOUT BEING TOLD (testing round of 27 Dec 2026; src/index 412, 450, 455, 460, 470).
 *   - arrows beside the picture go to the next post and back without an answer, for who does not know the push to the side;
 *   - the picture keeps its size while "Approved" is shown, and the number of waiting posts does not stand beside the place;
 *   - on a part they asked to change stand their own words;
 *   - a part they approved in this visit still takes a change: the server lets no client take an approval back, so it goes
 *     to the team as a message and the approval stays;
 *   - a call to action or second caption the team changed while they read is shown to them before their OK counts;
 *   - a video without a cover shows its first picture, at rest and with only its beginning asked for, and then plays;
 *   - a button that would not take a press yet looks like it, for that second only;
 *   - Kasper's review goes in the order of its list, pinged posts first, then client by client; search there finds them;
 *   - the letters follow a phone set to larger text, and nothing leaves the screen or its button;
 *   - Month marks the days with a post that waits for them, and the mark goes with the answer.
 *   - Kasper's review never opens by itself on a post of the kept list that no longer waits;
 * Real browser, fully offline, the shared mocked backend (one fictional client). PHONE_NEW_ENGINE=webkit runs it in WebKit.
 * Run: node test/phone-client-review-browser.js
 */
const playwright = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { open, sleep, CLIENT, STAFF, TOKEN } = require('./fixtures/review-stage-fixture.js');

const failures = [];
let checks = 0;
function ok(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

async function client(browser, origin, change, init, routes) {
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  if (change) change(t.state.cards);
  t.page.setDefaultTimeout(10000);
  if (init) await t.page.addInitScript(init);
  if (routes) await routes(t.page);
  await t.page.addInitScript(() => { try { localStorage.setItem('sv-phone-ui', 'new'); } catch (e) {} });
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => document.querySelector('#svp .svp-rvc:not([inert]) .svp-pair button'), null, { timeout: 30000 });
  await sleep(1200);
  return t;
}
const CARD = '#svp .svp-rvc:not([inert]) ';
const seen = t => t.page.evaluate(q => {
  const c = document.querySelector(q), show = n => !!n && n.offsetWidth > 0 && !n.closest('[hidden]'), v = c.querySelector('video');
  return { id: c.dataset.id, part: c.dataset.part, on: show(c.querySelector('[data-r=on]')), back: show(c.querySelector('[data-r=back]')), high: c.querySelector('.svp-rvs').clientHeight, say: c.querySelector('.svp-rvw:not([hidden])')?.textContent || '',
    held: c.querySelector('.svp-rvn').innerText.replace(/\s+/g, ' ').trim(), buttons: [...c.querySelectorAll('.svp-pair button')].map(b => b.textContent).join('/'), badge: [...document.querySelectorAll('#svp .svp-c-bar b')].some(show),
    video: v && { paused: v.paused, preload: v.preload, ready: v.readyState, wide: v.videoWidth, seen: +getComputedStyle(v.closest('.svp-vid')).opacity } };
}, CARD);
async function until(t, wanted, ms = 6000) { for (const end = Date.now() + ms; ;) { const m = await seen(t); if (wanted(m)) return m; if (Date.now() > end) return m; await sleep(60); } }
const press = (t, sel) => t.page.locator(CARD + sel).tap();

async function answers(browser, origin) {
  const t = await client(browser, origin);
  let m = await seen(t);
  const first = m.id;
  ok(m.on && !m.back && !m.badge, `the first post has an arrow on and none back, and no second number (${JSON.stringify(m)})`);
  await press(t, '[data-r=on]'); m = await until(t, x => x.id !== first && x.back); const second = m.id;
  ok(second !== first && m.on && m.back && !t.state.upserts.length, 'the arrow goes to the next post, and nothing is answered by it');
  await sleep(500); await press(t, '[data-r=back]'); m = await until(t, x => x.id === first);
  ok(m.id === first && m.part === 'video', 'the other one goes back');

  await sleep(1200); await press(t, '[data-r=no]'); await sleep(500);
  await t.page.locator('.svp-askc textarea').fill('Please cut the first five seconds'); await t.page.locator('.svp-askc .svp-main1').tap();
  await until(t, x => x.part === 'graphic'); await sleep(1200);
  await press(t, '[data-p=video]'); m = await until(t, x => x.part === 'video' && x.held);
  ok(/making the change|asked for a change/.test(m.held) && /Please cut the first five seconds/.test(m.held), `their own words stand on the part they asked to change (${m.held})`);

  await press(t, '[data-p=graphic]'); await sleep(1300);
  const high = (await seen(t)).high;
  await press(t, '[data-r=yes]'); const sizes = [];
  for (let i = 0; i < 12; i++) { const x = await seen(t); if (x.part === 'graphic') sizes.push(x.high); await sleep(30); }
  ok(sizes.length > 0 && sizes.every(h => h === high), `the picture keeps its size while the answer is shown (${high}: ${sizes})`);
  await until(t, x => x.part === 'caption');
  const faint = () => t.page.evaluate(q => +getComputedStyle(document.querySelector(q + '.svp-pair .svp-main1')).opacity, CARD);
  await sleep(200); const soon = await faint(); await sleep(1500);
  ok(soon < .6 && await faint() === 1, `the next Approve looks asleep while a press on it does nothing, and then awake (${soon}, ${await faint()})`);
  await press(t, '[data-p=graphic]'); m = await until(t, x => x.part === 'graphic' && x.say);
  ok(/^Approved(Undo)?$/.test(m.say) && /^Ask for a change\/Next/.test(m.buttons), `an approved part still takes a change (${m.say}, ${m.buttons})`);
  const row = () => t.state.cards.find(c => c.id === first), was = row().graphic_status;
  await press(t, '[data-r=no]'); await sleep(500);
  await t.page.locator('.svp-askc textarea').fill('A bigger title after all'); await t.page.locator('.svp-askc .svp-main1').tap();
  await t.page.waitForFunction(() => /go to your team as a message/.test(document.body.innerText), null, { timeout: 5000 }).catch(() => {});
  const told = await t.page.evaluate(() => [...document.querySelectorAll('.sv-toast')].map(n => n.innerText).join());
  await sleep(1500);
  const sent = JSON.stringify([t.state.upserts, t.state.gateway]);
  ok(/go to your team as a message/.test(told) && /A bigger title after all/.test(sent), `their words are sent, and it says how (${told})`);
  ok(was === 'Approved' && row().graphic_status === 'Approved', `and the approval stays (${was}, ${row().graphic_status})`);

  // Opened again: what they wrote and the way to ask are still there, until the team moves the part.
  const again = async () => { await t.page.reload({ waitUntil: 'domcontentloaded' }); await t.page.waitForFunction(q => document.querySelector(q), CARD + '.svp-pair button', { timeout: 30000 }); await sleep(1200); if ((await seen(t)).id !== first) return seen(t); await press(t, '[data-p=graphic]'); return until(t, x => x.part === 'graphic' && x.say); };
  m = await again();
  ok(m.id === first && /A bigger title after all/.test(m.say) && /^Ask for a change\//.test(m.buttons), `after a refresh their words and the way to ask are still there (${m.say}, ${m.buttons})`);
  row().graphic_status_at = new Date(Date.now() + 60000).toISOString();
  m = await again();
  ok(m.id === first && !/A bigger title/.test(m.say), `once the team moved the part they are answered (${m.say})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

// A caption they wrote and did not send: it is said on the part, and asked about before the other one is approved.
async function words(browser, origin) {
  const t = await client(browser, origin), id = (await seen(t)).id, row = () => t.state.cards.find(c => c.id === id), mine = 'A caption of my own', asks = () => t.page.evaluate(() => [...document.querySelectorAll('#svp .svp-ask button')].map(b => b.textContent).join('/'));
  await press(t, '[data-p=caption]'); await until(t, x => x.part === 'caption'); await sleep(1300);
  await t.page.locator(CARD + '[data-c=pen]').tap(); await sleep(500);
  await t.page.locator('.svp-write textarea').fill(mine); await t.page.locator('.svp-write [data-svp=back]').first().tap();
  let m = await until(t, x => /You wrote a new caption/.test(x.say));
  ok(/You wrote a new caption. It was not sent yet/.test(m.say), `words left in the box are said on the part (${m.say})`);
  await t.page.reload({ waitUntil: 'domcontentloaded' }); await t.page.waitForFunction(q => document.querySelector(q), CARD + '.svp-pair button', { timeout: 30000 }); await sleep(1200);
  if ((await seen(t)).part !== 'caption') await press(t, '[data-p=caption]');
  m = await until(t, x => x.part === 'caption' && x.say); await sleep(1500);
  await press(t, '[data-r=yes]'); await sleep(700);
  ok(/You wrote a new caption/.test(m.say) && await asks() === 'Look at mine/Approve the one shown' && row().caption_status !== 'Approved', `and after a refresh too: Approve asks which one first (${m.say} | ${await asks()} | ${row().caption_status})`);
  await t.page.locator('#svp .svp-ask .svp-main1').tap(); await sleep(700);
  ok(await t.page.locator('.svp-write textarea').inputValue() === mine, 'their own one opens with the words they wrote');
  await t.page.locator('.svp-write [data-svp=back]').first().tap(); await sleep(1500);
  await press(t, '[data-r=yes]'); await sleep(700); await t.page.locator('#svp .svp-ask .svp-main2').tap();
  for (let i = 0; i < 40 && row().caption_status !== 'Approved'; i++) await sleep(150);
  ok(row().caption_status === 'Approved' && row().caption !== mine, `the one shown is approved when they say so (${row().caption_status})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

// The caption's part shows a call to action and a second caption too: an OK for words they were not shown is no OK.
async function extras(browser, origin) {
  for (const [field, was, now] of [['cta', 'Comment PLAN for the guide', 'Comment LIST for the guide'], ['caption_alt', 'A second caption for one place.', 'A second caption the team rewrote.']]) {
    const t = await client(browser, origin, cards => { Object.assign(cards[0], { [field]: was, caption_alt_platform: 'linkedin', platforms: 'instagram,linkedin' }); });
    const id = (await seen(t)).id, row = () => t.state.cards.find(c => c.id === id), shows = () => t.page.locator(CARD.trim()).innerText();
    await press(t, '[data-p=caption]'); await until(t, x => x.part === 'caption'); await sleep(1500);
    ok((await shows()).includes(was), `they read the ${field} under the caption`);
    Object.assign(row(), { [field]: now, updated_at: new Date().toISOString() });
    await sleep(1500); await press(t, '[data-r=yes]'); await sleep(3000);
    ok(row().caption_status !== 'Approved', `a ${field} the team changed meanwhile is not approved unread (${row().caption_status})`);
    ok((await shows()).includes(now), `and its new words come on screen (${(await shows()).replace(/\s+/g, ' ').slice(0, 200)})`);
    await press(t, '[data-r=yes]');
    for (let i = 0; i < 40 && row().caption_status !== 'Approved'; i++) await sleep(150);
    ok(row().caption_status === 'Approved' && row()[field] === now, `read, it is approved with one more tap (${row().caption_status})`);
    ok(!t.errors.length, `no page errors (${t.errors})`);
    await t.ctx.close();
  }
}

// The same when their OK waited for internet and the team changed those words before it came back.
async function extrasLate(browser, origin) {
  const was = 'Comment PLAN for the guide', now = 'Comment LIST for the guide';
  const t = await client(browser, origin, cards => { cards[0].cta = was; });
  const id = (await seen(t)).id, row = () => t.state.cards.find(c => c.id === id);
  await press(t, '[data-p=caption]'); await until(t, x => x.part === 'caption'); await sleep(1500);
  t.state.writeOffline = true;
  await press(t, '[data-r=yes]'); await sleep(2500);
  Object.assign(row(), { cta: now, updated_at: new Date().toISOString() });
  // Closed and opened again: the page loads the new words before it re-sends the OK.
  t.state.writeOffline = false; await t.page.reload({ waitUntil: 'domcontentloaded' }); await sleep(8000);
  ok(row().caption_status !== 'Approved', `an OK that waited for internet does not approve a call to action changed meanwhile (${row().caption_status})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

// A carousel whose folder sits in the video field: the team swaps the folder, so other slides are up for approval.
async function carousel(browser, origin) {
  const folder = n => `https://drive.google.com/drive/folders/FOLDER${n}_abcdefgh123`, cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const picture = require('fs').readFileSync(require('path').join(__dirname, 'fixtures', 'frameio-viewer-poster-vertical.png'));
  for (const [late, swap] of [[false, true], [true, true], [false, false], [true, false]]) {
    let t;
    t = await client(browser, origin, cards => { Object.assign(cards[0], { thumbnail_url: '', asset_url: folder('ONE') }); }, null, async page => {
      // One card read back by the page: only the columns it asked for, as the real server answers.
      await page.route(/\/rest\/v1\/calendar_posts\?select=[a-z_,]+&client=eq\.[^&]+&id=eq\./, r => {
        const u = new URL(r.request().url()), id = u.searchParams.get('id').slice(3), cols = u.searchParams.get('select').split(',');
        if (r.request().method() !== 'GET') return r.fallback();
        return r.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify(t.state.cards.filter(c => c.id === id).map(c => Object.fromEntries(cols.map(k => [k, c[k] ?? null])))) });
      });
      await page.route(/thumbnail-folder-resolve/, r => { const ids = [1, 2, 3].map(i => (/FOLDERTWO/.test(r.request().postData() || '') ? 'BBBBBBBBBBBBBBBB' : 'AAAAAAAAAAAAAAAA') + i);
        return r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: cors }) : r.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify({ ok: true, state: 'ok', count: 3, first_file_id: ids[0], file_ids: ids }) }); });
      await page.route(/drive\.google\.com\/thumbnail/, r => r.fulfill({ headers: cors, contentType: 'image/png', body: picture }));
    });
    const id = (await seen(t)).id, row = () => t.state.cards.find(c => c.id === id);
    const slides = () => t.page.evaluate(q => [...document.querySelectorAll(q + '.svp-slides img')].map(i => (i.getAttribute('src') || i.dataset.src).match(/id=(\w)/)?.[1]).join(''), CARD);
    if ((await seen(t)).part !== 'graphic') await press(t, '[data-p=graphic]');
    await until(t, x => x.part === 'graphic'); await sleep(1800);
    ok(await slides() === 'AAA', `the carousel's slides are on screen (${await slides()})`);
    if (late) t.state.writeOffline = true; else if (swap) Object.assign(row(), { asset_url: folder('TWO'), updated_at: new Date().toISOString() });
    await press(t, '[data-r=yes]'); await sleep(3000);
    if (late) {
      if (swap) Object.assign(row(), { asset_url: folder('TWO'), updated_at: new Date().toISOString() });
      t.state.writeOffline = false; await t.page.reload({ waitUntil: 'domcontentloaded' }); await sleep(8000);
      if (swap) ok(row().graphic_status !== 'Approved', `an OK that waited for internet does not approve slides swapped meanwhile (${row().graphic_status})`);
      else ok(row().graphic_status === 'Approved', `an OK that waited for internet approves the slides they saw (${row().graphic_status})`);
    } else if (!swap) ok(row().graphic_status === 'Approved', `slides nobody changed are approved (${row().graphic_status})`);
    else {
      ok(row().graphic_status !== 'Approved', `slides swapped while they look are not approved unseen (${row().graphic_status})`);
      ok(await slides() === 'BBB', `and the new ones come on screen (${await slides()})`);
    }
    ok(!t.errors.length, `no page errors (${t.errors})`);
    await t.ctx.close();
  }
}

async function cover(browser, origin) {
  const t = await client(browser, origin, cards => { cards[0].thumbnail_url = ''; });
  const m = await until(t, x => x.video && x.video.wide && x.video.seen === 1);
  ok(m.video && m.video.wide && m.video.paused && m.video.ready >= 2 && m.video.seen === 1, `a video without a cover shows its first picture, at rest (${JSON.stringify(m.video)})`);
  ok(m.video && m.video.preload === 'metadata', 'and only its beginning is asked for');
  await press(t, '.svp-rvp'); const run = await until(t, x => x.video && !x.video.paused);
  ok(run.video && !run.video.paused && run.video.preload === 'auto', `one tap plays it (${JSON.stringify(run.video)})`);
  await sleep(600);
  const over = await t.page.evaluate(q => { const c = document.querySelector(q), box = s => c.querySelector(s).getBoundingClientRect(), bar = box('.svp-scrub'), on = box('[data-r=on]'); return { bar: [bar.top, bar.bottom, bar.height].map(Math.round), on: [on.top, on.bottom].map(Math.round) }; }, CARD);
  ok(over.bar[2] > 20 && over.on[1] <= over.bar[0], `the arrow is over its time bar, not on it (${JSON.stringify(over)})`);
  await press(t, '[data-r=on]'); await until(t, x => x.id !== m.id); await sleep(900);
  ok(!(await seen(t)).video, 'a post with a cover asks for no video by itself');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

async function month(browser, origin) {
  const t = await client(browser, origin, cards => { for (const k of ['video', 'graphic', 'caption']) cards[1][k + '_status'] = 'Approved'; cards[1].status = 'Approved'; });
  const marks = () => t.page.evaluate(() => [...document.querySelectorAll('#svp .svp-c-mons > :not(.is-side) .is-ask')].map(b => b.dataset.day + (/waiting for you/.test(b.getAttribute('aria-label')) ? '' : ' (not said)') + (parseFloat(getComputedStyle(b, '::after').width) > 5 ? '' : ' (not seen)')).join());
  await t.page.locator('#svp .svp-c-bar button').last().tap(); await sleep(600);
  await t.page.evaluate(() => { calState.monthCursor = '2026-10-01'; }); await t.page.locator('#svp .svp-c-cal [data-view=month]').tap(); await sleep(1000);
  const before = await marks();
  ok(before === '2026-10-23,2026-10-28', `Month marks the days that wait for them, and no other (${before})`);
  await t.page.evaluate(() => { for (const k of ['video', 'graphic', 'caption']) calState.posts.find(p => p.id === 'rs1')[k + '_status'] = 'Approved'; svpCPaint(); }).catch(() => {});
  ok(await marks() === '2026-10-28', `the mark goes with the answer (${await marks()})`);
  // A post opened from the calendar, on a part they have answered already: what still waits comes before a message.
  await t.page.evaluate(() => { calState.posts.find(p => p.id === 'rs1').caption_status = 'Client Approval'; svpCOpen('rs1', 'graphic'); }); await sleep(900);
  const offers = await t.page.evaluate(() => [...document.querySelectorAll('#svp .svp-rvc')].filter(c => c.dataset.id === 'rs1' && c.dataset.part === 'graphic').map(c => c.querySelector('.svp-main1')?.textContent).join());
  ok(offers === 'Next: caption', `an opened post leads to the part that still waits (${offers})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

// An iPhone at its largest ordinary text size: its system letters are 23px instead of 17.
async function letters(browser, origin) {
  const t = await client(browser, origin, null, () => {
    const can = CSS.supports.bind(CSS), css = window.getComputedStyle.bind(window);
    CSS.supports = (...a) => a[1] === '-apple-system-body' || can(...a);
    window.getComputedStyle = (el, p) => el === document.documentElement && !document.body ? { fontSize: '23px' } : css(el, p);
  });
  const m = await t.page.evaluate(q => {
    const c = document.querySelector(q), out = [];
    for (const e of c.querySelectorAll('button, h2, small, span')) { const r = e.getBoundingClientRect(); if (r.width && !e.closest('[hidden]') && (r.right > innerWidth + 1 || r.left < -1)) out.push(e.className + ' ' + e.textContent.slice(0, 20)); }
    for (const b of c.querySelectorAll('.svp-pair button')) if (b.scrollHeight > b.clientHeight + 2 || b.scrollWidth > b.clientWidth + 2) out.push('too tight: ' + b.textContent);
    return { set: document.documentElement.style.getPropertyValue('--svp-text'), big: document.documentElement.classList.contains('svp-big'), out };
  }, CARD);
  ok(m.set === '135%' && m.big, 'a phone set to larger text gets larger letters (' + m.set + ')');
  ok(!m.out.length, 'and everything still fits the screen and its button (' + m.out.join(', ') + ')');
  await t.ctx.close();
}

// The list his phone kept is older than the one on the server: the first post of the kept one was answered since.
async function kept(browser, origin) {
  const t = await open(browser, origin, { stage: 'kasper', staff: STAFF, linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  t.page.setDefaultTimeout(10000);
  await t.page.addInitScript(() => { try { localStorage.setItem('sv-phone-ui', 'new'); } catch (e) {} });
  const enter = async () => {
    await t.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
    await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
    await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([name]); } catch (e) {} navTo('kasper'); }, CLIENT);
  };
  const on = () => t.page.evaluate(q => document.querySelector(q)?.dataset.id || '', CARD.trim());
  await enter();
  await t.page.waitForFunction(q => document.querySelector(q), CARD + '.svp-pair button', { timeout: 30000 });
  await sleep(1500);
  const was = await on(), row = t.state.cards.find(c => c.id === was);
  for (const k of ['video', 'graphic', 'caption']) row[k + '_status'] = 'Approved';
  row.status = 'Approved';
  await t.page.evaluate(() => sessionStorage.clear());      // a later day: no place to come back to
  await t.ctx.route('**/rest/v1/calendar_posts*', async route => { await sleep(2500); await route.fallback(); });
  await enter(); await sleep(900);
  ok(!await on(), `nothing opens on the kept list while the fresh one is being read (${await on()})`);
  await t.page.waitForFunction(q => document.querySelector(q), CARD + '.svp-pair button', { timeout: 30000 });
  await sleep(800);
  const now = await on(), m = await seen(t);
  ok(now && now !== was && !/not waiting/.test(m.say), `the review opens on a post that still waits (${was} then ${now}, "${m.say}")`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

async function queue(browser, origin) {
  const t = await open(browser, origin, { stage: 'kasper', staff: STAFF, linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  t.page.setDefaultTimeout(10000);
  await t.page.addInitScript(() => { try { localStorage.setItem('sv-phone-ui', 'new'); } catch (e) {} });
  await t.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
  await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([name]); } catch (e) {} navTo('kasper'); }, CLIENT);
  // The review opens by itself on the first post; Back is the list.
  await t.page.waitForFunction(() => document.querySelector('#svp .svp-rvc:not([inert]) .svp-pair'), null, { timeout: 30000 });
  await sleep(800);
  await t.page.goBack();
  await t.page.waitForFunction(() => !document.querySelector('#svp .svp-rv') && document.querySelector('#svp .svp-krow'), null, { timeout: 30000 });
  await sleep(500);
  // Two clients, one post after the other, and a ping on the last one.
  const m = await t.page.evaluate(async () => {
    const K = 'Kasper Approval', it = (id, client, ping) => ({ client, slug: 'x', post: { ..._svpK.now.waiting.concat(_svpK.now.urgent)[0].post, id, name: 'Post ' + id, status: K, video_status: K, video_status_at: '2026-10-12T10:00:00.000Z',
      ...(ping ? { kasper_urgent_comp: 'video', kasper_urgent_by: 'Nora Vale', kasper_urgent_pinged_at: '2026-10-12T11:00:00.000Z', kasper_urgent_status_at: '2026-10-12T10:00:00.000Z' } : {}) } });
    const all = [it('q5', 'Maple', true), it('q1', 'Maple'), it('q2', 'Harbor'), it('q3', 'Maple'), it('q4', 'Harbor')];
    _kasperState.items = all; _svpK.now = { ..._svpK.now, urgent: all.slice(0, 1), waiting: all.slice(1), tweaks: [] }; _svpKPaint();
    const rows = [...document.querySelectorAll('.svp-krow')].map(r => r.dataset.id).join(), heads = [...document.querySelectorAll('.svp-kbox h2')].map(h => h.innerText).join('/');
    svpSearch(); await new Promise(r => setTimeout(r, 400));
    const box = document.querySelector('.svp-find input'); box.value = 'harbor q4'; box.oninput(); await new Promise(r => setTimeout(r, 300));
    const found = [...document.querySelectorAll('.svp-found .svp-hit')].map(r => r.dataset.k).join();
    document.querySelector('.svp-found .svp-hit')?.click(); await new Promise(r => setTimeout(r, 1200));
    const at = _svpK.rv?.id, order = []; _svpK.rv?.go('q5');
    for (let i = 0; i < 5; i++) { await new Promise(r => setTimeout(r, 700)); order.push(_svpK.rv?.id); _svpK.rv?.next(); }
    return { rows, heads, found, at, order: order.join() };
  });
  ok(m.rows === 'q5,q1,q3,q2,q4' && m.heads === 'Pinged/Maple/Harbor', `the list has the pinged post first, then client by client (${m.rows}, ${m.heads})`);
  ok(m.order === m.rows, `and the review goes through it in that order (${m.order})`);
  ok(m.found === 'q4' && m.at === 'q4', `search on the review page finds a waiting post by its client and name, and opens it (${m.found}, ${m.at})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

// A read of the one card that comes back empty does not mean the team removed the post: today's page sends the answer.
async function unread(browser, origin) {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  let asked = 0;
  const t = await client(browser, origin, null, null, page => page.route(/\/rest\/v1\/calendar_posts\?select=status,[a-z_,]+&client=eq\.[^&]+&id=eq\./, r => {
    if (r.request().method() !== 'GET') return r.fallback();
    asked++;
    return r.fulfill({ headers: cors, contentType: 'application/json', body: '[]' });
  }));
  const id = (await seen(t)).id, row = () => t.state.cards.find(c => c.id === id);
  await press(t, '[data-r=no]'); await sleep(900);
  await t.page.locator('.svp-askc textarea').fill('Please shorten the start.'); await t.page.locator('.svp-askc .svp-main1').tap(); await sleep(3500);
  ok(asked > 0, 'the card was read before the change they asked for went, and came back empty');
  ok(row().video_status === 'Tweaks Needed', `their change is still sent (${row().video_status})`);
  ok(!/no longer on your calendar/i.test(await t.page.evaluate(() => document.body.innerText)), 'and the post is not said to be gone');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

(async () => {
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await playwright[process.env.PHONE_NEW_ENGINE || 'chromium'].launch();
  try { for (const part of [answers, words, extras, extrasLate, carousel, cover, month, letters, queue, kept, unread].filter(f => !process.env.ONLY || process.env.ONLY.split(',').includes(f.name))) await part(browser, origin); } finally { await browser.close(); server.close(); }
  console.log(failures.length ? `\n${failures.length} of ${checks} failed` : `\nall ${checks} checks passed`);
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
