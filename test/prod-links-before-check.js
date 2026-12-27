'use strict';
/*
 * A task shows its file links first and looks behind them whether they open (27 Dec 2026).
 *
 * Drive and Frame.io take 2 to 8 seconds to answer, and the links stayed grey until they had. Runs the shipped read:
 * the links are there after the first answer, a broken one is flagged by the second, and nothing about who may see
 * what, a page that is newer than the function, or Check links again has changed.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const INDEX = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
let passed = 0;
const ok = (c, m) => { assert.ok(c, m); passed++; console.log('  ok  ' + m); };
function grab(name) {
  const at = INDEX.search(new RegExp('(async )?function ' + name + '\\('));
  assert.ok(at >= 0, 'function not found: ' + name);
  let depth = 0;
  for (let j = INDEX.indexOf('{', INDEX.indexOf(')', at)); j < INDEX.length; j++) {
    if (INDEX[j] === '{') depth++;
    else if (INDEX[j] === '}' && --depth === 0) return INDEX.slice(at, j + 1);
  }
  throw new Error('unbalanced ' + name);
}
function page() {
  const asked = [];
  const box = {
    Date, Map, Set, Object, Number, String, Array, JSON, Promise, asked, draws: 0,
    PROD_TAIL_SKEW_MS: 30000, PROD_WRITE_EF_URL: 'x', CAL_SUPABASE_ANON_KEY: 'k', _syncviewStaffVerificationEpoch: 1,
    PROD_ASSET_UNREAD_GUIDANCE: 'unread',
    issues: { d1: { id: 'd1', project: 'one', team: 'video', batchId: 'b1', updatedRaw: '2026-01-01T00:00:00Z' } },
    fetch: (url, req) => new Promise(done => asked.push({ body: JSON.parse(req.body),
      land: (json, status) => done({ ok: !status, status: status || 200, json: async () => json }) })),
    _syncviewStaffIdentityForHeaders: () => ({ key: 'k' }), _syncviewStaffIdentitySignature: () => 's', _syncviewEfHeaders: h => h,
    _prodWriteTeam: t => t, _prodToast() {}, _prodBatch: () => null, _prodDescriptionReread() {},
    _prodAssetDefaultEvidence: () => ({ deliverable_file: { url: '', state: 'checking' }, raw_footage: { url: '', state: 'checking' } }),
    _prodLinkSeen() {}, _prodAssetReadErrorText: () => 'could not be read',
    _prodState: { projectionGeneration: 0, generationCarried: null, refreshing: false, assets: new Map(), assetRequestTokens: new Map(),
      labelRequestTokens: new Map(), descriptions: new Map(), descriptionRequestTokens: new Map(), batchFilesStatus: new Map(),
      linearRaw: new Map(), events: new Map(), batches: [], gatewayReads: new Set() }
  };
  box._prodIssue = id => box.issues[id] || null;
  box._prodRefreshAssetSurfaces = () => { box.draws++; };
  vm.createContext(box);
  vm.runInContext(['_prodIssueScopeSignature', '_prodNextAssetRequestToken', '_prodAssetState', '_prodEnsureAssets', '_prodRefreshAssetsManual',
    '_prodInvalidateScopedReads', '_prodReadsUnderWay', '_prodDropMovedReads'].map(grab).join('\n'), box);
  box.file = () => { const s = box._prodState.assets.get('d1'); return s && s.assets.deliverable_file; };
  return box;
}
const answer = (state, more) => Object.assign({ ok: true, complete: true, id: 'd1', client_slug: 'one', team: 'video', assets: [
  Object.assign({ slot: 'deliverable_file', url: 'https://file', state }, more), { slot: 'raw_footage', url: '', state: 'missing' }] });
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(r => setImmediate(r)); };

(async () => {
  let p = page();
  let first = p._prodEnsureAssets('d1');
  ok(p.asked.length === 1 && p.asked[0].body.links_first === true, 'a task nobody has read asks for its links first');
  p.asked[0].land(answer('checking')); await first; await settle();
  let s = p._prodState.assets.get('d1');
  ok(p.file().url === 'https://file' && s.status === 'ready' && s.complete, 'the link is there after the first answer, before anybody looked at it');
  ok(s.assets.raw_footage.state === 'missing', 'and an empty slot says so already');
  ok(p.asked.length === 2 && !('links_first' in p.asked[1].body) && !('recheck' in p.asked[1].body), 'the check is asked for behind it');
  p._prodEnsureAssets('d1');
  ok(p.asked.length === 2, 'and only once, however often the page is drawn');
  let draws = p.draws;
  p.asked[1].land(answer('permission_denied', { http_status: 403, guidance: 'Share it' })); await settle();
  ok(p.file().state === 'permission_denied' && p.file().guidance === 'Share it' && p.draws > draws, 'a link that does not open is flagged, with the reason, on screen');

  p = page(); first = p._prodEnsureAssets('d1');
  p.asked[0].land(answer('expired')); await first; await settle();
  ok(p.asked.length === 1 && p.file().state === 'expired', 'an answer that knows every link, as an older function gives, is not asked for twice');

  p = page(); first = p._prodEnsureAssets('d1');
  p.asked[0].land(answer('checking')); await first; await settle();
  p.asked[1].land({ ok: false, error: 'asset_evidence_unavailable' }, 503); await settle();
  ok(p.file().url === 'https://file' && p.file().state === 'unavailable' && !p.file().http_status, 'a check that fails leaves the link, as Not checked, never as fine');

  p = page(); first = p._prodEnsureAssets('d1');
  p.asked[0].land({ ok: false, error: 'asset_scope_forbidden' }, 403); await first; await settle();
  ok(p.asked.length === 1 && !p.file().url && p._prodState.assets.get('d1').status === 'error', 'somebody who may not read these links gets none');

  p = page(); first = p._prodEnsureAssets('d1');
  p.asked[0].land(answer('checking')); await first; await settle();
  p._prodRefreshAssetsManual('d1');
  ok(p.asked[2].body.recheck === true && !('links_first' in p.asked[2].body), 'Check links again asks for a real look');
  p.asked[2].land(answer('available')); await settle();
  p.asked[1].land(answer('expired')); await settle();
  ok(p.file().state === 'available', 'and the older check that lands after it is refused');
  p._prodState.assets.get('d1').status = 'idle';
  p._prodEnsureAssets('d1');
  ok(!('links_first' in p.asked[3].body) && p.file().state === 'available', 'a task that shows its links keeps them and their state while it is read again');

  // The first live list lands between the two answers.
  p = page(); first = p._prodEnsureAssets('d1');
  p.asked[0].land(answer('checking')); await first; await settle();
  let on = p._prodReadsUnderWay();
  p._prodState.generationCarried = p._prodState.projectionGeneration++;
  p._prodInvalidateScopedReads(on); p._prodDropMovedReads(on);
  p._prodEnsureAssets('d1');
  p.asked[1].land(answer('available')); await settle();
  ok(p.asked.length === 2 && p.file().state === 'available', 'the first live list leaves the check alone');

  p = page(); first = p._prodEnsureAssets('d1');
  p.asked[0].land(answer('checking')); await first; await settle();
  p.issues.d1 = Object.assign({}, p.issues.d1, { project: 'two' });
  p.asked[1].land(answer('available')); await settle();
  ok(!p._prodAssetState('d1').assets.deliverable_file.url, 'a task that went to another client shows neither the link nor the check');

  p = page(); first = p._prodEnsureAssets('d1');
  p.asked[0].land(answer('checking')); await first; await settle();
  p._syncviewStaffVerificationEpoch = 2;
  p.asked[1].land(answer('available')); await settle();
  p._prodEnsureAssets('d1');
  ok(p.asked.length === 3, 'a check that no longer counts is asked for again at the next draw, so nothing says checking for ever');

  const panel = grab('_prodAssetsPanelHTML');
  ok(/: assetState === 'checking'[^\n]*\n\s*\? '<span class="prod-asset-state prod-asset-skeleton prod-asset-skeleton-pill" data-state="checking" role="img" aria-label="Checking this link">/.test(panel),
    'beside a link that is being checked there is a grey shape, not a word');
  console.log('\nprod-links-before-check: ' + passed + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });
