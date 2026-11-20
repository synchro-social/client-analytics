'use strict';
/*
 * Trialcheck3 (third audit of the trial version card, 20 Nov 2026), the staff card on the Calendar's Sheet view. Each
 * finding reproduced IN A REAL BROWSER, fully offline (test/helpers/trialcheck-lib.js; fictional data). On a v2 trial card:
 *   T1. words typed for Version B while someone else switches the trial off are not dropped in silence: the person is
 *       told, and the card stops showing the tabs of a trial that is off. Before, the save sent nothing, said nothing,
 *       and the tabs and Version B's box stayed up for good (1440 and 390);
 *   T2. the same when Version B became the card in another window (Version A dropped there): two real windows (1440);
 *   T3. a note typed in Notes while Version B is on screen is never sent as "Version A: ..." because Version B was
 *       dropped elsewhere before it was sent (1440 and 390);
 *   T4. a caption refused because a winner was picked elsewhere says so, not "This version is out on trial" (both);
 *   K0. choosing a version's tab with the keyboard keeps the focus on that tab (1440);
 *   K1. a trial menu opened with the keyboard can be reached with it: Arrow down or Tab moves into its items;
 *   K2. a confirm box opened from the trial menu takes the focus (it stayed on the card behind the box);
 *   K3. a part pill shows where the keyboard focus is.
 * K1 to K3 are the card's shared status menu, confirm box and pill, which a trial card uses for every trial action.
 */
const { staffEnv, seed, seen, sleep } = require('./helpers/trialcheck-lib');
const ENGINE = String(process.env.TRIAL_TABS_ENGINE || 'chromium').trim();
const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const C = '.cal-card[data-pid="p_t1"]';
const vis = (page, sel) => page.locator(sel).locator('visible=true').last();
const tab = async (page, l) => { await page.locator(C + ' .trl-tabs .trl-tab:not(.trl-tab-add)').locator('visible=true').filter({ hasText: new RegExp('^' + l + '(Trial)?$') }).last().click(); await sleep(600); };
const dismiss = async (page) => { if (await page.locator('#confirmOverlay.active').count()) { await page.click('#confirmYes').catch(() => {}); await sleep(500); } };
const tabsNow = (page) => page.evaluate(() => [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-tabs .trl-tab:not(.trl-tab-add)')].filter((x) => x.getClientRects().length).map((b) => b.textContent.trim()).join(''));
// The page's own read of its versions, as its 30 second refresh does it (the test does not wait 30 seconds).
const heard = async (page) => { await page.evaluate(() => _trlRefresh(0)); await sleep(1500); };
// Was the person told anything (a box, a notice, a toast, a line by the field) that matches?
const told = async (page, re) => {
  const s = await seen(page);
  const inline = await page.evaluate(() => [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-retry, .cal-card[data-pid="p_t1"] [role="alert"], .cal-card[data-pid="p_t1"] [role="status"]')].filter((x) => x.getClientRects().length).map((x) => x.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
  const all = [s.modal ? s.modal.title + ' ' + s.modal.text : '', ...(s.seen || []).map((x) => (x.a || '') + ' ' + (x.b || '')), inline].join(' || ');
  return { yes: re.test(all), all: all.replace(/\s+/g, ' ').trim().slice(0, 160) };
};
const WORDS = 'Words typed for Version B, fixture. They took a while to write.';
const NOT_SAVED = /not saved|did not save|was not saved|switched off|turned off|is now the card|now on the card/i;

(async () => {
  let probe;
  try { probe = await staffEnv({ engine: ENGINE }); } catch (e) {
    console.log('trialcheck3-card-browser: ' + ENGINE + ' could not start here; skipped'); process.exit(process.env.TRIAL_TABS_REQUIRE_WEBKIT === '1' ? 1 : 0);
  }
  await probe.S.close();
  const errs = [];
  let open = null;
  const block = async (name, fn) => { try { await fn(); } catch (e) { ok(false, name + ' threw: ' + String(e && e.message || e).split('\n')[0].slice(0, 200)); if (open) await open.S.close().catch(() => {}); } };
  const openCard = async (E, w) => {
    const page = await E.open(w, w < 600 ? 844 : 900);
    page.setDefaultTimeout(10000);
    if (w < 600) { await page.getByText(E.card.name).first().click().catch(() => {}); await sleep(1200); }
    return page;
  };
  const start = async (w, pre) => {
    const E = await staffEnv({ engine: ENGINE });
    open = E;
    if (pre) pre(E);
    const page = await openCard(E, w);
    E.done = async () => { E.errors.forEach((x) => errs.push(w + ': ' + x)); await E.S.close(); };
    return { E, page };
  };
  const onTrial = (E) => { seed(E, ['A', 'B', 'C'], { approved: true }); E.M.versions.forEach((v) => { v.status = 'on trial'; }); E.M.sw.scheduled_at = new Date().toISOString(); };
  try {
    for (const w of [1440, 390]) {
      const label = w + 'px ' + ENGINE;
      // ---- T1: the trial is switched off elsewhere while Version B's caption is being typed -------------------------
      await block(label + ' T1', async () => {
        const { E, page } = await start(w, (E) => seed(E, ['A', 'B', 'C']));
        await tab(page, 'B');
        const cap = vis(page, C + ' .trl-cap-in');
        await cap.click(); await page.keyboard.type(WORDS);
        E.M.enabled = false;                       // someone turns Trial reels off in another window
        await heard(page);
        const n = E.M.calls.length;
        await page.keyboard.press('Control+Enter'); await sleep(1800);
        const t = await told(page, NOT_SAVED);
        ok(t.yes || E.M.calls.slice(n).some((c) => c.action === 'version_fields_set'), `${label} T1: a caption typed for Version B when the trial was switched off elsewhere is not dropped in silence (said: "${t.all}"; sent: ${E.M.calls.slice(n).length})`);
        await dismiss(page); await sleep(1200);
        ok((await tabsNow(page)) === '', `${label} T1: the card stops showing the tabs of a trial that is off (tabs still up: "${await tabsNow(page)}")`);
        await E.done();
      });
      // ---- T3: a note written for Version B, sent after Version B was dropped elsewhere ----------------------------
      await block(label + ' T3', async () => {
        const { E, page } = await start(w, (E) => seed(E, ['A', 'B', 'C']));
        await tab(page, 'B');
        await vis(page, C + ' button:has-text("Notes")').click(); await sleep(1500);
        const box = page.locator('textarea').locator('visible=true').last();
        await box.click(); await page.keyboard.type('This note is about the hook of the second cut');
        E.M.versions[1].status = 'dropped';        // someone drops Version B in another window
        await heard(page);
        await page.keyboard.press('Control+Enter'); await sleep(500); await page.keyboard.press('Enter'); await sleep(2000);
        const notes = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
        const wrong = /Version [AC](, (thumbnail|caption))?: ?This note is about the hook of the second cut/.exec(notes);
        ok(!wrong, `${label} T3: a note typed while Version B was on screen is not sent under another version's name (${wrong ? '"' + wrong[0].slice(0, 60) + '"' : 'not seen'})`);
        await E.done();
      });
      // ---- T4: a caption refused because the winner was picked elsewhere -------------------------------------------
      await block(label + ' T4', async () => {
        const { E, page } = await start(w, onTrial);
        await tab(page, 'B');
        const cap = vis(page, C + ' .trl-cap-in');
        await cap.click(); await page.keyboard.type('A late edit on Version B, fixture.');
        E.M.versions.forEach((v) => { v.status = v.letter === 'C' ? 'winner' : 'lost'; });   // Version C is picked in another window
        Object.assign(E.M.sw, { winner_letter: 'C', card_letter: 'C' });
        await page.keyboard.press('Control+Enter'); await sleep(2000);
        const s = await seen(page);
        const text = s.modal ? s.modal.title + ' ' + s.modal.text : '';
        ok(/winner/i.test(text) && !/out on trial/i.test(text), `${label} T4: a caption refused after the winner was picked elsewhere says a winner is picked ("${text}")`);
        await dismiss(page);
        await E.done();
      });
    }
    // ---- T2: Version B becomes the card in another window while its caption is being typed (two real windows) ------
    await block('1440px T2', async () => {
      const E = await staffEnv({ engine: ENGINE });
      open = E;
      seed(E, ['A', 'B', 'C']);
      const one = await openCard(E, 1440), two = await openCard(E, 1440);
      await two.bringToFront();
      await tab(two, 'B');
      const cap = vis(two, C + ' .trl-cap-in');
      await cap.click(); await two.keyboard.type(WORDS);
      await vis(one, C + ' .trl-vmenu').click(); await sleep(400);
      await one.locator('.cal-fld-status-menu button', { hasText: 'Drop Version A' }).click(); await sleep(500);
      await one.click('#confirmYes'); await sleep(2500);
      ok(E.M.sw.card_letter === 'B' && E.M.versions[0].status === 'dropped', `1440px ${ENGINE} T2: (setup) window one dropped Version A, Version B is the card (${E.M.sw.card_letter})`);
      await heard(two);
      const n = E.M.calls.length;
      await two.keyboard.press('Control+Enter'); await sleep(2200);
      const t = await told(two, NOT_SAVED);
      const saved = String(E.card.caption || '') === WORDS || String(E.M.versions[1].caption || '') === WORDS;
      ok(t.yes || saved, `1440px ${ENGINE} T2: a caption typed for Version B after it became the card elsewhere is saved or said to be unsaved, never dropped in silence (said: "${t.all}"; sent: ${E.M.calls.slice(n).length}; saved: ${saved})`);
      await dismiss(two); await sleep(1200);
      ok(!/A/.test(await tabsNow(two)), `1440px ${ENGINE} T2: the dropped Version A's tab goes from window two ("${await tabsNow(two)}")`);
      E.errors.forEach((x) => errs.push('T2: ' + x));
      await E.S.close();
    });
    // ---- K0 to K3: keyboard only ------------------------------------------------------------------------------------
    await block('1440px K', async () => {
      const { E, page } = await start(1440, (E) => seed(E, ['A', 'B', 'C'], { approved: true }));
      const focus = () => page.evaluate(() => { const e = document.activeElement; const s = e ? getComputedStyle(e) : null;
        return { cls: e && e !== document.body ? String(e.className) : '', label: e && e !== document.body ? (e.getAttribute('aria-label') || e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 50) : '', inMenu: !!(e && e.closest('.cal-fld-status-menu')), inConfirm: !!(e && e.closest('#confirmOverlay')),
          ring: !!s && ((s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || (s.boxShadow && s.boxShadow !== 'none')) }; });
      // K0: Tab to Version B's tab, Enter.
      await page.locator(C + ' .trl-tab').locator('visible=true').first().focus();
      await page.keyboard.press('Tab'); await page.keyboard.press('Enter'); await sleep(800);
      let f = await focus();
      ok(/trl-tab/.test(f.cls) && /Version B/.test(f.label), `1440px ${ENGINE} K0: after Enter on Version B's tab the focus is still on that tab (on: "${f.cls || 'nothing'}" ${f.label})`);
      // K1: the Trial line's menu.
      await page.locator(C + ' .trl-strip-menu').locator('visible=true').first().focus();
      await page.keyboard.press('Enter'); await sleep(500);
      await page.keyboard.press('ArrowDown'); await sleep(200);
      f = await focus();
      if (!f.inMenu) { await page.keyboard.press('Tab'); await sleep(200); f = await focus(); }
      ok(f.inMenu, `1440px ${ENGINE} K1: the Trial menu opened with Enter is reached with Arrow down or Tab (focus went to: "${f.label}")`);
      await page.keyboard.press('Escape'); await sleep(400);
      // K2: the confirm box of Schedule.
      await vis(page, C + ' .trl-strip-menu').click(); await sleep(400);
      await page.locator('.trl-strip-pop .trl-sbtn', { hasText: 'Schedule' }).click(); await sleep(700);
      f = await focus();
      ok(f.inConfirm, `1440px ${ENGINE} K2: the Schedule question takes the keyboard focus (focus is on: "${f.label}")`);
      if (await page.locator('#confirmOverlay.active').count()) { await page.click('#confirmNo').catch(() => {}); await sleep(400); }
      // K3: a part pill, reached with Tab from the Trial line.
      await page.locator(C + ' .trl-strip-menu').locator('visible=true').first().focus();
      await page.keyboard.press('Tab'); await sleep(200);
      f = await focus();
      ok(/cal-fld-substatus-trigger/.test(f.cls) && f.ring, `1440px ${ENGINE} K3: a part pill shows the keyboard focus (on: "${f.label}"; ring: ${f.ring})`);
      await E.done();
    });
  } catch (e) { failures.push('threw: ' + String(e && e.stack || e).slice(0, 600)); console.error(e); }
  ok(!errs.length, 'no page errors (' + errs.slice(0, 3).join(' | ') + ')');
  console.log(`\ntrialcheck3-card-browser (${ENGINE}): ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
