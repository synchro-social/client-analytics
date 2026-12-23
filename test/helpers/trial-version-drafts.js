'use strict';

// Desktop. Re-enter the verified calendar in the same tab, with a second
// page looking at the same version and the same fictional backend.
const { staffEnv, seed, sleep } = require('./trialcheck-lib');

module.exports = async function trialVersionDrafts(ok) {
  const env = await staffEnv();
  const { S, M } = env;
  seed(env, ['A', 'B', 'C']);
  const card = '.cal-card[data-pid="p_t1"]:visible ';
  const select = (p, letter) => p.locator(card + '.trl-tab[aria-pressed]').filter({ hasText: letter }).last().click();
  const writes = () => M.calls.filter(c => c.action === 'version_fields_set');
  try {
    const page = await env.open(1280, 800);
    page.setDefaultTimeout(6000);
    const cap = page.locator(card + '.trl-cap-in').last();
    const cta = page.locator(card + '.trl-cta-in').last();
    const retry = page.locator(card + '.trl-retry:visible').last();
    const reopen = async () => {
      await S.openCalendar(page);
      const list = page.locator('[data-thumb-display="list"]').first();
      if (await list.isVisible()) await list.click();
      await select(page, 'B');
      await cap.waitFor();
    };
    await select(page, 'B');
    const words = 'First line\n\nOne more thought 📝';
    await cap.fill(words);
    const second = await env.open(1920, 1080);
    await select(second, 'B');
    const other = second.locator(card + '.trl-cap-in').last();
    ok(!await other.inputValue(), 'a second tab has its own version edits');
    await other.fill('Saved elsewhere');
    await other.press('Control+Enter');
    await second.waitForFunction(() => !Object.values(_trlPending).some(items => items.length));
    await second.close();
    const n = writes().length;
    ok(n === 1 && M.versions[1].caption === 'Saved elsewhere', 'second tab saves its version');
    await reopen();
    ok(await cap.inputValue() === words && await retry.isVisible(), 'interrupted caption comes back with its line breaks');
    await cap.focus(); await cap.blur(); await sleep(200);
    ok(writes().length === n, 'leaving recovered text alone does not submit it');
    await retry.click();
    await page.locator('#confirmOverlay.active').waitFor();
    ok(writes().length === n, 'a newer caption needs a choice before it can be replaced');
    await page.keyboard.press('Escape');
    await cap.press('Escape');
    await retry.waitFor({ state: 'hidden' });
    ok(await cap.inputValue() === 'Saved elsewhere' && writes().length === n, 'Escape returns to the latest caption without writing');

    // From the card, not from the field: the card redraws its version's fields after an answer, and a field that was
    // just replaced has no card any more.
    const height = () => page.locator('.cal-card[data-pid="p_t1"]:visible').last().evaluate(el => el.offsetHeight);
    const normal = await height();
    M.refuse = b => b.action === 'version_fields_set' ? { status: 409, error: 'conflict' } : null;
    await cta.fill('Keep these words');
    await cta.press('Enter');
    await page.locator('#confirmOverlay.active').waitFor();
    await page.keyboard.press('Escape');
    await retry.waitFor();
    ok(await height() === normal, 'the call to action retry adds no card height');
    M.refuse = null;
    await reopen();
    ok(await cta.inputValue() === 'Keep these words' && await retry.isVisible(), 'failed call to action and retry survive reload');
    await select(page, 'C');
    ok(!await cta.inputValue() && !await retry.isVisible(), 'the next version has no borrowed draft');
    await select(page, 'B');
    const before = writes().length;
    await retry.click();
    await page.waitForFunction(() => !Object.values(_trlPending).some(items => items.length));
    await reopen();
    ok(writes().length === before + 1 && M.versions[1].cta === 'Keep these words' && !await retry.isVisible(),
      'one retry writes only to the original version and retires the draft');
    M.delay = 600;
    await cap.fill('Save this first');
    await cap.press('Control+Enter');
    await cap.fill('Still writing');
    await page.waitForFunction(() => !Object.values(_trlPending).some(items => items.length));
    M.delay = 0;
    await reopen();
    ok(M.versions[1].caption === 'Save this first' && await cap.inputValue() === 'Still writing',
      'an earlier reply cannot clear words typed after it was sent');
    await cap.press('Escape');
    await retry.waitFor({ state: 'hidden' });
    await cta.fill('');
    await reopen();
    ok(!await cta.inputValue() && await retry.isVisible() && M.versions[1].cta === 'Keep these words',
      'clearing the field and reloading keeps the empty edit without sending it');
    M.versions[1].id += '-replacement';
    await reopen();
    ok(await cta.inputValue() === 'Keep these words' && !await retry.isVisible(),
      'a new video with a reused letter never inherits the earlier draft');

    // Open Compare while the save that the first press starts is still on its way.
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await page.route('**/functions/v1/trial-reels', async route => {
      const r = route.request();
      if (r.method() === 'POST' && r.postDataJSON()?.action === 'version_fields_set') await gate;
      await route.fallback();
    });
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async () => { throw new Error('offline copy fallback'); } },
    }));
    const panel = page.locator('#trlCmpOverlay.open');
    const copy = panel.locator('[aria-label="Version B"] .trl-cmp-k .trl-cmp-copy');
    const focused = loc => loc.evaluate(el => el === document.activeElement);
    try {
      await cap.fill('Save before comparing');
      await page.locator(card + '.trl-menu-btn').last().click();
      await page.locator('.trl-dd .trl-dd-i', { hasText: 'Compare versions' }).click();
      await panel.waitFor();
      await sleep(120);
      ok(await focused(panel.locator('.trl-cmp-x')), 'Compare opens at its close button during a save');
      await copy.press('Enter');
      await sleep(150);
      ok(await focused(copy), 'the copy fallback returns to the version being read');
    } finally {
      release();
    }
    await page.waitForFunction(() => !Object.values(_trlPending).some(items => items.length));
    await sleep(120);
    ok(await focused(copy), 'a late save leaves focus on the same version and control');
    const zoom = panel.locator('.trl-cmp-zoom').first();
    await zoom.press('Enter');
    await page.locator('#calLightbox.open').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('#calLightbox.open').waitFor({ state: 'hidden' });
    ok(await focused(zoom) && await page.locator('body.cal-modal-open').count(),
      'leaving the picture returns to Compare with the calendar still locked');
    await page.keyboard.press('Escape');
    ok(!await panel.isVisible() && !await page.locator('body.cal-modal-open').count(),
      'leaving Compare restores scrolling');
    ok(!env.errors.length, 'version drafts have no page errors');
  } finally {
    await S.close();
  }
};
