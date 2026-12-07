'use strict';
/*
 * The Make trial reels button (Sidney, 2026-12-03; switch trial_request_button). IN A REAL BROWSER, fully offline, on
 * the shared fixture (a fictional client and card). The trial-request function is answered here.
 * At 1440 and 390:
 *   B1. the Video not Approved: no button; the switch off: no button.
 *   B2. Approved and the switch on: the "Trial reels" button right of Notes; the card is no taller than without it.
 *   B3. pressing it opens one row, 2 to 6 (3 picked), no note box; picking 4 and Make sends ONE create with versions 4
 *       and the card's id, and the row closes (the card is back to its height); the chip reads Queued.
 *   B4. the status the function answers is drawn: Making, Ready (a link to the Frame folder), Failed (the error and
 *       "Tell Sidney." with a Try again button that asks again with the same versions), cancelled = the button again.
 *   - no sideways scroll, no page errors. TRIAL_REQUEST_SHOTS=<dir> saves a picture of each state.
 */
const L = require('./helpers/trialcheck-lib');
const SHOTS = process.env.TRIAL_REQUEST_SHOTS || '';
let passed = 0; const failures = [];
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }

(async () => {
  const flags = { trial_request_button: { all: true } };
  const E = await L.staffEnv({ flags });
  const { S, M, card } = E;
  M.enabled = false;
  const Q = { status: {}, creates: [] };
  await S.ctx.route('**/functions/v1/trial-request', (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: L.CORS, body: '' });
    const b = JSON.parse(r.postData() || '{}');
    const send = (o, st) => route.fulfill({ status: st || 200, contentType: 'application/json', headers: L.CORS, body: JSON.stringify(o) });
    if (b.action === 'status') return send({ ok: true, cards: Object.fromEntries((b.post_ids || []).map((id) => [id, Q.status[id] || null])) });
    if (b.action === 'create') { Q.creates.push(b); Q.status[b.post_id] = { status: 'queued', versions: b.versions }; return send({ ok: true, card: Q.status[b.post_id] }); }
    return send({ ok: false, error: 'unknown_action' }, 400);
  });
  const set = (st) => Object.assign(card, { status: st, video_status: st, graphic_status: 'For SMM Approval', caption_status: 'For SMM Approval' });
  const openCard = async (w, h) => {
    const page = await E.open(w, h);
    if (w < 600) { const c = (await page.$$('.cal-card[data-pid="p_t1"]')).pop(); if (c) { await c.click(); await L.sleep(1200); } }
    await L.sleep(900);
    return page;
  };
  const look = (page) => page.evaluate(() => {
    const c = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((x) => x.offsetParent).pop();
    if (!c) return null;
    const t = c.querySelector('.trm');
    const foot = c.querySelector('.cal-card-foot');
    return { h: c.getBoundingClientRect().height, footH: foot ? foot.getBoundingClientRect().height : 0, text: t ? t.innerText.replace(/\s+/g, ' ').trim() : '', btn: !!(t && t.querySelector('.trm-btn')),
      inFoot: !!(t && foot && foot.contains(t)), pick: !!(t && t.querySelector('.trm-pick')), note: !!(t && t.querySelector('input,textarea')),
      link: t && t.querySelector('a.trm-done') ? t.querySelector('a.trm-done').href : '', retry: !!(t && /retry/i.test(t.innerText)),
      wide: document.documentElement.scrollWidth > window.innerWidth + 1,
      fits: !t || [...t.querySelectorAll('button,a')].every((b) => { const r = b.getBoundingClientRect(), cr = c.getBoundingClientRect(); return r.left >= cr.left - 1 && r.right <= cr.right + 1; }) };
  });
  const shot = async (page, name) => {
    if (!SHOTS) return;
    let el = null; for (const t of await page.$$('.cal-card[data-pid="p_t1"]')) { if (await t.isVisible()) el = t; }
    const w = page.viewportSize().width;
    if (w < 600) { await page.evaluate(() => { const b = [...document.querySelectorAll('.trm')].pop() || [...document.querySelectorAll('.cal-card-foot')].pop(); if (b) b.scrollIntoView({ block: 'center' }); }); await L.sleep(300); el = null; }
    await (el || page).screenshot({ path: SHOTS + '/' + name + '-' + w + '.png' });
  };

  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const tag = w < 600 ? 'phone' : 'desktop';
    Q.status = {}; Q.creates.length = 0;
    // B1
    set('For SMM Approval');
    let page = await openCard(w, h);
    let v = await look(page);
    const base = v.footH;
    ok(v && !v.text, tag + ' B1: not approved, no button');
    await page.close();
    set('Approved');
    E.flags.trial_request_button = { enabled: false };
    page = await openCard(w, h); v = await look(page);
    ok(v && !v.text, tag + ' B1: switch off, no button');
    await page.close();
    E.flags.trial_request_button = { all: true };
    // B2
    page = await openCard(w, h); v = await look(page);
    // 7 Dec 2026 (one Trial menu): the request is an item of the Trial menu, not a button by Notes.
    await page.click('.cal-card[data-pid="p_t1"] .trl-menu-btn >> visible=true'); await L.sleep(400);
    const mk = await page.evaluate(() => [...document.querySelectorAll('.trl-mm .cal-fld-status-item')].some((b) => /Make trial reels from this video/.test(b.textContent)));
    ok(mk, tag + ' B2: the Trial menu offers Make trial reels from this video');
    ok(Math.abs(v.footH - base) <= 1, tag + ' B2: the Notes row is no taller (' + base + ' -> ' + v.footH + ')');
    await shot(page, 'b2-button');
    const h0 = v.h;
    // B3
    await page.evaluate(() => { const b = [...document.querySelectorAll('.trl-mm .cal-fld-status-item')].find((x) => /Make trial reels/.test(x.textContent)); b && b.click(); });
    await L.sleep(300); v = await look(page);
    ok(v.pick && !v.note, tag + ' B3: the picker opens, no note box');
    ok(v.fits, tag + ' B3: every button of the picker is inside the card');
    ok(/How many versions\? 2 3 4 5 6 Make/.test(v.text), tag + ' B3: 2 to 6 and Make (' + v.text + ')');
    await page.click('.cal-card[data-pid="p_t1"] .trm-segb:text-is("4") >> visible=true');
    await L.sleep(200);
    await shot(page, 'b3-picker');
    await page.click('.cal-card[data-pid="p_t1"] .trm-go >> visible=true');
    await L.sleep(700); v = await look(page);
    ok(Q.creates.length === 1 && Q.creates[0].versions === 4 && Q.creates[0].post_id === 'p_t1' && Q.creates[0].client === 'fixtureclient' && !('note' in Q.creates[0]), tag + ' B3: one create, 4 versions, this card (' + JSON.stringify(Q.creates) + ')');
    ok(!v.pick && /Queued/.test(v.text), tag + ' B3: the row closes, the chip reads Queued (' + v.text + ')');
    ok(Math.abs(v.h - h0) <= 1, tag + ' B3: the card is back to its height (' + h0 + ' -> ' + v.h + ')');
    await shot(page, 'b3-queued');
    await page.close();
    // B4
    for (const [st, row, want] of [
      ['working', { status: 'working', versions: 4 }, /Making/],
      ['done', { status: 'done', versions: 4, result_link: 'https://f.io/fixture-trials' }, /Ready/],
      ['failed', { status: 'failed', versions: 4, error: 'The approved video could not be downloaded.' }, /Failed.*could not be downloaded.*Tell Sidney\. Try again/],
      ['cancelled', null, /^$/],   // 7 Dec 2026: with no request the card shows nothing (the Trial menu has the item)
    ]) {
      Q.status.p_t1 = row;
      page = await openCard(w, h); v = await look(page);
      ok(want.test(v.text), tag + ' B4: ' + st + ' (' + v.text + ')');
      if (st === 'done') ok(v.link === 'https://f.io/fixture-trials', tag + ' B4: Ready opens the Frame folder');
      if (st === 'failed') {
        const hF = v.h;
        ok(v.fits, tag + ' B4: Try again is inside the card');
        await shot(page, 'b4-failed-try-again');
        Q.creates.length = 0;
        await page.click('.cal-card[data-pid="p_t1"] .trm-retry >> visible=true');
        await L.sleep(700); const r2 = await look(page);
        ok(Q.creates.length === 1 && Q.creates[0].versions === 4 && Q.creates[0].post_id === 'p_t1', tag + ' B4: Try again asks again, same card, same 4 versions (' + JSON.stringify(Q.creates) + ')');
        ok(/Queued/.test(r2.text) && !/Failed/.test(r2.text), tag + ' B4: the chip reads Queued (' + r2.text + ')');
        ok(r2.h <= hF + 1, tag + ' B4: the card is no taller after Try again (' + hF + ' -> ' + r2.h + ')');
      }
      ok(!v.wide, tag + ' B4: no sideways scroll (' + st + ')');
      await shot(page, 'b4-' + st);
      await page.close();
    }
  }
  ok(!E.errors.length, 'no page errors (' + E.errors.join(' | ') + ')');
  console.log('\ntrial-request-button-browser: ' + passed + ' passed, ' + failures.length + ' failed');
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
