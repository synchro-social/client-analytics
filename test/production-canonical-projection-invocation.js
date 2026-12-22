'use strict';

/*
 * Canonical projection — INVOKED, not regex-matched.
 *
 * Every assertion here drives the real `_prodProjectCanonicalCardComments`
 * against a sandboxed app state and then inspects what it did to the card. The
 * earlier suite proved the helper functions in isolation and pattern-matched
 * the wiring; that is exactly how a circular call (G4) survived review — the
 * source contained the check, and the check could never fire.
 *
 * Covers the four defects found in merged main d3e9349:
 *   G1 set-vs-multiset containment dropping duplicate legacy rows
 *   G2 case/whitespace-folded provenance key equating different content
 *   G3 provenance key injective only by assumption
 *   G4 the client-SXR hold reading through the gate it was meant to pre-empt
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

let failures = 0;
function ok(condition, message) {
  if (condition) console.log('  ok  ' + message);
  else {
    failures++;
    console.error('FAIL  ' + message);
  }
}

function extractFunction(name, from) {
  const marker = `function ${name}`;
  let start = (from || source).indexOf(marker);
  if (start < 0) throw new Error(`missing ${name}`);
  const text = from || source;
  if (text.slice(start - 6, start) === 'async ') start -= 6;
  const brace = text.indexOf('{', start);
    /* Comments are SKIPPED, not parsed. index.html comments are prose and
       contain apostrophes -- "the row's scope" -- which a quote-only scanner
       reads as an unterminated string, swallowing every brace after it and
       throwing `unclosed` for a function that balances perfectly. That error
       names the wrong thing and sends the reader hunting a syntax error that
       is not there. A brace or quote inside a comment is not code. */
  let depth = 0;
  let quote = '';
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let index = brace; index < text.length; index++) {
    const char = text[index];
    const next = text[index + 1];
    if (lineComment) { if (char === '\n') lineComment = false; continue; }
    if (blockComment) { if (char === '*' && next === '/') { blockComment = false; index++; } continue; }
    if (!quote && char === '/' && next === '/') { lineComment = true; index++; continue; }
    if (!quote && char === '/' && next === '*') { blockComment = true; index++; continue; }
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '"' || char === "'" || char === '`') { quote = char; continue; }
    if (char === '{') depth++;
    else if (char === '}' && --depth === 0) return text.slice(start, index + 1);
  }
  throw new Error(`unclosed ${name}`);
}

const CAL_COMPONENTS = ['video', 'graphic', 'caption', 'title'];
const SXR_COMPONENTS = ['video', 'graphic'];

/* Builds a sandbox running the REAL projection plus the real helpers it calls.
   Only the network read and the render hooks are stubbed. */
function makeApp(options) {
  const opts = options || {};
  const env = {
    console,
    SXR_COMPONENTS,
    PROD_CROSSWALK_SURFACE_ORIGIN: { calendar: 'calendar', sxr: 'samples' },
    PROD_CROSSWALK_SELECT: 'id,client_slug,team,origin,card_id',
    // Read from source, never hardcoded: a stale copy here would let the real
    // list drift while the cache-stripping assertions kept passing.
    PROD_EPHEMERAL_CANONICAL_KEYS: Object.freeze(
      (source.slice(
        source.indexOf('const PROD_EPHEMERAL_CANONICAL_KEYS'),
        source.indexOf(']);', source.indexOf('const PROD_EPHEMERAL_CANONICAL_KEYS')),
      ).match(/'_[A-Za-z]+'/g) || []).map(s => s.slice(1, -1)),
    ),
    CAL_SUPABASE_URL: 'https://db.test',
    CAL_SUPABASE_ANON_KEY: 'anon',
    svNoteActsView: (surface, pid, list) => list,   // no clicks on their way here
    _isClientLink: !!opts.clientLink,
    calState: { posts: [] },
    sxrState: { posts: [], client: 'acme-co' },
    _calOpenCommentsPid: null,
    _sxrOpenCommentsPid: null,
    _calRenderCommentsModal() {},
    _sxrRenderCommentsModal() {},
    _calComponentsFor: () => CAL_COMPONENTS,
    _calStringifyComments: list => JSON.stringify(list || []),
    _sxrStringifyComments: list => JSON.stringify(list || []),
    _prodCanonicalCardComment: row => row,
    _prodClientCommentSurfaceKey: value => (value ? JSON.stringify(value) : ''),
    _prodCardClientCommentSurfaceKnown: () => true,
    _prodVerifiedClientCommentSurfaceContext: (surface, post, component, deliverableId) => ({
      source_surface: surface, card_id: post && post.id, component, deliverable_id: deliverableId,
    }),
    // The canonical read. Tests supply the thread per deliverable id.
    _prodComments: {
      readCanonical: async (deliverableId) => {
        const thread = (opts.threads || {})[deliverableId];
        if (!thread) return { status: 'error' };
        return Object.assign({ status: 'ready', clientSurfaceVerified: true }, thread);
      },
    },
    // The crosswalk lookup. Tests supply deliverable rows.
    fetch: async () => ({ ok: true, json: async () => opts.deliverables || [] }),
  };
  // The canonical read must echo the surface context back for client binding.
  const origRead = env._prodComments.readCanonical;
  env._prodComments.readCanonical = async (deliverableId, readOpts) => {
    const thread = await origRead(deliverableId);
    if (thread.status === 'ready' && thread.clientSurface === undefined) {
      thread.clientSurface = readOpts && readOpts.clientSurface;
    }
    return thread;
  };

  vm.createContext(env);
  vm.runInContext([
    // _writeUiNativeId asks _writeUiComponentHasWorkItem whether the component
    // owns a deliverable at all (caption/title do not). OPEN_REPAIRS 127.
    extractFunction('_writeUiComponentHasWorkItem'),
    extractFunction('_writeUiNativeId'),
    extractFunction('_writeUiCommentRound'),
    extractFunction('_prodCrosswalkTeamForComponent'),
    extractFunction('_prodCrosswalkCardSlug'),
    extractFunction('_prodCrosswalkMismatchFields'),
    extractFunction('_prodCrosswalkKey'),
    extractFunction('_prodCrosswalkVerdict'),
    extractFunction('_prodCrosswalkSetVerdict'),
    extractFunction('_prodCommentProvenanceKey'),
    extractFunction('_prodLegacyRawFieldCount'),
    extractFunction('_prodLegacySameContent'),
  extractFunction('_prodLegacyReadIncomplete'),
  extractFunction('_prodStripEphemeralCanonicalState'),
    extractFunction('_prodMarkLegacyReadIncomplete'),
    extractFunction('_prodRootAudienceClientRows'),
    extractFunction('_prodLegacyUnrepresentableState'),
    extractFunction('_prodCommentInstant'),
    extractFunction('_prodDeletedInstants'),
    extractFunction('_prodCanonicalCoversLegacy'),
    extractFunction('_calLoadCommentsField'),
    extractFunction('_prodFetchCrosswalkRows'),
    extractFunction('_prodCardBindingToken'),
    extractFunction('_prodResolveCardCrosswalk'),
    // The per-card in-flight count (2026-10-15) and its two writers.
    'const _prodCrosswalkRuns = new Map();',
    extractFunction('_prodCrosswalkRunStart'),
    extractFunction('_prodCrosswalkRunEnd'),
    extractFunction('_prodCrosswalkInFlight'),
    extractFunction('_prodCanonicalCommentGate'),
    extractFunction('_calCommentsFor'),
    extractFunction('_calSetCommentsFor'),
    extractFunction('_sxrCommentsFor'),
    extractFunction('_sxrSetCommentsFor'),
    extractFunction('_sxrCanonicalCommentsFor'),
    extractFunction('_sxrSetCanonicalCommentsFor'),
    extractFunction('_sxrMsgAudience'),
    extractFunction('_sxrClientVisibleLegacyRows'),
    extractFunction('_sxrCommentsForView'),
    extractFunction('_prodProjectCanonicalCardComments'),
  ].join('\n'), env);
  return env;
}

/* Separate sandbox for the REAL canonical row shaper. It is deliberately not
   in makeApp: the projection fixtures rely on an identity stub so their rows
   stay exactly as written, and running the real normalizer there would reshape
   every fixture out from under the coverage assertions. */
function makeShaper() {
  const env = { console, _prodCommentAttachments: () => [], _prodCommentBodyText: v => String(v == null ? '' : v) };
  vm.createContext(env);
  vm.runInContext([
    extractFunction('_prodCommentTruthy'),
    extractFunction('_writeUiCommentRound'),
    extractFunction('_prodCommentNormalize'),
    extractFunction('_prodCanonicalCardComment'),
  ].join('\n'), env);
  return env;
}

/* Sandbox for the real card-store merge, used to test whether the tombstone
   anti-resurrection guarantee survives adoption. Separate from makeApp so the
   merge runs against plain stored rows with no projection in the way. */
function makeMerger() {
  const env = {
    console,
    _isClientLink: false,
    svNoteActsView: (surface, pid, list) => list,   // no clicks on their way here
    __log: [],
    _calV2Log: (...a) => { env.__log.push(a.join(' ')); },
    _calStringifyComments: l => JSON.stringify(l || []),
    _calComponentsFor: () => ['video'],
    _calMsgAudience: c => (c && c.audience) || 'client',
  };
  vm.createContext(env);
  vm.runInContext([
    extractFunction('_calCommentsFor'), extractFunction('_calSetCommentsFor'),
    extractFunction('_calCommentStamp'), extractFunction('_calMergeCommentLists'),
    extractFunction('_calMergePostComments'), extractFunction('_calCommentsForView'),
  ].join('\n'), env);
  return env;
}

const DELIVERABLE = {
  id: 'dlv-1', client_slug: 'acme-co', team: 'video', kind: 'video',
  origin: 'calendar', card_id: 'card-1',
};
const SXR_DELIVERABLE = Object.assign({}, DELIVERABLE, { origin: 'samples' });

function legacyRow(body, extra) {
  return Object.assign({
    id: 'l-' + Math.random().toString(36).slice(2, 8),
    body, author_key: 'client:acme', role: 'client', audience: 'client',
    created_at: '2026-07-20T00:00:00Z',
  }, extra || {});
}
function canonicalRow(body, extra) {
  return Object.assign({
    id: 'c-' + Math.random().toString(36).slice(2, 8),
    canonical: true, body, author_key: 'client:acme', role: 'client',
    audience: 'client', component: 'video',
    source_created_at: '2026-07-20T00:00:00Z', created_at: '2026-07-20T00:00:00Z',
  }, extra || {});
}

(async () => {
  console.log('Canonical projection — invoked\n');

  // ================================================================ G1 multiset
  {
    const legacy = [legacyRow('Same note'), legacyRow('Same note'), legacyRow('Same note')];
    const app = makeApp({
      deliverables: [DELIVERABLE],
      threads: { 'dlv-1': { items: [canonicalRow('Same note')] } },
    });
    app.calState.posts = [{
      id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1',
      video_comments: legacy.slice(), video_tweaks: JSON.stringify(legacy),
      comments: legacy.slice(), tweaks: JSON.stringify(legacy),
    }];
    await app._prodProjectCanonicalCardComments('calendar', 'card-1');
    const post = app.calState.posts[0];
    ok(post.video_comments.length === 3,
      'G1: 3 identical legacy rows are NOT replaced by 1 identical canonical row');
    ok(post.video_tweaks === JSON.stringify(legacy) && post.tweaks === JSON.stringify(legacy),
      'G1: both wire strings survive the duplicate-collapse attempt byte-identical');
  }
  {
    // 3 legacy, 3 canonical copies -> replacement IS lossless and proceeds.
    const legacy = [legacyRow('Same note'), legacyRow('Same note'), legacyRow('Same note')];
    const app = makeApp({
      deliverables: [DELIVERABLE],
      threads: { 'dlv-1': { items: [canonicalRow('Same note'), canonicalRow('Same note'), canonicalRow('Same note')] } },
    });
    app.calState.posts = [{
      id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1',
      video_comments: legacy.slice(), video_tweaks: JSON.stringify(legacy),
    }];
    await app._prodProjectCanonicalCardComments('calendar', 'card-1');
    ok(app.calState.posts[0].video_comments.every(row => row.canonical === true)
      && app.calState.posts[0].video_comments.length === 3,
    'G1: N legacy rows matched by N canonical copies DO replace (multiset, not "never")');
  }

  // ================================================================ G2 raw body
  for (const [label, legacyBody, canonicalBody] of [
    ['case', 'Approved', 'approved'],
    ['line break', 'line one\nline two', 'line one line two'],
    ['leading space', '  indented', 'indented'],
  ]) {
    const legacy = [legacyRow(legacyBody)];
    const app = makeApp({
      deliverables: [DELIVERABLE],
      threads: { 'dlv-1': { items: [canonicalRow(canonicalBody)] } },
    });
    app.calState.posts = [{
      id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1',
      video_comments: legacy.slice(), video_tweaks: JSON.stringify(legacy),
    }];
    await app._prodProjectCanonicalCardComments('calendar', 'card-1');
    ok(app.calState.posts[0].video_comments.length === 1
      && app.calState.posts[0].video_comments[0].body === legacyBody,
    `G2: a ${label}-differing canonical body does NOT cover legacy — content is preserved`);
  }
  {
    // Exactly equal bodies still cover, so the invariant is not simply "never".
    const legacy = [legacyRow('Exact match')];
    const app = makeApp({
      deliverables: [DELIVERABLE],
      threads: { 'dlv-1': { items: [canonicalRow('Exact match')] } },
    });
    app.calState.posts = [{
      id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1',
      video_comments: legacy.slice(), video_tweaks: JSON.stringify(legacy),
    }];
    await app._prodProjectCanonicalCardComments('calendar', 'card-1');
    ok(app.calState.posts[0].video_comments[0].canonical === true,
      'G2: a byte-identical canonical body DOES cover legacy and replacement proceeds');
  }

  // ================================================================ G3 injectivity
  {
    const app = makeApp({});
    const key = app._prodCommentProvenanceKey;
    const U1 = String.fromCharCode(1);
    ok(key({ body: 'ab', author_key: 'c', created_at: 't' })
      !== key({ body: 'a', author_key: 'bc', created_at: 't' }),
    'G3: a shifted field boundary produces a different key');
    ok(key({ body: 'a' + U1 + 'b', author_key: 'x', created_at: 't' })
      !== key({ body: 'a', author_key: 'b' + U1 + 'x', created_at: 't' }),
    'G3: a control character INSIDE a field cannot forge a boundary');
    ok(key({ body: '"', author_key: '', created_at: '' })
      !== key({ body: '', author_key: '"', created_at: '' }),
    'G3: a quote inside a field cannot forge a boundary either');
    ok(!/never appears in a comment body/.test(source),
      'G3: the unenforced "a control character never appears" claim is gone from the source');
  }
  {
    // A forged-boundary row must not be accepted as covering a different row.
    const U1 = String.fromCharCode(1);
    const legacy = [legacyRow('a' + U1 + 'client:acme')];
    const app = makeApp({
      deliverables: [DELIVERABLE],
      threads: { 'dlv-1': { items: [canonicalRow('a', { author_key: 'client:acme' })] } },
    });
    app.calState.posts = [{
      id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1',
      video_comments: legacy.slice(), video_tweaks: JSON.stringify(legacy),
    }];
    await app._prodProjectCanonicalCardComments('calendar', 'card-1');
    ok(app.calState.posts[0].video_comments.length === 1
      && app.calState.posts[0].video_comments[0].body.includes(U1),
    'G3: a boundary-forging legacy row is not treated as covered');
  }

  // ================================================================ unreadable legacy column
  // A column the loader could not fully read is UNKNOWN, not empty. Its text is
  // still recoverable by a human, a support query or a migration right up until
  // a projection overwrites it — at which point it is gone for everyone.
  {
    const app = makeApp({});
    ok(app._prodLegacyRawFieldCount('') === 0 && app._prodLegacyRawFieldCount('   ') === 0,
      'an empty column counts zero stored rows');
    ok(app._prodLegacyRawFieldCount('[{"id":"a"},{"id":"b"}]') === 2,
      'a well-formed array column counts its rows');
    ok(app._prodLegacyRawFieldCount('[{"id":"broken",  not json') === 1,
      'an UNPARSEABLE column counts as holding content, not as empty');
    ok(app._prodLegacyRawFieldCount('plain text feedback') === 1,
      'a non-JSON column counts as holding content');
    ok(app._prodLegacyRawFieldCount('{"not":"an array"}') === 1,
      'a JSON non-array column counts as holding content');
  }
  for (const [label, raw] of [
    ['unparseable JSON', '[{"id":"broken",  not json'],
    // The reviewer reproduction: parses perfectly, is human-readable, and is
    // dropped only for lacking an id.
    ['a readable row with no id', '[{"body":"real feedback, no id"}]'],
    ['a JSON non-array', '{"body":"real feedback"}'],
  ]) {
    const app = makeApp({
      deliverables: [DELIVERABLE],
      threads: { 'dlv-1': { items: [canonicalRow('Fresh reply')] } },
    });
    app.calState.posts = [{
      id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1',
      video_comments: [], video_tweaks: raw,
    }];
    await app._prodProjectCanonicalCardComments('calendar', 'card-1');
    ok(app.calState.posts[0].video_tweaks === raw,
      `REGRESSION: ${label} is NOT overwritten — an unread column is unknown, not empty`);
  }
  {
    // Partial drop: one row survives, one is dropped for lacking an id. The
    // surviving row alone must not license replacing the column.
    const app = makeApp({
      deliverables: [DELIVERABLE],
      threads: { 'dlv-1': { items: [canonicalRow('kept', { id: 'k' })] } },
    });
    const raw = '[{"id":"k","body":"kept"},{"body":"dropped, no id"}]';
    app.calState.posts = [{
      id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1',
      video_comments: [{ id: 'k', body: 'kept', author_key: 'client:acme', created_at: '2026-07-20T00:00:00Z' }],
      video_tweaks: raw,
    }];
    await app._prodProjectCanonicalCardComments('calendar', 'card-1');
    ok(app.calState.posts[0].video_tweaks === raw,
      'REGRESSION: a PARTIALLY read column is not overwritten even though the loaded rows are covered');
  }
  {
    // A cleanly-read column still replaces, so the guard is not "never".
    const legacy = [legacyRow('Readable')];
    const app = makeApp({
      deliverables: [DELIVERABLE],
      threads: { 'dlv-1': { items: [canonicalRow('Readable')] } },
    });
    app.calState.posts = [{
      id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1',
      video_comments: legacy.slice(), video_tweaks: JSON.stringify(legacy),
    }];
    await app._prodProjectCanonicalCardComments('calendar', 'card-1');
    ok(app.calState.posts[0].video_comments[0].canonical === true,
      'a fully-read column whose content IS carried still replaces');
  }
  {
    // The loader stamps the signal at the point the drop happens, and the
    // signal survives a cache rehydrate where the loader never runs again.
    const app = makeApp({});
    const post = { video_tweaks: '[{"body":"no id"}]' };
    const loaded = app._calLoadCommentsField(post, 'video_tweaks', '');
    ok(loaded.length === 0 && post._legacyReadIncomplete
      && post._legacyReadIncomplete.video === true,
    'the calendar loader marks the read incomplete when it drops an id-less row');
    ok(app._prodLegacyReadIncomplete({ video_tweaks: '[{"body":"no id"}]' }, 'video', []) === true,
      'incompleteness is recomputable from the raw column alone, so a rehydrated post is still protected');
  }
  {
    // Samples: no legacy-seed path at all, so a non-JSON column is pure loss.
    const app = makeApp({
      clientLink: true,
      deliverables: [SXR_DELIVERABLE],
      threads: { 'dlv-1': { items: [canonicalRow('Fresh')] } },
    });
    app.sxrState.posts = [{
      id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1',
      video_comments: [], video_tweaks: 'plain text a client wrote',
    }];
    await app._prodProjectCanonicalCardComments('sxr', 'card-1');
    ok(app.sxrState.posts[0].video_tweaks === 'plain text a client wrote'
      && app._prodCanonicalCommentGate(app.sxrState.posts[0], 'video').status === 'legacy_retained',
    'REGRESSION: an unreadable Samples column holds the card rather than overwriting');
  }

  // ---------------------------------------------------------------- the `tweaks` alias
  // The video slot spans two legacy columns. Both setters write both, but the
  // loader reads `tweaks` only as a fallback and skips it entirely once
  // `video_tweaks` holds something — so divergent content in `tweaks` is read
  // by nobody and destroyed by every write.
  {
    const legacy = [legacyRow('in video_tweaks', { id: 'a' })];
    const app = makeApp({
      deliverables: [DELIVERABLE],
      threads: { 'dlv-1': { items: [canonicalRow('in video_tweaks', { id: 'a' })] } },
    });
    app.calState.posts = [{
      id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1',
      video_comments: legacy.slice(), video_tweaks: JSON.stringify(legacy),
      tweaks: 'ORIGINAL FEEDBACK ONLY IN THE ALIAS COLUMN',
    }];
    await app._prodProjectCanonicalCardComments('calendar', 'card-1');
    ok(app.calState.posts[0].tweaks === 'ORIGINAL FEEDBACK ONLY IN THE ALIAS COLUMN',
      'REGRESSION: divergent content in the `tweaks` alias is not destroyed by a covered write');
  }
  {
    // The normal case — both columns in sync — must NOT be held forever.
    const legacy = [legacyRow('Synced', { id: 'a' })];
    const wire = JSON.stringify(legacy);
    const app = makeApp({
      deliverables: [DELIVERABLE],
      threads: { 'dlv-1': { items: [canonicalRow('Synced', { id: 'a' })] } },
    });
    app.calState.posts = [{
      id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1',
      video_comments: legacy.slice(), video_tweaks: wire, tweaks: wire,
    }];
    await app._prodProjectCanonicalCardComments('calendar', 'card-1');
    ok(app.calState.posts[0].video_comments[0].canonical === true,
      'a card whose two video columns are in sync still adopts (the alias rule is not a blanket hold)');
  }
  {
    // Primary empty, alias holds content: the loader SEEDS from the alias, so
    // the content is carried and must not be double-counted into a false hold.
    const app = makeApp({});
    const seeded = app._calLoadCommentsField(
      { video_tweaks: '', tweaks: 'legacy blob' }, 'video_tweaks', 'legacy blob',
    );
    ok(seeded.length === 1,
      'an empty primary seeds one row from the alias, so the alias content is carried');
    ok(app._prodLegacyReadIncomplete({ video_tweaks: '', tweaks: 'legacy blob' }, 'video', seeded) === false,
      'a seeded alias is not counted as unread (no false hold)');
  }

  // ================================================================ audience alignment
  {
    // A canonical REPLY tagged internal beneath a client-visible root is
    // client-visible under the root-audience rule. Filtering canonical on each
    // row own audience would drop it, so coverage could never succeed and the
    // card would hold forever.
    const app = makeApp({});
    const rows = [
      { id: 'r', body: 'root', audience: 'client', role: 'client' },
      { id: 'a', parent_id: 'r', body: 'reply', audience: 'internal', role: 'client' },
    ];
    ok(app._prodRootAudienceClientRows(rows).length === 2,
      'a reply inherits its root audience, so both rows are client-visible');
    ok(app._prodRootAudienceClientRows([
      { id: 'r', body: 'root', audience: 'internal', role: 'smm' },
      { id: 'a', parent_id: 'r', body: 'reply', audience: 'client', role: 'client' },
    ]).length === 0,
    'a client-tagged reply under an INTERNAL root stays hidden');
    ok(app._prodRootAudienceClientRows([{ id: 'k', body: 'x', audience: 'client', role: 'kasper' }]).length === 0,
      'Kasper authorship is hard-hidden regardless of audience');
  }
  {
    // THE CLIENT-LOSS CASE. A staff reply carries no audience of its own and
    // inherits `client` from its root, so the client reads it today. Its
    // canonical twin is tagged `internal` and the linked render filters it out
    // per-row. Building the canonical comparison set with root inheritance
    // would certify it as covered, the card would adopt, and the client would
    // lose a message they can read right now. Coverage must therefore compare
    // what the reader will ACTUALLY emit.
    const legacy = [
      legacyRow('root note', { id: 'r', audience: 'client' }),
      legacyRow('reply note', { id: 'a', parent_id: 'r', role: 'smm', audience: undefined }),
    ];
    const app = makeApp({
      clientLink: true,
      deliverables: [SXR_DELIVERABLE],
      threads: {
        'dlv-1': {
          items: [
            canonicalRow('root note', { id: 'cr', audience: 'client' }),
            canonicalRow('reply note', { id: 'ca', parent_id: 'cr', role: 'smm', audience: 'internal' }),
          ],
        },
      },
    });
    app.sxrState.posts = [{
      id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1',
      video_comments: legacy.slice(), video_tweaks: JSON.stringify(legacy),
    }];
    const before = app._sxrClientVisibleLegacyRows(app.sxrState.posts[0], 'video').map(r => r.body);
    await app._prodProjectCanonicalCardComments('sxr', 'card-1');
    const post = app.sxrState.posts[0];
    const after = app._sxrCommentsForView(post, 'video').map(r => r.body);
    ok(before.length === 2 && before.includes('reply note'),
      'the client reads the staff reply today, by root-audience inheritance');
    ok(after.length >= before.length && before.every(b => after.includes(b)),
      'REGRESSION: adoption never leaves the client seeing LESS than they see today');
    ok(app._prodCanonicalCommentGate(post, 'video').status === 'legacy_retained',
      'the card is held, because the canonical render rule would drop the staff reply');
  }
  {
    // Explicitly agreeing rows still adopt: the hold above is caused by the two
    // render rules disagreeing, not by a blanket refusal on threaded content.
    const legacy = [
      legacyRow('root note', { id: 'r', audience: 'client' }),
      legacyRow('reply note', { id: 'a', parent_id: 'r', audience: 'client' }),
    ];
    const app = makeApp({
      clientLink: true,
      deliverables: [SXR_DELIVERABLE],
      threads: {
        'dlv-1': {
          items: [
            canonicalRow('root note', { id: 'cr', audience: 'client' }),
            canonicalRow('reply note', { id: 'ca', parent_id: 'cr', audience: 'client' }),
          ],
        },
      },
    });
    app.sxrState.posts = [{
      id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1',
      video_comments: legacy.slice(), video_tweaks: JSON.stringify(legacy),
    }];
    await app._prodProjectCanonicalCardComments('sxr', 'card-1');
    ok(app._prodCanonicalCommentGate(app.sxrState.posts[0], 'video').status === 'ready',
      'a thread whose rows agree on BOTH render rules adopts normally');
  }
  {
    // ...and the hold still fires when the canonical side genuinely lacks it.
    const legacy = [
      legacyRow('root note', { id: 'r', audience: 'client' }),
      legacyRow('reply note', { id: 'a', parent_id: 'r', audience: 'client' }),
    ];
    const app = makeApp({
      clientLink: true,
      deliverables: [SXR_DELIVERABLE],
      threads: { 'dlv-1': { items: [canonicalRow('root note', { id: 'cr', audience: 'client' })] } },
    });
    app.sxrState.posts = [{
      id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1',
      video_comments: legacy.slice(), video_tweaks: JSON.stringify(legacy),
    }];
    await app._prodProjectCanonicalCardComments('sxr', 'card-1');
    ok(app._prodCanonicalCommentGate(app.sxrState.posts[0], 'video').status === 'legacy_retained',
      'a genuinely missing reply still holds the card');
  }

  // ================================================================ unrepresentable legacy state
  {
    // THE EXPOSURE CASE. `hidden` is a deliberate suppression of legacy
    // cross-client feedback, kept as hide-not-delete. Its canonical twin
    // matches on body + author + timestamp, so coverage passes — but the
    // canonical shape has no `hidden` field, so adoption would replace the row
    // with an unsuppressed one and the text would render again.
    const suppressed = legacyRow("wrong client's feedback", { id: 'h1', hidden: true });
    const app = makeApp({
      deliverables: [DELIVERABLE],
      threads: { 'dlv-1': { items: [canonicalRow("wrong client's feedback", { id: 'c-h1' })] } },
    });
    app.calState.posts = [{
      id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1',
      video_comments: [suppressed], video_tweaks: JSON.stringify([suppressed]),
    }];
    ok(app._prodCanonicalCoversLegacy(
      [canonicalRow("wrong client's feedback", { id: 'c-h1' })], [suppressed],
    ) === true,
    'the hidden row IS covered on content — coverage alone would let the write through');
    await app._prodProjectCanonicalCardComments('calendar', 'card-1');
    const post = app.calState.posts[0];
    ok(post.video_comments.length === 1 && post.video_comments[0].hidden === true,
      'REGRESSION: a hidden legacy row is NOT replaced by an unsuppressed canonical twin');
    ok(app._prodCanonicalCommentGate(post, 'video').status === 'legacy_retained',
      'the card is held, so the suppression cannot be lost by a later write either');
    ok(JSON.stringify(app._prodLegacyUnrepresentableState([suppressed])) === JSON.stringify(['hidden']),
      'hidden is reported as state the canonical shape cannot represent');
    ok(app._prodLegacyUnrepresentableState([legacyRow('ordinary')]).length === 0,
      'an ordinary row carries no unrepresentable state');
  }
  {
    // Resolve provenance IS representable — canonical storage carries
    // resolved_at/resolved_by_name — so it is carried through rather than
    // held. Holding here would have blocked 865+ cards measured live.
    const shaper = makeShaper();
    const normalized = shaper._prodCommentNormalize({
      id: 'x', body: 'b', resolved_at: '2026-01-05T14:22:00.000Z', resolved_by_name: 'Kasper',
    });
    ok(normalized.done === true && normalized.resolved_at === '2026-01-05T14:22:00.000Z'
      && normalized.resolved_by_name === 'Kasper',
    'normalize now surfaces resolve provenance instead of using it as a bare boolean');
    const row = shaper._prodCanonicalCardComment({
      id: 'x', body: 'b', resolved_at: '2026-01-05T14:22:00.000Z',
      resolved_by_name: 'Kasper', updated_at: '2026-07-26T00:00:00.000Z',
    });
    ok(row.done_by === 'Kasper',
      'REGRESSION: the adopted row keeps WHO resolved it');
    ok(row.done_at === '2026-01-05T14:22:00.000Z',
      'REGRESSION: the adopted row keeps WHEN it was resolved, not the ingestion clock');
    const noResolve = shaper._prodCanonicalCardComment({
      id: 'y', body: 'b', updated_at: '2026-07-26T00:00:00.000Z',
    });
    ok(noResolve.done === false && noResolve.done_at === '' && noResolve.done_by === '',
      'an unresolved row carries no resolve provenance');
  }

  // ================================================================ tombstone survival
  // The question the guard turns on: does a soft-delete stay un-resurrectable
  // after adoption? A tombstone works by ID — the deleted row stays in storage
  // so a stale merge carrying the pre-delete copy loses the union on that id.
  // Adoption replaces it with a canonical twin whose id is composite-derived,
  // so the legacy id leaves the store and a stale copy is absorbed as new.
  {
    const merge = makeMerger();
    const legacyLive = {
      id: 'c1', body: 'keep me', author: 'S',
      created_at: '2026-01-02T10:00:00.000Z', updated_at: '2026-01-02T10:00:00.000Z',
    };
    const legacyDeleted = {
      id: 'c2', body: 'delete me', author: 'S', deleted: true,
      created_at: '2026-01-03T10:00:00.000Z', updated_at: '2026-01-04T09:00:00.000Z',
    };
    const stalePoll = [
      legacyLive,
      { ...legacyDeleted, deleted: false, updated_at: '2026-01-03T10:00:00.000Z' },
    ];

    // BASELINE: pre-adoption, the tombstone holds.
    const before = {};
    merge._calSetCommentsFor(before, 'video', [legacyLive, legacyDeleted]);
    const staleA = {};
    merge._calSetCommentsFor(staleA, 'video', stalePoll);
    merge._calMergePostComments(before, staleA);
    ok(!merge._calCommentsForView(before, 'video').some(c => c.body === 'delete me'),
      'BASELINE: pre-adoption a stale merge cannot resurrect a tombstoned comment');

    // POST-ADOPTION: canonical twins, composite ids, deleted body blanked.
    const canonLive = {
      id: 'pc_card_aaa', canonical: true, body: 'keep me', author: 'S',
      created_at: '2026-01-02T10:00:00.000Z', updated_at: '2026-07-26T00:00:00.000Z',
    };
    const canonDeleted = {
      id: 'pc_card_bbb', canonical: true, body: '', author: 'S', deleted: true,
      created_at: '2026-01-03T10:00:00.000Z', updated_at: '2026-07-26T00:00:00.000Z',
    };
    const after = {};
    merge._calSetCommentsFor(after, 'video', [canonLive, canonDeleted]);
    const stored = merge._calCommentsFor(after, 'video');
    // (a) a tombstone IS still present...
    ok(stored.some(c => c.deleted === true),
      '(a) after adoption a tombstone is still present in stored form with deleted:true');
    // (b) ...but not under the id anything will collide with.
    ok(!stored.some(c => c.id === 'c2'),
      '(b) the LEGACY id a stale merge carries is absent from the adopted store');
    // (c) so the stale merge resurrects.
    const staleB = {};
    merge._calSetCommentsFor(staleB, 'video', stalePoll);
    merge._calMergePostComments(after, staleB);
    ok(merge._calCommentsForView(after, 'video').some(c => c.body === 'delete me'),
      '(c) PROVEN: after adoption a stale merge DOES resurrect the deleted comment');
    ok(merge.__log.length === 0,
      '(c) the existing resurrection log never fires — the merge sees a new id, not a tombstone override');

    // Therefore adoption is refused while a legacy soft-delete is present.
    const app = makeApp({
      deliverables: [DELIVERABLE],
      threads: { 'dlv-1': { items: [canonicalRow('keep me'), canonicalRow('', { deleted: true })] } },
    });
    app.calState.posts = [{
      id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1',
      video_comments: [legacyLive, legacyDeleted],
      video_tweaks: JSON.stringify([legacyLive, legacyDeleted]),
    }];
    await app._prodProjectCanonicalCardComments('calendar', 'card-1');
    const post = app.calState.posts[0];
    ok(post.video_comments.some(c => c.id === 'c2' && c.deleted === true),
      'REGRESSION: a card carrying a legacy soft-delete keeps its tombstone, under its own id');
    ok(app._prodCanonicalCommentGate(post, 'video').status === 'legacy_retained',
      'REGRESSION: adoption is refused while a legacy tombstone would be replaced');
    ok(JSON.stringify(app._prodLegacyUnrepresentableState([legacyDeleted])) === JSON.stringify(['deleted']),
      'a legacy soft-delete is reported as state the canonical shape cannot represent');
    // A card that has ALREADY adopted must not be held by its own canonical
    // tombstones, or it would never converge.
    ok(app._prodLegacyUnrepresentableState([canonDeleted]).length === 0,
      'a canonical tombstone on an adopted card does NOT hold it (no permanent stall)');
  }

  // ================================================================ staff hold status
  {
    // An unread column must hold the STAFF path too. Falling through to `ready`
    // would report linked+ready while the legacy thread is what renders, and
    // the comment lifecycle would then address a canonical row that does not
    // exist (CAS failure, mark-done silently dead).
    const app = makeApp({
      deliverables: [DELIVERABLE],
      threads: { 'dlv-1': { items: [canonicalRow('Fresh')] } },
    });
    app.calState.posts = [{
      id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1',
      video_comments: [], video_tweaks: '[{"body":"no id"}]',
    }];
    await app._prodProjectCanonicalCardComments('calendar', 'card-1');
    const gate = app._prodCanonicalCommentGate(app.calState.posts[0], 'video');
    ok(gate.status === 'legacy_retained' && gate.linked === false,
      'REGRESSION: a held staff card reports legacy_retained, not linked+ready');
  }

  // ================================================================ cache + flag lifecycle
  {
    const app = makeApp({});
    ok(app.PROD_EPHEMERAL_CANONICAL_KEYS.includes('_legacyReadIncomplete'),
      'the incomplete-read verdict is stripped from the 7-day cache like the other live verdicts');
    const cached = app._prodStripEphemeralCanonicalState({
      id: 'c', video_tweaks: '[]', _legacyReadIncomplete: { video: true },
    });
    ok(!('_legacyReadIncomplete' in cached),
      'a cached post carries no stale incomplete-read verdict');
    // A repaired column clears the flag rather than holding for the cache TTL.
    const post = { video_tweaks: '[{"body":"no id"}]' };
    app._calLoadCommentsField(post, 'video_tweaks', '');
    ok(post._legacyReadIncomplete.video === true, 'a dropped row stamps the flag');
    post.video_tweaks = '[{"id":"c1","body":"repaired"}]';
    app._calLoadCommentsField(post, 'video_tweaks', '');
    ok(!post._legacyReadIncomplete.video,
      'REGRESSION: a repaired column CLEARS the flag, so the hold is not sticky');
  }
  {
    // Samples has no seed path, so an empty primary does NOT carry the alias.
    const app = makeApp({});
    const sxrPost = { video_tweaks: '', tweaks: '[{"id":"s1","body":"only in alias"}]' };
    ok(app._prodLegacyReadIncomplete(sxrPost, 'video', [], 'sxr') === true,
      'REGRESSION: on Samples an empty primary with a populated alias is INCOMPLETE');
    ok(app._prodLegacyReadIncomplete(sxrPost, 'video', [], 'calendar') === false,
      'on calendar the same shape is carried by the seed fallback, so it is complete');
    // Re-serialised identical content must not hold forever.
    ok(app._prodLegacySameContent(
      '[{"id":"c1","body":"fix the intro","author":"S","created_at":"t"}]',
      '[{"body": "fix the intro", "id": "c1", "author":"S", "created_at":"t"}]',
    ) === true,
    'REGRESSION: the alias comparison is by content, not bytes, so a reserialised column does not hold');
  }

  // ================================================================ G4 client SXR
  {
    // ready-but-EMPTY canonical while client-visible legacy exists.
    const legacy = [legacyRow('Client can see this')];
    const app = makeApp({
      clientLink: true,
      deliverables: [SXR_DELIVERABLE],
      threads: { 'dlv-1': { items: [] } },
    });
    app.sxrState.posts = [{
      id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1',
      video_comments: legacy.slice(),
    }];
    await app._prodProjectCanonicalCardComments('sxr', 'card-1');
    const post = app.sxrState.posts[0];
    const gate = app._prodCanonicalCommentGate(post, 'video');
    ok(gate.status === 'legacy_retained' && gate.linked === false,
      'G4: a ready-but-EMPTY canonical thread over visible legacy is held, not shown empty');
    const view = app._sxrCommentsForView(post, 'video');
    ok(view.length === 1 && view[0].body === 'Client can see this',
      'G4: the client still sees their comment (the hold actually fires end to end)');
  }
  {
    // ready-but-PARTIAL canonical: the case the old !projected.length skipped.
    const legacy = [legacyRow('First note'), legacyRow('Second note')];
    const app = makeApp({
      clientLink: true,
      deliverables: [SXR_DELIVERABLE],
      threads: { 'dlv-1': { items: [canonicalRow('First note')] } },
    });
    app.sxrState.posts = [{
      id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1',
      video_comments: legacy.slice(),
    }];
    await app._prodProjectCanonicalCardComments('sxr', 'card-1');
    const post = app.sxrState.posts[0];
    ok(app._prodCanonicalCommentGate(post, 'video').status === 'legacy_retained',
      'G4: a ready-but-PARTIAL canonical thread is ALSO held (the skipped case)');
    const view = app._sxrCommentsForView(post, 'video');
    ok(view.length === 2 && view.map(r => r.body).join('|') === 'First note|Second note',
      'G4: the client keeps BOTH comments rather than losing the uncovered one');
  }
  {
    // Full coverage -> the canonical thread is adopted, so the hold is not
    // simply "always on".
    const legacy = [legacyRow('Covered note')];
    const app = makeApp({
      clientLink: true,
      deliverables: [SXR_DELIVERABLE],
      threads: { 'dlv-1': { items: [canonicalRow('Covered note')] } },
    });
    app.sxrState.posts = [{
      id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1',
      video_comments: legacy.slice(),
    }];
    await app._prodProjectCanonicalCardComments('sxr', 'card-1');
    const post = app.sxrState.posts[0];
    ok(app._prodCanonicalCommentGate(post, 'video').status === 'ready',
      'G4: a fully-covering canonical thread IS adopted (the hold is not unconditional)');
    ok(app._sxrCommentsForView(post, 'video').every(r => r.canonical === true),
      'G4: once adopted the client reads the canonical rows');
  }
  {
    // No client-visible legacy at all -> nothing to protect, adopt freely.
    const app = makeApp({
      clientLink: true,
      deliverables: [SXR_DELIVERABLE],
      threads: { 'dlv-1': { items: [] } },
    });
    app.sxrState.posts = [{
      id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1',
      // internal-only legacy: not client-visible, so not protected
      video_comments: [legacyRow('Internal chatter', { role: 'smm', audience: 'internal' })],
    }];
    await app._prodProjectCanonicalCardComments('sxr', 'card-1');
    ok(app._prodCanonicalCommentGate(app.sxrState.posts[0], 'video').status === 'ready',
      'G4: internal-only legacy is not client-visible, so an empty canonical thread is adopted');
  }
  {
    // The helper must be gate-independent — the circularity that made G4 dead.
    const app = makeApp({ clientLink: true, deliverables: [SXR_DELIVERABLE] });
    const post = {
      id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1',
      video_comments: [legacyRow('Visible')],
      _canonicalCrosswalk: { 'video|dlv-1': { state: 'valid', fields: [] } },
      _canonicalCommentReads: { 'dlv-1': { status: 'ready', client: true, clientSurface: null } },
    };
    ok(app._sxrClientVisibleLegacyRows(post, 'video').length === 1,
      'G4: the legacy reader returns rows even when the gate reports linked+ready');
    ok(app._sxrCommentsForView(post, 'video').length === 0,
      'G4: ...while the gate-dependent view on that same post returns the canonical (empty) set');
    ok(!/_sxrCommentsForView\(post, component\)/.test(
      source.slice(source.indexOf('async function _prodProjectCanonicalCardComments'),
        source.indexOf('function _prodCanonicalCommentGate'))),
    'G4: the projection no longer calls the gate-dependent view');
  }

  // ================================================ reopen re-reads behind 'ready'
  {
    // Staff reopen of Notes: the prior 'ready' verdict is kept so Send stays
    // unlocked, but the canonical thread is still re-read and a note someone
    // else added since the first open is projected onto the card.
    const first = canonicalRow('First note', { id: 'c-first' });
    const threads = { 'dlv-1': { items: [first] } };
    const app = makeApp({ deliverables: [DELIVERABLE], threads });
    let reads = 0;
    const statusDuringRead = [];
    const baseRead = app._prodComments.readCanonical;
    app._prodComments.readCanonical = async (id, readOpts) => {
      reads++;
      const p = app.calState.posts[0];
      statusDuringRead.push(p._canonicalCommentReads[id] && p._canonicalCommentReads[id].status);
      return baseRead(id, readOpts);
    };
    let renders = 0;
    let keptFocus = true;
    app._calOpenCommentsPid = 'card-1';
    app._calRenderCommentsModal = opts => { renders++; if (!opts?.keepFocus) keptFocus = false; };
    app.calState.posts = [{ id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1', video_comments: [] }];

    await app._prodProjectCanonicalCardComments('calendar', 'card-1');
    const post = app.calState.posts[0];
    ok(post._canonicalCommentReads['dlv-1'].status === 'ready'
      && post.video_comments.map(r => r.id).join() === 'c-first',
    'reopen: the first open projects the thread and stamps ready');

    // Another person adds a note between the two opens.
    threads['dlv-1'] = { items: [first, canonicalRow('Added later', { id: 'c-later' })] };
    // The crosswalk is re-checked on the reopen, and the in-flight marker that
    // holds Send is set for exactly that lookup.
    const inflightDuringCrosswalk = [];
    const baseFetch = app.fetch;
    app.fetch = async (...args) => {
      inflightDuringCrosswalk.push(app.calState.posts[0]._canonicalCrosswalkInFlight);
      return baseFetch(...args);
    };
    const rendersBefore = renders;
    await app._prodProjectCanonicalCardComments('calendar', 'card-1');
    ok(reads === 2, 'reopen: the second open re-reads the canonical thread');
    ok(statusDuringRead[1] === 'ready',
      'reopen: the prior ready verdict is kept while the re-read is in flight (Send stays unlocked)');
    ok(post.video_comments.map(r => r.id).join() === 'c-first,c-later',
      'reopen: the note added since the first open is picked up');
    ok(renders > rendersBefore, 'reopen: the open modal repaints once the re-read lands');
    ok(renders - rendersBefore <= 2 && keptFocus,
      'reopen: draw at most once per loading state and leave focus with the reader');
    ok(inflightDuringCrosswalk.length === 1 && inflightDuringCrosswalk[0] === 1,
      'reopen: the crosswalk is re-checked and marked in flight while it runs (Send held)');
    ok(!post._canonicalCrosswalkInFlight, 'reopen: the in-flight marker clears once the lookup lands');
  }
  {
    // A card re-bound since the first open: the re-checked crosswalk no longer
    // validates, so the kept 'ready' verdict can no longer make the gate linked.
    const app = makeApp({ deliverables: [DELIVERABLE], threads: { 'dlv-1': { items: [] } } });
    app.calState.posts = [{ id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1', video_comments: [] }];
    await app._prodProjectCanonicalCardComments('calendar', 'card-1');
    const post = app.calState.posts[0];
    ok(app._prodCanonicalCommentGate(post, 'video').ready, 'rebind: first open is linked and ready');
    app.fetch = async () => ({ ok: true, json: async () => [Object.assign({}, DELIVERABLE, { card_id: 'card-2' })] });
    await app._prodProjectCanonicalCardComments('calendar', 'card-1');
    ok(!app._prodCanonicalCommentGate(post, 'video').linked,
      'rebind: after the re-checked crosswalk mismatches, the old ready verdict no longer links the card');
  }
  {
    // Client links never keep a prior verdict: they re-verify from 'loading'.
    const app = makeApp({ clientLink: true, deliverables: [SXR_DELIVERABLE],
      threads: { 'dlv-1': { items: [] } } });
    const seen = [];
    const baseRead = app._prodComments.readCanonical;
    app._prodComments.readCanonical = async (id, readOpts) => {
      seen.push(app.sxrState.posts[0]._canonicalCommentReads[id].status);
      return baseRead(id, readOpts);
    };
    app.sxrState.posts = [{ id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1', video_comments: [],
      _canonicalCommentReads: { 'dlv-1': { status: 'ready', client: true, clientSurface: null } } }];
    await app._prodProjectCanonicalCardComments('sxr', 'card-1');
    ok(seen[0] === 'loading', 'reopen: a client link resets to loading and re-verifies');
  }

  // ================================================ a failed re-read does not undo a loaded thread
  {
    // 2 Dec 2026: a staff re-read that failed or was cut off stamped the card 'error', and Send and Mark done
    // were refused until the Notes were closed and reopened. A thread that already loaded stays usable.
    const threads = { 'dlv-1': { items: [canonicalRow('First note', { id: 'c-first' })] } };
    const app = makeApp({ deliverables: [DELIVERABLE], threads });
    app.calState.posts = [{ id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1', video_comments: [] }];
    await app._prodProjectCanonicalCardComments('calendar', 'card-1');
    const post = app.calState.posts[0];
    ok(post._canonicalCommentReads['dlv-1'].status === 'ready', 'failed re-read: first open is ready');
    delete threads['dlv-1'];  // the next read answers status 'error'
    await app._prodProjectCanonicalCardComments('calendar', 'card-1');
    ok(post._canonicalCommentReads['dlv-1'].status === 'ready'
      && app._prodCanonicalCommentGate(post, 'video').ready,
    'failed re-read: the thread that already loaded stays ready, so Send and Mark done are not refused');
    ok(post.video_comments.map(r => r.id).join() === 'c-first', 'failed re-read: the rows already on the card are left as they are');
    threads['dlv-1'] = { status: 'loading' };  // a superseded read reports the newer read's state
    await app._prodProjectCanonicalCardComments('calendar', 'card-1');
    ok(post._canonicalCommentReads['dlv-1'].status === 'ready', 'failed re-read: a read cut off by a newer one does not downgrade it either');
    threads['dlv-1'] = { status: 'forbidden' };  // a real refusal is not a slow read
    await app._prodProjectCanonicalCardComments('calendar', 'card-1');
    ok(post._canonicalCommentReads['dlv-1'].status === 'error', 'failed re-read: a real refusal (forbidden) still ends as error');
  }
  {
    // No answer at all (signed out or switched person while the read was out) is not a slow read.
    const app = makeApp({ deliverables: [DELIVERABLE], threads: { 'dlv-1': { items: [] } } });
    app.calState.posts = [{ id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1', video_comments: [] }];
    await app._prodProjectCanonicalCardComments('calendar', 'card-1');
    const base = app._prodComments.readCanonical;
    app._prodComments.readCanonical = async () => undefined;
    await app._prodProjectCanonicalCardComments('calendar', 'card-1');
    ok(app.calState.posts[0]._canonicalCommentReads['dlv-1'].status === 'error',
      'failed re-read: no answer at all (signed out or switched person) is not kept as ready');
    app._prodComments.readCanonical = base;
  }
  {
    // A FIRST read that fails has nothing to keep and still ends as error.
    const app = makeApp({ deliverables: [DELIVERABLE], threads: {} });
    app.calState.posts = [{ id: 'card-1', client: 'acme-co', video_deliverable_id: 'dlv-1', video_comments: [] }];
    await app._prodProjectCanonicalCardComments('calendar', 'card-1');
    ok(app.calState.posts[0]._canonicalCommentReads['dlv-1'].status === 'error', 'failed first read: still error');
  }

  if (failures) {
    console.error(`\n${failures} canonical projection invocation check(s) failed`);
    process.exit(1);
  }
  console.log('\nCanonical projection invocation checks passed');
})().catch(error => {
  console.error(error);
  process.exit(1);
});
