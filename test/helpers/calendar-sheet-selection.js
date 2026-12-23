'use strict';
/* Keep selection on the live desktop cards. These checks use the same
   fictional board and offline routes as the Sheet repaint suite. */
const assert = require('node:assert/strict');
const { openSheet, cards } = require('../../qa/calendar-scroll-perf/measure.js');

module.exports = async function checkSelection(browser, origin) {
  const rows = cards(9);
  const { ctx, page, errors } = await openSheet(browser, origin, rows.length, {
    width: 1280, height: 800, cards: rows, flags: { sheet_fit_v1: { all: true } },
  });
  try {
    const writes = [];
    page.on('request', r => {
      if (r.method() === 'POST' && /\/(calendar-upsert|calendar-reorder|caption-generate)$/.test(r.url())) writes.push(r.method());
    });
    // Select is a row in More options (OPEN_REPAIRS 885); leaving gives focus back to the button that opens it.
    const more = page.locator('.cal-toolbar .cal-kebab');
    const pick = page.locator('.cal-kebab-item[data-select-action="archive"]');
    const captions = page.locator('#calSelectCaptions');
    const options = page.locator('#calStrip .cal-card-select-overlay');
    const selected = () => page.locator('#calStrip [role="checkbox"][aria-checked="true"]')
      .evaluateAll(els => els.map(el => el.parentElement.dataset.pid));
    const focused = locator => locator.evaluate(el => el === document.activeElement);
    const key = value => page.keyboard.press(value);
    const control = await page.locator('#calStrip textarea.cal-fld-cap').first().elementHandle();
    await more.focus();
    await key('Enter');
    await key('ArrowDown');
    assert(await focused(pick), 'Select comes right after Share with client in More options');
    await key('Enter');
    assert(await control.evaluate(el => el.isConnected), 'start selection without replacing the caption');
    assert.equal(await pick.getAttribute('aria-pressed'), 'true');
    assert.equal(await options.count(), 9);
    assert(await focused(options.first()), 'keyboard entry goes to the first visible card');
    assert.equal(await options.first().getAttribute('aria-label'), rows[0].name);
    assert(await control.evaluate(el => !!el.closest('[inert]')), 'the field below the pick area is inactive');
    await key('Space');
    await key('ArrowRight');
    await key('ArrowRight');
    await key('Shift+Space');
    assert.deepEqual(await selected(), ['c1', 'c2', 'c3']);
    assert.equal(await page.locator('#calSelectCount').innerText(), '3 selected');
    await key('Tab');
    assert(await focused(page.locator('#calSelectBar button').first()), 'one Tab reaches the group actions');
    await key('Shift+Tab');
    assert(await focused(options.nth(2)));
    await key('End');
    assert(await focused(options.last()));
    await key('Home');
    assert(await focused(options.first()));
    const visible = await options.first().evaluate(el => {
      const card = el.parentElement.getBoundingClientRect();
      const tick = el.querySelector('.cal-card-select-check').getBoundingClientRect();
      const bar = document.getElementById('calSelectBar').getBoundingClientRect();
      return tick.top >= card.top && tick.right <= card.right && bar.bottom <= card.top;
    });
    assert(visible, 'tick stays inside the card and the toolbar clears the posts');
    await key('Escape');
    assert(await focused(more));
    assert.equal(await options.count(), 0);
    assert(await control.evaluate(el => el.isConnected && !el.closest('[inert]')), 'leaving restores the same editable field');

    // Writing captions follows from picking cards: no button of its own in the bar.
    assert.equal(await page.locator('.cal-toolbar .cal-select-btn').count(), 0);
    await more.click();
    await pick.click();
    assert.equal(await pick.getAttribute('aria-pressed'), 'true');
    assert.deepEqual(await selected(), [], 'picking again starts without an accidental selection');
    assert(await captions.isDisabled(), 'Write captions waits for a picked card');
    await options.first().click();
    assert(await captions.isEnabled(), 'one picked card is enough for Write captions');
    await options.nth(2).click({ modifiers: ['Shift'] });
    assert.deepEqual(await selected(), ['c1', 'c2', 'c3']);
    await page.evaluate(() => {
      calState.posts[1].name = 'Revised post';
      _calRenderBody({ preserveScroll: true });
    });
    assert.equal(await options.count(), 9);
    assert.equal(await options.nth(1).getAttribute('aria-label'), 'Revised post');
    assert.deepEqual(await selected(), ['c1', 'c2', 'c3'], 'a live edit keeps the selection on the correct cards');
    assert(await captions.isEnabled(), 'a live edit keeps Write captions ready');
    await page.locator('#calSelectBar .cal-select-cancel').click();
    assert(await focused(more));
    assert.equal(await page.locator('#calStrip [inert]').count(), 0);
    assert.equal(await page.locator('#calStrip .cal-card[draggable="true"]').count(), rows.length);
    assert.deepEqual(writes, [], 'choosing and leaving does not change stored cards');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
};
