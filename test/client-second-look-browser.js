'use strict';
/*
 * THE CLIENT'S SIDE, A SECOND LOOK (big test of 26 Dec 2026). Real browser, fully offline, fictional client and cards.
 *   form      the onboarding form open twice: the page that was not typed in never writes over the newer answers, and it
 *             knows when the form was sent from the other one;
 *   change    the same part changed in two open pages of the same link: both sets of words reach the team, once;
 *   short     a short window and a long post name: the video covers neither the parts above it nor the change box.
 * Every part fails on the code before. Run one: --only=form
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const F = require('./fixtures/review-stage-fixture.js');

const ONLY = (process.argv.find(a => a.startsWith('--only=')) || '').slice(7);
const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
const { sleep } = F;
async function until(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < (ms || 12000)) { if (await fn()) return true; await sleep(60); } return false; }
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const part = async (name, fn) => {
    if (ONLY && ONLY !== name) return;
    console.log('--- ' + name + ' ---');
    try { await fn(); } catch (e) { expect(false, name + ': stopped: ' + String(e && e.message || e).split('\n')[0]); }
  };

  await part('form', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 650 }, serviceWorkers: 'block' });
    const errors = [];
    // Every send is answered here: nothing leaves the test.
    await ctx.route('**/*', route => {
      const r = route.request();
      if (r.url().startsWith(origin)) return route.continue();
      if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      if (r.method() === 'POST') return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: '{"ok":true}' });
      return route.abort();
    });
    const field = (p, k) => p.locator('[data-ob="' + k + '"]');
    const open = async () => {
      const p = await ctx.newPage();
      p.on('pageerror', e => errors.push(e.message));
      await p.goto(origin + '/index.html?onboarding=1');
      await field(p, 'first_name').waitFor();
      return p;
    };
    const first = await open();
    await field(first, 'first_name').fill('Test');
    await field(first, 'email').fill('test@example.invalid');
    await first.locator('[data-ob-multi="music"] input[value="piano"]').evaluate(i => i.click());
    await sleep(900);
    const second = await open();
    expect(await field(second, 'first_name').inputValue() === 'Test', 'form: a second page starts with the answers so far');
    await field(second, 'process').fill('Three long calls and a plan.');
    await second.locator('[data-ob-multi="music"] input[value="piano"]').evaluate(i => i.click());
    await sleep(900);
    expect(await field(first, 'process').inputValue() === 'Three long calls and a plan.', 'form: the first page shows what was written on the second');
    expect(!await first.locator('[data-ob-multi="music"] input[value="piano"]').isChecked(), 'form: and what was taken off there is off');
    await second.goto('about:blank');
    await first.goto('about:blank');
    const later = await open();
    expect(await field(later, 'process').inputValue() === 'Three long calls and a plan.', 'form: both closed, the older page last: the newer answers are still there');
    const other = await open();
    const missing = ['last_name', 'phone', 'ideal_customer', 'pain_points', 'desired_outcomes', 'success'];
    for (const k of missing) await field(later, k).fill('An answer');
    await later.locator('input[name="subtitle_pick"]').first().evaluate(i => i.click());
    await later.locator('#obSubmit').click();
    await later.locator('.ob-thanks').waitFor();
    expect(await until(() => other.locator('.ob-thanks').count(), 3000), 'form: sent from one page, the other one says so too');
    await other.goto('about:blank');
    expect(!await later.evaluate(() => localStorage.getItem('syncview_onboarding_draft_v1')), 'form: and no unfinished copy is left behind');
    expect(!errors.length, 'form: no page errors (' + errors.join(' | ') + ')');
    await ctx.close();
  });

  const url = origin + '/index.html?' + new URLSearchParams({ c: F.CLIENT, v: 'calendar', tab: 'review', t: F.TOKEN });
  const live = { stage: 'client', flags: 'on', polish: true, linkedParts: true, mergeComments: true, nativeReceipts: true, project: true, creates: true };
  const stage = p => p.locator('#svReviewStage');

  await part('change', async () => {
    const t = await F.open(browser, origin, Object.assign({}, live, { width: 1366, height: 768 }));
    const two = await t.ctx.newPage();
    await Promise.all([t.page, two].map(p => p.goto(url)));
    await F.waitNew(t);
    await stage(two).locator('#dec [data-chg="video"]').waitFor();
    await sleep(1200);
    const ask = async (p, words) => {
      await stage(p).locator('#dec [data-chg="video"]').click();
      await stage(p).locator('#ta:visible').first().fill(words);
      await stage(p).locator('#sendBtn').click();
    };
    const card = t.state.cards[0], times = w => JSON.parse(card.video_tweaks).filter(n => n.body === w && n.is_tweak).length;
    await ask(t.page, 'Shorter, please.');
    await until(() => card.video_status === 'Tweaks Needed' && times('Shorter, please.') === 1);
    await sleep(800);
    await ask(two, 'And louder music.');
    await until(() => times('And louder music.') === 1, 8000);
    await sleep(1500);
    expect(times('Shorter, please.') === 1 && times('And louder music.') === 1, 'change: both requests reach the team, once each (' + times('Shorter, please.') + ', ' + times('And louder music.') + ')');
    expect(card.video_status === 'Tweaks Needed', 'change: the video still waits for its changes (' + card.video_status + ')');
    const seen = await stage(two).evaluate(h => h.shadowRoot.getElementById('rsApp').textContent);
    expect(!/Not saved|from another tab/.test(seen) && seen.includes('And louder music.'), 'change: the second page shows them in the conversation, and no failure');
    expect(!t.errors.length, 'change: no page errors (' + t.errors.join(' | ') + ')');
    await t.ctx.close();
  });

  await part('short', async () => {
    for (const [width, height] of [[1024, 600], [1366, 600], [1024, 650]]) {
      const t = await F.open(browser, origin, Object.assign({}, live, { width, height }));
      t.state.cards[0].name = 'A really long post name that a busy team wrote without thinking about how much room it takes';
      await t.page.goto(url);
      await F.waitNew(t);
      await sleep(900);
      await stage(t.page).locator('#dec [data-chg="video"]').click();
      await sleep(700);
      const at = await stage(t.page).evaluate(h => {
        const box = s => h.shadowRoot.querySelector(s).getBoundingClientRect();
        return { steps: box('.stp').bottom, top: box('.fv-player').top, bottom: box('.fv-player').bottom, words: box('#ta').top };
      });
      expect(at.top >= at.steps && at.bottom <= at.words, 'short: ' + width + ' x ' + height + ': the video is between the parts and the change box (' + JSON.stringify(at) + ')');
      await t.ctx.close();
    }
  });

  await browser.close();
  server.close();
  console.log(failures.length ? '\n' + failures.length + ' failure(s)' : '\nclient-second-look-browser: all passed');
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
