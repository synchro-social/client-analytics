'use strict';
/*
 * Trialcheck3 (third audit of the trial version card, 20 Nov 2026): Month and Week, a card on the old rules, and
 * Production's Trial block. Each finding reproduced IN A REAL BROWSER, fully offline (test/helpers/trialcheck-lib.js;
 * fictional data; trial-reels answered by its own rule files). At 1440 and 390 where it applies:
 *   V1. dark mode: the grid's Approved and Tweaks words (the Month and Week pop-up, the phone preview) and the
 *       Production list's "Trial" label and Tweaks word can be read (they were near-black on a dark surface);
 *   V2. Month and Week follow a change someone else made: the dots change when trial-reels' broadcast is heard, and
 *       without a broadcast the 30 s re-read runs in Month too (the dots kept the old colour until the view changed);
 *   V3. a trial that ended without a winner: each version's tab and its Month dot say what it is (they said
 *       "Version A, " and "Version A undefined");
 *   V4. the Month pop-up's grid cuts no word off ("In prog.·A" lost its "·A", which the key under it explains);
 *   V5. opening the Month preview (Enter on the focused pill) takes the pop-up away (it stayed on top of it);
 *   V6. a card on the OLD rules (its read has no rules 'v2') while trial_versions_v2 is on for its client: a call to
 *       action typed on Version B's tab is saved (the old rules take no version call to action, so the box drawn
 *       there could never save), and a running trial still shows its hours left on the card;
 *   V7. Production, after a winner: a Not chosen version offers no Edit (it was offered and always refused).
 * Chromium by default; TRIAL_TABS_ENGINE=webkit runs it in WebKit.
 */
const path = require('path');
const crypto = require('crypto');
const { staffEnv, seed, sleep, CORS, REPO } = require('./helpers/trialcheck-lib');
const ENGINE = String(process.env.TRIAL_TABS_ENGINE || 'chromium').trim();
const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const C = '.cal-card[data-pid="p_t1"]';
const PILL = '[data-cal-move="p_t1"]';
// Drive the model from Node (someone else's change): a route that only keeps its answer.
async function call(M, body) {
  let res = null;
  await M.handle({ request: () => ({ method: () => 'POST', postData: () => JSON.stringify(body) }), fulfill: async (o) => { res = o; } }, 'staff');
  return res && res.body ? JSON.parse(res.body) : null;
}
const HASH = crypto.createHash('sha256').update('p_t1').digest('hex').slice(0, 12);
const broadcast = (page) => page.evaluate((h) => (window.__rtChannels || []).filter((c) => c.name === 'trial-reels').forEach((c) => c._cbs.forEach((x) => { try { x.cb({ event: 'changed', payload: { h } }); } catch (e) {} })), HASH);
const toView = async (page, E, v) => {
  await page.evaluate(([vv, d]) => { if (vv === 'month') calState.monthCursor = d.slice(0, 8) + '01'; else if (vv === 'week') calState.weekCursor = d; onCalViewChange(vv); }, [v, E.card.scheduled_date]);
  await sleep(1500);
};
const tones = (page) => page.evaluate(() => { const m = document.querySelector('.trl-mk'); return m ? [...m.querySelectorAll('.trl-mk-v')].map((x) => x.getAttribute('data-tone')).join(',') : null; });
const popOpen = (page) => page.evaluate(() => { const p = document.getElementById('trlMkPop'); return !!(p && !p.hidden); });
// Text contrast of each matching element against the first solid background behind it (WCAG ratio).
const contrast = (page, sel) => page.evaluate((s) => {
  const lum = (c) => { const m = c.match(/[\d.]+/g).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
  const bgOf = (el) => { let e = el; while (e) { const b = getComputedStyle(e).backgroundColor; if (!/rgba\(0, 0, 0, 0\)|transparent/.test(b)) return b; e = e.parentElement; } return 'rgb(255, 255, 255)'; };
  return [...document.querySelectorAll(s)].filter((x) => x.getClientRects().length).map((x) => { const a = lum(getComputedStyle(x).color), d = lum(bgOf(x)); return { t: x.textContent.trim().slice(0, 14), r: Math.round(((Math.max(a, d) + 0.05) / (Math.min(a, d) + 0.05)) * 10) / 10 }; });
}, sel);
const readable = (rs) => rs.length > 0 && rs.every((x) => x.r >= 4.5);
const say = (rs) => rs.map((x) => x.t + ' ' + x.r).join(', ');

(async () => {
  let probe;
  try { probe = await staffEnv({ engine: ENGINE }); } catch (e) {
    console.log('trialcheck3-views-browser: ' + ENGINE + ' could not start here; skipped'); process.exit(process.env.TRIAL_TABS_REQUIRE_WEBKIT === '1' ? 1 : 0);
  }
  await probe.S.close();
  const rules = probe.R;
  const errs = [];
  let open = null;
  const block = async (name, fn) => { try { await fn(); } catch (e) { ok(false, name + ' threw: ' + String(e && e.message || e).split('\n')[0].slice(0, 200)); } if (open) { open.errors.forEach((x) => errs.push(name + ': ' + x)); await open.S.close().catch(() => {}); open = null; } };
  const env = async (theme) => {
    const E = await staffEnv({ engine: ENGINE });
    open = E;
    if (theme) await E.S.ctx.addInitScript((t) => { try { localStorage.setItem('syncview_theme', t); } catch (e) {} }, theme);
    return E;
  };
  const changeB = (E) => call(E.M, { action: 'answer', stage: 'smm', kind: 'change', letter: 'B', note: 'Shorter hook, fixture', part: 'video' });
  try {
    // ---- V1: dark mode -----------------------------------------------------------------------------------------------
    await block('V1 dark', async () => {
      const E = await env('dark');
      seed(E, ['A', 'B', 'C'], { approved: true });
      await changeB(E);
      let page = await E.open(1440, 900, 'organizer');
      await toView(page, E, 'month');
      await page.locator(PILL).first().hover(); await sleep(500);
      let rs = await contrast(page, '#trlMkPop tbody td[data-l="approved"], #trlMkPop tbody td[data-l="tweaks-needed"]');
      ok(readable(rs), `1440px ${ENGINE} V1: dark mode, the Month pop-up's Approved and Tweaks words can be read (contrast: ${say(rs)})`);
      await page.close();
      page = await E.open(390, 844, 'organizer');
      await toView(page, E, 'month');
      await page.locator(PILL).first().click(); await sleep(900);
      rs = await contrast(page, '.cal-preview-overlay.open .trl-grid tbody td[data-l="approved"], .cal-preview-overlay.open .trl-grid tbody td[data-l="tweaks-needed"]');
      ok(readable(rs), `390px ${ENGINE} V1: dark mode, the phone preview's Approved and Tweaks words can be read (contrast: ${say(rs)})`);
      await page.close();
      page = await E.S.newPage();
      page.on('pageerror', (e) => errs.push('V1 production: ' + String(e && e.message || e).slice(0, 200)));
      await page.setViewportSize({ width: 1440, height: 900 });
      await E.S.openProduction(page); await sleep(2200);
      rs = await contrast(page, '.trl-prod-rowl, .trl-prod-w[data-l="Tweaks Needed"]');
      ok(readable(rs), `1440px ${ENGINE} V1: dark mode, the Production list's "Trial" label and Tweaks word can be read (contrast: ${say(rs)})`);
    });

    // ---- V2, V5: Month and Week follow someone else's change; the preview takes the pop-up away ---------------------
    for (const w of [1440, 390]) {
      await block(w + ' V2 V5', async () => {
        const label = w + 'px ' + ENGINE;
        const E = await env();
        seed(E, ['A', 'B', 'C'], { approved: true });
        const page = await E.open(w, w < 600 ? 844 : 900, 'organizer');
        for (const v of ['month', 'week']) {
          await toView(page, E, v);
          const before = await tones(page);
          const L = v === 'month' ? 'B' : 'C';
          await call(E.M, { action: 'answer', stage: 'smm', kind: 'change', letter: L, note: 'A change by someone else, fixture', part: 'video' });
          await broadcast(page);
          await page.waitForFunction((was) => { const m = document.querySelector('.trl-mk'); return m && [...m.querySelectorAll('.trl-mk-v')].map((x) => x.getAttribute('data-tone')).join(',') !== was; }, before, { timeout: 4000 }).catch(() => {});
          const after = await tones(page);
          ok(before === (v === 'month' ? 'ok,ok,ok' : 'ok,chg,ok') && after === (v === 'month' ? 'ok,chg,ok' : 'ok,chg,chg'), `${label} V2 ${v}: a change someone else made shows on the dots once it is heard (${before} -> ${after})`);
        }
        if (w >= 600) {
          // V5, on Month: Enter on the focused pill (a mouse click already takes the pop-up away).
          await toView(page, E, 'month');
          await page.locator(PILL).first().focus(); await sleep(300);
          const shown = await popOpen(page);
          await page.keyboard.press('Enter'); await sleep(900);
          let st = { preview: await page.locator('.cal-preview-overlay.open').count(), pop: await popOpen(page) };
          ok(shown && st.preview === 1 && !st.pop, `${label} V5: Enter on the pill opens the preview and the pop-up goes away (pop-up on focus ${shown}; preview ${st.preview}; pop-up still open ${st.pop})`);
          await page.keyboard.press('Escape'); await sleep(400);
          // V2, with no broadcast: the 30 s re-read runs while Month is the view.
          await page.mouse.move(3, 3);
          const was = await tones(page);
          await call(E.M, { action: 'answer', stage: 'smm', kind: 'change', letter: 'A', note: 'A change nobody announced, fixture', part: 'video' });
          await page.waitForFunction((x) => { const m = document.querySelector('.trl-mk'); return m && [...m.querySelectorAll('.trl-mk-v')].map((y) => y.getAttribute('data-tone')).join(',') !== x; }, was, { timeout: 40000, polling: 500 }).catch(() => {});
          const now = await tones(page);
          ok(/^chg/.test(now), `${label} V2 month: with no broadcast, the 30 s re-read still brings the change (${was} -> ${now})`);
        }
      });
    }

    // ---- V3, V4: a trial that ended without a winner; the pop-up's words ---------------------------------------------
    for (const w of [1440, 390]) {
      await block(w + ' V3 V4', async () => {
        const label = w + 'px ' + ENGINE;
        const E = await env();
        seed(E, ['A', 'B'], { approved: true });
        await call(E.M, { action: 'trial_start' });
        await call(E.M, { action: 'trial_end' });
        let page = await E.open(w, w < 600 ? 844 : 900, 'organizer');
        if (w < 600) { await page.getByText(E.card.name).first().click().catch(() => {}); await sleep(1200); }
        const tabs = await page.evaluate(() => [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-tab:not(.trl-tab-add)')].filter((x) => x.getClientRects().length).map((t) => t.getAttribute('aria-label')));
        ok(tabs.length === 2 && tabs.every((t) => /^Version [AB], \S/.test(t) && !/undefined/.test(t)), `${label} V3: after End without a winner each tab still says what its version is (${JSON.stringify(tabs)})`);
        if (w < 600) { await page.keyboard.press('Escape'); await sleep(500); }
        await toView(page, E, 'month');
        const mk = await page.evaluate(() => { const m = document.querySelector('.trl-mk'); return m ? { say: m.getAttribute('aria-label'), tones: [...m.querySelectorAll('.trl-mk-v')].map((x) => x.getAttribute('data-tone')) } : null; });
        const KNOWN = ['ok', 'chg', 'client', 'kasper', 'smm', 'mute', 'trial'];
        ok(!mk || (!/undefined/.test(mk.say) && mk.tones.every((t) => KNOWN.includes(t))), `${label} V3: Month says no "undefined" for it and every dot has a colour of the key (${JSON.stringify(mk)})`);
        await page.close();
        if (w >= 600) {
          // V4: five versions, nothing approved yet: every word of the pop-up's grid is whole.
          seed(E, ['A', 'B', 'C', 'D', 'E']);
          Object.assign(E.M.sw, { trial_closed_at: null, scheduled_at: null });
          page = await E.open(w, 900, 'organizer');
          await toView(page, E, 'month');
          await page.locator(PILL).first().hover(); await sleep(500);
          // A cell's words against the room it has (a table cell reports no overflow of its own).
          const cut = await page.evaluate(() => { const p = document.getElementById('trlMkPop'); if (!p || p.hidden) return null;
            const cells = [...p.querySelectorAll('tbody td')];
            return { rows: p.querySelectorAll('tbody tr').length, cut: cells.filter((c) => { const r = document.createRange(); r.selectNodeContents(c); const cs = getComputedStyle(c);
              return r.getBoundingClientRect().width > c.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) + 0.5; }).map((c) => c.textContent.trim()) }; });
          ok(cut && cut.rows === 5 && cut.cut.length === 0, `${label} V4: no word in the Month pop-up's grid is cut off (${cut ? cut.rows + ' rows, ' + cut.cut.length + ' cut: ' + [...new Set(cut.cut)].join(' | ') : 'no pop-up'})`);
        }
      });
    }

    // ---- V6: a card on the old rules, with trial_versions_v2 on for its client ---------------------------------------
    for (const w of [1440, 390]) for (const kind of ['scheduled', 'on trial']) {
      await block(w + ' V6 ' + kind, async () => {
        const label = w + 'px ' + ENGINE;
        const E = await env();
        const L = rules.L;
        const now = new Date().toISOString(), ok3 = { smm_ok_at: now, kasper_ok_at: now, client_ok_at: now };
        const ends = new Date(Date.now() + 20 * 3600000).toISOString();
        const word = kind === 'scheduled' ? 'Scheduled' : 'Posted';
        Object.assign(E.card, { status: word, video_status: word, graphic_status: word, caption_status: word, video_status_at: now });
        const vs = ['A', 'B'].map((l) => Object.assign({ id: 'v' + l, letter: l, status: kind === 'scheduled' ? 'approved' : 'on trial', frame_url: 'https://f.io/fixture-walk-' + l.toLowerCase(), revision: 0, updated_at: now, post_id: 'p_t1',
          caption: null, cta: null, thumbnail_url: null, client_pass_at: null, change_by: null, change_note: null, change_at: null, change_part: null, trial_ends_at: kind === 'scheduled' ? null : ends, parts: null }, ok3));
        const calls = [];
        // The old rules' read (logic.mjs readShape with the card's status; no `rules`), and the function's own v1 rule
        // for a version's fields: versionFieldsPatch takes a thumbnail and a caption, never a call to action.
        const shape = () => Object.assign({ enabled: true, winner_letter: null }, L.readShape(vs.map((v) => Object.assign({}, v)), { client: false, mainLink: E.io.mainLink(), cardStatus: E.card.video_status, card: { thumbnail_url: E.card.thumbnail_url, caption: E.card.caption, cta: E.card.cta } }));
        await E.S.ctx.route('**/functions/v1/trial-reels', (route) => {
          const r = route.request();
          if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
          const b = JSON.parse(r.postData() || '{}');
          const reply = (o, s) => route.fulfill({ status: s || 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(o) });
          if (b.action === 'list') return reply({ ok: true, cards: { p_t1: shape() } });
          if (b.action === 'list_many') return reply({ ok: true, clients: Object.fromEntries((b.clients || []).map((c) => [c, { cards: c === 'fixtureclient' ? { p_t1: shape() } : {} }])) });
          if (b.action === 'read') return reply(Object.assign({ ok: true }, shape()));
          calls.push(b);
          if (b.action !== 'version_fields_set') return reply({ ok: false, error: 'unknown_action' }, 400);
          const res = L.versionFieldsPatch(vs, { letter: b.letter, thumbnail_url: b.thumbnail_url, caption: b.caption, mainLink: E.io.mainLink() });
          if (res.error) return reply({ ok: false, error: res.error }, 400);
          if (res.patch) Object.assign(vs.find((v) => v.letter === b.letter), res.patch);
          return reply(Object.assign({ ok: true }, shape()));
        });
        const page = await E.open(w, w < 600 ? 844 : 900, 'organizer');
        if (w < 600) { await page.getByText(E.card.name).first().click().catch(() => {}); await sleep(1200); }
        const tabsOn = await page.locator(C + ' .trl-tab').locator('visible=true').count();
        if (kind === 'on trial') {
          const text = await page.evaluate(() => { const c = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((x) => x.offsetParent).pop(); return c ? c.innerText.replace(/\s+/g, ' ') : ''; });
          ok(tabsOn === 2 && /\d+ h left/.test(text), `${label} V6: an old-rules card on trial still shows its hours left on the card (tabs ${tabsOn}; "${text.slice(0, 90)}")`);
          return;
        }
        await page.locator(C + ' .trl-tab').locator('visible=true').filter({ hasText: /^B/ }).last().click(); await sleep(600);
        const cta = page.locator(C + ' .cal-fld-cta').locator('visible=true').last();
        await cta.click(); await cta.fill('Comment GUIDE for the link, fixture'); await page.keyboard.press('Enter'); await sleep(1800);
        const st = await page.evaluate(() => ({ modal: document.getElementById('confirmOverlay').classList.contains('active') ? (document.getElementById('confirmTitle') || {}).textContent : '',
          unsaved: [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-unsaved, .cal-card[data-pid="p_t1"] .trl-retry')].filter((x) => x.getClientRects().length).length }));
        const refused = calls.filter((c) => c.action === 'version_fields_set' && c.cta !== undefined).length;
        ok(tabsOn === 2 && !/did not save/.test(st.modal) && !st.unsaved && !refused, `${label} V6: on an old-rules card, a call to action typed on Version B's tab is saved (pop-up "${st.modal}"; marked not saved ${st.unsaved}; sent as a version's call to action, which the old rules refuse: ${refused})`);
      });
    }

    // ---- V7: Production after a winner -------------------------------------------------------------------------------
    for (const w of [1440, 390]) {
      await block(w + ' V7', async () => {
        const label = w + 'px ' + ENGINE;
        const E = await env();
        seed(E, ['A', 'B', 'C'], { approved: true });
        await call(E.M, { action: 'trial_start' });
        await call(E.M, { action: 'swap_begin', direction: 'pick', letter: 'B', attempt_id: 'att-fixture-views-0001' });
        const won = await call(E.M, { action: 'winner_set', attempt_id: 'att-fixture-views-0001' });
        const page = await E.S.newPage();
        page.on('pageerror', (e) => errs.push(label + ' production: ' + String(e && e.message || e).slice(0, 200)));
        await page.setViewportSize({ width: w, height: w < 600 ? 844 : 900 });
        await E.S.openProduction(page);
        await page.evaluate((x) => _prodOpenDeliverable(x), 'del_vid_1');
        await sleep(2500);
        const rows = await page.evaluate(() => [...document.querySelectorAll('.trl-prod-block .trl-prod-row')].filter((n) => n.offsetParent).map((n) => ({ word: ((n.querySelector('.trl-prod-pw') || {}).textContent || '').trim(), edit: [...n.querySelectorAll('button')].filter((b) => b.offsetParent && b.textContent.trim() === 'Edit').length })));
        const lost = rows.filter((r) => r.word === 'Not chosen');
        ok(won && won.winner_letter === 'B' && lost.length === 2 && lost.every((r) => r.edit === 0), `${label} V7: after a winner, a Not chosen version offers no Edit on the video sub-issue (${JSON.stringify(rows)})`);
      });
    }
  } catch (e) {
    failures.push('crashed: ' + (e && e.stack || e));
    console.error(e);
  }
  ok(!errs.length, `no page errors (${errs.join(' | ')})`);
  console.log(`\ntrialcheck3-views-browser (${ENGINE}): ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
