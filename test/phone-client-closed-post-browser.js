'use strict';
/*
 * THE CLIENT'S NEXT LOOK (?phone=next), ON A POST THE TEAM HAS SINCE SCHEDULED, POSTED OR REMOVED.
 * Their page has not heard of it. Whatever they press, no status of the post moves and the page says it plainly; words they
 * wrote reach the team as a message. Live and held without internet.
 * Real browser, fully offline, the shared mocked backend (one fictional client). ONLY=name,name runs some of them.
 * Run: node test/phone-client-closed-post-browser.js
 */
const playwright = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { open, sleep, CLIENT, TOKEN } = require('./fixtures/review-stage-fixture.js');

const failures = [];
let checks = 0;
function ok(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

const CARD = '#svp .svp-rv.is-post .svp-rvc:not([inert]) ';
const PARTS = ['status', 'video_status', 'graphic_status', 'caption_status'];
const row = t => t.state.cards.find(c => c.id === 'rs1');
const signs = t => PARTS.map(k => row(t)[k]).join('/');
const notes = t => ['video', 'graphic', 'caption'].map(k => String(row(t)[k + '_tweaks'] || '')).join(' ');
// Every sentence that came up, also the ones that had gone again by the end.
const said = t => t.page.evaluate(() => (window.__said || []).join(' | '));
async function settles(fn, ms = 9000) { for (const end = Date.now() + ms; ;) { if (await fn()) return true; if (Date.now() > end) return false; await sleep(150); } }
const hears = (t, re, ms) => settles(async () => re.test(await said(t)), ms);

async function client(browser, origin, change, home) {
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  if (change) change(t.state.cards);
  t.page.setDefaultTimeout(10000);
  await t.page.addInitScript(() => {
    window.__said = [];
    setInterval(() => {
      for (const n of document.querySelectorAll('#confirmOverlay.active, .svp-sheet, .sv-toast, .svp-rvw:not([hidden]), .svp-c-off:not([hidden]), .svp-write p:not([hidden]), [role=status]:not([hidden])')) {
        const s = n.innerText.replace(/\s+/g, ' ').trim();
        if (s && !window.__said.includes(s)) window.__said.push(s);
      }
    }, 100);
  });
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN, phone: 'next' }), { waitUntil: 'domcontentloaded' });
  await t.page.locator(home ? '#svp .svp-c-bar [data-c-go=calendar]' : '#svp .svp-c-card[data-id="rs1"] .svp-main1').waitFor({ timeout: 30000 });
  if (home) { await sleep(1200); return t; }
  await t.page.locator('#svp .svp-c-card[data-id="rs1"] .svp-main1').tap();
  await t.page.locator(CARD + '[data-r=yes]').waitFor();
  await sleep(1400);
  const play = t.page.locator(CARD + '.svp-rvp'), more = t.page.locator(CARD + '.svp-rvmore');
  if (await play.isVisible()) { await play.tap(); await sleep(5800); // past the first seconds: else it asks "only seen the start"
    await t.page.evaluate(q => document.querySelector(q + 'video')?.pause(), CARD); await sleep(400); }
  if (await more.isVisible() && await more.innerText() === 'more') { await more.tap(); await sleep(400); await t.page.evaluate(q => { const n = document.querySelector(q + '.svp-rvct'); n.scrollTop = n.scrollHeight; }, CARD); await sleep(300); }
  return t;
}
// The team, on their own computer: the client's page is not told.
const team = (t, how) => { for (const k of how === 'Archived' ? ['status'] : PARTS) row(t)[k] = how; row(t).updated_at = new Date().toISOString(); };
const approve = t => t.page.locator(CARD + '[data-r=yes]').tap();
async function ask(t) {
  await t.page.locator(CARD + '[data-r=no]').tap(); await sleep(700);
  const about = t.page.locator('.svp-askc [data-about=video]');
  if (await about.count()) await about.tap();
  await t.page.locator('.svp-askc textarea').fill('Please shorten the start.');
  await t.page.locator('.svp-askc .svp-main1').tap();
}
async function caption(t) {
  await t.page.locator(CARD + '.svp-c-pen').tap(); await sleep(700);
  await t.page.locator('.svp-write textarea').fill('My own new words.');
  await t.page.locator('.svp-write .svp-main1').tap();
}
async function remove(t) {
  await t.page.locator(CARD + '[data-r=more]').tap(); await sleep(700);
  await t.page.locator('[data-a=scrap]').tap(); await sleep(1500);
  const yes = t.page.getByRole('button', { name: /^Yes/ }).last();
  if (await yes.isVisible().catch(() => false)) await yes.tap();
}
async function message(t) {
  await t.page.locator(CARD + '[data-r=more]').tap(); await sleep(700);
  await t.page.locator('[data-a=msg]').tap(); await sleep(900);
  await t.page.locator('.svp-c-talk textarea').fill('Love the music on this.');
  await t.page.locator('.svp-c-box .svp-main1').tap();
}

// One press on a page that has not heard: the status stays, and this is what they read.
async function press(browser, origin, how, act, want, words) {
  const t = await client(browser, origin);
  team(t, how);
  const was = signs(t);
  await act(t);
  const heard = await hears(t, want);
  await sleep(2500);
  ok(signs(t) === was, `${how}, ${act.name}: nothing of the post moves (${signs(t)})`);
  ok(heard, `${how}, ${act.name}: and it says so plainly (${(await said(t)).slice(0, 300)})`);
  ok(!/changed while your approval|saved and approved|Please look at it again/.test(await said(t)), `${how}, ${act.name}: nothing else is claimed`);
  if (words) ok(await settles(() => words.test(notes(t))), `${how}, ${act.name}: their words reach the team as a message`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
const approveposted = (b, o) => press(b, o, 'Posted', approve, /already posted\. Nothing was changed/);
const approvescheduled = (b, o) => press(b, o, 'Scheduled', approve, /already scheduled\. Nothing was changed/);
const approveremoved = (b, o) => press(b, o, 'Archived', approve, /took this post off your calendar, so this was not sent/);
const askscheduled = (b, o) => press(b, o, 'Scheduled', ask, /already scheduled\. Your words went to your team as a message/, /shorten the start/);
const askremoved = (b, o) => press(b, o, 'Archived', ask, /took this post off your calendar, so this was not sent/);
const captionposted = (b, o) => press(b, o, 'Posted', caption, /already posted\. Your words went to your team as a message/, /My own new words/);
const captionremoved = (b, o) => press(b, o, 'Archived', caption, /took this post off your calendar, so this was not sent/);
const removescheduled = (b, o) => press(b, o, 'Scheduled', remove, /already scheduled, so it was not removed/);
const removeremoved = (b, o) => press(b, o, 'Archived', remove, /already took this post off your calendar/);
const messageremoved = (b, o) => press(b, o, 'Archived', message, /they may not see this message/);

// The same for an answer that waited for the internet while the team scheduled the post.
async function held(browser, origin, act, want, words) {
  const t = await client(browser, origin);
  t.state.writeOffline = true;
  await act(t); await sleep(2500);
  team(t, 'Scheduled');
  const was = signs(t);
  t.state.writeOffline = false;
  await t.page.evaluate(() => dispatchEvent(new Event('online')));
  const heard = await hears(t, want, 30000);
  await sleep(2500);
  ok(signs(t) === was, `held ${act.name}: nothing of the post moves (${signs(t)})`);
  ok(heard, `held ${act.name}: and it says so plainly (${(await said(t)).slice(-300)})`);
  ok(!/changed while your approval|Your team made changes before your answer/.test(await said(t)), `held ${act.name}: in the calm words`);
  if (words) ok(await settles(() => words.test(notes(t))), `held ${act.name}: their words reach the team as a message`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
const heldapprove = (b, o) => held(b, o, approve, /already scheduled .*Nothing was changed/);
const heldask = (b, o) => held(b, o, ask, /already scheduled .*Your words went to your team as a message/, /shorten the start/);

// A caption they changed on a part already approved, from the calendar, held without internet while the team scheduled the post.
async function heldwords(browser, origin, how, want) {
  const t = await client(browser, origin, cards => { cards.push({ id: 'p_cal_settings', client: cards[0].client, caption: JSON.stringify({ collab_mode: true }) }); const c = cards.find(x => x.id === 'rs1'); for (const k of PARTS) c[k] = 'Approved'; c.scheduled_date = '2026-10-23'; }, true);
  await t.page.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(1500);
  await t.page.locator('#svp .svp-c-row[data-id="rs1"]').first().tap(); await sleep(2000);
  const was = row(t).caption;
  t.state.writeOffline = true;
  await t.page.locator('#svp .svp-c-pen:visible').first().tap(); await sleep(700);
  await t.page.locator('.svp-write textarea').fill('My own new words.');
  await t.page.locator('.svp-write .svp-main1').tap(); await sleep(3000);
  team(t, how);
  t.state.writeOffline = false;
  await t.page.evaluate(() => dispatchEvent(new Event('online')));
  const heard = await hears(t, want, 30000);
  await sleep(3000);
  ok(row(t).caption === was && row(t).status === how, `held caption, ${how}: the post keeps its words (${row(t).status} / ${row(t).caption.slice(0, 30)})`);
  ok(heard, `held caption, ${how}: and it says so plainly (${(await said(t)).slice(-300)})`);
  if (how !== 'Archived') ok(await settles(() => /My own new words/.test(notes(t))), `held caption, ${how}: their words reach the team as a message`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
const heldwordsscheduled = (b, o) => heldwords(b, o, 'Scheduled', /already scheduled\. Your words went to your team as a message/);
const heldwordsremoved = (b, o) => heldwords(b, o, 'Archived', /Your caption was not sent .*My own new words/);

(async () => {
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port;
  const engine = process.env.PHONE_NEW_ENGINE === 'webkit' ? 'webkit' : 'chromium';
  const browser = await playwright[engine].launch();
  try {
    for (const run of [approveposted, approvescheduled, approveremoved, askscheduled, askremoved, captionposted, captionremoved, removescheduled, removeremoved, messageremoved, heldapprove, heldask, heldwordsscheduled, heldwordsremoved].filter(f => !process.env.ONLY || process.env.ONLY.split(',').includes(f.name))) {
      console.log('— ' + run.name);
      await run(browser, origin).catch(e => ok(false, run.name + ' stopped: ' + String(e.message).split('\n')[0]));
    }
  } finally { await browser.close(); server.close(); }
  console.log(failures.length ? `\n${failures.length} of ${checks} failed` : `\nphone-client-closed-post-browser: OK (${checks} checks)`);
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
