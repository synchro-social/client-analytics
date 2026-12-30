// Staff entry gate seed for headless harnesses.
//
// SyncView's staff entry used to be one shared password, and every harness got
// past it with `localStorage.syncview_auth_v1 = 'ok'`. That password is gone
// (2026-09-10): entry is now the same roster-name + personal role key that
// already gated every capability, and a saved identity only opens the door
// once the key-verify Edge Function confirms it.
//
// A public repo cannot carry a real role key, so harnesses seed a stub
// identity and fulfil key-verify locally.
//
// BE PRECISE ABOUT WHAT THAT GRANTS. An earlier version of this comment said
// it grants "the app shell and nothing more", the way the shared password did.
// That was wrong, and Codex caught it reviewing #1385. A fulfilled key-verify
// makes _syncviewStaffIdentityValid() true, so _syncviewStaffCan() opens every
// BROWSER-side capability of the seeded role: client credentials, review
// links, intake, onboarding, hiring, PTO administration. This seed is an admin
// by default, so a suite using it sees all of them.
//
// This helper does not isolate transport or prevent writes. Staff endpoints
// that validate the stub key should refuse it, but the intentionally tokenless
// Calendar/Samples writers do not provide that protection. Each isolated suite
// must independently refuse or mock external mutations. Seed a narrower role
// than admin when a suite does not need one.
//
// Probes that need verified state keep doing what they already did (seed their
// own identity, then call _syncviewAcceptStaffVerification() in-page).
const STAFF_GATE_MEMBER = { id: 'qa_staff', name: 'QA Staff', role: 'admin', team: null };
const STAFF_GATE_KEY = 'qa-staff-gate-key';

// WHICH HELPER: a suite that already mocks key-verify wants `seedStaffIdentity`
// instead — it seeds the stored identity only and lets that suite's own mock
// answer the boot verification with its own member. Suites that manage their
// own identity outright (`b4-staff-login`, the PTO harnesses) need neither.

// Serialized so it can also be dropped into a storageState fixture.
function staffGateIdentityJson() {
  return JSON.stringify({
    key: STAFF_GATE_KEY,
    role: STAFF_GATE_MEMBER.role,
    member: STAFF_GATE_MEMBER,
    verified_at: new Date().toISOString()
  });
}

// Runs in the page before any app script. Must never throw: index.html's boot
// gate is asserted to boot clean with no console error.
function staffGateInit(payload) {
  try {
    localStorage.setItem('syncview_staff_identity_v1', payload);
    localStorage.removeItem('syncview_auth_v1');
  } catch (e) {}
}

// For suites that already mock key-verify: seed ONLY the stored identity, so
// their own mock answers the boot verification. `member` defaults to the stub
// above; pass the member that suite's mock returns so the two agree.
async function seedStaffIdentity(target, member, key) {
  const row = member || STAFF_GATE_MEMBER;
  if (!key || isFakeStaffKey(key)) await refuseStubKeyProductionWrite(target);
  await target.addInitScript(payload => {
    try {
      localStorage.setItem('syncview_staff_identity_v1', payload);
      localStorage.removeItem('syncview_auth_v1');
    } catch (e) {}
  }, JSON.stringify({
    key: key || STAFF_GATE_KEY,
    role: row.role,
    member: row,
    verified_at: new Date().toISOString()
  }));
}

// Re-creates the posture that suites predating the entry gate were written
// against: the app BOOTS, but nothing is verified. It matters for the ?prod=1
// preview lanes. Before the gate they ran with no identity at all, so the app
// never attempted a staff-gated call. Seed a verified admin instead and it does
// attempt them -- with a stub key the real backend rejects, which is a 401 and a
// console error on every one, plus read-shaped POSTs those suites never expected
// to see. Dropping the verification the instant the gate lifts keeps the door
// satisfied and leaves the app in the state those assertions describe.
//
// It wraps _syncviewAcceptStaffVerification, which the app calls at the end of a
// successful verification: the gate lifts, then this drops the flag again. The
// identity stays stored, so nothing purges and no gate returns (that is
// _syncviewStaffIdentityClear); only _syncviewStaffIdentityValid() goes false.
// init()'s own await already holds the verified identity by then, so boot
// proceeds and the anon reads still run.
async function dropVerificationAfterBoot(target) {
  await target.addInitScript(() => {
    // The <head> boot script starts key-verify while the document parses and
    // the app takes that answer as soon as init() runs, which can land before
    // the 5 ms poll below has wrapped anything. These suites want the old
    // posture (verification dropped the instant the gate lifts), so switch the
    // early start off for them: the app then verifies after the parse, over a
    // round trip, exactly as the poll expects. It never sees an early answer.
    try {
      Object.defineProperty(window, '__svEarlyKeyVerify', { configurable: true, get() { return null; }, set() {} });
    } catch (e) {}
    // Poll: the app declares this function partway through a multi-megabyte
    // script, and an init script runs before any of it. The gate lift waits on a
    // network round trip, so this wins the race by a wide margin.
    const timer = setInterval(() => {
      if (typeof window._syncviewAcceptStaffVerification !== 'function') return;
      clearInterval(timer);
      const real = window._syncviewAcceptStaffVerification;
      window._syncviewAcceptStaffVerification = function () {
        const result = real.apply(this, arguments);
        try { window._syncviewInvalidateStaffVerification(); } catch (e) {}
        return result;
      };
    }, 5);
    setTimeout(() => clearInterval(timer), 30000);
  });
}

// `target` is a Playwright BrowserContext or Page.
//
// The verifier is answered with a ROUTE, not by patching window.fetch in the
// page. An in-page patch shadows a Playwright route for the same URL (it broke
// `pto-ui-polish`, whose own key-verify mock then never fired), and it is a
// mutation of the page under test that every suite would have to reason about.
// Two consequences of using a route, both about ORDER: Playwright tries the
// most recently registered route first, so call this BEFORE a specific
// key-verify mock you want to win, and AFTER any catch-all `route('**/*')`
// that would otherwise swallow it.
// The stub key is not a real key, so every production-write call carrying it
// is refused by the live function with invalid_staff_key, and every refusal is
// a row in write_refusal_diagnostics.receipts_v1. The ?prod=1 preview reads
// labels per card, so one headless boot left ~80 rows and CI left ~3,000 a day,
// burying the refusals real people hit. Answer those calls here with the same
// refusal the live function gives, so no suite sees a different outcome and the
// log keeps only real traffic. Only the stub key is matched: any other request
// falls through to the suite's own mock, or to the network as before.
// 2026-09-25 triage: a few rows a day still carried OTHER invented keys
// (suites and probes that seed their own identity). A public repo cannot hold
// a real role key, so every key a harness invents is fake; match the shapes
// they use rather than one literal. A real key never looks like these.
const FAKE_STAFF_KEY = /^(?:qa|probe|synthetic|dummy|gate|invalid|fixture|test|browser-staff|smm|staff|new)(?:[-_].*)?-key$|^qa-staff-gate-key$/;
function isFakeStaffKey(key) {
  return key === STAFF_GATE_KEY || FAKE_STAFF_KEY.test(String(key || ''));
}
function isStubKeyProductionWrite(request) {
  const headers = request.headers();
  return request.method() === 'POST' && isFakeStaffKey(headers['x-syncview-key']);
}

// A suite that mocks production-write itself (qa/native_work_item_fixture.js
// stubNativeGateway) marks its context here, and the refusal below then steps
// aside for it whatever order the two routes were registered in. Order alone
// was not enough: Playwright tries the NEWEST route first, and #1644 made
// seedVerifiedProbeStaff register this refusal AFTER every probe's gateway
// stub, so from 2026-09-25 the refusal answered first and the Calendar nightly
// lost every native status and note write (OPEN_REPAIRS 373).
const PRODUCTION_WRITE_MOCKED = new WeakSet();
function markProductionWriteMocked(context) {
  if (context) PRODUCTION_WRITE_MOCKED.add(context);
}
function ownerContext(target) {
  return target && typeof target.context === 'function' ? target.context() : target;
}

async function refuseStubKeyProductionWrite(target) {
  const owner = ownerContext(target);
  await target.route('**/functions/v1/production-write', route => {
    const request = route.request();
    if (PRODUCTION_WRITE_MOCKED.has(owner)) return route.fallback();
    if (!isStubKeyProductionWrite(request)) return route.fallback();
    return route.fulfill({
      status: 401,
      contentType: 'application/json',
      headers: {
        'access-control-allow-origin': request.headers().origin || '*',
        'access-control-expose-headers': 'x-write-diagnostic-status',
        'x-write-diagnostic-status': 'headless-stub'
      },
      body: JSON.stringify({ ok: false, error: 'invalid_staff_key' })
    });
  });
}

// Same reason, a second service. A verified staff page asks the analytics-read
// Edge Function for its client list and numbers, and since 2026-12-30 that is
// the only place they come from (the page no longer reads the main Sheet). A
// stub key can never read the live function, so the harness answers in the
// function's own shape: the one test client, no numbers, no videos. Every key is
// answered, since no harness key is real; a suite that tests this read itself
// passes { keepAnalyticsRead: true } so its own mock answers, and one that needs
// its own invented clients passes { analyticsClients: [{ slug, name }] }.
const { TEST_CLIENT, normalizeClient } = require('./test-client-entry');
const ANALYTICS_TEST_CLIENTS = [TEST_CLIENT];
function analyticsReadAnswer(body, clients) {
  const list = (clients || ANALYTICS_TEST_CLIENTS).map(c => ({ slug: c.slug, display_name: c.name, extra: c.extra || {} }));
  if (body && body.scope === 'overview') return { ok: true, principal: 'staff', scope: 'overview', latest_metrics_date: null, receipts: {},
    data: { metrics: { columns: ['date', 'client_name'], rows: [] }, client_profiles: list } };
  if (body && body.scope === 'extras') return { ok: true, principal: 'staff', scope: 'extras', receipts: {},
    data: { top_videos: { columns: ['scraped_date', 'client_name'], rows: [] }, market_research_briefs: [], content_summaries: [] } };
  const own = body && !body.action && list.find(c => c.slug === body.slug);
  if (own) return { ok: true, slug: own.slug, principal: 'client', receipts: {},
    data: { metrics: [], top_videos: [], market_research_briefs: [], content_summaries: [], client_profile: own } };
  return { ok: false, error: 'invalid_staff_key' };
}
// For a suite that answers every address itself and keeps its clients, with their posting accounts, as a small table
// (a heading line, then one line per client): the same clients as this function's answer.
function tableLines(table) {
  return String(table).trim().split(/\r?\n/).map(line => (line.match(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g) || [])
    .map(cell => cell.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"')));
}
function clientsFromTable(table) {
  const lines = tableLines(table);
  return lines.slice(1).map(cells => {
    const extra = {};
    lines[0].forEach((key, i) => { if (key && key !== 'client_name') extra[key] = cells[i] || ''; });
    const name = cells[lines[0].indexOf('client_name')];
    return { slug: normalizeClient(name), name, extra };
  });
}
function analyticsReplyFromTable(request, table, headers) {
  return { status: 200, contentType: 'application/json', headers: headers || { 'access-control-allow-origin': '*' },
    body: JSON.stringify(analyticsReadAnswer(request.postDataJSON(), clientsFromTable(table))) };
}
async function answerStubKeyAnalyticsRead(target, clients) {
  await target.route('**/functions/v1/analytics-read', route => {
    const request = route.request();
    // The key rides in a custom header, so the browser sends a CORS preflight
    // first; it carries no key to match on. Answer it here too, or it reaches
    // the live function and a network blip there fails the harness anyway.
    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: {
        'access-control-allow-origin': request.headers().origin || '*',
        'access-control-allow-methods': 'POST, OPTIONS',
        'access-control-allow-headers': request.headers()['access-control-request-headers'] || '*',
      }, body: '' });
    }
    // Any key: a public repo holds no real key, and suites forge their own
    // mid-run (prod-structure-subset uses 'structure-fixture-key', which the
    // FAKE_STAFF_KEY shapes do not cover), so no harness read can succeed live.
    if (request.method() !== 'POST') return route.fallback();
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': request.headers().origin || '*' },
      body: JSON.stringify(analyticsReadAnswer(request.postDataJSON(), clients))
    });
  });
}

// LIVE-BACKEND HARNESSES ONLY (opt in: seedStaffGate(ctx, { answerStaffReads: true })).
// A staff page reads a handful of staff-only functions on boot and on Kasper.
// The live functions refuse a stub key with 401, and the app answers a 401 the
// way it must for a real person: it signs the page out
// (_syncviewStaffIdentityClear). Since Kasper became admin-only (#1672,
// 2026-09-26) a signed-out page is also moved off Kasper to Home, so from
// 2026-09-27 every Kasper verb in the Samples nightly found no card, and the
// Calendar nightly's Kasper probes lost their verified identity mid-run
// (OPEN_REPAIRS 373). Measured 2026-10-08: these six are every 401 a stub-key
// staff or Kasper page draws. Each is answered here as refused but NOT 401, the
// way answerStubKeyAnalyticsRead does, so the page stays signed in and the
// suite exercises what a real reviewer does. Only these names and only an
// invented key: the ungated writers (calendar-upsert, sample-review-upsert)
// and every real key go to the network as before. Offline suites keep the
// live-shaped 401, so this is not on by default.
const STAFF_READ_FUNCTIONS = ['pto', 'filming-plans', 'onboarding-full', 'smm-weekly-reports', 'brain', 'thumbnail-revision-read'];
const STAFF_READ_PATH = new RegExp('/functions/v1/(?:' + STAFF_READ_FUNCTIONS.join('|') + ')(?:[/?]|$)');
async function answerStubKeyStaffReads(target) {
  await target.route(url => STAFF_READ_PATH.test(url.toString()), route => {
    const request = route.request();
    if (request.method() === 'OPTIONS' || !isFakeStaffKey(request.headers()['x-syncview-key'])) return route.fallback();
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: {
        'access-control-allow-origin': request.headers().origin || '*',
        'access-control-expose-headers': 'x-write-diagnostic-status',
        'x-write-diagnostic-status': 'headless-stub',
        'cache-control': 'no-store'
      },
      body: JSON.stringify({ ok: false, error: 'invalid_staff_key' })
    });
  });
}

// Trial reels, a third service (session Trialchange, 2026-11-02). Since trial_reels_pages went to {"all": true}
// (2 Nov 00:49 UTC), a verified staff page asks the trial-reels function for every client's versions (the Calendar,
// Kasper's queue, Today, Production's video sub-issues), sending the page's staff key. The live function refuses an
// invented key with 401, and the gate seed makes every harness page "verified", so the guard in the app (OPEN_REPAIRS
// 630: no read without a verified key) cannot tell: Calendar E2E (nightly) sent 1,110 of these 401s between 08:03 and
// 08:27 UTC on 2 Nov, one per client per staff page load. A harness key can never read trial reels, so its READS are
// answered here with an empty, valid answer (no trial cards; the card's switch off), which the page draws as Trial
// reels off. Only a POST with an invented key and a read action (list, list_many, read) is answered: a write, any
// other key, a client link's review token and the preflight go on exactly as before, and a suite that mocks
// trial-reels itself (registered after the seed) still answers first.
const TRIAL_REELS_READ_ACTIONS = { list: { cards: {} }, list_many: { clients: {} }, read: { enabled: false } };
async function answerStubKeyTrialReelsReads(target) {
  await target.route('**/functions/v1/trial-reels', route => {
    const request = route.request();
    if (request.method() !== 'POST' || !isFakeStaffKey(request.headers()['x-syncview-key'])) return route.fallback();
    let body = null;
    try { body = JSON.parse(request.postData() || 'null'); } catch (e) { body = null; }
    const answer = body && typeof body === 'object' && Object.prototype.hasOwnProperty.call(TRIAL_REELS_READ_ACTIONS, body.action)
      ? TRIAL_REELS_READ_ACTIONS[body.action] : null;
    if (!answer) return route.fallback();
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': request.headers().origin || '*', 'cache-control': 'no-store' },
      body: JSON.stringify(Object.assign({ ok: true }, answer))
    });
  });
}

async function seedStaffGate(target, options) {
  await target.addInitScript(staffGateInit, staffGateIdentityJson());
  if (options && options.dropVerificationAfterBoot) await dropVerificationAfterBoot(target);
  await refuseStubKeyProductionWrite(target);
  await answerStubKeyTrialReelsReads(target);
  if (options && options.answerStaffReads) await answerStubKeyStaffReads(target);
  if (!(options && options.keepAnalyticsRead)) {
    await answerStubKeyAnalyticsRead(target, options && options.analyticsClients);
  }
  await target.route('**/functions/v1/key-verify', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ ok: true, role: STAFF_GATE_MEMBER.role, member: STAFF_GATE_MEMBER })
  }));
  // Card saves on a client switched to calendar-card-write carry the runner's
  // real staff key, as a signed-in staff tab's would (OPEN_REPAIRS 430).
  await signCalendarCardWrites(target);
}

// SIGN THE HARNESS'S CARD SAVES WITH THE REAL STAFF KEY (2026-10-17, OPEN_REPAIRS 430).
//
// A staff Calendar save for a client on `calendar_card_write_clients` goes to
// the calendar-card-write Edge Function, which accepts only a configured staff
// role key (a real person's signed-in key). The test client joined that switch
// on 2026-10-16, and from then every harness card save carried the invented
// key this file seeds and was refused 401, where the old calendar-upsert path
// had ignored the key. A real staff tab holds a real key; this gives the
// harness tab the runner's real key (SYNCVIEW_STAFF_KEY, the SMM or admin role
// key the nightlies already carry) on that one function, the way dawn-check
// swaps it for its read-only pages. Only an invented key is replaced: a request
// that already carries a real key, or a client link's review token, is left
// exactly as sent. With no key in the environment nothing changes, so the
// save is refused as before and the probe says so; nothing is loosened on the
// server side.
// Only this exact address gets the key: a page posting to any other host with
// the same path must never be handed the runner's real credential.
const CALENDAR_CARD_WRITE_URL = 'https://uzltbbrjidmjwwfakwve.supabase.co/functions/v1/calendar-card-write';
async function signCalendarCardWrites(target, staffKey) {
  const key = String(staffKey === undefined ? (process.env.SYNCVIEW_STAFF_KEY || '') : staffKey).trim();
  if (!key || isFakeStaffKey(key)) return false;
  await target.route(url => url.origin + url.pathname === CALENDAR_CARD_WRITE_URL, route => {
    const request = route.request();
    const headers = request.headers();
    if (request.method() !== 'POST' || !isFakeStaffKey(headers['x-syncview-key'])) return route.fallback();
    return route.fallback({ headers: Object.assign({}, headers, { 'x-syncview-key': key }) });
  });
  return true;
}

module.exports = { seedStaffGate, signCalendarCardWrites, refuseStubKeyProductionWrite, answerStubKeyTrialReelsReads, markProductionWriteMocked, answerStubKeyStaffReads, STAFF_READ_FUNCTIONS, answerStubKeyAnalyticsRead, analyticsReadAnswer, analyticsReplyFromTable, clientsFromTable, tableLines, isStubKeyProductionWrite, isFakeStaffKey, seedStaffIdentity, dropVerificationAfterBoot, staffGateIdentityJson, STAFF_GATE_KEY, STAFF_GATE_MEMBER };
