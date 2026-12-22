'use strict';
/*
 * Trial card polish, items 3, 4 and 5 (Sidney, 17 Nov), IN A REAL BROWSER, fully offline (test/helpers/trial-polish-lib.js;
 * fictional data). On a v2 trial card with Versions A and B, at 1440 and 390:
 *   - item 3 (and Sidney, 21 Dec): the trial makes the card no taller than the same card without it; Schedule and Start
 *     trial are in the dropdown on the Video row, a greyed one with its reason; a card that needs someone (the client's
 *     OK awaited on a Scheduled card) says so beside the arrow;
 *   - item 4: the card shows no grid and no line of pips;
 *   - item 5: switching from A to B moves nothing (the card's height, the pills', the line over them and the Video row's
 *     places are the same) and crops nothing; no pill says "follows A";
 *   - no page errors.
 */
const { createTrialEnv, sleep } = require('./helpers/trial-polish-lib');

const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }

(async () => {
  const E = await createTrialEnv({ engine: process.env.TRIAL_TABS_ENGINE });
  const { T, V, open, cropped } = E;
  const okP = () => Object.assign(V.emptyPart(), { smm_ok_at: 'x', kasper_ok_at: 'x', client_ok_at: 'x' });
  T.enabled = true;
  // Where everything sits, relative to the card's top.
  const layout = (page) => page.evaluate(() => {
    const c = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((x) => x.offsetParent).pop();
    if (!c) return null;
    const top = c.getBoundingClientRect().top;
    const at = (sel) => [...c.querySelectorAll(sel)].filter((e) => e.getClientRects().length).map((e) => { const r = e.getBoundingClientRect(); return Math.round(r.top - top) + ':' + Math.round(r.height); }).join(',');
    return {
      h: Math.round(c.getBoundingClientRect().height),
      places: { line: at('.cal-fld-setall'), pills: at('.trl-parts .cal-fld-substatus-trigger'), row: at('.trl-main'), tabs: at('.trl-tabs'), notes: at('.cal-notes-btn, [class*="notes-btn"]') },
      grid: !!c.querySelector('.trl-grid') || !!c.querySelector('.trl-pips'),
      pillWords: [...c.querySelectorAll('.trl-parts .cal-fld-substatus-trigger')].map((b) => b.textContent.trim()).join(' / '),
      word: ((c.querySelector('.trl-menu-btn .trl-word') || {}).textContent || '').trim(),
      why: (c.querySelector('.trl-menu-btn') || { getAttribute: () => '' }).getAttribute('aria-label'),
    };
  });
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const label = w + 'px';
    T.versions = [T.row('A'), T.row('B')]; T.scheduled_at = null;
    // The same card without its trial, for the height.
    T.enabled = false;
    let page = await open(w, h);
    const plain = await layout(page);
    await page.close();
    T.enabled = true;
    page = await open(w, h);
    const errs = []; page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .trl-tabs'), null, { timeout: 15000 }).catch(() => {});
    const a = await layout(page);
    // On the phone the open card gives the letters a line of their own, wide enough for a thumb.
    if (w > 600) ok(a && plain && a.h === plain.h, `${label}: the trial card is as tall as the same card without a trial (${a && a.h} vs ${plain && plain.h}px)`);
    ok(a && !a.word, `${label}: with nothing for anybody to do, no word stands beside the arrow (${a && a.word})`);
    ok(a && !a.grid, `${label}: no grid and no pips on the card`);
    // The dropdown.
    await page.evaluate(() => { const b = [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-menu-btn')].filter((x) => x.getClientRects().length).pop(); if (b) b.scrollIntoView({ block: 'center' }); });
    await sleep(250);
    await page.evaluate(() => { const b = [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-menu-btn')].filter((x) => x.getClientRects().length).pop(); if (b) b.click(); });
    await sleep(400);
    const menu = await page.evaluate(() => [...document.querySelectorAll('.trl-dd :is(.trl-dd-i, .trl-dd-note)')].map((b) => b.innerText.trim() + (b.disabled ? ' (off)' : '')));
    // Supervisor, 17 Nov: the reason is said once; the items read "Approve all versions" (23 Nov, offered while a version is unapproved), "Schedule", "Start trial" and (OPEN_REPAIRS 743) "Post it", not in capitals.
    ok(/\|Approve all versions\|Schedule \(off\)\|Start trial \(off\)\|Post it \(off\)\|Version A's video[^|]+\|/.test(menu.join('|')) && menu.filter((t) => /Version A's video/.test(t)).length === 1,
      `${label}: the dropdown holds the trial's steps in sentence case, Schedule, Start trial and Post it greyed with their one reason under them (${JSON.stringify(menu)})`);
    await page.evaluate(() => { try { _calCloseStatusMenu(); } catch (e) {} });
    // A to B moves nothing.
    const cutA = await cropped(page);
    await page.evaluate(() => { const t = [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-tabs .trl-tab')].filter((b) => b.getClientRects().length).find((b) => b.textContent.trim() === 'B'); if (t) t.click(); });
    await sleep(700);
    const b = await layout(page);
    const cutB = await cropped(page);
    ok(a && b && a.h === b.h && JSON.stringify(a.places) === JSON.stringify(b.places), `${label}: switching A to B moves nothing (${JSON.stringify(a && a.places)} vs ${JSON.stringify(b && b.places)}; ${a && a.h} vs ${b && b.h}px)`);
    ok(!cutA.length && !cutB.length, `${label}: nothing is cut off on A or on B (${JSON.stringify(cutA.concat(cutB))})`);
    ok(b && !/follows/i.test(b.pillWords), `${label}: no pill says "follows A" (${b && b.pillWords})`);
    ok(!errs.length, `${label}: no page errors (${errs.join(' | ')})`);
    await page.close();
    // A Scheduled card waiting on the client's OK still says so on the card.
    T.versions = [T.row('A', undefined, { parts: { video: okP(), thumbnail: okP(), caption: okP() } }),
      T.row('B', undefined, { parts: { video: Object.assign(V.emptyPart(), { smm_ok_at: 'x', kasper_ok_at: 'x' }), thumbnail: okP(), caption: okP() } })];
    T.scheduled_at = '2026-11-10T10:00:00Z';
    page = await open(w, h);
    await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .trl-tabs'), null, { timeout: 15000 }).catch(() => {});
    const s = await layout(page);
    ok(s && s.word === 'On hold' && /Waiting for the client's OK on Version B\./.test(s.why), `${label}: a Scheduled card that needs someone says so beside the arrow, with the reason (${s && s.word}, ${s && s.why})`);
    await page.close();
    T.scheduled_at = null;
  }
  await E.S.close();
  console.log(`\ntrial-polish-compact-browser: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
