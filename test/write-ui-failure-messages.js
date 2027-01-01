'use strict';
/*
 * Every write refusal must reach the user as something they can ACT on.
 *
 * The defect this suite exists to prevent: _writeUiReportFailure mapped four
 * codes and swallowed every other one into "The native <op> could not be
 * committed. Try the action again." For the largest group of refusals — a
 * runtime flag, a permission decision, a malformed payload — retrying is the
 * one action that cannot possibly work, and the code the gateway had already
 * computed was discarded at the UI, so an SMM had nothing to report and
 * support had nothing to search for.
 *
 * The gates below are total, not sampled: every refusal code either side of
 * the wire can produce must resolve to guidance, and an unmapped code must
 * still reach the user by name. Add a new GatewayError code without mapping it
 * and this suite fails.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const gateway = fs.readFileSync(
  path.join(root, 'supabase', 'functions', 'production-write', 'index.ts'), 'utf8',
);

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
    else if (ch === '}') { depth--; if (!depth) return source.slice(start, i + 1); }
  }
  throw new Error('unterminated function ' + name);
}

// The tables plus their resolver are one contiguous block ending where the
// reporter begins.
const tableStart = source.indexOf('const WRITE_UI_FAILURE_CLASS_TEXT');
const tableEnd = source.indexOf('function _writeUiReportFailure(');
assert(tableStart >= 0 && tableEnd > tableStart, 'failure message tables not found');
const tables = source.slice(tableStart, tableEnd);

const box = { out: null };
vm.createContext(box);
vm.runInContext(tables + ';out = {'
  + 'CLASS: WRITE_UI_FAILURE_CLASS_TEXT,'
  + 'CODE_CLASS: WRITE_UI_FAILURE_CODE_CLASS,'
  + 'CODE_TEXT: WRITE_UI_FAILURE_CODE_TEXT,'
  + 'resolve: _writeUiFailureText};', box);
const { CLASS, CODE_CLASS, CODE_TEXT, resolve } = box.out;

// ── 1. The tables are internally sound ──────────────────────────────────────
for (const [code, klass] of Object.entries(CODE_CLASS)) {
  assert(CLASS[klass], 'code ' + code + ' points at unknown class ' + klass);
}
for (const [klass, entry] of Object.entries(CLASS)) {
  assert(entry && entry.title && entry.text, 'class ' + klass + ' has no text');
}
for (const [code, entry] of Object.entries(CODE_TEXT)) {
  assert(entry && entry.title && entry.text, 'code text ' + code + ' is incomplete');
}
console.log('  ok  every mapped code resolves to real guidance');

// ── 2. The four messages the notification already carried are unchanged ─────
/* native_link_required CHANGED on 2026-08-31 (sweep item 87.14) and is now
   asserted by property, not by literal. The retired text ended "Reload before
   trying again", which was false: makePayload throws this from the row's own
   state, nothing on this path reads a cache, and no client-side code backfills
   a deliverable id from a url -- so a reload re-reads the same server row and
   refuses identically. The code's own comment had said "forever after" for
   months. Measured live: 111 non-archived cards carry a Linear video link with
   no deliverable id (36 still in flight) and 149 the graphics equivalent.
   What is pinned is that it states the problem and does NOT prescribe a reload.
   It also names no remedy on purpose -- there is no in-app one post-flip, so
   the honest remedy is an escalation and which one is the owner's call. */
assert(!/Reload before trying again/.test(CODE_TEXT.native_link_required.text),
  'native_link_required no longer prescribes a reload that cannot work');
assert(/no SyncView work item behind it/.test(CODE_TEXT.native_link_required.text),
  '...and says what is actually wrong with the card');
assert(/Reloading will not change that/.test(CODE_TEXT.native_link_required.text),
  '...and contradicts the reload reading outright, because that is what readers had been told for months');
assert(CODE_TEXT.authority_unavailable.text.includes(
  'Team authority could not be verified. Reload and try again; no Linear write was attempted.',
));
assert(CODE_TEXT.repair_storage_unavailable.text.includes(
  'Keep this page open and copy your words before freeing browser storage.',
));
for (const code of ['repair_storage_unavailable', 'repair_checkpoint_missing']) {
  assert(/save may already have reached the server/.test(CODE_TEXT[code].text), code + ' must acknowledge a possible native commit');
  assert(/reload to check|reload to check the saved result/.test(CODE_TEXT[code].text), code + ' must ask the person to check before resending');
  assert(!/nothing was committed|nothing was saved/.test(CODE_TEXT[code].text), code + ' must not misdescribe post-commit bookkeeping as a refused mutation');
}
assert(CODE_TEXT.client_credentials_required.text.includes(
  'This client link needs a current review token. Ask your SMM for a fresh link, then try again.',
));
console.log('  ok  existing guidance remains, with storage and missing-checkpoint copy covering an acknowledged native save');

// ── 3. Total coverage of every code either side of the wire can throw ───────
const mapped = new Set(Object.keys(CODE_CLASS).concat(Object.keys(CODE_TEXT)));

const browserCodes = new Set(
  [...source.matchAll(/_writeUiGatewayError\(\s*\d+\s*,\s*'([a-z0-9_]+)'/g)].map(m => m[1]),
);
assert(browserCodes.size > 30, 'browser refusal codes not found — did the helper get renamed?');
const browserGap = [...browserCodes].filter(code => !mapped.has(code)).sort();
assert.deepStrictEqual(browserGap, [],
  'browser refusal codes with no user guidance: ' + browserGap.join(', '));

const serverCodes = new Set(
  [...gateway.matchAll(/new GatewayError\(\s*\d+\s*,\s*"([a-z0-9_]+)"/g)].map(m => m[1]),
);
for (const m of gateway.matchAll(/error:\s*"([a-z0-9_]+)"/g)) serverCodes.add(m[1]);
assert(serverCodes.size > 100, 'gateway refusal codes not found — did GatewayError get renamed?');
const serverGap = [...serverCodes].filter(code => !mapped.has(code)).sort();
assert.deepStrictEqual(serverGap, [],
  'gateway refusal codes with no user guidance: ' + serverGap.join(', '));
console.log('  ok  all ' + browserCodes.size + ' browser and ' + serverCodes.size
  + ' gateway refusal codes carry guidance');

// ── 4. A deterministic refusal never advises a retry ────────────────────────
// legacy_parity_disabled is the live example: prod_authority is linear/linear
// and linear_legacy_parity_enabled is {"enabled": false}, so every canonical
// comment lifecycle write is refused identically on every attempt.
for (const code of ['legacy_parity_disabled', 'legacy_parity_not_allowed',
  'team_is_linear_authoritative', 'operation_forbidden', 'comment_forbidden',
  'invalid_comment_action', 'invalid_surface_operation',
  // Both parent-lookup refusals are resolved from stored rows, so the second
  // attempt reads the same rows and answers the same way. See section 10.
  'comment_parent_not_found', 'comment_parent_ambiguous']) {
  const text = resolve('comment', code, 409).text;
  assert(!/try (the action )?again/i.test(text),
    code + ' still tells the user to retry a refusal that cannot succeed');
  assert(/will not|not help|not change|every retry|refuse/i.test(text),
    code + ' does not tell the user that retrying is pointless');
}
console.log('  ok  deterministic refusals say so instead of "try again"');

// ── 5. An UNMAPPED code is named, never flattened ───────────────────────────
const unknown = resolve('comment', 'a_code_invented_in_2027', 409);
assert(/does not recognise/.test(unknown.text), 'unknown code is not reported as unknown');
assert(/send this code to the owner/i.test(unknown.text), 'unknown code has no reporting advice');
assert(!source.includes('could not be committed. Try the action again.'),
  'the generic swallow-everything message is back');
console.log('  ok  an unmapped code reaches the user by name');

// -- 5b. An unrecognised code NEVER promises that nothing was committed ------
/*
 * OPEN_REPAIRS 180. The fallback used to end ", and nothing was committed. Try
 * once more" for everything that was not a 4xx. Two reachable shapes land
 * there, and the sentence is false in both:
 *
 *   - a 5xx, where the write service received the request and failed part-way
 *     THROUGH handling it, so a row may well exist;
 *   - a transport failure (status absent), where the browser never learned
 *     whether the request arrived at all -- `_writeUiReportFailure` reaches
 *     here with `error.message` standing in for a code precisely because there
 *     was no HTTP answer to read a status from.
 *
 * "Try once more" on a write that DID land is how a duplicate gets made, which
 * is the 2026-08-26 shape where "safe to retry" cost a videographer eleven
 * identical submissions. A classified code may still promise nothing was
 * committed -- that promise is the gateway's, about a refusal it raised before
 * committing -- but an UNRECOGNISED code has no gateway word to pass on.
 */
for (const [label, status] of [['a 5xx', 503], ['a 500', 500],
  ['a transport failure', 0], ['no status at all', undefined]]) {
  const entry = resolve('comment', 'a_code_invented_in_2027', status);
  assert(!/nothing was committed/i.test(entry.text),
    label + ' must not promise nothing was committed: ' + entry.text);
  assert(!/try once more|try (the action )?again/i.test(entry.text),
    label + ' must not invite a blind retry of a write that may have landed: ' + entry.text);
  assert(/not known/i.test(entry.text),
    label + ' must say the outcome is unknown: ' + entry.text);
  assert(/reload and check/i.test(entry.text),
    label + ' must send the reader to look before repeating: ' + entry.text);
  assert(/second copy|duplicate/i.test(entry.text),
    label + ' must name the cost of repeating it, which is the whole incident: ' + entry.text);
  assert(/may not be saved/i.test(entry.title),
    label + ' must not title itself as a settled failure: ' + entry.title);
  /* THE RELOAD ADVICE MUST NOT EAT THE DRAFT (Codex P1 on this PR). Every
     other reload-advising entry in these tables names the note box FIRST --
     the `reload` class, the `repair` class, both `comment_parent_*` codes --
     because an EDIT draft lives only in memory: a root note and a reply each
     mirror to sessionStorage (`sv_noteDraft_<pid>`, `sv_replyDrafts_<pid>`),
     an edit has no such key. A fallback that says "reload" without that
     warning makes its own advice destroy the text the failed write was
     carrying, which is OPEN_REPAIRS 13 arriving through the fix for 180. */
  assert(/copy anything still in the note box/i.test(entry.text),
    label + ' advises a reload without telling the reader to copy the draft first: ' + entry.text);
  assert(entry.text.toLowerCase().indexOf('note box') < entry.text.toLowerCase().indexOf('reload'),
    label + ' names the note box AFTER the reload, which is too late to save the draft: ' + entry.text);
  assert(/only in this tab/i.test(entry.text),
    label + ' must say why copying first matters, or it reads as boilerplate: ' + entry.text);
}
/* Not vacuous: the 4xx branch advises no reload at all, so it needs no such
   warning and must not grow a spurious one. */
assert(!/reload/i.test(resolve('comment', 'a_code_invented_in_2027', 409).text),
  'the 4xx fallback advises no reload, so it should not be talking about the note box either');
/* Not vacuous in either direction: a 4xx with an unknown code IS a decision the
   service made rather than a write it half-did, so it keeps saying so, and a
   MAPPED transient still carries the gateway's own promise. */
const unknown4xx = resolve('comment', 'a_code_invented_in_2027', 409);
assert(/Retrying is unlikely to help/.test(unknown4xx.text), unknown4xx.text);
assert(!/not known/i.test(unknown4xx.text), unknown4xx.text);
assert(/nothing was committed/i.test(resolve('comment', 'service_unavailable', 503).text),
  'a classified transient still passes on the gateway promise it is entitled to make');
console.log('  ok  an unrecognised refusal never says "safe to retry" about a write it cannot see');

// -- 5c. A code that names an Object.prototype member is not an entry --------
/*
 * Both text tables are object literals. `WRITE_UI_FAILURE_CODE_TEXT.constructor`
 * is a truthy function, so a bare lookup returned it as though it were an
 * entry and the notification painted "undefined (code: constructor)". The code
 * is free text on the transport path, so the set is reachable, and every member
 * of it is exactly the shape the fallback exists to catch.
 */
for (const key of ['constructor', 'toString', 'valueOf', 'hasOwnProperty',
  '__proto__', 'isPrototypeOf', 'propertyIsEnumerable']) {
  const entry = resolve('comment', key, 0);
  assert(entry && typeof entry.title === 'string' && typeof entry.text === 'string',
    key + ' resolved to something that is not a message at all');
  assert(!/undefined/.test(entry.title + ' ' + entry.text),
    key + ' painted "undefined" at the reader: ' + entry.text);
  assert(/not known/i.test(entry.text),
    key + ' must reach the honest unknown-outcome fallback: ' + entry.text);
}
console.log('  ok  a prototype-named code falls through to the fallback instead of past it');

// ── 6. The reporter always prints the code, and always records it ───────────
const reporter = extract('_writeUiReportFailure');
assert(reporter.includes("' (code: ' + code + ')'"), 'the notification drops the code again');
assert(reporter.indexOf('_writeUiQueueDiagnostic') < reporter.indexOf('_writeUiFailureNoticeAt[key]'),
  'the diagnostic row must be written BEFORE the 30s notice throttle can return');

const seen = [];
const notices = [];
const ctx = {
  _writeUiFailureNoticeAt: Object.create(null),
  _isClientLink: false,
  sxrClientAnswerKeeps: () => false,   // no kept client answer is out (292)
  console: { warn() {} },
  Date,
  _writeUiQueueDiagnostic: (surface, outcome, item, error) =>
    seen.push([surface, outcome, item.kind, String(error && error.code || '')]),
  showNotify: (title, body) => notices.push([title, body]),
};
vm.createContext(ctx);
vm.runInContext(tables + reporter, ctx);

ctx._writeUiReportFailure('calendar', 'comment', { status: 409, code: 'legacy_parity_disabled' });
assert.strictEqual(notices.length, 1);
assert.strictEqual(notices[0][0], 'Write refused');
assert(notices[0][1].endsWith('(code: legacy_parity_disabled)'), notices[0][1]);
assert(!/try (the action )?again/i.test(notices[0][1]), notices[0][1]);
assert.deepStrictEqual(seen, [['calendar', 'ui_write_failure', 'comment', 'legacy_parity_disabled']]);

// Throttled repeat: no second notice, but the attempt is still recorded, so
// peekWriteUiQueueDiagnostics() sees every attempt rather than the first.
ctx._writeUiReportFailure('calendar', 'comment', { status: 409, code: 'legacy_parity_disabled' });
assert.strictEqual(notices.length, 1, 'the 30s throttle stopped working');
assert.strictEqual(seen.length, 2, 'a throttled failure left no diagnostic row');

// A raw transport error has no code — it is named by its message, not swallowed.
ctx._writeUiReportFailure('sxr', 'comment', new TypeError('Failed to fetch'));
assert(notices[1][1].endsWith('(code: Failed to fetch)'), notices[1][1]);

// A client on the samples link reads their own words (26 Dec 2026): no "SMM", no code. The diagnostic keeps the code,
// and the calendar keeps its review-token wording.
const clientCtx = Object.assign({}, ctx, {
  _isClientLink: true, _writeUiFailureNoticeAt: Object.create(null),
});
const clientNotices = [];
clientCtx.showNotify = (title, body) => clientNotices.push([title, body]);
vm.createContext(clientCtx);
vm.runInContext(tables + reporter, clientCtx);
clientCtx._writeUiReportFailure('sxr', 'comment', { status: 401, code: 'invalid_client_token' });
assert(/ask your team for a new one/i.test(clientNotices[0][1]) && !/code|SMM/.test(clientNotices[0][1]), clientNotices[0][1]);
assert.deepStrictEqual(seen[seen.length - 1], ['sxr', 'ui_write_failure', 'comment', 'invalid_client_token'], 'the code still reaches the diagnostics');
clientCtx._writeUiReportFailure('calendar', 'comment', { status: 401, code: 'invalid_client_token' });
assert(clientNotices[1][1].includes('Ask your SMM for a fresh link') && clientNotices[1][1].endsWith('(code: invalid_client_token)'), clientNotices[1][1]);
// A save refused because the post moved on is told to a client in their own words, not "item" and "write".
for (const code of ['write_conflict', 'cas_required']) {
  const said = clientCtx._writeUiFailureText('status', code, 409);
  assert(said.text.startsWith('This post changed since you opened it.') && !/item|write|SMM/.test(said.text), code + ': ' + said.text);
}
console.log('  ok  the reporter names the code, records it, and keeps the 401 routes');

// ── 7. The in-modal banner surfaces the code too ────────────────────────────
const banner = extract('_writeUiCommentActionFailureHtml');
const bannerCtx = { _calEsc: value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;') };
vm.createContext(bannerCtx);
vm.runInContext(banner, bannerCtx);

const editFail = bannerCtx._writeUiCommentActionFailureHtml(
  { action: 'edit', rebased: false, message: 'legacy_parity_disabled' }, 'retry()',
);
assert(editFail.includes('Your draft was kept'), editFail);
assert(editFail.includes('(code: legacy_parity_disabled)'), editFail);
assert(editFail.includes('onclick="retry()"'), editFail);

// A CAS rebase substitutes its own explanation; the code would only be noise.
const rebased = bannerCtx._writeUiCommentActionFailureHtml(
  { action: 'edit', rebased: true, message: 'A newer version was loaded.' }, 'retry()',
);
assert(rebased.includes('A newer version was loaded. Your draft was preserved'), rebased);
assert(!rebased.includes('(code:'), rebased);

const resolveFail = bannerCtx._writeUiCommentActionFailureHtml(
  { action: 'resolve', rebased: false, message: 'write_conflict' }, 'retry()',
);
// A stale-thread refusal (#1642) gets plain words and a Retry, not a code.
assert(resolveFail.includes('This note changed while you were looking at it.'), resolveFail);
assert(!resolveFail.includes('(code:'), resolveFail);
assert(resolveFail.includes('onclick="retry()"'), resolveFail);
const otherFail = bannerCtx._writeUiCommentActionFailureHtml(
  { action: 'resolve', rebased: false, message: 'legacy_parity_disabled' }, 'retry()',
);
assert(otherFail.includes('(code: legacy_parity_disabled)'), otherFail);
assert.strictEqual(bannerCtx._writeUiCommentActionFailureHtml(null, 'retry()'), '');

// Both surfaces render through the one helper, so they cannot drift apart.
const banners = source.split(/const actionFailure = \(?post\._canonicalCommentActionError/).length - 1;
assert.strictEqual(banners, 2, 'expected the calendar and samples banners');
assert.strictEqual(
  source.split('_writeUiCommentActionFailureHtml(').length - 1, 4,
  'both banners and the note actions (196) must call the shared helper',
);
console.log('  ok  the comment-action banner carries the code on both surfaces');

// -- 8. A dead file link is never answered with "reload the page" ------------
/*
 * OPEN_REPAIRS 14. Moving a graphics card to For SMM Approval makes the
 * gateway probe the card file link, and until 2026-08-16 the refusal
 * `artifact_not_resolvable` sat in the `reload` bucket. A designer whose link
 * was missing or unshared was told "This page is holding an out-of-date copy...
 * reload the page" -- advice that cannot work, and that loops them until they
 * give up.
 *
 * The class exists now. What was missing is anything stopping it from sliding
 * back: the code appears in a long list of other codes, one line from the
 * `reload` list, and nothing failed if it moved. The register asked for a
 * UI-level check; this is it, and it is executed against the real resolver
 * rather than read off the source.
 */
assert.strictEqual(CODE_CLASS.artifact_not_resolvable, 'artifact',
  'artifact_not_resolvable must not drift back into another bucket');
const artifactText = resolve('status', 'artifact_not_resolvable', 409);
assert(!/reload/i.test(artifactText.title + ' ' + artifactText.text),
  'the file-link refusal must never tell anyone to reload: ' + artifactText.text);
assert(/link/i.test(artifactText.text),
  'it must name the link, which is the thing to fix: ' + artifactText.text);
for (const klass of ['reload', 'repair']) {
  assert(/reload/i.test(CLASS[klass].text),
    'the ' + klass + ' class is the one that DOES advise a reload; this check is not vacuous');
}

/* The Production tab answers the same refusal through its own dialog, and that
   path must surface what the gateway already computed rather than a generic
   line. `expired` is the case that matters: Drive returns the same 404 for a
   deleted file and for one that exists but was never shared. */
const prodErr = extract('_prodWriteErrorText');
const assetText = extract('_prodAssetStateText');
const prodCtx = {
  _prodIdentityRepairGateText: () => '',
  _prodWriteGateText: () => '',
  String, Boolean, Object,
};
vm.createContext(prodCtx);
vm.runInContext(assetText + '\n' + prodErr
  + ';this.text = _prodWriteErrorText; this.assetState = _prodAssetStateText;', prodCtx);

const permission = prodCtx.text({ code: 'artifact_not_resolvable', assetState: 'permission_denied' }, {}, 'status');
assert(/Anyone with the link/.test(permission), permission);
assert(!/reload/i.test(permission), 'the Production dialog must not advise a reload either: ' + permission);
const expired = prodCtx.text({ code: 'artifact_not_resolvable', assetState: 'expired' }, {}, 'status');
assert(/deleted OR simply never shared/.test(expired),
  'the expired case must name both causes, cheapest check first: ' + expired);
const passthrough = prodCtx.text(
  { code: 'artifact_not_resolvable', assetState: 'not_checked', guidance: 'Add a thumbnail link to this card.' }, {}, 'status',
);
assert.strictEqual(passthrough, 'Add a thumbnail link to this card.',
  'a state the gateway already explains keeps the gateway wording');
const noFile = prodCtx.text({ code: 'artifact_not_resolvable', assetState: 'missing', guidance: 'Add one in the Production tab.' }, {}, 'status');
assert(/no file yet.*Files/.test(noFile) && !/Production tab/.test(noFile), 'no file: the sentence names the place on this page: ' + noFile);
const unknownState = prodCtx.text({ code: 'artifact_not_resolvable' }, {}, 'status');
assert(/could not be verified/.test(unknownState) && !/reload/i.test(unknownState), unknownState);
console.log('  ok  a dead file link points at the link, on both surfaces, never at a reload');

// -- 9. "Reload the page" only works if the reload reads server truth --------
/*
 * OPEN_REPAIRS 13. A card whose backing deliverable was deleted kept rendering
 * from the display cache, so every save was refused with entity_not_found and
 * the dialog said to reload -- but localStorage survives a hard refresh, the
 * stale card came straight back, and it presented as "saving is broken" rather
 * than as a missing row.
 *
 * Measured 2026-08-22: ZERO cards anywhere, TEST client included, now point at
 * a deliverable that does not exist, so the data cause is gone. The browser
 * path that turned it into a loop is not, and it costs one line to close: the
 * two refusals that mean "you named a row I do not have" drop the display
 * caches, so the reload the message asks for actually reaches the server.
 */
const evictCtx = Object.assign({}, ctx, { _writeUiFailureNoticeAt: Object.create(null) });
let evictions = 0;
const evictNotices = [];
evictCtx._writeUiRepairEvictDisplayCaches = () => { evictions++; };
evictCtx.showNotify = (title, body) => evictNotices.push([title, body]);
vm.createContext(evictCtx);
vm.runInContext(tables + reporter, evictCtx);

evictCtx._writeUiReportFailure('calendar', 'status', { status: 404, code: 'entity_not_found' });
assert.strictEqual(evictions, 1, 'a stale-row refusal must drop the display caches');
assert(/reload/i.test(evictNotices[0][1]), 'and still tell the person to reload: ' + evictNotices[0][1]);

evictCtx._writeUiReportFailure('sxr', 'status', { status: 404, code: 'batch_not_found' });
assert.strictEqual(evictions, 2, 'the batch form of the same refusal evicts too');

// The throttle must not suppress the eviction: the second person to click the
// same dead card within 30s needs the cache gone just as much as the first.
evictCtx._writeUiReportFailure('calendar', 'status', { status: 404, code: 'entity_not_found' });
assert.strictEqual(evictions, 3, 'eviction happens before the notice throttle, not after it');
assert.strictEqual(evictNotices.length, 2, 'the notice itself is still throttled');

// Everything else leaves the caches alone. A conflict, a permission answer or
// a transient failure are not evidence that the cache is stale, and evicting on
// them would turn every hiccup into a full refetch.
for (const code of ['write_conflict', 'operation_forbidden', 'service_unavailable', 'artifact_not_resolvable']) {
  const before = evictions;
  evictCtx._writeUiReportFailure('calendar', 'status', { status: 409, code });
  assert.strictEqual(evictions, before, code + ' must not evict the display caches');
}

// The call is guarded, so a context without the evictor still reports.
const bareCtx = Object.assign({}, ctx, { _writeUiFailureNoticeAt: Object.create(null) });
const bareNotices = [];
bareCtx.showNotify = (title, body) => bareNotices.push([title, body]);
delete bareCtx._writeUiRepairEvictDisplayCaches;
vm.createContext(bareCtx);
vm.runInContext(tables + reporter, bareCtx);
bareCtx._writeUiReportFailure('calendar', 'status', { status: 404, code: 'entity_not_found' });
assert.strictEqual(bareNotices.length, 1, 'the notice survives even where no evictor exists');
console.log('  ok  a stale-row refusal clears the cache the reload would otherwise re-read');

/* The eviction above is only safe because the shared evictor refuses to touch a
   cache holding an unacknowledged repair -- the one thing in there that is not
   re-fetchable. That guard predates this use and nothing pinned it, so a change
   to it would silently turn a stale-card recovery into data loss. Executed
   against the real function with a stand-in localStorage. */
const evictor = extract('_writeUiRepairEvictDisplayCaches');
const store = new Map([
  ['syncview_calCache_v2:clienta', '{"posts":[{"id":"p_1"}]}'],
  ['syncview_calCache_v2:clientb', '{"posts":[{"id":"p_2","_writeUiRetrySourceAt":"2026-08-22T00:00:00Z"}]}'],
  ['syncview_sxr_cache_v2_clientc', '{"posts":[{"id":"s_1"}]}'],
  ['syncview_sxr_cache_v2_clientd', '{"posts":[{"id":"s_2","_writeUiKasperRepair":true}]}'],
  ['syncview_staff_identity', 'not-a-display-cache'],
]);
const storeCtx = {
  localStorage: {
    get length() { return store.size; },
    key: index => [...store.keys()][index],
    getItem: k => (store.has(k) ? store.get(k) : null),
    removeItem: k => { store.delete(k); },
  },
  String,
};
vm.createContext(storeCtx);
vm.runInContext(evictor + ';this.evict = _writeUiRepairEvictDisplayCaches;', storeCtx);
storeCtx.evict();
assert(!store.has('syncview_calCache_v2:clienta'), 'a plain calendar cache is evicted');
assert(!store.has('syncview_sxr_cache_v2_clientc'), 'a plain samples cache is evicted');
assert(store.has('syncview_calCache_v2:clientb'),
  'a cache holding an unacknowledged source repair must SURVIVE eviction');
assert(store.has('syncview_sxr_cache_v2_clientd'),
  'a cache holding a Kasper repair must survive too');
assert(store.has('syncview_staff_identity'), 'unrelated keys are never touched');
console.log('  ok  eviction spares the caches holding work that cannot be re-fetched');

// -- 10. A reply whose parent cannot be resolved never costs the reply -------
/*
 * OPEN_REPAIRS 13 again, on the comment lane. `comment_parent_ambiguous` sat
 * in the `reload` bucket from the day it was written, so the one person who
 * can ever meet it -- someone mid-REPLY -- was told "Copy anything still in
 * the note box, reload the page, then repeat the action". Two things were
 * wrong with that. The parent is resolved from stored rows on the server, so a
 * reload re-reads the same rows and refuses identically; and a REPLY draft is
 * the one thing this app does not mirror to sessionStorage (only a new root
 * is, see the note above the reload class), so the reload it prescribed was
 * the single action that could destroy the text the failed write was carrying.
 *
 * `comment_parent_not_found` is its 0-row twin, split out of the same
 * ambiguity code by the gateway. It is the two-transport split made visible: a
 * root written to the legacy card store has no canonical row for a gateway
 * reply to answer to. Section 4 already pins that neither advises a retry;
 * this pins the rest of the contract, against the real resolver.
 */
for (const code of ['comment_parent_not_found', 'comment_parent_ambiguous']) {
  assert.notStrictEqual(CODE_CLASS[code], 'reload',
    code + ' must not drift back into the bucket that prescribes a reload');
  const entry = resolve('comment', code, 409);
  assert(!/reload/i.test(entry.title + ' ' + entry.text),
    code + ' must never tell anyone to reload: ' + entry.text);
  assert(/copy your text/i.test(entry.text),
    code + ' must tell the reader to copy the draft first, because a reply draft'
      + ' lives only in this tab: ' + entry.text);
  assert(/note box/i.test(entry.text),
    code + ' must name where that text is: ' + entry.text);
  assert(/post it as a new note/i.test(entry.text),
    code + ' must name something that actually gets the message onto the card: ' + entry.text);
  assert(/owner/i.test(entry.text),
    code + ' must route the underlying split thread to someone who can fix it: ' + entry.text);
}
/* Not vacuous: the class this pair was moved OUT of really does say reload,
   and really is still the answer for a genuinely stale tab. */
assert(/reload/i.test(CLASS.reload.text), 'the reload class is the one that DOES advise a reload');
assert.strictEqual(CODE_CLASS.entity_not_found, 'reload',
  'a card the server does not have is still the stale-tab case');
console.log('  ok  an unresolvable reply parent never asks for the reload that would eat the draft');

console.log('\nwrite UI failure message checks passed');
