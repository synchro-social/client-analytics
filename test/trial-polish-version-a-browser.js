'use strict';
/*
 * Trial card polish, items 1 and 6 (Sidney, 17 Nov: "it's just like four cards inside of one"), IN A REAL BROWSER, fully
 * offline (test/helpers/trial-polish-lib.js; fictional data). On a v2 trial card, at 1440 and 390:
 *   - a card switched on with no link, then given its link with the Video pencil: that link IS Version A
 *     (version_add), and "+ Add version" then asks for Version B;
 *   - a card that already carries a link no version has: "+ Add version" asks for Version B, and adding puts the card's
 *     link in as Version A first, then the new one as Version B;
 *   - with the A / B tabs on Version B, the pencil edits Version B's link (version_link_set for B), never the card's;
 *   - the dropdown has no "Change ... link" and no "Add a version" (since 18 Nov a version has only Drop there: the
 *     Frame.io folder is the +'s second choice); a + right after the tabs adds the next letter. Since 18 Nov the "+ Add
 *     version" row is gone from a v2 card, so "Add" below is that +;
 *   - no page errors.
 */
const { createTrialEnv, sleep } = require('./helpers/trial-polish-lib');

const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }

(async () => {
  const E = await createTrialEnv({ engine: process.env.TRIAL_TABS_ENGINE });
  const { T, open, card, vid, LINK } = E;
  const typeInto = async (page, sel, text) => {
    await page.waitForSelector(sel, { timeout: 5000 }).catch(() => {});
    const el = await page.$(sel);
    if (!el) return false;
    await el.fill(text);
    await el.press('Enter');
    await sleep(1500);
    return true;
  };
  const addLabel = (page) => page.evaluate(() => { const b = [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-tabs .trl-tab-add')].filter((x) => x.getClientRects().length).pop(); return b ? b.getAttribute('aria-label') : ''; });
  // The + beside the tabs; with a version on the card it offers two choices, and "Paste a link" is the paste field.
  const pressAdd = async (page) => {
    await page.evaluate(() => { const b = [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-tabs .trl-tab-add')].filter((x) => x.getClientRects().length).pop(); if (b) b.scrollIntoView({ block: 'center' }); });
    await sleep(300);
    await page.evaluate(() => { const b = [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-tabs .trl-tab-add')].filter((x) => x.getClientRects().length).pop(); if (b) b.click(); });
    await sleep(400);
    if (await page.$('.trl-add-pop')) { await page.locator('.trl-add-pop [role=menuitem]', { hasText: 'Paste a link' }).click(); await sleep(400); }
  };
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const label = w + 'px';
    // (a) Switched on with no link; the link comes with the pencil.
    vid.file_url = null; card.asset_url = ''; T.enabled = true; T.versions = []; T.calls = [];
    let page = await open(w, h);
    const errs = []; page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    await page.evaluate(() => { const b = document.querySelector('.cal-card[data-pid="p_t1"] .trl-main .cal-link-edit'); if (b) b.click(); });
    await sleep(400);
    const typed = await typeInto(page, '.cal-card[data-pid="p_t1"] .trl-link-input', LINK('A'));
    ok(typed && T.calls.some((c) => c.action === 'version_add' && c.link === LINK('A')) && T.versions.map((v) => v.letter).join('') === 'A',
      `${label}: the link pasted with the Video pencil is Version A (${JSON.stringify(T.calls.map((c) => c.action))}, versions ${T.versions.map((v) => v.letter).join('')})`);
    ok(/Version B/.test(await addLabel(page)), `${label}: "+ Add version" then asks for Version B (${await addLabel(page)})`);
    await page.close();

    // (b) The card carries a link no version has (pasted before this fix): it is Version A, the new link Version B.
    vid.file_url = LINK('A'); card.asset_url = LINK('A'); T.versions = []; T.calls = [];
    page = await open(w, h);
    page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    ok(/Version B/.test(await addLabel(page)), `${label}: with the card's link not yet a version, "+ Add version" asks for Version B (${await addLabel(page)})`);
    await pressAdd(page);
    await typeInto(page, '.cal-card[data-pid="p_t1"] .trl-link-input', LINK('B'));
    await sleep(800);
    const adds = T.calls.filter((c) => c.action === 'version_add').map((c) => c.link);
    ok(adds.join(',') === [LINK('A'), LINK('B')].join(',') && T.versions.map((v) => v.letter + '=' + v.frame_url).join(',') === 'A=' + LINK('A') + ',B=' + LINK('B'),
      `${label}: adding puts the card's link in as Version A, then the new one as Version B (${JSON.stringify(T.versions.map((v) => v.letter + '=' + v.frame_url))})`);
    await page.close();

    // (c) and (d): tabs on, Version B on show.
    T.versions = [T.row('A'), T.row('B')]; T.calls = [];
    page = await open(w, h);
    page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    await page.evaluate(() => svTrialTab('p_t1', 'B'));
    await sleep(500);
    await page.evaluate(() => { const b = document.querySelector('.cal-card[data-pid="p_t1"] .trl-main .cal-link-edit'); if (b) b.click(); });
    await sleep(400);
    const field = await page.evaluate(() => { const i = document.querySelector('.cal-card[data-pid="p_t1"] .trl-link-input'); return i ? i.dataset.letter : ''; });
    ok(field === 'B', `${label}: on Version B the pencil opens Version B's link (${field || 'no field'})`);
    await typeInto(page, '.cal-card[data-pid="p_t1"] .trl-link-input', LINK('b2'));
    ok(T.calls.some((c) => c.action === 'version_link_set' && c.letter === 'B' && c.link === LINK('b2')) && !T.calls.some((c) => c.action === 'attach'),
      `${label}: it saves Version B's link only (${JSON.stringify(T.calls.map((c) => c.action + ':' + (c.letter || '')))})`);
    await page.evaluate(() => { const b = document.querySelector('.cal-card[data-pid="p_t1"] .trl-menu-btn'); if (b) b.click(); });
    await sleep(400);
    const items = await page.evaluate(() => [...document.querySelectorAll('.trl-dd .trl-dd-i')].map((b) => b.textContent.trim()));
    ok(items.filter((t) => /Version|link|folder/.test(t)).join('|') === 'Drop Version B',
      `${label}: for a version the dropdown has Drop only: no "Change ... link", no "Add a version", no Frame.io folder (${JSON.stringify(items)})`);
    await page.keyboard.press('Escape');
    await page.evaluate(() => { try { _calCloseStatusMenu(); } catch (e) {} });
    const plus = await page.evaluate(() => { const b = document.querySelector('.cal-card[data-pid="p_t1"] .trl-tabs .trl-tab-add'); return b && b.getClientRects().length ? b.getAttribute('aria-label') : ''; });
    ok(plus === 'Add Version C', `${label}: a + right after the tabs adds Version C (${plus})`);
    await pressAdd(page);
    const addField = await page.evaluate(() => { const i = document.querySelector('.cal-card[data-pid="p_t1"] .trl-link-input'); return i ? i.getAttribute('aria-label') : ''; });
    ok(/Version C/.test(addField), `${label}: the + opens the paste field for Version C (${addField})`);
    ok(!errs.length, `${label}: no page errors (${errs.join(' | ')})`);
    await page.close();
  }
  await E.S.close();
  console.log(`\ntrial-polish-version-a-browser: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
