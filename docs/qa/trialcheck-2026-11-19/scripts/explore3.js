'use strict';
const X = require('./common');
const { C, tag, btns, vis, log, shot, cardText, seen, sleep } = X;
(async () => {
  const { E, page } = await X.start({ seed: ['A', 'B'] });
  await vis(page, C + ' .trl-tab-add').click(); await sleep(500);
  await page.locator('.trl-add-item').last().click(); await sleep(800);
  const inp = vis(page, '.trl-imp input');
  log('imp placeholder', await inp.getAttribute('placeholder'));
  await page.locator('.trl-imp button', { hasText: 'Show videos' }).click(); await sleep(700);
  log('EMPTY SUBMIT:', await page.locator('.trl-imp').innerText().then((t) => t.replace(/\s+/g, ' ').slice(0, 400)));
  await inp.fill('https://f.io/fixture-share'); await page.locator('.trl-imp button', { hasText: 'Show videos' }).click(); await sleep(1500);
  log('LISTED:', await page.locator('.trl-imp').innerText().then((t) => t.replace(/\s+/g, ' ').slice(0, 900)));

  await shot(page, '08-import-list-' + tag);
  // press the add button as offered
  // pick G for the last video (a v2 card stops at E)
  await page.locator('.trl-imp-row').last().locator('.sv-select-trigger').click(); await sleep(300);
  await shot(page, '08b-import-picker-' + tag);
  await page.locator('.trl-imp-row').last().locator('.sv-select-option', { hasText: /^G$/ }).click(); await sleep(400);
  log('PICKS:', await page.evaluate(() => [...document.querySelectorAll('.trl-imp-row')].map((r) => r.querySelector('.trl-imp-name').textContent + ' -> ' + r.querySelector('.sv-select-trigger').textContent.trim())));
  const add = page.locator('.trl-imp button').filter({ hasText: /^Add/ }).last();
  log('add btn:', await add.innerText().catch(() => 'none'), await add.isDisabled().catch(() => ''));
  await add.click().catch((e) => log('add click failed', e.message.slice(0, 100))); await sleep(1800);
  log('AFTER IMPORT:', await cardText(page), JSON.stringify(await seen(page)));
  log('import still open:', await page.locator('.trl-imp').locator('visible=true').count());
  await shot(page, '09-after-import-' + tag);
  log('calls', JSON.stringify(E.M.calls), 'versions', E.M.versions.map((v) => v.letter + ':' + v.frame_url + ':' + v.status).join(' '), 'errors', E.errors);
  await E.S.close();
})().catch(require('./common').die);
