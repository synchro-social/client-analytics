'use strict';
/*
 * A card's comment thread must stay usable when loads overlap and when a
 * background refresh swaps the card object.
 *
 * 2 Dec 2026: seven refusals on six cards in three hours, canonical_comment_read_required, "nothing landed on
 * retry". The refusal is raised by the page itself before anything is sent, so the server logs show no
 * errors. The page refuses a note action unless it has marked the card's thread "ready", and two things
 * left that mark missing or "error" with nothing to put it right:
 *
 *   1. Two reads of one thread overlapping (the card opening while a re-read runs; a read takes about two
 *      seconds). The older read's answer is dropped, its readCanonical reported the newer read's half
 *      finished "loading" state, and the projection stamped the card "error".
 *   2. A background refresh that takes the SERVER's copy of the card gives the page a new card object with
 *      none of the verdicts the old one had earned, so the card reads as "not checked yet" until the Notes
 *      are closed and reopened.
 *
 * Part 1 runs the real browser comment module; part 2 runs the real carry-over function.
 */
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { extractFunction } = require('./helpers/extract-function');

const root = path.resolve(__dirname, '..');
const INDEX = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
let failures = 0;
function ok(condition, message) {
  if (condition) console.log('  ok  ' + message);
  else { failures++; console.error('FAIL  ' + message); }
}

(async () => {
  /* ===================== Part 1: overlapping reads ===================== */
  const moduleStart = INDEX.indexOf('const _prodComments = (() => {');
  const apiLine = INDEX.indexOf('return { clear, stateFor, ensure, refresh, reread, retry, loadOlder, signIn, render, find, adopt, readCanonical, rows };', moduleStart);
  const moduleEnd = INDEX.indexOf('})();', apiLine);
  assert.ok(moduleStart > 0 && apiLine > moduleStart && moduleEnd > apiLine, 'could not locate the comments module');
  const MODULE = INDEX.slice(moduleStart, moduleEnd + '})();'.length);
  const helpers = ['_prodCommentTruthy', '_prodHashText', '_writeUiCommentRound', '_prodCommentNormalize', '_prodCommentMerge', '_prodFeedbackState']
    .map(name => extractFunction(INDEX, name)).join('\n');

  const sandbox = {
    _prodCommentHTML: () => '', _prodCommentLoadingHTML: () => '', _prodFeedbackHTML: () => '',
    _calEsc: v => String(v == null ? '' : v), _jsAttrArg: v => JSON.stringify(String(v)),
    PROD_COMMENTS_EF_URL: 'https://fixture.invalid/functions/v1/production-comments',
    PROD_COMMENTS_PAGE_SIZE: 25, PROD_COMMENTS_READ_TIMEOUT_MS: 15000,
    CAL_SUPABASE_ANON_KEY: 'sb_publishable_fixture', _isClientLink: false,
    _prodIssue: () => null, _prodRender: () => {}, _prodState: { quietIds: new Set() },
    _prodClientCommentSurfaceKey: surface => JSON.stringify(surface || null),
    _syncviewEfHeaders: () => ({ 'content-type': 'application/json' }),
    _syncviewStaffIdentityForHeaders: () => ({ actor: 'Fixture Reviewer' }),
    _syncviewOpenStaffIdentity: () => {}, _syncviewClientWriteToken: () => '',
    console, JSON, Promise, Math, Date, Array, Object, String, Number, Boolean,
    Map, Set, Error, isNaN, parseInt, parseFloat, structuredClone,
    setTimeout, clearTimeout, AbortController,
  };
  // Each fetch waits until the test releases it, so the order of the answers is the test's to choose.
  const pending = [];
  sandbox.fetch = () => new Promise(resolve => {
    pending.push(body => resolve({ ok: true, status: 200, json: async () => body }));
  });
  const proxy = new Proxy(sandbox, {
    has: () => true,
    get: (t, k) => {
      if (k === Symbol.unscopables) return undefined;
      if (!(k in t)) throw new Error('the comment module reached for an unstubbed global: ' + String(k));
      return t[k];
    },
    set: (t, k, v) => { t[k] = v; return true; },
  });
  // eslint-disable-next-line no-new-func
  const prodComments = new Function('__scope', 'with (__scope) { ' + helpers + '\n' + MODULE + '\nreturn _prodComments; }')(proxy);
  const page = ids => ({ ok: true, canonical_thread: true, comments: ids.map(id => ({
    id, deliverable_id: 'dlv-1', body: 'Body ' + id, author_name: 'Fixture', role: 'smm',
    created_at: '2026-12-02T10:00:00.000Z', updated_at: '2026-12-02T10:00:00.000Z', version: 1, audience: 'internal',
  })), has_more: false });
  const tick = () => new Promise(r => setTimeout(r, 5));

  // Two reads of the same thread overlap: the newer read (replace) starts while the first is still out.
  const first = prodComments.readCanonical('dlv-1');
  await tick();
  const second = prodComments.readCanonical('dlv-1', { replace: true });
  await tick();
  ok(pending.length === 2, 'both reads are on the wire at once (' + pending.length + ')');
  // The older answer arrives first and is dropped (a newer read owns the thread).
  pending[0](page(['c1']));
  await tick();
  let firstDone = false;
  first.then(() => { firstDone = true; });
  await tick();
  ok(!firstDone, 'the older caller keeps waiting while the newer read is still out, instead of reporting "loading"');
  pending[1](page(['c1', 'c2']));
  const [firstState, secondState] = await Promise.all([first, second]);
  ok(firstState && firstState.status === 'ready', 'the older caller ends with the thread ready, not "loading" (' + (firstState && firstState.status) + ')');
  ok(secondState && secondState.status === 'ready' && secondState.items.length === 2, 'the newer read ends ready with its rows');

  /* ===================== Part 2: refresh keeps the verdicts ===================== */
  const fnSource = [
    extractFunction(INDEX, '_prodCarryEphemeralCanonicalState'),
    extractFunction(INDEX, '_prodCardBindingToken'),
  ].join('\n');
  // eslint-disable-next-line no-new-func
  const ctx = new Function('_writeUiNativeId', '_prodCrosswalkCardSlug', 'PROD_EPHEMERAL_CANONICAL_KEYS',
    fnSource + '\nreturn { carry: _prodCarryEphemeralCanonicalState };')(
    (post, component) => String((post && post[component + '_deliverable_id']) || ''),
    post => String((post && post.client) || ''),
    Object.freeze(['_canonicalCrosswalk', '_canonicalCommentReads', '_legacyReadIncomplete', '_canonicalCrosswalkInFlight']));

  const earned = () => ({
    id: 'card-1', client: 'acme', video_deliverable_id: 'dlv-1', graphic_deliverable_id: '',
    _canonicalCrosswalk: { 'video|dlv-1': { state: 'valid' } },
    _canonicalCommentReads: { 'dlv-1': { status: 'ready', client: false, clientSurface: null } },
    _canonicalCrosswalkInFlight: 1, _legacyReadIncomplete: true,
  });
  const serverCopy = (extra = {}) => Object.assign({ id: 'card-1', client: 'acme', video_deliverable_id: 'dlv-1', graphic_deliverable_id: '', status: 'Posted' }, extra);

  {
    const prev = earned(); const next = ctx.carry(prev, serverCopy());
    ok(next._canonicalCommentReads === prev._canonicalCommentReads && next._canonicalCrosswalk === prev._canonicalCrosswalk,
      'a server copy of the same card keeps the old verdicts (shared, so a check still running lands on the new card)');
    ok(next.status === 'Posted', 'and keeps its own server fields');
    ok(!('_canonicalCrosswalkInFlight' in next), 'the in-flight mark is NOT copied (it would hold Send on "loading" forever)');
    ok(!('_legacyReadIncomplete' in next), 'the legacy read verdict is NOT copied (re-derived from the server copy)');
  }
  {
    const next = ctx.carry(earned(), serverCopy({ video_deliverable_id: 'dlv-2' }));
    ok(!next._canonicalCommentReads && !next._canonicalCrosswalk, 'a card re-pointed at another deliverable earns its verdicts again');
  }
  {
    const next = ctx.carry(earned(), serverCopy({ client: 'other-co' }));
    ok(!next._canonicalCommentReads && !next._canonicalCrosswalk, 'a card moved to another client earns its verdicts again');
  }
  {
    const next = ctx.carry(earned(), serverCopy({ id: 'card-2' }));
    ok(!next._canonicalCommentReads, 'never copied across two different cards');
  }
  {
    const own = { 'dlv-1': { status: 'loading' } };
    const next = ctx.carry(earned(), serverCopy({ _canonicalCommentReads: own }));
    ok(next._canonicalCommentReads === own, 'a copy that already carries its own thread reads is left alone');
  }
  {
    const prev = earned();
    ok(ctx.carry(prev, prev) === prev, 'the same object comes back untouched');
    ok(ctx.carry(null, serverCopy()).status === 'Posted' && ctx.carry(prev, null) === null, 'missing sides are returned as they are');
  }

  console.log(failures === 0 ? '\ncomment thread overlap and refresh checks passed' : '\n' + failures + ' check(s) failed');
  process.exit(failures === 0 ? 0 : 1);
})().catch(error => { console.error(error); process.exit(1); });
