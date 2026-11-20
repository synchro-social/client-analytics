'use strict';
/*
 * OPEN_REPAIRS 735: migrations/2026-11-20-creative-channel-notification-copy.sql copies a client's creative channel
 * from the profile (what the Slack finalizer and the Clients tab write) to clients.creative_channel_id (what the
 * notification writers read).
 *   1. Offline: header (cope marker, how to tell, rollback), no notification function or intent touched, nothing
 *      granted, all four roles revoked, the notification writers still read clients.creative_channel_id.
 *   2. With PostgreSQL 16 (required with CREATIVE_COPY_REQUIRE_POSTGRES=1): the two tables as stand-ins, the file
 *      twice; the catch-up fills what was missing, a profile write copies, a cleared or unusable value becomes "no
 *      destination", a client row created after its profile takes the channel, a refused copy never fails the
 *      profile write and shows in the drift view. Fictional rows only; no backend.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const FILE = 'migrations/2026-11-20-creative-channel-notification-copy.sql';
let passed = 0;
let failed = 0;
const ok = (name, value) => { if (value) { passed += 1; console.log(`  ok ${name}`); } else { failed += 1; console.log(`  FAIL ${name}`); } };

console.log('creative-channel-notification-copy: offline');
const mig = read(FILE);
const code = mig.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
ok('cope marker on line 1 (no function needs it)', mig.split('\n')[0] === '-- ef-auto-deploy: functions-cope-without-this');
ok('says how to tell it is applied, and how to roll back', /How to tell it is applied/.test(mig) && /Rollback/.test(mig)
  && /drop trigger if exists client_profiles_creative_channel_to_clients on public\.client_profiles/.test(mig));
ok('one transaction', /^begin;$/m.test(code) && /^commit;$/m.test(code));
ok('no notification function, intent or shared channel touched', !/production_notification/.test(code) && !/slack_channel_id/.test(code));
ok('the only row change is clients.creative_channel_id', (code.match(/\bupdate\s+public\.\w+/gi) || []).every((u) => /update\s+public\.clients/i.test(u))
  && (code.match(/\bset\s+creative_channel_id\b/gi) || []).length === 2 && !/\b(delete\s+from|truncate|insert\s+into)\b/i.test(code));
ok('nothing granted; functions and view revoked from all four roles', !/\bgrant\b/i.test(code)
  && (code.match(/from public, anon, authenticated, service_role;/g) || []).length === 3);
ok('both functions pin their search path and run as owner', (code.match(/security definer\s+set search_path = public, pg_temp/g) || []).length === 2);
ok('a profile write can never fail because of the copy', (code.match(/exception when others then\s+raise warning/g) || []).length === 2);
const writers = read('migrations/2026-09-18-notification-creative-channel.sql');
ok('the notification writers still read clients.creative_channel_id (what this file fills)', /v_client\.creative_channel_id/.test(writers));
ok('no client slug or channel id in the file', !/\bC[A-Z0-9]{8,}\b/.test(mig.replace(/\^C\[A-Z0-9\]\{8,\}\$/g, '')));

const PG_BIN = '/usr/lib/postgresql/16/bin';
if (!(fs.existsSync(path.join(PG_BIN, 'postgres')) && fs.existsSync(path.join(PG_BIN, 'initdb')))) {
  if (process.env.CREATIVE_COPY_REQUIRE_POSTGRES === '1') { failed += 1; console.log('  FAIL PostgreSQL 16 required but not installed'); }
  else console.log('SKIP PostgreSQL proof: PostgreSQL 16 not installed');
} else {
  console.log('creative-channel-notification-copy: PostgreSQL');
  const asRoot = typeof process.getuid === 'function' && process.getuid() === 0;
  const dir = fs.mkdtempSync(path.join(asRoot ? '/var/tmp' : os.tmpdir(), 'creative-copy-'));
  fs.chmodSync(dir, 0o755);
  const port = String(55000 + Math.floor(Math.random() * 4000));
  const as = (cmd, args) => (asRoot ? spawnSync('runuser', ['-u', 'postgres', '--', cmd, ...args], { encoding: 'utf8' }) : spawnSync(cmd, args, { encoding: 'utf8' }));
  if (asRoot) spawnSync('chown', ['postgres', dir]);
  const data = path.join(dir, 'data');
  let started = false;
  const run = (db, input, allowFail) => {
    const r = spawnSync(path.join(PG_BIN, 'psql'), ['-h', dir, '-p', port, '-U', 'postgres', '-d', db, '-v', 'ON_ERROR_STOP=1', '-q', '-At'], { input, encoding: 'utf8' });
    if (r.status !== 0 && !allowFail) throw new Error('psql failed: ' + (r.stderr || '').trim());
    return allowFail ? r : r.stdout.trim();
  };
  const q = (s) => run('t', s);
  const chan = (slug) => q(`select coalesce(creative_channel_id, 'none') from public.clients where slug = '${slug}'`);
  try {
    assert.equal(as(path.join(PG_BIN, 'initdb'), ['-D', data, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--no-locale']).status, 0);
    assert.equal(as(path.join(PG_BIN, 'pg_ctl'), ['-D', data, '-o', `-p ${port} -k ${dir} -c listen_addresses=''`, '-l', path.join(dir, 'log'), '-w', 'start']).status, 0);
    started = true;
    run('postgres', 'create database t');
    q(`create role anon; create role authenticated; create role service_role bypassrls;
       create table public.clients (slug text primary key, kind text not null default 'client', active boolean not null default true,
         slack_channel_id text, creative_channel_id text,
         constraint clients_creative_channel_id_check check (creative_channel_id is null or creative_channel_id ~ '^C[A-Z0-9]{8,}$'));
       create table public.client_profiles (slug text primary key, display_name text, slack_channel_id text, creative_channel_id text);
       -- September, filled by hand: both copies set. Since then: the profile only. One client with no channel yet.
       insert into public.clients (slug, creative_channel_id) values ('fixture-old', 'CFIXTURE001'), ('fixture-new', null), ('fixture-none', null);
       insert into public.client_profiles (slug, slack_channel_id, creative_channel_id) values
         ('fixture-old', 'CSHARED0001', 'CFIXTURE001'), ('fixture-new', 'CSHARED0002', 'CFIXTURE002'), ('fixture-none', null, null);`);
    const first = run('t', read(FILE), true);
    ok('applies, and reports one row caught up', first.status === 0 && /set from the profile: 1/.test(first.stderr));
    const second = run('t', read(FILE), true);
    ok('applies again and changes nothing', second.status === 0 && /set from the profile: 0/.test(second.stderr));
    ok('the how-to-tell query answers true', q(`select to_regprocedure('public.client_profiles_creative_channel_to_clients()') is not null
      and not exists (select 1 from public.client_creative_channel_drift_v1)`) === 't');
    ok('catch-up: the client that had it only in the profile now has it', chan('fixture-new') === 'CFIXTURE002');
    ok('catch-up: the others are untouched', chan('fixture-old') === 'CFIXTURE001' && chan('fixture-none') === 'none');
    ok('the shared client channel is never copied', q(`select count(*) from public.clients where slack_channel_id is not null`) === '0');

    q(`update public.client_profiles set creative_channel_id = 'CFIXTURE003', display_name = 'x' where slug = 'fixture-none'`);
    ok('the finalizer writes the profile: the notification copy follows', chan('fixture-none') === 'CFIXTURE003');
    q(`update public.client_profiles set creative_channel_id = creative_channel_id, display_name = 'y' where slug = 'fixture-none'`);
    ok('an edit that keeps the channel keeps the copy', chan('fixture-none') === 'CFIXTURE003');
    q(`update public.client_profiles set creative_channel_id = '  ' where slug = 'fixture-none'`);
    ok('a cleared channel clears the copy (intents block, nothing is sent)', chan('fixture-none') === 'none');
    q(`update public.client_profiles set creative_channel_id = 'G0PRIVATE01' where slug = 'fixture-none'`);
    ok('a value the clients check would refuse is "no destination", not a failed profile write',
      chan('fixture-none') === 'none' && q(`select creative_channel_id from public.client_profiles where slug = 'fixture-none'`) === 'G0PRIVATE01');
    ok('and that is not drift', q(`select count(*) from public.client_creative_channel_drift_v1`) === '0');

    q(`insert into public.clients (slug) values ('fixture-late');
       insert into public.client_profiles (slug, creative_channel_id) values ('fixture-late', 'CFIXTURE004');`);
    ok('a profile created with a channel fills the copy', chan('fixture-late') === 'CFIXTURE004');
    q(`insert into public.client_profiles (slug, creative_channel_id) values ('fixture-first', 'CFIXTURE005');
       insert into public.clients (slug) values ('fixture-first');`);
    ok('a client row created after its profile takes the channel', chan('fixture-first') === 'CFIXTURE005');
    q(`insert into public.clients (slug) values ('fixture-bare');`);
    ok('a client row with no profile is created as before', chan('fixture-bare') === 'none');

    // The clients table closed to writes (stand-in for the admission guard refusing): the profile write must still succeed.
    q(`create function public.fixture_refuse() returns trigger language plpgsql as $f$ begin raise exception 'fixture_closed'; end $f$;
       create trigger aaa_fixture_refuse before update on public.clients for each row execute function public.fixture_refuse();`);
    const refused = run('t', `update public.client_profiles set creative_channel_id = 'CFIXTURE009' where slug = 'fixture-old';`, true);
    ok('a refused copy never fails the profile write, and warns', refused.status === 0 && /copy refused/.test(refused.stderr)
      && q(`select creative_channel_id from public.client_profiles where slug = 'fixture-old'`) === 'CFIXTURE009' && chan('fixture-old') === 'CFIXTURE001');
    ok('and the client shows in the drift view', q(`select string_agg(slug, ',') from public.client_creative_channel_drift_v1`) === 'fixture-old');
    q(`drop trigger aaa_fixture_refuse on public.clients;`);
    q(read(FILE));
    ok('running the file again repairs it', chan('fixture-old') === 'CFIXTURE009' && q(`select count(*) from public.client_creative_channel_drift_v1`) === '0');

    ok('no role but the owner can run the functions or read the view', q(`select bool_or(
        has_function_privilege(r, 'public.client_profiles_creative_channel_to_clients()', 'execute')
        or has_function_privilege(r, 'public.clients_creative_channel_from_profile()', 'execute')
        or has_table_privilege(r, 'public.client_creative_channel_drift_v1', 'select'))
      from unnest(array['anon', 'authenticated', 'service_role']) r`) === 'f'
      && q(`select has_function_privilege('public', 'public.client_profiles_creative_channel_to_clients()', 'execute')`) === 'f');
  } catch (e) {
    failed += 1;
    console.log('  FAIL ' + (e && e.message ? e.message.split('\n')[0] : e));
  } finally {
    if (started) as(path.join(PG_BIN, 'pg_ctl'), ['-D', data, '-m', 'immediate', 'stop']);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_e) { /* best effort */ }
  }
}
console.log(`\ncreative-channel-notification-copy: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
