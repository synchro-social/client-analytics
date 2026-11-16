'use strict';
/*
 * Trial version card, Q-Z: supabase/migrations/20261116200000_notify_skipped_outcome.sql adds the terminal notification
 * state `skipped` (a stale trial-route status push, recorded and never posted).
 *   1. Offline: header (held, applied-when, rollback), the two function bodies differ from 2026-09-09 only by 'skipped',
 *      the guard against a newer body, no grant to a browser role.
 *   2. With PostgreSQL 16 (required with TRIAL_V2_REQUIRE_POSTGRES=1): the outbox tables and the two functions from the
 *      2026-09-09 file over minimal stand-ins, then this file twice: a sending intent records `skipped` with a failure
 *      code and no receipt id, the health summary counts it nowhere (total_open 0), a bogus outcome is still refused,
 *      a skipped intent cannot be re-recorded, grants unchanged. Fictional rows only; no backend.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const FILE = 'supabase/migrations/20261116200000_notify_skipped_outcome.sql';
const BASE = 'migrations/2026-09-09-native-notification-outbox.sql';
let passed = 0;
let failed = 0;
const ok = (name, value) => { if (value) { passed += 1; console.log(`  ok ${name}`); } else { failed += 1; console.log(`  FAIL ${name}`); } };

console.log('notify-skipped-migration: offline');
const mig = read(FILE), base = read(BASE);
const code = mig.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
const fnBody = (src, name) => (src.match(new RegExp(`create or replace function public\\.${name}\\([\\s\\S]*?\\n\\$fn\\$;`)) || [''])[0];
const strip = (s) => s.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
const recOld = strip(fnBody(base, 'production_notification_record_delivery')), recNew = strip(fnBody(mig, 'production_notification_record_delivery'));
const hOld = strip(fnBody(base, 'production_notification_health_summary')), hNew = strip(fnBody(mig, 'production_notification_health_summary'));
ok('applied-when names both functions', /record_delivery/.test(mig.split('\n')[0]) && /health_summary/.test(mig.split('\n')[0]));
ok('says it is held and must precede the notify deploy', /HELD: the supervisor applies it, BEFORE the notify change/.test(mig));
ok('no cope marker (notify needs it)', !/functions-cope-without-this/.test(mig));
ok('gives a rollback', /Rollback/.test(mig) && /re-run production_notification_record_delivery and production_notification_health_summary/.test(mig));
ok('record_delivery: the only change is the skipped outcome', !!recOld && recNew.replace(", 'skipped')", ')') === recOld);
ok('health_summary: the only change is total_open leaving skipped out', !!hOld && hNew.replace("state not in ('sent', 'skipped')", "state <> 'sent'") === hOld);
ok('refuses a newer body', /is not the 2026-09-09 body/.test(code));
ok('no grant to a browser role, no row rewritten', !/\bgrant\b/i.test(code) && !/\b(delete\s+from|truncate|insert\s+into\s+public\.production_notification_intents|update\s+public\.)/i.test(code.replace(/create or replace function[\s\S]*?\$fn\$;/g, '')));

const PG_BIN = '/usr/lib/postgresql/16/bin';
if (!(fs.existsSync(path.join(PG_BIN, 'postgres')) && fs.existsSync(path.join(PG_BIN, 'initdb')))) {
  if (process.env.TRIAL_V2_REQUIRE_POSTGRES === '1') { failed += 1; console.log('  FAIL PostgreSQL 16 required but not installed'); }
  else console.log('SKIP PostgreSQL proof: PostgreSQL 16 not installed');
} else {
  console.log('notify-skipped-migration: PostgreSQL');
  const asRoot = typeof process.getuid === 'function' && process.getuid() === 0;
  const dir = fs.mkdtempSync(path.join(asRoot ? '/var/tmp' : os.tmpdir(), 'notify-skip-'));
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
  try {
    assert.equal(as(path.join(PG_BIN, 'initdb'), ['-D', data, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--no-locale']).status, 0);
    assert.equal(as(path.join(PG_BIN, 'pg_ctl'), ['-D', data, '-o', `-p ${port} -k ${dir} -c listen_addresses=''`, '-l', path.join(dir, 'log'), '-w', 'start']).status, 0);
    started = true;
    run('postgres', 'create database t');
    q(`create role anon; create role authenticated; create role service_role bypassrls;
       create extension if not exists pgcrypto;
       create table public.clients (slug text primary key);
       create table public.deliverables (id text primary key);
       create table public.deliverable_events (id bigint primary key);
       create table public.production_comments (id text primary key);
       create table public.team_members (id uuid primary key);
       insert into public.clients values ('fixture-client'); insert into public.deliverables values ('del_f1'); insert into public.deliverable_events values (11), (12);`);
    const part = (from, to) => { const a = base.indexOf(from), b = base.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return base.slice(a, b); };
    q(part('create table if not exists public.production_notification_intents', 'create index'));
    q(part('create table if not exists public.production_notification_delivery_receipts', ');\n') + ');');
    q(fnBody(base, 'production_notification_intent_guard'));
    q(`create trigger production_notification_intent_guard before insert or update on public.production_notification_intents for each row execute function public.production_notification_intent_guard();`);
    q(fnBody(base, 'production_notification_record_delivery'));
    q(fnBody(base, 'production_notification_health_summary'));
    q(`revoke all on function public.production_notification_record_delivery(uuid,integer,text,text,text), public.production_notification_health_summary() from public, anon, authenticated;
       grant execute on function public.production_notification_record_delivery(uuid,integer,text,text,text), public.production_notification_health_summary() to service_role;`);
    const ins = (id, state, ev = 11) => q(`begin; select set_config('app.production_notification_write','1',true);
      insert into public.production_notification_intents (id, intent_key, kind, state, client_slug, deliverable_id, source_event_id, destination_kind, destination_channel_id, message, attempt_count)
      values ('${id}', 'trial:${id.slice(-4)}', 'status_tweak', '${state}', 'fixture-client', 'del_f1', ${ev}, 'client_creative_channel', 'C1234567890', '{"text":"x"}', 1); commit;`);
    ins('00000000-0000-4000-8000-000000000001', 'sending');
    const before = run('t', `select public.production_notification_record_delivery('00000000-0000-4000-8000-000000000001', 1, 'skipped', null, 'trial_route_superseded');`, true);
    ok('before this file: skipped is refused (why it is needed)', before.status !== 0 && /outcome_invalid/.test(before.stderr));
    q(read(FILE)); q(read(FILE));
    ok('applies, and applies again unchanged', true);
    ok('the applied-when query answers true', q(mig.split('\n')[0].replace('-- ef-auto-deploy-applied-when: ', '') + ';') === 't');
    q(`select public.production_notification_record_delivery('00000000-0000-4000-8000-000000000001', 1, 'skipped', null, 'trial_route_superseded');`);
    ok('a sending intent records skipped, with its failure code and no receipt id',
      q(`select state || '|' || coalesce(last_failure_code,'') || '|' || coalesce(provider_message_id,'none') from public.production_notification_intents`) === 'skipped|trial_route_superseded|none'
      && q(`select outcome || '|' || failure_code from public.production_notification_delivery_receipts`) === 'skipped|trial_route_superseded');
    const h = JSON.parse(q(`select public.production_notification_health_summary()`));
    ok('the health summary counts a skipped intent nowhere', h.total_open === 0 && h.blocked === 0 && h.unknown === 0);
    ins('00000000-0000-4000-8000-000000000002', 'sending', 12);
    const bad = run('t', `select public.production_notification_record_delivery('00000000-0000-4000-8000-000000000002', 1, 'dropped', null, 'x_y');`, true);
    ok('any other outcome is still refused', bad.status !== 0 && /outcome_invalid/.test(bad.stderr));
    const noCode = run('t', `select public.production_notification_record_delivery('00000000-0000-4000-8000-000000000002', 1, 'skipped', null, null);`, true);
    ok('skipped without a failure code is refused', noCode.status !== 0 && /failure_code_invalid/.test(noCode.stderr));
    const again = run('t', `select public.production_notification_record_delivery('00000000-0000-4000-8000-000000000001', 1, 'sent', '1788800000.000001', null);`, true);
    ok('a skipped intent cannot be recorded again', again.status !== 0 && /claim_missing/.test(again.stderr));
    ok('grants unchanged: service_role only', q(`select has_function_privilege('service_role','public.production_notification_record_delivery(uuid,integer,text,text,text)','execute')
      and not has_function_privilege('anon','public.production_notification_health_summary()','execute')`) === 't');
  } catch (e) {
    failed += 1;
    console.log('  FAIL ' + (e && e.message ? e.message.split('\n')[0] : e));
  } finally {
    if (started) as(path.join(PG_BIN, 'pg_ctl'), ['-D', data, '-m', 'immediate', 'stop']);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_e) { /* best effort */ }
  }
}
console.log(`\nnotify-skipped-migration: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
