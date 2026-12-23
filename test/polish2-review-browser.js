'use strict';
/*
 * POLISH AUDIT 18 NOV 2026, SECOND PASS, THE REVIEW PAGES (docs/qa/polish-2026-11-18/REPORT.md).
 *
 * FINDING 17, the client's link: after "Approve the video" the page moves to the thumbnail and showed an empty box
 * for about a second, until the picture arrived. While the picture is on its way the frame now carries a moving
 * sheen (still, under "reduce motion"), and loses it when the picture arrives or fails. Nothing else about the frame
 * changes: same place, same size. Checked at 1440 and 390 wide, Chromium and WebKit, with the picture held back.
 *
 * FINDING 18, Kasper's board: Redo and Ask for a change both send a part back and nothing said how they differ.
 * Each button's tooltip now says what it sends. The words on the buttons are unchanged.
 *
 * Real browsers, fully offline, the shared mocked backend (one fictional client).
 * Run: node test/polish2-review-browser.js
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium, webkit } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const F = require('./fixtures/review-stage-fixture.js');

const failures = [];
let checks = 0;
function expect(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

const SLOW = 'https://media.fixture.test/poster-held-back.png';
const PNG = fs.readFileSync(path.join(__dirname, 'fixtures', 'frameio-viewer-poster-vertical.png'));
const stateWith = stage => { const cards = F.cards(stage); cards[0].thumbnail_url = SLOW; return { cards, upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 }; };
const frame = t => t.page.evaluate(() => {
  const root = document.getElementById('svReviewStage').shadowRoot, bt = root.getElementById('bigthumb'), img = root.getElementById('bigthumbImg');
  const r = bt.getBoundingClientRect(), cs = getComputedStyle(bt);
  const visible = el => !!el?.getClientRects().length;
  return { art: visible(bt.querySelector('.si-art svg')), inList: visible(root.querySelector('.si .si-art svg')),
    unavailable: img.hidden && visible(root.getElementById('tframe')) && /unavailable/.test(root.getElementById('tframe').textContent),
    shown: r.width > 0 && r.height > 0, loading: bt.classList.contains('loading'), sheen: cs.backgroundImage !== 'none', moving: cs.animationName !== 'none' && parseFloat(cs.animationDuration) > 0.5,
    picture: !!(img.complete && img.naturalWidth) && getComputedStyle(img).opacity === '1' && !img.hidden, box: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)].join(',') };
});

async function clientThumb(engine, name, origin, size, how) {
  const browser = await engine.launch({ headless: true });
  try {
    const tag = name + ' ' + size.width + (how.fail ? ', the picture never arrives' : how.calm ? ', reduce motion' : '');
    console.log('--- ' + tag + ': the thumbnail step while its picture is on the way (finding 17) ---');
    // The fixture's own page, with the hold on the picture in place before the link is opened (F.openClient's two steps).
    const t = await F.open(browser, origin, { stage: 'client', flags: 'on', polish: true, tab: 'review', width: size.width, height: size.height, state: stateWith('client'),
      context: Object.assign({ reducedMotion: how.calm ? 'reduce' : 'no-preference' }, size.width < 800 ? { hasTouch: true, isMobile: engine === chromium } : {}) });
    let release; const held = new Promise(resolve => { release = resolve; });
    await t.page.route(SLOW + '*', async route => { await held; return how.fail ? route.abort() : route.fulfill({ status: 200, contentType: 'image/png', body: PNG, headers: { 'access-control-allow-origin': '*' } }); });
    await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: F.CLIENT, v: 'calendar', tab: 'review', t: F.TOKEN }), { waitUntil: 'domcontentloaded' });
    await F.waitNew(t);
    await F.sleep(800);
    await F.inS(t.page, '.b-ok').first().click();
    await t.page.waitForFunction(() => { const r = document.getElementById('svReviewStage').shadowRoot; const b = r.getElementById('bigthumb'); return b && b.getBoundingClientRect().height > 0; }, null, { timeout: 15000 });
    await F.sleep(500);
    const waiting = await frame(t);
    expect(waiting.shown && !waiting.picture, 'after Approve the video the page is on the thumbnail and its picture has not arrived yet');
    // A phone shows one post and no list of posts (195, the phone review): only the big thumbnail has an icon there.
    const list = size.width > 767;
    expect(waiting.art && waiting.inList === list, list ? 'the waiting thumbnail and its queue entry keep their picture icons' : 'the waiting thumbnail keeps its picture icon');
    expect(waiting.loading && waiting.sheen, 'the frame shows it is loading instead of standing empty');
    expect(how.calm ? !waiting.moving : waiting.moving, how.calm ? 'with reduce motion nothing moves' : 'the sheen moves');
    release();
    await t.page.waitForFunction(() => !document.getElementById('svReviewStage').shadowRoot.getElementById('bigthumb').classList.contains('loading'), null, { timeout: 10000 }).catch(() => {});
    await F.sleep(300);
    const done = await frame(t);
    expect(!done.art && (how.fail ? done.unavailable && done.inList === list : !done.inList),
      how.fail ? 'the frame reports the missing picture and the queue keeps an icon' : 'the pictures replace both icons');
    expect(!done.loading && !done.sheen, how.fail ? 'when the picture fails the sheen stops' : 'when the picture arrives the sheen is gone');
    if (!how.fail) expect(done.picture, 'and the picture is shown');
    if (!how.fail) expect(done.box === waiting.box, 'the frame did not move or change size when the picture arrived (' + waiting.box + ' then ' + done.box + ')');
    expect(t.errors.length === 0, 'no page errors (' + t.errors.slice(0, 2).join(' | ') + ')');
    await t.ctx.close();
  } finally { await browser.close(); }
}

async function kasperTips(engine, name, origin) {
  const browser = await engine.launch({ headless: true });
  try {
    console.log('--- ' + name + ': Kasper\'s Redo and Ask for a change say how they differ (finding 18) ---');
    const t = await F.open(browser, origin, { stage: 'kasper', flags: 'on', staff: F.STAFF, expectNew: true, mergeComments: true, width: 1440, height: 900 });
    await t.page.goto(origin + '/index.html#kasper', { waitUntil: 'domcontentloaded' });
    await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
    await t.page.evaluate(client => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([client]); } catch (e) {} navTo('kasper'); }, F.CLIENT);
    await F.waitNew(t);
    await F.openReviewMenu(t.page, 'more');
    const redo = F.inS(t.page, '.b-redo').first();
    await redo.waitFor({ timeout: 20000 });
    await redo.hover();
    const globalTip = t.page.locator('#globalTooltip');
    await globalTip.waitFor();
    expect((await globalTip.textContent()) === (await redo.getAttribute('data-tip')) &&
      await redo.getAttribute('title') === null, 'Redo uses the styled tooltip in More');
    const tips = await t.page.evaluate(() => { const r = document.getElementById('svReviewStage').shadowRoot; const one = s => { const b = Array.from(r.querySelectorAll(s)).find(x => x.getClientRects().length); return b ? { title: b.getAttribute('data-tip') || '', text: b.textContent.trim() } : null; }; return { redo: one('.b-redo'), ask: one('.rv-col .b-chg[data-chg="video"]') }; });
    expect(tips.redo && /^Redo/.test(tips.redo.text) && tips.ask && /^Change$/.test(tips.ask.text), 'More has Redo, the video has its own Change (' + (tips.redo && tips.redo.text) + ', ' + (tips.ask && tips.ask.text) + ')');
    expect(tips.redo && /nothing to write/i.test(tips.redo.title) && /general note/.test(tips.redo.title), 'Redo\'s tooltip says it sends a general note with nothing to write ("' + (tips.redo && tips.redo.title) + '")');
    expect(tips.ask && /^You write what to change on the video/.test(tips.ask.title), 'Ask for a change\'s tooltip says you write what to change ("' + (tips.ask && tips.ask.title) + '")');
    await t.page.keyboard.press('Escape');
    const ask = F.inS(t.page, '.rv-col .b-chg[data-chg="video"]').first();
    await ask.hover();
    await globalTip.waitFor();
    expect((await globalTip.textContent()) === tips.ask.title && await ask.getAttribute('title') === null, 'the request shows its own styled hint');
    expect(t.errors.length === 0, 'no page errors (' + t.errors.slice(0, 2).join(' | ') + ')');
    await t.ctx.close();
    // A client's link is as it was: no tooltip on its Ask for a change at full width.
    const c = await F.openClient(browser, origin, { flags: 'on', polish: true, tab: 'review', width: 1440, height: 900 });
    await F.waitNew(c); await F.sleep(600);
    const clientTitle = await c.page.evaluate(() => { const b = document.getElementById('svReviewStage').shadowRoot.querySelector('.b-ask[data-chg]'); return b ? b.getAttribute('data-tip') ?? b.getAttribute('title') : 'no button'; });
    expect(clientTitle === null, 'a client\'s Ask for a change is unchanged (tooltip: ' + clientTitle + ')');
    await c.ctx.close();
  } finally { await browser.close(); }
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  try {
    for (const [engine, name] of [[chromium, 'Chromium'], [webkit, 'WebKit']]) {
      await clientThumb(engine, name, origin, { width: 1440, height: 900 }, {});
      await clientThumb(engine, name, origin, { width: 390, height: 844 }, {});
    }
    await clientThumb(chromium, 'Chromium', origin, { width: 390, height: 844 }, { calm: true });
    await clientThumb(chromium, 'Chromium', origin, { width: 1440, height: 900 }, { fail: true });
    await kasperTips(chromium, 'Chromium', origin);
  } finally { server.close(); }
  if (failures.length) { console.error('\npolish2-review-browser: ' + failures.length + ' of ' + checks + ' check(s) failed'); process.exit(1); }
  console.log('\npolish2-review-browser: ' + checks + ' checks passed');
})().catch(error => { console.error(error && error.stack || error); process.exit(1); });
