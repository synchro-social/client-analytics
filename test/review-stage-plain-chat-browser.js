'use strict';
/*
 * THE PLAIN REVIEW PAGE (review_plain_chat, 1 Jan 2027): less on the page, messages as bubbles, and the one question after
 * a message, "Should we change the video?". Real browser, offline, the shared fixture (fictional client and cards).
 *   - the message shows at once and nothing is told to anyone until the question is answered;
 *   - No: a comment, the part's status untouched. Yes: a change request;
 *   - no answer (a minute, another post, a closed page, no connection at the close, a crash): a change request;
 *   - Approve answers it: a comment, and the part is approved. An approved part is never asked about, nor taken back;
 *   - Kasper's page the same, naming the parts, as he sees them all at once;
 *   - with the switch off, both pages are as they were.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, FRAME, STAFF, SLUG, open, openClient, inS, waitNew, sleep, openReviewMenu, pickReviewPart } = require('./fixtures/review-stage-fixture.js');

const failures = [];
let checks = 0;
function expect(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
const WORDS = 'The intro feels a bit long to me';
const card = (t, id) => t.state.cards.find(c => c.id === (id || 'rs1'));
// Every note the server holds on a part, wherever it was written.
const notes = (t, part, id) => { const c = card(t, id); let l = []; try { l = JSON.parse(c[part + '_tweaks'] || '[]'); } catch (e) {} return l.concat((part === 'video' ? c.comments : c[part + '_comments']) || []); };
const said = (t, part, id, words) => notes(t, part, id).filter(n => n.body === (words || WORDS));
async function until(fn, ms) { for (const end = Date.now() + (ms || 9000); Date.now() < end; await sleep(80)) { try { if (await fn()) return true; } catch (e) {} } return false; }
const say = async (t, words) => { await inS(t.page, '#ta').fill(words || WORDS); await inS(t.page, '#cmtBtn').click(); };
const asks = t => inS(t.page, '.pm-q').count();
const change = (t, part, id, words) => until(() => card(t, id)[part + '_status'] === 'Tweaks Needed' && said(t, part, id, words).some(n => n.is_tweak));
const comment = (t, part, id) => until(() => said(t, part, id).some(n => !n.is_tweak));
const none = async (t, part) => !said(t, part).length;

async function client(browser, origin, opt) {
  const t = await openClient(browser, origin, Object.assign({ flags: 'on', polish: true, plain: true, tab: 'review', mergeComments: true }, opt));
  await waitNew(t);
  await inS(t.page, '#ta').waitFor();
  await sleep(600);
  return t;
}
async function kasper(browser, origin, opt) {
  const t = await open(browser, origin, Object.assign({ stage: 'kasper', flags: 'on', staff: STAFF, expectNew: true, plain: true, layout2: true, linkedParts: true, mergeComments: true, nativeReceipts: true }, opt));
  if (opt && opt.routes) await opt.routes(t.page, t);
  await t.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
  await kasperTab(t);
  return t;
}
async function kasperTab(t) {
  await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
  await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([name]); } catch (e) {} navTo('kasper'); }, CLIENT);
  await inS(t.page, '#l2g .pn').first().waitFor({ timeout: 30000 });
  await sleep(1500);
}

const runs = {
  // Sidney on the live page, 1 Jan 2027: a refresh on Review opened Month, the video began as a square, the step numbers sat off centre.
  async 'client: a refresh stays on the tab, and a 4:3 thumbnail never shapes the video'(b, o) {
    const t = await client(b, o);
    const where = () => t.page.evaluate(() => calState.view);
    const dots = await t.page.evaluate(() => [...document.getElementById('svReviewStage').shadowRoot.querySelectorAll('.stp .sd .dg path')].map(p => { const a = p.getBoundingClientRect(), q = p.closest('.sd').getBoundingClientRect(); return [a.x + a.width / 2 - q.x - q.width / 2, a.y + a.height / 2 - q.y - q.height / 2].map(v => Math.round(Math.abs(v) * 100) / 100); }));
    expect(dots.length >= 2 && dots.every(d => d[0] <= .1 && d[1] <= .1), 'every step number sits in the middle of its square: ' + JSON.stringify(dots));
    await t.page.route('https://media.fixture.test/poster-*.png', r => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACgAAAAeCAIAAADRv8uKAAAALUlEQVR4nO3NIQEAMAgAsPOEaBITiwo4zFZgUdnvwj9ZxWKxWCwWi8VisVi8MjQGAa7y2YZxAAAAAElFTkSuQmCC', 'base64') }));
    await t.page.addInitScript(() => { window.__shapes = []; const look = () => { const h = document.getElementById('svReviewStage'), f = h && h.shadowRoot && h.shadowRoot.querySelector('.rs-fv'), v = f && f.querySelector('.fv-player') && f.style.getPropertyValue('--fv-ar'); if (v && !window.__shapes.includes(v)) window.__shapes.push(v); requestAnimationFrame(look); }; look(); });
    // Another SyncView page in this browser has Month as its saved view.
    await t.page.evaluate(() => { localStorage.removeItem('sv-video-shapes-v1'); const p = JSON.parse(localStorage.getItem('syncview_calendar_prefs') || '{}'); p.view = 'month'; localStorage.setItem('syncview_calendar_prefs', JSON.stringify(p)); });
    const back = async () => { await t.page.reload({ waitUntil: 'domcontentloaded' }); await t.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && calState.posts.length > 0, null, { timeout: 30000 }); await sleep(2500); };
    await back();
    expect(await where() === 'review', 'a refresh on Review stays on Review: ' + await where());
    const shapes = await t.page.evaluate(() => window.__shapes);
    expect(shapes.length && shapes[0] === '0.5625' && !shapes.includes('1.3333'), 'the video starts tall and is never drawn in the thumbnail\'s 4:3: ' + JSON.stringify(shapes));
    await t.page.evaluate(() => onCalViewChange('week')); await sleep(500);
    await back();
    expect(await where() === 'week', 'a refresh on Week stays on Week: ' + await where());
    return t;
  },
  async 'client: the look'(b, o) {
    const t = await client(b, o, { thread: true });
    const s = await t.page.evaluate(() => { const r = document.getElementById('svReviewStage').shadowRoot, vis = q => { const e = r.querySelector(q); return !!e && e.getClientRects().length > 0; };
      return { head: vis('.ch-head'), sub: vis('.hdr-who .sub'), note: vis('.ap-note'), pill: vis('.view .mpill'), parts: vis('.chipp .pt'), chg: r.querySelectorAll('.b-send-chg').length, me: !!r.querySelector('.pm.you'), team: !!r.querySelector('.pm:not(.you)'), title: r.querySelector('.sd-t h2').textContent }; });
    expect(!s.head && !s.sub && !s.note && !s.pill && !s.parts && !s.chg, 'the extra labels are gone: ' + JSON.stringify(s));
    expect(s.me && s.title === 'Why the first second matters', 'their messages are bubbles and the title is the name alone');
    return t;
  },
  async 'client: waits, then no'(b, o) {
    const t = await client(b, o);
    await say(t); await sleep(1600);
    expect(await asks(t) === 1 && (await inS(t.page, '.pm-q span').innerText()) === 'Should we change the video?', 'the question stands under the message');
    expect(await none(t, 'video') && card(t).video_status === 'Client Approval', 'nothing is sent while it is open');
    await inS(t.page, '[data-want-no]').click();
    expect(await comment(t, 'video') && card(t).video_status === 'Client Approval', 'No: saved as a comment, the video still waits for them');
    await sleep(500);
    expect(await asks(t) === 0 && said(t, 'video').length === 1 && !await t.page.evaluate(() => Object.keys(localStorage).some(k => k.startsWith('syncview_rs_want'))), 'the question is gone, and the words are there once');
    return t;
  },
  async 'client: yes'(b, o) {
    const t = await client(b, o);
    await say(t); await inS(t.page, '[data-want-yes]').click();
    expect(await change(t, 'video'), 'Yes: a change request on the video');
    return t;
  },
  async 'client: two messages, no answer for a minute'(b, o) {
    const t = await client(b, o, { clock: true });
    await say(t, 'First thing'); await say(t, 'Second thing');
    expect(await asks(t) === 1, 'two messages, one question');
    await t.page.clock.fastForward(50000); await sleep(300);
    expect(await asks(t) === 1 && !said(t, 'video', 'rs1', 'First thing').length, 'still open after 50 seconds');
    await t.page.clock.fastForward(12000);
    expect(await change(t, 'video', 'rs1', 'First thing') && await change(t, 'video', 'rs1', 'Second thing'), 'after a minute both are change requests');
    return t;
  },
  async 'client: moves to another post'(b, o) {
    const t = await client(b, o);
    await say(t); await inS(t.page, '#skList [data-id="rs3"]').click();
    expect(await change(t, 'video'), 'another post opened: a change request');
    expect(card(t, 'rs3').video_status === 'Client Approval' && !said(t, 'video', 'rs3').length, 'and nothing on the post they went to');
    return t;
  },
  async 'client: approves'(b, o) {
    const t = await client(b, o);
    await say(t); await inS(t.page, '[data-ok="video"]').click();
    expect(await until(() => card(t).video_status === 'Approved') && await comment(t, 'video'), 'Approve: approved, and the message is a comment');
    await sleep(1500);
    expect(card(t).video_status === 'Approved' && !said(t, 'video').some(n => n.is_tweak), 'and it stays approved');
    await inS(t.page, '#stepper [data-step="video"]').click(); await sleep(300);
    await say(t, 'Thank you!'); await sleep(300);
    expect(await asks(t) === 0, 'an approved part is not asked about');
    expect(await until(() => said(t, 'video', 'rs1', 'Thank you!').some(n => !n.is_tweak)) && card(t).video_status === 'Approved', 'the message is a comment and the approval stands');
    return t;
  },
  async 'client: closes the page'(b, o) {
    const t = await client(b, o);
    await say(t); await sleep(200);
    await t.page.goto('about:blank');
    const left = await until(() => said(t, 'video').length, 2500);
    console.log('     (the words ' + (left ? 'went out as the page closed' : 'wait for the next visit') + ')');
    await t.page.goto(o + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', tab: 'review', t: 'fixture-review-stage-token' }));
    expect(await change(t, 'video'), 'page closed: a change request');
    await sleep(800);
    expect(said(t, 'video').length === 1, 'there once (' + said(t, 'video').length + ')');
    return t;
  },
  async 'client: no connection, then closes'(b, o) {
    const t = await client(b, o);
    // The page believes it is offline and no write gets out, as on a dropped line.
    await t.page.evaluate(() => { Object.defineProperty(navigator, 'onLine', { get: () => false, configurable: true }); const f = window.fetch; window.fetch = (u, i) => i && i.method && i.method !== 'GET' ? Promise.reject(new TypeError('Failed to fetch')) : f(u, i); dispatchEvent(new Event('offline')); });
    await say(t); await sleep(300);
    await t.page.goto('about:blank'); await sleep(500);
    expect(await none(t, 'video'), 'nothing got out');
    await t.page.goto(o + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', tab: 'review', t: 'fixture-review-stage-token' }));
    expect(await until(() => change(t, 'video'), 20000), 'sent as a change request on the next visit');
    expect(said(t, 'video').length === 1, 'there once (' + said(t, 'video').length + ')');
    return t;
  },
  async 'client: what a crash left'(b, o) {
    const t = await client(b, o);
    await say(t); await sleep(200);
    const kept = await t.page.evaluate(() => { const k = Object.keys(localStorage).find(x => x.startsWith('syncview_rs_want')); return [k, localStorage.getItem(k)]; });
    await inS(t.page, '[data-want-no]').click(); await comment(t, 'video');
    const v = JSON.parse(kept[1]); Object.values(v).forEach(q => { q.until = Date.now() - 600000; q.items[0].body = 'Left behind'; });
    const twin = JSON.parse(JSON.stringify(Object.values(v)[0])); twin.id = 'twin1'; twin.items[0].id = 'twin1n'; twin.items[0].body = 'Left in a second tab'; v.twin1 = twin;
    await t.page.addInitScript(([k, x]) => { if (!sessionStorage.getItem('x')) { sessionStorage.setItem('x', '1'); localStorage.setItem(k, x); } }, [kept[0], JSON.stringify(v)]);
    await t.page.reload();
    expect(await change(t, 'video', 'rs1', 'Left behind'), 'sent as a change request on the next visit');
    expect(await until(() => said(t, 'video', 'rs1', 'Left in a second tab').some(n => n.is_tweak), 15000), 'and the one a second tab left on the same part');
    return t;
  },
  async 'client: the window over Month'(b, o) {
    const t = await openClient(b, o, { flags: 'on', polish: true, plain: true, collab: true, project: true, mergeComments: true });
    await t.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && calState.posts.length > 0);
    await t.page.evaluate(() => onCalViewChange('month')); await sleep(600);
    await t.page.evaluate(() => openCalPreview('rs1'));
    await inS(t.page, '#ta').waitFor(); await sleep(500);
    expect(await inS(t.page, '.one-bar .pl-nm').innerText() === 'Why the first second matters' && !await inS(t.page, '.ch-head').count() && !await inS(t.page, '.ap-note').count(), 'the name is in the bar and the extra labels are gone');
    await say(t); await sleep(200);
    expect(await asks(t) === 1, 'the same question');
    await t.page.evaluate(() => closeCalPreview());
    expect(await change(t, 'video'), 'window closed with no answer: a change request');
    return t;
  },
  async 'client: another tab sent it'(b, o) {
    const t = await client(b, o);
    await say(t, 'Once only'); await sleep(300);
    await t.page.evaluate(() => Object.keys(localStorage).filter(k => /^syncview_rs_want_v1/.test(k)).forEach(k => localStorage.removeItem(k)));
    await inS(t.page, '[data-id="rs2"]').first().click(); await sleep(1500);
    expect(!said(t, 'video', 'rs1', 'Once only').length, 'words another tab already sent do not go twice');
    return t;
  },
  async 'client: reply and delete'(b, o) {
    const t = await client(b, o, { thread: true });
    await inS(t.page, '#foldBtn').click(); await sleep(200);
    await inS(t.page, '.pm:not(.you) [data-cp-reply]').first().click();
    expect(/^Reply to /.test(await inS(t.page, '#ta').getAttribute('placeholder')), 'Reply names whom it answers');
    await say(t, 'Good idea'); await sleep(300);
    expect(await asks(t) === 0 && await until(() => ['video', 'graphic', 'caption'].some(p => said(t, p, 'rs1', 'Good idea').some(n => n.parent_id && !n.is_tweak))), 'a reply goes under its message, with no question');
    const own = inS(t.page, '.pm.you[data-cp-note]:visible').last();
    await own.hover(); await own.locator('[data-cp-del]').click();
    expect(await inS(t.page, '.cp-ask').isVisible(), 'their own message can be deleted, after a question');
    return t;
  },
  async 'client: switch off'(b, o) {
    const t = await client(b, o, { plain: false });
    expect(await inS(t.page, '.ch-head').count() === 1 && await inS(t.page, '.hdr-who .sub').count() === 1 && !await inS(t.page, '.pm-c').count(), 'the page as it was');
    await say(t); expect(await comment(t, 'video') && await asks(t) === 0, 'Send message is a comment, with no question');
    return t;
  },
  async 'kasper: no, then a part'(b, o) {
    const t = await kasper(b, o);
    await say(t); await sleep(1300);
    expect(await asks(t) === 1 && await none(t, 'video'), 'the question, and nothing sent yet');
    expect((await inS(t.page, '.pm-q button').allInnerTexts()).join('|') === 'Video|Thumbnail|Caption|No, just a comment', 'it names every part he sees');
    await inS(t.page, '[data-want-no]').click();
    expect(await comment(t, 'video') && card(t).video_status === 'Kasper Approval', 'No: a comment');
    await sleep(600);
    await say(t, 'Make it blue'); await inS(t.page, '[data-to="graphic"]').click();
    expect(await change(t, 'graphic', 'rs1', 'Make it blue') && card(t).video_status === 'Kasper Approval', 'Thumbnail: a change request there, and only there');
    return t;
  },
  async 'kasper: no answer'(b, o) {
    const t = await kasper(b, o);
    await say(t, 'The caption needs a hook'); await sleep(200);
    await inS(t.page, '#qlList [data-id="rs3"]').click();
    expect(await change(t, 'caption', 'rs1', 'The caption needs a hook'), 'another card opened: a change, on the part the words name');
    return t;
  },
  async 'kasper: approves'(b, o) {
    const t = await kasper(b, o);
    await say(t, 'Love this video'); await sleep(200);
    await inS(t.page, '[data-ok="video"]').click();
    expect(await until(() => card(t).video_status === 'Client Approval', 15000) && await until(() => said(t, 'video', 'rs1', 'Love this video').some(n => !n.is_tweak), 15000), 'approved, and the message is a comment');
    await sleep(1000);
    expect(card(t).video_status === 'Client Approval', 'and it stays approved');
    return t;
  },
  async 'kasper: closes the page'(b, o) {
    const t = await kasper(b, o);
    await say(t); await sleep(200);
    await t.page.goto('about:blank'); await sleep(800);
    await t.page.goto(o + '/index.html', { waitUntil: 'domcontentloaded' });
    await kasperTab(t);
    expect(await until(() => change(t, 'video'), 15000) && said(t, 'video').length === 1, 'a change request, there once (' + said(t, 'video').length + ')');
    return t;
  },
  async 'kasper: approves after tweaks with a question open'(b, o) {
    const t = await kasper(b, o);
    await say(t, 'First words'); await sleep(200);
    await pickReviewPart(t.page, 'video'); await openReviewMenu(t.page, 'more');
    await inS(t.page, '[data-alt="aat"][data-for="video"]').click(); await sleep(300);
    await inS(t.page, '#ta').fill('Cut two seconds'); await inS(t.page, '#sendBtn').click();
    expect(await until(() => said(t, 'video', 'rs1', 'Cut two seconds').length), 'the decision and its words are saved');
    expect(await until(() => said(t, 'video', 'rs1', 'First words').some(n => !n.is_tweak)), 'what he said before it is a comment');
    return t;
  },
  async 'kasper: praise for an approved part'(b, o) {
    const t = await kasper(b, o);
    await inS(t.page, '[data-ok="video"]:visible, [data-okp="video"]:visible').first().click();
    await until(() => card(t).video_status === 'Client Approval'); await sleep(1000);
    await say(t, 'Love this video'); await sleep(400);
    expect(await asks(t) === 0, 'nothing is asked about an approved part');
    expect(await until(() => said(t, 'video', 'rs1', 'Love this video').some(n => !n.is_tweak)) && !/Tweaks/.test(card(t).graphic_status + card(t).video_status), 'it is a comment there, and no other part is changed');
    return t;
  },
  async 'kasper: closes the card with a question open'(b, o) {
    const t = await kasper(b, o);
    await say(t, 'Close words'); await sleep(200);
    await inS(t.page, '#closeBtn').click();
    expect(await change(t, 'video', 'rs1', 'Close words'), 'Close card: the words went first, as a change');
    expect(await until(async () => !await inS(t.page, '#qlList [data-id="rs1"], .ql [data-id="rs1"]').count()), 'and the card closed');
    return t;
  },
  async 'kasper: a sample, message then approve'(b, o) {
    const row = { id: 'sx1', client: SLUG, name: 'Fixture sample one', status: 'Kasper Approval', order_index: 1, updated_at: '2026-10-10T12:00:00.000Z',
      video_status: 'Kasper Approval', graphic_status: 'N/A', asset_url: FRAME, thumbnail_url: '', video_deliverable_id: 'del_sx1', video_tweaks: '[]', graphic_tweaks: '[]', comments: [], graphic_comments: [] };
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    const t = await kasper(b, o, { samples: true, routes: async (p, x) => {
      if (x.state.nativeRows) x.state.nativeRows.del_sx1 = { id: 'del_sx1', card_id: 'sx1', client_slug: SLUG, team: 'video', status: 'kasper_approval', updated_at: row.updated_at, status_at: row.updated_at };
      await p.route('**/rest/v1/sample_reviews**', r => r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify([row]) }));
      await p.route('**/functions/v1/sample-review-upsert', async r => {
        if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors, body: '' });
        Object.assign(row, JSON.parse(r.request().postData() || '{}').sample || {}, { updated_at: new Date().toISOString() });
        await sleep(600);
        return r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ ok: true, sample: row }) });
      });
    } });
    await inS(t.page, '[data-id="sx1"]').first().click(); await sleep(800);
    await say(t, 'Sample words'); await sleep(200);
    await inS(t.page, '[data-ok="video"]:visible').first().click();
    expect(await until(() => /Approv/.test(row.video_status) && row.video_status !== 'Kasper Approval' && /Sample words/.test(row.video_tweaks), 15000), 'the sample is approved and the message is saved with it (' + row.video_status + ')');
    return t;
  },
  async 'kasper: closes the card, the message is refused'(b, o) {
    const t = await kasper(b, o);
    await say(t, 'Refused words'); await sleep(200);
    await t.page.route('**/functions/v1/{calendar-upsert,production-write}**', r => r.request().method() === 'OPTIONS' ? r.fallback()
      : r.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: '{"ok":false,"error":"bad_request"}' }));
    await inS(t.page, '#closeBtn').click(); await sleep(5000);
    const box = await inS(t.page, '#ta').inputValue().catch(() => ''), shown = await inS(t.page, '#rsApp').textContent();
    expect(await inS(t.page, '#closeBtn').count() && /Refused words/.test(box + shown), 'the card stays open with his words');
    return t;
  },
  async 'client: scraps a post with a question open'(b, o) {
    const t = await client(b, o);
    await say(t); await sleep(200);
    if (!await inS(t.page, '#cScrapBtn:visible').count()) { console.log('     (no Scrap here)'); return t; }
    await inS(t.page, '#cScrapBtn').click();
    await t.page.locator('#confirmOverlay .brief-action-btn.primary').click();
    expect(await comment(t, 'video') && !said(t, 'video').some(n => n.is_tweak), 'the words are a comment, not a change');
    return t;
  },
  async 'kasper: switch off'(b, o) {
    const t = await kasper(b, o, { plain: false });
    expect(await inS(t.page, '.ch-head').count() === 1 && !await inS(t.page, '.pm-c').count(), 'the page as it was');
    return t;
  },
};
(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const only = process.env.ONLY || '', names = Object.keys(runs).filter(n => n.includes(only));
  const next = async () => {
    for (let n; (n = names.shift());) {
      const log = console.log, t0 = Date.now();
      try {
        const t = await runs[n](browser, origin);
        expect(!t.errors.length, n + ': no page errors ' + t.errors.join(' | '));
        await t.ctx.close();
      } catch (e) { failures.push(n + ': ' + e.message); console.error('FAIL  ' + n + ': ' + String(e.message).split('\n').slice(0, 3).join(' ')); }
      log('[' + n + '] ' + (Date.now() - t0) + ' ms');
    }
  };
  await Promise.all([next(), next(), next(), next()]);
  await browser.close(); server.close();
  console.log(failures.length ? failures.length + ' of ' + checks + ' checks failed' : 'review-stage-plain-chat: ' + checks + ' checks passed');
  process.exit(failures.length ? 1 : 0);
})();
