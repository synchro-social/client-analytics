'use strict';
/* Several releases before the first acknowledgement. Real event handlers,
   a fictional Sheet, no external requests. Mouse placement has its own test. */
const assert = require('node:assert/strict');
const { openSheet, cards, NAME } = require('../../qa/calendar-scroll-perf/measure.js');

module.exports = async function checkSheetReorders(browser, origin) {
  const slug = NAME.toLowerCase().replace(/[^a-z0-9]/g, '');
  const other = 'secondfixture';
  const rows = cards(8).map(row => ({ ...row, client: slug }));
  const { ctx, page, errors } = await openSheet(browser, origin, rows.length, {
    width: 1280, height: 800, cards: rows,
    flags: { calendar_upsert_ef_clients: { clients: [slug, other] }, write_ui_reroute_clients: { clients: [slug] } },
  });
  const calls = [];
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  let reject = 0;
  try {
    await page.route('**/functions/v1/calendar-reorder', async route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const body = route.request().postDataJSON();
      calls.push(body);
      if (calls.length === reject) return route.fulfill({ status: 409, headers, json: { ok: false, error: 'Refused move' } });
      if (body.client === slug) {
        for (const item of body.items) rows.find(row => row.id === item.id).order_index = item.order_index;
      }
      await route.fulfill({ headers, json: { ok: true, updated: body.items.length } });
    });
    const screen = () => page.locator('#calStrip .cal-card').evaluateAll(es => es.map(e => e.dataset.pid));
    const saved = () => rows.slice().sort((a, b) => a.order_index - b.order_index).map(row => row.id);
    const message = page.locator('.sv-toast.show .sv-toast-msg');
    const changes = async indices => {
      calls.length = 0;
      await page.evaluate(indices => {
        const strip = document.getElementById('calStrip');
        for (const i of indices) {
          const posts = strip.querySelectorAll('.cal-card');
          const card = posts[i + 1];
          const opts = { bubbles: true, dataTransfer: new DataTransfer() };
          card.dispatchEvent(new DragEvent('dragstart', opts));
          strip.insertBefore(card, posts[i]);
          strip.dispatchEvent(new DragEvent('drop', opts));
          card.dispatchEvent(new DragEvent('dragend', opts));
        }
      }, indices);
    };
    await changes([0, 2, 4]);
    await message.filter({ hasText: 'New order saved' }).waitFor({ timeout: 5000 });
    assert.deepEqual(await screen(), ['c2', 'c1', 'c4', 'c3', 'c6', 'c5', 'c7', 'c8']);
    assert.deepEqual(saved(), await screen(), 'all three pairs reach storage, including the middle move');
    assert.deepEqual(calls.map(body => body.items.length), [2, 4], 'combine pending changes without sending unrelated cards');
    assert(calls.every(body => body.client === slug));
    await page.locator('.sv-toast.show .sv-toast-action').click();
    await message.filter({ hasText: 'New order saved' }).waitFor({ timeout: 5000 });
    assert.deepEqual(saved(), ['c2', 'c1', 'c4', 'c3', 'c5', 'c6', 'c7', 'c8'], 'Undo restores the last pair only');
    assert.equal(calls.at(-1).items.length, 2, 'Undo leaves the other six cards alone');
    assert.deepEqual(await screen(), saved());

    reject = 2;
    await changes([0, 2, 4]);
    await message.filter({ hasText: /couldn.t save/i }).waitFor({ timeout: 5000 });
    assert.deepEqual(saved(), ['c1', 'c2', 'c4', 'c3', 'c5', 'c6', 'c7', 'c8']);
    assert.deepEqual(await screen(), saved(), 'a refused batch rolls back to the first confirmed move');

    reject = 1;
    await changes([0, 2]);
    await message.filter({ hasText: /latest move saved/i }).waitFor({ timeout: 5000 });
    assert.deepEqual(saved(), rows.map(row => row.id), 'an independent later move is kept despite a first refusal');
    assert.deepEqual(await screen(), saved());

    await changes([0, 1]);
    await message.filter({ hasText: /couldn.t save/i }).waitFor({ timeout: 5000 });
    assert.deepEqual(await screen(), saved(), 'refusing the first move also clears a dependent move without duplicate slots');
    assert.equal(calls.length, 1, 'do not silently resubmit a rejected slot');
    reject = 0;
    calls.length = 0;
    await page.evaluate(async ({ slug, other }) => {
      const post = id => ({ id: 'c' + id, order_index: id });
      await Promise.all([
        persistCalReorder([post(1)], null, slug),
        persistCalReorder([post(4)], null, other),
        persistCalReorder([post(2)], null, slug),
        persistCalReorder([post(5)], null, other),
      ]);
    }, { slug, other });
    const targets = client => calls.filter(body => body.client === client).flatMap(body => body.items.map(row => row.id));
    assert.deepEqual(targets(slug), ['c1', 'c2'], 'new moves on a second calendar cannot displace the first queue');
    assert.deepEqual(targets(other), ['c4', 'c5'], 'a second queue keeps its own destination');

    reject = 1;
    calls.length = 0;
    const switched = await page.evaluate(async ({ slug, other }) => {
      const key = 'syncview_calCache_v2:' + slug;
      const items = [{ id: 'c1', order_index: 2 }, { id: 'c2', order_index: 1 }];
      localStorage.setItem(key, JSON.stringify({ posts: items, settings: { theme: 'dark' }, savedAt: 123 }));
      const request = persistCalReorder(items, new Map([['c1', 1], ['c2', 2]]), slug);
      calState.client = other;
      calState.posts = [{ id: 'c1', order_index: 2 }];
      await request;
      return [calState.posts[0].order_index, JSON.parse(localStorage.getItem(key))];
    }, { slug, other });
    assert.deepEqual(switched, [2, {
      posts: [{ id: 'c1', order_index: 1 }, { id: 'c2', order_index: 2 }], settings: { theme: 'dark' }, savedAt: 123,
    }], 'a late refusal repairs only the original board without refreshing its age or replacing settings');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
};
