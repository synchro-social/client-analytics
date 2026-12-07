'use strict';
/*
 * Trial card polish, item 7 (Sidney, 17 Nov 2026), the page half, IN A REAL BROWSER, fully offline
 * (test/helpers/trial-polish-lib.js; fictional data; the signed-in member is the harness's "Browser Staff", id m1).
 * The Trial reels switch on a card shows only to the staff trial_reels_switch_staff lists, on every client; a trial
 * card that is on keeps working for everyone else. At 1440 and 390:
 *   - listed (by member id): the off card shows the switch, and it sends switch_set;
 *   - not listed: the off card shows no switch; an on card (two versions) keeps its versions row, tabs and pills but has
 *     no switch, and svTrialToggle sends nothing;
 *   - the flag row missing: no switch;
 *   - a refusal from the function (switch_not_allowed) is said in words;
 *   - no page errors.
 */
const { createTrialEnv, sleep } = require('./helpers/trial-polish-lib');

const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }

(async () => {
  const E = await createTrialEnv({ engine: process.env.TRIAL_TABS_ENGINE });
  const { T, open } = E;
  const look = (page) => page.evaluate(() => {
    const c = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((x) => x.offsetParent).pop();
    if (!c) return null;
    return { sw: [...c.querySelectorAll('.trl-menu-btn')].filter((b) => b.getClientRects().length).length, row: !!c.querySelector('.trl-main'),
      tabs: c.querySelectorAll('.trl-tabs .trl-tab:not(.trl-tab-add)').length, pills: c.querySelectorAll('.trl-parts .cal-fld-substatus-trigger').length };
  });
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const label = w + 'px';
    const errs = [];
    // Listed by member id.
    T.switchStaff = ['m1']; T.enabled = false; T.versions = []; T.calls = []; T.refuse = null;
    let page = await open(w, h);
    page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    let v = await look(page);
    ok(v && v.sw === 1, `${label}: a listed staff member sees the one Trial button on an off card (it holds the switch) (${JSON.stringify(v)})`);
    await page.evaluate(() => { const b = [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-menu-btn')].filter((x) => x.getClientRects().length).pop(); if (b) b.click(); });
    await sleep(400);
    await page.evaluate(() => { const b = document.querySelector('.trl-mm .trl-mm-sw'); if (b) b.click(); });
    await sleep(1200);
    ok(T.calls.some((c) => c.action === 'switch_set' && c.enabled === true), `${label}: and turning it on sends switch_set`);
    await page.close();

    // Not listed.
    T.switchStaff = ['00000000-0000-4000-8000-00000000bbbb', 'Fixture Someone']; T.enabled = false; T.versions = []; T.calls = [];
    page = await open(w, h);
    page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    v = await look(page);
    ok(v && v.sw === 0, `${label}: someone not listed sees no switch on an off card (${JSON.stringify(v)})`);
    await page.close();
    T.enabled = true; T.versions = [T.row('A'), T.row('B')];
    page = await open(w, h);
    page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .trl-tabs'), null, { timeout: 15000 }).catch(() => {});
    v = await look(page);
    ok(v && v.sw === 0 && v.row && v.tabs === 2 && v.pills === 3, `${label}: on a trial card they keep the versions (row, tabs, pills) with no switch (${JSON.stringify(v)})`);
    await page.evaluate(() => svTrialToggle('p_t1', false, true));
    await sleep(800);
    ok(!T.calls.some((c) => c.action === 'switch_set'), `${label}: svTrialToggle sends nothing for them`);
    await page.close();

    // The flag row missing.
    T.switchStaff = null; T.enabled = false; T.versions = [];
    page = await open(w, h);
    page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    v = await look(page);
    ok(v && v.sw === 0, `${label}: with trial_reels_switch_staff missing nobody sees the switch (${JSON.stringify(v)})`);
    await page.close();

    // The function refuses: said in words.
    T.switchStaff = ['m1']; T.enabled = false; T.calls = [];
    T.refuse = (b) => (b.action === 'switch_set' ? 'switch_not_allowed' : '');
    page = await open(w, h);
    page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    await page.evaluate(() => { const b = [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-menu-btn')].filter((x) => x.getClientRects().length).pop(); if (b) b.click(); });
    await sleep(400);
    await page.evaluate(() => { const b = document.querySelector('.trl-mm .trl-mm-sw'); if (b) b.click(); });
    await sleep(1500);
    const said = await page.evaluate(() => (window.__seen || []).map((x) => x.a + ' ' + x.b).join(' | '));
    ok(/not open to you yet/.test(said), `${label}: a switch_not_allowed refusal is said in words (${said.slice(0, 200)})`);
    T.refuse = null;
    await page.close();
    ok(!errs.length, `${label}: no page errors (${errs.join(' | ')})`);
  }
  await E.S.close();
  console.log(`\ntrial-polish-switch-gate-browser: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
