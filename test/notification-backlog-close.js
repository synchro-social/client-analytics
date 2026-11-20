'use strict';
/*
 * OPEN_REPAIRS 736: migrations/2026-11-20-notification-backlog-close.sql closes the held team updates as `skipped`
 * (failure code backlog_closed_not_sent) instead of posting them, and lets a row with no destination be skipped.
 *   1. Offline: header (applied-when, held, cutoff), no function replaced, nothing granted, nothing inserted or deleted.
 *   2. With PostgreSQL 16 (required with BACKLOG_CLOSE_REQUIRE_POSTGRES=1): the outbox tables, guard and functions from
 *      the 2026-09-09 file plus the skipped-outcome file, fictional intents, then this file twice: every blocked intent
 *      from before the cutoff is skipped, one blocked after it is left alone, pending and sent rows are untouched, no
 *      destination or message changes, the health summary counts only the later block, a closed intent can be neither
 *      claimed nor released, and a row with no destination still cannot be pending. No backend.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const FILE = 'migrations/2026-11-20-notification-backlog-close.sql';
const BASE = 'migrations/2026-09-09-native-notification-outbox.sql';
const SKIP = 'supabase/migrations/20261116200000_notify_skipped_outcome.sql';
let passed = 0;
let failed = 0;
const ok = (name, value) => { if (value) { passed += 1; console.log(`  ok ${name}`); } else { failed += 1; console.log(`  FAIL ${name}`); } };

console.log('notification-backlog-close: offline');
const mig = read(FILE), base = read(BASE);
const code = mig.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
ok('applied-when on line 1 reads the cutoff and the check', /^-- ef-auto-deploy-applied-when: select not exists/.test(mig) && /2026-11-20 16:35:00\+00/.test(mig.split('\n')[0]) && /destination_check/.test(mig.split('\n')[0]));
ok('says who applies it and that nothing is posted', /SOURCE-ONLY until the supervisor applies it/.test(mig) && /Nothing is posted/.test(mig));
ok('one fixed cutoff, used everywhere', (code.match(/timestamptz '([^']+)'/g) || []).every((t) => t === "timestamptz '2026-11-20 16:35:00+00'") && (code.match(/timestamptz '/g) || []).length === 3);
ok('one transaction', /^begin;$/m.test(code) && /^commit;$/m.test(code));
ok('no function replaced, nothing granted', !/create or replace function/i.test(code) && !/\bgrant\b/i.test(code));
ok('the only row change: blocked to skipped, with the one failure code', (code.match(/\bupdate\s+public\.\w+/gi) || []).length === 1
  && /set state = 'skipped', last_failure_code = 'backlog_closed_not_sent', updated_at = now\(\)/.test(code) && !/\b(delete\s+from|truncate|insert\s+into)\b/i.test(code));
ok('no destination, message or kind is written', !/set[^;]*\b(destination_channel_id|message|kind|client_slug)\s*=/i.test(code));
ok('refuses a check it does not know', /is not the 2026-09-09 check/.test(code));
ok('the 2026-09-09 check is the one this file expects', /\(destination_channel_id is null and state = 'blocked'\)\s+or coalesce\(destination_channel_id ~ '\^\[CG\]\[A-Z0-9\]\{8,\}\$', false\)/.test(base));

const PG_BIN = '/usr/lib/postgresql/16/bin';
if (!(fs.existsSync(path.join(PG_BIN, 'postgres')) && fs.existsSync(path.join(PG_BIN, 'initdb')))) {
  if (process.env.BACKLOG_CLOSE_REQUIRE_POSTGRES === '1') { failed += 1; console.log('  FAIL PostgreSQL 16 required but not installed'); }
  else console.log('SKIP PostgreSQL proof: PostgreSQL 16 not installed');
} else {
  console.log('notification-backlog-close: PostgreSQL');
  const asRoot = typeof process.getuid === 'function' && process.getuid() === 0;
  const dir = fs.mkdtempSync(path.join(asRoot ? '/var/tmp' : os.tmpdir(), 'backlog-close-'));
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
  const fnBody = (src, name) => (src.match(new RegExp(`create or replace function public\\.${name}\\([\\s\\S]*?\\n\\$fn\\$;`)) || [''])[0];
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
       insert into public.clients values ('fixture-client'); insert into public.deliverables values ('del_f1');
       insert into public.deliverable_events select g from generate_series(11, 20) g;`);
    const part = (from, to) => { const a = base.indexOf(from), b = base.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return base.slice(a, b); };
    q(part('create table if not exists public.production_notification_intents', 'create index'));
    q(part('create table if not exists public.production_notification_delivery_receipts', ');\n') + ');');
    q(fnBody(base, 'production_notification_intent_guard'));
    q(`create trigger production_notification_intent_guard before insert or update on public.production_notification_intents for each row execute function public.production_notification_intent_guard();`);
    q(fnBody(base, 'production_notification_record_delivery'));
    q(fnBody(base, 'production_notification_health_summary'));
    q(`revoke all on function public.production_notification_record_delivery(uuid,integer,text,text,text), public.production_notification_health_summary() from public, anon, authenticated;
       grant execute on function public.production_notification_record_delivery(uuid,integer,text,text,text), public.production_notification_health_summary() to service_role;`);
    const early = run('t', read(FILE), true);
    ok('refuses before the skipped state exists', early.status !== 0 && /notify_skipped_outcome\.sql first/.test(early.stderr));
    q(read(SKIP));
    const ins = (n, state, ev, dest, code2, when) => q(`begin; select set_config('app.production_notification_write','1',true);
      insert into public.production_notification_intents (id, intent_key, kind, state, client_slug, deliverable_id, source_event_id, destination_kind, destination_channel_id, last_failure_code, message, created_at${state === 'sent' ? ', provider_message_id, sent_at' : ''})
      values ('00000000-0000-4000-8000-00000000000${n}', 'fixture:${n}', 'status_tweak', '${state}', 'fixture-client', 'del_f1', ${ev}, 'client_creative_channel',
        ${dest ? `'${dest}'` : 'null'}, ${code2 ? `'${code2}'` : 'null'}, '{"text":"x"}', timestamptz '${when}'${state === 'sent' ? ", '1788800000.000001', now()" : ''}); commit;`);
    ins(1, 'blocked', 11, null, null, '2026-11-06 10:00:00+00');
    ins(2, 'blocked', 12, null, 'destination_withdrawn_creative_channel_migration', '2026-09-18 10:00:00+00');
    ins(3, 'blocked', 13, 'CFIXTURE001', 'slack_api_rejected', '2026-09-18 11:00:00+00');
    ins(4, 'blocked', 14, null, null, '2026-11-20 16:34:59+00');
    ins(5, 'blocked', 15, null, null, '2026-11-20 16:35:00+00');
    ins(6, 'pending', 16, 'CFIXTURE001', null, '2026-11-19 10:00:00+00');
    ins(7, 'sent', 17, 'CFIXTURE001', null, '2026-11-19 10:00:00+00');
    const snapshot = () => q(`select string_agg(id::text || destination_kind || coalesce(destination_channel_id,'-') || message::text || kind || created_at::text, '|' order by id) from public.production_notification_intents`);
    const before = snapshot();
    const noDest = run('t', `begin; select set_config('app.production_notification_write','1',true); update public.production_notification_intents set state = 'skipped', last_failure_code = 'x_y' where id = '00000000-0000-4000-8000-000000000001'; commit;`, true);
    ok('before this file: a held intent with no destination cannot be closed (why it is needed)', noDest.status !== 0 && /destination_check/.test(noDest.stderr));
    const first = run('t', read(FILE), true);
    ok('applies, and prints the count by the code each row carried', first.status === 0
      && /nothing posted: 4 \(no failure code: 2, withdrawn 2026-09-18: 1, refused by Slack: 1, other: 0\)/.test(first.stderr));
    const second = run('t', read(FILE), true);
    ok('applies again and closes 0', second.status === 0 && /nothing posted: 0 /.test(second.stderr));
    ok('the applied-when query answers true', q(mig.split('\n')[0].replace('-- ef-auto-deploy-applied-when: ', '') + ';') === 't');
    ok('every blocked intent from before the cutoff is skipped with the one code', q(`select count(*) from public.production_notification_intents
      where state = 'skipped' and last_failure_code = 'backlog_closed_not_sent' and right(id::text, 1) in ('1','2','3','4')`) === '4');
    ok('an intent blocked at or after the cutoff is left alone', q(`select state || coalesce(last_failure_code, '') from public.production_notification_intents where right(id::text, 1) = '5'`) === 'blocked');
    ok('pending and sent rows are untouched', q(`select string_agg(state, ',' order by id) from public.production_notification_intents where right(id::text, 1) in ('6','7')`) === 'pending,sent');
    ok('no destination, message, kind or date changed', snapshot() === before);
    ok('no delivery receipt was written (nothing was sent)', q(`select count(*) from public.production_notification_delivery_receipts`) === '0');
    const h = JSON.parse(q(`select public.production_notification_health_summary()`));
    ok('the health summary counts only the later block', h.blocked === 1);
    const stillNo = run('t', `begin; select set_config('app.production_notification_write','1',true); update public.production_notification_intents set state = 'pending' where id = '00000000-0000-4000-8000-000000000001'; commit;`, true);
    ok('a row with no destination still cannot become pending', stillNo.status !== 0 && /destination_check/.test(stillNo.stderr));
    ok('nothing claimable was created', q(`select count(*) from public.production_notification_intents where state in ('pending','retryable') and right(id::text, 1) <> '6'`) === '0');
  } catch (e) {
    failed += 1;
    console.log('  FAIL ' + (e && e.message ? e.message.split('\n')[0] : e));
  } finally {
    if (started) as(path.join(PG_BIN, 'pg_ctl'), ['-D', data, '-m', 'immediate', 'stop']);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_e) { /* best effort */ }
  }
}
console.log(`\nnotification-backlog-close: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
