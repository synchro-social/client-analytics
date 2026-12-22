'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
function between(start, end) {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a + start.length);
  assert(a >= 0 && b > a, `missing source range: ${start}`);
  return source.slice(a, b);
}

const shared = between('const WRITE_UI_PRODUCTION_WRITE_URL', 'function _calUpsertFetch');
assert(shared.includes("'/functions/v1/production-write'"));
assert(shared.includes('const authority = await _writeUiRefreshAuthority()'), 'every gateway intent must live-read authority before its first attempt');
assert(shared.includes("throw _writeUiGatewayError(409, 'legacy_resume_lease_revoked')")
  && shared.indexOf('requireResumeOwner();', shared.indexOf('await _writeUiRefreshAuthority() || _writeUiRecentAuthority();'))
    < shared.indexOf('const resp = await (_isClientLink ? _calClientKeepaliveFetch(WRITE_UI_PRODUCTION_WRITE_URL, init) : fetch(WRITE_UI_PRODUCTION_WRITE_URL, init))')
  && shared.includes('onLegacyResumeTransportStart'),
'legacy queue gateway retries must recheck the exact owner after internal awaits and at the real POST boundary');
assert(shared.includes("throw _writeUiGatewayError(503, 'authority_unavailable')"), 'authority lookup must fail closed');
assert(shared.includes('_syncviewEfHeaders('), 'gateway must reuse staff/client authentication headers');
assert(source.includes('const run = _syncviewClientEntryDataRun')
  && source.includes('_syncviewClientEntryRunCurrent(run) ? _syncviewClientWriteToken()'),
'client credentials must not attach before the exact strict-verification run is current');
assert(shared.includes('payload.legacy_parity = true'), 'Linear-authority parity must be explicit');
assert(shared.includes("intent.legacyOnly && authority[intent.team] !== 'linear'"), 'a stale legacy queue row must be rejected before transport after a team flip');
assert(shared.includes('payload.id = intent.nativeId'), 'native linkage must be preferred');

const calendar = between('function _calPushStatusToLinear', 'function _calUrgentSameRound');
assert(calendar.includes("surface: 'calendar'"));
assert(calendar.includes("await _writeUiUseGatewayWhenReady('calendar', meta)"), 'Calendar reroute awaits its client allowlist');
/* REWRITTEN 2026-09-22 (OPEN_REPAIRS 239). "Retains both legacy transports"
   was the point of the reroute work: reroute to the gateway WITHOUT losing the
   n8n lane. The lane's destination is revoked, so the writers keep the reroute
   and drop the fallback. Pinned as the retired answer instead. */
assert(calendar.includes('legacy_transport_retired: true')
  && !calendar.includes('_calLegacyPushStatusToLinear(')
  && !calendar.includes('_calLegacyPostLinearComment('), 'Calendar answers the retired legacy lane without sending');
assert(calendar.includes('_writeUiGatewayWithRepair({'));
assert(calendar.includes('native_comment_id: nativeCommentId'));
assert(calendar.includes('parent_id:'));
assert(calendar.includes('audience:'));
assert(calendar.includes('is_tweak:'));
assert(calendar.includes('round:'));
assert(calendar.includes('const targetKey = nativeId || url'), 'Calendar status accepts a native id without a Linear URL');
assert(calendar.includes('return chain'), 'Calendar status exposes an awaitable gateway acknowledgement');
assert(calendar.includes('if (!url && !nativeId)') && calendar.includes("_writeUiClassifyTargetless('calendar'"), 'Calendar comment accepts native id and live-classifies every targetless write');
assert(!source.includes('fetch(LINEAR_SET_STATUS_URL') && !source.includes('fetch(LINEAR_ADD_COMMENT_URL'), 'no lane fetches the retired n8n write endpoints any more');

const sxr = between('function _sxrPushStatusToLinear', '/* `_sxrSyncStatusFromLinear` (link-time');
assert(sxr.includes("surface: 'sxr'"));
assert(sxr.includes("await _writeUiUseGatewayWhenReady('sxr', meta)"), 'SXR reroute awaits its client allowlist');
assert(sxr.includes('legacy_transport_retired: true')
  && !sxr.includes('_sxrLegacyPushStatusToLinear(')
  && !sxr.includes('_sxrLegacyPostLinearComment('), 'SXR answers the retired legacy lane without sending');
assert(sxr.includes('_writeUiGatewayWithRepair({'));
assert(sxr.includes('native_comment_id: nativeCommentId'));
assert(sxr.includes('const targetKey = nativeId || url'), 'SXR status accepts a native id without a Linear URL');
assert(sxr.includes('return chain'), 'SXR status exposes an awaitable gateway acknowledgement');
assert(sxr.includes('if (!url && !nativeId)') && sxr.includes("_writeUiClassifyTargetless('sxr'"), 'SXR comment accepts native id and live-classifies every targetless write');

/* The two enqueues that put identified n8n retries on the cross-tab queue are
   retired with the senders whose catch blocks were their only callers
   (OPEN_REPAIRS 239): a retry against a revoked webhook is debt nothing can
   pay. The cross-tab queue itself survives for source-gate records. */
assert(!source.includes('function _linearOutboxEnqueue(')
  && !source.includes('function _sxrLinearOutboxEnqueue('),
'both Linear retry enqueues are retired');

const calDrain = between('async function _linearOutboxFlushRun', 'window.clearLinearOutbox');
const sxrDrain = between('async function _sxrLinearOutboxFlushRun', 'window.clearSxrLinearOutbox');
for (const [name, drain] of [['Calendar', calDrain], ['SXR', sxrDrain]]) {
  assert(drain.includes("it.transport === 'legacy_n8n') continue;")
    && !drain.includes('LINEAR_ADD_COMMENT_URL') && !drain.includes('LINEAR_SET_STATUS_URL'), `${name} drops retired legacy rows instead of retrying them against a revoked webhook`);
  assert(drain.includes("it.kind === 'comment' || it.kind === 'status'"), `${name} historical statuses and comments must both leave the active queue`);
  assert(drain.includes('native_comment_id'), `${name} queue must persist a stable comment id`);
  assert(drain.includes('legacy_actor_unverifiable'), `${name} must quarantine unverifiable historical attribution without replay`);
  assert(drain.includes("owner.kind === 'client'")
    && drain.includes('snapshot.filter(item => _writeUiLegacyItemOwnedBy(item, owner))'),
  `${name} client drain must select only debt owned by the verified client`);
  assert(drain.indexOf('await _writeUiPrimeRerouteFlag()') > drain.indexOf('_writeUiLegacyResumeOwnerCurrent(owner)')
    && drain.indexOf('_writeUiLegacyResumeOwnerCurrent(owner)', drain.indexOf('await _writeUiPrimeRerouteFlag()'))
      < drain.indexOf("_writeUiLegacyDrainWithLock('"),
  `${name} drain must recheck its exact lease after the routing read and before taking the delivery lock`);
  /* Was "either POST transport": the legacy webhook POST and the gateway
     resume post each had to recheck the lease immediately before sending. The
     legacy POST is retired (OPEN_REPAIRS 239), so there is one transport left
     and the rule applies to it alone. */
  const gatewayPostAt = drain.indexOf('await _writeUiGatewayPost({');
  assert(!drain.includes('const resp = await fetch(endpoint'),
  `${name} drain has no legacy POST transport left to guard`);
  assert(gatewayPostAt > 0
    && drain.lastIndexOf('_writeUiLegacyResumeOwnerCurrent(owner)', gatewayPostAt) < gatewayPostAt
    && drain.lastIndexOf('_writeUiLegacyResumeOwnerCurrent(owner)', gatewayPostAt) > drain.lastIndexOf('try {', gatewayPostAt),
  `${name} drain must recheck the exact lease immediately before its remaining POST transport`);
  const finalizeAt = drain.indexOf('await _writeUiLegacyFinalizeFlush(');
  assert(finalizeAt >= 0
    && drain.includes('() => deliveryStarted || _writeUiLegacyResumeOwnerCurrent(owner)')
    && drain.indexOf('if (finalized && finalized.deferred === true)', finalizeAt) > finalizeAt,
  `${name} finalizer must retain a no-transport row when its owner expires while waiting for the surface lock`);
}

const legacyFinalize = between('async function _writeUiLegacyFinalizeFlush', 'function _writeUiLegacyQuarantine');
assert(legacyFinalize.indexOf("typeof finalizeGuard === 'function'") >= 0
  && legacyFinalize.indexOf("typeof finalizeGuard === 'function'")
    < legacyFinalize.indexOf('_writeUiLegacyOutboxItems(surface)'),
'the optional lease guard must run inside the acquired finalizer lock before any queue read or write');

const legacyOwner = between('const _writeUiLegacyClientRunIds', 'function _writeUiGatewayError');
assert(legacyOwner.includes('new WeakMap()')
  && legacyOwner.includes('runId = ++_writeUiLegacyClientRunIdSeq')
  && legacyOwner.includes("['client', owner.runId, owner.generation, owner.slug]"),
'client queue coalescing keys must bind captured run identity and generation, not mutable href');
assert(legacyOwner.includes('verificationEpoch: _syncviewStaffVerificationEpoch')
  && legacyOwner.includes("['staff', owner.principal, owner.verificationEpoch]")
  && legacyOwner.includes('Number(owner.verificationEpoch) === _syncviewStaffVerificationEpoch'),
'staff queue owners must bind the exact successful verification epoch as well as the principal');
const staffIdentity = between('let _syncviewStaffIdentityVerified', 'function _syncviewStaffEsc');
assert(staffIdentity.includes('let _syncviewStaffVerificationEpoch = 0'));
assert(source.includes('function _syncviewInvalidateStaffVerification()')
  && source.includes('function _syncviewAcceptStaffVerification()')
  && source.includes('_syncviewAcceptStaffVerification();'),
'staff verification success and invalidation must advance a monotonic session epoch');
assert(legacyOwner.includes("String(item && item.client_slug || '')")
  && legacyOwner.includes('if (!slug || slug !== owner.slug) return false')
  && legacyOwner.includes('if (!gateSlug || gateSlug !== owner.slug) return false'),
'client queue ownership must fail closed for foreign, empty, or inconsistent client slugs');

const lifecycle = between('function _writeUiResumeLegacyQueues', '/* `_sxrSyncStatusFromLinear` (link-time');
for (const event of ["'focus'", "'pageshow'", "'pagehide'", "'online'", "'visibilitychange'", "'startup'"]) {
  assert(lifecycle.includes(event), `legacy queue lifecycle missing ${event}`);
}
assert(lifecycle.includes('_writeUiRefreshAuthority()'));
assert(lifecycle.includes('_writeUiExpireV1Caches()'));
assert(lifecycle.indexOf('const owner = _writeUiLegacyResumeOwner(clientEntryRun)')
  < lifecycle.indexOf('await _writeUiHealRerouteFlag()'),
'every lifecycle resume must acquire a verified owner before any queue work');
// item 70: the resume HEALS rather than merely primes -- a boot whose flag
// read timed out must stop being dark on the next resume, not on the next
// page load. The drain-side prime pins above are unchanged on purpose.
assert(lifecycle.indexOf('await _writeUiHealRerouteFlag()') < lifecycle.indexOf('const linearQueueResume'), 'retry classification must await the per-client allowlist');
assert(lifecycle.indexOf('const linearQueueResume') < lifecycle.indexOf('const authority = await _writeUiRefreshAuthority()'), 'identified legacy n8n retries must not depend on prod_authority availability');
assert(lifecycle.includes('_resumePendingCalCardJobs(authority)'), 'post-submit v1 jobs must share the authority-gated lifecycle');
assert(lifecycle.includes("_writeUiResumeLegacyQueues('timer')"), 'legacy queues need a bounded timer drain path');
const pagehideAt = lifecycle.indexOf("window.addEventListener('pagehide'");
const pagehideOwnerAt = lifecycle.indexOf('const owner = _writeUiLegacyResumeOwner()', pagehideAt);
const pagehideReadAt = lifecycle.indexOf('const calendarCount = _linearOutboxRead()', pagehideAt);
assert(pagehideOwnerAt > pagehideAt
  && lifecycle.indexOf('if (!_writeUiLegacyResumeOwnerCurrent(owner)) return', pagehideOwnerAt) < pagehideReadAt,
'pagehide diagnostics must not inspect queue storage before client or staff verification');
const clientResumeAt = lifecycle.indexOf("if (owner.kind === 'client')");
const staffResumeAt = lifecycle.indexOf('_writeUiExpireV1Caches()', clientResumeAt);
const clientResume = lifecycle.slice(clientResumeAt, staffResumeAt);
assert(clientResumeAt >= 0 && staffResumeAt > clientResumeAt
  && clientResume.includes('_linearOutboxFlush(owner)')
  && clientResume.includes('_sxrLinearOutboxFlush(owner)')
  && !clientResume.includes('_linearIntakeRead')
  && !clientResume.includes('_calCardJobsRead')
  && !clientResume.includes('_writeUiRefreshAuthority')
  && !clientResume.includes('_writeUiResumeSourceRepairs')
  && !clientResume.includes('_kasperResumeSourceRepairs')
  && !clientResume.includes('_writeUiLegacyHydrateConfirmedCacheAfterAuthority'),
'verified client resume is limited to matching Calendar/SXR retry debt and excludes staff/global repair lanes');
const clientEntry = between('function _syncviewPurgeClientEntrySurface', 'function _syncviewSuspendClientEntry');
assert(clientEntry.includes('_writeUiCancelClientLegacyRetryTimers()')
  && clientEntry.includes("_writeUiResumeLegacyQueues('client-verified', dataRun).catch"),
'client teardown clears retry timers and strict success explicitly resumes debt without awaiting it');
assert(source.includes('window.peekSxrLinearOutbox'));
assert(lifecycle.includes('window.peekWriteUiLegacyQueueState'));
for (const field of ['calendar_linear', 'sxr_linear', 'submission_cards', 'native_intake', 'source_repairs', 'legacy_quarantine']) assert(lifecycle.includes(field));
assert(lifecycle.includes('unknown_records') && lifecycle.includes("drain_state: unknown ? 'unknown' : 'observed'"), 'corrupt local debt cannot be reported as a clean zero');
const cardJobs = between('function _calCardJobTeams', '// Tabs that fetch their own data sources');
assert(cardJobs.includes("authority[team] !== 'linear'"), 'post-submit v1 jobs may drain only while every required team remains Linear-authoritative');
assert(cardJobs.includes("'discarded_authority'"), 'flipped-team v1 jobs must terminally discard with diagnostics');

assert(source.includes("const CAL_LINEAR_META_LS_KEY = 'syncview_calLinearMeta_v2'"));
assert(source.includes("const CAL_CACHE_KEY_PREFIX = 'syncview_calCache_v2:'"));
assert(source.includes("const SXR_CACHE_PREFIX = 'syncview_sxr_cache_v2_'"));
assert(source.includes('_writeUiFilterCachedPosts(parsed.posts, authority)'));
assert(source.includes('_writeUiFilterCachedPosts(o.posts, authority)'));
assert(source.includes('if (!authority) return null;'), 'cache reads must fail closed without live authority');

assert(source.includes("await _calPushStatusToLinear(post.linear_issue_id"));
assert(source.includes("await _calPushStatusToLinear(post.graphic_linear_issue_id"));
assert(source.includes("await _sxrPushStatusToLinear(post.linear_issue_id"));
assert(source.includes("await _sxrPushStatusToLinear(post.graphic_linear_issue_id"));
assert(source.includes('comment: newComment'));
assert(source.includes('parentId: msg.parent_id'));
assert(source.includes('comment: linearMeta'));
assert(!source.includes('if (linUrl) _calPostLinearComment'));
assert(!source.includes('if (linUrl) _sxrPostLinearComment'));

// Archiving a card parks its sub-issues in Backlog instead of leaving them
// live on people's queues. The card row is already written by the time the
// park runs, so the park may report but never throw.
const archiveOne = between('async function _calArchiveOne', 'async function _calArchiveParkSubIssues');
const archiveCommitAt = archiveOne.indexOf("throw new Error(json.error || 'archive failed')");
const archiveParkAt = archiveOne.indexOf('await _calArchiveParkSubIssues(');
assert(archiveCommitAt >= 0 && archiveParkAt > archiveCommitAt,
'sub-issues are parked only after the card archive itself commits');
const parkSubIssues = between('async function _calArchiveParkSubIssues', 'function _calToggleSelectMode');
assert(parkSubIssues.includes("for (const component of ['video', 'graphic'])")
  && parkSubIssues.includes("await _calPushStatusToLinear(url, 'Backlog', {"),
'archiving parks both components through the same status push a human status edit uses');
assert(parkSubIssues.includes('if (!url && !nativeId) continue;'),
'a component with neither a Linear link nor a native deliverable has nothing to park');
assert(!/\bthrow\b/.test(parkSubIssues) && /catch \(error\) \{[^]*?failed \+= 1;/.test(parkSubIssues),
'a park failure is counted and surfaced but never fails an archive that already committed');
assert(_writeUiNativeStatusMapsBacklog(), "'Backlog' must resolve to the native backlog status");

// A natively created card takes its Linear URL from the create response, so a
// card whose mirror had not landed yet is written with an empty link that
// nothing ever fills in. The deliverable holds the URL; the card adopts it.
const linkRows = between('async function _calFetchDeliverableLinkRows', '/* Adopt a Linear link');
assert(linkRows.includes("'/rest/v1/deliverables?select=id,card_id,linear_issue_url'"),
'link adoption reads the deliverable columns anon is granted, card binding included');
assert(linkRows.includes('if (!response.ok) return new Map();')
  && linkRows.includes('catch (_e) {'),
'a failed or malformed link lookup yields nothing to adopt rather than throwing out of the load');
const adoptLinks = between('async function _calAdoptDeliverableLinks', 'async function _calRefreshParentLinkFlags');
assert(adoptLinks.includes("if (String(post[field] || '').trim()) continue;")
  && adoptLinks.includes("if (!post || String(post[slot.field] || '').trim()) continue;"),
'an occupied link slot is skipped both when selecting candidates and again after the lookup await');
assert(adoptLinks.includes('if (boundCard && boundCard !== slot.pid) continue;'),
'a deliverable bound to a different card can never supply this card a link');
assert(adoptLinks.includes('if (_writeUiNativeId(post, slot.component) !== deliverableId) continue;'),
'the card binding is re-read after the await, so a re-pointed card is not written from a stale row');
// The branch pushes inside `if (!opts.background)` / `else if (opts.forceMeta)`
// sit one level deeper than the unconditional tail work, so indentation is what
// distinguishes "every load" from "foreground only" here.
const loadTail = between('const ownedTailTasks = [];', '_calApplyFocusRequest();');
assert(loadTail.includes('\n                ownedTailTasks.push(_calAdoptDeliverableLinks(loadRun, slug));')
  && !/\n {20,}ownedTailTasks\.push\(_calAdoptDeliverableLinks/.test(loadTail),
'link adoption runs on every successful load, including the background poll that sees the mirror land');
function _writeUiNativeStatusMapsBacklog() {
  const mapper = between('function _writeUiNativeStatus', 'function _writeUiDisplayStatus');
  return mapper.includes("if (s === 'backlog') return 'backlog';");
}

console.log('write UI Calendar/SXR allowlisted gateway, legacy retry queues, lifecycle, and cache guards: ok');
