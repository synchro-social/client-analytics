'use strict';
/*
 * Trial card, Sidney's feedback of 18 Nov 2026, item 4, IN A REAL BROWSER, fully offline
 * (test/helpers/trial-polish-lib.js; fictional data; the caption function and its jobs list are answered here).
 * "Each version needs the same Generate (AI caption) button the normal card has, writing that version's own caption."
 * On a v2 trial card with Versions A and B, at 1440 and 390:
 *   - Version A is the card: its caption box is the card's own, with the card's own Generate;
 *   - Version B's caption box has the same Generate pill. It opens the same box, named for Version B; Generate sends
 *     the card's id, Version B's video and "version: B" to the caption function;
 *   - the finished caption is saved to Version B only (trial-reels version_fields_set) and shows in its box; the
 *     card's own caption is not changed and no card save carries a caption;
 *   - a caption function that does not know versions (it does not echo the letter, and would save to the card) is
 *     cancelled at once, nothing is saved, and the box says so;
 *   - no page errors.
 * And on the Sheet that fits the window (26 Dec 2026): the card is equally tall on Version A and on Version B, also back
 * from Month and in a window of another height. It grew 24 px there, the page then had something to scroll, and the mouse
 * wheel moved the page instead of the cards.
 */
const { createTrialEnv, sleep } = require('./helpers/trial-polish-lib');

const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const CAP_B = 'A fictional caption written for Version B.';

(async () => {
  const E = await createTrialEnv({ engine: process.env.TRIAL_TABS_ENGINE });
  const { S, T, open, card, LINK } = E;
  // The caption function and its jobs list. G.old: the function answers as one that knows no versions.
  const G = { posts: [], cancels: [], jobs: [], old: false };
  const send = (route, body) => route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
  await S.ctx.route('**/functions/v1/caption-generate*', (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    if (r.method() === 'GET') return send(route, { ok: true, client: 'fixtureclient', options: [] });
    const b = JSON.parse(r.postData() || '{}');
    G.posts.push(b);
    if (!G.old) G.jobs.push({ jobId: b.jobId, status: 'done', stage: 'done', caption: CAP_B, error: '', updated_at: new Date().toISOString() });
    return send(route, Object.assign({ ok: true, accepted: true, jobId: b.jobId }, G.old ? {} : { version: b.version }));
  });
  await S.ctx.route('**/functions/v1/caption-jobs*', (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    if (r.method() === 'POST') { G.cancels.push(JSON.parse(r.postData() || '{}')); return send(route, { ok: true }); }
    return send(route, { ok: true, jobs: G.jobs });
  });
  await S.ctx.route('**/rest/v1/caption_prompts*', (route) => send(route, [{ client_slug: 'fixtureclient', prompt: 'A fictional prompt.' }]));

  const boxB = (page) => page.evaluate(() => {
    const c = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((x) => x.offsetParent).pop();
    const view = c && c.querySelector('.trl-cap-view');
    const gen = view && view.querySelector('.trl-cap-gen-slot .cal-cap-gen');
    const inCard = (el) => { if (!el || !c) return false; const a = el.getBoundingClientRect(), b = c.getBoundingClientRect(); return a.width > 0 && a.left >= b.left - 1 && a.right <= b.right + 1; };
    return { view: !!view, gen: gen ? gen.textContent.trim() : '', genShown: !!gen && gen.getClientRects().length > 0 && getComputedStyle(gen).opacity !== '0', genIn: inCard(gen),
      text: view ? (view.querySelector('.trl-cap-in') || {}).value || '' : '', err: view ? ((view.querySelector('.cal-cap-err') || {}).textContent || '') : '' };
  });
  const pressGen = async (page) => {
    await page.evaluate(() => { const b = document.querySelector('.cal-card[data-pid="p_t1"] .trl-cap-gen-slot .cal-cap-gen'); if (b) b.scrollIntoView({ block: 'center' }); });
    await sleep(300);
    await page.evaluate(() => { const b = document.querySelector('.cal-card[data-pid="p_t1"] .trl-cap-gen-slot .cal-cap-gen'); if (b) b.click(); });
    await sleep(700);
  };
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const label = w + 'px';
    T.enabled = true; T.versions = [T.row('A'), T.row('B')]; T.calls = []; card.caption = 'A fictional caption.';
    Object.assign(G, { posts: [], cancels: [], jobs: [], old: false });
    S.upserts.length = 0;
    let page = await open(w, h);
    const errs = []; page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .trl-tabs'), null, { timeout: 15000 }).catch(() => {});
    const onA = await page.evaluate(() => { const c = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((x) => x.offsetParent).pop(); return { own: !!c.querySelector('.cal-cap-wrap[data-capwrap="main"] .cal-cap-gen'), view: !!c.querySelector('.trl-cap-view') }; });
    ok(onA.own && !onA.view, `${label}: Version A is the card: its caption box and Generate are the card's own (${JSON.stringify(onA)})`);
    await page.evaluate(() => svTrialTab('p_t1', 'B'));
    await sleep(600);
    const b0 = await boxB(page);
    ok(b0.view && b0.gen === 'Generate' && b0.genShown && b0.genIn, `${label}: Version B's caption box has the Generate pill, inside the card (${JSON.stringify(b0)})`);
    await pressGen(page);
    const title = await page.evaluate(() => { const o = document.getElementById('calPromptOverlay'); return o && o.classList.contains('open') ? (o.querySelector('h3') || {}).textContent : ''; });
    ok(title === 'Generate caption for Version B', `${label}: it opens the card's Generate box, named for Version B (${title})`);
    await page.click('#calTxGo');
    await sleep(2500);
    const sent = G.posts[0] || {};
    ok(G.posts.length === 1 && sent.postId === 'p_t1' && sent.version === 'B' && sent.assetUrl === LINK('B'), `${label}: Generate sends the card, Version B's video and "version: B" (${JSON.stringify({ n: G.posts.length, postId: sent.postId, version: sent.version, assetUrl: sent.assetUrl })})`);
    const set = T.calls.filter((c) => c.action === 'version_fields_set');
    ok(set.length === 1 && set[0].letter === 'B' && set[0].caption === CAP_B, `${label}: the caption is saved to Version B only (${JSON.stringify(set.map((c) => [c.letter, c.caption]))})`);
    const b1 = await boxB(page);
    ok(b1.text === CAP_B, `${label}: and shows in Version B's box (${b1.text})`);
    ok(card.caption === 'A fictional caption.' && !S.upserts.some((u) => u.post && 'caption' in u.post), `${label}: the card's own caption is untouched and no card save carries a caption (${card.caption}; ${S.upserts.length} card saves)`);
    await page.close();

    // An older function (no version echoed): cancelled at once, nothing saved.
    T.versions = [T.row('A'), T.row('B')]; T.calls = [];
    Object.assign(G, { posts: [], cancels: [], jobs: [], old: true });
    page = await open(w, h);
    page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .trl-tabs'), null, { timeout: 15000 }).catch(() => {});
    await page.evaluate(() => svTrialTab('p_t1', 'B'));
    await sleep(600);
    await pressGen(page);
    await page.click('#calTxGo');
    await sleep(2000);
    const b2 = await boxB(page);
    ok(G.posts.length === 1 && G.cancels.some((c) => c.jobId === G.posts[0].jobId && c.cancel_requested === true) && !T.calls.some((c) => c.action === 'version_fields_set') && /not switched on yet/.test(b2.err),
      `${label}: a function that knows no versions is cancelled at once, nothing is saved, and the box says so (${JSON.stringify({ cancels: G.cancels.length, err: b2.err })})`);
    ok(b2.gen === 'Generate', `${label}: and the pill is back to Generate (${b2.gen})`);
    ok(!errs.length, `${label}: no page errors (${errs.join(' | ')})`);
    await page.close();
  }
  T.flags.sheet_fit_v1 = { all: true };
  T.enabled = true; T.versions = [T.row('A'), T.row('B')];
  Object.assign(card, { caption: 'A fictional caption.', youtube_title: 'A fictional title', title_status: 'In Progress' });
  {
    const page = await open(1440, 1000);
    await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .trl-tabs'), null, { timeout: 15000 }).catch(() => {});
    const tall = () => page.evaluate(() => { const c = document.querySelector('#calStrip .cal-card[data-pid="p_t1"]'); const v = c.querySelector('.trl-cap-view');
      return { card: c.offsetHeight, over: document.documentElement.scrollHeight - innerHeight, box: v ? v.offsetHeight : 0, tabs: !!c.querySelector('.cal-cap-tabs') }; });
    const show = async (l) => { await page.evaluate((x) => svTrialTab('p_t1', x), l); await sleep(600); return tall(); };
    const go = async (v) => { await page.evaluate((x) => document.querySelector('#calView .cal-view-btn[data-cal-view="' + x + '"]').click(), v); await sleep(900); };
    await sleep(900);
    for (const h of [1000, 800, 860, 1180]) {
      await page.setViewportSize({ width: 1440, height: h });
      await sleep(900);
      const kept = await tall(), a = await show('A'), b = await show('B');
      await go('month'); await go('organizer');
      const back = await tall();
      const all = JSON.stringify({ kept, a, b, back });
      ok(a.tabs && a.box === 0 && b.box > 40, `${h} high: Version A shows the card's own caption, Version B a box of its own (${all})`);
      ok(kept.card === a.card && b.card === a.card && back.card === a.card, `${h} high: the card is equally tall on A and B, resized and back from Month (${all})`);
      // On the real page the version is drawn before the captions get their height, as after a look at Month.
      await show('A');
      const early = await page.evaluate(async () => {
        const c = document.querySelector('#calStrip .cal-card[data-pid="p_t1"]'), t = c.querySelector('textarea[data-fld="caption"]'), was = t.style.height, before = c.offsetHeight;
        t.style.height = (parseFloat(was) + 24) + 'px';
        svTrialTab('p_t1', 'B');
        await new Promise((r) => setTimeout(r, 300));
        t.style.height = was;
        await new Promise((r) => setTimeout(r, 300));
        return [before, c.offsetHeight];
      });
      ok(early[0] === early[1], `${h} high: a version drawn before the captions are sized is no taller either (${early})`);
      ok(back.over <= Math.max(0, a.over), `${h} high: the page is no taller for it, so the wheel still slides the cards (${all})`);
    }
    await page.close();
  }
  await S.close();
  console.log(`\ntrial-version-caption-browser: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
