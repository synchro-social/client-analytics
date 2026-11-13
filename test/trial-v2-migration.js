'use strict';
/*
 * Trial version card, step 1a-bis: supabase/migrations/20261109170000_trial_version_card_v2.sql adds the ten columns of
 * plan section 7.1 and trial_rules_decide, and nothing else.
 *
 *   1. Offline: the header (cope marker, applied-when, rollback), exactly the ten columns, no data rewrite, no grant to
 *      a browser role, the revoke names all four roles, the read-back.
 *   2. With PostgreSQL 16 (required with TRIAL_V2_REQUIRE_POSTGRES=1): applies the trial tables' migration chain in a
 *      throwaway cluster, then this file twice, and proves the columns, their checks, that existing rows read as today,
 *      the applied-when query, that no table privilege changed, that only service_role may EXECUTE the function, and
 *      the function's rules: decides once, writes the conversion's parts in the same transaction, decides nothing when
 *      a version moved, refuses parts for v1 or for a version it did not read. Invented values only; no backend.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const FILE = 'supabase/migrations/20261109170000_trial_version_card_v2.sql';
const CHAIN = [
  'supabase/migrations/20261026200000_studio_trial_versions.sql',
  'supabase/migrations/20261027090000_trial_reels.sql',
  'supabase/migrations/20261028150000_trial_reels_client_pass.sql',
  'supabase/migrations/20261102200000_trial_version_fields.sql',
];
const COLS_V = ['cta', 'parts'];
const COLS_C = ['rules', 'swap_record', 'swap_count', 'trial_closed_at', 'card_updated_at_off', 'scheduled_at', 'card_letter', 'route_written'];
let passed = 0;
let failed = 0;
const ok = (name, value) => {
  if (value) { passed += 1; console.log(`  ok ${name}`); }
  else { failed += 1; console.log(`  FAIL ${name}`); }
};

console.log('trial-v2-migration: offline');
const mig = read(FILE);
const code = mig.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
const appliedWhen = (mig.match(/^-- ef-auto-deploy-applied-when: (.+)$/m) || [])[1] || '';
ok('carries the cope marker', /^-- ef-auto-deploy: functions-cope-without-this$/m.test(mig));
ok('says how to tell it is applied (all ten columns and the function)', [...COLS_V, ...COLS_C].every((c) => appliedWhen.includes(`'${c}'`)) && /= 10/.test(appliedWhen) && /trial_rules_decide/.test(appliedWhen));
ok('gives a rollback for every column and the function', [...COLS_V, ...COLS_C].every((c) => new RegExp(`drop column if exists ${c}\\b`).test(mig)) && /drop function if exists public\.trial_rules_decide/.test(mig));
ok('adds exactly the ten columns', (code.match(/add column if not exists/g) || []).length === 10
  && [...COLS_V, ...COLS_C].every((c) => new RegExp(`add column if not exists ${c}\\b`).test(code)));
ok('no calendar_posts column (calendar-upsert\'s allow-list stays frozen)', !/calendar_posts/.test(code));
ok('no sent_at (plan 7.1)', !/sent_at/.test(code));
ok('rewrites no row at migration time', !/\b(delete\s+from|truncate|insert\s+into)\b/i.test(code)
  && !/^\s*update\s+public\.(studio_trial_versions|trial_reel_cards)\b/im.test(code.replace(/create or replace function[\s\S]*?\$fn\$;/, '')));
ok('no grant to a browser role', !/grant[^;]*to[^;]*\b(anon|authenticated|public)\b/i.test(code));
ok('the function revoke names all four roles', /revoke all on function public\.trial_rules_decide\([^)]*\) from public, anon, authenticated, service_role;/.test(code));
ok('EXECUTE granted to service_role only', (code.match(/\bgrant\s/gi) || []).length === 1 && /grant execute on function public\.trial_rules_decide\([^)]*\) to service_role;/.test(code));
ok('security invoker with a fixed search_path', /security invoker/.test(code) && /set search_path = public, pg_temp/.test(code) && !/security definer/i.test(code));
ok('the read-back names all four roles', ['anon', 'authenticated', 'service_role'].every((r) => code.includes(`'${r}'::regrole`)) && /0::oid/.test(code));
ok('stops plainly when the chain is missing', /raise exception 'Apply supabase\/migrations\/20261102200000_trial_version_fields\.sql first/.test(code));

const PG_BIN = '/usr/lib/postgresql/16/bin';
const haveServer = fs.existsSync(path.join(PG_BIN, 'postgres')) && fs.existsSync(path.join(PG_BIN, 'initdb'));
if (!haveServer) {
  if (process.env.TRIAL_V2_REQUIRE_POSTGRES === '1') { failed += 1; console.log('  FAIL PostgreSQL 16 required but not installed'); }
  else console.log('SKIP PostgreSQL proof: PostgreSQL 16 not installed');
} else {
  console.log('trial-v2-migration: PostgreSQL');
  const asRoot = typeof process.getuid === 'function' && process.getuid() === 0;
  const base = fs.mkdtempSync(path.join(asRoot ? '/var/tmp' : os.tmpdir(), 'trial-v2-'));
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
  const acl = (t) => `select coalesce(string_agg(a.grantee::regrole::text || ':' || a.privilege_type, ',' order by 1), '')
    from pg_class c, aclexplode(c.relacl) a where c.oid = 'public.${t}'::regclass and a.grantee <> c.relowner;`;
  const FN = 'public.trial_rules_decide';
  try {
    assert.equal(as(path.join(PG_BIN, 'initdb'), ['-D', data, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--no-locale']).status, 0);
    assert.equal(as(path.join(PG_BIN, 'pg_ctl'), ['-D', data, '-o', `-p ${port} -k ${base} -c listen_addresses=''`, '-l', path.join(base, 'log'), '-w', 'start']).status, 0);
    started = true;
    run('postgres', 'create database t');
    q(`create role anon; create role authenticated; create role service_role bypassrls;`);

    const early = run('t', mig, true);
    ok('refuses plainly before the trial tables exist', early.status !== 0 && /Apply supabase\/migrations\/20261102200000/.test(early.stderr));

    for (const f of CHAIN) q(read(f));
    q(`insert into public.trial_reel_cards (client, post_id, enabled) values ('sidneylaruel', 'p1', true), ('sidneylaruel', 'p2', true);
       insert into public.studio_trial_versions (id, client, video, letter, member, post_id, status) values
         ('00000000-0000-4000-8000-00000000000a', 'sidneylaruel', 'p1', 'A', 'tester', 'p1', 'waiting'),
         ('00000000-0000-4000-8000-00000000000b', 'sidneylaruel', 'p1', 'B', 'tester', 'p1', 'waiting'),
         ('00000000-0000-4000-8000-0000000000c2', 'sidneylaruel', 'p2', 'A', 'tester', 'p2', 'waiting');`);
    const aclBefore = [acl('trial_reel_cards'), acl('studio_trial_versions')].map(q);
    q(mig);
    q(mig);
    ok('applies, and applies again unchanged', true);
    const cols = q(`select string_agg(table_name || '.' || column_name, ',' order by table_name, column_name) from information_schema.columns
      where table_schema = 'public' and ((table_name = 'studio_trial_versions' and column_name in ('cta', 'parts'))
        or (table_name = 'trial_reel_cards' and column_name in (${COLS_C.map((c) => `'${c}'`).join(',')})));`);
    ok('the ten columns exist', cols.split(',').length === 10);
    ok('existing rows read as today: every new column null (swap_count 0)', q(`select count(*) from public.trial_reel_cards where rules is null and swap_record is null and swap_count = 0
      and trial_closed_at is null and card_updated_at_off is null and scheduled_at is null and card_letter is null and route_written is null;`) === '2'
      && q(`select count(*) from public.studio_trial_versions where cta is null and parts is null;`) === '3');
    ok('the applied-when query answers true', q(appliedWhen + ';') === 't');
    ok('no table privilege changed', q(acl('trial_reel_cards')) === aclBefore[0] && q(acl('studio_trial_versions')) === aclBefore[1]
      && aclBefore[0] === 'service_role:INSERT,service_role:SELECT,service_role:UPDATE');
    for (const role of ['anon', 'authenticated']) {
      const r = run('t', `set role ${role}; select ${FN}('sidneylaruel', 'p1', 'v2', 'A', '{}', '{}');`, true);
      ok(`${role} cannot EXECUTE trial_rules_decide`, r.status !== 0 && /permission denied/.test(r.stderr));
      const r2 = run('t', `set role ${role}; select rules from public.trial_reel_cards;`, true);
      ok(`${role} cannot read the new columns`, r2.status !== 0 && /permission denied/.test(r2.stderr));
    }
    ok('public holds no EXECUTE', q(`select count(*) from pg_proc p, aclexplode(p.proacl) a where p.oid = '${FN}(text,text,text,text,jsonb,jsonb)'::regprocedure and a.grantee = 0;`) === '0');

    const bad = (t, sql) => run('t', `update public.${t} set ${sql};`, true).status !== 0;
    ok('rules only v1 or v2', bad('trial_reel_cards', `rules = 'v3'`) && !bad('trial_reel_cards', `rules = null`));
    ok('card_letter only A to E (F and G stay valid on version rows, not as the card)', bad('trial_reel_cards', `card_letter = 'F'`) && !bad('trial_reel_cards', `card_letter = null`));
    ok('swap_record must be an object with state pending or done', bad('trial_reel_cards', `swap_record = '[]'`) && bad('trial_reel_cards', `swap_record = '{"state":"half"}'`)
      && bad('trial_reel_cards', `swap_record = '{}'`) && !bad('trial_reel_cards', `swap_record = null`));
    ok('swap_count never negative', bad('trial_reel_cards', `swap_count = -1`));
    ok('parts must be an object', bad('studio_trial_versions', `parts = '[]'`) && bad('studio_trial_versions', `parts = '"x"'`));
    ok('cta 1 to 1000 characters', bad('studio_trial_versions', `cta = ''`) && bad('studio_trial_versions', `cta = repeat('a', 1001)`) && !bad('studio_trial_versions', `cta = null`));

    const call = (args) => run('t', `set role service_role; select coalesce(${FN}(${args}), '<null>');`, true);
    const seen = (post) => q(`select jsonb_object_agg(id::text, updated_at)::text from public.studio_trial_versions where post_id = '${post}';`);
    const S1 = seen('p1');
    const partsB = `{"00000000-0000-4000-8000-00000000000b": {"video": {"smm_ok_at": "2026-11-09T10:00:00Z", "kasper_skipped": true}}}`;
    let r = call(`'sidneylaruel', 'p1', 'v1', 'A', '${partsB}', '${S1}'`);
    ok('v1 with parts is refused', r.status !== 0 && /v1_writes_no_parts/.test(r.stderr));
    r = call(`'sidneylaruel', 'p1', 'v2', 'F', '{}', '${S1}'`);
    ok('a card_letter outside A to E is refused', r.status !== 0 && /card_letter_invalid/.test(r.stderr));
    r = call(`'sidneylaruel', 'p1', 'v2', 'A', '{"00000000-0000-4000-8000-0000000000c2": {}}', '${S1}'`);
    ok('parts for a version the caller did not read are refused', r.status !== 0 && /parts_for_unread_version/.test(r.stderr));
    q(`update public.studio_trial_versions set updated_at = now() + interval '1 second' where letter = 'B' and post_id = 'p1';`);
    r = call(`'sidneylaruel', 'p1', 'v2', 'A', '${partsB}', '${S1}'`);
    ok('a version that moved since the read decides nothing (null), and writes nothing', r.status === 0 && r.stdout.trim().split('\n').pop() === '<null>'
      && q(`select coalesce(rules, '-') || coalesce(card_letter, '-') from public.trial_reel_cards where post_id = 'p1';`) === '--'
      && q(`select count(*) from public.studio_trial_versions where parts is not null;`) === '0');
    const S1b = seen('p1');
    r = call(`'SidneyLaruel', 'p1', 'v2', 'B', '${partsB}', '${S1b}'`);
    ok('decides v2 (client matched without regard to case)', r.status === 0 && r.stdout.trim().split('\n').pop() === 'v2');
    ok('... and writes rules, card_letter and the conversion\'s parts together', q(`select rules || card_letter from public.trial_reel_cards where post_id = 'p1';`) === 'v2B'
      && q(`select parts->'video'->>'kasper_skipped' from public.studio_trial_versions where letter = 'B' and post_id = 'p1';`) === 'true'
      && q(`select count(*) from public.studio_trial_versions where letter = 'A' and post_id = 'p1' and parts is null;`) === '1');
    r = call(`'sidneylaruel', 'p1', 'v1', 'A', '{}', '${seen('p1')}'`);
    ok('decided only once: a second call returns the stored rules and changes nothing', r.status === 0 && r.stdout.trim().split('\n').pop() === 'v2'
      && q(`select rules || card_letter from public.trial_reel_cards where post_id = 'p1';`) === 'v2B');
    r = call(`'sidneylaruel', 'nope', 'v2', 'A', '{}', '{}'`);
    ok('no switch row: decides nothing', r.status === 0 && r.stdout.trim().split('\n').pop() === '<null>');
    r = call(`'sidneylaruel', 'p2', 'v1', 'A', null, '${seen('p2')}'`);
    ok('decides v1 with no parts', r.status === 0 && r.stdout.trim().split('\n').pop() === 'v1' && q(`select rules from public.trial_reel_cards where post_id = 'p2';`) === 'v1');
  } catch (e) {
    failed += 1;
    console.log('  FAIL PostgreSQL proof: ' + (e && e.message || e));
  } finally {
    if (started) as(path.join(PG_BIN, 'pg_ctl'), ['-D', data, '-m', 'immediate', 'stop']);
    fs.rmSync(base, { recursive: true, force: true });
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
