'use strict';
/*
 * A CLIENT'S CHANGE REQUEST FROM NOTES ON A POST WITH NO VIDEO (OPEN_REPAIRS 733).
 *
 * The first native_link_required from a real client link (2026-11-20, Chrome on a Mac). The post was a carousel: a
 * thumbnail work item, no video file, no video work item, its video lane left at "In Progress". The client's calendar
 * is in Collaborative mode, so the post is on the Sheet. The client opened Notes, chose "Request a change", left
 * "About the…" on Video (where it always started) and sent. The page tried to move the video's status, there is no
 * work item to move, the save was refused and dropped, and the client read "Note change not saved". The second try
 * landed, because by then the page no longer asked for the status.
 *
 * Real browser, fully offline, the review page's own fixture (fictional client, cards and token), under the logged
 * conditions: a client link, Collaborative mode, SyncView owning video and graphics.
 *   picker   on a post with no video, "About the…" offers Thumbnail and Caption, starts on Thumbnail, and never
 *            offers Video; a post that has a video still starts on Video;
 *   request  "Request a change" sent as the box stands lands on the first try: one change request on the thumbnail,
 *            the thumbnail's status asked of its work item, no "not saved" dialog, no refusal reported;
 *   unlinked a thumbnail with a picture and no work item: the request saves at once as a change request and moves no
 *            status (there is none to move); nothing is refused;
 *   report   a status the server does refuse is reported with its part (identifiers.component and env.part).
 *   label    (22 Dec 2026) the post's label reads "Changes in progress" as the request is sent, on the Sheet and on
 *            Month, not 2 or 3 seconds later when the server has answered; a request that is not saved puts "Ready for
 *            your review" back, with the words kept;
 *   na       (26 Dec 2026) a carousel that kept its old video link and work item, its video at N/A: Notes starts on the
 *            pictures, never offers Video, and "Request a change" leaves the video at N/A;
 * picker, request and unlinked fail on main. Engines: chromium and webkit (ENGINES=chromium to run one; an engine
 * that is not installed is named and skipped, never counted as passed). Run one part: --only=request
 */
const playwright = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const F = require('./fixtures/review-stage-fixture.js');

const ONLY = (process.argv.find(a => a.startsWith('--only=')) || '').slice(7);
const run = k => !ONLY || ONLY.split(',').includes(k);
const failures = [];
let tag = '';
function expect(value, message) { if (!value) { failures.push(tag + message); console.error('FAIL  ' + tag + message); } else console.log('  ok  ' + tag + message); }
const sleep = F.sleep;
const notes = (row, col) => { try { return JSON.parse(String(row[col] || '[]')); } catch (e) { return []; } };

/* The card as the log's card was: pictures only. `mut` changes it for a part. */
function state(mut) {
  const cards = F.cards('client').slice(0, 2);
  Object.assign(cards[0], { video_status: 'In Progress', graphic_status: 'Client Approval', caption_status: 'Client Approval', status: 'In Progress',
    asset_url: '', video_deliverable_id: null, linear_issue_id: '', graphic_deliverable_id: 'del_fixture_thumb', video_tweaks: '[]' });
  if (mut) mut(cards);
  // Collaborative mode: a client sees posts still in progress on the Sheet (the settings row, as the live calendar keeps it).
  cards.push({ id: 'p_cal_settings', client: F.SLUG, caption: JSON.stringify({ collab_mode: true }) });
  return { cards, upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 };
}
async function openSheet(browser, origin, st, before) {
  const t = await F.openClient(browser, origin, { flags: 'on', polish: true, width: 1440, height: 900, tab: 'review', help: 'https://help.fixture.test/review', state: st });
  t.reports = [];
  t.page.on('request', r => {
    if (!/\/functions\/v1\/write-diagnostics(?:[?#]|$)/.test(r.url()) || r.method() !== 'POST') return;
    try { t.reports.push(JSON.parse(r.postData() || '{}')); } catch (e) {}
  });
  if (before) await before(t);
  await F.waitNew(t);
  await t.page.getByRole('button', { name: 'Sheet', exact: true }).first().click();
  await t.page.locator('.cal-card[data-pid="rs1"]').waitFor({ state: 'visible', timeout: 15000 });
  return t;
}
async function openNotes(t, pid) {
  await t.page.locator('.cal-card[data-pid="' + pid + '"] .cal-foot-tweaks').click();
  await t.page.locator('#calCommentsModal #calCommentComposer').waitFor({ state: 'visible', timeout: 15000 });
  await sleep(400);
}
const picker = t => t.page.evaluate(() => {
  const m = document.getElementById('calCommentsModal');
  const seg = m && m.querySelector('[data-cm-toggle="comp"]');
  const btns = seg ? Array.from(seg.querySelectorAll('.cal-cm-aud-btn')) : [];
  return { parts: btns.map(b => b.dataset.comp), on: (btns.find(b => b.classList.contains('is-active')) || { dataset: {} }).dataset.comp || '' };
});
const dialog = t => F.confirmText(t.page);
async function requestChange(t, words) {
  await t.page.locator('#calCommentsModal [data-tweak="1"]').click();
  await t.page.locator('#calCommentComposer').fill(words);
  await t.page.locator('#calCommentComposer').press('Enter');
}
async function settle(t, done) { for (let i = 0; i < 100 && !(await done()); i++) await sleep(100); await sleep(700); }
const refusals = t => t.reports.filter(r => r.action === 'browser_claim' && r.code !== 'landed_after_retry' && !(r.env && r.env.code === 'landed_after_retry'));

async function suite(engineName, browser, origin) {
  tag = '[' + engineName + '] ';

  if (run('pending')) {
    const t = await openSheet(browser, origin, state());
    const page = t.page;
    await openNotes(t, 'rs1');
    const box = page.locator('#calCommentComposer');
    const choose = value => page.locator('#calCommentsModal [' + value + ']').click();
    const start = t.state.upserts.length;
    for (const change of ['part', 'type', 'edit', 'same']) {
      await choose('data-comp="caption"');
      await choose('data-tweak="0"');
      await page.evaluate(() => {
        const post = calState.posts.find(p => p.id === 'rs1');
        window.__pendingPost = post;
        _prodCrosswalkRunStart(post);
        _calRenderCommentsModal({ keepFocus: true });
      });
      const words = 'Please hold the last frame. ' + change;
      await box.fill(words);
      await box.press('Enter');
      expect(await page.isVisible('.cal-cm-send[data-send-pending][aria-busy="true"] .sv-spin') && await box.inputValue() === words,
        change + ': Enter waits for the check');
      if (change === 'part') await choose('data-comp="graphic"');
      if (change === 'type') await choose('data-tweak="1"');
      if (change === 'same') await box.press('Enter');
      await page.evaluate(edit => {
        _prodCrosswalkRunEnd(window.__pendingPost);
        _calRenderCommentsModal({ keepFocus: true });
        if (edit) {
          const ta = document.getElementById('calCommentComposer');
          ta.value = 'A new draft';
          ta.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }, change === 'edit');
      if (change === 'same') {
        await settle(t, () => t.state.upserts.some(u => notes(u, 'caption_tweaks').some(n => n.body === words)));
        const saved = notes(t.state.cards.find(c => c.id === 'rs1'), 'caption_tweaks').filter(n => n.body === words);
        expect(saved.length === 1 && !saved[0].is_tweak, 'unchanged: the caption comment arrives once');
      } else {
        await sleep(300);
        expect(t.state.upserts.length === start && !await page.isVisible('.cal-cm-send .sv-spin')
          && await box.inputValue() === (change === 'edit' ? 'A new draft' : words),
          change + ': the old Enter cannot send a different draft, part or request');
        if (change === 'type') expect(await box.getAttribute('placeholder') === 'Describe the change you need…',
          'the prompt still matches the choice after the notes load');
      }
    }
    expect(!t.errors.length, 'pending: no page errors');
    await t.ctx.close();
  }

  if (run('picker') || run('request')) {
    const t = await openSheet(browser, origin, state());
    await openNotes(t, 'rs1');
    const P = await picker(t);
    if (run('picker')) {
      expect(P.parts.join() === 'graphic,caption', 'picker: a post with no video offers Thumbnail and Caption, never Video (' + P.parts.join() + ')');
      expect(P.on === 'graphic', 'picker: it starts on the Thumbnail (' + P.on + ')');
    }
    if (run('request')) {
      const n0 = t.state.upserts.length;
      await requestChange(t, 'Please swap the second picture.');
      await settle(t, async () => t.state.upserts.length > n0 || !!(await dialog(t)) || refusals(t).length > 0);
      const said = await dialog(t);
      const ups = t.state.upserts.slice(n0).filter(u => u.id === 'rs1');
      const onThumb = ups.some(u => notes(u, 'graphic_tweaks').some(n => n.is_tweak && n.role === 'client' && /swap the second picture/.test(n.body)));
      const onVideo = ups.some(u => notes(u, 'video_tweaks').some(n => /swap the second picture/.test(n.body)) || 'video_status' in u);
      expect(!said, 'request: no "not saved" dialog (' + (said || 'none') + ')');
      expect(onThumb && !onVideo, 'request: the first try saves one change request on the thumbnail, and nothing on a video that is not there');
      expect(t.state.gateway.some(g => /"operation"\s*:\s*"status"/.test(g) && /del_fixture_thumb/.test(g)), 'request: the thumbnail\'s status is asked of its own work item');
      expect(!refusals(t).length, 'request: nothing is reported as refused (' + refusals(t).map(r => r.operation + ':' + r.code).join() + ')');
      const card = await t.page.evaluate(() => { const p = calState.posts.find(x => x.id === 'rs1'); return { v: p.video_status, g: p.graphic_status, err: p._saveError || '' }; });
      expect(card.g === 'Tweaks Needed' && card.v === 'In Progress' && !card.err, 'request: the card shows the thumbnail at Tweaks Needed, the video lane untouched, no save error (' + JSON.stringify(card) + ')');
    }
    if (run('picker')) {
      // A post that has a video keeps Video, first.
      await t.page.keyboard.press('Escape'); await sleep(300);
      if (await dialog(t)) await t.page.locator('#confirmYes').click();
      await t.page.evaluate(() => { if (typeof closeCalComments === 'function') closeCalComments(); });
      await sleep(300);
      await openNotes(t, 'rs2');
      const P2 = await picker(t);
      expect(P2.parts[0] === 'video' && P2.on === 'video', 'picker: a post with a video still offers Video and starts on it (' + P2.parts.join() + ' / ' + P2.on + ')');
    }
    expect(!t.errors.length, 'no page errors (' + t.errors.join(' | ') + ')');
    await t.ctx.close();
  }

  if (run('na')) {
    const t = await openSheet(browser, origin, state(cards => {
      Object.assign(cards[0], { video_status: 'N/A', video_deliverable_id: 'del_fixture_old_video', asset_url: 'https://f.io/fixture' });
    }));
    await openNotes(t, 'rs1');
    const P = await picker(t);
    expect(P.parts.join() === 'graphic,caption' && P.on === 'graphic', 'na: a video marked N/A is not offered, and Notes starts on the pictures (' + P.parts.join() + ' / ' + P.on + ')');
    const n0 = t.state.upserts.length;
    await requestChange(t, 'Please swap the second picture.');
    await settle(t, async () => t.state.upserts.length > n0 || !!(await dialog(t)));
    const card = await t.page.evaluate(() => { const p = calState.posts.find(x => x.id === 'rs1'); return { v: p.video_status, g: p.graphic_status }; });
    expect(card.v === 'N/A' && card.g === 'Tweaks Needed', 'na: the change is asked of the pictures, the video stays N/A (' + JSON.stringify(card) + ')');
    expect(!t.errors.length, 'na: no page errors');
    await t.ctx.close();
  }

  if (run('label')) {
    for (const view of ['Sheet', 'Month']) {
      const today = new Date(); const iso = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
      const t = await openSheet(browser, origin, state(cards => { cards[0].scheduled_date = iso; cards[0].caption_status = 'Approved'; }));
      const label = () => t.page.evaluate(v => {
        const el = v === 'Sheet' ? (document.querySelector('.cal-card[data-pid="rs1"] [data-comp-pill="graphic"]') || document.querySelector('.cal-card[data-pid="rs1"] .cal-client-review')) : document.querySelector('.cal-month-pill[data-preview-post="rs1"] .cal-status');
        return el ? el.textContent.trim() : '';
      }, view);
      const [ready, asked] = view === 'Sheet' ? ['Review visual', 'Visual: Changes in progress'] : ['Needs your OK', 'In progress'];
      if (view === 'Month') { await t.page.getByRole('button', { name: 'Month', exact: true }).first().click(); await t.page.locator('.cal-month-pill[data-preview-post="rs1"]').waitFor({ timeout: 15000 }); }
      expect(await label() === ready, 'label, ' + view + ': before the request it reads "' + ready + '" (' + await label() + ')');
      if (view === 'Sheet') await openNotes(t, 'rs1');
      // On Month a client asks in the post's own review window (195 _rsOneSync), wherever the press was.
      else { await t.page.evaluate(() => openCalComments('rs1')); await t.page.locator('#svReviewStage [data-chg="graphic"]').click(); await t.page.waitForFunction(() => document.getElementById('svReviewStage').shadowRoot.activeElement?.closest('#drow')); }
      t.state.networkDelay = 2500; t.state.writeDelay = 1500;
      const n0 = t.state.upserts.length;
      if (view === 'Sheet') await requestChange(t, 'A calmer picture, please.');
      else { await t.page.keyboard.type('A calmer picture, please.'); await t.page.keyboard.press('Enter'); }
      await sleep(250);
      expect(t.state.upserts.length === n0 && await label() === asked, 'label, ' + view + ': while it is being sent it already reads "' + asked + '" (' + await label() + ')');
      const seen = new Set();
      for (let i = 0; i < 120 && t.state.upserts.length === n0; i++) { seen.add(await label()); await sleep(60); }
      for (let i = 0; i < 15; i++) { seen.add(await label()); await sleep(100); }
      expect([...seen].join('|') === asked, 'label, ' + view + ': and never changes back on the way (' + [...seen].join(' | ') + ')');
      expect(!t.errors.length, 'label, ' + view + ': no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }
  }

  if (run('unlinked')) {
    // The thumbnail has a picture and no work item (a card from before work items); the video has neither.
    const t = await openSheet(browser, origin, state(cards => { cards[0].graphic_deliverable_id = null; cards[0].graphic_linear_issue_id = ''; }));
    await openNotes(t, 'rs1');
    const P = await picker(t);
    expect(P.parts.join() === 'graphic,caption' && P.on === 'graphic', 'unlinked: a thumbnail with a picture is still offered (' + P.parts.join() + ' / ' + P.on + ')');
    const n0 = t.state.upserts.length;
    await requestChange(t, 'A warmer colour, please.');
    await settle(t, async () => t.state.upserts.length > n0 || !!(await dialog(t)) || refusals(t).length > 0);
    const said = await dialog(t);
    const ups = t.state.upserts.slice(n0).filter(u => u.id === 'rs1');
    expect(!said, 'unlinked: no "not saved" dialog (' + (said || 'none') + ')');
    expect(ups.some(u => notes(u, 'graphic_tweaks').some(n => n.is_tweak && /warmer colour/.test(n.body))), 'unlinked: the first try saves the change request on the thumbnail');
    expect(!ups.some(u => 'graphic_status' in u || 'video_status' in u), 'unlinked: and asks to move no status (there is no work item to move)');
    expect(!refusals(t).length, 'unlinked: nothing is reported as refused (' + refusals(t).map(r => r.operation + ':' + r.code).join() + ')');
    expect(!t.errors.length, 'unlinked: no page errors (' + t.errors.join(' | ') + ')');
    await t.ctx.close();
  }

  if (run('report')) {
    // The server refuses the thumbnail's status (not the note): the report must say which part.
    const t = await openSheet(browser, origin, state(), async t => {
      await t.page.route(/\/functions\/v1\/production-write(?:[?#]|$)/, async route => {
        const r = route.request();
        if (r.method() === 'POST' && /"operation"\s*:\s*"status"/.test(r.postData() || '') && !/"reconcile_only"\s*:\s*true/.test(r.postData() || '')) {
          return route.fulfill({ status: 409, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'fixture_refused', message: 'The fixture refused this status.' }) });
        }
        return route.fallback();
      });
    });
    await openNotes(t, 'rs1');
    await requestChange(t, 'Brighter, please.');
    await settle(t, async () => refusals(t).some(r => r.operation === 'status'));
    const rep = refusals(t).find(r => r.operation === 'status');
    expect(!!rep, 'report: the refused status is reported (' + refusals(t).map(r => r.operation + ':' + r.code).join() + ')');
    expect(!!rep && rep.identifiers && rep.identifiers.component === 'graphic' && rep.env && rep.env.part === 'graphic', 'report: and names its part, the thumbnail (' + JSON.stringify(rep && { c: rep.identifiers && rep.identifiers.component, p: rep.env && rep.env.part }) + ')');
    expect(!!rep && !/Brighter/.test(JSON.stringify(rep)), 'report: no words from the note ride along');
    await t.ctx.close();
  }
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const wanted = (process.env.ENGINES || 'chromium,webkit').split(',').map(s => s.trim()).filter(Boolean);
  const ran = [], skipped = [];
  try {
    for (const name of wanted) {
      let browser;
      try { browser = await playwright[name].launch(); }
      catch (e) {
        if (!/Executable doesn't exist|playwright install/i.test(String(e && e.message))) throw e;
        skipped.push(name);
        console.log('NOT RUN  ' + name + ' is not installed on this machine');
        continue;
      }
      try { await suite(name, browser, origin); ran.push(name); } finally { await browser.close(); }
    }
  } finally { server.close(); }
  if (!ran.length) { console.error('\nclient-notes-no-video-part-browser: no engine could run (' + skipped.join(', ') + ' not installed)'); process.exit(1); }
  if (failures.length) { console.error('\nclient-notes-no-video-part-browser: ' + failures.length + ' failure(s)'); process.exit(1); }
  console.log('\nclient-notes-no-video-part-browser: all checks passed on ' + ran.join(', ') + (skipped.length ? '; NOT RUN on ' + skipped.join(', ') : ''));
})().catch(e => { console.error(e); process.exit(1); });
