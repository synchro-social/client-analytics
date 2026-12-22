'use strict';
/**
 * An SMM asks for a change on the Review page and opens another client before it is saved, or loses the internet
 * (OPEN_REPAIRS 863). Real browser, nothing reaches a live backend (the shared review-stage fixture).
 *
 *   1. Another client opened a moment after the press: nothing is written under that client, no card of the first one
 *      appears there, and back on the first client the card gets the note and its status, once.
 *   2. The same for a trial card's note that keeps the status (it used to write a blank card to the other client).
 *   3. Pressed with no internet, then another client: nothing is sent from there and the words are back in the box.
 *   4. A caption change with no internet: it waits and is saved with its words (it used to save the status alone).
 *   5. Away and straight back, with the cards already in or still loading, for both kinds of note: saved once, and no
 *      field of the card is lost (it used to read Tweaks Needed with no note, or be written over by a blank card).
 *   6. A caption change waits while the client approves the caption: the note is saved, the approval stays.
 *   7. A caption change pressed while another save of the card runs, then another client: its words are kept too.
 *   8. Two parts asked for at once, away, and the client approves the caption: both notes saved, the approval stays.
 *   9. Away while the card save runs, and back: the page shows the new status, not the one from before (it did for 90 s).
 *
 *   node test/change-request-client-switch-browser.js
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, open, waitNew, sleep, STAFF } = require('./fixtures/review-stage-fixture.js');

let failures = 0;
const expect = (ok, what) => { if (ok) console.log('  ok  ' + what); else { failures++; console.error('FAIL  ' + what); } };
const OTHER = 'Other Client';
const WORDS = 'Shorter intro please';

async function smmReview(browser, origin) {
  const both = { clients: ['fixturestudio', 'otherclient'] };
  const t = await open(browser, origin, { stage: 'smm', flags: 'on', staff: STAFF, nativeReceipts: true, flagValues: { calendar_upsert_ef_clients: both, write_ui_reroute_clients: both } });
  for (const k in t.state.nativeRows) t.state.nativeRows[k].status = 'smm_approval';
  t.sent = [];
  t.page.on('request', r => { if (r.method() === 'POST' && /calendar-upsert|calendar-card-write|production-write/.test(r.url())) t.sent.push(r.postData() || ''); });
  // The other client has no cards.
  await t.page.route(/calendar_posts|calendar-get/, r => (/otherclient|Other/i.test(decodeURIComponent(r.request().url()) + (r.request().postData() || ''))
    ? r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: '[]' }) : r.fallback()));
  await t.page.goto(origin + '/index.html?v=calendar', { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
  await t.page.evaluate(([name, other]) => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} _calSavePins([name, other]); calState.client = name; navTo('calendar'); }, [CLIENT, OTHER]);
  await t.page.waitForFunction(() => !calState.loading && (calState.posts || []).length > 0, null, { timeout: 30000 });
  await t.page.evaluate(() => onCalViewChange('smmreview'));
  await waitNew(t); await sleep(800);
  t.sent.length = 0;
  t.row = () => t.state.cards.find(c => c.id === 'rs1');
  t.times = comp => (String(t.row()[comp + '_tweaks'] || '').match(new RegExp(WORDS, 'g')) || []).length;
  t.ask = (comp, keep) => t.page.evaluate(([c, k, words]) => { _calReviewState.drafts['rs1|' + c] = words; window._calReviewRequestTweak('rs1', c, k ? { keepStatus: true } : undefined); }, [comp, !!keep, WORDS]);
  t.go = name => t.page.evaluate(n => window.onCalClientChange(n), name);
  t.line = async on => { t.state.writeOffline = !on; await t.page.context().setOffline(!on); };
  t.until = async (fn, ms = 12000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(100); } return false; };
  return t;
}
const underOther = t => t.sent.filter(b => /"client":"otherclient"/.test(b)).length;
const strays = t => t.page.evaluate(() => (calState.posts || []).filter(p => p.id === 'rs1').length);

(async () => {
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    for (const keep of [false, true]) {
      const name = keep ? '2. keeps the status' : '1. change request';
      const t = await smmReview(browser, origin);
      t.state.writeDelay = 1200;
      await t.ask('video', keep); await sleep(300);
      await t.go(OTHER); await sleep(5000);
      expect(!underOther(t) && !await strays(t), name + ': another client opened: nothing is written there and no card appears there (' + underOther(t) + ', ' + await strays(t) + ')');
      expect(await t.page.evaluate(() => /is not on the card yet/.test(document.body.innerText)), name + ': the page says it still has to be saved, and how');
      await t.go(CLIENT);
      const want = keep ? 'For SMM Approval' : 'Tweaks Needed';
      const saved = await t.until(() => t.times('video') === 1 && t.row().video_status === want);
      await sleep(1500);
      expect(saved && t.times('video') === 1 && t.row().video_status === want, name + ': back on the client, the card has the note once and reads ' + want + ' (' + t.times('video') + ', ' + t.row().video_status + ')');
      expect(!underOther(t), name + ': still nothing under the other client');
      expect(!t.errors.length, name + ': no page error ' + t.errors.join(' | '));
      await t.ctx.close();
    }
    {
      // The computer's clock runs behind: the part's present status looked newer than the press, so the note arrived and
      // the status never did, with nothing said (OPEN_REPAIRS 866).
      const t = await smmReview(browser, origin);
      for (const k in t.state.nativeRows) t.state.nativeRows[k].status_at = t.state.nativeRows[k].updated_at = new Date(Date.now() - 60000).toISOString();
      await t.page.evaluate(() => {
        const D = Date, back = 5 * 60 * 1000;
        window.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() - back); } static now() { return D.now() - back; } };
      });
      await t.ask('video');
      const saved = await t.until(() => t.times('video') === 1 && t.row().video_status === 'Tweaks Needed', 8000);
      expect(saved, 'a clock that runs behind: the note and the status both arrive (' + t.times('video') + ', ' + t.row().video_status + ')');
      await t.ctx.close();
    }
    {
      const t = await smmReview(browser, origin);
      await t.line(false);
      await t.ask('video'); await sleep(3000);
      const waits = await t.page.evaluate(() => ({ saving: !!_calReviewState.saving['rs1|video'], err: _calReviewState.errors['rs1|video'] || '' }));
      expect(waits.saving && !waits.err, '3. no internet: the request waits (' + JSON.stringify(waits) + ')');
      await t.go(OTHER); await sleep(1500);
      const before = t.sent.length;
      await t.line(true); await sleep(4000);
      expect(t.sent.slice(before).filter(b => b.includes(WORDS)).length === 0 && !underOther(t) && !await strays(t), '3. another client opened while it waits: nothing is sent from there');
      expect(await t.page.evaluate(() => _calReviewState.drafts['rs1|video']) === WORDS, '3. the words are back in the box');
      expect(!t.errors.length, '3. no page error ' + t.errors.join(' | '));
      await t.ctx.close();
    }
    {
      const t = await smmReview(browser, origin);
      await t.line(false);
      await t.ask('caption'); await sleep(4000);
      const waits = await t.page.evaluate(() => ({ saving: !!_calReviewState.saving['rs1|caption'], err: _calReviewState.errors['rs1|caption'] || '' }));
      expect(waits.saving && !waits.err, '4. a caption change with no internet waits (' + JSON.stringify(waits) + ')');
      await t.line(true);
      const saved = await t.until(() => t.times('caption') === 1 && t.row().caption_status === 'Tweaks Needed');
      expect(saved && t.times('caption') === 1, '4. back online it is saved with its words, once (' + t.times('caption') + ', ' + t.row().caption_status + ')');
      expect(!t.errors.length, '4. no page error ' + t.errors.join(' | '));
      await t.ctx.close();
    }
    for (const keep of [false, true]) for (const loading of [false, true]) {
      const name = '5. away and back, ' + (keep ? 'keeps the status' : 'change request') + (loading ? ', cards still loading' : '');
      const t = await smmReview(browser, origin);
      const was = { name: t.row().name, caption: t.row().caption, asset: t.row().asset_url };
      t.state.writeDelay = 1200;
      await t.ask('video', keep); await sleep(300);
      await t.go(OTHER); await sleep(300);
      if (loading) {
        t.state.postsDelay = 3000;
        await t.page.evaluate(() => { for (const k of Object.keys(localStorage)) if (/calCache/i.test(k)) localStorage.removeItem(k); });
      }
      await t.go(CLIENT);
      const want = keep ? 'For SMM Approval' : 'Tweaks Needed';
      const saved = await t.until(() => t.times('video') === 1 && t.row().video_status === want);
      await sleep(1500);
      expect(saved && t.times('video') === 1 && t.row().video_status === want, name + ': the note is on the card once and it reads ' + want + ' (' + t.times('video') + ', ' + t.row().video_status + ')');
      expect(t.row().name === was.name && t.row().caption === was.caption && t.row().asset_url === was.asset && !underOther(t), name + ': the rest of the card is as it was');
      const page = await t.page.evaluate(w => { const c = calState.posts.find(x => x.id === 'rs1'); return { cards: calState.posts.length, notes: (c.video_comments || []).filter(n => n.body === w).length, err: c._saveError || '' }; }, WORDS);
      expect(page.cards > 1 && page.notes === 1 && !page.err && !t.errors.length, name + ': so does the page (' + JSON.stringify(page) + ' ' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }
    {
      const t = await smmReview(browser, origin);
      await t.line(false);
      await t.ask('caption'); await sleep(1500);
      await t.go(OTHER); await sleep(1500);
      await t.line(true); await sleep(1500);
      const now = new Date().toISOString();
      Object.assign(t.row(), { caption_status: 'Approved', client_caption_approved_at: now, updated_at: now });
      await t.go(CLIENT);
      const saved = await t.until(() => t.times('caption') === 1);
      await sleep(1500);
      expect(saved && t.times('caption') === 1 && t.row().caption_status === 'Approved' && t.row().client_caption_approved_at === now, '6. approved while the caption change waited: the note is saved and the approval stays (' + t.times('caption') + ', ' + t.row().caption_status + ')');
      expect(!t.errors.length, '6. no page error ' + t.errors.join(' | '));
      await t.ctx.close();
    }
    {
      const t = await smmReview(browser, origin);
      t.state.writeDelay = 2500;
      await t.page.evaluate(() => { _calPendingEdits.rs1 = { name: 'Renamed' }; calState.posts.find(p => p.id === 'rs1').name = 'Renamed'; _calFlushAllPending(); });
      await sleep(200);
      t.state.writeDelay = 100;
      await t.ask('caption'); await sleep(900);
      await t.go(OTHER); await sleep(3500);
      await t.go(CLIENT);
      const saved = await t.until(() => t.times('caption') === 1 && t.row().caption_status === 'Tweaks Needed');
      expect(saved && !underOther(t) && !t.errors.length, '7. behind another save, then another client: the note is on the card once (' + t.times('caption') + ', ' + t.row().caption_status + ') ' + t.errors.join(' | '));
      await t.ctx.close();
    }
    {
      const t = await smmReview(browser, origin);
      t.state.writeDelay = 1200;
      await t.ask('caption'); await t.ask('video'); await sleep(300);
      await t.go(OTHER); await sleep(4000);
      const now = new Date().toISOString();
      Object.assign(t.row(), { caption_status: 'Approved', client_caption_approved_at: now, updated_at: now });
      await t.go(CLIENT);
      const saved = await t.until(() => t.times('caption') === 1 && t.times('video') === 1);
      await sleep(1500);
      const r = t.row();
      expect(saved && r.video_status === 'Tweaks Needed' && r.caption_status === 'Approved' && r.client_caption_approved_at === now, '8. two parts asked for, the caption approved meanwhile: both notes saved, the approval stays (' + [t.times('caption'), t.times('video'), r.caption_status, r.video_status].join(', ') + ') ' + t.errors.join(' | '));
      await t.ctx.close();
    }
    {
      const t = await smmReview(browser, origin);
      t.state.writeDelay = 1500;
      await t.ask('caption');
      const going = await t.until(() => t.sent.some(b => /caption_tweaks/.test(b)));
      await t.go(OTHER);
      const saved = await t.until(() => t.row().caption_status === 'Tweaks Needed');
      await sleep(800);
      await t.go(CLIENT); await sleep(2500);
      const seen = await t.page.evaluate(w => { const c = calState.posts.find(x => x.id === 'rs1'); return { status: c.caption_status, notes: (c.caption_comments || []).filter(n => n.body === w).length }; }, WORDS);
      expect(going && saved && !underOther(t) && seen.status === 'Tweaks Needed' && seen.notes === 1, '9. away during the card save, and back: the card on screen reads Tweaks Needed with its note (' + JSON.stringify(seen) + ', ' + going + ') ' + t.errors.join(' | '));
      await t.ctx.close();
    }
  } finally { await browser.close(); server.close(); }
  if (failures) { console.error('change-request-client-switch-browser: ' + failures + ' failed'); process.exit(1); }
  console.log('change-request-client-switch-browser: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });
