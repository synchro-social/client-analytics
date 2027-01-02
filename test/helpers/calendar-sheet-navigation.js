'use strict';
/* Keyboard, short windows and changing the size or the view while scrolled.
   Real Chromium events, local staff gate, fictional cards, all replies mocked. */
const assert = require('node:assert/strict');
const { openSheet, cards, NAME } = require('../../qa/calendar-scroll-perf/measure.js');

// The status filter is a page inside Organize (OPEN_REPAIRS 885).
async function openStatus(page) {
  await page.locator('#calOrganizeBtn').click();
  await page.locator('#calCardStatusBtn').click();
}

async function checkToolbar(page) {
  const press = key => page.keyboard.press(key);
  const on = async sel => assert(await page.evaluate(s => document.activeElement.matches(s), sel), 'expected focus on ' + sel);
  for (const [button, menu] of [
    ['#calOrganizeBtn', '#calOrganizeMenu'], ['.cal-kebab', '#calKebabMenu'],
  ]) {
    const trigger = page.locator(button);
    const list = page.locator(menu + ' button:enabled:visible');
    const position = () => list.evaluateAll(buttons => buttons.indexOf(document.activeElement));
    await trigger.press('Enter');
    assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
    assert.equal(await position(), 0, 'focus the first visible choice immediately');
    await press('ArrowUp');
    assert.equal(await position(), await list.count() - 1);
    await press('ArrowDown');
    assert.equal(await position(), 0);
    await press('End');
    assert.equal(await position(), await list.count() - 1);
    await press('Home');
    assert.equal(await position(), 0);
    await press('Escape');
    await on(button);
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
    await press('ArrowUp');
    assert.equal(await position(), await list.count() - 1);
    await press('Tab');
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
    assert(await trigger.evaluate((t, id) => {
      const a = document.activeElement;
      return a !== t && a !== document.body && !document.querySelector(id).contains(a);
    }, menu), 'Tab leaves the menu and moves to a visible control');
  }
  await page.locator('#calOrganizeBtn').press('Space');
  await press('End');
  await press('Enter');
  await on('#calOrganizeMenu [aria-checked="true"]');
  assert.equal(await page.evaluate(() => calState.statusFilter), 'unscheduled');
  await press('ArrowUp');
  await press('ArrowUp');
  await press('Enter');
  await on('#calOrganizeMenu [aria-checked="true"]');
  assert.equal(await page.evaluate(() => calState.statusFilter), 'all');
  await press('Escape');
  await page.locator('#calOrganizeBtn').press('Enter');
  await page.locator('#calCardStatusBtn').press('Enter');
  await on('.cal-org-back');
  assert.equal(await page.locator('#calOrgSecMonth').isVisible(), false, 'the status page takes the place of the other choices');
  await press('Enter');
  await on('#calCardStatusBtn[aria-expanded="false"]');
  await press('Enter');
  await press('ArrowDown');
  await press('ArrowRight');
  await on('.cal-sf-mode[aria-checked="true"]');
  assert.equal(await page.evaluate(() => calState.cardStatusFilter.mode), 'hide');
  await press('ArrowDown');
  await press('Enter');
  await on('.cal-sf-row[aria-checked="true"]');
  await press('End');
  await on('.cal-sf-menu-clear');
  await press('Enter');
  await on('#calOrganizeBtn, #calOrganizeMenu *');
  assert.deepEqual(await page.evaluate(() => calState.cardStatusFilter.picks), []);
  await press('Escape');

  // A custom month is a filter. Walking it must never change a card date.
  const dates = () => page.evaluate(() => calState.posts.map(p => p.scheduled_date));
  const before = await dates();
  const custom = page.locator('#calOrgCustom');
  await page.locator('#calOrganizeBtn').click();
  assert.equal(await page.locator('#calOrganizeMenu input:not(.cal-org-find input):visible').count(), 0);   // the box that finds a card by its name is meant to be there
  await custom.press('Enter');
  const popup = page.getByRole('dialog', { name: 'Pick a month' });
  const focused = () => popup.locator(':focus').getAttribute('data-dp-day');
  assert.equal(await popup.locator('[data-dp-day]').count(), 12);
  const start = await focused();
  await press('PageDown');
  assert.equal(Number((await focused()).slice(0, 4)), Number(start.slice(0, 4)) + 1);
  await press('Home');
  const col = Number((await focused()).slice(5, 7));
  assert.equal(col % 3, 1);
  await press('End');
  assert.equal(Number((await focused()).slice(5, 7)), col + 2);
  await press('ArrowDown');
  await press('ArrowRight');
  const choice = await focused();
  assert.equal((Number(choice.slice(5, 7)) - col + 12) % 12, 6);
  await press('Enter');
  assert.equal(await page.evaluate(() => calState.monthFilter), choice.slice(0, 7));
  await on('#calOrgCustom[aria-expanded="false"]');
  await custom.click();
  assert.equal(await focused(), choice);
  await popup.getByRole('button', { name: 'Previous year' }).click();
  assert.equal(Number((await focused()).slice(0, 4)), Number(choice.slice(0, 4)) - 1);
  await press('Escape');
  assert.equal(await page.evaluate(() => calState.monthFilter), choice.slice(0, 7));
  await on('#calOrgCustom[aria-expanded="false"]');
  await custom.click();
  await popup.getByRole('button', { name: 'All months' }).click();
  assert.equal(await page.evaluate(() => calState.monthFilter), 'all');
  assert.deepEqual(await dates(), before);
  await press('Escape');
  await on('#calOrganizeBtn');

  // Custom month pressed in the same instant as Organize (a busy computer): the search box must not take the cursor back.
  await page.evaluate(() => {
    document.getElementById('calOrganizeBtn').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    document.getElementById('calOrgCustom').click();
  });
  await page.waitForTimeout(100);
  assert(await popup.evaluate(el => el.contains(document.activeElement)), 'the month box keeps the cursor');
  await press('Escape');
  await press('Escape');

  const filters = page.locator('#calCardStatusMenu');
  const choiceRow = filters.locator('[data-status="For SMM Approval"]');
  for (const width of [1280, 910, 768]) {
    await page.setViewportSize({ width, height: 800 });
    const fits = () => page.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth);
    assert(await fits(), 'closed menus cannot widen the page at ' + width);
    await openStatus(page);
    const bounds = await filters.boundingBox();
    assert(bounds.x >= 0 && bounds.x + bounds.width <= width && await fits(), 'all choices fit at ' + width);
    const row = await choiceRow.boundingBox();
    await choiceRow.click();
    assert.equal(await choiceRow.getAttribute('aria-checked'), 'true');
    const picked = await choiceRow.boundingBox();
    assert(Math.abs(picked.x - row.x) < 1 && Math.abs(picked.y - row.y) < 1,
      'the selected row stays under the pointer when the summary appears');
    await page.mouse.click(row.x + 16, row.y + row.height / 2);
    assert.equal(await choiceRow.getAttribute('aria-checked'), 'false');
    await press('Escape');
  }
  for (const width of [1280, 910]) {
    await page.setViewportSize({ width, height: 400 });
    for (const [opener, menu] of [
      ['#calOrganizeBtn', '#calOrganizeMenu'], ['.cal-kebab', '#calKebabMenu'],
    ]) {
      await page.locator(opener).press('Enter');
      const list = page.locator(menu);
      await list.locator('button:enabled:visible').last().focus();
      assert(await list.evaluate(el => {
        const m = el.getBoundingClientRect(), last = document.activeElement.getBoundingClientRect();
        return el.scrollTop > 0 && m.bottom <= innerHeight && m.top <= last.top && last.bottom <= m.bottom;
      }), 'the last choice in ' + menu + ' stays in view at ' + width);
      await press('Escape');
    }
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.locator('.cal-kebab').click();
  const tip = page.locator('#globalTooltip');
  const modes = page.locator('.cal-kebab-toggle');
  assert.equal(await modes.count(), 2);
  for (const row of await modes.all()) {
    const label = row.locator('[data-sv-explain]');
    const control = row.getByRole('switch');
    const state = await control.getAttribute('aria-checked');
    assert.match(state, /^(true|false)$/);
    await label.hover();
    await tip.waitFor();
    assert.equal(await tip.textContent(), await label.getAttribute('data-tip'));
    await page.mouse.move(40, 36);
    await label.focus();
    assert.equal(await label.getAttribute('aria-describedby'), 'globalTooltip');
    assert(await tip.isVisible());
    await press('ArrowDown');
    assert.equal(await tip.count(), 0);
    assert(await control.evaluate(el => el === document.activeElement));
    assert.equal(await control.getAttribute('aria-checked'), state, 'reading a label cannot change the mode');
  }
  await press('Escape');
}

async function checkTextSaves(page, row, writes) {
  const card = page.locator('#calStrip .cal-card').nth(1);
  const settled = () => page.waitForFunction(id => !_calPendingEdits[id] && !_calSaveInFlight[id], row.id);
  for (const field of ['name', 'cta', 'caption']) {
    const control = card.locator('[data-fld="' + field + '"]').first();
    await control.click();
    const count = writes.length;
    // The other tab has saved. This one has not had a fresh read yet.
    const prior = row[field];
    row[field] = 'From the other tab';
    await page.keyboard.press('Tab');
    await settled();
    assert.equal(row[field], 'From the other tab', 'just leaving ' + field + ' never restores stale text');
    assert.equal(writes.length, count);
    row[field] = prior;
    const text = 'An intentional change to ' + field;
    await control.fill(text);
    await settled();
    assert.equal(row[field], text);
    await page.keyboard.press('Tab');
    await settled();
    assert.equal(writes.length, count + 1, 'leaving ' + field + ' after autosave does not send it twice');
    await control.fill('');
    await page.keyboard.press('Tab');
    await settled();
    assert.equal(row[field], '', 'clearing ' + field + ' still saves immediately');
    assert.equal(writes.length, count + 2);
    await control.fill('My new text');
    row[field] = 'New text in another tab';
    await control.blur();
    await settled();
    const conflict = card.locator('[data-cal-conflict]');
    assert.match(await conflict.innerText(), /New text in another tab.*My new text/);
    assert.equal(writes.length, count + 2, field + ' waits for a decision');
    await conflict.locator('[data-conflict-theirs]').click();
    assert.equal(await control.inputValue(), row[field]);
    await conflict.locator('[data-conflict-restore]').click();
    await settled();
    assert.equal(row[field], 'My new text');
    assert.equal(writes.length, count + 3);
    assert.equal(await conflict.count(), 0, 'the choice is retired');
  }
  const caption = card.locator('[data-fld="caption"]').first();
  const notice = card.locator('[data-cal-conflict]');
  const writesBefore = writes.length;
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  const read = url => url.pathname === '/rest/v1/calendar_posts'
    && url.searchParams.get('id') === 'eq.' + row.id && url.searchParams.get('select') === 'id,caption';
  await page.route(read, async route => { await hold; await route.fallback(); }, { times: 1 });
  await caption.fill('Opening words');
  row.caption = 'Other version';
  const started = page.waitForRequest(req => read(new URL(req.url())));
  await caption.blur();
  await started;
  try { await caption.fill('Opening words and a second line'); }
  finally { release(); }
  await settled();
  assert.match(await notice.innerText(), /Opening words and a second line/);
  assert.equal(await caption.inputValue(), 'Opening words and a second line');
  assert(await caption.evaluate(el => document.activeElement === el));
  await caption.fill('One more thought <strong>☀️</strong>');
  await caption.blur();
  await settled();
  assert.match(await notice.innerText(), /One more thought <strong>☀️<\/strong>/);
  assert.equal(row.caption, 'Other version');
  assert.equal(writes.length, writesBefore);
  const otherField = card.locator('[data-fld="cta"]');
  await otherField.fill('An independent change');
  await otherField.blur();
  await settled();
  assert.equal(row.caption, 'Other version', 'another field cannot carry the held text');
  assert.equal(writes.length, writesBefore + 1);
  await notice.locator('[data-conflict-mine]').click();
  await settled();
  assert.equal(row.caption, 'One more thought <strong>☀️</strong>', 'the last keystroke wins');
  assert.equal(writes.length, writesBefore + 2);
  await caption.fill('Set this one aside');
  row.caption = 'Edited elsewhere again';
  await caption.blur();
  await settled();
  await notice.locator('[data-conflict-theirs]').click();
  assert(await notice.locator('[data-conflict-restore]').isVisible());
  await caption.fill('My next edit');
  await caption.blur();
  await settled();
  assert.equal(row.caption, 'My next edit');
  assert.equal(await notice.count(), 0, 'a superseded draft cannot replace a later edit');
}

async function checkAltCaption(page, row, writes) {
  const card = page.locator('#calStrip .cal-card').nth(2);
  const settled = () => page.waitForFunction(id => !_calPendingEdits[id] && !_calSaveInFlight[id], row.id);
  const tab = card.locator('[data-captab="alt"]');
  const main = card.locator('[data-captab="main"]');
  const remove = card.locator('.cal-cap-tab-x');
  const height = () => card.locator('.cal-capblock').evaluate(e => e.offsetHeight);
  const resting = await height();
  const box = card.locator('[data-fld="caption_alt"]');
  const count = writes.length;
  await card.locator('.cal-altcap-add').click();
  const platform = name => page.locator('.cal-cap-tab-menu-item').filter({ hasText: name }).click();
  await platform('YouTube');
  assert(await box.evaluate(el => document.activeElement === el));
  await tab.press('ArrowLeft');
  assert(await main.evaluate(el => document.activeElement === el && el.getAttribute('aria-pressed') === 'true'));
  assert.equal(await height(), resting, 'the new tabs use the existing caption space');
  await main.press('ArrowRight');
  assert(await tab.evaluate(el => document.activeElement === el && el.getAttribute('aria-pressed') === 'true'));
  assert.equal(await height(), resting);
  await page.keyboard.press('Tab');
  assert(await remove.evaluate(el => el === document.activeElement && el.tagName === 'BUTTON'));
  assert.equal(await remove.getAttribute('aria-label'), 'Remove the YouTube caption');
  await box.fill('Second caption\n\nA second paragraph');
  await box.blur();
  await settled();
  assert.equal(row.caption_alt, 'Second caption\n\nA second paragraph');
  assert.equal(row.caption_alt_platform, 'youtube');
  assert.equal(writes.length, count + 1);
  row.caption_alt_platform = 'instagram';
  await box.fill('My next thought');
  await box.blur();
  await settled();
  const notice = card.locator('[data-cal-conflict]');
  assert.match(await notice.innerText(), /Instagram.*YouTube/);
  assert.equal(writes.length, count + 1, 'a platform-only change still protects the text');
  await notice.locator('[data-conflict-theirs]').click();
  assert.equal((await tab.innerText()).trim(), 'Instagram');
  assert(await notice.locator('.cal-conflict-text').evaluate(el => document.activeElement === el),
    'the new explanation keeps focus when the decision button disappears');
  await page.keyboard.press('Enter');
  assert.equal(writes.length, count + 1, 'another Enter cannot put the set-aside caption back');
  await page.keyboard.press('Tab');
  assert(await notice.locator('[data-conflict-restore]').evaluate(el => document.activeElement === el),
    'Tab stays on the same card and reaches the restore action');
  await notice.locator('[data-conflict-restore]').click();
  await settled();
  assert.equal(row.caption_alt, 'My next thought');
  assert.equal(row.caption_alt_platform, 'youtube');
  await tab.click();
  await platform('TikTok');
  await settled();
  assert.equal(row.caption_alt_platform, 'tiktok');
  assert.equal(row.caption_alt, 'My next thought');
  assert.equal(writes.length, count + 3, 'both halves travel together once');
  row.caption_alt = 'Changed while this tab was open';
  await card.locator('.cal-cap-tab-x').click();
  await page.locator('#confirmYes').click();
  await settled();
  assert.equal(row.caption_alt, 'Changed while this tab was open', 'removal also checks for newer text');
  assert.equal(writes.length, count + 3);
  await notice.locator('[data-conflict-mine]').click();
  await settled();
  assert.equal(row.caption_alt, '');
  assert.equal(row.caption_alt_platform, '');
  assert.equal(await tab.count(), 0);
  assert.equal(writes.length, count + 4);
  // A new empty tab is local even when an older card is still mounted.
  for (const name of ['Instagram', 'LinkedIn']) {
    await card.locator('.cal-altcap-add').click();
    await platform(name);
    await remove.press('Enter');
    await settled();
    assert.equal(await tab.count(), 0, 'the empty tab closes in place');
    assert.equal(writes.length, count + 4, 'no write for an empty tab');
  }
  const smaller = page.locator('#calZoomOut');
  let zooms = 0;
  while (zooms < 4 && await smaller.isEnabled()) {
    await smaller.click();
    zooms++;
  }
  await page.waitForSelector('#calView[data-zoom="xs"]');
  const compact = card.locator('[data-fld="caption"]');
  await compact.scrollIntoViewIfNeeded();
  await page.waitForFunction(id => {
    const field = document.querySelector('textarea[data-fld="caption"][data-pid="' + id + '"]');
    return field.offsetHeight === _calCapCollapsedH(field);
  }, row.id);
  const smallHeight = await height();
  assert(await compact.evaluate(el => {
    const tools = el.closest('.cal-cap-wrap').querySelector('.cal-cap-tools');
    return tools.getBoundingClientRect().bottom <= el.getBoundingClientRect().top + parseFloat(getComputedStyle(el).paddingTop);
  }), 'on the smallest cards, the first line starts below the tools');
  const placeholder = () => compact.evaluate(el => getComputedStyle(el, '::placeholder').color);
  assert.equal(await placeholder(), 'rgba(0, 0, 0, 0)', 'Generate has the resting placeholder space to itself');
  await compact.focus();
  assert.notEqual(await placeholder(), 'rgba(0, 0, 0, 0)', 'the compact hint is readable when typing');
  await compact.blur();
  await card.locator('.cal-altcap-add').click();
  await platform('Pinterest');
  await box.blur();
  assert.equal(await height(), smallHeight);
  assert(await card.locator('[data-capwrap="alt"] .cal-cap-toggle').isHidden(), 'no Show more on an empty compact box');
  await remove.click();
  for (let i = 0; i < zooms; i++) await page.locator('#calZoomIn').click();
}

async function checkCardColors(page, row, writes) {
  const card = page.locator('#calStrip .cal-card').first();
  const tag = card.locator('button.cal-card-color-tag');
  const picker = card.locator('.cal-card-color-picker');
  const focus = () => page.evaluate(() => document.activeElement.closest('.cal-card-color-pick')?.dataset.color ?? null);
  const press = key => page.keyboard.press(key);
  const count = writes.length;
  for (const key of ['Tab', 'Shift+Tab']) {
    await tag.focus();
    await press(key);
    const next = await page.evaluateHandle(() => document.activeElement);
    await tag.press('Enter');
    await picker.click({ position: { x: 58, y: 9 } });
    assert.equal(await focus(), '', 'pressing the color name keeps the current choice focused');
    await press(key);
    assert.equal(await picker.count(), 0, key + ' leaves the color row closed');
    assert(await tag.evaluate((el, n) => el !== n && document.activeElement === n, next), key + ' continues from the color tag');
    await next.dispose();
  }
  await tag.press('Space');
  assert.equal(await tag.getAttribute('aria-expanded'), 'true');
  assert.equal(await picker.getByRole('menuitemradio').count(), 5);
  assert.equal(await focus(), '', 'start on the current choice');
  assert.equal(await picker.getAttribute('data-choice'), 'No color');
  await press('ArrowLeft');
  assert.equal(await focus(), 'indigo');
  assert.equal(await picker.getAttribute('data-choice'), 'indigo');
  await picker.locator('[data-color="red"]').hover();
  assert.equal(await picker.getAttribute('data-choice'), 'red');
  await tag.hover();
  assert.equal(await picker.getAttribute('data-choice'), 'indigo');
  await press('ArrowRight');
  assert.equal(await focus(), '');
  await press('End');
  await press('ArrowUp');
  assert.equal(await focus(), 'emerald');
  await press('Home');
  await press('ArrowDown');
  assert.equal(await focus(), 'red');
  await press('Escape');
  assert(await tag.evaluate(el => document.activeElement === el && el.getAttribute('aria-expanded') === 'false'));
  assert.equal(writes.length, count, 'moving among colors makes no edits');

  await tag.press('Enter');
  await press('End');
  await press('Enter');
  await page.waitForFunction(id => !_calPendingEdits[id] && !_calSaveInFlight[id], row.id);
  assert.equal(row.color, 'indigo');
  assert.equal(writes.length, count + 1);
  assert.equal(await tag.getAttribute('data-color'), 'indigo');
  await tag.press('Enter');
  assert.equal(await focus(), 'indigo');
  assert.equal(await picker.locator('[aria-checked="true"]').getAttribute('data-color'), 'indigo');
  await picker.locator('[data-color="indigo"]').click();
  assert.equal(await picker.count(), 0);
  await page.waitForTimeout(350);
  assert.equal(writes.length, count + 1, 'choosing the current color again does not save a second time');
  await tag.click();
  await picker.locator('.is-clear').click();
  await page.waitForFunction(id => !_calPendingEdits[id] && !_calSaveInFlight[id], row.id);
  assert.equal(writes.length, count + 2);
  assert(!row.color && !(await tag.getAttribute('data-color')), 'the pointer still clears a tag');
}

async function checkCardFields(browser, origin) {
  const fixture = cards(8);
  const clients = [NAME.toLowerCase().replace(/[^a-z0-9]/g, '')];
  const { page, ctx, errors } = await openSheet(browser, origin, fixture.length, {
    width: 1280, height: 800, cards: fixture, hasTouch: true,
    flags: { sheet_fit_v1: { all: true }, calendar_upsert_ef_clients: { clients }, write_ui_reroute_clients: { clients } },
  });
  try {
    const press = key => page.keyboard.press(key);
    const captionText = fixture[0].caption;
    const savedDates = [];
    const writes = [];
    const settingsWrites = [];
    await page.route('**/functions/v1/calendar-upsert', async route => {
      if (route.request().method() !== 'POST') return route.fallback();
      const { post } = route.request().postDataJSON();
      if (post.id === 'p_cal_settings') {
        settingsWrites.push(JSON.parse(post.caption).collab_mode);
        return route.fulfill({ json: { ok: true, post }, headers: { 'access-control-allow-origin': '*' } });
      }
      const row = fixture.find(p => p.id === post.id);
      writes.push(post);
      if ('scheduled_date' in post) savedDates.push(post.scheduled_date);
      Object.assign(row, post, { updated_at: new Date().toISOString() });
      await route.fulfill({ json: { ok: true, post: row }, headers: { 'access-control-allow-origin': '*' } });
    });
    // Walking a card must never put a date edit or a paid action behind
    // an invisible focus stop. The visible calendar still owns the date.
    const card = page.locator('#calStrip .cal-card').first();
    const field = s => card.locator(s).first();
    const corners = locator => locator.evaluate(el => getComputedStyle(el).borderTopLeftRadius);
    for (const control of [page.locator('#calZoomIn'), page.locator('#calOrganizeBtn'),
      field('.cal-fld-cap'), field('.cal-comments-btn'), field('.cal-date-chip')]) {
      assert.equal(await corners(control), '7px', 'Sheet controls use the status bar corners');
    }
    const focusedOn = s => page.evaluate(sel => document.activeElement.matches(sel), s);
    await page.mouse.move(10, 10);
    await field('.cal-fld-name').focus();
    await press('Tab');
    assert(await focusedOn('.cal-date-chip'));
    await press('Enter');
    await page.waitForSelector('.dp-popup');
    assert(await focusedOn('[data-dp-day]'));
    await press('ArrowRight');
    await press('Escape');
    assert(await focusedOn('.cal-date-chip'));
    await press('Tab');
    assert(await focusedOn('.cal-link-pill-open'), 'skip the storage input and its invisible date segments');
    assert.equal(await field('.cal-fld-date-input').inputValue(), '');
    // The open picker survives a background card update. Its chosen date
    // must go to the replacement input as well as the saved post.
    await field('.cal-date-chip').click();
    await page.waitForSelector('.dp-popup');
    const swapped = await card.evaluate(old => {
      calState.posts.find(p => p.id === old.dataset.pid).name += ' edited';
      _calRenderBody({ preserveScroll: true });
      return !old.isConnected;
    });
    assert(swapped);
    await press('ArrowRight');
    const picked = await page.locator('.dp-popup :focus').getAttribute('data-dp-day');
    assert(picked);
    await press('Enter');
    assert.equal(await field('.cal-fld-date-input').inputValue(), picked, 'the live card shows the date picked after a repaint');
    assert(await focusedOn('.cal-date-chip'));
    await field('.cal-date-chip').click();
    assert.equal(await page.locator('.dp-popup :focus').getAttribute('data-dp-day'), picked, 'opening again starts from the new date');
    await page.locator('.dp-popup [data-dp-act="clear"]').click();
    assert.equal(await field('.cal-fld-date-input').inputValue(), '');
    await field('textarea.cal-fld-cap').focus();
    await press('Tab');
    assert(!await focusedOn('.cal-cap-gen'), 'a filled caption has no invisible Generate stop');
    assert(await focusedOn('.cal-cap-tools button'), 'Tab reaches the first visible caption action');
    await page.evaluate(() => {
      window.__copied = [];
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async content => { window.__copied.push(content); },
      } });
    });
    await field('textarea.cal-fld-cap').click();
    await field('.cal-cap-copy-open').click();
    assert.deepEqual(await page.evaluate(() => window.__copied), [await field('textarea.cal-fld-cap').inputValue()],
      'a single click directly from the editor copies the caption');
    const alt = await field('.cal-altcap-add').elementHandle();
    await field('textarea.cal-fld-cap').fill('');
    await field('textarea.cal-fld-cap').blur();
    assert.equal(await field('.cal-cap-copy-open').count(), 0, 'the empty caption drops its Copy action');
    assert(await alt.evaluate(button => button.isConnected), 'an action that is still available stays in place');
    await field('textarea.cal-fld-cap').fill(captionText);
    await field('textarea.cal-fld-cap').blur();
    await field('.cal-cap-copy-open').waitFor();
    assert.equal(await card.locator('.cal-cap-tools').count(), 1, 'one action bar when the caption has text again');
    await alt.dispose();
    for (const action of ['.cal-card-link', '.cal-card-del']) {
      await field(action).focus();
      // Exercise an actual keyboard arrival. After a click, WebKit can
      // treat a script's focus() alone as pointer focus.
      await press('Shift+Tab');
      await press('Tab');
      await page.waitForFunction(sel => {
        const el = document.activeElement;
        return el.matches(sel) && getComputedStyle(el).opacity === '1' && getComputedStyle(el).outlineStyle !== 'none';
      }, action, { timeout: 2000 });
    }

    await page.waitForFunction(() => !Object.keys(_calSaveInFlight).length && !Object.keys(_calPendingEdits).length);
    assert.deepEqual(savedDates, [picked, ''], 'the visible date and clear action are both saved exactly once');
    assert.equal(fixture[0].caption, captionText);
    await checkTextSaves(page, fixture[1], writes);
    await checkAltCaption(page, fixture[2], writes);
    await checkCardColors(page, fixture[0], writes);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('button[aria-label="More options"]:visible').first().click();
    await page.locator('#calOrganizeBtn').click();
    await page.locator('#calOrgCustom').click();
    const months = page.getByRole('dialog', { name: 'Pick a month' });
    assert(await months.evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.contains(document.activeElement) && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        && r.x >= 0 && r.y >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
    }), 'the picker is on top of the phone dialog and has focus');
    await months.getByRole('button', { name: 'Next year' }).click();
    await press('Escape');
    assert(await focusedOn('#calOrgCustom'));
    await page.locator('#calOrgCustom').click();
    await months.getByRole('button', { name: 'This month' }).click();
    assert(await page.evaluate(() => calState.monthFilter === _calCurrentMonthIso()));
    assert(await focusedOn('#calOrgCustom'));
    await press('Escape');
    await page.locator('#calCardStatusBtn').click();
    await page.locator('#calCardStatusMenu .cal-sf-mode').last().click();
    await page.locator('#calCardStatusMenu .cal-sf-row').first().click();
    for (const id of ['#calOrganizeBtn', '#calCardStatusBtn']) {
      const trigger = page.locator(id);
      assert.equal(await corners(trigger), '7px');
      await page.waitForFunction(sel => {
        const el = document.querySelector(sel), css = getComputedStyle(el);
        return el.matches('.is-filtered') && css.backgroundColor !== 'rgba(0, 0, 0, 0)'
          && css.backgroundColor !== css.color && css.backgroundColor === getComputedStyle(el.closest('dialog')).color;
      }, id, { timeout: 2000 });
    }
    await press('Escape');
    const settings = page.locator('.thumb-menu-content summary');
    if (await settings.isVisible()) await settings.tap();
    const row = page.locator('.cal-kebab-toggle').first();
    const help = row.locator('[data-sv-explain]'), control = row.getByRole('switch');
    const original = await control.getAttribute('aria-checked');
    await help.tap();
    const tip = page.locator('dialog[open] #globalTooltip');
    await tip.waitFor({ timeout: 3000 });
    assert(await tip.evaluate(el => {
      const r = el.getBoundingClientRect();
      return r.top > 0 && r.bottom < innerHeight && r.left > 0 && r.right < innerWidth;
    }), 'touch help sits inside the visible dialog');
    await help.tap();
    assert.equal(await tip.count(), 0, 'second tap hides help');
    assert.equal(await control.getAttribute('aria-checked'), original, 'help taps cannot operate the switch');
    assert.deepEqual(settingsWrites, []);
    await control.tap();
    assert.notEqual(await control.getAttribute('aria-checked'), original);
    const saved = page.waitForResponse(res => res.url().endsWith('/functions/v1/calendar-upsert')
      && res.request().method() === 'POST' && settingsWrites.length === 2, { timeout: 5000 });
    await control.tap();
    assert.equal(await control.getAttribute('aria-checked'), original);
    await saved;
    assert.deepEqual(settingsWrites, [true, false]);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
}

async function checkHistoryWithCardOpen(browser, origin) {
  const { page, ctx, errors } = await openSheet(browser, origin, 8, { width: 1280, height: 800, hasTouch: true, flags: { phone_polish_staff: { all: true } } });
  try {
    page.setDefaultTimeout(8000);
    await page.locator('#navToday').click();
    await page.locator('#calView').waitFor({ state: 'detached' });
    await page.locator('#navCalendar').click();
    const notes = page.locator('#calStrip .cal-comments-btn').first();
    const text = page.locator('#calCommentComposer');
    await notes.click();
    await text.fill('Still working on this');
    // A second layer is mounted on the document itself, above Notes.
    await page.evaluate(() => svThumbZoomOpen(document.querySelector('#calStrip .cal-card-thumb img').src));
    await page.locator('#svThumbZoom.open').waitFor();
    const awayAndBack = async selector => {
      await page.locator(selector).first().waitFor();
      await page.goBack();
      await page.locator('#calView').waitFor({ state: 'detached' });
      assert.equal(await page.locator(selector).count(), 0, 'no leftover ' + selector);
      assert.equal(await page.locator('html.sv-tz-lock, body.cal-modal-open').count(), 0, 'the next page can scroll');
      await page.goForward();
      await notes.waitFor();
      assert.equal(await page.locator(selector).count(), 0, 'Forward cannot restore a stale menu');
    };
    await awayAndBack('#svThumbZoom.open');
    await notes.click();
    assert.equal(await text.inputValue(), 'Still working on this');
    await page.keyboard.press('Escape');
    for (const [trigger, menu] of [
      ['.cal-fld-substatus-trigger:enabled', '.cal-fld-status-menu.open'],
      ['.cal-files-btn', '#calFilesMenu'],
      ['.cal-card-thumb img', '#calLightbox.open'],
    ]) {
      await page.locator('#calStrip ' + trigger).first().click();
      await awayAndBack(menu);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    const tile = page.locator('#calStrip [data-thumb-card]').first();
    await tile.tap();
    await page.locator('#calStrip .cal-card-thumb img').first().tap();
    await page.locator('#calLightbox.open').waitFor();
    await page.goBack();
    await tile.waitFor();
    await page.locator('#calLightbox.open, html.sv-phone-locked, body.cal-modal-open').first().waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#calLightbox.open, html.sv-phone-locked, body.cal-modal-open').count(), 0,
      'Back from the phone detail closes the picture before restoring the grid');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
}

module.exports = async function checkSheetNavigation(browser, origin) {
  {
    const fixture = cards(36);
    fixture[1].caption = 'First line\nSecond line\nThird line\nFourth line';
    fixture.at(-1).caption = 'A longer caption that needs to open fully. '.repeat(44);
    const { page, errors } = await openSheet(browser, origin, 36, {
      width: 1280, height: 800, flags: { sheet_fit_v1: { all: true } }, cards: fixture,
    });
    const settle = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const trigger = page.locator('#calStrip .cal-comp-caption .cal-fld-substatus-trigger');
    const menu = page.locator('.cal-fld-status-menu');
    const press = key => page.keyboard.press(key);

    await checkToolbar(page);

    // An ordinary hover leaves the stored label intact.
    // A genuinely changed title still prevents reuse, just like an edit.
    const tag = page.locator('#calStrip .cal-card-color-tag').first();
    await tag.hover();
    const tooltip = page.locator('#globalTooltip');
    await tooltip.waitFor();
    const hint = await tooltip.textContent();
    await page.mouse.move(18, 150);
    await tooltip.waitFor({ state: 'hidden' });
    assert(hint && await tag.getAttribute('data-tip') === hint && await tag.getAttribute('title') === null, 'the label stays available without a native popup');
    const reuse = await page.evaluate(() => {
      const current = () => document.getElementById('calStrip');
      const move = (away, whileAway) => {
        const old = current();
        onCalViewChange(away);
        const detached = !old.isConnected && !current();
        if (whileAway) whileAway(old);
        onCalViewChange('organizer');
        return detached && old === current();
      };
      const same = move('week');
      const relabeled = move('week', old => { old.querySelector('.cal-card-color-tag').dataset.tip = 'Outdated label'; });
      const field = () => current().querySelector('textarea.cal-fld-cap');
      const changed = move('month', old => { old.querySelector('textarea.cal-fld-cap').value = 'Old browser value'; });
      const value = field().value;
      const marked = move('week', old => { old.querySelector('.cal-card').classList.add('dragging'); });
      const dragging = !!current().querySelector('.dragging');
      const post = calState.posts.find(p => p.id === field().dataset.pid);
      const incoming = move('month', () => { post.caption = 'New caption received while away'; });
      const fresh = field().value;
      return { same, relabeled, changed, value, marked, dragging, incoming, fresh };
    });
    assert(reuse.same, 'keep the clean desktop strip through a quick view change');
    assert(!reuse.relabeled, 'a different title rejects the old strip');
    assert(!reuse.changed && reuse.value !== 'Old browser value', 'an altered field cannot come back from a discarded view');
    assert(!reuse.marked && !reuse.dragging, 'an altered card cannot bring back a drag or a menu');
    assert(!reuse.incoming && reuse.fresh === 'New caption received while away', 'incoming work wins over the old Sheet');

    // Let the browser report a real detach. An immediate round trip in
    // one task would skip the resize observer's disconnect callback.
    const captionWatch = await page.evaluate(async () => {
      const field = () => document.querySelector('#calStrip textarea.cal-fld-cap');
      const tick = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const first = field();
      onCalViewChange('week');
      await tick();
      onCalViewChange('organizer');
      await tick();
      const restored = field();
      const oldWidth = restored._capLastW;
      restored.style.maxWidth = '125px';
      await tick();
      await tick();
      const result = [restored === first, oldWidth > restored.clientWidth, restored._capLastW === restored.clientWidth];
      restored.style.removeProperty('max-width');
      await tick();
      return result;
    });
    assert.deepEqual(captionWatch, [true, true, true], 'a reused caption still responds to width changes');

    // The second caption fits at rest. Zooming out adds a Show more
    // button after the Sheet mounts, without changing any post.
    const changedSize = await page.evaluate(async () => {
      const strip = () => document.getElementById('calStrip');
      const button = () => strip().querySelectorAll('.cal-cap-toggle')[1];
      const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const start = calState.zoom, before = strip(), hidden = button().hidden;
      calState.zoom = 'xs';
      _calApplyZoom();
      await frame();
      const shown = !button().hidden;
      onCalViewChange('week');
      onCalViewChange('organizer');
      await frame();
      const same = before === strip() && !button().hidden;
      const next = strip();
      button().setAttribute('aria-expanded', 'true');
      onCalViewChange('month');
      onCalViewChange('organizer');
      await frame();
      const reset = next !== strip() && button().getAttribute('aria-expanded') === 'false';
      calState.zoom = start;
      _calApplyZoom();
      return { hidden, shown, same, reset };
    });
    assert(changedSize.hidden && changedSize.shown, 'zoom reveals a previously hidden Show more button');
    assert(changedSize.same, 'a late Show more keeps the same Sheet available after Week');
    assert(changedSize.reset, 'an unexpected expanded button discards the stale Sheet');
    await settle();

    // Leave and return before the old 200 ms scroll timer could fire.
    const offset = await page.evaluate(async () => {
      const strip = document.getElementById('calStrip');
      await new Promise(r => { strip.addEventListener('scroll', r, { once: true }); strip.scrollLeft = 3132; });
      const left = strip.scrollLeft;
      onCalViewChange('month');
      onCalViewChange('organizer');
      return left;
    });
    await settle();
    const scroll = () => page.locator('#calStrip').evaluate(el => el.scrollLeft);
    assert.equal(await scroll(), offset, 'return to the same position on the Sheet');
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => _calGetSavedScroll(calClientSlug(calState.client))), offset, 'detached strip cannot overwrite position');

    const strip = await page.locator('#calStrip').elementHandle();
    assert.equal(await page.locator('.cal-view-btn[aria-current="page"]').getAttribute('data-cal-view'), 'organizer');
    await page.locator('.cal-view-btn[data-cal-view="organizer"]').dblclick();
    await settle();
    assert(await strip.evaluate(el => el.isConnected), 'repeating the active Sheet button leaves the same cards in place');
    assert.equal(await scroll(), offset, 'even a double click stays at the same position');
    await strip.dispose();

    // A resize should keep the same card under the middle of the window.
    const center = () => page.evaluate(() => [...document.querySelectorAll('#calStrip .cal-card')].find(c => {
      const r = c.getBoundingClientRect();
      return r.left <= innerWidth / 2 && r.right >= innerWidth / 2;
    })?.dataset.pid);
    const here = await center();
    assert(here, 'middle of the strip has a card');
    for (const id of ['Out', 'Out', 'In', 'In', 'In', 'Out']) {
      await page.locator('#calZoom' + id).click();
      await settle();
      assert.equal(await center(), here, 'zoom keeps the same card in view');
    }
    await page.locator('#calStrip').evaluate(strip => { strip.scrollLeft = 0; });
    await settle();
    await page.locator('#calZoomOut').click();
    assert.equal(await scroll(), 0, 'the first card stays on the left edge');
    await page.locator('#calZoomIn').click();

    // The browser can skip the insides of distant cards, even during a
    // resize. The last card must be ready to read and edit on arrival.
    const last = page.locator('#calStrip .cal-card').last();
    const caption = last.locator('textarea.cal-fld-cap').first();
    for (const id of ['Out', 'Out', 'In', 'In']) {
      await page.locator('#calZoom' + id).click();
      await settle();
      // An old Show more button can already be visible while the field
      // still carries the previous size. Check the next arrival directly.
      const ready = await caption.evaluate(async el => {
        const strip = el.closest('#calStrip');
        const previouslySized = !!el.style.height;
        await new Promise(requestAnimationFrame);
        strip.scrollLeft = strip.scrollWidth;
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        return !previouslySized || (el.offsetHeight === _calCapCollapsedH(el) && el._capLastW === el.clientWidth);
      });
      assert(ready, 'a returning caption fits the new zoom on arrival');
      await last.locator('.cal-cap-toggle:visible').first().waitFor({ timeout: 3000 });
      await settle();
      const m = await caption.evaluate(el => ({
        height: el.offsetHeight, expected: _calCapCollapsedH(el), width: el.clientWidth, last: el._capLastW,
        clamped: el.closest('.cal-cap-wrap').classList.contains('is-clamped'),
      }));
      assert(m.clamped && m.height > 0 && m.height === m.expected && m.last === m.width, 'caption at the far end is sized before editing');
      await caption.focus();
      assert(await caption.evaluate(el => el.clientHeight < el.scrollHeight && getComputedStyle(el).overflowY === 'auto'), 'long caption opens for reading');
      await caption.blur();
      await page.locator('#calStrip').evaluate(strip => { strip.scrollLeft = 0; });
      await settle();
    }

    // The first draw must already have usable rows. Waiting for the
    // browser to click a moving item would hide a missed quick press.
    for (const opener of [trigger.first(), page.locator('#calStrip .cal-fld-setall').first(), page.locator('#calStrip .cal-altcap-add').first()]) {
      const opened = await opener.evaluate(el => {
        const labels = [...el.closest('.cal-card').querySelectorAll('.cal-fld-substatus-label')].map(label => label.firstChild);
        el.click();
        const menu = document.querySelector('.cal-fld-status-menu');
        const choice = menu.querySelector('.cal-fld-status-item:enabled');
        const box = choice.getBoundingClientRect();
        return {
          visible: getComputedStyle(menu).opacity === '1',
          ready: choice.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)),
          stable: labels.length > 0 && labels.every(node => node?.isConnected),
        };
      });
      assert.deepEqual(opened, { visible: true, ready: true, stable: true }, 'a desktop menu opens in place with its first row ready');
      await press('Escape');
    }

    const repaired = await trigger.first().evaluate(el => {
      const label = el.querySelector('.cal-fld-substatus-label');
      const expected = label.textContent;
      const wrap = el.closest('.cal-fld-substatus-wrap');
      const saved = wrap.dataset.val;
      const color = [...el.classList].find(c => c.startsWith('cal-fld-status-'));
      el.classList.replace(color, 'cal-fld-status-other');
      wrap.dataset.val = label.textContent = label.dataset.tip = 'Old value';
      el.click();
      return wrap.dataset.val === saved && label.textContent === expected && label.dataset.tip === expected
        && el.classList.contains(color) && !el.classList.contains('cal-fld-status-other');
    });
    assert(repaired, 'a quick open still corrects stale status text and color');
    await press('Escape');

    for (const [button, popup] of [['.cal-files-btn', '#calFilesMenu'], ['.cal-card-color-tag', '.cal-card-color-picker']]) {
      const atEdge = page.locator('#calStrip ' + button).nth(8);
      await atEdge.evaluate(el => el.closest('.cal-card').scrollIntoView({ block: 'nearest', inline: 'center' }));
      await settle();
      await atEdge.evaluate(el => {
        el.closest('#calStrip').scrollLeft += el.getBoundingClientRect().right - innerWidth + 10;
      });
      await settle();
      const point = await atEdge.evaluate(el => {
        const b = el.getBoundingClientRect();
        return { x: b.left + b.width / 2, y: b.top + b.height / 2, gap: innerWidth - b.right };
      });
      assert(point.gap >= 0 && point.gap <= 20, 'place the trigger at the right edge');
      await page.mouse.click(point.x, point.y);
      await settle();
      const fits = await page.locator(popup).evaluate(el => {
        const box = el.getBoundingClientRect();
        return box.left >= 0 && box.right <= innerWidth;
      });
      assert(fits, button + ' shows every choice near the right edge');
      await press('ArrowDown');
      await page.locator('#calStrip').evaluate(strip => { strip.scrollLeft = 0; });
      await settle();
      await page.locator(popup).waitFor({ state: 'detached', timeout: 1800 });
      assert.equal(await atEdge.getAttribute('aria-expanded'), 'false');
      assert(await page.evaluate(() => scrollX === 0 && document.documentElement.scrollWidth <= innerWidth),
        button + ' cannot stretch the page after the card leaves the strip');
    }

    // Every card has the same Set all hint. It cannot identify the opener.
    const repeated = page.locator('#calStrip .cal-fld-setall[data-tip]');
    assert(await repeated.count() > 1);
    assert(await repeated.evaluateAll(nodes => nodes.every(el => el.dataset.tip === nodes[0].dataset.tip)));
    for (const opener of [trigger.first(), page.locator('#calStrip .cal-fld-setall').first()]) {
      await opener.focus();
      await press('Tab');
      const next = await page.evaluateHandle(() => document.activeElement);
      await opener.focus();
      await press('Enter');
      await menu.waitFor();
      const items = menu.locator('.cal-fld-status-item:enabled');
      const focused = () => items.evaluateAll(els => els.indexOf(document.activeElement));
      assert((await focused()) >= 0, 'opening with the keyboard focuses an enabled choice');
      await menu.click({ position: { x: 36, y: 3 } });
      assert((await focused()) >= 0, 'pressing the space above the choices keeps keyboard control');
      await press('Home');
      assert.equal(await focused(), 0);
      await press('ArrowUp');
      assert.equal(await focused(), await items.count() - 1);
      await press('ArrowDown');
      assert.equal(await focused(), 0);
      await press('End');
      assert.equal(await focused(), await items.count() - 1);
      await press('Escape');
      assert(await opener.evaluate(el => el === document.activeElement && el.getAttribute('aria-expanded') === 'false'));
      await press('Space');
      await menu.waitFor();
      await press('Tab');
      assert.equal(await menu.count(), 0, 'Tab closes the floating menu');
      assert(await opener.evaluate((el, target) => target !== el && target === document.activeElement, next), 'Tab continues in the normal Sheet order');
      await next.dispose();

      await opener.press('Enter');
      await menu.waitFor();
      assert(await opener.evaluate(el => {
        const id = el.closest('.cal-card').dataset.pid;
        calState.posts.find(p => p.id === id).name += ' updated';
        _calRenderBody({ preserveScroll: true });
        return !el.isConnected;
      }), 'a changed title replaces the card under the menu');
      assert.equal(await opener.getAttribute('aria-expanded'), 'true', 'the new trigger still owns the open menu');
      await press('Escape');
      assert(await opener.evaluate(el => el === document.activeElement && el.getAttribute('aria-expanded') === 'false'),
        'the new trigger takes focus and announces the closed menu');
    }

    await trigger.first().press('Enter');
    await menu.waitFor();
    await trigger.first().evaluate(el => {
      const id = el.closest('.cal-card').dataset.pid;
      calState.posts.find(p => p.id === id).caption_status = 'In Progress';
      _calRenderBody({ preserveScroll: true });
    });
    assert.equal(await menu.count(), 0, 'a changed status cannot leave the old selection open');
    assert(await trigger.first().evaluate(el => el.classList.contains('cal-fld-status-in-progress')));

    const edge = trigger.nth(4);
    await edge.evaluate(el => { document.getElementById('calStrip').scrollLeft += el.getBoundingClientRect().left - innerWidth + 123; });
    await settle();
    const box = await edge.boundingBox();
    await page.mouse.click(box.x + 63, box.y + box.height / 2);
    await menu.waitFor();
    await page.waitForTimeout(200);
    const m = await menu.boundingBox();
    assert(m.x >= 9 && m.x + m.width <= 1271, 'final menu width fits at the right edge');
    await press('Escape');

    await page.setViewportSize({ width: 1280, height: 240 });
    await trigger.first().scrollIntoViewIfNeeded();
    await settle();
    await trigger.first().click();
    await menu.waitFor();
    await page.waitForTimeout(220);
    const short = await menu.boundingBox();
    assert(await menu.evaluate(el => el.scrollHeight > el.clientHeight), 'fixture needs a scrollable popup');
    await page.mouse.move(short.x + 75, short.y + 110);
    await page.mouse.wheel(0, 165);
    await page.waitForTimeout(220);
    assert.equal(await menu.count(), 1, 'scrolling the choices keeps the menu open');
    assert(await menu.evaluate(el => el.scrollTop > 0));
    await page.locator('#calStrip').evaluate(strip => strip.dispatchEvent(new Event('scroll')));
    assert.equal(await menu.count(), 1, 'a delayed scroll event cannot close a list at the same position');
    await page.locator('#calStrip').evaluate(strip => { strip.scrollLeft += 300; });
    await settle();
    assert.equal(await menu.count(), 0, 'moving the underlying strip still closes the desktop menu');

    // A different client cannot inherit a queued scroll. Read before
    // and after the debounce to cover both immediate return and reload.
    const pos = await page.evaluate(async () => {
      const strip = document.getElementById('calStrip');
      const original = calClientSlug(calState.client), other = 'Another example';
      localStorage.setItem('syncview_cal_scroll_' + calClientSlug(other), '143');
      await new Promise(r => { strip.addEventListener('scroll', r, { once: true }); strip.scrollLeft = 2345; });
      onCalClientChange(other);
      const read = () => [original, calClientSlug(other)].map(_calGetSavedScroll);
      const fast = read();
      await new Promise(r => setTimeout(r, 500));
      return [fast, read(), document.getElementById('calStrip').scrollLeft];
    });
    assert.deepEqual(pos, [[2345, 143], [2345, 143], 143], 'a delayed scroll belongs to the original client');
    assert.deepEqual(errors, []);
    await page.context().close();
  }
  await checkCardFields(browser, origin);
  await checkHistoryWithCardOpen(browser, origin);
  console.log('Calendar Sheet navigation passed');
};
