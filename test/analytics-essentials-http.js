'use strict';

// A failed database read must leave the last good analytics copy intact, and never
// reach for another source. Runs the actual readers and parsers, with the database
// reads answered locally and a fetch that fails the test if anything calls it.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { extractFunction } = require('./helpers/extract-function');

const source = fs.readFileSync(path.resolve(__dirname, '../src/index/040-shared-briefs.js.part'), 'utf8');
const names = ['parseCSV', '_clientsInfoPublicRows', '_blankAnalyticsRow', '_applyEssentialRows',
  '_applyEssentialTexts', 'fetchEssentials', '_syncviewClientEssentials'];
const code = names.map(name => (name === 'fetchEssentials' ? 'async ' : '') + extractFunction(source, name)).join('\n');
const CLIENT = 'Fixture Client';
const METRICS = 'client_name,date,ig_followers\n' + CLIENT + ',2026-10-02,100';
const DB_CLIENTS = [{ client_name: CLIENT }];
let checks = 0;
function check(label, fn) { fn(); checks++; console.log('ok ' + checks + ' - ' + label); }
function plain(value) { return JSON.parse(JSON.stringify(value)); }

function harness(opts = {}) {
  const saved = { metrics: 'last good metrics', clients: [{ client_name: 'Saved Client' }], at: 100 };
  let current = true;
  const writes = [], merges = [], fetches = [];
  const answers = { mirror: opts.mirror || null, staff: opts.staff || null };
  const ctx = {
    console: { log() {}, warn() {} },
    CLIENTS_INFO_FORBIDDEN_FIELDS: new Set(['client_review_token']),
    _analyticsLiveEssentials: false, _clientListRead: false, _analyticsAppliedFp: { ess: 'last good fingerprint' },
    allData: [{ client_name: CLIENT, date: '2026-10-01', ig_followers: '99' }],
    clientMap: { [CLIENT]: { client_name: CLIENT } },
    _clientEssentialsLoad: { promise: null, status: 'idle', run: null },
    _analyticsMirrorRead: async () => { if (opts.beforeAnswer) opts.beforeAnswer(h); return answers.mirror; },
    _analyticsStaffMirrorRead: async () => answers.staff,
    _analyticsNumbersUnused: async () => !!opts.unused,
    _analyticsCacheRead: () => (opts.noSaved ? null : plain(saved)),
    _analyticsFp: parts => JSON.stringify(parts), wlLearnClientIds() {},
    wlMergeClientsFromSheet: list => merges.push(plain(list)), svAreaApi: () => null,
    _calFollowClientId() {}, _sxrFollowClientId() {}, _tplFollowClientId() {},
    _syncviewClientEntryRunCurrent: () => current,
    _syncviewStaleClientEntryError: () => new Error('stale_client_entry'),
    _analyticsCacheWrite(partial) { writes.push(plain(partial)); Object.assign(saved, plain(partial)); },
    fetch(url) { fetches.push(url); throw new Error('no other source may be read'); },
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  const snapshot = () => plain({ data: ctx.allData, roster: ctx.clientMap, fresh: ctx._analyticsLiveEssentials,
    read: ctx._clientListRead, fingerprint: ctx._analyticsAppliedFp, saved });
  const h = { ctx, answers, writes, merges, fetches, snapshot, revoke() { current = false; } };
  return h;
}
const linkRows = () => ({ ess: { metrics: [{ client_name: CLIENT, date: '2026-10-02', ig_followers: '100' }], clients: plain(DB_CLIENTS) }, ext: null });

(async () => {
  const all = [];
  const make = opts => { const h = harness(opts); all.push(h); return h; };

  const staff = make({ staff: { metrics: METRICS, clients: DB_CLIENTS } });
  await staff.ctx.fetchEssentials();
  check('a good staff answer applies and is saved', () => {
    assert.strictEqual(staff.ctx._analyticsLiveEssentials, true);
    assert.strictEqual(staff.ctx._clientListRead, true);
    assert.strictEqual(staff.ctx.allData[0].ig_followers, '100');
    assert.deepStrictEqual(Object.keys(staff.ctx.clientMap), [CLIENT]);
    assert.deepStrictEqual(staff.writes, [{ metrics: METRICS, clients: DB_CLIENTS }]);
  });

  // Failed read, or a list that came without its numbers: the names serve the pickers, the numbers say so.
  for (const [label, opts, names] of [
    ['a failed staff read', {}, ['Saved Client']],
    ['a staff answer without numbers', { staff: { metrics: null, clients: DB_CLIENTS } }, [CLIENT]],
  ]) {
    const h = make(opts), before = h.snapshot();
    await assert.rejects(h.ctx.fetchEssentials(), /analytics_essentials_unavailable/);
    check(label + ' keeps the last good data, copy, freshness and fingerprint, and still names the clients', () => {
      assert.deepStrictEqual(h.snapshot(), before);
      assert.strictEqual(h.writes.length, 0);
      assert.deepStrictEqual(h.merges, [names]);
    });
  }

  const none = make({ noSaved: true }), noneBefore = none.snapshot();
  await assert.rejects(none.ctx.fetchEssentials(), /analytics_roster_unavailable/);
  check('no answer and no saved copy: refuses and changes nothing', () => {
    assert.deepStrictEqual(none.snapshot(), noneBefore);
    assert.strictEqual(none.writes.length + none.merges.length, 0);
  });

  const hidden = make({ unused: true, staff: { metrics: null, clients: DB_CLIENTS } });
  await hidden.ctx.fetchEssentials();
  check('Analytics hidden: the client list applies and is saved, without numbers', () => {
    assert.deepStrictEqual(Object.keys(hidden.ctx.clientMap), [CLIENT]);
    assert.deepStrictEqual(hidden.writes, [{ metrics: '', clients: DB_CLIENTS }]);
    assert.strictEqual(hidden.ctx._clientListRead, true);
  });
  const hiddenFail = make({ unused: true });
  await hiddenFail.ctx.fetchEssentials();
  check('Analytics hidden, read failed: the saved list shows, and is not called a fresh read', () => {
    assert.deepStrictEqual(Object.keys(hiddenFail.ctx.clientMap), ['Saved Client']);
    assert.strictEqual(hiddenFail.ctx._clientListRead, false);
  });

  const run = { slug: 'fixture-client', signal: new AbortController().signal };
  const link = make(), linkBefore = link.snapshot();
  await assert.rejects(link.ctx._syncviewClientEssentials(run), /analytics_essentials_unavailable/);
  check('a client link whose read failed says error and changes nothing', () => {
    assert.strictEqual(link.ctx._clientEssentialsLoad.status, 'error');
    assert.deepStrictEqual(link.snapshot(), linkBefore);
    assert.strictEqual(link.merges.length, 0, 'a client link never learns this browser\'s saved client list');
  });
  link.answers.mirror = linkRows();
  await link.ctx._syncviewClientEssentials(run);
  check('Retry on the same client run asks again and becomes ready; a client link saves nothing', () => {
    assert.strictEqual(link.ctx._clientEssentialsLoad.status, 'ready');
    assert.strictEqual(link.ctx._analyticsLiveEssentials, true);
    assert.strictEqual(link.ctx.allData[0].ig_followers, '100');
    assert.deepStrictEqual(Object.keys(link.ctx.clientMap), [CLIENT]);
    assert.strictEqual(link.writes.length, 0);
  });

  const revoked = make({ mirror: linkRows(), beforeAnswer: h => h.revoke() }), revokedBefore = revoked.snapshot();
  await assert.rejects(revoked.ctx._syncviewClientEssentials(run), /stale_client_entry/);
  check('an entry revoked while the answer arrives applies and saves nothing', () => {
    assert.deepStrictEqual(revoked.snapshot(), revokedBefore);
    assert.strictEqual(revoked.writes.length, 0);
    assert.strictEqual(revoked.ctx._clientEssentialsLoad.status, 'idle');
  });

  check('no path read any other source', () => {
    for (const h of all) assert.strictEqual(h.fetches.length, 0);
    assert(!/docs\.google\.com|gviz/.test(source), 'the fragment holds no Sheet address');
  });
  console.log('analytics-essentials-http: ' + checks + ' checks passed');
})().catch(err => { console.error(err); process.exitCode = 1; });
