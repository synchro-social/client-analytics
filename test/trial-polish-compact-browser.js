'use strict';
/*
 * Trial card polish, items 3, 4 and 5 (Sidney, 17 Nov), IN A REAL BROWSER, fully offline (test/helpers/trial-polish-lib.js;
 * fictional data). On a v2 trial card with Versions A and B, at 1440 and 390:
 *   - item 3: the trial strip is one quiet line ("Trial · 2 versions"), no buttons on the card; Schedule and Start trial
 *     are in the menu the line opens, a greyed one with its reason; a line that needs someone (the client's OK awaited
 *     on a Scheduled card) still shows under it;
 *   - item 4: the card shows no grid and no line of pips;
 *   - item 5: switching from A to B moves nothing (the card's height, the pills', the strip's and the Video row's
 *     places are the same) and crops nothing; the Video row reads "Version B" alone; no pill says "follows A";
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
      places: { strip: at('.trl-strip'), pills: at('.trl-parts .cal-fld-substatus-trigger'), row: at('.trl-main'), tabs: at('.trl-tabs'), notes: at('.cal-notes-btn, [class*="notes-btn"]') },
      stripH: Math.round(((c.querySelector('.trl-strip') || { getBoundingClientRect: () => ({ height: 0 }) }).getBoundingClientRect()).height),
      cardBtns: [...c.querySelectorAll('.trl-strip .trl-sbtn')].length,
      grid: !!c.querySelector('.trl-grid') || !!c.querySelector('.trl-pips'),
      rowLabel: ((c.querySelector('.trl-main .cal-link-label') || {}).textContent || '').trim(),
      pillWords: [...c.querySelectorAll('.trl-parts .cal-fld-substatus-trigger')].map((b) => b.textContent.trim()).join(' / '),
      line: ((c.querySelector('.trl-strip-line') || {}).textContent || '').trim(),
    };
  });
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const label = w + 'px';
    T.versions = [T.row('A'), T.row('B')]; T.scheduled_at = null;
    let page = await open(w, h);
    const errs = []; page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .trl-strip'), null, { timeout: 15000 }).catch(() => {});
    const a = await layout(page);
    ok(a && a.cardBtns === 0 && a.stripH > 0 && a.stripH <= (w < 600 ? 48 : 26) && !a.line, `${label}: the strip is one line (a phone's tap height) with no buttons on the card (${a && a.stripH}px, ${a && a.cardBtns} buttons)`);
    ok(a && !a.grid, `${label}: no grid and no pips on the card`);
    // The strip's menu.
    await page.evaluate(() => { const b = [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-strip-menu')].filter((x) => x.getClientRects().length).pop(); if (b) b.scrollIntoView({ block: 'center' }); });
    await sleep(250);
    await page.evaluate(() => { const b = [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-strip-menu')].filter((x) => x.getClientRects().length).pop(); if (b) b.click(); });
    await sleep(400);
    const menu = await page.evaluate(() => ({ items: [...document.querySelectorAll('.trl-strip-pop .trl-sbtn')].map((b) => (b.querySelector('.trl-sbtn-t') || b).textContent.trim() + (b.disabled ? ' (off)' : '')),
      note: ((document.querySelector('.trl-strip-pop .trl-strip-note') || {}).textContent || '').trim(),
      shown: [...document.querySelectorAll('.trl-strip-pop .trl-sbtn')].map((b) => b.innerText.trim()),
      whys: document.querySelectorAll('.trl-strip-pop .trl-sbtn-why').length }));
    // Supervisor, 17 Nov: the reason is said once, at the top; the items read "Approve all versions" (23 Nov, offered while a version is unapproved), "Schedule", "Start trial" and (OPEN_REPAIRS 743) "Post it", not in capitals.
    ok(menu.whys === 0 && menu.shown.join('|') === 'Approve all versions|Schedule|Start trial|Post it', `${label}: the reason is said once, and the items read in sentence case (${JSON.stringify(menu.shown)}, ${menu.whys} repeated reasons)`);
    ok(menu.items.includes('Schedule (off)') && menu.items.includes('Start trial (off)') && /Version A's video/.test(menu.note),
      `${label}: the line's menu holds Schedule and Start trial, greyed, and says why (${JSON.stringify(menu)})`);
    await page.evaluate(() => { try { _calCloseStatusMenu(); } catch (e) {} });
    // A to B moves nothing.
    const cutA = await cropped(page);
    await page.evaluate(() => { const t = [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-tabs .trl-tab')].filter((b) => b.getClientRects().length).find((b) => b.textContent.trim() === 'B'); if (t) t.click(); });
    await sleep(700);
    const b = await layout(page);
    const cutB = await cropped(page);
    ok(a && b && a.h === b.h && JSON.stringify(a.places) === JSON.stringify(b.places), `${label}: switching A to B moves nothing (${JSON.stringify(a && a.places)} vs ${JSON.stringify(b && b.places)}; ${a && a.h} vs ${b && b.h}px)`);
    ok(!cutA.length && !cutB.length, `${label}: nothing is cut off on A or on B (${JSON.stringify(cutA.concat(cutB))})`);
    ok(b && b.rowLabel === 'Version B', `${label}: the Video row reads "Version B" alone (${b && b.rowLabel})`);
    ok(b && !/follows/i.test(b.pillWords), `${label}: no pill says "follows A" (${b && b.pillWords})`);
    ok(!errs.length, `${label}: no page errors (${errs.join(' | ')})`);
    await page.close();
    // A Scheduled card waiting on the client's OK still says so on the card.
    T.versions = [T.row('A', undefined, { parts: { video: okP(), thumbnail: okP(), caption: okP() } }),
      T.row('B', undefined, { parts: { video: Object.assign(V.emptyPart(), { smm_ok_at: 'x', kasper_ok_at: 'x' }), thumbnail: okP(), caption: okP() } })];
    T.scheduled_at = '2026-11-10T10:00:00Z';
    page = await open(w, h);
    await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .trl-strip'), null, { timeout: 15000 }).catch(() => {});
    const s = await layout(page);
    ok(s && /Waiting for the client's OK on Version B\./.test(s.line) && s.cardBtns === 0, `${label}: on a Scheduled card the line that needs someone still shows (${s && s.line})`);
    await page.close();
    T.scheduled_at = null;
  }
  await E.S.close();
  console.log(`\ntrial-polish-compact-browser: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
