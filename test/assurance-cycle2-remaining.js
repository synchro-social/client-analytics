'use strict';
/*
 * Site assurance, cycle 2 (2026-10-08), second half: the candidates batch 4
 * left unverified, each checked in the code (and against live counts where
 * that settled it) before it was fixed. OPEN_REPAIRS 383 has the stories.
 * Each block lifts the real function and runs it against stand-ins; where a
 * function needs half the page to run, the block reads its code and says so.
 */
const fs = require('fs');
const path = require('path');
const { extractFunction, stripNonCode } = require('./helpers/extract-function.js');

let failures = 0;
function ok(cond, label) {
  if (cond) console.log('  ok  ' + label);
  else { console.log('FAIL  ' + label); failures++; }
}
const INDEX = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
const lift = name => extractFunction(INDEX, name);
const liftAsync = name => 'async ' + lift(name);
const code = name => stripNonCode(lift(name));

let finished = false;
process.on('exit', c => { if (!finished && c === 0) { console.log('FAIL  the suite stopped before its last check'); process.exitCode = 1; } });

(async () => {
  // --- 1. Kasper urgent ping: the "sent" marker goes to the card's own client -------
  try {
    for (const [surface, fn, stateName, persistName] of [
      ['Calendar', '_calSendKasperUrgentSlack', 'calState', '_calPersistKasperUrgentForPost'],
      ['Samples', '_sxrSendKasperUrgentSlack', 'sxrState', '_sxrPersistKasperUrgentForPost']]) {
      const env = { persistedFor: [], preflightFor: [], opts: null };
      const state = { client: 'Alpha', posts: [{ id: 'p1', name: 'Card', linear_issue_id: '' }] };
      await new Function('env', 'state', `
        const ${stateName} = state;
        const _kasperUrgentPingOnLive = async () => true;
        const showNotify = () => {};
        const _urgentKind = () => ({ alreadySent: '' });
        const _calKasperUrgentPingComp = () => 'video', _sxrKasperUrgentPingComp = () => 'video';
        const _calKasperReviewUrl = () => 'https://example.invalid/';
        const ${persistName} = (client, post, comp, ping) => { env.persistedFor.push(client); };
        const _calAssertSavingOn = client => { env.preflightFor.push(client); }, _sxrAssertSavingOn = client => { env.preflightFor.push(client); };
        const _calUrgentSlackDispatch = (btn, issue, client, name, opts) => { env.opts = opts; env.dispatchClient = client; };
        ${liftAsync(fn)}
        return ${fn}(null, 'p1');
      `)(env, state);
      state.client = 'Beta';                       // the person switches client while the ping is out
      env.opts.preflight(); env.opts.persist({});
      ok(env.dispatchClient === 'Alpha' && env.persistedFor.join() === 'Alpha' && env.preflightFor.join() === 'Alpha',
        surface + ': a Kasper urgent ping saves its "sent" marker under the card\'s own client after a client switch');

      // The switch is read first, which takes seconds on a slow line: another client opened in that time (25 Dec 2026).
      const slow = { notes: [], sent: null, persisted: null };
      const now = { client: 'Alpha', posts: [{ id: 'p1', name: 'Card', linear_issue_id: '' }] };
      await new Function('env', 'state', `
        const ${stateName} = state;
        const _kasperUrgentPingOnLive = async client => { env.asked = client; state.client = 'Beta'; state.posts = [{ id: 'p9', name: 'Other' }]; return true; };
        const showNotify = title => { env.notes.push(title); };
        const _urgentKind = () => ({ alreadySent: '' });
        const _calKasperUrgentPingComp = () => state.client === 'Alpha' ? 'graphic' : '', _sxrKasperUrgentPingComp = _calKasperUrgentPingComp;
        const _calKasperReviewUrl = (where, id) => id;
        const ${persistName} = (client, post, comp) => { env.persisted = [client, post.id, comp].join(); };
        const _calAssertSavingOn = () => {}, _sxrAssertSavingOn = () => {};
        const _calUrgentSlackDispatch = (btn, issue, client, name, opts) => { env.about = opts.about; env.sent = [client, name, opts.payload.url, opts.payload.component].join(); opts.persist({}); };
        ${lift('_urgentAbout')}
        ${liftAsync(fn)}
        return ${fn}(null, 'p1');
      `)(slow, now);
      ok(slow.asked === 'Alpha' && slow.sent === 'Alpha,Card,p1,graphic' && slow.persisted === 'Alpha,p1,graphic' && !slow.notes.length && /"Card" \(Alpha\)/.test(slow.about),
        surface + ': another client opened while the switch is read, and the ping still goes, for the card that was pressed (' + slow.sent + ')');
    }
  } catch (e) { ok(false, 'this block could not run: ' + String(e && e.message || e).slice(0, 120)); }

  // --- 2. Today: "Open card" always opens a new tab on the card, by card id -----------
  try {
    const run = row => {
      const env = { opened: [], sameTab: [] };
      new Function('env', 'row', `
        const tdyState = { data: { posts: [], open: [row], names: { fixtureclient: 'Fixture Client' } } };
        const calClientSlug = name => String(name || '');
        const svRoute = { fast: url => url };
        const window = { open: (url, target) => env.opened.push({ url, target }) };
        const navTo = where => env.sameTab.push(where);
        ${lift('_tdyCardHash')}
        ${lift('_tdyCardTab')}
        ${lift('_tdyOpenCard')}
        _tdyOpenCard('del', row.id);
      `)(env, row);
      return env;
    };
    const withCard = run({ id: 'd1', client_slug: 'fixtureclient', card_id: 'p_card_1' });
    ok(withCard.opened.length === 1 && withCard.opened[0].target === '_blank' && withCard.sameTab.length === 0,
      'Today: Open card on a work item opens a new tab and leaves Today where it is');
    ok(withCard.opened[0].url === '/#calendar/fixtureclient/p_card_1', 'Today: and the new tab\'s address carries the client and the card id');
    const without = run({ id: 'd2', client_slug: 'fixtureclient', card_id: null });
    ok(without.opened.length === 1 && without.opened[0].url === '/#calendar/fixtureclient', 'Today: a work item with no card opens that client\'s Calendar in a new tab');
  } catch (e) { ok(false, 'this block could not run: ' + String(e && e.message || e).slice(0, 120)); }

  // --- 4. "Open in Sheet" and "Edit in Organizer" take the normal road to the Sheet ---
  try {
    const run = (fn, view) => {
      const env = { changed: [], renders: 0, marked: '' };
      const state = { view, focusPid: null, posts: [{ id: 'p9', name: 'Reel' }], client: 'A' };
      new Function('env', 'calState', `
        const _isClientLink = false, _CL_VIEW = {}, _calStaffPhoneActive = () => false, _clCardWords = () => '', showToast = () => {};
        const svCalMark = id => { env.marked = id; }, _clBringCal = () => {}, window = { scrollTo() {} };
        const onCalViewChange = v => { env.changed.push(v); calState.view = v; };
        const _calRenderBody = () => { env.renders++; };
        const closeCalPreview = () => {};
        const setTimeout = () => 0;
        const document = { querySelector: () => null, querySelectorAll: () => [], getElementById: () => null };
        ${lift('_clVisit')}
        ${lift('svCalOpenInSheet')}
        ${lift(fn)}
        ${fn}('p9');
      `)(env, state);
      return { env, state };
    };
    for (const fn of ['_calReviewOpenInSheet', 'editInOrganizerFromPreview']) {
      const away = run(fn, 'month');
      ok(away.env.changed.join() === 'organizer', fn + ': from another view it switches through onCalViewChange (Organize menu, Select and zoom come back)');
      ok(away.state.focusPid === 'p9' && away.env.marked === 'p9', fn + ': pins the card, so a saved filter cannot hide it, and marks it');
      const there = run(fn, 'organizer');
      ok(there.env.changed.length === 0 && there.env.renders === 1 && there.state.focusPid === 'p9', fn + ': already on the Sheet it just re-renders with the card focused');
    }
  } catch (e) { ok(false, 'this block could not run: ' + String(e && e.message || e).slice(0, 120)); }

  // --- 5. A cancelled drag puts the strip back (read from the code) -------------------
  try {
    for (const [surface, fn, render] of [['Calendar', '_calWireDragOnCard', '_calRenderBody'], ['Samples', '_sxrWireDragOnCard', '_sxrRenderBody']]) {
      // The Calendar no longer trusts dropEffect (WebKit can report "move" after Escape);
      // it checks whether the strip's own drop ran (_calDragDropped) before putting the cards back.
      ok(new RegExp("addEventListener\\('dragend', \\(e?\\) => \\{[\\s\\S]*?(dropEffect === 'none'|if \\(_calDragDropped\\) return;)[\\s\\S]*?" + render + '\\(').test(lift(fn)),
        surface + ': a drag that ends with no drop redraws the stored order');
    }
  } catch (e) { ok(false, 'this block could not run: ' + String(e && e.message || e).slice(0, 120)); }

  // --- 6. SyncLinear description on a card opened by its identifier --------------------
  try {
    const ensure = code('_prodEnsureDescription');
    const landed = code('_prodDescriptionLanded');   // every end of the read goes through it
    ok(!/_prodState\.openId/.test(ensure + landed) && (ensure.match(/_prodDescriptionLanded\(id\);/g) || []).length >= 5
      && /_prodOpenRowId\(\) !== id\) return;\s*_prodRender\(\);/.test(landed),
      'SyncLinear: the description repaints by row id, so a card opened by identifier is not left on the loading bar');
    ok(/const id = _prodOpenRowId\(\);/.test(code('_prodCaptureDescriptionFocus')) && !/_prodState\.openId/.test(code('_prodCaptureDescriptionFocus')),
      'SyncLinear: the editor\'s caret is looked up under the row id too');
  } catch (e) { ok(false, 'this block could not run: ' + String(e && e.message || e).slice(0, 120)); }

  // --- 7. Clients search: a handle typed the way it is shown --------------------------
  try {
    const foldSrc = require('fs').readFileSync(require('path').join(__dirname, '../src/index/070-core-client-names.js.part'), 'utf8').split('\n').find(l => l.trim().startsWith('function _svFold('));
    const found = q => new Function('q', `
      ${foldSrc}
      const _caState = { search: '', showArchived: false, rows: [
        { slug: 'one', display_name: 'One', instagram_handle: 'fixturehandle', tiktok_handle: 'tikfixture' },
        { slug: 'two', display_name: 'Two', email: 'person@example.invalid', youtube_channel_id: '@tubefixture' } ] };
      const _caRecentMap = () => ({});
      const _caByName = (a, b) => a.slug.localeCompare(b.slug);
      ${lift('_caFiltered')}
      return _caFiltered(q).map(r => r.slug).join();
    `)(q);
    ok(found('@fixturehandle') === 'one', 'Clients: "@name" finds a handle stored without the "@"');
    ok(found('@TikFix') === 'one', 'Clients: for TikTok as well, whatever the capitals');
    ok(found('@tubefixture') === 'two' && found('tubefixture') === 'two', 'Clients: a handle stored with "@" is found with or without it');
    ok(found('person@example') === 'two', 'Clients: an email is still found by its middle "@"');
    ok(found('@nobody') === '' && found('@') === 'two', 'Clients: an unknown handle finds nobody, and a bare "@" still only matches what really contains one');
  } catch (e) { ok(false, 'this block could not run: ' + String(e && e.message || e).slice(0, 120)); }

  // --- 8. Restore: "its date has passed" compares days, not instants (read from the code)
  try {
    const restore = lift('_arxRestore');
    ok(/String\(fresh\.scheduled_date\)\.slice\(0, 10\) < todayIso/.test(restore) && !/Date\.parse\(String\(fresh\.scheduled_date\)/.test(stripNonCode(restore)),
      'Restore: a card scheduled today is not told its date has passed that evening');
  } catch (e) { ok(false, 'this block could not run: ' + String(e && e.message || e).slice(0, 120)); }

  // --- 9. Instagram follows the client picked in the top bar --------------------------
  try {
    const mount = (state, shared) => new Function('igState', 'shared', `
      let _igDeps = null, _igMounted = false;
      const WL_CLIENT_NAMES = ['Alpha', 'Beta'];
      const svSharedClientFor = () => shared;
      const svRsFlagsLoaded = () => true;
      const _igCoverClear = () => { igState.coverCleared = true; };
      const document = { getElementById: () => null };
      const _igDraftBack = () => {};   // the kept draft: test/words-stay-in-forms-browser.js
      const _igRenderForm = () => {}, _igRenderPreview = () => {}, _igRenderQueue = () => {}, _igFetchQueue = () => {}, _igSchedulePoll = () => {}, svMissedLoad = () => {};
      ${lift('_igLeaveClient')}
      ${lift('mountInstagramPanel')}
      mountInstagramPanel({});
      return igState;
    `)(state, shared);
    const idle = () => ({ client: 'Alpha', file: null, items: [], title: '', submitting: false, cover: { source: 'calendar', cardId: 'c1', note: 'n' } });
    const moved = mount(idle(), 'Beta');
    ok(moved.client === 'Beta', 'Instagram: an empty form follows the client picked in the top bar');
    ok(moved.coverCleared === true && moved.cover.cardId === '', 'Instagram: and drops the cover it had taken from the old client\'s Calendar');
    ok(mount(Object.assign(idle(), { title: 'A caption in progress' }), 'Beta').client === 'Alpha', 'Instagram: a post already being written keeps its client');
    ok(mount(Object.assign(idle(), { file: { size: 1 } }), 'Beta').client === 'Alpha', 'Instagram: so does one with a video attached');
    ok(mount(Object.assign(idle(), { items: [{ file: { size: 1 } }] }), 'Beta').client === 'Alpha', 'Instagram: and one with carousel items attached');
    ok(mount(Object.assign(idle(), { client: null }), 'Beta').client === 'Beta', 'Instagram: a form with no client takes the top-bar client, as before');
    const carded = mount(Object.assign(idle(), { title: 'From the card', titleFromCard: 'From the card' }), 'Beta');
    ok(carded.client === 'Beta' && carded.title === '', 'Instagram: a caption only a Calendar card filled in does not hold the form, and leaves with the old client (OPEN_REPAIRS 404)');
  } catch (e) { ok(false, 'this block could not run: ' + String(e && e.message || e).slice(0, 120)); }

  finished = true;
  if (failures) { console.log('\n' + failures + ' check(s) failed'); process.exit(1); }
  console.log('\nassurance-cycle2-remaining: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });
