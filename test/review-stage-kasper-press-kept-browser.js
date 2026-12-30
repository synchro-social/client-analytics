'use strict';
/*
 * NOTHING KASPER PRESSES IS LOST (owner, 21 Dec 2026: "nothing should be ever lost, every interaction with the cards").
 * Every press on his review page is written down in the browser before it is sent (306) and goes again by itself until the
 * server has it: after a refresh, with no internet, and when the next card is already open. Real browser, offline, the
 * shared review-stage backend. It takes the place of the two "sent again after a reload" suites of 7 Dec, which allowed one
 * second try and only for Approve and "Tweaks are on Frame".
 *  1. The server never got it and the page reloads: approve, Approve all, a change, Tweaks are on Frame, two messages, Close
 *     and Scrap are each sent again by themselves and land exactly once.
 *  2. The server got it and answers after the reload: nothing is saved a second time.
 *  3. The second page is reloaded too, before anything was answered: the third page still lands it, once.
 *  4. He presses Approve again himself right after the reload: one save, not two.
 *  5. He leaves the board while his approval waits: it still lands.
 *  6. Approve all and straight on to the next card: all three parts land.
 *  7. No internet for a few seconds: Approve all lands by itself and the page never says it was not saved.
 *  8. The part changed after he pressed: nothing is approved, and the page says so.
 *  9. Words not sent yet are still in their card's box after a reload; a second message can be typed right after the first.
 * 10. Approve, Undo and a change request at once, then two reloads: the change lands once and nothing says it was refused.
 * 12. His computer's clock is minutes behind or ahead of the server's: every kind of press still lands, once.
 * 15. He leaves for another SyncView page by its address: every kind of press lands from there, once, and never when somebody
 *     else is signed in. FAILED ON MAIN: it waited until his review page was opened again.
 * 16. The part changed meanwhile, or the save is refused: that page says so, and a refusal is still on his board later.
 * 17. He is back on his review page while that page's save still runs: it lands once and the card does not wait again.
 * 18. The same from the graphics, video and Alfred's boards: what was pressed there lands from any other SyncView page, once.
 *     FAILED ON MAIN: it waited until that board was opened again.
 * 19. No internet for more than a minute, a change on one part and an approval of another (or three approvals): each goes by
 *     itself and lands, and nothing says a part changed. FAILED ON MAIN: the later press was refused.
 * 20. His review page open in two windows, on the same card: words typed in one are still there after the other left the card
 *     with an empty box and this one was refreshed, and words sent from one do not wait in the other to be sent again.
 *     FAILED ON MAIN: the first were gone, the second stayed.
 * 21. A change asked on a part in one window, and Approve pressed on it in the other before that one has heard: the change
 *     stands and he is told. FAILED ON MAIN: the video went to the client.
 * 11. The row under the video is drawn again while he types (the Undo message comes and goes): every letter stays.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, STAFF, open, inS, sleep } = require('./fixtures/review-stage-fixture.js');
const failures = [];
function expect(v, m) { if (!v) { failures.push(m); console.error('FAIL  ' + m); } else console.log('  ok  ' + m); }
const ONLY = process.env.PRESS_CASE ? new RegExp('^(' + process.env.PRESS_CASE + ')$') : null;
const KASPER = { stage: 'kasper', flags: 'on', staff: STAFF, layout2: true, fast: true, expectNew: true, linkedParts: true, mergeComments: true, nativeReceipts: true, project: true, width: 1440 };
const card = (t, id = 'rs1') => t.state.cards.find(c => c.id === id);
const PARTS = ['video', 'graphic', 'caption'];
const words = c => PARTS.map(k => c[k + '_status']).join(', ');
const notes = (t, id) => PARTS.flatMap(k => { const c = card(t, id), raw = c[k + '_tweaks'] || c[k + '_comments'] || '[]'; return typeof raw === 'string' ? JSON.parse(raw) : raw; });
const times = (t, body) => notes(t).filter(n => n.body === body).length;
const bodies = t => t.state.gateway.map(b => { try { return JSON.parse(b); } catch (e) { return {}; } });
// What the server carried out: one per request id. A resend carries the same id and is answered from the first.
const statuses = t => { const seen = new Set(); return bodies(t).filter(b => b.operation === 'status' && !b.reconcile_only && !seen.has(b.request_id) && seen.add(b.request_id)); };
async function until(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(100); } return false; }
const press = (t, sel) => inS(t.page, sel).first().click();
const settled = t => until(() => t.page.evaluate(() => !window.svReviewSaveBusy()).catch(() => false), 20000);
async function goKasper(t, origin, query = '') {
  await t.page.goto(origin + '/index.html' + query, { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
  await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([name]); } catch (e) {} navTo('kasper'); }, CLIENT);
  await t.page.waitForFunction(() => { const r = (document.getElementById('svReviewStage') || {}).shadowRoot; return !!(r && r.querySelector('#l2bar button')) && !_kasperState.loading && !_kasperState.freshUnpainted; }, null, { timeout: 30000 });
}
// Any other SyncView page, opened by its address: his review page is never on it.
async function goCalendar(t, origin, who) {
  await t.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
  await t.page.evaluate(([name, id]) => {
    if (id) { const now = _syncviewStaffIdentityLoad(); _syncviewStaffIdentityMem = Object.assign({}, now, { member: Object.assign({}, now.member, { id }) }); }
    try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([name]); } catch (e) {} navTo('calendar');
  }, [CLIENT, who || '']);
}
const sentAll = t => until(() => t.page.evaluate(() => !svKasperSaveBusy()).catch(() => false), 20000);   // the same, where the review page never loaded
const said = (t, re) => t.page.evaluate(src => new RegExp(src).test(document.body.innerText), re.source);
// The old page's requests that the server was holding never arrive.
function release(t) { t.state.gatewayHang = false; t.state.writeHang = false; const h = t.state.hung || []; t.state.hung = []; h.forEach(f => f()); }

const type = async (t, text) => { await t.page.keyboard.type(text); await t.page.keyboard.press('Enter'); };
const menu = async (t, id) => { await press(t, '#' + id); };
const PRESSES = {
  approve: { go: t => press(t, '[data-ok="video"]'), landed: t => card(t).video_status === 'Client Approval', once: t => statuses(t).length === 1 },
  'approve all': { go: t => press(t, '#approveTogether'), landed: t => PARTS.every(k => card(t)[k + '_status'] === 'Client Approval'), once: t => statuses(t).length === 2 },
  'a change': { go: async t => { await press(t, '[data-chg="video"]'); await type(t, 'Cut the pause'); }, landed: t => card(t).video_status === 'Tweaks Needed' && times(t, 'Cut the pause') > 0, once: t => times(t, 'Cut the pause') === 1 },
  'Tweaks are on Frame': { go: async t => { await press(t, '[data-rpop="frame"]'); await press(t, '[data-frame="video"]'); }, landed: t => card(t).video_status === 'Tweaks Needed', once: t => notes(t).filter(n => /frame/i.test(n.body)).length === 1 },
  'two messages': { go: async t => { await press(t, '#ta'); await type(t, 'First message'); await type(t, 'Second message'); }, landed: t => times(t, 'First message') > 0 && times(t, 'Second message') > 0, once: t => times(t, 'First message') === 1 && times(t, 'Second message') === 1 },
  close: { go: t => menu(t, 'closeBtn'), landed: t => !!card(t).kasper_closed_at, once: t => card(t).video_status === 'Kasper Approval' },
  scrap: { go: async t => { await menu(t, 'scrapBtn'); await sleep(400); if (!(await inS(t.page, '#scrapBtn').first().isVisible().catch(() => false))) await press(t, '[data-rpop="card"]'); await press(t, '#scrapBtn'); }, landed: t => PARTS.every(k => card(t)[k + '_status'] === 'N/A'), once: t => notes(t).filter(n => /scrapped/i.test(n.body)).length === 1 },
};

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const run = async (n, title, fn, opt) => {
    if (ONLY && !ONLY.test(n)) return;
    console.log('--- ' + n + '. ' + title + ' ---');
    const t = await open(browser, origin, Object.assign({}, KASPER, opt));
    try { await goKasper(t, origin); await fn(t); }
    catch (e) { expect(false, n + ': ' + title + ' threw ' + String(e && e.message || e).split('\n')[0]); }
    finally { release(t); await t.ctx.close(); }
  };
  const hold = t => { t.state.gatewayHang = true; t.state.writeHang = true; };
  try {
    for (const [name, p] of Object.entries(PRESSES)) await run('1', name + ', cut off by a reload', async t => {
      hold(t);
      await p.go(t);
      await sleep(40);
      await t.page.goto('about:blank');
      release(t);
      expect(!p.landed(t), '1: ' + name + ': the server has nothing yet');
      await goKasper(t, origin);
      expect(await until(() => p.landed(t), 20000), '1: ' + name + ' was sent again by itself and landed (' + words(card(t)) + ')');
      await settled(t);
      expect(p.once(t), '1: ' + name + ' landed exactly once');
    });

    await run('2', 'the server got it and answers after the reload', async t => {
      t.state.gatewayDelay = 2500;
      await PRESSES.approve.go(t);
      await sleep(600);
      await goKasper(t, origin);
      await until(() => PRESSES.approve.landed(t), 15000);
      await sleep(4000);
      await settled(t);
      expect(PRESSES.approve.landed(t) && statuses(t).length === 1, '2: saved once (' + statuses(t).length + ')');
    });

    await run('3', 'the second page is reloaded too', async t => {
      hold(t);
      await PRESSES['approve all'].go(t);
      await sleep(40);
      await goKasper(t, origin);
      await sleep(1000);
      await t.page.goto('about:blank');
      release(t);
      await goKasper(t, origin);
      expect(await until(() => PRESSES['approve all'].landed(t), 20000), '3: the third page lands it (' + words(card(t)) + ')');
      await settled(t);
      expect(PRESSES['approve all'].once(t), '3: once (' + statuses(t).length + ' status saves)');
    });

    await run('4', 'he presses Approve again himself right after the reload', async t => {
      hold(t);
      await PRESSES.approve.go(t);
      await sleep(40);
      await t.page.goto('about:blank');
      release(t);
      t.state.gatewayDelay = 1500;
      await goKasper(t, origin);
      await inS(t.page, '[data-ok="video"]').first().click({ timeout: 1500, force: true }).catch(() => {});   // already answered on screen is fine too
      await until(() => PRESSES.approve.landed(t), 15000);
      await settled(t);
      expect(PRESSES.approve.landed(t) && statuses(t).length === 1, '4: one save (' + statuses(t).length + ')');
    });

    await run('5', 'he leaves the board while his approval waits', async t => {
      t.state.writeOffline = true; await t.ctx.setOffline(true);
      await PRESSES.approve.go(t);
      await sleep(300);
      await t.page.evaluate(() => navTo('calendar'));
      await sleep(500);
      t.state.writeOffline = false; await t.ctx.setOffline(false);
      expect(await until(() => PRESSES.approve.landed(t), 20000), '5: it still lands (' + words(card(t)) + ')');
    });

    await run('6', 'Approve all and straight on to the next card', async t => {
      t.state.gatewayDelay = 1200;
      await PRESSES['approve all'].go(t);
      await sleep(150);
      const next = await inS(t.page, '#qlList [data-id]:not([data-id="rs1"])').first().getAttribute('data-id');
      await press(t, '#qlList [data-id="' + next + '"]');
      expect(await until(() => PRESSES['approve all'].landed(t), 20000), '6: every part landed (' + words(card(t)) + ')');
      await settled(t);
      expect(PRESSES['approve all'].once(t) && card(t, next).video_status !== 'Client Approval', '6: once, and the next card is untouched');
    });

    await run('7', 'no internet for a few seconds', async t => {
      t.state.writeOffline = true; await t.ctx.setOffline(true);
      await PRESSES['approve all'].go(t);
      await sleep(3000);
      t.state.writeOffline = false; await t.ctx.setOffline(false);
      expect(await until(() => PRESSES['approve all'].landed(t), 20000), '7: it lands by itself (' + words(card(t)) + ')');
      await settled(t);
      const said = await t.page.evaluate(() => document.body.innerText + ' ' + document.getElementById('svReviewStage').shadowRoot.textContent);
      expect(!/not saved|may not be saved/i.test(said.replace(/[\s\S]*<\/style>/, '')), '7: nothing says it was not saved');
    });

    for (const [name, p] of Object.entries({ 'approve all': PRESSES['approve all'], 'a change': PRESSES['a change'], 'two messages': PRESSES['two messages'] })) await run('13', name + ', somebody else signs in while it waits', async t => {
      const signIn = id => t.page.evaluate(id => { const now = _syncviewStaffIdentityLoad(); _syncviewStaffIdentityMem = Object.assign({}, now, { member: Object.assign({}, now.member, { id }) }); }, id);
      const me = await t.page.evaluate(() => _syncviewStaffIdentityLoad().member.id), before = JSON.stringify(card(t));
      t.state.writeOffline = true; await t.ctx.setOffline(true);
      await p.go(t);
      await sleep(1500);
      await signIn('00000000-0000-4000-8000-0000000000ff');
      t.state.writeOffline = false; await t.ctx.setOffline(false);
      await settled(t); await sleep(1500);
      expect(JSON.stringify(card(t)) === before && !statuses(t).length, '13: ' + name + ': nothing goes under the other name');
      const said = await t.page.evaluate(() => document.body.innerText + ' ' + document.getElementById('svReviewStage').shadowRoot.textContent);
      expect(!/not saved|may not be saved/i.test(said.replace(/[\s\S]*<\/style>/, '')), '13: ' + name + ': and nothing is said to them');
      await signIn(me);
      await goKasper(t, origin);
      expect(await until(() => p.landed(t), 20000), '13: ' + name + ': it lands once he is back');
      await settled(t);
      expect(p.once(t), '13: ' + name + ': once');
    });
    await run('14', 'All, then the card is sent to him again in the same visit', async t => {
      await PRESSES['approve all'].go(t);
      expect(await until(() => PRESSES['approve all'].landed(t), 20000), '14: all of it lands');
      await settled(t);
      await t.page.evaluate(() => navTo('calendar')); await sleep(500);
      const at = new Date(Date.now() + 1000).toISOString();
      PARTS.forEach(k => Object.assign(card(t), { [k + '_status']: 'Kasper Approval', [k + '_status_at']: at }));
      Object.assign(card(t), { status: 'Kasper Approval', updated_at: at });
      await t.page.evaluate(() => { navTo('kasper'); _kasperLoadReview({ force: true }); });
      expect(await until(() => inS(t.page, '#approveTogether').first().isVisible().catch(() => false), 15000), '14: All is offered again');
      await press(t, '#approveTogether');
      expect(await until(() => PRESSES['approve all'].landed(t), 20000), '14: and it lands');
    });
    const cutOff = async (t, p) => { hold(t); await p.go(t); await sleep(40); await t.page.goto('about:blank'); release(t); };
    for (const [name, p] of Object.entries(PRESSES).filter(([name]) => !/^(approve|Tweaks are on Frame)$/.test(name))) await run('15', name + ', and he opens another SyncView page', async t => {
      await cutOff(t, p);
      expect(!p.landed(t), '15: ' + name + ': the server has nothing yet');
      await goCalendar(t, origin);
      expect(await until(() => p.landed(t), 25000), '15: ' + name + ' lands from there (' + words(card(t)) + ')');
      await sentAll(t); await sleep(500);
      expect(p.once(t) && !(await t.page.evaluate(() => !!document.getElementById('kasperContent'))), '15: ' + name + ': once, without his review page');
      expect(!(await said(t, /not saved|did not go through/i)) && !t.errors.length, '15: ' + name + ': nothing says it was refused (' + t.errors.join(' | ') + ')');
    });
    await run('15', 'somebody else is signed in on that page', async t => {
      const before = JSON.stringify(card(t));
      await cutOff(t, PRESSES['approve all']);
      await goCalendar(t, origin, '00000000-0000-4000-8000-0000000000ff');
      await sleep(9000);
      expect(JSON.stringify(card(t)) === before && !statuses(t).length, '15: nothing goes under the other name');
    });
    await run('16', 'the part changed before the other page is open', async t => {
      await cutOff(t, PRESSES.approve);
      Object.assign(card(t), { asset_url: 'https://f.io/anothercut', video_status_at: new Date().toISOString(), updated_at: new Date().toISOString() });
      await goCalendar(t, origin);
      expect(await until(() => said(t, /changed after you pressed/), 20000), '16: that page says it changed');
      expect(card(t).video_status === 'Kasper Approval' && !statuses(t).length, '16: the cut he never saw is not approved');
    });
    await run('16', 'the save is refused on the other page', async t => {
      await cutOff(t, PRESSES.approve);
      t.state.refusal = { code: 'fixture_refused', status: 403 };
      await goCalendar(t, origin);
      expect(await until(() => said(t, /Not saved/), 20000), '16: a refusal is said on that page');
      await sentAll(t);
      t.state.refusal = null;
      await goKasper(t, origin);
      expect(await t.page.evaluate(() => Object.values(_kasperState.saveAlerts || {}).some(a => a.pid === 'rs1')), '16: and it is on his board when he opens it');
    });
    await run('17', 'he is back on his review page while it still saves', async t => {
      await cutOff(t, PRESSES['approve all']);
      Object.assign(t.state, { gatewayDelay: 4000, writeDelay: 1500 });
      await goCalendar(t, origin);
      expect(await until(() => t.page.evaluate(() => svKasperSaveBusy()), 20000), '17: the other page is sending');
      await t.page.evaluate(() => navTo('kasper'));
      expect(await until(() => PRESSES['approve all'].landed(t), 25000), '17: all of it lands (' + words(card(t)) + ')');
      await sentAll(t); await sleep(1500);
      expect(PRESSES['approve all'].once(t), '17: once (' + statuses(t).length + ' status saves)');
      expect(!(await t.page.evaluate(() => _kasperState.items.some(i => i.post.id === 'rs1' && ['video', 'graphic', 'caption'].some(k => i.post[k + '_status'] === 'Kasper Approval')))), '17: the card does not wait for him again');
    });
    /* The side boards: the same page at another address, so any other SyncView page has none of their rules. */
    const BOARDS = { graphics: ['graphic', 'Rocio Approval', 'rocio_approval', 'For SMM Approval'], video: ['video', 'Video Review', 'video_review', 'For SMM Approval'], alfred: ['video', 'Alfred Review', 'alfred_review', 'Kasper Approval'] };
    for (const [board, [part, at, native, next]] of Object.entries(BOARDS)) {
      const wait = async t => {
        card(t)[part + '_status'] = at;
        Object.values(t.state.nativeRows).filter(r => r.id === card(t)[part + '_deliverable_id']).forEach(r => { r.status = native; });
        await t.page.goto('about:blank');
        await goKasper(t, origin, '?board=' + board);
      };
      const approve = { go: t => press(t, '[data-ok="' + part + '"]') };
      await run('18', 'approved on the ' + board + ' board, and another SyncView page is opened', async t => {
        await wait(t);
        await cutOff(t, approve);
        expect(card(t)[part + '_status'] === at, '18: ' + board + ': the server has nothing yet');
        await goCalendar(t, origin);
        // The note that tells a killed page (120, 30 Dec 2026) has a time in it that moves by itself: whose note it is must stay.
        const mine = () => t.page.evaluate(() => [history.length, localStorage.getItem('syncview_nav'), JSON.stringify(Object.entries(sessionStorage)
          .map(([k, v]) => k === 'syncview_tab_open_v1' ? [k, JSON.parse(v).tab, JSON.parse(v).open] : [k, v]).sort())].join(' '));
        await sleep(1500);
        const before = await mine();
        expect(await until(() => card(t)[part + '_status'] === next, 30000), '18: ' + board + ': the approval lands from there (' + card(t)[part + '_status'] + ')');
        expect(await until(() => t.page.evaluate(() => !document.querySelector('iframe[name="sv-board-presses"]') && !Object.keys(localStorage).some(k => /^syncview_kasper_press_v1/.test(k))), 15000), '18: ' + board + ': and nothing of it is left behind');
        expect(statuses(t).length === 1 && await mine() === before, '18: ' + board + ': once, and this tab is as it was: Back, the page it opens on, its own notes (' + statuses(t).length + ')');
        expect(!(await said(t, /not saved|did not go through/i)) && !t.errors.length, '18: ' + board + ': nothing says it was refused (' + t.errors.join(' | ') + ')');
      });
      if (board === 'graphics') await run('18', 'the thumbnail changed before the other page is open', async t => {
        await wait(t);
        await cutOff(t, approve);
        Object.assign(card(t), { thumbnail_url: 'https://f.io/anotherpicture', graphic_status_at: new Date().toISOString(), updated_at: new Date().toISOString() });
        await goCalendar(t, origin);
        expect(await until(() => said(t, /changed after you pressed/), 25000), '18: the page in front says it changed');
        expect(card(t).graphic_status === at && !statuses(t).length, '18: the picture never seen is not approved');
      });
    }
    await run('8', 'the part changed after he pressed', async t => {
      hold(t);
      await PRESSES.approve.go(t);
      await sleep(40);
      await t.page.goto('about:blank');
      release(t);
      Object.assign(card(t), { asset_url: 'https://f.io/anothercut', video_status_at: new Date().toISOString(), updated_at: new Date().toISOString() });
      await goKasper(t, origin);
      expect(await until(() => t.page.evaluate(() => /changed after you pressed/.test(document.body.innerText)), 8000), '8: the page says it changed');
      await settled(t);
      expect(card(t).video_status === 'Kasper Approval' && !statuses(t).length, '8: the cut he never saw is not approved');
    });

    await run('9', 'words in the box', async t => {
      await press(t, '[data-chg="video"]');
      await t.page.keyboard.type('Half a thought');
      await goKasper(t, origin);
      expect(await inS(t.page, '#ta').inputValue() === 'Half a thought', '9: the words are back in the box after a reload');
      expect(!notes(t).some(n => n.body === 'Half a thought'), '9: and nothing was sent');
    });

    await run('10', 'Undo and a change at once, then two reloads', async t => {
      t.state.gatewayDelay = 700;
      await PRESSES.approve.go(t);
      await press(t, '[data-undo="video"]');
      await PRESSES['a change'].go(t);
      await sleep(300);
      await goKasper(t, origin);
      await sleep(500);
      await goKasper(t, origin);
      expect(await until(() => PRESSES['a change'].landed(t), 20000), '10: the change landed (' + words(card(t)) + ')');
      await settled(t);
      expect(PRESSES['a change'].once(t), '10: once');
      expect(!(await t.page.evaluate(() => /changed after you pressed|did not go through/i.test(document.body.innerText))), '10: and nothing says it was refused');
    });

    for (const off of [-5, 5]) for (const [name, p] of Object.entries(PRESSES)) await run('12', name + ', his clock ' + (off < 0 ? 'behind' : 'ahead'), async t => {
      await t.page.addInitScript(ms => { const D = Date; window.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + ms); } static now() { return D.now() + ms; } }; }, off * 60000);
      PARTS.forEach(k => { card(t)[k + '_status_at'] = new Date(Date.now() - 60000).toISOString(); });
      Object.values(t.state.nativeRows).forEach(r => { r.status_at = r.updated_at = new Date(Date.now() - 60000).toISOString(); });
      await goKasper(t, origin);
      await p.go(t);
      expect(await until(() => p.landed(t), 12000), '12: ' + name + ' lands (' + words(card(t)) + ')');
      await settled(t);
      expect(p.once(t), '12: once');
    });

    for (const [name, asks, now] of [
      ['a change, then an approval', ['chg video', 'ok graphic'], ['Tweaks Needed', 'Client Approval', 'Kasper Approval']],
      ['three approvals', ['ok video', 'ok graphic', 'ok caption'], ['Client Approval', 'Client Approval', 'Client Approval']],
    ]) await run('19', name + ', more than a minute without internet', async t => {
      await t.page.addInitScript(() => { const D = Date; window.__ahead = 0; window.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + window.__ahead); } static now() { return D.now() + window.__ahead; } }; });
      await goKasper(t, origin);
      t.state.writeOffline = true;
      await t.ctx.setOffline(true);
      for (const ask of asks) {
        const [act, part] = ask.split(' ');
        await press(t, '[data-' + act + '="' + part + '"]');
        if (act === 'chg') await type(t, 'Cut the pause');
        await sleep(400);
      }
      await t.page.evaluate(() => { window.__ahead = 70000; });   // a minute later, a press is checked against the card again
      t.state.writeOffline = false;
      await t.ctx.setOffline(false);
      expect(await until(() => PARTS.every((k, i) => card(t)[k + '_status'] === now[i]), 20000), '19: ' + name + ': all land (' + words(card(t)) + ')');
      await settled(t);
      expect(!(await said(t, /changed after you pressed|NOT saved|Not saved/)), '19: ' + name + ': nothing says one was refused');
      expect(statuses(t).length === 2 && (asks.length === 3 || times(t, 'Cut the pause') === 1), '19: ' + name + ': each once');
    }, { staleGuard: true });

    const box = page => inS(page, '#ta').inputValue();
    const second = async t => { const w = Object.assign({}, t, { page: await t.ctx.newPage() }); await goKasper(w, origin); return w; };
    await run('20', 'two windows, words in the box', async t => {
      const w = await second(t);
      await press(w, '[data-chg="video"]');
      await w.page.keyboard.type('Typed during a call');
      await t.page.bringToFront();
      await press(t, '#qlList [data-id]:not([aria-current="true"])');
      await sleep(300);
      await w.page.bringToFront();
      await goKasper(w, origin);
      expect(await box(w.page) === 'Typed during a call', '20: the words are still in their own window after a refresh ("' + await box(w.page) + '")');
      await goKasper(t, origin);
      expect(await box(t.page) === 'Typed during a call', '20: a window opened later has them too');
      await press(t, '#ta');
      await t.page.keyboard.press('Enter');
      expect(await until(() => times(t, 'Typed during a call') === 1, 12000), '20: sent from one window');
      await settled(t);
      expect(await box(w.page) === '', '20: they do not wait in the other one ("' + await box(w.page) + '")');
      await press(w, '#ta');
      await w.page.keyboard.type('Other words');
      await sleep(300);
      expect(await box(w.page) === 'Other words' && await box(t.page) === '', '20: what is typed next stays where it is typed');
      await w.page.close();
    });

    await run('21', 'two windows, a change in one and Approve in the other', async t => {
      const w = await second(t);
      await w.page.evaluate(() => { _kasperLoadReview = () => Promise.resolve(); }).catch(() => {});
      await PRESSES['a change'].go(t);
      expect(await until(() => PRESSES['a change'].landed(t), 12000), '21: the change landed');
      await settled(t);
      await w.page.bringToFront();
      const before = await inS(w.page, '[data-ok="video"]').count();
      expect(before > 0, '21: the other window has not heard yet');
      if (before) await press(w, '[data-ok="video"]');
      await until(() => said(w, /already at Tweaks Needed/), 8000);
      await settled(w);
      expect(card(t).video_status === 'Tweaks Needed' && !statuses(t).some(b => b.status === 'client_approval'), '21: the video stays with the change (' + words(card(t)) + ')');
      expect(await said(w, /already at Tweaks Needed, so your approval was not applied/), '21: and he is told');
      await press(w, '[data-ok="graphic"]');
      expect(await until(() => card(t).graphic_status === 'Client Approval', 12000), '21: the next part he approves there lands');
      await w.page.close();
    });

    await run('22', 'Undo after the client has already answered', async t => {
      await press(t, '[data-ok="caption"]');
      expect(await until(() => card(t).caption_status === 'Client Approval', 12000), '22: the approval landed');
      await settled(t);
      card(t).caption_status = 'Tweaks Needed'; card(t).caption_status_at = card(t).updated_at = new Date().toISOString();
      await press(t, '[data-undo="caption"]');
      expect(await until(() => said(t, /Someone changed this card after you approved it, so your approval was not undone/), 12000), '22: he is told in plain words that it was not undone');
      expect(!(await said(t, /revert to the sheet|Undo failed/)), '22: nothing reads like a broken page');
      expect(card(t).caption_status === 'Tweaks Needed', '22: the client\'s answer stands (' + words(card(t)) + ')');
    }, { staleGuard: true });

    // The client's answer on a video: the server compares nothing there, and it can be on his page already.
    for (const [how, answer] of [['his page has not heard', 'Approved'], ['his page has heard', 'Tweaks Needed']]) await run('23', 'Undo after the client has answered the video, ' + how, async t => {
      await press(t, '[data-ok="video"]');
      expect(await until(() => card(t).video_status === 'Client Approval', 12000), '23: the approval landed');
      await settled(t);
      card(t).video_status = answer; card(t).video_status_at = card(t).updated_at = new Date().toISOString();
      if (/has heard/.test(how)) await t.page.evaluate(a => { const it = _kasperState.items.find(x => x.post.id === 'rs1'); if (!it) throw new Error('the card left the list'); it.post.video_status = a; }, answer);
      await press(t, '[data-undo="video"]');
      expect(await until(() => said(t, /Someone changed this card after you approved it, so your approval was not undone/), 12000), '23: he is told that it was not undone, ' + how);
      await settled(t);
      expect(card(t).video_status === answer, '23: the client\'s answer stands (' + words(card(t)) + ')');
      expect(!statuses(t).some(b => b.status === 'kasper_approval'), '23: nothing was sent over it');
    });

    await run('11', 'typing while the row is drawn again', async t => {
      const said = 'The first three seconds are slow, please start on the second sentence and keep the rest as it is';
      await PRESSES.approve.go(t);
      await sleep(150);
      await press(t, '[data-chg="graphic"]');
      await t.page.keyboard.type(said, { delay: 90 });   // longer than the Undo message stays
      expect(await inS(t.page, '#ta').inputValue() === said, '11: every letter is in the box');
    });
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error('\n' + failures.length + ' failure(s)'); process.exit(1); }
  console.log('\nall passed');
})().catch(e => { console.error(e); process.exit(1); });
