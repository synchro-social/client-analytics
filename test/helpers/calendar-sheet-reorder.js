'use strict';
/* Several releases before the first acknowledgement. Real event handlers,
   a fictional Sheet, no external requests. Mouse placement has its own test. */
const assert = require('node:assert/strict');
const { openSheet, cards, NAME } = require('../../qa/calendar-scroll-perf/measure.js');

// Compare the same controls with a fresh render, then exercise the normal
// drag handler on the very same cards. The sort itself must send no write.
async function checkSort(page) {
  const dates = ['2024-02-29', '2026-03-08', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-11', '2026-12-12', '2027-01-01T00:00:00Z', '', 'invalid'];
  assert.deepEqual(await page.evaluate(dates => dates.map(value => _calFmtDateShort(value)), dates),
    ['Thu 02/29/24', 'Sun 03/08/26', 'Mon 12/07/26', 'Tue 12/08/26', 'Wed 12/09/26', 'Fri 12/11/26', 'Sat 12/12/26', 'Fri 01/01/27', '', 'invalid'],
    'keep local weekdays and month first, including leap days and year changes');
  await page.locator('#calOrganizeBtn').click();
  const toggle = page.locator('#calOrganizeWrap .cal-org-toggle');
  await page.evaluate(() => {
    window.__orderOriginals = new Set(document.querySelectorAll('#calStrip .cal-card'));
  });
  const manual = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8'];
  for (const byDate of [true, false, true, false]) {
    await toggle.click();
    const result = await page.evaluate(() => {
      const shape = root => Array.from(root.querySelectorAll('.cal-card'), card => {
        const handle = card.querySelector('.cal-card-grip');
        return [card.dataset.pid, card.classList.contains('cal-card-current'), card.draggable,
          handle.classList.contains('is-locked'), handle.dataset.tip];
      });
      const strip = document.getElementById('calStrip');
      const expected = document.createElement('template');
      expected.innerHTML = renderCalOrganizer();
      const live = shape(strip);
      return { live, expected: shape(expected.content), ids: live.map(row => row[0]),
        kept: Array.from(strip.querySelectorAll('.cal-card')).every(card => window.__orderOriginals.has(card)) };
    });
    assert.deepEqual(result.ids, byDate ? ['c6', 'c5', 'c4', 'c3', 'c2', 'c1', 'c7', 'c8'] : manual);
    assert.deepEqual(result.live, result.expected, 'current marker, drag controls and titles match a fresh Sheet');
    assert(result.kept, 'a clean Order switch keeps the same cards');
    assert.equal(await toggle.getAttribute('aria-checked'), String(byDate));
  }
  // The client and count can match while a new title is still to be painted.
  const original = await page.evaluate(() => {
    const card = calState.posts.find(p => p.id === 'c2');
    const name = card.name;
    card.name = 'Revised title';
    return name;
  });
  await toggle.click();
  assert.equal(await page.evaluate(() => [...window.__orderOriginals].some(card => card.isConnected)), false,
    'a content change disqualifies the old strip');
  assert(await page.locator('#calStrip .cal-card[data-pid="c2"]').evaluate(el => el.innerHTML.includes('Revised title')));
  await page.evaluate(name => {
    delete window.__orderOriginals;
    calState.posts.find(p => p.id === 'c2').name = name;
  }, original);
  await toggle.click();
  await toggle.click();
  await toggle.click();
  await page.locator('#calOrganizeBtn').click();
}

// A narrowed Sheet still uses the original strip's drag listeners. An
// incoming edit or a changed field must win over any detached controls.
async function checkFilters(page) {
  const menu = page.locator('#calOrganizeMenu');
  const pick = name => menu.getByRole('menuitemradio', { name, exact: true }).click();
  const ids = () => page.locator('#calStrip .cal-card').evaluateAll(list => list.map(el => el.dataset.pid));
  const full = await ids();
  await page.locator('#calOrganizeBtn').click();
  const freshness = await page.evaluate(() => {
    const field = () => document.querySelector('#calStrip .cal-card[data-pid="c7"] textarea.cal-fld-cap');
    const post = calState.posts.find(p => p.id === 'c7');
    const initial = post.caption, old = field();
    onCalStatusFilterChange('scheduled');
    const absent = !old.isConnected;
    old.value = 'A stale browser value';
    onCalStatusFilterChange('all');
    const typed = field().value === initial && old !== field();
    const waiting = field();
    onCalStatusFilterChange('scheduled');
    _calPendingEdits[post.id] = { caption: initial };
    try { onCalStatusFilterChange('all'); } finally { delete _calPendingEdits[post.id]; }
    const pending = field() !== waiting;
    onCalStatusFilterChange('scheduled');
    post.caption = 'A change while filtered';
    onCalStatusFilterChange('all');
    const received = field().value === post.caption;
    post.caption = initial;
    _calRenderBody();
    return { absent, typed, pending, received };
  });
  assert.deepEqual(freshness, { absent: true, typed: true, pending: true, received: true });
  const old = await page.locator('#calStrip .cal-card').elementHandles();
  const kept = () => page.evaluate(cards => cards.map(c => c.isConnected), old);
  const scheduled = await menu.getByRole('menuitemradio', { name: 'Has a date', exact: true }).elementHandle();
  const selected = el => el.evaluate(row => row.isConnected && row.matches('.active[aria-checked="true"]'));
  await scheduled.press('Enter');
  assert(await selected(scheduled), 'the same choice stays checked and focused');
  assert(await scheduled.evaluate(row => row.matches(':focus')));
  assert.deepEqual(await ids(), full.slice(0, 6));
  assert.deepEqual(await kept(), full.map((_, i) => i < 6), 'the six matching cards remain mounted');
  await scheduled.press('Space');
  assert(await selected(scheduled));
  assert.deepEqual(await kept(), full.map((_, i) => i < 6), 'repeating a filter keeps the six cards');
  await pick('No date yet');
  assert.equal(await scheduled.getAttribute('aria-checked'), 'false');
  assert.equal(await page.locator('#calOrganizeBtn .cal-org-trigger-txt').textContent(), 'No date yet');
  assert.deepEqual(await ids(), full.slice(6));
  assert.deepEqual(await kept(), full.map((_, i) => i >= 6), 'the two undated cards return with their own controls');
  assert.equal(await page.locator('#calStrip .cal-card-current').getAttribute('data-pid'), 'c7');
  await pick('With or without a date');
  assert.deepEqual(await ids(), full);
  assert((await kept()).every(Boolean), 'a return to all content keeps the clean cards');
  assert.equal(await page.locator('#calStrip .cal-card-current').getAttribute('data-pid'), 'c1');
  await page.keyboard.press('Escape');
  await page.locator('#calOrganizeBtn').click();
  await page.locator('#calCardStatusBtn').click();
  for (const mode of ['Hide', 'Show only']) {
    const choice = await page.getByRole('radio', { name: mode, exact: true }).elementHandle();
    await choice.press('Enter');
    assert(await selected(choice), 'switching mode keeps the same checked control');
    assert(await choice.evaluate(row => row.matches(':focus')));
    assert((await kept()).every(Boolean), 'switching mode with no choices keeps all cards');
  }
  const none = page.locator('#calCardStatusMenu [data-status="N/A"]');
  await none.click();
  assert.deepEqual(await ids(), []);
  assert(!(await kept()).some(Boolean), 'no hidden card controls remain in an empty result');
  await none.click();
  assert.deepEqual(await ids(), full);
  assert((await kept()).every(Boolean), 'an unchanged Sheet comes back after an empty result');
  await none.click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  assert.deepEqual(await ids(), full);
  assert((await kept()).every(Boolean), 'the empty message can bring the same clean Sheet back');
}

// The desktop Sheet should make space on screen without detaching a single
// live card. A cancelled preview must not leave styles or a pending save.
async function checkPreview(page) {
  const result = await page.evaluate(async () => {
    const strip = document.getElementById('calStrip');
    strip.scrollLeft = 0;
    const list = () => Array.from(strip.querySelectorAll('.cal-card'));
    const original = list(), [a, b, c] = original;
    const rect = el => el.getBoundingClientRect();
    const left = original.map(el => rect(el).left);
    const dataTransfer = new DataTransfer();
    const fire = (target, type, x) => target.dispatchEvent(new DragEvent(type, {
      bubbles: true, cancelable: true, clientX: Math.round(x), clientY: Math.round(rect(a).top + 45), dataTransfer,
    }));
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    let changes = 0;
    const watch = new MutationObserver(entries => { changes += entries.length; });
    watch.observe(strip, { childList: true });
    const same = (el, n) => Math.abs(rect(el).left - left[n]) < 1;
    fire(a, 'dragstart', left[0] + 20);
    fire(strip, 'dragover', left[2] + rect(c).width * 0.7);
    await frame();
    const forward = same(a, 2) && same(b, 0) && same(c, 1);
    fire(strip, 'dragover', left[0] + 120);
    await frame();
    const back = same(a, 0) && same(b, 1) && same(c, 2);
    fire(strip, 'dragover', left[1] + rect(b).width * 0.8);
    await frame();
    const crossed = same(a, 1) && same(b, 0);
    fire(a, 'dragend', 0);
    await frame();
    watch.disconnect();
    const restored = list().every((el, i) => el === original[i] && same(el, i) && !el.style.translate);
    return { forward, back, crossed, restored, changes };
  });
  assert.deepEqual(result, { forward: true, back: true, crossed: true, restored: true, changes: 0 },
    'crossing and recrossing cards moves them visually, without removing or inserting rows while dragging');
}

async function checkMousePreview(page) {
  const controls = page.locator('#calStrip .cal-card-grip');
  const grip = await controls.nth(1).boundingBox();
  const x = grip.x + grip.width / 2, y = grip.y + grip.height / 2;
  const frame = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const left = async () => (await controls.nth(1).boundingBox()).x;
  await page.locator('#calStrip [data-pid="c2"] textarea.cal-fld-cap').first().focus();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 74, y + 8);
  await frame();
  const moved = await left();
  await page.mouse.move(x + 102, y - 1);
  await frame();
  const next = await left();
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await frame();
  assert(Math.abs(moved - grip.x - 74) < 1 && Math.abs(next - grip.x - 102) < 1,
    'the grip tracks the mouse even before crossing the next midpoint');
  assert.equal(await left(), grip.x, 'Escape brings the card back to the exact starting point');

  // A quiet reply should not replace a card underneath a held grip.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 560, y + 10, { steps: 6 });
  await frame();
  const held = await page.evaluate(() => {
    const card = document.querySelector('#calStrip .cal-card.dragging');
    const post = calState.posts.find(p => p.id === 'c2');
    post.name = 'A newer title';
    _calRenderBody({ preserveScroll: true });
    return !!card && card.isConnected && !!document.querySelector('#calStrip .cal-card.dragging');
  });
  const strip = await page.locator('#calStrip').boundingBox();
  await page.mouse.move(x, strip.y - 10);
  await page.mouse.up();
  await frame();
  assert(held, 'a passive refresh leaves the held card in place');
  await page.waitForFunction(() => document.querySelector('#calStrip [data-pid="c2"]')?.innerHTML.includes('A newer title'));
  assert.equal(await left(), grip.x, 'releasing over the toolbar cancels the move and displays the newer title');
  assert.equal(await page.locator('#calStrip .dragging').count(), 0);

  // A remote move arriving during this drag owns the new positions.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 560, y + 10);
  await frame();
  await page.evaluate(() => {
    const [a, b] = ['c1', 'c2'].map(id => calState.posts.find(p => p.id === id));
    [a.order_index, b.order_index] = [b.order_index, a.order_index];
    _calRenderBody({ preserveScroll: true });
  });
  await page.mouse.up();
  await frame();
  const ids = () => page.locator('#calStrip .cal-card').evaluateAll(es => es.map(el => el.dataset.pid));
  assert.deepEqual((await ids()).slice(0, 3), ['c2', 'c1', 'c3'], 'an incoming order is not overwritten by an older drag');
  await page.evaluate(() => {
    const [a, b] = ['c1', 'c2'].map(id => calState.posts.find(p => p.id === id));
    [a.order_index, b.order_index] = [b.order_index, a.order_index];
    _calRenderBody({ preserveScroll: true });
  });

  // A long hold must keep moving the strip without more pointer events.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(strip.x + strip.width - 20, y);
  await page.waitForFunction(() => document.getElementById('calStrip').scrollLeft > 120, null, { timeout: 3000 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await frame();
  const scroll = () => page.locator('#calStrip').evaluate(el => el.scrollLeft);
  const end = await scroll();
  await frame();
  assert.equal(await scroll(), end, 'a cancelled edge hold stops scrolling on release');
  assert.deepEqual((await ids()).slice(0, 3), ['c1', 'c2', 'c3']);
  await page.locator('#calStrip').evaluate(el => { el.scrollLeft = 0; });
  await frame();
}

module.exports = async function checkSheetReorders(browser, origin) {
  const slug = NAME.toLowerCase().replace(/[^a-z0-9]/g, '');
  const other = 'secondfixture';
  const rows = cards(8).map((row, i) => ({ ...row, client: slug,
    scheduled_date: i < 6 ? '2026-12-0' + (6 - i) : '',
  }));
  const { ctx, page, errors } = await openSheet(browser, origin, rows.length, {
    width: 1280, height: 800, cards: rows,
    flags: { calendar_upsert_ef_clients: { clients: [slug, other] }, write_ui_reroute_clients: { clients: [slug] } },
  });
  const calls = [];
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  let reject = 0, held = null, lateError = false;
  try {
    await page.route('**/functions/v1/calendar-reorder', async route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const body = route.request().postDataJSON();
      calls.push(body);
      if (held) await held;
      if (calls.length === reject) return route.fulfill({ status: 409, headers, json: { ok: false, error: 'Refused move' } });
      if (body.client === slug) {
        for (const item of body.items) rows.find(row => row.id === item.id).order_index = item.order_index;
      }
      if (lateError) {
        // The move persisted but a later part of the request failed.
        rows.forEach(row => { row.updated_at = new Date().toISOString(); });
        return route.fulfill({ status: 500, headers, json: { ok: false, error: 'No confirmation' } });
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
    await checkSort(page);
    await checkFilters(page);
    assert.equal(calls.length, 0, 'switching views does not persist an order');
    await checkPreview(page);
    await checkMousePreview(page);
    assert.equal(calls.length, 0, 'cancellation and a conflicting refresh send no reorder');

    const posts = page.locator('#calStrip .cal-card');
    const grip = await posts.first().locator('.cal-card-grip').boundingBox();
    const next = await posts.nth(1).boundingBox();
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(next.x + next.width * 0.75, next.y + 48);
    await page.mouse.up();
    await message.filter({ hasText: 'New order saved' }).waitFor({ timeout: 5000 });
    assert.deepEqual((await screen()).slice(0, 3), ['c2', 'c1', 'c3'], 'a quick mouse release uses its final position');
    assert.deepEqual(saved(), await screen());
    assert.deepEqual(calls.map(body => body.items.length), [2], 'one drop saves just the two moved positions once');
    await page.locator('.sv-toast.show .sv-toast-action').click();
    await message.filter({ hasText: 'New order saved' }).waitFor({ timeout: 5000 });
    assert.deepEqual(saved(), rows.map(row => row.id), 'Undo restores the original order after a mouse drop');
    assert.deepEqual(saved(), await screen());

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
    let release;
    held = new Promise(resolve => { release = resolve; });
    const started = page.waitForRequest(r => r.method() === 'POST' && r.url().endsWith('/calendar-reorder'));
    try {
      await changes([0, 2]);
      await started;
      const expected = await screen();
      assert.deepEqual(expected, ['c2', 'c1', 'c4', 'c3', 'c5', 'c6', 'c7', 'c8']);
      rows.forEach(row => {
        row.name += ' revised';
        row.updated_at = new Date().toISOString();
      });
      const names = await page.evaluate(async () => {
        // A fresh title arrives after the old 12 second reorder guard, but
        // before the first reply. Keep this move and the one waiting behind it.
        const now = Date.now;
        Date.now = () => now() + 15000;
        try {
          await loadCalendarPosts({ background: true, skipCache: true });
          return calState.posts.map(p => p.name);
        } finally { Date.now = now; }
      });
      assert.equal(names.filter(name => name.endsWith(' revised')).length, rows.length, 'keep concurrent edits');
      assert.deepEqual(await screen(), expected, 'stale positions cannot undo an unconfirmed or queued move');
    } finally {
      held = null;
      release();
    }
    await message.filter({ hasText: 'New order saved' }).waitFor({ timeout: 5000 });
    assert.deepEqual(await screen(), saved());

    lateError = true;
    await changes([4]);
    await message.filter({ hasText: /couldn.t confirm/i }).waitFor({ timeout: 5000 });
    const serverOrder = saved();
    assert.deepEqual(serverOrder.slice(4, 6), ['c6', 'c5']);
    await page.waitForFunction(ids => {
      const visible = Array.from(document.querySelectorAll('#calStrip .cal-card'), el => el.dataset.pid);
      return visible.join() === ids.join();
    }, serverOrder, { timeout: 5000 });
    assert.equal(calls.length, 1, 'read the order back without sending the same move twice');
    lateError = false;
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
