'use strict';
/*
 * A CLIENT SEES A POST THAT HAS A PART MARKED N/A (Sidney, 23 Dec 2026; repairs/2026-12-23-hidden-posts-old-files-warnings.md).
 * With Collaborative mode off, a client link shows only finished posts. A post with no thumbnail or no caption (that part
 * says N/A) never counted as finished, so it stayed hidden, even once posted. On the client's Sheet, Month and Week:
 *   shown   every part finished; one or two parts N/A and the rest finished
 *   hidden  a part still being worked on, N/A beside it or not; all three N/A (a scrapped clip)
 * Fully offline, fictional client and cards, dated today. CLIENT_NA_SHOT_DIR saves screenshots.
 */
const path = require('node:path');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, TOKEN, SLUG, FRAME, open, sleep } = require('./fixtures/review-stage-fixture.js');

const SHOTS = process.env.CLIENT_NA_SHOT_DIR || '';
let checks = 0;
const failures = [];
const expect = (value, message) => { if (value) { checks++; console.log('  ok  ' + message); } else { failures.push(message); console.error('FAIL  ' + message); } };
// [name, video, thumbnail, caption, shown to the client]
const CARDS = [
  ['All parts posted', 'Posted', 'Posted', 'Posted', true],
  ['No thumbnail, posted', 'Posted', 'N/A', 'Posted', true],
  ['Only a video, scheduled', 'Scheduled', 'N/A', 'N/A', true],
  ['No video, approved', 'N/A', 'Approved', 'Approved', true],
  ['No thumbnail, caption open', 'Approved', 'N/A', 'In Progress', false],
  ['No caption, with the team', 'For SMM Approval', 'Approved', 'N/A', false],
  ['Scrapped clip', 'N/A', 'N/A', 'N/A', false],
];

(async () => {
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    const t = await open(browser, origin, { stage: 'client', flags: 'off', collab: false });
    const d = new Date(), today = [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
    t.state.cards.splice(0, t.state.cards.length, ...CARDS.map(([name, v, g, c], i) => ({
      id: 'na' + i, client: SLUG, name, status: v === 'N/A' ? (g === 'N/A' ? 'N/A' : g) : v, order_index: i + 1, updated_at: '2026-10-10T12:00:00.000Z', scheduled_date: today,
      video_status: v, graphic_status: g, caption_status: c, asset_url: FRAME, thumbnail_url: '', caption: 'A fixture caption.', video_tweaks: '[]', graphic_tweaks: '[]', caption_tweaks: '[]', comments: [], graphic_comments: [], caption_comments: [] })));
    await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
    await t.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && (calState.posts || []).length > 0, null, { timeout: 30000 });
    for (const view of ['organizer', 'month', 'week']) {
      await t.page.evaluate(v => onCalViewChange(v), view);
      await t.page.waitForFunction(v => calState.view === v, view, { timeout: 15000 });
      await sleep(1200);
      const seen = await t.page.evaluate(names => {
        const more = document.querySelector('.view-section.active') || document.body;
        const words = more.innerText + ' ' + Array.from(more.querySelectorAll('input,textarea,[data-tip],[aria-label]')).map(e => [e.value, e.dataset.tip, e.getAttribute('aria-label')].join(' ')).join(' ');
        const ids = new Set(Array.from(more.querySelectorAll('[data-pid],[data-post-id],[data-id]')).map(e => e.dataset.pid || e.dataset.postId || e.dataset.id));
        return names.map((n, i) => ids.has('na' + i) || words.includes(n));
      }, CARDS.map(c => c[0]));
      CARDS.forEach(([name, , , , shown], i) => expect(seen[i] === shown, `${view}: "${name}" is ${shown ? 'shown' : 'hidden'}`));
      if (SHOTS) await t.page.screenshot({ path: path.join(SHOTS, 'client-' + view + '.png') });
    }
    expect(!t.errors.length, 'no page errors (' + t.errors.join(' | ') + ')');
    await t.ctx.close();
  } finally { await browser.close(); server.close(); }
  console.log(failures.length ? `\nclient-na-posts-browser: ${failures.length} FAILED` : `\nclient-na-posts-browser: ${checks} checks passed`);
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
