'use strict';
/*
 * The Review page chooses the cards for its strip from each card's parts alone (owner, 2026-12-05: the first paint of
 * Review on a client with about 126 cards was one task of 0.6 to 1.3 seconds). The strip is chosen many times in one
 * draw, and each time every card's whole model was built, its conversation included, only to read the parts.
 *
 * This suite holds that: the light reading of a card's parts is exactly the parts of its whole model, for every card;
 * choosing the strip builds a conversation only for the cards that end up on it; and the strip lists the cards that
 * wait on the reviewer, in date order.
 * Fully offline, fictional client and cards.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet, cards } = require('../qa/calendar-scroll-perf/measure.js');

const failures = [];
let checks = 0;
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else { checks++; } }
const N = 60;

(async () => {
  const server = await serveStatic();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  try {
    // A mix: most cards wait on nobody here, some wait on the SMM's review, with notes on every card.
    const list = cards(N).map((c, i) => ({ ...c,
      scheduled_date: '2026-12-' + String(1 + (i * 7) % 28).padStart(2, '0'),
      video_status: i % 6 === 0 ? 'For SMM Approval' : 'In Progress', graphic_status: i % 9 === 0 ? 'For SMM Approval' : 'Approved', caption_status: 'Approved',
      video_comments: [{ id: 'n' + i, body: 'A note on card ' + i, created_at: '2026-12-01T10:00:00.000Z', role: 'smm', author: 'Browser Staff' }] }));
    const { page, errors } = await openSheet(browser, origin, N, { cards: list, flags: { review_stage_client_pages: { all: true } } });
    await page.evaluate(() => { calState.view = 'review'; _calRenderShell(); _calRenderBody(); });
    await page.waitForFunction(() => typeof _rsCalPosts === 'function' && typeof R === 'object' && R.S && R.root, null, { timeout: 15000 });
    await page.waitForTimeout(500);

    const r = await page.evaluate(() => {
      const mode = R.mode;
      const same = calState.posts.every(p => JSON.stringify(_rsParts(p, mode, null)) === JSON.stringify(_rsModel(p, mode, null).parts));
      let threads = 0; const th = _rsThread;
      window._rsThread = function () { threads++; return th.apply(this, arguments); };
      const strip = _rsCalPosts();
      window._rsThread = th;
      const waits = calState.posts.filter(p => _rsModel(p, mode, null).parts.some(x => x.st === 'wait') && (mode !== 'smm' || _calHasMedia(p))).map(p => p.id).sort();
      const dates = strip.map(m => String(m.post.scheduled_date || '').slice(0, 10));
      return { mode, same, threads, strip: strip.length, ids: strip.map(m => m.id).sort().join(','), waits: waits.join(','), sorted: dates.every((d, i) => !i || dates[i - 1] <= d), posts: calState.posts.length, hasThread: strip.every(m => Array.isArray(m.thread)) };
    });
    expect(r.posts === N, `the client's cards are loaded (${r.posts})`);
    expect(r.same, 'the light reading of the parts is the whole model\'s parts, for every card');
    expect(r.strip > 0 && r.strip < N, `the strip holds some of the cards, not all (${r.strip} of ${N})`);
    expect(r.ids === r.waits, 'the strip is exactly the cards that wait on this reviewer');
    expect(r.sorted, 'in date order');
    expect(r.threads === r.strip, `a conversation is built only for the cards on the strip (${r.threads} built for ${r.strip} cards)`);
    expect(r.hasThread, 'and each card on the strip carries its conversation');
    const once = await page.evaluate(() => {
      const draw = window._rsThread;
      let count = 0;
      window._rsThread = function () { count++; return draw.apply(this, arguments); };
      try {
        R.S.curId = null;
        _rsRender({ force: true });
        const first = count;
        const current = calState.posts.find(p => p.id === R.S.curId);
        current.name = 'Changed while reviewing';
        count = 0;
        _rsRender({ force: true });
        return { first, second: count, title: R.root.querySelector('.chipp.cur .cn')?.textContent };
      } finally { window._rsThread = draw; }
    });
    expect(once.first === r.strip && once.second === r.strip,
      'one conversation per card on each draw (' + once.first + ', ' + once.second + ' for ' + r.strip + ')');
    expect(once.title === 'Changed while reviewing', 'the next draw reads fresh data');

    const style = await page.evaluate(() => {
      const el = document.createElement('style');
      el.textContent = [
        '.unrelated { color: red }',
        '.cal-notes .fv-private { color: red }',
        'html .fv-player-sample { color: green }',
        '@media (max-width: 999px) { html[data-theme="dark"] .fv-small { color: blue } .other { color: red } }',
        '@keyframes fvExample { from { opacity: 0 } to { opacity: 1 } }',
      ].join('\n');
      document.head.append(el);
      try {
        const rule = el.sheet.cssRules[0], original = rule.cssText;
        let read = 0;
        Object.defineProperty(rule, 'cssText', { get() { read++; return original; } });
        const text = _rsPlayerCss();
        return {
          read, used: R.root.getElementById('rsFvCss').textContent.includes('.fv-'),
          player: text.includes('.fv-player-sample') && !text.includes('html .fv-player-sample'),
          small: text.includes('@media (max-width: 999px)') && text.includes(':host([data-theme="dark"]) .fv-small'),
          motion: text.includes('@keyframes fvExample'),
          unrelated: /fv-private|\.unrelated|\.other \{/.test(text),
        };
      } finally { el.remove(); }
    });
    expect(style.used && style.player && style.small && style.motion && !style.unrelated,
      'the player still gets its own page rules, small screen and dark variants, and animations');
    expect(!style.read, 'unrelated rules are skipped before reading their full text');
    expect(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error(`\n${failures.length} check(s) failed`); process.exit(1); }
  console.log(`review-strip-light-choice-browser: ${checks} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
