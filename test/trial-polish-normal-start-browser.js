'use strict';
/*
 * Trial card polish, item 2 (Sidney, 17 Nov 2026), IN A REAL BROWSER, fully offline (test/helpers/trial-polish-lib.js
 * answers trial-reels with the function's own rules, startParts included). On a card whose own pills read In Progress,
 * at 1440 and 390:
 *   - the trial goes on with the card's link (Version A), then Version B is added: Version A's pills read exactly what
 *     the card's did (In Progress), and Version B's read In Progress too, as a new card starts (they read For SMM
 *     Approval before);
 *   - Version B's Video pill moved to For SMM Approval sends that word and reads it; moved back to In Progress sends
 *     In Progress (not For SMM Approval) and reads it;
 *   - no pill wording is cut off; no page errors.
 */
const { createTrialEnv, sleep } = require('./helpers/trial-polish-lib');

const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }

(async () => {
  const E = await createTrialEnv({ engine: process.env.TRIAL_TABS_ENGINE });
  const { T, open, card, vid, LINK, cropped } = E;
  const pills = (page) => page.evaluate(() => {
    const c = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((x) => x.offsetParent).pop();
    return c ? [...c.querySelectorAll('.trl-parts .cal-fld-substatus-trigger .cal-fld-substatus-label, .cal-fld-substatus-wrap[class*="cal-comp-"] .cal-fld-substatus-label')]
      .filter((e) => e.getClientRects().length).map((e) => e.textContent.trim()).join(' / ') : '';
  });
  const tab = (page, l) => page.evaluate((x) => { const t = [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-tabs .trl-tab')].filter((b) => b.getClientRects().length).find((b) => b.textContent.trim() === x); if (t) t.click(); }, l);
  const pick = async (page, word) => {
    await page.evaluate(() => { const b = [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-parts .trl-part[data-part="video"] button')].filter((x) => x.getClientRects().length).pop(); if (b) { b.scrollIntoView({ block: 'center' }); } });
    await sleep(250);
    await page.evaluate(() => { const b = [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-parts .trl-part[data-part="video"] button')].filter((x) => x.getClientRects().length).pop(); if (b) b.click(); });
    await sleep(350);
    await page.locator('.cal-fld-status-menu .cal-fld-status-item', { hasText: new RegExp('^' + word + '$') }).last().click();
    await sleep(1200);
  };
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const label = w + 'px';
    for (const k of ['video_status', 'graphic_status', 'caption_status']) card[k] = 'In Progress';
    vid.file_url = LINK('A'); card.asset_url = LINK('A');
    T.enabled = false; T.versions = []; T.calls = [];
    let page = await open(w, h);
    const errs = []; page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    const before = await pills(page);
    // On, with the card's link as Version A; then Version B.
    await page.evaluate(() => svTrialToggle('p_t1', true));
    await sleep(1500);
    await page.evaluate(() => svTrialEdit('p_t1', '+'));
    await sleep(400);
    const input = await page.$('.cal-card[data-pid="p_t1"] .trl-link-input');
    if (input) { await input.fill(LINK('B')); await input.press('Enter'); }
    await sleep(1800);
    await page.close();
    page = await open(w, h);
    page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .trl-tabs'), null, { timeout: 15000 }).catch(() => {});
    await tab(page, 'A'); await sleep(400);
    const a = await pills(page);
    ok(before === 'In Progress / In Progress / In Progress' && a === before, `${label}: Version A's pills read what the card's did (${before} -> ${a})`);
    await tab(page, 'B'); await sleep(400);
    const b = await pills(page);
    ok(b === 'In Progress / In Progress / In Progress', `${label}: a new Version B starts In Progress, as a new card does (${b})`);
    T.calls = [];
    await pick(page, 'For SMM Approval');
    let c = T.calls.find((x) => x.action === 'version_status_set');
    ok(c && c.letter === 'B' && c.part === 'video' && c.status === 'For SMM Approval' && /^For SMM Approval/.test(await pills(page)), `${label}: B's video moved on to For SMM Approval (${JSON.stringify(c)} | ${await pills(page)})`);
    T.calls = [];
    await pick(page, 'In Progress');
    c = T.calls.find((x) => x.action === 'version_status_set');
    ok(c && c.status === 'In Progress' && /^In Progress/.test(await pills(page)), `${label}: and back to In Progress, sent as In Progress (${JSON.stringify(c)} | ${await pills(page)})`);
    const cut = await cropped(page);
    ok(!cut.length, `${label}: nothing is cut off (${JSON.stringify(cut)})`);
    ok(!errs.length, `${label}: no page errors (${errs.join(' | ')})`);
    await page.close();
  }
  await E.S.close();
  console.log(`\ntrial-polish-normal-start-browser: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
