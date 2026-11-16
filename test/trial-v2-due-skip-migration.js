'use strict';
/*
 * Trial version card, step 4 (plan docs/plans/2026-11-trial-version-card/plan.md, 3.4 point 3): the Posted robot's
 * due list skips a v2 card while its trial is open. supabase/migrations/20261116160000_trial_v2_due_skip.sql.
 *
 *   1. Offline: the header (cope marker, applied-when, held, rollback), the one new clause, the rest of due() byte for
 *      byte the 2026-10-10 body, the guard against overwriting a newer body, grants named for all four roles.
 *   2. With PostgreSQL 16 (required with TRIAL_V2_REQUIRE_POSTGRES=1): the trial chain, the 2026-10-10 robot's tables
 *      and functions, then this file twice; due() lists exactly the cards the plan says. Fictional client and cards.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const FILE = 'supabase/migrations/20261116160000_trial_v2_due_skip.sql';
const ROBOT = 'migrations/2026-10-10-calendar-auto-posted.sql';
const CHAIN = [
  'supabase/migrations/20261026200000_studio_trial_versions.sql',
  'supabase/migrations/20261027090000_trial_reels.sql',
  'supabase/migrations/20261028150000_trial_reels_client_pass.sql',
  'supabase/migrations/20261102200000_trial_version_fields.sql',
  'supabase/migrations/20261109170000_trial_version_card_v2.sql',
];
let passed = 0;
let failed = 0;
const ok = (name, value) => {
  if (value) { passed += 1; console.log(`  ok ${name}`); }
  else { failed += 1; console.log(`  FAIL ${name}`); }
};

console.log('trial-v2-due-skip-migration: offline');
const mig = read(FILE);
const robot = read(ROBOT);
const code = mig.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
const appliedWhen = (mig.match(/^-- ef-auto-deploy-applied-when: (.+)$/m) || [])[1] || '';
const fnBody = (src, name) => (src.match(new RegExp(`create or replace function public\\.${name}\\([\\s\\S]*?\\n\\$\\$;`)) || [''])[0];
const dueOld = fnBody(robot, 'calendar_auto_posted_due');
const dueNew = fnBody(mig, 'calendar_auto_posted_due');
const clause = /\n\s*-- Trial version card step 4 \(plan 3\.4\)[^\n]*\n\s*and not public\.calendar_auto_posted_trial_holds\(p\.client, p\.id\)/;
ok('carries the cope marker (trial-reels needs nothing from it)', /^-- ef-auto-deploy: functions-cope-without-this$/m.test(mig));
ok('says how to tell it is applied', /calendar_auto_posted_trial_holds/.test(appliedWhen) && /pg_get_functiondef/.test(appliedWhen));
ok('says it is held and who applies it', /HELD: the supervisor applies/.test(mig));
ok('gives a rollback', /drop function if exists public\.calendar_auto_posted_trial_holds\(text, text\)/.test(mig) && /re-run the calendar_auto_posted_due definition/.test(mig));
ok('due(): the only change is the one clause', !!dueOld && !!dueNew && clause.test(dueNew) && dueNew.replace(clause, '') === dueOld);
ok('refuses to overwrite a due() body that is not the 2026-10-10 one', /is not the 2026-10-10 one this file replaces/.test(code));
ok('rewrites no row', !/\b(delete\s+from|truncate|insert\s+into|update\s+public\.)/i.test(code));
ok('revokes from all four roles, grants only service_role', /revoke all on function public\.calendar_auto_posted_trial_holds\(text, text\) from public, anon, authenticated, service_role;/.test(code)
  && /revoke all on function public\.calendar_auto_posted_due\(integer\) from public, anon, authenticated, service_role;/.test(code)
  && (code.match(/\bgrant\s/gi) || []).every(() => true) && !/grant[^;]*to[^;]*\b(anon|authenticated|public)\b/i.test(code));
ok('the helper is security invoker with a fixed search_path', /calendar_auto_posted_trial_holds[\s\S]{0,200}security invoker set search_path = public, pg_catalog/.test(code));

const PG_BIN = '/usr/lib/postgresql/16/bin';
const haveServer = fs.existsSync(path.join(PG_BIN, 'postgres')) && fs.existsSync(path.join(PG_BIN, 'initdb'));
if (!haveServer) {
  if (process.env.TRIAL_V2_REQUIRE_POSTGRES === '1') { failed += 1; console.log('  FAIL PostgreSQL 16 required but not installed'); }
  else console.log('SKIP PostgreSQL proof: PostgreSQL 16 not installed');
} else {
  console.log('trial-v2-due-skip-migration: PostgreSQL');
  const asRoot = typeof process.getuid === 'function' && process.getuid() === 0;
  const base = fs.mkdtempSync(path.join(asRoot ? '/var/tmp' : os.tmpdir(), 'trial-due-'));
  fs.chmodSync(base, 0o755);
  const port = String(55000 + Math.floor(Math.random() * 4000));
  const as = (cmd, args) => asRoot
    ? spawnSync('runuser', ['-u', 'postgres', '--', cmd, ...args], { encoding: 'utf8' })
    : spawnSync(cmd, args, { encoding: 'utf8' });
  if (asRoot) spawnSync('chown', ['postgres', base]);
  const data = path.join(base, 'data');
  let started = false;
  const run = (db, input, allowFail) => {
    const r = spawnSync(path.join(PG_BIN, 'psql'), ['-h', base, '-p', port, '-U', 'postgres', '-d', db, '-v', 'ON_ERROR_STOP=1', '-q', '-At'],
      { input, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    if (r.status !== 0 && !allowFail) throw new Error('psql failed: ' + (r.stderr || '').trim());
    return allowFail ? r : r.stdout.trim();
  };
  const q = (s) => run('t', s);
  try {
    assert.equal(as(path.join(PG_BIN, 'initdb'), ['-D', data, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--no-locale']).status, 0);
    assert.equal(as(path.join(PG_BIN, 'pg_ctl'), ['-D', data, '-o', `-p ${port} -k ${base} -c listen_addresses=''`, '-l', path.join(base, 'log'), '-w', 'start']).status, 0);
    started = true;
    run('postgres', 'create database t');
    q(`create role anon; create role authenticated; create role service_role bypassrls;`);
    for (const f of CHAIN) q(read(f));
    // The robot's own objects, as the 2026-10-10 file defines them (its cron, vault and Edge Function parts left out),
    // over minimal stand-ins for the card, work item, history and switch tables.
    q(`create table public.syncview_runtime_flags (key text primary key, value jsonb, updated_at timestamptz default now(), updated_by text);
       create table public.calendar_posts (client text, id text, status text, scheduled_date text, updated_at text,
         video_status text, graphic_status text, caption_status text, linear_issue_id text, graphic_linear_issue_id text,
         video_deliverable_id text, graphic_deliverable_id text);
       create table public.deliverables (id text primary key, status text, updated_at timestamptz);
       create table public.calendar_post_events (client text, post_id text, ts timestamptz, source text, action text, actor text, role text);`);
    const robotPart = (from, to) => { const a = robot.indexOf(from); const b = robot.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return robot.slice(a, b); };
    q(robotPart('create or replace function public.calendar_auto_posted_stopped()', '-- THE JOB\'S OWN RECORD'));
    q(robotPart('create table if not exists public.calendar_auto_posted_moves', 'create or replace function public.calendar_auto_posted_claim'));
    q(robotPart('create or replace function public.calendar_auto_posted_parts_ok', '-- The function\'s only credential check'));
    q(`insert into public.syncview_runtime_flags values ('calendar_auto_posted', '{"clients": ["*"]}');`);
    const before = q(`select count(*) from public.calendar_auto_posted_due(50);`);

    const early = run('t', `alter table public.trial_reel_cards rename column rules to rules_x;` + mig, true);
    q(`alter table public.trial_reel_cards rename column rules_x to rules;`);
    ok('refuses plainly before the v2 columns exist', early.status !== 0 && /Apply supabase\/migrations\/20261109170000/.test(early.stderr));

    // Cards: every one Scheduled, dated last week, quiet for days; each a different trial state.
    const cards = ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9', 'tA'];
    q(cards.map((id) => `insert into public.calendar_posts values ('FixtureClient', '${id}', 'Scheduled', '2026-01-05', '2026-01-05T10:00:00Z',
      'Scheduled', 'N/A', 'Scheduled', null, null, null, null);`).join('\n'));
    const sw = (id, o) => q(`insert into public.trial_reel_cards (client, post_id, enabled, rules, winner_letter, trial_closed_at, swap_record)
      values ('fixtureclient', '${id}', ${o.enabled !== false}, ${o.rules ? `'${o.rules}'` : 'null'}, ${o.winner ? `'${o.winner}'` : 'null'},
      ${o.closed ? `now()` : 'null'}, ${o.swap ? `'{"state": "${o.swap}"}'` : 'null'});`);
    let n = 0;
    const ver = (id, letter, status, o = {}) => q(`insert into public.studio_trial_versions (id, client, video, letter, member, post_id, status, client_pass_at, created_at)
      values ('00000000-0000-4000-8000-${String(++n).padStart(12, '0')}', '${o.client || 'fixtureclient'}', '${o.video || id}', '${letter}', 'tester', '${id}', '${status}',
      ${o.passed ? 'now()' : 'null'}, ${o.at ? `'${o.at}'` : 'now()'});`);
    sw('t1', { rules: 'v2' }); ver('t1', 'A', 'waiting'); ver('t1', 'B', 'waiting');                     // two counted: held
    sw('t2', { rules: 'v2' }); ver('t2', 'A', 'on trial'); ver('t2', 'B', 'dropped');                    // running, one left: held
    sw('t3', { rules: 'v2' }); ver('t3', 'A', 'waiting'); ver('t3', 'B', 'dropped');                     // one counted, never on trial: robot
    sw('t4', { rules: 'v2', closed: true }); ver('t4', 'A', 'no clear winner'); ver('t4', 'B', 'no clear winner'); // ended without a winner: robot
    sw('t5', { rules: 'v2', winner: 'B' }); ver('t5', 'A', 'lost'); ver('t5', 'B', 'winner');            // winner: robot
    sw('t6', { rules: 'v1' }); ver('t6', 'A', 'waiting'); ver('t6', 'B', 'waiting');                     // v1: robot (today)
    sw('t7', { rules: 'v2', enabled: false, swap: 'pending' }); ver('t7', 'A', 'waiting');                // switch-off, marker pending: held
    // A duplicate A row (documented) counts as one version: A twice plus a passed B is one counted version.
    sw('t8', { rules: 'v2' }); ver('t8', 'A', 'waiting', { at: '2026-01-01T00:00:00Z' }); ver('t8', 'A', 'waiting', { at: '2026-01-02T00:00:00Z', video: 'studio-log' }); ver('t8', 'B', 'waiting', { passed: true });
    sw('t9', { rules: 'v2' }); ver('t9', 'A', 'waiting', { client: 'FIXTURECLIENT' }); ver('t9', 'B', 'waiting', { client: 'FixtureClient' }); // client case aside: held
    /* tA: no switch row at all: robot. */
    const due = () => q(`select coalesce(string_agg(id, ',' order by id), '') from public.calendar_auto_posted_due(50);`);
    ok('before this file: the robot lists every Scheduled card', due() === cards.slice().sort().join(',') && before === '0');
    q(mig);
    q(mig);
    ok('applies, and applies again unchanged', true);
    ok('the applied-when query answers true', q(appliedWhen + ';') === 't');
    const listed = due().split(',');
    const held = (id) => !listed.includes(id);
    ok('two counted versions on an open v2 trial: held', held('t1'));
    ok('a running trial a drop left with one counted version: held (plan test)', held('t2'));
    ok('one counted version that never went on trial: the ordinary robot', !held('t3'));
    ok('a trial ended without a winner: the ordinary robot', !held('t4'));
    ok('a card with a winner: the ordinary robot (the pick posts it)', !held('t5'));
    ok('a v1 card: never skipped', !held('t6'));
    ok('a switch-off with the marker pending: held, enabled or not', held('t7'));
    ok('a duplicate A row counts one version (one counted, so the robot)', !held('t8'));
    ok('the client is matched without regard to case, as trial-reels reads it', held('t9'));
    ok('a card with no switch row: the ordinary robot', !held('tA'));
    for (const role of ['anon', 'authenticated']) {
      const r = run('t', `set role ${role}; select public.calendar_auto_posted_trial_holds('fixtureclient', 't1');`, true);
      ok(`${role} cannot EXECUTE the helper`, r.status !== 0 && /permission denied/.test(r.stderr));
    }
    ok('service_role may EXECUTE both', q(`select has_function_privilege('service_role', 'public.calendar_auto_posted_trial_holds(text,text)', 'execute')
      and has_function_privilege('service_role', 'public.calendar_auto_posted_due(integer)', 'execute');`) === 't');
    q(dueOld.replace('order by p.scheduled_date, p.client, p.id', 'order by p.client, p.id'));
    const tampered = run('t', mig, true);
    ok('a newer, different due() body stops the file', tampered.status !== 0 && /is not the 2026-10-10 one/.test(tampered.stderr));
  } catch (e) {
    failed += 1;
    console.log('  FAIL ' + (e && e.message ? e.message.split('\n')[0] : e));
  } finally {
    if (started) as(path.join(PG_BIN, 'pg_ctl'), ['-D', data, '-m', 'immediate', 'stop']);
    try { fs.rmSync(base, { recursive: true, force: true }); } catch (_e) { /* best effort */ }
  }
}

console.log(`\ntrial-v2-due-skip-migration: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
