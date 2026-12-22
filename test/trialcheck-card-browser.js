'use strict';
const tglMenu = async (page) => { await page.evaluate(() => { try { _calCloseStatusMenu(); } catch (e) {} }); await page.click('.cal-card .trl-menu-btn'); await new Promise((r) => setTimeout(r, 400)); await page.click('.trl-dd [onclick^="svTrialMenuToggle"]'); }; // Turn on or off, in the Video row's one trial dropdown

/*
 * Trialcheck (audit of 19 Nov 2026, docs/qa/trialcheck-2026-11-19 on branch trialcheck-audit): the staff card's
 * findings, each reproduced IN A REAL BROWSER, fully offline (test/helpers/trialcheck-lib.js; fictional data). On a v2
 * trial card, at 1440 and 390:
 *   1. the Call to action typed on Version B's tab saves to Version B (version_fields_set), never to the card; the
 *      card's own field and its Alt caption button are not on another version's tab;
 *   2. a card with a winner says "B won" in its Video row (and Clear winner in its dropdown) on a fresh page load,
 *      without a view change;
 *   3. and 5. a card with a winner has no pencil offering "Version D", no versions list and no way to turn trials off;
 *   4. Start trial asks first; nothing is sent until the answer;
 *   6. the folder import offers letters A to E only;
 *   9. a first own caption on a version nobody reviewed says nothing about going back to the SMM; one that undoes an
 *      approval still does;
 *  10. a version with a caption says how to generate a new one;
 *  12. a trial card opened from Month shows each version's own parts, not the card's stored status;
 *  13. a pick whose card save fails offers Finish and Put back at once, in words with no code;
 *  14. a lost connection and an unknown refusal are said in plain words;
 *  16. a thumbnail link that is not a link is said under its field, which keeps what was typed;
 *  17. a version just added is the one selected.
 * TRIAL_TABS_ENGINE=webkit runs it in WebKit.
 */
const { staffEnv, seed, cardText, seen, sleep, LINK, CORS } = require('./helpers/trialcheck-lib');
const ENGINE = String(process.env.TRIAL_TABS_ENGINE || 'chromium').trim();
const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const C = '.cal-card[data-pid="p_t1"]';
const vis = (page, sel) => page.locator(sel).locator('visible=true').last();
const tab = async (page, l) => { await page.locator(C + ' .trl-tabs .trl-tab:not(.trl-tab-add)').locator('visible=true').filter({ hasText: new RegExp('^' + l + '(Trial)?$') }).last().click(); await sleep(600); };
// The Video row's one trial dropdown (Sidney, 21 Dec): open it, its lines, press one.
const menu = async (page) => { await page.evaluate(() => { try { _calCloseStatusMenu(); } catch (e) {} const b = [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-menu-btn')].filter((x) => x.getClientRects().length).pop(); if (b) b.scrollIntoView({ block: 'center' }); }); await sleep(300); await vis(page, C + ' .trl-menu-btn').click(); await sleep(450); };
const menuItems = (page) => page.evaluate(() => [...document.querySelectorAll('.trl-dd .trl-dd-i')].map((b) => b.querySelector('.trl-dd-t').textContent.trim() + (b.disabled ? ' (off)' : '')));
const menuPick = (page, label) => page.locator('.trl-dd .trl-dd-i', { hasText: new RegExp('^' + label + '$') }).last().click();
const dismiss = async (page, yes) => { if (await page.locator('#confirmOverlay.active').count()) { if (yes === false) await page.evaluate(() => dismissConfirm()); else await page.click('#confirmYes').catch(() => {}); await sleep(500); } };
const acts = (E, n) => E.M.calls.slice(n).map((c) => c.action);
const winnerSeed = (E) => { seed(E, ['A', 'B', 'C'], { approved: true }); E.M.versions.forEach((v) => { v.status = v.letter === 'B' ? 'winner' : 'lost'; });
  Object.assign(E.M.sw, { winner_letter: 'B', card_letter: 'B', scheduled_at: new Date().toISOString() });
  Object.assign(E.card, { video_status: 'Posted', graphic_status: 'Posted', caption_status: 'Posted', status: 'Posted' }); E.vid.file_url = LINK('B'); E.card.asset_url = LINK('B'); };
const runningSeed = (E) => { seed(E, ['A', 'B', 'C'], { approved: true }); E.M.versions.forEach((v) => { v.status = 'on trial'; }); E.M.sw.scheduled_at = new Date().toISOString();
  Object.assign(E.card, { video_status: 'Scheduled', graphic_status: 'Scheduled', caption_status: 'Scheduled', status: 'Scheduled' }); };

// A press is sent again by itself (1, 3 and 5 seconds later) before the page says that it did not land.
const told = async (page) => { await page.waitForSelector('#confirmOverlay.active', { timeout: 20000 }).catch(() => {}); await sleep(200); };

(async () => {
  let probe;
  try { probe = await staffEnv({ engine: ENGINE }); } catch (e) {
    console.log('trialcheck-card-browser: ' + ENGINE + ' could not start here; skipped'); process.exit(process.env.TRIAL_TABS_REQUIRE_WEBKIT === '1' ? 1 : 0);
  }
  await probe.S.close();
  const errs = [];
  const start = async (w, pre, view) => {
    const E = await staffEnv({ engine: ENGINE });
    if (pre) pre(E);
    const page = await E.open(w, w < 600 ? 844 : 900, view);
    if (w < 600 && !view) { await page.getByText(E.card.name).first().click().catch(() => {}); await sleep(1200); }
    E.done = async () => { E.errors.forEach((x) => errs.push(w + ': ' + x)); await E.S.close(); };
    return { E, page };
  };
  for (const w of [1440, 390]) {
    const label = w + 'px ' + ENGINE;
    // ---- 1, 9, 10, 16: another version's tab -------------------------------------------------------------------
    {
      const { E, page } = await start(w, (E) => seed(E, ['A', 'B', 'C']));
      const picked = vis(page, C + ' .trl-tab.on');
      const holdsFocus = loc => loc.evaluate(el => el === document.activeElement);
      const writes = E.M.calls.length;
      await picked.focus();
      for (const [key, letter] of [['ArrowLeft', 'C'], ['Home', 'A'], ['End', 'C'], ['ArrowRight', 'A']]) {
        await page.keyboard.press(key);
        await sleep(120);
        ok(await picked.textContent() === letter && await holdsFocus(picked), label + ': ' + key + ' chooses and focuses ' + letter);
      }
      await page.keyboard.press('Tab');
      const plus = vis(page, C + ' .trl-tab-add');
      ok(await holdsFocus(plus), label + ': Tab goes to Add after the active version');
      for (const selector of ['.trl-tab-add', '.trl-setall', '.trl-menu-btn']) {
        const opener = vis(page, C + ' ' + selector);
        await opener.press('Enter');
        const first = page.locator('.cal-fld-status-menu .cal-fld-status-item:enabled').first();
        ok(await holdsFocus(first), label + ': Enter moves into ' + selector);
        await page.keyboard.press('Escape');
        ok(await holdsFocus(opener), label + ': Escape returns to ' + selector);
      }
      ok(E.M.calls.length === writes, label + ': navigating versions and menus changes no saved data');
      await tab(page, 'B');
      if (w < 600) {
        // Near the bottom of a detail card a second tap must still hit the tab.
        const c = page.locator(C + ' .trl-tab[aria-pressed]:visible').filter({ hasText: 'C' }).first();
        await c.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await sleep(200);
        const rect = await c.boundingBox();
        const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
        await page.mouse.click(x, y);
        await sleep(240);
        const held = await c.evaluate((el, [a, b]) => el.contains(document.elementFromPoint(a, b)), [x, y]);
        ok(held && await picked.textContent() === 'C', label + ': the selected version stays under a second tap');
        await tab(page, 'B');
      }
      const cardCta = await page.locator(C + ' .cal-fld-cta:not(.trl-cta-in)').locator('visible=true').count();
      const alt = await page.locator(C + ' .cal-altcap-add').locator('visible=true').count();
      ok(cardCta === 0 && alt === 0, `${label} 1: on Version B's tab the card's own Call to action and Alt caption are not shown (${cardCta}, ${alt})`);
      const cta = vis(page, C + ' .trl-cta-in');
      ok(await cta.count() === 1, `${label} 1: Version B has its own Call to action field`);
      if (await cta.count()) {
        const n = E.M.calls.length, u = E.S.upserts.length;
        await cta.fill('B call, fixture'); await cta.press('Enter'); await sleep(1200);
        const call = E.M.calls.slice(n).find((c) => c.action === 'version_fields_set');
        ok(call && call.letter === 'B' && call.cta === 'B call, fixture' && !('caption' in call), `${label} 1: it saves to Version B only (${JSON.stringify(call)})`);
        ok(!E.S.upserts.slice(u).some((x) => 'cta' in x.post) && !E.card.cta, `${label} 1: the card's call to action is untouched`);
        await tab(page, 'A');
        ok((await vis(page, C + ' .cal-fld-cta:not(.trl-cta-in)').inputValue()) === '', `${label} 1: Version A's tab shows the card's own (empty) call to action`);
        await tab(page, 'B');
        ok((await vis(page, C + ' .trl-cta-in').inputValue()) === 'B call, fixture', `${label} 1: Version B's tab shows Version B's`);
      }
      // Leaving the caption starts a save on pointer-down. Its repaint must
      // leave the pressed tab in place and the reply must not remove the tabs.
      E.M.delay = 850;
      const edit = vis(page, C + ' .trl-cap-in');
      await edit.fill('A caption for the second version.');
      await tab(page, 'C');
      ok(await edit.getAttribute('data-letter') === 'C', label + ': one click during a save selects the next version');
      await edit.fill('Still editing');
      await sleep(1100);
      ok(E.M.versions[1].caption === 'A caption for the second version.' && await edit.inputValue() === 'Still editing',
        label + ': the reply updates only the version being saved');
      ok(await vis(page, C + ' .trl-tab.on').textContent() === 'C' && await edit.evaluate(e => e === document.activeElement),
        label + ': the version tabs and typing focus survive the save reply');
      await edit.press('Escape');
      E.M.delay = 0;
      // 9: a first own caption on a version nobody reviewed.
      const cap = vis(page, C + ' .trl-cap-in');
      await cap.click(); await cap.fill('Version C words, fixture.'); await page.keyboard.press('Control+Enter'); await sleep(1300);
      let s = await seen(page);
      ok(E.M.versions[2].caption === 'Version C words, fixture.' && !s.seen.some((x) => /goes back to the SMM/.test(x.a)), `${label} 9: a first caption on an unreviewed version says nothing about going back (${JSON.stringify(s.seen.map((x) => x.a))})`);
      // 10: with a caption, the box says how to get a new generated one.
      const hint = await page.evaluate(() => { const e = [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-cap-hint')].filter((x) => x.getClientRects().length).pop(); return e ? e.textContent.trim() : ''; });
      ok(/clear/i.test(hint) && /generate/i.test(hint), `${label} 10: a version with a caption says how to generate a new one ("${hint}")`);
      // 16: a thumbnail link that is not a link.
      await vis(page, C + ' .trl-thumb-edit').click(); await sleep(400);
      const ti = vis(page, C + ' .trl-thumb-input');
      await ti.fill('not a link'); await ti.press('Enter'); await sleep(900);
      s = await seen(page);
      const kept = await page.evaluate(() => { const i = [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-thumb-input')].filter((x) => x.getClientRects().length).pop(); const e = [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-thumb-err')].filter((x) => x.getClientRects().length).pop(); return { value: i ? i.value : null, err: e ? e.textContent.trim() : '' }; });
      ok(!s.modal && kept.value === 'not a link' && /https link/.test(kept.err), `${label} 16: a bad thumbnail link is said under the field, which keeps the text (${JSON.stringify(kept)}, modal ${JSON.stringify(s.modal)})`);
      await dismiss(page);
      await E.done();
    }
    // 9, the other way: a caption change on an approved version still says it goes back.
    {
      const { E, page } = await start(w, (E) => { seed(E, ['A', 'B'], { approved: true }); E.M.versions[1].caption = 'Approved B words.'; });
      await tab(page, 'B');
      const cap = vis(page, C + ' .trl-cap-in');
      await cap.click(); await cap.fill('New B words.'); await page.keyboard.press('Control+Enter'); await sleep(1300);
      const s = await seen(page);
      ok(s.seen.some((x) => /goes back to the SMM/.test(x.a)), `${label} 9: a caption change that undoes an approval still says so (${JSON.stringify(s.seen.map((x) => x.a))})`);
      await E.done();
    }
    // 9 again (live check, 22 Dec 2026): a version added later starts In Progress and shows Version A's approved caption. Its
    // first own caption starts In Progress too, so nothing says that it goes to the SMM.
    {
      const { E, page } = await start(w, (E) => { seed(E, ['A', 'B'], { approved: true }); const b = E.M.versions[1]; b.caption = null; b.status = 'waiting'; b.parts = Object.assign({}, b.parts, { caption: { smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, rev: 0, change: null, client_needed: true, held: true } }); });
      await tab(page, 'B');
      const cap = vis(page, C + ' .trl-cap-in');
      await cap.click(); await cap.fill('First B words.'); await page.keyboard.press('Control+Enter'); await sleep(1300);
      const s = await seen(page);
      ok(E.M.versions[1].caption === 'First B words.' && !s.seen.some((x) => /goes back to the SMM/.test(x.a)), `${label} 9: a first caption that starts In Progress does not say it goes to the SMM (${JSON.stringify(s.seen.map((x) => x.a))})`);
      await E.done();
    }
    // ---- 17 and 6: adding ------------------------------------------------------------------------------------
    {
      const { E, page } = await start(w, (E) => seed(E, ['A']));
      await vis(page, C + ' .trl-tab-add').click(); await sleep(500);
      const paste = page.locator('.trl-add-item', { hasText: 'Paste a link' });
      if (await paste.count()) { await paste.click(); await sleep(400); }
      const inp = vis(page, C + ' .trl-link-input');
      await inp.fill(LINK('B')); await inp.press('Enter'); await sleep(1500);
      const on = await page.evaluate(() => (([...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-tabs .trl-tab.on')].filter((x) => x.getClientRects().length).pop() || {}).textContent || '').trim());
      ok(on === 'B', `${label} 17: the version just added is the one selected (${on})`);
      await vis(page, C + ' .trl-tab-add').click(); await sleep(500);
      await page.locator('.trl-add-item').last().click(); await sleep(700);
      await vis(page, '.trl-imp input').fill('https://f.io/fixture-share');
      await page.locator('.trl-imp button', { hasText: 'Show videos' }).click(); await sleep(1400);
      const letters = await page.evaluate(() => [...new Set([...document.querySelectorAll('.trl-imp .sv-select-option')].map((o) => o.textContent.trim().charAt(0)))].filter((x) => /[A-G]/.test(x)).join(''));
      ok(letters === 'ABCDE', `${label} 6: the folder import offers Version A to E on a v2 card (${letters})`);
      await E.done();
    }
    // ---- 4, 14: the trial's steps ------------------------------------------------------------------------------------
    {
      const { E, page } = await start(w, (E) => seed(E, ['A', 'B', 'C'], { approved: true }));
      E.M.refuse = (b) => (b.action === 'schedule' ? { status: 409, error: 'some_new_code' } : null);
      await menu(page); await menuPick(page, 'Schedule'); await sleep(700); await dismiss(page); await sleep(1200);
      let s = await seen(page);
      ok(s.modal && !/some_new_code|server answered/.test(s.modal.text) && /nothing was changed/i.test(s.modal.text), `${label} 14: an unknown refusal is said without its code (${s.modal && s.modal.text})`);
      await dismiss(page);
      E.M.refuse = null;
      let cut = true;
      await E.S.ctx.route('**/functions/v1/trial-reels', (route) => { let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch (e) {} return cut && b.action === 'schedule' ? route.fulfill({ status: 500, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ok: false, error: 'write_failed' }) }) : route.fallback(); });
      await menu(page); await menuPick(page, 'Schedule'); await sleep(700); await dismiss(page); await told(page);
      s = await seen(page);
      ok(s.modal && /may not have saved/.test(s.modal.text) && !/write_failed|500/.test(s.modal.text), `${label} 14: a server that keeps failing is said in plain words (${s.modal && s.modal.text})`);
      await dismiss(page); await sleep(400);
      await sleep(900);
      cut = false;
      // 4: Start trial asks first.
      const n = E.M.calls.length;
      await menu(page); await menuPick(page, 'Start trial'); await sleep(800);
      s = await seen(page);
      ok(s.modal && /Start the trial/.test(s.modal.title) && !acts(E, n).includes('trial_start'), `${label} 4: Start trial asks first and sends nothing yet (${s.modal && s.modal.title}; ${acts(E, n).join()})`);
      await dismiss(page, false); await sleep(600);
      ok(!acts(E, n).includes('trial_start') && !/Trial$/.test((await cardText(page)).split(' Sun ')[0]), `${label} 4: Cancel starts nothing`);
      await menu(page); await menuPick(page, 'Start trial'); await sleep(800); await dismiss(page); await sleep(1500);
      ok(acts(E, n).includes('trial_start') && E.M.versions.every((v) => v.status === 'on trial'), `${label} 4: the answer starts it (${acts(E, n).join()})`);
      await E.done();
    }
    // ---- 2, 3, 5: a card with a winner, on a fresh page load --------------------------------------------------
    {
      const { E, page } = await start(w, winnerSeed);
      await page.waitForFunction(() => [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-won')].some((x) => x.getClientRects().length), null, { timeout: 8000 }).catch(() => {});
      const won = await page.evaluate(() => [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-main .trl-won')].filter((x) => x.getClientRects().length).map((x) => x.innerText.trim()).join(' | '));
      ok(won === 'B won', `${label} 2: a fresh page load says the winner in the Video row (${won || 'none'})`);
      if (won) { await menu(page); const items = await menuItems(page); ok(items.join('|') === 'Compare versions|Clear winner|Turn off trial reels', `${label} 2, 5: its dropdown offers Compare, Clear winner and turning trial reels off, no step of a trial (${items.join('|')})`); await page.keyboard.press('Escape'); await page.evaluate(() => { try { _calCloseStatusMenu(); } catch (e) {} }); }
      const row = await page.evaluate(() => { const c = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((x) => x.offsetParent).pop(); const v = (s) => [...c.querySelectorAll(s)].filter((x) => x.getClientRects().length);
        return { pencil: v('.trl-main .cal-link-edit').map((b) => b.getAttribute('aria-label') || b.dataset.tip).join(), chev: v('.trl-main .trl-chev').length, list: v('.trl-list').length, tabs: v('.trl-tab').length, name: v('.trl-main .cal-link-label')[0].textContent }; });
      ok(!/Version D/.test(row.pencil) && row.pencil === '' && row.chev === 0 && row.list === 0, `${label} 3: the won card's Video row offers no pencil for a Version D and no versions list (${JSON.stringify(row)})`);
      ok(row.tabs === 0 && row.name === 'Video', `${label} 5: the won card has no letters to pick; its row reads Video, as any card's`);
      await E.done();
    }
    // ---- 13: a pick whose card save fails ---------------------------------------------------------------------
    {
      const { E, page } = await start(w, (E) => { runningSeed(E); E.M.versions[1].caption = 'B words'; });
      let fail = true;
      await E.S.ctx.route('**/functions/v1/production-write{,?*}', (route) => { let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch (e) {} return fail && b.operation === 'attachment' ? route.fulfill({ status: 500, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ok: false, error: 'native_write_failed' }) }) : route.fallback(); });
      await vis(page, C + ' .trl-setall').filter({ hasText: 'Pick the winner' }).click(); await sleep(500);
      await page.locator('.cal-fld-status-menu .cal-fld-status-item', { hasText: /^Version B$/ }).last().click(); await sleep(700); await dismiss(page); await told(page);
      const s = await seen(page);
      ok(s.modal && !/native_write_failed|\(/.test(s.modal.text) && /Finish/.test(s.modal.text), `${label} 13: the half-done pick is said without a code (${s.modal && s.modal.text})`);
      await dismiss(page);
      const items = await page.evaluate(() => [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-fixbtn')].filter((x) => x.getClientRects().length).map((x) => x.textContent.trim()));
      ok(items.join() === 'Finish,Put back', `${label} 13: Finish and Put back stand on the card at once (${items.join() || 'none'})`);
      await menu(page);
      const grey = await menuItems(page);
      ok(grey.join('|') === 'Compare versions|Trial only, not on the feed (off)|Drop Version A (off)|Turn off trial reels (off)', `${label} 13: what the server refuses until then is grey in the dropdown (${grey.join('|')})`);
      await page.keyboard.press('Escape');
      fail = false;
      if (items.includes('Finish')) { await vis(page, C + ' .trl-fixbtn.primary').click(); await sleep(3500); ok(E.M.sw.winner_letter === 'B', `${label} 13: Finish then makes Version B the winner`); }
      await E.done();
    }
    // ---- 12: a trial card opened from Month --------------------------------------------------------------------
    {
      const { E, page } = await start(w, (E) => { seed(E, ['A', 'B', 'C'], { approved: true }); E.M.versions[2].parts = E.R.V.startParts({ first: false, card: E.card, current: { video: LINK('C'), thumbnail: '', caption: '|' } }); }, 'month');
      await page.evaluate(() => openCalPreview('p_t1')); await sleep(900);
      const letters = await page.locator('#calPreview .trl-tabs .trl-tab:not(.trl-tab-add)').locator('visible=true').allTextContents();
      ok(letters.join('') === 'ABC', `${label} 12: a trial card opened from Month has a tab for every version (${letters.join(', ')})`);
      const parts = () => page.locator('#calPreview .trl-part').locator('visible=true').evaluateAll((bars) => bars.map((b) => b.innerText.replace(/\s+/g, ' ').trim().toLowerCase()).join(' '));
      const a = await parts();
      await tab(page, 'C');
      const c = await parts();
      ok(a === 'video approved thumbnail approved caption approved' && c === 'video in progress thumbnail approved caption approved',
        `${label} 12: with that version's own parts, not the card's stored status (A: ${a}; C: ${c})`);
      ok(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `${label}: no sideways scroll`);
      await E.done();
    }
  }
  ok(!errs.length, 'no page errors (' + errs.slice(0, 3).join(' | ') + ')');
  console.log(`\ntrialcheck-card-browser (${ENGINE}): ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
