'use strict';
/*
 * Trial card, Sidney's feedback of 18 Nov 2026, items 1 and 3, IN A REAL BROWSER, fully offline
 * (test/helpers/trial-polish-lib.js; fictional data). On the test client's v2 trial card, at 1440 and 390:
 *   - item 1: the toggle switched ON shows the version tabs with the little + beside them and NOTHING else under the
 *     Video row: no "Version A · In Progress" row, no "Thumbnail and caption: the card's own", no "+ Add version" row,
 *     no "Add from a Frame.io folder"; not for the moment before the read lands either. Switched OFF, the card is the
 *     normal card again: no tabs, no trial strip, the same height and the same Video row as before it was switched on;
 *   - a card switched on with no link shows the + alone, and the + opens the paste field for Version A;
 *   - item 3: the Versions menu keeps only Drop (and Bring back for a dropped version). The Frame.io folder is the +'s
 *     second choice, in plain words: "Paste a link" opens the paste field, "Every video in a Frame.io folder" opens
 *     the folder box. With a single version nothing can be dropped, so the row has no Versions arrow;
 *   - nothing is cut off; no page errors.
 */
const { createTrialEnv, sleep } = require('./helpers/trial-polish-lib');

const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }

(async () => {
  const E = await createTrialEnv({ engine: process.env.TRIAL_TABS_ENGINE });
  const { T, open, card, vid, LINK, cropped } = E;
  // What the card shows, as a person would read it.
  const look = (page) => page.evaluate(() => {
    const c = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((x) => x.offsetParent).pop();
    if (!c) return null;
    const vis = (sel) => [...c.querySelectorAll(sel)].filter((e) => e.getClientRects().length);
    const row = c.querySelector('.cal-link-field[data-fld-wrap="asset_url"]');
    return {
      h: Math.round(c.getBoundingClientRect().height),
      tabs: vis('.trl-tabs .trl-tab').map((b) => b.textContent.trim()).join(' '),
      list: vis('.trl-list').length, rows: vis('.trl-v').length, fields: vis('.trl-fields').length, addRow: vis('.trl-addbtn').length,
      strip: vis('.trl-strip').length, vmenu: vis('.trl-vmenu').length,
      text: c.innerText.replace(/\s+/g, ' '),
      rowLabel: ((row && row.querySelector('.cal-link-label')) || { textContent: '' }).textContent.trim(),
      rowClass: row ? row.className.replace(/\s+/g, ' ').trim() : '',
      // The one Trial menu button by Notes (7 Dec 2026) replaced the switch: its title says off or on.
      sw: (c.querySelector('.trl-menu-btn') ? (/: off/.test(c.querySelector('.trl-menu-btn').dataset.tip) ? 'false' : 'true') : ''),
    };
  });
  const OLD = /Thumbnail and caption|the card's own|\+ Add version|Add from a Frame\.io folder|Paste the Frame\.io link/;
  // A press on one of the card's controls: brought into view first (a scroll closes an open menu), then clicked.
  const press = async (page, sel) => {
    const find = (q, go) => { const b = [...document.querySelectorAll('.cal-card[data-pid="p_t1"] ' + q)].filter((x) => x.getClientRects().length).pop(); if (!b) return false; if (go) b.click(); else b.scrollIntoView({ block: 'center' }); return true; };
    await page.evaluate(({ f, q }) => new Function('q', 'go', 'return (' + f + ')(q, go)')(q, false), { f: find.toString(), q: sel });
    await sleep(300);
    return page.evaluate(({ f, q }) => new Function('q', 'go', 'return (' + f + ')(q, go)')(q, true), { f: find.toString(), q: sel });
  };
  const plus = (page) => press(page, '.trl-tabs .trl-tab-add');
  const menuItems = (page) => page.evaluate(() => [...document.querySelectorAll('.cal-fld-status-menu.open [role=menuitem], .cal-fld-status-menu [role=menuitem]')].filter((b) => b.getClientRects().length)
    .map((b) => (b.querySelector('.trl-add-t') || b).textContent.trim()));
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const label = w + 'px';
    // ---- item 1: off, on, off again -------------------------------------------------------------------------
    vid.file_url = LINK('A'); card.asset_url = LINK('A'); T.enabled = false; T.versions = []; T.calls = [];
    let page = await open(w, h);
    const errs = []; page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    const off0 = await look(page);
    ok(off0 && !off0.tabs && !off0.strip && off0.sw === 'false', `${label}: switched off, the card has no tabs and no trial strip (${JSON.stringify(off0 && { tabs: off0.tabs, strip: off0.strip, sw: off0.sw })})`);
    // The moment after the click, before the function's answer is drawn: never the old list.
    await page.evaluate(() => { svTrialToggle('p_t1', true); });
    const flash = await look(page);
    ok(flash && !flash.list && !OLD.test(flash.text), `${label}: right at the click the old list is not drawn (${flash && flash.list} lists)`);
    await sleep(1800);
    const on = await look(page);
    ok(on && on.tabs === 'A +', `${label}: switched on, the tabs read "A +" (${on && on.tabs})`);
    ok(on && !on.list && !on.rows && !on.fields && !on.addRow && !OLD.test(on.text),
      `${label}: and nothing else: no version row, no "the card's own" line, no "+ Add version" row (${JSON.stringify(on && { list: on.list, rows: on.rows, fields: on.fields, addRow: on.addRow })})`);
    ok(on && on.rowLabel === 'Version A' && !on.vmenu, `${label}: the Video row reads "Version A" and has no Versions arrow while nothing can be dropped (${on && on.rowLabel}, ${on && on.vmenu} arrows)`);
    const cut = await cropped(page);
    ok(!cut.length, `${label}: nothing is cut off (${JSON.stringify(cut)})`);
    // The + with one way to add (no folder yet would be the case with no version): here A exists, so it is a menu.
    await page.evaluate(() => svTrialToggle('p_t1', false, true));
    await sleep(1500);
    const off1 = await look(page);
    ok(off1 && !off1.tabs && !off1.strip && !off1.list && off1.sw === 'false' && off1.h === off0.h && off1.rowLabel === off0.rowLabel && off1.rowClass === off0.rowClass,
      `${label}: switched off again, the card is the normal card exactly as before (${off0.h} vs ${off1 && off1.h}px, "${off0.rowLabel}" vs "${off1 && off1.rowLabel}")`);
    await page.close();

    // ---- a card switched on with no link: the + alone ----------------------------------------------------------
    vid.file_url = null; card.asset_url = ''; T.enabled = true; T.versions = []; T.calls = [];
    page = await open(w, h);
    page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    await sleep(600);
    const empty = await look(page);
    ok(empty && empty.tabs === '+' && !empty.list && !OLD.test(empty.text), `${label}: with no version yet the card shows the + alone (${empty && empty.tabs}, ${empty && empty.list} lists)`);
    await plus(page);
    await sleep(500);
    const first = await page.evaluate(() => { const i = document.querySelector('.cal-card[data-pid="p_t1"] .trl-link-input'); return i ? i.getAttribute('aria-label') : ''; });
    ok(/Version A/.test(first) && !(await menuItems(page)).length, `${label}: its + opens the paste field for Version A at once, no menu (${first})`);
    const input = await page.$('.cal-card[data-pid="p_t1"] .trl-link-input');
    if (input) { await input.fill(LINK('A')); await input.press('Enter'); }
    await sleep(1800);
    const after = await look(page);
    ok(T.versions.map((v) => v.letter).join('') === 'A' && after && after.tabs === 'A +' && !after.list, `${label}: the link pasted is Version A and the tabs read "A +" (${after && after.tabs})`);
    await page.close();

    // ---- item 3: the + has two choices; the Versions menu keeps only Drop ---------------------------------------
    vid.file_url = LINK('A'); card.asset_url = LINK('A'); T.versions = [T.row('A'), T.row('B'), T.row('C', undefined, { status: 'dropped' })]; T.calls = [];
    page = await open(w, h);
    page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .trl-tabs'), null, { timeout: 15000 }).catch(() => {});
    await page.evaluate(() => svTrialTab('p_t1', 'B'));
    await sleep(500);
    await press(page, '.trl-vmenu');
    await sleep(400);
    const vItems = await menuItems(page);
    ok(vItems.join('|') === 'Drop Version B|Bring back Version C', `${label}: the Versions menu keeps only Drop (and Bring back for a dropped version) (${JSON.stringify(vItems)})`);
    await page.evaluate(() => { try { _calCloseStatusMenu(); } catch (e) {} });
    await plus(page);
    await sleep(400);
    const aItems = await menuItems(page);
    const subs = await page.evaluate(() => [...document.querySelectorAll('.trl-add-pop .trl-add-sub')].map((e) => e.textContent.trim()));
    ok(aItems.join('|') === 'Paste a link|Every video in a Frame.io folder', `${label}: the + opens two choices, "Paste a link" and "Every video in a Frame.io folder" (${JSON.stringify(aItems)})`);
    ok(subs.length === 2 && /Version D/.test(subs[0]) && /each video in the folder/.test(subs[1]), `${label}: each choice says what it does in plain words (${JSON.stringify(subs)})`);
    const inView = await page.evaluate(() => { const m = document.querySelector('.trl-add-pop'); if (!m) return false; const r = m.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; });
    ok(inView, `${label}: the + menu is inside the window`);
    const stacked = await page.evaluate(() => [...document.querySelectorAll('.trl-add-pop .trl-add-item')].every((b) => { const t = b.querySelector('.trl-add-t').getBoundingClientRect(), u = b.querySelector('.trl-add-sub').getBoundingClientRect(); return u.top >= t.bottom - 1 && Math.abs(u.left - t.left) <= 1; }));
    ok(stacked, `${label}: each choice is its title with its explanation under it, not beside it`);
    await page.locator('.trl-add-pop [role=menuitem]', { hasText: 'Paste a link' }).click();
    await sleep(500);
    const paste = await page.evaluate(() => { const i = document.querySelector('.cal-card[data-pid="p_t1"] .trl-link-input'); return i ? i.getAttribute('aria-label') : ''; });
    ok(/Version D/.test(paste), `${label}: "Paste a link" opens the paste field for the next version (${paste})`);
    await page.keyboard.press('Escape');
    await sleep(400);
    await plus(page);
    await sleep(400);
    await page.locator('.trl-add-pop [role=menuitem]', { hasText: 'Every video in a Frame.io folder' }).click();
    await sleep(500);
    const box = await page.evaluate(() => { const o = document.getElementById('trlImportOverlay'); return o && o.classList.contains('open') ? (o.querySelector('h3') || {}).textContent : ''; });
    ok(/Frame\.io folder/.test(box || ''), `${label}: "Every video in a Frame.io folder" opens the folder box (${box})`);
    await page.evaluate(() => svTrialImportClose());

    // ---- with the list gone, another version's own thumbnail is set in the Thumbnail row, as on a normal card ------
    T.calls = []; E.S.upserts.length = 0;
    await page.evaluate(() => svTrialTab('p_t1', 'B'));
    await sleep(500);
    const thumbRow = () => page.evaluate(() => {
      const c = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((x) => x.offsetParent).pop();
      const own = c.querySelector('.cal-link-field[data-fld-wrap="thumbnail_url"]'), v = c.querySelector('.trl-thumb-view');
      return { own: !!own && own.getClientRects().length > 0, view: !!v && v.getClientRects().length > 0, label: v ? ((v.querySelector('.cal-link-label') || {}).textContent || '').trim() : '',
        h: v ? Math.round(v.getBoundingClientRect().height) : 0, say: v ? ((v.querySelector('.cal-link-edit') || { getAttribute: () => '' }).getAttribute('aria-label') || '') : '' };
    });
    const ownH = await page.evaluate(() => { svTrialTab('p_t1', 'A'); const c = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((x) => x.offsetParent).pop(); const r = c.querySelector('.cal-link-field[data-fld-wrap="thumbnail_url"]'); const h = r ? Math.round(r.getBoundingClientRect().height) : 0; svTrialTab('p_t1', 'B'); return h; });
    await sleep(500);
    const tr = await thumbRow();
    ok(!tr.own && tr.view && tr.label === 'Thumbnail' && tr.h === ownH && /Version B's own thumbnail/.test(tr.say), `${label}: on Version B the Thumbnail row is Version B's, in the same place and size (${JSON.stringify(tr)}, the card's ${ownH}px)`);
    await press(page, '.trl-thumb-view .trl-thumb-edit');
    await sleep(400);
    const tin = await page.$('.cal-card[data-pid="p_t1"] .trl-thumb-input');
    if (tin) { await tin.fill('https://e.example/version-b.jpg'); await tin.press('Enter'); }
    await sleep(1500);
    const tset = T.calls.filter((c) => c.action === 'version_fields_set');
    ok(tset.length === 1 && tset[0].letter === 'B' && tset[0].thumbnail_url === 'https://e.example/version-b.jpg' && !E.S.upserts.some((u) => u.post && 'thumbnail_url' in u.post),
      `${label}: its pencil saves Version B's own thumbnail only, never the card's (${JSON.stringify(tset.map((c) => [c.letter, c.thumbnail_url]))}; ${E.S.upserts.length} card saves)`);
    const tr2 = await thumbRow();
    ok(tr2.view && !(await page.$('.cal-card[data-pid="p_t1"] .trl-thumb-input')) && /Change Version B/.test(tr2.say), `${label}: the row is back, and its pencil now changes it (${tr2.say})`);
    await page.evaluate(() => svTrialTab('p_t1', 'A'));
    await sleep(500);
    const tr3 = await thumbRow();
    ok(tr3.own && !tr3.view, `${label}: back on Version A the Thumbnail row is the card's own (${JSON.stringify({ own: tr3.own, view: tr3.view })})`);
    ok(!errs.length, `${label}: no page errors (${errs.join(' | ')})`);
    await page.close();
  }
  await E.S.close();
  console.log(`\ntrial-minimal-card-browser: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
