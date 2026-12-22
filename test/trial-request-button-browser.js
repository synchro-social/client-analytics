'use strict';
/*
 * MAKE TRIAL REELS (Sidney, 2026-12-03; switch trial_request_button), a line of the Video row's one trial dropdown since
 * 21 Dec. IN A REAL BROWSER, fully offline, on the shared fixture (a fictional client and card). The trial-request
 * function is answered here. At 1440 and 390:
 *   B1. the Video not Approved: the line is grey and says why; the switch off: no line.
 *   B2. Approved and the switch on: pressing it asks "How many?", 2 to 6, in its own place; no note box.
 *   B3. pressing 4 sends ONE create with versions 4 and the card's id, and closes the dropdown; the row says Queued.
 *   B4. the status the function answers is one word beside the arrow: Making, Ready (the dropdown opens the Frame folder),
 *       Failed (the dropdown has the error, "Tell Sidney." and Try again, which asks again with the same versions), and
 *       no word once cancelled.
 *   - none of it makes the card taller; no sideways scroll, no page errors. TRIAL_REQUEST_SHOTS=<dir> saves a picture of
 *     each state.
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
    const row = c.querySelector('.cal-link-post'), word = row.querySelector('.trl-word'), m = document.querySelector('.trl-dd'), box = row.getBoundingClientRect();
    return { h: Math.round(c.getBoundingClientRect().height), word: word ? word.innerText.trim() : '',
      fits: [...row.querySelectorAll('button, a')].filter((b) => b.getClientRects().length).every((b) => { const r = b.getBoundingClientRect(); return r.left >= box.left - 1 && r.right <= box.right + 1; }),
      lines: m ? [...m.querySelectorAll('.trl-dd-i')].map((i) => i.querySelector('.trl-dd-t').textContent + (i.disabled ? ' (off)' : '')).join('|') : '',
      says: m ? [...m.querySelectorAll('.trl-dd-note')].map((n) => n.textContent).join(' | ') : '', make: m && m.querySelector('.trl-dd-make') ? m.querySelector('.trl-dd-make').innerText.replace(/\s+/g, ' ').trim() : '',
      nums: m ? [...m.querySelectorAll('.trl-dd-n')].map((n) => { const r = n.getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth && r.width >= (window.innerWidth < 768 ? 44 : 20); }).join() : '',
      note: !!(m && m.querySelector('input, textarea')), link: m && m.querySelector('a.trl-dd-i') ? m.querySelector('a.trl-dd-i').href : '',
      wide: document.documentElement.scrollWidth > window.innerWidth + 1 };
  });
  const menu = async (page) => { await page.locator('.cal-card[data-pid="p_t1"] .trl-menu-btn >> visible=true').last().click(); await L.sleep(400); return look(page); };
  const press = (page, sel, text) => page.locator('.trl-dd ' + sel, { hasText: new RegExp('^' + text + '$') }).click();
  const shot = async (page, name) => {
    if (!SHOTS) return;
    let el = null; for (const t of await page.$$('.cal-card[data-pid="p_t1"]')) { if (await t.isVisible()) el = t; }
    const w = page.viewportSize().width;
    if (w < 600 || await page.$('.trl-dd')) el = null;
    await (el || page).screenshot({ path: SHOTS + '/' + name + '-' + w + '.png' });
  };

  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const tag = w < 600 ? 'phone' : 'desktop';
    Q.status = {}; Q.creates.length = 0;
    // B1
    set('For SMM Approval');
    let page = await openCard(w, h);
    let v = await menu(page);
    const h0 = v.h;
    ok(v.lines === 'Make trial reels (off)|Turn on trial reels' && v.says === 'Once the video is Approved.' && !v.word, tag + ' B1: not approved, the line is grey and says why (' + v.lines + '; ' + v.says + ')');
    await page.close();
    set('Approved');
    E.flags.trial_request_button = { enabled: false };
    page = await openCard(w, h); v = await menu(page);
    ok(v.lines === 'Turn on trial reels', tag + ' B1: switch off, no line (' + v.lines + ')');
    await page.close();
    E.flags.trial_request_button = { all: true };
    // B2
    page = await openCard(w, h); v = await menu(page);
    ok(v.lines === 'Make trial reels|Turn on trial reels' && !v.says, tag + ' B2: the trial dropdown offers Make trial reels (' + v.lines + ')');
    await shot(page, 'b2-line');
    await press(page, '.trl-dd-i', 'Make trial reels');
    await L.sleep(300); v = await look(page);
    ok(v.make === 'How many? 2 3 4 5 6' && !v.note, tag + ' B2: it asks how many in its own place, 2 to 6, no note box (' + v.make + ')');
    ok(v.nums === 'true,true,true,true,true', tag + ' B2: all five numbers are on the screen, wide enough to press (' + v.nums + ')');
    await shot(page, 'b2-how-many');
    // B3
    await press(page, '.trl-dd-n', '4');
    await L.sleep(700); v = await look(page);
    ok(Q.creates.length === 1 && Q.creates[0].versions === 4 && Q.creates[0].post_id === 'p_t1' && Q.creates[0].client === 'fixtureclient' && !('note' in Q.creates[0]), tag + ' B3: one create, 4 versions, this card (' + JSON.stringify(Q.creates) + ')');
    ok(!v.lines && v.word === 'Queued' && v.fits, tag + ' B3: the dropdown closes, the row says Queued (' + v.word + ')');
    ok(v.h === h0, tag + ' B3: the card is no taller (' + h0 + ' -> ' + v.h + ')');
    await shot(page, 'b3-queued');
    await page.close();
    // B4
    for (const [st, row, word, says] of [
      ['working', { status: 'working', versions: 4 }, 'Making', /^Making 4 versions\./],
      ['done', { status: 'done', versions: 4, result_link: 'https://f.io/fixture-trials' }, 'Ready', /^$/],
      ['failed', { status: 'failed', versions: 4, error: 'The approved video could not be downloaded.' }, 'Failed', /could not be downloaded\. Tell Sidney\./],
      ['cancelled', null, '', /^$/],
    ]) {
      Q.status.p_t1 = row;
      page = await openCard(w, h); v = await look(page);
      ok(v.word === word && v.fits && v.h === h0, tag + ' B4: ' + st + ' reads ' + (word || 'nothing') + ' in the row, the card is no taller (' + v.word + ', ' + v.h + ')');
      ok(!v.wide, tag + ' B4: no sideways scroll (' + st + ')');
      await shot(page, 'b4-' + st);
      v = await menu(page);
      ok(says.test(v.says) && /Make trial reels/.test(v.lines) === !row, tag + ' B4: ' + st + ', its dropdown says how it goes (' + v.says + '; ' + v.lines + ')');
      if (st === 'done') ok(v.link === 'https://f.io/fixture-trials' && /^Open the reels in Frame\|/.test(v.lines), tag + ' B4: Ready opens the Frame folder');
      if (st === 'failed') {
        await shot(page, 'b4-failed-try-again');
        Q.creates.length = 0;
        await press(page, '.trl-dd-i', 'Try again');
        await L.sleep(700); v = await look(page);
        ok(Q.creates.length === 1 && Q.creates[0].versions === 4 && Q.creates[0].post_id === 'p_t1', tag + ' B4: Try again asks again, same card, same 4 versions (' + JSON.stringify(Q.creates) + ')');
        ok(v.word === 'Queued', tag + ' B4: the row then says Queued (' + v.word + ')');
      }
      await page.close();
    }
  }
  ok(!E.errors.length, 'no page errors (' + E.errors.join(' | ') + ')');
  console.log('\ntrial-request-button-browser: ' + passed + ' passed, ' + failures.length + ' failed');
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
