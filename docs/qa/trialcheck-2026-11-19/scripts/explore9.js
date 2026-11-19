'use strict';
// Month / Week dots, and the Production sub-issue's Trial block with New cut ready.
const X = require('./common');
const { C, tag, btns, vis, log, shot, cardText, seen, sleep, menuItems, LINK } = X;
const T0 = new Date().toISOString();
(async () => {
  const { E, page } = await X.start({ pre: (E) => { X.seed(E, ['A', 'B', 'C', 'D'], { approved: true });
    const V = E.R.V; const cf = { thumbnail_url: E.card.thumbnail_url, caption: E.card.caption, cta: null };
    const r = V.statusPatchV2(E.M.versions, { letter: 'B', status: 'Tweaks Needed', part: 'video', card: cf, cardLetter: 'A', mainLink: LINK('A'), needsClient: true }, T0); Object.assign(E.M.versions[1], r.patch);
    E.M.versions[2].parts = { video: Object.assign(V.emptyPart(), { smm_ok_at: T0 }), thumbnail: V.emptyPart(), caption: V.emptyPart() };
    E.M.versions[2].thumbnail_url = 'https://e.example/c.jpg';
    E.M.versions[3].parts = E.R.V.startParts({ first: false, card: E.card, current: { video: LINK('D'), thumbnail: '', caption: '|' } }); } });
  log('SHEET:', await cardText(page));
  await shot(page, '61-mixed-sheet-' + tag);
  for (const view of ['month', 'week']) {
    await page.evaluate((v) => onCalViewChange(v), view); await sleep(1800);
    const marks = await page.evaluate(() => [...document.querySelectorAll('.trl-mk')].filter((x) => x.getClientRects().length).map((x) => x.className + ' :: ' + (x.getAttribute('aria-label') || x.getAttribute('data-tip') || x.title || x.innerText).slice(0, 200)).slice(0, 6));
    log(view.toUpperCase(), 'marks:', marks);
    await shot(page, '62-' + view + '-dots-' + tag);
    const m = page.locator('.trl-mk').locator('visible=true').first();
    if (await m.count()) { await m.hover(); await sleep(900); await shot(page, '63-' + view + '-dots-hover-' + tag); log(view, 'popover:', await page.evaluate(() => [...document.querySelectorAll('.trl-pop, [class*="trl-grid"]')].filter((x) => x.getClientRects().length).map((x) => x.innerText.replace(/\s+/g, ' ').slice(0, 300))));
      if (X.W < 600) { await m.click({ force: true }).catch(() => {}); await sleep(800); await shot(page, '63b-' + view + '-dots-tap-' + tag); log(view, 'after tap:', JSON.stringify((await seen(page)).menu), await page.evaluate(() => [...document.querySelectorAll('.trl-pop, [class*="trl-grid"], .sv-sheet, [class*="sheet"]')].filter((x) => x.getClientRects().length).map((x) => x.className + '::' + x.innerText.replace(/\s+/g, ' ').slice(0, 200)).slice(0, 4))); await page.keyboard.press('Escape'); } }
  }
  // Production
  const pp = await E.S.newPage(); await pp.setViewportSize({ width: X.W, height: X.H });
  pp.on('pageerror', (e) => E.errors.push('prod: ' + String(e.message).slice(0, 200)));
  await E.S.openProduction(pp);
  log('PROD LIST rows:', await pp.evaluate(() => [...document.querySelectorAll('[data-prod-row]')].map((r) => r.innerText.replace(/\s+/g, ' ').slice(0, 200))));
  await shot(pp, '64-prod-list-' + tag);
  await pp.evaluate(() => _prodOpenDeliverable('del_vid_1')); await sleep(2800);
  const block = () => pp.evaluate(() => { const n = [...document.querySelectorAll('.trl-prod-block')].find((x) => x.offsetParent); return n ? n.innerText.replace(/\s+/g, ' ') : '(no block)'; });
  log('PROD VIDEO block:', await block());
  log(await btns(pp, '.trl-prod-block'));
  await pp.evaluate(() => { const n = [...document.querySelectorAll('.trl-prod-block')].find((x) => x.offsetParent); if (n) n.scrollIntoView({ block: 'center' }); }); await sleep(300);
  await shot(pp, '65-prod-video-block-' + tag);
  const fix = pp.locator('.trl-prod-block button.trl-prod-fix').locator('visible=true').first();
  log('fix buttons:', await pp.locator('.trl-prod-block button.trl-prod-fix').locator('visible=true').count());
  if (await fix.count()) { const n = E.M.calls.length; await fix.click(); await sleep(1500); log('NEW CUT READY:', JSON.stringify(E.M.calls.slice(n)), JSON.stringify(await seen(pp)), '|', await block()); await shot(pp, '66-prod-new-cut-' + tag); await X.dismiss(pp); }
  // edit a version's link in production
  const ed = pp.locator('.trl-prod-block .trl-prod-row button', { hasText: /Edit|Change|Replace/ }).locator('visible=true').first();
  if (await ed.count()) { await ed.click(); await sleep(500); await shot(pp, '67-prod-edit-link-' + tag); log('EDIT ROW:', await block()); log(await btns(pp, '.trl-prod-block')); }
  await pp.evaluate(() => _prodOpenDeliverable('del_gra_1')); await sleep(2500);
  log('PROD THUMB block:', await block()); await shot(pp, '68-prod-thumb-block-' + tag);
  log(await btns(pp, '.trl-prod-block'));
  log('wide', await pp.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), 'errors', E.errors);
  await E.S.close();
})().catch(X.die);
