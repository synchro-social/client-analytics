'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
let failures = 0;
function ok(value, label) {
  if (value) console.log('  ok  ' + label);
  else { failures++; console.error('FAIL  ' + label); }
}
function extract(name) {
  const start = source.indexOf(`function ${name}`);
  if (start < 0) throw new Error(`missing ${name}`);
  const brace = source.indexOf('{', start);
    /* Comments are SKIPPED, not parsed. index.html comments are prose and
       contain apostrophes -- "the row's scope" -- which a quote-only scanner
       reads as an unterminated string, swallowing every brace after it and
       throwing `unclosed` for a function that balances perfectly. That error
       names the wrong thing and sends the reader hunting a syntax error that
       is not there. A brace or quote inside a comment is not code. */
  let depth = 0, quote = '', escaped = false, lineComment = false, blockComment = false;
  for (let i = brace; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1];
    if (lineComment) { if (ch === '\n') lineComment = false; continue; }
    if (blockComment) { if (ch === '*' && next === '/') { blockComment = false; i++; } continue; }
    if (!quote && ch === '/' && next === '/') { lineComment = true; i++; continue; }
    if (!quote && ch === '/' && next === '*') { blockComment = true; i++; continue; }
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`unclosed ${name}`);
}

const context = {
  result: null,
  _prodHashText(text) {
    let h = 0;
    for (const ch of String(text || '')) h = ((h << 5) - h + ch.charCodeAt(0)) | 0;
    return Math.abs(h);
  },
};
vm.createContext(context);
vm.runInContext([
  extract('_prodCommentTruthy'),
  extract('_writeUiCommentRound'),
  extract('_prodCommentNormalize'),
  extract('_prodCommentMerge'),
  `result = _prodCommentMerge([
    { id:'edit', author_name:'Before', body:'old', source_created_at:'2026-07-01T00:00:00Z', source_updated_at:'2026-07-01T00:00:00Z' },
    { id:'delete', author_name:'Before', body:'body must vanish', source_created_at:'2026-07-02T00:00:00Z' },
    { id:'ingestion', author_name:'Backfill', body:'not edited', source_created_at:'2026-07-02T01:00:00Z', source_updated_at:'2026-07-02T01:00:00Z', updated_at:'2026-07-10T00:00:00Z' },
    { id:'client', author_name:'Client', body:'visible', audience:'client' },
    { id:'internal', author_name:'Staff', body:'visible', audience:'internal' }
  ], [
    { id:'edit', author_name:'After', body:'new', source_created_at:'2026-07-01T00:00:00Z', source_updated_at:'2026-07-01T00:05:00Z', edited_at:'2026-07-01T00:05:00Z' },
    { id:'delete', author_name:'Before', body:'new deleted secret', source_created_at:'2026-07-02T00:00:00Z', deleted_at:'2026-07-02T00:05:00Z' },
    { id:'hidden', author_name:'Hidden', body:'hidden body', hidden:true }
  ]);`,
].join('\n'), context);

const rows = context.result;
ok(rows.filter(row => row.id === 'edit').length === 1 && rows.find(row => row.id === 'edit').body === 'new', 'stable-id page merge replaces edits');
ok(rows.find(row => row.id === 'edit').edited === true, 'source edit timestamp renders edited state');
ok(rows.find(row => row.id === 'delete').deleted === true && rows.find(row => row.id === 'delete').body === '', 'deleted timestamp erases body before caching/rendering');
ok(rows.find(row => row.id === 'ingestion').edited === false, 'database ingestion updated_at does not imply a source edit');
ok(!rows.some(row => row.id === 'hidden'), 'hidden comments never enter render set');
ok(rows.some(row => row.audience === 'client') && rows.some(row => row.audience === 'internal'), 'staff keeps both audiences');
ok(/PROD_COMMENTS_PAGE_SIZE\s*=\s*50/.test(source), 'page size is 50');
ok(/\/functions\/v1\/production-comments/.test(source), 'protected Production comments endpoint is used');
ok(/deliverable_id: id,[\s\S]{0,120}limit: PROD_COMMENTS_PAGE_SIZE,[\s\S]{0,120}before: cursor \|\| null/.test(source), 'request posts the opaque before cursor');
ok(/candidateCursor\.created_at[\s\S]*candidateCursor\.id/.test(source), 'response preserves created_at/id cursor object');
ok(/Authorization:\s*'Bearer '\s*\+\s*CAL_SUPABASE_ANON_KEY/.test(source) && /_syncviewEfHeaders/.test(source), 'request combines anon EF routing with verified staff headers');
ok(/data-prod-comments-state="signin"/.test(source) && /data-prod-comments-state="error"/.test(source) && /data-prod-comments-state="empty"/.test(source), 'sign-in error and empty states are explicit');
ok(/function refresh\(id\)[\s\S]*current\.status === 'loading' && !current\.busy \|\| current\.refreshing[\s\S]*load\(id, \{ force: true, refresh: true \}\)/.test(source), 'refresh deduplicates an initial or in-flight revalidation');
ok(/_prodComments\.ensure\(id\);\s*_prodComments\.refresh\(id\);/.test(source), 'reopening an issue revalidates its comments');
// Keyed by _prodOpenRowId() since 2026-08-31: a deep link puts the Linear
// identifier in openId while every panel renders from the canonical row id, and
// the thread hung on the skeleton for ever between the two.
ok(/_prodState\.view === 'detail' && _prodState\.openId\) _prodComments\.refresh\(_prodOpenRowId\(\)\)/.test(source), 'normal Production refresh revalidates the open thread');
ok(/preserveDeepCursor \? current\.cursor : nextCursor/.test(source) && /priorPages > 1/.test(source), 'newest-page refresh preserves the deepest loaded pagination cursor');
ok(/\(append \|\| refreshing\) && current \? current\.items : \[\]/.test(source), 'newest-page refresh merges into already-loaded comments');
ok(/Load older comments/.test(source), 'older-page control is rendered');
ok(/c\.parent_id \? ' is-reply' : ''/.test(source), 'replies receive indentation');
ok(/c\.deleted \? 'Comment deleted\.' : _prodLinkify\(c\.body\)/.test(source), 'tombstones cannot render deleted bodies');
ok(/prod-comment-edited/.test(source) && /prod-comment-pill">Resolved/.test(source), 'edited and resolved states render');
ok(/target="_blank" rel="noopener noreferrer"/.test(source), 'linkified bodies isolate new tabs');
ok(/function _prodComposerHTML\(issue\)/.test(source)
  && /_prodCanWrite\(issue, 'comment'\)/.test(source)
  && /data-prod-comment-form/.test(source)
  && /data-prod-disabled=\\?"composer/.test(source),
  'composer renders only behind the team authority gate and keeps an explicit read-only state');
const issueClientSurface = extract('_prodIssueClientCommentSurfaceKnown');
const verifiedClientContext = extract('_prodVerifiedClientCommentSurfaceContext');
const sxrCommentsForView = extract('_sxrCommentsForView');
ok(/row\.origin[\s\S]*=== 'samples'/.test(issueClientSurface)
  && /row\.card_id/.test(issueClientSurface)
  && /_prodIssueClientCommentSurfaceKnown\(issue\)/.test(source),
'staff Client-visible is offered only from durable exact Samples card linkage');
ok(/cap\.verified/.test(verifiedClientContext)
  && /cap\.view !== 'sample-reviews'/.test(verifiedClientContext)
  && /mountedSlug !== String\(cap\.slug/.test(verifiedClientContext)
  && /_writeUiNativeId\(post, component\)/.test(verifiedClientContext)
  && /source_surface: 'sxr'/.test(verifiedClientContext),
'verified client SXR context binds capability, slug, card component and canonical deliverable');
// Canonical-where-linked, legacy-where-not. On a LINKED card the verified
// client link still never falls back; on an UNLINKED card (no native
// deliverable binding, so no canonical thread can exist and F42 cannot import
// one) the client view uses the pre-Slice-4 legacy card arrays.
ok(/rawPage\.filter\(row => row[\s\S]*row\.audience[\s\S]*=== 'client'/.test(source)
  && /if \(!canonicalGate\.ready \|\| !canonicalGate\.client\) return \[\];/.test(sxrCommentsForView)
  && /const list = _sxrCanonicalCommentsFor\(post, comp\)/.test(sxrCommentsForView),
'client UI drops internal rows and a LINKED card never falls back to legacy card arrays');
// The legacy client filter now lives in _sxrClientVisibleLegacyRows, which is
// deliberately GATE-INDEPENDENT: the canonical projection has to know what the
// client can see before it decides whether replacing it would hide anything,
// and asking the gate-dependent view answers with the canonical set on a linked
// card. Same filter, one definition, two callers.
// The root-audience rule now has ONE definition, _prodRootAudienceClientRows,
// shared by the legacy reader and by the canonical side of the client coverage
// comparison — filtering canonical on each row own audience instead made the
// two sets incomparable and held such cards forever.
const sxrClientVisibleLegacyRows = extract('_sxrClientVisibleLegacyRows');
const rootAudienceClientRows = extract('_prodRootAudienceClientRows');
ok(/if \(!canonicalGate\.linked\) \{/.test(sxrCommentsForView)
  && /return _sxrClientVisibleLegacyRows\(post, comp\)/.test(sxrCommentsForView)
  && /_prodRootAudienceClientRows\(_sxrCommentsFor\(post, comp\)\)/.test(sxrClientVisibleLegacyRows)
  && /rootAudience\(c\) === 'client'/.test(rootAudienceClientRows)
  && /c\.role === 'kasper'/.test(rootAudienceClientRows),
'an UNLINKED card falls back to the legacy card arrays with root-audience client filtering and Kasper hidden');
ok(!/_prodCanonicalCommentGate/.test(sxrClientVisibleLegacyRows)
  && !/_prodCanonicalCommentGate/.test(rootAudienceClientRows),
  'the legacy client reader never consults the canonical gate (no circular hold)');
const sxrCommentsForAction = extract('_sxrCommentsForAction');
ok(/_isClientLink && _prodCanonicalCommentGate\(post, comp\)\.linked/.test(sxrCommentsForAction)
  && /_sxrCanonicalCommentsFor\(post, comp\)/.test(sxrCommentsForAction)
  && /_sxrCommentsFor\(post, comp\)/.test(sxrCommentsForAction),
'client action reads follow the same split: canonical only where linked, legacy where not');
const sxrPostLinearComment = extract('_sxrPostLinearComment');
/* REWRITTEN 2026-09-22 (OPEN_REPAIRS 239). The last clause pinned the
   unlinked branch CALLING `_sxrLegacyPostLinearComment`. That sender is
   retired: the unlinked branch still routes away from the canonical lane, and
   the comment still lands in the legacy card arrays this file's reader
   assertions above cover -- only the outbound copy to Linear is gone. The
   linked fail-closed contract, which is what this assertion is really for, is
   unchanged and still pinned. */
ok(/const clientCanonicalWrite = !!\(clientGate && clientGate\.linked\)/.test(sxrPostLinearComment)
  && /if \(!clientGate\.ready \|\| !clientGate\.client \|\| !nativeId \|\| !clientSurface\)/.test(sxrPostLinearComment)
  && /canonical_comment_read_required/.test(sxrPostLinearComment)
  && /legacy_transport_retired: true/.test(sxrPostLinearComment)
  && !/_sxrLegacyPostLinearComment\(/.test(sxrPostLinearComment),
'client posting is canonical-and-fail-closed only when linked; unlinked leaves the canonical lane and sends nothing');
ok(!/json\.client_surface_canonical/.test(source)
  && !/clientReaderVerified/.test(source),
'endpoint self-attestation cannot unlock Client-visible');
ok(!/localStorage[^\n]{0,120}comment/i.test(source.slice(source.indexOf('const _prodComments'), source.indexOf('function _prodDescriptionHTML'))), 'comment bodies are not persisted to localStorage');
const cardCommit = extract('_writeUiCommitCardCommentLifecycle');
const cardLifecycle = extract('_writeUiCardCommentLifecycle');
const cardRetry = extract('_writeUiRetryCardCommentAction');
ok(/await _prodComments\.readCanonical/.test(cardCommit)
  && /await _prodProjectCanonicalCardComments/.test(cardCommit)
  && /const refreshed = _prodComments\.find/.test(cardCommit)
  && /failure\.expectedVersion = Number\(refreshed\.version\)/.test(cardCommit)
  && /failure\.expectedUpdatedAt = String\(refreshed\.row_updated_at\)/.test(cardCommit)
  && /failure\.currentBody = String\(refreshed\.body/.test(cardCommit)
  && /failure\.rebased = true/.test(cardCommit),
'Calendar/Samples second-device conflicts rebase the preserved edit onto the refreshed exact comment');
ok(/retryCursor && retryCursor\.rebased === true/.test(cardLifecycle)
  && /retryCursor\.expectedVersion/.test(cardLifecycle)
  && /retryCursor\.expectedUpdatedAt/.test(cardLifecycle)
  && /comment-' \+ action, \[nativeId, comment\.id, version, updatedAt\]/.test(cardLifecycle)
  && /_calRetryCommentEdit\(failure\.commentId, failure\.body, failure\)/.test(cardRetry)
  && /_sxrRetryCommentEdit\(failure\.commentId, failure\.body, failure\)/.test(cardRetry),
'Calendar/Samples retry uses the refreshed CAS cursor and therefore a fresh lifecycle intent identity');
ok(/A newer version was loaded\. Your draft was preserved; Retry applies it to the current comment\./.test(source),
'conflict copy tells the user the newer version is loaded and the preserved draft will apply to current state');

(async () => {
  // Exercise each real house-suite mutation guard, not a duplicate predicate.
  for (const script of ['prod-structure-subset.js', 'prod-readonly-smoke.js']) {
    const suite = fs.readFileSync(path.join(__dirname, '..', 'docs/syncview-design/tests', script), 'utf8');
    const guardSource = suite.slice(suite.indexOf('async function assertNoWriteRequests'), suite.indexOf('\n(async () =>'));
    const guard = vm.runInNewContext(guardSource + '\nassertNoWriteRequests;', { URL });
    const base = { before: null, deliverable_id: 'fictional-deliverable', limit: 50 };
    const request = body => ({ method: 'POST', url: 'https://fixture.invalid/functions/v1/production-comments', postData: JSON.stringify(body) });
    await guard([request(base), request({ ...base, include_feedback: true }),
      request({ ...base, include_feedback: true, before: { id: 'fictional-comment', created_at: '2026-09-01T00:00:00Z' } })]);
    ok(true, script + ' allows only the supported legacy and feedback read shapes');
    const refused = [false, 'true', 1, null].map(include_feedback => request({ ...base, include_feedback }));
    refused.push(request({ ...base, include_feedback: true, action: 'comment_edit' }),
      request({ ...base, include_feedback: true, patch: { body: 'fictional' } }),
      request({ ...base, extra: true }), request({ ...base, limit: 500 }), request({ ...base, deliverable_id: '' }),
      { ...request({ ...base, include_feedback: true }), method: 'PATCH' },
      { ...request({ ...base, include_feedback: true }), url: 'https://fixture.invalid/functions/v1/other-writer' });
    for (const [i, attempt] of refused.entries()) {
      let denied = false;
      try { await guard([attempt]); } catch (_) { denied = true; }
      ok(denied, script + ' rejects unsupported/write-shaped request ' + (i + 1));
    }
  }
  if (failures) {
    console.error(`\n${failures} Production comment UI source check(s) failed`);
    process.exit(1);
  }
  console.log('\nProduction comment UI source checks passed');
})().catch(error => { console.error(error); process.exit(1); });
