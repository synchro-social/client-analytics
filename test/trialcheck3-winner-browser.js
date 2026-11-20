'use strict';
/*
 * Trialcheck3 (third audit of the trial version card, 20 Nov 2026), the card with its winner. Reproduced IN A REAL
 * BROWSER, fully offline (test/helpers/trialcheck-lib.js; fictional data), at 1440 and 390. The trial-reels function
 * pushes Posted only to the work items a card has (its video and thumbnail); nothing moved the caption, nor a
 * thumbnail with no work item, so a card with its winner read "Trial · Version B won · Posted" over "Caption: In
 * Progress" and its overall status never became Posted (seen on the test client's old-rules winners, read only).
 *   W1. after a pick, every part pill of the card reads Posted, the card's overall status is Posted, and a reload agrees;
 *   W3. Clear winner takes the caption off Posted (For SMM Approval, as every version goes back to the SMM);
 *   W4. a pick that stops half way and is Put back leaves no part of the card at Posted;
 *   W5. a part that is N/A stays N/A through a pick.
 * TRIAL_TABS_ENGINE=webkit runs it in WebKit.
 */
const { staffEnv, seed, seen, sleep, CORS } = require('./helpers/trialcheck-lib');
const ENGINE = String(process.env.TRIAL_TABS_ENGINE || 'chromium').trim();
const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const C = '.cal-card[data-pid="p_t1"]';
const vis = (page, sel) => page.locator(sel).locator('visible=true').last();
const strip = async (page) => { await page.evaluate(() => { try { _calCloseStatusMenu(); } catch (e) {} const b = [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-strip-menu')].filter((x) => x.getClientRects().length).pop(); if (b) b.scrollIntoView({ block: 'center' }); }); await sleep(300); await vis(page, C + ' .trl-strip-menu').click(); await sleep(450); };
const act = async (page, name) => { await strip(page); await page.locator('.trl-strip-pop .trl-sbtn', { hasText: new RegExp('^' + name + '$') }).last().click(); await sleep(500); };
const yes = async (page) => { if (await page.locator('#confirmOverlay.active').count()) { await page.click('#confirmYes').catch(() => {}); await sleep(500); } };
// What the card shows: the strip's words and each part pill (the card's own pills once it has its winner).
const shown = (page) => page.evaluate(() => { const c = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((x) => x.offsetParent).pop(); if (!c) return { strip: '', pills: '' };
  const v = (q) => [...c.querySelectorAll(q)].filter((x) => x.getClientRects().length);
  return { strip: v('.trl-strip').map((x) => x.innerText.replace(/\s+/g, ' ').trim()).join(' | '),
    pills: v('.cal-card-status-row .cal-fld-substatus-trigger').map((b) => b.innerText.replace(/\s+/g, ' ').trim()).join(' | ') }; });
// A trial that runs: three versions On trial, every part approved. The card's own caption status is what it was when
// the trial was switched on (nothing moves it while the versions are up), as on a real card.
const running = (E, card) => { seed(E, ['A', 'B', 'C'], { approved: true }); E.M.versions.forEach((v) => { v.status = 'on trial'; }); E.M.sw.scheduled_at = new Date().toISOString();
  E.M.versions[1].caption = 'Version B words, fixture.';
  Object.assign(E.card, { video_status: 'Scheduled', graphic_status: 'Scheduled', caption_status: 'In Progress', status: 'In Progress' }, card || {}); };
const pick = async (page, letter) => { await act(page, 'Pick the winner'); await page.locator('.cal-fld-status-menu .cal-fld-status-item', { hasText: new RegExp('^Version ' + letter + '$') }).last().click(); await sleep(700); await yes(page); await sleep(4000); };

(async () => {
  let probe;
  try { probe = await staffEnv({ engine: ENGINE }); } catch (e) {
    console.log('trialcheck3-winner-browser: ' + ENGINE + ' could not start here; skipped'); process.exit(process.env.TRIAL_TABS_REQUIRE_WEBKIT === '1' ? 1 : 0);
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
    const sheet = async (p) => { if (w < 600) { await p.getByText(E.card.name).first().click().catch(() => {}); await sleep(1200); } };
    await sheet(page);
    E.sheet = sheet;
    E.fresh = async () => { const p = await E.open(w, w < 600 ? 844 : 900); p.setDefaultTimeout(10000); await sheet(p); return p; };
    E.done = async () => { E.errors.forEach((x) => errs.push(w + ': ' + x)); await E.S.close(); };
    return { E, page };
  };
  try {
    for (const w of [1440, 390]) {
      const label = w + 'px ' + ENGINE;
      // ---- W1, W3: the pick, a reload, then Clear ------------------------------------------------------------------
      await block(label + ' W1 W3', async () => {
        const { E, page } = await start(w, (E) => running(E));
        await pick(page, 'B');
        ok(E.M.sw.winner_letter === 'B', `${label} W1: Version B is the winner`);
        let s = await shown(page);
        ok(/Version B won/.test(s.strip) && /Posted/i.test(s.strip), `${label} W1: the card says Version B won, Posted (${s.strip})`);
        ok(/Caption Posted/i.test(s.pills), `${label} W1: the won card's Caption pill reads Posted at once (${s.pills})`);
        ok(E.card.caption_status === 'Posted' && E.card.status === 'Posted', `${label} W1: the card is saved Posted, caption and overall (caption ${E.card.caption_status}, overall ${E.card.status})`);
        ok(E.card.caption === 'Version B words, fixture.', `${label} W1: and carries the winner's caption (${E.card.caption})`);
        // A fresh page (the work items' Posted reaches an open page by its own refresh).
        const page2 = await E.fresh();
        await page2.waitForFunction(() => [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-strip')].some((x) => x.getClientRects().length && /won/.test(x.textContent)), null, { timeout: 8000 }).catch(() => {});
        s = await shown(page2);
        ok(/Video Posted/i.test(s.pills) && /Thumbnail Posted/i.test(s.pills) && /Caption Posted/i.test(s.pills), `${label} W1: on a fresh page every part pill of the won card reads Posted (${s.pills})`);
        await page2.close();
        await act(page, 'Clear winner'); await yes(page); await sleep(4000);
        ok(!E.M.sw.winner_letter, `${label} W3: the winner is cleared`);
        ok(E.card.caption_status === 'For SMM Approval', `${label} W3: Clear takes the card's caption off Posted, back to the SMM (${E.card.caption_status})`);
        ok(E.card.status !== 'Posted', `${label} W3: and the card is no longer Posted overall (${E.card.status})`);
        ok(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `${label}: no sideways scroll`);
        await E.done();
      });
      // ---- W5: a caption that is N/A ---------------------------------------------------------------------------------
      await block(label + ' W5', async () => {
        let r;
        r = await start(w, (E) => running(E, { caption_status: 'N/A' }));
        await pick(r.page, 'B');
        ok(r.E.card.caption_status === 'N/A' && r.E.card.status === 'Posted', `${label} W5: a caption that is N/A stays N/A, and the card is Posted (caption ${r.E.card.caption_status}, overall ${r.E.card.status})`);
        await r.E.done();
      });
      // ---- W4: a pick that stops at its last step, then Put back -----------------------------------------------------
      await block(label + ' W4', async () => {
        const { E, page } = await start(w, (E) => running(E));
        E.M.refuse = (b) => (b.action === 'winner_set' ? { status: 500, error: 'storage_failed' } : null);
        await pick(page, 'B');
        await yes(page);
        ok(!E.M.sw.winner_letter && E.M.sw.swap_record && E.M.sw.swap_record.state === 'pending', `${label} W4: the pick stopped before its last step`);
        E.M.sw.swap_record.stalled = true; E.M.sw.swap_record.progress_at = new Date(Date.now() - 10 * 60000).toISOString(); E.M.sw.swap_record.started_at = E.M.sw.swap_record.progress_at;
        const page2 = await E.fresh();
        if (process.env.DBG) console.log(JSON.stringify(await shown(page2)), JSON.stringify(E.M.sw));
        await act(page2, 'Put back'); await sleep(4000); await yes(page2);
        ok(E.M.sw.swap_record.state === 'done' && !E.M.sw.winner_letter, `${label} W4: Put back finished (${E.M.sw.swap_record.state})`);
        ok(E.card.caption_status !== 'Posted', `${label} W4: after Put back the card's caption is not left at Posted (${E.card.caption_status})`);
        await E.done();
      });
    }
  } catch (e) { ok(false, 'the run threw: ' + String(e && e.message || e).slice(0, 300)); }
  ok(!errs.length, 'no page errors (' + errs.slice(0, 3).join(' | ') + ')');
  console.log(`\ntrialcheck3-winner-browser (${ENGINE}): ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
