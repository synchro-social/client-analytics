'use strict';
/*
 * Two changes made while the connection is down are both sent when it comes back.
 *
 * A status or a date that does not save is put back on the card and kept for Retry. The second failure replaced what
 * the first had kept: a date and then a status (or the other way round) lost the first one, and the red line cleared as
 * if both had saved.
 *
 * Offline: a fictional client, no backend.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet, cards } = require('../qa/calendar-scroll-perf/measure.js');

const failures = [];
let checks = 0;
function expect(value, message) { if (value) checks++; else { failures.push(message); console.error('FAIL  ' + message); } }

const HEADERS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    for (const order of [['status', 'date'], ['date', 'status']]) for (const how of ['the connection returns', 'Retry is pressed']) {
      const L = order.join(' then ') + ', ' + how + ': ';
      const list = cards(3);
      let down = false;
      const { ctx, page, errors } = await openSheet(browser, origin, 3, {
        cards: list, flags: { calendar_upsert_ef_clients: { clients: ['testclient'] } },
        before: p => p.route('**/functions/v1/calendar-upsert*', route => {
          if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: HEADERS });
          if (down) return route.abort('internetdisconnected');
          const { post } = route.request().postDataJSON();
          const row = list.find(c => c.id === post.id);
          Object.assign(row, post, { updated_at: new Date().toISOString() });
          return route.fulfill({ status: 200, headers: HEADERS, contentType: 'application/json', body: JSON.stringify({ ok: true, post: row }) });
        }),
      });
      const card = page.locator('#calStrip > .cal-card').first();
      const failed = page.getByText(/save failed/i).first();
      down = true;
      await ctx.setOffline(true);
      for (const step of order) {
        if (step === 'status') {
          await card.locator('.cal-fld-substatus-trigger:not([disabled])').last().click();
          await page.locator('.cal-fld-status-menu .cal-fld-status-item', { hasText: /in progress/i }).click();
        } else {
          await card.locator('[class*=fld-date]').first().click();
          await page.locator('button:visible', { hasText: /^18$/ }).first().click();
        }
        await failed.waitFor({ timeout: 8000 });
        await page.waitForFunction(() => !_calSaveInFlight.c1 && !_calPendingEdits.c1, null, { timeout: 8000 });
      }
      down = false;
      await ctx.setOffline(false);
      if (how === 'Retry is pressed' && await failed.count()) await failed.click({ timeout: 2000 }).catch(() => {});
      await page.waitForFunction(() => !calState.posts[0]._saveError && !_calSaveInFlight.c1, null, { timeout: 10000 }).catch(() => {});
      expect(list[0].caption_status === 'In Progress', L + 'the status reached the server (' + list[0].caption_status + ')');
      expect(/-18$/.test(list[0].scheduled_date), L + 'the date reached the server (' + (list[0].scheduled_date || 'none') + ')');
      const shown = await page.evaluate(() => ({ s: calState.posts[0].caption_status, d: calState.posts[0].scheduled_date }));
      expect(shown.s === 'In Progress' && /-18$/.test(shown.d), L + 'and the card shows both');
      expect(errors.length === 0, L + 'no page errors (' + errors.join('; ') + ')');
      await ctx.close();
    }
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error(`calendar-two-offline-changes-browser: ${failures.length} failed, ${checks} passed`); process.exit(1); }
  console.log(`calendar-two-offline-changes-browser: ${checks} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
