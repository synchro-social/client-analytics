'use strict';
/*
 * Post it on a trial card, and Mark posted for several cards at once (OPEN_REPAIRS 743), in a real browser, fully
 * offline (the same harness and the same trial-reels rules as trial-step4-card-browser.js).
 *
 * The report (a social media manager's voice memos): approved trial reels sat in "Client Approval" and staff saw only
 * Approve, never Post it; there was no way to move many at once. Cause: a v2 trial card has no status pills of its own
 * (the version pills stop at Approved, Scheduled and Posted were "set on the card", and the card has no pills), and its
 * strip offered only Schedule, Start trial (behind its own switch) and the trial's later steps. Proves:
 *   - a v2 trial card with every version approved offers Post it in its dropdown, whatever Start trial's switch says;
 *   - a card with a version not approved shows it greyed, with the reason;
 *   - Post it asks first, then writes the card as Posted (one card write), its bars read Posted, and the versions stay;
 *   - select mode has Set status and Set days (owner, 2026-12-23): Posted marks the ready trial card and the normal card,
 *     holds back the trial card whose version is not approved (and says so), writes each card once, leaves select mode
 *     and can be undone; N/A, further along and empty parts stay; days go one after the other from a chosen day;
 *   - nothing scrolls sideways, no page errors.
 */
const path = require('path');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');

const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const CORS = { 'access-control-allow-origin': '*' };
(async () => {
  const L = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'logic.mjs'));
  const V = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'v2.mjs'));
  const S = await createEnv();
  const base = S.card('p_t1');
  const vid = S.deliv.find((d) => d.id === 'del_vid_1');
  const T0 = '2026-11-10T10:00:00.000Z';
  const iso = (days) => { const d = new Date(Date.now() + days * 86400000); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const okP = () => Object.assign(V.emptyPart(), { smm_ok_at: T0, kasper_ok_at: T0, client_ok_at: T0 });
  const T = { calls: [], by: {} };
  // p_t1: every version approved. p_t2: Version B's caption still waits on the SMM. p_r1: a normal approved card.
  const mkVersions = (pid, waitB) => ['A', 'B'].map((l) => {
    const v = { id: pid + l, letter: l, status: 'waiting', frame_url: 'https://f.io/fixture-post-' + pid + l.toLowerCase(), revision: 0, updated_at: T0, post_id: pid,
      thumbnail_url: null, caption: l === 'B' ? 'Version B words, fixture.' : null, cta: null, client_pass_at: null, trial_ends_at: null,
      parts: { video: okP(), thumbnail: okP(), caption: waitB && l === 'B' ? V.emptyPart() : okP() } };
    return v;
  });
  const fresh = () => {
    T.calls = []; T.by = {};
    for (const pid of ['p_t1', 'p_t2']) {
      const vs = mkVersions(pid, pid === 'p_t2');
      vs.forEach((v) => { v.status = V.statusFromParts(v, vs, { cardLetter: 'A' }); });
      T.by[pid] = { versions: vs, sw: { enabled: true, rules: 'v2', card_letter: 'A', scheduled_at: null, trial_closed_at: null, winner_letter: null } };
    }
    S.cards.length = 0;
    S.cards.push(base);
    for (const [id, order] of [['p_t2', 2], ['p_r1', 3]]) S.cards.push(Object.assign({}, base, { id, order_index: order, name: 'Fixture card ' + id, video_deliverable_id: null, graphic_deliverable_id: null, comments: [] }));
    for (const c of S.cards) Object.assign(c, { video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved', status: 'Approved', scheduled_date: iso(5),
      thumbnail_url: 'https://e.example/fixture-card-thumb.jpg', caption: 'The card caption, fixture.', asset_url: 'https://f.io/fixture-post-' + c.id + 'a', graphic_status_at: T0, video_status_at: T0, caption_status_at: T0 });
    vid.file_url = 'https://f.io/fixture-post-p_t1a';
    S.upserts.length = 0;
  };
  const cardOf = (pid) => S.cards.find((c) => c.id === pid);
  const cardF = (pid) => ({ thumbnail_url: cardOf(pid).thumbnail_url, caption: cardOf(pid).caption, cta: null });
  const mainLink = (pid) => String(pid === 'p_t1' ? vid.file_url : cardOf(pid).asset_url || '');

  await S.ctx.route('**/rest/v1/syncview_runtime_flags*', (route) => {
    const u = new URL(route.request().url());
    const raw = u.searchParams.get('key') || '';
    const keys = /^in\.\(/.test(raw) ? raw.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') : [raw.replace(/^eq\./, '')];
    // trial_versions_v2_start is NOT listed: Start trial is off, as it is for every client but the test one.
    const rows = keys.filter((k) => k !== 'client_comment_gateway_enabled' && k !== 'calendar_card_write_clients').map((k) => ({ key: k,
      value: k === 'trial_reels_switch_staff' ? { all: true } : ['trial_reels_pages', 'trial_versions_v2'].includes(k) ? { clients: ['fixtureclient'] }
        : k === 'prod_authority' ? { ...S.authority } : /_clients$/.test(k) ? { clients: ['fixtureclient'] } : { enabled: false } }));
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(rows) });
  });
  await S.ctx.route('**/functions/v1/trial-reels', async (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const b = JSON.parse(r.postData() || '{}');
    T.calls.push(b);
    const reply = (obj, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(obj) });
    const shapeOf = (pid) => {
      const t = T.by[pid], vs = t.versions;
      const current = Object.fromEntries(vs.map((v) => [v.letter, V.currentValues(v, vs, { card: cardF(pid), cardLetter: 'A', mainLink: mainLink(pid) })]));
      const base0 = L.readShape(vs, { client: false, mainLink: mainLink(pid), cardStatus: null, card: cardF(pid) });
      const out = V.readShapeV2(base0, vs, { client: false, cardLetter: 'A', card: cardF(pid), mainLink: mainLink(pid) });
      return Object.assign({ enabled: true, winner_letter: null }, out, { scheduled: V.isScheduled(t.sw, cardOf(pid)), gate: V.gate(vs, { cardLetter: 'A', current }),
        scheduled_at: t.sw.scheduled_at, trial_closed: !!t.sw.trial_closed_at, start_on: false });
    };
    if (b.action === 'list') return reply({ ok: true, cards: Object.fromEntries(['p_t1', 'p_t2'].filter(id => T.by[id]).map(id => [id, shapeOf(id)])) });
    if (b.action === 'read') return reply(Object.assign({ ok: true }, T.by[b.post_id] ? shapeOf(b.post_id) : { enabled: false }));
    if (b.action === 'version_status_set' && b.all === true) {
      const t = T.by[b.post_id], vs = t.versions, now = new Date().toISOString();
      for (const v of vs) {
        const rr = V.statusPatchV2(vs, { letter: v.letter, status: b.status, part: null, card: Object.assign({ video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved' }, cardF(b.post_id)), cardLetter: 'A', mainLink: mainLink(b.post_id), needsClient: true }, now);
        if (rr.patch) Object.assign(v, rr.patch);
      }
      return reply(Object.assign({ ok: true, changed: vs.map((v) => v.letter) }, shapeOf(b.post_id)));
    }
    return reply({ ok: false, error: 'unknown_action' }, 400);
  });
  const PNG1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await S.ctx.route('https://e.example/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', headers: CORS, body: PNG1 }));

  const open = async (w, h) => {
    const page = await S.newPage();
    await page.setViewportSize({ width: w, height: h });
    await S.openCalendar(page);
    if (w < 600) { await page.getByText(cardOf('p_t1').name).first().click(); await sleep(1000); }
    await sleep(1800);
    return page;
  };
  // The Video row's dropdown: its lines, and whether each can be pressed (a greyed one says why).
  const menuRead = async (page, pid) => {
    await page.evaluate(() => { try { _calCloseStatusMenu(); } catch (e) {} });
    const has = await page.evaluate((p) => { const b = [...document.querySelectorAll('.cal-card[data-pid="' + p + '"] .trl-menu-btn')].filter((x) => x.getClientRects().length).pop(); if (!b) return false; b.scrollIntoView({ block: 'center' }); return true; }, pid);
    if (!has) return [];
    await sleep(250);
    await page.evaluate((p) => { const b = [...document.querySelectorAll('.cal-card[data-pid="' + p + '"] .trl-menu-btn')].filter((x) => x.getClientRects().length).pop(); if (b) b.click(); }, pid);
    await sleep(350);
    return page.evaluate(() => [...document.querySelectorAll('.trl-dd .trl-dd-i')].map((b) => ({ t: b.textContent.trim(), on: !b.disabled, say: b.getAttribute('aria-label') || '' })));
  };
  const bars = (page, pid) => page.evaluate((p) => [...document.querySelectorAll('.cal-card[data-pid="' + p + '"] .trl-parts .cal-fld-substatus-label')].map((x) => x.textContent.trim()).join(), pid);
  const errs = [];

  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const label = w + 'px';
    fresh();
    const page = await open(w, h);
    page.on('pageerror', (e) => errs.push(label + ': ' + String(e && e.message || e)));
    await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .trl-tabs'), null, { timeout: 15000 }).catch(() => {});

    ok(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)) && !!(await page.$('.cal-card[data-pid="p_t1"] .trl-menu-btn')) && !!(await page.$('.cal-card[data-pid="p_t1"] .trl-setall')), `${label}: the Video row has the dropdown, Set all stands over the bars, and nothing scrolls sideways`);

    // 1. p_t2 (a version not approved): Post it is there, greyed, with the reason.
    let r;
    if (w > 600) {
      r = await menuRead(page, 'p_t2');
      const held = r.find((b) => b.t === 'Post it');
      ok(held && !held.on && /Version B's caption/.test(held.say), `${label}: a card with a version not approved shows Post it greyed, with the reason (${JSON.stringify(held || r)})`);
      await page.evaluate(() => { try { _calCloseStatusMenu(); } catch (e) {} });
    }

    // 2. p_t1 (every version approved), Start trial switched off: Post it is offered and on.
    r = await menuRead(page, 'p_t1');
    const go = r.find((b) => b.t === 'Post it');
    ok(!r.some((b) => b.t === 'Start trial'), `${label}: Start trial is not offered (its switch is off), as for every client but the test one`);
    ok(go && go.on, `${label}: with every version approved, Post it is offered and on (${r.map((b) => b.t + (b.on ? '' : '(off)')).join(', ')})`);

    // 3. Post it asks first, then writes the card as Posted, once.
    const n0 = S.upserts.length;
    await page.locator('.trl-dd .trl-dd-i', { hasText: /^Post it$/ }).last().click();
    await page.waitForSelector('#confirmOverlay.active', { timeout: 5000 }).catch(() => {});
    const askTitle = await page.evaluate(() => (document.getElementById('confirmTitle') || {}).textContent || '');
    ok(askTitle === 'Mark this post as Posted?' && S.upserts.length === n0, `${label}: Post it asks first, nothing written yet ("${askTitle}")`);
    await page.click('#confirmYes');
    await sleep(2500);
    const writes = S.upserts.slice(n0).filter((u) => u.post && u.post.id === 'p_t1');
    ok(writes.length >= 1 && writes.every((u) => u.post.video_status === 'Posted' && u.post.caption_status === 'Posted' && u.post.graphic_status === 'Posted'),
      `${label}: confirming writes the card with video, thumbnail and caption Posted (${writes.length} write${writes.length === 1 ? '' : 's'}: ${writes.map((u) => u.post.video_status).join(',')})`);
    await page.evaluate(() => { try { _calCloseStatusMenu(); } catch (e) {} });
    ok(await bars(page, 'p_t1') === 'Posted,Posted,Posted', `${label}: the three bars read Posted (${await bars(page, 'p_t1')})`);
    r = await menuRead(page, 'p_t1');
    ok(r.length && !r.some((b) => b.t === 'Post it'), `${label}: a Posted card no longer offers Post it`);
    ok(T.by.p_t1.versions.every((v) => v.status === 'approved'), `${label}: the versions stay as they were (${T.by.p_t1.versions.map((v) => v.status).join(',')})`);
    await page.evaluate(() => { try { _calCloseStatusMenu(); } catch (e) {} });
    await page.close();
  }

  // 4. Several cards at once, in select mode (1440 wide).
  {
    fresh();
    let page = await open(1440, 900);
    page.on('pageerror', (e) => errs.push('bulk: ' + String(e && e.message || e)));
    await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .trl-tabs'), null, { timeout: 15000 }).catch(() => {});
    await page.click('.cal-toolbar .cal-kebab');
    await page.click('.cal-kebab-item[data-select-action="archive"]');
    await sleep(500);
    const off = await page.evaluate(() => [...document.querySelectorAll('#calSelectBar .pick-btn')].map((b) => b.textContent + ':' + b.disabled).join('|'));
    ok(off === 'Set status:true|Set days:true', `bulk: select mode has Set status and Set days, off while nothing is selected (${off})`);
    const pick = async (pids) => { for (const pid of pids) { await page.locator('.cal-card[data-pid="' + pid + '"]').first().click({ position: { x: 20, y: 20 } }); await sleep(250); } };
    const again = async (pids) => { await page.click('.cal-toolbar .cal-kebab'); await page.click('.cal-kebab-item[data-select-action="archive"]'); await sleep(300); await pick(pids); };
    const toast = () => page.evaluate(() => (document.querySelector('.sv-toast') || {}).innerText || '');
    const upsFrom = (n) => S.upserts.slice(n).filter((u) => u.post);
    await pick(['p_t1', 'p_t2', 'p_r1']);
    const sel = await page.evaluate(() => document.getElementById('calSelectCount').textContent);
    ok(sel === '3 selected', `bulk: three cards are selected (${sel})`);
    let n0 = S.upserts.length;
    await page.click('[data-pick="status"]');
    const menu = await page.evaluate(() => [...document.querySelectorAll('.pick-menu button')].map((b) => b.textContent + (b.disabled ? '(off)' : '')).join('|') + ' / ' + document.querySelector('.pick-note').textContent);
    ok(/^Kasper Approval\(off\)\|\w+ Approval\(off\)\|Approved\(off\)\|Scheduled\|Posted \/ Sets all 3 at once\. Undo stays for 10 seconds\.$/.test(menu), `bulk: approved cards can only go on, and the menu says what it does (${menu})`);
    ok(S.upserts.length === n0, 'bulk: opening the menu writes nothing');
    await page.click('.pick-menu .cal-fld-status-posted');
    const t = await toast();
    ok(/^2 cards set to Posted\./.test(t) && /Not changed: 1 trial card/.test(t) && /Undo/.test(t), `bulk: it names two cards, the one held back, and offers Undo (${t.replace(/\n/g, ' ')})`);
    await sleep(3000);
    const w = upsFrom(n0).map((u) => u.post.id + ':' + u.post.video_status);
    ok(w.includes('p_t1:Posted') && w.includes('p_r1:undefined') && !w.some((x) => /^p_t2/.test(x)), `bulk: the ready trial card and the normal card are written Posted; the held card is not (${w.join(', ')}; p_r1 has no linked video or graphic, so only its caption moves)`);
    ok(cardOf('p_r1').caption_status === 'Posted', 'bulk: the normal card caption is Posted');
    ok(cardOf('p_t2').video_status === 'Approved', 'bulk: the held card stays Approved');
    ok(!(await page.evaluate(() => !!document.getElementById('calSelectBar'))), 'bulk: select mode ends after the move');
    ok(await bars(page, 'p_t1') === 'Posted,Posted,Posted', 'bulk: the trial card reads Posted');
    ok(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), 'bulk: the page never scrolls sideways');
    await page.click('.sv-toast .sv-toast-action');
    await sleep(3000);
    ok(cardOf('p_t1').video_status === 'Approved' && cardOf('p_t1').caption_status === 'Approved' && cardOf('p_r1').caption_status === 'Approved' && await bars(page, 'p_t1') === 'Approved,Approved,Approved',
      `bulk: Undo puts both cards back, on the page and in the saved card (${cardOf('p_t1').video_status}, ${cardOf('p_r1').caption_status})`);
    ok(/Undone\./.test(await toast()), 'bulk: and says so');

    // N/A stays N/A, a part that is further along stays, and an empty part is not sent for review.
    fresh();
    Object.assign(cardOf('p_t1'), { video_status: 'Approved', graphic_status: 'N/A', caption_status: 'In Progress' });
    delete T.by.p_t1;
    Object.assign(cardOf('p_r1'), { caption_status: 'In Progress', caption: '' });
    await page.close();
    page = await open(1440, 900);
    page.on('pageerror', (e) => errs.push('bulk: ' + String(e && e.message || e)));
    await page.waitForSelector('.cal-card[data-pid="p_t1"]');
    await again(['p_t1', 'p_r1']);
    n0 = S.upserts.length;
    await page.click('[data-pick="status"]');
    await page.click('.pick-menu .cal-fld-status-client-approval');
    await sleep(2500);
    const c1 = cardOf('p_t1');
    ok(c1.caption_status === 'Client Approval' && c1.video_status === 'Approved' && c1.graphic_status === 'N/A', `bulk: only the part that was behind moves (${c1.video_status}, ${c1.graphic_status}, ${c1.caption_status})`);
    ok(cardOf('p_r1').caption_status === 'In Progress' && /1 with nothing to review yet/.test(await toast()), `bulk: a card with an empty caption is not sent to the client, and it says so (${(await toast()).replace(/\n/g, ' ')})`);

    // Set days: one after the other in the order on screen, from a first day that can be changed.
    await again(['p_t1', 'p_t2', 'p_r1']);
    n0 = S.upserts.length;
    const was = ['p_t1', 'p_t2', 'p_r1'].map((id) => cardOf(id).scheduled_date);
    await page.click('[data-pick="days"]');
    await page.click('#pickFirstBtn');
    await page.waitForSelector('.dp-popup .dp-day');
    ok(await page.evaluate(() => !!document.querySelector('.pick-menu')), 'days: the calendar opens over the menu, which stays');
    // The last day of the month that no picked card is on already: a card that stays put is not counted as moved (red on 26 Dec 2026).
    const day = await page.evaluate((taken) => { const d = [...document.querySelectorAll('.dp-popup .dp-day:not(.is-out)')].filter((x) => !taken.includes(x.getAttribute('data-dp-day'))).pop(); d.click(); return d.getAttribute('data-dp-day'); }, was.map((x) => String(x).slice(0, 10)));
    await sleep(300);
    const rows = await page.evaluate(() => [...document.querySelectorAll('.pick-row')].map((b) => b.innerText.replace(/\s+/g, ' ')));
    ok(rows.length === 5 && /^Every day .+ to .+/.test(rows[0]) && /^All on that day (?!.* to )/.test(rows[4]), `days: five ways, each saying the days it gives (${rows.join(' | ')})`);
    ok(S.upserts.length === n0, 'days: picking the first day writes nothing');
    const order = await page.evaluate(() => [...document.querySelectorAll('#calStrip .cal-card[data-pid]')].map((c) => c.dataset.pid).filter((id) => /^p_(t1|t2|r1)$/.test(id)));
    await page.click('.pick-row >> nth=2');
    await sleep(3000);
    const plus = (iso0, n) => { const d = new Date(iso0 + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const got = order.map((id) => String(cardOf(id).scheduled_date).slice(0, 10));
    ok(got.join() === [day, plus(day, 2), plus(day, 4)].join(), `days: every other day from the picked day, in the order on screen (${got.join()})`);
    ok(/^3 cards moved: /.test(await toast()), `days: the page says where they went (${(await toast()).replace(/\n/g, ' ')})`);
    await page.click('.sv-toast .sv-toast-action');
    await sleep(3000);
    ok(['p_t1', 'p_t2', 'p_r1'].every((id, i) => String(cardOf(id).scheduled_date).slice(0, 10) === was[i]), 'days: Undo puts every card back on its day');
    await page.close();
  }
  // 5. Set all (Juan, 23 and 25 Nov 2026): a visible control over the bars sets one status on every version, in one request,
  //    and the same menu holds the card's own steps; where Schedule is greyed the dropdown offers Approve all versions.
  {
    fresh();
    const page = await open(1440, 900);
    page.on('pageerror', (e) => errs.push('setall: ' + String(e && e.message || e)));
    await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t2"] .trl-tabs'), null, { timeout: 15000 }).catch(() => {});
    const r = await menuRead(page, 'p_t2');
    ok(r.some((b) => b.t === 'Approve all versions' && b.on), 'set all: where Schedule is greyed for an unapproved version the dropdown offers Approve all versions (' + r.map((b) => b.t + (b.on ? '' : '(off)')).join(', ') + ')');
    await page.evaluate(() => { try { _calCloseStatusMenu(); } catch (e) {} });
    await page.click('.cal-card[data-pid="p_t2"] .trl-setall');
    await sleep(400);
    const items = await page.$$eval('.cal-fld-status-menu .cal-fld-status-item', (ns) => ns.map((n) => (n.querySelector('.trl-sbtn-t') || n).textContent.trim()));
    ok(JSON.stringify(items.slice(0, 6)) === JSON.stringify(['In Progress', 'For SMM Approval', 'Kasper Approval', 'fixtureclient Approval', 'Tweaks Needed', 'Approved']), 'set all: the menu lists every version status (' + items.join(', ') + ')');
    ok(JSON.stringify(items.slice(6)) === JSON.stringify(['Scheduled', 'On trial', 'Posted']) || JSON.stringify(items.slice(6)) === JSON.stringify(['Scheduled', 'Posted']), 'set all: and the card steps Scheduled, On trial, Posted below it (' + items.slice(6).join(', ') + ')');
    const off = await page.$$eval('.cal-fld-status-menu .trl-sbtn', (ns) => ns.filter((n) => n.disabled).map((n) => n.querySelector('.trl-sbtn-t').textContent.trim()));
    ok(off.includes('Scheduled') && off.includes('Posted'), 'set all: the card steps are greyed while a version is not approved (' + off.join(', ') + ')');
    await page.click('.cal-fld-status-menu .cal-fld-status-item.cal-fld-status-approved');
    await sleep(1500);
    const sent = T.calls.filter((c) => c.action === 'version_status_set');
    ok(sent.length === 1 && sent[0].all === true && sent[0].status === 'Approved' && sent[0].post_id === 'p_t2', 'set all: one request names all: true and Approved, not one per part (' + sent.length + ')');
    ok(T.by.p_t2.versions.every((v) => v.status === 'approved'), 'set all: every version of the card reads approved (' + T.by.p_t2.versions.map((v) => v.status).join(',') + ')');
    const r2 = await menuRead(page, 'p_t2');
    ok(r2.some((b) => b.t === 'Post it' && b.on) && !r2.some((b) => b.t === 'Approve all versions'), 'set all: Post it is on and Approve all versions is gone now that every version is approved');
    await page.close();
  }
  // 5b. Approve all asks first when the client has an open change (22 Dec 2026: it closed one sent a minute before, and counted it as
  //     the client's OK). Without one it asks nothing (5, above).
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const label = 'approve all over a client change ' + w + 'px';
    fresh();
    const vs = T.by.p_t2.versions, at = new Date(Date.now() - 60000).toISOString();
    const ctx = { cardLetter: 'A', card: cardF('p_t2'), mainLink: mainLink('p_t2') };
    Object.assign(vs[0], V.statusPatchV2(vs, { letter: 'A', status: 'Tweaks Needed', part: 'video', by: 'client', ...ctx }, at).patch);
    vs[0].parts.video.change.note = 'Please cut the first two seconds.';
    Object.assign(vs[1], V.statusPatchV2(vs, { letter: 'B', status: 'For SMM Approval', part: 'video', ...ctx }, at).patch || {});
    const page = await open(w, h);
    page.on('pageerror', (e) => errs.push(label + ': ' + String(e && e.message || e)));
    await page.waitForFunction(() => typeof svTrialSetAllPick === 'function' && !!_trlPost('p_t2') && !!_trlShape(_trlPost('p_t2')), null, { timeout: 15000 });
    const press = () => page.evaluate(() => { svTrialSetAllPick('p_t2', 'Approved'); });
    const box = () => page.evaluate(() => { const o = document.getElementById('confirmOverlay'); return !o.classList.contains('active') ? null
      : { t: document.getElementById('confirmTitle').textContent, m: document.getElementById('confirmMsg').textContent, b: [...o.querySelectorAll('button')].filter((x) => x.getClientRects().length).map((x) => x.textContent.trim()) }; });
    const sent = () => T.calls.filter((c) => c.action === 'version_status_set').length;
    await press(); await sleep(300);
    const q = await box();
    ok(q && q.t === 'Approve every version?' && q.b.join('|') === 'Keep waiting|Approve all anyway', label + ': it asks (' + JSON.stringify(q) + ')');
    ok(q && q.m === 'The client asked for a change on Version A\'s video 1 minute ago: "Please cut the first two seconds." Approving closes it and counts as their OK. Nobody has approved Version B\'s video yet.', label + ': in the client\'s words, and names the video nobody approved');
    ok(!sent(), label + ': nothing is sent yet');
    if (process.env.TRIALS_SHOTS) await page.screenshot({ path: process.env.TRIALS_SHOTS + '/approve-all-asks-' + w + '.png' });
    await page.click('#confirmOverlay button:has-text("Keep waiting")'); await sleep(300);
    ok(!(await box()) && !sent() && !!vs[0].parts.video.change, label + ': Keep waiting changes nothing');
    await press(); await sleep(300);
    await page.click('#confirmYes'); await sleep(1200);
    ok(sent() === 1 && T.by.p_t2.versions.every((v) => v.status === 'approved'), label + ': Approve all anyway approves them, once');
    await page.close();
  }
  // 6. A version out on trial reads "Trial" in a colour of its own where its parts read Approved (Juan, 25 Nov 2026).
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const label = 'trial pill ' + w + 'px';
    fresh();
    T.by.p_t1.versions.forEach((v) => { v.status = 'on trial'; });
    T.by.p_t1.sw.scheduled_at = new Date().toISOString();
    const page = await open(w, h);
    page.on('pageerror', (e) => errs.push(label + ': ' + String(e && e.message || e)));
    await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .trl-parts'), null, { timeout: 15000 }).catch(() => {});
    const pills = await page.evaluate(() => [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-parts .cal-fld-substatus-trigger')].map((b) => ({
      t: (b.querySelector('.cal-fld-substatus-label') || {}).textContent, cls: /cal-fld-status-on-trial/.test(b.className), bg: getComputedStyle(b).backgroundColor })));
    ok(pills.length === 3 && pills.every((x) => x.t === 'Trial' && x.cls), label + ': the three part pills of a version on trial read Trial (' + JSON.stringify(pills.map((x) => x.t)) + ')');
    const ap = await page.evaluate(() => { const d = document.createElement('button'); d.className = 'cal-fld-substatus-trigger cal-fld-status-approved'; document.body.appendChild(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c; });
    ok(pills.length === 3 && pills.every((x) => x.bg !== ap && x.bg !== 'rgba(0, 0, 0, 0)'), label + ': in a colour of its own, not the Approved green (' + (pills[0] && pills[0].bg) + ' vs ' + ap + ')');
    await page.close();
  }
  // 7. A trial ended without a winner (Juan, 26 Nov 2026): the versions read "no clear winner", their part pills still read
  // what the parts say (Approved), are not Trial coloured, and can still be opened to change the status. On trial too.
  for (const life of ['no clear winner', 'on trial']) {
    const label = 'part pills of a version that is ' + life;
    fresh();
    T.by.p_t1.versions.forEach((v) => { v.status = life; });
    if (life === 'no clear winner') T.by.p_t1.sw.trial_closed_at = new Date().toISOString();
    else T.by.p_t1.sw.scheduled_at = new Date().toISOString();
    const page = await open(1440, 900);
    page.on('pageerror', (e) => errs.push(label + ': ' + String(e && e.message || e)));
    // An ended trial is an ordinary card (Dec 2026): the card's own pills stand and no version pills are drawn.
    const sel = life === 'no clear winner' ? '.cal-card[data-pid="p_t1"] .cal-card-status-row .cal-fld-substatus-trigger' : '.cal-card[data-pid="p_t1"] .trl-parts .cal-fld-substatus-trigger';
    await page.waitForFunction((q) => !!document.querySelector(q), sel, { timeout: 15000 }).catch(() => {});
    const pills = await page.evaluate((q) => [...document.querySelectorAll(q)].map((b) => ({
      t: (b.querySelector('.cal-fld-substatus-label') || {}).textContent, off: b.disabled, trial: /cal-fld-status-on-trial/.test(b.className) })), sel);
    if (life === 'no clear winner') { ok(pills.length >= 1 && pills.every((x) => !x.off && !x.trial), label + ': the card\'s own pills stand and can be opened (' + pills.length + ')'); await page.close(); continue; }
    ok(pills.length === 3 && pills.every((x) => !x.off), label + ': the three pills can be opened (' + JSON.stringify(pills.map((x) => x.off)) + ')');
    ok(pills.every((x) => (life === 'on trial' ? x.t === 'Trial' : x.t === 'Approved' && !x.trial)), label + ': read ' + (life === 'on trial' ? 'Trial' : 'Approved, not Trial') + ' (' + JSON.stringify(pills.map((x) => x.t)) + ')');
    await page.close();
  }
  ok(!errs.length, 'no page errors (' + errs.slice(0, 3).join(' | ') + ')');
  await S.close();
  console.log(`\ntrial-post-it-browser: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
