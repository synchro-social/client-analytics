'use strict';
/*
 * THE CLIENT'S PHONE PAGE AS IT IS TODAY (?phone=new): nothing is approved that they did not see.
 *   - a new video under the same link (only the part's own time tells) is not approved by a page that still shows the old one;
 *   - leaving the app right after Approve does not send it before the server has been asked whether the team changed it.
 *   - the finish does not count an answer that was not saved;
 *   - a deleted message is not shown as sent;
 *   - a caption rewrite that expired is not lost;
 *   - words typed in another tab of the same link survive.
 * Real browser, fully offline, the shared mocked backend (one fictional client). PHONE_NEW_ENGINE=webkit runs it in WebKit.
 * Run: node test/client-phone-unsent-browser.js
 */
const playwright = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { open, sleep, CLIENT, TOKEN } = require('./fixtures/review-stage-fixture.js');

const failures = [];
let checks = 0;
function ok(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

const CARD = '#svp .svp-rvc:not([inert]) ';
const WAS = '2026-10-01T09:00:00.000Z';
async function client(browser, origin, change) {
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true } });
  t.state.cards = t.state.cards.filter(c => c.id === 'rs1');
  Object.assign(t.state.cards[0], { video_status_at: WAS, graphic_status_at: WAS, caption_status_at: WAS });
  if (change) change(t.state.cards);
  t.page.setDefaultTimeout(10000);
  await t.page.addInitScript(() => { try { localStorage.setItem('sv-phone-ui', 'new'); } catch (e) {} });
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => document.querySelector('#svp .svp-rvc:not([inert]) .svp-pair button'), null, { timeout: 30000 });
  await sleep(1500);
  return t;
}
const row = t => t.state.cards.find(c => c.id === 'rs1');
// Every save of an approval of the video the server was asked for, whichever way it went.
const approvals = t => t.state.attempts.filter(a => a.body.status === 'approved' && a.body.team !== 'graphics' || a.body.post && a.body.post.video_status === 'Approved').length;
const said = t => t.page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
// They play the video past its start before they answer.
async function watch(t) {
  await t.page.locator(CARD + '.svp-rvp').tap(); await sleep(700);
  await t.page.evaluate(q => { const v = document.querySelector(q + 'video'); if (v) v.playbackRate = 4; }, CARD); await sleep(1800);
  await t.page.evaluate(q => { const v = document.querySelector(q + 'video'); if (v) { v.playbackRate = 1; v.pause(); } }, CARD); await sleep(900);
}
const approve = t => t.page.locator(CARD + '[data-r=yes]').tap();
const leave = t => t.page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });

async function newCut(browser, origin) {
  const t = await client(browser, origin);
  await watch(t);
  row(t).video_status_at = '2026-10-02T09:00:00.000Z';      // taken back and sent again, the same link
  await approve(t); await sleep(4000);
  ok(!approvals(t) && row(t).video_status === 'Client Approval', `a new video under the same link is not approved by a page that showed the old one (sent ${approvals(t)}, ${row(t).video_status})`);
  ok(/video was just changed|team changed this post/i.test(await said(t)), `and it says so (${(await said(t)).slice(0, 200)})`);
  await t.ctx.close();
}
async function unchanged(browser, origin) {
  const t = await client(browser, origin);
  await watch(t); await approve(t); await sleep(4000);
  ok(approvals(t) > 0 && row(t).video_status === 'Approved', `an unchanged video is approved as before (sent ${approvals(t)}, ${row(t).video_status})`);
  await t.ctx.close();
}
async function leftAtOnce(browser, origin) {
  const t = await client(browser, origin);
  await watch(t);
  row(t).video_status_at = '2026-10-02T09:00:00.000Z';
  t.state.postsDelay = 4000;              // a slow line: the question is still out when they switch app
  await approve(t); await sleep(400); await leave(t); await sleep(1500);
  ok(!approvals(t), `leaving at once does not send an approval the server has not been asked about (sent ${approvals(t)})`);
  await sleep(6000);
  ok(!approvals(t) && row(t).video_status === 'Client Approval', `and once it has answered, the changed video is still not approved (sent ${approvals(t)}, ${row(t).video_status})`);
  await t.ctx.close();
}

// The page closed before the answer came: it is kept on the phone, and goes after the next opening has asked.
async function closedAtOnce(browser, origin) {
  const t = await client(browser, origin);
  await watch(t);
  t.state.postsDelay = 6000;
  await approve(t); await sleep(400); await leave(t); await sleep(300);
  t.state.postsDelay = 0;
  await t.page.reload({ waitUntil: 'domcontentloaded' }); await sleep(12000);
  ok(approvals(t) > 0 && row(t).video_status === 'Approved', `closed before the server answered, the approval goes at the next opening (sent ${approvals(t)}, ${row(t).video_status})`);
  await t.ctx.close();
}

const wordsNow = t => t.page.evaluate(() => JSON.parse(localStorage.getItem('sv-phone-client-words-v1') || '{}'));
// The team took the video back just before they pressed: nothing is saved, and the finish must not say the team has it.
async function refused(browser, origin) {
  const t = await client(browser, origin, cards => Object.assign(cards[0], { graphic_status: 'Approved', caption_status: 'Approved' }));
  await watch(t);
  row(t).video_status = 'Kasper Approval'; row(t).video_status_at = '2026-10-02T09:00:00.000Z';
  await approve(t); await sleep(5000);
  await t.page.locator(CARD + '.svp-pair button').filter({ hasText: 'Done' }).tap(); await sleep(2000);
  const text = await said(t);
  ok(!approvals(t) && !/Your team has your answers|thank you/.test(text), `an answer that was not saved is not counted at the finish (${text.slice(0, 200)})`);
  await t.ctx.close();
}
// A message that did not go, deleted by them, no longer stands on the part as their message to the team.
async function deleted(browser, origin) {
  const t = await client(browser, origin);
  await watch(t); await approve(t); await sleep(4000);
  await t.page.locator(CARD + '[data-p=video]').tap(); await sleep(1500);
  t.state.writeRefuse = 99;
  await t.page.locator(CARD + '[data-r=no]').tap(); await sleep(700);
  await t.page.locator('.svp-askc textarea').fill('A bigger title after all'); await t.page.locator('.svp-askc .svp-main1').tap(); await sleep(4000);
  await t.page.locator(CARD + '[data-p=video]').tap(); await sleep(1500);
  const before = await said(t);
  await t.page.locator(CARD + '[data-r=notes]').tap(); await sleep(1500);
  await t.page.locator('[data-k=fail]').last().tap(); await sleep(600);
  await t.page.locator('.svp-sheet .svp-main2').last().tap(); await sleep(1500);
  await t.page.keyboard.press('Escape'); await sleep(1500);
  await t.page.locator(CARD + '[data-p=video]').tap().catch(() => {}); await sleep(1500);
  const after = await t.page.evaluate(q => document.querySelector(q)?.innerText.replace(/\s+/g, ' ') || '', CARD);
  ok(/Your message to your team/.test(before) && !/Your message to your team/.test(after), `once deleted, it is not shown as sent (before ${/Your message to your team/.test(before)}, after: ${after.slice(0, 200)})`);
  await t.ctx.close();
}
// A new caption kept for more than a week without reaching the server is not lost: it is back in its box.
async function oldCaption(browser, origin) {
  const t = await client(browser, origin);
  const slug = await t.page.evaluate(() => { try { return calClientSlug(calState.client); } catch (e) { return ''; } });
  await t.page.evaluate(slug => {
    const e = { kind: 'approve', pid: 'rs1', comp: 'caption', at: Date.now() - 8 * 864e5, seen: {}, serverStatus: { caption: 'Client Approval' }, prev: {}, edits: { caption: 'My own better words.' }, note: { id: 'n1', role: 'client', body: 'Caption changed', created_at: '2026-10-01T00:00:00.000Z' } };
    localStorage.setItem('sv-client-review-queue-v1', JSON.stringify({ [slug + '|rs1|caption']: e }));
  }, slug || 'fixturestudio');
  await t.page.reload({ waitUntil: 'domcontentloaded' }); await sleep(8000);
  const kept = Object.entries(await wordsNow(t)).find(([k]) => /rs1\|caption-words$/.test(k));
  ok(kept && kept[1].t === 'My own better words.', `an expired caption rewrite keeps their words (${JSON.stringify(await wordsNow(t))})`);
  await t.ctx.close();
}
// Words typed in another tab of the same link survive an answer given in this one.
async function twoTabs(browser, origin) {
  const t = await client(browser, origin);
  await watch(t);
  await t.page.evaluate(() => { const k = 'sv-phone-client-words-v1', all = JSON.parse(localStorage.getItem(k) || '{}'); all['other|tab|draft'] = { t: 'typed in the other tab', at: Date.now() }; localStorage.setItem(k, JSON.stringify(all)); });
  await approve(t); await sleep(4000);
  ok((await wordsNow(t))['other|tab|draft']?.t === 'typed in the other tab', `the other tab's words are still there (${JSON.stringify(await wordsNow(t))})`);
  await t.ctx.close();
}

(async () => {
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await playwright[process.env.PHONE_NEW_ENGINE === 'webkit' ? 'webkit' : 'chromium'].launch();
  try { for (const run of [newCut, unchanged, leftAtOnce, closedAtOnce, refused, deleted, oldCaption, twoTabs].filter(f => !process.env.ONLY || process.env.ONLY.split(',').includes(f.name))) { console.log('- ' + run.name); await run(browser, origin); } }
  finally { await browser.close(); server.close(); }
  console.log(`\n${checks - failures.length}/${checks} checks pass`);
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
