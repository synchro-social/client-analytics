'use strict';

/*
 * F102/F117 strict client-entry guard.
 *
 * This executes the real query-envelope, verifier-verdict, and canonical URL
 * helpers extracted from index.html with synthetic inputs only. It protects
 * the fail-closed boundary before any browser/data lane is allowed to mount.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const clientNames = require('./helpers/client-names');

const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function extract(name) {
  const marker = 'function ' + name + '(';
  let start = source.indexOf(marker);
  assert(start >= 0, 'missing function ' + name);
  if (source.slice(start - 6, start) === 'async ') start -= 6;
  const brace = source.indexOf('{', start);
  let depth = 0;
  let quote = '';
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let i = brace; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1];
    if (lineComment) { if (ch === '\n') lineComment = false; continue; }
    if (blockComment) { if (ch === '*' && next === '/') { blockComment = false; i++; } continue; }
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '/' && next === '/') { lineComment = true; i++; continue; }
    if (ch === '/' && next === '*') { blockComment = true; i++; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error('unclosed function ' + name);
}

const viewsDecl = (source.match(/const SYNCVIEW_CLIENT_ENTRY_VIEWS = Object\.freeze\(\[[^\]]+\]\);/) || [])[0];
const keysDecl = (source.match(/const SYNCVIEW_CLIENT_ENTRY_KEYS = Object\.freeze\(\[[^\]]+\]\);/) || [])[0];
assert(viewsDecl, 'missing client-entry view allowlist');
assert(keysDecl, 'missing client-entry query-key allowlist');
[
  "window.addEventListener('pagehide', _syncviewSuspendClientEntry)",
  "window.addEventListener('pageshow', _syncviewResumeClientEntry, true)",
  "event.persisted !== true",
  'event.stopImmediatePropagation()',
  'localStorage.removeItem(ANALYTICS_CACHE_KEY)',
  'localStorage.removeItem(CAL_CACHE_KEY_PREFIX + slug)',
  'localStorage.removeItem(SXR_CACHE_PREFIX + slug)',
  "localStorage.removeItem('syncview_samplesCache_v1:' + slug)",
  'run.href === location.href',
  'fetchEssentials(clientEntryRun)',
  'fetchExtras(clientEntryRun)',
  'fetchAll(_isClientLink?clientEntryRun:null)',
  'signal:clientEntryRun.signal',
  'if(clientEntryRun&&!_syncviewClientEntryRunCurrent(clientEntryRun))throw _syncviewStaleClientEntryError()',
  'if(!_isClientLink)loadTemplates()',
  'if (!_isClientLink) _calLoadCaptionPrompts()',
  'if (!_isClientLink) _calCapJobsRestore()',
  "localStorage.removeItem('syncview_contentSummaryState_v1')",
  "localStorage.removeItem('syncview_generalBriefState_v5')",
  '_autoSummaryAttempted.clear()',
  "clientEntryRun.signal.addEventListener('abort', abortForClientEntry",
].forEach(token => assert(source.includes(token), 'missing client lifecycle/cache guard: ' + token));

const slugSource = extract('_syncviewClientEntrySlug');
const envelopeSource = extract('_syncviewClientEntryEnvelope');
const canonicalizeSource = extract('_syncviewCanonicalizeClientEntry');
const preflightSource = extract('_syncviewPreflightClientEntry');
const purgeSource = extract('_syncviewPurgeClientEntrySurface');
const cancelBriefSource = extract('_syncviewCancelBriefWork');
const scheduleTabSummarySource = extract('_scheduleTabSummary');
const tabSummarySource = extract('fetchTabSummary');
const renderTabSummarySource = extract('renderTabSummary');
const prefetchTabSummarySource = extract('prefetchAllTabSummaries');
const fetchExtrasSource = extract('fetchExtras');
const clientExtrasGateSource = extract('_syncviewRenderClientExtrasGate');
const clientExtrasRetrySource = extract('_syncviewRetryClientExtras');
const clientExtrasWatchSource = extract('_syncviewWatchClientExtras');
const calAbortSource = extract('_calAbortActiveLoad');
const calCurrentSource = extract('_calLoadRunCurrent');
const calTeardownSource = extract('_calV2Teardown');
const calSubscribeSource = extract('_calV2EnsureSubscribed');
const calRealtimeSource = extract('_calV2OnRealtimeChange');
const calLoadSource = extract('loadCalendarPosts');
const calMetaSource = extract('_calRefreshParentLinkFlags');
const calReturnSource = extract('_calRefreshOnReturn');
const calClearSuspendSource = extract('_calClearSuspendedLoadOwnership');
const calSuspendSource = extract('_calSuspendOnPagehide');
const calResumeSource = extract('_calResumeOnPageshow');
const clientResumeSource = extract('_syncviewResumeClientEntry');
const renderSource = extract('render');
const mountSxrClientSource = extract('mountSxrClientView');

assert(
  calAbortSource.includes('const run = _calActiveLoad;')
    && calAbortSource.includes('_calActiveLoad = null;')
    && calAbortSource.includes('run.retired = true;')
    && calAbortSource.includes('run.controller.abort()')
    && !calAbortSource.includes('clearTimeout('),
  'Calendar replacement must retire and abort the exact owner while retaining its wall-clock settle sentinel',
);
for (const token of [
  'run.seq !== _calLoadSeq',
  'run.slug !== calClientSlug(calState.client)',
  '!run.surface.isConnected',
  '_calActiveLoad && _calActiveLoad !== run',
  '!_syncviewClientEntryRunCurrent(run.clientEntryRun)',
]) {
  assert(calCurrentSource.includes(token), 'Calendar current-run lease is missing: ' + token);
}
assert(
  calTeardownSource.indexOf('++_calV2Epoch;') < calTeardownSource.indexOf('_calInvalidateActiveLoad();')
    && calTeardownSource.includes('_calV2RtPending = false;')
    && calTeardownSource.includes('_calV2DropChannel();'),
  'Calendar teardown must revoke realtime epoch, HTTP generation, pending callbacks, and channel',
);
for (const token of [
  'if (epoch !== _calV2Epoch || !_calLoadRunCurrent(loadRun)) return;',
  'surface: loadRun.surface',
  'clientEntryRun: loadRun.clientEntryRun',
]) {
  assert(calSubscribeSource.includes(token), 'Calendar async realtime lease is missing: ' + token);
}
/* 2026-10-06: the channel itself is opened by _calV2OpenChannel, shared with
   the re-subscribe after a drop; its status callback, and the re-subscribe
   timer, must still reject a stale lease. */
assert(
  calSubscribeSource.includes("_calV2OpenChannel(client, slug, lease, 'cal-' + slug)")
    && extract('_calV2OpenChannel').includes('if (_calV2Channel !== channel || !_calV2LeaseCurrent(lease)) return;')
    && (extract('_calV2ScheduleResubscribe').match(/_calV2LeaseCurrent\(lease\)/g) || []).length >= 3,
  'Calendar async realtime lease is missing: _calV2LeaseCurrent(lease)',
);
assert(
  calRealtimeSource.includes('if (!_calV2LeaseCurrent(lease)) return;')
    && calRealtimeSource.match(/_calV2LeaseCurrent\(lease\)/g).length >= 2,
  'Calendar realtime callback and delayed timer must both reject a stale surface lease',
);
for (const token of [
  '_calAbortActiveLoad();',
  "surface: document.getElementById('calView')",
  'clientEntryRun: _isClientLink ? _syncviewClientEntryDataRun : null',
  "if ((!ok || !_calLoadRunCurrent(loadRun)) && _calActiveLoad === loadRun)",
  'ownedTailTasks.push(_calRefreshParentLinkFlags(loadRun, false))',
  'ownedTailTasks.push(_calRefreshParentLinkFlags(loadRun, true))',
  'if (ownedTailTasks.length) await Promise.all(ownedTailTasks);',
  'if (_calActiveLoad === loadRun) _calActiveLoad = null;',
  'await _calV2EnsureSubscribed(slug, loadRun);',
]) {
  assert(calLoadSource.includes(token), 'Calendar load ownership is missing: ' + token);
}
assert(
  calLoadSource.indexOf('ownedTailTasks.push(_calRefreshParentLinkFlags(loadRun, false))')
    < calLoadSource.lastIndexOf('if (_calActiveLoad === loadRun) _calActiveLoad = null;'),
  'Calendar exact owner must remain attached until every owned post-load continuation settles',
);
/* The browser-side Linear reconcile and the Linear banner-meta fetch were both
   removed on 2026-09-22 with the `linear-issue-statuses` webhook (OPEN_REPAIRS
   235). What used to be proved here -- that each carried the completed load's
   surface lease through its transport and re-checked ownership after every
   await -- no longer has a transport to carry it through. The replacement
   assertions are the stronger ones: neither function exists in a form that can
   issue a request, and the load tail no longer schedules the reconcile. */
assert(
  !/function\s+_calReconcileLinearStatuses\b/.test(source),
  'The browser-side Linear status reconcile must stay removed (OPEN_REPAIRS 236)',
);
assert(
  !calLoadSource.includes('_calReconcileLinearStatuses'),
  'The calendar load tail must not schedule a browser-side Linear status reconcile',
);
assert(
  !calMetaSource.includes('fetch(')
    && calMetaSource.includes('_calLoadRunCurrent(loadRun)')
    && calMetaSource.includes('_calHydrateLinearMeta();'),
  'Calendar banner metadata must hydrate the persisted copy under the load lease and issue no request',
);

assert(
  calReturnSource.includes('if (_calStaffPagehideSuspended) return;')
    && calReturnSource.includes('loadCalendarPosts({ background: true, forceMeta: true, quiet: true });')
    && !calReturnSource.includes('_calRefreshParentLinkFlags('),
  'Calendar return metadata must run only inside the exact owned load tail',
);
for (const token of [
  '_calSetBgLoadInFlight(false);',
  'calState.loading = false;',
  '_calSetRefreshing(false);',
  '_calPendingBackgroundRender = false;',
  '_calPendingRenderInterval = null;',
  '_calLastReturnLoad = 0;',
  '_calLastNetworkLoadAt = 0;',
]) {
  assert(calClearSuspendSource.includes(token), 'staff Calendar pagehide reset is missing: ' + token);
}
assert(
  source.includes('function _calSetBgLoadInFlight(value) { _calBgLoadInFlight = value; }'),
  'the staff Calendar pagehide reset clears the background-load flag through its owner\'s setter',
);
assert(
  calSuspendSource.indexOf('_calFlushAllPending();') < calSuspendSource.indexOf('_calV2Teardown();')
    && calSuspendSource.includes('_calClearSuspendedLoadOwnership();'),
  'staff Calendar pagehide must flush writers before retiring read/realtime ownership',
);
assert(
  calResumeSource.includes('event.persisted !== true')
    && calResumeSource.includes('_calStaffPagehideSuspended = false;')
    && calResumeSource.includes('loadCalendarPosts({ background: true, forceMeta: true, skipCache: true });'),
  'persisted staff Calendar pageshow must install exactly one fresh owned load',
);
assert(
  clientResumeSource.includes('event.stopImmediatePropagation();')
    && clientResumeSource.indexOf('event.stopImmediatePropagation();')
      < clientResumeSource.indexOf('_syncviewStartClientEntry(false);'),
  'client BFCache capture must revalidate before Calendar return handlers can read',
);
assert(
  renderSource.includes("if(tab!=='calendar'&&typeof _calV2Teardown==='function')_calV2Teardown();"),
  'Calendar → Brief/Analytics/profile exits must retire transport without relying on navTo',
);
assert(
  renderSource.includes('if(clientOnly&&_syncviewRenderClientExtrasGate(sel,tab))return;'),
  'verified client Brief/Analytics renders must pass through the extras lifecycle gate',
);
for (const token of [
  "_fetchExtrasState={status:'loading',run:clientEntryRun||null}",
  "if(!tr.ok||!mrb.ok)throw new Error('analytics_extras_http')",
  'const csText=cs&&cs.ok?await cs.text():null',
  'attempt===_fetchExtrasAttempt&&_fetchExtrasPromise===tracked',
  "_fetchExtrasState={status:'ready',run:clientEntryRun||null}",
  '_fetchExtrasPromise=null',
  "_fetchExtrasState={status:current?'error':'idle'",
]) {
  assert(fetchExtrasSource.includes(token), 'extras promise lifecycle guard is missing: ' + token);
}
assert(
  fetchExtrasSource.indexOf("if(!tr.ok||!mrb.ok)throw new Error('analytics_extras_http')")
    < fetchExtrasSource.indexOf('const topvidsText=await tr.text();'),
  'all required extras HTTP statuses must be validated before any response body can be parsed or applied',
);
for (const token of [
  "if(state==='ready')return false",
  "if(state==='error')_syncviewClientExtrasErrorScreen",
  "_syncviewClientEntryLoader({client:cap.client,view:tab},{extras:true})",
]) {
  assert(clientExtrasGateSource.includes(token), 'client extras visible gate is missing: ' + token);
}
assert(
  clientExtrasRetrySource.includes('const request=_syncviewClientAnalyticsData(run);')
    && clientExtrasRetrySource.includes('_syncviewRenderClientExtrasGate(cap.client,tab);')
    && clientExtrasRetrySource.includes('_syncviewWatchClientExtras(request,run);')
    && !clientExtrasRetrySource.includes('_syncviewStartClientEntry'),
  'extras retry must make one fresh extras request without repeating client verification',
);
assert(
  (clientExtrasWatchSource.match(/_syncviewRefreshClientExtrasRoute\(clientEntryRun\)/g) || []).length === 2
    && clientExtrasWatchSource.includes('_syncviewClientEntryRunCurrent(clientEntryRun)'),
  'extras success and failure must both repaint only the current active client route',
);
assert(
  mountSxrClientSource.includes("if (typeof _calV2Teardown === 'function') _calV2Teardown();"),
  'Calendar → client Samples must retire transport without relying on navTo',
);
assert(
  purgeSource.indexOf("_calV2Teardown === 'function'") < purgeSource.indexOf('_calSetClient(null)'),
  'invalid-link/pagehide purge must abort Calendar before clearing client state',
);
assert(
  purgeSource.indexOf("_syncviewCancelBriefWork === 'function'") < purgeSource.indexOf('_setTabSummaryCache({})')
    && source.includes('function _setTabSummaryCache(value) { tabSummaryCache = value; }'),
  'invalid-link/pagehide purge must cancel Brief work before dropping timer/controller handles',
);
for (const token of [
  'tabSummaryStartTimers.forEach(timer=>clearTimeout(timer))',
  'tabSummaryControllers.forEach(controller=>controller.abort())',
]) {
  assert(cancelBriefSource.includes(token), 'Brief teardown is missing: ' + token);
}
assert(
  scheduleTabSummarySource.includes('tabSummaryStartTimers.delete(timer)')
    && scheduleTabSummarySource.includes('tabSummaryStartTimers.add(timer)')
    && renderTabSummarySource.includes('_scheduleTabSummary(name, briefType, tabId, tabData)')
    && prefetchTabSummarySource.includes('_scheduleTabSummary(name, briefType, tabId'),
  'every delayed tab-summary launch must use the one purge-owned timer registry',
);
for (const token of [
  'const clientEntryRun = _isClientLink ? _syncviewClientEntryDataRun : null',
  '_syncviewClientEntryRunCurrent(clientEntryRun)',
  'tabSummaryControllers.add(controller)',
  "clientEntryRun.signal.addEventListener('abort', abortForClientEntry",
  'tabSummaryControllers.delete(controller)',
]) {
  assert(tabSummarySource.includes(token), 'tab-summary client-entry lease is missing: ' + token);
}
assert(
  (tabSummarySource.match(/runCurrent\(\)/g) || []).length >= 5,
  'tab-summary work must recheck the client owner around every await/cache/render mutation',
);

const normalizeClient = value => String(value || '')
  .trim()
  .toLowerCase()
  .replace(/^dr\.?\s+/, '')
  .replace(/\s+(?:and|&)\s+/g, '&')
  .replace(/[^a-z0-9&]+/g, '');
const plain = value => JSON.parse(JSON.stringify(value));

function envelope(search, hash = '', state = null) {
  const context = {
    URLSearchParams,
    svRoute: { search() { return context.location.search || ''; }, hash() { return context.location.hash || ''; } },
    location: { search, hash },
    history: { state },
    wlNormalizeClient: normalizeClient,
  };
  vm.createContext(context);
  vm.runInContext([viewsDecl, keysDecl, slugSource, envelopeSource].join('\n'), context);
  return plain(context._syncviewClientEntryEnvelope());
}

assert.deepStrictEqual(envelope('?c=Client+One&t=current-token'), {
  ok: true,
  client: 'Client One',
  slug: 'clientone',
  token: 'current-token',
  view: 'analytics',
  tab: '', post: '',
  legacyHash: false,
});
assert.strictEqual(envelope('?c=Client+One').reason, 'missing_credential');
assert.strictEqual(envelope('?c=Client+One&t=one&t=two').reason, 'duplicate_t');
assert.strictEqual(envelope('?c=Client+One&t=token&prod=1').reason, 'mixed_entry');
// The per-browser way back from the split page (?split=0 / ?split=1) is the ONE extra key
// a client link may carry, and only with exactly those two values. Nothing else got looser.
for (const good of ['0', '1']) {
  const withSplit = envelope('?c=Client+One&t=current-token&split=' + good);
  assert.strictEqual(withSplit.ok, true, 'a client link with ?split=' + good + ' passes the entry check');
  assert.strictEqual(withSplit.token, 'current-token');
  assert.strictEqual(withSplit.view, 'analytics');
  assert.strictEqual(envelope('?split=' + good + '&c=Client+One&t=current-token&v=calendar').ok, true, 'split first, then the link');
  assert.strictEqual(envelope('?c=Client+One&t=current-token&v=sample-reviews&sxr=1&split=' + good).ok, true, 'split on a Samples link');
}
for (const bad of ['2', '', 'true', '00', ' 0', '0%20', 'off']) {
  assert.strictEqual(envelope('?c=Client+One&t=token&split=' + encodeURIComponent(bad)).reason, 'invalid_split', 'split=' + JSON.stringify(bad) + ' is refused');
}
assert.strictEqual(envelope('?c=Client+One&t=token&split=0&split=1').reason, 'duplicate_split');
assert.strictEqual(envelope('?c=Client+One&t=token&split=0&split=0').reason, 'duplicate_split');
for (const other of ['splitx', 'SPLIT', 'Split', 'spl', 'prod', 'kasper', 'nav', 'debug', 'sv_path', 'intake', 'onboarding']) {
  assert.strictEqual(envelope('?c=Client+One&t=token&' + other + '=1').reason, 'mixed_entry', other + ' is still refused');
  assert.strictEqual(envelope('?c=Client+One&t=token&split=0&' + other + '=1').reason, 'mixed_entry', other + ' is still refused next to split');
}
// post=<card> (a client's link for one post) opens on that card. One plain id, for the Calendar and the Samples only.
assert.strictEqual(envelope('?c=Client+One&t=current-token&v=calendar&post=p_1-a').post, 'p_1-a', 'post is carried for a Calendar link');
assert.strictEqual(envelope('?c=Client+One&t=current-token&v=sample-reviews&sxr=1&post=sr_1').post, 'sr_1', 'post is carried for a Samples link');
assert.strictEqual(envelope('?c=Client+One&t=current-token&post=p_1').post, '', 'and ignored on an Analytics link');
for (const bad of ['', 'a b', '<x>', '../x', 'x'.repeat(81)]) {
  assert.strictEqual(envelope('?c=Client+One&t=token&v=calendar&post=' + encodeURIComponent(bad)).reason, 'invalid_post', 'post=' + JSON.stringify(bad) + ' is refused');
}
assert.strictEqual(envelope('?c=Client+One&t=token&v=calendar&post=a&post=b').reason, 'duplicate_post', 'a repeated post is refused');
assert.strictEqual(envelope('?c=Client+One&v=calendar&post=a').reason, 'missing_credential', 'post never stands in for a credential');
// tab=review (the Notify client alert's link) opens the Calendar or the Samples on Review. Only that value.
assert.strictEqual(envelope('?c=Client+One&t=current-token&v=calendar&tab=review').tab, 'review', 'tab=review is carried for a Calendar link');
assert.strictEqual(envelope('?c=Client+One&t=current-token&v=sample-reviews&sxr=1&tab=review').tab, 'review', 'tab=review is carried for a Samples link');
assert.strictEqual(envelope('?c=Client+One&t=current-token&v=calendar').tab, '', 'a link without tab carries none');
assert.strictEqual(envelope('?c=Client+One&t=current-token&tab=review').ok, true, 'tab=review on an Analytics link is accepted');
assert.strictEqual(envelope('?c=Client+One&t=current-token&tab=review').tab, '', 'and ignored there');
for (const bad of ['sheet', '', 'Review', 'month', 'review ']) {
  assert.strictEqual(envelope('?c=Client+One&t=token&v=calendar&tab=' + encodeURIComponent(bad)).reason, 'invalid_tab', 'tab=' + JSON.stringify(bad) + ' is refused');
}
assert.strictEqual(envelope('?c=Client+One&t=token&v=calendar&tab=review&tab=review').reason, 'duplicate_tab', 'a repeated tab is refused');
assert.strictEqual(envelope('?c=Client+One&t=token&v=calendar&tab=review&prod=1').reason, 'mixed_entry', 'tab does not let another key through');
assert.strictEqual(envelope('?c=Client+One&tab=review').reason, 'missing_credential', 'tab never stands in for a credential');
assert.strictEqual(envelope('?c=Client+One&split=0').reason, 'missing_credential', 'split never stands in for a credential');
assert.strictEqual(envelope('?split=0').reason, 'missing_credential');
assert.strictEqual(envelope('?c=Client+One&t=token&v=unknown').reason, 'unsupported_view');
assert.strictEqual(envelope('?c=Client+One&t=token&sxr=1').reason, 'mixed_samples_entry');
assert.strictEqual(envelope('?c=Client+One&t=token&v=sample-reviews').reason, 'invalid_samples_entry');
assert.strictEqual(envelope('?c=Client+One&t=token', '#Other Client').reason, 'mixed_hash');
assert.strictEqual(envelope('?c=Client+One&t=token', '', { nav: 'production' }).reason, 'staff_history');
assert.strictEqual(envelope('?c=Client+One&t=token', '', { client: 'Other Client' }).reason, 'mismatched_history');
assert.strictEqual(
  envelope('?c=Client+One&t=token', '#Client%20One').legacyHash,
  true,
  'the exact historical same-client hash is migration input only',
);
assert.strictEqual(
  envelope('?c=Client+One&t=token', '', { client: 'Client One', clientTab: 'calendar' }).view,
  'calendar',
  'same-client history may restore a supported profile subtab',
);
// Client links show only Analytics and Content Calendar: a stale Brief
// history entry or an old v=brief link lands on the Calendar, never an error.
assert.strictEqual(
  envelope('?c=Client+One&t=token', '', { client: 'Client One', clientTab: 'brief' }).view,
  'calendar',
  'a stale same-client Brief history entry restores the Calendar',
);
assert.deepStrictEqual(envelope('?c=Client+One&t=current-token&v=brief'), {
  ok: true,
  client: 'Client One',
  slug: 'clientone',
  token: 'current-token',
  view: 'calendar',
  tab: '', post: '',
  legacyHash: false,
}, 'a legacy v=brief client link is accepted and redirected to the Calendar');

function canonicalize(entry) {
  let replacement = null;
  const context = {
    URLSearchParams,
    svRoute: { search() { return context.location.search || ''; }, hash() { return context.location.hash || ''; } },
    location: {
      search: '?c=Client+One&t=current-token&v=samples',
      pathname: '/',
    },
    history: {
      state: { client: 'Client One' },
      replaceState(state, _title, url) { replacement = { state: plain(state), url }; },
    },
    _syncviewClientEntrySlug: normalizeClient,
  };
  vm.createContext(context);
  vm.runInContext(canonicalizeSource, context);
  const capability = plain(context._syncviewCanonicalizeClientEntry(entry));
  return { capability, replacement };
}

const canonical = canonicalize({
  ok: true,
  client: 'Client One',
  slug: 'clientone',
  token: 'current-token',
  view: 'samples',
});
assert.deepStrictEqual(canonical.capability, {
  client: 'Client One',
  slug: 'clientone',
  view: 'sample-reviews',
  tab: '', post: '',
  verified: true,
});
assert.strictEqual(canonical.replacement.state.client, 'Client One');
assert.strictEqual(canonical.replacement.state.clientSlug, 'clientone');
assert.strictEqual(canonical.replacement.state.clientTab, 'sample-reviews');
assert.strictEqual(canonical.replacement.state.clientEntryView, 'sample-reviews');
assert.strictEqual(canonical.replacement.state.nav, null);
const canonicalQuery = new URLSearchParams(canonical.replacement.url.split('?')[1]);
assert.strictEqual(canonicalQuery.get('c'), 'Client One');
assert.strictEqual(canonicalQuery.get('t'), 'current-token');
assert.strictEqual(canonicalQuery.get('v'), 'sample-reviews');
assert.strictEqual(canonicalQuery.get('sxr'), '1');
assert(!canonical.replacement.url.includes('#'), 'canonical client route must discard legacy hash authority');
{
  // After the link is verified the split key leaves the address; the link itself is untouched.
  let seen = null;
  const context = {
    URLSearchParams,
    svRoute: { search() { return context.location.search; }, hash() { return ''; } },
    location: { search: '?c=Client+One&t=current-token&v=calendar&split=0', pathname: '/index.html' },
    history: { state: null, replaceState(_s, _t, url) { seen = url; } },
    _syncviewClientEntrySlug: normalizeClient,
  };
  vm.createContext(context);
  vm.runInContext(canonicalizeSource, context);
  context._syncviewCanonicalizeClientEntry({ ok: true, client: 'Client One', slug: 'clientone', token: 'current-token', view: 'calendar' });
  const q = new URLSearchParams(seen.split('?')[1]);
  assert(!q.has('split'), 'the verified client link is rewritten without ?split');
  assert.strictEqual(q.get('c'), 'Client One');
  assert.strictEqual(q.get('t'), 'current-token');
  assert.strictEqual(q.get('v'), 'calendar');
  assert.strictEqual(seen.split('?')[0], '/index.html', 'the path the link was opened on is kept');
}
assert(!Object.prototype.hasOwnProperty.call(canonical.capability, 'token'), 'verified capability must not retain the raw token');

async function preflight({
  envelopeResult,
  response,
  thrown,
  generation = 4,
  currentGeneration = 4,
  href = 'https://sync.invalid/?c=Client+One&t=current-token&v=calendar',
  currentHref = href,
}) {
  const requests = [];
  // The page's own names module: what the answer teaches it decides who the link opens.
  const names = clientNames({ seed: ['Other Client'], search: '?c=Client+One' });
  const context = {
    CLIENT_TOKEN_VERIFY_URL: 'https://supabase.invalid/functions/v1/client-token-verify',
    SYNCVIEW_CLIENT_ENTRY_PROTOCOL: 'syncview-client-entry-v1',
    wlLearnClientIds: names.wlLearnClientIds,
    wlNormalizeClient: names.wlNormalizeClient,
    _syncviewClientEntryEnvelope: () => envelopeResult || {
      ok: true,
      client: 'Client One',
      slug: 'clientone',
      token: 'current-token',
      view: 'calendar',
    },
    _syncviewClientEntrySlug: names.wlNormalizeClient,
    _syncviewClientEntryGeneration: currentGeneration,
    location: { href: currentHref },
    fetch: async (url, options) => {
      requests.push({ url, options });
      if (thrown) throw thrown;
      return response;
    },
  };
  // No early (head) answer in these cases: the app makes its own request.
  context._syncviewTakeEarlyClientVerify = () => null;
  vm.createContext(context);
  vm.runInContext(preflightSource, context);
  const verdict = await context._syncviewPreflightClientEntry(generation, href);
  return { verdict: plain(verdict), requests, addressOf: names.wlNormalizeClient };
}

(async () => {
  const success = await preflight({
    response: {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        valid: true,
        active: true,
        strict: true,
        protocol: 'syncview-client-entry-v1',
        slug: 'clientone',
        view: 'calendar',
        display_name: 'Client One',
      }),
    },
  });
  assert.strictEqual(success.verdict.kind, 'ok');
  assert.strictEqual(success.verdict.entry.client, 'Client One');
  assert.strictEqual(success.requests.length, 1);
  assert.strictEqual(success.requests[0].url, 'https://supabase.invalid/functions/v1/client-token-verify');
  assert.strictEqual(success.requests[0].options.method, 'POST', 'a POST answer is never kept by a browser');
  assert.strictEqual(success.requests[0].options.cache, undefined, 'and with no cache mode the permission question is asked once (calls-ask-once-browser)');
  assert.deepStrictEqual(JSON.parse(success.requests[0].options.body), {
    client: 'Client One',
    slug: 'clientone',
    token: 'current-token',
    view: 'calendar',
    strict: true,
  });

  const permissiveInvalid = await preflight({
    response: {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, valid: false, slug: 'clientone', view: 'calendar' }),
    },
  });
  assert.strictEqual(permissiveInvalid.verdict.kind, 'invalid',
    'HTTP 200 without valid=true must never authorize a client');

  const oldVerifierShape = await preflight({
    response: {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, valid: true, slug: 'clientone' }),
    },
  });
  assert.strictEqual(oldVerifierShape.verdict.kind, 'invalid',
    'an old verifier response must fail closed until the strict active protocol is deployed');

  const wrongBinding = await preflight({
    response: {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        valid: true,
        active: true,
        strict: true,
        protocol: 'syncview-client-entry-v1',
        slug: 'otherclient',
        view: 'calendar',
        display_name: 'Other Client',
      }),
    },
  });
  assert.strictEqual(wrongBinding.verdict.kind, 'invalid');

  // A renamed client (OPEN_REPAIRS 850). The database answers with their id and the name they have now; a link names them
  // by either one, and the page then goes by the id. Any other pair is somebody else and stays refused.
  const answer = (slug, display_name) => ({
    ok: true,
    status: 200,
    json: async () => ({
      ok: true,
      valid: true,
      active: true,
      strict: true,
      protocol: 'syncview-client-entry-v1',
      slug,
      view: 'calendar',
      display_name,
    }),
  });
  const linkNaming = client => ({ ok: true, client, slug: normalizeClient(client), token: 'current-token', view: 'calendar' });
  for (const [when, client] of [['before', 'Client One'], ['after', 'Different Client']]) {
    const renamed = await preflight({ envelopeResult: linkNaming(client), response: answer('clientone', 'Different Client') });
    assert.strictEqual(renamed.verdict.kind, 'ok', 'a link made ' + when + ' the rename opens');
    assert.deepStrictEqual([renamed.verdict.entry.client, renamed.verdict.entry.slug], ['Different Client', 'clientone'],
      'as the client it is now, at the id everything is saved under');
    assert.strictEqual(renamed.addressOf('Different Client'), 'clientone', 'and the page reads and saves at that id from then on');
  }
  const thirdName = await preflight({ envelopeResult: linkNaming('Third Client'), response: answer('clientone', 'Different Client') });
  assert.strictEqual(thirdName.verdict.kind, 'invalid', 'a link naming neither the id nor today\'s name is refused');
  const idAsName = await preflight({ response: answer('clientone', 'otherclient') });
  assert.strictEqual(idAsName.verdict.kind, 'invalid', 'a name that would lead the page to another client\'s id is refused');
  const noName = await preflight({ response: answer('clientone', '') });
  assert.strictEqual(noName.verdict.kind, 'invalid', 'an answer without a name is refused');

  const denied = await preflight({
    response: { ok: false, status: 410, json: async () => ({ ok: false }) },
  });
  assert.strictEqual(denied.verdict.kind, 'invalid');

  const serverFailure = await preflight({
    response: { ok: false, status: 500, json: async () => ({ ok: false }) },
  });
  assert.strictEqual(serverFailure.verdict.kind, 'retry');

  const requestTimeout = await preflight({
    response: { ok: false, status: 408, json: async () => ({ ok: false }) },
  });
  assert.strictEqual(requestTimeout.verdict.kind, 'retry',
    'an upstream request-timeout response must retain the visible retry path');

  const networkFailure = await preflight({ thrown: new Error('synthetic offline') });
  assert.strictEqual(networkFailure.verdict.kind, 'retry');

  const invalidEnvelope = await preflight({
    envelopeResult: { ok: false, reason: 'mixed_entry' },
    response: { ok: true, status: 200, json: async () => ({ ok: true }) },
  });
  assert.deepStrictEqual(invalidEnvelope.verdict, { kind: 'invalid', reason: 'mixed_entry' });
  assert.strictEqual(invalidEnvelope.requests.length, 0, 'malformed entry must not reach any service or data request');

  const stale = await preflight({
    currentGeneration: 5,
    response: {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, valid: true, slug: 'clientone', view: 'calendar' }),
    },
  });
  assert.strictEqual(stale.verdict.kind, 'stale', 'late verifier result must not take over a newer entry attempt');

  /* Speed sweep 2026-10-17: the <head> starts the link check while the
     document parses. It must hit the same verifier, and the app may use its
     answer only for the identical body on the identical address, once, fresh.
     (qa/boot/client-entry-sequence.js proves in a browser that a valid link
     still makes exactly one verifier call and a malformed one makes none.) */
  {
    const headUrl = (source.match(/fetch\('(https:\/\/[^']+\/functions\/v1\/client-token-verify)'/) || [])[1];
    const supa = (source.match(/const CAL_SUPABASE_URL\s*=\s*'([^']+)'/) || [])[1];
    assert(headUrl && supa && headUrl === supa + '/functions/v1/client-token-verify',
      'the head\'s early link check must call the same verifier as CLIENT_TOKEN_VERIFY_URL');
    const preflight = extract('_syncviewPreflightClientEntry');
    assert(/const early = _syncviewTakeEarlyClientVerify\(body\);/.test(preflight)
      && /body: JSON\.stringify\(\{ client: cvClient, slug: cvSlug, token: cvToken, view: cvView, strict: true \}\)|var cvBody = JSON\.stringify\(\{ client: cvClient, slug: cvSlug, token: cvToken, view: cvView, strict: true \}\)/.test(source)
      && /const body = JSON\.stringify\(\{ client: entry\.client, slug: entry\.slug, token: entry\.token, view: entry\.view, strict: true \}\);/.test(preflight),
      'head and app must build the verifier body from the same five fields in the same order');
    const box = { Date, Number, location: { href: 'https://x.invalid/?c=A&t=T&v=calendar' }, window: {} };
    vm.createContext(box);
    vm.runInContext(extract('_syncviewTakeEarlyClientVerify') + '\nthis.take = _syncviewTakeEarlyClientVerify;', box);
    const resp = { marker: 1 };
    const seed = (over) => { box.window.__svEarlyClientVerify = Object.assign({ body: 'B', href: box.location.href, at: Date.now(), response: resp }, over || {}); };
    seed(); assert.strictEqual(box.take('B'), resp, 'an identical body on the same address is taken');
    assert.strictEqual(box.take('B'), null, 'and only once');
    seed(); assert.strictEqual(box.take('B2'), null, 'a different body is never taken');
    assert.strictEqual(box.window.__svEarlyClientVerify, null, 'a refused early answer is dropped, not kept for later');
    seed({ href: 'https://x.invalid/?c=B&t=T' }); assert.strictEqual(box.take('B'), null, 'an answer for another address is never taken');
    seed({ at: Date.now() - 61000 }); assert.strictEqual(box.take('B'), null, 'an answer older than a minute is never taken');
    seed({ at: 'x' }); assert.strictEqual(box.take('B'), null, 'an answer with no valid time is never taken');
  }
  console.log('client entry strict preflight checks: ok');
})().catch(error => {
  console.error(error);
  process.exit(1);
});
