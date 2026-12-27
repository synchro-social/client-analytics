'use strict';
/*
 * Content Calendar — deep-link "open client as a tab" regression test.
 *
 * Run:  node test/calendar-deeplink-tab.js   (exit 0 = all good)
 *
 * Bug (reported for a #calendar/<slug> link handed over by another SMM): opening
 * the link did NOT open that client as a tab.
 *
 * Two root causes, both covered here:
 *
 *   1. NO PIN. mountCalendar set calState.client from the deep link's focus
 *      request but never added the client to the open-tabs list (pins). The tab
 *      strip renders ONLY pins, so the body showed the client with no matching
 *      tab pill. _calOpenClientTab now pins + switches (mirrors pickAndPin).
 *
 *   2. BOOT RACE. On the fast path the router matches the slug against
 *      WL_CLIENT_NAMES, which is SEED-ONLY until fetchAll folds in the Clients
 *      Info sheet (wlMergeClientsFromSheet). A sheet-only client (e.g. "Jenna
 *      Phillips Ballard") isn't in the allowlist yet, so the slug never matched
 *      and the client never opened. _calResolvePendingDeepLink re-resolves once
 *      data lands and opens the client as a tab; it degrades gracefully if the
 *      slug never resolves so the strip never sticks on its loader.
 *
 * Extracts the REAL _calOpenClientTab / _calResolvePendingDeepLink (plus the
 * real _calGetPins/_calSavePins/wlNormalizeClient) from ../index.html and runs
 * them with the DOM-coupled dependencies stubbed.
 */
const fs = require('fs');
const path = require('path');
const INDEX = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');

function grabFunc(name) {
  const at = INDEX.indexOf('function ' + name + '(');
  if (at < 0) throw new Error('function not found: ' + name);
  let depth = 0;
  for (let j = INDEX.indexOf('{', at); j < INDEX.length; j++) {
    if (INDEX[j] === '{') depth++;
    else if (INDEX[j] === '}') { depth--; if (depth === 0) return INDEX.slice(at, j + 1); }
  }
  throw new Error('unbalanced: ' + name);
}
function grabConst(name) {
  const m = INDEX.match(new RegExp('^\\s*const ' + name + '\\s*=.*;\\s*$', 'm'));
  if (!m) throw new Error('const not found: ' + name);
  return m[0];
}

const SANDBOX = `
const _store = Object.create(null);
const localStorage = {
  getItem(k){ return k in _store ? _store[k] : null; },
  setItem(k,v){ _store[k] = String(v); },
  removeItem(k){ delete _store[k]; }
};
// Boot-race allowlist: SEED-ONLY. "Jenna Phillips Ballard" is a sheet-only
// client and is intentionally absent until a test "merges the sheet".
let WL_CLIENT_NAMES = ['Baya Voce', 'Jessica Winterstern', 'Morgan Burton'];
let currentNav = 'calendar';
let calState = { client: null, embedded: false, posts: [] };
let _calPendingDeepLink = null;
let _calFocusRequest = null;
let _calFocusRequestLoadFailed = false;
// Real app funnels every assignment through this (item 176 — the immediate
// "Opening linked card…" toast on the real setter). Mirrored here with the
// same field-mutating semantics minus the toast, which this suite about
// _calResolvePendingDeepLink's tab-opening behavior has no stake in.
function _calSetFocusRequest(req) { _calFocusRequest = req; _calFocusRequestLoadFailed = false; }
// Same mirroring for the deferred (sheet-only-client) path's own setter
// (Codex review, item 176 PR).
function _calSetPendingDeepLink(v) { _calPendingDeepLink = v; }
function hideToast() { calls.hideToast = (calls.hideToast || 0) + 1; }
// Real app checks toast ownership before dismissing (Codex review, item 176
// PR, fourth pass); this suite about _calResolvePendingDeepLink's own logic
// isn't exercising the ownership check itself (that's covered directly in
// calendar-deep-link-focus.js), so just count the call.
function _calHideOwnToast() { calls.hideToast = (calls.hideToast || 0) + 1; }
const calls = { loadCalendarPosts: 0, renderBody: 0, renderTabs: 0, renderShell: 0, teardown: 0 };
// DOM-coupled deps → no-ops / counters.
function _calRenderTabs(){ calls.renderTabs++; }
function _calRenderShell(){ calls.renderShell++; }
function _calFlushAllPending(){}
function _calV2Teardown(){ calls.teardown++; }
function _calResetSelection(){}
function _calLoadClientFilters(){}
function _calSavePrefs(){}
function _calSyncUrlClient(){}
function _calRefreshOrganize(){}
/* _calResolvePendingDeepLink tells the reader when a link's client cannot be
   resolved (owner report 2026-09-03: a silent fallback read as a broken link).
   Stubbed here rather than guarded in the app: a missing dependency SHOULD
   throw in this sandbox -- that is what this harness is for. */
const notices = [];
function showNotify(title, body){ notices.push(String(title) + ': ' + String(body)); }
function _calRenderBody(){ calls.renderBody++; }
function loadCalendarPosts(){ calls.loadCalendarPosts++; }
${grabConst('CAL_PINS_KEY')}
${grabFunc('wlNormalizeClient')}
${grabFunc('calClientSlug')}
// By the list above; renamed clients have their own suite (renamed-client-address.js).
function wlClientAtAddress(slug){ return WL_CLIENT_NAMES.find(n => wlNormalizeClient(n) === slug) || null; }
function wlCanonicalClient(name){ return wlClientAtAddress(wlNormalizeClient(name)) || name; }
${grabFunc('_calGetPins')}
${grabFunc('_calSavePins')}
${grabFunc('_calSetClient')}
${grabFunc('_calOpenClientTab')}
// Stopped clients: the names of the archived ones, as the clients table answers. A gate holds the answer back.
let stopped = {}, asks = 0, gate = null;
const CAL_SUPABASE_URL = 'https://db.test', CAL_SUPABASE_ANON_KEY = 'k';
const WL_CLIENT_CANONICAL = new Map();
async function fetch(url) {
  asks++;
  if (gate) await gate;
  if (stopped === 'down') throw new Error('offline');
  if (!/active=eq\\.false/.test(url) || !/kind=eq\\.client/.test(url)) throw new Error('asked for the wrong clients: ' + url);
  const slug = decodeURIComponent(url.match(/slug=eq\\.([^&]+)/)[1]);
  return { ok: true, json: async () => stopped[slug] ? [{ slug, display_name: stopped[slug] }] : [] };
}
${grabFunc('_calLearnStoppedClient').replace(/^function/, 'async function')}
${grabFunc('_calResolvePendingDeepLink')}
return {
  set stopped(v){ stopped = v; }, get asks(){ return asks; }, set asks(v){ asks = v; }, set gate(v){ gate = v; }, get WL(){ return WL_CLIENT_NAMES; },
  _store, CAL_PINS_KEY, calls, notices,
  _calGetPins, _calSavePins, _calSetClient, _calOpenClientTab, _calResolvePendingDeepLink,
  get calState(){ return calState; },
  get pending(){ return _calPendingDeepLink; }, set pending(v){ _calPendingDeepLink = v; },
  get focus(){ return _calFocusRequest; }, set focus(v){ _calFocusRequest = v; },
  get nav(){ return currentNav; }, set nav(v){ currentNav = v; },
  set WL(v){ WL_CLIENT_NAMES = v; }
};`;
const m = new Function(SANDBOX)();

let pass = 0, fail = 0;
const ok = (cond, label) => { if (cond) { pass++; console.log('  ✅ ' + label); } else { fail++; console.log('  ❌ ' + label); } };
function reset() {
  m._calSavePins([]);
  m.calState.client = null;
  m.calState.embedded = false;
  m.pending = null;
  m.focus = null;
  m.nav = 'calendar';
  m.WL = ['Baya Voce', 'Jessica Winterstern', 'Morgan Burton'];
  m.calls.loadCalendarPosts = 0;
  m.calls.renderBody = 0;
  m.calls.renderTabs = 0;
  m.calls.renderShell = 0;
  m.calls.teardown = 0;
  m.calls.hideToast = 0;
  m.stopped = {}; m.asks = 0; m.gate = null; m.notices.length = 0;
}

(async () => {
console.log('— _calOpenClientTab pins AND switches to the client —');
reset();
m._calOpenClientTab('Jenna Phillips Ballard');
ok(m._calGetPins()[0] === 'Jenna Phillips Ballard', 'client is added to the open-tabs list (a tab appears)');
ok(m.calState.client === 'Jenna Phillips Ballard', 'client becomes the active client');
ok(m.calls.renderShell === 1, 'cold activation rebuilds client-dependent toolbar chrome');
ok(m.calls.teardown === 1, 'client identity switch retires the prior Calendar transport');
ok(m.calls.loadCalendarPosts === 1, 'its calendar is loaded');

console.log('\n— Opening the already-active client is a no-op reload (no dup tab) —');
reset();
m._calOpenClientTab('Baya Voce');           // open + load
const loadsAfterFirst = m.calls.loadCalendarPosts;
const teardownsAfterFirst = m.calls.teardown;
m._calOpenClientTab('Baya Voce');           // again
ok(m._calGetPins().filter(n => n === 'Baya Voce').length === 1, 'no duplicate tab');
ok(m.calls.loadCalendarPosts === loadsAfterFirst, 'does not reload the same client');
ok(m.calls.teardown === teardownsAfterFirst, 'does not retire ownership for the same-client no-op');

console.log('\n— Existing tabs are preserved; the new one goes to the front —');
reset();
m._calSavePins(['Morgan Burton']);
m._calOpenClientTab('Jenna Phillips Ballard');
const pins = m._calGetPins();
ok(pins[0] === 'Jenna Phillips Ballard' && pins.includes('Morgan Burton'), 'new tab first, old tab kept');

console.log('\n— Boot race: deferred resolve opens a sheet-only client once the sheet merges —');
reset();
m._calSavePins(['Baya Voce']);              // user had Baya open last
m.pending = { slug: 'jennaphillipsballard', cardId: null };
m.WL = ['Baya Voce', 'Jessica Winterstern', 'Morgan Burton', 'Jenna Phillips Ballard']; // sheet merged
await m._calResolvePendingDeepLink();
ok(m.calState.client === 'Jenna Phillips Ballard', 'switches to the deep-linked client');
ok(m._calGetPins()[0] === 'Jenna Phillips Ballard', 'and opens it as a tab');
ok(m.calls.renderShell === 1, 'deferred deep link restores More and Sheet actions');
ok(m.pending === null, 'pending deep link is cleared');

console.log('\n— Boot race: a card deep link carries the cardId into the focus request —');
reset();
m.pending = { slug: 'jennaphillipsballard', cardId: 'p_abc123' };
m.WL = ['Baya Voce', 'Jenna Phillips Ballard'];
await m._calResolvePendingDeepLink();
ok(m.focus && m.focus.client === 'Jenna Phillips Ballard' && m.focus.cardId === 'p_abc123',
   'focus request set so the card scrolls into view after load');
// Codex review, item 176 PR: the deferred pin's own "Opening linked card…"
// toast must not survive past this resolution — the resolve path fires its
// OWN toast for the focus-request phase right after, which needs the slate
// clear rather than stacking behind a stale one.
ok(m.calls.hideToast === 1,
   'and the pending-link toast is dismissed as part of resolving it, not left for the focus-request toast to paper over');

console.log('\n— Graceful fallback: an unresolvable slug never sticks on the loader —');
reset();
m._calSavePins(['Baya Voce']);
m.calState.client = null;                   // loader is showing, no client yet
m.pending = { slug: 'whoisthis', cardId: null };
// WL stays seed-only → slug never resolves
await m._calResolvePendingDeepLink();
ok(m.calState.client === 'Baya Voce', 'falls back to the first pinned client');
ok(m.calls.renderShell === 1, 'fallback uses the same complete toolbar activation path');
ok(m.calls.loadCalendarPosts === 1, 'and loads it (no stuck loader)');

console.log('\n— Codex review, item 176 PR: an unresolvable slug\'s card link dismisses its own toast —');
reset();
m.calState.client = null;
m.pending = { slug: 'whoisthis', cardId: 'p_xyz' };  // this time the link had a card
await m._calResolvePendingDeepLink();
ok(m.calls.hideToast === 1,
   'the "Calendar link not opened" notice does not have to share the screen with a toast still claiming the card is opening');

console.log('\n— Navigated away while loading: resolver does not yank the user back —');
reset();
m.calState.client = null;
m.pending = { slug: 'whoisthis', cardId: 'p_gone' };  // a card link, this time — resolution never
                                                       // even reaches the WL lookup below, so the
                                                       // slug need not resolve to anything real
m.nav = 'home';                             // user left the calendar
await m._calResolvePendingDeepLink();
ok(m.calState.client === null, 'active client untouched');
ok(m.calls.loadCalendarPosts === 0 && m.calls.renderBody === 0, 'no calendar work done');
ok(m.pending === null, 'pending deep link still cleared (no leak)');
// Codex review, item 176 PR: the toast is dismissed BEFORE the nav check
// returns early, so a reader who left the calendar mid-wait doesn't carry
// a stale "Opening linked card…" toast to wherever they went instead.
ok(m.calls.hideToast === 1,
   'the pending-link toast does not follow the reader off the calendar');

console.log('\n— A stopped, archived client still opens at their address —');
reset();
m.WL = ['Ada Stone', 'Bea Field'];
m._calSavePins(['Ada Stone']);
m.pending = { slug: 'gonebefore', cardId: 'p_old' };
m.stopped = { gonebefore: 'Gone Before' };
await m._calResolvePendingDeepLink();
ok(m.calState.client === 'Gone Before' && m.notices.length === 0, 'their calendar opens, with no "not opened" message');
ok(m.focus && m.focus.cardId === 'p_old', 'on the card the link named');
ok(m.pending === null && m.asks === 1, 'asked once, and nothing left pending');

console.log('\n— A client on the list is never looked up; an unknown one is, once, and is then told —');
reset();
m.WL = ['Ada Stone', 'Bea Field'];
m.pending = { slug: 'adastone', cardId: null };
await m._calResolvePendingDeepLink();
ok(m.asks === 0 && m.calState.client === 'Ada Stone', 'a current client opens without an extra question');
reset();
m.WL = ['Ada Stone', 'Bea Field'];
m.pending = { slug: 'whoisthis', cardId: null };
await m._calResolvePendingDeepLink();
ok(m.asks === 1 && m.notices.length === 1, 'an unknown address is still said out loud');
reset();
m.WL = ['Ada Stone', 'Bea Field'];
m.pending = { slug: 'gonebefore', cardId: null };
m.stopped = 'down';
await m._calResolvePendingDeepLink();
ok(m.notices.length === 1 && m.pending === null, 'and so is one the server could not answer for: no stuck loader');

console.log('\n— One client never opens as another —');
reset();
m.WL = ['Ada Stone', 'Bea Field'];
m.pending = { slug: 'gonebefore', cardId: null };
m.stopped = { gonebefore: 'Somebody Else' };
await m._calResolvePendingDeepLink();
ok(m.calState.client !== 'Somebody Else' && m.notices.length === 1, 'a name that does not spell the address is not used');

console.log('\n— Another client chosen while the question is out: the answer changes nothing —');
reset();
m.WL = ['Ada Stone', 'Bea Field'];
let open; m.gate = new Promise(r => { open = r; });
m.pending = { slug: 'gonebefore', cardId: null };
m.stopped = { gonebefore: 'Gone Before' };
const waiting = m._calResolvePendingDeepLink();
await m._calResolvePendingDeepLink();
ok(m.asks === 1, 'a second call while waiting does not ask again');
m._calOpenClientTab('Bea Field');
open(); await waiting;
ok(m.calState.client === 'Bea Field' && m.notices.length === 0, 'the person stays where they went');

console.log('\n' + (fail === 0 ? 'OVERALL: PASS' : 'OVERALL: FAIL (' + fail + ' failed)'));
process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
