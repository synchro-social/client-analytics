'use strict';
/*
 * A review board (Kasper's own, ?board=alfred, /rocio) asks for what it waits for while its page is still opening, and
 * asks only for its own cards.
 *
 * Sidney, 16 Dec 2026: "when I load the Kasper thing, it stays like this for a couple of seconds"; 21 Dec 2026: loading
 * and hard refresh "as fast as it can". Until 21 Dec the board waited for the client list, then read every live card of
 * every client (about 2,000 rows, 9 MB) and one trial list per client: 6 to 7 s before Kasper could press anything. Now
 * the <head> (005) asks for the board's own cards, the clients' names and every client's trial cards, and the app (330,
 * 189) takes those answers.
 *
 * Runs the shipped <head> block and the shipped readers together and pins:
 *   1. the app takes every early answer: opening a board sends no read of its own, on any of the three boards;
 *   2. what is asked: the board's own statuses on its own parts, however they are spelled, never an archived card;
 *   3. nothing is asked of the database before the staff check has passed, and nothing at all when it says no.
 *      trial-reels checks the staff key itself, so it is asked beside that check;
 *   4. an answer is used only for the same member and key and inside 15 s; each load gets its own copy of the rows, and
 *      a later load asks the server again;
 *   5. an early answer that failed is asked again the normal way, with the same address and body; an abort ends the wait;
 *   6. a page whose own client list is in asks for no names, unless a card is of a client that list does not have.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { extractFunction } = require('./helpers/extract-function');

const part = name => fs.readFileSync(path.join(__dirname, '../src/index', name), 'utf8');
const ROUTE = part('003-sv-route.html.part'), HEAD = part('005-head-boot.html.part');
const APP = ['100-onboarding-staff-controls.js.part', '120-calendar-flags-write-repair.js.part', '150-calendar-hydration-import.js.part', '189-trial-reels-card.js.part', '330-kasper-review-history.js.part'].map(part).join('\n');
let passed = 0;
const ok = (c, m) => { assert.ok(c, m); passed++; console.log('  ok  ' + m); };
const between = (src, from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); assert.ok(a >= 0 && b > a, 'not found: ' + from); return src.slice(a, b); };
const fn = name => (APP.includes('async function ' + name + '(') ? 'async ' : '') + extractFunction(APP, name);

const BOARD = between(ROUTE, 'window.__svRocioBoard = ', '} catch (e) {}');
const EARLY = between(HEAD, "if (target === 'kasper' && (de.classList.contains('sv-kboot')", "if ((target === 'calendar'");
const URL_BASE = 'https://uzltbbrjidmjwwfakwve.supabase.co';
const KEY = (APP.match(/const CAL_SUPABASE_ANON_KEY\s*=\s*'([^']+)'/) || [])[1];
ok((APP.match(/const CAL_SUPABASE_URL\s*=\s*'([^']+)'/) || [])[1] === URL_BASE && KEY, 'the app\'s own project and browser key');
const STAFF = { key: 'k1', role: 'admin', member: { id: 'm1', name: 'Staff One' } };
const row = id => ({ id, client: 'c-one', video_status: 'Kasper Approval' });

/* One opening of a board: the <head> block, then the app's own load, against one pretend server. */
function open(search, o) {
  o = Object.assign({ verify: true, staff: STAFF, now: 0 }, o);
  const asked = [];   // every request, in order: { by, kind, url, headers, body }
  let phase = 'head', clock = 1000000;
  const kindOf = url => url.includes('/functions/v1/trial-reels') ? 'trials' : url.includes('/clients?') ? 'clients' : 'cards';
  const answer = { cards: [row('a'), row('b')].concat(o.newClient ? { ...row('n'), client: 'c-new' } : []), clients: [{ slug: 'c-one', display_name: 'C One' }, { slug: 'c-new', display_name: 'C New' }], trials: { ok: true, all: true, clients: { 'c-one': { cards: {} } } } };
  const fetch = async (url, init) => {
    const kind = kindOf(url);
    asked.push({ by: phase, kind, url, headers: init.headers, body: init.body || '' });
    if (init.signal && init.signal.aborted) throw new DOMException('Aborted', 'AbortError');
    if (phase === 'head' && o.failEarly && o.failEarly.includes(kind)) return { ok: false, status: 503, headers: { get: () => null }, json: async () => ({}), text: async () => '' };
    if (phase === 'head' && o.hangEarly === kind) return new Promise(() => {});
    if (o.slow && o.slow[kind]) await new Promise(r => setTimeout(r, o.slow[kind]));
    return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(answer[kind])), text: async () => JSON.stringify(answer[kind]) };
  };
  let verified;
  const verify = new Promise(r => { verified = r; });
  const window = { fetch: true };
  const world = { window, location: { search, pathname: '/kasper' }, document: { documentElement: { classList: { add() {} } } },
    de: { classList: { contains: () => o.curtain !== false } }, target: 'kasper', localStorage: { getItem: () => JSON.stringify(o.staff) }, fetch,
    Date: { now: () => clock, parse: Date.parse }, JSON, String, Array, Object, Promise, Error, Set, Map, Number, Math, DOMException, AbortController, encodeURIComponent, isFinite, structuredClone, setTimeout, clearTimeout, console };
  vm.createContext(world);
  vm.runInContext(BOARD, world);
  if (o.verify !== 'missing') window.__svEarlyKeyVerify = { response: verify };
  vm.runInContext(EARLY, world);
  const asksBeforeCheck = asked.map(a => a.kind);
  verified({ ok: o.verify !== 'http', clone: () => ({ json: async () => ({ ok: o.verify === true }) }) });
  vm.runInContext(`
    const CAL_SUPABASE_URL = '${URL_BASE}', CAL_SUPABASE_ANON_KEY = '${KEY}', CAL_SUPABASE_PAGE = 1000, _isClientLink = false;
    const TRIAL_REELS_EF_URL = CAL_SUPABASE_URL + '/functions/v1/trial-reels', TRL_RETRIES = 2, TRL_RETRY_MS = 1, TRL_RETRY_MAX_MS = 4, TRL_LIST_TTL_MS = 30000, TRL_FAIL_COOL_MS = 10000, TRL_BATCH_MAX = 30;
    let _kasperLateTrials = null;
    const _kasperLoadReview = () => { __again.push(this.load()); };
    const KASPER_TRIAL_WAIT_MS = __trialWait, KASPER_READ_LIMIT_MS = 30000, KASPER_ROSTER_WAIT_MS = 60, WL_CLIENT_CANONICAL = new Map([['c-one', 'C One']]), WL_CLIENT_NAMES = ['C One'];
    let _kasperLoadGen = 1, _trlBatch = '', _trlWroteAt = {}, _trlPending = {}, calState = {};
    const _trlCards = {}, _kasperPaints = [];
    const _syncviewStaffIdentityForHeaders = () => __staff, _calTakeEarlyPostsPage = () => null, _msgInboxLive = () => true, wlRosterIsReady = () => __listIn;
    const wlRosterReady = () => (__listIn ? Promise.resolve() : __listComes ? __listComes(() => WL_CLIENT_CANONICAL.set('c-new', 'C New')) : new Promise(() => {}));
    const svRsFlagsReady = async () => {}, svTrialWaitingCards = () => __waiting, _trlListen = () => {}, _trlKindsNote = () => false, _trlNotesChanged = () => {}, _trlSlug = s => String(s || ''), svTrialVersionsV2On = () => true, svTrialReelsOn = () => true, svTrialReelsAny = () => true;
    const _writeUiRecordFailure = () => {}, _kasperCutRows = (rows, names) => ({ rows, names, queue: [], unknown: false }), _kedRestIn = async () => [], wlNormalizeClient = name => String(name).toLowerCase().replace(' ', '-');
    const _svReadWithRetry = async read => { try { return await read(); } catch (e) { if (e.name === 'AbortError') throw e; return read(); } };
    ${between(APP, 'const TRL_ALL_READ', 'let _trlAll ')}
    const _calSaveSignal = () => undefined;
    ${between(APP, 'const TRL_READS', '// A trial write on its way')}
    let _trlAll = null, _trlAllFailedAt = 0;
    ${between(APP, 'const _trlEntry = ', ';')};
    ${['_syncviewEfHeaders', '_trlRead', '_trlSignedIn', '_trlDue', '_trlLoad', '_trlLoadMany', '_trlAllNow', '_trlTakeEarlyList', '_trlAskAll', 'svTrialPrimeAll',
      '_calTakeEarlyAllPage', '_calSupabaseFetchAllRows', '_kasperReadClients', '_kasperClientNames', '_kasperFetchAllRelevantPosts'].map(fn).join('\n')}
    this.load = () => _kasperFetchAllRelevantPosts(() => { _kasperPaints.push(1); });
    this.read = _calSupabaseFetchAllRows; this.lists = _trlCards; this.takeTrials = _trlTakeEarlyList;`, Object.assign(world, { __staff: 'as' in o ? o.as : o.staff, __waiting: [], __listIn: !!o.listIn, __listComes: o.listComes, __trialWait: o.trialWait || 4000, __again: [] }));
  // The app's `n` overlapping loads, once the head's questions are out.
  const load = async (n = 1) => { await settle(); phase = 'app'; clock += o.now; return Promise.all(Array.from({ length: n }, () => world.load())); };
  return { asksBeforeCheck, load, world, early: () => asked.filter(a => a.by === 'head'), own: () => asked.filter(a => a.by === 'app') };
}
const settle = () => new Promise(r => setTimeout(r, 5));
const kinds = list => list.map(a => a.kind).sort().join();

(async () => {
  // 1 + 2. Each board: the head asks, the app takes.
  const wants = {
    '': ['video_status', 'graphic_status', 'caption_status', 'title_status', 'status'].flatMap(p => [p + '.ilike.*Kasper%20Approval*', p + '.ilike.*Tweaks%20Needed*']),
    '?board=alfred': ['video_status', 'graphic_status', 'caption_status', 'title_status', 'status'].map(p => p + '.ilike.*Alfred%20Review*'),
    '?board=rocio': ['graphic_status.ilike.*Rocio%20Approval*', 'status.ilike.*Rocio%20Approval*'],
  };
  for (const [search, where] of Object.entries(wants)) {
    const name = search || 'Kasper\'s own board', b = open(search);
    const [got] = await b.load();
    const cards = b.early().find(a => a.kind === 'cards');
    ok(cards.url === URL_BASE + '/rest/v1/calendar_posts?select=*&or=(status.is.null,status.neq.Archived)&or=(' + where.join(',') + ')&order=id.asc,client.asc&limit=1000', name + ': the head asks for that board\'s own cards');
    ok(b.own().length === 0 && got.rows.length === 2 && got.names.get('c-one') === 'C One', name + ': the app takes every early answer and asks for nothing itself');
    ok(kinds(b.early()) === (search === '?board=rocio' ? 'cards,clients' : 'cards,clients,trials'), name + ': the early questions are ' + kinds(b.early()));
  }
  {
    const has = (search, card) => open(search).world.window.__svQueueHas(card);
    ok(has('', { caption_status: 'For Kasper approval' }) && has('', { title_status: 'Tweaks Needed' }) && has('', { status: 'Kasper Approval' }) && !has('', { video_status: 'Client Approval', graphic_status: null }),
      'the same question about one card (a change heard live): any part, any spelling; a card nobody waits on is not his');
    ok(has('?board=rocio', { graphic_status: 'Rocio Approval' }) && !has('?board=rocio', { video_status: 'Rocio Approval' }), 'and on Rocio\'s board only the graphic counts');
  }
  // The same page without the curtain (a first visit to a side board) still starts early; a plain first visit does not.
  ok(open('?board=rocio', { curtain: false }).asksBeforeCheck && open('', { curtain: false }).early().length === 0, 'a browser that never opened Kasper\'s tab sends nothing early');
  {
    const b = open('?board=rocio', { curtain: false }); await settle();
    ok(kinds(b.early()) === 'cards,clients', 'a side board starts early on any browser');
  }

  // 3. The staff check.
  {
    const b = open('');
    ok(b.asksBeforeCheck.join() === 'trials', 'before the staff check has answered only trial-reels is asked, which checks the key itself');
    const t = b.early()[0];
    ok(t.headers['X-Syncview-Key'] === 'k1' && t.headers['X-Syncview-Actor'] === 'Staff One' && t.headers['X-Syncview-Role'] === 'admin', 'and it carries the staff key, name and role');
  }
  for (const verify of [false, 'http', 'missing']) {
    const b = open('', { verify, as: null });
    await settle();
    ok(kinds(b.early()) === 'trials', 'a staff check that ' + ({ false: 'says no', http: 'fails', missing: 'was never sent' })[verify] + ' reads no card and no client');
    ok(b.world.takeTrials() === null, 'and the trial answer is not handed over');
  }

  // 4. Whose answer, and for how long.
  for (const [what, o] of Object.entries({ 'another member': { as: { key: 'k1', role: 'admin', member: { id: 'm2', name: 'Staff Two' } } }, 'another key': { as: { key: 'k2', role: 'admin', member: STAFF.member } }, 'an answer older than 15 s': { now: 16000 } })) {
    const b = open('', o);
    await b.load();
    ok(kinds(b.own()) === 'cards,clients,trials', what + ': nothing early is used, the app asks for all three itself');
    if (what === 'an answer older than 15 s') {
      for (const own of b.own()) {
        const early = b.early().find(a => a.kind === own.kind);
        ok(own.url === early.url && own.body === early.body && JSON.stringify(Object.entries(own.headers).sort()) === JSON.stringify(Object.entries(early.headers).sort()), 'the app\'s own ' + own.kind + ' request is the head\'s, address, headers and body');
      }
    }
  }
  {
    const b = open('');
    const [one, two] = await b.load(2);
    ok(b.own().length === 0 && one.rows[0] !== two.rows[0] && one.rows.length === two.rows.length, 'two loads that overlap both take the early cards, each its own copy (a load changes its rows)');
    await b.load();
    ok(kinds(b.own()) === 'cards,clients,trials', 'a later load asks the server again for everything, the trial versions too (it runs because something changed)');
  }
  {
    // Trial versions that come in after the cards were drawn without them: the load they start takes that same answer. Asking
    // again each time would never end while the function is slow.
    const b = open('', { slow: { trials: 250 }, trialWait: 20 });
    const [first] = await b.load();
    await new Promise(r => setTimeout(r, 300));
    const [second] = await Promise.all(b.world.__again);
    ok(first.trialsPending && b.world.__again.length === 1 && second.trialsPending === false && !b.own().some(a => a.kind === 'trials'), 'a late trial answer serves the load it starts, and is not asked for again');
  }

  // 5. Failed and lost answers.
  {
    const b = open('', { failEarly: ['cards', 'clients', 'trials'] });
    const [got] = await b.load();
    ok(kinds(b.own()) === 'cards,clients,trials' && got.rows.length === 2 && got.trialsPending === false && got.trialsLost === false, 'early answers that failed are asked again, and the board is complete');
  }
  {
    const b = open('', { hangEarly: 'cards' });
    await settle();
    const stop = new AbortController(); setTimeout(() => stop.abort(), 20);
    const err = await b.world.read(b.early().find(a => a.kind === 'cards').url.split('&order=')[0], stop.signal).catch(e => e);
    ok(err.name === 'AbortError', 'an abort ends the wait on an early answer that never comes');
  }

  // 6. The page's own client list is in, and may be this browser's copy from before a client was added.
  {
    const later = async o => { const b = open('', { listIn: true, now: 16000, ...o }); const [got] = await b.load(); return { names: got.names, asked: kinds(b.own()) }; };
    ok((await later()).asked === 'cards,trials', 'a client list that knows every card\'s client is enough');
    const added = await later({ newClient: true });
    ok(added.asked === 'cards,clients,trials' && added.names.get('c-new') === 'C New', 'a card of a client it does not have: that client is looked up, not left off the board');
  }

  // 7. The early question about the clients never comes back, and a card is of a client the page does not know yet.
  {
    const stuck = async o => {
      const began = Date.now(), never = new Promise((_, no) => setTimeout(() => no(new Error('the board was never drawn')), 2000));
      const [got] = await Promise.race([open('', { hangEarly: 'clients', newClient: true, ...o }).load(), never]);
      return { names: got.names, ms: Date.now() - began };
    };
    const list = await stuck({ listComes: async fill => { await settle(); fill(); } });
    ok(list.names.get('c-new') === 'C New' && list.ms < 60, 'the page\'s own client list ends that wait as soon as it knows everyone');
    const none = await stuck({});
    ok(none.names.size === 1 && none.names.has('c-one'), 'with no list at all the board is still drawn, after a limit');
  }
  console.log('\nkasper-early-read: ' + passed + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });
