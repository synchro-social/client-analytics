'use strict';
const X = require('./common');
const { C, tag, btns, vis, log, shot, cardText, seen, sleep, menuItems, LINK } = X;
const acts = (E, n) => JSON.stringify(E.M.calls.slice(n).map((c) => c.action + (c.step ? ':' + c.step : '') + (c.letter ? ':' + c.letter : '') + (c.direction ? ':' + c.direction : '') + (c.enabled !== undefined ? ':' + c.enabled : '')));
(async () => {
  // 1. A card with a winner, as a fresh page load shows it.
  {
    const { E, page } = await X.start({ pre: (E) => { X.seed(E, ['A', 'B', 'C'], { approved: true }); E.M.versions.forEach((v) => { v.status = v.letter === 'B' ? 'winner' : 'lost'; });
      Object.assign(E.M.sw, { winner_letter: 'B', card_letter: 'B', scheduled_at: new Date().toISOString() });
      Object.assign(E.card, { video_status: 'Posted', graphic_status: 'Posted', caption_status: 'Posted', status: 'Posted' }); E.vid.file_url = LINK('B'); E.card.asset_url = LINK('B'); } });
    log('WINNER fresh:', await cardText(page)); await shot(page, '40-winner-fresh-' + tag);
    log(await btns(page));
    await vis(page, C + ' .trl-pencil').click(); await sleep(600);
    log('PENCIL on winner:', await cardText(page), JSON.stringify(await seen(page))); await shot(page, '41-winner-pencil-' + tag);
    const inp = vis(page, C + ' .trl-link-input');
    if (await inp.count()) { log('placeholder', await inp.getAttribute('placeholder'), await inp.getAttribute('aria-label')); await inp.fill(LINK('d')); await inp.press('Enter'); await sleep(1200); log('ADD ON WINNER:', await cardText(page), JSON.stringify((await seen(page)).modal), acts(E, 0)); await shot(page, '42-winner-add-' + tag); await X.dismiss(page); }
    await vis(page, C + ' .trl-vmenu').click().catch(() => log('no vmenu')); await sleep(500);
    log('VMENU on winner:', await menuItems(page), JSON.stringify((await seen(page)).menu)); await shot(page, '43-winner-vmenu-' + tag); await page.keyboard.press('Escape');
    let n = E.M.calls.length;
    await vis(page, C + ' .trl-sw-slot').click(); await sleep(800);
    log('SWITCH on winner:', JSON.stringify(await seen(page)), acts(E, n)); await shot(page, '44-winner-switch-' + tag);
    await X.dismiss(page); await sleep(1500);
    log('after switch off on winner:', acts(E, n), '|', await cardText(page)); await shot(page, '45-winner-off-' + tag);
    log(await btns(page));
    const sw = vis(page, C + ' .trl-sw-slot');
    if (await sw.count()) { n = E.M.calls.length; await sw.click(); await sleep(1200); log('SWITCH BACK ON:', JSON.stringify(await seen(page)), acts(E, n), '|', await cardText(page)); await shot(page, '46-winner-back-on-' + tag); await X.dismiss(page); }
    log('errors', E.errors); await E.S.close();
  }
  // 2. Before the trial: switch off (which version stays), drop, restore.
  {
    const { E, page } = await X.start({ seed: ['A', 'B', 'C'] });
    E.M.versions[1].caption = 'B words';
    let n = E.M.calls.length;
    await vis(page, C + ' .trl-sw-slot').click(); await sleep(700);
    log('OFF MENU:', JSON.stringify((await seen(page)).menu)); await shot(page, '47-off-menu-' + tag);
    await page.locator('.cal-fld-status-menu button', { hasText: /Version B/ }).last().click(); await sleep(800);
    log('OFF pick B ask:', JSON.stringify((await seen(page)).modal)); await shot(page, '48-off-keep-B-ask-' + tag);
    await X.dismiss(page); await sleep(2500);
    log('after off keeping B:', acts(E, n), '|', await cardText(page), '| card', E.card.asset_url, E.card.caption, '| enabled', E.M.enabled); await shot(page, '49-off-kept-B-' + tag);
    log(await btns(page));
    // on again
    n = E.M.calls.length;
    await vis(page, C + ' .trl-sw-slot').click(); await sleep(1500);
    log('ON AGAIN:', acts(E, n), '|', await cardText(page), '| versions', E.M.versions.map((v) => v.letter + ':' + v.status + ':' + v.frame_url.slice(-1)).join(' '), 'card_letter', E.M.sw.card_letter); await shot(page, '50-on-again-' + tag);
    // drop C via versions menu
    await X.tab(page, 'C'); await vis(page, C + ' .trl-vmenu').click(); await sleep(500);
    log('VMENU C:', JSON.stringify((await seen(page)).menu));
    await page.locator('.cal-fld-status-menu button').filter({ hasText: /Drop/i }).last().click(); await sleep(900);
    log('DROP C:', JSON.stringify((await seen(page)).modal), '|', await cardText(page)); await X.dismiss(page); await sleep(900); await shot(page, '51-dropped-C-' + tag);
    await vis(page, C + ' .trl-vmenu').click(); await sleep(500);
    log('VMENU after drop:', JSON.stringify((await seen(page)).menu)); await shot(page, '52-vmenu-restore-' + tag);
    await page.keyboard.press('Escape');
    // drop the card's own version (tab of card letter)
    const cl = E.M.sw.card_letter; await X.tab(page, cl); await vis(page, C + ' .trl-vmenu').click(); await sleep(500);
    log('VMENU card version ' + cl + ':', JSON.stringify((await seen(page)).menu)); await shot(page, '53-vmenu-card-version-' + tag);
    log('errors', E.errors); await E.S.close();
  }
})().catch(X.die);
