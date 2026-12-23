'use strict';
/*
 * The Ping Kasper button on a trial version card (OPEN_REPAIRS 738; the owner, 20 Nov 2026: "we need to be able to ping
 * Kasper when he's waiting for his review, when it's a trial. I think this option disappeared."). IN A REAL BROWSER,
 * fully offline, on the shared fixture (a fictional client and card); trial-reels is answered by its own rules
 * (test/helpers/trialcheck-lib.js). The Slack step is answered here and nothing leaves this machine: every request to
 * the automation host is caught, counted and answered.
 *
 * At 1440 and 390:
 *   P1. a v2 trial card whose own status is In Progress, Version A waiting on Kasper, Version B not: the button is on
 *       Version A's pills that read Kasper Approval, as on a normal card. Before, a trial card had no button at all.
 *   P2. with Version B on screen (nothing of B's waits on him) the ping is still at hand: a line of the dropdown on the
 *       Video row, because a version waits on him.
 *   P3. no version waits on him (A with the SMM): no button. A dropped version at Kasper Approval does not count.
 *   P4. pressing it asks first, then sends ONE message that names the card and the version that waits and links
 *       Kasper's review tab; the marker is asked of trial-reels (kasper_ping) and never written to the card's own
 *       columns; the button reads Sent, and still does after a reload.
 *   P5. Kasper's Review tab sorts the card into its Urgent section while the ping is live (asked of the functions
 *       his tab sorts with, on the card as this browser holds it).
 *   P6. once he has answered what the ping was for, the marker is spent: a version that reaches him later is a new ask
 *       (the button is live again, his Urgent section no longer holds the card).
 *   P7. the marker cannot be saved (a function from before it): the message still goes out once and the page says the
 *       Sent state may not last.
 *   P8. a normal card (the trial off) is as it was: the button on its pill at Kasper Approval and nowhere else; the
 *       marker goes to the card's own columns; no button at For SMM Approval.
 *   P9. Kasper answered while the card stood open here: nothing is sent, and the version's letter says where it is now.
 *   - no sideways scroll, no page errors. TRIAL_TABS_ENGINE=webkit runs it in WebKit.
 */
const L = require('./helpers/trialcheck-lib');
const ENGINE = String(process.env.TRIAL_TABS_ENGINE || 'chromium').trim();
const SHOTS = process.env.TRIAL_PING_SHOTS || '';

let passed = 0;
const failures = [];
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const T0 = new Date(Date.now() - 3600000).toISOString();

(async () => {
  let E;
  try { E = await L.staffEnv({ engine: ENGINE, flags: { kasper_urgent_ping_enabled: { enabled: true } } }); } catch (e) {
    if (ENGINE === 'chromium' || process.env.TRIAL_TABS_REQUIRE_WEBKIT === '1') { console.error('FAIL  ' + ENGINE + ' could not start: ' + (e && e.message)); process.exit(1); }
    console.log('trial-kasper-ping-browser: ' + ENGINE + ' is not installed here; skipped'); process.exit(0);
  }
  console.log('engine: ' + ENGINE);
  const { S, M, R, card } = E;
  const P = (...st) => Object.assign(R.V.emptyPart(), st.includes('held') ? { held: true } : {}, st.includes('smm') ? { smm_ok_at: T0 } : {}, st.includes('kasper') ? { kasper_ok_at: T0 } : {});
  const all = (...st) => ({ video: P(...st), thumbnail: P(...st), caption: P(...st) });
  // Version B carries its own thumbnail and caption, so its three parts are its own.
  const own = (l) => ({ thumbnail_url: 'https://e.example/fixture-ping-' + l.toLowerCase() + '.jpg', caption: 'Version ' + l + ' words, fixture.' });

  // The Slack step: caught here, never sent on. Anything else to that host is counted as a leak.
  const slack = [];
  let leaks = 0;
  await S.ctx.route('https://synchrosocial.app.n8n.cloud/**', (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: L.CORS, body: '' });
    if (!/\/webhook\/send-urgent-kasper-slack$/.test(new URL(r.url()).pathname)) leaks++;
    let b = {}; try { b = JSON.parse(r.postData() || '{}'); } catch (e) {}
    slack.push(b);
    return route.fulfill({ status: 200, contentType: 'application/json', headers: L.CORS, body: JSON.stringify({ ok: true, posted: true }) });
  });

  const reset = (versions) => {
    M.enabled = true; M.noPing = false; M.calls = []; M.sw.kasper_ping = null; M.sw.winner_letter = null; M.sw.scheduled_at = null;
    M.versions = versions;
    Object.assign(card, { status: 'In Progress', video_status: 'In Progress', graphic_status: 'In Progress', caption_status: 'In Progress',
      kasper_urgent_pinged_at: '', kasper_urgent_status_at: '', kasper_urgent_comp: '', kasper_urgent_by: '' });
    slack.length = 0; S.upserts.length = 0;
  };
  // The card as a person has it open: at 390 the grid card is opened first.
  const openCard = async (w, h) => {
    const page = await E.open(w, h);
    if (w < 600) { const c = (await page.$$('.cal-card[data-pid="p_t1"]')).pop(); if (c) { await c.click(); await L.sleep(1200); } }
    await page.waitForFunction(() => [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .cal-card-status-row')].some((r) => r.offsetParent), null, { timeout: 15000 }).catch(() => {});
    await L.sleep(700);
    return page;
  };
  const view = (page) => page.evaluate(() => {
    const c = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((x) => x.offsetParent).pop();
    if (!c) return null;
    const vis = (el) => !!(el && el.getClientRects().length);
    const btns = [...c.querySelectorAll('.cal-urgent-btn[data-urgent-kind="kasper"]')].filter(vis).map((b) => {
      const wrap = b.closest('.cal-fld-substatus-wrap'), r = b.getBoundingClientRect(), cr = c.getBoundingClientRect();
      return { text: b.textContent.trim(), sent: b.dataset.urgentSent === '1', disabled: b.disabled, title: b.dataset.tip,
        onPill: wrap ? (wrap.querySelector('.cal-fld-substatus-label') || {}).textContent || '' : '', part: wrap ? wrap.dataset.part || wrap.dataset.substatusComp || '' : '',
        inside: r.left >= cr.left - 1 && r.right <= cr.right + 1 };
    });
    return { btns, trial: !!c.querySelector('.trl-v2'), anyUrgent: [...c.querySelectorAll('.cal-urgent-btn')].filter(vis).length,
      pills: [...c.querySelectorAll('.cal-card-status-row .cal-fld-substatus-label')].filter(vis).map((x) => x.textContent.trim()),
      wide: document.documentElement.scrollWidth > window.innerWidth + 1 };
  });
  const tab = async (page, l) => { await page.evaluate((x) => svTrialTab('p_t1', x), l); await L.sleep(600); };
  const press = async (page) => {
    const b = (await page.evaluateHandle(() => { const c = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((x) => x.offsetParent).pop(); return c ? [...c.querySelectorAll('.cal-urgent-btn[data-urgent-kind="kasper"]')].find((x) => x.getClientRects().length) || null : null; })).asElement();
    if (!b) return false;
    await b.click(); await L.sleep(500);
    return true;
  };
  // With another version on screen the ping is a line of the dropdown on the Video row.
  const line = async (page) => {
    await page.evaluate(() => [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((x) => x.offsetParent).pop().querySelector('.trl-menu-btn').click());
    await L.sleep(400);
    return page.locator('.trl-dd .trl-dd-i', { hasText: 'Kasper' });
  };
  const shot = async (page, name, w) => { if (!SHOTS) return; const c = (await page.$$('.cal-card[data-pid="p_t1"]')).pop(); if (c) await c.screenshot({ path: require('path').join(SHOTS, 'ping-' + ENGINE + '-' + name + '-' + w + '.png') }).catch(() => {}); };
  const confirmYes = async (page) => { const y = await page.$('#confirmYes'); if (y) await y.click(); await L.sleep(2200); };
  const dismiss = async (page) => { const on = await page.evaluate(() => { const o = document.getElementById('confirmOverlay'); return !!(o && o.classList.contains('active')); }); if (on) { const y = await page.$('#confirmYes'); if (y) await y.click(); await L.sleep(400); } };
  // Kasper's Review tab sorts its cards with these same functions (305 _kasperPartitionItems over the cards a part of
  // which he can see, 190 _calCompKasperVisible); asked here of the card as this browser holds it.
  const kasperUrgent = (page) => page.evaluate(() => {
    const posts = calState.posts || [];
    const post = posts.find((p) => p.id === 'p_t1') || null;
    let part = null;
    try { const items = posts.filter((p) => _calComponentsFor(p).some((c) => _calCompKasperVisible(p, c))).map((p) => ({ post: p })); part = _kasperPartitionItems(items); } catch (e) { part = { error: String(e && e.message || e) }; }
    const ids = (list) => (list || []).map((it) => it.post.id);
    let tag = ''; try { tag = _kasperUrgentTagHtml(post).replace(/<[^>]+>/g, ''); } catch (e) { tag = ''; }
    return { held: !!post, active: post ? _calKasperUrgentActive(post) : null, stamp: post ? _calKasperUrgentStamp(post) : null, tag,
      urgent: part && !part.error ? ids(part.urgent) : null, waiting: part && !part.error ? ids(part.waiting) : null, error: part && part.error || '' };
  });

  try {
    for (const [w, h, label] of [[1440, 900, 'desktop'], [390, 844, 'phone']]) {
      // ── P1, P2: Version A waits on Kasper, the card's own status does not say so ──
      reset([M.row('A', L.LINK('A'), { parts: all('smm') }), M.row('B', L.LINK('B'), Object.assign(own('B'), { parts: all('held') }))]);
      let page = await openCard(w, h);
      let V = await view(page);
      await shot(page, 'p1-version-a', w);
      ok(V && V.trial && card.video_status !== 'Kasper Approval', `${label} P1: a trial card whose own status is "${card.video_status}", Version A's pills read ${V && V.pills.join(', ')}`);
      ok(V && V.btns.length === 3 && V.btns.every((b) => b.onPill === 'Kasper Approval' && !b.sent && !b.disabled && b.inside),
        `${label} P1: the Ping Kasper button is on each of Version A's pills at Kasper Approval (${V && JSON.stringify(V.btns.map((b) => b.part + ':' + b.text))})`);
      ok(V && V.btns.length > 0 && /Kasper/.test(V.btns[0].title), `${label} P1: the button says what it does ("${V && V.btns[0] && V.btns[0].title}")`);
      await tab(page, 'B');
      V = await view(page);
      await shot(page, 'p2-version-b', w);
      ok(V && V.pills.every((x) => x === 'In Progress') && V.btns.length === 0, `${label} P2: with Version B on screen (${V && V.pills.join(', ')}) no pill has the button`);
      let ask = await line(page);
      const asks = async () => (await ask.innerText()).trim();   // Safari ends a button's text with a line break
      ok(await asks() === 'Ping Kasper about Version A' && await ask.isEnabled(), `${label} P2: and the dropdown offers it, for the version that waits ("${await asks()}")`);
      ok(V && !V.wide, `${label} P1-P2: the page does not scroll sideways`);

      // ── P4: the ping itself, from Version B's tab (the dropdown's line) ──
      await ask.click(); await L.sleep(500);
      let seen = await L.seen(page);
      ok(seen.modal && /Ping Kasper/.test(seen.modal.title) && slack.length === 0, `${label} P4: it asks first and has sent nothing yet ("${seen.modal && seen.modal.title}")`);
      await confirmYes(page);
      seen = await L.seen(page);
      ok(seen.modal && /Kasper pinged/.test(seen.modal.title) && /Slack DM/.test(seen.modal.text) && !/may not persist/.test(seen.modal.text), `${label} P4: the page says he was pinged ("${seen.modal && seen.modal.title}: ${seen.modal && seen.modal.text}")`);
      if (SHOTS) await page.screenshot({ path: require('path').join(SHOTS, 'ping-' + ENGINE + '-p4-notice-' + w + '.png') }).catch(() => {});
      await dismiss(page);
      ok(slack.length === 1, `${label} P4: one message is sent (${slack.length})`);
      const msg = slack[0] || {};
      ok(/Test card one/.test(msg.name || '') && /\(Version A\)$/.test(msg.name || '') && String(msg.name || '').length <= 120, `${label} P4: it names the card and the version that waits ("${msg.name}")`);
      ok(msg.url === 'https://syncview.synchrosocial.com/#kasper/review/p_t1' && msg.surface === 'calendar' && msg.client, `${label} P4: it links this card on Kasper's review tab and says the client (${msg.url}, ${msg.surface})`);
      ok(msg.component === '', `${label} P4: all three parts wait, so it names no single part ("${msg.component}")`);
      const marks = M.calls.filter((c) => c.action === 'kasper_ping');
      ok(marks.length === 1 && M.sw.kasper_ping && M.sw.kasper_ping.keys.join() === 'A.video.0,A.thumbnail.0,A.caption.0', `${label} P4: the marker is kept by trial-reels, for what waited (${M.sw.kasper_ping && M.sw.kasper_ping.keys.join()})`);
      ok(!S.upserts.some((u) => u.post && 'kasper_urgent_pinged_at' in u.post) && !card.kasper_urgent_pinged_at, `${label} P4: nothing is written to the card's own marker columns`);
      ask = await line(page);
      ok(await asks() === 'Kasper was pinged about Version A' && await ask.isDisabled(), `${label} P4: the dropdown says he was pinged ("${await asks()}")`);
      await page.keyboard.press('Escape');
      await tab(page, 'A');
      V = await view(page);
      await shot(page, 'p4-sent', w);
      ok(V && V.btns.length === 3 && V.btns.every((b) => b.sent && b.disabled), `${label} P4: on Version A's pills too (${V && V.btns.map((b) => b.text).join(',')})`);
      await page.close();
      page = await openCard(w, h);
      V = await view(page);
      ok(V && V.btns.length === 3 && V.btns.every((b) => b.sent && b.disabled) && slack.length === 1, `${label} P4: after a reload it still reads Sent, and nothing more was sent`);

      // ── P5: Kasper's Review tab ──
      let K = await kasperUrgent(page);
      ok(K.held && K.active === true && K.urgent && K.urgent.includes('p_t1') && !K.waiting.includes('p_t1'), `${label} P5: Kasper's Review tab sorts the card into its Urgent section (${JSON.stringify(K)})`);
      ok(K.stamp && K.stamp.at && K.stamp.by === 'SyncView', `${label} P5: with when and from where it was sent (${K.stamp && K.stamp.by})`);
      await page.close();

      // ── P6: he answers Version A; later Version B reaches him: a new ask ──
      M.versions[0].parts = all('smm', 'kasper');
      M.versions[1].parts = all('smm');
      page = await openCard(w, h);
      await tab(page, 'B');
      V = await view(page);
      ok(V && V.btns.length === 3 && V.btns.every((b) => !b.sent && !b.disabled && b.onPill === 'Kasper Approval'), `${label} P6: Version B reaching him later is a new ask: the button is live again (${V && V.btns.map((b) => b.text).join(',')})`);
      K = await kasperUrgent(page);
      ok(K.held && K.active === false && K.urgent && !K.urgent.includes('p_t1') && K.waiting.includes('p_t1'), `${label} P6: and his Urgent section no longer holds the card; it waits as any other (${JSON.stringify({ a: K.active, u: K.urgent, w: K.waiting })})`);
      await page.close();

      // ── P3: nobody waits on him ──
      reset([M.row('A', L.LINK('A'), { parts: all() }), M.row('B', L.LINK('B'), Object.assign(own('B'), { parts: all('held') })),
        M.row('C', L.LINK('C'), Object.assign(own('C'), { status: 'dropped', parts: all('smm') }))]);
      page = await openCard(w, h);
      V = await view(page);
      ok(V && V.trial && V.btns.length === 0 && V.anyUrgent === 0, `${label} P3: Version A with the SMM, B In Progress, a dropped C at Kasper Approval: no button (${V && V.pills.join(', ')})`);
      await tab(page, 'B');
      V = await view(page);
      ok(V && V.btns.length === 0 && await (await line(page)).count() === 0, `${label} P3: none on Version B's tab either, and no such line in the dropdown`);
      await page.close();

      // ── P7: the marker cannot be saved ──
      reset([M.row('A', L.LINK('A'), { parts: { video: P('smm'), thumbnail: P('smm', 'kasper'), caption: P('smm', 'kasper') } }), M.row('B', L.LINK('B'), Object.assign(own('B'), { parts: all('held') }))]);
      M.noPing = true;
      page = await openCard(w, h);
      V = await view(page);
      ok(V && V.btns.length === 1 && V.btns[0].part === 'video' && V.btns[0].onPill === 'Kasper Approval', `${label} P7: a function from before the marker: the button is still there, on the one pill that waits (${V && JSON.stringify(V.btns.map((b) => b.part))})`);
      await press(page); await confirmYes(page);
      seen = await L.seen(page);
      const said = await page.evaluate(() => { const o = document.getElementById('notifyOverlay') || document.getElementById('confirmOverlay'); return o ? o.innerText.replace(/\s+/g, ' ').trim() : document.body.innerText.slice(-400); });
      ok(slack.length === 1 && /\(Version A\)$/.test(slack[0].name || ''), `${label} P7: the message goes out once ("${slack[0] && slack[0].name}")`);
      ok(/may not persist/.test(said), `${label} P7: and the page says the Sent state may not last ("${said.slice(0, 140)}")`);
      await page.close();

      // ── P9: Kasper answered while the card stood open here: nothing is sent, and the letter says where A is now ──
      reset([M.row('A', L.LINK('A'), { parts: all('smm') }), M.row('B', L.LINK('B'), Object.assign(own('B'), { parts: all('held') }))]);
      page = await openCard(w, h);
      const letterA = () => page.evaluate(() => [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-tab')].filter((x) => x.getClientRects().length)[0].getAttribute('aria-label'));
      const was = await letterA();
      M.versions[0].parts = all('smm', 'kasper');
      await press(page); await confirmYes(page);
      const now = await letterA();
      ok(slack.length === 0 && was === 'Version A, with Kasper' && now === 'Version A, with client', `${label} P9: he answered meanwhile: nothing is sent and the letter follows ("${was}", then "${now}"; ${slack.length} sent)`);
      await page.close();

      // ── P8: a normal card is as it was ──
      reset([]); M.enabled = false;
      Object.assign(card, { video_status: 'Kasper Approval', video_status_at: T0, graphic_status: 'For SMM Approval', caption_status: 'For SMM Approval' });
      page = await openCard(w, h);
      V = await view(page);
      await shot(page, 'p8-normal', w);
      ok(V && !V.trial && V.btns.length === 1 && V.btns[0].part === 'video' && V.btns[0].onPill && !V.btns[0].sent,
        `${label} P8: a normal card at Kasper Approval has its one button on the Video pill (${V && JSON.stringify(V.btns.map((b) => b.part + ':' + b.text))})`);
      await press(page); await confirmYes(page);
      const up = S.upserts.find((u) => u.post && u.post.kasper_urgent_pinged_at);
      ok(slack.length === 1 && slack[0].name === 'Test card one' && slack[0].component === 'video', `${label} P8: its message is today's (name "${slack[0] && slack[0].name}", waiting on ${slack[0] && slack[0].component})`);
      ok(!!up && up.post.kasper_urgent_comp === 'video' && !M.calls.some((c) => c.action === 'kasper_ping'), `${label} P8: its marker goes to the card's own columns, not to trial-reels`);
      await page.close();
      Object.assign(card, { video_status: 'For SMM Approval' });
      slack.length = 0;
      page = await openCard(w, h);
      V = await view(page);
      ok(V && !V.trial && V.btns.length === 0, `${label} P8: and no button at For SMM Approval`);
      ok(V && !V.wide, `${label} P8: the page does not scroll sideways`);
      await page.close();
    }
    ok(leaks === 0, 'nothing but the mocked Slack step was asked of the automation host (' + leaks + ')');
    ok(E.errors.length === 0, 'no page errors (' + E.errors.slice(0, 3).join(' | ') + ')');
  } catch (e) {
    failures.push('threw: ' + (e && e.stack || e)); console.error(e);
  }
  try { await S.close(); } catch (e) {}
  console.log('\ntrial-kasper-ping-browser (' + ENGINE + '): ' + passed + ' passed, ' + failures.length + ' failed');
  process.exit(failures.length ? 1 : 0);
})();
