'use strict';
/*
 * hand-over-clients-postgres.js -- migrations/2026-12-26-hand-over-clients.sql on a disposable PostgreSQL.
 *
 * Synthetic names only. Proves: several clients move at once or none do; a chosen day waits, then the timer's function
 * makes the moves with the history written; a client that changed hands, was archived, or whose new manager left is
 * skipped with the reason and never stops the others; a second plan replaces the first; cancelling; only service_role
 * runs what the server calls and nobody else reads the table; applying twice and rolling back.
 *
 * Point PG* at a throwaway server and set ROSTER_NATIVE_TEST_CONFIRM=LOCAL_DISPOSABLE_ONLY. Creates and drops its own database.
 */
const assert = require('assert/strict');
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

if (process.env.F63_REQUIRE_POSTGRES !== '1' && process.env.ROSTER_NATIVE_TEST_CONFIRM !== 'LOCAL_DISPOSABLE_ONLY') {
  console.log('SKIP hand-over-clients-postgres: needs a disposable PostgreSQL (ROSTER_NATIVE_TEST_CONFIRM=LOCAL_DISPOSABLE_ONLY)');
  process.exit(0);
}
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const DB = 'hand_over_' + process.pid;
function psql(database, text, allowFail = false) {
  const r = spawnSync('psql', ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', database], { input: text, encoding: 'utf8' });
  if (r.status !== 0 && !allowFail) throw Error('psql failed: ' + (r.stderr || r.stdout));
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
}
const q = text => psql(DB, text).out;
const as = (role, text) => psql(DB, `set role ${role}; ${text}`, true);
const refused = (r, code) => { assert(!r.ok, 'expected a refusal, got: ' + r.out); assert(r.err.includes(code), `expected ${code}, got: ${r.err}`); };
const DAY = n => `((now() at time zone 'America/Costa_Rica')::date + ${n})`;
const over = (moves, when = 'null', from = 'mgrone') => as('service_role',
  `select public.smm_hand_over('${from}', '${JSON.stringify(moves.map(([slug, manager_slug]) => ({ slug, manager_slug })))}'::jsonb, ${when}, 'An Admin');`);
const of = slug => q(`select public.smm_manager_of('${slug}')`);
const plan = slug => q(`select status || ':' || note from public.smm_planned_moves where client_slug = '${slug}' order by id desc limit 1`);

let failed = false;
try {
  psql('postgres', `create database ${DB};`);
  psql(DB, `
    do $r$ begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
      if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
    end $r$;
    grant usage on schema public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
    create table public.syncview_runtime_flags (key text primary key, value jsonb not null default '{}'::jsonb,
      updated_at timestamptz not null default now(), updated_by text);`);
  psql(DB, read('migrations/2026-09-25-sheets-mirror-phase1.sql'));
  psql(DB, read('migrations/2026-09-25-client-profile-edits.sql'));
  psql(DB, `create table public.social_media_managers (
      slug text primary key, name text not null, email text not null default '', active boolean not null default true,
      source text not null default 'google_sheet', source_row_count integer not null default 0,
      source_clients jsonb not null default '[]'::jsonb, synced_at timestamptz,
      created_at timestamptz not null default now(), updated_at timestamptz not null default now());
    create table public.clients (slug text primary key, display_name text, active boolean not null default true, kind text not null default 'client', updated_at timestamptz not null default now());`);
  psql(DB, read('migrations/2026-10-02-roster-native.sql'));
  const MIGRATION = read('migrations/2026-12-26-hand-over-clients.sql');
  psql(DB, MIGRATION); psql(DB, MIGRATION);
  psql(DB, `insert into public.syncview_runtime_flags (key, value) values ('client_profiles_authority', '{"source":"syncview"}')
      on conflict (key) do update set value = excluded.value;
    insert into public.client_profiles (slug, display_name, source) select 'client' || c, 'Client ' || upper(c), 'syncview' from unnest(array['a','b','c','d','e']) c;
    insert into public.social_media_managers (slug, name, source_clients) values
      ('mgrone', 'Mgr One', '["Client A","Client B","Client C","Client D","Client E"]'), ('mgrtwo', 'Mgr Two', '[]'), ('mgrthree', 'Mgr Three', '[]');
    insert into public.social_media_managers (slug, name, active) values ('mgrgone', 'Mgr Gone', false);`);

  // All or none.
  refused(over([['clienta', 'mgrtwo'], ['clientb', 'mgrgone']]), 'bad_manager');
  refused(over([['clienta', 'mgrtwo'], ['clientb', 'mgrone']]), 'bad_manager');
  refused(over([['clienta', 'mgrtwo'], ['nobody', 'mgrtwo']]), 'client_profile_missing');
  refused(over([['clienta', 'mgrthree']], 'null', 'mgrtwo'), 'manager_changed');
  refused(over([['clienta', 'mgrtwo'], ['clienta', 'mgrthree']]), 'hand_over_bad_moves');
  refused(over([]), 'hand_over_bad_moves');
  refused(over([['clienta', 'mgrtwo']], DAY(500)), 'hand_over_bad_date');
  assert.equal(of('clienta'), 'mgrone', 'a refused hand over moved nothing');
  assert.equal(q('select count(*) from public.smm_assignment_edits'), '0');
  assert(over([['clienta', 'mgrtwo'], ['clientb', 'mgrthree']]).ok);
  assert.deepEqual([of('clienta'), of('clientb'), of('clientc')], ['mgrtwo', 'mgrthree', 'mgrone']);
  assert.equal(q(`select string_agg(edited_by || ' ' || client_name, ',' order by client_name) from public.smm_assignment_edits`), 'An Admin Client A,An Admin Client B');
  console.log('  moves several at once, or none, with the history written');

  // A chosen day.
  const r = over([['clientc', 'mgrtwo'], ['clientd', 'mgrtwo'], ['cliente', 'mgrthree']], DAY(3));
  assert(r.ok, r.err); assert.equal(JSON.parse(r.out.split('\n').pop()).planned, true);
  assert.equal(q('select public.smm_apply_planned_moves()'), '0');
  assert.equal(of('clientc'), 'mgrone', 'nothing moves before its day');
  assert(over([['clientc', 'mgrthree']], DAY(2)).ok);
  assert.equal(q(`select count(*) || ' ' || max(to_manager_slug) from public.smm_planned_moves where client_slug = 'clientc' and status = 'waiting'`), '1 mgrthree', 'a second plan replaces the first');
  assert.equal(as('service_role', `select public.smm_cancel_planned_moves(array['cliente'], 'An Admin')`).out, '1');
  assert(over([['cliente', 'mgrthree']], DAY(1)).ok);
  // Meanwhile: D goes to someone else by hand.
  q(`select public.smm_assign_client('clientd', 'Client D', 'mgrthree', 'Mgr Three', '', 'Someone', 'admin', 'x')`);
  q(`update public.smm_planned_moves set start_date = ${DAY(0)} where status = 'waiting'`);
  assert.equal(q('select public.smm_apply_planned_moves()'), '2');
  assert.deepEqual([of('clientc'), of('clientd'), of('cliente')], ['mgrthree', 'mgrthree', 'mgrthree']);
  assert.deepEqual([plan('clientc'), plan('clientd'), plan('cliente')], ['done:', 'skipped:manager_changed', 'done:']);
  assert.equal(q('select public.smm_apply_planned_moves()'), '0', 'and only once');
  console.log('  a chosen day waits, then moves once; a client changed meanwhile is left alone');

  // The new manager left, or the client was archived, before the day. A fault waits and is tried again.
  assert(over([['clientc', 'mgrtwo'], ['clientd', 'mgrone']], DAY(1), 'mgrthree').ok);
  q(`update public.smm_planned_moves set start_date = ${DAY(0)} where status = 'waiting';
     update public.syncview_runtime_flags set value = '{"source":"sheet"}' where key = 'client_profiles_authority';`);
  assert.equal(q('select public.smm_apply_planned_moves()'), '0');
  assert(/^waiting:will try again/.test(plan('clientc')), plan('clientc'));
  q(`update public.syncview_runtime_flags set value = '{"source":"syncview"}' where key = 'client_profiles_authority';
     update public.social_media_managers set active = false where slug = 'mgrtwo';
     update public.client_profiles set archived_at = now() where slug = 'clientd';`);
  q('select public.smm_apply_planned_moves()');
  assert.deepEqual([plan('clientc'), plan('clientd')], ['skipped:new_manager_left', 'skipped:client_archived']);
  assert.equal(q(`select active from public.social_media_managers where slug = 'mgrtwo'`), 'f', 'someone who left is not switched back on');
  console.log('  someone who left, an archived client and a fault are all handled without stopping the rest');

  // Someone switched off who still has a client can hand it over.
  assert.equal(of('clienta'), 'mgrtwo');
  assert(over([['clienta', 'mgrone']], 'null', 'mgrtwo').ok);
  assert.equal(of('clienta'), 'mgrone');

  for (const role of ['anon', 'authenticated']) {
    refused(as(role, 'select * from public.smm_planned_moves'), 'permission denied');
    refused(as(role, `select public.smm_hand_over('a','[]',null,'x')`), 'permission denied');
    refused(as(role, `select public.smm_cancel_planned_moves(array['a'],'x')`), 'permission denied');
    refused(as(role, `select public.smm_manager_of('a')`), 'permission denied');
  }
  for (const role of ['anon', 'authenticated', 'service_role']) refused(as(role, 'select public.smm_apply_planned_moves()'), 'permission denied');
  assert(as('service_role', 'select count(*) from public.smm_planned_moves').ok);
  refused(as('service_role', 'delete from public.smm_planned_moves'), 'permission denied');
  psql(DB, read('migrations/2026-12-26-hand-over-clients.ROLLBACK.sql'));
  assert.equal(q(`select to_regclass('public.smm_planned_moves') is null`), 't');
  psql(DB, MIGRATION);
  console.log('  rights measured per role; rolls back and applies again');
  console.log('hand-over-clients-postgres checks passed');
} catch (e) {
  failed = true;
  console.error(e && e.stack || e);
} finally {
  psql('postgres', `drop database if exists ${DB};`, true);
}
process.exit(failed ? 1 : 0);
