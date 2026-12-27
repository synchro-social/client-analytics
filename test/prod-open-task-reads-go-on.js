'use strict';
/*
 * A task opened from a link asks for its files and its description ONCE (27 Dec 2026).
 *
 * The task is drawn before the list is here, and both are asked for then. The first live list used to throw the answers
 * away, so the grey boxes stayed until a second answer came. This runs the shipped functions over that moment: a read on
 * its way goes on, and is refused when its task went to another client, changed since, or is gone. Any later load throws
 * every read away as before.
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
const load = grab('_prodLoadData');
const swap = /const underWay = [\s\S]*?_prodInvalidateScopedReads\(underWay\);/.exec(load);
ok(swap && load.indexOf('_prodDropMovedReads(underWay);') > load.indexOf('_prodState.adapter = _prodAdapter('),
  'the reads are checked against the new list, after it is in place');

const OLD = '2026-01-01T00:00:00Z';
const task = more => Object.assign({ id: 'd1', project: 'one', team: 'video', batchId: 'b1', updatedRaw: OLD }, more);
function page(opts) {
  const o = opts || {};
  const answers = [];
  const box = {
    Date, Map, Set, Object, Number, String, Array, JSON, Promise, answers,
    PROD_TAIL_SKEW_MS: 30000, PROD_WRITE_EF_URL: 'x', CAL_SUPABASE_ANON_KEY: 'k', _syncviewStaffVerificationEpoch: 1,
    issues: { d1: task() }, batches: { b1: { id: 'b1', updated_at: OLD } },
    document: { getElementById: () => null },
    fetch: (url, req) => new Promise(done => answers.push({ action: JSON.parse(req.body).action,
      land: json => done({ ok: true, status: 200, json: async () => json }) })),
    _syncviewStaffIdentityForHeaders: () => ({ key: 'k' }), _syncviewStaffIdentitySignature: () => 's', _syncviewEfHeaders: h => h,
    _prodWriteTeam: t => t, _prodAssetDefaultEvidence: () => ({ deliverable_file: { url: '', state: 'checking' } }),
    _prodRefreshAssetSurfaces() {}, _prodLinkSeen() {}, _prodAssetReadErrorText: String, _prodRender() {}, _prodOpenRowId: () => 'd1',
    _prodDescriptionLanded() {}, _prodAdoptRow() {}, _prodInvalidateBatchDescriptionReads() {},
    _prodDescDraftHeld: () => null,
    _prodState: { projectionGeneration: 0, generationCarried: null, lastFullSyncAt: o.later ? 5 : 0, refreshing: true,
      assets: new Map(), assetRequestTokens: new Map(), descriptions: new Map(), descriptionRequestTokens: new Map(),
      batchFilesStatus: new Map(), linearRaw: new Map(), batches: [], gatewayReads: new Set() }
  };
  box._prodIssue = id => box.issues[id] || null;
  box._prodBatch = id => box.batches[id] || null;
  // The description's own store is not what is tested here: a plain one stands in for it.
  box._prodDescriptionState = id => {
    if (!box._prodState.descriptions.has(id)) box._prodState.descriptions.set(id, { status: 'idle', hasValue: false, refreshing: false });
    return box._prodState.descriptions.get(id);
  };
  box._prodAdoptDescriptionValue = (id, value) => Object.assign(box._prodState.descriptions.get(id), { value, hasValue: true, refreshing: false, status: 'ready' });
  vm.createContext(box);
  vm.runInContext(['_prodIssueScopeSignature', '_prodNextAssetRequestToken', '_prodAssetState', '_prodEnsureAssets',
    '_prodNextDescriptionRequestToken', '_prodDescriptionReread', '_prodEnsureDescription', '_prodInvalidateScopedReads',
    '_prodReadsUnderWay', '_prodDropMovedReads'].map(grab).join('\n')
    + '\nfunction firstList(change) {' + swap[0] + '\nchange(); _prodDropMovedReads(underWay); _prodState.lastFullSyncAt = 9; }', box);
  return box;
}
const files = { ok: true, complete: true, id: 'd1', client_slug: 'one', team: 'video', assets: [{ slot: 'deliverable_file', url: 'https://file', state: 'available' }] };
const words = { ok: true, complete: true, row: { id: 'd1', client_slug: 'one', team: 'video', brief: 'Words', updated_at: OLD } };
const settle = () => new Promise(r => setImmediate(r));
async function open(opts, change) {
  const p = page(opts);
  p._prodEnsureAssets('d1');
  p._prodEnsureDescription('d1');
  assert.strictEqual(p.answers.length, 2, 'the page asks for the files and the description');
  p.firstList(() => (change || (() => {}))(p));
  p._prodEnsureAssets('d1');           // the draw after the list
  p._prodEnsureDescription('d1');
  const asked = p.answers.length;
  p.answers[0].land(files); p.answers[1].land(words);
  await settle(); await settle(); await settle();
  const a = p._prodState.assets.get('d1'), d = p._prodState.descriptions.get('d1');
  return { asked, file: a && a.assets.deliverable_file.url, text: d && d.value, p };
}
(async () => {
  let r = await open();
  ok(r.asked === 2 && r.file === 'https://file' && r.text === 'Words', 'the first live list leaves both reads alone, and their answers are shown');
  ok(r.p._prodState.assets.get('d1').scopeSignature === r.p._prodIssueScopeSignature(task()), 'stamped with the client and team they are true for');

  r = await open({}, p => { p.issues.d1 = task({ project: 'two' }); });
  ok(r.asked === 4 && !r.file && !r.text, 'a task that went to another client: both are asked again, and the old answers are refused');
  r = await open({}, p => { p.issues.d1 = task({ team: 'graphics' }); });
  ok(r.asked === 4 && !r.file && !r.text, 'the same for another team');
  r = await open({}, p => { p.issues.d1 = task({ updatedRaw: new Date().toISOString() }); });
  ok(r.asked === 4 && !r.file && !r.text, 'a task that changed while it was read is read again');
  r = await open({}, p => { p.batches.b1 = { id: 'b1', updated_at: new Date().toISOString() }; });
  ok(r.asked === 4 && !r.file && !r.text, 'and so is one whose batch changed');
  r = await open({}, p => { delete p.issues.d1; });
  ok(!r.file && !r.text, 'a task that is gone takes no answer');

  r = await open({ later: true });
  ok(r.asked === 4 && !r.file && !r.text, 'every later load throws the reads away as before');

  const p = page();
  p._prodEnsureAssets('d1');
  p.firstList(() => {});
  p._prodInvalidateScopedReads();      // a Refresh right after
  p.answers[0].land(files);
  await settle(); await settle();
  ok(!(p._prodState.assets.get('d1') || { assets: { deliverable_file: {} } }).assets.deliverable_file.url, 'a Refresh pressed right after still refuses the old answer');
  console.log('\nprod-open-task-reads-go-on: ' + passed + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });
