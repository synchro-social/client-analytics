'use strict';
/*
 * KASPER'S BOARD WITH NOTHING TO REVIEW (polish audit 18 Nov 2026, finding 15).
 *
 * With an empty queue the board shows an "All caught up" card that also lists every card that is with the editors.
 * On 18 Nov that list was 30 rows: the card was 2080px tall in a 744px space that centred it, so its top 526px,
 * heading included, sat above the page where no scroll reaches. Now a card taller than its space starts at the top
 * and the space scrolls; a card that fits is still centred.
 *
 * Real browser, fully offline, the shared mocked backend (one fictional client). Checked at 1440x900 and 1280x720.
 * Run: node test/polish-kasper-empty-board-browser.js
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, SLUG, FRAME, STAFF, open } = require('./fixtures/review-stage-fixture.js');

const failures = [];
let checks = 0;
function expect(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

// Cards Kasper sent back for changes: nothing waits for him, and each of these is "with the editors".
function withEditors(count) {
  return Array.from({ length: count }, (_, i) => ({
    id: 'ke' + i, client: SLUG, name: 'Sent back ' + (i + 1), status: 'Tweaks Needed', order_index: i + 1, updated_at: '2026-11-17T12:00:00.000Z',
    scheduled_date: '2026-12-' + String(1 + (i % 28)).padStart(2, '0'), video_status: 'Tweaks Needed', graphic_status: 'Approved', caption_status: 'Approved',
    asset_url: FRAME, thumbnail_url: '', caption: 'A short fixture caption.', kasper_finished_at: '2026-11-17T12:00:00.000Z', kasper_seen: true,
    video_tweaks: JSON.stringify([{ id: 'n' + i, role: 'kasper', author: 'Kasper', body: 'Please tighten the first two seconds.', created_at: '2026-11-17T11:59:00.000Z', is_tweak: true, audience: 'team' }]),
    graphic_tweaks: '[]', caption_tweaks: '[]', comments: [], graphic_comments: [], caption_comments: [],
  }));
}

async function board(browser, origin, count, size) {
  const state = { cards: withEditors(count), upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: [] };
  const t = await open(browser, origin, { stage: 'kasper', flags: 'on', staff: STAFF, expectNew: true, mergeComments: true, state, width: size.width, height: size.height });
  await t.page.goto(origin + '/index.html#kasper', { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
  await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([name]); } catch (e) {} navTo('kasper'); }, CLIENT);
  try { await t.page.locator('.rc-card').waitFor({ timeout: 20000 }); }
  catch (e) { throw new Error('the empty board did not appear; the page shows: ' + (await t.page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 300) + ' | errors: ' + t.errors.join(' | ')); }
  await t.page.waitForTimeout(600);
  const m = await t.page.locator('.rc-card').evaluate(card => {
    const recap = card.parentElement, h3 = card.querySelector('h3');
    const box = el => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, height: r.height }; };
    const before = { card: box(card), recap: box(recap), h3: box(h3), rows: card.querySelectorAll('.rc').length, scrollable: recap.scrollHeight > recap.clientHeight + 1 };
    recap.scrollTop = recap.scrollHeight;
    const last = card.querySelector('.rc:last-child');
    const end = { lastBottom: last ? last.getBoundingClientRect().bottom : 0, recapBottom: recap.getBoundingClientRect().bottom, scrolled: recap.scrollTop };
    recap.scrollTop = 0;
    return { before, end, heading: h3.textContent, page: document.documentElement.scrollHeight - window.innerHeight };
  });
  return { t, m };
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  try {
    for (const size of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }]) {
      const tag = size.width + 'x' + size.height;
      const { t, m } = await board(browser, origin, 30, size);
      expect(m.before.rows === 30 && /All caught up/.test(m.heading), tag + ': the empty board lists the 30 cards with the editors (' + m.before.rows + ')');
      expect(m.before.card.height > m.before.recap.height, tag + ': the list is taller than its space (' + Math.round(m.before.card.height) + 'px in ' + Math.round(m.before.recap.height) + 'px), the case that was cut off');
      expect(m.before.h3.top >= m.before.recap.top - 1, tag + ': the "All caught up" heading is on screen, not above the page (heading ' + Math.round(m.before.h3.top) + ', space starts ' + Math.round(m.before.recap.top) + ')');
      expect(m.before.card.top >= m.before.recap.top - 1, tag + ': the card starts at the top of its space (' + Math.round(m.before.card.top - m.before.recap.top) + 'px)');
      expect(m.before.scrollable && m.end.scrolled > 0 && m.end.lastBottom <= m.end.recapBottom + 1, tag + ': the space scrolls and the last row can be reached');
      expect(t.errors.length === 0, tag + ': no page errors (' + t.errors.slice(0, 2).join(' | ') + ')');
      await t.ctx.close();
    }
    // A short list still sits in the middle.
    const { t, m } = await board(browser, origin, 2, { width: 1440, height: 900 });
    const above = m.before.card.top - m.before.recap.top, below = m.before.recap.bottom - m.before.card.bottom;
    expect(m.before.rows === 2 && !m.before.scrollable, 'a short list needs no scrolling');
    expect(above > 20 && Math.abs(above - below) <= 2, 'and its card is still centred (' + Math.round(above) + 'px above, ' + Math.round(below) + 'px below)');
    await t.ctx.close();
  } finally {
    await browser.close();
    server.close();
  }
  if (failures.length) { console.error('\npolish-kasper-empty-board-browser: ' + failures.length + ' of ' + checks + ' check(s) failed'); process.exit(1); }
  console.log('\npolish-kasper-empty-board-browser: ' + checks + ' checks passed');
})().catch(error => { console.error(error && error.stack || error); process.exit(1); });
