'use strict';
/*
 * Trial version card, step 1b (plan docs/plans/2026-11-trial-version-card/plan.md, round 17 L3): the role-by-action
 * matrix of trial-reels. `staffAllows` (supabase/functions/trial-reels/logic.mjs) is now the only guard on who may do
 * what: the placement push carries the admin key, so production-write's role policy no longer backstops any trial
 * move. This pins every action the function answers today, for every staff key, plus the actions steps 4 and 5 add
 * (Clear, Schedule, Unschedule), so a new action is refused for an editor and the automation key unless it is listed.
 * Fully offline.
 */
const path = require('node:path');
const fs = require('node:fs');
let passed = 0;
const failures = [];
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }

(async () => {
  const L = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'logic.mjs'));
  const src = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'index.ts'), 'utf8');
  const answered = [...new Set([...src.matchAll(/action === "([a-z_]+)"/g)].map((m) => m[1]))].sort();
  const READS = ['list', 'list_many', 'read'];
  // What an editor's key may write (Q9, V2, V3): links, a new cut, adding and importing versions, a version's fields.
  const CREATIVE = ['version_link_set', 'version_new_cut', 'version_add', 'versions_import', 'version_fields_set', 'kasper_ping'];
  // Steps 4 and 5 (plan): Start trial, Clear the winner, Schedule and Unschedule. Their names as the plan gives them.
  const LATER = ['trial_start', 'trial_clear', 'schedule', 'unschedule', 'winner_set', 'winner_undo'];
  // Answered outside the `action === "..."` chain, so named here: the review bot's list of what waits on Alfred or Kasper.
  ok(L.WAITING_ACTION === 'waiting' && /action === WAITING_ACTION/.test(src), 'index.ts answers the waiting list');
  ok(answered.includes('card_scrap'), 'index.ts answers card_scrap');
  const all = [...new Set(answered.concat(READS, LATER, L.WAITING_ACTION))].sort();

  ok(answered.length >= 15, `the function answers ${answered.length} actions (read from index.ts)`);
  for (const action of all) {
    const read = READS.includes(action);
    ok(L.staffAllows('admin', action) === true, `admin key: ${action} allowed`);
    ok(L.staffAllows('smm', action) === true, `SMM key: ${action} allowed`);
    ok(L.staffAllows('creative', action) === (read || CREATIVE.includes(action)), `editor key: ${action} ${read || CREATIVE.includes(action) ? 'allowed' : 'refused'}`);
    ok(L.staffAllows('automation', action) === read, `automation key: ${action} ${read ? 'allowed (read)' : 'refused'}`);
    ok(L.staffAllows('', action) === read && L.staffAllows('unknown', action) === read, `no role or an unknown role: ${action} ${read ? 'allowed (read)' : 'refused'}`);
  }
  for (const a of ['trial_start', 'trial_clear', 'schedule', 'unschedule']) {
    ok(!L.staffAllows('creative', a), `round 17 L3: an editor's key may not ${a}`);
  }
  // Kasper (decided 10 Nov, with #2652): there is no Kasper key; he works with an admin key, so staffAllows cannot tell
  // him from an admin. Clear, Schedule, Unschedule and Start are refused by his roster member id (trial_reels_kasper_members),
  // never a name string; test/trial-reels-function-deno.ts drives the refusal through the real function.
  const V2 = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'v2.mjs'));
  for (const a of ['schedule', 'unschedule', 'trial_start', 'trial_clear']) ok(V2.KASPER_ACTIONS.includes(a), `Kasper's member: ${a} is on the refused list (admin key or not)`);
  ok(/action === "schedule" \|\| action === "unschedule" \|\| \(action === "trial_start" && isV2\(sw\)\)\) \{[\s\S]{0,120}await assertNotKasper\(supabase, req, principal\)/.test(src),
    'index.ts asks assertNotKasper before Schedule, Unschedule and Start on a v2 card');
  ok(/matches\[0\]\.id[\s\S]{0,80}kasper_not_allowed/.test(src) && !/kasper_not_allowed[\s\S]{0,40}name/i.test(src.split('async function assertNotKasper')[1].split('\n}\n')[0].replace(/m\.name/g, '')),
    'the Kasper check compares the roster member id, not a name');

  // The function asks staffAllows before any staff write, so the matrix above is what a key meets.
  ok(/principal\.kind === "staff" && !staffAllows\(principal\.role, action\)\) throw new Refusal\(403, "role_not_allowed"\)/.test(src), 'index.ts refuses a staff key staffAllows does not allow (403 role_not_allowed)');
  ok(/staffAllows\(principal\.role, LIST_MANY_ACTION\)/.test(src), 'list_many asks staffAllows too');
  ok(/staffAllows\(principal\.role, WAITING_ACTION\)/.test(src), 'the waiting list asks staffAllows too');
  ok(L.CLIENT_ACTIONS.join() === 'list,read,answer,change_withdraw,card_scrap', 'a client link: read, answer, take back its own change, scrap the clip, and nothing else');
  ok(L.TOKENLESS_ACTIONS.join() === 'list,read,answer,change_withdraw' && /e\.code === "credentials_required" && TOKENLESS_ACTIONS\.includes\(action\)/.test(src),
    'with no token of its own, by the client\'s name alone: the same without the scrap (22 Dec 2026)');
  const logic = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'logic.mjs'), 'utf8');
  ok(/staffAllows[\s\S]{0,600}only guard/.test(logic) || /only guard[\s\S]{0,600}export function staffAllows/.test(logic), 'logic.mjs says staffAllows is the only guard (round 17 L3)');

  console.log(`\ntrial-reels-role-matrix: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
