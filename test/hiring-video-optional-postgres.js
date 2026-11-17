'use strict';
// migrations/2026-11-17-hiring-video-optional.sql against a real, throwaway Postgres: applies the whole
// hiring migration chain in order, then this file twice. Proves a blank video is captured as null, a
// re-submit without a video keeps the stored link and one with a link replaces it, every other check
// still refuses, and only service_role can execute the function. Fixture applicants only.
// Needs a disposable server: set SHEETS_MIRROR_TEST_CONFIRM=LOCAL_DISPOSABLE_ONLY (or
// F63_REQUIRE_POSTGRES=1 in CI) with PG* pointing at it.
const assert = require('assert/strict');
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CHAIN = [
  '2026-08-24-hiring-applications.sql',
  '2026-08-25-hiring-invite-send-authorization.sql',
  '2026-08-25-hiring-state-version-qualification.sql',
  '2026-08-25-hiring-booking-status-qualification.sql',
  '2026-09-15-hiring-video-editor-role.sql',
  '2026-11-09-hiring-community-manager-role.sql',
].map(f => fs.readFileSync(path.join(ROOT, 'migrations', f), 'utf8'));
const MIGRATION = fs.readFileSync(path.join(ROOT, 'migrations/2026-11-17-hiring-video-optional.sql'), 'utf8');
if (process.env.F63_REQUIRE_POSTGRES !== '1' && process.env.SHEETS_MIRROR_TEST_CONFIRM !== 'LOCAL_DISPOSABLE_ONLY') {
  throw Error('DISPOSABLE_REQUIRED: set SHEETS_MIRROR_TEST_CONFIRM=LOCAL_DISPOSABLE_ONLY with PG* pointing at a throwaway server');
}
const DB = 'hiring_video_optional_' + process.pid;
const SIG = 'public.hiring_capture_application_v1(text, text, text, text, text, text, text, jsonb, text, text, timestamptz, timestamptz)';

function psql(database, text, allowFail = false, role = null) {
  const input = (role ? `set role ${role};\n` : '') + text;
  const r = spawnSync('psql', ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', database], { input, encoding: 'utf8' });
  if (r.status !== 0 && !allowFail) throw Error('psql failed: ' + (r.stderr || r.stdout));
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
}
const q = (sql, role) => psql(DB, sql, false, role).out;
const lit = v => v === null ? 'null' : `'${String(v).replace(/'/g, "''")}'`;
const answers = n => `'${JSON.stringify(Array.from({ length: n }, (_, i) => ({ question: 'Q' + i, answer: 'A' + i })))}'::jsonb`;
function capture({ slug = 'client-success-content-manager-application', contact = 'fixture-c1', video = null, n = 6, updated = '2026-11-17T10:00:00Z', email = 'fixture@example.invalid' } = {}) {
  return `select application_id, created from public.hiring_capture_application_v1(${lit(slug)}, ${lit(contact)}, 'sub', 'Fixture Applicant', ${lit(email)}, null, null, ${answers(n)}, ${lit(video)}, null, '2026-11-17T10:00:00Z', ${lit(updated)})`;
}
const videoOf = contact => q(`select coalesce(video_url, '<null>') from public.hiring_applications where source_contact_id = ${lit(contact)}`);

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; console.log('  ok  ' + m); };
const eq = (a, b, m) => { assert.equal(a, b, m); checks++; console.log('  ok  ' + m); };

let failed = false;
try {
  psql('postgres', `drop database if exists ${DB}; create database ${DB};`);
  psql(DB, `
    do $r$ begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
      if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
      if not exists (select 1 from pg_roles where rolname = 'public_probe') then create role public_probe nologin; end if;
    end $r$;
    grant usage on schema public to anon, authenticated, service_role, public_probe;
    create extension if not exists pgcrypto;
    create table public.syncview_runtime_flags (key text primary key, value jsonb not null default '{}'::jsonb,
      updated_at timestamptz not null default now(), updated_by text);
  `);
  for (const sql of CHAIN) psql(DB, sql);

  ok(!psql(DB, capture({ contact: 'before' }), true).ok, 'before this migration a blank video is refused (the bug)');
  psql(DB, MIGRATION);
  const def1 = q(`select md5(pg_get_functiondef('${SIG}'::regprocedure))`);
  psql(DB, MIGRATION);
  eq(q(`select md5(pg_get_functiondef('${SIG}'::regprocedure))`), def1, 'applying it a second time changes nothing');

  q(capture({ contact: 'novideo' }));
  eq(videoOf('novideo'), '<null>', 'a 6-answer application without a video is captured with video_url null');
  q(capture({ contact: 'blank', video: '   ' }));
  eq(videoOf('blank'), '<null>', 'a blank video string is stored as null, never as an empty string');
  q(capture({ slug: 'community-manager-application', contact: 'cm' }));
  eq(videoOf('cm'), '<null>', 'a Community Manager application without a video is captured');
  q(capture({ slug: 'video-editor-application', contact: 've', n: 10 }));
  eq(videoOf('ve'), '<null>', 'a Video Editor application without a video is captured');

  q(capture({ contact: 'keep', video: 'https://www.loom.com/share/first' }));
  q(capture({ contact: 'keep', video: null, updated: '2026-11-17T11:00:00Z' }));
  eq(videoOf('keep'), 'https://www.loom.com/share/first', 'a re-submit without a video keeps the link already stored');
  eq(q(`select state_version from public.hiring_applications where source_contact_id = 'keep'`), '2', 'and the re-submit still updated the application');
  q(capture({ contact: 'keep', video: 'https://www.loom.com/share/second', updated: '2026-11-17T12:00:00Z' }));
  eq(videoOf('keep'), 'https://www.loom.com/share/second', 'a re-submit with a new link replaces it, as before');
  q(capture({ contact: 'novideo', video: 'https://www.loom.com/share/late', updated: '2026-11-17T11:00:00Z' }));
  eq(videoOf('novideo'), 'https://www.loom.com/share/late', 'a link sent later on a re-submit is stored');

  for (const [label, sql, code] of [
    ['an unknown event', capture({ slug: 'other-application', contact: 'x1' }), 'invalid_event'],
    ['an empty contact id', capture({ contact: ' ' }), 'invalid_source_contact'],
    ['a missing email', capture({ contact: 'x2', email: 'nope' }), 'invalid_applicant'],
    ['no answers', capture({ contact: 'x3', n: 0 }), 'invalid_answers'],
    ['no source timestamp', capture({ contact: 'x4', updated: null }), 'invalid_source_timestamp'],
  ]) {
    const r = psql(DB, sql, true);
    ok(!r.ok && r.err.includes(code), `every other check is unchanged: ${label} still raises ${code}`);
  }

  for (const role of ['public_probe', 'anon', 'authenticated']) {
    ok(!psql(DB, capture({ contact: 'r-' + role }), true, role).ok, `${role} cannot execute the function`);
  }
  ok(psql(DB, capture({ contact: 'r-service' }), true, 'service_role').ok, 'service_role can execute it');
  eq(q(`select string_agg(grantee || ':' || privilege_type, ',' order by grantee) from information_schema.routine_privileges
        where routine_schema = 'public' and routine_name = 'hiring_capture_application_v1'`),
     'postgres:EXECUTE,service_role:EXECUTE', 'execute is held by the owner and service_role only, as live');
} catch (e) {
  failed = true;
  console.error(e && e.stack || e);
} finally {
  psql('postgres', `drop database if exists ${DB};`, true);
}
if (failed) process.exit(1);
console.log(`\nhiring-video-optional-postgres: ${checks} checks passed`);
