'use strict';
/*
 * THE CLIENT'S PHONE PAGE, THE NEXT LOOK (?phone=next, a preview; src/index 455 'post' and 470).
 *   - it is off unless a browser asked for it, and ?phone=new puts it away again;
 *   - the first screen lists what waits, with no internal status words and never "Loading";
 *   - one Approve answers the video, the cover picture and the caption, and says so once;
 *   - nothing is approved unseen: words the team changed meanwhile are shown first;
 *   - a change is about the part they choose, the others still wait, and words typed for one are never sent about another;
 *   - without internet every part of one Approve is kept on the phone and sent by itself;
 *   - the calendar opens on the month with a post that waits, and lists what waits under it.
 * Real browser, fully offline, the shared mocked backend (one fictional client). PHONE_NEW_ENGINE=webkit runs it in WebKit.
 * Run: node test/phone-client-next-browser.js
 */
const playwright = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { open, sleep, readAgain, CLIENT, TOKEN } = require('./fixtures/review-stage-fixture.js');
const { clientTrials } = require('./helpers/client-trials-lib.js');

const failures = [];
let checks = 0;
function ok(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

async function client(browser, origin, change, query = 'next', first) {
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  if (change) change(t.state.cards);
  t.page.setDefaultTimeout(10000);
  t.link = origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN });
  if (query !== 'next') await t.page.addInitScript(() => { try { localStorage.setItem('sv-phone-ui', 'new'); } catch (e) {} });
  await t.page.goto(t.link + (query ? '&phone=' + query : ''), { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(q => document.querySelector(q), first || (query === 'next' ? '#svp .svp-c-card' : '#svp .svp-rvc:not([inert]) .svp-pair button'), { timeout: 30000 });
  await sleep(1200);
  return t;
}
const CARD = '#svp .svp-rv.is-post .svp-rvc:not([inert]) ';
const seen = t => t.page.evaluate(q => {
  const c = document.querySelector(q);
  if (!c) return { id: '', buttons: '', say: '', words: '' };
  const n = c.querySelector('.svp-rvw:not([hidden])');
  return { id: c.dataset.id, part: c.dataset.part, say: n ? n.textContent : '', words: c.querySelector('.svp-rvct').innerText.replace(/\s+/g, ' '), buttons: [...c.querySelectorAll('.svp-pair button')].map(b => b.textContent).join('/') };
}, CARD);
async function until(t, wanted, ms = 6000) { for (const end = Date.now() + ms; ;) { const m = await seen(t); if (wanted(m) || Date.now() > end) return m; await sleep(60); } }
const press = (t, sel) => t.page.locator(CARD + sel).tap();
// What a client does with a post before answering: watches the video past its start (at four times the speed) and reads the
// whole caption.
// Their video has played past its start (at four times the speed), so approving it is not asked about.
const past = async page => { const rate = r => page.evaluate(([q, r]) => { const v = document.querySelector(q + 'video'); if (v) v.playbackRate = r; }, [CARD, r]); await sleep(500); await rate(4); await sleep(1600); await rate(1); await sleep(200); };      // (WebKit here starts a film again if it is paused the instant its speed changes)
const toEnd = async t => { await t.page.evaluate(q => { const n = document.querySelector(q + '.svp-rvct'); n.scrollTop = n.scrollHeight; }, CARD); await sleep(300); };
async function watched(t) {
  const play = t.page.locator(CARD + '.svp-rvp'), more = t.page.locator(CARD + '.svp-rvmore');
  if (await play.isVisible()) { await play.tap(); await past(t.page); await t.page.evaluate(q => document.querySelector(q + 'video')?.pause(), CARD); await sleep(400); }
  if (await more.isVisible() && await more.innerText() === 'more') { await more.tap(); await sleep(400); await toEnd(t); }
}
const opened = async (t, id) => { await t.page.locator(`#svp .svp-c-card[data-id="${id}"] .svp-main1`).tap(); await until(t, x => x.id === id); await sleep(1400); };
const watch = async (t, id) => { await opened(t, id); await watched(t); };
const row = (t, id) => t.state.cards.find(c => c.id === id);
const signs = (t, id) => ['video', 'graphic', 'caption'].map(k => row(t, id)[k + '_status']).join('/');
async function settles(fn, ms = 8000) { for (const end = Date.now() + ms; !fn() && Date.now() < end;) await sleep(120); return fn(); }
const body = t => t.page.evaluate(() => document.body.innerText);
const toasts = t => t.page.evaluate(() => [...document.querySelectorAll('.sv-toast')].map(n => n.innerText.replace(/\s+/g, ' ')).join(' | '));

async function choice(browser, origin) {
  let t = await client(browser, origin, null, '');
  ok(!await t.page.locator('#svp .svp-c-card').count() && await t.page.locator('#svp .svp-rv.is-card').count() === 1, 'without asking for it, the page is the one clients have today');
  await t.ctx.close();
  t = await client(browser, origin);
  ok(!/phone=/.test(t.page.url()), `the key leaves the address (${t.page.url()})`);
  await t.page.goto(t.link + '&phone=new', { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => document.querySelector('#svp .svp-rvc:not([inert]) .svp-pair button'), null, { timeout: 30000 });
  ok(!await t.page.locator('#svp .svp-c-card').count() && !await t.page.evaluate(() => document.documentElement.classList.contains('sv-client-next')), '?phone=new puts the next look away');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

// Nothing of the next look reaches anyone who did not ask for it: not a computer that once did, and not today's phone page,
// which remembers nothing it did not before.
async function todaysame(browser, origin) {
  const t = await client(browser, origin);
  const next = () => t.page.evaluate(() => document.documentElement.classList.contains('sv-client-next'));
  await t.page.setViewportSize({ width: 1280, height: 800 }); await sleep(900);
  ok(!await next(), 'a window made wide drops the next look\'s switch');
  await t.page.reload({ waitUntil: 'domcontentloaded' }); await sleep(3000);
  ok(!await next(), 'and a computer that once opened ?phone=next never has it');
  await t.page.setViewportSize({ width: 390, height: 664 }); await sleep(900);
  await t.page.goto(t.link + '&phone=new', { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => document.querySelector('#svp .svp-rvc:not([inert]) .svp-pair button'), null, { timeout: 30000 }); await sleep(1500);
  await t.page.evaluate(() => { sessionStorage.removeItem('sv-phone-client-seen'); localStorage.removeItem('sv-client-undo-pending-v1'); });
  const answered = () => t.state.cards.some(c => [c.video_status, c.graphic_status, c.caption_status].includes('Approved'));
  await t.page.locator('#svp .svp-rvc:not([inert]) .svp-rvp').tap(); await sleep(2500);
  await t.page.locator('#svp .svp-rvc:not([inert]) .svp-pair .svp-main1').tap();
  await settles(answered);
  const said = answered();
  await t.page.locator('.sv-toast button, #svp .svp-rvw [data-r=act]').first().tap().catch(() => {}); await sleep(2500);
  const kept = await t.page.evaluate(() => [sessionStorage.getItem('sv-phone-client-seen'), localStorage.getItem('sv-client-undo-pending-v1')]);
  ok(said && !kept[0] && !kept[1], `today's phone page plays, approves and takes back, and remembers nothing new (${said} ${!answered()} ${kept.join(' / ')})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
async function approve(browser, origin) {
  const t = await client(browser, origin);
  const home = await body(t);
  ok(/7 posts are waiting for you/.test(home) && /Watch and approve/.test(home), 'the first screen says how many wait, with one clear button');
  ok(!/Loading|Approval|Tweaks|In Progress|Kasper|SMM/.test(home), `and no internal status word (${(home.match(/Loading|Approval|Tweaks|In Progress|Kasper|SMM/) || [''])[0]})`);
  await watch(t, 'rs1');
  let m = await seen(t);
  ok(m.buttons === 'Ask for a change/Approve the video, cover and caption' && /Most people decide/.test(m.words), `the caption and two buttons are on the screen (${m.buttons})`);
  await press(t, '[data-r=yes]');
  await settles(() => signs(t, 'rs1') === 'Approved/Approved/Approved');
  ok(signs(t, 'rs1') === 'Approved/Approved/Approved', `one Approve answers video, cover picture and caption (${signs(t, 'rs1')})`);
  m = await until(t, x => x.id === 'rs2');
  ok(m.id === 'rs2', `and the next post comes (${m.id})`);
  await sleep(600);
  const told = await toasts(t);
  ok((told.match(/Approved/g) || []).length === 1 && /Undo/.test(told), `said once, with Undo (${told})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

async function unseen(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  Object.assign(row(t, 'rs1'), { caption: 'The team rewrote this a moment ago.', updated_at: new Date().toISOString() });
  await sleep(1500); await press(t, '[data-r=yes]'); await sleep(3000);
  ok(row(t, 'rs1').caption_status !== 'Approved', `words changed meanwhile are not approved unread (${signs(t, 'rs1')})`);
  const m = await seen(t);
  ok(m.id === 'rs1' && /The team rewrote this/.test(m.words), `and the new words come on screen (${m.words})`);
  const told = await toasts(t);
  ok(signs(t, 'rs1') === 'Approved/Approved/Client Approval', `only the caption is held back (${signs(t, 'rs1')})`);
  ok(/caption/i.test(m.say) && !/try again/i.test(m.say) && /Video and cover approved/.test(told), `and it says which was taken and which was not (${m.say} | ${told})`);
  await sleep(1200); await press(t, '[data-r=yes]');
  await settles(() => row(t, 'rs1').caption_status === 'Approved');
  ok(row(t, 'rs1').caption_status === 'Approved', `read, they are approved with one more tap (${signs(t, 'rs1')})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

async function change(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  await press(t, '[data-r=no]'); await sleep(700);
  const box = t.page.locator('.svp-askc'), words = box.locator('textarea');
  ok((await box.locator('[data-about]').allInnerTexts()).join('/') === 'Video/Cover/Caption', 'one box, with a choice of what it is about');
  await words.fill('Words about the video');
  await box.locator('[data-about=caption]').tap();
  ok(await words.inputValue() === '', 'words typed for the video do not follow to the caption');
  await words.fill('Please shorten the caption');
  await box.locator('[data-about=video]').tap();
  ok(await words.inputValue() === 'Words about the video', 'and are still there for the video');
  await box.locator('[data-about=caption]').tap();
  await box.locator('.svp-main1').tap();
  await settles(() => row(t, 'rs1').caption_status === 'Tweaks Needed');
  const sent = JSON.stringify([t.state.upserts, t.state.gateway]);
  ok(row(t, 'rs1').caption_status === 'Tweaks Needed' && /Please shorten the caption/.test(sent) && !/Words about the video/.test(sent), `only the words about the caption are sent (${signs(t, 'rs1')})`);
  await sleep(1500);
  const m = await seen(t);
  ok(m.id === 'rs1' && m.buttons === 'Ask for a change/Approve the video and cover' && /change to the caption/.test(m.say) && /still wait/.test(m.say), `the post stays, and says what still waits (${m.say} | ${m.buttons})`);
  // The words for the video were typed and never sent: asked about before the video is approved over them.
  await press(t, '[data-r=yes]'); await sleep(900);
  const ask = t.page.locator('.svp-sheet:not([data-gone])');
  ok(await ask.count() === 1 && /Words about the video/.test(await ask.innerText()) && row(t, 'rs1').video_status === 'Client Approval', 'the words never sent are asked about first');
  await ask.locator('.svp-main2').tap();
  await settles(() => signs(t, 'rs1') === 'Approved/Approved/Tweaks Needed');
  ok(signs(t, 'rs1') === 'Approved/Approved/Tweaks Needed', `Approve the rest leaves the change standing (${signs(t, 'rs1')})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

async function offline(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  t.state.writeOffline = true;
  await press(t, '[data-r=yes]'); await sleep(2500);
  const kept = await t.page.evaluate(() => Object.keys(localStorage).map(k => localStorage.getItem(k)).filter(v => /"kind":"approve"/.test(v)).join(''));
  ok(['video', 'graphic', 'caption'].every(k => kept.includes('"comp":"' + k + '"')) && row(t, 'rs1').caption_status !== 'Approved', 'without internet all three answers are written down on the phone');
  t.state.writeOffline = false;
  await t.page.evaluate(() => dispatchEvent(new Event('online')));
  await settles(() => signs(t, 'rs1') === 'Approved/Approved/Approved', 25000);
  ok(signs(t, 'rs1') === 'Approved/Approved/Approved', `and go by themselves when it is back (${signs(t, 'rs1')})`);
  await t.ctx.close();
}

async function calendar(browser, origin) {
  const t = await client(browser, origin);
  await t.page.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(1500);
  const text = await body(t);
  ok(/October/.test(text) && /Waiting for you/.test(text), 'the calendar opens on the month of what waits, and lists it');
  ok(!await t.page.locator('#svp .svp-c-cal .svp-tabs').isVisible(), 'without the List and Month tabs');
  ok(await t.page.locator('#svp .svp-c-row[data-c=watch]').count() === 7, 'all seven are there, also the November ones');
  await t.page.locator('#svp .svp-c-row[data-id=rs3]').tap();
  const m = await until(t, x => x.id === 'rs3');
  ok(m.id === 'rs3' && m.buttons === 'Ask for a change/Approve the video, cover and caption', `a tap opens that post to answer (${m.id} ${m.buttons})`);
  await sleep(600);
  await t.page.locator('#svp .svp-rv.is-post > .svp-rb').tap(); await sleep(900);
  ok(!await t.page.locator('#svp .svp-rv.is-post').count() && await t.page.locator('#svp .svp-c-cal').isVisible(), 'and Back is the calendar again');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

// A refusal that arrives late: after the next post is on screen, or after the last one was answered.
async function refused(browser, origin) {
  let t = await client(browser, origin);
  await watch(t, 'rs1');
  Object.assign(t.state, { writeDelay: 2500, writeRefuse: 1 });
  await press(t, '[data-r=yes]');
  await until(t, x => x.id === 'rs2');
  await t.page.waitForSelector('.sv-toast button:has-text("Show")', { timeout: 20000 });
  await t.page.locator('.sv-toast button:has-text("Show")').tap(); await sleep(900);
  let m = await seen(t);
  ok(m.id === 'rs1' && m.say && !/approved/i.test(m.say), `"Show" goes to the refused post and says what happened (${m.id} | ${m.say})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();

  t = await client(browser, origin, cards => cards.splice(1));
  await watch(t, 'rs1');
  Object.assign(t.state, { writeDelay: 2500, writeRefuse: 1 });
  await press(t, '[data-r=yes]');
  const stays = await t.page.waitForFunction(() => /Your answer is on its way/.test(document.querySelector('#svp .svp-rv.is-post.is-end')?.innerText || ''), null, { timeout: 5000 }).then(() => true, () => false);
  ok(stays, 'after the last answer the screen stays while it is on its way');
  m = await until(t, x => x.id === 'rs1' && /not saved/i.test(x.say), 20000);
  ok(m.id === 'rs1' && /not saved/i.test(m.say), `and a refusal brings that post back with the reason (${m.id} | ${m.say})`);
  t.state.writeDelay = 0;
  await sleep(1500); await press(t, '[data-r=yes]');
  await settles(() => signs(t, 'rs1') === 'Approved/Approved/Approved');
  await t.page.waitForFunction(() => !document.querySelector('#svp .svp-rv.is-post'), null, { timeout: 15000 }).catch(() => {});
  ok(!await t.page.locator('#svp .svp-rv.is-post').count() && /That's everything/.test(await body(t)), `taken, the screen closes by itself (${signs(t, 'rs1')})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();

  // The same with nothing in the way, fast and slow.
  for (const writeDelay of [0, 2500]) {
    t = await client(browser, origin, cards => cards.splice(1));
    await watch(t, 'rs1');
    t.state.writeDelay = writeDelay;
    await press(t, '[data-r=yes]');
    await t.page.waitForFunction(() => !document.querySelector('#svp .svp-rv.is-post'), null, { timeout: 15000 }).catch(() => {});
    await sleep(1500);
    ok(signs(t, 'rs1') === 'Approved/Approved/Approved' && !await t.page.locator('#svp .svp-rv.is-post').count(), `the last approval closes the screen and it stays closed (${writeDelay} ms, ${signs(t, 'rs1')})`);
    await t.ctx.close();
  }
}

// Nothing is approved that was not there to be seen.
async function unshown(browser, origin) {
  let t = await client(browser, origin, cards => { cards[0].asset_url = 'https://www.youtube.com/watch?v=fixture0001'; });
  await watch(t, 'rs1');
  const swap = t.page.locator(CARD + '.svp-rvsw');
  ok(await swap.isVisible() && /See the cover$/m.test(await swap.innerText()), 'a video that only opens elsewhere leaves a button to the cover');
  await press(t, '[data-r=yes]'); await sleep(1500);
  let m = await seen(t);
  ok(row(t, 'rs1').graphic_status !== 'Approved' && m.part === 'graphic' && /Look at it, then/.test(m.say), `Approve shows the cover first (${signs(t, 'rs1')} | ${m.say})`);
  await press(t, '[data-r=yes]'); await sleep(1500);
  m = await seen(t);
  ok(row(t, 'rs1').video_status !== 'Approved' && m.part === 'video' && /open the video and watch it/.test(m.say), `nor before the video was opened (${signs(t, 'rs1')} | ${m.say})`);
  const [tab] = await Promise.all([t.ctx.waitForEvent('page').catch(() => null), press(t, '.svp-rvn button')]);
  await tab?.close(); await sleep(600);
  await press(t, '[data-r=yes]');
  await settles(() => signs(t, 'rs1') === 'Approved/Approved/Approved');
  ok(signs(t, 'rs1') === 'Approved/Approved/Approved', `opened, it is approved (${signs(t, 'rs1')})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();

  t = await client(browser, origin, cards => { cards[0].video_status = 'In Progress'; cards[0].status = 'In Progress'; });
  await watch(t, 'rs1');
  Object.assign(row(t, 'rs1'), { video_status: 'Client Approval', updated_at: new Date().toISOString() });
  await readAgain(t.page, 'client'); await sleep(200);
  await press(t, '[data-r=yes]'); await sleep(300);
  m = await seen(t);
  ok(row(t, 'rs1').video_status !== 'Approved' && /just arrived/.test(m.say), `a video that arrives while the post is open is not approved by the same press (${signs(t, 'rs1')} | ${m.say})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

async function words(browser, origin) {
  let t = await client(browser, origin, cards => { cards[0].video_status = 'Tweaks Needed'; });
  await watch(t, 'rs1');
  let m = await seen(t);
  ok(/Your team is making a change to the video/.test(m.say) && !/You asked/.test(m.say), `a change the team made itself is not said to be theirs (${m.say})`);
  await t.ctx.close();

  t = await client(browser, origin, cards => { cards[0].video_status = 'Approved'; cards[0].graphic_status = 'Approved'; });
  await watch(t, 'rs1');
  await press(t, '[data-r=no]'); await sleep(700);
  const title = await t.page.locator('.svp-askc .svp-sh').innerText();
  ok(/What should change/.test(title), `the box opens (${title.replace(/\s+/g, ' ')})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

// A link to one post opens it; so does a phone that loads the page again while it was open.
async function links(browser, origin) {
  const t = await client(browser, origin, null, 'next&post=rs3', '#svp .svp-rv.is-post');
  let m = await until(t, x => x.id === 'rs3');
  ok(m.id === 'rs3', `a link to a waiting post opens it (${m.id})`);
  await sleep(500);
  await t.page.reload({ waitUntil: 'domcontentloaded' });
  await t.page.waitForSelector('#svp .svp-rv.is-post', { timeout: 30000 }).catch(() => {});
  m = await until(t, x => x.id === 'rs3');
  ok(m.id === 'rs3', `and it opens again after the page loads again (${m.id})`);
  await sleep(600);
  await t.page.locator('#svp .svp-rv.is-post > .svp-rb').tap(); await sleep(900);
  await t.page.reload({ waitUntil: 'domcontentloaded' });
  await t.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(1500);
  ok(!await t.page.locator('#svp .svp-rv.is-post').count(), 'once closed, it stays closed');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

// What changes while the post is open, or right after the last answer.
async function meanwhile(browser, origin) {
  let t = await client(browser, origin);
  await watch(t, 'rs1');
  Object.assign(row(t, 'rs1'), { video_status: 'In Progress', status: 'In Progress', updated_at: new Date().toISOString() });
  await readAgain(t.page, 'client'); await sleep(200);
  await press(t, '[data-r=yes]'); await sleep(300);
  let m = await seen(t);
  ok(/video went back to your team/.test(m.say) && row(t, 'rs1').graphic_status !== 'Approved', `a video the team takes back is said, and the same press signs nothing (${signs(t, 'rs1')} | ${m.say})`);
  await sleep(1200); await press(t, '[data-r=yes]');
  await settles(() => signs(t, 'rs1') === 'In Progress/Approved/Approved');
  // The server can have it a moment before this page has heard so: "Sending" is still up then.
  const named = /Cover and caption approved|Caption and cover approved/;
  let said = await allText(t);
  for (const end = Date.now() + 6000; !named.test(said) && Date.now() < end;) { await sleep(100); said = await allText(t); }
  ok(named.test(said), `and the message names what was approved (${said})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();

  t = await client(browser, origin, cards => { cards[0].asset_url = 'https://www.youtube.com/watch?v=fixture0001'; });
  await watch(t, 'rs1');
  const swap = t.page.locator(CARD + '.svp-rvsw');
  await swap.tap(); await sleep(700); await swap.tap(); await sleep(400);
  Object.assign(row(t, 'rs1'), { thumbnail_url: row(t, 'rs1').thumbnail_url + '?v=2', updated_at: new Date().toISOString() });
  await readAgain(t.page, 'client'); await sleep(1400);
  await press(t, '[data-r=yes]'); await sleep(800);
  m = await seen(t);
  ok(row(t, 'rs1').graphic_status !== 'Approved' && m.part === 'graphic', `a cover replaced after it was looked at is shown again before it is approved (${signs(t, 'rs1')} | ${m.say})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();

  for (const writeDelay of [0, 3000]) {
    t = await client(browser, origin, cards => cards.splice(1));
    await watch(t, 'rs1');
    t.state.writeDelay = writeDelay;
    await press(t, '[data-r=yes]'); await sleep(450);
    await t.page.locator(CARD + '[data-r=no]').tap(); await sleep(4500);
    const box = t.page.locator('.svp-askc textarea');
    ok(await box.count() === 1 && await box.isVisible(), `a box opened just after the last Approve stays open (${writeDelay} ms)`);
    await box.fill('Please brighten the start.'); await t.page.locator('.svp-askc .svp-main1').tap();
    // Approved already, so the words go to the team as a message and the approval stands.
    const sent = () => JSON.stringify([t.state.upserts, t.state.gateway, t.state.cards]).includes('Please brighten the start.');
    await settles(sent);
    ok(sent(), `and what they send from it reaches the team (${signs(t, 'rs1')})`);
    ok(!t.errors.length, `no page errors (${t.errors})`);
    await t.ctx.close();
  }
}

// The calendar: the post that was open comes back after a reload, and "Coming up" belongs to this month.
async function month(browser, origin) {
  const t = await client(browser, origin);
  await t.page.locator('.svp-c-bar [data-c-go=calendar]').tap(); await sleep(900);
  await t.page.locator('#svp .svp-c-rows [data-c=watch]').first().tap();
  let m = await until(t, x => !!x.id);
  const id = m.id;
  await sleep(600);
  await t.page.reload({ waitUntil: 'domcontentloaded' });
  await t.page.waitForSelector('#svp .svp-rv.is-post', { timeout: 30000 }).catch(() => {});
  m = await until(t, x => x.id === id);
  ok(!!id && m.id === id, `opened on the calendar, it is open again after the page loads again (${id} ${m.id})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

// Rewriting the caption themselves, from the post screen.
async function rewrite(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  const pen = t.page.locator(CARD + '.svp-rvcap .svp-c-pen');
  ok(await pen.isVisible() && /Change the caption/.test(await pen.innerText()), 'the post screen offers to change the caption');
  const box = await pen.boundingBox();
  ok(box && box.height >= 32 && box.y + box.height < 664, `the button is on screen (${JSON.stringify(box)})`);
  await pen.tap(); await sleep(900);
  await t.page.locator('.svp-write textarea').fill('My own words for this one.');
  await t.page.locator('.svp-write .svp-main1').tap();
  await settles(() => row(t, 'rs1').caption === 'My own words for this one.' && row(t, 'rs1').caption_status === 'Approved');
  ok(row(t, 'rs1').caption === 'My own words for this one.' && row(t, 'rs1').caption_status === 'Approved' && row(t, 'rs1').video_status === 'Client Approval', `their words are saved and only the caption is approved (${signs(t, 'rs1')})`);
  await sleep(2500);
  const m = await seen(t);
  ok(m.id === 'rs1' && /My own words/.test(await t.page.locator(CARD + '.svp-rvct').innerText()), `they stay on the post, with their words (${m.id} | ${m.say})`);
  ok(!await pen.count(), 'approved, it cannot be rewritten from the review screen');
  ok(/caption is approved/i.test(m.say) && /Undo/.test(m.say), `and the approval can be undone while the rest still waits (${m.say})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

// A post that already went out keeps its caption, also for a client who may write captions.
async function went(browser, origin) {
  const t = await client(browser, origin, cards => Object.assign(cards[0], { status: 'Posted', video_status: 'Posted', graphic_status: 'Posted', caption_status: 'Posted' }));
  const may = await t.page.evaluate(() => { _calIsCollabOn = () => true; const was = calState.view; calState.view = 'month'; const yes = svpCMayWrite(svpPost('rs1')); calState.view = was; return yes; });      // as from the calendar
  ok(may === false, `a posted post's caption is not offered for rewriting (${may})`);
  await t.ctx.close();
}

// Without internet the last screen does not thank them; a change of theirs shows on home; no passed day for a new idea.
async function honest(browser, origin) {
  let t = await client(browser, origin, cards => cards.splice(1));
  await watch(t, 'rs1');
  await t.ctx.setOffline(true); t.state.writeOffline = true; await sleep(600);
  await press(t, '[data-r=yes]'); await sleep(4500);
  const end = await t.page.evaluate(() => document.querySelector('#svp .svp-c-over')?.innerText || document.querySelector('#svp').innerText);
  ok(/Not sent yet/.test(end) && /answers on one post are kept/.test(end) && !/thank you/.test(end), `offline, the finish says it is not sent (${end.replace(/\s+/g, ' ').slice(0, 200)})`);
  await t.ctx.close();

  t = await client(browser, origin, cards => Object.assign(cards[0], { comments: [], graphic_comments: [], caption_comments: [], video_tweaks: '[]', graphic_tweaks: '[]', caption_tweaks: '[]' }));
  await watch(t, 'rs1');
  await press(t, '[data-r=no]'); await sleep(700);
  await t.page.locator('.svp-askc [data-about=video]').tap();
  await t.page.locator('.svp-askc textarea').fill('Start faster.');
  await t.page.locator('.svp-askc .svp-main1').tap();
  await settles(() => row(t, 'rs1').video_status === 'Tweaks Needed'); await sleep(2500);
  await t.page.goto(t.link + '&phone=next', { waitUntil: 'domcontentloaded' }); await t.page.waitForSelector('#svp .svp-c-card'); await sleep(2500);
  const card = await t.page.locator('#svp .svp-c-card[data-id="rs1"]').innerText();
  ok(/You asked for a change to the video/.test(card), `home says what they asked for (${card.replace(/\s+/g, ' ')})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

// A slow or lost line: nothing lies on the next button, nothing is called approved before it is.
async function slow(browser, origin) {
  let t = await client(browser, origin);
  await watch(t, 'rs1');
  await press(t, '[data-r=yes]'); await sleep(400);
  await t.page.evaluate(() => history.back()); await sleep(1600);
  const hit = await t.page.evaluate(() => [...document.querySelectorAll('#svp .svp-c-card .svp-main1')].filter(b => { const r = b.getBoundingClientRect(); return r.right <= innerWidth && r.left >= 0; }).map(b => { const r = b.getBoundingClientRect(); return [.2, .5, .7, .9].every(x => b.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height / 2))); })[0]);
  ok(await t.page.locator('.sv-toast').count() > 0 && hit === true, `the message stands clear of the next post's button (${hit})`);
  await t.ctx.close();

  t = await client(browser, origin);
  await watch(t, 'rs1');
  t.state.writeOffline = true;
  await press(t, '[data-r=yes]'); await sleep(3000);
  await t.page.goto(t.link + '&phone=next', { waitUntil: 'domcontentloaded' }); await t.page.waitForSelector('#svp .svp-c-card'); await sleep(2000);
  if (await t.page.locator('#svp .svp-rv.is-post').count()) { await t.page.evaluate(() => history.back()); await sleep(1200); }      // the post they were on opens again
  await t.page.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(1800);
  const line = await t.page.locator('#svp .svp-c-row[data-id="rs1"]').first().innerText();
  ok(/Not sent yet|Sending/.test(line) && !/Approved/.test(line), `the calendar does not call a kept answer approved (${line.replace(/\s+/g, ' ')})`);
  await t.ctx.close();

  t = await client(browser, origin);
  await watch(t, 'rs1');
  t.state.writeDelay = 8000;
  await press(t, '[data-r=no]'); await sleep(700);
  await t.page.locator('.svp-askc [data-about=video]').tap();
  await t.page.locator('.svp-askc textarea').fill('Start faster.');
  await t.page.locator('.svp-askc .svp-main1').tap(); await sleep(2500);
  const m = await seen(t);
  ok(/^Sending\./.test(m.say) && !/You asked/.test(m.say), `words on their way are said to be on their way (${m.say})`);
  await t.ctx.close();

  t = await client(browser, origin);
  await watch(t, 'rs1');
  Object.assign(row(t, 'rs1'), { thumbnail_url: row(t, 'rs1').thumbnail_url + '?v=3', updated_at: new Date().toISOString() });
  await press(t, '[data-r=yes]'); await sleep(3500);
  const n = await seen(t);
  ok(!/not saved/i.test(n.say) && /cover was just changed/.test(n.say), `a cover replaced under them is what is said (${n.say})`);
  ok(row(t, 'rs1').graphic_status !== 'Approved', `and it is not approved (${signs(t, 'rs1')})`);
  await t.ctx.close();
}

// The card refuses the save after the work item took it: the caption, which has no work item, is never called saved.
async function refusedcard(browser, origin) {
  const t = await client(browser, origin);
  await t.page.route(/calendar-upsert/, r => r.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'fixture refuses' }) }));
  await watch(t, 'rs1');
  await press(t, '[data-r=yes]'); await sleep(5000);
  const all = await t.page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  ok(!/Your approval was saved|card still syncing/i.test(all), `no word of a saved approval or a card (${all.slice(0, 200)})`);
  ok(/not saved/i.test(all), 'and it is said that something was not saved');
  await t.ctx.close();
}

// What they wrote about the caption is read back, and the box opens where their words are.
async function theirs(browser, origin) {
  let t = await client(browser, origin);
  await watch(t, 'rs1');
  await press(t, '[data-r=no]'); await sleep(700);
  await t.page.locator('.svp-askc [data-about=caption]').tap();
  await t.page.locator('.svp-askc textarea').fill('Leave out the last line.');
  await t.page.locator('.svp-askc .svp-main1').tap();
  await settles(() => row(t, 'rs1').caption_status === 'Tweaks Needed');
  await sleep(2500);
  const m = await seen(t);
  ok(/Leave out the last line/.test(m.say), `their words for the caption stay under the post (${m.say})`);
  await t.ctx.close();

  t = await client(browser, origin);
  await watch(t, 'rs1');
  await press(t, '[data-r=no]'); await sleep(700);
  await t.page.locator('.svp-askc [data-about=caption]').tap();
  await t.page.locator('.svp-askc textarea').fill('Half a thought');
  await t.page.locator('.svp-askc [data-k=cancel]').tap(); await sleep(700);
  await press(t, '[data-r=no]'); await sleep(700);
  ok(await t.page.locator('.svp-askc textarea').inputValue() === 'Half a thought', 'the box opens again on the words that were left');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

// The cover stays theirs to look at once it is approved.
async function cover(browser, origin) {
  const t = await client(browser, origin, cards => { cards[0].asset_url = 'https://www.youtube.com/watch?v=fixture0001'; cards[0].graphic_status = 'Approved'; });
  await watch(t, 'rs1');
  const swap = t.page.locator(CARD + '.svp-rvsw');
  ok(await swap.isVisible(), 'an approved cover that the video screen cannot show has its button');
  await swap.tap(); await sleep(700);
  ok((await seen(t)).part === 'graphic', 'and it shows it');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

// Two versions of a trial wait for them: one after the other, each said, neither mixed up with the other.
async function trial(browser, origin) {
  const C = await clientTrials(browser, origin, { view: '', width: 390, height: 664, context: { isMobile: true, hasTouch: true }, trials: { rs1: { letters: 'AB', hand: { B: ['video', 'thumbnail', 'caption'] } } } });
  await C.page.addInitScript(() => { localStorage.setItem('sv-phone-ui', 'new'); localStorage.setItem('sv-client-next', '1'); });
  await C.page.goto(C.url('month'), { waitUntil: 'domcontentloaded' });
  await C.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(2500);
  await C.page.locator('#svp .svp-c-card[data-id=rs1] .svp-main1').tap(); await sleep(2000);
  const text = () => C.page.locator(CARD.trim()).innerText().then(x => x.replace(/\s+/g, ' '));
  const of = letter => ['video', 'thumbnail', 'caption'].map(p => C.part('rs1', p, letter)).join('/');
  let now = await text();
  ok(/Version A/.test(now) && !/answered/.test(now), `the first version says which one it is (${now.slice(0, 80)})`);
  await C.page.locator(CARD + '.svp-rvp').tap().catch(() => {}); await past(C.page);
  await C.page.locator(CARD + '[data-r=yes]').tap(); await C.until(async () => /Version B/.test(await text())); await sleep(1500);
  now = await text();
  ok(/Version B/.test(now) && /You answered version A\. This is version B\./.test(now), `the same post stays, and says why (${now})`);
  ok(of('A') === 'Approved/Approved/Approved' && of('B') === 'Client Approval/Client Approval/Client Approval', `only version A is approved (${of('A')} | ${of('B')})`);
  ok(await C.page.evaluate(() => [...document.querySelectorAll('#svp video')].every(v => v.paused)), 'the video of version A does not play on under version B');
  ok(!await C.page.locator(CARD + '.svp-c-pen').count(), 'the other version\'s caption is not offered for rewriting over the card\'s own');
  await C.page.locator(CARD + '[data-r=yes]').tap(); await sleep(2000);
  ok(of('B') === 'Client Approval/Client Approval/Client Approval' && /Before you approve/.test(await text()), `version B has not been seen yet, and is shown first (${of('B')})`);
  await past(C.page);
  await C.page.locator(CARD + '[data-r=yes]').tap({ timeout: 5000 }).catch(async () => { await C.page.locator(CARD + '.svp-rvs').tap(); await sleep(400); await C.page.locator(CARD + '[data-r=yes]').tap(); });
  await C.until(() => of('B') === 'Approved/Approved/Approved'); await sleep(800);
  ok(of('B') === 'Approved/Approved/Approved', `one more Approve answers version B (${of('B')})`);
  ok(!C.errors.length, `no page errors (${C.errors})`);
  await C.close();
}

// Everything of the month is in the list under it, said in plain words.
async function whole(browser, origin) {
  const t = await client(browser, origin, cards => {
    const two = cards.find(c => c.id === 'rs2');
    for (const k of ['video', 'graphic', 'caption']) two[k + '_status'] = 'Approved';
    two.status = 'Approved';
  });
  await t.page.locator('#svp .svp-c-bar button').last().tap(); await sleep(600);
  await t.page.evaluate(() => { calState.monthCursor = '2026-10-01'; svpCPaint(); }); await sleep(900);
  const all = await t.page.evaluate(() => [...document.querySelectorAll('#svp .svp-c-rows > *')].map(x => x.innerText.replace(/\s+/g, ' ')).join(' | '));
  const ids = await t.page.evaluate(() => [...document.querySelectorAll('#svp .svp-c-rows [data-id]')].map(x => x.dataset.id));
  ok(['rs1', 'rs2'].every(id => ids.includes(id)) && ids.length === new Set(ids).size, `the month's posts are listed, each once (${ids})`);
  ok(/Also in October \| Three habits[^|]*Approved/.test(all), `an approved one too, after those that wait, and it says so (${all.slice(-140)})`);
  ok(!/In progress|Changes in progress|Tweaks/.test(all), 'and no status word');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

// One part by itself, as they can today: under More.
async function apart(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  await press(t, '[data-r=more]'); await sleep(700);
  const rows = await t.page.locator('.svp-sheet .svp-row').allInnerTexts();
  ok(rows.some(x => /Approve only the video/.test(x)) && rows.some(x => /Approve only the caption/.test(x)), `More offers each part by itself (${rows.join(' | ')})`);
  await t.page.locator('.svp-sheet [data-a=only-caption]').tap();
  await settles(() => row(t, 'rs1').caption_status === 'Approved');
  await sleep(2500);
  ok(row(t, 'rs1').caption_status === 'Approved' && row(t, 'rs1').video_status === 'Client Approval' && row(t, 'rs1').graphic_status === 'Client Approval', `only the caption is approved (${signs(t, 'rs1')})`);
  const m = await seen(t);
  ok(m.id === 'rs1' && /caption is approved/i.test(m.say), `and the post stays for the rest (${m.id} | ${m.say})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

// The team's unread words are on the post itself, and read once opened.
async function news(browser, origin) {
  const t = await client(browser, origin, cards => {
    const at = new Date().toISOString(), one = cards.find(c => c.id === 'rs1');
    one.video_tweaks = JSON.stringify([{ id: 'n1', parent_id: '', author: 'Team', role: 'smm', audience: 'client', is_tweak: false, body: 'The intro is two seconds shorter now.', created_at: at, updated_at: at, done: false }]);
  });
  await watch(t, 'rs1');
  const note = t.page.locator(CARD + '.svp-rvnew');
  ok(await note.isVisible() && /two seconds shorter/.test(await note.innerText()), 'the post shows what the team wrote');
  await note.tap(); await sleep(900);
  ok(await t.page.locator('.svp-c-talk').count() === 1, 'a tap opens the conversation');
  await t.page.locator('.svp-c-talk [aria-label=Back], .svp-c-talk .svp-back').first().tap().catch(() => t.page.goBack()); await sleep(900);
  ok(!await note.count() || !await note.isVisible(), 'read, it is no longer called new');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

// Nothing waits, but the team wrote: the first screen says so and takes them there.
async function told(browser, origin) {
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  const at = new Date().toISOString();
  for (const c of t.state.cards) { for (const k of ['video', 'graphic', 'caption']) if (c[k + '_status']) c[k + '_status'] = 'Approved'; c.status = 'Approved'; }
  t.state.cards.find(c => c.id === 'rs2').video_tweaks = JSON.stringify([{ id: 'n2', parent_id: '', author: 'Team', role: 'smm', audience: 'client', is_tweak: false, body: 'We moved this one a day.', created_at: at, updated_at: at, done: false }]);
  await t.page.addInitScript(() => { localStorage.setItem('sv-phone-ui', 'new'); localStorage.setItem('sv-client-next', '1'); });
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
  await t.page.waitForSelector('#svp .svp-c-over .svp-main1', { timeout: 30000 }).catch(() => {});
  const go = t.page.locator('#svp .svp-c-over .svp-main1');
  ok(await go.count() === 1 && /new message/.test(await go.innerText()), 'with nothing to approve, the first screen offers the new message');
  ok(await t.page.locator('#svp .svp-c-bar button.has-news').count() === 1, 'and Calendar has a dot');
  await go.tap(); await sleep(1500);
  ok(/New message from your team \S/.test((await t.page.locator(CARD.trim()).innerText()).replace(/\s+/g, ' ')), 'a tap opens that post with the words on it');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

// A picture post is not approved by its first picture: they are shown there are more, once.
async function pictures(browser, origin) {
  const folder = 'https://drive.google.com/drive/folders/FOLDERONE_abcdefgh123', cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const picture = require('fs').readFileSync(require('path').join(__dirname, 'fixtures', 'frameio-viewer-poster-vertical.png'));
  for (const swiped of [false, true]) {
    const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
    Object.assign(t.state.cards[0], { thumbnail_url: '', asset_url: folder });
    await t.page.route(/thumbnail-folder-resolve/, r => { const ids = [1, 2, 3].map(i => 'AAAAAAAAAAAAAAAA' + i);
      return r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: cors }) : r.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify({ ok: true, state: 'ok', count: 3, first_file_id: ids[0], file_ids: ids }) }); });
    await t.page.route(/drive\.google\.com\/thumbnail/, r => r.fulfill({ headers: cors, contentType: 'image/png', body: picture }));
    await t.page.addInitScript(() => { localStorage.setItem('sv-phone-ui', 'new'); localStorage.setItem('sv-client-next', '1'); });
    await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
    await t.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(1500);
    await watch(t, 'rs1'); await sleep(900);
    const badge = () => t.page.locator(CARD + '.svp-count').innerText(), at = () => t.page.evaluate(q => { const b = document.querySelector(q + '.svp-slides'); return Math.round(b.scrollLeft / b.clientWidth); }, CARD);
    ok(/1 of 3 · swipe/.test(await badge()), `the first picture says there are more (${await badge()})`);
    const where = await t.page.locator(CARD + '.svp-count').boundingBox();
    ok(where && where.y < 70, `the count of pictures stands at the top, where no message covers it (${JSON.stringify(where)})`);
    if (swiped) for (const i of [1, 2]) { await t.page.evaluate(([q, i]) => { const b = document.querySelector(q + '.svp-slides'); b.scrollTo({ left: i * b.clientWidth, behavior: 'instant' }); }, [CARD, i]); await sleep(400); }
    await press(t, '[data-r=yes]'); await sleep(1600);
    if (!swiped) {
      ok(row(t, 'rs1').video_status === 'Client Approval' && row(t, 'rs1').graphic_status === 'Client Approval' && await at() === 1, `the first press does not approve: it shows the second picture (${signs(t, 'rs1')}, at ${await at()})`);
      const say = (await seen(t)).say;
      ok(/swipe through all 3 pictures/.test(say), `and says why (${say})`);
      await press(t, '[data-r=yes]'); await sleep(1600);
      ok(row(t, 'rs1').graphic_status !== 'Approved' && row(t, 'rs1').video_status !== 'Approved', `a second press does not sign the third picture unseen (${signs(t, 'rs1')})`);
      await press(t, '[data-r=yes]');
    }
    await settles(() => row(t, 'rs1').video_status === 'Approved');
    ok(row(t, 'rs1').video_status === 'Approved', swiped ? `having seen all three, one press approves (${signs(t, 'rs1')})` : `the next press approves (${signs(t, 'rs1')})`);
    ok(!t.errors.length, `no page errors (${t.errors})`);
    await t.ctx.close();
  }
}

// Approve on a post never played and only partly read: it is shown first, once.
async function first(browser, origin) {
  const t = await client(browser, origin);
  await opened(t, 'rs1');
  const running = () => t.page.evaluate(q => { const v = document.querySelector(q + 'video'); return !!v && !v.paused && v.currentTime > 0; }, CARD);
  await press(t, '[data-r=yes]');
  for (let i = 0; i < 90 && !await running(); i++) await sleep(100);
  const m = await seen(t);
  ok(signs(t, 'rs1') === 'Client Approval/Client Approval/Client Approval' && m.id === 'rs1', `the first press approves nothing (${signs(t, 'rs1')})`);
  ok(/Before you approve, watch the video/.test(m.say), `it says what is still to see (${m.say})`);
  ok(await running(), 'and the video starts');
  await past(t.page);      // they watch it; the button is also faint for a moment, so a second tap of the same hurry is not an answer
  await press(t, '[data-r=yes]'); await settles(() => row(t, 'rs1').video_status === 'Approved');
  ok(signs(t, 'rs1') === 'Approved/Approved/Approved', `the next press approves (${signs(t, 'rs1')})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

// A video that will not play: however often Approve is pressed, it is not approved.
async function deadvideo(browser, origin) {
  const t = await client(browser, origin);
  await t.page.route(/media\.fixture\.test\/clip/, r => r.abort());
  await opened(t, 'rs1');
  for (let i = 0; i < 3; i++) { await t.page.locator(CARD + '[data-r=yes]').tap({ timeout: 5000 }).catch(() => {}); await sleep(1700); }
  const m = await seen(t);
  ok(row(t, 'rs1').video_status === 'Client Approval', `three presses approve nothing (${signs(t, 'rs1')})`);
  ok(/watch the video\. If it will not play, tell your team/.test(m.say), `and it says what to do (${m.say})`);
  const link = t.page.locator('.sv-toast button', { hasText: 'Open the link' });
  await link.waitFor({ timeout: 25000 });
  const [tab] = await Promise.all([t.ctx.waitForEvent('page').catch(() => null), link.tap()]);
  await tab?.close(); await sleep(1200);
  await press(t, '[data-r=yes]'); await settles(() => row(t, 'rs1').video_status === 'Approved', 8000);
  ok(row(t, 'rs1').video_status === 'Approved', `watched through the link it offers, it can be approved (${signs(t, 'rs1')})`);
  await t.ctx.close();
}

// No video at all: it cannot be approved, the rest can.
async function novideo(browser, origin) {
  const t = await client(browser, origin, cards => { cards[0].asset_url = ''; });
  await opened(t, 'rs1'); await watched(t);
  const m = await seen(t);
  ok(/There is no video here yet/.test(m.say) && /\/Approve the cover and caption$/.test(m.buttons), `it says so and offers the rest only (${m.say} | ${m.buttons})`);
  await press(t, '[data-r=yes]'); await sleep(1600);
  if (row(t, 'rs1').caption_status !== 'Approved') await press(t, '[data-r=yes]');       // the cover is shown first
  await settles(() => row(t, 'rs1').caption_status === 'Approved');
  ok(row(t, 'rs1').video_status === 'Client Approval' && row(t, 'rs1').caption_status === 'Approved', `the video stays unanswered (${signs(t, 'rs1')})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}

// Each area adds its checks in its own place below and lists them there (MORE.push), so two people's never collide.
const MORE = [];

/* ---- reviewing and approving ---- */
// (area 1 adds here)
// The first picture of a video, drawn at rest on a post without a cover, is not watching it.
async function restframe(browser, origin) {
  const t = await client(browser, origin, cards => { Object.assign(cards[0], { thumbnail_url: '', graphic_status: 'N/A' }); });
  await opened(t, 'rs1');
  const drawn = await t.page.waitForFunction(q => document.querySelector(q + '.svp-rvs.is-moving'), CARD, { timeout: 8000 }).then(() => true, () => false);
  ok(drawn, 'without a cover the first picture of the video stands there');
  const more = t.page.locator(CARD + '.svp-rvmore');
  if (await more.isVisible()) { await more.tap(); await sleep(500); }
  await press(t, '[data-r=yes]'); await sleep(1500);
  const m = await seen(t);
  ok(row(t, 'rs1').video_status === 'Client Approval' && /watch the video/i.test(m.say), `a video only drawn at rest is not approved (${signs(t, 'rs1')} | ${m.say})`);
  await t.ctx.close();
}
MORE.push(restframe);

// A new cut at the same link: what they watched of the old one does not count once the team has had the video back.
async function samelink(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  await press(t, '[data-r=no]'); await sleep(700);
  await t.page.locator('.svp-askc [data-about=video]').tap();
  await t.page.locator('.svp-askc textarea').fill('Start faster.');
  await t.page.locator('.svp-askc .svp-main1').tap();
  await settles(() => row(t, 'rs1').video_status === 'Tweaks Needed'); await sleep(2500);
  const at = new Date(Date.now() + 1000).toISOString();
  Object.assign(row(t, 'rs1'), { video_status: 'Client Approval', video_status_at: at, updated_at: at, status: 'Client Approval' });
  await readAgain(t.page, 'client'); await sleep(2500);
  const m0 = await seen(t);
  await press(t, '[data-r=yes]'); await sleep(2000);
  const m = await seen(t);
  ok(row(t, 'rs1').video_status === 'Client Approval' && /watch the video/i.test(m.say), `the new cut is not approved without being watched (${m0.id} ${m0.buttons} | ${signs(t, 'rs1')} | ${m.say})`);
  await t.ctx.close();
}
MORE.push(samelink);

// The same while nobody was looking: the video went to the team and back between two reads, hours after it was watched.
async function overnight(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  await t.page.evaluate(() => { const now = Date.now; Date.now = () => now() + 36e5; });
  const at = new Date(Date.now() + 1000).toISOString();
  Object.assign(row(t, 'rs1'), { video_status_at: at, updated_at: at });
  await readAgain(t.page, 'client'); await sleep(2500);
  await press(t, '[data-r=yes]'); await sleep(2000);
  const m = await seen(t);
  ok(row(t, 'rs1').video_status === 'Client Approval' && /watch the video/i.test(m.say), `watched before the team's newest turn on it, it is shown again (${signs(t, 'rs1')} | ${m.say})`);
  await t.ctx.close();
}
MORE.push(overnight);

// A cover that does not open must not hold the whole post: it is said, and the rest can be approved.
async function deadcover(browser, origin) {
  const t = await client(browser, origin, cards => { cards[0].thumbnail_url = 'https://media.fixture.test/gone.jpg'; });
  await t.page.route(/media\.fixture\.test\/gone/, r => r.abort());
  await t.page.reload({ waitUntil: 'domcontentloaded' }); await t.page.waitForSelector('#svp .svp-c-card'); await sleep(1500);
  await watch(t, 'rs1'); await sleep(1500);
  const m = await seen(t);
  ok(/cover did not open/i.test(m.say) && /Approve the video and caption/.test(m.buttons), `it says so and offers the rest (${m.say} | ${m.buttons})`);
  await press(t, '[data-r=yes]'); await sleep(2500);
  ok(row(t, 'rs1').video_status === 'Approved' && row(t, 'rs1').graphic_status === 'Client Approval', `the rest is approved, the cover is not (${signs(t, 'rs1')})`);
  await t.ctx.close();
}
MORE.push(deadcover);

// A post that is only words: longer than the screen, it is read to the end before it is approved.
async function wordsonly(browser, origin) {
  const long = Array.from({ length: 60 }, (_, i) => `Line ${i + 1} of a long caption for this post.`).join('\n');
  const t = await client(browser, origin, cards => { Object.assign(cards[0], { video_status: 'N/A', graphic_status: 'N/A', asset_url: '', thumbnail_url: '', caption: long }); });
  await opened(t, 'rs1');
  await press(t, '[data-r=yes]'); await sleep(1600);
  const m = await seen(t);
  ok(row(t, 'rs1').caption_status === 'Client Approval' && /to the end/.test(m.say), `words past the foot of the screen are not approved unread (${signs(t, 'rs1')} | ${m.say})`);
  await t.page.evaluate(q => { const b = document.querySelector(q + '.svp-rvt'); b.scrollTop = b.scrollHeight; }, CARD); await sleep(600);
  await press(t, '[data-r=yes]'); await settles(() => row(t, 'rs1').caption_status === 'Approved');
  ok(row(t, 'rs1').caption_status === 'Approved', `read to the end, one press approves (${signs(t, 'rs1')})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(wordsonly);

// A part with nothing to see is not offered to be approved by itself either.
async function onlyblind(browser, origin) {
  const t = await client(browser, origin, cards => { cards[0].asset_url = ''; });
  await opened(t, 'rs1'); await watched(t);
  await press(t, '[data-r=more]'); await sleep(900);
  const rows = (await t.page.locator('.svp-sheet .svp-row').allInnerTexts()).join('/');
  ok(!/only the video/i.test(rows) && /only the caption/i.test(rows), `More offers only what can be approved (${rows})`);
  await t.ctx.close();
}
MORE.push(onlyblind);

// A carousel on a post, its folder answered by the test. `dead`: the third picture never opens.
async function carousel(browser, origin, dead, one) {
  const folder = 'https://drive.google.com/drive/folders/FOLDERONE_abcdefgh123', cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const picture = require('fs').readFileSync(require('path').join(__dirname, 'fixtures', 'frameio-viewer-poster-vertical.png'));
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  Object.assign(t.state.cards[0], { thumbnail_url: '', asset_url: folder });
  const got = { ids: (one ? [1] : [1, 2, 3]).map(i => 'AAAAAAAAAAAAAAAA' + i), held: [] };
  await t.page.route(/thumbnail-folder-resolve/, r => r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: cors }) : r.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify({ ok: true, state: 'ok', count: got.ids.length, first_file_id: got.ids[0], file_ids: got.ids }) }));
  const show = r => r.fulfill({ headers: cors, contentType: 'image/png', body: picture });
  await t.page.route(/drive\.google\.com\/thumbnail/, r => one ? void got.held.push(() => show(r)) : dead === 'hang' && r.request().url().includes(got.ids[2]) ? (/again=/.test(r.request().url()) ? show(r) : undefined) : dead && r.request().url().includes(got.ids[2]) ? r.fulfill({ status: 404, headers: cors, body: '' }) : show(r));
  await t.page.addInitScript(() => { localStorage.setItem('sv-phone-ui', 'new'); localStorage.setItem('sv-client-next', '1'); });
  t.page.setDefaultTimeout(10000);
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
  await t.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(1500);
  await watch(t, 'rs1'); await sleep(900);
  got.swipe = async () => { for (const i of [1, 2]) { await t.page.evaluate(([q, i]) => { const b = document.querySelector(q + '.svp-slides'); b.scrollTo({ left: i * b.clientWidth, behavior: 'instant' }); }, [CARD, i]); await sleep(400); } };
  return Object.assign(t, { got });
}

// One picture of a carousel that does not open: said, and the rest can be approved. No "swipe" for ever.
async function deadslide(browser, origin) {
  const t = await carousel(browser, origin, true);
  await t.got.swipe(); await sleep(900);
  const m = await seen(t);
  ok(/picture 3 did not open/i.test(m.say) && !/carousel|picture|cover|whole post|\/Approve$/i.test(m.buttons), `it says so, and offers no Approve of all (${m.say} | ${m.buttons})`);
  await press(t, '[data-r=yes]'); await sleep(2000);
  ok(row(t, 'rs1').graphic_status === 'Client Approval' && row(t, 'rs1').caption_status === 'Approved', `the carousel stays unanswered, the caption can be approved (${signs(t, 'rs1')})`);
  await t.ctx.close();
}
MORE.push(deadslide);

// A carousel is called a carousel on the first screen too, not a "cover picture".
async function carouselname(browser, origin) {
  const t = await carousel(browser, origin);
  await t.got.swipe(); await sleep(900);
  await press(t, '[data-r=no]'); await sleep(900);
  await t.page.locator('.svp-askc [data-about=graphic]').tap().catch(() => {});
  await t.page.locator('.svp-askc textarea').fill('Swap the second one.'); await t.page.locator('.svp-askc .svp-main1').tap();
  await settles(() => row(t, 'rs1').graphic_status === 'Tweaks Needed', 12000); await sleep(1500);
  await t.page.reload({ waitUntil: 'domcontentloaded' }); await t.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(3000);
  const home = (await t.page.locator('#svp .svp-c-card[data-id=rs1]').innerText().catch(() => '')).replace(/\s+/g, ' ');
  ok(/You asked for a change to the carousel/.test(home), `the first screen names it (${home.slice(0, 120)})`);
  await t.ctx.close();
}
MORE.push(carouselname);

// New pictures in the same folder, after all were swiped: they are fetched again and are to be seen again.
async function newslides(browser, origin) {
  const t = await carousel(browser, origin);
  await t.got.swipe();
  t.got.ids = [1, 2, 3, 4].map(i => 'BBBBBBBBBBBBBBBB' + i);
  Object.assign(row(t, 'rs1'), { thumb_rev: 'two', updated_at: new Date().toISOString() });
  await readAgain(t.page, 'client'); await sleep(2500);
  const badge = await t.page.locator(CARD + '.svp-count').innerText();
  ok(/of 4/.test(badge), `the new pictures are on the screen (${badge})`);
  await press(t, '[data-r=yes]'); await sleep(2000);
  ok(row(t, 'rs1').graphic_status === 'Client Approval', `and are not approved before they were swiped (${signs(t, 'rs1')} | ${(await seen(t)).say})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(newslides);

// A cover that has its own page is opened before it is approved, like a video that plays elsewhere.
async function coverpage(browser, origin) {
  const t = await client(browser, origin, cards => { cards[0].thumbnail_url = 'https://f.io/fixture-cover'; });
  await t.ctx.route(/f\.io\//, r => r.fulfill({ contentType: 'text/html', body: 'cover' }));
  await watch(t, 'rs1');
  await press(t, '[data-r=yes]'); await sleep(1600);
  let m = await seen(t);
  ok(row(t, 'rs1').graphic_status === 'Client Approval' && m.part === 'graphic' && /open the cover\b/i.test(m.say), `Approve shows where the cover is, and waits (${signs(t, 'rs1')} | ${m.part} | ${m.say})`);
  await press(t, '[data-r=yes]'); await sleep(1600);
  ok(row(t, 'rs1').graphic_status === 'Client Approval', `again without opening it, still not (${signs(t, 'rs1')})`);
  const [tab] = await Promise.all([t.ctx.waitForEvent('page').catch(() => null), t.page.locator(CARD + '.svp-rvn a').tap()]);
  await tab?.close(); await sleep(900);
  await press(t, '[data-r=yes]'); await settles(() => row(t, 'rs1').graphic_status === 'Approved');
  ok(row(t, 'rs1').graphic_status === 'Approved', `opened, one press approves (${signs(t, 'rs1')})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(coverpage);

// A folder with one picture in it: not approved before that picture is on the screen.
async function onepicture(browser, origin) {
  const t = await carousel(browser, origin, false, true);
  await press(t, '[data-r=yes]'); await sleep(1600);
  const m = await seen(t);
  ok(row(t, 'rs1').video_status === 'Client Approval' && /wait for the picture/i.test(m.say), `a picture still on its way is not approved (${signs(t, 'rs1')} | ${m.say})`);
  for (const go of got(t)) await go().catch(() => {});
  await sleep(1500); await press(t, '[data-r=yes]'); await settles(() => row(t, 'rs1').video_status === 'Approved');
  ok(row(t, 'rs1').video_status === 'Approved', `there, one press approves (${signs(t, 'rs1')})`);
  await t.ctx.close();

  // And one that never opens is said, not waited for without end.
  const u = await carousel(browser, origin, false, true);
  u.got.held.splice(0);
  await u.page.unroute(/drive\.google\.com\/thumbnail/);
  await u.page.route(/drive\.google\.com\/thumbnail/, r => r.abort());
  await u.page.reload({ waitUntil: 'domcontentloaded' }); await u.page.waitForSelector('#svp .svp-c-card, #svp .svp-rv.is-post', { timeout: 30000 }); await sleep(2000);
  if (!await u.page.locator(CARD).count()) await opened(u, 'rs1');
  await sleep(1500);
  const n = await seen(u);
  ok(/picture did not open/i.test(n.say) && !/carousel|picture|cover|whole post|\/Approve$/i.test(n.buttons), `it says so (${n.say} | ${n.buttons})`);
  await u.ctx.close();
}
const got = t => t.got.held.splice(0);
MORE.push(onepicture);

// Someone who did look is not sent to look again: the same visit, the page loaded again, one press.
async function loaded(t, id) {
  await t.page.goto(t.link + '&phone=next', { waitUntil: 'domcontentloaded' });
  await t.page.waitForSelector('#svp .svp-c-card, #svp .svp-rv.is-post', { timeout: 30000 }); await sleep(2000);
  if (!await t.page.locator(CARD).count()) await opened(t, id);
  await sleep(1200);
}
async function again(browser, origin) {
  // A video with its cover and caption, watched; then the page is loaded again (an iPhone does that by itself).
  let t = await client(browser, origin);
  await watch(t, 'rs1');
  await loaded(t, 'rs1');
  await press(t, '[data-r=yes]'); await sleep(1600);
  ok(signs(t, 'rs1') === 'Approved/Approved/Approved', `watched before the page was loaded again: one press (${signs(t, 'rs1')} | ${(await seen(t)).say})`);
  await t.ctx.close();

  // Opened elsewhere and the cover looked at: both remembered.
  t = await client(browser, origin, cards => { cards[0].asset_url = 'https://www.youtube.com/watch?v=fixture0001'; });
  await watch(t, 'rs1');
  await t.page.locator(CARD + '.svp-rvsw').tap(); await sleep(700);
  await t.page.locator(CARD + '.svp-rvsw').tap(); await sleep(500);
  const [tab] = await Promise.all([t.ctx.waitForEvent('page').catch(() => null), press(t, '.svp-rvn button')]);
  await tab?.close(); await loaded(t, 'rs1');
  await press(t, '[data-r=yes]'); await sleep(1600);
  ok(signs(t, 'rs1') === 'Approved/Approved/Approved', `opened in a new tab and the cover seen, then loaded again: one press (${signs(t, 'rs1')} | ${(await seen(t)).say})`);
  await t.ctx.close();

  // Words that are the whole post, read to the end.
  const long = Array.from({ length: 60 }, (_, i) => `Line ${i + 1} of a long caption for this post.`).join('\n');
  t = await client(browser, origin, cards => { Object.assign(cards[0], { video_status: 'N/A', graphic_status: 'N/A', asset_url: '', thumbnail_url: '', caption: long }); });
  await opened(t, 'rs1');
  await t.page.evaluate(q => { const b = document.querySelector(q + '.svp-rvt'); b.scrollTop = b.scrollHeight; }, CARD); await sleep(600);
  await loaded(t, 'rs1');
  await press(t, '[data-r=yes]'); await sleep(1600);
  ok(row(t, 'rs1').caption_status === 'Approved', `read to the end before, one press (${signs(t, 'rs1')} | ${(await seen(t)).say})`);
  await t.ctx.close();

  // Pictures swiped through.
  t = await carousel(browser, origin);
  await t.got.swipe(); await sleep(600);
  t.link = origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN });
  await loaded(t, 'rs1');
  await press(t, '[data-r=yes]'); await sleep(1600);
  ok(row(t, 'rs1').graphic_status === 'Approved', `swiped through before, one press (${signs(t, 'rs1')} | ${(await seen(t)).say})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(again);

// A cover on its own page stays openable after they asked for a change to the video (A).
async function pageafterchange(browser, origin) {
  const t = await client(browser, origin, cards => { cards[0].thumbnail_url = 'https://f.io/fixture-cover'; });
  await t.ctx.route(/f\.io\//, r => r.fulfill({ contentType: 'text/html', body: 'cover' }));
  await watch(t, 'rs1');
  await press(t, '[data-r=no]'); await sleep(700);
  await t.page.locator('.svp-askc [data-about=video]').tap();
  await t.page.locator('.svp-askc textarea').fill('Start faster.');
  await t.page.locator('.svp-askc .svp-main1').tap();
  await settles(() => row(t, 'rs1').video_status === 'Tweaks Needed'); await sleep(2500);
  await press(t, '[data-r=yes]'); await sleep(1600);
  const link = t.page.locator(CARD + '.svp-rvn a');
  const [tab] = await Promise.all([t.ctx.waitForEvent('page').catch(() => null), link.tap()]);
  await tab?.close(); await sleep(900);
  await press(t, '[data-r=yes]'); await settles(() => row(t, 'rs1').graphic_status === 'Approved', 5000);
  ok(row(t, 'rs1').graphic_status === 'Approved', `opened, the cover is approved after a change to the video (${signs(t, 'rs1')} | ${(await seen(t)).say})`);
  await t.ctx.close();
}
MORE.push(pageafterchange);

// Both of the team's moves come between two reads (a locked phone): the video waits again, with a newer time (B).
async function lockedphone(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  const at = new Date(Date.now() + 1000).toISOString();
  Object.assign(row(t, 'rs1'), { video_status_at: at, updated_at: at });
  await readAgain(t.page, 'client'); await sleep(2000);
  await press(t, '[data-r=yes]'); await sleep(2000);
  ok(row(t, 'rs1').video_status === 'Client Approval', `a new turn of the team's, minutes after watching: watched again (${signs(t, 'rs1')} | ${(await seen(t)).say})`);
  await t.ctx.close();

  // Taken back where they could see it go, and returned: the same.
  const u = await client(browser, origin);
  await watch(u, 'rs1');
  Object.assign(row(u, 'rs1'), { video_status: 'In Progress', status: 'In Progress', updated_at: new Date().toISOString() });
  await readAgain(u.page, 'client'); await sleep(2000);
  Object.assign(row(u, 'rs1'), { video_status: 'Client Approval', status: 'Client Approval', updated_at: new Date().toISOString() });
  await readAgain(u.page, 'client'); await sleep(2500);
  await press(u, '[data-r=yes]'); await sleep(2000);
  ok(row(u, 'rs1').video_status === 'Client Approval', `taken back and sent again under the same link: watched again (${signs(u, 'rs1')} | ${(await seen(u)).say})`);
  await u.ctx.close();
}
MORE.push(lockedphone);

// A cover of several pictures: looking at the first and going back to the video does not sign the others (C).
async function swipecover(browser, origin) {
  const folder = 'https://drive.google.com/drive/folders/FOLDERTWO_abcdefgh123', cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const picture = require('fs').readFileSync(require('path').join(__dirname, 'fixtures', 'frameio-viewer-poster-vertical.png'));
  const t = await client(browser, origin);
  const ids = [1, 2, 3].map(i => 'CCCCCCCCCCCCCCCC' + i);
  await t.page.route(/thumbnail-folder-resolve/, r => r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: cors }) : r.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify({ ok: true, state: 'ok', count: 3, first_file_id: ids[0], file_ids: ids }) }));
  await t.page.route(/drive\.google\.com\/thumbnail/, r => r.fulfill({ headers: cors, contentType: 'image/png', body: picture }));
  Object.assign(row(t, 'rs1'), { thumbnail_url: folder, updated_at: new Date().toISOString() });
  await readAgain(t.page, 'client'); await sleep(2000);
  await watch(t, 'rs1');
  await press(t, '[data-r=yes]'); await sleep(1800);
  const swap = t.page.locator(CARD + '.svp-rvsw');
  ok((await seen(t)).part === 'graphic', `Approve shows the cover (${(await seen(t)).part})`);
  await swap.tap(); await sleep(900);
  await watched(t);
  await press(t, '[data-r=yes]'); await sleep(2000);
  const m = await seen(t);
  ok(row(t, 'rs1').graphic_status === 'Client Approval' && m.part === 'graphic', `back on the video without swiping: not signed, shown again (${signs(t, 'rs1')} | ${m.part} | ${m.say})`);
  for (const i of [1, 2]) { await t.page.evaluate(([q, i]) => { const b = document.querySelector(q + '.svp-slides'); b.scrollTo({ left: i * b.clientWidth, behavior: 'instant' }); }, [CARD, i]); await sleep(500); }
  await swap.tap(); await sleep(900);
  await press(t, '[data-r=yes]'); await settles(() => row(t, 'rs1').graphic_status === 'Approved', 5000);
  ok(row(t, 'rs1').graphic_status === 'Approved', `all swiped, one press from the video approves (${signs(t, 'rs1')} | ${(await seen(t)).say})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(swipecover);

// Today's page is left as it was: a folder that is not Drive's gets no new "opens in a new tab" (D).
async function todayfolder(browser, origin) {
  const t = await client(browser, origin, cards => { cards[0].thumbnail_url = 'https://www.dropbox.com/sh/fixturefolder/abc'; }, '');
  await t.page.locator('#svp .svp-rvc:not([inert]) [data-p=graphic]').tap(); await sleep(1500);
  const stage = await t.page.locator('#svp .svp-rvc:not([inert]) .svp-rvn').innerText();
  ok(!/opens in a new tab/i.test(stage), `today's page says what it said (${stage.replace(/\s+/g, ' ')})`);
  await t.ctx.close();
}
MORE.push(todayfolder);

// Their own Approve and Undo move the video's time too: that is not a new turn, one press approves again.
async function undoagain(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  await press(t, '[data-r=yes]');
  await settles(() => signs(t, 'rs1') === 'Approved/Approved/Approved'); await sleep(1500);
  await t.page.locator('.sv-toast button', { hasText: 'Undo' }).tap();
  await sleep(3000);
  const at = new Date().toISOString();           // the server's copy of the work item onto the card, with its own stamp
  Object.assign(row(t, 'rs1'), { video_status: 'Client Approval', graphic_status: 'Client Approval', status: 'Client Approval', client_video_approved_at: '', client_graphic_approved_at: '', video_status_at: at, updated_at: at });
  await readAgain(t.page, 'client'); await sleep(2000);
  if ((await seen(t)).id !== 'rs1') await opened(t, 'rs1');
  const before = signs(t, 'rs1');
  await press(t, '[data-r=yes]'); await settles(() => row(t, 'rs1').video_status === 'Approved', 5000);
  ok(/^Client Approval/.test(before) && row(t, 'rs1').video_status === 'Approved', `after their own Undo, one press approves again (${signs(t, 'rs1')} | ${(await seen(t)).say})`);
  await t.ctx.close();
}
MORE.push(undoagain);

// A tap on "Open the video" that does nothing (the post has only just arrived) is not an opened video.
async function tootaptoosoon(browser, origin) {
  const t = await client(browser, origin, cards => { cards[1].asset_url = 'https://www.youtube.com/watch?v=fixture0002'; });
  let tabs = 0; t.ctx.on('page', p => { tabs++; p.close().catch(() => {}); });
  await watch(t, 'rs1');
  await t.page.evaluate(q => {
    const look = () => { const c = document.querySelector(q), b = c?.dataset.id === 'rs2' && c.querySelector('.svp-rvn button'); if (!b) return false; const e = new MouseEvent('click', { bubbles: true }); e.svpTap = true; b.dispatchEvent(e); window._early = true; return true; };
    const mo = new MutationObserver(() => { if (look()) mo.disconnect(); });
    mo.observe(document.querySelector('#svp'), { childList: true, subtree: true, attributes: true });
  }, CARD.trim());
  await press(t, '[data-r=yes]');
  await until(t, x => x.id === 'rs2'); await sleep(2200);
  ok(await t.page.evaluate(() => window._early) && !tabs, `the early tap opened nothing (${tabs} tabs)`);
  await press(t, '[data-r=yes]'); await sleep(2000);
  const say = (await seen(t)).say;
  ok(row(t, 'rs2').caption_status === 'Client Approval' && /open the video and watch it/.test(say), `and does not count as watched (${signs(t, 'rs2')} | ${say})`);
  await t.ctx.close();
}
MORE.push(tootaptoosoon);

// A change asked for while the line is down is in the messages, but never as "Sent": it is only on the phone.
async function queuedsent(browser, origin) {
  const clean = c => Object.assign(c, { comments: [], graphic_comments: [], caption_comments: [], video_tweaks: '[]', graphic_tweaks: '[]', caption_tweaks: '[]' });
  const t = await client(browser, origin, cards => clean(cards[0]));
  const talk = () => t.page.evaluate(() => { const s = document.querySelector('.svp-c-talk .svp-c-says'); return { text: (s?.innerText || '').replace(/\s+/g, ' '), del: !!s?.querySelector('[data-k=mine]') }; });
  const thread = async () => { await press(t, '[data-r=more]'); await sleep(700); await t.page.locator('.svp-sheet [data-a=msg]').tap(); await sleep(1100); };
  await watch(t, 'rs1');
  await t.ctx.setOffline(true); t.state.writeOffline = true; await sleep(600);
  await press(t, '[data-r=no]'); await sleep(700);
  await t.page.locator('.svp-askc [data-about=video]').tap();
  await t.page.locator('.svp-askc textarea').fill('Start faster.');
  await t.page.locator('.svp-askc .svp-main1').tap(); await sleep(3000);
  if (!await t.page.locator(CARD).count()) await opened(t, 'rs1');
  await thread();
  let now = await talk();
  ok(/Start faster\./.test(now.text) && /Waiting for your internet/.test(now.text) && !/\bSent\b/.test(now.text) && !now.del, `offline, the request waits and cannot be deleted as if sent (${now.text} | delete ${now.del})`);
  // The line is back but the server is not: after the page loads again it is still not "Sent".
  await t.ctx.setOffline(false); await sleep(1500);
  await t.page.goto(t.link + '&phone=next', { waitUntil: 'domcontentloaded' });
  await t.page.waitForSelector('#svp .svp-c-card, #svp .svp-rv.is-post', { timeout: 30000 }); await sleep(2500);
  if (!await t.page.locator(CARD).count()) await opened(t, 'rs1');
  await sleep(900); await thread();
  now = await talk();
  ok(/Start faster\./.test(now.text) && /(Not sent yet|Sending)/.test(now.text) && !/\bSent\b/.test(now.text) && !now.del, `after a reload with the server away, still not sent (${now.text} | delete ${now.del})`);
  // The server answers: then it says Sent.
  t.state.writeOffline = false;
  await t.page.evaluate(() => dispatchEvent(new Event('online')));
  await settles(() => row(t, 'rs1').video_status === 'Tweaks Needed', 20000); await sleep(2500);
  now = await talk();
  ok(row(t, 'rs1').video_status === 'Tweaks Needed' && /Start faster\./.test(now.text) && !/Not sent yet|Sending|Waiting/.test(now.text), `once the server has it, no more waiting (${row(t, 'rs1').video_status} | ${now.text})`);
  await t.ctx.close();

  // A caption of their own, saved while the line is down: the same.
  const u = await client(browser, origin, cards => clean(cards[0]));
  await watch(u, 'rs1');
  await u.ctx.setOffline(true); u.state.writeOffline = true; await sleep(600);
  await u.page.locator(CARD + '.svp-c-pen').tap(); await sleep(900);
  await u.page.locator('.svp-write textarea').fill('My own words.');
  await u.page.locator('.svp-write .svp-main1').tap(); await sleep(3500);
  if (!await u.page.locator(CARD).count()) await opened(u, 'rs1');
  await press(u, '[data-r=more]'); await sleep(700); await u.page.locator('.svp-sheet [data-a=msg]').tap(); await sleep(1100);
  const m = await u.page.evaluate(() => { const s = document.querySelector('.svp-c-talk .svp-c-says'); return { text: (s?.innerText || '').replace(/\s+/g, ' '), del: !!s?.querySelector('[data-k=mine]') }; });
  ok(!/\bSent\b/.test(m.text) && !m.del && (!/changed the caption/i.test(m.text) || /Waiting for your internet/.test(m.text)), `a caption still on the phone is not "Sent" either (${m.text} | delete ${m.del})`);
  await u.ctx.close();

  // A server that never answers: the post does not say the team is at work on it yet.
  const w = await client(browser, origin, cards => clean(cards[0]));
  await watch(w, 'rs1');
  w.state.writeHang = true;
  await press(w, '[data-r=no]'); await sleep(700);
  await w.page.locator('.svp-askc [data-about=video]').tap();
  await w.page.locator('.svp-askc textarea').fill('Start faster.');
  await w.page.locator('.svp-askc .svp-main1').tap(); await sleep(3000);
  if (!await w.page.locator(CARD).count() || (await seen(w)).id !== 'rs1') await opened(w, 'rs1');
  await sleep(900);
  const said = (await w.page.locator(CARD).innerText()).replace(/\s+/g, ' ');
  ok(!/team is making the change/i.test(said) && /Sending\. Keep this page open|not with your team yet/i.test(said), `on its way, not "your team is making the change" (${said})`);
  await w.ctx.close();
}
MORE.push(queuedsent);

// A cover that did not arrive is asked for again by itself; one that never does has a Try again button.
async function covertryagain(browser, origin) {
  let n = 0;
  const t = await client(browser, origin);
  await t.page.route(/media\.fixture\.test\/flaky/, r => n++ < 1 ? r.abort() : r.fallback());
  Object.assign(row(t, 'rs1'), { thumbnail_url: 'https://media.fixture.test/flaky-l.png', updated_at: new Date().toISOString() });
  await readAgain(t.page, 'client'); await sleep(1500);
  await opened(t, 'rs1'); await sleep(5000);
  const m = await seen(t);
  ok(n >= 2 && !/did not open/.test(m.say) && !await t.page.locator(CARD + '.svp-pic .svp-none').count(), `it comes by itself on the second try (${n} asked | ${m.say})`);
  await t.ctx.close();

  let dead = true, m2;
  const u = await client(browser, origin);
  await u.page.route(/media\.fixture\.test\/flaky/, r => dead ? r.abort() : r.fallback());
  Object.assign(row(u, 'rs1'), { thumbnail_url: 'https://media.fixture.test/flaky-l.png', updated_at: new Date().toISOString() });
  await readAgain(u.page, 'client'); await sleep(1500);
  await opened(u, 'rs1'); await sleep(9000);
  m2 = await seen(u);
  const again = u.page.locator(CARD + '.svp-rvw [data-r=retry]');
  ok(/The cover did not open\./.test(m2.say) && await again.count() === 1, `said in one sentence, with a button (${m2.say})`);
  dead = false; await again.tap(); await sleep(1500);
  m2 = await seen(u);
  ok(!/did not open/.test(m2.say) && /^Ask for a change\/Approve the video, cover and caption$/.test(m2.buttons), `Try again brings it, and Approve is whole again (${m2.say} | ${m2.buttons})`);
  ok(!u.errors.length, `no page errors (${u.errors})`);
  await u.ctx.close();
}
MORE.push(covertryagain);

// An Undo that never went through is not lost in silence when the page is loaded again or the tab closed.
async function undolost(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  await press(t, '[data-r=yes]');
  await settles(() => signs(t, 'rs1') === 'Approved/Approved/Approved'); await sleep(1500);
  t.state.writeOffline = true;
  await t.page.locator('.sv-toast button', { hasText: 'Undo' }).tap(); await sleep(2500);
  await t.page.goto(t.link + '&phone=next', { waitUntil: 'domcontentloaded' }); await t.page.waitForSelector('#svp .svp-c-card, #svp .svp-rv.is-post', { timeout: 30000 }); await sleep(4000);
  const said = await toasts(t);
  ok(/Not undone:.*still approved/.test(said) && row(t, 'rs1').video_status === 'Approved', `said after the reload, with the button (${said})`);
  t.state.writeOffline = false;
  const before = t.state.attempts.filter(a => /take_back|client_approval/.test(JSON.stringify(a.body))).length;
  await t.page.locator('.sv-toast button', { hasText: 'Undo' }).tap().catch(() => {}); await sleep(3000);
  const after = t.state.attempts.filter(a => /take_back|client_approval/.test(JSON.stringify(a.body))).length;
  ok(after > before && !/Not undone/.test(await toasts(t)), `one press sends it again (${after - before} sent | ${await toasts(t)})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(undolost);

// Ten pictures swiped fast on a slow line: one that was passed while still blank was not seen, however long it loads after.
async function swipeblank(browser, origin) {
  const folder = 'https://drive.google.com/drive/folders/FOLDERTEN_abcdefgh123', cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const picture = require('fs').readFileSync(require('path').join(__dirname, 'fixtures', 'frameio-viewer-poster-vertical.png'));
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  Object.assign(t.state.cards[0], { thumbnail_url: '', asset_url: folder });
  const ids = Array.from({ length: 10 }, (x, i) => 'DDDDDDDDDDDDDDDD' + i), held = [];
  let slow = true;
  await t.page.route(/thumbnail-folder-resolve/, r => r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: cors }) : r.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify({ ok: true, state: 'ok', count: 10, first_file_id: ids[0], file_ids: ids }) }));
  await t.page.route(/drive\.google\.com\/thumbnail/, r => { const go = () => r.fulfill({ headers: cors, contentType: 'image/png', body: picture }); return slow && !r.request().url().includes(ids[0]) ? void held.push(go) : go(); });
  await t.page.addInitScript(() => { localStorage.setItem('sv-phone-ui', 'new'); localStorage.setItem('sv-client-next', '1'); });
  t.page.setDefaultTimeout(10000);
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
  await t.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(1500);
  await watch(t, 'rs1'); await sleep(900);
  const to = async (i, ms) => { await t.page.evaluate(([q, i]) => { const b = document.querySelector(q + '.svp-slides'); b.scrollTo({ left: i * b.clientWidth, behavior: 'instant' }); }, [CARD, i]); await sleep(ms); };
  for (let i = 1; i < 10; i++) await to(i, 150);
  slow = false; for (const go of held.splice(0)) await go().catch(() => {});
  await sleep(1500);
  await press(t, '[data-r=yes]'); await sleep(2000);
  const m = await seen(t), at = await t.page.evaluate(q => document.querySelector(q + '.svp-count')?.innerText || 'no count', CARD);
  ok(row(t, 'rs1').graphic_status === 'Client Approval' && /swipe through all 10 pictures/.test(m.say), `not approved: they were passed while blank (${signs(t, 'rs1')} | ${m.say})`);
  ok(/^2 of 10/.test(at), `and the first one not seen is put on show (${at})`);
  for (let i = 1; i < 10; i++) await to(i, 500);
  await sleep(1200); await press(t, '[data-r=yes]');
  await settles(() => row(t, 'rs1').graphic_status === 'Approved', 12000);
  ok(row(t, 'rs1').graphic_status === 'Approved', `once each was on the screen it is approved (${signs(t, 'rs1')})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(swipeblank);

// One press approved three parts and its Undo was cut off by a reload: all of it is remembered, and one press undoes all.
async function undocut(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  await press(t, '[data-r=yes]');
  await settles(() => signs(t, 'rs1') === 'Approved/Approved/Approved'); await sleep(1500);
  let cut = true;      // the first Undo request is never answered: the page is gone before it is
  const never = r => cut && /take_back|client_approval/.test(r.request().postData() || '') ? void (cut = false) : r.fallback();
  await t.page.route(/\/functions\/v1\//, never);
  await t.page.locator('.sv-toast button', { hasText: 'Undo' }).tap(); await sleep(1500);
  await t.page.goto(t.link + '&phone=next', { waitUntil: 'domcontentloaded' }); await t.page.waitForSelector('#svp .svp-c-card, #svp .svp-rv.is-post', { timeout: 30000 }); await sleep(4000);
  await t.page.locator('.sv-toast button', { hasText: 'Undo' }).tap().catch(() => {}); await sleep(5000);
  const back = () => ['video:take_back', 'graphic:take_back', '"take_back":"caption"'].filter(w => t.state.attempts.some(a => JSON.stringify(a.body).includes(w)));
  ok(back().length === 3, `one press takes all three back (${back().join(' ')})`);
  await t.ctx.close();
}
MORE.push(undocut);

// An Undo with no answer is not claimed to have failed, and an approval given later elsewhere is left alone.
async function undolater(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  await press(t, '[data-r=yes]');
  await settles(() => signs(t, 'rs1') === 'Approved/Approved/Approved'); await sleep(1500);
  t.state.writeOffline = true;
  await t.page.locator('.sv-toast button', { hasText: 'Undo' }).tap(); await sleep(2500);
  await t.page.evaluate(() => svpCPaint()); await sleep(900);
  ok(!/did not go through/.test(await allText(t)), 'with no answer nothing says it failed');
  // Approved again on their computer since.
  const later = new Date(Date.now() + 60000).toISOString();
  Object.assign(row(t, 'rs1'), { video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved', client_video_approved_at: later, client_graphic_approved_at: later, client_caption_approved_at: later, updated_at: later });
  t.state.writeOffline = false;
  await t.page.goto(t.link + '&phone=next', { waitUntil: 'domcontentloaded' }); await t.page.waitForSelector('#svp .svp-c-bar', { timeout: 30000 }); await sleep(5000);
  const said = await allText(t);
  ok(!/did not go through|Not undone|could not confirm/.test(said), `the later approval is not called a failed Undo (${(said.match(/did not go through|Not undone[^.]*|could not confirm/) || ['nothing'])[0]})`);
  await t.ctx.close();
}
MORE.push(undolater);

// Only the answer to an Undo was lost: the page does not claim "not undone", it asks the server and says what is true.
async function undounsure(browser, origin) {
  for (const reached of [true, false]) {
    const t = await client(browser, origin);
    await watch(t, 'rs1');
    await press(t, '[data-r=yes]');
    await settles(() => signs(t, 'rs1') === 'Approved/Approved/Approved'); await sleep(2500);
    let down = true;
    await t.page.route(/\/functions\/v1\/|\/rest\/v1\/calendar_posts/, r => {
      const body = r.request().postData() || '';
      if (!down || r.request().method() === 'OPTIONS') return r.fallback();
      if (/take_back|client_approval/.test(body) && reached) Object.assign(row(t, 'rs1'), { video_status: 'Client Approval', graphic_status: 'Client Approval', caption_status: 'Client Approval', status: 'Client Approval', client_video_approved_at: '', client_graphic_approved_at: '', client_caption_approved_at: '', updated_at: new Date().toISOString() });
      return /take_back|client_approval|calendar_posts/.test(body + r.request().url()) ? r.abort('connectionfailed') : r.fallback();
    });
    await t.page.locator('.sv-toast button', { hasText: 'Undo' }).tap(); await sleep(2500);
    const first = await toasts(t);
    ok(/Checking your Undo|check your Undo/.test(first) && !/Not undone|not approved any more/i.test(first), `${reached ? 'it went through' : 'it did not'}, unknown so far: nothing is claimed (${first})`);
    down = false;
    await t.page.evaluate(() => dispatchEvent(new Event('online'))); await sleep(2500);
    const then = await toasts(t);
    ok(reached ? /Your Undo went through/.test(then) : /Not undone:.*still approved/.test(then), `once the server answers, it says what is true (${then})`);
    ok(!t.errors.length, `no page errors (${t.errors})`);
    await t.ctx.close();
  }
}
MORE.push(undounsure);


// end of area 1.


/* ---- asking for a change, messages, captions ---- */
// (area 2 adds here)

// Words for a change left in the box (the sheet closed, or Back) are not approved over without a word.
async function unsent(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  await press(t, '[data-r=no]'); await sleep(700);
  await t.page.locator('.svp-askc textarea').fill('Cut the first two seconds');
  await t.page.evaluate(() => history.back()); await sleep(1000);
  const m = await seen(t);
  ok(/You wrote a change to the video\. It was not sent yet/.test(m.say), `the post says the words were not sent (${m.say})`);
  await press(t, '[data-r=yes]'); await sleep(900);
  const ask = t.page.locator('.svp-sheet:not([data-gone])');
  ok(await ask.count() === 1 && /Cut the first two seconds/.test(await ask.innerText()) && row(t, 'rs1').video_status === 'Client Approval', `Approve asks first, and approves nothing (${signs(t, 'rs1')})`);
  await ask.locator('.svp-main1').tap(); await sleep(1100);
  ok(await t.page.locator('.svp-askc textarea').inputValue() === 'Cut the first two seconds', '"Look at my words" opens the box with them');
  await t.page.evaluate(() => history.back()); await sleep(1000);
  await t.page.locator('#svp .svp-rv.is-post > .svp-rb').tap(); await sleep(1000);
  ok(/did not send it yet/.test(await t.page.locator('#svp .svp-c-card[data-id=rs1]').innerText()), 'the first screen says so on its card');
  await opened(t, 'rs1'); await watched(t);
  await press(t, '[data-r=yes]'); await sleep(900);
  await t.page.locator('.svp-sheet:not([data-gone]) .svp-main2').tap();
  await settles(() => signs(t, 'rs1') === 'Approved/Approved/Approved');
  ok(signs(t, 'rs1') === 'Approved/Approved/Approved', `"Approve without sending" approves (${signs(t, 'rs1')})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(unsent);



// Asked without internet, then back on the first screen: its card says it has not gone yet.
async function heldcard(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  t.state.writeOffline = true;
  await press(t, '[data-r=no]'); await sleep(700);
  await t.page.locator('.svp-askc [data-about=caption]').tap();
  await t.page.locator('.svp-askc textarea').fill('Leave out the last line.');
  await t.page.locator('.svp-askc .svp-main1').tap(); await sleep(2500);
  await t.page.locator('#svp .svp-rv.is-post > .svp-rb').tap(); await sleep(1200);
  const card = () => t.page.locator('#svp .svp-c-card[data-id=rs1]').innerText();
  ok(/not sent yet|on its way/.test(await card()), `the card of the post says the answer has not gone (${(await card()).replace(/\s+/g, ' ')})`);
  t.state.writeOffline = false;
  await t.page.evaluate(() => dispatchEvent(new Event('online')));
  await settles(() => row(t, 'rs1').caption_status === 'Tweaks Needed', 25000); await sleep(1500);
  ok(!/not sent yet|on its way/.test(await card()), `and stops saying it once it went (${(await card()).replace(/\s+/g, ' ')})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(heldcard);
// Writing the caption themselves: it says what stays as it is, and that goes on staying.
async function stays(browser, origin) {
  const t = await client(browser, origin, cards => Object.assign(cards[0], { caption_alt: 'A second caption.', cta: 'Book a visit.' }));
  await watch(t, 'rs1');
  await t.page.locator(CARD + '.svp-rvcap .svp-c-pen').tap(); await sleep(900);
  const note = () => t.page.locator('.svp-write p').innerText();
  ok(/second caption and the call to action stay/.test(await note()), `it says what stays (${await note()})`);
  ok(await t.page.locator('.svp-write p').evaluate(n => { const c = getComputedStyle(n).color.match(/\d+/g).map(Number); return !(c[0] > c[1] + 60); }), 'in the quiet colour, not the red of a fault');
  await t.page.locator('.svp-write textarea').fill('My own words.');
  ok(/stay as they are/.test(await note()), 'also while they type');
  await t.page.locator('.svp-write .svp-main1').tap();
  await settles(() => row(t, 'rs1').caption === 'My own words.' && row(t, 'rs1').caption_status === 'Approved');
  ok(row(t, 'rs1').caption_alt === 'A second caption.' && row(t, 'rs1').cta === 'Book a visit.', 'and both are still on the post');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(stays);
const teamNote = (cards, id, body, part = 'video') => {
  const at = new Date().toISOString();
  cards.find(c => c.id === id)[part + '_tweaks'] = JSON.stringify([{ id: 'n-' + id, parent_id: '', author: 'Team', role: 'smm', audience: 'client', is_tweak: false, body, created_at: at, updated_at: at, done: false }]);
};
const home = async t => { await t.page.locator('#svp .svp-rv.is-post > .svp-rb').tap(); await sleep(1200); };
const flat = async (t, sel) => (await t.page.locator(sel).first().innerText({ timeout: 4000 }).catch(() => '')).replace(/\s+/g, ' ');
// The question before Approve: never over blanks, and it opens on the words it quoted, not on older ones of another part.
async function question(browser, origin) {
  let t = await client(browser, origin);
  await watch(t, 'rs1');
  await press(t, '[data-r=no]'); await sleep(700);
  await t.page.locator('.svp-askc textarea').fill('   \n  ');
  await t.page.evaluate(() => history.back()); await sleep(1100);
  ok(!/not sent/i.test((await seen(t)).say), 'blanks are not words');
  await press(t, '[data-r=yes]');
  await settles(() => signs(t, 'rs1') === 'Approved/Approved/Approved');
  ok(signs(t, 'rs1') === 'Approved/Approved/Approved' && !await t.page.locator('.svp-sheet:not([data-gone])').count(), `and Approve asks nothing (${signs(t, 'rs1')})`);
  await t.ctx.close();

  // An old video note from before the team's newer video is still on the phone: the question is about the caption words.
  t = await client(browser, origin, cards => { cards.find(c => c.id === 'rs1').video_status_at = new Date(Date.now() - 60000).toISOString(); });
  await watch(t, 'rs1');
  await t.page.evaluate(() => { const at = Date.now(); localStorage.setItem('sv-phone-client-words-v1', JSON.stringify({ 'fixturestudio|rs1|video': { t: 'About the old cut', at: at - 3600e3 }, 'fixturestudio|rs1|caption': { t: 'Shorter caption please', at } })); });
  await t.page.reload({ waitUntil: 'domcontentloaded' }); await sleep(3500);
  await until(t, x => x.id === 'rs1'); await watched(t);
  await press(t, '[data-r=yes]'); await sleep(900);
  ok(/About the caption: .Shorter caption please/.test(await flat(t, '.svp-sheet:not([data-gone])')), 'words from before the page was opened again are asked about');
  ok(/\n\s*If you approve now/.test(await t.page.locator('.svp-sheet:not([data-gone]) p').innerText()), 'what Approve does stands on a line of its own');
  ok(/If you approve now, it is not sent\./.test(await flat(t, '.svp-sheet:not([data-gone])')), 'and what Approve would do with them is said');
  await t.page.locator('.svp-sheet:not([data-gone]) .svp-main1').tap(); await sleep(1100);
  ok(await t.page.locator('.svp-askc textarea').inputValue() === 'Shorter caption please', 'and "Look at my words" opens on them');
  await t.page.evaluate(() => history.back()); await sleep(1000);
  await press(t, '[data-r=yes]'); await sleep(900);
  await t.page.locator('.svp-sheet:not([data-gone]) .svp-main2').tap();
  await settles(() => signs(t, 'rs1') === 'Approved/Approved/Approved');
  const kept = await t.page.evaluate(() => localStorage.getItem('sv-phone-client-words-v1') || '');
  ok(signs(t, 'rs1') === 'Approved/Approved/Approved' && /Shorter caption please/.test(kept), `approved without sending, the words stay on the phone (${signs(t, 'rs1')})`);
  // And they can still send them: the post in the calendar, Ask for a change, the words are in the box.
  await sleep(900);
  await home(t);
  await t.page.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(1500);
  await t.page.locator('#svp .svp-c-rows [data-id=rs1]').first().tap(); await until(t, x => x.id === 'rs1'); await sleep(1400);
  await press(t, '[data-r=no]'); await sleep(900);
  await t.page.locator('.svp-askc [data-about=caption]').tap(); await sleep(300);
  ok(await t.page.locator('.svp-askc textarea').inputValue() === 'Shorter caption please', 'and afterwards Ask for a change opens on them');
  await t.page.locator('.svp-askc .svp-main1').tap();
  await settles(() => /Shorter caption please/.test(JSON.stringify(row(t, 'rs1'))));
  ok(/Shorter caption please/.test(JSON.stringify(row(t, 'rs1'))), 'and sending them reaches the team');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(question);

// A team message and a change of theirs on one post: both are on its card, and the quote holds only their words.
async function both(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  await press(t, '[data-r=no]'); await sleep(700);
  await t.page.locator('.svp-askc [data-about=caption]').tap();
  await t.page.locator('.svp-askc textarea').fill('Leave out the last line.');
  await t.page.locator('.svp-askc .svp-main1').tap();
  await settles(() => row(t, 'rs1').caption_status === 'Tweaks Needed'); await sleep(1500);
  const quote = await t.page.locator(CARD + '.svp-rvsaid').evaluate(n => [n.textContent, n.querySelector('q').textContent]);
  ok(quote[0] === 'Caption: Leave out the last line.' && quote[1] === 'Leave out the last line.', `the label is outside the quote marks (${quote})`);
  await home(t);
  const card = await flat(t, '#svp .svp-c-card[data-id=rs1]');
  ok(/New message from your team.*You asked for a change to the caption/.test(card), `the card says both (${card})`);
  await t.page.locator('#svp .svp-c-card[data-id=rs1] .svp-c-msg').tap(); await sleep(1200);
  ok(/two seconds shorter/i.test(await flat(t, '.svp-c-says')) && /Leave out the last line/.test(await flat(t, '.svp-c-says')), 'the message line opens the conversation');
  await t.page.evaluate(() => history.back()); await sleep(1100);
  ok(!/New message/.test(await flat(t, '#svp .svp-c-card[data-id=rs1]')), 'read, only their change is left on the card');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(both);

// A message typed to the team and not sent is said on the post and its card; sent, it says so.
async function halfsent(browser, origin) {
  const t = await client(browser, origin, cards => cards.forEach(c => { c.video_tweaks = '[]'; }));
  await watch(t, 'rs1');
  await press(t, '[data-r=more]'); await sleep(700);
  await t.page.locator('.svp-sheet [data-a=msg]').tap(); await sleep(900);
  await t.page.locator('.svp-c-talk textarea').fill('Can this go out a day later?');
  await t.page.evaluate(() => history.back()); await sleep(1100);
  const banner = CARD + '.svp-rvnew';
  ok(/Finish your message Can this go out a day later\?/.test(await flat(t, banner)), `the post says the message was not sent (${await flat(t, banner)})`);
  await press(t, '[data-r=more]'); await sleep(700);
  ok(/Finish your message/.test(await flat(t, '.svp-sheet:not([data-gone])')), 'and so does More');
  await t.page.evaluate(() => history.back()); await sleep(900);
  await home(t);
  ok(/Finish your message to your team/.test(await flat(t, '#svp .svp-c-card[data-id=rs1]')), `and its card (${await flat(t, '#svp .svp-c-card[data-id=rs1]')})`);
  await opened(t, 'rs1');
  await t.page.locator(banner).tap(); await sleep(900);
  ok(await t.page.locator('.svp-c-talk textarea').inputValue() === 'Can this go out a day later?', 'a tap opens the box with the words');
  await t.page.locator('.svp-c-talk .svp-main1').tap(); await sleep(700);
  await t.page.locator('.svp-c-talk [data-want=no]').tap(); await sleep(2000);      // the one question: a comment
  // What is on the screen: the words for a screen reader (who wrote it, how to delete) are read out, not shown.
  const shown = await t.page.evaluate(() => { const n = document.querySelector('.svp-c-says').cloneNode(true); n.querySelectorAll('.sr-only').forEach(x => x.remove()); return n.textContent.replace(/\s+/g, ' ').trim(); });
  ok(/day later\? ?Sent$/.test(shown), `sent, it says Sent (${shown})`);
  await t.page.evaluate(() => history.back()); await sleep(1100);
  ok(!await t.page.locator(banner).count(), 'and the post stops asking them to finish');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(halfsent);

// "I sent you a message": one tap from the link, also when it is not on the post in front; read, the marks go.
async function mail(browser, origin) {
  const t = await client(browser, origin, cards => { cards.forEach(c => { c.video_tweaks = '[]'; }); teamNote(cards, 'rs3', 'We moved this one a day later.'); });
  const line = '#svp .svp-c-mail';
  ok(/New message: The question nobody asks/.test(await flat(t, line)), `the first screen says which post has a message (${await flat(t, line)})`);
  await t.page.locator(line).tap(); await sleep(1200);
  ok(/We moved this one a day later\./.test(await flat(t, '.svp-c-says')), 'one tap shows the words');
  await t.page.evaluate(() => history.back()); await sleep(1200);
  ok(!await t.page.locator(line).isVisible() && !/New message/.test(await flat(t, '#svp .svp-c-card[data-id=rs3]')), 'read, the line and the card mark are gone');
  await opened(t, 'rs3');
  ok(!/New message/.test(await flat(t, CARD.trim())), 'and the one on the post');
  await home(t);
  await t.page.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(1500);
  ok(!/New message/.test(await flat(t, '#svp .svp-c-rows')), 'and the one in the calendar');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(mail);

const large = t => t.page.evaluate(() => { const d = document.documentElement; d.style.setProperty('--svp-text', '135%'); d.classList.add('svp-big');
  if (!CSS.supports('-webkit-text-size-adjust', '135%')) [22, 18, 16, 15, 13.5, 12.5, 11].forEach((n, i) => d.style.setProperty('--svp-t' + (i + 1), n * 1.35 + 'px')); });
const sheetGone = '.svp-sheet:not([data-gone])';

// Words kept back when they approved are found again from the first screen, and sent from there.
async function keptback(browser, origin) {
  const t = await client(browser, origin, cards => cards.forEach(c => { c.video_tweaks = '[]'; }));
  await watch(t, 'rs1');
  await press(t, '[data-r=no]'); await sleep(700);
  await t.page.locator('.svp-askc [data-about=caption]').tap();
  await t.page.locator('.svp-askc textarea').fill('Say Friday, not Thursday.');
  await t.page.evaluate(() => history.back()); await sleep(1100);
  await press(t, '[data-r=yes]'); await sleep(900);
  await t.page.locator(sheetGone + ' .svp-main2').tap();
  await settles(() => signs(t, 'rs1') === 'Approved/Approved/Approved'); await sleep(900);
  await home(t);
  const line = '#svp .svp-c-mail';
  ok(/Not sent yet: your words on Why the first second matters/.test(await flat(t, line)), `the first screen says which post holds unsent words (${await flat(t, line)})`);
  ok(await t.page.locator(line).evaluate(n => { const probe = n.appendChild(document.createElement('i')); probe.style.color = 'var(--svp-dot)'; const news = getComputedStyle(probe).color; probe.remove(); return getComputedStyle(n, '::before').backgroundColor !== news; }), 'without the dot that means news');
  await t.page.locator(line).tap(); await sleep(1600);
  const box = () => t.page.locator('.svp-askc textarea').inputValue({ timeout: 3000 }).catch(() => '');
  ok(await box() === 'Say Friday, not Thursday.', `one tap opens the box with them (${await box()})`);
  await t.page.locator('.svp-askc .svp-main1').tap({ timeout: 3000 }).catch(() => {});
  await settles(() => /Say Friday, not Thursday/.test(JSON.stringify(row(t, 'rs1')))); await sleep(900);
  ok(/Say Friday, not Thursday/.test(JSON.stringify(row(t, 'rs1'))), 'they reach the team');
  await t.page.evaluate(() => history.back()); await sleep(1300);
  ok(!await t.page.locator(line).isVisible(), 'and the line is gone');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();

  // The last post of all: the "all done" screen offers them too.
  const u = await client(browser, origin, cards => cards.forEach(c => { c.video_tweaks = '[]'; if (c.id !== 'rs1') for (const k of ['video', 'graphic', 'caption', 'title']) if (c[k + '_status'] === 'Client Approval') c[k + '_status'] = 'Approved'; }));
  await watch(u, 'rs1');
  await press(u, '[data-r=no]'); await sleep(700);
  await u.page.locator('.svp-askc textarea').fill('Say Friday, not Thursday.');
  await u.page.evaluate(() => history.back()); await sleep(1100);
  await press(u, '[data-r=yes]'); await sleep(900);
  await u.page.locator(sheetGone + ' .svp-main2').tap();
  const send = u.page.locator('#svp .svp-c-over [data-c=words]');
  await u.page.waitForSelector('#svp .svp-rv.is-post', { state: 'detached', timeout: 12000 }).catch(() => {}); await sleep(900);
  ok(await send.innerText({ timeout: 2000 }).catch(() => '') === 'Send what you wrote', 'on the "all done" screen there is a button for them');
  await send.tap({ timeout: 3000 }).catch(() => {}); await sleep(1600);
  ok(await u.page.locator('.svp-askc textarea').inputValue({ timeout: 3000 }).catch(() => '') === 'Say Friday, not Thursday.', 'and it opens the box with them');
  ok(!u.errors.length, `no page errors (${u.errors})`);
  await u.ctx.close();
}
MORE.push(keptback);

// Words typed about a video the team has since replaced: they are still in the box, and it says which video they were about.
async function earlier(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  const open = async () => { await press(t, '[data-r=no]'); await sleep(900); };
  await open();
  ok(!await t.page.locator('.svp-askc .svp-askwas').count(), 'an empty box says nothing about versions');
  await t.page.locator('.svp-askc textarea').fill('Cut the first two seconds.');
  await t.page.evaluate(() => history.back()); await sleep(1000);
  await open();
  ok(!await t.page.locator('.svp-askc .svp-askwas').count(), 'nor do words about the video still on show');
  await t.page.evaluate(() => history.back()); await sleep(900);
  Object.assign(row(t, 'rs1'), { asset_url: row(t, 'rs1').asset_url + '#2', video_status_at: new Date().toISOString(), updated_at: new Date().toISOString() });
  await t.page.reload({ waitUntil: 'domcontentloaded' }); await sleep(3500);
  await until(t, x => x.id === 'rs1'); await watched(t);
  await open();
  const was = await flat(t, '.svp-askc .svp-askwas');
  ok(/You wrote this about the earlier video\. Check it before you send it\./.test(was), `a newer video: the box says the words were about the earlier one (${was})`);
  ok(await t.page.locator('.svp-askc textarea').inputValue() === 'Cut the first two seconds.', 'and they are still there');
  await t.page.locator('.svp-askc [data-about=caption]').tap(); await sleep(200);
  ok(!await t.page.locator('.svp-askc .svp-askwas').count(), 'the note belongs to the video, not to the caption');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(earlier);

// Large letters on a small phone: the message with Undo leaves the next post's name, date and button free.
async function clearname(browser, origin) {
  const t = await client(browser, origin);
  await t.page.setViewportSize({ width: 320, height: 568 }); await large(t); await sleep(600);
  await watch(t, 'rs1');
  await press(t, '[data-r=yes]'); await sleep(500);
  await home(t);
  await t.page.waitForSelector('.sv-toast.show', { timeout: 8000 }); await sleep(600);
  const free = await t.page.evaluate(() => {
    const said = document.querySelector('.sv-toast.show').getBoundingClientRect(), card = [...document.querySelectorAll('#svp .svp-c-card')].find(c => { const r = c.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; });
    return { under: [...card.querySelectorAll('.svp-c-meta b, .svp-c-meta span, .svp-main1')].filter(n => { const r = n.getBoundingClientRect(); return said.bottom > r.top && said.top < r.bottom; }).map(n => n.textContent), said: [said.top, said.bottom, innerHeight].map(Math.round) };
  });
  ok(!free.under.length, `it covers neither name, date nor button (${free.under.join(', ')} ${free.said})`);
  ok(await t.page.locator('.sv-toast.show button', { hasText: 'Undo' }).isVisible(), 'and Undo is there to tap');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(clearname);
const inSheet = async t => (await flat(t, sheetGone));
const newTurn = (t, ...parts) => Object.assign(row(t, 'rs1'), Object.fromEntries(parts.map(k => [k + '_status_at', new Date().toISOString()])), { updated_at: new Date().toISOString() });
const unsigned = 'Client Approval/Client Approval/Client Approval';
// Their Undo, then the server's copy of the work item onto the card, with its own time (this practice server does not copy it).
const undoAll = async t => {
  await t.page.locator('.sv-toast button', { hasText: 'Undo' }).tap(); await sleep(3000);
  const at = new Date().toISOString();
  Object.assign(row(t, 'rs1'), { status: 'Client Approval', updated_at: at }, Object.fromEntries(['video', 'graphic', 'caption'].flatMap(k => [[k + '_status', 'Client Approval'], [k + '_status_at', at], ['client_' + k + '_approved_at', '']])));
  await readAgain(t.page, 'client'); await sleep(2500);
};

// A question stands over the post and the team sends a new cut under the same link: nothing is approved unplayed.
async function stalecut(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  await press(t, '[data-r=no]'); await sleep(700);
  await t.page.locator('.svp-askc textarea').fill('Start faster.');
  await t.page.evaluate(() => history.back()); await sleep(1100);
  await press(t, '[data-r=yes]'); await sleep(900);
  ok(/Your change is not sent yet/.test(await inSheet(t)), 'the question is up');
  newTurn(t, 'video'); await readAgain(t.page, 'client'); await sleep(1200);
  await t.page.locator(sheetGone + ' .svp-main2').tap(); await sleep(2500);
  ok(signs(t, 'rs1') === unsigned, `the new cut is not approved (${signs(t, 'rs1')})`);
  const m = await seen(t);
  ok(/The video was just changed\. Look at it again\./.test(m.say), `and they are asked to look again (${m.say})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();

  // The same under "You wrote a new caption": nothing approved, and their words stay.
  const u = await client(browser, origin);
  await watch(u, 'rs1');
  await u.page.locator(CARD + '.svp-rvcap .svp-c-pen').tap(); await sleep(900);
  await u.page.locator('.svp-write textarea').fill('My own words.');
  await u.page.evaluate(() => history.back()); await sleep(1100);
  await press(u, '[data-r=yes]'); await sleep(900);
  ok(/You wrote a new caption/.test(await inSheet(u)), 'the caption question is up');
  newTurn(u, 'video'); await readAgain(u.page, 'client'); await sleep(1200);
  await u.page.locator(sheetGone + ' .svp-main2').tap(); await sleep(2500);
  const kept = await u.page.evaluate(() => localStorage.getItem('sv-phone-client-words-v1') || '');
  ok(signs(u, 'rs1') === unsigned && /My own words\./.test(kept), `not approved, and the words are still there (${signs(u, 'rs1')} ${/My own words/.test(kept)})`);
  ok(!u.errors.length, `no page errors (${u.errors})`);
  await u.ctx.close();
}
MORE.push(stalecut);

// Other pictures in the same folder, nothing else new but the team's turn: fetched and to be swiped again.
async function samefolder(browser, origin) {
  const t = await carousel(browser, origin);
  await t.got.swipe(); await sleep(600);
  const shown = () => t.page.locator(CARD + '.svp-slides img').evaluateAll(all => all.map(i => i.dataset.f.slice(0, 1)).join(''));
  t.got.ids = [1, 2, 3].map(i => 'CCCCCCCCCCCCCCCC' + i);
  newTurn(t, 'video', 'graphic'); await readAgain(t.page, 'client'); await sleep(2500);
  ok(await shown() === 'CCC', `the new pictures are fetched (${await shown()})`);
  await press(t, '[data-r=yes]'); await sleep(2000);
  ok(row(t, 'rs1').video_status === 'Client Approval' && row(t, 'rs1').graphic_status === 'Client Approval', `and are not approved unswiped (${signs(t, 'rs1')} | ${(await seen(t)).say})`);
  // Swiped, approved, taken back by them: nothing has to be swiped again.
  await sleep(900); await t.got.swipe(); await sleep(900);
  await press(t, '[data-r=yes]'); await settles(() => row(t, 'rs1').graphic_status === 'Approved'); await sleep(900);
  await undoAll(t);
  ok(signs(t, 'rs1') === unsigned, `taken back (${signs(t, 'rs1')})`);
  await press(t, '[data-r=yes]'); await settles(() => row(t, 'rs1').graphic_status === 'Approved');
  ok(row(t, 'rs1').graphic_status === 'Approved', `after their own Undo one press approves again (${signs(t, 'rs1')} | ${(await seen(t)).say})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(samefolder);

// Words kept back, approved, taken back with Undo: the next Approve asks about them again.
async function undone(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  await press(t, '[data-r=no]'); await sleep(700);
  await t.page.locator('.svp-askc textarea').fill('Start faster.');
  await t.page.evaluate(() => history.back()); await sleep(1100);
  await press(t, '[data-r=yes]'); await sleep(900);
  await t.page.locator(sheetGone + ' .svp-main2').tap();
  await settles(() => signs(t, 'rs1') === 'Approved/Approved/Approved'); await sleep(900);
  await undoAll(t);
  await watched(t);
  await press(t, '[data-r=yes]'); await sleep(1200);
  ok(/Your change is not sent yet/.test(await inSheet(t)) && signs(t, 'rs1') === unsigned, `Approve asks about the words again (${await inSheet(t)} | ${signs(t, 'rs1')})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(undone);
// Done what the line under the post asked for: the line goes.
async function asked(browser, origin) {
  const t = await client(browser, origin);
  await opened(t, 'rs1');
  if (await t.page.locator(CARD + '.svp-rvmore').isVisible()) { await t.page.locator(CARD + '.svp-rvmore').tap(); await sleep(400); }
  await press(t, '[data-r=yes]'); await sleep(1300);
  ok(/Before you approve, watch the video/.test((await seen(t)).say), 'Approve says to watch, and starts it');
  await past(t.page); await t.page.evaluate(q => document.querySelector(q + 'video')?.pause(), CARD); await sleep(900);
  ok(!/Before you approve/.test((await seen(t)).say), `watched, the line stops asking (${(await seen(t)).say})`);
  await press(t, '[data-r=yes]'); await settles(() => signs(t, 'rs1') === 'Approved/Approved/Approved');
  ok(signs(t, 'rs1') === 'Approved/Approved/Approved', `and one tap approves (${signs(t, 'rs1')})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
  const c = await carousel(browser, origin);
  await press(c, '[data-r=yes]'); await sleep(1500);
  ok(/swipe through all/.test((await seen(c)).say), 'pictures: Approve says to swipe');
  await c.got.swipe(); await sleep(1200);
  ok(!/swipe through all/.test((await seen(c)).say), `swiped, the line stops asking (${(await seen(c)).say})`);
  ok(!c.errors.length, `no page errors (${c.errors})`);
  await c.ctx.close();
}
MORE.push(asked);
// A caption of theirs left in the box, and the team rewrites theirs meanwhile: it is read before theirs can take its place.
async function staledraft(browser, origin) {
  const t = await client(browser, origin);
  const post = async () => { if (!await t.page.locator(CARD.trim()).count()) { await t.page.locator('#svp .svp-c-card [data-id="rs1"][data-c=watch].svp-main1').first().tap(); await sleep(1500); } };
  const editor = async () => { await t.page.locator(CARD + '.svp-c-pen, ' + CARD + 'button:has-text("Change the caption")').first().tap(); await sleep(900); };
  const box = () => t.page.locator('#svp .svp-write textarea');
  await post(); await editor();
  ok(await t.page.locator('#svp .svp-c-theirs').count() === 0, 'nothing extra over a box with no words of theirs');
  await box().fill('My own words from yesterday.');
  await t.page.locator('#svp .svp-write [data-svp=back]').tap(); await sleep(900);
  await editor();
  ok(await t.page.locator('#svp .svp-c-theirs').count() === 0 && await box().inputValue() === 'My own words from yesterday.', 'opened again with the team\'s caption as it was: only their words');
  await t.page.locator('#svp .svp-write [data-svp=back]').tap(); await sleep(900);
  Object.assign(row(t, 'rs1'), { caption: 'The team rewrote this overnight.', updated_at: new Date(Date.now() + 1000).toISOString() });
  await reload(t); await post(); await editor();
  const theirs = await t.page.locator('#svp .svp-c-theirs').innerText().catch(() => '');
  const focused = await box().evaluate(el => document.activeElement === el);
  ok(/The team rewrote this overnight\./.test(theirs) && await box().inputValue() === 'My own words from yesterday.', `theirs is shown over their own words (${theirs.replace(/\s+/g, ' ').slice(0, 100)})`);
  ok(!focused, 'and the keyboard does not come up over it');
  await box().fill('My own words, read against theirs.');
  await t.page.locator('#svp .svp-write .svp-main1').tap(); await sleep(2500);
  ok(row(t, 'rs1').caption === 'My own words, read against theirs.', `their choice is saved (${row(t, 'rs1').caption})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(staledraft);

// On a slow line, what is not looked at yet is not fetched in front of what is.
async function lightopen(browser, origin) {
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  const review = [];
  t.page.on('request', r => { if (/\/js\/sv-\d+-reviewstage-/.test(r.url())) review.push(Date.now()); });
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN, phone: 'next' }), { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof svpReview === 'function' && document.querySelector('#svp .svp-c-card[data-id]'), null, { timeout: 30000 });
  const here = Date.now();
  await sleep(2500);
  ok(!review.length, `the review code of trial reels is not fetched as the app arrives (${review.length} asked)`);
  const pics = () => t.page.evaluate(() => [...document.querySelectorAll('#svp .svp-c-strip > .svp-c-card')].map(c => c.querySelector('.svp-pic img') ? 1 : 0).join(''));
  const first = await pics();
  ok(/^11/.test(first) && /^1{2,3}0+$/.test(first), `only the pictures of the cards in sight and next to them are fetched (${first})`);
  await t.page.evaluate(() => { const s = document.querySelector('#svp .svp-c-strip'); s.scrollTo({ left: s.scrollWidth, behavior: 'instant' }); });
  const came = await t.page.waitForFunction(() => document.querySelector('#svp .svp-c-strip > .svp-c-card:last-child .svp-pic img'), null, { timeout: 8000 }).then(() => true, () => false);
  ok(came, `and a card's picture is fetched once it is reached (${await pics()})`);
  ok(await settles(() => review.length > 0, 20000), `and the review code comes when the line is quiet (${review.length ? Math.round((review[0] - here) / 1000) + ' s' : 'never'})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(lightopen);
// A tap before the app is here: on a slow line that is half a minute, so their post is on the screen at once.
async function peekearly(browser, origin) {
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  let go; const gate = new Promise(done => { go = done; });
  await t.page.route(/\/js\/sv-(?!phone-start)[\w.-]+\.js/, async r => { await gate; await r.fallback().catch(() => {}); });
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN, phone: 'next' }), { waitUntil: 'commit' });
  await t.page.waitForSelector('#svp .svp-c-card[data-id="rs1"] .svp-main1', { timeout: 20000 });
  await t.page.locator('#svp .svp-c-card[data-id="rs1"] .svp-main1').tap();
  const look = () => t.page.evaluate(() => { const p = document.querySelector('#svp .svp-c-peek'); if (!p) return null; const r = p.getBoundingClientRect(), img = p.querySelector('img'); return { words: p.innerText.replace(/\s+/g, ' '), full: r.width >= innerWidth && r.height >= innerHeight - 1, picture: !!img && img.getBoundingClientRect().height > 150 }; });
  await sleep(600);
  const seenPeek = await look(), name = row(t, 'rs1').name, said = String(row(t, 'rs1').caption || '').slice(0, 20).replace(/\s+/g, ' ');
  ok(!!seenPeek && seenPeek.full && seenPeek.words.includes(name) && seenPeek.words.includes(said) && seenPeek.picture, `their post is on the screen at once, picture and words (${seenPeek ? seenPeek.words.slice(0, 90) : 'nothing'})`);
  ok(!!seenPeek && !/Loading|Approval|Tweaks|In Progress|Kasper|SMM|Approve/.test(seenPeek.words), 'with no button that cannot answer yet, and plain words');
  await sleep(10000);
  const onPicture = await t.page.evaluate(() => { const a = document.querySelector('.sv-toast.show')?.getBoundingClientRect(), b = document.querySelector('#svp .svp-c-peekpic')?.getBoundingClientRect(); return !!a && !!b && a.top >= b.top && a.bottom <= b.bottom; });
  ok(onPicture, `and what is said meanwhile lies on the picture, not on the words or where the buttons come (${await toasts(t)})`);
  if (seenPeek) {
    await t.page.locator('#svp .svp-c-peek header button').tap();
    ok(!await look(), 'Back takes them to their posts');
    await t.page.locator('#svp .svp-c-card[data-id="rs1"] .svp-pic').tap();
    ok(!!await look(), 'and the picture opens it again');
  }
  go();
  const m = await until(t, x => x.id === 'rs1', 20000);
  await sleep(1200);
  ok(m.id === 'rs1' && !await look(), `and the app's own screen of that post takes its place (${m.id || 'no post'})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(peekearly);
// Before the app is here their post is already a step of the phone's Back: it leads to their posts, not off the link.
async function peekback(browser, origin) {
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  let go; const gate = new Promise(done => { go = done; });
  await t.page.route(/\/js\/sv-(?!phone-start)[\w.-]+\.js/, async r => { await gate; await r.fallback().catch(() => {}); });
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN, phone: 'next' }), { waitUntil: 'commit' });
  await t.page.waitForSelector('#svp .svp-c-card[data-id="rs1"] .svp-main1', { timeout: 20000 });
  const url = t.page.url(), card = () => t.page.locator('#svp .svp-c-card[data-id="rs1"] .svp-main1'), peek = () => t.page.locator('#svp .svp-c-peek').count();
  const phoneBack = async () => { await t.page.evaluate(() => history.back()); await sleep(1200); };
  await card().tap(); await sleep(600);
  await phoneBack();
  ok(t.page.url() === url && !await peek() && await card().isVisible(), `the phone's Back closes their post and leaves them on their posts (${t.page.url() === url ? 'same page' : 'off the link'})`);
  if (t.page.url() !== url) return void await t.ctx.close();
  await card().tap(); await sleep(600);
  await t.page.locator('#svp .svp-c-peek header button').tap(); await sleep(900);
  ok(!await peek() && !await t.page.evaluate(() => history.state?.svp || 0), 'the arrow does the same, and leaves no step behind');
  await card().tap(); await sleep(600);
  go();
  const m = await until(t, x => x.id === 'rs1', 20000);
  await sleep(1500);
  await phoneBack();
  const after = await seen(t);
  ok(m.id === 'rs1' && t.page.url() === url && !await peek() && !after.id && await card().isVisible(), `once the app has taken over, one Back is their posts again (open: ${after.id || 'nothing'})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(peekback);
// On a slow line the first picture is the wait: it goes ahead of the next card's, and a post tapped meanwhile shows its soft copy, not a grey box.
async function firstcover(browser, origin) {
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  for (const [id, file] of [['rs1', 'FIXTURECOVERONEabcdef123456'], ['rs2', 'FIXTURECOVERTWOabcdef123456']]) row(t, id).thumbnail_url = 'https://lh3.googleusercontent.com/d/' + file;
  const cover = require('fs').readFileSync(require('path').join(__dirname, 'fixtures/frameio-viewer-poster-vertical.png')), asked = [];
  let go, come; const app = new Promise(done => { go = done; }), pictures = new Promise(done => { come = done; });
  await t.page.route(/\/js\/sv-(?!phone-start)[\w.-]+\.js/, async r => { await app; await r.fallback().catch(() => {}); });
  await t.page.route(/googleusercontent\.com\/d\/FIXTURE/, async r => {
    const url = r.request().url(), big = !/=w64\b/.test(url);
    if (big) { asked.push(/ONE/.test(url) ? 1 : 2); await pictures; }
    await r.fulfill({ headers: { 'access-control-allow-origin': '*' }, contentType: 'image/png', body: cover }).catch(() => {});
  });
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN, phone: 'next' }), { waitUntil: 'commit' });
  await t.page.waitForSelector('#svp .svp-c-card[data-id="rs1"] .svp-pic img', { state: 'attached', timeout: 20000 });
  await sleep(1500);
  const priority = await t.page.evaluate(() => document.querySelector('#svp .svp-c-card[data-id="rs1"] .svp-pic img').fetchPriority);
  ok(asked.length && asked.every(n => n === 1) && priority === 'high', `the first picture is asked for first and alone (cards ${asked}; ${priority})`);
  await t.page.locator('#svp .svp-c-card[data-id="rs1"] .svp-main1').tap(); await sleep(600);
  const ground = await t.page.evaluate(() => { const b = document.querySelector('#svp .svp-c-peekpic'); return b ? getComputedStyle(b).backgroundImage.slice(0, 30) : 'no post'; });
  ok(/data:image/.test(ground), `tapped before it is here, their post shows its soft copy (${ground})`);
  come();
  await t.page.waitForTimeout(1500);
  ok(!asked.includes(2), `the next card's picture does not share the line with the app's own files (${asked})`);
  go();
  const followed = await settles(() => asked.includes(2), 20000);
  ok(followed && asked[0] === 1, `and it follows once those are in (${asked})`);
  await sleep(1500);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(firstcover);
// What is shown of a tapped post before the app is here has the shape of the post that takes its place: nothing jumps at the swap.
async function peekshape(browser, origin, width = 390, height = 664, picture = false) {
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width, height, context: { isMobile: true, hasTouch: true } });
  if (picture) Object.assign(row(t, 'rs1'), { asset_url: '', video_status: 'N/A' });
  let go; const gate = new Promise(done => { go = done; });
  await t.page.route(/\/js\/sv-(?!phone-start)[\w.-]+\.js/, async r => { await gate; await r.fallback().catch(() => {}); });
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN, phone: 'next' }), { waitUntil: 'commit' });
  await t.page.waitForSelector('#svp .svp-c-card[data-id="rs1"] .svp-main1', { timeout: 20000 });
  await t.page.locator('#svp .svp-c-card[data-id="rs1"] .svp-main1').tap();
  await sleep(700);
  const shape = root => t.page.evaluate(root => ['.svp-rb', 'h2', '.svp-rvh p', '.svp-rvct', '.svp-pair', '.svp-pair .svp-main1', '.svp-pair .svp-main2', '.svp-rvs', '.svp-rvo'].map(q => { const e = [...document.querySelectorAll(root + ' ' + q)].find(x => x.getBoundingClientRect().height); if (!e) return q + ' none'; const r = e.getBoundingClientRect(); return q + ' ' + [r.left, r.top, r.width, r.height].map(Math.round).join(','); }), root);
  const before = await shape('#svp .svp-c-peek'), sent = JSON.stringify([t.state.upserts, t.state.gateway]), ground = await t.page.evaluate(() => { const p = document.querySelector('#svp .svp-c-peek'); return p ? getComputedStyle(p).backgroundColor : 'no post'; });
  // A press on where a button comes is answered at once, and is not kept: nothing is approved by it later.
  const yes = t.page.locator('#svp .svp-c-peek .svp-pair .svp-main1');
  let answered = '';
  if (await yes.count()) { await yes.tap({ force: true }); await sleep(250); answered = await toasts(t); }
  ok(/One moment/.test(answered), `a press where Approve comes is answered at once (${answered || 'nothing said'})`);
  go();
  await t.page.waitForSelector(CARD + '.svp-pair button', { timeout: 30000 }); await sleep(2000);
  const after = await shape('#svp .svp-rv.is-post'), real = await t.page.evaluate(q => getComputedStyle(document.querySelector(q)).backgroundColor, CARD);
  const off = before.filter((x, i) => { const a = x.split(' ').pop().split(','), b = after[i].split(' ').pop().split(','); return a.length !== b.length || a.some((n, j) => Math.abs(n - b[j]) > 2); }).map(x => `${x} -> ${after[before.indexOf(x)]}`);
  ok(ground === real && !off.length, `the ${picture ? 'picture' : 'video'} post at ${width} looks the same before the app is here: same ground, same places (${ground} -> ${real}; ${off.join('; ') || 'nothing moved'})`);
  ok(sent === JSON.stringify([t.state.upserts, t.state.gateway]) && row(t, 'rs1').caption_status === 'Client Approval', 'and that press approved nothing');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
async function peekshapes(browser, origin) {
  await peekshape(browser, origin);
  await peekshape(browser, origin, 320, 568);
  await peekshape(browser, origin, 390, 664, true);
}
MORE.push(peekshapes);
// The app comes, but not the posts: while they are on their way a tap still shows the post, and when they fail it goes away.
async function peekwaits(browser, origin, posts) {
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  let go; const gate = new Promise(done => { go = done; });
  await t.page.route(/\/js\/sv-(?!phone-start)[\w.-]+\.js/, async r => { await gate; await r.fallback().catch(() => {}); });
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN, phone: 'next' }), { waitUntil: 'commit' });
  await t.page.waitForSelector('#svp .svp-c-card[data-id="rs1"] .svp-main1', { timeout: 20000 });
  await sleep(16000);       // older than the app will take over (150 _calTakeEarlyPostsPage)
  await posts(t, go);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
const peeking = t => t.page.evaluate(() => !!document.querySelector('#svp .svp-c-peek'));
const appHere = t => t.page.waitForFunction(() => typeof svpReview === 'function' && window.svpEarly.box && !window.svpEarly.box.firstChild, null, { timeout: 30000 });
async function peeklate(browser, origin) {
  await peekwaits(browser, origin, async (t, go) => {
    let come; const held = new Promise(done => { come = done; });
    await t.page.route(/rest\/v1\/calendar_posts/, async r => { await held; await r.fallback().catch(() => {}); });
    go(); await appHere(t);
    await t.page.locator('#svp .svp-c-card[data-id="rs1"] .svp-main1').tap();
    await sleep(500);
    ok(await peeking(t), 'the app here and the posts not: a tapped post is on the screen at once');
    come();
    const m = await until(t, x => x.id === 'rs1', 20000);
    await sleep(1200);
    ok(m.id === 'rs1' && !await peeking(t), `and the app's own screen of it takes its place when they come (${m.id || 'no post'})`);
  });
}
MORE.push(peeklate);
async function peekfail(browser, origin) {
  await peekwaits(browser, origin, async (t, go) => {
    let down = true;
    await t.page.route(/rest\/v1\/calendar_posts/, r => down ? r.abort('internetdisconnected') : r.fallback());
    await t.page.locator('#svp .svp-c-card[data-id="rs1"] .svp-main1').tap();
    ok(await peeking(t), 'a post tapped before the app is here is on the screen');
    go();
    const again = t.page.locator('#svp .svp-c-rev [data-c=again]');
    const failed = await again.waitFor({ timeout: 30000 }).then(() => true, () => false);
    await sleep(600);
    ok(failed && !await peeking(t), `the posts did not open: it goes, and that is what is said (${await peeking(t) ? 'still saying the buttons are on their way' : 'gone'})`);
    if (failed && !await peeking(t)) {
      down = false;
      await again.tap();
      ok(await t.page.waitForSelector('#svp .svp-c-card[data-id="rs1"] .svp-main1', { timeout: 15000 }).then(() => true, () => false), 'and "Try again" shows their posts');
    }
  });
}
MORE.push(peekfail);
// Dark chosen on this phone: the first screen is dark before the app is here, not white for half a minute.
async function earlydark(browser, origin) {
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  await t.page.addInitScript(() => {
    try { localStorage.setItem('syncview_theme', 'dark'); } catch (e) {}
    window.__lit = 0; let was = false;
    new MutationObserver(() => { const d = document.documentElement?.getAttribute('data-theme') === 'dark'; if (was && !d) window.__lit++; was = d; }).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-theme'] });
  });
  let go; const gate = new Promise(done => { go = done; });
  await t.page.route(/\/js\/sv-(?!phone-start)[\w.-]+\.js/, async r => { await gate; await r.fallback().catch(() => {}); });
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN, phone: 'next' }), { waitUntil: 'commit' });
  await t.page.waitForSelector('#svp .svp-c-card[data-id="rs1"] .svp-main1', { timeout: 20000 });
  const shade = await t.page.evaluate(() => document.documentElement.getAttribute('data-theme') || 'light');
  ok(shade === 'dark', `the list drawn before the app is dark for who chose dark (${shade})`);
  go();
  await t.page.waitForFunction(() => typeof svpReview === 'function', null, { timeout: 30000 });
  await sleep(2500);
  const after = await t.page.evaluate(() => [document.documentElement.getAttribute('data-theme') || 'light', window.__lit]);
  ok(after[0] === 'dark' && after[1] === 0, `and it stays dark once the app is here, on a first visit too (${after[0]}, turned light ${after[1]} times)`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(earlydark);
// One word for each thing, a button that says what it covers, and nothing of the board's own words.
async function wording(browser, origin) {
  let t = await small(browser, origin);
  await opened(t, 'rs1');
  const at = await t.page.evaluate(q => {
    const b = document.querySelector(q + '[data-r=yes]'), cap = document.querySelector(q + '.svp-rvct'), r = b.getBoundingClientRect(), x = document.createRange(); x.selectNodeContents(b);
    const words = x.getBoundingClientRect();
    return { text: b.textContent, inside: words.top >= r.top && words.bottom <= r.bottom && words.left >= r.left && words.right <= r.right && r.bottom <= innerHeight, caption: Math.round(cap.getBoundingClientRect().height) };
  }, CARD);
  ok(at.text === 'Approve the video, cover and caption', `the button says what it approves (${at.text})`);
  ok(at.inside && at.caption > 30, `and whole on the smallest phone with large letters, the caption still there (${JSON.stringify(at)})`);
  await press(t, '[data-r=no]'); await sleep(900);
  await t.page.locator('.svp-askc textarea').fill('Start faster.'); await t.page.locator('.svp-askc .svp-cancel').tap(); await sleep(900);
  await watched(t); await press(t, '[data-r=yes]'); await sleep(900);
  const asked = await inSheet(t);
  ok(/Your change is not sent yet/.test(asked) && /See my words/.test(asked), `words not sent are asked about in plain words (${asked.replace(/\s+/g, ' ')})`);
  await t.ctx.close();

  t = await client(browser, origin, null, '');
  await t.page.locator('#svp .svp-rvc:not([inert]) [data-r=more]').tap(); await sleep(900);
  const old = await inSheet(t), parts = await t.page.evaluate(() => document.querySelector('#svp .svp-rvc:not([inert]) .svp-tabs').textContent);
  ok(/Scrap this clip/.test(old) && /Visual/.test(parts), `today's page keeps its own words (${parts} | ${old.replace(/\s+/g, ' ')})`);
  await t.ctx.close();
}
MORE.push(wording);
// To take a post off the calendar, in plain words: never the board's "clip", "scrap" or "N/A".
async function removing(browser, origin) {
  const t = await client(browser, origin);
  await opened(t, 'rs1');
  await press(t, '[data-r=more]'); await sleep(900);
  const rows = await inSheet(t);
  ok(/Remove this post/.test(rows) && !/clip|scrap/i.test(rows), `More says "Remove this post" (${rows.replace(/\s+/g, ' ')})`);
  await t.page.locator('.svp-sheet [data-a=scrap]').tap(); await sleep(900);
  const ask = await inSheet(t);
  ok(/Remove this post\?/.test(ask) && /Yes, remove it/.test(ask) && !/clip|scrap|N\/A/i.test(ask), `and the question too (${ask.replace(/\s+/g, ' ')})`);
  await t.page.locator('.svp-sheet .svp-main2').tap(); await sleep(2500);
  const told = await toasts(t);
  ok(/Post removed/.test(told), `and what is said after (${told})`);
  await t.ctx.close();
}
MORE.push(removing);
// An address the team wrote in a message is pressed, not copied by hand, and a pasted picture is not shown as code.
async function teamlinks(browser, origin) {
  const at = new Date().toISOString(), note = (id, role, body) => ({ id, parent_id: '', author: 'Team', role, audience: 'client', is_tweak: false, body, created_at: at, updated_at: at, done: false });
  const t = await client(browser, origin, cards => { cards[0].video_tweaks = JSON.stringify([note('n1', 'smm', 'Like this one: https://example.invalid/reel?a=1&b=2. ![image](https://example.invalid/p.png)'), note('n2', 'client', 'See https://example.invalid/mine')]); });
  await opened(t, 'rs1');
  await t.page.locator(CARD + '[data-r=more]').tap(); await sleep(900);
  await t.page.locator('#svp .svp-sheet [data-a=msg]').tap(); await sleep(1500);
  const m = await t.page.evaluate(() => ({ links: [...document.querySelectorAll('#svp .svp-c-says a')].map(a => a.getAttribute('href')), words: document.querySelector('#svp .svp-c-says').innerText.replace(/\s+/g, ' '), nested: document.querySelectorAll('#svp .svp-c-says button a').length }));
  ok(m.links.includes('https://example.invalid/reel?a=1&b=2') && m.links.includes('https://example.invalid/p.png'), `the team's address and picture are links (${m.links.join(' ')})`);
  ok(!/!\[|\]\(/.test(m.words) && !m.nested, `no code is shown, and no link sits inside a button (${m.words.slice(0, 120)})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(teamlinks);

// A change or a message longer than the server takes is said in the box, before it is sent, and the words stay.
async function toolong(browser, origin) {
  const t = await client(browser, origin);
  await opened(t, 'rs1');
  await press(t, '[data-r=no]'); await sleep(900);
  const box = t.page.locator('.svp-askc textarea'), go = t.page.locator('.svp-askc .svp-main1'), long = 'Please start faster. '.repeat(1000);
  const line = () => t.page.evaluate(() => document.querySelector('.svp-askc .is-long')?.textContent || '');
  await box.fill(long); await sleep(300);
  ok(await go.isDisabled() && /too long to send\. Take out about 1,099 characters/.test(await line()), `a change too long is not sent, and says by how much (${await line()})`);
  await t.page.locator('.svp-askc .svp-cancel').tap(); await sleep(900);
  await press(t, '[data-r=no]'); await sleep(900);
  ok((await box.inputValue()).length >= long.length - 1 && await go.isDisabled() && !!await line(), `closed and opened again, every word is there (${(await box.inputValue()).length})`);
  await box.fill('Start faster.'); await sleep(300);
  ok(!await go.isDisabled() && !await line(), 'shortened, it can be sent');
  await t.page.locator('.svp-askc .svp-cancel').tap(); await sleep(900);
  await press(t, '[data-r=more]'); await sleep(900);
  await t.page.locator('.svp-sheet [data-a=msg]').tap(); await sleep(1500);
  const msg = t.page.locator('#svp .svp-c-talk textarea'), send = t.page.locator('#svp .svp-c-talk .svp-main1'), off = () => t.page.evaluate(() => { const n = document.querySelector('#svp .svp-c-talk .svp-c-off'); return n.hidden ? '' : n.textContent; });
  await msg.fill(long); await sleep(300);
  ok(await send.isDisabled() && /too long to send/.test(await off()), `a message too long is not sent either (${await off()})`);
  await msg.fill('Thank you.'); await sleep(300);
  ok(!await send.isDisabled() && !await off(), 'and shortened, it can');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(toolong);
// A long change with the keyboard up: one thing scrolls, the words, and they get all the room there is.
async function onescroll(browser, origin) {
  for (const [width, height, keys, least] of [[375, 667, 300, 165], [320, 568, 250, 125]]) {
    const t = await client(browser, origin);
    await t.page.setViewportSize({ width, height });
    await opened(t, 'rs1');
    await press(t, '[data-r=no]'); await sleep(900);
    const box = t.page.locator('.svp-askc textarea');
    await box.focus();
    // The keyboard as an iPhone has it: what can be seen gets lower, the page does not.
    await t.page.evaluate(k => { const left = innerHeight - k; Object.defineProperty(visualViewport, 'height', { configurable: true, get: () => left }); visualViewport.dispatchEvent(new Event('resize')); }, keys);
    await box.fill('Please start the video faster and use a brighter picture on the cover. '.repeat(14)); await box.press('End'); await box.pressSequentially(' Thanks.'); await sleep(900);
    const m = await t.page.evaluate(k => {
      const sheet = document.querySelector('.svp-askc'), ta = sheet.querySelector('textarea'), outer = sheet.querySelector('.svp-box'), a = ta.getBoundingClientRect(), b = outer.getBoundingClientRect(), floor = innerHeight - k;
      return { shown: Math.round(Math.min(a.bottom, b.bottom, floor) - Math.max(a.top, b.top, 0)), twice: outer.scrollHeight > outer.clientHeight + 2, atEnd: ta.scrollHeight - ta.scrollTop - ta.clientHeight < 30, send: Math.round(sheet.querySelector('.svp-main1').getBoundingClientRect().bottom - floor) };
    }, keys);
    ok(!m.twice && m.shown >= least && m.send <= 0, `${width}x${height}: one scroll, ${m.shown}px of the words shown, Send above the keyboard (${JSON.stringify(m)})`);
    ok(m.atEnd, `and the line being typed is in sight (${JSON.stringify(m)})`);
    await t.ctx.close();
  }
}
MORE.push(onescroll);

// A part they had approved already, changed by the team while the post is open, is news like any other: said, and a press
// that was already on its way signs nothing.
async function resent(browser, origin) {
  const t = await client(browser, origin, cards => Object.assign(cards[0], { caption_status: 'Approved' }));
  await watch(t, 'rs1');
  Object.assign(row(t, 'rs1'), { caption: 'Free for a week, no card.', caption_status: 'Client Approval', caption_status_at: new Date().toISOString(), updated_at: new Date().toISOString() });
  await readAgain(t.page, 'client'); await sleep(100);
  await press(t, '[data-r=yes]'); await sleep(2500);
  const m = await seen(t);
  ok(signs(t, 'rs1') === unsigned && /The caption was just changed\. Read it again\./.test(m.say), `a caption sent again is said, and the press on its way signs nothing (${signs(t, 'rs1')} | ${m.say})`);
  await press(t, '[data-r=yes]'); await settles(() => signs(t, 'rs1') === 'Approved/Approved/Approved');
  ok(signs(t, 'rs1') === 'Approved/Approved/Approved', `and the next press, with it on screen, approves (${signs(t, 'rs1')})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(resent);
// A cover they went to and left while its place was still blank has not been seen: it may arrive a moment later.
async function blankcover(browser, origin) {
  const held = [], picture = require('fs').readFileSync(require('path').join(__dirname, 'fixtures', 'frameio-viewer-poster-vertical.png'));
  const t = await client(browser, origin, cards => { cards[0].thumbnail_url = origin + '/slowcover.png'; });
  await t.ctx.route(/slowcover/, r => void held.push(() => r.fulfill({ contentType: 'image/png', body: picture })));
  await opened(t, 'rs1');
  await watched(t); await readAgain(t.page, 'client'); await sleep(800);
  const swap = t.page.locator(CARD + '.svp-rvsw');
  await swap.tap(); await sleep(1000);
  await swap.tap(); await sleep(600);
  for (const go of held.splice(0)) go();
  await sleep(1500);
  await press(t, '[data-r=yes]'); await sleep(2500);
  const m = await seen(t);
  ok(signs(t, 'rs1') === unsigned && m.part === 'graphic' && /Here is the cover/.test(m.say), `the cover is shown before it is approved (${signs(t, 'rs1')} | ${m.part} | ${m.say})`);
  await press(t, '[data-r=yes]'); await settles(() => signs(t, 'rs1') === 'Approved/Approved/Approved');
  ok(signs(t, 'rs1') === 'Approved/Approved/Approved', `seen, one press approves (${signs(t, 'rs1')})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(blankcover);
// Their own Undo keeps what they watched, but not for a new file the team sends under the same link a moment later.
async function owncut(browser, origin) {
  for (const again of [false, true]) {
    const t = await client(browser, origin);
    await watch(t, 'rs1');
    await press(t, '[data-r=yes]'); await settles(() => signs(t, 'rs1') === 'Approved/Approved/Approved'); await sleep(900);
    // The server's side of the Undo, as it projects it onto the card: waiting again, each part with a new time.
    const back = new Date().toISOString(), parts = ['video', 'graphic', 'caption'];
    Object.assign(row(t, 'rs1'), { status: 'Client Approval', updated_at: back }, Object.fromEntries(parts.flatMap(k => [[k + '_status', 'Client Approval'], [k + '_status_at', back], ['client_' + k + '_approved_at', '']])));
    await t.page.locator('.sv-toast button', { hasText: 'Undo' }).tap(); await sleep(3500);
    await readAgain(t.page, 'client'); await sleep(2000);
    if (again) { newTurn(t, 'video'); await readAgain(t.page, 'client'); await sleep(2000); }
    await press(t, '[data-r=yes]'); await sleep(2500);
    const m = await seen(t);
    if (again) ok(row(t, 'rs1').video_status === 'Client Approval' && /watch the video/i.test(m.say), `a new cut after their Undo is watched before it is approved (${signs(t, 'rs1')} | ${m.say})`);
    else ok(signs(t, 'rs1') === 'Approved/Approved/Approved', `their own Undo keeps what they watched (${signs(t, 'rs1')} | ${m.say})`);
    ok(!t.errors.length, `no page errors (${t.errors})`);
    await t.ctx.close();
  }
}
MORE.push(owncut);
// A cover that had not arrived when the video began: the way to it is there at once, not at the next drawing.
async function coverdoor(browser, origin) {
  const t = await client(browser, origin, cards => { cards[0].thumbnail_url = origin + '/slowcover2.png'; });
  await t.ctx.route(/slowcover2/, () => {});
  await opened(t, 'rs1');
  await t.page.locator(CARD + '.svp-rvp').tap(); await sleep(1500);
  const swap = t.page.locator(CARD + '.svp-rvsw');
  ok(await swap.isVisible() && /See the cover/.test(await swap.textContent()), 'the video is running: "See the cover" is on the screen');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(coverdoor);
// Weak eyes and unsteady hands: every screen and sheet is measured, light on a usual phone, dark on the narrowest with large
// letters. Posters and video are plain white, the worst that can lie behind white words.
const eyesLib = require('./helpers/phone-eyes-lib.js');
async function eyesWalk(t, each) {
  const p = t.page, back = async () => { await p.evaluate(() => history.back()); await sleep(1100); }, sheet = async () => { if (await p.locator(sheetGone).count()) await back(); };
  // Approve, and answer each question that comes first (watched too little, words not sent yet) with "approve anyway".
  const yes = async () => { await press(t, '[data-r=yes]'); await sleep(2500); for (let n = 0; n < 3 && await p.locator(sheetGone + ' .svp-main2').count(); n++) { await p.locator(sheetGone + ' .svp-main2').tap(); await sleep(1500); } };
  await each('first screen');
  await p.locator('#svp .svp-c-card[data-id="rs1"] .svp-main1').tap(); await until(t, x => x.id === 'rs1'); await sleep(1400);
  await each('a post, not played');
  await press(t, '[data-r=yes]'); await sleep(1200);
  await each('asked to watch first');
  await p.evaluate(q => document.querySelector(q + 'video')?.pause(), CARD); await sleep(500);
  if (await p.locator(CARD + '.svp-rvmore').isVisible() && await p.locator(CARD + '.svp-rvmore').innerText() === 'more') { await p.locator(CARD + '.svp-rvmore').tap(); await sleep(400); }
  await each('the caption open');
  await press(t, '[data-r=more]'); await sleep(900);
  await each('the More sheet');
  await p.locator('#svp .svp-sheet [data-a=msg]').tap(); await sleep(1500);
  await each('messages');
  await back(); await sheet();
  await press(t, '[data-r=no]'); await sleep(900);
  await each('ask for a change, empty');
  await p.locator('.svp-askc textarea').fill('Start faster, please.'); await sleep(300);
  await each('ask for a change, written');
  await back();
  await p.evaluate(q => { const x = document.querySelector(q + '.svp-rvct'); if (x) x.scrollTop = x.scrollHeight; }, CARD); await sleep(600);
  await press(t, '[data-r=yes]'); await sleep(900);
  await each('the question before approve');
  await sheet();
  await p.locator(CARD + '.svp-rvcap .svp-c-pen').tap(); await sleep(900);
  await each('writing a caption');
  await back();
  await press(t, '[data-r=more]'); await sleep(900);
  await p.locator('#svp .svp-sheet [data-a=scrap]').tap(); await sleep(900);
  await each('remove this post');
  await back(); await sheet();
  await yes(); await sleep(900);
  await each('just approved');
  await back();
  await p.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(1500);
  await each('the calendar');
  await p.locator('#svp .svp-c-cal .svp-c-id [data-c=more], #svp .svp-c-cal .svp-c-top [data-c=more]').first().tap(); await sleep(900);
  await each('settings');
  await back();
  await p.locator('#svp [data-c=new], #svp [data-c=newday]').first().tap(); await sleep(900);
  await each('suggest a post');
  await back();
  await p.locator('#svp .svp-c-bar [data-c-go=review]').tap(); await sleep(1200);
  await each('the first screen again');
  await p.locator('#svp .svp-c-card .svp-main1').first().tap(); await sleep(2200);
  await watched(t); await sleep(600);
  await press(t, '[data-r=no]'); await sleep(900);
  await p.locator('.svp-askc textarea').fill('Use the other opening.');
  // Sideways, the sheet lays itself out again a moment after the box takes focus (the button moves): tapped after that.
  await p.waitForFunction(() => innerHeight >= 520 || document.documentElement.classList.contains('svp-typing'), null, { timeout: 5000 });
  await p.locator('.svp-askc .svp-main1').tap(); await p.locator('.svp-askc:not([data-gone])').waitFor({ state: 'detached', timeout: 5000 }); await sleep(3500);
  await each('a change sent');
  t.state.writeOffline = true; await p.context().setOffline(true); await sleep(900);
  await watched(t); await press(t, '[data-r=yes]'); await sleep(3000);
  await each('approved with the line down');
  await p.context().setOffline(false); t.state.writeOffline = false; await sleep(4000);
  for (let i = 0; i < 6 && await p.locator(CARD + '[data-r=yes]').count(); i++) { await watched(t); await yes(); }
  await sleep(1500);
  await each('everything answered');
  await back();
  await p.locator('#svp .svp-c-mail:not([hidden])').first().waitFor({ timeout: 3000 }).catch(() => {});
  await each('the first screen afterwards');
}
async function eyesPage(browser, origin, width, height, motion, insets) {
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width, height, context: { isMobile: true, hasTouch: true } });
  const white = eyesLib.whitePng(), at = new Date().toISOString();
  await t.ctx.route(/media\.fixture\.test\/poster/, r => r.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: white }));
  t.state.cards.splice(3); shared(t.state.cards);
  t.state.cards[0].video_tweaks = JSON.stringify([{ id: 'n1', parent_id: '', author: 'Team', role: 'smm', audience: 'client', is_tweak: false, body: 'The intro is two seconds shorter now.', created_at: at, updated_at: at, done: false }]);
  if (motion) await t.page.emulateMedia({ reducedMotion: motion });
  // A notch and a home bar, as the phone reports them (Chromium only; asked for before the page is drawn).
  if (insets) await (await t.ctx.newCDPSession(t.page)).send('Emulation.setSafeAreaInsetsOverride', { insets });
  t.page.setDefaultTimeout(10000);
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }) + '&phone=next', { waitUntil: 'domcontentloaded' });
  await t.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(1500);
  await t.page.addStyleTag({ content: 'video { filter: brightness(0) invert(1) !important; }' });
  return t;
}
async function eyes(browser, origin) {
  // The two walks run side by side: the same screens, half the waiting.
  await Promise.all([['light', 390, 664], ['dark', 320, 568]].map(async ([theme, width, height]) => {
    const t = await eyesPage(browser, origin, width, height);
    if (theme === 'dark') { await t.page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await large(t); await sleep(600); }
    await eyesWalk(t, async name => {
      await t.page.waitForFunction(() => !document.querySelector('#svp .is-calm'), null, { timeout: 5000 }).catch(() => {});
      const c = await eyesLib.contrast(t.page), g = await eyesLib.targets(t.page), f = theme === 'light' ? await eyesLib.focus(t.page) : [];
      const bad = [...c.map(x => `hard to read ${x.ratio}:1 ${JSON.stringify(x.what)} on ${x.on}`), ...g.small.map(x => 'small ' + x), ...g.close.map(x => 'close ' + x), ...g.unnamed.map(x => 'no name ' + x), ...f];
      ok(!bad.length, `${theme}, ${name}: read, pressed and found with ease${bad.length ? ' — ' + bad.slice(0, 4).join('; ') : ''}`);
    });
    await t.ctx.close();
  }));
}
MORE.push(eyes);

// Held sideways: every screen at four sizes, the two with a notch telling the page what to keep clear of. Nothing to press is
// small, cut off, or under the notch or the home bar.
async function sideways(browser, origin) {
  await Promise.all([[667, 375, 0], [844, 390, 47], [932, 430, 59], [568, 320, 0]].map(async ([width, height, side]) => {
    // Only Chromium can be told there is a notch; the iPhone's engine walks the same sizes without one.
    if (browser.browserType().name() !== 'chromium') side = 0;
    const floor = side ? 21 : 0, t = await eyesPage(browser, origin, width, height, null, side ? { top: 0, left: side, right: side, bottom: floor } : null);
    let last = 'the start';
    await eyesWalk(t, async name => {
      await t.page.waitForFunction(() => !document.querySelector('#svp .is-calm'), null, { timeout: 5000 }).catch(() => {});
      const g = await eyesLib.targets(t.page), m = await eyesLib.edges(t.page, side, floor);
      const bad = [...g.small.map(x => 'small ' + x), ...g.close.map(x => 'close ' + x), ...g.unnamed.map(x => 'no name ' + x), ...m];
      ok(!bad.length, `${width}x${height}, ${name}: everything in reach${bad.length ? ' — ' + bad.slice(0, 4).join('; ') : ''}`);
      last = name;
    }).catch(e => ok(false, `${width}x${height}: the walk stopped after "${last}" (${e.message.split('\n').slice(0, 5).join(' ')})`));
    await t.ctx.close();
  }));
}
MORE.push(sideways);

// They asked their phone for stillness: nothing slides, grows or flies.
async function eyesstill(browser, origin) {
  const t = await eyesPage(browser, origin, 390, 664, 'reduce'), p = t.page;
  const still = async (name, act) => {
    await act();
    const found = new Set();
    for (const wait of [20, 60, 120]) { await sleep(wait); for (const m of await eyesLib.moving(p)) found.add(m); }
    ok(!found.size, `stillness asked for: nothing moves on ${name}${found.size ? ' — ' + [...found].join('; ') : ''}`);
    await sleep(1300);
  };
  const back = () => p.evaluate(() => history.back());
  await still('opening a post', () => p.locator('#svp .svp-c-card[data-id="rs1"] .svp-main1').tap());
  await still('play', () => press(t, '.svp-rvp'));
  await p.evaluate(q => document.querySelector(q + 'video')?.pause(), CARD); await sleep(900);
  await still('the More sheet', () => press(t, '[data-r=more]'));
  await still('closing it', back);
  await still('asking for a change', () => press(t, '[data-r=no]'));
  await still('closing that', back);
  await watched(t);
  await still('approve, and the small message', () => press(t, '[data-r=yes]'));
  await still('back to the first screen', back);
  await still('the calendar', () => p.locator('#svp .svp-c-bar [data-c-go=calendar]').tap());
  await still('the next month', () => p.locator('#svp .svp-c-top [data-c=next]').tap());
  await still('suggesting a post', () => p.locator('#svp [data-c=new], #svp [data-c=newday]').first().tap());
  await still('closing it again', back);
  await t.ctx.close();
}
MORE.push(eyesstill);

// The keyboard is up and the phone is turned over and back: in every box they write in, the line they are on and the button
// that sends it stay in sight, and nothing they typed is lost.
const KEYS_UP = '(() => { Object.defineProperty(visualViewport, "height", { configurable: true, get: () => Math.round(innerHeight * (window.__keys || 1)) }); })()';
async function turnedtyping(browser, origin) {
  const long = 'Please start the video faster and use a brighter picture on the cover. '.repeat(8), more = async (t, name) => { await press(t, '[data-r=more]'); await sleep(900); await t.page.locator(`#svp .svp-sheet [data-a=${name}]`).tap(); await sleep(1500); };
  const suggest = async t => { await t.page.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(1500); await t.page.locator('#svp [data-c=new], #svp [data-c=newday]').first().tap(); await sleep(900); };
  const boxes = [
    ['a change', async t => { await opened(t, 'rs1'); await press(t, '[data-r=no]'); await sleep(900); }, '.svp-askc textarea', '.svp-askc .svp-main1'],
    ['a caption', async t => { await opened(t, 'rs1'); await t.page.locator(CARD + '.svp-rvcap .svp-c-pen').tap(); await sleep(900); }, '.svp-write textarea', '.svp-write .svp-main1'],
    ['a message', async t => { await opened(t, 'rs1'); await more(t, 'msg'); }, '.svp-c-talk textarea', '.svp-c-talk .svp-main1'],
    ['a suggestion', suggest, '.svp-c-new textarea >> nth=1', '.svp-c-send .svp-main1'],
  ];
  for (const [w, h] of [[390, 844], [320, 568]]) {
    await Promise.all(boxes.map(async ([name, open, bsel, ssel]) => {
      const t = await eyesPage(browser, origin, w, h);
      await t.page.evaluate(KEYS_UP);
      await open(t);
      const box = t.page.locator('#svp ' + bsel), said = () => t.page.evaluate(() => visualViewport.dispatchEvent(new Event('resize')));
      await box.focus(); await t.page.evaluate(() => { window.__keys = .55; }); await said();
      await box.fill(long); await box.press('End'); await box.pressSequentially(' Last words.'); await sleep(900);
      for (const [how, width, height] of [['upright', w, h], ['turned sideways', h, w], ['turned back', w, h]]) {
        if (how !== 'upright') { await t.page.setViewportSize({ width, height }); await sleep(500); await said(); await sleep(900); }
        const m = await t.page.evaluate(ssel => {
          const ta = document.activeElement, floor = visualViewport.height, send = [...document.querySelectorAll('#svp ' + ssel)].find(x => x.checkVisibility() && !x.closest('[inert]'));
          if (ta?.tagName !== 'TEXTAREA' || !send) return { lost: ta?.tagName };
          let top = 0, bot = floor;
          for (let n = ta.parentElement; n && n.id !== 'svp'; n = n.parentElement) if (getComputedStyle(n).overflowY !== 'visible') { const r = n.getBoundingClientRect(); top = Math.max(top, r.top); bot = Math.min(bot, r.bottom); }
          const a = ta.getBoundingClientRect(), b = send.getBoundingClientRect(), css = getComputedStyle(ta), line = parseFloat(css.lineHeight) || 20;
          const caret = a.bottom - parseFloat(css.paddingBottom) - line / 2 - (ta.scrollHeight - ta.scrollTop - ta.clientHeight);     // they are at the end of their words
          const on = document.elementsFromPoint(b.left + b.width / 2, b.top + b.height / 2).find(n => n.id !== 'svpRim');
          return { line: caret > top - 2 && caret < bot + 2, room: Math.round(Math.min(a.bottom, bot) - Math.max(a.top, top) - line), send: b.top >= 0 && b.bottom <= floor + 1 && b.left >= 0 && b.right <= innerWidth + 1 && (on === send || send.contains(on)), letters: ta.value.length };
        }, ssel);
        ok(m.line && m.room >= 0 && m.send && m.letters === long.length + 12, `${w}x${h}, ${name}, keyboard up, ${how}: their line and the button in sight, nothing lost (${JSON.stringify(m)})`);
      }
      await t.ctx.close();
    }));
  }
}
MORE.push(turnedtyping);

// Turned over, Approve can arrive where the thumb was about to press something else: for a moment a press signs nothing, on
// the post and in the sheet, and a moment later it does.
async function turnedtap(browser, origin) {
  const t = await client(browser, origin), p = t.page, unsigned_ = () => signs(t, 'rs1') === 'Client Approval/Client Approval/Client Approval';
  await watch(t, 'rs1');
  // The video keeps its place, playing or paused, through a turn and back.
  const film = () => p.evaluate(q => { const v = document.querySelector(q + 'video'); return { at: v.currentTime, paused: v.paused }; }, CARD), turn = async (width, height) => { await p.setViewportSize({ width, height }); await sleep(800); };
  await p.locator(CARD + '.svp-rvp').tap(); await sleep(1800);
  const a = await film(); await turn(844, 390); const b = await film(); await turn(390, 664); const c = await film();
  ok(!a.paused && !b.paused && !c.paused && a.at > .5 && b.at > a.at && c.at > b.at, `a playing video goes on from where it was (${JSON.stringify([a, b, c])})`);
  await p.evaluate(q => document.querySelector(q + 'video').pause(), CARD); await sleep(400);
  const d = await film(); await turn(844, 390); await turn(390, 664); const e = await film();
  ok(d.paused && e.paused && Math.abs(e.at - d.at) < .05, `a paused one stays where it was (${JSON.stringify([d, e])})`);
  await sleep(900);
  const tapAt = async sel => { const r = await p.locator(sel).first().evaluate(b => { const x = b.getBoundingClientRect(); return [x.left + x.width / 2, x.top + x.height / 2]; }); await p.touchscreen.tap(...r); };
  await p.setViewportSize({ width: 844, height: 390 }); await sleep(150);
  await tapAt(CARD + '.svp-pair [data-r=yes]'); await sleep(1500);
  ok(unsigned_(), `a press on Approve as the phone turns signs nothing (${signs(t, 'rs1')})`);
  await press(t, '[data-r=more]'); await sleep(900);
  await p.setViewportSize({ width: 390, height: 844 }); await sleep(150);
  await tapAt('.svp-sheet:not([data-gone]) .svp-row'); await sleep(1500);
  ok(unsigned_() && await p.locator('.svp-sheet:not([data-gone])').count() === 1, `nor on a row of the sheet that moved (${signs(t, 'rs1')})`);
  await p.evaluate(() => history.back()); await sleep(1100);
  await p.setViewportSize({ width: 844, height: 390 }); await sleep(1500);
  await tapAt(CARD + '.svp-pair [data-r=yes]'); await sleep(2500);
  ok(signs(t, 'rs1') === 'Approved/Approved/Approved', `and once it has come to rest, Approve signs (${signs(t, 'rs1')})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(turnedtap);

// end of area 2.


/* ---- calendar, suggesting a post, trials, picture posts ---- */
// (area 3 adds here)

// A client link with versions A and B of one post, on the next look, with that post open.
async function twoVersions(browser, origin) {
  const C = await clientTrials(browser, origin, { view: '', width: 390, height: 664, context: { isMobile: true, hasTouch: true }, trials: { rs1: { letters: 'AB', hand: { B: ['video', 'thumbnail', 'caption'] } } } });
  await C.page.addInitScript(() => { localStorage.setItem('sv-phone-ui', 'new'); localStorage.setItem('sv-client-next', '1'); });
  await C.page.goto(C.url('month'), { waitUntil: 'domcontentloaded' });
  await C.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(2500);
  await C.page.locator('#svp .svp-c-card[data-id=rs1] .svp-main1').tap(); await sleep(2000);
  C.text = () => C.page.locator(CARD.trim()).innerText().then(x => x.replace(/\s+/g, ' '));
  C.approve = async letter => {
    await watched(C); await sleep(400);
    await C.page.locator(CARD + '[data-r=yes]').tap(); await sleep(1800);
    if (C.part('rs1', 'video', letter) !== 'Approved') await C.page.locator(CARD + '[data-r=yes]').tap().catch(() => {});
    await C.until(() => C.part('rs1', 'video', letter) === 'Approved'); await sleep(1500);
  };
  return C;
}
const asking = C => C.page.locator('.svp-askc textarea');

// Words typed about one trial version never stand in the box of the other.
async function versionwords(browser, origin) {
  const C = await twoVersions(browser, origin);
  await C.page.locator(CARD + '[data-r=no]').tap(); await sleep(900);
  await asking(C).fill('Only about version A'); await C.page.locator('.svp-askc [data-k=cancel]').tap(); await sleep(700);
  // Words still in the box are asked about before an approval (the walk `unsent`): approving without them is a choice.
  await watched(C); await sleep(400);
  await C.page.locator(CARD + '[data-r=yes]').tap(); await sleep(1800);
  const without = C.page.getByRole('button', { name: 'Approve without sending' });
  ok(await without.isVisible(), 'words about version A are asked about before it is approved');
  await without.tap(); await C.until(() => C.part('rs1', 'video', 'A') === 'Approved'); await sleep(1500);
  ok(/Version B/.test(await C.text()), 'version B is on show after A is approved');
  await C.page.locator(CARD + '[data-r=no]').tap(); await sleep(900);
  ok(await asking(C).inputValue() === '', `the box for version B is empty, not holding what was written about A (${await asking(C).inputValue()})`);
  await asking(C).fill('Only about version B'); await C.page.locator('.svp-askc [data-k=cancel]').tap(); await sleep(700);
  await C.page.locator(CARD + '[data-r=no]').tap(); await sleep(900);
  ok(await asking(C).inputValue() === 'Only about version B', `and keeps its own words (${await asking(C).inputValue()})`);
  ok(!C.errors.length, `no page errors (${C.errors})`);
  await C.close();
}
MORE.push(versionwords);

// An answer about version B that was not saved after all (kept without internet, then given up) says so on B and puts its
// words back in B's box, never in the box of the card's own version.
async function versionback(browser, origin) {
  const C = await twoVersions(browser, origin);
  await C.approve('A');
  C.hook = b => b.action === 'answer' ? { drop: true } : null;       // the version never hears it either
  C.state.writeOffline = true;
  await C.page.locator(CARD + '[data-r=no]').tap(); await sleep(900);
  await asking(C).fill('Only about B, sent without internet'); await C.page.locator('.svp-askc .svp-main1').tap(); await sleep(2500);
  // Eight days later it is given up (185), and the version's own job with it.
  await C.page.evaluate(() => { const q = 'sv-client-review-queue-v1', all = JSON.parse(localStorage.getItem(q) || '{}'); for (const k in all) all[k].at -= 8 * 864e5; localStorage.setItem(q, JSON.stringify(all));
    for (const k of Object.keys(localStorage)) if (/trv|trial/i.test(k)) localStorage.removeItem(k); });
  C.state.writeOffline = false; await C.page.evaluate(() => dispatchEvent(new Event('online'))); await sleep(5000);
  const kept = await C.page.evaluate(() => Object.entries(JSON.parse(localStorage.getItem('sv-phone-client-words-v1') || '{}')).filter(([k]) => k.includes('|rs1|')).map(([k, v]) => [k.split('|').slice(1).join('|'), v.t]));
  const box = async () => { await C.page.locator(CARD + '[data-r=no], ' + CARD + '[data-r=again]').first().tap(); await sleep(900); return asking(C).inputValue(); };
  const main = kept.filter(([k]) => k === 'rs1|video' || k === 'rs1|video|unsent'), b = kept.filter(([k]) => k === 'rs1|video|B' || k === 'rs1|video|B|unsent');
  ok(!main.length && b.some(([k, t]) => k === 'rs1|video|B' && t === 'Only about B, sent without internet') && b.some(([k]) => k.endsWith('unsent')), `the words and the notice are kept under version B (${JSON.stringify(kept)})`);
  // The page again, with the version's own job gone too: B's video waits, and its box holds the words as they were typed.
  await C.page.evaluate(() => { for (const k of Object.keys(localStorage)) if (/trv|trial/i.test(k)) localStorage.removeItem(k); });
  await C.page.reload({ waitUntil: 'domcontentloaded' }); await C.page.waitForSelector('#svp', { timeout: 30000 }); await sleep(5000);
  if (!await C.page.locator(CARD.trim()).count()) { await C.page.locator('#svp .svp-c-card[data-id=rs1] .svp-main1').tap(); await sleep(2000); }
  const typed = await box();
  ok(typed === 'Only about B, sent without internet', `and are back in B's box, as typed (${typed})`);
  ok(!C.errors.length, `no page errors (${C.errors})`);
  await C.close();
}
MORE.push(versionback);

// The same for an Approve of version B.
async function versionbackyes(browser, origin) {
  const C = await twoVersions(browser, origin);
  await C.approve('A');
  C.hook = b => b.action === 'answer' || b.action === 'read' ? { drop: true } : null;
  await watched(C); await sleep(400);
  C.state.writeOffline = true;
  await C.page.locator(CARD + '[data-r=yes]').tap(); await sleep(1800);
  await C.page.locator(CARD + '[data-r=yes]').tap({ timeout: 2000 }).catch(() => {}); await sleep(2000);
  await C.until(() => C.page.evaluate(() => _calCrqHeld('rs1', 'video') && _calCrqHeld('rs1', 'caption')), 60000);
  await C.page.evaluate(() => { const q = 'sv-client-review-queue-v1', all = JSON.parse(localStorage.getItem(q) || '{}'); for (const k in all) all[k].at -= 8 * 864e5; localStorage.setItem(q, JSON.stringify(all)); });
  C.state.writeOffline = false; await C.page.evaluate(() => dispatchEvent(new Event('online'))); await sleep(5000);
  const unsent = () => C.page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('sv-phone-client-words-v1') || '{}')).filter(k => /\|rs1\|.*unsent$/.test(k)).map(k => k.split('|').slice(1).join('|')));
  await C.until(async () => (await unsent()).length, 20000);   // a busy machine takes longer to give up on the old answers
  const keys = await unsent();
  ok(keys.length && keys.every(k => /\|B\|unsent$/.test(k)), `the "not saved" notice of version B is kept under version B (${keys.join(', ')})`);
  ok(!C.errors.length, `no page errors (${C.errors})`);
  await C.close();
}
MORE.push(versionbackyes);

// A phone keyboard leaves a space after the last word: sent words are still not left in the box for next time.
async function sentwords(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  await press(t, '[data-r=no]'); await sleep(900);
  await asking(t).fill('Make the start shorter \n'); await t.page.locator('.svp-askc .svp-main1').tap();
  await settles(() => row(t, 'rs1').video_status === 'Tweaks Needed'); await sleep(1500);
  const left = await t.page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('sv-phone-client-words-v1') || '{}')).filter(k => /\|rs1\|video$/.test(k)));
  ok(row(t, 'rs1').video_status === 'Tweaks Needed' && !left.length, `sent, the words are not kept for the box (${signs(t, 'rs1')} ${left})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(sentwords);

// A link whose first post is three pictures. drive(id) says whether that picture's bytes arrive.
async function slidePost(browser, origin, drive) {
  const folder = 'https://drive.google.com/drive/folders/FOLDERONE_abcdefgh123', cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const picture = require('fs').readFileSync(require('path').join(__dirname, 'fixtures', 'frameio-viewer-poster-vertical.png'));
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  Object.assign(t.state.cards[0], { thumbnail_url: '', asset_url: folder });
  await t.page.route(/thumbnail-folder-resolve/, r => { const ids = [1, 2, 3].map(i => 'AAAAAAAAAAAAAAAA' + i);
    return r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: cors }) : r.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify({ ok: true, state: 'ok', count: 3, first_file_id: ids[0], file_ids: ids }) }); });
  await t.page.route(/drive\.google\.com\/thumbnail|googleusercontent\.com/, r => drive(r.request().url()) ? r.fulfill({ headers: cors, contentType: 'image/png', body: picture }) : r.abort());
  await t.page.addInitScript(() => { localStorage.setItem('sv-phone-ui', 'new'); localStorage.setItem('sv-client-next', '1'); });
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
  await t.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(1500);
  await watch(t, 'rs1'); await sleep(900);
  t.slide = async i => { await t.page.evaluate(([q, i]) => { const b = document.querySelector(q + '.svp-slides'); b.scrollTo({ left: i * b.clientWidth, behavior: 'instant' }); }, [CARD, i]); await sleep(600); };
  t.drawn = i => t.page.evaluate(([q, i]) => document.querySelector(q + '.svp-slides').children[i].naturalWidth, [CARD, i]);
  return t;
}

// One picture of several does not arrive: it says which, asks for it again, and the post can then be approved.
async function deadpicture(browser, origin) {
  let down = true;
  const t = await slidePost(browser, origin, url => !(down && /A2\b/.test(url)));
  for (const i of [1, 2]) await t.slide(i);
  await press(t, '[data-r=yes]'); await sleep(1600);
  const say = (await seen(t)).say;
  ok(row(t, 'rs1').graphic_status === 'Client Approval' && /Picture 2 did not open/.test(say) && !/swipe through all/.test(say), `not approved, and it says which picture did not open (${say})`);
  await t.slide(1);
  ok(await t.page.locator(CARD + '.svp-gone').isVisible(), 'and the picture\'s place says so');
  down = false;
  await t.slide(2); await t.slide(1); await sleep(900);
  ok(await t.drawn(1) > 0 && !await t.page.locator(CARD + '.svp-gone').isVisible(), `swiped back to, the picture is fetched again (${await t.drawn(1)})`);
  await press(t, '[data-r=yes]'); await settles(() => row(t, 'rs1').graphic_status === 'Approved');
  ok(row(t, 'rs1').graphic_status === 'Approved', `and can be approved (${signs(t, 'rs1')})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(deadpicture);

// A picture of several still on its way shimmers in its place; once it is here it does not.
async function slidecoming(browser, origin) {
  let come; const arrive = new Promise(done => { come = done; });
  const folder = 'https://drive.google.com/drive/folders/FOLDERONE_abcdefgh123', cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const picture = require('fs').readFileSync(require('path').join(__dirname, 'fixtures', 'frameio-viewer-poster-vertical.png'));
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  Object.assign(t.state.cards[0], { thumbnail_url: '', asset_url: folder, video_status: 'N/A' });
  const ids = [1, 2, 3].map(i => 'AAAAAAAAAAAAAAAA' + i);
  let list; const listed = new Promise(done => { list = done; });
  await t.page.route(/thumbnail-folder-resolve/, async r => { if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors }); await listed; await r.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify({ ok: true, state: 'ok', count: 3, first_file_id: ids[0], file_ids: ids }) }).catch(() => {}); });
  await t.page.route(/drive\.google\.com\/thumbnail|googleusercontent\.com/, async r => { await arrive; await r.fulfill({ headers: cors, contentType: 'image/png', body: picture }).catch(() => {}); });
  await t.page.addInitScript(() => { localStorage.setItem('sv-phone-ui', 'new'); localStorage.setItem('sv-client-next', '1'); });
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
  await t.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(1200);
  await t.page.locator('#svp .svp-c-card[data-id="rs1"] .svp-main1').tap(); await sleep(1500);
  const ground = await t.page.evaluate(q => { const s = getComputedStyle(document.querySelector(q + '.svp-rvs')); return s.animationName + (/gradient/.test(s.backgroundImage) ? ' ground' : ' bare'); }, CARD);
  ok(ground === 'svp-shimmer ground', `while it is not known which pictures there are, their place shimmers (${ground})`);
  list(); await sleep(900);
  const known = await t.page.evaluate(q => getComputedStyle(document.querySelector(q + '.svp-rvs')).animationName, CARD);
  ok(known === 'none', `and stops once it is known (${known})`);
  const look = () => t.page.evaluate(q => { const m = document.querySelector(q + '.svp-slides img'); if (!m) return 'no picture place'; const s = getComputedStyle(m); return s.animationName + (/gradient/.test(s.backgroundImage) ? ' ground' : ' bare'); }, CARD);
  const before = await look();
  come(); await sleep(1500);
  const after = await look();
  ok(before === 'svp-shimmer ground' && after === 'none bare', `a picture on its way shimmers and stops once it is here (${before} -> ${after})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(slidecoming);

// A suggestion typed and never sent is not forgotten out of sight: the calendar says there is one to finish.
async function ideadraft(browser, origin) {
  const t = await making(browser, origin);
  await clientCalendar(t);
  const button = () => t.page.locator('#svp .svp-c-rows [data-c=new]').innerText();
  ok(await button() === 'Suggest a post', `nothing typed: the button offers one (${await button()})`);
  await t.page.locator('#svp .svp-c-rows [data-c=new]').tap(); await sleep(900);
  await t.page.locator('.svp-c-new textarea[data-f=name]').fill('Half an idea');
  await t.page.locator('.svp-c-new .svp-ph [data-svp=back]').tap(); await sleep(900);
  ok(await button() === 'Finish your suggestion', `typed and left: it says there is one to finish (${await button()})`);
  await reload(t); await clientCalendar(t); await sleep(900);
  ok(await button() === 'Finish your suggestion', `also after the page is opened again (${await button()})`);
  await t.page.locator('#svp .svp-c-rows [data-c=new]').tap(); await sleep(900);
  const box = t.page.locator('.svp-c-new textarea[data-f=name]');
  ok(await box.inputValue() === 'Half an idea', `with the words (${await box.inputValue()})`);
  await t.page.locator('.svp-c-new .svp-main1').tap(); await sleep(3500);
  ok(await button() === 'Suggest a post', `sent: the button offers a new one (${await button()})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(ideadraft);

// The team works together with them on the calendar, so they may suggest a post.
const collab = cards => { cards.push({ id: 'p_cal_settings', client: cards[0].client, caption: JSON.stringify({ collab_mode: true }) }); };
// As client(), with a server that takes a new post, and the team working with them on the calendar.
async function making(browser, origin, width = 390, height = 664) {
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, creates: true, collab: true, width, height, context: { isMobile: true, hasTouch: true } });
  t.page.setDefaultTimeout(10000);
  await t.page.addInitScript(() => { localStorage.setItem('sv-phone-ui', 'new'); localStorage.setItem('sv-client-next', '1'); });
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
  await t.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(1200);
  return t;
}
const clientCalendar = async t => { await t.page.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(900); };

// Suggesting a post: every word typed stays in view in its box.
async function suggestbox(browser, origin) {
  const t = await client(browser, origin, collab);
  await clientCalendar(t);
  await t.page.locator('#svp .svp-c-rows [data-c=new]').tap(); await sleep(900);
  const name = t.page.locator('.svp-c-new textarea[data-f=name]');
  await name.fill('Behind the scenes of a very early morning bake with the whole team, the new oven, the dog and the first customer of the day'); await sleep(300);
  const hidden = await name.evaluate(x => x.scrollHeight - x.clientHeight);
  ok(hidden <= 1, `the box grows with the words, none cut off (${hidden}px hidden)`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(suggestbox);

// A tap on an empty day still to come offers a post for that day; an idea for later picks from the month on show.
async function suggestday(browser, origin) {
  const t = await client(browser, origin, collab);
  await clientCalendar(t);
  // A month that is all still to come, whatever today is.
  await t.page.evaluate(() => { const d = new Date(); calState.monthCursor = svpIso(new Date(d.getFullYear(), d.getMonth() + 2, 1, 12)); svpCPaint(); }); await sleep(900);
  await t.page.locator('#svp .svp-c-rows [data-c=new]').tap(); await sleep(900);
  await t.page.locator('.svp-c-new [data-a=day]').tap(); await sleep(700);
  const shown = await t.page.locator('.svp-sheet .svp-mon span').innerText(), month = await t.page.evaluate(() => svpAt(calState.monthCursor).toLocaleString('en-US', { month: 'long' }));
  ok(shown.startsWith(month), `the days to pick from are those of the month they were looking at (${shown}, looking at ${month})`);
  await t.page.goBack(); await sleep(700); await t.page.goBack(); await sleep(900);
  const day = await t.page.evaluate(() => calState.monthCursor.slice(0, 8) + '17');
  await t.page.locator(`#svp .svp-c-mons > :not(.is-side) [data-day="${day}"]`).tap(); await sleep(800);
  const offer = t.page.locator('#svp .svp-c-rows [data-c=newday]');
  ok(await offer.count() === 1 && /Suggest a post for this day/.test(await offer.innerText()), 'an empty day offers a post for it');
  await offer.tap(); await sleep(900);
  const picked = await t.page.locator('.svp-c-new [data-a=day] span').innerText();
  ok(/17/.test(picked), `and the day is filled in (${picked})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(suggestday);

// Their own suggestion: called theirs, its caption and day can be changed, and it can be removed after being asked once.
async function ownidea(browser, origin) {
  const t = await making(browser, origin);
  await clientCalendar(t);
  await t.page.locator('#svp .svp-c-rows [data-c=new]').tap(); await sleep(900);
  await t.page.locator('.svp-c-new textarea[data-f=name]').fill('An early bake');
  await t.page.locator('.svp-c-new textarea[data-f=caption]').fill('Up at four.');
  await t.page.locator('.svp-c-new .svp-main1').tap();
  const made = () => t.state.cards.find(c => c.name === 'An early bake');
  await settles(made); await sleep(2500);
  const rowOf = t.page.locator('#svp .svp-c-rows [data-id]', { hasText: 'An early bake' }).first();
  ok(/Your suggestion/.test(await rowOf.innerText()), `the list calls it theirs (${(await rowOf.innerText()).replace(/\n/g, ' | ')})`);
  await rowOf.tap(); await sleep(1500);
  let text = await t.page.locator('#svp .svp-c-idea').innerText();
  ok(/Your suggestion/.test(text) && /Your team has it\./.test(text) && !/still working on/.test(text) && /Change it/.test(text), `its screen says so in plain words (${text.replace(/\s+/g, ' ')})`);
  await t.page.locator('#svp .svp-c-idea [data-a=idea]').tap(); await sleep(900);
  const cap = t.page.locator('.svp-c-new textarea[data-f=caption]');
  ok(await cap.inputValue() === 'Up at four.' && await t.page.locator('.svp-c-new .svp-main1').isDisabled(), 'changing it begins from its words, and saving nothing is not offered');
  await cap.fill('Up at four, bread by six.');
  await t.page.locator('.svp-c-new .svp-ph [data-svp=back]').tap(); await sleep(900);
  ok(made().caption === 'Up at four.', 'Back saves nothing');
  await t.page.locator('#svp .svp-c-idea [data-a=idea]').tap(); await sleep(900);
  ok(await cap.inputValue() === 'Up at four, bread by six.', `and keeps the words (${await cap.inputValue()})`);
  await t.page.locator('.svp-c-new .svp-main1').tap();
  await settles(() => made().caption === 'Up at four, bread by six.');
  ok(made().caption === 'Up at four, bread by six.' && made().name === 'An early bake', `Save changes its caption and not its name (${made().caption} | ${made().name})`);
  await sleep(1500);
  text = await t.page.locator('#svp .svp-c-idea').innerText();
  ok(/bread by six/.test(text), 'and the screen shows the new words');
  const rows = (await t.page.locator('#svp .svp-c-idea .svp-c-foot button').allInnerTexts()).join(' | ');
  ok(/Change it/.test(rows) && /Remove it/.test(rows) && !/Scrap|Change the caption/.test(rows), `its screen offers change and remove, no menu to open (${rows})`);
  await t.page.locator('#svp .svp-c-idea [data-a=scrap]').tap(); await sleep(900);
  const ask = (await t.page.locator('.svp-sheet').last().innerText()).replace(/\s+/g, ' ');
  ok(/Remove your suggestion\?/.test(ask) && /Yes, remove it/.test(ask), `removing asks first (${ask})`);
  await t.page.locator('.svp-sheet .svp-main1').last().tap(); await sleep(900);
  ok(made().status !== 'N/A', '"Keep it" leaves it');
  await t.page.locator('#svp .svp-c-idea [data-a=scrap]').tap(); await sleep(900);
  await t.page.locator('.svp-sheet .svp-main2').last().tap();
  await settles(() => made().caption_status === 'N/A', 12000);
  ok(made().caption_status === 'N/A', `the second yes removes it (${made().caption_status})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(ownidea);

// A suggestion with nothing made of it yet has a screen of its own: their words and the day, one line on what happens
// next, and Change, Remove and a message under the thumb. Not the black post screen with "No caption yet".
async function ideascreen(browser, origin) {
  const t = await making(browser, origin);
  await suggest(t, 'Bread at four', '');
  await openRow(t, 'Bread at four');
  const m = await t.page.evaluate(() => { const el = document.querySelector('#svp .svp-c-idea'); if (!el) return { page: false, text: document.querySelector('#svp .svp-rv.is-post')?.innerText.replace(/\s+/g, ' ') || '' }; const low = [...el.querySelectorAll('.svp-c-foot button')], box = low.map(b => b.getBoundingClientRect()); return { page: true, text: el.innerText.replace(/\s+/g, ' '), buttons: low.map(b => b.textContent).join('/'), high: box.length ? Math.round(Math.min(...box.map(r => r.top)) / innerHeight * 100) : 0, low: box.length ? Math.round(innerHeight - Math.max(...box.map(r => r.bottom))) : -1 }; });
  ok(m.page && /Bread at four/.test(m.text) && /Any day/.test(m.text) && /Your team has it\. You approve it when it is ready\./.test(m.text) && !/No caption yet|working on|In progress/i.test(m.text) && !t.errors.length, `a suggestion says what they wrote, its day and what happens next (${m.text})`);
  ok(m.page && m.buttons === 'Change it/Message your team/Remove it' && m.high >= 60 && m.low >= 0, `change, message and remove are under the thumb (${m.buttons} from ${m.high}% down)`);
  await t.ctx.close();
}
MORE.push(ideascreen);
// Their team begins on the suggestion while they are typing about it: the box and its words stay, and the screen
// becomes the post's once they are done.
async function ideabusy(browser, origin) {
  const begun = async (t, name) => { Object.assign(t.state.cards.find(c => c.name === name), { asset_url: row(t, 'rs1').asset_url, video_status: 'Client Approval', updated_at: new Date().toISOString() }); await readAgain(t.page, 'client'); await sleep(2500); };
  for (const [name, button, box, said] of [['Bread at four', 'msg', '.svp-c-talk textarea', 'Can it be Friday?'], ['Jam on Monday', 'idea', '.svp-c-new textarea[data-f=caption]', 'Show the jars.']]) {
    const t = await making(browser, origin);
    await suggest(t, name, '');
    await openRow(t, name);
    await t.page.locator(`#svp .svp-c-idea [data-a=${button}]`).tap(); await sleep(900);
    const typed = t.page.locator(box);
    await typed.fill(said);
    await begun(t, name);
    const there = await typed.count() === 1 && await typed.inputValue() === said;
    ok(there, `the box they type in stays, with their words (${button})`);
    if (there) {
      await t.page.locator(box.split(' ')[0] + ' .svp-ph [data-svp=back]').tap(); await sleep(1500);
      ok(!await t.page.locator('#svp .svp-c-idea').count() && await t.page.locator('#svp .svp-rv').count() > 0, `and once it is closed, their post is shown as a post (${button})`);
    }
    ok(!t.errors.length, `no page errors (${t.errors})`);
    await t.ctx.close();
  }
}
MORE.push(ideabusy);
// Their team takes every part of an opened post back and sends the video again: the post can be played again.
async function sentagain(browser, origin) {
  const t = await client(browser, origin, cards => Object.assign(cards.find(c => c.id === 'rs1'), { video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved', title_status: 'N/A' }));
  await clientCalendar(t);
  await openRow(t, row(t, 'rs1').name);
  const play = t.page.locator('#svp .svp-rv.is-post .svp-rvp');
  ok(await play.isVisible(), 'their approved post opens with a Play button');
  let n = 0;
  const set = async fields => { const at = new Date(Date.now() + 1000 * ++n).toISOString(); Object.assign(row(t, 'rs1'), ...Object.entries(fields).map(([k, v]) => ({ [k + '_status']: v, [k + '_status_at']: at })), { updated_at: at }); await readAgain(t.page, 'client'); await sleep(2500); };
  await set({ video: 'In Progress', graphic: 'In Progress', caption: 'In Progress' });
  ok(!await play.isVisible(), 'taken back: nothing to play');
  await set({ video: 'Client Approval' });
  ok(await play.isVisible() && /Approve/.test(await t.page.locator('#svp .svp-rv.is-post').innerText()), 'sent again while it is open: it asks for their answer, with the Play button');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(sentagain);
// A sample is never posted, so nothing says an approved one goes out.
async function samplewords(browser, origin) {
  const at = new Date().toISOString();
  const t = await client(browser, origin, cards => { Object.assign(cards.find(x => x.id === 'rs1'), { sample: '1', video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved', title_status: 'N/A', client_video_approved_at: at, client_graphic_approved_at: at, client_caption_approved_at: at }); });
  await clientCalendar(t);
  await openRow(t, row(t, 'rs1').name);
  await press(t, '[data-r=no]'); await sleep(900);
  let text = (await t.page.locator('.svp-askc').innerText()).replace(/\s+/g, ' ');
  ok(/stays approved/.test(text) && !/goes out|go out/i.test(text), `the change box of an approved sample does not say it goes out (${text.slice(0, 160)})`);
  await t.page.locator('.svp-askc textarea').fill('Shorter, please.');
  await t.page.locator('.svp-askc .svp-main1').tap(); await sleep(3500);
  text = (await t.page.locator('#svp .svp-rv.is-post').innerText()).replace(/\s+/g, ' ');
  ok(/Still approved\. Your message/.test(text) && /Shorter, please/.test(text) && !/goes out|go out/i.test(text), `nor what stands on it after (${text.slice(0, 220)})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(samplewords);
// A suggestion of theirs is not a post that goes out, so the week's line does not count it.
async function weekidea(browser, origin) {
  const d = n => { const x = new Date(Date.now() + n * 864e5); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
  const t = await making(browser, origin);
  for (const c of t.state.cards) if (c.scheduled_date) c.scheduled_date = d(40);
  await suggest(t, 'Bread at four', '', d(0));
  await sleep(1500);
  const line = (await t.page.locator('#svp .svp-c-week').innerText()).replace(/\s+/g, ' ');
  ok(/Nothing goes out in the next 7 days\./.test(line) && /Bread at four/.test(await t.page.locator('#svp .svp-c-rows').innerText()), `their suggestion for today is on the calendar and not counted as going out (${line})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(weekidea);
// With no internet, neither box promises that their team sees the words right away.
async function offlinewords(browser, origin) {
  const t = await client(browser, origin);
  await opened(t, 'rs1');
  await t.ctx.setOffline(true); t.state.writeOffline = true; await sleep(600);
  await press(t, '[data-r=no]'); await sleep(900);
  let text = (await t.page.locator('.svp-askc').innerText()).replace(/\s+/g, ' ');
  ok(/No internet/.test(text) && !/right away\./.test(text.replace('No internet right now.', '')), `the change box (${text.slice(0, 160)})`);
  await t.page.locator('.svp-askc [data-k=cancel]').tap(); await sleep(900);
  await t.page.locator(CARD + '.svp-rvcap .svp-c-pen').tap(); await sleep(900);
  text = (await t.page.locator('.svp-write').innerText()).replace(/\s+/g, ' ');
  ok(/No internet right now\. Your words are kept/.test(text) && !/sees your new words/.test(text), `the caption screen (${text.slice(0, 200)})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(offlinewords);
// "Please look again" names their picture as the page does: a post with no video has no cover, and a carousel is one.
async function lookname(browser, origin) {
  for (const noun of ['picture', 'carousel']) {
    const t = noun === 'carousel' ? await carousel(browser, origin) : await client(browser, origin, cards => Object.assign(cards.find(c => c.id === 'rs1'), { asset_url: '', video_status: 'N/A' }));
    if (noun === 'picture') await opened(t, 'rs1');
    else { Object.assign(row(t, 'rs1'), { video_status: 'N/A', updated_at: new Date().toISOString() }); await readAgain(t.page, 'client'); await sleep(1500); await t.got.swipe(); }
    await t.ctx.setOffline(true); t.state.writeOffline = true; await sleep(600);
    await press(t, '[data-r=yes]'); await sleep(2500);
    Object.assign(row(t, 'rs1'), { graphic_status: 'In Progress', graphic_status_at: new Date().toISOString(), updated_at: new Date().toISOString() });
    t.state.writeOffline = false; await t.ctx.setOffline(false);
    await t.page.evaluate(() => dispatchEvent(new Event('online')));
    const told = () => t.page.evaluate(() => document.querySelector('.svp-sheet[aria-label="Please look again"]:not([data-gone]) .svp-ask p')?.textContent || '');
    let text = '';
    for (const end = Date.now() + 20000; !(text = await told()) && Date.now() < end;) await sleep(400);
    ok(new RegExp(`of the ${noun} for`).test(text) && !/cover/.test(text), `their ${noun} is called that (${text || (await t.page.evaluate(() => document.querySelector('#svp')?.innerText.replace(/\s+/g, ' ').slice(0, 200)))})`);
    await t.ctx.close();
  }
}
MORE.push(lookname);

// Someone who comes back the next day sees at once what is new, new first, and what they approved is one tap away.
async function comeback(browser, origin) {
  const t = await client(browser, origin);
  const p = t.page, home = () => p.evaluate(() => { const ok = document.querySelector('#svp .svp-c-ok'); return { h1: document.querySelector('#svp .svp-c-lead h1')?.textContent || '', chips: [...document.querySelectorAll('#svp .svp-c-card .svp-c-chip')].filter(c => c.getClientRects().length).map(c => c.closest('.svp-c-card').dataset.id + ':' + c.textContent), first: [...document.querySelectorAll('#svp .svp-c-card')].slice(0, 2).map(c => c.dataset.id).join(','), ok: !!ok && ok.getClientRects().length > 0 }; });
  const now = await home();
  ok(!now.chips.length && !now.ok && /posts are waiting for you/.test(now.h1), `on the first visit nothing is called new (${JSON.stringify(now)})`);
  const ago = h => new Date(Date.now() - h * 36e5).toISOString(), card = id => t.state.cards.find(c => c.id === id);
  // Yesterday: they had asked for a change on two videos, and the team had them.
  const asked = (id, done) => JSON.stringify([{ id: 'back-' + id, role: 'client', is_tweak: true, done, audience: 'client', author: 'Client', body: 'Start faster.', created_at: ago(40), updated_at: ago(done ? 2 : 40) }]);
  for (const id of ['rs6', 'rs7']) Object.assign(card(id), { video_status: 'Tweaks Needed', status: 'Tweaks Needed', video_tweaks: asked(id, false) });
  await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(2500);
  await p.evaluate(() => { const all = JSON.parse(localStorage.getItem('sv-phone-client-words-v1')) || {}; for (const k in all) if (k.endsWith('|visit')) all[k].t = JSON.stringify({ at: Date.now() - 72e6, since: 0 }); localStorage.setItem('sv-phone-client-words-v1', JSON.stringify(all)); });
  // Today both are back: rs6 with another file, rs7 with the very file they asked about. rs5 has just arrived.
  card('rs5').video_status_at = ago(3);
  Object.assign(card('rs6'), { video_status: 'Client Approval', status: 'Client Approval', video_status_at: ago(2), video_tweaks: asked('rs6', true), asset_url: card('rs6').asset_url + '&cut=2' });
  Object.assign(card('rs7'), { video_status: 'Client Approval', status: 'Client Approval', video_status_at: ago(2), video_tweaks: asked('rs7', true) });
  for (const k of ['video', 'graphic', 'caption']) Object.assign(card('rs4'), { [k + '_status']: 'Approved', ['client_' + k + '_approved_at']: ago(24) });
  card('rs4').status = 'Approved';
  await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(2500);
  const next = await home();
  ok(next.first === 'rs6,rs7' && next.chips.join('|') === 'rs6:New video, as you asked|rs7:Back for you to check|rs5:New' && /waiting for you, 3 new/.test(next.h1) && !t.errors.length, `the next day what is new is first and says so (${JSON.stringify(next)})`);
  ok(next.ok, 'and what they approved has its own button');
  // The smallest phone with large letters: their name is whole, and the button is under it rather than over it.
  await p.setViewportSize({ width: 320, height: 568 }); await large(t); await sleep(900);
  const top = await p.evaluate(() => { const n = document.querySelector('#svp .svp-c-id > span'); n.textContent = 'Maple Lane Coffee'; const b = document.querySelector('#svp .svp-c-ok').getBoundingClientRect(), r = n.getBoundingClientRect(); return { name: n.textContent, whole: n.scrollWidth <= n.clientWidth, clear: b.top >= r.bottom - 1 || b.left >= r.right - 1, in: b.right <= innerWidth && b.height >= 44 }; });
  ok(top.whole && top.clear && top.in, `their name is whole beside the button on a narrow phone with large letters (${JSON.stringify(top)})`);
  await p.setViewportSize({ width: 390, height: 664 }); await p.evaluate(() => { document.documentElement.style.removeProperty('--svp-text'); document.documentElement.classList.remove('svp-big'); }); await sleep(700);
  await p.locator('#svp .svp-c-ok').tap({ timeout: 3000 }).catch(() => {}); await sleep(1000);
  const list = await p.evaluate(() => document.querySelector('#svp .svp-sheet.svp-c-okd')?.innerText.replace(/\s+/g, ' ') || '');
  ok(/What you approved Yesterday /.test(list) && (list.match(/Yesterday|Today/g) || []).length === 1, `one tap lists what they approved, by day (${list})`);
  await p.locator('#svp .svp-c-okd [data-id=rs4]').tap({ timeout: 3000 }).catch(() => {}); await sleep(2000);
  const opened_ = await p.evaluate(q => document.querySelector(q.trim())?.dataset.id || '', CARD);
  ok(opened_ === 'rs4' && !t.errors.length, `and a tap there opens the post (${opened_})`);
  await t.ctx.close();
}
MORE.push(comeback);

// Their link for the very first time: what this is and what Approve does is said in a line, also with nothing to show.
async function firsttime(browser, origin) {
  const over = t => t.page.evaluate(() => document.querySelector('#svp .svp-c-over:not([hidden])')?.innerText.replace(/\s+/g, ' ') || '');
  const t = await client(browser, origin);
  const sub = () => t.page.evaluate(() => document.querySelector('#svp .svp-c-lead p')?.textContent || '');
  const after = () => t.page.evaluate(() => [...document.querySelectorAll('#svp .svp-c-card .svp-c-after')].filter(n => n.getClientRects().length).map(n => n.textContent)[0] || '');
  ok(await sub() === 'Your team made these. Approve, or ask for a change.', `the first time, one line says what this is (${await sub()})`);
  ok(await after() === 'After you approve, your team takes it from there.', `and by the button, what comes after Approve (${await after()})`);
  await t.page.evaluate(() => { const all = JSON.parse(localStorage.getItem('sv-phone-client-words-v1')) || {}; for (const k in all) if (k.endsWith('|visit')) all[k].t = JSON.stringify({ at: Date.now() - 72e6, since: 0 }); localStorage.setItem('sv-phone-client-words-v1', JSON.stringify(all)); });
  await t.page.reload({ waitUntil: 'domcontentloaded' }); await t.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(2500);
  ok(await sub() === 'Look at each one. Approve it, or ask for a change.' && !await after() && !t.errors.length, `on a later visit the usual line, and nothing on the card (${await sub()})`);
  await t.ctx.close();
  const u = await client(browser, origin, cards => cards.splice(0, cards.length, ...cards.filter(c => c.name === '__cal_settings__')), 'next', '#svp .svp-c-over:not([hidden])');
  const empty = await over(u);
  ok(/Nothing needs you right now Posts from your team show up here for you to approve\./.test(empty) && !u.errors.length, `with no post at all it says what will come (${empty})`);
  await u.ctx.close();
}
MORE.push(firsttime);

// The month at a glance, on the smallest phone: today stands out with a post on it, two waiting days never touch, what goes
// out in the next days is said without a tap, and an empty month says so although other months' posts are listed under it.
async function glance(browser, origin) {
  const d = n => { const x = new Date(); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() + n); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
  // Two days side by side in one week, one of them today.
  const day = new Date(), after = new Date(Date.now() + 864e5), next = day.getDay() !== 0 && after.getMonth() === day.getMonth() ? 1 : -1;
  const t = await client(browser, origin, cards => { cards.find(c => c.id === 'rs1').scheduled_date = d(0); cards.find(c => c.id === 'rs2').scheduled_date = d(next); cards.forEach(c => { if (!['rs1', 'rs2'].includes(c.id) && c.scheduled_date) c.scheduled_date = d(40); }); });
  await t.page.setViewportSize({ width: 320, height: 568 }); await clientCalendar(t);
  await t.page.evaluate(iso => { calState.monthCursor = iso; svpCPaint(); }, d(0).slice(0, 8) + '01'); await sleep(900);
  const grid = '#svp .svp-c-mons > :not(.is-side) ';
  const measured = await t.page.evaluate(([q, a, b]) => {
    const edge = iso => { const el = document.querySelector(q + `[data-day="${iso}"] .svp-pic`), r = el.getBoundingClientRect(), shadows = getComputedStyle(el).boxShadow.split(/,(?![^(]*\))/); const spread = Math.max(0, ...shadows.map(x => parseFloat((x.match(/-?[\d.]+px/g) || [])[3] || 0))); return [r.left - spread, r.right + spread]; };
    const [x, y] = [edge(a), edge(b)].sort((p, n) => p[0] - n[0]);
    const colour = iso => getComputedStyle(document.querySelector(q + `[data-day="${iso}"] > i`)).backgroundColor;
    return { gap: y[0] - x[1], today: colour(a), other: colour(b) };
  }, [grid, d(0), d(next)]);
  ok(measured.gap >= 0, `two waiting days side by side do not touch at 320 (${measured.gap.toFixed(1)}px between)`);
  ok(measured.today !== measured.other, `today is marked unlike another day with a post (${measured.today} / ${measured.other})`);
  const rows = () => t.page.locator('#svp .svp-c-rows').innerText().then(x => x.replace(/\s+/g, ' '));
  const line = await t.page.locator('#svp .svp-c-week').innerText().then(x => x.replace(/\s+/g, ' ')).catch(() => '');
  ok((next > 0 ? /2 posts go out in the next 7 days\./ : /1 post goes out in the next 7 days\./).test(line) && /\d+ posts? waits? for you\./.test(line), `the first screen says what goes out this week and what waits (${line})`);
  await t.page.locator('#svp .svp-c-week').boundingBox().then(b => ok(b && b.y + b.height < 500, `without a tap (${b && Math.round(b.y)})`)).catch(() => ok(false, 'the line is on the screen'));
  await t.page.evaluate(iso => { calState.monthCursor = iso; svpCPaint(); }, d(75).slice(0, 8) + '01'); await sleep(900);
  const far = await rows();
  ok(/Nothing in [A-Z][a-z]+ yet/.test(far) && /Waiting for you/.test(far) && far.indexOf('Nothing in') < far.indexOf('Waiting for you'), `an empty month says so before the posts of other months (${far.slice(0, 90)})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(glance);


// A suggestion, sent from the calendar of a client who makes things together with their team.
async function suggest(t, name, caption, day) {
  await clientCalendar(t);
  await t.page.locator('#svp .svp-c-rows [data-c=new]').tap(); await sleep(900);
  await t.page.locator('.svp-c-new textarea[data-f=name]').fill(name);
  if (caption) await t.page.locator('.svp-c-new textarea[data-f=caption]').fill(caption);
  if (day) { await t.page.locator('.svp-c-new [data-a=day]').tap(); await sleep(700); await t.page.locator(`.svp-sheet [data-d="${day}"], .svp-sheet [data-day="${day}"]`).first().tap(); await sleep(700); }
  await t.page.locator('.svp-c-new .svp-main1').tap(); await sleep(2500);
}
const openRow = async (t, name) => { await t.page.locator('#svp .svp-c-rows [data-id]', { hasText: name }).first().tap(); await sleep(1500); };
const removeIt = async t => {
  await t.page.locator('#svp .svp-c-idea [data-a=scrap]').tap(); await sleep(900);
  await t.page.locator('.svp-sheet .svp-main2').last().tap(); await sleep(700);
};
const reload = async t => { await t.page.reload({ waitUntil: 'domcontentloaded' }); await t.page.waitForSelector('#svp .svp-c-bar', { timeout: 30000 }); await sleep(4000); };
const allText = t => t.page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));

// Removing a suggestion the team does not have yet: it is gone here at once, and no later send brings it back.
async function ideaunsent(browser, origin) {
  const t = await making(browser, origin);
  t.state.writeOffline = true;
  await suggest(t, 'A night bake', 'Lights on at two.');
  await openRow(t, 'A night bake');
  await t.page.evaluate(() => { window.__said = ''; new MutationObserver(() => { for (const e of document.querySelectorAll('.sv-toast')) if (!window.__said.includes(e.textContent)) window.__said += ' | ' + e.textContent; }).observe(document.body, { childList: true, subtree: true, characterData: true }); });
  await removeIt(t);
  const said = await t.page.evaluate(() => window.__said) + ' ' + await allText(t);
  ok(/\| Removed\b/.test(said) && !/It was not removed|scheduled, posted or changed/.test(said), `removing it says so (${(said.match(/Removed\b|It was not removed[^.]*/) || ['nothing'])[0]})`);
  const rows = () => t.page.locator('#svp .svp-c-rows').innerText().catch(() => '');
  ok(!/A night bake/.test(await rows()), 'and it is off the calendar');
  t.state.writeOffline = false;
  await t.page.evaluate(() => dispatchEvent(new Event('online'))); await sleep(4000);
  await reload(t); await clientCalendar(t).catch(() => {}); await sleep(3000);
  ok(!t.state.cards.some(c => c.name === 'A night bake' && c.status !== 'N/A' && c.caption_status !== 'N/A'), `it is never sent after all (${JSON.stringify(t.state.cards.filter(c => c.name === 'A night bake').map(c => c.status))})`);
  ok(!/A night bake/.test(await rows()), 'and stays off after the page is opened again');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(ideaunsent);

// The send arrived and only its answer was lost, so the server has what they removed: it is taken off there too.
async function idealost(browser, origin) {
  const t = await making(browser, origin);
  t.state.writeOffline = true;
  await suggest(t, 'A slow Sunday', 'No alarm.');
  const id = await t.page.evaluate(() => JSON.parse(localStorage.getItem('sv-client-new-posts-v1'))[0].id);
  await openRow(t, 'A slow Sunday');
  await removeIt(t);
  t.state.cards.push({ id, client: t.state.cards[0].client, name: 'A slow Sunday', caption: 'No alarm.', status: 'In Progress', video_status: 'In Progress', graphic_status: 'In Progress', caption_status: 'In Progress', order_index: 50, updated_at: new Date().toISOString(), scheduled_date: '', asset_url: '', thumbnail_url: '', video_tweaks: '[]', graphic_tweaks: '[]', caption_tweaks: '[]', comments: [], graphic_comments: [], caption_comments: [] });
  t.state.writeOffline = false;
  await reload(t);
  await settles(() => row(t, id).caption_status === 'N/A', 15000);
  ok(row(t, id).caption_status === 'N/A' && row(t, id).video_status === 'N/A', `what arrived after all is removed on the server (${row(t, id).video_status}/${row(t, id).caption_status})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(idealost);

// Words typed under "Change it" and not saved: once that door shuts they wait as a message to the team, never out of reach.
async function ideakept(browser, origin) {
  const t = await making(browser, origin);
  await suggest(t, 'A rainy open', 'Come in and dry off.');
  await openRow(t, 'A rainy open');
  await t.page.locator('#svp .svp-c-idea [data-a=idea]').tap(); await sleep(900);
  await t.page.locator('.svp-c-new textarea[data-f=caption]').fill('Come in, the oven is warm.');
  await t.page.locator('.svp-c-new .svp-ph [data-svp=back]').tap(); await sleep(900);
  await reload(t);
  const kept = () => t.page.evaluate(() => { const all = JSON.parse(localStorage.getItem('sv-phone-client-words-v1') || '{}'); return Object.entries(all).map(([k, v]) => [k.split('|').slice(1).join('|'), v.t]); });
  const id = t.state.cards.find(c => c.name === 'A rainy open').id, words = await kept();
  const note = (words.find(([k]) => k === id + '|note') || [])[1] || '';
  ok(/Come in, the oven is warm\./.test(note), `after the page is opened again they are the unsent message of that post (${JSON.stringify(words)})`);
  if (!await t.page.locator('#svp .svp-c-rows [data-id]', { hasText: 'A rainy open' }).count()) await clientCalendar(t);
  ok(/Finish your message/.test(await t.page.locator(`#svp .svp-c-rows [data-id="${id}"]`).innerText()), 'its row says there is a message to finish');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(ideakept);

// Only what they changed is kept and sent: what the team wrote meanwhile is not written over.
async function ideaonly(browser, origin) {
  const t = await making(browser, origin);
  await suggest(t, 'A spring menu', 'First try.');
  await openRow(t, 'A spring menu');
  const card = () => t.state.cards.find(c => c.name === 'A spring menu');
  const change = async () => { await t.page.locator('#svp .svp-c-idea [data-a=idea]').tap(); await sleep(900); };
  const pickDay = async () => { await t.page.locator('.svp-c-new [data-a=day]').tap(); await sleep(700); await t.page.locator('.svp-sheet button:not([disabled])').filter({ hasText: /^\d+$/ }).last().tap(); await sleep(700); };
  await change(); await pickDay();
  await t.page.locator('.svp-c-new .svp-ph [data-svp=back]').tap(); await sleep(900);
  Object.assign(card(), { caption: 'The team wrote this.', updated_at: new Date(Date.now() + 60000).toISOString() });
  // It is on this screen too (a later read brings it; put there now rather than waited for).
  await t.page.evaluate(() => { calState.posts.find(p => p.name === 'A spring menu').caption = 'The team wrote this.'; svpCPaint(); }); await sleep(900);
  await change();
  const box = await t.page.locator('.svp-c-new textarea[data-f=caption]').inputValue();
  ok(box === 'The team wrote this.', `the box shows the caption the team wrote since (${box})`);
  await t.page.locator('.svp-c-new .svp-main1').tap();
  await settles(() => !!card().scheduled_date, 12000); await sleep(1000);
  ok(card().caption === 'The team wrote this.' && !!card().scheduled_date, `saving the day leaves their caption (${card().scheduled_date} | ${card().caption})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(ideaonly);

// Accessibility: two fingers make small words bigger, everywhere words are small.
async function pinch(browser, origin) {
  const t = await client(browser, origin);
  const cdp = browser.browserType().name() === 'chromium' ? await t.ctx.newCDPSession(t.page) : null;
  const refuses = q => t.page.evaluate(q => { if (!document.querySelector(q)) return 'not on the screen'; for (let n = document.querySelector(q); n; n = n.parentElement) { const a = getComputedStyle(n).touchAction; if (a !== 'auto' && a !== 'manipulation' && !a.includes('pinch-zoom')) return (n.className || n.tagName) + ': ' + a; } return ''; }, q);
  const fingers = async points => { for (let i = 0; i < points.length; i++) { await cdp.send('Input.dispatchTouchEvent', { type: i ? 'touchMove' : 'touchStart', touchPoints: points[i].map(([x, y], id) => ({ x, y, id: id + 1 })) }); await sleep(20); } await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(600); };
  const scale = () => t.page.evaluate(() => visualViewport.scale);
  const bigger = async (q, where) => {
    const no = await refuses(q);
    ok(!no, `nothing refuses two fingers ${where} (${no})`);
    if (!cdp) return;
    const b = await t.page.locator(q).first().boundingBox(), x = b.x + b.width / 2, y = b.y + Math.min(b.height / 2, 80);
    await fingers([20, 40, 60, 80, 100, 120].map(d => [[x - d, y], [x + d, y]]));
    const s = await scale();
    ok(s > 1.2, `two fingers make it bigger ${where} (${s.toFixed(2)})`);
  };
  await t.page.locator('#svp .svp-c-card [data-c=watch].svp-main1').first().tap(); await sleep(2000);
  await bigger(CARD + '.svp-rvct', 'on the caption');
  if (cdp) {
    // Made bigger on the post, one finger moves about it: it does not go to another post.
    const where = () => t.page.evaluate(q => [document.querySelector(q + '.svp-rvh h2').textContent, Math.round(visualViewport.offsetLeft) + ',' + Math.round(visualViewport.offsetTop)], CARD);
    const b = await t.page.locator(CARD + '.svp-rvct').boundingBox(), y = b.y + Math.min(b.height / 2, 60), was = await where();
    for (const way of [[330, 270, 200, 130, 60], [60, 130, 200, 270, 330], [330, 270, 200, 130, 60]]) { await fingers(way.map(x => [[x, y]])); if ((await where())[1] !== was[1]) break; }
    const now = await where();
    ok(now[0] === was[0] && now[1] !== was[1], `made bigger, one finger moves about the post and does not swipe it away (${was[1]} to ${now[1]}, ${now[0]})`);
  }
  await reload(t); if (await t.page.locator('#svp .svp-rv [data-svp=back]').count()) { await t.page.locator('#svp .svp-rv [data-svp=back]').first().tap(); await sleep(900); }
  await clientCalendar(t);
  await bigger('#svp .svp-c-rows [data-id]', 'on the calendar');
  if (cdp) {
    const b = await t.page.locator('#svp .svp-c-days').boundingBox(), y = b.y + 90, month = () => t.page.locator('#svp .svp-c-top h1').innerText();
    const was = await month(), x = b.x + b.width / 2;
    await fingers([20, 60, 100].map(d => [[x - d, y], [x + d, y]]));
    await fingers([300, 250, 200, 140, 80, 30].map(at => [[at, y]]));
    ok(await scale() > 1.2 && await month() === was, `made bigger, one finger moves about and does not turn the month (${await month()})`);
  }
  await reload(t);      // back to the usual size
  await t.page.locator('#svp .svp-c-me:visible').first().tap(); await sleep(900);
  await bigger('#svp .svp-sheet', 'on a sheet');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(pinch);

// Accessibility: with a keyboard or a screen reader, an approval leaves them on the next post, and is said in a sentence.
async function heard(browser, origin) {
  const at = new Date().toISOString();
  const t = await client(browser, origin, cards => { cards.find(c => c.id === 'rs1').video_tweaks = JSON.stringify([{ id: 'n1', parent_id: '', author: 'Team', role: 'smm', audience: 'client', is_tweak: false, body: 'The intro is two seconds shorter now.', created_at: at, updated_at: at, done: false }]); });
  await t.page.locator('#svp .svp-c-card [data-c=watch].svp-main1').first().tap(); await sleep(2000);
  const name = () => t.page.locator(CARD + '.svp-rvh h2').innerText();
  await watched(t);
  const was = await name();
  // What is read out: new words in a line that was there already. A box that arrives filled is counted apart.
  await t.page.evaluate(() => { window.__said = []; window.__filled = []; const there = new Set(document.querySelectorAll('[role=status], [role=alert], [aria-live]')); const live = '[role=status], [role=alert], [aria-live]'; new MutationObserver(all => all.forEach(m => { const n = (m.target.nodeType === 1 ? m.target : m.target.parentElement)?.closest(live); if (n && n.textContent.trim()) window.__said.push(n.textContent.trim()); m.addedNodes.forEach(a => { if (a.nodeType === 1) [a, ...a.querySelectorAll(live)].forEach(x => { if (x.matches(live) && x.textContent.trim() && !there.has(x)) window.__filled.push(x.className + ': ' + x.textContent.trim()); }); }); })).observe(document.body, { subtree: true, childList: true, characterData: true }); });
  await t.page.locator(CARD + '.svp-pair .svp-main1').focus(); await t.page.keyboard.press('Enter'); await sleep(3000);
  const on = await t.page.evaluate(() => { const f = document.activeElement; return { tag: f.tagName, text: f.textContent.trim(), under: !!f.closest('[inert]') }; });
  ok(await name() !== was && on.tag === 'H2' && on.text === await name() && !on.under, `after approving with the keyboard, it is on the next post's name (${on.tag} ${on.text.slice(0, 40)})`);
  const said = await t.page.evaluate(() => window.__said);
  ok(said.length && !said.some(x => /New message|Undo|intro is two/.test(x)), `only the sentence is read out, not the buttons and messages beside it (${said.join(' / ').slice(0, 120)})`);
  ok(said.some(x => x === 'Approved: ' + was) && said.filter(x => /^Approved/.test(x)).length === 1, `the approval is read out once, by name (${said.join(' / ').slice(0, 160)})`);
  const filled = await t.page.evaluate(() => window.__filled.filter(x => /sv-toast/.test(x)));
  ok(!filled.length, `the small message is not left to a box that arrives filled (${filled})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(heard);

// Accessibility: what a screen reader calls things.
async function named(browser, origin) {
  const t = await client(browser, origin, cards => { cards.find(c => c.id === 'rs1').caption = 'A long caption, said more than once. '.repeat(20); });
  const label = q => t.page.locator(q).first().getAttribute('aria-label');
  const bar = await label('.svp-c-bar [data-c-go=review]:visible');
  ok(/^Review, \d+ posts? waits? for you$/.test(bar || ''), `the bar says how many wait (${bar})`);
  await t.page.locator('#svp .svp-c-card [data-c=watch].svp-main1').first().tap(); await sleep(2000);
  await t.page.locator(CARD + '.svp-rvp').tap(); await sleep(1500);
  const bars = await t.page.locator(CARD + '.svp-scrub input').evaluate(el => [el.getAttribute('aria-valuetext'), el.parentElement.textContent]);
  ok(/^\d+:\d\d of \d+:\d\d$/.test(bars[0] || ''), `the time bar is said as a time, not a number out of a thousand (${bars[0]})`);
  const more = t.page.locator(CARD + '.svp-rvmore');
  ok(await more.isVisible() && await more.getAttribute('aria-label') === 'Read more of the caption', `the caption's more says what it is more of (${await more.getAttribute('aria-label')})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(named);

// Accessibility: the one line of blue words on the first screen can be read, and is big enough to press.
async function readable(browser, origin) {
  const at = new Date().toISOString();
  for (const theme of ['light', 'dark']) {
    const t = await client(browser, origin, cards => { cards.find(c => c.id === 'rs1').video_tweaks = JSON.stringify([{ id: 'n1', parent_id: '', author: 'Team', role: 'smm', audience: 'client', is_tweak: false, body: 'The intro is two seconds shorter now.', created_at: at, updated_at: at, done: false }]); });
    if (theme === 'dark') { await t.page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await sleep(400); }
    const m = await t.page.locator('#svp .svp-c-msg').first().evaluate(el => {
      const rgb = c => { const m = c.match(/[\d.]+/g).map(Number); return c.startsWith('color(') ? m.slice(0, 3).map(v => v * 255) : m.slice(0, 3); };
      const lum = c => c.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
      let back = el; while (back && /rgba\(.*, 0\)|transparent/.test(getComputedStyle(back).backgroundColor)) back = back.parentElement;
      const a = lum(rgb(getComputedStyle(el).color)), b = lum(rgb(getComputedStyle(back || document.body).backgroundColor));
      const r = el.getBoundingClientRect(), x = r.left + 12, hit = y => document.elementFromPoint(x, y) === el; let up = r.top + r.height / 2, down = up; while (hit(up - 1)) up--; while (hit(down + 1)) down++;
      return { ratio: (Math.max(a, b) + .05) / (Math.min(a, b) + .05), high: down - up + 1, colour: getComputedStyle(el).color, back: getComputedStyle(back).backgroundColor };
    });
    ok(m.ratio >= 4.5, `${theme}: "New message from your team" can be read (${m.ratio.toFixed(2)}, ${m.colour} on ${m.back})`);
    ok(m.high >= 43, `${theme}: and is big enough to press (${Math.round(m.high)}px)`);
    await t.ctx.close();
  }
}
MORE.push(readable);

// A change to a suggestion the server already has, made with the line down: never "your team has it", never turned into a
// message about a caption that "moved on", and it goes when the line is back, also after the page is opened again.
async function ideachange(browser, origin) {
  const t = await making(browser, origin);
  await suggest(t, 'A late supper', 'First words.');
  await openRow(t, 'A late supper');
  const card = () => t.state.cards.find(c => c.name === 'A late supper');
  t.state.writeOffline = true;
  await t.page.locator('#svp .svp-c-idea [data-a=idea]').tap(); await sleep(900);
  await t.page.locator('.svp-c-new textarea[data-f=caption]').fill('Second words.');
  await t.page.locator('.svp-c-new .svp-main1').tap(); await sleep(3500);
  let said = await allText(t);
  ok(/Your change is not with your team yet/.test(said) && !/Your team has it/.test(said) && /Second words\./.test(said), `the post says the change is only here (${said.slice(0, 220)})`);
  ok(!/Message not sent|message was not sent|moved on/i.test(said), 'and no message was made of it');
  await reload(t); await clientCalendar(t).catch(() => {}); await sleep(1500);
  said = await allText(t);
  ok(/Change not sent yet/.test(said) && !/moved on/i.test(said), `still so after the page is opened again (${said.slice(0, 220)})`);
  t.state.writeOffline = false;
  await t.page.evaluate(() => dispatchEvent(new Event('online')));
  await settles(() => card().caption === 'Second words.', 20000); await sleep(2500);
  said = await allText(t);
  ok(card().caption === 'Second words.' && !/Change not sent|moved on/i.test(said), `it arrives by itself (${card().caption})`);
  ok(!/Second words/.test(String(card().caption_tweaks || '') + JSON.stringify(card().caption_comments || [])), 'as the caption, not as a message');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(ideachange);

// A kept change to their suggestion is not written over a post their team has since planned or posted: it is kept as a
// message for the team, and they are told.
async function ideamoved(browser, origin) {
  const t = await making(browser, origin);
  // WebKit calls a read that a reload cuts off a page error: the reads in flight are let finish first.
  const reading = new Set(), over = r => reading.delete(r);
  t.page.on('request', r => /\/(rest|functions)\/v1\//.test(r.url()) && reading.add(r)); t.page.on('requestfinished', over); t.page.on('requestfailed', over);
  const quiet = async () => { for (let calm = 0, n = 0; calm < 3 && n < 100; n++) { await sleep(100); calm = reading.size ? 0 : calm + 1; } };
  await suggest(t, 'A quiet close', 'First words.');
  await openRow(t, 'A quiet close');
  const card = () => t.state.cards.find(c => c.name === 'A quiet close');
  t.state.writeOffline = true;
  await t.page.locator('#svp .svp-c-idea [data-a=idea]').tap(); await sleep(900);
  await t.page.locator('.svp-c-new textarea[data-f=caption]').fill('Second words.');
  await t.page.locator('.svp-c-new .svp-main1').tap(); await sleep(3000);
  Object.assign(card(), { caption: 'First words.', status: 'Posted', video_status: 'Posted', graphic_status: 'Posted', caption_status: 'Posted', updated_at: new Date(Date.now() + 60000).toISOString() });
  await quiet();
  t.state.writeOffline = false;
  await reload(t); await sleep(4000);
  ok(card().caption === 'First words.', `the posted caption is left alone (${card().caption})`);
  const words = await t.page.evaluate(() => localStorage.getItem('sv-phone-client-words-v1') || '');
  ok(/Second words\./.test(words) && /\|note/.test(words), 'their words are kept as a message to the team');
  await clientCalendar(t).catch(() => {}); await sleep(900);
  ok(/Finish your message/.test(await allText(t)), 'and they are told');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(ideamoved);

// Only the day changed, one send lost on the way: it goes again by itself, with the page left as it is.
async function ideaday(browser, origin) {
  const t = await making(browser, origin);
  await suggest(t, 'A long table', '');
  await openRow(t, 'A long table');
  const card = () => t.state.cards.find(c => c.name === 'A long table');
  await t.page.locator('#svp .svp-c-idea [data-a=idea]').tap(); await sleep(900);
  await t.page.locator('.svp-c-new [data-a=day]').tap(); await sleep(700);
  await t.page.locator('.svp-sheet button:not([disabled])').filter({ hasText: /^\d+$/ }).last().tap(); await sleep(700);
  t.state.dropBefore = 1;
  await t.page.locator('.svp-c-new .svp-main1').tap(); await sleep(2000);
  const said = await allText(t);
  ok(!card().scheduled_date && !/back where it was|Date not saved/.test(said), `nothing says it is lost (${said.slice(-200)})`);
  await settles(() => !!card().scheduled_date, 11000);      // before the page's own next read, 20s on
  ok(!!card().scheduled_date, `and it arrives with nothing pressed (${card().scheduled_date})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(ideaday);

// Today's page (no &phone=next) keeps nothing new about such a change.
async function ideatoday(browser, origin) {
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, creates: true, collab: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  t.page.setDefaultTimeout(10000);
  await t.page.addInitScript(() => { localStorage.setItem('sv-phone-ui', 'new'); });
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
  await t.page.waitForSelector('#svp .svp-c-bar', { timeout: 30000 }); await sleep(2500);
  await suggest(t, 'A plain day', 'First words.');
  await openRow(t, 'A plain day');
  t.state.writeOffline = true;
  await t.page.locator('#svp .svp-c-pen').first().tap(); await sleep(900);
  await t.page.locator('#svp textarea').last().fill('Second words.');
  await t.page.locator('.svp-main1:visible').last().tap(); await sleep(3000);
  const rows = await t.page.evaluate(() => localStorage.getItem('sv-client-new-posts-v1') || '');
  ok(/Second words/.test(rows) && !/"had"/.test(rows), `kept as before (${rows.slice(0, 200)})`);
  await t.ctx.close();
}
MORE.push(ideatoday);
// A button that had the keyboard and is drawn away never hands it to Approve: a second Enter would approve unasked.
async function noapprove(browser, origin) {
  const at = t => t.page.evaluate(() => { const f = document.activeElement; return { tag: f.tagName, r: f.dataset.r || '', name: !!f.closest('.svp-rvh') && f.tagName === 'H2' }; });
  const enter = async (t, sel) => { await t.page.locator(CARD + sel).focus(); await t.page.keyboard.press('Enter'); await sleep(3000); };
  const u = await client(browser, origin);
  await u.page.route(/media\.fixture\.test\/flaky/, r => r.abort());
  Object.assign(row(u, 'rs1'), { thumbnail_url: 'https://media.fixture.test/flaky-l.png', updated_at: new Date().toISOString() });
  await readAgain(u.page, 'client'); await sleep(1500);
  await watch(u, 'rs1'); await sleep(8000);
  await enter(u, '.svp-rvw [data-r=retry]');
  const a = await at(u);
  ok(a.r === 'retry' || a.name, `Try again pressed with the keyboard leaves it on Try again or the post's name, not on Approve (${a.tag} ${a.r})`);
  await u.page.keyboard.press('Enter'); await sleep(3000);
  ok(row(u, 'rs1').video_status !== 'Approved', `a second Enter approves nothing (video ${row(u, 'rs1').video_status})`);
  await u.ctx.close();

  const t = await client(browser, origin, cards => Object.assign(cards[0], { caption_status: 'Approved', client_caption_approved_at: new Date().toISOString() }));
  await watch(t, 'rs1');
  await enter(t, '.svp-rvw [data-r=act]');
  const b = await at(t);
  ok(row(t, 'rs1').caption_status !== 'Approved' && b.r !== 'yes' && b.tag !== 'BODY', `after Undo approval by keyboard it is not on Approve (${b.tag} ${b.r}, caption ${row(t, 'rs1').caption_status})`);
  await t.page.keyboard.press('Enter'); await sleep(3000);
  ok(row(t, 'rs1').caption_status !== 'Approved', `and a second Enter does not approve again what was just taken back (caption ${row(t, 'rs1').caption_status})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(noapprove);

// end of area 3.


/* ---- speed and bad internet ---- */
// (area 4 adds here)
// The first screen is drawn from the posts before the app's own files have arrived (030), and the app takes it over.
async function firstsight(browser, origin) {
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  let go; const gate = new Promise(done => { go = done; });
  await t.page.route(/\/js\/sv-(?!phone-start)[\w.-]+\.js/, async r => { await gate; await r.fallback().catch(() => {}); });
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN, phone: 'next' }), { waitUntil: 'commit' });
  const early = await t.page.waitForSelector('#svp .svp-c-card[data-id="rs1"] .svp-main1', { timeout: 20000 }).then(() => true, () => false);
  const home = early ? await body(t) : '';
  ok(early && /7 posts are waiting for you/.test(home) && !/Loading|Approval|Tweaks|In Progress|Kasper|SMM/.test(home), `the posts that wait are listed before the app has arrived (${home.slice(0, 80).replace(/\n/g, ' ')})`);
  if (early) {
    await t.page.evaluate(() => { document.querySelector('.svp-c-card[data-id="rs1"] .svp-pic').dataset.early = '1'; });
    await t.page.locator('#svp .svp-c-card[data-id="rs1"] .svp-main1').tap();
    const clear = await t.page.waitForFunction(() => document.querySelector('.sv-toast.show'), null, { timeout: 16000 }).then(() => sleep(500)).then(() => t.page.evaluate(() => { const a = document.querySelector('.sv-toast').getBoundingClientRect(), b = document.querySelector('.svp-c-card[data-id="rs1"] .svp-main1').getBoundingClientRect(); return a.bottom <= b.top || a.top >= b.bottom; }), () => false);
    ok(clear, 'and what is said while the app is on its way does not lie on the button');
  }
  go();
  const m = await until(t, x => x.id === 'rs1', 20000);
  ok(m.id === 'rs1', `the tap made before the app arrived opens that post (${m.id || 'no post'})`);
  ok(await t.page.evaluate(() => document.querySelector('.svp-c-card[data-id="rs1"] .svp-pic')?.dataset.early === '1'), 'and the app keeps the pictures already drawn');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
  // An answer of theirs still kept on this phone: only the app can say what waits, so nothing is listed before it.
  const k = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  await k.page.addInitScript(client => { try { localStorage.setItem('sv-client-review-queue-v1', JSON.stringify({ [client.toLowerCase().replace(/[^a-z0-9&]+/g, '') + '|rs1|video']: { at: Date.now() } })); } catch (e) {} }, CLIENT);
  let come; const held = new Promise(done => { come = done; });
  await k.page.route(/\/js\/sv-(?!phone-start)[\w.-]+\.js/, async r => { await held; await r.fallback().catch(() => {}); });
  await k.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN, phone: 'next' }), { waitUntil: 'commit' });
  await sleep(5000);
  ok(await k.page.locator('#svp .svp-c-card .svp-skel').count() > 0 && !await k.page.locator('#svp .svp-c-card[data-id]').count(), 'with an answer of theirs not sent yet, the first screen stays grey until the app is here');
  come();
  const drawn = await k.page.waitForSelector('#svp .svp-c-card[data-id] .svp-main1', { timeout: 25000 }).then(() => true, () => false);
  ok(drawn && !k.errors.length, `and then the app draws it (${k.errors})`);
  await k.ctx.close();
}
MORE.push(firstsight);
// An answer the server did not take is said on the first screen too, also after the page is opened again, until it is sent.
async function keptsaid(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  t.state.writeFail = 1e6;
  await press(t, '[data-r=yes]'); await sleep(4000);
  const lead = () => t.page.evaluate(() => document.querySelector('#svp .svp-c-lead p')?.textContent || '');
  await t.page.goto(t.link + '&phone=next', { waitUntil: 'domcontentloaded' }); await t.page.waitForSelector('#svp .svp-c-card'); await sleep(5000);
  if (await t.page.locator('#svp .svp-rv.is-post').count()) { await t.page.evaluate(() => history.back()); await sleep(1200); }
  const said = await lead();
  ok(/not with your team yet/.test(said) && row(t, 'rs1').video_status === 'Client Approval', `after opening the page again, the first screen says one answer is not with the team (${said})`);
  t.state.writeFail = 0;
  const sent = await settles(() => row(t, 'rs1').video_status === 'Approved', 40000);
  await sleep(3000);
  const then = await lead();
  ok(sent && !/not with your team/.test(then), `and the words go once it is sent (${signs(t, 'rs1')}; ${then})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(keptsaid);
// The finish never reads as done while something of theirs is only on this phone.
async function notdone(browser, origin) {
  const only = cards => cards.forEach(c => ['video', 'graphic', 'caption', 'title'].forEach(k => { if (c[k + '_status'] === 'Client Approval') c[k + '_status'] = 'Approved'; }));
  const slug = CLIENT.toLowerCase().replace(/[^a-z0-9&]+/g, '');
  for (const [what, key, value] of [
    ['a message that did not go', 'sv-note-outbox-v1', { m1: { id: 'm1', pid: 'rs1', owner: 'client:' + slug, comp: 'video', kind: 'review-comment', role: 'client', author: 'Client', body: 'Please call me first.', state: 'failed', at: Date.now() - 13 * 36e5 } }],
    ['an answer still kept', 'sv-client-review-queue-v1', { [slug + '|rs1|video']: { kind: 'approve', pid: 'rs1', comp: 'video', trial: true, at: Date.now(), seen: {} } }]]) {
    const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
    only(t.state.cards);
    // The made-up answer belongs to a trial version: the part that would look at it (and drop it) is kept from loading, so it stays unsent.
    await t.page.route(/\/js\/sv-\d+-reviewstage/, r => r.abort());
    await t.page.addInitScript(([k, v]) => { try { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } } catch (e) {} }, [key, JSON.stringify(value)]);
    await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN, phone: 'next' }), { waitUntil: 'domcontentloaded' });
    await t.page.waitForSelector('#svp .svp-c-over b', { timeout: 30000 }); await sleep(2500);
    const end = await t.page.evaluate(() => document.querySelector('#svp .svp-c-over').innerText.replace(/\s+/g, ' '));
    ok(/Not sent yet/.test(end) && !/Nothing needs you|everything/.test(end), `with ${what}, the finish says it is not sent (${end.slice(0, 110)})`);
    ok(!t.errors.length, `no page errors (${t.errors})`);
    await t.ctx.close();
  }
}
MORE.push(notdone);
// Their own suggestion is not "your next post going out": the finish reads as words.
async function nextidea(browser, origin) {
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  t.state.cards.forEach(c => ['video', 'graphic', 'caption', 'title'].forEach(k => { if (c[k + '_status'] === 'Client Approval') c[k + '_status'] = 'Approved'; }));
  const later = new Date(Date.now() + 3 * 864e5), day = [later.getFullYear(), later.getMonth() + 1, later.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  const idea = { ...t.state.cards[0], id: 'idea1', name: 'My idea', scheduled_date: day, asset_url: '', thumbnail_url: '', status: 'In Progress', video_status: 'In Progress', graphic_status: 'In Progress', caption_status: 'In Progress', title_status: 'N/A' };
  t.state.cards.forEach(c => { c.scheduled_date = '2020-01-01'; });
  t.state.cards.push(idea);
  const slug = CLIENT.toLowerCase().replace(/[^a-z0-9&]+/g, '');
  await t.page.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch (e) {} }, ['sv-phone-client-words-v1', JSON.stringify({ [slug + '|mine|idea1']: { t: '1', at: Date.now() } })]);
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN, phone: 'next' }), { waitUntil: 'domcontentloaded' });
  await t.page.waitForSelector('#svp .svp-c-over b', { timeout: 30000 }); await sleep(2500);
  const end = await t.page.evaluate(() => document.querySelector('#svp .svp-c-over').innerText.replace(/\s+/g, ' '));
  ok(/Nothing needs you/.test(end) && !/guggested|next post/i.test(end), `a suggestion of theirs is not called the next post going out (${end.slice(0, 140)})`);
  await t.ctx.close();
}
MORE.push(nextidea);
// Today's client page is left as it was: words given back keep the version's name in front.
async function todayback(browser, origin) {
  const t = await client(browser, origin, null, '');
  await t.page.evaluate(() => window.svpTell('unsent', { pid: 'rs1', comp: 'video', on: 'video', body: 'Version A: Start faster.', keepStatus: true, refusedAt: Date.now(), actionId: 'gb1' }));
  await sleep(1500);
  const kept = await t.page.evaluate(() => Object.entries(JSON.parse(localStorage.getItem('sv-phone-client-words-v1') || '{}')).find(([k]) => k.endsWith('|rs1|video'))?.[1].t || '');
  ok(kept === 'Version A: Start faster.', `on today's page the box holds the version's name with their words (${kept})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(todayback);
// The app comes late, its own read of the posts fails, then "Try again": the first screen drawn early is taken over once only.
async function againafter(browser, origin) {
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  let go; const gate = new Promise(done => { go = done; });
  await t.page.route(/\/js\/sv-(?!phone-start)[\w.-]+\.js/, async r => { await gate; await r.fallback().catch(() => {}); });
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN, phone: 'next' }), { waitUntil: 'commit' });
  await t.page.waitForSelector('#svp .svp-c-card[data-id="rs1"]', { timeout: 20000 });
  await sleep(16000);       // older than the app will take over (150 _calTakeEarlyPostsPage)
  let down = true;
  await t.page.route(/rest\/v1\/calendar_posts/, r => down ? r.abort('internetdisconnected') : r.fallback());
  go();
  const failed = await t.page.waitForSelector('#svp .svp-c-rev [data-c=again]', { timeout: 30000 }).then(() => true, () => false);
  ok(failed, 'the app says the posts did not open');
  if (failed) {
    down = false;
    await t.page.locator('#svp .svp-c-rev [data-c=again]').tap();
    const back = await t.page.waitForSelector('#svp .svp-c-card[data-id="rs1"] .svp-main1', { timeout: 15000 }).then(() => true, () => false);
    ok(back, 'and "Try again" shows them, not an empty screen');
  }
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(againafter);
// The video of the post on screen is asked for as it opens, before the ones behind it, so Play does not start from nothing.
async function warmfirst(browser, origin) {
  const t = await client(browser, origin);
  const asked = [];
  t.page.on('request', r => { if (/functions\/v1\/frameio-view/.test(r.url()) && r.method() === 'POST') try { asked.push(JSON.parse(r.postData()).card_id); } catch (e) {} });
  await opened(t, 'rs1');
  await sleep(1500);
  const vids = await t.page.evaluate(() => [...document.querySelectorAll('video')].filter(v => v.currentTime > 0).length);
  ok(asked[0] === 'rs1' && !vids, `the open post's video is asked for first, and does not play by itself (${asked.join(', ')})`);
  await watched(t);
  ok(asked.filter(id => id === 'rs1').length === 1, `and Play uses that one (${asked.join(', ')})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(warmfirst);
// A change asked on a part someone else approved a moment ago still goes, and they are told it takes the approval's place.
async function overapproval(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  Object.assign(row(t, 'rs1'), { video_status: 'Approved', client_video_approved_at: new Date().toISOString() });      // the other person
  await press(t, '[data-r=no]'); await sleep(700);
  await t.page.locator('.svp-askc [data-about=video]').tap();
  await t.page.locator('.svp-askc textarea').fill('Start faster.');
  await t.page.locator('.svp-askc .svp-main1').tap();
  const told = await t.page.waitForFunction(() => [...document.querySelectorAll('.sv-toast.show')].some(n => /already approved/i.test(n.innerText)), null, { timeout: 9000 }).then(() => true, () => false);
  await settles(() => row(t, 'rs1').video_status === 'Tweaks Needed');
  ok(told && row(t, 'rs1').video_status === 'Tweaks Needed' && /Start faster/.test(row(t, 'rs1').video_tweaks), `the change goes and they are told it was approved (${told} ${signs(t, 'rs1')} | ${await toasts(t)})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(overapproval);
// On a month's last day the days to pick from open on the next month, not on a month with one day left.
async function suggestlastday(browser, origin) {
  const t = await client(browser, origin, collab);
  const now = new Date();
  await t.page.clock.setFixedTime(new Date(now.getFullYear(), now.getMonth() + 1, 0, 12));
  await clientCalendar(t);
  await t.page.evaluate(() => { calState.monthCursor = svpIso(new Date()).slice(0, 8) + '01'; svpCPaint(); }); await sleep(700);
  await t.page.locator('#svp .svp-c-rows [data-c=new]').tap(); await sleep(900);
  await t.page.locator('.svp-c-new [data-a=day]').tap(); await sleep(700);
  const free = await t.page.locator('.svp-sheet .svp-days button:not([disabled])').count(), next = await t.page.evaluate(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 1, 12).toLocaleString('en-US', { month: 'long' }); }), shown = await t.page.locator('.svp-sheet .svp-mon span').innerText();
  ok(free >= 28 && shown.startsWith(next), `a month of days to choose from (${free} days, ${shown})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(suggestlastday);
// A post they suggested with no internet is not said to be with the team, on its row or inside it.
async function suggestoffline(browser, origin) {
  const t = await client(browser, origin, collab);
  await clientCalendar(t);
  await t.page.locator('#svp .svp-c-rows [data-c=new]').tap(); await sleep(900);
  await t.page.locator('.svp-c-new textarea[data-f=name]').fill('A reel about our winter menu');
  t.state.writeOffline = true;
  await t.page.locator('.svp-c-new .svp-main1').tap(); await sleep(2500);
  const mine = t.page.locator('#svp .svp-c-rows [data-id]', { hasText: 'winter menu' });
  const words = (await mine.innerText()).replace(/\s+/g, ' ');
  ok(/Not sent yet/.test(words) && !/working on it/.test(words), `its row says it is not sent (${words})`);
  await mine.tap(); await sleep(1400);
  const inside = (await t.page.locator('#svp .svp-c-idea').innerText()).replace(/\s+/g, ' ');
  ok(/not with your team yet/i.test(inside) && !/still working on|team has it/i.test(inside), `and so does the post (${inside})`);
  // Never the old scrap, which was refused as "scheduled or posted": it is taken off here (the walk `ideaunsent`).
  ok(await t.page.locator('#svp .svp-c-idea [data-a=msg]').count() === 1 && /^\s*Remove it\s*$/.test(await t.page.locator('#svp .svp-c-idea [data-a=scrap]').innerText()), 'before the team has it, it is offered as "Remove it"');
  await t.page.goBack(); await sleep(900);
  t.state.writeOffline = false;
  await t.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await t.page.waitForFunction(() => !/Not sent yet/.test(document.querySelector('#svp .svp-c-rows').innerText), null, { timeout: 45000 }).catch(() => {});
  const after = (await mine.innerText()).replace(/\s+/g, ' ');
  ok(t.state.upserts.some(c => /winter menu/.test(c.name)) && !/Not sent yet/.test(after), `with the internet back it goes by itself and says so (${after})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(suggestoffline);
// A suggestion the server turns down is not said to go by itself: it says so, and one tap sends it again.
async function suggestrefused(browser, origin) {
  const t = await client(browser, origin, collab);
  await clientCalendar(t);
  await t.page.locator('#svp .svp-c-rows [data-c=new]').tap(); await sleep(900);
  await t.page.locator('.svp-c-new textarea[data-f=name]').fill('A reel about our winter menu');
  t.state.writeRefuse = 1;
  await t.page.locator('.svp-c-new .svp-main1').tap(); await sleep(2500);
  const mine = t.page.locator('#svp .svp-c-rows [data-id]', { hasText: 'winter menu' });
  const words = (await mine.innerText()).replace(/\s+/g, ' '), said = await toasts(t);
  ok(/Not sent$/i.test(words) && !/by itself/.test(said), `its row says it was not sent, and nothing says it goes by itself (${words} | ${said})`);
  await mine.tap(); await sleep(1400);
  const inside = (await t.page.locator('#svp .svp-c-idea').innerText()).replace(/\s+/g, ' ');
  ok(/was not sent/i.test(inside) && !/by itself/.test(inside), `the post says the same (${inside})`);
  const before = t.state.upserts.length;
  await t.page.locator('#svp .svp-c-idea [data-a=again]').tap(); await sleep(3500);
  const after = (await t.page.locator('#svp .svp-c-idea').innerText()).replace(/\s+/g, ' ');
  ok(t.state.upserts.length > before && /Your team has it/.test(after), `"Send it again" sends it (${after})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(suggestrefused);
// Scrolled a little (as after suggesting a post), the weekday letters are still whole.
async function weekdays(browser, origin) {
  const t = await client(browser, origin, collab);
  await clientCalendar(t);
  const m = await t.page.evaluate(() => { const box = document.querySelector('#svp .svp-c-cal .svp-scroll'); box.scrollTop = 14; const b = box.querySelector('.svp-c-days b'), r = b.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + 3); return { moved: box.scrollTop, cut: Math.round(box.getBoundingClientRect().top - r.top), seen: !!hit && (hit === b || b.contains(hit)) }; });
  ok(m.moved > 0 && m.cut <= 0 && m.seen, `the weekday letters are whole after a scroll (${JSON.stringify(m)})`);
  await t.ctx.close();
}
MORE.push(weekdays);
// A caption past 2,200 characters cannot be saved and says by how much; emptied, it says why nothing can be saved.
async function captionlimit(browser, origin) {
  const t = await client(browser, origin);
  await opened(t, 'rs1');
  await t.page.locator(CARD + '.svp-c-pen').tap(); await sleep(900);
  const box = t.page.locator('.svp-write textarea'), go = t.page.locator('.svp-write .svp-main1'), line = async () => (await t.page.locator('.svp-write p[role=status]').innerText()).replace(/\s+/g, ' ');
  await box.fill(('Ahora sí, ¡qué café! ☕ https://www.example.com/menu\n\n').repeat(60).slice(0, 2249) + '.'); await sleep(300);
  ok(await go.isDisabled() && /^50 too long\. A caption can be up to 2,200/.test(await line()), `too long: says by how much and does not save (${await line()})`);
  await box.fill(''); await sleep(300);
  ok(await go.isDisabled() && /cannot be empty/.test(await line()), `empty: says why (${await line()})`);
  await box.fill('x'.repeat(2150)); await sleep(300);
  ok(!await go.isDisabled() && /^50 characters left/.test(await line()), `near the end: counts down and saves (${await line()})`);
  await box.fill('Up at four, bread by six.'); await sleep(300);
  ok(!await go.isDisabled() && !/characters|empty/.test(await line()), `a short one says neither (${await line()})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(captionlimit);
// Turned sideways with the keyboard up (a short window), the choices and the whole words box are on screen.
async function typedsideways(browser, origin) {
  const t = await client(browser, origin);
  await opened(t, 'rs1');
  await press(t, '[data-r=no]'); await sleep(900);
  await t.page.evaluate(() => { document.documentElement.style.setProperty('--svp-text', '135%'); document.documentElement.classList.add('svp-big'); });
  await t.page.locator('.svp-askc textarea').fill('Por favor cambien el inicio: https://www.example.com/a/very/long/path/that/never/breaks?utm_source=instagram\nY la música más alegre.\nGracias');
  await t.page.setViewportSize({ width: 568, height: 300 }); await sleep(900);
  const m = await t.page.evaluate(() => { const s = document.querySelector('.svp-askc'), r = q => s.querySelector(q).getBoundingClientRect(), t = r('textarea'), a = r('.svp-about'); return { typing: document.documentElement.classList.contains('svp-typing'), over: Math.round(t.bottom - Math.min(innerHeight, s.getBoundingClientRect().bottom)), choices: Math.round(a.top), box: Math.round(t.height) }; });
  ok(m.typing && m.over <= 0 && m.choices >= 0 && m.box >= 60, `sideways while typing: nothing cut off (${JSON.stringify(m)})`);
  await t.ctx.close();
}
MORE.push(typedsideways);
// A post the team takes off the calendar while it is open is called that, and cannot be approved.
async function removedopen(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  Object.assign(row(t, 'rs1'), { status: 'Archived', updated_at: new Date(Date.now() + 2000).toISOString() });
  await t.page.evaluate(() => loadCalendarPosts({ background: true, skipCache: true })); await sleep(2500);
  const words = (await seen(t)).say, buttons = (await seen(t)).buttons;
  ok(/took this post off your calendar/.test(words) && !/Approve/.test(buttons), `it says the post was taken off (${words} | ${buttons})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(removedopen);
// On a narrow phone a long name gets the card's whole line, not what the day leaves over.
async function longcard(browser, origin) {
  const t = await client(browser, origin, cards => { cards.find(c => c.id === 'rs1').name = 'How we make our sourdough from a starter older than the shop'; });
  await t.page.setViewportSize({ width: 320, height: 568 }); await sleep(900);
  const m = await t.page.evaluate(() => { const meta = document.querySelector('#svp .svp-c-card[data-id=rs1] .svp-c-meta'), b = meta.querySelector('b').getBoundingClientRect(), d = meta.querySelector('span').getBoundingClientRect(); return { name: Math.round(b.width), line: meta.clientWidth - 32, under: d.top >= b.bottom - 2 }; });
  ok(m.name >= m.line - 2 && m.under, `the name has the whole line, the day is under it (${JSON.stringify(m)})`);
  await t.ctx.close();
}
MORE.push(longcard);
// An answer that waited for the line and met a newer post: the message says which post and which part, on whatever is open.
async function lookagain(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  await t.ctx.setOffline(true); t.state.writeOffline = true;
  await t.page.locator(`${CARD} [data-r=yes]`).tap(); await sleep(3000);
  const name = row(t, 'rs1').name;
  Object.assign(row(t, 'rs1'), { asset_url: row(t, 'rs1').asset_url + '&v=2', video_status_at: new Date().toISOString(), updated_at: new Date(Date.now() + 2000).toISOString() });
  t.state.writeOffline = false; await t.ctx.setOffline(false); await t.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await t.page.waitForSelector('.svp-sheet .svp-ask p', { timeout: 20000 }).catch(() => {}); await sleep(2500);
  const said = await t.page.evaluate(() => [...document.querySelectorAll('.svp-sheet:not([data-gone])')].map(s => s.innerText.replace(/\s+/g, ' ')));
  ok(said.length === 1 && said[0].includes(`of the video for "${name}"`) && !/This post/.test(said[0]), `one message, naming the post and the part (${JSON.stringify(said)})`);
  ok(row(t, 'rs1').video_status === 'Client Approval', `and the new video is not approved (${row(t, 'rs1').video_status})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(lookagain);
// An approval that waited offline for a post the team has since removed is not dropped without a word.
async function gonewaiting(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  await t.ctx.setOffline(true); t.state.writeOffline = true;
  await t.page.locator(`${CARD} [data-r=yes]`).tap(); await sleep(3000);
  const name = row(t, 'rs1').name;
  Object.assign(row(t, 'rs1'), { status: 'Archived', updated_at: new Date(Date.now() + 2000).toISOString() });
  t.state.writeOffline = false; await t.ctx.setOffline(false); await t.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await t.page.waitForSelector('.svp-sheet .svp-ask p', { timeout: 20000 }).catch(() => {}); await sleep(3500);
  const said = await t.page.evaluate(() => [...document.querySelectorAll('.svp-sheet:not([data-gone])')].map(s => s.innerText.replace(/\s+/g, ' ')));
  ok(said.length === 1 && said[0].includes(`took "${name}" off your calendar`) && /not sent/.test(said[0]), `one message says the post was removed and the answer not sent (${JSON.stringify(said)})`);
  ok(row(t, 'rs1').video_status === 'Client Approval', `nothing was written on it (${row(t, 'rs1').video_status})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(gonewaiting);
// Approved while the film on show was still coming down (a slow line): the next one is asked for at the press, not a moment after it is on screen.
async function nextearly(browser, origin) {
  const t = await client(browser, origin), asks = [];
  t.page.on('request', r => { if (/frameio-view/.test(r.url())) asks.push(JSON.parse(r.postData() || '{}').card_id); });
  await t.page.evaluate(() => {
    const P = HTMLMediaElement.prototype, add = P.addEventListener, ready = Object.getOwnPropertyDescriptor(P, 'readyState').get;
    P.addEventListener = function (n, ...r) { if (n !== 'canplaythrough') return add.call(this, n, ...r); };
    Object.defineProperty(P, 'readyState', { get() { return Math.min(ready.call(this), 3); }, configurable: true });
  });
  await watch(t, 'rs1'); await sleep(1500);
  const before = asks.includes('rs2');
  await t.page.locator(`${CARD} [data-r=yes]`).tap(); await sleep(250);
  ok(!before && asks.includes('rs2'), `the next video is asked for with the press (before it: ${before}; after: ${asks})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(nextearly);
// Pictures sent as the "video": a finger on them reaches them, so they can be swiped at all.
async function fingerslides(browser, origin) {
  const t = await carousel(browser, origin);
  const hit = await t.page.evaluate(q => { const r = document.querySelector(q + '.svp-slides').getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return e.closest('.svp-slides') ? 'the pictures' : e.className; }, CARD);
  ok(hit === 'the pictures', `the finger lands on the pictures (${hit})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(fingerslides);
// A small phone with large letters, told what is still to look at: the buttons stay on the screen, the pictures keep room.
async function smallpictures(browser, origin) {
  const t = await carousel(browser, origin);
  await t.page.setViewportSize({ width: 320, height: 568 }); await large(t); await sleep(900);
  await t.page.locator(CARD + '[data-r=yes]').tap(); await sleep(1500);
  const m = await t.page.evaluate(q => { const c = document.querySelector(q); return { hint: c.querySelector('.svp-rvw').innerText.slice(0, 40), under: Math.round(Math.max(...[...c.querySelectorAll('.svp-pair button')].map(b => b.getBoundingClientRect().bottom)) - innerHeight), pictures: Math.round(c.querySelector('.svp-slides').getBoundingClientRect().height) }; }, CARD);
  ok(/Before you approve/.test(m.hint) && m.under <= 0 && m.pictures >= 150, `nothing under the edge, room to swipe (${JSON.stringify(m)})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(smallpictures);
// A finger, as the phone itself sends it (Chromium only: the other engine cannot be given one from here).
async function finger(t) {
  const cdp = await t.ctx.newCDPSession(t.page), send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const drag = async (x0, y0, x1, y1, ms = 160) => { await send('touchStart', [{ x: x0, y: y0, id: 1 }]); for (let i = 1; i <= 10; i++) { await send('touchMove', [{ x: x0 + (x1 - x0) * i / 10, y: y0 + (y1 - y0) * i / 10, id: 1 }]); await sleep(ms / 10); } await send('touchEnd', []); };
  const pinch = async (x, y, from, to) => { const two = d => [{ x: x - d, y, id: 1 }, { x: x + d, y, id: 2 }]; await send('touchStart', two(from)); for (let i = 1; i <= 8; i++) { await send('touchMove', two(from + (to - from) * i / 8)); await sleep(25); } await send('touchEnd', []); };
  return { drag, pinch };
}
const chromium = t => t.page.context().browser().browserType().name() === 'chromium';
// Pinched in to read, a finger moves about the page: it does not turn to another post. Pinched out again, it does.
async function zoomswipe(browser, origin) {
  const t = await client(browser, origin);
  if (!chromium(t)) { ok(true, 'zoomed swipe: fingers are sent in Chromium only'); return t.ctx.close(); }
  await t.page.locator('#svp .svp-c-card[data-id=rs1] .svp-main1').tap(); await sleep(2000);
  const f = await finger(t), at = () => t.page.evaluate(q => document.querySelector(q).dataset.id, CARD);
  await f.pinch(195, 420, 30, 100); await sleep(700);
  const scale = await t.page.evaluate(() => visualViewport.scale);
  await f.drag(280, 200, 60, 205); await sleep(1300);
  ok(scale > 1.5 && await at() === 'rs1', `zoomed in, the post stays (zoom ${scale.toFixed(1)}, on ${await at()})`);
  await f.pinch(195, 420, 150, 20); await sleep(700);
  await f.drag(330, 300, 60, 305); await sleep(1500);
  ok(await at() === 'rs2', `zoomed out again, the swipe goes on (${await at()})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(zoomswipe);
// Pinched in, a finger moves the view: on the front page and on a sheet. The sheet stays; before, nothing moved and a drag down threw it away.
async function zoompan(browser, origin) {
  for (const what of ['front page', 'sheet']) {
    const t = await client(browser, origin);
    if (!chromium(t)) { ok(true, 'zoomed pan: fingers are sent in Chromium only'); return t.ctx.close(); }
    if (what === 'sheet') {
      await t.page.locator('#svp .svp-c-card[data-id=rs1] .svp-main1').tap(); await sleep(2000);
      await t.page.locator(CARD + '[data-r=no]').tap(); await sleep(900);
      await t.page.locator('.svp-askc textarea').fill('Words I typed'); await t.page.evaluate(() => document.activeElement.blur()); await sleep(500);
    }
    const f = await finger(t), view = () => t.page.evaluate(() => [visualViewport.scale, visualViewport.offsetLeft, visualViewport.offsetTop, visualViewport.width, visualViewport.height]);
    await f.pinch(195, 420, 30, 100); await sleep(700);
    let [scale, x, y, w, h] = await view();
    await f.drag(x + w / 2, y + h / 2, x + w / 2 - 40, y + h / 2, 300); await sleep(900);
    const [, x2] = await view();
    await f.drag(x2 + w / 2, y + h / 2, x2 + w / 2, y + h / 2 + (y > 100 ? 60 : -60), 300); await sleep(900);     // towards where there is more to see
    const [, , y2] = await view();
    ok(scale > 1.5 && Math.abs(x2 - x) > 5 && Math.abs(y2 - y) > 5, `${what}: pinched in, a drag moves the view (${Math.round(x2 - x)}, ${Math.round(y2 - y)})`);
    if (what === 'sheet') {
      await f.drag(x2 + w / 2, y2 + 20, x2 + w / 2, y2 + 220, 200); await sleep(900);
      ok(await t.page.locator('.svp-sheet:not([data-gone]) textarea').count() === 1, 'a drag down while pinched in does not close the sheet');
    }
    ok(!t.errors.length, `no page errors (${t.errors})`);
    await t.ctx.close();
  }
}
MORE.push(zoompan);
// The times beside the video's bar are part of the bar: a thumb that starts on one does not turn to another post.
async function barends(browser, origin) {
  const t = await client(browser, origin);
  if (!chromium(t)) { ok(true, 'time bar ends: fingers are sent in Chromium only'); return t.ctx.close(); }
  await t.page.locator('#svp .svp-c-card[data-id=rs1] .svp-main1').tap(); await sleep(2000);
  await t.page.locator(CARD + '.svp-rvp').tap(); await sleep(1500);
  const bar = await t.page.locator(CARD + '.svp-scrub').boundingBox(), f = await finger(t);
  await f.drag(bar.x + bar.width - 8, bar.y + bar.height / 2, bar.x + bar.width - 220, bar.y + bar.height / 2 + 3); await sleep(1500);
  const at = await t.page.evaluate(q => document.querySelector(q).dataset.id, CARD);
  ok(at === 'rs1', `a drag from beside the time bar stays on the post (${at})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(barends);


// A message that did not go on a dead line goes by itself when the line returns, once, and says so; after the page was
// closed and opened again with the line still down, too.
async function msglater(browser, origin) {
  const clean = c => Object.assign(c, { comments: [], graphic_comments: [], caption_comments: [], video_tweaks: '[]', graphic_tweaks: '[]', caption_tweaks: '[]' });
  const t = await client(browser, origin, cards => clean(cards[0]));
  const kept = () => t.page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('sv-note-outbox-v1') || '{}')));
  const sent = () => (row(t, 'rs1').video_tweaks + row(t, 'rs1').graphic_tweaks + row(t, 'rs1').caption_tweaks).split('On the train now.').length - 1;
  await watch(t, 'rs1');
  await press(t, '[data-r=more]'); await sleep(700); await t.page.locator('.svp-sheet [data-a=msg]').tap(); await sleep(1100);
  t.state.writeFail = 999;
  await t.page.locator('.svp-c-talk textarea').fill('On the train now.');
  await t.page.locator('.svp-c-talk .svp-main1').tap(); await sleep(700);
  await t.page.locator('.svp-c-talk [data-want=no]').tap(); await sleep(14000);
  const says = (await t.page.locator('.svp-c-talk .svp-c-says').innerText()).replace(/\s+/g, ' ');
  ok(/Not sent yet\. It goes by itself\./.test(says) && !sent(), `the line down: not sent yet, and it says it goes by itself (${says.slice(-90)})`);
  await t.page.locator('.svp-c-talk [aria-label=Back], .svp-c-talk .svp-back').first().tap().catch(() => t.page.goBack()); await sleep(900);
  const first = (await kept())[0];
  t.state.writeFail = 0;
  await t.page.evaluate(() => dispatchEvent(new Event('online')));
  await settles(() => sent() > 0, 25000); await sleep(1500);
  const toast = await toasts(t);
  ok(sent() === 1 && !(await kept()).length, `the line back: it went by itself, once (${sent()} | ${JSON.stringify((await kept()).map(e => [e.state, e.error]))})`);
  ok(/Your message was sent/.test(toast), `and it says so (${toast})`);
  // Words that met a post whose thread could not be read (a page opened on a dead line) go by themselves too.
  await t.page.evaluate(e => {
    localStorage.setItem('sv-note-outbox-v1', JSON.stringify({ [e.id + 'x']: Object.assign(e, { id: e.id + 'x', body: 'From the tunnel.', state: 'failed', error: 'The notes could not be read.', at: Date.now() - 20000 }) }));
    dispatchEvent(new Event('online'));
  }, first);
  await settles(() => /From the tunnel/.test(row(t, 'rs1').video_tweaks), 25000); await sleep(1500);
  ok(row(t, 'rs1').video_tweaks.split('From the tunnel.').length === 2 && !(await kept()).length, `words a thread could not be read for go too (${JSON.stringify((await kept()).map(e => [e.state, e.error]))})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(msglater);


// A cover whose server never answers is not a black box for ever: it is said, with a Try again, and cannot be approved.
async function coverhangs(browser, origin) {
  let stuck = true;
  const t = await client(browser, origin);
  let asked = 0;      // the first request is never answered, whatever comes after
  await t.page.route(/media\.fixture\.test\/stuck/, r => stuck && ++asked ? undefined : r.fallback());
  Object.assign(row(t, 'rs1'), { thumbnail_url: 'https://media.fixture.test/stuck-l.png', updated_at: new Date().toISOString() });
  await readAgain(t.page, 'client'); await sleep(1500);
  await opened(t, 'rs1'); await sleep(2500);
  const grey = () => t.page.evaluate(q => { const s = getComputedStyle(document.querySelector(q + '.svp-pic'), '::after'); return s.content !== 'none' && parseFloat(s.width) > 100 && parseFloat(s.height) > 200; }, CARD);
  ok(await grey(), 'while it is awaited a grey shape holds its place');
  await sleep(19500);
  let m = await seen(t);
  const retry = t.page.locator(CARD + '[data-r=retry]');
  ok(/The cover did not open/.test(m.say) && await retry.count() === 1, `after a while it is said, with Try again (${m.say})`);
  ok(/video and caption/.test(await t.page.locator(CARD + '.svp-pair').innerText()), `the cover is not offered for approval (${await t.page.locator(CARD + '.svp-pair').innerText()})`);
  stuck = false;
  await retry.tap(); await sleep(2500);
  m = await seen(t);
  ok(!/did not open/.test(m.say) && await t.page.locator(CARD + '.svp-pic img.ok').count() === 1, `Try again brings it (${m.say})`);
  ok(!await grey(), 'and the grey shape is gone');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
  // The same for one picture of several whose server never answers: said, and a tap asks afresh.
  const u = await carousel(browser, origin, 'hang');
  await u.got.swipe(); await sleep(17000);
  const gone = u.page.locator(CARD + '.svp-gone:not([hidden])');
  ok(await gone.count() === 1, `the picture that never comes is said (${(await seen(u)).say})`);
  await u.page.locator(CARD + '.svp-slides img').nth(2).tap(); await sleep(2500);
  ok(!await gone.count() && await u.page.locator(CARD + '.svp-slides img').nth(2).evaluate(m => m.naturalWidth > 0), 'a tap brings it');
  await u.ctx.close();
}
MORE.push(coverhangs);


// Pictures sent as the "video" are swiped with a finger like any others: the swipe turns the picture, not the post.
async function picsasvideo(browser, origin) {
  const t = await carousel(browser, origin);
  await sleep(900);
  await t.page.evaluate(q => document.querySelector(q + '.svp-slides').scrollTo({ left: 0, behavior: 'instant' }), CARD); await sleep(600);
  const r = await t.page.locator(CARD + '.svp-slides').boundingBox(), y = r.y + r.height / 2;
  // What the finger lands on, in either engine: it has to be the pictures, or the swipe turns the post.
  const under = await t.page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.svp-slides'), [r.x + r.width * 0.85, y]);
  ok(under, 'the finger lands on the pictures, not on the video over them');
  if (!chromium(t)) return t.ctx.close();      // a finger can only be sent in Chromium
  const cdp = await t.ctx.newCDPSession(t.page);
  for (let i = 0; i <= 8; i++) { await cdp.send('Input.dispatchTouchEvent', { type: i ? 'touchMove' : 'touchStart', touchPoints: [{ x: r.x + r.width * (0.85 - i * 0.09), y, id: 1 }] }); await sleep(20); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(1200);
  const at = await t.page.evaluate(q => [document.querySelector(q.trim())?.dataset.id, document.querySelector(q + '.svp-count')?.innerText], CARD);
  ok(at[0] === 'rs1' && /^2 of 3/.test(at[1] || ''), `one swipe, the second picture of the same post (${at.join(' | ')})`);
  await t.ctx.close();
}
MORE.push(picsasvideo);


// A phone that keeps nothing (storage blocked): an answer that waits for the line is in this page only, and says so.
async function keepopen(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  // The one thing that cannot be written on this phone: the list of waiting answers.
  await t.page.evaluate(() => { const raw = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (String(k).startsWith('sv-client-review-queue')) throw new DOMException('blocked', 'SecurityError'); return raw.call(this, k, v); }; });
  t.state.writeFail = 999;
  await press(t, '[data-r=yes]'); await sleep(8000);
  const said = (await allText(t)) + ' ' + await toasts(t);
  ok(/Keep this page open/.test(said) && row(t, 'rs1').video_status === 'Client Approval', `not sent, and it says to keep the page open (${said.replace(/\s+/g, ' ').slice(0, 300)})`);
  await t.ctx.close();
}
MORE.push(keepopen);


// A link opened with the line down opens by itself when the line returns: nobody has to find "Try again".
async function opensback(browser, origin) {
  const t = await client(browser, origin);
  let down = true;
  await t.page.route(/client-token-verify/, r => down && r.request().method() !== 'OPTIONS' ? r.abort('internetdisconnected') : r.fallback());
  await t.page.evaluate(() => { sessionStorage.clear(); localStorage.clear(); });
  await t.page.goto(t.link + '&phone=next', { waitUntil: 'domcontentloaded' }); await sleep(6000);
  ok(/did not open/.test(await allText(t)) && await t.page.locator('[data-client-entry-state=retry]').count() === 1, 'the line down: it says it did not open');
  down = false;
  await t.page.evaluate(() => dispatchEvent(new Event('online')));
  await t.page.waitForSelector('#svp .svp-c-card, #svp .svp-rv.is-post', { timeout: 20000 }).catch(() => {});
  ok(!await t.page.locator('[data-client-entry-state=retry]').count() && await t.page.locator('#svp .svp-c-card, #svp .svp-rv.is-post').count() > 0, `the line back: the posts are there, nothing pressed (${(await allText(t)).replace(/\s+/g, ' ').slice(0, 120)})`);
  await t.ctx.close();
}
MORE.push(opensback);


// end of area 4.


/* ---- the look ---- */
// (area 5 adds here)
// The smallest phone with large letters, as the phone's own setting gives them (030).
async function small(browser, origin, change) {
  const t = await client(browser, origin, change);
  await t.page.setViewportSize({ width: 320, height: 568 });
  await t.page.evaluate(() => { document.documentElement.style.setProperty('--svp-text', '135%'); document.documentElement.classList.add('svp-big'); });
  await sleep(900);
  return t;
}

async function labels(browser, origin) {
  const t = await client(browser, origin, cards => Object.assign(cards.find(c => c.id === 'rs1'), { platforms: 'youtube', title_status: 'Client Approval', youtube_title: 'A slow walk through the whole shop before we open the doors in the morning' }));
  await opened(t, 'rs1');
  const at = await t.page.evaluate(q => {
    const h = [...document.querySelectorAll(q + '.svp-rvct h3')].find(x => x.textContent === 'Caption'), p = h?.nextElementSibling;
    if (!p) return null;
    const line = document.createRange(); line.selectNodeContents(p);
    return { label: h.getBoundingClientRect().top, first: line.getClientRects()[0].top };
  }, CARD);
  ok(at && Math.abs(at.label - at.first) < 8, `the word "Caption" stands on the line of the caption it names, never alone at the foot (${JSON.stringify(at)})`);
  await t.ctx.close();
}
MORE.push(labels);

async function bigbox(browser, origin) {
  const t = await small(browser, origin);
  await opened(t, 'rs1');
  await press(t, '[data-r=no]'); await sleep(900);
  const spill = await t.page.evaluate(() => [...document.querySelectorAll('#svp .svp-askc .svp-about button')].filter(b => {
    const word = document.createRange(); word.selectNodeContents(b);
    const w = word.getBoundingClientRect(), x = b.getBoundingClientRect();
    return w.left < x.left + 6 || w.right > x.right - 6;
  }).map(b => b.textContent));
  ok(!spill.length, `with large letters on a small phone every choice holds its own word (${spill.join(', ')})`);
  const room = await t.page.evaluate(() => {
    const sh = document.querySelector('#svp .svp-askc'), word = document.createRange(); word.selectNodeContents(sh.querySelector('.svp-cancel'));
    return Math.round(sh.getBoundingClientRect().right - word.getBoundingClientRect().right);
  });
  ok(room >= 16, `and the word Cancel keeps clear of the edge of the box (${room}px)`);
  await t.ctx.close();
}
MORE.push(bigbox);

async function names(browser, origin) {
  const t = await small(browser, origin, cards => Object.assign(cards.find(c => c.id === 'rs1'), { name: 'Old beans? Do this one thing' }));
  const cut = q => t.page.evaluate(q => { const n = document.querySelector(q); return n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 3; }, q);
  ok(!await cut('#svp .svp-c-card[data-id=rs1] .svp-c-meta b'), 'with large letters on a small phone a short name is whole on the first screen');
  await opened(t, 'rs1');
  const under = await t.page.evaluate(q => document.querySelector(q + '.svp-rvh p').getBoundingClientRect().top >= document.querySelector(q + 'h2').getBoundingClientRect().bottom - 3, CARD);
  ok(under && !await cut(CARD + 'h2'), 'and whole on the post itself, the date under it');
  await t.ctx.close();
}
MORE.push(names);

async function done(browser, origin) {
  const t = await small(browser, origin, cards => cards.forEach(c => { if (c.id !== 'rs1') Object.assign(c, { status: 'Approved', video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved' }); }));
  await watch(t, 'rs1');
  await press(t, '[data-r=yes]');
  await t.page.waitForSelector('#svp .svp-c-over:not([hidden]) [data-c-go=calendar]', { timeout: 15000 });
  await sleep(1200);
  const covered = await t.page.evaluate(() => {
    const said = document.querySelector('.sv-toast.show')?.getBoundingClientRect();
    if (!said) return ['no message'];
    return [...document.querySelectorAll('#svp .svp-c-over button')].filter(b => { const r = b.getBoundingClientRect(); return r.top < said.bottom && r.bottom > said.top; }).map(b => b.textContent);
  });
  ok(!covered.length, `at the end the message with Undo lies over no button (${covered.join(', ')})`);
  const end = (await t.page.locator('#svp .svp-c-over').innerText()).replace(/\s+/g, ' ');
  ok(/Your team takes it from here\./.test(end), `and what happens next is said in a line (${end})`);
  await t.ctx.close();
}
MORE.push(done);

// The post screen is for seeing the post: a tall video has the screen down to the buttons, and playing moves nothing.
async function bigpicture(browser, origin) {
  // (No cover waits here: one that does is shown whole first, see wholecover.)
  const t = await client(browser, origin, cards => { cards[0].caption = 'Most people decide in the first second. '.repeat(8); cards[0].graphic_status = 'Approved'; });
  await opened(t, 'rs1');
  const at = () => t.page.evaluate(q => {
    const c = document.querySelector(q.trim()), box = n => n.getBoundingClientRect(), stage = box(c.querySelector('.svp-rvs'));
    const tappable = n => { const r = box(n), top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return n.contains(top) && r.bottom <= innerHeight + 1; };
    return { stage: Math.round(stage.height), bottom: Math.round(stage.bottom), sheet: Math.round(box(c.querySelector('.svp-rvh')).top), buttons: [...c.querySelectorAll('.svp-pair button')].every(tappable),
      words: +getComputedStyle(c.querySelector('.svp-rvcap')).opacity, screen: innerHeight, pair: Math.round(box(c.querySelector('.svp-pair')).top) };
  }, CARD);
  const rest = await at();
  ok(rest.stage >= rest.screen * .8 && rest.bottom <= rest.pair + 1 && rest.buttons && rest.words === 1, `a tall video has the screen down to the buttons (${rest.stage} of ${rest.screen}, ${rest.bottom} | ${rest.pair})`);
  await t.page.locator(CARD + '.svp-rvp').tap(); await sleep(3600);
  const playing = await at();
  ok(playing.stage === rest.stage && playing.words === 0 && playing.buttons, `playing, the words step aside, the buttons stay and the picture does not move (${rest.stage} -> ${playing.stage}, words ${playing.words})`);
  await t.page.locator(CARD + '.svp-rvs').tap({ position: { x: 60, y: 160 } }); await sleep(700);
  const paused = await at();
  ok(paused.words === 1 && paused.stage === rest.stage, `paused, they are back (words ${paused.words})`);
  await t.page.locator(CARD + '.svp-rvmore').tap(); await sleep(900);
  const read = await at();
  ok(read.bottom <= read.sheet + 1 && read.buttons, `a caption they open takes its room under the video, not on it (video ends ${read.bottom}, words from ${read.sheet})`);
  ok(signs(t, 'rs1') === 'Client Approval/Approved/Client Approval', 'and nothing is answered by any of it');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(bigpicture);

// A cover that waits for them is approved with the video: until they press Play, nothing at all lies on it.
async function wholecover(browser, origin) {
  const onit = t => t.page.evaluate(q => {
    const c = document.querySelector(q.trim()), img = c.querySelector('.svp-pic img'), b = c.querySelector('.svp-pic').getBoundingClientRect();
    const k = Math.min(b.width / img.naturalWidth, b.height / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
    const x = b.left + (b.width - w) / 2, y = b.top + (b.height - h) / 2;
    const meets = n => { const r = n.getBoundingClientRect(), s = getComputedStyle(n); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && +s.opacity > 0 && r.left < x + w - 1 && r.right > x + 1 && r.top < y + h - 1 && r.bottom > y + 1; };
    const found = ['.svp-rvl', '.svp-rvh h2', '.svp-rvh p', '.svp-rvi', '.svp-rvcap', '.svp-rvw', '.svp-pair', '.svp-rvp', '.svp-rvsw', '.svp-rvo', '.svp-scrub'].filter(s => [...c.querySelectorAll(s)].some(meets));
    if ([...document.querySelectorAll('#svp .is-post > .svp-rb, .sv-toast.show')].some(meets)) found.push('back or a message');
    if (getComputedStyle(c.querySelector('.svp-rvs'), '::after').content !== 'none') found.push('a shade');
    if (getComputedStyle(img).objectFit !== 'contain') found.push('cut');
    if (x < -1 || y < -1 || x + w > innerWidth + 1 || y + h > innerHeight + 1 || h < 150) found.push('not whole on screen');
    if (h < innerHeight * .38) found.push('small');
    return { found, w: Math.round(w), h: Math.round(h) };
  }, CARD);
  const film = t => t.page.evaluate(q => { const n = document.querySelector(q + '.svp-vid'), v = n.querySelector('video'), r = n.getBoundingClientRect(); return v?.videoWidth ? Math.round(Math.min(r.width, r.height * v.videoWidth / v.videoHeight)) : 0; }, CARD);
  for (const [width, height, large] of [[390, 664], [320, 568, true], [430, 932]]) {
    const t = await client(browser, origin);
    await t.page.setViewportSize({ width, height });
    if (large) await t.page.evaluate(() => { document.documentElement.style.setProperty('--svp-text', '135%'); document.documentElement.classList.add('svp-big'); });
    await sleep(900); await opened(t, 'rs1');
    const rest = await onit(t), where = `${width}x${height}`;
    ok(!rest.found.length, `${where}: nothing lies on a cover that waits (${rest.w}x${rest.h}; ${rest.found.join(', ')})`);
    await t.page.locator(CARD + '.svp-rvp').tap(); await sleep(3600);
    const playing = await film(t);
    await t.page.locator(CARD + '.svp-rvs').tap({ position: { x: 60, y: 140 } }); await sleep(800);
    const paused = await film(t);
    ok(playing > rest.w + 20 && paused === playing, `${where}: Play grows it, and paused it stays so (${rest.w} -> ${playing} -> ${paused})`);
    ok(signs(t, 'rs1') === 'Client Approval/Client Approval/Client Approval' && !t.errors.length, `${where}: nothing answered, no page errors (${t.errors})`);
    await t.ctx.close();
  }
}
MORE.push(wholecover);

// A video without a cover rests on its first picture: that is not watching it.
async function nocover(browser, origin) {
  const t = await client(browser, origin, cards => { cards[0].thumbnail_url = ''; cards[0].graphic_status = 'Approved'; });
  await opened(t, 'rs1'); await sleep(2500);
  await press(t, '[data-r=yes]'); await sleep(2000);
  const m = await seen(t);
  ok(row(t, 'rs1').video_status === 'Client Approval' && /watch the video/.test(m.say), `without a cover, its first picture at rest does not count as watched (${signs(t, 'rs1')} | ${m.say})`);
  await t.ctx.close();
}
MORE.push(nocover);

// The caption's closed box holds whole lines, also with large letters on a small phone.
async function wholelines(browser, origin) {
  const t = await small(browser, origin, cards => { cards[0].caption = 'Most people decide in the first second. '.repeat(8); });
  await opened(t, 'rs1');
  const m = await t.page.evaluate(q => { const n = document.querySelector(q + '.svp-rvct'); return { box: n.clientHeight, line: parseFloat(getComputedStyle(n).lineHeight), all: n.scrollHeight }; }, CARD);
  ok(m.all > m.box && Math.abs(m.box - Math.round(m.box / m.line) * m.line) <= 1.5, `with large letters the caption's box holds whole lines (${m.box} of lines ${m.line} high)`);
  await t.ctx.close();
}
MORE.push(wholelines);

// A cover replaced after they watched the video has not been looked at: Approve shows the new one whole first.
async function newcover(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  await t.page.locator('#svp .is-post > .svp-rb').tap(); await sleep(900);
  const c = row(t, 'rs1'); c.thumbnail_url = c.thumbnail_url.replace('poster-p', 'poster-l');
  await readAgain(t.page, 'client'); await sleep(600);
  await opened(t, 'rs1');
  await press(t, '[data-r=yes]'); await sleep(1800);
  const m = await seen(t), shown = await t.page.evaluate(q => document.querySelector(q + '.svp-pic img')?.src || '', CARD);
  ok(signs(t, 'rs1') === 'Client Approval/Client Approval/Client Approval' && m.part === 'graphic' && /poster-l/.test(shown) && !t.errors.length, `a cover replaced after the video was watched is shown before Approve counts (${signs(t, 'rs1')} | ${m.part} | ${m.say})`);
  await t.ctx.close();
}
MORE.push(newcover);

// The team shares the calendar with them, so a post being made or changed is theirs to open too.
const shared = cards => cards.push({ id: 'p_cal_settings', client: cards[0].client, caption: JSON.stringify({ collab_mode: true }) });
// Three parts read as a list in plain words, not "video and cover picture and caption".
async function threeparts(browser, origin) {
  const t = await client(browser, origin, cards => { ['video_status', 'graphic_status', 'caption_status', 'status'].forEach(k => { cards[0][k] = 'Tweaks Needed'; }); shared(cards); });
  await t.page.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(1500);
  await t.page.locator('#svp .svp-c-days button[data-day="2026-10-23"]').tap(); await sleep(800);
  await t.page.locator('#svp .svp-c-row[data-id=rs1]').tap(); await sleep(1800);
  const card = await t.page.evaluate(() => { const c = document.querySelector('#svp .is-post .svp-rvc:not([inert])'); return ['.svp-rvs', '.svp-rvl'].map(q => c.querySelector(q).innerText).join(' ').replace(/\s+/g, ' '); });
  ok(/the video, cover and caption\./.test(card) && !t.errors.length, `a post being changed names its three parts as a list (${card})`);
  ok((card.match(/your team is|team is on it/gi) || []).length === 1, `and says once that the team is on it (${card})`);
  await t.ctx.close();
}
MORE.push(threeparts);

// A post that is only words and has none yet says so in the middle of the screen.
async function nowords(browser, origin) {
  const t = await client(browser, origin, cards => { Object.assign(cards[0], { video_status: 'N/A', graphic_status: 'N/A', caption_status: 'Approved', status: 'Approved', caption: '', asset_url: '', thumbnail_url: '' }); shared(cards); });
  await t.page.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(1500);
  await t.page.locator('#svp .svp-c-days button[data-day="2026-10-23"]').tap(); await sleep(800);
  await t.page.locator('#svp .svp-c-row[data-id=rs1]').tap(); await sleep(1800);
  const m = await t.page.evaluate(() => { const c = document.querySelector('#svp .is-post .svp-rvc:not([inert])'), n = c.querySelector('.svp-rvt .is-none').getBoundingClientRect(), s = c.querySelector('.svp-rvs').getBoundingClientRect(); return { at: (n.top + n.height / 2 - s.top) / s.height, off: Math.abs(n.left + n.width / 2 - innerWidth / 2) }; });
  ok(m.at > .35 && m.at < .75 && m.off < 4 && !t.errors.length, `"No caption yet" stands in the middle (${m.at.toFixed(2)} down, ${Math.round(m.off)} off the middle; ${t.errors})`);
  await t.ctx.close();
}
MORE.push(nowords);

// On a tall phone the first screen's card reaches down to the thumb, its cover no taller than a video is.
async function tallhome(browser, origin) {
  for (const [width, height] of [[430, 932], [390, 844]]) {
    const t = await client(browser, origin);
    await t.page.setViewportSize({ width, height }); await sleep(900);
    const m = await t.page.evaluate(() => { const c = document.querySelector('#svp .svp-c-card'), b = c.querySelector('.svp-main1').getBoundingClientRect(), p = c.querySelector('.svp-pic').getBoundingClientRect(); return { low: b.bottom / innerHeight, shape: p.height / p.width, gap: document.querySelector('#svp .svp-c-bar').getBoundingClientRect().top - c.getBoundingClientRect().bottom }; });
    ok(m.low > .8 && m.gap < 45 && m.shape <= 1.85 && !t.errors.length, `${width}x${height}: the button is low (${m.low.toFixed(2)} down, ${Math.round(m.gap)} above the bar, cover 1:${m.shape.toFixed(2)}; ${t.errors})`);
    await t.ctx.close();
  }
}
MORE.push(tallhome);

// An opened caption with large letters on a small phone: it scrolls in its box, the two buttons stay on the screen.
async function capfits(browser, origin) {
  const t = await small(browser, origin, cards => { cards[0].name = 'Why the first second matters more than anything after it'; cards[0].caption = 'Most people decide in the first second. '.repeat(30); });
  await opened(t, 'rs1');
  await t.page.locator(CARD + '.svp-rvmore').tap(); await sleep(800);
  const measure = () => t.page.evaluate(q => { const c = document.querySelector(q.trim()), n = c.querySelector('.svp-rvct'), b = c.querySelector('.svp-pair').getBoundingClientRect(); const y = x => c.querySelector(x).getBoundingClientRect(); return { open: c.classList.contains('is-cap'), over: Math.round(Math.max(y('.svp-rvh').bottom - y('.svp-rvct').top, y('.svp-rvct').bottom - y('.svp-c-pen').top)), low: Math.round(b.bottom - innerHeight), scrolls: n.scrollHeight > n.clientHeight + 2, box: n.clientHeight }; }, CARD);
  let m = await measure();
  ok(m.open && m.low <= 0 && m.over <= 0 && m.scrolls && m.box >= 60, `an opened caption leaves the buttons on the screen (${JSON.stringify(m)})`);
  await press(t, '[data-r=yes]'); await sleep(1500);
  m = await measure();
  ok(m.low <= 0 && m.over <= 0 && signs(t, 'rs1') === 'Client Approval/Client Approval/Client Approval' && !t.errors.length, `also with the line about what is left to do (${JSON.stringify(m)}; ${(await seen(t)).say}; ${t.errors})`);
  await press(t, '[data-r=no]'); await sleep(900);
  await t.page.locator('.svp-askc textarea').fill('Please start with the second sentence and cut the pause after the hook, it feels slow.');
  await t.page.locator('.svp-askc .svp-main1').tap(); await sleep(3000);
  m = await measure();
  ok(m.low <= 0, `and after asking for a change, with their words under the post (${JSON.stringify(m)}; ${(await seen(t)).say})`);
  await t.page.locator(CARD + '.svp-rvmore').tap(); await sleep(1200);
  m = await measure();
  ok(!m.open && m.low <= 0, `and with the caption closed again (${JSON.stringify(m)}; ${(await seen(t)).say})`);
  await t.ctx.close();
}
MORE.push(capfits);

// Without internet the first screen says so by itself, and the line goes when the connection is back. Nothing under the thumb moves.
async function offhome(browser, origin) {
  const t = await client(browser, origin);
  const look = () => t.page.evaluate(() => ({ text: document.querySelector('#svp .svp-c-lead p').textContent, at: Math.round(document.querySelector('#svp .svp-c-card .svp-main1').getBoundingClientRect().top) }));
  const before = await look();
  await t.ctx.setOffline(true); await sleep(700);
  const off = await look();
  await t.ctx.setOffline(false); await sleep(900);
  const back = await look();
  ok(/No internet right now\. Nothing is lost\./.test(off.text) && back.text === before.text && !t.errors.length, `the first screen says there is no internet, and stops saying it (${off.text} | ${back.text})`);
  ok(Math.abs(off.at - before.at) <= 1 && Math.abs(back.at - before.at) <= 1, `and its button stays where it was (${before.at}, ${off.at}, ${back.at})`);
  await t.ctx.close();
}
MORE.push(offhome);

// Pressing Approve never makes the words under the picture twitch: they move once at most, not there and back.
async function notwitch(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  await t.page.evaluate(q => { const at = window.__at = []; const tick = () => { if (window.__at !== at) return; const h = document.querySelector(q + '.svp-rvh h2'); if (h && h.closest('.svp-rvc').dataset.id === 'rs1') { const y = Math.round(h.getBoundingClientRect().top); if (at.at(-1) !== y) at.push(y); } requestAnimationFrame(tick); }; tick(); }, CARD);
  await press(t, '[data-r=yes]'); await sleep(700);
  const at = await t.page.evaluate(() => window.__at.splice(0));
  ok(at.length <= 2 && signs(t, 'rs1') === 'Approved/Approved/Approved' && !t.errors.length, `the words move once at most when Approve is pressed (${at.join(' -> ')})`);
  await t.ctx.close();
}
MORE.push(notwitch);

// Sending the video back does not flash a dark "your team has it" screen before the cover that still waits comes.
async function noflash(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  await press(t, '[data-r=no]'); await sleep(700);
  await t.page.locator('.svp-askc textarea').fill('Start later');
  await t.page.evaluate(q => { const at = window.__at = []; const tick = () => { if (window.__at !== at) return; const c = document.querySelector(q.trim()), n = c?.querySelector('.svp-rvn > b'), w = n ? n.textContent : ''; if (at.at(-1) !== w) at.push(w); requestAnimationFrame(tick); }; tick(); }, CARD);
  await t.page.locator('.svp-askc .svp-main1').tap(); await sleep(2200);
  const at = await t.page.evaluate(() => window.__at.splice(0));
  ok(at.every(w => !w) && row(t, 'rs1').video_status === 'Tweaks Needed' && (await seen(t)).part === 'graphic' && !t.errors.length, `the cover that waits stands there at once (${JSON.stringify(at)})`);
  await t.ctx.close();
}
MORE.push(noflash);

// A post opened from the calendar grows out of its row while the calendar fades under it: never a cut to a black screen.
async function noblackcut(browser, origin) {
  // An approved post opens straight from its row (one that waits slides up from below instead).
  const t = await client(browser, origin, cards => { Object.assign(cards[0], { video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved', status: 'Approved' }); shared(cards); });
  await t.page.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(600);
  const day = t.page.locator('#svp [data-day="2026-10-23"]');
  if (await day.count()) { await day.tap(); await sleep(600); }
  await t.page.evaluate(() => { const at = window.__at = []; const tick = () => { if (window.__at !== at) return; const p = document.querySelector('#svp .svp-rv.is-page'), f = p && p.querySelector('.svp-rvfloor'); if (p) at.push([getComputedStyle(p).backgroundColor !== 'rgba(0, 0, 0, 0)', f ? +getComputedStyle(f).opacity : 1]); requestAnimationFrame(tick); }; tick(); });
  await t.page.locator('#svp .svp-c-row[data-id=rs1]').tap(); await sleep(900);
  const at = await t.page.evaluate(() => window.__at.splice(0)), flew = at.some(x => x[1] < 1);
  ok(flew && !at[0][0] && at[0][1] < .6 && at.at(-1)[0] && !t.errors.length, `the calendar is still there when the post starts to grow (${at.slice(0, 4).join(' ')} ... ${at.at(-1)})`);
  await t.ctx.close();
}
MORE.push(noblackcut);

// A message that arrives after the posts takes the place of the sentence under the heading: nothing under it moves.
async function latemail(browser, origin) {
  const t = await client(browser, origin, cards => cards.forEach(c => { c.video_tweaks = '[]'; }));
  const at = () => t.page.evaluate(() => ['.svp-pic', '.svp-main1'].map(q => Math.round(document.querySelector('#svp .svp-c-card ' + q).getBoundingClientRect().top)).join());
  const before = await at();
  teamNote(t.state.cards, 'rs3', 'We moved this one a day later.');
  await readAgain(t.page, 'client'); await sleep(1500);
  const line = t.page.locator('#svp .svp-c-mail'), box = await line.boundingBox();
  ok(await line.isVisible() && box.height >= 44 && await at() === before && !t.errors.length, `the message line arrives without moving the picture or the button (${before} -> ${await at()}, ${box && Math.round(box.height)}px to press)`);
  await t.ctx.setOffline(true); await sleep(900);
  ok(await at() === before && !await line.isVisible(), `nor does losing the internet move them (${await at()})`);
  await t.ctx.setOffline(false); await sleep(900);
  ok(await at() === before && await line.isVisible(), `and the message is there again with it (${await at()})`);
  await t.ctx.close();
}
MORE.push(latemail);

// "more" opens the caption in one movement, not in a jump; the two buttons under it do not move at all.
async function capglide(browser, origin) {
  const t = await client(browser, origin, cards => { cards[0].caption = 'Most mornings start the same way and that is the point of this one. '.repeat(7); });
  await watch(t, 'rs1');
  const run = async () => {
    await t.page.evaluate(q => { const at = window.__at = []; const tick = () => { if (window.__at !== at) return; const c = document.querySelector(q.trim()); at.push([Math.round(c.querySelector('.svp-rvh').getBoundingClientRect().top), Math.round(c.querySelector('.svp-pair').getBoundingClientRect().top)]); requestAnimationFrame(tick); }; tick(); }, CARD);
    await t.page.locator(CARD + '.svp-rvmore').tap(); await sleep(700);
    const at = await t.page.evaluate(() => window.__at.splice(0));
    return { way: new Set(at.map(x => x[0])).size, from: at[0][0], to: at.at(-1)[0], still: new Set(at.map(x => x[1])).size === 1 };
  };
  const opened_ = () => t.page.evaluate(q => document.querySelector(q.trim()).classList.contains('is-cap'), CARD);
  if (await opened_()) { await t.page.locator(CARD + '.svp-rvmore').tap(); await sleep(700); }      // watching may have opened it, to be read
  const open_ = await run(), shut_ = await run();
  ok(open_.way > 4 && open_.to < open_.from - 40 && open_.still && !t.errors.length, `the caption slides open (${open_.way} places from ${open_.from} to ${open_.to}, buttons still: ${open_.still})`);
  ok(shut_.way > 4 && Math.abs(shut_.to - open_.from) <= 1 && shut_.still, `and slides shut (${shut_.way} places back to ${shut_.to})`);
  await t.ctx.close();
}
MORE.push(capglide);

// A post that waits grows out of its calendar row, as the others do.
async function watchgrows(browser, origin) {
  const t = await client(browser, origin, shared);
  await t.page.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(1500);
  await t.page.locator('#svp .svp-c-days button[data-day="2026-10-23"]').tap(); await sleep(800);
  await t.page.evaluate(() => { window.__flew = false; new MutationObserver(() => { if (document.querySelector('#svp .svp-rvfly')) window.__flew = true; }).observe(document.getElementById('svp'), { childList: true, subtree: true }); });
  await t.page.locator('#svp .svp-c-row[data-id=rs1]').first().tap(); await sleep(1500);
  ok(await t.page.evaluate(() => window.__flew && !document.querySelector('#svp .svp-rvfly')) && (await seen(t)).part === 'video' && !t.errors.length, 'a waiting post grows out of its row');
  await t.ctx.close();
}
MORE.push(watchgrows);

// A short narrow phone (320x568): Approve stays on two lines, and the calendar shows the first post that waits whole.
async function narrow(browser, origin) {
  const t = await carousel(browser, origin);
  await t.page.setViewportSize({ width: 320, height: 568 }); await sleep(900);
  const lines = await t.page.evaluate(q => [...document.querySelectorAll(q + '.svp-pair button')].map(b => { const r = document.createRange(); r.selectNodeContents(b); return new Set([...r.getClientRects()].map(x => Math.round(x.top))).size; }), CARD);
  ok(lines.length === 2 && Math.max(...lines) <= 2, `the two buttons under a carousel stay on two lines at most (${lines})`);
  await home(t);
  await t.page.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(1500);
  const m = await t.page.evaluate(() => { const row = document.querySelector('#svp .svp-c-rows .svp-c-row'), bar = document.querySelector('#svp .svp-c-bar'); return { row: Math.round(row.getBoundingClientRect().bottom), bar: Math.round(bar.getBoundingClientRect().top), day: Math.round(document.querySelector('#svp .svp-c-days button').getBoundingClientRect().height) }; });
  ok(m.row <= m.bar && m.day >= 44 && !t.errors.length, `the first waiting post of the calendar is whole above the bar (${m.row} vs ${m.bar}, days ${m.day}px)`);
  await t.ctx.close();
}
MORE.push(narrow);

// The buttons stacked under a post have the same corners, as everywhere else in the app.
async function corners(browser, origin) {
  const t = await client(browser, origin);
  await opened(t, 'rs1');
  const r = await t.page.evaluate(q => ['.svp-rvx > .svp-rvp', '.svp-rvnew', '.svp-pair .svp-main1'].map(s => { const e = document.querySelector(q + s); return e && e.getClientRects().length ? getComputedStyle(e).borderTopLeftRadius : null; }), CARD);
  ok(r[0] && r[2] && r.filter(Boolean).every(x => x === r[2]) && !t.errors.length, `"Play the video", the message and the two buttons have one corner (${r})`);
  await t.ctx.close();
}
MORE.push(corners);

// Large letters on a small phone: the message line shows whole lines only, and a long button keeps its words off its edges.
async function bigfit(browser, origin) {
  const t = await small(browser, origin, cards => { cards.forEach(c => { c.video_tweaks = '[]'; }); teamNote(cards, 'rs3', 'We moved this one a day later.'); });
  const m = await t.page.evaluate(() => { const s = document.querySelector('#svp .svp-c-mail span'), q = getComputedStyle(s); return { cut: s.scrollHeight > s.clientHeight + 1, under: parseFloat(q.paddingBottom), bottom: Math.round(s.getBoundingClientRect().bottom), pic: Math.round(document.querySelector('#svp .svp-c-card .svp-pic').getBoundingClientRect().top) }; });
  ok(!(m.cut && m.under) && m.bottom <= m.pic, `the message line shows whole lines and stays off the picture (${JSON.stringify(m)})`);
  const air = await t.page.evaluate(() => { const o = document.querySelector('#svp .svp-c-over'), b = document.createElement('button'); b.type = 'button'; b.className = 'svp-main1'; b.textContent = "Read your team's new message"; o.hidden = false; o.append(b); const r = document.createRange(); r.selectNodeContents(b); const w = r.getBoundingClientRect(), k = b.getBoundingClientRect(); b.remove(); o.hidden = true; return { lines: Math.round(w.height), above: Math.round(w.top - k.top), below: Math.round(k.bottom - w.bottom) }; });
  ok(air.above >= 6 && air.below >= 6 && !t.errors.length, `a button of two lines has room above and below them (${JSON.stringify(air)})`);
  await t.ctx.close();
}
MORE.push(bigfit);

// While an approval is on its way the words under the picture stand still, and it says it is sending until it is saved.
async function stillsend(browser, origin) {
  for (const big of [false, true]) {
    const t = await client(browser, origin);
    await t.page.setViewportSize({ width: 320, height: 568 }); await sleep(600);
    if (big) await large(t);
    await watch(t, 'rs1'); await sleep(600);
    t.state.writeDelay = 900;
    await t.page.evaluate(q => { const at = window.__at = []; const tick = () => { if (window.__at !== at) return; const c = document.querySelector(q.trim()); if (c && c.dataset.id === 'rs1') { const w = c.querySelector('.svp-rvw'), row = [Math.round(c.querySelector('.svp-rvh h2').getBoundingClientRect().top), w.hidden ? '' : w.firstChild?.textContent || '']; if (String(at.at(-1)) !== String(row)) at.push(row); } requestAnimationFrame(tick); }; tick(); }, CARD);
    await press(t, '[data-r=yes]'); await sleep(2600);
    const at = await t.page.evaluate(() => window.__at.splice(0)), sent = at.filter(x => /^(Sending|Approved)/.test(x[1])), tops = sent.map(x => x[0]);
    ok(sent.some(x => /^Sending/.test(x[1])) && Math.max(...tops) - Math.min(...tops) <= 1 && signs(t, 'rs1') === 'Approved/Approved/Approved' && !t.errors.length, `the words stand still while an approval is sent${big ? ', large letters too' : ''} (${sent.map(x => x.join(' ')).join(' | ')})`);
    await t.ctx.close();
  }
}
MORE.push(stillsend);

// The first words after a press are that it is on its way: nothing says "Approved", or that the team has it, before it is saved.
async function noearly(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1'); await sleep(600);
  t.state.writeDelay = 2500;
  await t.page.evaluate(q => { const at = window.__at = []; const tick = () => { const c = document.querySelector(q.trim()); if (c && c.dataset.id === 'rs1') { const w = c.querySelector('.svp-rvw'), said = w.hidden ? '' : w.firstChild?.textContent || '', toast = [...document.querySelectorAll('.sv-toast')].map(n => n.textContent).join(' '), row = said + (toast ? ' [' + toast + ']' : ''); if (at.at(-1) !== row) at.push(row); } if (window.__at === at) requestAnimationFrame(tick); }; tick(); }, CARD);
  await press(t, '[data-r=yes]'); await sleep(1500);
  const early = await t.page.evaluate(() => window.__at.splice(0)), saved = signs(t, 'rs1');
  const first = early.findIndex(x => /^Sending\. Keep this page open\./.test(x));
  ok(saved !== 'Approved/Approved/Approved' && first >= 0 && !early.some(x => /approved|is on it|has it/i.test(x)) && !t.errors.length, `nothing says it is approved while it is still on its way (${saved} | ${early.join(' | ')})`);
  await settles(() => signs(t, 'rs1') === 'Approved/Approved/Approved', 12000);
  ok(signs(t, 'rs1') === 'Approved/Approved/Approved', `and it is saved after that (${signs(t, 'rs1')})`);
  await t.ctx.close();
}
MORE.push(noearly);

// The conversation says which post it is about with its picture, as the team's does, and a tap there shows the post.
async function talkpic(browser, origin) {
  const t = await client(browser, origin);
  await t.page.setViewportSize({ width: 320, height: 568 }); await sleep(600);
  await opened(t, 'rs1');
  await press(t, '[data-r=more]'); await sleep(700);
  await t.page.locator('#svp .svp-sheet [data-a=msg]').tap(); await sleep(1500);
  const head = () => t.page.evaluate(() => { const h = document.querySelector('#svp .svp-c-talk .svp-ph'); if (!h) return null; const back = h.querySelector('[data-svp=back]').getBoundingClientRect(), b = h.querySelector('.svp-mg-post'), img = b?.querySelector('.svp-pic img'), r = b?.getBoundingClientRect(); return { pic: !!img && img.getBoundingClientRect().height >= 30, words: b?.innerText.replace(/\s+/g, ' ') || h.innerText.replace(/\s+/g, ' '), clear: !!r && r.left >= back.right - 1 && r.right <= innerWidth, tall: Math.round(h.getBoundingClientRect().height) }; });
  const m = await head();
  ok(m.pic && m.clear && /Your team Why the first second matters/.test(m.words) && !t.errors.length, `the conversation shows the post's picture beside its name (${JSON.stringify(m)})`);
  await t.page.locator('#svp .svp-c-talk .svp-mg-post').tap({ timeout: 3000 }).catch(() => {}); await sleep(1200);
  const back = await t.page.evaluate(q => ({ talk: !!document.querySelector('#svp .svp-c-talk:not([data-gone])'), posts: document.querySelectorAll('#svp .svp-rv.is-post:not([data-gone])').length, id: document.querySelector(q.trim())?.dataset.id }), CARD);
  ok(!back.talk && back.posts === 1 && back.id === 'rs1' && !t.errors.length, `and a tap on it is the way back to the post (${JSON.stringify(back)})`);
  await t.ctx.close();
  // Without the new look the conversation is the one they have today.
  const u = await client(browser, origin, null, '');
  await u.page.locator('#svp [data-r=more]').first().tap(); await sleep(900);
  await u.page.locator('#svp .svp-sheet [data-a=msg]').tap(); await sleep(1500);
  const today = await u.page.evaluate(() => { const h = document.querySelector('#svp .svp-c-talk .svp-ph'), b = h?.querySelector(':scope > b'); return { title: b && b.getClientRects().length ? b.textContent : '', added: !!h?.querySelector('.svp-mg-post') }; });
  ok(today.title === 'Your team' && !today.added && !u.errors.length, `today's page keeps its own heading (${JSON.stringify(today)})`);
  await u.ctx.close();
}
MORE.push(talkpic);

// Someone who lives in the calendar: a way back to this month on every other one, a suggestion they move is followed to its
// new day, and sending one does not scroll the month away when its row is already in sight.
async function planner(browser, origin) {
  const t = await client(browser, origin, shared);
  const p = t.page, cal = () => p.evaluate(() => { const v = document.querySelector('#svp .svp-c-cal'), now = v.querySelector('[data-c=now]'), h1 = v.querySelector('h1'); return { h1: h1.textContent, whole: h1.scrollWidth <= h1.clientWidth, now: !!now && now.getClientRects().length > 0, picked: v.querySelector('.svp-c-days button[data-on]')?.dataset.day || '', top: Math.round(v.querySelector('.svp-scroll').scrollTop), idea: [...v.querySelectorAll('.svp-c-rows [data-id]')].filter(r => /Slow morning/.test(r.innerText)).map(r => r.innerText.replace(/\s+/g, ' '))[0] || '' }; });
  await p.setViewportSize({ width: 320, height: 568 }); await sleep(500);
  await large(t);
  await p.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(1500);
  await p.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(900);      // again: this month, whatever the made-up posts' month is
  const here = await cal();
  await p.locator('#svp .svp-c-top [data-c=next]').tap(); await sleep(900);
  const away = await cal();
  await p.locator('#svp .svp-c-top [data-c=now]').tap({ timeout: 3000 }).catch(() => {}); await sleep(900);
  const back = await cal();
  ok(!here.now && away.now && away.whole && back.h1 === here.h1 && !back.now && !t.errors.length, `another month has a Today button that brings this one back, the month's name whole beside it (${[here, away, back].map(x => x.h1 + ' ' + x.now + ' ' + x.whole).join(' | ')})`);
  await p.locator('#svp .svp-c-top [data-c=next]').tap(); await sleep(900);
  const day = await p.evaluate(() => [...document.querySelectorAll('#svp .svp-c-grid:not(.is-side) button[data-day]')][9].dataset.day), other = day.slice(0, 8) + '20';
  await p.locator(`#svp .svp-c-days button[data-day="${day}"]`).tap(); await sleep(700);
  await p.locator('#svp [data-c=newday]').tap(); await sleep(900);
  await p.locator('#svp .svp-c-new textarea').first().fill('Slow morning at the counter');
  await p.locator('#svp .svp-c-new .svp-main1').tap(); await sleep(2500);
  await p.locator('#svp .svp-c-rows [data-id]', { hasText: 'Slow morning' }).first().tap(); await sleep(1800);
  await p.locator('#svp .svp-c-idea [data-a=idea]').tap(); await sleep(900);
  await p.locator('#svp .svp-c-new [data-a=day]').tap(); await sleep(900);
  await p.locator(`#svp .svp-sheet .svp-days button[data-d="${other}"]`).tap(); await sleep(900);
  await p.locator('#svp .svp-c-new .svp-main1').tap(); await sleep(2200);
  await p.locator('#svp .svp-c-idea .svp-ph [data-svp=back]').tap(); await sleep(1000);
  const moved = await cal();
  ok(moved.picked === other && /Slow morning/.test(moved.idea) && !t.errors.length, `a suggestion moved to another day takes the calendar there (${moved.picked} for ${other} | ${moved.idea})`);
  await t.ctx.close();
  const u = await client(browser, origin, shared);
  await u.page.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(1500);
  await u.page.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(900);
  await u.page.locator('#svp .svp-c-top [data-c=next]').tap(); await sleep(900);
  const free = await u.page.evaluate(() => [...document.querySelectorAll('#svp .svp-c-grid:not(.is-side) button[data-day]')][9].dataset.day);
  await u.page.locator(`#svp .svp-c-days button[data-day="${free}"]`).tap(); await sleep(700);
  await u.page.locator('#svp [data-c=newday]').tap(); await sleep(900);
  await u.page.locator('#svp .svp-c-new textarea').first().fill('Slow morning at the counter');
  await u.page.locator('#svp .svp-c-new .svp-main1').tap(); await sleep(2500);
  const kept = await u.page.evaluate(() => { const v = document.querySelector('#svp .svp-c-cal'), row = [...v.querySelectorAll('.svp-c-rows [data-id]')].find(r => /Slow morning/.test(r.innerText)); return { top: Math.round(v.querySelector('.svp-scroll').scrollTop), seen: !!row && row.getBoundingClientRect().bottom < innerHeight - 40 }; });
  ok(kept.seen && kept.top === 0 && !u.errors.length, `a new suggestion in sight leaves the month where it was (${JSON.stringify(kept)})`);
  await u.ctx.close();
}
MORE.push(planner);

// A day that already has a post is looked at, then "Suggest a post": that day is filled in. The Calendar tab starts over.
async function plannerday(browser, origin) {
  const t = await client(browser, origin, shared);
  const p = t.page;
  await p.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(1500);
  await p.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(900);
  await p.locator('#svp .svp-c-top [data-c=next]').tap(); await sleep(900);
  const day = await p.evaluate(() => [...document.querySelectorAll('#svp .svp-c-grid:not(.is-side) button[data-day]')][9].dataset.day);
  const card = t.state.cards.find(c => c.id === 'rs1'); card.scheduled_date = day;
  await readAgain(p, 'client'); await sleep(900);
  await p.locator(`#svp .svp-c-days button[data-day="${day}"]`).tap(); await sleep(700);
  const one = await p.locator('#svp [data-c=newday]').count();
  await p.locator('#svp [data-c=new]').tap(); await sleep(900);
  const said = await p.locator('#svp .svp-c-new [data-a=day]').innerText();
  ok(!one && said.includes(String(Number(day.slice(8)))) && !/Any day/.test(said) && !t.errors.length, `"Suggest a post" on a day with a post fills that day in (${day}: ${said.trim()})`);
  await p.locator('#svp .svp-c-new [data-svp=back]').tap(); await sleep(900);
  await p.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(900);      // back to this month
  await p.locator('#svp .svp-c-grid:not(.is-side) button[data-day]').nth(9).tap(); await sleep(700);
  const picked = await p.locator('#svp .svp-c-days button[data-on]').count();
  await p.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(900);
  const after = await p.evaluate(() => ({ on: document.querySelectorAll('#svp .svp-c-days button[data-on]').length, head: document.querySelector('#svp .svp-c-rows .svp-c-head h2')?.textContent || '' }));
  ok(picked === 1 && !after.on && !/day \d/.test(after.head) && !t.errors.length, `the Calendar tab, tapped again, lets go of the picked day (${picked} -> ${JSON.stringify(after)})`);
  await t.ctx.close();
}
MORE.push(plannerday);

// A small phone with large letters: what a tapped day holds comes up clear of the bar, and no number in the month is
// printed over the little picture sign.
async function daybig(browser, origin) {
  const t = await client(browser, origin, shared);
  const p = t.page;
  await p.setViewportSize({ width: 320, height: 568 }); await sleep(500);
  await large(t);
  await p.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(1500);
  await p.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(900);
  await p.locator('#svp .svp-c-top [data-c=next]').tap(); await sleep(900);
  const day = await p.evaluate(() => [...document.querySelectorAll('#svp .svp-c-grid:not(.is-side) button[data-day]')][9].dataset.day);
  await p.locator(`#svp .svp-c-days button[data-day="${day}"]`).tap(); await sleep(1200);
  const m = await p.evaluate(() => { const b = document.querySelector('#svp [data-c=newday]').getBoundingClientRect(), bar = document.querySelector('#svp .svp-c-bar').getBoundingClientRect(); return { bottom: Math.round(b.bottom), bar: Math.round(bar.top) }; });
  ok(m.bottom <= m.bar && !t.errors.length, `the tapped day's button is clear of the bar (${JSON.stringify(m)})`);
  const card = t.state.cards.find(c => c.id === 'rs1'); card.scheduled_date = day; card.thumbnail_url = ''; card.asset_url = '';
  await readAgain(p, 'client'); await sleep(900);
  const over = await p.evaluate(d => { const b = document.querySelector(`#svp .svp-c-days button[data-day="${d}"]`), n = b.querySelector(':scope > i'), s = b.querySelector('.svp-pic svg'); if (!n) return 'no number'; if (!s || !s.getClientRects().length) return ''; const x = n.getBoundingClientRect(), y = s.getBoundingClientRect(); return x.right > y.left + 1 && x.left < y.right - 1 && x.bottom > y.top + 1 && x.top < y.bottom - 1 ? 'covered' : ''; }, day);
  ok(!over && !t.errors.length, `no day number is printed over the picture sign (${over})`);
  await t.ctx.close();
}
MORE.push(daybig);


MORE.push(todaysame);

// end of area 5.

/* ---- area 7: a fresh pair of eyes ---- */
// A caption longer than its box is not read by opening it: its end has to have been on the screen.
async function capend(browser, origin) {
  const t = await small(browser, origin, cards => { cards[0].caption = Array.from({ length: 30 }, (_, i) => `Step ${i + 1}: pour slowly and wait.`).join('\n'); });
  await opened(t, 'rs1');
  await t.page.locator(CARD + '.svp-rvp').tap(); await past(t.page); await t.page.evaluate(q => document.querySelector(q + 'video')?.pause(), CARD); await sleep(400);
  const box = () => t.page.evaluate(q => { const n = document.querySelector(q + '.svp-rvct'), s = getComputedStyle(n); return { top: n.scrollTop, below: n.scrollHeight - n.scrollTop - n.clientHeight, fade: /gradient/.test(s.maskImage || s.webkitMaskImage || '') }; }, CARD);
  await press(t, '[data-r=yes]'); await sleep(1500);
  let m = await box();
  ok(signs(t, 'rs1') === 'Client Approval/Client Approval/Client Approval' && m.below > 40 && m.fade, `the first press opens the caption, which fades where more follows (${signs(t, 'rs1')} ${JSON.stringify(m)})`);
  await press(t, '[data-r=yes]'); await sleep(1800);
  let say = (await seen(t)).say;
  ok(signs(t, 'rs1') === 'Client Approval/Client Approval/Client Approval' && /to the end/.test(say), `a second press without reading on approves nothing (${signs(t, 'rs1')} | ${say})`);
  await t.page.locator(CARD + '.svp-rvmore').tap(); await sleep(600);
  await t.page.locator(CARD + '.svp-rvmore').tap(); await sleep(600);
  await press(t, '[data-r=yes]'); await sleep(1800);
  ok(signs(t, 'rs1') === 'Client Approval/Client Approval/Client Approval', `nor after it is closed and opened again (${signs(t, 'rs1')})`);
  await toEnd(t); await sleep(400);
  m = await box(); say = (await seen(t)).say;
  ok(!m.fade && !/to the end/.test(say), `at the end the fade and the line that asked are gone (${JSON.stringify(m)} | ${say})`);
  await press(t, '[data-r=yes]'); await settles(() => row(t, 'rs1').caption_status === 'Approved');
  ok(row(t, 'rs1').caption_status === 'Approved' && !t.errors.length, `read to the end, one press approves (${signs(t, 'rs1')}; ${t.errors})`);
  await t.ctx.close();
}
MORE.push(capend);

// While a video plays, what stays on it is readable: a save that did not go through is not bare red words on the picture.
async function playingsaid(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  await t.page.locator(CARD + '.svp-rvp').tap(); await sleep(900);
  t.state.writeFail = true;
  await t.page.route(/calendar-upsert|calendar-card-write|production-write/, r => r.request().method() === 'OPTIONS' ? r.fallback() : r.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: '{"ok":false,"error":"refused"}' }));
  await press(t, '[data-r=yes]'); await until(t, x => /not saved/.test(x.say), 15000); await sleep(3000);
  const m = await t.page.evaluate(q => { const c = document.querySelector(q.trim()), bg = x => getComputedStyle(c.querySelector(x)).backgroundColor, on = v => !/rgba\(0, 0, 0, 0\)|transparent/.test(v); return { playing: c.classList.contains('is-clear') && c.classList.contains('is-over'), line: on(bg('.svp-rvw')), more: getComputedStyle(c.querySelector('[data-r=more]').closest('.svp-rvh > *')).opacity === '0' || on(bg('[data-r=more]')), say: c.querySelector('.svp-rvw').textContent }; }, CARD);
  ok(m.playing && /not saved/.test(m.say), `the refused save is said while the video plays (${JSON.stringify(m)})`);
  ok(m.line && m.more, `on a solid ground, and the More dots do not float bare beside it (${JSON.stringify(m)})`);
  await t.ctx.close();
}
MORE.push(playingsaid);
// A video of some length approved after a second or two of it: asked about first, with watching on as the main choice.
async function startonly(browser, origin) {
  const t = await client(browser, origin);
  await opened(t, 'rs1');
  await t.page.locator(CARD + '.svp-rvp').tap(); await sleep(1100);
  const film = () => t.page.evaluate(() => { const v = document.querySelector('#svp .svp-rv.is-post video'); return v ? { t: v.currentTime, long: v.duration, paused: v.paused } : {}; });      // (under a question the post is inert)
  const sheet = () => t.page.evaluate(() => { const e = [...document.querySelectorAll('#svp .svp-sheet:not([data-gone])')].pop(); return e ? { say: e.querySelector('.svp-sh').textContent, main: e.querySelector('.svp-main1').textContent, other: e.querySelector('.svp-main2').textContent } : null; });
  await press(t, '[data-r=yes]'); await sleep(900);
  let q = await sheet(), f = await film();
  ok(signs(t, 'rs1') === 'Client Approval/Client Approval/Client Approval' && f.long > 10, `after a second of a ${Math.round(f.long)} s video nothing is approved yet (${signs(t, 'rs1')})`);
  ok(q && q.say === 'You have only seen the start. Approve anyway?' && q.main === 'Watch the rest' && q.other === 'Approve anyway' && f.paused, `it asks, with watching on as the main choice, and the video waits (${JSON.stringify(q)} paused ${f.paused})`);
  const at = f.t;
  await t.page.locator('#svp .svp-sheet .svp-main1').tap(); await sleep(900);
  f = await film();
  ok(!(await sheet()) && !f.paused && f.t >= at, `Watch the rest plays on from there (${JSON.stringify(f)} from ${at})`);
  await sleep(4500);
  await press(t, '[data-r=yes]'); await settles(() => row(t, 'rs1').video_status === 'Approved');
  ok(!(await sheet()) && row(t, 'rs1').video_status === 'Approved' && !t.errors.length, `past 5 seconds one press approves, unasked (${signs(t, 'rs1')}; ${t.errors})`);
  await t.ctx.close();
  // Their word is enough: Approve anyway approves. And a jump along the bar is not watching.
  const u = await client(browser, origin);
  await opened(u, 'rs1');
  await u.page.locator(CARD + '.svp-rvp').tap(); await sleep(1100);
  await u.page.evaluate(q => { const v = document.querySelector(q + 'video'); v.pause(); v.currentTime = v.duration - 1; }, CARD); await sleep(600);
  await press(u, '[data-r=yes]'); await sleep(900);
  ok(!!(await u.page.locator('#svp .svp-sheet .svp-main2').count()), 'jumped to the end, it still asks');
  await u.page.locator('#svp .svp-sheet .svp-main2').tap(); await settles(() => row(u, 'rs1').video_status === 'Approved');
  ok(row(u, 'rs1').video_status === 'Approved' && !u.errors.length, `Approve anyway approves (${signs(u, 'rs1')}; ${u.errors})`);
  await u.ctx.close();
}
MORE.push(startonly);
// A tall cover on the first screen is shown whole, and the button under it is still on the smallest phone.
async function covershown(browser, origin) {
  const t = await client(browser, origin);
  for (const [width, height] of [[390, 664], [320, 568]]) {
    await t.page.setViewportSize({ width, height }); await sleep(900);
    const m = await t.page.evaluate(() => { const c = document.querySelector('#svp .svp-c-card'), pic = c.querySelector('.svp-pic'), img = pic.querySelector('img'), r = pic.getBoundingClientRect(), s = Math.min(r.width / img.naturalWidth, r.height / img.naturalHeight), btn = c.querySelector('.svp-main1').getBoundingClientRect(), bar = document.querySelector('#svp .svp-c-bar').getBoundingClientRect();
      return { fit: getComputedStyle(img).objectFit, tall: img.naturalHeight / img.naturalWidth > r.height / r.width + .05, seen: Math.round(img.naturalHeight * s), box: Math.round(r.height), under: Math.round(btn.bottom - bar.top) }; });
    ok(m.tall && m.fit === 'contain' && m.seen <= m.box + 1, `${width}: the whole of a tall cover is on the card (${JSON.stringify(m)})`);
    ok(m.box >= 150 && m.under <= 0, `${width}: with room to see it, and the button above the bar (${JSON.stringify(m)})`);
  }
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(covershown);
// Removing a post cannot be undone: the button under the thumb keeps it, removing is the quieter one.
async function keepit(browser, origin) {
  const t = await client(browser, origin);
  await opened(t, 'rs1');
  await press(t, '[data-r=more]'); await sleep(700);
  await t.page.locator('.svp-sheet [data-a=scrap]').tap(); await sleep(900);
  const m = await t.page.evaluate(() => { const e = [...document.querySelectorAll('#svp .svp-sheet:not([data-gone])')].pop(), of = q => { const b = e.querySelector(q); return { text: b?.textContent, solid: b && getComputedStyle(b).backgroundColor }; }; return { main: of('.svp-main1'), other: of('.svp-main2') }; });
  ok(m.main.text === 'Keep it' && m.other.text === 'Yes, remove it' && m.main.solid !== m.other.solid, `the solid button keeps the post (${JSON.stringify(m)})`);
  await t.page.locator('.svp-sheet .svp-main1').last().tap(); await sleep(2500);
  ok(signs(t, 'rs1') === 'Client Approval/Client Approval/Client Approval', `and it does keep it (${signs(t, 'rs1')})`);
  await press(t, '[data-r=more]'); await sleep(700);
  await t.page.locator('.svp-sheet [data-a=scrap]').tap(); await sleep(900);
  await t.page.locator('.svp-sheet .svp-main2').last().tap(); await settles(() => row(t, 'rs1').caption_status === 'N/A', 12000);
  ok(signs(t, 'rs1') === 'N/A/N/A/N/A' && !t.errors.length, `the other one removes it (${signs(t, 'rs1')}; ${t.errors})`);
  await t.ctx.close();
}
MORE.push(keepit);
// Before they have watched it, Play is the solid button and Approve the quiet one; afterwards Approve is solid again.
async function playfirst(browser, origin) {
  const t = await client(browser, origin);
  await opened(t, 'rs1');
  const look = () => t.page.evaluate(q => { const solid = b => { const c = b && getComputedStyle(b).backgroundColor.match(/[\d.]+/g).map(Number); return !!b && (c[3] ?? 1) > .9; }, c = document.querySelector(q.trim()); return { play: solid(c.querySelector('.svp-rvp')), approve: solid(c.querySelector('[data-r=yes]')) }; }, CARD);
  let m = await look();
  ok(m.play && !m.approve, `unwatched: Play is solid, Approve is not (${JSON.stringify(m)})`);
  await t.page.locator(CARD + '.svp-rvp').tap(); await sleep(1500);
  await t.page.evaluate(q => document.querySelector(q + 'video')?.pause(), CARD); await sleep(700);
  m = await look();
  ok(m.approve && !m.play && !t.errors.length, `once it has played, Approve is the solid one (${JSON.stringify(m)}; ${t.errors})`);
  await t.ctx.close();
}
MORE.push(playfirst);
// After the video has played, their cover is still one tap away: paused, and at its end.
async function coveragain(browser, origin) {
  const t = await client(browser, origin);
  await opened(t, 'rs1');
  const look = () => t.page.evaluate(q => { const c = document.querySelector(q.trim()), b = c.querySelector('.svp-rvsw'), pic = c.querySelector('.svp-rvs > .svp-pic'); return { say: b.checkVisibility() ? b.textContent : '', part: c.dataset.part, cover: getComputedStyle(pic).opacity }; }, CARD);
  await t.page.locator(CARD + '.svp-rvp').tap(); await sleep(1500);
  let m = await look();
  ok(!m.say, `nothing of it lies over the running video (${JSON.stringify(m)})`);
  await t.page.evaluate(q => document.querySelector(q + 'video').pause(), CARD); await sleep(900);
  m = await look();
  ok(m.say === 'See the cover', `paused, the cover is offered (${JSON.stringify(m)})`);
  await t.page.evaluate(q => { const v = document.querySelector(q + 'video'); v.currentTime = v.duration - .3; v.play(); }, CARD); await sleep(2500);
  m = await look();
  ok(m.say === 'See the cover', `and at its end (${JSON.stringify(m)})`);
  await t.page.locator(CARD + '.svp-rvsw').tap(); await sleep(1200);
  m = await look();
  ok(m.part === 'graphic' && m.cover === '1' && m.say === 'Back to the video' && !t.errors.length, `one tap shows the cover, with a way back (${JSON.stringify(m)}; ${t.errors})`);
  await t.ctx.close();
}
MORE.push(coveragain);
// A month with nothing in it, on the smallest phone: both lines that say so stand above the bar, without scrolling.
async function emptymonth(browser, origin) {
  const t = await client(browser, origin, cards => { cards.length = 0; }, 'next', '#svp .svp-c-bar');
  await t.page.setViewportSize({ width: 320, height: 568 }); await sleep(600);
  const look = () => t.page.evaluate(() => { const say = document.querySelector('#svp .svp-c-cal .svp-c-none .svp-say'), x = document.createRange(); x.selectNodeContents(say); const bar = document.querySelector('#svp .svp-c-bar').getBoundingClientRect(); return { says: say.textContent, under: Math.round(x.getBoundingClientRect().bottom - bar.top) }; });
  await t.page.locator('#svp .svp-c-bar button').last().tap(); await sleep(900);
  await t.page.evaluate(() => { calState.monthCursor = '2027-05-01'; svpCPaint(); }); await sleep(900);      // a month of six weeks
  for (const large of [false, true]) {
    if (large) { await t.page.evaluate(() => { document.documentElement.style.setProperty('--svp-text', '135%'); document.documentElement.classList.add('svp-big'); svpCPaint(); }); await sleep(900); }
    const m = await look();
    ok(/Nothing in/.test(m.says) && m.under <= 0, `${large ? 'large letters' : 'usual letters'}: all of it is above the bar (${JSON.stringify(m)})`);
  }
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(emptymonth);
// The example in the change box is about what they are changing: a video's is not a sentence of a text.
async function videoexample(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  await press(t, '[data-r=no]'); await sleep(900);
  const box = t.page.locator('.svp-askc textarea'), tab = part => t.page.locator(`.svp-askc [data-about=${part}]`).tap();
  await tab('video'); await sleep(500);
  const video = await box.getAttribute('placeholder');
  await tab('caption'); await sleep(500);
  const caption = await box.getAttribute('placeholder');
  ok(/second/.test(video) && /cut/i.test(video) && !/sentence|line/i.test(video), `the video example is about the video (${video})`);
  ok(/line/.test(caption) && !t.errors.length, `the caption keeps its own (${caption}; ${t.errors})`);
  await t.ctx.close();
}
MORE.push(videoexample);
// Two people share one link: a second phone on the same practice data. The server refuses a save made over a newer card.
const theirPhone = { stage: 'client', linkedParts: true, staleGuard: true, mergeComments: true, creates: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } };
async function twoPhones(browser, origin, change, first = '#svp .svp-c-card', more) {
  const go = async state => {
    const t = await open(browser, origin, Object.assign({ state }, theirPhone, more));
    if (!state && change) change(t.state.cards);
    t.page.setDefaultTimeout(10000);
    await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }) + '&phone=next', { waitUntil: 'domcontentloaded' });
    await t.page.waitForSelector(first, { timeout: 30000 }); await sleep(1200);
    return t;
  };
  const a = await go();
  return [a, await go(a.state)];
}
const watchOn = async (t, id) => { await opened(t, id); await watched(t); };
const rewriteOn = async (t, words) => {
  await press(t, '.svp-rvcap .svp-c-pen'); await sleep(900);
  await t.page.locator('.svp-write textarea').fill(words);
};

// The other rewrote the caption and approved it: Approve here is not called done as if these words had been seen.
async function twocaption(browser, origin) {
  const [a, b] = await twoPhones(browser, origin);
  await watchOn(a, 'rs1'); await watchOn(b, 'rs1');
  await rewriteOn(b, 'The assistant wrote this.');
  await b.page.locator('.svp-write .svp-main1').tap(); await settles(() => row(a, 'rs1').caption_status === 'Approved'); await sleep(1500);
  await press(a, '[data-r=yes]'); await sleep(4000);
  const m = await seen(a);
  ok(m.id === 'rs1' && /had been changed and approved already/.test(m.say) && /The assistant wrote this/.test(m.words), `the post stays and says so, with the new words (${m.id} | ${m.say} | ${m.words})`);
  ok(row(a, 'rs1').video_status === 'Approved' && row(a, 'rs1').caption === 'The assistant wrote this.', `the video they watched is approved, the words stand (${signs(a, 'rs1')})`);
  ok(!a.errors.length && !b.errors.length, `no page errors (${a.errors} ${b.errors})`);
  await a.ctx.close(); await b.ctx.close();
}
MORE.push(twocaption);

// Both rewrite it: the second is told the caption was changed, and nothing is written over.
async function twowriters(browser, origin) {
  const [a, b] = await twoPhones(browser, origin);
  await watchOn(a, 'rs1'); await watchOn(b, 'rs1');
  await rewriteOn(a, 'Owner words.'); await rewriteOn(b, 'Assistant words.');
  await a.page.locator('.svp-write .svp-main1').tap(); await settles(() => row(a, 'rs1').caption_status === 'Approved'); await sleep(1500);
  await b.page.locator('.svp-write .svp-main1').tap(); await sleep(4000);
  const said = await inSheet(b);
  ok(/changed and approved already/.test(said) && row(a, 'rs1').caption === 'Owner words.', `told it changed, the first words stand (${row(a, 'rs1').caption} | ${said})`);
  ok(!a.errors.length && !b.errors.length, `no page errors (${a.errors} ${b.errors})`);
  await a.ctx.close(); await b.ctx.close();
}
MORE.push(twowriters);
// One removes a suggestion while the other is changing it: Save does not say the team sees the change.
async function tworemove(browser, origin) {
  const [a, b] = await twoPhones(browser, origin, null, undefined, { collab: true });
  await suggest(a, 'A night bake', 'Lights on at two.');
  await openRow(a, 'A night bake');
  await a.page.locator('#svp .svp-c-idea .svp-main1').tap(); await sleep(900);
  await a.page.locator('.svp-c-new textarea[data-f=caption]').fill('Lights on at one.');
  await readAgain(b.page, 'client'); await clientCalendar(b); await openRow(b, 'A night bake');
  await press(b, '[data-r=more]'); await sleep(900);
  await b.page.locator('.svp-sheet [data-a=scrap]').tap(); await sleep(900);
  await b.page.locator('.svp-sheet .svp-main2').last().tap();
  const made = () => a.state.cards.find(c => c.name === 'A night bake') || {};
  await settles(() => made().video_status === 'N/A'); await sleep(1500);
  await a.page.locator('.svp-c-new .svp-main1').tap();
  await a.page.waitForSelector(sheetGone + ' .svp-c-theirs', { timeout: 20000 }).catch(() => {});
  const said = await inSheet(a), all = await body(a);
  ok(/changes were not sent/.test(said) && /taken off your calendar/.test(said) && /Lights on at one\./.test(said) && !/Your team sees the change/.test(all), `told it was taken off and given the words back (${said || all.replace(/\s+/g, ' ').slice(0, 300)})`);
  ok(made().caption === 'Lights on at two.', `nothing is written on the removed post (${made().caption})`);
  ok(!a.errors.length && !b.errors.length, `no page errors (${a.errors} ${b.errors})`);
  await a.ctx.close(); await b.ctx.close();
}
MORE.push(tworemove);
// One removes the post while the other has it open: a change asked then is not sent (it would bring the post back), and
// their words are given back; Approve says it was taken off.
const removeOn = async t => { await press(t, '[data-r=more]'); await sleep(900); await t.page.locator('.svp-sheet [data-a=scrap]').tap(); await sleep(900); await t.page.locator('.svp-sheet .svp-main2').last().tap(); };
async function tworemoved(browser, origin) {
  const [a, b] = await twoPhones(browser, origin);
  await watchOn(a, 'rs1'); await watchOn(b, 'rs1');
  await press(a, '[data-r=no]'); await sleep(900);
  await a.page.locator('.svp-askc textarea').fill('Louder music, please.');
  await removeOn(b); await settles(() => row(a, 'rs1').video_status === 'N/A'); await sleep(2500);
  await a.page.locator('.svp-askc .svp-main1').tap();
  await a.page.waitForSelector(sheetGone + ' .svp-c-theirs', { timeout: 20000 }).catch(() => {});
  const said = await inSheet(a);
  ok(signs(a, 'rs1') === 'N/A/N/A/N/A' && !/Louder music/.test(row(a, 'rs1').video_tweaks), `the removed post stays removed (${signs(a, 'rs1')})`);
  ok(/change was not sent/.test(said) && /taken off your calendar/.test(said) && /Louder music/.test(said), `told, with the words to take along (${said})`);
  ok(!a.errors.length && !b.errors.length, `no page errors (${a.errors} ${b.errors})`);
  await a.ctx.close(); await b.ctx.close();
}
MORE.push(tworemoved);

async function tworemovedyes(browser, origin) {
  const [a, b] = await twoPhones(browser, origin);
  await watchOn(a, 'rs1'); await watchOn(b, 'rs1');
  await removeOn(b); await settles(() => row(a, 'rs1').video_status === 'N/A'); await sleep(2500);
  await press(a, '[data-r=yes]'); await sleep(5000);
  const m = await seen(a);
  ok(signs(a, 'rs1') === 'N/A/N/A/N/A' && /taken off your calendar/.test(m.say) && !/team changed/.test(m.say), `nothing is approved, and it says the post was taken off (${signs(a, 'rs1')} | ${m.say})`);
  ok(!a.errors.length && !b.errors.length, `no page errors (${a.errors} ${b.errors})`);
  await a.ctx.close(); await b.ctx.close();
}
MORE.push(tworemovedyes);
// The team sends a new cut while a change is being typed: it is not sent about the new one without saying.
async function newcuttyping(browser, origin) {
  const t = await client(browser, origin);
  await watchOn(t, 'rs1');
  await press(t, '[data-r=no]'); await sleep(900);
  await t.page.locator('.svp-askc textarea').fill('Louder music, please.');
  const at = new Date().toISOString();
  Object.assign(row(t, 'rs1'), { asset_url: row(t, 'rs1').asset_url + '?v=2', video_status_at: at, updated_at: at });
  await readAgain(t.page, 'client'); await sleep(1500);
  await t.page.locator('.svp-askc .svp-main1').tap(); await sleep(2500);
  const said = await inSheet(t);
  ok(/video changed while you were writing/.test(said) && row(t, 'rs1').video_status === 'Client Approval', `asked first, nothing sent yet (${row(t, 'rs1').video_status} | ${said})`);
  await t.page.locator('.svp-sheet .svp-main1').last().tap(); await sleep(1500);
  await press(t, '[data-r=no]'); await sleep(900);
  const kept = await t.page.locator('.svp-askc textarea').inputValue();
  ok(kept === 'Louder music, please.', `"Look at it first" keeps their words (${kept})`);
  await t.page.locator('.svp-askc .svp-main1').tap();
  await settles(() => row(t, 'rs1').video_status === 'Tweaks Needed');
  ok(row(t, 'rs1').video_status === 'Tweaks Needed' && /Louder music/.test(row(t, 'rs1').video_tweaks), `sent once they have seen it was changed (${row(t, 'rs1').video_status})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(newcuttyping);
// The other asked for a change on the cover: one press here still approves the rest, and says plainly what was not.
async function askedall(browser, origin) {
  const [a, b] = await twoPhones(browser, origin, null, undefined, { nativeReceipts: true, project: true, linkSecondVideo: true, realRules: true });
  await watchOn(a, 'rs1'); await watchOn(b, 'rs1');
  await press(b, '[data-r=no]'); await sleep(900);
  await b.page.locator('.svp-askc [data-about=graphic]').tap(); await b.page.locator('.svp-askc textarea').fill('Brighter cover, please.');
  await b.page.locator('.svp-askc .svp-main1').tap(); await settles(() => row(a, 'rs1').graphic_status === 'Tweaks Needed'); await sleep(1500);
  await press(a, '[data-r=yes]'); await settles(() => row(a, 'rs1').video_status === 'Approved', 8000); await sleep(1200);
  const said = await a.page.evaluate(() => [...document.querySelectorAll('.sv-toast')].map(n => n.innerText).join(' | ').replace(/\s+/g, ' '));
  ok(signs(a, 'rs1') === 'Approved/Tweaks Needed/Approved', `one press approves the video and the caption (${signs(a, 'rs1')})`);
  ok(/change was already asked on the cover/.test(said) && /Video and caption approved/.test(said) && /Undo/.test(said) && !/not saved/i.test(said), `and says what was approved and what was not (${said})`);
  ok(!a.errors.length && !b.errors.length, `no page errors (${a.errors} ${b.errors})`);
  await a.ctx.close(); await b.ctx.close();
}
MORE.push(askedall);

// They approved, then the team moved the post: Undo says what happened, not only that it is too late.
async function undomoved(browser, origin) {
  for (const [to, native, want] of [
    ['Scheduled', null, /already scheduled, so send your team a message/],
    ['Tweaks Needed', 'tweak', /Nothing to undo\. A change was already asked on the video, cover and caption/],
    ['In Progress', 'in_progress', /Nothing to undo\. Your team is working on the video, cover and caption again/],
  ]) {
    const t = await open(browser, origin, Object.assign({}, theirPhone, { nativeReceipts: true, project: true, linkSecondVideo: true, realRules: true }));
    t.page.setDefaultTimeout(10000);
    await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }) + '&phone=next', { waitUntil: 'domcontentloaded' });
    await t.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(1200);
    await watchOn(t, 'rs1');
    await press(t, '[data-r=yes]'); await settles(() => row(t, 'rs1').video_status === 'Approved' && row(t, 'rs1').graphic_status === 'Approved'); await sleep(1200);
    Object.assign(row(t, 'rs1'), { video_status: to, graphic_status: to, caption_status: to, status: to, updated_at: new Date().toISOString() });
    if (native) for (const id of ['del_rs1', 'fixture_graphic_rs1']) t.state.nativeRows[id].status = native;
    await t.page.locator('.sv-toast button', { hasText: 'Undo' }).tap(); await sleep(4000);
    const said = await t.page.evaluate(() => [...document.querySelectorAll('.sv-toast')].map(n => n.innerText).join(' | ').replace(/\s+/g, ' '));
    ok(want.test(said) && !/Ask for a change/.test(said) && row(t, 'rs1').video_status === to, `${to}: Undo says so (${said})`);
    ok(!t.errors.length, `no page errors (${t.errors})`);
    await t.ctx.close();
  }
}
MORE.push(undomoved);

// The other approved while this phone lay open on the home: the post is read again and Approve is not offered for it.
const lateOpts = { nativeReceipts: true, project: true, linkSecondVideo: true, realRules: true };
const offeredOn = t => t.page.evaluate(() => [...document.querySelectorAll('#svp .svp-rvc:not([inert]) [data-r=yes]')].filter(b => b.offsetParent).map(b => b.innerText).join(' | '));
async function oldopen(browser, origin) {
  const [a, b] = await twoPhones(browser, origin, null, undefined, lateOpts);
  await watchOn(b, 'rs1'); await press(b, '[data-r=yes]');
  await settles(() => signs(a, 'rs1') === 'Approved/Approved/Approved'); await sleep(500);
  await a.page.locator('#svp .svp-c-card[data-id=rs1] .svp-main1').tap(); await sleep(3500);
  const said = await a.page.evaluate(() => [...document.querySelectorAll('.sv-toast')].map(n => n.innerText).join(' | ').replace(/\s+/g, ' '));
  const offered = await offeredOn(a);
  ok(/Already approved: the video, cover and caption/.test(said) && !/Approve/.test(offered), `it says so and offers no Approve for it (${said} | ${offered})`);
  ok(!a.errors.length && !b.errors.length, `no page errors (${a.errors} ${b.errors})`);
  await a.ctx.close(); await b.ctx.close();
}
MORE.push(oldopen);

// A change sent from a page that is behind: the parts the other approved are not offered afterwards.
async function oldchange(browser, origin) {
  const [a, b] = await twoPhones(browser, origin, null, undefined, lateOpts);
  await watchOn(a, 'rs1'); await watchOn(b, 'rs1');
  await press(a, '[data-r=yes]'); await settles(() => signs(b, 'rs1') === 'Approved/Approved/Approved'); await sleep(1500);
  await press(b, '[data-r=no]'); await sleep(900);
  await b.page.locator('.svp-askc textarea').fill('Cut the start, please.'); await b.page.locator('.svp-askc .svp-main1').tap(); await sleep(6000);
  const offered = await offeredOn(b);
  ok(!/Approve/.test(offered), `no Approve is left for what is approved already (${offered})`);
  ok(!a.errors.length && !b.errors.length, `no page errors (${a.errors} ${b.errors})`);
  await a.ctx.close(); await b.ctx.close();
}
MORE.push(oldchange);

// Live updates connected but nothing arrives: the home is read again after a while, and what was approved elsewhere stops waiting.
async function oldhome(browser, origin) {
  const t = await open(browser, origin, Object.assign({}, theirPhone));
  t.page.setDefaultTimeout(10000);
  await t.ctx.clock.install();
  await t.page.route(/supabase-js/, r => r.fulfill({ status: 200, contentType: 'application/javascript', headers: { 'access-control-allow-origin': '*' }, body: "window.supabase={createClient:function(){return{channel:function(){var ch={on:function(){return ch;},subscribe:function(f){if(f)setTimeout(function(){f('SUBSCRIBED');},50);return ch;}};return ch;},removeChannel:function(){}};}};" }));
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }) + '&phone=next', { waitUntil: 'domcontentloaded' });
  await t.page.waitForSelector('#svp .svp-c-card[data-id=rs1]', { timeout: 30000 }); await sleep(3000);
  Object.assign(row(t, 'rs1'), { video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved', status: 'Approved', updated_at: new Date().toISOString() });
  await t.ctx.clock.fastForward('02:35'); await sleep(3000);
  const left = await t.page.locator('#svp .svp-c-card[data-id=rs1]').count();
  ok(!left, `the post they approved elsewhere waits no longer (${left})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(oldhome);

// end of area 7.

/* ---- fresh eyes (area 6) ---- */
// A caption that was not saved is called a caption on the first screen too, not "your answer".
async function captionhome(browser, origin) {
  const t = await client(browser, origin);
  await opened(t, 'rs1');
  await t.page.locator(CARD + '.svp-rvcap .svp-c-pen').tap(); await sleep(900);
  await t.page.locator('.svp-write textarea').fill('My own words for this one.');
  await t.page.route(/calendar-upsert/, r => r.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'fixture refuses' }) }));
  await t.page.locator('.svp-write .svp-main1').tap(); await sleep(5000);
  await t.page.reload({ waitUntil: 'domcontentloaded' });
  await t.page.waitForSelector('#svp .svp-c-card[data-id="rs1"]', { timeout: 30000 }); await sleep(2500);
  const line = await t.page.locator('#svp .svp-c-card[data-id="rs1"] em.is-bad').innerText().catch(() => '');
  ok(line === 'Your caption was not saved', `the first screen says it was the caption (${line})`);
  await t.ctx.close();
}
MORE.push(captionhome);

// While a video plays only the buttons and the bar stay: a line the page must say has a solid backing, and the three dots are gone until it stops.
async function playingline(browser, origin) {
  const t = await client(browser, origin);
  await opened(t, 'rs1');
  await press(t, '.svp-rvp'); await sleep(2600);
  row(t, 'rs1').caption = 'The team rewrote these words while the video was playing.';
  await readAgain(t.page, 'client'); await sleep(900);
  const look = () => t.page.evaluate(q => {
    const c = document.querySelector(q), w = c.querySelector('.svp-rvw'), i = c.querySelector('.svp-rvi');
    return { playing: c.classList.contains('is-clear'), say: w.hidden ? '' : w.textContent, tall: Math.round(w.getBoundingClientRect().height), back: getComputedStyle(w).backgroundColor, dots: getComputedStyle(i).opacity + ' ' + getComputedStyle(i).pointerEvents };
  }, CARD);
  let m = await look();
  ok(m.playing && /just changed/.test(m.say), `the line is said over the playing video (${JSON.stringify(m)})`);
  ok(/^rgb\(/.test(m.back), `on a solid backing, so it reads on light footage (${m.back})`);
  ok(m.tall < 64, `the backing is no bigger than its words (${m.tall} px)`);
  ok(m.dots === '0 none', `and no three dots float over the video (${m.dots})`);
  await t.page.evaluate(q => document.querySelector(q + 'video')?.pause(), CARD); await sleep(900);
  m = await look();
  ok(!m.playing && m.dots === '1 auto', `stopped, the three dots are back (${JSON.stringify(m)})`);
  await t.ctx.close();
}
MORE.push(playingline);
// A video that will not play: what it says names a button that is on the screen (there is none called More here).
async function deadwhere(browser, origin) {
  const t = await client(browser, origin);
  await t.page.route(/media\.fixture\.test\/clip/, r => r.abort());
  await opened(t, 'rs1');
  for (let i = 0; i < 3; i++) { await t.page.locator(CARD + '[data-r=yes]').tap({ timeout: 5000 }).catch(() => {}); await sleep(1700); }
  const m = await seen(t);
  ok(!/under More/.test(m.say) && /tell your team: tap Ask for a change/.test(m.say), `it says which button to tap (${m.say})`);
  await t.ctx.close();
}
MORE.push(deadwhere);

// No cover was ever sent: it says there is none, not that one failed to open.
async function nocoveryet(browser, origin) {
  const t = await client(browser, origin, cards => { cards[0].thumbnail_url = ''; });
  await opened(t, 'rs1'); await watched(t);
  const m = await seen(t);
  ok(/There is no cover here yet/.test(m.say) && !/did not open/.test(m.say), `it says there is none (${m.say})`);
  ok(!await t.page.locator(CARD + '[data-r=cover]').isVisible(), 'and no button offers to show it');
  await t.ctx.close();
}
MORE.push(nocoveryet);

// A caption nobody wrote is not offered for approval: the video and cover are.
async function nocaptionyet(browser, origin) {
  const t = await client(browser, origin, cards => { cards[0].caption = ''; cards[0].caption_alt = ''; });
  await opened(t, 'rs1'); await watched(t);
  const m = await seen(t);
  ok(/There is no caption here yet/.test(m.say) && /\/Approve the video and cover$/.test(m.buttons), `it says so and offers the rest only (${m.say} | ${m.buttons})`);
  await press(t, '[data-r=yes]'); await sleep(1600);
  if (row(t, 'rs1').video_status !== 'Approved') await press(t, '[data-r=yes]');        // the cover is shown first
  await settles(() => row(t, 'rs1').video_status === 'Approved');
  ok(row(t, 'rs1').video_status === 'Approved' && row(t, 'rs1').caption_status === 'Client Approval', `the empty caption stays unanswered (${signs(t, 'rs1')})`);
  await t.ctx.close();
}
MORE.push(nocaptionyet);

// end of fresh eyes.



/* ---- never approved unseen (f1) ---- */
// The database stamps the time of a part's status whenever the status changes (video_status_at and so on), the gateway's
// write on the card included. The fixture does not, so it is done here. `team(id, part)`: they take the part back and send
// a new cut under the same link, while this phone hears nothing of it (its list reads get no answer).
async function stamped(browser, origin) {
  const t = await client(browser, origin, cards => cards.forEach(c => { for (const k of ['video', 'graphic', 'caption']) c[k + '_status_at'] = '2026-10-10T12:00:00.000Z'; }));
  const move = (c, k, to) => { if (c && to && String(c[k + '_status']).toLowerCase() !== to.toLowerCase()) Object.assign(c, { [k + '_status']: to, [k + '_status_at']: new Date().toISOString() }); };
  await t.page.route(/functions\/v1\/(production-write|calendar-upsert|calendar-card-write)$/, async r => {
    let b = {}; try { b = JSON.parse(r.request().postData() || '{}'); } catch (e) {}
    if (r.request().method() === 'POST' && !t.state.writeOffline && !b.reconcile_only) {      // that one only asks
      if (b.post) for (const k of ['video', 'graphic', 'caption']) move(t.state.cards.find(c => c.id === b.post.id), k, b.post[k + '_status']);
      else if (b.operation === 'status') for (const [k, word] of [['video', 'video_deliverable_id'], ['graphic', 'graphic_deliverable_id']])
        move(t.state.cards.find(c => c[word] === b.id), k, { approved: 'Approved', client_approval: 'Client Approval', tweak: 'Tweaks Needed' }[b.status]);
    }
    await r.fallback();
  });
  t.team = async (id, part) => {
    await t.page.route(/calendar_posts\?select=\*/, r => r.abort());
    await sleep(50);
    Object.assign(row(t, id), { [part + '_status']: 'Client Approval', [part + '_status_at']: new Date(Date.now() + 1000).toISOString(), updated_at: new Date(Date.now() + 1000).toISOString(), status: 'Client Approval' });
  };
  return t;
}
const sent = (t, word) => t.state.gateway.filter(b => b.includes('"' + word + '"') && !b.includes('"reconcile_only":true')).length;
const said = async t => (await seen(t)).say + ' | ' + await toasts(t) + ' | ' + await t.page.evaluate(() => [...document.querySelectorAll('.svp-sheet')].map(n => n.innerText).join(' ').replace(/\s+/g, ' '));
const tookBack = async t => {
  await watch(t, 'rs1');
  await press(t, '[data-r=yes]');
  await settles(() => signs(t, 'rs1') === 'Approved/Approved/Approved'); await sleep(1500);
  await t.page.locator('.sv-toast button', { hasText: 'Undo' }).tap();
  await settles(() => signs(t, 'rs1') === 'Client Approval/Client Approval/Client Approval'); await sleep(3000);
  if ((await seen(t)).id !== 'rs1') await opened(t, 'rs1');
};

async function samecut(browser, origin) {
  const t = await stamped(browser, origin);
  await watch(t, 'rs1');
  await t.team('rs1', 'video');
  await press(t, '[data-r=yes]'); await sleep(3500);
  ok(row(t, 'rs1').video_status === 'Client Approval', `a new cut under the same link, not yet on the phone, is not approved (${signs(t, 'rs1')} | ${await said(t)})`);
  ok(/changed/i.test(await said(t)), `and they are told it changed (${await said(t)})`);
  await watched(t); await sleep(1200); await press(t, '[data-r=yes]'); await settles(() => row(t, 'rs1').video_status === 'Approved', 5000);
  ok(row(t, 'rs1').video_status === 'Approved' && !t.errors.length, `watched, one press approves it (${signs(t, 'rs1')} | ${await said(t)}; ${t.errors})`);
  await t.ctx.close();
}
MORE.push(samecut);

// After their own Undo the phone's copy still has the time from before it: that alone is no change of the team's.
async function samecutundo(browser, origin) {
  const t = await stamped(browser, origin);
  await t.page.route(/calendar_posts\?select=\*/, r => r.abort());        // no list read tells it the new time
  await tookBack(t);
  await press(t, '[data-r=yes]'); await settles(() => row(t, 'rs1').video_status === 'Approved' && row(t, 'rs1').graphic_status === 'Approved', 10000);   // the cover goes after the video
  ok(row(t, 'rs1').video_status === 'Approved' && row(t, 'rs1').graphic_status === 'Approved', `after their own Undo, with nothing new from the team, one press approves (${signs(t, 'rs1')} | ${await said(t)})`);
  await t.ctx.close();

  const u = await stamped(browser, origin);
  await tookBack(u);
  await u.team('rs1', 'video');
  const before = sent(u, 'approved');
  await press(u, '[data-r=yes]'); await sleep(3500);
  ok(row(u, 'rs1').video_status === 'Client Approval' && sent(u, 'approved') === before, `after their own Undo, a new cut under the same link is not approved either (${signs(u, 'rs1')} | ${await said(u)})`);
  await u.ctx.close();
}
MORE.push(samecutundo);

// The same with the answer kept on the phone: pressed with no internet, sent when it is back, also after a reload.
async function samecutheld(browser, origin) {
  for (const reload of [false, true]) {
    const t = await stamped(browser, origin);
    await tookBack(t);
    await t.ctx.setOffline(true); t.state.writeOffline = true; await sleep(600);
    await press(t, '[data-r=yes]'); await sleep(3000);
    await t.team('rs1', 'video');
    const before = sent(t, 'approved');
    if (reload) await t.page.unroute(/calendar_posts\?select=\*/);
    await t.ctx.setOffline(false); t.state.writeOffline = false;
    if (reload) await t.page.goto(t.link + '&phone=next', { waitUntil: 'domcontentloaded' });
    else await t.page.evaluate(() => dispatchEvent(new Event('online')));
    await sleep(7000);
    ok(row(t, 'rs1').video_status === 'Client Approval' && sent(t, 'approved') - before <= 1, `a kept approval is not sent on a new cut under the same link${reload ? ', after a reload' : ''} (${signs(t, 'rs1')} | ${await said(t)})`);
    ok(row(t, 'rs1').graphic_status === 'Approved', `the cover, which did not change, still goes (${signs(t, 'rs1')})`);
    await t.ctx.close();
  }
}
MORE.push(samecutheld);

// Within two minutes of their own Undo: a new cut under the same link is not approved without being watched.
async function samecutsoon(browser, origin) {
  // The page has heard of it (a reload).
  const t = await stamped(browser, origin);
  await tookBack(t);
  Object.assign(row(t, 'rs1'), { video_status_at: new Date(Date.now() + 1000).toISOString(), updated_at: new Date(Date.now() + 1000).toISOString() });
  await t.page.reload({ waitUntil: 'domcontentloaded' });
  await t.page.waitForSelector('#svp .svp-c-card, #svp .svp-rv.is-post', { timeout: 30000 }); await sleep(2500);
  if (!await t.page.locator(CARD).count() || (await seen(t)).id !== 'rs1') await opened(t, 'rs1');
  await press(t, '[data-r=yes]'); await sleep(3000);
  ok(row(t, 'rs1').video_status === 'Client Approval', `soon after their own Undo, a new cut under the same link is not approved without being watched (${signs(t, 'rs1')} | ${await said(t)})`);
  await watched(t); await sleep(1200); await press(t, '[data-r=yes]'); await settles(() => row(t, 'rs1').video_status === 'Approved', 5000);
  ok(row(t, 'rs1').video_status === 'Approved' && !t.errors.length, `watched, one press approves it (${signs(t, 'rs1')}; ${t.errors})`);
  await t.ctx.close();
  // The page had not heard of it: refused once, and then it still has to be watched.
  const u = await stamped(browser, origin);
  await tookBack(u);
  await u.team('rs1', 'video');
  await press(u, '[data-r=yes]'); await sleep(3500);
  await press(u, '[data-r=yes]'); await sleep(3500);
  ok(row(u, 'rs1').video_status === 'Client Approval', `told it changed, a second press does not approve it unwatched (${signs(u, 'rs1')} | ${await said(u)})`);
  await u.ctx.close();
}
MORE.push(samecutsoon);

// They lock the phone or switch app right after Approve, on a slow line: the read that says whether the team changed the
// video or the cover has not come back, so the page must not send them as it goes. They go on the next visit, after it.
const leave = t => t.page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
async function leftunchecked(browser, origin) {
  for (const replaced of [false, true]) {
    const t = await stamped(browser, origin);
    await watch(t, 'rs1');
    await t.page.route(/calendar_posts\?select=status,/, () => {});
    await press(t, '[data-r=yes]'); await sleep(2500);
    if (replaced) Object.assign(row(t, 'rs1'), { thumbnail_url: 'https://media.fixture.test/new-l.png', updated_at: new Date().toISOString() });
    const before = sent(t, 'approved');
    await leave(t); await sleep(2500);
    ok(sent(t, 'approved') === before && row(t, 'rs1').video_status === 'Client Approval' && row(t, 'rs1').graphic_status === 'Client Approval',
      `left before that read is back, neither video nor cover is sent${replaced ? ' (the cover was replaced)' : ''} (${signs(t, 'rs1')}, ${sent(t, 'approved') - before} sent)`);
    await t.page.unroute(/calendar_posts\?select=status,/);
    await t.page.goto(t.link + '&phone=next', { waitUntil: 'domcontentloaded' });
    await settles(() => row(t, 'rs1').video_status === 'Approved', 20000); await sleep(2500);
    if (!replaced) ok(signs(t, 'rs1') === 'Approved/Approved/Approved', `nothing changed, so both go on the next visit (${signs(t, 'rs1')})`);
    else ok(row(t, 'rs1').video_status === 'Approved' && row(t, 'rs1').graphic_status === 'Client Approval' && /cover/.test(await said(t)), `the replaced cover is not approved, and they are told (${signs(t, 'rs1')} | ${await said(t)})`);
    ok(!t.errors.length, `no page errors (${t.errors})`);
    await t.ctx.close();
  }
  // Kept with no internet, and left while the read that goes before sending it again is still out: the same.
  const t = await stamped(browser, origin);
  await watch(t, 'rs1');
  await t.ctx.setOffline(true); t.state.writeOffline = true; await sleep(600);
  await press(t, '[data-r=yes]'); await sleep(3000);
  await t.page.route(/calendar_posts\?select=status,/, () => {});
  await t.ctx.setOffline(false); t.state.writeOffline = false;
  await t.page.evaluate(() => dispatchEvent(new Event('online'))); await sleep(2500);
  const before = sent(t, 'approved');
  await leave(t); await sleep(2500);
  ok(sent(t, 'approved') === before && row(t, 'rs1').video_status === 'Client Approval', `a kept answer being checked is not sent by a page that goes either (${signs(t, 'rs1')})`);
  await t.ctx.close();
}
MORE.push(leftunchecked);
/* ---- review faults: told something that is not true ---- */
// An answer that was not saved is not counted as one the team has: the finish screen does not thank them for it.
const videoOnly = cards => cards.forEach(c => { const done = c.id === 'rs1' ? ['graphic', 'caption'] : ['video', 'graphic', 'caption']; done.forEach(k => { c[k + '_status'] = 'Approved'; }); if (c.id !== 'rs1') c.status = 'Approved'; c.video_tweaks = '[]'; });
const takeBack = t => { const at = new Date().toISOString(); Object.assign(row(t, 'rs1'), { video_status: 'In Progress', status: 'In Progress', video_status_at: at, updated_at: at }); };
const finish = async t => {
  for (let i = 0; i < 4; i++) {
    const sheet = t.page.locator('.svp-sheet:not([data-gone]) .svp-main1');
    if (await sheet.count()) { await sheet.first().tap(); await sleep(900); }
    else if (await t.page.locator('#svp .svp-rv.is-post > .svp-rb').count()) await home(t);
    else break;
  }
  await sleep(900);
  return flat(t, '#svp .svp-c-over');
};
async function lostanswer(browser, origin) {
  let t = await client(browser, origin, videoOnly);
  await watch(t, 'rs1');
  takeBack(t);
  await press(t, '[data-r=yes]'); await sleep(3500);
  let end = await finish(t);
  ok(row(t, 'rs1').video_status === 'In Progress' && end && !/has your answers|thank you/.test(end), `a refused approval is not thanked for (${row(t, 'rs1').video_status} | ${end})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
  // The same for one kept without internet, which the team took back before it could go.
  t = await client(browser, origin, videoOnly);
  await watch(t, 'rs1');
  await t.ctx.setOffline(true); t.state.writeOffline = true; await sleep(600);
  await press(t, '[data-r=yes]'); await sleep(3000);
  takeBack(t);
  await t.ctx.setOffline(false); t.state.writeOffline = false;
  await t.page.evaluate(() => dispatchEvent(new Event('online')));
  await t.page.waitForFunction(() => !/"comp"/.test(localStorage.getItem('sv-client-review-queue-v1') || ''), null, { timeout: 30000 }).catch(() => {});
  await sleep(2500);
  end = await finish(t);
  ok(row(t, 'rs1').video_status === 'In Progress' && end && !/has your answers|thank you/.test(end), `nor a kept one that was dropped (${row(t, 'rs1').video_status} | ${end})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(lostanswer);

// Approved on another phone, and their change could not be saved here: it is not called sent while it is only kept.
async function queuedchange(browser, origin) {
  const t = await client(browser, origin, cards => cards.forEach(c => { c.video_tweaks = '[]'; }));
  await watch(t, 'rs1');
  const at = new Date().toISOString();
  Object.assign(row(t, 'rs1'), { video_status: 'Approved', client_video_approved_at: at, video_status_at: at, updated_at: at });
  t.state.writeOffline = true;
  await press(t, '[data-r=no]'); await sleep(700);
  await t.page.locator('.svp-askc textarea').fill('Cut the first two seconds.');
  await t.page.locator('.svp-askc .svp-main1').tap(); await sleep(2500);
  let said = (await body(t)).replace(/\s+/g, ' ');
  ok(row(t, 'rs1').video_status === 'Approved' && !/was sent|not approved now/.test(said) && /already approved[^]*not sent yet/i.test(said), `kept, it is not called sent and the approval is not called gone (${(/This (was|had been)[^.]*\.[^.]*\./.exec(said) || [said.slice(0, 300)])[0]})`);
  t.state.writeOffline = false;
  await t.page.evaluate(() => dispatchEvent(new Event('online')));
  await settles(() => /two seconds/.test(row(t, 'rs1').video_tweaks), 25000);
  ok(/two seconds/.test(row(t, 'rs1').video_tweaks) && row(t, 'rs1').video_status === 'Approved' && !t.errors.length, `and then reaches the team as a note (${row(t, 'rs1').video_status}; ${t.errors})`);
  await t.ctx.close();
}
MORE.push(queuedchange);

// A message about an approved part that failed is not shown on the post as one the team has, and deleted it is gone.
async function notedgone(browser, origin) {
  const t = await client(browser, origin, cards => { cards.forEach(c => { c.video_tweaks = '[]'; }); const at = '2026-10-12T10:00:00.000Z'; Object.assign(cards[0], { video_status: 'Approved', client_video_approved_at: at, video_status_at: at }); });
  await watch(t, 'rs1');
  let refuse = true;
  await t.page.route(/calendar-upsert|calendar-card-write|production-write/, r => !refuse || r.request().method() === 'OPTIONS' ? r.fallback() : r.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: '{"ok":false,"error":"fixture_refused"}' }));
  const post = async () => (await flat(t, CARD.trim()));
  const ask = async words => {
    await press(t, '[data-r=no]'); await sleep(700);
    const about = t.page.locator('.svp-askc [data-about=video]');
    if (await about.count()) await about.tap();
    await t.page.locator('.svp-askc textarea').fill(words);
    await t.page.locator('.svp-askc .svp-main1').tap(); await sleep(3000);
  };
  const talk = async () => { await press(t, '[data-r=more]'); await sleep(700); await t.page.locator('.svp-sheet:not([data-gone]) [data-a=msg]').tap(); await sleep(900); };
  const back = async () => { await t.page.evaluate(() => history.back()); await sleep(1200); };
  await ask('Cut the first two seconds.');
  let m = await post();
  ok(/not sent yet: .Cut the first two seconds/.test(m) && !/Your message: /.test(m), `failed, the post says it is not sent (${m})`);
  await talk();
  await t.page.locator('.svp-c-says [data-k=fail]').tap(); await sleep(700);
  await t.page.locator('.svp-sheet:not([data-gone]) .svp-main2').tap(); await sleep(700);
  await back();
  m = await post();
  ok(!/Cut the first two seconds/.test(m), `deleted, the post does not show it (${m})`);
  refuse = false;
  await ask('Make the ending shorter.');
  m = await post();
  ok(/Your message: .Make the ending shorter/.test(m) && !/not sent/.test(m), `sent, it stands on the post (${m})`);
  await talk();
  await t.page.locator('.svp-c-says [data-k=mine]').last().tap(); await sleep(700);
  await t.page.locator('.svp-sheet:not([data-gone]) .svp-main1').tap(); await sleep(2500);
  await back();
  m = await post();
  ok(!/Make the ending shorter/.test(m) && !t.errors.length, `taken back by them, it leaves the post too (${m}; ${t.errors})`);
  await t.ctx.close();
}
MORE.push(notedgone);

/* ---- words the client typed are not lost ---- */
const sheetSays = t => t.page.evaluate(() => [...document.querySelectorAll('.svp-sheet:not([data-gone])')].map(s => s.innerText.replace(/\s+/g, ' ')).join(' | '));
const archive = (t, id) => Object.assign(row(t, id), { status: 'Archived', updated_at: new Date(Date.now() + 2000).toISOString() });
const comeBack = async t => { await t.page.reload({ waitUntil: 'domcontentloaded' }); await t.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(3000); };
// A message that never went out, about a post the team has removed by the next visit, is given back, once.
async function gonenote(browser, origin) {
  const t = await client(browser, origin);
  await t.ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  await opened(t, 'rs1');
  t.state.writeOffline = true;
  await press(t, '[data-r=more]'); await sleep(900);
  await t.page.locator('.svp-sheet [data-a=msg]').tap(); await sleep(900);
  await t.page.locator('.svp-c-talk textarea').fill('Please use the other song on this one.');
  await t.page.locator('.svp-c-talk .svp-main1').tap(); await sleep(700);
  await t.page.locator('.svp-c-talk [data-want=no]').tap(); await sleep(3000);
  await comeBack(t);        // still there: nothing to give back
  ok(!/was not sent\. You wrote/.test(await sheetSays(t)), `while the post is there it is not called removed (${await sheetSays(t)})`);
  archive(t, 'rs1');
  // The page's own retry of the message still fails: it never reached the team before the post went.
  await comeBack(t);
  const said = await sheetSays(t);
  ok(/post was taken off your calendar/.test(said) && /was not sent/.test(said) && said.includes('Please use the other song on this one.'), `the next visit says the message was not sent and shows the words (${said})`);
  await t.page.locator('.svp-sheet:not([data-gone]) .svp-main1').tap(); await sleep(900);
  const copied = await t.page.evaluate(() => navigator.clipboard.readText().catch(() => null));
  ok(copied === null || copied === 'Please use the other song on this one.', `and they can be copied (${copied})`);
  await comeBack(t);
  ok(!/took a post off/.test(await sheetSays(t)), `it is said once (${await sheetSays(t)})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(gonenote);
// "Change it" on a suggestion the team removes meanwhile: Save says nothing was sent, and the words can still be reached.
async function goneidea(browser, origin) {
  const t = await making(browser, origin);
  await suggest(t, 'Winter menu reel', 'First words.');
  await t.page.evaluate(() => { const now = Date.now; Date.now = () => now() + 36e5; });       // long after the suggestion was sent
  await openRow(t, 'Winter menu reel');
  await t.page.locator('#svp .svp-c-idea [data-a=idea]').tap(); await sleep(900);
  await t.page.locator('.svp-c-new textarea[data-f=caption]').fill('Second words, much better.');
  const mine = t.state.cards.find(c => c.name === 'Winter menu reel');
  archive(t, mine.id);
  await readAgain(t.page, 'client'); await sleep(2500);
  await t.page.locator('.svp-c-new .svp-main1').tap(); await sleep(1500);
  const said = await t.page.evaluate(() => [...document.querySelectorAll('.svp-c-new [role=status]')].map(x => x.hidden ? '' : x.textContent).join(''));
  ok(/taken off your calendar/.test(said) && /not sent/.test(said) && !/kept as a message/.test(said), `Save says it was taken off and nothing was sent (${said})`);
  await t.page.goBack(); await sleep(4500);
  const back = await sheetSays(t);
  ok(/suggestion was taken off your calendar/.test(back) && back.includes('Second words, much better.'), `after Back the words are shown to them (${back})`);
  await t.page.locator('.svp-sheet:not([data-gone]) .svp-main2').tap(); await sleep(900);
  await reload(t);
  ok(!/Second words/.test(await sheetSays(t)), `and only once (${await sheetSays(t)})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(goneidea);
// A caption they rewrote that waited longer than an answer is kept for: not saved, but their words are back in the box.
async function oldcaption(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  const before = row(t, 'rs1').caption;
  await t.page.locator(CARD + '.svp-rvcap .svp-c-pen').tap(); await sleep(900);
  await t.page.locator('.svp-write textarea').fill('My own words, written with no internet.');
  t.state.writeOffline = true;
  await t.page.locator('.svp-write .svp-main1').tap(); await sleep(4000);
  const aged = await t.page.evaluate(() => { const k = 'sv-client-review-queue-v1', all = JSON.parse(localStorage.getItem(k) || '{}'); let n = 0; for (const e of Object.values(all)) if (e.comp === 'caption') { e.at -= 8 * 864e5; n++; } localStorage.setItem(k, JSON.stringify(all)); return n; });
  ok(aged === 1, `the answer is waiting on the phone (${aged})`);
  t.state.writeOffline = false;
  await comeBack(t);
  ok(row(t, 'rs1').caption === before && row(t, 'rs1').caption_status === 'Client Approval', `a week later nothing is saved (${row(t, 'rs1').caption_status})`);
  if (!await t.page.locator(CARD).count()) await opened(t, 'rs1');
  const say = (await seen(t)).say;
  await t.page.locator(CARD + '.svp-rvcap .svp-c-pen').tap(); await sleep(900);
  const box = await t.page.locator('.svp-write textarea').inputValue();
  ok(box === 'My own words, written with no internet.', `the caption box still has their words (${box} | the post said: ${say})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(oldcaption);

// The link open in two tabs: what is written in one is not wiped by anything done in the other.
async function twotabs(browser, origin) {
  const a = await client(browser, origin);
  const b = { ctx: a.ctx, state: a.state, page: await a.ctx.newPage() };
  b.page.setDefaultTimeout(10000);
  await b.page.goto(a.link + '&phone=next', { waitUntil: 'domcontentloaded' });
  await b.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(1500);
  const write = async (t, id, words) => {
    await opened(t, id);
    await press(t, '[data-r=more]'); await sleep(900);
    await t.page.locator('.svp-sheet [data-a=msg]').tap(); await sleep(900);
    await t.page.locator('.svp-c-talk textarea').fill(words);
  };
  const kept = () => a.page.evaluate(() => Object.entries(JSON.parse(localStorage.getItem('sv-phone-client-words-v1') || '{}')).filter(([k]) => k.endsWith('|note')).map(([k, v]) => k.split('|')[1] + ': ' + v.t).sort().join(' / '));
  await write(b, 'rs1', 'Typed in the newer tab.');
  await write(a, 'rs2', 'Typed in the older tab.');
  let now = await kept();
  ok(now === 'rs1: Typed in the newer tab. / rs2: Typed in the older tab.', `both are kept (${now})`);
  // Sent in one tab: the other does not bring it back.
  await b.page.locator('.svp-c-talk .svp-main1').tap(); await sleep(1500);
  await a.page.locator('.svp-c-talk textarea').fill('Typed in the older tab, and more.');
  now = await kept();
  ok(now === 'rs2: Typed in the older tab, and more.', `what was sent stays sent (${now})`);
  ok(!a.errors.length, `no page errors (${a.errors})`);
  await a.ctx.close();
}
MORE.push(twotabs);
// A long message given back on a small phone: the words scroll in their own box and both buttons stay on the screen.
async function gonelong(browser, origin) {
  const t = await client(browser, origin);
  await t.page.setViewportSize({ width: 320, height: 568 });
  await t.page.evaluate(() => { localStorage.setItem('sv-note-outbox-v1', JSON.stringify({ c_long: { id: 'c_long', pid: 'removed1', owner: 'client:fixturestudio', surface: 'review', kind: 'review-comment', comp: 'video', role: 'client', body: 'Please use the other song on this one, the first is too slow. '.repeat(30) + 'The last words.', state: 'failed', at: Date.now() - 36e5 } })); });
  await comeBack(t);
  const m = await t.page.evaluate(() => { const s = document.querySelector('.svp-sheet:not([data-gone])'); if (!s) return null; return { h: innerHeight, feet: [...s.querySelectorAll('button')].map(b => Math.round(b.getBoundingClientRect().bottom)), whole: s.innerText.includes('The last words.'), scrolls: [...s.querySelectorAll('*')].some(x => x.scrollHeight > x.clientHeight + 20 && /auto|scroll/.test(getComputedStyle(x).overflowY)) }; });
  ok(m && m.whole && m.feet.length === 2 && m.feet.every(y => y <= m.h) && m.scrolls, `all the words are there and the buttons are on the screen (${JSON.stringify(m)})`);
  if (process.env.PHONE_NEW_ENGINE !== 'webkit') {        // a real finger, through Chrome's own port
    const box = await t.page.locator('.svp-sheet .svp-c-theirs').boundingBox(), cdp = await t.ctx.newCDPSession(t.page);
    const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: Math.round(box.x + 60), y: Math.round(y) }] });
    await touch('touchStart', box.y + box.height - 20);
    for (let i = 1; i <= 12; i++) { await touch('touchMove', box.y + box.height - 20 - (box.height - 40) * i / 12); await sleep(30); }
    await touch('touchEnd'); await sleep(900);
    const top = await t.page.evaluate(() => Math.round(document.querySelector('.svp-sheet:not([data-gone]) .svp-c-theirs')?.scrollTop || 0));
    ok(top > 40, `a finger moves through the words and the question stays (${top}px)`);
  }
  await t.ctx.close();
}
MORE.push(gonelong);
// end of words the client typed.
/* ---- dead ends: a part that cannot be shown (review 2) ---- */
// `rs1` with a cover that never opens. `alone`: nothing else waits for them.
async function unshowable(browser, origin, change, alone) {
  const t = await client(browser, origin, cards => {
    cards[0].thumbnail_url = 'https://media.fixture.test/gone.jpg';
    if (change) change(cards[0]);
    if (alone) cards.slice(1).forEach(c => Object.assign(c, { video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved', status: 'Approved' }));
  });
  await t.page.route(/media\.fixture\.test\/gone/, r => r.abort());
  await t.page.reload({ waitUntil: 'domcontentloaded' }); await t.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(1500);
  await opened(t, 'rs1'); await sleep(1500);
  return t;
}
const main1 = t => t.page.locator(CARD + '.svp-pair .svp-main1');
const picturePost = c => Object.assign(c, { asset_url: '', video_status: 'N/A', caption_status: 'Approved' });
// The big button under a part that cannot be shown moves on, or closes the post when nothing else waits.
async function deadbutton(browser, origin) {
  // A picture post, others waiting.
  let t = await unshowable(browser, origin, picturePost);
  let m = await seen(t);
  ok(/did not open/.test(m.say) && /Next post$/.test(m.buttons), `a picture post that will not open offers the next post (${m.say} | ${m.buttons})`);
  await main1(t).tap(); m = await until(t, x => x.id !== 'rs1', 5000);
  ok(m.id && m.id !== 'rs1', `and the press goes to it (${m.id})`);
  ok(signs(t, 'rs1') === 'N/A/Client Approval/Approved' && !t.errors.length, `the picture is not approved (${signs(t, 'rs1')}; ${t.errors})`);
  await t.ctx.close();

  // The same, alone.
  t = await unshowable(browser, origin, picturePost, true);
  m = await seen(t);
  ok(/Done$/.test(m.buttons), `alone, it says Done (${m.say} | ${m.buttons})`);
  await main1(t).tap(); await sleep(1500);
  ok(!await t.page.locator('#svp .svp-rv.is-post').count() && await t.page.locator('#svp .svp-c-card[data-id=rs1]').count() === 1, 'and the press closes the post, which still waits on the first screen');
  ok(signs(t, 'rs1') === 'N/A/Client Approval/Approved' && !t.errors.length, `the picture is not approved (${signs(t, 'rs1')}; ${t.errors})`);
  await t.ctx.close();

  // A video post: they approve what can be shown, and the button that is left works too.
  for (const alone of [false, true]) {
    t = await unshowable(browser, origin, null, alone);
    await watched(t); await press(t, '[data-r=yes]');
    await settles(() => row(t, 'rs1').video_status === 'Approved' && row(t, 'rs1').caption_status === 'Approved'); await sleep(2000);
    m = await seen(t);
    ok(m.id === 'rs1' && (alone ? /Done$/ : /Next post$/).test(m.buttons), `video and caption approved, the post stays for the cover (${m.id} ${m.buttons})`);
    await main1(t).tap(); await sleep(1500);
    if (alone) ok(!await t.page.locator('#svp .svp-rv.is-post').count(), 'Done closes the post');
    else ok((await seen(t)).id !== 'rs1', `Next post goes on (${(await seen(t)).id})`);
    ok(signs(t, 'rs1') === 'Approved/Client Approval/Approved' && !t.errors.length, `the cover stays unanswered (${signs(t, 'rs1')}; ${t.errors})`);
    await t.ctx.close();
  }
}
MORE.push(deadbutton);

// The same on a trial post: the button leaves it, and no version is answered by that press.
async function deadtrial(browser, origin) {
  const C = await clientTrials(browser, origin, { view: '', width: 390, height: 664, context: { isMobile: true, hasTouch: true }, trials: { rs1: { letters: 'A' } }, prep: (state, card) => { card('rs1').thumbnail_url = 'https://media.fixture.test/gone.jpg'; } });
  await C.ctx.route(/media\.fixture\.test\/gone/, r => r.abort());
  await C.page.addInitScript(() => { localStorage.setItem('sv-phone-ui', 'new'); localStorage.setItem('sv-client-next', '1'); });
  await C.page.goto(C.url('month'), { waitUntil: 'domcontentloaded' });
  await C.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(2500);
  const t = { page: C.page };
  await C.page.locator('#svp .svp-c-card[data-id=rs1] .svp-main1').tap(); await sleep(3500);
  await watched(t); await press(t, '[data-r=yes]'); await sleep(4000);
  const of = () => ['video', 'thumbnail', 'caption'].map(p => C.part('rs1', p, 'A')).join('/');
  let m = await seen(t);
  ok(m.id === 'rs1' && /did not open/.test(m.say) && /Next post$/.test(m.buttons), `a trial with a cover that will not open stays for it (${of()} | ${m.say} | ${m.buttons})`);
  const before = of();
  await main1(t).tap(); await sleep(1500); m = await seen(t);
  ok(m.id && m.id !== 'rs1' && of() === before && !C.errors.length, `and Next post goes on, answering nothing (${m.id}; ${of()}; ${C.errors})`);
  await C.close();
}
MORE.push(deadtrial);

// A carousel whose folder reads fail while `got.down(list)` says so (list: the list of all its pictures, else the cover).
const LOSTFOLDER = 'https://drive.google.com/drive/folders/FOLDERTWO_abcdefgh123';
async function lostDrive(page, down) {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, ids = [1, 2, 3].map(i => 'CCCCCCCCCCCCCCCC' + i);
  const picture = require('fs').readFileSync(require('path').join(__dirname, 'fixtures', 'frameio-viewer-poster-vertical.png'));
  const got = { lists: 0, down };
  await page.route(/thumbnail-folder-resolve/, r => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const list = !!r.request().postDataJSON().list;
    if (list) got.lists++;
    if (got.down(list)) return r.fulfill({ status: 503, headers: cors, body: '' });
    return r.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify({ ok: true, state: 'ok', count: 3, first_file_id: ids[0], file_ids: ids }) });
  });
  await page.route(/drive\.google\.com\/thumbnail/, r => r.fulfill({ headers: cors, contentType: 'image/png', body: picture }));
  return got;
}
async function lostList(browser, origin, card, down) {
  const t = await client(browser, origin, cards => Object.assign(cards[0], card));
  const got = await lostDrive(t.page, down);
  await t.page.reload({ waitUntil: 'domcontentloaded' }); await t.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(1500);
  await opened(t, 'rs1');
  return Object.assign(t, { got });
}
const againIn = t => t.page.locator(CARD + '.svp-rvw [data-r=retry]');
const slidesIn = t => t.page.locator(CARD + '.svp-slides img').count();
const pictureCarousel = { asset_url: '', video_status: 'N/A', thumbnail_url: LOSTFOLDER };
// A list of pictures that did not come is asked for again: by itself, when the internet returns, and with a button.
async function lostlist(browser, origin) {
  // A carousel post; the cover came, the list did not.
  let t = await lostList(browser, origin, pictureCarousel, list => list);
  await sleep(9500);
  let m = await seen(t);
  ok(/did not open/.test(m.say) && await againIn(t).count() === 1, `it says so, with a Try again button (${m.say})`);
  const asked = t.got.lists; await sleep(4000);
  ok(asked >= 3 && t.got.lists === asked, `asked again twice by itself, then left alone (${asked} then ${t.got.lists})`);
  t.got.down = () => false;
  await againIn(t).tap(); await sleep(2000);
  m = await seen(t);
  ok(await slidesIn(t) === 3 && !/did not open/.test(m.say) && /Approve the carousel and caption$/.test(m.buttons), `Try again brings them, and Approve is whole again (${m.say} | ${m.buttons})`);
  await press(t, '[data-r=yes]'); await sleep(1600);
  ok(row(t, 'rs1').graphic_status === 'Client Approval' && /swipe/.test((await seen(t)).say) && !t.errors.length, `and they are still to be swiped first (${signs(t, 'rs1')}; ${t.errors})`);
  await t.ctx.close();

  // One lost answer: they come by themselves.
  let n = 0;
  t = await lostList(browser, origin, pictureCarousel, list => list && n++ < 1);
  await sleep(4000); m = await seen(t);
  ok(await slidesIn(t) === 3 && !/did not open/.test(m.say) && /Approve the carousel and caption$/.test(m.buttons), `one lost answer is made good by itself (${t.got.lists} asked | ${m.say} | ${m.buttons})`);
  await t.ctx.close();

  // The internet returns, after it gave up asking.
  t = await lostList(browser, origin, pictureCarousel, list => list);
  await sleep(9500); t.got.down = () => false;
  await t.page.evaluate(() => dispatchEvent(new Event('online'))); await sleep(2000);
  m = await seen(t);
  ok(await slidesIn(t) === 3 && !/did not open/.test(m.say), `and when the internet returns (${m.say} | ${m.buttons})`);
  await t.ctx.close();

  // Sent as the "video", and neither the cover nor the list came.
  t = await lostList(browser, origin, { asset_url: LOSTFOLDER, thumbnail_url: '' }, () => true);
  await sleep(9500); m = await seen(t);
  ok(await againIn(t).count() === 1, `with nothing at all on show there is a button too (${m.say})`);
  t.got.down = () => false;
  if (await againIn(t).count()) await againIn(t).tap();
  await sleep(2500); m = await seen(t);
  ok(await slidesIn(t) === 3 && !/did not open/.test(m.say) && await t.page.locator(CARD + '.svp-pic img.ok').count() === 1, `and it brings the cover and the pictures (${m.say} | ${m.buttons})`);
  await t.ctx.close();

  // A carousel as the cover of a video: found out on its own screen, where the button is.
  t = await lostList(browser, origin, { thumbnail_url: LOSTFOLDER }, list => list);
  await watched(t);
  await press(t, '.svp-rvsw'); await sleep(9500); m = await seen(t);
  ok(m.part === 'graphic' && await againIn(t).count() === 1, `a carousel cover that did not open has it (${m.say})`);
  await press(t, '.svp-rvsw'); await sleep(900);
  t.got.down = () => false;
  ok(await againIn(t).count() === 1, 'also back on the video');
  await againIn(t).tap(); await sleep(2500); m = await seen(t);
  ok(await slidesIn(t) === 3 && !/did not open/.test(m.say) && row(t, 'rs1').graphic_status === 'Client Approval', `there it brings the pictures, approving nothing (${m.part} | ${m.say} | ${m.buttons})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(lostlist);

// The same on a trial post.
async function lostlisttrial(browser, origin) {
  const C = await clientTrials(browser, origin, { view: '', width: 390, height: 664, context: { isMobile: true, hasTouch: true }, trials: { rs1: { letters: 'A' } }, prep: (state, card) => { card('rs1').thumbnail_url = LOSTFOLDER; } });
  const got = await lostDrive(C.page, list => list);
  await C.page.addInitScript(() => { localStorage.setItem('sv-phone-ui', 'new'); localStorage.setItem('sv-client-next', '1'); });
  await C.page.goto(C.url('month'), { waitUntil: 'domcontentloaded' });
  await C.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(2500);
  const t = { page: C.page };
  await C.page.locator('#svp .svp-c-card[data-id=rs1] .svp-main1').tap(); await sleep(3500);
  await press(t, '.svp-rvsw'); await sleep(9500);
  let m = await seen(t);
  ok(await againIn(t).count() === 1, `a trial's carousel has the button too (${m.say})`);
  got.down = () => false;
  if (await againIn(t).count()) await againIn(t).tap();
  await sleep(2500); m = await seen(t);
  ok(await slidesIn(t) === 3 && !/did not open/.test(m.say) && !C.errors.length, `and it brings the pictures (${m.say} | ${m.buttons}; ${C.errors})`);
  await C.close();
}
MORE.push(lostlisttrial);
// A screen reader hears who wrote each message, and hears a reply that arrives while the conversation is open.
async function talknames(browser, origin) {
  const note = (id, role, body) => { const at = new Date().toISOString(); return { id, parent_id: '', author: role === 'client' ? 'Client' : 'Team', role, audience: 'client', is_tweak: false, body, created_at: at, updated_at: at }; };
  const t = await client(browser, origin, cards => { cards.find(c => c.id === 'rs1').video_tweaks = JSON.stringify([note('t1', 'client', 'Is this the last one?'), note('t2', 'smm', 'Yes it is.')]); });
  await watch(t, 'rs1');
  await t.page.locator(CARD + '.svp-rvnew').tap(); await sleep(1200);
  const says = (await t.page.locator('.svp-c-talk .svp-c-say').allTextContents()).map(x => x.replace(/\s+/g, ' '));
  ok(/You: Is this the last one\?. Tap to delete/.test(says[0]) && /Your team: Yes it is\./.test(says[1]), `each message says who wrote it (${says.join(' | ')})`);
  row(t, 'rs1').video_tweaks = JSON.stringify(JSON.parse(row(t, 'rs1').video_tweaks).concat(note('t3', 'smm', 'One more thing.')));
  row(t, 'rs1').updated_at = new Date().toISOString();
  await readAgain(t.page, 'client'); await sleep(2000);
  const heard = await t.page.locator('.svp-c-talk [role=status]').allTextContents();
  ok(heard.some(x => /New message from your team: One more thing/.test(x)), `a reply is said aloud (${heard.join('|')})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(talknames);
// Every sheet can be left by someone who cannot pull it down or tap beside it.
async function sheetclose(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  await press(t, '[data-r=more]'); await sleep(900);
  const close = t.page.locator('.svp-sheet button', { hasText: /^Close$/ });
  ok(await close.count() === 1, `the post's More sheet has Close (${await t.page.locator('.svp-sheet button').allTextContents()})`);
  await close.evaluate(b => b.click()).catch(() => {}); await sleep(900);
  ok(!await t.page.locator('.svp-sheet').count() && await t.page.locator(CARD.trim()).count() === 1, 'it closes the sheet and leaves them on the post');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(sheetclose);
// The calendar says which day is today and which one they chose.
async function daysaid(browser, origin) {
  const t = await client(browser, origin);
  await t.page.locator('.svp-c-bar [data-c-go=calendar]').tap(); await sleep(900);
  await t.page.locator('#svp .svp-c-cal [data-c=now]').tap({ timeout: 3000 }).catch(() => {}); await sleep(1200);      // the calendar may open on a month that waits
  const days = t.page.locator('#svp .svp-c-days:visible button[data-day]');
  ok(/, today/.test(await t.page.locator('#svp .svp-c-days:visible button.is-now').first().getAttribute('aria-label')), 'today is named');
  const day = days.nth(9); await day.tap(); await sleep(900);
  ok(await day.getAttribute('aria-pressed') === 'true' && await t.page.locator('#svp .svp-c-days:visible button[aria-pressed=true]').count() === 1, 'the chosen day is the pressed one');
  const said = await t.page.locator('#svp .svp-c-daysay').textContent().catch(() => '');
  ok(/(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day \d+/.test(said), `and its heading is said (${said})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(daysaid);
// Small white words on blue can be read in dark colours too.
async function bluewords(browser, origin) {
  const t = await client(browser, origin);
  await t.page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await t.page.locator('.svp-c-bar [data-c-go=calendar]').tap(); await sleep(900);
  await t.page.locator('#svp .svp-c-cal [data-c=now]').tap({ timeout: 3000 }).catch(() => {}); await sleep(1200);
  const got = await t.page.evaluate(() => { const i = document.querySelector('#svp .svp-c-days .is-now > i'), chip = document.createElement('span'); chip.className = 'svp-c-chip'; document.querySelector('#svp').append(chip); const out = [getComputedStyle(i).backgroundColor, getComputedStyle(chip).backgroundColor]; chip.remove(); return out; });
  ok(got.every(c => c === 'rgb(16, 120, 208)'), `today's number and the New mark sit on the darker blue (${got.join(' | ')})`);
  await t.ctx.close();
}
MORE.push(bluewords);
// A refused change to their suggestion waits for them: the page does not work itself out again every second and a half for it.
async function refusedidle(browser, origin) {
  const t = await making(browser, origin);
  await suggest(t, 'A quiet corner', 'First words.');
  await openRow(t, 'A quiet corner');
  await t.page.route(/calendar-upsert|calendar-card-write|production-write/, r => r.request().method() === 'OPTIONS' ? r.fallback() : r.fulfill({ status: 403, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: '{"ok":false,"error":"refused"}' }));
  await t.page.locator('#svp .svp-c-idea [data-a=idea]').tap(); await sleep(900);
  await t.page.locator('.svp-c-new textarea[data-f=caption]').fill('Second words.');
  await t.page.locator('.svp-c-new .svp-main1').tap(); await sleep(5000);
  ok(/Your change was not saved/.test(await allText(t)), `the refusal is said (${(await allText(t)).slice(0, 160)})`);
  await t.page.evaluate(() => { const o = window.setTimeout; window.__slow = 0; window.setTimeout = function (f, ms) { if (ms === 1500) window.__slow++; return o.apply(this, arguments); }; });
  await sleep(8000);
  const n = await t.page.evaluate(() => window.__slow);
  ok(n <= 1, `left alone, nothing is looked at again and again (${n} in 8 s)`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(refusedidle);
// A swipe to another month begins at its top, like the arrows.
async function monthtop(browser, origin) {
  const t = await client(browser, origin);
  await t.page.locator('.svp-c-bar [data-c-go=calendar]').tap(); await sleep(900);
  if (!chromium(t)) { ok(true, 'month swipe: fingers are sent in Chromium only'); return t.ctx.close(); }
  const at = () => t.page.evaluate(() => { const s = document.querySelector('#svp .svp-c-cal .svp-scroll'); return [Math.round(s.scrollTop), document.querySelector('#svp .svp-c-cal h1').textContent]; });
  await t.page.evaluate(() => { document.querySelector('#svp .svp-c-cal .svp-scroll').scrollTop = 250; }); await sleep(500);
  const was = await at();
  const f = await finger(t); await f.drag(330, 520, 40, 520); await sleep(1500);
  const now = await at();
  ok(was[0] > 100 && now[1] !== was[1] && now[0] === 0, `the next month opens at its top (${was} -> ${now})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(monthtop);
// On a new phone an old word from the team is not "new": only the last month's are listed.
async function oldwords(browser, origin) {
  const t = await client(browser, origin, cards => {
    const note = (id, days, body) => { const at = new Date(Date.now() - days * 864e5).toISOString(); return JSON.stringify([{ id, parent_id: '', author: 'Team', role: 'smm', audience: 'client', is_tweak: false, body, created_at: at, updated_at: at }]); };
    for (const c of cards) { for (const k of ['video', 'graphic', 'caption']) if (c[k + '_status']) c[k + '_status'] = 'Approved'; c.status = 'Approved'; }
    cards.find(c => c.id === 'rs1').video_tweaks = note('o1', 70, 'From long ago.');
    cards.find(c => c.id === 'rs2').video_tweaks = note('o2', 2, 'From this week.');
  }, 'next', '#svp .svp-c-over');
  await t.page.locator('.svp-c-bar [data-c-go=calendar]').tap(); await sleep(1200);
  const told = await t.page.evaluate(() => { const rows = [...document.querySelector('#svp .svp-c-cal .svp-c-rows').children], i = rows.findIndex(x => x.dataset.k === 'hm2'), out = []; for (let k = i + 1; i >= 0 && k < rows.length && rows[k].dataset.id; k++) out.push(rows[k].dataset.id); const all = rows.map(x => x.dataset.k); return { out, all }; });
  const first = await t.page.evaluate(() => document.querySelector('#svp').textContent.match(/New messages? (on|from)[^.]{0,30}/)?.[0] || '');
  ok(!told.out.includes('rs1') && !/2 posts/.test(first), `the old one is not listed as new (${told.out} | ${told.all} | ${first})`);
  ok(await t.page.locator('.svp-c-bar button.has-news').count() === 1, 'the one from this week still is');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(oldwords);
// The calendar's rows ask for small pictures: there are many of them, on lines that may be slow.
async function smallrows(browser, origin) {
  const t = await client(browser, origin);
  await t.page.evaluate(() => { const p = window.svpPics.put; window.__wide = []; window.svpPics.put = function (box, key, url, wide) { if (box.closest('.svp-c-row')) window.__wide.push(wide); return p.apply(this, arguments); }; });
  await t.page.locator('.svp-c-bar [data-c-go=calendar]').tap(); await sleep(1500);
  for (const way of ['next', 'prev']) { await t.page.locator(`#svp .svp-c-cal [data-c=${way}]`).tap(); await sleep(1200); }      // rows drawn anew
  const wide = await t.page.evaluate(() => window.__wide);
  ok(wide.length > 0 && wide.every(w => w <= 44), `asked for at the row's own size (${[...new Set(wide)]} x${wide.length})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(smallrows);
// A note that did not go from their sample page is not a post the team removed from the calendar.
async function samplenote(browser, origin) {
  const t = await client(browser, origin);
  await t.page.evaluate(() => {
    const make = (id, pid, surface) => ({ id, pid, surface, owner: 'client:' + calClientSlug(calState.client), client: calClientSlug(calState.client), comp: 'video', body: 'Words for ' + pid, state: 'failed', at: Date.now() - 6e4 });
    localStorage.setItem('sv-note-outbox-v1', JSON.stringify({ s1: make('s1', 'sr_sample_1', 'sxr') }));
  }).catch(e => ok(false, 'seeding: ' + e.message));
  await t.page.reload({ waitUntil: 'domcontentloaded' }); await t.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(3500);
  const said = await allText(t);
  ok(!/took a post off your calendar/.test(said), `nothing is said about a removed post (${said.match(/Your message was not sent.{0,80}/)?.[0] || ''})`);
  ok(await t.page.evaluate(() => !!JSON.parse(localStorage.getItem('sv-note-outbox-v1')).s1), 'and the note stays for the sample page');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(samplenote);
// Words given back days later, after a new video arrived, still say they were about the earlier one.
async function backearlier(browser, origin) {
  const t = await client(browser, origin, cards => { cards.find(c => c.id === 'rs1').video_status_at = new Date(Date.now() - 864e5).toISOString(); });
  await t.page.evaluate(() => window.svpTell('unsent', { pid: 'rs1', comp: 'video', kind: 'request', body: 'Cut the first second.', at: Date.now() - 8 * 864e5, refusedAt: Date.now(), actionId: 'a-old', client: calClientSlug(calState.client) }));
  await sleep(1500);
  await watch(t, 'rs1'); await press(t, '[data-r=no]'); await sleep(900);
  await t.page.locator('.svp-askc [data-about=video]').tap({ timeout: 2000 }).catch(() => {}); await sleep(500);
  const said = (await t.page.locator('.svp-askc').innerText()).replace(/\s+/g, ' ');
  ok(await t.page.locator('.svp-askc textarea').inputValue() === 'Cut the first second.' && /earlier video/.test(said), `the box holds the words and says they were about the earlier video (${said.slice(0, 200)})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(backearlier);

// The smallest phone with large letters: today's number is in the middle of its blue circle, not hanging out of it.
async function bigtoday(browser, origin) {
  const t = await client(browser, origin);
  await t.page.setViewportSize({ width: 320, height: 568 }); await large(t);
  await t.page.locator('.svp-c-bar [data-c-go=calendar]').tap(); await sleep(900);
  await t.page.locator('#svp .svp-c-cal [data-c=now]').tap({ timeout: 3000 }).catch(() => {}); await sleep(900);
  const m = await t.page.evaluate(() => { const i = document.querySelector('#svp .svp-c-days button.is-now > i'); if (!i) return null; const r = document.createRange(); r.selectNodeContents(i); const a = i.getBoundingClientRect(), b = r.getBoundingClientRect(); return { off: Math.round((b.top + b.bottom - a.top - a.bottom) / 2 * 10) / 10 }; });
  ok(m && Math.abs(m.off) <= 1.5 && !t.errors.length, `today's number is in the middle of its circle with large letters (${JSON.stringify(m)})`);
  await t.ctx.close();
}
MORE.push(bigtoday);
// A very long client name at 320 with large letters is shown whole, and a name that begins with an emoji keeps it whole.
async function longclient(browser, origin) {
  const t = await client(browser, origin);
  await t.page.setViewportSize({ width: 320, height: 568 }); await large(t); await sleep(600);
  const put = name => t.page.evaluate(name => { const was = calState.client, head = document.querySelector('#svp .svp-c-id'); calState.client = name; svpCHeadName(head); calState.client = was;
    const n = head.querySelector(':scope > span'), a = n.getBoundingClientRect(), m = head.querySelector('.svp-c-me b').getBoundingClientRect(), watch = document.querySelector('#svp .svp-c-card .svp-main1').getBoundingClientRect(), bar = document.querySelector('.svp-c-bar').getBoundingClientRect();
    return { whole: n.scrollWidth <= n.clientWidth + 1 && n.scrollHeight <= n.clientHeight + 1, clear: a.left >= m.right - 1 && a.right <= innerWidth + 1, head: Math.round(head.getBoundingClientRect().height), reach: watch.bottom <= bar.top + 1, letter: head.querySelector('.svp-c-me b').textContent }; }, name);
  const long = await put('Wilhelmina Featherstonehaugh Wellness Collective Of Here');
  ok(long.whole && long.clear && long.reach && !t.errors.length, `a very long client name is whole, beside the letter, and the button is still in reach (${JSON.stringify(long)})`);
  const cake = await put('\u{1F382} Cakes');
  ok(cake.letter === '\u{1F382}' && cake.whole && cake.head <= 60, `a name that begins with an emoji has the whole emoji as its letter (${JSON.stringify(cake)})`);
  await t.ctx.close();
}
MORE.push(longclient);
// A month has just turned and one waiting post is left from the last one: the calendar opens on this month.
async function newmonth(browser, origin) {
  const now = new Date(), day = (m, d) => new Date(Date.UTC(now.getFullYear(), now.getMonth() + m, d)).toISOString().slice(0, 10);
  const name = m => new Date(now.getFullYear(), now.getMonth() + m, 1).toLocaleDateString('en-GB', { month: 'long' });
  const look = async days => {
    const t = await client(browser, origin, cards => cards.forEach((c, i) => { c.scheduled_date = days(i); }));
    await t.page.locator('.svp-c-bar [data-c-go=calendar]').tap(); await sleep(900);
    const h1 = await t.page.locator('#svp .svp-c-cal h1').innerText();
    await t.ctx.close();
    return h1;
  };
  const mixed = await look(i => i ? day(1, 2 + i) : day(-1, 28));
  ok(mixed.startsWith(name(1).slice(0, 3)), `with a post left over from last month and more ahead, the calendar opens on the month ahead (${mixed}, wanted ${name(1)})`);
  const old = await look(i => day(-1, 3 + i));
  ok(old.startsWith(name(-1).slice(0, 3)), `with only old ones waiting, it still opens where they are (${old}, wanted ${name(-1)})`);
}
MORE.push(newmonth);
// Words from weeks ago on a finished post are not news: the first screen and the calendar speak of the last month only.
async function oldmail(browser, origin) {
  const ago = days => new Date(Date.now() - days * 864e5).toISOString();
  const t = await client(browser, origin, cards => [['rs2', 45], ['rs3', 3]].forEach(([id, days]) => {
    const c = cards.find(x => x.id === id);
    for (const k of ['video', 'graphic', 'caption']) c[k + '_status'] = 'Posted';
    c.status = 'Posted';
    c.video_tweaks = JSON.stringify([{ id: 'old_' + id, parent_id: '', author: 'Team Member', role: 'smm', audience: 'client', is_tweak: false, body: 'Words on this one.', created_at: ago(days), updated_at: ago(days) }]);
  }));
  const line = await t.page.locator('#svp .svp-c-mail').innerText().catch(() => '');
  ok(/New message: The question nobody asks/.test(line) && !t.errors.length, `the first screen names only the recent one (${line})`);
  await t.page.locator('.svp-c-bar [data-c-go=calendar]').tap(); await sleep(900);
  const rows = await t.page.evaluate(() => ['rs2', 'rs3'].map(id => document.querySelector(`#svp .svp-c-rows [data-id=${id}]`)?.innerText.replace(/\s+/g, ' ') || 'no row'));
  ok(!/New message|no row/.test(rows[0]) && /New message/.test(rows[1]), `and so does the calendar (${rows.join(' | ')})`);
  await t.ctx.close();
}
MORE.push(oldmail);
/* ---- a fresh look at the whole page ---- */
// The whole card opens its post, as a card does everywhere: a tap on the name or the day is not lost. The message line on
// it still opens the messages.
async function wholecard(browser, origin) {
  const t = await client(browser, origin);
  const card = '#svp .svp-c-card[data-id="rs1"] ';
  await t.page.locator(card + '.svp-c-meta b').tap(); await sleep(1500);
  ok((await seen(t)).id === 'rs1', `a tap on the name on the card opens the post (${(await seen(t)).id})`);
  ok(signs(t, 'rs1') === 'Client Approval/Client Approval/Client Approval', `and answers nothing (${signs(t, 'rs1')})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(wholecard);

// A cover with big white letters, or all white, where the words lie over it: it does not shine through them.
async function overwords(browser, origin) {
  const t = await client(browser, origin, cards => { Object.assign(cards[0], { thumbnail_url: 'https://media.fixture.test/white.svg', graphic_status: 'Approved' }); });
  await t.page.route('https://media.fixture.test/white.svg', r => r.fulfill({ headers: { 'access-control-allow-origin': '*' }, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="540" height="960"><rect width="540" height="960" fill="white"/></svg>' }));
  await opened(t, 'rs1');
  const box = await t.page.evaluate(q => {
    const c = document.querySelector(q.trim()), h = c.querySelector('h2').getBoundingClientRect(), w = c.querySelector('.svp-rvct').getBoundingClientRect();
    c.querySelector('.svp-rvl').style.visibility = 'hidden';
    return { over: c.classList.contains('is-over'), x: innerWidth / 2 - 60, y: h.top, width: 120, height: w.bottom - h.top };
  }, CARD);
  ok(box.over, 'the words lie over the picture');
  const shot = (await t.page.screenshot({ clip: { x: box.x, y: box.y, width: box.width, height: box.height } })).toString('base64');
  const bright = await t.page.evaluate(async b64 => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data; let most = 0; for (let i = 0; i < d.length; i += 4) most = Math.max(most, d[i]); return most;
  }, shot);
  ok(bright <= 60, `behind the name and the caption a white cover is nearly dark (brightest ${bright} of 255)`);
  await t.ctx.close();
}
MORE.push(overwords);

// With a message from the team on the post: its preview does not press against the Play button under it, and the Undo
// above it keeps a finger's height of its own.
async function elbowroom(browser, origin) {
  const t = await client(browser, origin, cards => teamNote(cards, 'rs1', 'The intro is two seconds shorter now.'));
  await opened(t, 'rs1');
  const gap = await t.page.evaluate(q => {
    const at = s => document.querySelector(q + s)?.getBoundingClientRect(), n = at('.svp-rvnew'), p = at('.svp-rvx > .svp-rvp:not([hidden])');
    return n && p && p.height ? Math.round(p.top - n.bottom) : 'missing';
  }, CARD);
  ok(gap >= 8, `the message preview stands clear of Play (${gap}px)`);
  await watched(t); await press(t, '[data-r=yes]');
  await settles(() => row(t, 'rs1').video_status === 'Approved');
  await t.page.evaluate(() => { document.querySelectorAll('.sv-toast').forEach(n => n.remove()); _svpC.r?.go('rs1'); }); await sleep(1500);
  const tall = await t.page.evaluate(q => {
    const b = document.querySelector(q + '.svp-rvw [data-r=act]'), n = document.querySelector(q + '.svp-rvnew');
    if (!b || !n) return 'missing';
    const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, hit = d => b.contains(document.elementFromPoint(x, y + d));
    let up = 0, down = 0; while (up < 30 && hit(-up - 1)) up++; while (down < 30 && hit(down + 1)) down++;
    return up + down + 1;
  }, CARD);
  ok(tall >= 40, `Undo keeps a finger's height above the message (${tall}px)`);
  await t.ctx.close();
}
MORE.push(elbowroom);

// Sideways, one touch on Send sends: the box must not let go of the keys first, which moved the button from under the finger.
async function sidesend(browser, origin) {
  const t = await client(browser, origin);
  await t.page.setViewportSize({ width: 667, height: 375 }); await sleep(600);
  await opened(t, 'rs1'); await watched(t); await sleep(600);
  await press(t, '[data-r=no]'); await sleep(900);
  await t.page.locator('.svp-askc textarea').fill('Use the other opening.');
  await t.page.evaluate(() => { window.__left = 0; document.querySelector('.svp-askc textarea').addEventListener('focusout', () => { if (!document.querySelector('.svp-askc')?.hasAttribute('data-gone')) window.__left++; }, { once: true }); });
  const held = await t.page.evaluate(() => { const go = document.querySelector('.svp-askc .svp-main1'), e = new MouseEvent('mousedown', { bubbles: true, cancelable: true }); go.dispatchEvent(e); return e.defaultPrevented; });
  // The sheet lays itself out again a moment after the box takes focus (the button moves): tapped after that.
  await t.page.waitForFunction(() => document.documentElement.classList.contains('svp-typing'), null, { timeout: 5000 }); await sleep(300);
  await t.page.locator('.svp-askc .svp-main1').tap(); await sleep(3500);
  const open = await t.page.locator('.svp-askc:not([data-gone])').count();
  ok(held && !open && row(t, 'rs1').video_status === 'Tweaks Needed' && !t.errors.length, `sideways, one touch on Send sends the change (kept ${held}, box open ${open}, ${row(t, 'rs1').video_status})`);
  await t.ctx.close();
}
MORE.push(sidesend);
// A post the team is still working on, opened from the calendar: not a black screen with one line. A place for the
// picture, who has it and what happens next; nothing of the unfinished work.
async function stillmaking(browser, origin) {
  const t = await client(browser, origin, cards => { Object.assign(cards.find(c => c.id === 'rs2'), { video_status: 'In Progress', graphic_status: 'In Progress', caption_status: 'In Progress', status: 'In Progress' }); });
  await t.page.evaluate(() => { _calIsCollabOn = () => true; });
  await t.page.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(1500);
  await t.page.locator('#svp .svp-c-row[data-id=rs2]').first().tap(); await sleep(1800);
  const m = await t.page.evaluate(q => {
    const c = document.querySelector(q), tall = s => Math.round(c.querySelector(s)?.getBoundingClientRect().height || 0);
    return { id: c.dataset.id, place: tall('.svp-rvn > i svg'), words: c.querySelector('.svp-rvs').innerText.replace(/\s+/g, ' '), name: c.querySelector('h2').innerText, day: c.querySelector('.svp-rvh p').innerText,
      pics: [...c.querySelectorAll('.svp-rvs img, .svp-rvs video')].filter(x => x.getBoundingClientRect().height > 40 && x.checkVisibility({ opacityProperty: true })).length };
  }, CARD);
  ok(m.id === 'rs2' && m.place > 0, `a place for the picture stands there (${m.id}, ${m.place}px)`);
  ok(/still working on/.test(m.words) && /When it is ready, it shows here for you to approve\./.test(m.words), `who has it and what happens next (${m.words})`);
  ok(!!m.name && !!m.day && !m.pics, `with its name and day, and nothing of the unfinished work (${m.name} | ${m.day} | ${m.pics})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(stillmaking);

// Several pictures: Approve is the quiet button until every one has been on show, and then the solid one.
async function quietpics(browser, origin) {
  const folder = 'https://drive.google.com/drive/folders/FOLDERONE_abcdefgh123', cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const picture = require('fs').readFileSync(require('path').join(__dirname, 'fixtures', 'frameio-viewer-poster-vertical.png'));
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  Object.assign(t.state.cards[0], { thumbnail_url: '', asset_url: folder });
  await t.page.route(/thumbnail-folder-resolve/, r => { const ids = [1, 2, 3].map(i => 'AAAAAAAAAAAAAAAA' + i);
    return r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: cors }) : r.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify({ ok: true, state: 'ok', count: 3, first_file_id: ids[0], file_ids: ids }) }); });
  await t.page.route(/drive\.google\.com\/thumbnail/, r => r.fulfill({ headers: cors, contentType: 'image/png', body: picture }));
  await t.page.addInitScript(() => { localStorage.setItem('sv-phone-ui', 'new'); localStorage.setItem('sv-client-next', '1'); });
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
  t.page.setDefaultTimeout(10000);
  await t.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(1500);
  await watch(t, 'rs1'); await sleep(900);
  const solid = () => t.page.evaluate(q => getComputedStyle(document.querySelector(q + '.svp-pair [data-r=yes]')).backgroundColor === 'rgb(255, 255, 255)', CARD);
  const to = async i => { await t.page.evaluate(([q, i]) => { const b = document.querySelector(q + '.svp-slides'); b.scrollTo({ left: i * b.clientWidth, behavior: 'instant' }); }, [CARD, i]); await sleep(500); };
  ok(!await solid(), 'with pictures not seen yet, Approve is not the solid button');
  await to(1);
  ok(!await solid(), 'nor with one still to come');
  await to(2);
  ok(await solid(), 'all seen, it is');
  ok(row(t, 'rs1').video_status === 'Client Approval', `and swiping approved nothing (${signs(t, 'rs1')})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(quietpics);

// After asking for a change: one calm block (who has it, their words), and not the team's older message under it again.
// A newer message from the team is shown.
async function onecalm(browser, origin) {
  const note = (id, role, body, ago) => ({ id, parent_id: '', author: role === 'client' ? 'Client' : 'Team', role, audience: 'client', is_tweak: role === 'client', body, created_at: new Date(Date.now() - ago).toISOString(), updated_at: new Date(Date.now() - ago).toISOString(), done: false });
  const at = () => t.page.evaluate(q => { const w = document.querySelector(q + '.svp-rvw'); return { kids: [...w.children].map(n => n.className), one: w.querySelector('.svp-rvone')?.innerText.replace(/\s+/g, ' ') || '', news: w.querySelector('.svp-rvnew')?.innerText.replace(/\s+/g, ' ') || '' }; }, CARD);
  let t = await client(browser, origin, cards => teamNote(cards, 'rs1', 'The intro is two seconds shorter now.'));
  await opened(t, 'rs1');
  ok(/two seconds shorter/.test((await at()).news), 'the message is on the post before they answer');
  await press(t, '[data-r=no]'); await sleep(900);
  await t.page.locator('.svp-askc [data-about=video]').tap().catch(() => {});
  await t.page.locator('.svp-askc textarea').fill('Start faster, please.'); await t.page.locator('.svp-askc .svp-main1').tap(); await sleep(3000);
  let m = await at();
  ok(m.kids.join() === 'svp-rvone' && /You asked for a change to the video/.test(m.one) && /Start faster, please/.test(m.one) && /still wait/.test(m.one), `one block says it all (${m.kids} | ${m.one})`);
  ok(!m.news, `the older message is not shown under it (${m.news})`);
  await t.ctx.close();
  t = await client(browser, origin, cards => Object.assign(cards.find(c => c.id === 'rs1'), { video_status: 'Tweaks Needed', status: 'Tweaks Needed', video_tweaks: JSON.stringify([note('c1', 'client', 'Start faster, please.', 36e5), note('n1', 'smm', 'Which part do you mean?', 6e4)]) }));
  await opened(t, 'rs1');
  m = await at();
  ok(/Which part do you mean/.test(m.news), `a newer message from the team is shown (${m.news})`);
  await t.ctx.close();
}
MORE.push(onecalm);

// A post opened and closed leaves nothing behind: its listeners and pictures are let go (counted through Chrome's own port).
async function closedfree(browser, origin) {
  if (process.env.PHONE_NEW_ENGINE === 'webkit') return;
  const t = await client(browser, origin);
  const cdp = await t.ctx.newCDPSession(t.page); await cdp.send('Performance.enable');
  const count = async () => { await cdp.send('HeapProfiler.collectGarbage'); await cdp.send('HeapProfiler.collectGarbage'); const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x => [x.name, x.value])); return { nodes: m.Nodes, listeners: m.JSEventListeners }; };
  const turns = async n => { for (let i = 0; i < n; i++) { await opened(t, i % 2 ? 'rs2' : 'rs1'); await t.page.locator(CARD.replace('.svp-rvc:not([inert]) ', '') + '[data-svp=back]').first().tap(); await sleep(900); } };
  await turns(2); await sleep(10000);        // what is loaded once, later, is in by now
  const a = await count(); await turns(6); const b = await count();
  ok(b.listeners - a.listeners <= 6 && b.nodes - a.nodes <= 150 && !t.errors.length, `six more posts opened and closed leave nothing behind (listeners ${a.listeners} to ${b.listeners}, elements ${a.nodes} to ${b.nodes})`);
  await t.ctx.close();
}
MORE.push(closedfree);

// "Message your team" once: where it is the button under the post, the three dots do not say it again.
async function saidonce(browser, origin) {
  const t = await client(browser, origin, cards => { Object.assign(cards.find(c => c.id === 'rs2'), { video_status: 'In Progress', graphic_status: 'In Progress', caption_status: 'In Progress', status: 'In Progress' }); });
  await t.page.evaluate(() => { _calIsCollabOn = () => true; });
  await t.page.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(1500);
  await t.page.locator('#svp .svp-c-row[data-id=rs2]').first().tap(); await sleep(1800);
  ok((await seen(t)).buttons === 'Message your team', `it is the button under the post (${(await seen(t)).buttons})`);
  await press(t, '[data-r=more]'); await sleep(900);
  const rows = (await t.page.locator('#svp .svp-sheet .svp-row').allInnerTexts()).join(' / ');
  ok(!!rows && !/Message your team/.test(rows), `and not a second time under the three dots (${rows})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(saidonce);

/* ---- a second fresh review of the combined work ---- */
// The first play of a video: a page opened over it still rests it.
async function coveredfirst(browser, origin) {
  const t = await client(browser, origin);
  await opened(t, 'rs1');
  const film = () => t.page.evaluate(q => { const v = document.querySelector(q + 'video'); return v ? { paused: v.paused, at: v.currentTime } : null; }, CARD);
  await t.page.locator(CARD + '.svp-rvp').tap(); await sleep(2000);
  const a = await film();
  await press(t, '[data-r=notes]'); await sleep(900);      // their team's message, opened from under the post
  const b = await film(), over = await t.page.evaluate(() => !!document.querySelector('#svp .svp-page, #svp .svp-sheet:not([data-gone])'));
  ok(over && a && !a.paused && b && b.paused, `the video played, and rests under the page opened over it (${JSON.stringify([a, b])})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(coveredfirst);

// A change is written down on the phone at the press, however slow the server is: closing the page then loses nothing.
async function writtenatpress(browser, origin) {
  const t = await client(browser, origin);
  await watchOn(t, 'rs1');
  await press(t, '[data-r=no]'); await sleep(900);
  await t.page.locator('.svp-askc textarea').fill('Louder music, please.');
  let slow = true;
  await t.page.route(/rest\/v1\/calendar_posts/, async r => { if (slow && r.request().method() === 'GET') await sleep(2800); await r.fallback().catch(() => {}); });
  await t.page.locator('.svp-askc .svp-main1').tap(); await sleep(600);
  const kept = await t.page.evaluate(() => /Louder music/.test(localStorage.getItem('sv-client-review-queue-v1') || ''));
  ok(kept, 'half a second after Send it is in the queue on this phone');
  slow = false;
  await t.page.reload({ waitUntil: 'domcontentloaded' }); await t.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 });
  await settles(() => row(t, 'rs1').video_status === 'Tweaks Needed', 25000);
  ok(row(t, 'rs1').video_status === 'Tweaks Needed' && /Louder music/.test(row(t, 'rs1').video_tweaks), `the page opened again, it reaches the team (${row(t, 'rs1').video_status})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(writtenatpress);

// The team changed only the button words under the caption and someone else approved: not called done as if seen.
async function othercta(browser, origin) {
  const t = await client(browser, origin, cards => Object.assign(cards[0], { caption_alt: 'A second caption.', cta: 'Book a visit.' }));
  await watchOn(t, 'rs1');
  const at = new Date().toISOString();
  Object.assign(row(t, 'rs1'), { cta: 'Call us today.', caption_status: 'Approved', caption_status_at: at, updated_at: at });
  await press(t, '[data-r=yes]'); await sleep(4500);
  const m = await seen(t);
  ok(m.id === 'rs1' && /had been changed and approved already/.test(m.say) && /Call us today/.test(m.words), `the post stays and says so, with the new words (${m.id} | ${m.say} | ${m.words})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(othercta);

// Replaced once before the box was opened and again while they type: the second one is asked about too.
async function newcuttwice(browser, origin) {
  const t = await client(browser, origin);
  await watchOn(t, 'rs1');
  const again = async n => { const at = new Date().toISOString(); Object.assign(row(t, 'rs1'), { asset_url: row(t, 'rs1').asset_url.split('?')[0] + '?v=' + n, video_status_at: at, updated_at: at }); await readAgain(t.page, 'client'); await sleep(1800); };
  await again(2);
  await press(t, '[data-r=no]'); await sleep(900);
  await t.page.locator('.svp-askc textarea').fill('Louder music, please.');
  await again(3);
  await t.page.locator('.svp-askc .svp-main1').tap(); await sleep(2500);
  const said = await inSheet(t);
  ok(/video changed while you were writing/.test(said) && row(t, 'rs1').video_status === 'Client Approval', `asked first, nothing sent yet (${row(t, 'rs1').video_status} | ${said})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(newcuttwice);

// The title was approved, then the team took it back while a change was asked on the video: Undo speaks of the title.
async function undotitle(browser, origin) {
  const t = await open(browser, origin, Object.assign({}, theirPhone, { nativeReceipts: true, project: true, linkSecondVideo: true, realRules: true }));
  Object.assign(t.state.cards.find(c => c.id === 'rs1'), { platforms: 'youtube', title_status: 'Client Approval', youtube_title: 'A slow walk through the shop', title_tweaks: '[]', video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved', status: 'Client Approval' });
  t.page.setDefaultTimeout(10000);
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }) + '&phone=next', { waitUntil: 'domcontentloaded' });
  await t.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(1200);
  await watchOn(t, 'rs1');
  await press(t, '[data-r=yes]'); await settles(() => row(t, 'rs1').title_status === 'Approved'); await sleep(1200);
  Object.assign(row(t, 'rs1'), { title_status: 'In Progress', video_status: 'Tweaks Needed', status: 'Tweaks Needed', updated_at: new Date().toISOString() });
  // The practice server sends every column whatever is asked; the real one does not, so what is asked is looked at too.
  const asked = [];
  t.page.on('request', q => { if (/rest\/v1\/calendar_posts\?/.test(q.url())) asked.push(new URL(q.url()).searchParams.get('select') || ''); });
  await t.page.locator('.sv-toast button', { hasText: 'Undo' }).tap(); await sleep(4500);
  const said = await toasts(t), why = asked.filter(x => ['status', 'video_status', 'graphic_status', 'caption_status'].every(k => x.split(',').includes(k)) && !/client_|_status_at/.test(x));
  ok(why.some(x => /(^|,)title_status(,|$)/.test(x)), `the title's own status is asked for (${why.join(' ; ')})`);
  ok(/working on the title again/.test(said) && !/asked on the title/.test(said), `it says what became of the title (${said})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(undotitle);

// Removed by the other person, and this phone has already read that: Send does not post the words as a message instead.
async function removedknown(browser, origin) {
  const [a, b] = await twoPhones(browser, origin);
  await watchOn(a, 'rs1'); await watchOn(b, 'rs1');
  await press(a, '[data-r=no]'); await sleep(900);
  await a.page.locator('.svp-askc textarea').fill('Louder music, please.');
  await removeOn(b); await settles(() => row(a, 'rs1').video_status === 'N/A'); await sleep(2500);
  await readAgain(a.page, 'client'); await sleep(1800);
  await a.page.locator('.svp-askc .svp-main1').tap(); await sleep(3500);
  const said = await inSheet(a);
  ok(signs(a, 'rs1') === 'N/A/N/A/N/A' && !/Louder music/.test(JSON.stringify(row(a, 'rs1'))), `nothing of it is put on the removed post (${signs(a, 'rs1')})`);
  ok(/change was not sent/.test(said) && /taken off your calendar/.test(said) && /Louder music/.test(said), `told, with the words to take along (${said})`);
  ok(!a.errors.length && !b.errors.length, `no page errors (${a.errors} ${b.errors})`);
  await a.ctx.close(); await b.ctx.close();
}
MORE.push(removedknown);

// Held without internet, and removed by the other person before it could go: not sent, and the team is not blamed.
async function removedheld(browser, origin) {
  const t = await client(browser, origin);
  await watchOn(t, 'rs1');
  await press(t, '[data-r=no]'); await sleep(900);
  await t.page.locator('.svp-askc textarea').fill('Louder music, please.');
  await t.ctx.setOffline(true); t.state.writeOffline = true; await sleep(600);
  await t.page.locator('.svp-askc .svp-main1').tap(); await sleep(1500);
  const at = new Date().toISOString();
  Object.assign(row(t, 'rs1'), { video_status: 'N/A', graphic_status: 'N/A', caption_status: 'N/A', updated_at: at });
  t.state.writeOffline = false; await t.ctx.setOffline(false); await sleep(6000);
  const said = await t.page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  ok(signs(t, 'rs1') === 'N/A/N/A/N/A' && !/Louder music/.test(JSON.stringify(row(t, 'rs1'))), `it does not bring the post back (${signs(t, 'rs1')})`);
  ok(/taken off your calendar, so your change was not sent/.test(said) && /Louder music/.test(said) && !/Your team took/.test(said), `told plainly, with the words (${(said.match(/.{0,60}taken off.{0,120}/) || [said.slice(-200)])[0]})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(removedheld);

/* ---- the one question after a message (as the computer page: a message is held and the page asks; none is yes) ---- */
const wqNotes = (t, part, words, id = 'rs1') => {
  const c = row(t, id); let l = []; try { l = JSON.parse(c[part + '_tweaks'] || '[]'); } catch (e) {}
  return l.concat((part === 'video' ? c.comments : c[part + '_comments']) || []).filter(n => n.body === words);
};
const wqAsks = t => t.page.locator('#svp .svp-c-want, #svp .is-post .svp-rvwant').count();
const wqSay = async (t, words) => { await t.page.locator('#svp .svp-c-talk textarea').fill(words); await t.page.locator('#svp .svp-c-talk .svp-c-box .svp-main1').tap(); await sleep(700); };
const wqOpen = async t => { await opened(t, 'rs1'); await press(t, '[data-r=more]'); await sleep(700); await t.page.locator('#svp .svp-sheet [data-a=msg]').tap(); await sleep(1200); };
const wqChange = (t, part, words) => settles(() => row(t, 'rs1')[part + '_status'] === 'Tweaks Needed' && wqNotes(t, part, words).some(n => n.is_tweak), 12000);
const wqComment = (t, part, words) => settles(() => wqNotes(t, part, words).some(n => !n.is_tweak), 12000);
const wqLater = t => t.page.evaluate(() => { const real = Date.now.bind(Date); Date.now = () => real() + 61000; });
async function wantq(browser, origin) {
  const run = async (name, fn) => {
    const t = await client(browser, origin);
    try { await fn(t); ok(!t.errors.length, `${name}: no page errors (${t.errors})`); } finally { await t.ctx.close(); }
  };
  await run('no', async t => {
    await wqOpen(t); await wqSay(t, 'Love it');
    const q = await t.page.locator('#svp .svp-c-want').innerText().catch(() => '');
    ok(/Should we change the video\?/.test(q) && /No, just a comment/.test(q) && /Yes, change it/.test(q), `a message asks what it is (${q.replace(/\s+/g, ' ')})`);
    ok(/Love it/.test(await flat(t, '#svp .svp-c-says')), 'and stands in the conversation at once');
    ok(!wqNotes(t, 'video', 'Love it').length && row(t, 'rs1').video_status === 'Client Approval', 'nothing is sent while it is open');
    await t.page.locator('#svp .svp-c-want [data-want=no]').tap();
    ok(await wqComment(t, 'video', 'Love it') && row(t, 'rs1').video_status === 'Client Approval', 'No: a comment, the video still waits for them');
    await sleep(900);
    ok(!await wqAsks(t) && wqNotes(t, 'video', 'Love it').length === 1, 'the question is gone and the words are there once');
  });
  await run('yes', async t => {
    await wqOpen(t); await wqSay(t, 'Make it shorter');
    await t.page.locator('#svp .svp-c-want [data-want=yes]').tap();
    ok(await wqChange(t, 'video', 'Make it shorter'), `Yes: a change on the video (${signs(t, 'rs1')})`);
    ok(!await wqAsks(t), 'and the question is gone');
  });
  await run('no answer', async t => {
    await wqOpen(t); await wqSay(t, 'First thing'); await wqSay(t, 'Second thing');
    ok(await wqAsks(t) === 1 && row(t, 'rs1').video_status === 'Client Approval', 'two messages, one question, nothing sent');
    await wqLater(t);
    const both = 'First thing\n\nSecond thing';
    ok(await wqChange(t, 'video', both), `a minute with no answer: a change request with both (${signs(t, 'rs1')})`);
  });
  await run('the list', async t => {
    await wqOpen(t); await wqSay(t, 'Use the other song');
    await t.page.evaluate(() => history.back()); await sleep(900);
    const q = await flat(t, CARD + '.svp-rvwant');
    ok(/Should we change the video\?/.test(q) && row(t, 'rs1').video_status === 'Client Approval', `back on the post it is still asked there (${q})`);
    await home(t);
    ok(await wqChange(t, 'video', 'Use the other song'), `gone to the list with no answer: a change request (${signs(t, 'rs1')})`);
  });
  await run('no on the post', async t => {
    await wqOpen(t); await wqSay(t, 'Nice one');
    await t.page.evaluate(() => history.back()); await sleep(900);
    await press(t, '[data-r=wantno]');
    ok(/gets it as a comment/.test(await toasts(t)), `No on the post says what happens to the words (${await toasts(t)})`);
    ok(await wqComment(t, 'video', 'Nice one') && row(t, 'rs1').video_status === 'Client Approval', 'No on the post: a comment');
    await sleep(900);
    ok(!await wqAsks(t), 'and the question is gone from the post');
  });
  await run('approve', async t => {
    await opened(t, 'rs1'); await watched(t);
    await press(t, '[data-r=more]'); await sleep(700); await t.page.locator('#svp .svp-sheet [data-a=msg]').tap(); await sleep(1200);
    await wqSay(t, 'Great work');
    await t.page.evaluate(() => history.back()); await sleep(900);
    await press(t, '[data-r=yes]');
    ok(await settles(() => signs(t, 'rs1') === 'Approved/Approved/Approved', 10000) && await wqComment(t, 'video', 'Great work'), `Approve: approved, and the message was a comment (${signs(t, 'rs1')})`);
    await sleep(1500);
    ok(row(t, 'rs1').video_status === 'Approved' && !wqNotes(t, 'video', 'Great work').some(n => n.is_tweak), 'and it stays approved');
    await press(t, '[data-r=more]').catch(() => {}); await sleep(700);
  });
  await run('named', async t => {
    await wqOpen(t); await wqSay(t, 'The caption needs a stronger start');
    ok(/Should we change the caption\?/.test(await flat(t, '#svp .svp-c-want')), `words that name the caption ask about it (${await flat(t, '#svp .svp-c-want')})`);
    await t.page.locator('#svp .svp-c-want [data-want=yes]').tap();
    ok(await wqChange(t, 'caption', 'The caption needs a stronger start') && row(t, 'rs1').video_status === 'Client Approval', `and Yes changes that alone (${signs(t, 'rs1')})`);
  });
  await run('another app', async t => {
    await wqOpen(t); await wqSay(t, 'Cut the end');
    await t.page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { get: () => 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    ok(await wqChange(t, 'video', 'Cut the end'), `swapped for another app with no answer: a change request (${signs(t, 'rs1')})`);
  });
  await run('closed', async t => {
    await wqOpen(t); await wqSay(t, 'Brighter please');
    await t.page.reload({ waitUntil: 'domcontentloaded' });
    ok(await settles(() => row(t, 'rs1').video_status === 'Tweaks Needed' && wqNotes(t, 'video', 'Brighter please').some(n => n.is_tweak), 30000), `closed with no answer: a change request on the next visit (${signs(t, 'rs1')} | ${await toasts(t)})`);
    await sleep(2000);
    ok(wqNotes(t, 'video', 'Brighter please').length === 1 && !/not sent/i.test(await toasts(t)), `once, and nothing says it failed (${wqNotes(t, 'video', 'Brighter please').length} | ${await toasts(t)})`);
  });
  await run('a new cut', async t => {
    await wqOpen(t); await wqSay(t, 'Too dark');
    Object.assign(row(t, 'rs1'), { asset_url: origin + '/film-second.mp4', updated_at: new Date(Date.now() + 1000).toISOString() });
    await t.page.evaluate(() => loadCalendarPosts({ background: true, skipCache: true })); await sleep(2500);
    await t.page.locator('#svp .svp-c-want [data-want=yes]').tap();
    ok(await wqComment(t, 'video', 'Too dark') && row(t, 'rs1').video_status === 'Client Approval', `the video was replaced meanwhile: a comment, not a change (${signs(t, 'rs1')} | ${await toasts(t)})`);
  });
  await run('held, then removed', async t => {
    await wqOpen(t); await wqSay(t, 'Please do not post this one');
    archive(t, 'rs1');
    await readAgain(t.page, 'client'); await sleep(3000);
    await t.page.evaluate(() => history.back()); await sleep(1200);
    await settles(() => false, 4000);
    const said = await sheetSays(t);
    ok(/was not sent/.test(said) && said.includes('Please do not post this one'), `a removed post: the held words are handed back (${said})`);
    ok(!await wqAsks(t), 'and nothing is still asked');
  });
  await run('approve before watching', async t => {
    await opened(t, 'rs1');
    await press(t, '[data-r=more]'); await sleep(700); await t.page.locator('#svp .svp-sheet [data-a=msg]').tap(); await sleep(1200);
    await wqSay(t, 'Love it');
    await t.page.evaluate(() => history.back()); await sleep(900);
    await press(t, '[data-r=yes]'); await sleep(900);
    ok(signs(t, 'rs1') === 'Client Approval/Client Approval/Client Approval', `Approve first asks them to watch (${signs(t, 'rs1')})`);
    await wqLater(t); await sleep(3000);
    ok(await wqComment(t, 'video', 'Love it') && row(t, 'rs1').video_status === 'Client Approval' && !await wqAsks(t), `and the message was a comment from that press on (${signs(t, 'rs1')})`);
  });
  await run('two parts', async t => {
    await wqOpen(t); await wqSay(t, 'Make the intro shorter'); await wqSay(t, 'Love the cover');
    const both = await flat(t, '#svp .svp-c-says');
    ok(await wqAsks(t) === 2 && /change the video\?/.test(both) && /change the cover\?/.test(both), `a message about another part gets its own question (${both})`);
    ok(signs(t, 'rs1') === 'Client Approval/Client Approval/Client Approval' && !wqNotes(t, 'video', 'Make the intro shorter').length, `and the first is not taken as a yes (${signs(t, 'rs1')})`);
    await t.page.locator('#svp .svp-c-want [data-want=no][data-part=graphic]').tap();
    ok(await wqComment(t, 'graphic', 'Love the cover') && await t.page.locator('#svp .svp-c-want').count() === 1, 'No on the cover: a comment on the cover, and the video is still asked');
    await sleep(1000);
    await t.page.locator('#svp .svp-c-want [data-want=yes][data-part=video]').tap();
    ok(await wqChange(t, 'video', 'Make the intro shorter') && row(t, 'rs1').graphic_status === 'Client Approval', `Yes on the video changes that alone (${signs(t, 'rs1')})`);
  });
  await run('a double tap', async t => {
    await wqOpen(t); await wqSay(t, 'Make the intro shorter'); await wqSay(t, 'Love the cover');
    await t.page.evaluate(() => history.back()); await sleep(1500);
    const no = t.page.locator(CARD + '[data-r=wantno]');
    await no.tap(); await no.tap(); await sleep(1500);
    ok(await wqComment(t, 'video', 'Make the intro shorter') && await no.count() === 1 && !wqNotes(t, 'graphic', 'Love the cover').length, `a double tap answers one question, not the next (${await flat(t, CARD + '.svp-rvwant')})`);
  });
  await run('two, left unanswered', async t => {
    await wqOpen(t); await wqSay(t, 'Make the intro shorter'); await wqSay(t, 'The caption has a typo');
    await t.page.evaluate(() => history.back()); await sleep(900); await t.page.evaluate(() => history.back()); await sleep(900);
    ok(await wqChange(t, 'video', 'Make the intro shorter') && await wqChange(t, 'caption', 'The caption has a typo'), `left on both: both are changes (${signs(t, 'rs1')} | ${await toasts(t)})`);
    ok(row(t, 'rs1').graphic_status === 'Client Approval', 'and the cover still waits');
  });
  await run('removed by them', async t => {
    await wqOpen(t); await wqSay(t, 'The offer has ended');
    await t.page.evaluate(() => history.back()); await sleep(900);
    await press(t, '[data-r=more]'); await sleep(700); await t.page.locator('#svp .svp-sheet [data-a=scrap]').tap(); await sleep(1500);
    await t.page.getByRole('button', { name: /^Yes/ }).last().tap(); await sleep(2500);
    ok(await wqComment(t, 'video', 'The offer has ended') && !/was not sent/.test(await sheetSays(t)), `removing the post sends what they said first (${await sheetSays(t)})`);
  });
  await run('no, on a kept copy', async t => {
    await wqOpen(t); await wqSay(t, 'Just saying hi');
    await t.page.evaluate(() => { calState.fromCache = true; });
    await t.page.locator('#svp .svp-c-want [data-want=no]').tap();
    ok(await wqComment(t, 'video', 'Just saying hi') && !await wqAsks(t), 'No works while the posts are still the kept copy');
    await t.page.evaluate(() => { calState.fromCache = false; });
  });
  await run('rewriting the caption', async t => {
    await wqOpen(t); await wqSay(t, 'The caption needs the new date');
    await t.page.evaluate(() => history.back()); await sleep(900);
    await t.page.locator(CARD + '.svp-c-pen').tap(); await sleep(900);
    await t.page.locator('.svp-write textarea').fill('Doors open on the ninth.');
    await t.page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { get: () => 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    await sleep(2500);
    ok(row(t, 'rs1').caption_status === 'Client Approval', `swapping apps mid rewrite changes nothing (${signs(t, 'rs1')})`);
    await t.page.evaluate(() => Object.defineProperty(document, 'visibilityState', { get: () => 'visible', configurable: true }));
    await t.page.locator('.svp-write .svp-main1').tap();
    ok(await settles(() => row(t, 'rs1').caption_status === 'Approved' && row(t, 'rs1').caption === 'Doors open on the ninth.', 12000) && await wqComment(t, 'caption', 'The caption needs the new date'), `and saving it approves the rewrite (${signs(t, 'rs1')} | ${await toasts(t)})`);
  });
  await run('then a change', async t => {
    await wqOpen(t); await wqSay(t, 'The music is too loud');
    await t.page.evaluate(() => history.back()); await sleep(900);
    await press(t, '[data-r=no]'); await sleep(900);
    await t.page.locator('.svp-askc [data-about=video]').tap().catch(() => {});
    await t.page.locator('.svp-askc textarea').fill('Also cut the end.'); await t.page.locator('.svp-askc .svp-main1').tap();
    const both = 'The music is too loud\n\nAlso cut the end.';
    ok(await wqChange(t, 'video', both), `Ask for a change takes what was said with it (${signs(t, 'rs1')} | ${await toasts(t)})`);
    ok(!wqNotes(t, 'video', 'The music is too loud').length, 'once, in the change');
  });
  await run('a new cut, same link', async t => {
    await wqOpen(t); await wqSay(t, 'Too slow');
    Object.assign(row(t, 'rs1'), { video_status_at: new Date(Date.now() + 1000).toISOString(), updated_at: new Date(Date.now() + 1000).toISOString() });
    await t.page.evaluate(() => loadCalendarPosts({ background: true, skipCache: true })); await sleep(2500);
    await t.page.locator('#svp .svp-c-want [data-want=yes]').tap();
    ok(await wqComment(t, 'video', 'Too slow') && row(t, 'rs1').video_status === 'Client Approval', `a new cut under the same link: a comment (${signs(t, 'rs1')})`);
  });
}
MORE.push(wantq);

/* A held approval, a half-sent one, and what changes behind an open box (a review, 1 Jan 2027). */
async function behind(browser, origin) {
  const run = async (name, fn, change) => {
    const t = await client(browser, origin, change);
    try { await fn(t); ok(!t.errors.length, `${name}: no page errors (${t.errors})`); } finally { await t.ctx.close(); }
  };
  const box = t => t.page.locator('.svp-askc textarea'), send = t => t.page.locator('.svp-askc .svp-main1').tap();
  // Only the saves that name the video or the cover fail: the caption's approval gets through.
  const onlyCaption = async t => {
    let off = true;
    await t.page.route(/\/functions\/v1\/(calendar-upsert|calendar-card-write|production-write)$/, route => off && /video|graphic/.test(route.request().postData() || '') ? route.abort('internetdisconnected') : route.fallback());
    return () => { off = false; };
  };
  await run('half approved, then Undo', async t => {
    await watch(t, 'rs1'); await onlyCaption(t);
    await press(t, '[data-r=yes]');
    await settles(() => row(t, 'rs1').caption_status === 'Approved'); await sleep(2500);
    ok(signs(t, 'rs1') === 'Client Approval/Client Approval/Approved', `only the caption got through (${signs(t, 'rs1')})`);
    await t.page.locator('.sv-toast button', { hasText: 'Undo' }).tap();
    await settles(() => row(t, 'rs1').caption_status === 'Client Approval'); await sleep(900);
    const said = await toasts(t);
    ok(/caption is not approved any more.*video and cover is still being sent/i.test(said), `Undo says what still goes (${said})`);
  });
  await run('a change over a held approval', async t => {
    await watch(t, 'rs1');
    t.state.writeOffline = true;
    await press(t, '[data-r=yes]'); await sleep(3000);
    // The screen has moved on. Back to that post the way a client would: the calendar, its day.
    await t.page.locator('#svp .svp-rv.is-post > .svp-rb').tap(); await sleep(1200);
    await t.page.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(1500);
    await t.page.locator('#svp .svp-c-days button[data-day="2026-10-23"]').tap(); await sleep(800);
    await t.page.locator('#svp .svp-c-row[data-id=rs1]').tap(); await sleep(1800);
    await press(t, '[data-r=no]'); await sleep(900);
    await t.page.locator('.svp-askc [data-about=video]').tap().catch(() => {});
    const says = await flat(t, '.svp-askc .svp-ask p');
    ok(/has not reached your team yet/.test(says), `the box says the approval has not gone (${says})`);
    await box(t).fill('Cut the first two seconds.'); await send(t); await sleep(1500);
    t.state.writeOffline = false; await t.page.evaluate(() => dispatchEvent(new Event('online')));
    await settles(() => signs(t, 'rs1') === 'Tweaks Needed/Approved/Approved', 30000);
    ok(signs(t, 'rs1') === 'Tweaks Needed/Approved/Approved' && wqNotes(t, 'video', 'Cut the first two seconds.').some(n => n.is_tweak), `the change goes in place of the video's approval (${signs(t, 'rs1')} | ${await toasts(t)})`);
  });
  await run('a change while a retry is starting', async t => {
    await watch(t, 'rs1');
    t.state.writeOffline = true;
    await press(t, '[data-r=yes]'); await sleep(2500);
    await t.page.locator('#svp .svp-rv.is-post > .svp-rb').tap(); await sleep(1200);
    await t.page.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(1500);
    await t.page.locator('#svp .svp-c-days button[data-day="2026-10-23"]').tap(); await sleep(800);
    await t.page.locator('#svp .svp-c-row[data-id=rs1]').tap(); await sleep(1800);
    await press(t, '[data-r=no]'); await sleep(900);
    await t.page.locator('.svp-askc [data-about=video]').tap().catch(() => {});
    await box(t).fill('Cut the first two seconds.');
    await sleep(4000);      // past the queue's own first retries, so the next one is the one started here
    // A retry reads the card before it sends. The first of those reads is slow here: the change is sent while the retry
    // waits on it at the caption, and the video's turn comes after the change has failed once and the saves work again.
    let first = true;
    await t.page.route(/\/rest\/v1\/calendar_posts\?.*id=eq\.rs1/, async route => { if (first) { first = false; await sleep(8000); } await route.fallback().catch(() => {}); });
    await t.page.evaluate(() => dispatchEvent(new Event('online'))); await sleep(500);
    await send(t); await sleep(1500);
    t.state.writeOffline = false; await sleep(14000);
    slow = false; await sleep(3500);      // the reads already waiting come through
    await t.page.evaluate(() => dispatchEvent(new Event('online')));
    await settles(() => signs(t, 'rs1') === 'Tweaks Needed/Approved/Approved', 40000);
    ok(signs(t, 'rs1') === 'Tweaks Needed/Approved/Approved' && wqNotes(t, 'video', 'Cut the first two seconds.').some(n => n.is_tweak), `the withdrawn approval is not sent by a retry already under way (${signs(t, 'rs1')})`);
  });
  await run('the text beside the caption', async t => {
    await watch(t, 'rs1');
    await t.page.locator(CARD + '.svp-c-pen').tap(); await sleep(900);
    await t.page.locator('.svp-write textarea').fill('Doors open on the ninth.');
    Object.assign(row(t, 'rs1'), { cta: 'Call us today.', updated_at: new Date(Date.now() + 2000).toISOString() });
    await readAgain(t.page, 'client'); await sleep(2000);
    await t.page.locator('.svp-write .svp-main1').tap(); await sleep(2500);
    ok(/changed the text beside the caption/.test(await sheetSays(t)) && row(t, 'rs1').caption_status === 'Client Approval' && row(t, 'rs1').caption !== 'Doors open on the ninth.', `a new call to action is not approved unseen (${signs(t, 'rs1')} | ${await sheetSays(t)})`);
  }, cards => Object.assign(cards[0], { cta: 'Book a visit.' }));
  await run('removed under the box', async t => {
    await opened(t, 'rs1'); await press(t, '[data-r=no]'); await sleep(900);
    await box(t).fill('Please make the music softer.');
    archive(t, 'rs1'); await readAgain(t.page, 'client'); await sleep(2500);
    await send(t); await sleep(3000);
    const said = await sheetSays(t);
    ok(/was not sent/.test(said) && said.includes('Please make the music softer.') && /Copy/.test(said), `the typed words are handed back (${said})`);
  });
  await run('a new cut under the box', async t => {
    await opened(t, 'rs1'); await press(t, '[data-r=no]'); await sleep(900);
    await t.page.locator('.svp-askc [data-about=video]').tap().catch(() => {});
    await box(t).fill('Cut the first two seconds.');
    Object.assign(row(t, 'rs1'), { video_status_at: new Date(Date.now() + 1000).toISOString(), updated_at: new Date(Date.now() + 1000).toISOString() });
    await readAgain(t.page, 'client'); await sleep(2500);
    await send(t); await sleep(2000);
    ok(/changed while you were writing/.test(await sheetSays(t)) && row(t, 'rs1').video_status === 'Client Approval', `a new cut under the same link is said first (${await sheetSays(t)})`);
  });
}
MORE.push(behind);

// A post that waits keeps a picture of what they may see: pictures kept in the video's field with no cover of their own, and
// a video whose cover was sent for changes (its own picture, never the old cover). What is with the team still shows nothing.
async function waitingpicture(browser, origin) {
  const folder = 'https://drive.google.com/drive/folders/FOLDERONE_abcdefgh123', clip = 'https://drive.google.com/file/d/VIDEOFILE_abcdefgh12345/view';
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const picture = require('fs').readFileSync(require('path').join(__dirname, 'fixtures', 'frameio-viewer-poster-vertical.png'));
  const asked = JSON.stringify([{ id: 'g1', parent_id: '', author: 'You', role: 'client', audience: 'client', is_tweak: true, body: 'A brighter picture.', created_at: '2026-10-12T17:00:00.000Z', updated_at: '2026-10-12T17:00:00.000Z', done: false }]);
  const posts = { thumbnail_url: '', asset_url: folder, video_deliverable_id: '', video_tweaks: '[]' }, sent = { graphic_status: 'Tweaks Needed', graphic_tweaks: asked };
  const look = async (collab, change, post) => {
    const t = await open(browser, origin, { stage: 'client', linkedParts: true, collab, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
    Object.assign(t.state.cards[0], change);
    await t.page.route(/thumbnail-folder-resolve/, r => { const ids = [1, 2, 3].map(i => 'AAAAAAAAAAAAAAAA' + i);
      return r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: cors }) : r.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify({ ok: true, state: 'ok', count: 3, first_file_id: ids[0], file_ids: ids }) }); });
    await t.page.route(/drive\.google\.com\/thumbnail|googleusercontent\.com/, r => r.fulfill({ headers: cors, contentType: 'image/png', body: picture }));
    await t.page.addInitScript(() => { localStorage.setItem('sv-phone-ui', 'new'); localStorage.setItem('sv-client-next', '1'); });
    t.page.setDefaultTimeout(10000);
    await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
    await t.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(2000);
    // The picture's place: the file it shows (its name only), and the words in it.
    const at = sel => t.page.evaluate(q => { const b = document.querySelector(q); return b ? (/AAAAAAAAAAAAAAAA1|VIDEOFILE|poster-[lp]/.exec(b.querySelector('img')?.src || '')?.[0] || '') + '|' + b.textContent.trim() : 'no place'; }, sel);
    const got = { home: await at('#svp .svp-c-card[data-id="rs1"] .svp-pic') };
    if (post) {
      await opened(t, 'rs1'); await sleep(900); got.post = await at(CARD + '.svp-pic');
      if (post.offered) post.offered.push({ slides: await t.page.locator(CARD + '.svp-slides img').count(), ...await seen(t) });
      await t.page.locator('#svp .svp-rv.is-post > .svp-rb').tap(); await sleep(1200);
    }
    await t.page.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(1500);
    got.day = await at('#svp .svp-c-days button[data-day="2026-10-23"] .svp-pic');
    got.row = await at('#svp .svp-c-rows .svp-c-row[data-id="rs1"] .svp-pic');
    if (post?.offered) {                 // and the same post opened from the calendar offers the same
      await t.page.locator('#svp .svp-c-rows .svp-c-row[data-id="rs1"]').tap(); await sleep(2000);
      post.offered.push({ slides: await t.page.locator(CARD + '.svp-slides img').count(), ...await seen(t) });
    }
    ok(!t.errors.length, `no page errors (${t.errors})`);
    await t.ctx.close();
    return got;
  };
  const all = (g, want) => Object.values(g).every(want);
  for (const [collab, video] of [[true, 'N/A'], [false, 'In Progress']]) {
    const g = await look(collab, { ...posts, video_status: video }, true);
    ok(all(g, x => x === 'AAAAAAAAAAAAAAAA1|'), `several pictures and no cover (video ${video}): the first of them is on every screen (${JSON.stringify(g)})`);
  }
  for (const collab of [true, false]) {
    const g = await look(collab, { ...sent, asset_url: clip });
    ok(all(g, x => x === 'VIDEOFILE|'), `cover sent for changes, video waiting: the video's own picture, not the old cover (collab ${collab}: ${JSON.stringify(g)})`);
    // A Frame.io link has no still to draw: nothing of the old cover, and it is not called unfinished.
    const f = await look(collab, sent, true);
    ok(all(f, x => x !== 'no place' && !/poster|In production/.test(x)), `the same with a Frame.io video: no old cover and not "In production" (collab ${collab}: ${JSON.stringify(f)})`);
  }
  const both = await look(true, { ...sent, asset_url: clip, video_status: 'In Progress' });
  ok(all(both, x => !/VIDEOFILE|poster/.test(x)), `a video still with the team shows nothing of itself (${JSON.stringify(both)})`);
  const back = await look(true, { ...sent, ...posts, video_status: 'N/A' });
  ok(all(back, x => !/AAAA|poster/.test(x)), `pictures sent for changes are not shown (${JSON.stringify(back)})`);
  // The same with the video part still waiting: the pictures in the video's field are the ones they sent back, not a video
  // to approve. In Progress is the team making the change.
  for (const [collab, graphic] of [[true, 'Tweaks Needed'], [false, 'Tweaks Needed'], [true, 'In Progress']]) {
    const post = { offered: [] };
    const g = await look(collab, { ...sent, ...posts, graphic_status: graphic, video_status: 'Client Approval' }, post), m = post.offered[0];
    ok(all(g, x => !/AAAA|poster/.test(x)) && !m.slides, `pictures sent back (${graphic}, collab ${collab}) are not shown while the video part waits (${JSON.stringify(g)}, ${m.slides} slides)`);
    ok(m.buttons === 'Ask for a change/Approve the caption', `and they are not offered to approve as the video (${m.buttons} | ${m.say})`);
    const c = post.offered[1];
    ok(!c.slides && c.buttons === 'Ask for a change/Approve the caption', `nor when the post is opened from the calendar (${graphic}: ${c.buttons}, ${c.slides} slides)`);
  }
  // What the empty box says, and no play button where there is no video to play.
  const card = async change => {
    const t = await client(browser, origin, cards => { Object.assign(cards[0], change); collab(cards); });
    const got = await t.page.evaluate(() => { const c = document.querySelector('#svp .svp-c-card[data-id="rs1"]'); return { box: c.querySelector('.svp-pic').textContent.trim(), play: !!c.querySelector('.svp-play'), button: c.querySelector('.svp-main1')?.textContent.trim() }; });
    await t.ctx.close();
    return got;
  };
  const words = await card({ video_status: 'N/A', graphic_status: 'N/A', asset_url: '', thumbnail_url: '' });
  ok(words.box === 'Words only' && !words.play && words.button === 'Look and approve', `a post of words only says so (${JSON.stringify(words)})`);
  const changing = await card({ ...sent, asset_url: 'https://f.io/abcdefgh', video_status: 'Client Approval', thumbnail_url: '' });
  ok(changing.box === 'Your team is changing it', `a picture they asked to have changed says so, not "No picture yet" (${JSON.stringify(changing)})`);
  const stills = await card({ ...posts, video_status: 'Client Approval', graphic_status: 'N/A' });
  ok(!stills.play && stills.button === 'Look and approve', `pictures waiting in the video's field have no play button and say "Look" (${JSON.stringify(stills)})`);
  // With no picture part, or one nothing was ever asked of, the pictures in the video's field are what waits.
  for (const graphic of ['N/A', 'In Progress']) {
    const post = { offered: [] };
    const g = await look(true, { ...posts, graphic_status: graphic, video_status: 'Client Approval' }, post), m = post.offered[0];
    ok(g.home === 'AAAAAAAAAAAAAAAA1|' && g.row === 'AAAAAAAAAAAAAAAA1|' && m.slides === 3 && /Approve the video and caption/.test(m.buttons), `pictures waiting as the video are shown (picture part ${graphic}: ${JSON.stringify(g)}, ${m.slides} slides, ${m.buttons})`);
  }
}
MORE.push(waitingpicture);

// A picture that arrives late (the first try failed) turns "Approve the caption" into "Approve the picture and caption":
// a press that was on its way to the first must not count for the second.
async function latepicture(browser, origin) {
  let lets = false;
  const picture = require('fs').readFileSync(require('path').join(__dirname, 'fixtures', 'frameio-viewer-poster-vertical.png'));
  const cors = { 'access-control-allow-origin': '*' };
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  Object.assign(t.state.cards[0], { video_status: 'N/A', video_deliverable_id: '', asset_url: '', thumbnail_url: 'https://drive.google.com/file/d/COVERFILE_abcdefgh12345/view' });
  await t.page.route(/COVERFILE/, r => lets ? r.fulfill({ headers: cors, contentType: 'image/png', body: picture }) : r.abort());
  await t.page.addInitScript(() => { localStorage.setItem('sv-phone-ui', 'new'); localStorage.setItem('sv-client-next', '1'); });
  t.page.setDefaultTimeout(10000);
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
  await t.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(1500);
  await opened(t, 'rs1');
  const button = CARD + '[data-r=yes]';
  await t.page.waitForFunction(q => /^Approve the caption$/.test(document.querySelector(q)?.textContent.trim() || ''), button, { timeout: 15000 });
  lets = true;
  await t.page.waitForFunction(q => /picture/i.test(document.querySelector(q)?.textContent || ''), button, { timeout: 20000 });
  await t.page.locator(button).tap({ force: true }); await sleep(2500);
  ok(row(t, 'rs1').graphic_status === 'Client Approval' && row(t, 'rs1').caption_status === 'Client Approval', `a press as the picture arrives approves nothing (${signs(t, 'rs1')})`);
  await sleep(1200); await t.page.locator(button).tap(); await settles(() => row(t, 'rs1').graphic_status === 'Approved', 10000);
  ok(row(t, 'rs1').graphic_status === 'Approved' && !t.errors.length, `a press after that does (${signs(t, 'rs1')}; ${t.errors})`);
  await t.ctx.close();
}
MORE.push(latepicture);

// The same for one picture among several: it did not open, comes back by itself, and Approve changes what it covers.
async function lateslide(browser, origin) {
  let lets = false;
  const picture = require('fs').readFileSync(require('path').join(__dirname, 'fixtures', 'frameio-viewer-poster-vertical.png'));
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, ids = [1, 2, 3].map(i => 'AAAAAAAAAAAAAAAA' + i);
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  Object.assign(t.state.cards[0], { video_status: 'N/A', video_deliverable_id: '', asset_url: '', thumbnail_url: 'https://drive.google.com/drive/folders/FOLDERONE_abcdefgh123' });
  await t.page.route(/thumbnail-folder-resolve/, r => r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: cors })
    : r.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify({ ok: true, state: 'ok', count: 3, first_file_id: ids[0], file_ids: ids }) }));
  await t.page.route(/drive\.google\.com\/thumbnail|googleusercontent\.com/, r => !lets && r.request().url().includes(ids[2]) ? r.abort() : r.fulfill({ headers: cors, contentType: 'image/png', body: picture }));
  await t.page.addInitScript(() => { localStorage.setItem('sv-phone-ui', 'new'); localStorage.setItem('sv-client-next', '1'); });
  t.page.setDefaultTimeout(10000);
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
  await t.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(1500);
  await opened(t, 'rs1');
  for (const i of [1, 2]) { await t.page.evaluate(([q, n]) => { const b = document.querySelector(q + '.svp-slides'); b.scrollTo({ left: n * b.clientWidth, behavior: 'instant' }); }, [CARD, i]); await sleep(1200); }
  const button = CARD + '[data-r=yes]';
  await t.page.waitForFunction(q => /^Approve the caption$/.test(document.querySelector(q)?.textContent.trim() || ''), button, { timeout: 15000 });
  lets = true;
  await t.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await t.page.waitForFunction(q => /carousel|picture/i.test(document.querySelector(q)?.textContent || ''), button, { timeout: 20000, polling: 20 });
  await t.page.locator(button).tap({ force: true }); await sleep(2500);
  ok(row(t, 'rs1').graphic_status === 'Client Approval' && row(t, 'rs1').caption_status === 'Client Approval' && !t.errors.length, `a press as one of several pictures arrives approves nothing (${signs(t, 'rs1')}; ${t.errors})`);
  await t.ctx.close();
}
MORE.push(lateslide);

// A change to the picture asked without internet is kept on the phone: the empty box says they asked, not that there is none.
async function askedpicture(browser, origin) {
  const picture = require('fs').readFileSync(require('path').join(__dirname, 'fixtures', 'frameio-viewer-poster-vertical.png'));
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  Object.assign(t.state.cards[0], { video_status: 'N/A', video_deliverable_id: '', asset_url: '', thumbnail_url: 'https://drive.google.com/file/d/COVERFILE_abcdefgh12345/view' });
  await t.page.route(/COVERFILE/, r => r.fulfill({ headers: { 'access-control-allow-origin': '*' }, contentType: 'image/png', body: picture }));
  await t.page.addInitScript(() => { localStorage.setItem('sv-phone-ui', 'new'); localStorage.setItem('sv-client-next', '1'); });
  t.page.setDefaultTimeout(10000);
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
  await t.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(1500);
  await opened(t, 'rs1');
  t.state.writeOffline = true; await t.ctx.setOffline(true); await sleep(900);
  await press(t, '[data-r=no]'); await sleep(900);
  await t.page.locator('.svp-askc [data-about=graphic]').tap({ timeout: 2000 }).catch(() => {});
  await t.page.locator('.svp-askc textarea').fill('A brighter picture.'); await t.page.locator('.svp-askc .svp-main1').tap(); await sleep(3000);
  await t.page.locator('#svp .svp-rv.is-post > .svp-rb').tap(); await sleep(1500);
  const box = sel => t.page.evaluate(q => document.querySelector(q)?.textContent.trim(), sel);
  const home = await box('#svp .svp-c-card[data-id="rs1"] .svp-pic');
  await t.page.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(1500);
  await t.page.locator('#svp .svp-c-rows .svp-c-row[data-id="rs1"]').tap(); await sleep(2000);
  const post = await box(CARD + '.svp-pic');
  ok(row(t, 'rs1').graphic_status === 'Client Approval' && home === 'You asked for a change' && post === 'You asked for a change' && !t.errors.length, `the picture's place says they asked, not that there is none (${home} | ${post}; ${t.errors})`);
  await t.ctx.close();
}
MORE.push(askedpicture);

// The answer to the link check is cut off on the way: that is the line, not a bad link.
async function cutlink(browser, origin) {
  const t = await client(browser, origin);
  let cut = true;
  await t.page.route(/client-token-verify/, r => cut && r.request().method() !== 'OPTIONS' ? r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: '{"ok":true,"val' }) : r.fallback());
  await t.page.evaluate(() => { sessionStorage.clear(); localStorage.clear(); });
  await t.page.goto(t.link + '&phone=next', { waitUntil: 'domcontentloaded' }); await sleep(6000);
  const said = await allText(t);
  ok(/did not open/.test(said) && !/isn.t valid/.test(said) && await t.page.locator('[data-client-entry-state=retry]').count() === 1, `a half-arrived answer offers another try (${said.slice(0, 80)})`);
  cut = false;
  await t.page.locator('[data-client-entry-state=retry]').tap();
  await t.page.waitForSelector('#svp .svp-c-card, #svp .svp-rv.is-post', { timeout: 20000 }).catch(() => {});
  ok(await t.page.locator('#svp .svp-c-card, #svp .svp-rv.is-post').count() > 0, 'trying again opens the posts');
  await t.ctx.close();
}
MORE.push(cutlink);

// A refresh that failed with nothing waiting: the first screen does not say all is done, and Try again shows it is trying.
async function unchecked(browser, origin) {
  const t = await client(browser, origin, cards => cards.forEach(c => { ['video', 'graphic', 'caption'].forEach(k => { c[k + '_status'] = 'Approved'; }); c.status = 'Approved'; }), 'next', '#svp .svp-c-over b');
  await sleep(4000);
  let mode = 'fail', reads = 0;
  await t.page.route(/rest\/v1\/calendar_posts\?/, async r => { if (r.request().method() === 'OPTIONS') return r.fallback(); reads++; if (mode === 'fail') return r.abort('connectionfailed'); await sleep(6000); return r.fallback(); });
  Object.assign(t.state.cards[0], { video_status: 'Client Approval', graphic_status: 'Client Approval', caption_status: 'Client Approval', status: 'Client Approval', updated_at: new Date().toISOString() });
  const back = () => t.page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); });
  const hold = () => t.page.evaluate(() => (document.querySelector('#svp .svp-c-hold')?.innerText || '').replace(/\s+/g, ' '));
  for (let i = 0; i < 20 && !/Could not check/.test(await hold()); i++) { await back(); await sleep(1500); }
  const said = await hold();
  ok(/Could not check for new posts/.test(said) && !/Nothing needs you/.test(said), `a check that failed is said (${said.slice(0, 100)})`);
  mode = 'slow'; const n = reads, again = '#svp .svp-c-hold [data-c=again]';
  await t.page.locator(again).tap(); await sleep(700);
  const trying = await t.page.locator(again).innerText().catch(() => '');
  await t.page.locator(again).tap({ force: true, timeout: 1000 }).catch(() => {}); await sleep(700);
  ok(trying === 'Trying again' && reads - n === 1, `the button says it is trying, and a second tap does not start over (${trying}; ${reads - n} reads)`);
  await t.page.waitForSelector('#svp .svp-c-card[data-id="rs1"]', { timeout: 20000 }).catch(() => {});
  ok(await t.page.locator('#svp .svp-c-card[data-id="rs1"]').count() > 0 && !t.errors.length, `and the waiting post arrives (${t.errors})`);
  await t.ctx.close();
}
MORE.push(unchecked);

// On a weak line the extras after a good read can hang for ever: Try again still works the next time.
async function tryagain(browser, origin) {
  const t = await client(browser, origin);
  await t.ctx.close();
  const u = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  u.page.setDefaultTimeout(10000);
  await u.page.route(/supabase-js/, () => {});      // never answers
  await u.page.addInitScript(() => { localStorage.setItem('sv-phone-ui', 'new'); localStorage.setItem('sv-client-next', '1'); });
  await u.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
  await u.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(2000);
  await clientCalendar(u);
  let mode = 'fail', reads = 0;
  await u.page.route(/rest\/v1\/calendar_posts\?/, r => { if (r.request().method() === 'OPTIONS') return r.fallback(); reads++; return mode === 'fail' ? r.abort('connectionfailed') : r.fallback(); });
  const line = u.page.locator('#svp .svp-c-cal .svp-stale');
  const failNow = async () => { mode = 'fail'; for (let i = 0; i < 20 && !await line.isVisible(); i++) { await u.page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); }); await sleep(1500); } };
  await failNow(); mode = 'ok'; await line.tap(); await sleep(5000);
  await sleep(30000); await failNow();
  const text = await line.innerText(), n = reads; mode = 'ok';
  await line.tap({ force: true, timeout: 2000 }).catch(() => {}); await sleep(4000);
  ok(/Tap to try again/.test(text) && reads > n && !await line.isVisible(), `the second failure can be tried again (${text}; ${reads - n} reads)`);
  await u.ctx.close();
}
MORE.push(tryagain);

// The old list lies unseen under this page: it does not fetch the waiting pictures a second time.
async function oncepics(browser, origin) {
  const picture = require('fs').readFileSync(require('path').join(__dirname, 'fixtures', 'frameio-viewer-poster-vertical.png'));
  const cors = { 'access-control-allow-origin': '*' }, asked = [];
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  t.state.cards.forEach((c, i) => { c.thumbnail_url = 'https://drive.google.com/file/d/COVERFILE' + i + '_abcdefgh12345/view'; });
  await t.page.route(/drive\.google\.com\/thumbnail|googleusercontent\.com/, r => { asked.push(r.request().url()); return r.fulfill({ headers: cors, contentType: 'image/png', body: picture }); });
  await t.page.addInitScript(() => { localStorage.setItem('sv-phone-ui', 'new'); localStorage.setItem('sv-client-next', '1'); });
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
  await t.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(8000);
  ok(asked.length > 0 && !asked.some(u => /=w640\b|sz=w640\b/.test(u)) && !t.errors.length, `no picture is fetched for the list nobody sees (${asked.length} asked, ${asked.filter(u => /w640/.test(u)).length} for the old list; ${t.errors})`);
  await t.ctx.close();
}
MORE.push(oncepics);

// "How this page works" tells how this page works, here, not on a guide to another one.
async function howitworks(browser, origin) {
  // Also with the team's help switch on, as it is live: that guide pictures the other client page.
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, help: '/start#review', width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  t.page.setDefaultTimeout(10000);
  await t.page.addInitScript(() => { localStorage.setItem('sv-phone-ui', 'new'); localStorage.setItem('sv-client-next', '1'); });
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
  await t.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(1200);
  await clientCalendar(t);
  let opened_ = 0; t.ctx.on('page', () => opened_++);
  await t.page.locator('#svp .svp-c-cal [data-c=menu], #svp .svp-c-cal button[aria-label=More]').first().tap(); await sleep(900);
  await t.page.locator('.svp-sheet [data-a=help]').tap(); await sleep(1200);
  const words = await t.page.evaluate(() => [...document.querySelectorAll('.svp-sheet:not([data-gone])')].map(n => n.innerText).join(' ').replace(/\s+/g, ' '));
  ok(!opened_ && /Approve/.test(words) && /Ask for a change/.test(words) && /Undo stays for ten minutes/.test(words) && /Calendar/.test(words) && !t.errors.length, `it opens as a few lines on the page (${opened_} new tabs; ${words.slice(0, 120)}; ${t.errors})`);
  await t.ctx.close();
}
MORE.push(howitworks);

// The one question after a message is said aloud: no answer is a yes, and someone who hears the page must know of it.
async function wantheard(browser, origin) {
  const t = await client(browser, origin);
  await wqOpen(t); await wqSay(t, 'Love it, thank you!');
  const heard = () => t.page.evaluate(() => [...document.querySelectorAll('[role=status]')].map(n => n.textContent).join(' | '));
  const first = await heard();
  ok(/Should we change the video\?/.test(first) && /or it goes as a change/.test(first), `in the messages the question is said (${first.slice(0, 160)})`);
  await t.page.evaluate(() => history.back()); await sleep(1500);
  const onpost = await t.page.evaluate(q => document.querySelector(q + '.sr-only[role=status]')?.textContent || '', CARD);
  ok(/Should we change the video\?/.test(onpost) && !t.errors.length, `and on the post too (${onpost.slice(0, 160)}; ${t.errors})`);
  await t.ctx.close();
}
MORE.push(wantheard);

// A post with nothing made of it yet is planned, never one that "goes out": also their own idea seen on another phone.
async function unmadeday(browser, origin) {
  const d = new Date(), soon = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 3, 12), iso = [soon.getFullYear(), soon.getMonth() + 1, soon.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  const t = await client(browser, origin, cards => { collab(cards); cards.push({ ...cards.find(c => c.id === 'rs1'), id: 'rsidea', name: 'Only an idea so far', caption: '', asset_url: '', thumbnail_url: '', linear_issue_id: '', graphic_linear_issue_id: '', scheduled_date: iso, status: 'In Progress', video_status: 'In Progress', graphic_status: 'In Progress', caption_status: 'In Progress', title_status: '' }); });
  await clientCalendar(t);
  await t.page.evaluate(m => { svpCMonth(m); svpCPaint(); }, iso.slice(0, 7) + '-01'); await sleep(700);
  await t.page.locator(`#svp .svp-c-days button[data-day="${iso}"]`).tap(); await sleep(900);
  const week = await flat(t, '#svp .svp-c-week');
  const words = await t.page.evaluate(() => [...document.querySelectorAll('#svp .svp-c-rows .svp-c-row')].filter(n => /Only an idea/.test(n.innerText)).map(n => n.innerText.replace(/\s+/g, ' ')).join(' | '));
  ok(/Planned for/.test(words) && !/Goes out/.test(words), `it is planned, not going out (${words})`);
  ok(!/\b1 post goes out/.test(week) && !t.errors.length, `and it is not counted as going out (${week}; ${t.errors})`);
  await t.ctx.close();
}
MORE.push(unmadeday);

// "Suggest a post" left open past the day they picked: it says so, and nothing is filed on a day that is gone.
async function passedday(browser, origin) {
  const t = await making(browser, origin);
  await clientCalendar(t);
  await t.page.locator('#svp .svp-c-rows [data-c=new]').tap(); await sleep(900);
  await t.page.locator('.svp-c-new textarea[data-f=name]').fill('Left open too long');
  await t.page.locator('.svp-c-new [data-a=day]').tap(); await sleep(700);
  const today = await t.page.evaluate(() => svpIso(new Date()));
  await t.page.locator(`.svp-sheet [data-d="${today}"]`).tap(); await sleep(900);
  await t.page.evaluate(() => { const Real = Date, later = 2 * 864e5; window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + later); } static now() { return Real.now() + later; } }; });
  const made = () => t.state.cards.filter(c => c.name === 'Left open too long');
  await t.page.locator('.svp-c-new .svp-main1').tap(); await sleep(2500);
  const said = await flat(t, '.svp-c-new .svp-c-send p');
  ok(/That day has passed/.test(said) && !made().length, `it says the day passed and sends nothing yet (${said}; ${made().length})`);
  await t.page.locator('.svp-c-new .svp-main1').tap(); await sleep(3500);
  ok(made().length === 1 && !made()[0].scheduled_date && !t.errors.length, `the next press sends it with no day (${made().map(c => c.scheduled_date)}; ${t.errors})`);
  await t.ctx.close();
}
MORE.push(passedday);

// Suggesting a post with the phone sideways and the keyboard up: Send moves beside the title, the words get the room.
async function sidewaysidea(browser, origin) {
  const t = await making(browser, origin, 844, 390);
  await clientCalendar(t);
  await t.page.locator('#svp .svp-c-rows [data-c=new]').tap(); await sleep(900);
  const box = t.page.locator('.svp-c-new textarea[data-f=name]');
  await box.tap(); await box.fill('One line\nTwo lines of an idea'); await sleep(400);
  await t.page.setViewportSize({ width: 844, height: 190 }); await sleep(900);
  const m = await t.page.evaluate(() => {
    const scroll = document.querySelector('.svp-c-new > .svp-scroll').getBoundingClientRect(), go = document.querySelector('.svp-c-new .svp-main1').getBoundingClientRect(), ta = document.querySelector('.svp-c-new textarea[data-f=name]').getBoundingClientRect();
    return { typing: document.documentElement.classList.contains('svp-typing'), strip: Math.round(scroll.height), go: Math.round(go.bottom), scrollTop: Math.round(scroll.top), seen: Math.round(Math.min(ta.bottom, scroll.bottom) - Math.max(ta.top, scroll.top)) };
  });
  ok(m.typing && m.go <= m.scrollTop + 2 && m.strip >= 100 && m.seen >= 44 && !t.errors.length, `Send is in the title row and the words are seen (${JSON.stringify(m)}; ${t.errors})`);
  await t.ctx.close();
}
MORE.push(sidewaysidea);

// A phone that cannot store anything: a message is sent at once instead of waiting in a page that may go, and nothing claims to be kept.
async function fullphone(browser, origin) {
  const t = await client(browser, origin);
  await t.page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  await wqOpen(t); await wqSay(t, 'Love it, thank you');
  ok(await wqComment(t, 'video', 'Love it, thank you') && row(t, 'rs1').video_status === 'Client Approval', 'the message goes at once, as a comment');
  ok(!await t.page.locator('#svp .svp-c-want').count() && !t.errors.length, `and no question holds it (${t.errors})`);
  await t.ctx.close();
  const u = await client(browser, origin);
  await watch(u, 'rs1');
  await u.page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  await u.ctx.setOffline(true); await sleep(500);
  await u.page.locator(CARD + '.svp-rvcap .svp-c-pen').tap(); await sleep(900);
  const hint = await flat(u, '.svp-write .svp-c-send p');
  ok(/Keep this page open/.test(hint) && !/kept on this phone/.test(hint), `a phone that cannot keep the words does not say it did (${hint})`);
  await u.ctx.close();
  // One that fills up while they type: the line under the box changes with it.
  const v = await client(browser, origin);
  await watch(v, 'rs1');
  await v.ctx.setOffline(true); await sleep(500);
  await v.page.locator(CARD + '.svp-rvcap .svp-c-pen').tap(); await sleep(900);
  const before = await flat(v, '.svp-write .svp-c-send p');
  await v.page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  await v.page.locator('.svp-write textarea').fill('Typed as the phone filled up'); await sleep(400);
  const after = await flat(v, '.svp-write .svp-c-send p');
  ok(/kept on this phone/.test(before) && /Keep this page open/.test(after) && !/kept on this phone/.test(after), `a phone that fills up while they type stops saying so (${before} / ${after})`);
  await v.ctx.close();
  // A suggested post on such a phone, with no internet.
  const w = await making(browser, origin);
  await clientCalendar(w);
  await w.page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  await w.ctx.setOffline(true); w.state.writeOffline = true; await sleep(500);
  await w.page.locator('#svp .svp-c-rows [data-c=new]').tap(); await sleep(900);
  await w.page.locator('.svp-c-new textarea[data-f=name]').fill('Nowhere to keep this');
  await w.page.locator('.svp-c-new .svp-main1').tap(); await sleep(3000);
  const toast = await toasts(w);
  ok(/Keep this page open/.test(toast) && !/kept here/.test(toast), `and a suggestion is not said to be kept (${toast})`);
  await w.ctx.close();
}
MORE.push(fullphone);

// After a change is sent on a post that stays, their words never drop out of sight and come back.
async function boxstays(browser, origin) {
  const t = await client(browser, origin);
  await watch(t, 'rs1');
  await press(t, '[data-r=no]'); await sleep(900);
  const box = t.page.locator('.svp-askc');
  await box.locator('[data-about=caption]').tap();
  await box.locator('textarea').fill('Please shorten the caption');
  await t.page.evaluate(q => { window._gone = 0; const w = document.querySelector(q + '.svp-rvw'); window._watch = setInterval(() => { const n = document.querySelector(q + '.svp-rvw'); if (!n || n.hidden || !n.innerText.trim()) window._gone++; }, 30); }, CARD);
  await box.locator('.svp-main1').tap();
  await sleep(2500);
  const gone = await t.page.evaluate(() => (clearInterval(window._watch), window._gone));
  const say = await flat(t, CARD + '.svp-rvw');
  ok(gone <= 4 && /change to the caption/.test(say) && !t.errors.length, `the line stays through the send (away ${gone} times of 30ms; ${say}; ${t.errors})`);
  await t.ctx.close();
}
MORE.push(boxstays);

// What the screen already says in the empty place is not written a second time, and a name over two lines splits evenly.
async function neateyes(browser, origin) {
  const t = await client(browser, origin, cards => { const c = cards.find(x => x.id === 'rs1'); c.asset_url = ''; c.linear_issue_id = ''; c.name = 'Three habits for a much calmer week ahead'; });
  await opened(t, 'rs1'); await sleep(700);
  const m = await t.page.evaluate(q => {
    const w = document.querySelector(q + '.svp-rvw'), said = [...w.querySelectorAll('.sr-only')].some(n => /There is no video here yet/.test(n.textContent)), h = getComputedStyle(document.querySelector(q + '.svp-rvh h2'));
    return { said, shown: /No video yet/.test(document.querySelector('#svp .is-post .svp-rvc').innerText), wrap: h.textWrap || h.textWrapStyle, pad: parseFloat(h.paddingTop) };
  }, CARD);
  ok(m.said && m.shown, `the missing video is written once and still said to a screen reader (${JSON.stringify(m)})`);
  ok(/balance/.test(m.wrap) && m.pad >= 6 && !t.errors.length, `a long name splits evenly with air above (${JSON.stringify(m)}; ${t.errors})`);
  await t.ctx.close();
  // A post that is words only: a short one stands in the middle, a long one fades at the foot.
  for (const [name, caption, short] of [['short', 'Three habits, one calmer week.', true], ['long', Array.from({ length: 40 }, (_, i) => 'Line number ' + i + ' of a long caption.').join('\n'), false]]) {
    const u = await client(browser, origin, cards => { const c = cards.find(x => x.id === 'rs1'); Object.assign(c, { asset_url: '', thumbnail_url: '', linear_issue_id: '', graphic_linear_issue_id: '', caption, video_status: 'N/A', graphic_status: 'N/A', caption_status: 'Client Approval' }); });
    await opened(u, 'rs1'); await sleep(900);
    const r = await u.page.evaluate(q => { const box = document.querySelector(q + '.svp-rvt'), p = box && box.querySelector('p'), cs = box && getComputedStyle(box); return box && p ? { gap: Math.round(p.getBoundingClientRect().top - box.getBoundingClientRect().top), h: Math.round(box.clientHeight), mask: String(cs.maskImage || cs.webkitMaskImage), scrolls: box.scrollHeight > box.clientHeight + 4 } : null; }, CARD);
    ok(r && (short ? r.gap > r.h / 4 : r.gap < 20 && r.scrolls && /gradient/.test(r.mask)), `${name} words: ${short ? 'in the middle' : 'from the top, fading at the foot'} (${JSON.stringify(r)})`);
    await u.ctx.close();
  }
}
MORE.push(neateyes);

// A calendar that did not open shows no lone row of weekdays; large letters on a short phone leave the picture its room.
async function neatedges(browser, origin) {
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, postsFail: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  await t.page.addInitScript(() => { localStorage.setItem('sv-phone-ui', 'new'); localStorage.setItem('sv-client-next', '1'); });
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
  await t.page.waitForSelector('#svp .svp-c-bar', { timeout: 30000 }); await sleep(2500);
  await t.page.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(1200);
  ok(await t.page.evaluate(() => { const d = document.querySelector('#svp .svp-c-days'); return !!d && d.hidden; }), 'no weekdays stand alone over a calendar that did not open');
  await t.ctx.close();
  const u = await client(browser, origin);
  await u.page.setViewportSize({ width: 320, height: 568 }); await large(u); await sleep(900);
  const r = await u.page.evaluate(() => ({ after: [...document.querySelectorAll('#svp .svp-c-after')].some(n => n.offsetParent), em: getComputedStyle(document.querySelector('#svp .svp-c-card em') || document.body).textWrap }));
  ok(!r.after, `large letters on a short phone: the reassurance makes room (${JSON.stringify(r)})`);
  await u.page.locator('#svp .svp-c-bar [data-c-go=calendar]').tap(); await sleep(900);
  await u.page.evaluate(() => { calState.staleNotice = 'failed'; svpCPaint(); }); await sleep(700);
  const q = await u.page.evaluate(() => { const n = document.querySelector('#svp .svp-c-cal .svp-stale'); return { hidden: n.hidden, h: n.clientHeight, need: n.scrollHeight }; });
  ok(!q.hidden && q.need <= q.h + 1 && !u.errors.length, `and a refresh that failed takes the lines it needs (${JSON.stringify(q)}; ${u.errors})`);
  await u.ctx.close();
}
MORE.push(neatedges);

// A new caption left unsaved on a post that no longer waits is still said on the post.
async function keptcaption(browser, origin) {
  const t = await making(browser, origin);
  Object.assign(row(t, 'rs1'), { video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved', status: 'Approved' });
  await reload(t); await clientCalendar(t);
  const openIt = async () => { await t.page.locator('#svp .svp-c-rows .svp-c-row[data-id="rs1"]').tap(); await sleep(2000); };
  await openIt();
  await t.page.locator(CARD + '.svp-c-pen, ' + CARD + 'button:has-text("Change the caption")').first().tap(); await sleep(900);
  await t.page.locator('#svp .svp-write textarea').fill('A better caption, not saved.');
  await t.page.locator('#svp .svp-write [data-svp=back]').tap(); await sleep(900);
  await t.page.locator('#svp .svp-rv.is-post > .svp-rb').tap(); await sleep(1500); await openIt();
  const words = (await seen(t)).say + ' ' + (await seen(t)).words;
  ok(/new caption\. It was not sent yet/.test(words) && !t.errors.length, `the post says the new caption was not sent (${words.slice(0, 120)}; ${t.errors})`);
  await t.ctx.close();
}
MORE.push(keptcaption);

// A caption that waited for the internet and then went by itself is not called unsent after the team tidies it.
async function sentlater(browser, origin) {
  const t = await making(browser, origin), words = 'My own caption, written on the train.';
  Object.assign(row(t, 'rs1'), { video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved', status: 'Approved' });
  await reload(t); await clientCalendar(t);
  const openIt = async () => { await t.page.locator('#svp .svp-c-rows .svp-c-row[data-id="rs1"]').tap(); await sleep(2000); };
  await openIt();
  await t.page.locator(CARD + '.svp-c-pen, ' + CARD + 'button:has-text("Change the caption")').first().tap(); await sleep(900);
  await t.page.locator('#svp .svp-write textarea').fill(words);
  t.state.writeOffline = true; await t.ctx.setOffline(true); await sleep(600);
  await t.page.locator('#svp .svp-write .svp-main1').tap(); await sleep(4000);
  await t.page.locator('#svp .svp-write [data-svp=back]').tap({ timeout: 2000 }).catch(() => {}); await sleep(900);
  await t.page.locator('#svp .svp-rv.is-post > .svp-rb').tap({ timeout: 2000 }).catch(() => {}); await sleep(1500);
  const held = await t.page.evaluate(w => Object.keys(localStorage).some(k => (localStorage.getItem(k) || '').includes(w)), words);
  ok(held && row(t, 'rs1').caption !== words, 'without internet their caption waits on the phone');
  t.state.writeOffline = false; await t.ctx.setOffline(false);
  await settles(() => row(t, 'rs1').caption === words, 40000); await sleep(3000);
  Object.assign(row(t, 'rs1'), { caption: words + ' (tidied by the team)', updated_at: new Date(Date.now() + 60000).toISOString() });
  await reload(t); await clientCalendar(t);
  // With nothing waiting the calendar opens on today's month, which need not be the post's.
  for (let i = 0; i < 6 && !await t.page.locator('#svp .svp-c-rows .svp-c-row[data-id="rs1"]').count(); i++) { await t.page.locator('#svp .svp-c-top [data-c=prev]').tap(); await sleep(900); }
  await openIt();
  const m = await seen(t), said = m.say + ' ' + m.words;
  ok(/tidied by the team/.test(said) && !/not sent|not saved|new caption/i.test(said) && !t.errors.length, `a caption that went by itself is not called unsent (${said.slice(0, 140)}; ${t.errors})`);
  await t.ctx.close();
}
MORE.push(sentlater);

// A suggestion left half written until its day has passed is not sent dated in the past.
async function oldday(browser, origin) {
  const t = await making(browser, origin);
  await clientCalendar(t);
  const open_ = async () => { await t.page.locator('#svp .svp-c-rows [data-c=new]').first().tap(); await sleep(900); };
  await open_();
  await t.page.locator('.svp-c-new textarea[data-f=name]').fill('Bread at four');
  await t.page.locator('.svp-c-new [data-a=day]').tap(); await sleep(700);
  await t.page.locator('.svp-sheet [data-d], .svp-sheet [data-day]').last().tap(); await sleep(700);
  await t.page.locator('.svp-c-new .svp-ph [data-svp=back]').tap(); await sleep(900);
  const aged = await t.page.evaluate(() => { let n = 0; for (const k of Object.keys(localStorage)) { const v = localStorage.getItem(k); if (v && v.includes('scheduled_date')) { localStorage.setItem(k, v.replace(/(scheduled_date\\?":\\?")\d{4}-\d\d-\d\d/g, '$12020-01-01')); n++; } } return n; });
  await open_();
  const shown = await t.page.locator('.svp-c-new [data-a=day]').innerText();
  await t.page.locator('.svp-c-new .svp-main1').tap(); await sleep(3000);
  const sent = t.state.cards.find(c => /Bread at four/.test(c.name || ''));
  ok(aged > 0 && /Any day/.test(shown) && sent && !String(sent.scheduled_date || '').startsWith('2020') && !t.errors.length, `a day that has passed is dropped (${aged}; ${shown.replace(/\s+/g, ' ')}; ${sent?.scheduled_date}; ${t.errors})`);
  await t.ctx.close();
}
MORE.push(oldday);

/* ---- what the page tells them after they press: the month stays, the line says what is left, one Undo at a time ---- */
// Every message shown from now on, once each.
const listen = t => t.page.evaluate(() => { window.__said = []; const seen = new WeakSet(); new MutationObserver(() => { for (const e of document.querySelectorAll('body > .sv-toast')) if (!seen.has(e)) { seen.add(e); window.__said.push(e.querySelector('.sv-toast-msg').textContent); } }).observe(document.body, { childList: true }); });
const saidThat = (t, re) => t.page.evaluate(([src, flags]) => window.__said.filter(x => new RegExp(src, flags).test(x)), [re.source, re.flags]);
const hidden = (t, on) => t.page.evaluate(is => { Object.defineProperty(document, 'hidden', { get: () => is, configurable: true }); Object.defineProperty(document, 'visibilityState', { get: () => is ? 'hidden' : 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, on);

// A suggestion with no day leaves them on the month they were looking at, at its top. With a day, the calendar goes there.
async function suggeststays(browser, origin) {
  const t = await client(browser, origin, collab);
  await clientCalendar(t);
  const at = () => t.page.evaluate(() => ({ month: document.querySelector('#svp .svp-c-top h1').textContent, top: Math.round(document.querySelector('#svp .svp-c-cal .svp-scroll').scrollTop), days: !document.querySelector('#svp .svp-c-days').hidden }));
  const was = await at();
  ok(was.month !== new Date().toLocaleString('en-US', { month: 'long' }), `they are looking at another month than today's (${was.month})`);
  const send = async name => { await t.page.locator('#svp .svp-c-rows [data-c=new]').tap(); await sleep(900); await t.page.locator('.svp-c-new textarea[data-f=name]').fill(name); };
  await send('A reel about our winter menu');
  await t.page.locator('.svp-c-new .svp-main1').tap(); await sleep(2500);
  const now = await at();
  ok(now.month === was.month && now.top === 0 && now.days, `sent with no day: the same month, its days at the top (${JSON.stringify(now)})`);
  ok(/Your team has your idea/.test(await toasts(t)), `and it is said (${await toasts(t)})`);
  await send('A reel about opening day');
  await t.page.locator('.svp-c-new [data-a=day]').tap(); await sleep(700);
  const day = await t.page.locator('.svp-sheet .svp-days button:not([disabled])').last();
  await day.tap(); await sleep(700);
  await t.page.locator('.svp-c-new .svp-main1').tap(); await sleep(2500);
  const there = await at(), row_ = t.page.locator('#svp .svp-c-rows [data-id]', { hasText: 'opening day' });
  ok(there.month !== was.month && await row_.isVisible(), `sent with a day: the calendar goes to it (${JSON.stringify(there)})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(suggeststays);

// The line under a refused Approve names only what they have still not seen.
async function hintnames(browser, origin) {
  let t = await client(browser, origin);
  await opened(t, 'rs1'); await press(t, '[data-r=yes]'); await sleep(1500);
  const whole = await t.page.evaluate(q => { const n = document.querySelector(q + '.svp-rvct'); return n.scrollHeight <= n.clientHeight + 4; }, CARD);
  let m = await seen(t);
  ok(whole && /Before you approve, watch the video\./.test(m.say) && !/caption/.test(m.say), `the whole caption is on screen: only the video is asked for (${whole} | ${m.say})`);
  await t.ctx.close();
  t = await client(browser, origin, cards => { cards[0].caption = Array.from({ length: 30 }, (_, i) => `Line ${i + 1} of a long caption.`).join('\n'); });
  await opened(t, 'rs1'); await press(t, '[data-r=yes]'); await sleep(900);
  ok(/watch the video and read the caption to the end/.test((await seen(t)).say), `both still to see: both named (${(await seen(t)).say})`);
  await past(t.page); await t.page.evaluate(q => document.querySelector(q + 'video')?.pause(), CARD); await sleep(900);
  m = await seen(t);
  ok(/Before you approve, read the caption to the end\./.test(m.say), `watched: only the caption is left (${m.say})`);
  await toEnd(t); await sleep(600);
  ok(!/Before you approve/.test((await seen(t)).say), `read: the line goes (${(await seen(t)).say})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(hintnames);

// A question left unanswered that sends a change says so, once, and never says more than is true.
async function unanswered(browser, origin) {
  const run = async (name, fn) => {
    const t = await client(browser, origin);
    try { await listen(t); await fn(t); ok(!t.errors.length, `${name}: no page errors (${t.errors})`); } finally { await t.ctx.close(); }
  };
  const leave = async t => { await t.page.evaluate(() => history.back()); await sleep(900); await home(t); };
  const change = /as (a )?change|Your changes? /;
  await run('left', async t => {
    await wqOpen(t); await wqSay(t, 'Love the music in this one');
    await leave(t); await wqChange(t, 'video', 'Love the music in this one'); await sleep(3000);
    const said = await saidThat(t, change);
    ok(said.length === 1 && said[0] === 'Sent to your team as a change to the video', `left unanswered: said once that it went as a change (${said.join(' | ')})`);
  });
  await run('two left', async t => {
    await wqOpen(t); await wqSay(t, 'Make the intro shorter'); await wqSay(t, 'The caption has a typo');
    await leave(t); await sleep(5000);
    const said = await saidThat(t, change);
    ok(said.length === 1 && /as a change to the video and caption/.test(said[0]), `two questions left: one message names both (${said.join(' | ')})`);
  });
  await run('yes', async t => {
    await wqOpen(t); await wqSay(t, 'Make it shorter');
    await t.page.locator('#svp .svp-c-want [data-want=yes]').tap();
    await wqChange(t, 'video', 'Make it shorter'); await sleep(2500);
    ok(!(await saidThat(t, change)).length, `"Yes, change it" needs no message: the post shows it (${(await saidThat(t, change)).join(' | ')})`);
  });
  await run('no', async t => {
    await wqOpen(t); await wqSay(t, 'Love it');
    await t.page.locator('#svp .svp-c-want [data-want=no]').tap(); await wqComment(t, 'video', 'Love it'); await sleep(2000);
    ok(!(await saidThat(t, change)).length, `a comment is never called a change (${(await saidThat(t, change)).join(' | ')})`);
  });
  await run('offline', async t => {
    await wqOpen(t); await wqSay(t, 'Too long');
    t.state.writeOffline = true; await t.page.context().setOffline(true);
    await leave(t); await sleep(5000);
    const said = await saidThat(t, /change/);
    ok(said.length === 1 && /^No internet\. Your change to the video is kept and goes later/.test(said[0]) && !(await saidThat(t, /^Sent to your team/)).length, `offline: kept and goes later, never "sent" (${said.join(' | ')})`);
  });
  await run('refused', async t => {
    await wqOpen(t); await wqSay(t, 'Brighter please');
    t.state.writeRefuse = 5;
    await leave(t); await sleep(6000);
    const said = await saidThat(t, /change/);
    ok(row(t, 'rs1').video_status === 'Client Approval' && !said.some(x => /^Sent to your team|kept and goes/.test(x)) && said.some(x => /not sent/.test(x)), `refused: not called sent or kept (${signs(t, 'rs1')} | ${said.join(' | ')})`);
  });
  await run('another app', async t => {
    await wqOpen(t); await wqSay(t, 'Cut the end');
    await hidden(t, true); await wqChange(t, 'video', 'Cut the end'); await sleep(2500);
    ok(!(await saidThat(t, change)).length, 'swapped for another app: nothing is said to a page out of sight');
    await hidden(t, false); await sleep(600);
    const said = await saidThat(t, change);
    ok(said.length === 1 && /^Sent to your team as a change to the video/.test(said[0]), `it is said when they are back (${said.join(' | ')})`);
  });
  // No internet, another app, and the line is back before they are: what the phone kept has gone by the time they look.
  for (const refused of [false, true]) await run(refused ? 'refused while away' : 'sent while away', async t => {
    await wqOpen(t); await wqSay(t, 'Too long');
    t.state.writeOffline = true; await t.page.context().setOffline(true);
    await hidden(t, true); await sleep(3000);
    if (refused) t.state.writeRefuse = 5;
    t.state.writeOffline = false; await t.page.context().setOffline(false);
    const queued = () => t.page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('sv-client-review-queue-v1') || '{}')).length);
    for (const end = Date.now() + 40000; await queued() && Date.now() < end;) await sleep(300);
    await sleep(3000);
    ok(!await queued() && row(t, 'rs1').video_status === (refused ? 'Client Approval' : 'Tweaks Needed'), `the queue is done while the page is out of sight (${await queued()} ${signs(t, 'rs1')})`);
    await hidden(t, false); await sleep(900);
    const said = await saidThat(t, /^Sent to your team|kept and goes/);
    if (refused) ok(!said.length, `turned down meanwhile: never called sent (${said.join(' | ')})`);
    else ok(said.length === 1 && /^Sent to your team as a change to the video/.test(said[0]), `sent while they were away: still said when they are back (${said.join(' | ')})`);
  });
  await run('one had changed', async t => {
    await wqOpen(t); await wqSay(t, 'Make the intro shorter'); await wqSay(t, 'The caption has a typo');
    Object.assign(row(t, 'rs1'), { caption: 'The team rewrote this a moment ago.', updated_at: new Date(Date.now() + 1000).toISOString() });
    await readAgain(t.page, 'client'); await sleep(1500);
    await leave(t); await sleep(6000);
    const last = (await t.page.evaluate(() => window.__said)).at(-1);
    ok(row(t, 'rs1').video_status === 'Tweaks Needed' && /^Sent to your team as a change to the video.*The caption had changed, so your words on it go as a message$/.test(last), `the message left on screen tells of the change and of the words (${signs(t, 'rs1')} | ${last})`);
  });
}
MORE.push(unanswered);

// One "Approved" and one Undo at a time, and never a moment without a way to take the approval back.
async function oneundo(browser, origin) {
  // Every drawn frame from here: how many Undo buttons a finger can reach.
  const count = t => t.page.evaluate(() => {
    const here = n => n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden' && !n.closest('[hidden]');
    window.__undo = []; window.__counting = true;
    const tick = () => {
      const toast = [...document.querySelectorAll('body > .sv-toast button')].filter(b => b.textContent === 'Undo' && b.closest('.sv-toast') === [...document.querySelectorAll('body > .sv-toast')].at(-1) && getComputedStyle(b).pointerEvents !== 'none').length;
      const card = [...document.querySelectorAll('#svp .svp-rvc:not([inert]) [data-r=act]')].filter(here).length;
      window.__undo.push([toast, card]); if (window.__counting) requestAnimationFrame(tick);
    };
    tick();
  });
  const counted = async t => {
    const all = await t.page.evaluate(() => { window.__counting = false; return window.__undo; });
    const first = all.findIndex(x => x[0] + x[1]), rest = all.slice(first);
    return { two: rest.filter(x => x[0] + x[1] > 1).length, none: rest.filter(x => !(x[0] + x[1])).length, card: rest.some(x => x[1]), toast: rest.some(x => x[0]), last: rest.at(-1), frames: rest.length };
  };
  const bare = cards => cards.forEach(c => { for (const k of ['comments', 'graphic_comments', 'caption_comments']) c[k] = []; c.video_tweaks = c.graphic_tweaks = c.caption_tweaks = ''; });
  for (const [what, change] of [['with a message from the team', undefined], ['with none', bare]]) {
    const t = await client(browser, origin, change);
    await watch(t, 'rs1'); await count(t);
    await press(t, '[data-r=yes]'); await settles(() => signs(t, 'rs1') === 'Approved/Approved/Approved'); await sleep(2200);
    const c = await counted(t);
    ok(c.frames > 30 && !c.two && !c.none && c.toast && String(c.last) === '1,0', `${what}: one Undo at a time, then the message has it (${JSON.stringify(c)})`);
    ok(!t.errors.length, `no page errors (${t.errors})`);
    await t.ctx.close();
  }
  const t = await client(browser, origin);
  await watch(t, 'rs1'); await home(t);
  await t.page.evaluate(() => svpCOpen('rs1', 'video')); await sleep(1500); await watched(t);
  await count(t);
  await press(t, '[data-r=yes]'); await settles(() => signs(t, 'rs1') === 'Approved/Approved/Approved'); await sleep(2200);
  let c = await counted(t);
  ok(!c.two && !c.none && String(c.last) === '0,1', `a post that stays keeps its own Undo, and no second one lies over it (${JSON.stringify(c)})`);
  await home(t);
  const toast = t.page.locator('.sv-toast button', { hasText: 'Undo' });
  ok(await toast.evaluate(b => getComputedStyle(b).pointerEvents !== 'none' && getComputedStyle(b.closest('.sv-toast')).opacity === '1'), 'left at once: the message with Undo is there');
  await toast.tap();
  // (This practice server does not copy a work item's status onto its card, so the caption tells.)
  ok(await settles(() => row(t, 'rs1').caption_status === 'Client Approval', 12000), `and it takes the approval back (${signs(t, 'rs1')})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
  // The team was asked for a change on the cover meanwhile: that warning is seen, with the one Undo.
  const u = await client(browser, origin);
  await watch(u, 'rs1'); await home(u);
  await u.page.evaluate(() => svpCOpen('rs1', 'video')); await sleep(1500); await watched(u);
  Object.assign(row(u, 'rs1'), { graphic_status: 'Tweaks Needed', updated_at: new Date(Date.now() + 1000).toISOString() });
  await count(u);
  await press(u, '[data-r=yes]'); await settles(() => row(u, 'rs1').video_status === 'Approved'); await sleep(2500);
  c = await counted(u);
  const told = await u.page.evaluate(() => { const n = [...document.querySelectorAll('body > .sv-toast')].at(-1); return n ? [getComputedStyle(n).opacity, n.innerText.replace(/\s+/g, ' ')] : []; });
  ok(told[0] === '1' && /A change was already asked on the cover/.test(told[1]) && /Undo/.test(told[1]), `the warning is seen (${told.join(' | ')})`);
  ok(!c.two && !c.none, `with one Undo (${JSON.stringify(c)})`);
  ok(!u.errors.length, `no page errors (${u.errors})`);
  await u.ctx.close();
  // Back to the post they approved while its message is still up: the post shows its own Undo, and the message waits.
  for (const [what, warn] of [['approved', false], ['approved with a warning', true]]) {
    const v = await client(browser, origin);
    await watch(v, 'rs1');
    if (warn) Object.assign(row(v, 'rs1'), { graphic_status: 'Tweaks Needed', updated_at: new Date(Date.now() + 1000).toISOString() });
    await press(v, '[data-r=yes]'); await until(v, x => x.id === 'rs2'); await sleep(900);
    // A finger pushes the post to the right (Chromium sends a real one; elsewhere its pointer events are sent).
    if (browser.browserType().name() === 'chromium') {
      const cdp = await v.ctx.newCDPSession(v.page);
      for (let i = 0; i <= 8; i++) { await cdp.send('Input.dispatchTouchEvent', { type: i ? 'touchMove' : 'touchStart', touchPoints: [{ x: 40 + i * 38, y: 250, id: 1 }] }); await sleep(20); }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else for (let i = 0; i <= 9; i++) {      // the same push as pointer events (opening from the calendar puts messages away, so it is not the same)
      await v.page.evaluate(([i, x]) => { if (!i) window.__push = document.elementFromPoint(x, 250); window.__push.dispatchEvent(new PointerEvent(i === 9 ? 'pointerup' : i ? 'pointermove' : 'pointerdown', { bubbles: true, cancelable: true, isPrimary: true, pointerId: 1, pointerType: 'touch', clientX: x, clientY: 250 })); }, [i, 40 + Math.min(i, 8) * 38]); await sleep(20);
    }
    await until(v, x => x.id === 'rs1'); await sleep(900);
    const at = await v.page.evaluate(q => {
      const toast = [...document.querySelectorAll('body > .sv-toast')].at(-1), act = document.querySelector(q + '.svp-rvw:not([hidden]) [data-r=act]');
      return { id: document.querySelector(q.trim()).dataset.id, message: !!toast && getComputedStyle(toast).opacity === '1' && /Undo/.test(toast.innerText), post: !!act && getComputedStyle(act).visibility !== 'hidden' };
    }, CARD);
    ok(at.id === 'rs1' && at.message === warn && at.post === !warn, `back on the post they ${what}: one Undo, ${warn ? 'the one with the warning' : 'the post\'s own'} (${JSON.stringify(at)})`);
    ok(!v.errors.length, `no page errors (${v.errors})`);
    await v.ctx.close();
  }
}
MORE.push(oneundo);

// On a short phone, with the caption open under a message from the team, Play is whole and clear of everything else.
async function playwhole(browser, origin) {
  for (const [width, height] of [[320, 568], [375, 553]]) {
    const t = await client(browser, origin, cards => { cards[0].caption = Array.from({ length: 14 }, (_, i) => `Line ${i + 1} of a long caption.`).join('\n'); });
    await t.page.setViewportSize({ width, height }); await sleep(500);
    await opened(t, 'rs1');
    await t.page.locator(CARD + '.svp-rvmore').tap(); await sleep(400);
    await press(t, '[data-r=yes]'); await sleep(2200);
    await t.page.evaluate(q => document.querySelector(q + 'video')?.pause(), CARD); await sleep(900);
    const m = await t.page.evaluate(q => {
      const c = document.querySelector(q.trim()), b = c.querySelector('.svp-rvp'), r = b.getBoundingClientRect(), v = c.querySelector('.svp-rvs').getBoundingClientRect();
      // Its middle and just inside its four edges: a finger there reaches Play, not something lying over it.
      const lost = [[.5, .5], [.5, .08], [.5, .92], [.08, .5], [.92, .5]].filter(([x, y]) => !b.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height * y))).length;
      return { news: !!c.querySelector('.svp-rvw .svp-rvnew'), open: c.classList.contains('is-cap'), shown: r.height > 40, inside: r.top >= v.top - 1 && r.bottom <= v.bottom + 1, lost, play: [r.top, r.bottom].map(Math.round), video: Math.round(v.bottom) };
    }, CARD);
    ok(m.news && m.open && m.shown && m.inside && !m.lost, `${width}x${height}: Play is whole and nothing lies on it (${JSON.stringify(m)})`);
    ok(!t.errors.length, `no page errors (${t.errors})`);
    await t.ctx.close();
  }
}
MORE.push(playwhole);


// Short phones: with "Should we change the ...?" up every button stays on the screen and what no longer fits is not taken
// as read.
// Every button on show: all of it on the screen, and a finger on its middle or towards an edge reaches it.
const offScreen = t => t.page.evaluate(q => {
  const c = document.querySelector(q.trim());
  return [...c.querySelectorAll('.svp-pair button, .svp-rvwant button, .svp-rvh button, .svp-rvcap button, .svp-rvw [data-r=act], .svp-rvp')].filter(b => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden').filter(b => {
    const r = b.getBoundingClientRect();
    return r.top < 0 || r.bottom > innerHeight + .5 || [[.5, .5], [.5, .2], [.5, .8], [.25, .5], [.75, .5]].some(([x, y]) => !b.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height * y)));
  }).map(b => (b.innerText.trim() || b.dataset.r) + ' at ' + Math.round(b.getBoundingClientRect().top));
}, CARD);
async function shortphone(browser, origin) {
  const words = ('Most people decide in the first second whether to keep watching. Here is how to earn the second one: start with the change, not the context. ').repeat(3);
  for (const [width, height, big, asked] of [[320, 568, false, true], [320, 568, true, true], [375, 667, true, true], [320, 568, true, false]]) {
    const t = await client(browser, origin, cards => Object.assign(cards[0], { caption: words, name: 'Why the very first second of every single video matters far more than you would think' }));
    const at = `${width}x${height}${big ? ', large letters' : ''}${asked ? ', a change asked before' : ''}`;
    await t.page.setViewportSize({ width, height });
    // The video is played; the caption is left as it is, never opened.
    await opened(t, 'rs1'); await t.page.locator(CARD + '.svp-rvp').tap(); await past(t.page);
    await t.page.evaluate(q => document.querySelector(q + 'video')?.pause(), CARD); await sleep(500);
    if (asked) {
      await press(t, '[data-r=no]'); await sleep(700);
      await t.page.locator('.svp-askc [data-about=video]').tap().catch(() => {});
      await t.page.locator('.svp-askc textarea').fill('Please make the start a bit faster and brighter, with louder music.');
      await t.page.locator('.svp-askc .svp-main1').tap(); await sleep(2000);
    }
    if (big) { await large(t); await sleep(500); }
    await press(t, '[data-r=more]'); await sleep(700); await t.page.locator('#svp .svp-sheet [data-a=msg]').tap(); await sleep(1200);
    await wqSay(t, 'The cover could be brighter, maybe');
    await t.page.evaluate(() => history.back()); await sleep(1500);
    const answers = await t.page.locator(CARD + '.svp-rvwant button').count(), off = await offScreen(t);
    ok(answers === 2 && !off.length, `${at}: the question is up and every button is on the screen (${answers} answers; off: ${off.join(', ')})`);
    await press(t, '[data-r=yes]').catch(() => {}); await sleep(1500);
    ok(row(t, 'rs1').caption_status === 'Client Approval', `${at}: a caption that did not fit is not approved unread (${signs(t, 'rs1')})`);
    ok(!t.errors.length, `no page errors (${t.errors})`);
    await t.ctx.close();
  }
}
MORE.push(shortphone);


// One part approved on its own (three dots), and a message that raises "Should we change the ...?" on the post.
const onlyPart = async (t, part) => { await press(t, '[data-r=more]'); await sleep(700); await t.page.locator(`#svp .svp-sheet [data-a=only-${part}]`).tap(); await sleep(2500); };
const asksAbout = async (t, words) => { await press(t, '[data-r=more]'); await sleep(700); await t.page.locator('#svp .svp-sheet [data-a=msg]').tap(); await sleep(1200); await wqSay(t, words); await t.page.evaluate(() => history.back()); await sleep(1500); };
const playOnly = async t => { await t.page.locator(CARD + '.svp-rvp').tap(); await past(t.page); await t.page.evaluate(q => document.querySelector(q + 'video')?.pause(), CARD); await sleep(500); };
const LONG = ('Most people decide in the first second whether to keep watching. Here is how to earn the second one: start with the change, not the context. ').repeat(6);

// Turned sideways with the question up: no point of an answer is Undo's, and Approve is still on the screen.
async function sideundo(browser, origin) {
  for (const [width, height] of [[667, 375], [844, 390]]) {
    const t = await client(browser, origin), at = `${width}x${height}`;
    await t.page.setViewportSize({ width: 390, height: 844 });
    await opened(t, 'rs1'); await playOnly(t); await onlyPart(t, 'video');
    await asksAbout(t, 'The cover could be brighter, maybe');
    await t.page.setViewportSize({ width, height }); await sleep(900);
    const missed = await t.page.evaluate(q => [...document.querySelectorAll(q + '.svp-rvwant button')].flatMap(b => { const r = b.getBoundingClientRect(); return [.1, .5, .9].flatMap(x => [.1, .5, .85, .93].filter(y => !b.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height * y))).map(y => `${b.dataset.r} ${x},${y}`)); }), CARD);
    const answers = await t.page.locator(CARD + '.svp-rvwant button').count(), off = await offScreen(t);
    ok(answers === 2 && !missed.length, `${at}: every part of both answers is that answer (${missed.join('; ')})`);
    ok(!off.length && await t.page.locator(CARD + '.svp-rvw [data-r=act]').count() === 1, `${at}: Undo and the buttons are all on the screen (${off.join(', ')})`);
    const yes = await t.page.locator(CARD + '[data-r=wantyes]').boundingBox();
    await t.page.touchscreen.tap(yes.x + yes.width / 2, yes.y + yes.height - 4);
    await settles(() => row(t, 'rs1').graphic_status === 'Tweaks Needed');
    const said = await toasts(t);
    ok(signs(t, 'rs1') === 'Approved/Tweaks Needed/Client Approval' && !/Not approved any more/.test(said), `${at}: a finger low on "Yes, change it" answers the question and takes no approval back (${signs(t, 'rs1')} | ${said})`);
    ok(!t.errors.length, `no page errors (${t.errors})`);
    await t.ctx.close();
  }
}
MORE.push(sideundo);

// A line of the status box, on the screen to be read (not only there for a screen reader).
const lineShown = (t, words) => t.page.evaluate(([q, words]) => {
  const w = document.querySelector(q + '.svp-rvw'), walk = document.createTreeWalker(w, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) {
    if (!n.textContent.includes(words)) continue;
    const r = document.createRange(); r.selectNodeContents(n);
    const lines = [...r.getClientRects()];
    return lines.length > 0 && lines.every(x => x.bottom <= innerHeight && n.parentElement.contains(document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2)));
  }
  return false;
}, [CARD, words]);
// Short phone, the question up and a change asked earlier: what they asked for waits, and nothing else does.
async function heldline(browser, origin) {
  for (const [width, height, big] of [[390, 664, false], [320, 568, true]]) {
    const t = await client(browser, origin, cards => Object.assign(cards[0], { caption: LONG })), at = `${width}x${height}`;
    await t.page.setViewportSize({ width, height });
    await opened(t, 'rs1'); await playOnly(t);
    await press(t, '[data-r=no]'); await sleep(700);
    await t.page.locator('.svp-askc [data-about=video]').tap().catch(() => {});
    await t.page.locator('.svp-askc textarea').fill('Please make the start a bit faster.');
    await t.page.locator('.svp-askc .svp-main1').tap(); await sleep(2000);
    if (big) { await large(t); await sleep(500); }
    await asksAbout(t, 'The cover could be brighter, maybe');
    ok(await t.page.locator(CARD + '.svp-rvwant').count() === 1 && !await lineShown(t, 'You asked for a change'), `${at}: while the question is up the earlier change waits`);
    await onlyPart(t, 'caption');
    ok(row(t, 'rs1').caption_status === 'Client Approval' && await lineShown(t, 'read the caption to the end'), `${at}: why the caption was not approved is on the screen (${signs(t, 'rs1')} | ${(await seen(t)).say})`);
    const later = new Date(Date.now() + 1000).toISOString();
    Object.assign(row(t, 'rs1'), { thumbnail_url: row(t, 'rs1').thumbnail_url + '?v=2', graphic_status_at: later, updated_at: later });
    await readAgain(t.page, 'client'); await sleep(2500);
    ok(await t.page.locator(CARD + '.svp-rvwant').count() === 1 && await lineShown(t, 'The cover was just changed'), `${at}: and so is a cover the team just changed (${(await seen(t)).say})`);
    ok(!t.errors.length, `no page errors (${t.errors})`);
    await t.ctx.close();
  }
}
MORE.push(heldline);

// The smallest phone with large letters, one part approved and the question up: Undo is whole, also under a hint.
async function undowhole(browser, origin) {
  const t = await client(browser, origin, cards => Object.assign(cards[0], { caption: LONG, name: 'Why the very first second of every single video matters far more than you would think' }));
  await t.page.setViewportSize({ width: 320, height: 568 });
  await opened(t, 'rs1'); await playOnly(t); await onlyPart(t, 'video');
  await large(t); await sleep(500);
  await asksAbout(t, 'The cover could be brighter, maybe');
  const undo = () => t.page.evaluate(q => { const w = document.querySelector(q + '.svp-rvw'), b = w.querySelector('[data-r=act]'); return { tall: Math.round(b.getBoundingClientRect().height), under: Math.round(b.getBoundingClientRect().bottom - w.getBoundingClientRect().bottom) }; }, CARD);
  for (const when of ['with the question up', 'under a line saying what is left to read']) {
    if (when.startsWith('under')) await onlyPart(t, 'caption');
    const u = await undo(), off = await offScreen(t);
    ok(await t.page.locator(CARD + '.svp-rvwant button').count() === 2 && u.tall >= 44 && u.under <= 0 && !off.length, `${when}: Undo is a finger high and whole (${JSON.stringify(u)}; off: ${off.join(', ')})`);
  }
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(undowhole);

// The line about what to look at first does not sit against the team's message.
async function teamline(browser, origin) {
  const t = await client(browser, origin);
  await opened(t, 'rs1');
  await press(t, '[data-r=yes]'); await sleep(1500);
  const gap = await t.page.evaluate(q => { const w = document.querySelector(q + '.svp-rvw'), m = w.querySelector('.svp-rvnew'), r = document.createRange(); r.selectNode(w.firstChild); return m && w.classList.contains('is-hint') ? Math.round(m.getBoundingClientRect().top - r.getBoundingClientRect().bottom) : -1; }, CARD);
  ok(gap >= 10, `the line stands clear of the message from the team (${gap}px)`);
  await t.ctx.close();
}
MORE.push(teamline);

// "Undo approval" wrapped to a line of its own is not indented.
async function undoline(browser, origin) {
  const t = await client(browser, origin);
  await t.page.setViewportSize({ width: 375, height: 667 });
  await opened(t, 'rs1'); await watched(t); await large(t); await sleep(500);
  for (let i = 0; i < 2 && row(t, 'rs1').caption_status !== 'Approved'; i++) {          // the first press may only open the caption
    await press(t, '[data-r=more]'); await sleep(700); await t.page.locator('#svp .svp-sheet [data-a=only-caption]').tap(); await sleep(2500);
  }
  const undo = await t.page.evaluate(q => { const w = document.querySelector(q + '.svp-rvw'), b = w.querySelector('[data-r=act]'), r = document.createRange(); if (!b) return null; r.selectNode(w.firstChild); const line = r.getClientRects()[0], at = b.getBoundingClientRect(); return { own: at.top >= r.getBoundingClientRect().bottom - 4, left: Math.round(at.left - line.left) }; }, CARD);
  ok(undo && undo.own && Math.abs(undo.left) <= 1, `wrapped, "Undo approval" begins where the words do (${JSON.stringify(undo)} | ${(await seen(t)).say})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(undoline);

// Suggesting a post on the smallest phone with large letters: the day is never half under Send.
async function dayabove(browser, origin) {
  const t = await client(browser, origin, collab);
  await t.page.setViewportSize({ width: 320, height: 568 });
  await clientCalendar(t);
  await t.page.locator('#svp .svp-c-rows [data-c=new]').tap(); await sleep(900);
  await large(t); await sleep(500);
  for (const [name, caption] of [['A short video about my morning routine, filmed in the kitchen.', ''], ['A short video about my morning routine, filmed in the kitchen.', 'Up at four.\nBread by six.\nThe first customer at seven.\nThe dog under the counter.']]) {
    await t.page.locator('.svp-c-new textarea[data-f=name]').fill(name);
    await t.page.locator('.svp-c-new textarea[data-f=caption]').fill(caption); await sleep(500);
    const day = await t.page.evaluate(() => { const b = document.querySelector('.svp-c-new [data-a=day]'), r = b.getBoundingClientRect(), s = b.closest('.svp-scroll').getBoundingClientRect(); return { under: Math.round(r.bottom - s.bottom), hit: [.15, .5, .85].every(y => b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height * y))) }; });
    ok(day.under <= 0 && day.hit, `the day is whole above Send${caption ? ' with a few lines of caption' : ''} (${JSON.stringify(day)})`);
  }
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.ctx.close();
}
MORE.push(dayabove);

// A glimpse of a video is "only the start"; Undo takes what is really approved and keeps their words; a change sent
// during an Undo is still a change; their own new caption is not announced; words about a removed post are handed back.
async function minds(browser, origin) {
  // Undo of a video needs the server's own write of its work item, and the card's status following it.
  const real = async () => {
    const t = await open(browser, origin, Object.assign({}, theirPhone, { nativeReceipts: true, project: true, linkSecondVideo: true, realRules: true }));
    t.page.setDefaultTimeout(10000);
    await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }) + '&phone=next', { waitUntil: 'domcontentloaded' });
    await t.page.waitForSelector('#svp .svp-c-card', { timeout: 30000 }); await sleep(1200);
    return t;
  };
  const approveAll = async t => {
    await opened(t, 'rs1'); await watched(t); await press(t, '[data-r=yes]');
    await settles(() => signs(t, 'rs1') === 'Approved/Approved/Approved'); await sleep(2000);
    await t.page.evaluate(() => history.back()); await sleep(1200);
    await t.page.evaluate(() => svpCOpen('rs1')); await sleep(1800);
  };
  const askVideo = async (t, words) => {
    await press(t, '[data-r=no]'); await sleep(900);
    const chip = t.page.locator('.svp-askc button', { hasText: /^Video$/ });
    if (await chip.count()) await chip.first().tap();
    await t.page.locator('.svp-askc textarea').fill(words);
    await t.page.locator('.svp-askc .svp-main1').tap();
  };
  { // stopped at the first picture
    const t = await client(browser, origin);
    await opened(t, 'rs1');
    await t.page.evaluate(() => { const stop = e => { const v = e.target; if (v.currentTime > 0 && !v.paused) { v.pause(); document.removeEventListener('timeupdate', stop, true); } }; document.addEventListener('timeupdate', stop, true); });
    await t.page.locator(CARD + '.svp-rvp').tap(); await sleep(1500);
    await press(t, '[data-r=yes]'); await sleep(1500);
    ok(row(t, 'rs1').video_status !== 'Approved' && /only seen the start/.test(await body(t)), `a video stopped at once is asked about before it is approved (${signs(t, 'rs1')})`);
    await t.ctx.close();
  }
  { // Undo after a change that went as a message
    const t = await real();
    await approveAll(t);
    await askVideo(t, 'Cut the first two seconds'); await sleep(2500);
    const line = await t.page.locator(CARD + '.svp-rvw [data-r=act]').count();
    await press(t, '[data-r=act]'); await settles(() => signs(t, 'rs1') === 'Client Approval/Client Approval/Client Approval'); await sleep(2000);
    ok(line === 1 && signs(t, 'rs1') === 'Client Approval/Client Approval/Client Approval', `Undo takes back the part they wrote about too (${signs(t, 'rs1')})`);
    await watched(t); await press(t, '[data-r=yes]'); await sleep(2000);
    ok(row(t, 'rs1').video_status !== 'Approved' && /not sent yet|Cut the first two seconds/i.test(await body(t)), `and their words stand between them and the next Approve (${signs(t, 'rs1')} | ${(await body(t)).replace(/\s+/g, ' ').slice(0, 300)})`);
    await t.ctx.close();
  }
  { // a change sent while the Undo is still on its way
    const t = await real();
    await approveAll(t);
    t.state.gatewayDelay = 2500; t.state.writeDelay = 2500;
    await press(t, '[data-r=act]'); await sleep(200);
    await askVideo(t, 'Cut the first two seconds');
    ok(await settles(() => row(t, 'rs1').video_status === 'Tweaks Needed', 20000), `asked during an Undo, it is still a change (${signs(t, 'rs1')})`);
    await sleep(4000);
    ok(/You asked for a change/.test(await body(t)), `and the post says so (${(await seen(t)).say})`);
    ok(!t.errors.length, `no page errors (${t.errors})`);
    await t.ctx.close();
  }
  { // their own new caption, then Undo
    const t = await client(browser, origin);
    await opened(t, 'rs1'); await watched(t);
    await press(t, '.svp-c-pen'); await sleep(900);
    await t.page.locator('.svp-write textarea').fill('A calmer week starts on Sunday.');
    await t.page.locator('.svp-write .svp-main1').tap();
    await settles(() => row(t, 'rs1').caption_status === 'Approved'); await sleep(2500);
    const undo = t.page.locator(CARD + '[data-r=act]');
    if (!await undo.count()) { await press(t, '[data-r=more]'); await sleep(700); await t.page.locator('#svp .svp-sheet [data-a=only-caption]').tap(); await sleep(2000); }
    await undo.tap(); await settles(() => row(t, 'rs1').caption_status === 'Client Approval'); await sleep(2000);
    ok(row(t, 'rs1').caption_status === 'Client Approval' && !/caption was just changed/i.test(await body(t)), `their own words are not announced as a change (${(await seen(t)).say})`);
    await t.ctx.close();
  }
  { // words written for a post that is removed under them
    const t = await client(browser, origin);
    await opened(t, 'rs1');
    await press(t, '.svp-c-pen'); await sleep(900);
    await t.page.locator('.svp-write textarea').fill('Words I do not want to lose.'); await sleep(500);
    Object.assign(row(t, 'rs1'), { status: 'Archived', updated_at: new Date(Date.now() + 1000).toISOString() });
    await readAgain(t.page, 'client'); await sleep(2000);
    // Back out of the caption, and out of the post if it is still up.
    await t.page.evaluate(() => history.back()); await sleep(2500);
    if (!/Your caption was not saved/.test(await body(t))) { await t.page.evaluate(() => history.back()); await sleep(3500); }
    const said = await body(t);
    ok(/Your caption was not saved/.test(said) && /Words I do not want to lose\./.test(said) && /Copy my words/.test(said), `they are handed back (${said.replace(/\s+/g, ' ').slice(0, 200)})`);
    await t.ctx.close();
  }
  { // "Look at it first", at a cover the team replaced while they wrote about it
    const t = await client(browser, origin);
    await opened(t, 'rs1'); await watched(t);
    await press(t, '[data-r=no]'); await sleep(900);
    await t.page.locator('.svp-askc button', { hasText: /^Cover$/ }).first().tap();
    await t.page.locator('.svp-askc textarea').fill('A brighter cover, please.');
    const later = new Date(Date.now() + 1000).toISOString();
    Object.assign(row(t, 'rs1'), { thumbnail_url: row(t, 'rs1').thumbnail_url + '?v=2', graphic_status_at: later, updated_at: later });
    await readAgain(t.page, 'client'); await sleep(2500);
    await t.page.locator('.svp-askc .svp-main1').tap(); await sleep(900);
    await t.page.locator('#svp .svp-sheet button', { hasText: 'Look at it first' }).tap(); await sleep(1500);
    const on = await t.page.evaluate(q => document.querySelector(q.trim()).dataset.part, CARD);
    ok(on === 'graphic', `"Look at it first" shows the new cover (${on})`);
    await t.ctx.close();
  }
  { // someone else approves while the question is up
    const t = await client(browser, origin);
    await opened(t, 'rs1'); await playOnly(t);
    await asksAbout(t, 'The music is a bit loud');
    const asked = await t.page.locator(CARD + '.svp-rvwant').count();
    const later = new Date(Date.now() + 1000).toISOString();
    for (const k of ['video', 'graphic', 'caption']) Object.assign(row(t, 'rs1'), { [k + '_status']: 'Approved', [k + '_status_at']: later });
    row(t, 'rs1').updated_at = later;
    await readAgain(t.page, 'client'); await sleep(3000);
    ok(asked === 1 && await t.page.locator('#svp .svp-rvwant').count() === 0 && !/had changed/.test(await body(t)), `an approved part is no longer asked about (${(await seen(t)).say})`);
    await t.ctx.close();
  }
}
MORE.push(minds);

(async () => {
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port;
  const engine = process.env.PHONE_NEW_ENGINE === 'webkit' ? 'webkit' : 'chromium';
  const browser = await playwright[engine].launch();
  try {
    for (const run of [choice, approve, unseen, change, offline, calendar, refused, unshown, words, links, meanwhile, month, rewrite, theirs, cover, trial, whole, apart, news, told, pictures, first, novideo, deadvideo, went, honest, slow, refusedcard, ...MORE].filter(f => !process.env.ONLY || process.env.ONLY.split(',').includes(f.name))) {
      console.log('— ' + run.name);
      await run(browser, origin).catch(e => ok(false, run.name + ' stopped: ' + String(e.message).split('\n')[0]));
    }
  } finally { await browser.close(); server.close(); }
  console.log(failures.length ? `\n${failures.length} of ${checks} failed` : `\nphone-client-next-browser: OK (${checks} checks)`);
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
