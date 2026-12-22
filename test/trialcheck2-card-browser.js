'use strict';
/*
 * Trialcheck2 (second audit of the trial version card, 20 Nov 2026), the staff card. Each finding reproduced IN A REAL
 * BROWSER, fully offline (test/helpers/trialcheck-lib.js; fictional data). On a v2 trial card, at 1440 and 390:
 *   C1. a caption typed for Version B whose save does not land (the connection is lost) stays in its box, marked "Not
 *       saved", and Try again saves it to Version B once the connection is back. Before, the box emptied;
 *   C2. the same for Version B's call to action;
 *   C3. a link pasted for a new version whose save does not land is still in its field, which says so; Enter saves it;
 *   C4. Escape on words that did not save puts the box back to what is saved, and nothing is sent;
 *   C5. the Video row of an In Progress version WITH a link does not say there is none (it does when there is none);
 *   C6. a refusal the function gives because the card changed elsewhere (the version was dropped in another window)
 *       reads the card again: the dropped version's tab goes, instead of the old picture staying up;
 *   C7. on the phone, five versions and the + fit the tab row (the + was cut off at its edge).
 * TRIAL_TABS_ENGINE=webkit runs it in WebKit.
 */
const { staffEnv, seed, seen, sleep, LINK } = require('./helpers/trialcheck-lib');
const ENGINE = String(process.env.TRIAL_TABS_ENGINE || 'chromium').trim();
const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const C = '.cal-card[data-pid="p_t1"]';
const vis = (page, sel) => page.locator(sel).locator('visible=true').last();
const tab = async (page, l) => { await page.locator(C + ' .trl-tabs .trl-tab:not(.trl-tab-add)').locator('visible=true').filter({ hasText: new RegExp('^' + l + '(Trial)?$') }).last().click(); await sleep(600); };
const dismiss = async (page) => { if (await page.locator('#confirmOverlay.active').count()) { await page.click('#confirmYes').catch(() => {}); await sleep(500); } };
const box = (page, sel) => page.evaluate((s) => { const c = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((x) => x.offsetParent).pop(); const v = (q) => [...c.querySelectorAll(q)].filter((x) => x.getClientRects().length);
  const e = v(s).pop(); return { value: e ? e.value : null, retry: v('.trl-retry').map((b) => b.textContent.replace(/\s+/g, ' ').trim()).join('|'), err: v('.trl-err, .trl-link-err, [role="alert"]').map((b) => b.textContent.replace(/\s+/g, ' ').trim()).join('|') }; }, sel);
const tabsNow = (page) => page.evaluate(() => [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-tabs .trl-tab:not(.trl-tab-add)')].filter((x) => x.getClientRects().length).map((b) => b.textContent.trim()).join(''));
// The function fails for these trial-reels writes while st.on. The page asks again by itself (1, 3 and 5 seconds later,
// 22 Dec 2026) before it says that a save did not land, so `told` waits for that.
const cut = async (E, actions) => { const st = { on: true }; await E.S.ctx.route('**/functions/v1/trial-reels', (route) => { let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch (e) {} return st.on && actions.includes(b.action) ? route.fulfill({ status: 500, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":false,"error":"write_failed"}' }) : route.fallback(); }); return st; };
const told = async (page) => { await page.waitForSelector('#confirmOverlay.active', { timeout: 20000 }).catch(() => {}); await sleep(200); };
const WORDS = 'Words typed for Version B, fixture. They took a while to write.';

(async () => {
  let probe;
  try { probe = await staffEnv({ engine: ENGINE }); } catch (e) {
    console.log('trialcheck2-card-browser: ' + ENGINE + ' could not start here; skipped'); process.exit(process.env.TRIAL_TABS_REQUIRE_WEBKIT === '1' ? 1 : 0);
  }
  await probe.S.close();
  const errs = [];
  let open = null;
  const block = async (name, fn) => { try { await fn(); } catch (e) { ok(false, name + ' threw: ' + String(e && e.message || e).split('\n')[0].slice(0, 200)); if (open) await open.S.close().catch(() => {}); } };
  const start = async (w, pre) => {
    const E = await staffEnv({ engine: ENGINE });
    open = E;
    if (pre) pre(E);
    const page = await E.open(w, w < 600 ? 844 : 900);
    page.setDefaultTimeout(10000);
    if (w < 600) { await page.getByText(E.card.name).first().click().catch(() => {}); await sleep(1200); }
    E.done = async () => { E.errors.forEach((x) => errs.push(w + ': ' + x)); await E.S.close(); };
    return { E, page };
  };
  try {
    for (const w of [1440, 390]) {
      const label = w + 'px ' + ENGINE;
      // ---- C1, C2, C4: a caption and a call to action whose save does not land -------------------------------------
      await block(label + ' C1 C2 C4', async () => {
        const { E, page } = await start(w, (E) => seed(E, ['A', 'B', 'C']));
        const st = await cut(E, ['version_fields_set']);
        await tab(page, 'B');
        const cap = vis(page, C + ' .trl-cap-in');
        await cap.click(); await cap.fill(WORDS); await page.keyboard.press('Control+Enter'); await told(page);
        let s = await seen(page);
        ok(s.modal && /may not have saved/.test(s.modal.title) && !/write_failed|500/.test(s.modal.text), `${label} C1: a caption save that never lands says so (${s.modal && s.modal.title})`);
        await dismiss(page); await sleep(400);
        let b = await box(page, '.trl-cap-in');
        ok(b.value === WORDS, `${label} C1: the words are still in Version B's caption box ("${String(b.value).slice(0, 30)}")`);
        ok(/Not saved/.test(b.retry) && /Try again/.test(b.retry), `${label} C1: the box says they are not saved and offers Try again ("${b.retry}")`);
        await tab(page, 'A'); await tab(page, 'B');
        b = await box(page, '.trl-cap-in');
        ok(b.value === WORDS, `${label} C1: they are still there after a look at Version A's tab`);
        st.on = false;
        const n = E.M.calls.length;
        await vis(page, C + ' .trl-retry').click({ timeout: 2500 }).catch(() => {}); await sleep(1500);
        const call = E.M.calls.slice(n).find((c) => c.action === 'version_fields_set');
        b = await box(page, '.trl-cap-in');
        ok(call && call.letter === 'B' && call.caption === WORDS && E.M.versions[1].caption === WORDS, `${label} C1: Try again saves them to Version B once the connection is back (${call ? call.letter : 'nothing sent'})`);
        ok(b.value === WORDS && !b.retry, `${label} C1: and the box no longer says Not saved ("${b.retry}")`);
        // C2: the call to action.
        st.on = true;
        const cta = vis(page, C + ' .trl-cta-in');
        await cta.fill('B call to action, fixture'); await cta.press('Enter'); await told(page); await dismiss(page); await sleep(400);
        b = await box(page, '.trl-cta-in');
        ok(b.value === 'B call to action, fixture' && /Not saved/.test(b.retry), `${label} C2: a call to action that did not save stays in its field, marked (${JSON.stringify(b)})`);
        // C4: Escape puts the field back and sends nothing.
        const n2 = E.M.calls.length;
        st.on = false;
        await vis(page, C + ' .trl-cta-in').click(); await page.keyboard.press('Escape'); await sleep(700);
        b = await box(page, '.trl-cta-in');
        ok(b.value === '' && !b.retry && !E.M.calls.slice(n2).length, `${label} C4: Escape puts the field back as saved and sends nothing (${JSON.stringify(b)}; ${E.M.calls.slice(n2).length} sent)`);
        st.on = true;
        await vis(page, C + ' .trl-cta-in').fill('B call again, fixture'); await vis(page, C + ' .trl-cta-in').press('Enter'); await told(page); await dismiss(page); await sleep(400);
        st.on = false;
        await vis(page, C + ' .trl-retry').click({ timeout: 2500 }).catch(() => {}); await sleep(1500);
        ok(E.M.versions[1].cta === 'B call again, fixture' && !E.card.cta, `${label} C2: Try again saves it to Version B, not the card (${E.M.versions[1].cta}; card "${E.card.cta || ''}")`);
        ok(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `${label}: no sideways scroll`);
        await E.done();
      });
      // ---- C3: a new version's link whose save does not land ------------------------------------------------------
      await block(label + ' C3', async () => {
        const { E, page } = await start(w, (E) => seed(E, ['A']));
        const st = await cut(E, ['version_add']);
        await vis(page, C + ' .trl-tab-add').click(); await sleep(500);
        const paste = page.locator('.trl-add-item', { hasText: 'Paste a link' });
        if (await paste.count()) { await paste.click(); await sleep(400); }
        const inp = vis(page, C + ' .trl-link-input');
        await inp.fill(LINK('B')); await inp.press('Enter'); await told(page); await dismiss(page); await sleep(500);
        const b = await box(page, '.trl-link-input');
        ok(b.value === LINK('B'), `${label} C3: the pasted link is still in its field after a save that did not land (${b.value})`);
        ok(/may not have saved/.test(b.err), `${label} C3: the field says it is not saved ("${b.err}")`);
        st.on = false;
        if (b.value) { await vis(page, C + ' .trl-link-input').press('Enter'); await sleep(1800); }
        ok(E.M.versions.some((v) => v.letter === 'B' && v.frame_url === LINK('B')) && (await tabsNow(page)) === 'AB', `${label} C3: Enter then adds Version B (${await tabsNow(page)})`);
        await E.done();
      });
      // ---- C5: the row's words ------------------------------------------------------------------------------------
      await block(label + ' C5', async () => {
        const { E, page } = await start(w, (E) => { seed(E, ['A', 'B', 'C']); E.M.versions[2].frame_url = ''; });
        await tab(page, 'B');
        const say = () => page.evaluate(() => { const c = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((x) => x.offsetParent).pop(); const a = [...c.querySelectorAll('.trl-main .cal-link-pill-open')].filter((x) => x.getClientRects().length).pop(); return a ? (a.getAttribute('aria-label') || a.dataset.tip || '') : ''; });
        const b = await say();
        ok(/Version B/.test(b) && !/no (video )?link yet/i.test(b), `${label} C5: Version B, In Progress with a link, is not said to have no link ("${b}")`);
        await tab(page, 'C');
        const c = await say();
        ok(/^No video link yet$/.test(c), `${label} C5: Version C, with no link, still is ("${c}")`);
        await E.done();
      });
      // ---- C6: a refusal because the card changed elsewhere reads the card again ----------------------------------
      await block(label + ' C6', async () => {
        const { E, page } = await start(w, (E) => seed(E, ['A', 'B', 'C']));
        await tab(page, 'B');
        // Someone drops Version B in another window; this page has not heard.
        E.M.versions[1].status = 'dropped';
        const cap = vis(page, C + ' .trl-cap-in');
        await cap.click(); await cap.fill('Typed on the old picture.'); await page.keyboard.press('Control+Enter'); await sleep(2000);
        const s = await seen(page);
        ok(s.modal && /dropped/i.test(s.modal.text), `${label} C6: a caption for a version dropped elsewhere is refused in plain words (${s.modal && s.modal.text})`);
        await dismiss(page); await sleep(900);
        ok((await tabsNow(page)) === 'AC', `${label} C6: the card is read again: the dropped version's tab is gone (${await tabsNow(page)})`);
        await E.done();
      });
    }
    // ---- C7: five versions on the phone ---------------------------------------------------------------------------
    await block('390px C7', async () => {
      const { E, page } = await start(390, (E) => seed(E, ['A', 'B', 'C', 'D', 'E']));
      const fit = await page.evaluate(() => { const row = [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-tabs')].filter((x) => x.getClientRects().length).pop(); const r = row.getBoundingClientRect();
        const out = [...row.querySelectorAll('.trl-tab')].filter((b) => { const q = b.getBoundingClientRect(); return q.left < r.left - 0.5 || q.right > r.right + 0.5; }).map((b) => b.textContent.trim());
        return { out, n: row.querySelectorAll('.trl-tab').length, min: Math.min(...[...row.querySelectorAll('.trl-tab')].map((b) => b.getBoundingClientRect().width)) }; });
      ok(fit.n === 6 && !fit.out.length, `390px ${ENGINE} C7: five versions and the + all fit the tab row (cut off: ${fit.out.join(' ') || 'none'})`);
      ok(fit.min >= 40, `390px ${ENGINE} C7: every tab keeps a finger-sized width (${Math.round(fit.min)}px)`);
      await E.done();
    });
  } catch (e) { failures.push('threw: ' + String(e && e.stack || e).slice(0, 600)); console.error(e); }
  ok(!errs.length, 'no page errors (' + errs.slice(0, 3).join(' | ') + ')');
  console.log(`\ntrialcheck2-card-browser (${ENGINE}): ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
