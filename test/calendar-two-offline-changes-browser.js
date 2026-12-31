'use strict';
/*
 * Two changes made while the connection is down are both sent when it comes back.
 *
 * A status or a date that does not save is put back on the card and kept for Retry. The second failure replaced what
 * the first had kept: a date and then a status (or the other way round) lost the first one, and the red line cleared as
 * if both had saved.
 *
 * An older change that Retry would no longer send is not brought back, and a change the server refused does not go
 * out by itself because a later one failed for want of a connection.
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

    // A status failed hours ago and was left alone; a date fails now. The old status is not sent again.
    // A status the server refused; a date fails with the line down. Nothing goes by itself; Retry sends what was chosen.
    for (const kind of ['old', 'refused', 'refused again']) {
      const L = kind + ': ';
      const list = cards(3);
      let mode = 'ok', sent = 0;
      const { ctx, page, errors } = await openSheet(browser, origin, 3, {
        cards: list, flags: { calendar_upsert_ef_clients: { clients: ['testclient'] } },
        before: p => p.route('**/functions/v1/calendar-upsert*', route => {
          if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: HEADERS });
          if (mode === 'drop') return route.abort('internetdisconnected');
          const { post } = route.request().postDataJSON();
          sent++;
          if (mode === 'refuse' && post.caption_status) return route.fulfill({ status: 403, headers: HEADERS, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'forbidden' }) });
          const row = list.find(c => c.id === post.id);
          Object.assign(row, post, { updated_at: new Date().toISOString() });
          return route.fulfill({ status: 200, headers: HEADERS, contentType: 'application/json', body: JSON.stringify({ ok: true, post: row }) });
        }),
      });
      const card = page.locator('#calStrip > .cal-card').first();
      const failed = page.getByText(/save failed/i).first();
      const settled = () => page.waitForFunction(() => !_calSaveInFlight.c1 && !_calPendingEdits.c1, null, { timeout: 8000 });
      const pickStatus = async () => {
        await card.locator('.cal-fld-substatus-trigger:not([disabled])').last().click();
        await page.locator('.cal-fld-status-menu .cal-fld-status-item', { hasText: /in progress/i }).click();
      };
      const pickDate = async () => {
        await card.locator('[class*=fld-date]').first().click();
        await page.locator('button:visible', { hasText: /^18$/ }).first().click();
      };
      mode = kind === 'old' ? 'drop' : 'refuse';
      await pickStatus(); await failed.waitFor({ timeout: 8000 }); await settled();
      if (kind === 'old') await page.evaluate(() => { calState.posts[0]._calFailedIntent.at -= 7 * 3600 * 1000; });
      mode = 'drop';
      await ctx.setOffline(true);
      await pickDate(); await page.waitForFunction(() => calState.posts[0]._calFailedIntent?.edits.scheduled_date, null, { timeout: 8000 }); await settled();
      mode = kind === 'refused again' ? 'refuse' : 'ok';
      const before = sent;
      await ctx.setOffline(false);
      await page.waitForTimeout(3000);
      if (kind === 'old') {
        expect(list[0].caption_status === 'Approved', L + 'the old status is not sent (' + list[0].caption_status + ')');
        expect(/-18$/.test(list[0].scheduled_date), L + 'the date is sent');
      } else {
        expect(sent === before, L + 'nothing goes by itself (' + (sent - before) + ' sent)');
        await failed.click({ timeout: 4000 });
        await page.waitForTimeout(3000);
        const now = await page.evaluate(() => ({ s: calState.posts[0].caption_status, d: calState.posts[0].scheduled_date, line: /save failed|not saved/i.test(document.querySelector('#calStrip > .cal-card').innerText), kept: calState.posts[0]._calFailedIntentLabel || '' }));
        if (kind === 'refused') {
          expect(list[0].caption_status === 'In Progress' && /-18$/.test(list[0].scheduled_date), L + 'Retry sends both');
        } else {
          console.log(L + 'after Retry refused again: ' + JSON.stringify({ server: [list[0].caption_status, list[0].scheduled_date || ''], screen: now }));
          expect(!list[0].scheduled_date ? now.line && /date/.test(now.kept) : true, L + 'a date that did not go is still said to be waiting');
        }
      }
      expect(errors.length === 0, L + 'no page errors (' + errors.join('; ') + ')');
      await ctx.close();
    }
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error(`calendar-two-offline-changes-browser: ${failures.length} failed, ${checks} passed`); process.exit(1); }
  console.log(`calendar-two-offline-changes-browser: ${checks} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
