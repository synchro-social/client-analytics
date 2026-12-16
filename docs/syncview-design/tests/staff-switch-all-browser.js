'use strict';

/*
 * EVERY STAFF SWITCH TAKES { "all": true } (session Allstaff, 2026-10-27).
 *
 * The owner turned five staff features on for everybody; their switches only took a list of staff ids, so a person
 * who joined later was left out. Every { "staff": [...] } switch read in src/index/188-review-stage-switch.js.part now
 * also takes { "all": true }, through one helper (_rsStaffSwitch / _rsStaffOn), the form workload_calm_staff has had
 * since 2026-10-20.
 *
 * Part 1 runs 188's own parsing and decision code (cut out of the fragment) against stubs, for each of the nine staff
 * switches: all:true is on for a staff member in no list, off on the client link and off before the server has said
 * who is signed in; the list form behaves as before (id or full name, an unlisted person off, never the client link);
 * a missing or malformed row is off; and the Kasper fast-boot hint carries "all" for staff only.
 * Part 2 boots the real page (offline harness, fictional data): with every switch at { "all": true } and nobody
 * listed, each reader answers yes on a staff page and no on a client link; a list naming someone else, and malformed
 * rows, answer no; a list naming the signed-in member answers yes.
 *
 * Fails on the code before this change (none of the five took "all", and the helper did not exist).
 *
 * PERMANENT (session Permafive, 2026-10-29): the five staff features the owner turned on for everybody (the unread
 * badges, caption history, the thumbnail title buttons, the phone polish, Frame.io comments in Notes) no longer read
 * a row at all. For them both parts now check the opposite of a switch: on for a signed-in staff member whatever their
 * old row says (missing, malformed, { "all": false }, a list naming someone else, or before the switches are read),
 * and still never on the client link or before the server has said who is signed in.
 *
 * KASPER'S PAGE (2026-12-15): review_stage_kasper_staff, review_stage_kasper_layout2 and kasper_fast_boot are no longer
 * read either. They are on for every page that is not a client link, even before the server has said who is signed in
 * (the Kasper tab is admin-only on its own), and never on the client link.
 *
 *   npm run build:index && node docs/syncview-design/tests/staff-switch-all-browser.js
 */

const fs = require('fs');
const path = require('path');

let checks = 0;
function expect(ok, message) {
  if (!ok) throw new Error('STAFF_SWITCH_ALL ' + message);
  checks++;
}

// Each staff switch and the 188 reader that answers it.
const SWITCHES = [
  ['workload_calm_staff', 'svWorkloadCalmOn'],
];
// Kasper's review page, its second layout and its fast boot, made permanent (2026-12-15): on for every page that is
// not a client link, from the first paint, whatever the old row says. Kasper's tab is admin-only on its own (200), and
// waiting for the key check is what drew the old page first.
const KASPER_PAGE = [
  ['review_stage_kasper_staff', 'svRsKasperOn'],
  ['review_stage_kasper_layout2', 'svRsKasperLayout2On'],
  ['kasper_fast_boot', 'svRsKasperFast'],
];
// The five staff features made permanent (2026-10-29): their old rows and the reader that no longer reads them.
const PERMANENT = [
  ['unread_badges_v2', 'svUnreadBadgesOn'],
  ['caption_history_staff', 'svCaptionHistoryOn'],
  ['thumbnail_title_buttons_staff', 'svThumbTitleButtonsOn'],
  ['phone_polish_staff', 'svPhonePolishOn'],
  ['frame_comments_in_notes_staff', 'svFrameCommentsInNotesOn'],
];
const ALL_READERS = SWITCHES.concat(PERMANENT, KASPER_PAGE);
// Kasper's second layout only ever changes a page his Review Session already shows: its row needs that one too.
const NEEDS = { review_stage_kasper_layout2: 'review_stage_kasper_staff' };
const MALFORMED = [{ all: 'true' }, { all: 1 }, { all: [true] }, { all: false }, { staff: 'x1' }, { staff: ['*'] }, { staff: [1, null] }, ['x1'], 'all', true, null, {}];

/* ── Part 1: the decision code ─────────────────────────────────────────────── */
function between(src, from, to) {
  const a = src.indexOf(from), b = src.indexOf(to, a);
  if (a < 0 || b < 0) throw new Error('STAFF_SWITCH_ALL cannot find ' + from + ' .. ' + to + ' in 188');
  return src.slice(a, b);
}
function mem() { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; }

function unitPart() {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'src', 'index', '188-review-stage-switch.js.part'), 'utf8');
  const code = between(src, 'function _rsFlagsOff()', 'let _rsFlagPromise')
    + between(src, 'function _rsParse(rows)', 'async function _rsFetch()')
    + between(src, 'function svRsKasperOn()', '/* FAST BOOT FOR KASPER')
    + between(src, 'const RS_KASPER_FAST_KEY', '// Called once at boot')
    + between(src, 'function svThumbTitleButtonsOn()', 'function svRsHelpUrl()');
  const make = (ctx) => new Function('ctx', `
    const _calRuntimeFlagRawMembers = () => []; const _calRuntimeFlagSlug = x => x;
    const _syncviewStaffIdentityForHeaders = () => ctx.who;
    const localStorage = ctx.storage;
    const document = { documentElement: { classList: { toggle() {} } } };
    const setTimeout = () => 0;
    const _rsPrime = () => {};
    let _rsFlagPromise = {}, _rsFlagFailed = false;
    const _isClientLink = ctx.client;
    ${code}
    let _rsFlags = _rsFlagsOff();
    return { parse: _rsParse, set: f => { _rsFlags = f; }, flags: () => _rsFlags, saveFast: _rsKasperFastHintSave, readers: {
      ${ALL_READERS.map(([, fn]) => fn + ': ' + fn).join(', ')} } };
  `)(ctx);

  const STAFF = { member: { id: 'x1', name: 'Some Person' } };
  const answer = (key, value, o) => {
    const ctx = { who: o.who === undefined ? STAFF : o.who, client: !!o.client, storage: o.storage || mem() };
    const api = make(ctx);
    const rows = value === undefined ? [] : [{ key, value }];
    if (NEEDS[key]) rows.push({ key: NEEDS[key], value: { all: true } });
    api.set(api.parse(rows));
    const fn = ALL_READERS.find(s => s[0] === key)[1];
    return api.readers[fn]();
  };

  for (const [key] of SWITCHES) {
    expect(answer(key, { all: true }, {}) === true, key + ': all:true is on for a staff member in no list');
    expect(answer(key, { all: true, staff: ['someone-else'] }, {}) === true, key + ': all:true with a list is on for someone the list leaves out');
    expect(answer(key, { all: true }, { client: true }) === false, key + ': all:true is off on the client link');
    expect(answer(key, { all: true }, { who: null }) === false, key + ': all:true is off until the server has said who is signed in');
    expect(answer(key, { all: true }, { who: { member: null } }) === false, key + ': all:true is off for someone who is not staff');
    expect(answer(key, { staff: ['x1'] }, {}) === true, key + ': the list still names a member by id');
    expect(answer(key, { staff: ['  Some Person '] }, {}) === true, key + ': the list still names a member by full name');
    expect(answer(key, { staff: ['someone-else'] }, {}) === false, key + ': the list still leaves an unlisted member off');
    expect(answer(key, { staff: ['x1'] }, { client: true }) === false, key + ': the list still never reaches the client link');
    expect(answer(key, undefined, {}) === false, key + ': a missing row is off');
    for (const bad of MALFORMED) expect(answer(key, bad, {}) === false, key + ': the malformed row ' + JSON.stringify(bad) + ' is off');
  }

  // Kasper's page (permanent, 2026-12-15): on with any old row, before the read and before the key check; never the client link.
  for (const [key] of KASPER_PAGE) {
    for (const row of [{ all: true }, { staff: ['x1'] }, { staff: ['someone-else'] }, undefined].concat(MALFORMED)) {
      expect(answer(key, row, {}) === true, key + ' (Kasper page): on with the old row ' + JSON.stringify(row));
      expect(answer(key, row, { who: null }) === true, key + ' (Kasper page): on before the key check, with the old row ' + JSON.stringify(row));
      expect(answer(key, row, { client: true }) === false, key + ' (Kasper page): off on the client link with the old row ' + JSON.stringify(row));
    }
  }

  // Before the switches are read, nothing is on (the shape every reader starts from).
  {
    const api = make({ who: STAFF, client: false, storage: mem() });
    for (const [key, fn] of SWITCHES) expect(api.readers[fn]() === false, key + ': off before the switches are read');
    for (const [key, fn] of PERMANENT) expect(api.readers[fn]() === true, key + ' (permanent): on before the switches are read');
    for (const [key, fn] of KASPER_PAGE) expect(api.readers[fn]() === true, key + ' (Kasper page): on before the switches are read');
  }

  // The five permanent features: on for a signed-in staff member whatever the old row says; never the client link.
  for (const [key] of PERMANENT) {
    for (const row of [{ all: true }, { staff: ['x1'] }, { staff: ['someone-else'] }, undefined].concat(MALFORMED)) {
      expect(answer(key, row, {}) === true, key + ' (permanent): on with the old row ' + JSON.stringify(row));
      expect(answer(key, row, { client: true }) === false, key + ' (permanent): off on the client link with the old row ' + JSON.stringify(row));
    }
    expect(answer(key, undefined, { who: null }) === false, key + ' (permanent): off until the server has said who is signed in');
    expect(answer(key, undefined, { who: { member: null } }) === false, key + ' (permanent): off for someone who is not staff');
  }

  // The Kasper fast-boot hint: "all" is remembered, for staff only; the list form is kept as before.
  const hintFor = (fastValue, stageValue) => {
    const storage = mem();
    const api = make({ who: STAFF, client: false, storage });
    api.saveFast(api.parse([{ key: 'kasper_fast_boot', value: fastValue }, { key: 'review_stage_kasper_staff', value: stageValue }]));
    return storage;
  };
  // The hint no longer decides anything: the fast boot is on for every page but the client link, hint or none.
  const before = (storage, o) => make({ who: o.who === undefined ? { member: { id: 'newcomer', name: 'New Person' } } : o.who, client: !!o.client, storage }).readers.svRsKasperFast();
  let st = hintFor({ all: true }, { all: true });
  const h = JSON.parse(st.getItem('sv-kasper-fast'));
  expect(h && h.fastAll === true && h.stageAll === true, 'an all:true fast-boot answer is still kept as a hint with its all marks');
  expect(before(st, {}) === true && before(st, { who: null }) === true, 'with that hint the fast boot is on, before and after the key check');
  expect(before(st, { client: true }) === false, 'a hint never turns anything on for a client link');
  st = hintFor({ staff: ['x1'] }, { staff: ['x1'] });
  expect(JSON.parse(st.getItem('sv-kasper-fast')).fastAll === false, 'a list answer is kept without an all mark');
  expect(before(st, {}) === true && before(st, { who: STAFF }) === true, 'a list hint naming someone else no longer leaves anyone off');
  st = hintFor({ all: 'true' }, { all: true });
  expect(st.getItem('sv-kasper-fast') === null, 'a malformed fast-boot row clears the hint');
  expect(before(mem(), {}) === true && before(mem(), { client: true }) === false, 'no hint at all: on for the staff page, off on the client link');
  console.log('  ok  part 1: ' + checks + ' decision checks');
}

/* ── Part 2: the real page ─────────────────────────────────────────────────── */
async function browserPart() {
  const { staffEnv, clientPage, sleep, FLAGS } = require('../phone-audit/harness');
  const saved = {};
  for (const [key] of ALL_READERS) saved[key] = FLAGS[key];
  const setAll = (fn) => { for (const [key] of ALL_READERS) { const v = fn(key); if (v === undefined) delete FLAGS[key]; else FLAGS[key] = v; } };
  const readAll = page => page.evaluate((fns) => {
    const out = {};
    for (const fn of fns) { try { out[fn] = typeof window[fn] === 'function' ? window[fn]() : 'missing'; } catch (e) { out[fn] = 'threw ' + e.message; } }
    out.phoneClass = document.documentElement.classList.contains('sv-phone-polish');
    return out;
  }, ALL_READERS.map(s => s[1]));

  async function staffAnswers(label) {
    const S = await staffEnv({});
    try {
      const page = await S.newPage();
      await S.openCalendar(page);
      await page.waitForFunction(() => typeof svRsFlagsLoaded === 'function' && svRsFlagsLoaded() && (() => { try { const w = _syncviewStaffIdentityForHeaders(); return !!(w && w.member); } catch (e) { return false; } })(), null, { timeout: 30000 });
      await sleep(400);
      return await readAll(page);
    } catch (e) { throw new Error('STAFF_SWITCH_ALL ' + label + ': ' + e.message); } finally { await S.close(); }
  }

  try {
    // Every staff switch at { "all": true }, nobody listed: every reader says yes for the harness's staff member.
    setAll(() => ({ all: true }));
    let r = await staffAnswers('all:true');
    for (const [key, fn] of ALL_READERS) expect(r[fn] === true, 'page, ' + key + ' { all: true }: on for a staff member in no list (got ' + r[fn] + ')');
    expect(r.phoneClass === true, 'page, phone polish: the page carries its class');

    // The same rows on the client link: every reader says no.
    {
      const S = await staffEnv({});
      try {
        const { ctx, page } = await clientPage(S.browser, S.origin, { width: 390, height: 844, theme: 'light' });
        await page.waitForFunction(() => typeof svRsFlagsLoaded === 'function' && svRsFlagsLoaded(), null, { timeout: 30000 });
        await sleep(600);
        // A browser that once saw an all:true answer as staff: its hints must not turn anything on here either.
        await page.evaluate(() => { localStorage.setItem('sv-kasper-fast', JSON.stringify({ fast: [], stage: [], fastAll: true, stageAll: true })); localStorage.setItem('sv-wl-calm-staff', '["*"]'); });
        const c = await readAll(page);
        for (const [key, fn] of ALL_READERS) expect(c[fn] === false, 'client link, ' + key + ' { all: true }: off (got ' + c[fn] + ')');
        expect(c.phoneClass === false, 'client link: no phone-polish class');
        expect(await page.evaluate(() => svRsKasperPending() === false && svWorkloadCalmPending() === false), 'client link: an all hint holds no loader');
        await ctx.close();
      } finally { await S.close(); }
    }

    // A list naming someone else: off, exactly as before.
    setAll(() => ({ staff: ['someone-else'] }));
    r = await staffAnswers('list, someone else');
    for (const [key, fn] of SWITCHES) expect(r[fn] === false, 'page, ' + key + ' listing someone else: off (got ' + r[fn] + ')');
    for (const [key, fn] of PERMANENT.concat(KASPER_PAGE)) expect(r[fn] === true, 'page, ' + key + ' (permanent) listing someone else: on all the same (got ' + r[fn] + ')');
    expect(r.phoneClass === true, 'page, phone polish with its old row listing someone else: the page carries its class');

    // A list naming the signed-in member (by id): on, exactly as before.
    setAll(() => ({ staff: ['m1'] }));
    r = await staffAnswers('list, m1');
    for (const [key, fn] of ALL_READERS) expect(r[fn] === true, 'page, ' + key + ' listing the member: on (got ' + r[fn] + ')');

    // Malformed rows: off.
    setAll(key => (key === 'review_stage_kasper_staff' ? { all: true } : { all: 'true', staff: ['*'] }));
    r = await staffAnswers('malformed');
    for (const [key, fn] of SWITCHES) expect(r[fn] === false, 'page, ' + key + ' malformed: off (got ' + r[fn] + ')');
    for (const [key, fn] of PERMANENT.concat(KASPER_PAGE)) expect(r[fn] === true, 'page, ' + key + ' (permanent) malformed: on all the same (got ' + r[fn] + ')');
    setAll(key => (key === 'review_stage_kasper_layout2' ? { all: true } : ['m1']));
    r = await staffAnswers('malformed list');
    for (const [key, fn] of SWITCHES) expect(r[fn] === false, 'page, ' + key + ' as a bare array: off (got ' + r[fn] + ')');
    for (const [key, fn] of PERMANENT.concat(KASPER_PAGE)) expect(r[fn] === true, 'page, ' + key + ' (permanent) as a bare array: on all the same (got ' + r[fn] + ')');

    // No row at all for the five: on all the same (the supervisor deletes the rows after the merge).
    setAll(key => (PERMANENT.concat(KASPER_PAGE).some(p => p[0] === key) ? undefined : { staff: ['someone-else'] }));
    r = await staffAnswers('permanent rows deleted');
    for (const [key, fn] of PERMANENT.concat(KASPER_PAGE)) expect(r[fn] === true, 'page, ' + key + ' (permanent) with no row: on (got ' + r[fn] + ')');
    expect(r.phoneClass === true, 'page, phone polish with no row: the page carries its class');
  } finally {
    for (const [key] of ALL_READERS) { if (saved[key] === undefined) delete FLAGS[key]; else FLAGS[key] = saved[key]; }
  }
  console.log('  ok  part 2: the real page');
}

(async () => {
  unitPart();
  await browserPart();
  console.log('staff-switch-all-browser: all ' + checks + ' checks passed');
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
