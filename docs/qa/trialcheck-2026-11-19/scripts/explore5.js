'use strict';
const X = require('./common');
const { C, tag, btns, vis, log, shot, cardText, seen, sleep, menuItems } = X;
(async () => {
  const { E, page } = await X.start({ seed: ['A', 'B', 'C'] });
  await X.tab(page, 'B');
  // thumbnail of B
  await vis(page, C + ' .trl-thumb-edit').click(); await sleep(400);
  const ti = vis(page, C + ' .trl-thumb-input');
  log('thumb placeholder:', await ti.getAttribute('placeholder'));
  await ti.fill('hello'); await ti.press('Enter'); await sleep(900);
  log('BAD THUMB:', JSON.stringify(await seen(page)), '|', await cardText(page));
  await shot(page, '14-B-thumb-bad-' + tag);
  await X.dismiss(page);
  if (!(await vis(page, C + ' .trl-thumb-input').count())) { await vis(page, C + ' .trl-thumb-edit').click(); await sleep(400); }
  const ti2 = vis(page, C + ' .trl-thumb-input');
  await ti2.fill('https://e.example/b-thumb.jpg'); await ti2.press('Enter'); await sleep(1200);
  log('THUMB SET:', JSON.stringify((await seen(page)).seen), E.M.versions[1].thumbnail_url);
  await shot(page, '15-B-thumb-set-' + tag);
  log(await btns(page));
  // part pills: Video pill of B
  const pill = vis(page, C + ' .cal-fld-substatus-trigger[aria-label^="Version B Video"]');
  await pill.click(); await sleep(500);
  log('B VIDEO MENU:', await menuItems(page));
  await shot(page, '16-B-video-menu-' + tag);
  await page.locator('.cal-fld-status-menu .cal-fld-status-item', { hasText: /^Approved$/ }).last().click(); await sleep(1200);
  log('after Approved:', JSON.stringify(await seen(page)), await cardText(page));
  // caption pill (inherits A): disabled?
  const cp = vis(page, C + ' .cal-fld-substatus-trigger[aria-label^="Version B Caption"]');
  log('B caption pill:', await cp.getAttribute('aria-label'), 'disabled', await cp.isDisabled(), 'tip', await cp.getAttribute('data-tip'), await cp.getAttribute('title'));
  await cp.hover({ force: true }); await sleep(900);
  await shot(page, '17-B-caption-pill-hover-' + tag);
  // strip menu
  await X.strip(page);
  log('STRIP MENU:', await menuItems(page));
  await shot(page, '18-strip-menu-gated-' + tag);
  await page.keyboard.press('Escape'); await sleep(300);
  // Versions menu (chevron)
  await vis(page, C + ' .trl-vmenu').click(); await sleep(500);
  log('VERSIONS MENU:', await menuItems(page));
  await shot(page, '19-versions-menu-' + tag);
  await page.keyboard.press('Escape');
  log('calls:', JSON.stringify(E.M.calls.map((c) => c.action + ':' + c.letter + ':' + (c.status || c.thumbnail_url || '') + ':' + (c.part || ''))));
  log('errors', E.errors);
  await E.S.close();
})().catch(require('./common').die);
