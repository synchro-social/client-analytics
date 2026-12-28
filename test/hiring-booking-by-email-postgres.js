'use strict';
// migrations/2026-12-28-hiring-booking-by-email.sql against a real, throwaway Postgres: the whole hiring
// chain, then this file twice. A website application (contact id "web:...") is marked booked from the
// applicant's email, a repeat changes nothing, closed and unknown applicants are refused, v1 is untouched
// and only service_role can execute v2. Fixture applicants only.
// Needs a disposable server: set SHEETS_MIRROR_TEST_CONFIRM=LOCAL_DISPOSABLE_ONLY (or
// F63_REQUIRE_POSTGRES=1 in CI) with PG* pointing at it.
const assert = require('assert/strict');
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, 'migrations', f), 'utf8');
const CHAIN = [
  '2026-08-24-hiring-applications.sql',
  '2026-08-25-hiring-invite-send-authorization.sql',
  '2026-08-25-hiring-state-version-qualification.sql',
  '2026-08-25-hiring-booking-status-qualification.sql',
  '2026-09-15-hiring-video-editor-role.sql',
  '2026-11-09-hiring-community-manager-role.sql',
  '2026-11-17-hiring-video-optional.sql',
].map(read);
const MIGRATION = read('2026-12-28-hiring-booking-by-email.sql');
const ROLLBACK = read('2026-12-28-hiring-booking-by-email.ROLLBACK.sql');
if (process.env.F63_REQUIRE_POSTGRES !== '1' && process.env.SHEETS_MIRROR_TEST_CONFIRM !== 'LOCAL_DISPOSABLE_ONLY') {
  throw Error('DISPOSABLE_REQUIRED: set SHEETS_MIRROR_TEST_CONFIRM=LOCAL_DISPOSABLE_ONLY with PG* pointing at a throwaway server');
}
const DB = 'hiring_booking_email_' + process.pid;
const SIG = 'public.hiring_record_interview_booking_v2(text, text, text, timestamptz, text)';

function psql(database, text, allowFail = false, role = null) {
  const input = (role ? `set role ${role};\n` : '') + text;
  const r = spawnSync('psql', ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', database], { input, encoding: 'utf8' });
  if (r.status !== 0 && !allowFail) throw Error('psql failed: ' + (r.stderr || r.stdout));
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
}
const q = (sql, role) => psql(DB, sql, false, role).out;
const lit = v => v === null ? 'null' : `'${String(v).replace(/'/g, "''")}'`;
const answers = `'${JSON.stringify(Array.from({ length: 10 }, (_, i) => ({ question: 'Q' + i, answer: 'A' + i })))}'::jsonb`;
const add = (contact, email, role = 'client-success-content-manager', status = 'new') => {
  q(`select 1 from public.hiring_capture_application_v1(${lit(role + '-application')}, ${lit(contact)}, 'sub', 'Fixture', ${lit(email)}, null, null, ${answers}, null, null, now(), now())`);
  q(`update public.hiring_applications set status = ${lit(status)} where source_contact_id = ${lit(contact)} and source_event_slug = ${lit(role + '-application')}`);
};
const book = (contact, booking, email, role = 'client-success-content-manager') =>
  `select status from public.hiring_record_interview_booking_v2(${lit(role + '-interview')}, ${lit(contact)}, ${lit(booking)}, now(), ${lit(email)})`;
const row = contact => q(`select status || '|' || coalesce(interview_booking_id, '-') || '|' || state_version from public.hiring_applications where source_contact_id = ${lit(contact)}`);

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; console.log('  ok  ' + m); };
const eq = (a, b, m) => { assert.equal(a, b, m); checks++; console.log('  ok  ' + m); };
const refuses = (sql, code, m) => { const r = psql(DB, sql, true); ok(!r.ok && r.err.includes(code), m); };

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

  psql(DB, MIGRATION);
  psql(DB, MIGRATION);
  ok(true, 'the migration applies twice');

  add('web:one', 'One@Example.invalid');
  refuses(`select * from public.hiring_record_interview_booking_v1('client-success-content-manager-interview', '111', 'b1', now())`,
    'application_not_found', 'the old function cannot find a website application (the bug)');
  eq(q(book('111', 'b1', 'one@example.invalid')), 'interview_booked', 'v2 finds it by email, ignoring letter case');
  eq(row('web:one'), 'interview_booked|b1|2', 'the row holds the booking and moved one version');
  q(book('111', 'b1', 'one@example.invalid'));
  eq(row('web:one'), 'interview_booked|b1|2', 'the same booking delivered twice changes nothing');
  eq(q(`select count(*) from public.hiring_application_events where event_type = 'interview_booked'`), '1', 'one history entry');
  refuses(book('111', 'b2', 'one@example.invalid'), 'booking_conflict', 'a second booking for a booked applicant is flagged, not overwritten');

  add('web:two', 'two@example.invalid', 'video-editor', 'hold');
  refuses(book('222', 'b3', 'two@example.invalid'), 'application_not_found', 'an application for another role is not used');
  eq(q(book('222', 'b3', 'two@example.invalid', 'video-editor')), 'interview_booked', 'an application on hold is found');

  add('web:three', 'three@example.invalid', 'community-manager', 'rejected');
  refuses(book('333', 'b4', 'three@example.invalid', 'community-manager'), 'application_closed', 'a rejected applicant is not flipped to booked');
  refuses(book('444', 'b5', 'nobody@example.invalid'), 'application_not_found', 'an unknown email is reported');
  refuses(book('444', 'b5', ' '), 'invalid_booking', 'an empty email is refused');

  add('555', 'five@example.invalid', 'client-success-content-manager', 'invited');
  eq(q(book('555', 'b6', 'different@example.invalid')), 'interview_booked', 'the contact id still matches when the email differs');

  for (const role of ['public_probe', 'anon', 'authenticated']) {
    ok(!psql(DB, book('666', 'b7', 'x@example.invalid'), true, role).err.includes('application_not_found'), `${role} cannot execute v2`);
  }
  eq(q(`select string_agg(grantee || ':' || privilege_type, ',' order by grantee) from information_schema.routine_privileges
        where routine_schema = 'public' and routine_name = 'hiring_record_interview_booking_v2'`),
     'postgres:EXECUTE,service_role:EXECUTE', 'execute is held by the owner and service_role only');
  psql(DB, ROLLBACK);
  eq(q(`select coalesce(to_regprocedure('${SIG}')::text, 'gone')`), 'gone', 'the rollback removes v2');
} catch (e) {
  failed = true;
  console.error(e && e.stack || e);
} finally {
  psql('postgres', `drop database if exists ${DB};`, true);
}
if (failed) process.exit(1);
console.log(`\nhiring-booking-by-email-postgres: ${checks} checks passed`);
