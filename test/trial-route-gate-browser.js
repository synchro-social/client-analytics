'use strict';
/*
 * Trial version card, step 1b (plan 2.2), in a real browser on the client link: the route gate (189 svTrialRouted).
 * Fully offline, the shared mocked backend of the review stage (test/fixtures/review-stage-fixture.js), with
 * trial_versions_v2 on for the fixture client and the card marked v2 in the client link's own trial list.
 *
 * - A client's change-request root (190 _calApplyAutoStatus, 'client_added') on a v2 trial card writes no status; on
 *   the same card read as v1 it still moves the video to Tweaks Needed, as today.
 * - A client's caption edit on a v2 trial card still saves its words and tells the team, and sends no approve (the
 *   caption part's status follows the route writer, step 4); on a card that is not v2 it is approved once, as today.
 * Between step 1b and step 4 the gated paths leave a v2 card's status where it is, by design.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, SLUG, TOKEN, open, inS, waitNew, sleep } = require('./fixtures/review-stage-fixture.js');

const NEW_CAPTION = 'Version words, edited by the client.';
const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const notes = (u, col) => { try { return JSON.parse(String(u[col] || '[]')); } catch (e) { return []; } };
const R = (page, fn, arg) => page.evaluate(([src, a]) => { const r = document.getElementById('svReviewStage').shadowRoot; return (0, eval)('(' + src + ')')(r, a); }, [fn.toString(), arg]);
const stepNow = t => R(t.page, (r) => { const b = r.querySelector('.stp.on'); return b ? b.dataset.step : ''; });
async function until(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return Date.now() - t0; await sleep(100); } return -1; }

// The card as the client link's trial list reads it (189 _trlTagCards): v2 with no winner, or v1.
const mark = (page, rules) => page.evaluate(([slug, r]) => {
  _trlTagCards[slug] = { at: Date.now(), promise: null, cards: r ? { rs1: { enabled: true, rules: r, card_letter: 'A', versions: [] } } : {} };
}, [SLUG, rules]);

async function openReview(browser, origin, o) {
  const t = await open(browser, origin, Object.assign({ stage: 'client', flags: 'on', flagValues: { trial_versions_v2: { clients: [SLUG] } } }, o || {}));
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', tab: 'review', t: TOKEN }), { waitUntil: 'domcontentloaded' });
  await waitNew(t); await sleep(1200);
  return t;
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    console.log('--- the gate, and a client change-request root ---');
    {
      const t = await openReview(browser, origin, {});
      const g = await t.page.evaluate(() => typeof svTrialRouted === 'function');
      ok(g, 'the route gate is on the client link');
      await mark(t.page, 'v2');
      const v2 = await t.page.evaluate(() => {
        const p = calState.posts.find(x => x.id === 'rs1');
        const before = { video: p.video_status, status: p.status };
        const routed = svTrialRouted(p);
        const moved = _calApplyAutoStatus('rs1', 'client_added', 'video');
        return { routed, moved, before, after: { video: p.video_status, status: p.status }, pending: Object.assign({}, _calPendingEdits.rs1 || {}) };
      });
      ok(v2.routed === true, 'a v2 trial card with no winner is routed (' + JSON.stringify(v2.routed) + ')');
      ok(v2.moved === false && v2.after.video === v2.before.video && v2.after.status === v2.before.status && !('video_status' in v2.pending) && !('status' in v2.pending),
        'v2: a client change-request root writes no status (' + JSON.stringify(v2) + ')');
      await mark(t.page, 'v1');
      const v1 = await t.page.evaluate(() => {
        const p = calState.posts.find(x => x.id === 'rs1');
        const routed = svTrialRouted(p);
        const moved = _calApplyAutoStatus('rs1', 'client_added', 'video');
        const out = { routed, moved, video: p.video_status, pending: Object.assign({}, _calPendingEdits.rs1 || {}) };
        delete _calPendingEdits.rs1;
        return out;
      });
      ok(v1.routed === false && v1.moved === true && v1.video === 'Tweaks Needed' && v1.pending.video_status === 'Tweaks Needed',
        'v1: the same root still moves the video to Tweaks Needed, as today (' + JSON.stringify(v1) + ')');
      const off = await t.page.evaluate((slug) => { _trlTagCards[slug] = { at: Date.now(), promise: null, cards: { rs1: { enabled: true, rules: 'v2', winner_letter: 'B', versions: [] } } }; return svTrialRouted(calState.posts.find(x => x.id === 'rs1')); }, SLUG);
      ok(off === false, 'a v2 card with a winner is an ordinary card again (not routed)');
      ok(!t.errors.length, 'no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }

    for (const [w, h] of [[1440, 900], [390, 844]]) {
      for (const rules of ['v2', null]) {
        const label = w + (rules ? ' v2' : ' not v2');
        console.log('--- ' + label + ': a client caption edit ---');
        const t = await openReview(browser, origin, { width: w, height: h });
        await mark(t.page, rules);
        await inS(t.page, '.stp[data-step="caption"]').click(); await sleep(500);
        await inS(t.page, '#editBtn').click();
        await inS(t.page, '#capTa').fill(NEW_CAPTION);
        const n0 = t.state.upserts.length;
        await inS(t.page, '#capSave').click();
        await until(async () => t.state.upserts.slice(n0).some(u => notes(u, 'caption_tweaks').some(n => /^Changed the caption to:/.test(n.body))), 8000);
        await sleep(1500);
        const ups = t.state.upserts.slice(n0);
        const approvals = ups.filter(u => u.id === 'rs1' && u.caption_status === 'Approved').length;
        ok(ups.some(u => u.caption === NEW_CAPTION), label + ': the caption edit saves its words');
        ok(ups.some(u => notes(u, 'caption_tweaks').some(n => /^Changed the caption to:/.test(n.body) && !n.is_tweak)), label + ': the team gets the plain note about the edit');
        if (rules) ok(approvals === 0 && !ups.some(u => 'caption_status' in u || 'status' in u), label + ': no approve and no status write after it (' + approvals + ' approvals)');
        else ok(approvals === 1, label + ': the caption is approved once, as today (' + approvals + ')');
        ok(!t.errors.length, label + ': no page errors (' + t.errors.join(' | ') + ')');
        await t.ctx.close();
      }
    }
  } finally {
    await browser.close(); server.close();
  }
  console.log('trial-route-gate-browser: ' + passed + ' passed, ' + failures.length + ' failed');
  if (failures.length) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
