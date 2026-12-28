'use strict';
/*
 * A CLIENT'S ANSWER ON A SAMPLE IS NEVER LOST (25 Dec 2026). Real browser, a tokened client link, every request answered
 * here. Fictional client, token and sample.
 *  refresh  Approve, and the page is refreshed before anything arrived: it lands by itself, once. FAILED BEFORE: gone.
 *  offline  Approve, a change and a comment with the line down: plain words, no window with a code, and all three land once
 *           when it is back. FAILED BEFORE: "Write may not be saved ... (code: ...)", and nothing was sent again.
 *  together two answers on one sample right after each other, and neither save gets through: both land once.
 *  arrived  a change that had arrived, only its answer was lost: it is on the sample once.
 *  moved    the video is another one by the time the line is back: the approval does not land on it, and the client is told.
 *  newer    the same for a change: the new video keeps its status, and the words go on it as a note.
 *  fixed    a change that had arrived and was made meanwhile: it is not asked a second time.
 *  round    the part went round again behind the same link: the approval does not land on it.
 *  tabs     another tab of the same link sent it: this one's buttons work again.
 *  refused  a refusal is said on the part, with the words still in the box, and is not sent again.
 *  gone     the team took the sample off meanwhile: the client is told, with their words.
 *  comment  after a comment the part's buttons work again. FAILED BEFORE: they stayed grey on a computer.
 *  typing   an answer on one sample meets the cut line while they type on the next: no letter is lost. FAILED BEFORE: the redraw
 *           took the focus, the rest of the words went nowhere and the button could stay grey.
 * One case: ONLY=refresh
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');

const CLIENT = 'Review Fixture', SLUG = 'reviewfixture', TOKEN = 'fixture-review-token';
const T = '2026-10-10T12:00:00.000Z';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
async function until(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(50); } return false; }
const sample = (id, order) => ({ id, client: SLUG, name: 'Fictional sample ' + id, status: 'Client Approval', order_index: order, updated_at: T,
  asset_url: 'https://example.invalid/' + id + '.mp4', thumbnail_url: 'https://example.invalid/' + id + '.jpg',
  video_status: 'Client Approval', graphic_status: 'Client Approval', video_status_at: T, graphic_status_at: T,
  video_deliverable_id: 'del_' + id + '_v', graphic_deliverable_id: 'del_' + id + '_g', video_tweaks: '[]', graphic_tweaks: '[]' });

async function open(browser, origin) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  // cut: every request fails. lose: saves arrive and their answer is lost. refuse: the server says no. hold: saves wait. dying: every request waits, then fails.
  const t = { ctx, rows: [sample('s1', 1), sample('s2', 2)], saves: [], errors: [], cut: false, lose: false, refuse: false, hold: 0, dying: 0 };
  const parts = t.rows.flatMap(r => [['v', 'video'], ['g', 'graphics']].map(([x, team]) => ({ id: 'del_' + r.id + '_' + x, card_id: r.id, client_slug: SLUG, team, origin: 'samples',
    status: 'client_approval', updated_at: T })));
  await ctx.routeWebSocket('**/*', socket => socket.close());
  await ctx.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    const say = (body, status = 200) => route.fulfill({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {});
    if (url.origin === origin) return route.continue();
    if (t.cut) return route.abort();
    if (t.dying) { await sleep(t.dying); return route.abort().catch(() => {}); }
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    if (url.pathname === '/functions/v1/client-token-verify') return say({ ok: true, valid: true, allowed: true, slug: SLUG, display_name: CLIENT,
      view: JSON.parse(request.postData() || '{}').view, strict: true, active: true, protocol: 'syncview-client-entry-v1' });
    if (url.pathname === '/functions/v1/production-write') {
      const b = JSON.parse(request.postData() || '{}'), part = parts.find(p => p.id === b.id) || parts[0];
      if (b.reconcile_only) return say({ ok: true, outcome: 'absent', row: part });
      if (t.hold) { await sleep(t.hold); return route.abort().catch(() => {}); }
      if (t.refuse) return say({ ok: false, error: 'not_allowed_now' }, 409);
      if (b.operation === 'status') part.status = b.status;
      return say({ ok: true, native_committed: true, authority: 'syncview', complete: true, row: part });
    }
    if (/\/rest\/v1\/(production_deliverables_browser_v1|deliverables)$/.test(url.pathname)) return say(parts);
    if (url.pathname === '/functions/v1/sample-review-upsert') {
      const sent = JSON.parse(request.postData() || '{}').sample || {}, row = t.rows.find(r => r.id === sent.id);
      if (t.hold) { await sleep(t.hold); return route.abort().catch(() => {}); }
      if (t.refuse) return say({ ok: false, error: 'not allowed now' }, 400);
      t.saves.push(sent);
      for (const part of ['video', 'graphic']) if (part + '_status' in sent && sent[part + '_status'] !== row[part + '_status']) row[part + '_status_at'] = new Date().toISOString();
      Object.assign(row, sent, { updated_at: new Date().toISOString() });
      return t.lose ? route.abort().catch(() => {}) : say({ ok: true, sample: row });
    }
    if (url.pathname === '/rest/v1/sample_reviews') {
      const id = (url.searchParams.get('id') || '').replace(/^eq\./, '');
      return say(t.rows.filter(r => !id || r.id === id));
    }
    if (url.pathname === '/rest/v1/clients') return say([{ slug: SLUG, display_name: CLIENT, kind: 'client', active: true }]);
    if (url.pathname === '/rest/v1/syncview_runtime_flags') {
      const raw = url.searchParams.get('key') || '', keys = raw.startsWith('in.(') ? raw.slice(4, -1).split(',') : [raw.replace(/^eq\./, '')];
      const on = { clients: [SLUG] }, values = { calendar_upsert_ef_clients: on, sample_review_ef_clients: on, write_ui_reroute_clients: on,
        client_comment_gateway_enabled: { enabled: true }, prod_authority: { video: 'syncview', graphics: 'syncview' } };
      return say(keys.filter(k => values[k]).map(key => ({ key, value: values[key] })));
    }
    if (url.pathname.startsWith('/rest/v1/')) return say([]);
    if (url.pathname.startsWith('/functions/v1/')) return say({ ok: true });
    return route.abort();
  });
  t.page = await ctx.newPage();
  t.page.on('pageerror', e => t.errors.push(String(e.message || e).slice(0, 160)));
  t.go = async () => {
    await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, t: TOKEN, v: 'sample-reviews', sxr: '1' }), { waitUntil: 'domcontentloaded' });
    await t.page.locator('.cal-review-card, .cal-empty').first().waitFor({ timeout: 30000 });
  };
  t.part = async (id, comp) => {
    const card = t.page.locator('.cal-review-card[data-cal-review-pid="' + id + '"]');
    if (!await card.locator('.cal-review-body').count()) await card.locator('.kcard-expand-btn').click();
    return card.locator('.cal-review-panel[data-comp="' + comp + '"]');
  };
  t.approve = async (id, comp) => (await t.part(id, comp)).locator('.cal-review-approve-btn').click();
  t.write = async (id, comp, words, button) => { const part = await t.part(id, comp); await part.locator('textarea').fill(words); await part.locator(button).click(); };
  t.said = () => t.page.evaluate(() => [...document.querySelectorAll('.active, .show, [class*="toast"], [id*="oast"]')].map(e => e.innerText || '').join(' | '));
  // The save has met the cut line. A fixed wait was too short on a busy runner: the line came back first, and the save went straight through.
  t.kept = async () => { if (!await until(async () => /answer is kept/i.test(await t.said()), 15000)) throw new Error('the page never said the answer is kept'); };
  t.back = () => t.page.evaluate(() => window.dispatchEvent(new Event('online')));
  t.row = id => t.rows.find(r => r.id === id);
  t.notes = (id, comp, words) => JSON.parse(t.row(id)[comp + '_tweaks'] || '[]').filter(c => c.body === words).length;
  return t;
}

(async () => {
  const server = await serveStatic();
  const browser = await chromium.launch();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const run = async (name, fn) => {
    if (process.env.ONLY && process.env.ONLY !== name) return;
    const t = await open(browser, origin);
    try { await t.go(); await fn(t); expect(!t.errors.length, name + ': no page errors (' + t.errors.join(' | ') + ')'); }
    catch (e) { expect(false, name + ' stopped: ' + String(e && e.message || e).split('\n')[0]); }
    finally { await t.ctx.close(); }
  };
  const CHANGE = '.cal-review-tweak-btn', COMMENT = '.cal-review-comment-btn';
  try {
    await Promise.all([
      run('refresh', async t => {
        t.hold = 1500;
        await t.approve('s1', 'video'); await sleep(200);
        await t.page.goto('about:blank'); t.hold = 0;
        expect(t.row('s1').video_status === 'Client Approval', 'refresh: nothing had arrived');
        await t.go();
        expect(await until(() => t.row('s1').video_status === 'Approved', 12000), 'refresh: the approval lands by itself (' + t.row('s1').video_status + ')');
        await sleep(1200);
        expect(t.saves.length === 1 && t.row('s1').graphic_status === 'Client Approval' && t.row('s1').client_video_approved_at, 'refresh: once, only that part, with its time (' + t.saves.length + ')');
      }),
      // Their answer on one sample meets the cut line while they type on the next: the redraw takes no letter and not the button.
      run('typing', async t => {
        await t.part('s1', 'video');
        const part = await t.part('s2', 'video'), words = 'Cut the pause at the start, please';
        t.hold = 900;
        await t.approve('s1', 'video');
        await part.locator('textarea').click();
        await t.page.evaluate(() => { window.__box = document.activeElement; });
        await t.page.keyboard.type(words, { delay: 60 });
        await t.kept();
        const seen = await t.page.evaluate(() => ({ redrawn: !window.__box.isConnected, value: document.activeElement.value, top: window.scrollY }));
        expect(seen.redrawn, 'typing: the page was redrawn meanwhile');
        expect(seen.value === words && await part.locator('textarea').inputValue() === words, 'typing: every letter is in the box, and the box still has the focus (' + seen.value + ')');
        expect(await part.locator(CHANGE).isEnabled(), 'typing: Request change can be pressed');
        t.hold = 0; await part.locator(CHANGE).click(); await t.back();
        expect(await until(() => t.row('s2').video_status === 'Tweaks Needed' && t.notes('s2', 'video', words) === 1, 12000), 'typing: and the request arrives with all its words');
      }),
      run('offline', async t => {
        await t.part('s1', 'video'); await t.part('s2', 'video');
        t.cut = true;
        await t.approve('s1', 'video'); await sleep(300);
        await t.write('s2', 'video', 'Cut the pause', CHANGE); await sleep(300);
        await t.write('s2', 'graphic', 'I like this one', COMMENT);
        expect(await until(async () => /answer is kept/i.test(await t.said()), 4000), 'offline: the client reads that the answer is kept (' + (await t.said()).slice(0, 120) + ')');
        await sleep(600);
        expect(!/code:|may not be saved|not confirm/i.test(await t.said()), 'offline: no window with a code');
        t.cut = false; await t.page.evaluate(() => window.dispatchEvent(new Event('online')));
        expect(await until(() => t.row('s1').video_status === 'Approved' && t.row('s2').video_status === 'Tweaks Needed' && t.notes('s2', 'graphic', 'I like this one'), 15000),
          'offline: all three land when the line is back (' + [t.row('s1').video_status, t.row('s2').video_status, t.notes('s2', 'graphic', 'I like this one')] + ')');
        await sleep(1500);
        expect(t.notes('s2', 'video', 'Cut the pause') === 1 && t.notes('s2', 'graphic', 'I like this one') === 1, 'offline: each once');
        expect(!/being sent again|is kept/i.test(await t.said()) && await t.page.evaluate(() => !Object.keys(JSON.parse(localStorage.getItem('sv-client-sample-answers-v1') || '{}')).length), 'offline: and nothing says it is waiting any more');
      }),
      run('together', async t => {
        await t.part('s1', 'video');
        t.dying = 400;   // both saves leave, one behind the other, and neither gets through
        await t.write('s1', 'video', 'Cut the pause', CHANGE); await sleep(250);
        await t.write('s1', 'graphic', 'I like this one', COMMENT);
        expect(await until(async () => /answer is kept/i.test(await t.said()), 8000), 'together: the client reads that the answer is kept');
        await sleep(1200); t.dying = 0; await t.page.evaluate(() => window.dispatchEvent(new Event('online')));
        await until(() => t.row('s1').video_status === 'Tweaks Needed' && t.notes('s1', 'graphic', 'I like this one'), 15000);
        expect(t.row('s1').video_status === 'Tweaks Needed' && t.notes('s1', 'video', 'Cut the pause') === 1 && t.notes('s1', 'graphic', 'I like this one') === 1,
          'together: two quick answers on one sample both land, once (' + [t.row('s1').video_status, t.notes('s1', 'video', 'Cut the pause'), t.notes('s1', 'graphic', 'I like this one')] + ')');
      }),
      run('arrived', async t => {
        t.lose = true;
        await t.write('s1', 'video', 'Cut the pause', CHANGE);
        await until(() => t.saves.length, 6000); await sleep(200); t.lose = false;
        await t.go(); await sleep(4000);
        expect(t.row('s1').video_status === 'Tweaks Needed' && t.notes('s1', 'video', 'Cut the pause') === 1, 'arrived: the change is on the sample once (' + t.notes('s1', 'video', 'Cut the pause') + ')');
      }),
      run('moved', async t => {
        await t.part('s1', 'video'); t.cut = true;
        await t.approve('s1', 'video'); await t.kept();
        t.row('s1').asset_url = 'https://example.invalid/new-version.mp4';
        t.cut = false; await t.page.evaluate(() => window.dispatchEvent(new Event('online')));
        expect(await until(async () => /changed while your approval was waiting/i.test(await t.said()), 8000), 'moved: the client is told');
        expect(t.row('s1').video_status === 'Client Approval' && !t.saves.length, 'moved: the new video is not approved');
        expect(await (await t.part('s1', 'video')).locator('.cal-review-approve-btn').isEnabled(), 'moved: and can be answered');
      }),
      run('newer', async t => {
        await t.part('s1', 'video'); t.cut = true;
        await t.write('s1', 'video', 'Cut the pause', CHANGE); await t.kept();
        t.row('s1').asset_url = 'https://example.invalid/new-version.mp4';
        t.cut = false; await t.back();
        expect(await until(() => t.notes('s1', 'video', 'Cut the pause') === 1, 8000), 'newer: the words are on the sample once, as a note');
        expect(await until(async () => /as a note for your team/i.test(await t.said()), 4000), 'newer: the client reads that');
        expect(t.row('s1').video_status === 'Client Approval', 'newer: the new video still waits for them (' + t.row('s1').video_status + ')');
        expect(await until(async () => (await t.part('s1', 'video')).locator('.cal-review-approve-btn').isEnabled(), 4000), 'newer: and can be approved');
      }),
      run('fixed', async t => {
        t.lose = true;
        await t.write('s1', 'video', 'Cut the pause', CHANGE);
        await until(() => t.row('s1').video_status === 'Tweaks Needed', 6000); await sleep(200); t.lose = false;
        await t.page.goto('about:blank');
        const saves = t.saves.length, row = t.row('s1');
        Object.assign(row, { asset_url: 'https://example.invalid/fixed.mp4', video_status: 'Client Approval', video_status_at: new Date().toISOString(),
          video_tweaks: JSON.stringify(JSON.parse(row.video_tweaks).map(c => Object.assign(c, { done: true }))) });
        await t.go(); await sleep(3500);
        expect(row.video_status === 'Client Approval' && t.saves.length === saves, 'fixed: a change that was made meanwhile is not asked again (' + row.video_status + ')');
      }),
      run('round', async t => {
        await t.write('s1', 'video', 'I like this one', COMMENT); await until(() => t.saves.length, 6000); await sleep(400);
        t.cut = true; await t.approve('s1', 'video'); await t.kept();
        t.row('s1').video_status_at = new Date().toISOString();   // round again, behind the same link
        t.cut = false; await t.back();
        expect(await until(async () => /changed while your approval was waiting/i.test(await t.said()), 8000) && t.row('s1').video_status === 'Client Approval',
          'round: an approval does not land on a later round, also after a comment');
      }),
      run('tabs', async t => {
        await t.part('s1', 'video');
        const other = await t.ctx.newPage(); t.cut = true;
        await t.write('s1', 'video', 'Cut the pause', CHANGE);
        expect(await until(async () => /answer is kept/i.test(await t.said()), 6000), 'tabs: the answer waits');
        await t.page.evaluate(() => { window.svHoldFetch = window.fetch; window.fetch = () => Promise.reject(new TypeError('Failed to fetch')); });   // this tab stays behind
        t.cut = false; await other.goto(t.page.url());
        expect(await until(() => t.row('s1').video_status === 'Tweaks Needed', 9000), 'tabs: the other tab sent it');
        await t.page.evaluate(() => { window.fetch = window.svHoldFetch; }); await t.back();
        expect(await until(async () => !await t.page.evaluate(() => _sxrReviewState.saving['s1|video']) && !/is kept/i.test(await t.said()), 6000), 'tabs: this one lets go of it');
        expect(t.notes('s1', 'video', 'Cut the pause') === 1, 'tabs: once');
      }),
      run('refused', async t => {
        t.refuse = true;
        await t.write('s1', 'video', 'Cut the pause', CHANGE);
        const part = await t.part('s1', 'video');
        expect(await until(async () => (await part.locator('.cal-review-panel-err').count()) && await part.locator('textarea').inputValue() === 'Cut the pause', 6000), 'refused: said on the part, the words still in the box');
        const words = await t.page.evaluate(() => [...document.querySelectorAll('.cal-review-panel-err, #confirmOverlay')].map(e => e.innerText).join(' '));
        expect(/went wrong on our side/i.test(words) && !/code|SMM|owner|SyncView|Drive|not_allowed/i.test(words), 'refused: in the client\'s words, never the team\'s: ' + words);
        t.refuse = false; await t.page.evaluate(() => window.dispatchEvent(new Event('online'))); await sleep(1500);
        expect(!t.saves.length, 'refused: not sent again by itself');
        // The next answer on that part still knows its round.
        await t.page.locator('#confirmYes').click();
        await part.locator('textarea').fill('');
        t.cut = true; await t.approve('s1', 'video'); await t.kept();
        t.row('s1').video_status_at = new Date().toISOString();
        t.cut = false; await t.back();
        expect(await until(async () => /changed while your approval was waiting/i.test(await t.said()), 8000) && t.row('s1').video_status === 'Client Approval',
          'refused: an approval after it does not land on a later round');
      }),
      run('gone', async t => {
        await t.part('s1', 'video'); t.cut = true;
        await t.write('s1', 'video', 'Cut the pause', CHANGE); await t.kept();
        t.rows.shift();
        t.cut = false; await t.page.evaluate(() => window.dispatchEvent(new Event('online')));
        expect(await until(async () => /no longer here[\s\S]*Cut the pause/i.test(await t.said()), 8000), 'gone: the client is told, with their words');
      }),
      run('comment', async t => {
        await t.write('s1', 'video', 'I like this one', COMMENT);
        await until(() => t.saves.length, 6000);
        const approve = (await t.part('s1', 'video')).locator('.cal-review-approve-btn');
        expect(await until(() => approve.isEnabled(), 4000), 'comment: Approve works again after a comment');
      }),
    ]);
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error('\nsamples-client-never-lost-browser: ' + failures.length + ' check(s) failed'); process.exit(1); }
  console.log('\nsamples-client-never-lost-browser: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });
