'use strict';
/* Real controls, with replies held across Escape, reopen and confirmation.
   The Sheet fixture intercepts all traffic, including flags and other reads. */
const assert = require('node:assert/strict');
const { openSheet, cards, NAME } = require('../../qa/calendar-scroll-perf/measure.js');

function gate() {
  let release;
  const promise = new Promise(resolve => { release = resolve; });
  return { promise, release };
}

module.exports = async function checkArchive(browser, origin) {
  const slug = NAME.toLowerCase().replace(/[^a-z0-9]/g, '');
  const board = cards(6).map(card => ({ ...card, client: slug }));
  const { ctx, page, errors } = await openSheet(browser, origin, board.length, {
    cards: board, width: 1280, flags: { calendar_upsert_ef_clients: { clients: [slug] } }
  });
  const archived = ['one', 'two'].map((id, i) => ({
    ...board[i], id, name: 'Saved ' + id + (i ? '' : 'x'.repeat(210)), order_index: 10 + i,
    status: 'Archived', updated_at: new Date().toISOString()
  }));
  const pending = {};
  const replies = [];
  let first;
  const writes = [];
  let noConfirmation = false;
  let orders = 0;
  const hold = key => (pending[key] = gate());
  const release = key => { pending[key].release(); delete pending[key]; };
  const list = '#arxOverlay';
  const question = '#arxDialog';
  const restore = '[data-arx-act=restore]';
  const yes = '[data-arx=yes]';
  const focus = () => page.evaluate(() => {
    const a = document.activeElement;
    return a.dataset.arxAct || a.dataset.arx || a.classList[0];
  });
  const click = selector => page.locator(selector).click();
  const press = key => page.keyboard.press(key);
  const open = async () => {
    await click('.cal-toolbar .cal-kebab');
    await click('.cal-kebab-item[data-tip^="Archived cards"]');
    await page.locator(list).waitFor();
  };
  const send = async (route, kind, rows) => {
    const body = JSON.stringify(rows);
    replies.push(kind);
    if (pending[kind]) await pending[kind].promise;
    await route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body });
  };
  const turn = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  try {
    await page.route('**/rest/v1/calendar_posts*', route => {
      if (route.request().method() !== 'GET') return route.fallback();
      const params = new URL(route.request().url()).searchParams;
      if (params.get('status') === 'eq.Archived') return send(route, 'list', archived);
      if (params.get('id') === 'eq.one' || params.get('id') === 'eq.two') return send(route, 'item', archived.filter(c => 'eq.' + c.id === params.get('id')));
      return route.fallback();
    });
    await page.route('**/functions/v1/calendar-reorder*', route => {
      if (route.request().method() !== 'POST') return route.fallback();
      orders++;
      return send(route, 'order', { ok: true, updated: 0 });
    });
    await page.route('**/functions/v1/calendar-upsert*', async route => {
      if (route.request().method() !== 'POST') return route.fallback();
      const data = route.request().postDataJSON();
      writes.push(data.post);
      if (noConfirmation) return send(route, 'save', {});
      const card = archived.shift();
      Object.assign(card, data.post);
      board.push(card);
      return send(route, 'save', { ok: true, post: card });
    });
    const waitFor = kind => page.waitForRequest(r => r.method() === 'GET' && r.url().includes(kind));
    const arrive = kind => page.waitForResponse(r => r.request().method() !== 'OPTIONS' && r.url().includes(kind));
    hold('list');
    await Promise.all([waitFor('status=eq.Archived'), open()]);
    await press('Escape');
    await page.locator(list).waitFor({ state: 'detached' });
    // Keep just the first request in flight. The next visit must read afresh.
    first = pending.list;
    delete pending.list;
    await open();
    const restoreOne = restore + '[data-id=one]';
    await page.locator(restoreOne).waitFor({ timeout: 4000 });
    const lateList = arrive('status=eq.Archived');
    first.release();
    await lateList;
    await turn();
    assert.equal(await page.locator(restore).count(), 2);
    const noOverflow = selector => page.locator(selector).evaluate(el => el.scrollWidth <= el.clientWidth + 1);
    assert(await noOverflow('#arxOverlay .cal-prompt-body'), 'long titles wrap inside the list');
    assert.equal(await page.locator('.arx-pill').first().evaluate(el => getComputedStyle(el).borderRadius), '7px');
    assert.equal(await focus(), 'close');
    await press('Shift+Tab');
    assert.equal(await focus(), 'more');
    await press('Tab');
    assert.equal(await focus(), 'close');
    await press('Tab');
    assert.equal(await focus(), 'restore');
    hold('item');
    await Promise.all([waitFor('id=eq.one'), press('Enter')]);
    assert.equal(await page.locator(restoreOne).textContent(), 'Checking…');
    await press('Escape');
    await open();
    await page.locator(restoreOne).waitFor();
    const oldCheck = arrive('id=eq.one');
    release('item');
    await oldCheck;
    await turn();
    assert.equal(await page.locator(question).count(), 0, 'a late check cannot reopen its question');
    await click(restoreOne);
    await page.locator(yes).waitFor();
    assert(await noOverflow('#arxDialog .confirm-box'), 'long names wrap in the question too');
    assert.equal(await focus(), 'yes');
    await press('Tab');
    assert.equal(await focus(), 'no');
    await press('Shift+Tab');
    assert.equal(await focus(), 'yes');
    await press('Escape');
    assert.equal(await focus(), 'restore', 'Cancel returns to the same row');
    assert.deepEqual(writes, []);
    await press('Enter');
    await page.locator(yes).waitFor();
    hold('save');
    await Promise.all([page.waitForRequest(r => r.method() === 'POST' && r.url().includes('calendar-upsert')), press('Enter')]);
    assert.equal(await page.locator(restoreOne).textContent(), 'Restoring…');
    await press('Escape');
    const saved = arrive('calendar-upsert');
    release('save');
    await saved;
    await page.locator('#calStrip .cal-card[data-pid=one]').waitFor();
    assert.equal(await page.locator(question + ', ' + list).count(), 0, 'no result dialog over the next view');
    assert.equal(writes.length, 1);
    assert.equal(writes[0].id, 'one');
    assert.deepEqual(replies, ['list', 'list', 'item', 'list', 'item', 'item', 'save']);
    const remaining = archived.splice(0);
    await open();
    await click('[data-arx-act=more]');
    await page.getByText('Nothing archived in the last 90 days.').waitFor();
    assert.equal(await page.locator('[data-arx-act=more]').count(), 0);
    assert.doesNotMatch(await page.locator('.arx-empty').innerText(), /Show older/);
    await press('Escape');
    archived.push(...remaining);
    // Back must also close a question still awaiting a decision. No click
    // on the overlay or on the page outside the dialog is involved.
    await click('#navToday');
    await page.locator('#calView').waitFor({ state: 'detached' });
    await click('#navCalendar');
    await page.locator('#calStrip .cal-card').first().waitFor();
    await open();
    await click(restore + '[data-id=two]');
    await page.locator(yes).waitFor();
    await page.goBack();
    await page.locator('#calView').waitFor({ state: 'detached' });
    assert.equal(await page.locator(question + ', ' + list).count(), 0);
    assert.equal(writes.length, 1, 'Back does not confirm the restore');
    // Force a tie and confirm that an empty reply never moves the card.
    archived[0].order_index = board[0].order_index;
    await page.goForward();
    await page.locator('#calStrip .cal-card').first().waitFor();
    await open();
    const restoreTwo = restore + '[data-id=two]';
    noConfirmation = true;
    await click(restoreTwo);
    await click(yes);
    await page.getByText(/restore was not confirmed/).waitFor();
    assert.equal(orders, 0, 'no position change after a missing confirmation');
    await click(yes);
    assert(await page.locator(restoreTwo).isVisible());
    noConfirmation = false;
    await click(restoreTwo);
    await click(yes);
    await page.getByText(/Restored, check the position/).waitFor();
    assert.equal(orders, 1, 'zero affected rows prompts a check, never a duplicate write');
    await click(yes);
    await press('Escape');
    await page.locator('#calStrip .cal-card[data-pid=two]').waitFor();
    assert.deepEqual(errors, []);
  } finally {
    first?.release();
    Object.values(pending).forEach(g => g.release());
    await ctx.close();
  }
  await checkArchiveActions(browser, origin);
};

async function checkArchiveActions(browser, origin) {
  const slug = NAME.toLowerCase().replace(/[^a-z0-9]/g, '');
  const board = cards(6).map(c => ({ ...c, client: slug }));
  const { ctx, page, errors } = await openSheet(browser, origin, board.length, {
    cards: board, width: 1280, flags: { calendar_upsert_ef_clients: { clients: [slug] } }
  });
  const writes = [];
  const click = selector => page.locator(selector).click();
  const askOne = async id => {
    const card = page.locator('#calStrip .cal-card[data-pid=' + id + ']');
    await card.hover();
    await card.locator('.cal-card-del').click();
    await page.locator('#confirmOverlay.active').waitFor();
  };
  const askTwo = async () => {
    await click('.cal-toolbar .cal-kebab');
    await click('.cal-kebab-item[data-select-action=archive]');
    for (const id of ['c1', 'c2']) await click('.cal-card[data-pid=' + id + '] .cal-card-select-overlay');
    await click('#calSelectArchive');
    await page.locator('#confirmOverlay.active').waitFor();
  };
  try {
    await page.route('**/functions/v1/calendar-upsert*', route => {
      if (route.request().method() === 'POST') writes.push(route.request().postDataJSON().post.id);
      return route.fallback();
    });
    await click('#navToday');
    await page.locator('#calView').waitFor({ state: 'detached' });
    await click('#navCalendar');
    await askOne('c1');
    await page.goBack();
    await page.locator('#calView').waitFor({ state: 'detached' });
    assert.equal(await page.locator('#confirmOverlay.active').count(), 0, 'Back closes the archive question');
    await page.goForward();
    await page.locator('#calStrip .cal-card').first().waitFor();
    await askTwo();
    await page.evaluate(() => {
      calState.posts = calState.posts.filter(c => c.id !== 'c1');
      _calRenderBody({ preserveScroll: true });
    });
    await click('#confirmYes');
    assert(await page.locator('#calStrip .cal-card[data-pid=c2]').isVisible(), 'a changed group cannot archive the remaining card');
    await page.keyboard.press('Escape');
    await askOne('c2');
    await page.evaluate(() => onCalClientChange('Other fixture'));
    assert.equal(await page.locator('#confirmOverlay.active').count(), 0, 'changing boards cancels the question');
    await page.evaluate(() => showConfirm('Check this action', 'Fixture', () => {}));
    await page.evaluate(name => onCalClientChange(name), NAME);
    assert(await page.locator('#confirmYes').isVisible(), 'unrelated confirmations keep their owner');
    await page.keyboard.press('Escape');
    assert.deepEqual(writes, [], 'no archive sent after the selection or board changed');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
}
