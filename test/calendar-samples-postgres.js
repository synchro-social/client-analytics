'use strict';
/*
 * SAMPLES IN THE CALENDAR (repairs, samples-in-the-calendar): the real migration
 * supabase/migrations/20261226030000_calendar_samples.sql and its undo, on a real, disposable PostgreSQL. Invented rows only.
 *
 *  - a card marked as a sample has no day, whoever writes it, and the rest of that save lands;
 *  - every other card keeps its day; a sample made into a post can have one;
 *  - the onboarding list counts samples of either kind, its other columns do not move, and it can run twice;
 *  - nobody can call the trigger's function; the undo puts the list back and keeps the cards.
 */
const DAY = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);   // n days from today
const fs = require('node:fs');
const path = require('node:path');
const { bootCluster, connectionEnv, psqlAsync, MIGRATIONS } = require('../scripts/native-intake-manifest/harness');

if (process.env.F63_REQUIRE_POSTGRES !== '1') {
  console.log('SKIP calendar samples: F63 disposable PostgreSQL required');
  process.exit(0);
}
const host = process.env.F42_REHEARSAL_SOCKET || process.env.F42_REHEARSAL_PGHOST || process.env.PGHOST || '';
if (host !== '' && !['localhost', '127.0.0.1', '::1'].includes(host) && !host.startsWith('/')) {
  throw Error('requires loopback or self-managed disposable PostgreSQL');
}
for (const key of ['PGHOSTADDR', 'PGSERVICE', 'PGSERVICEFILE']) delete process.env[key];
void MIGRATIONS;

const FILE = path.resolve(__dirname, '../supabase/migrations/20261226030000_calendar_samples.sql');
const UNDO = FILE.replace('.sql', '.ROLLBACK.sql');
let passed = 0, failed = 0;
const ok = (name, value, said) => { if (value) { passed += 1; console.log('  ok ' + name); } else { failed += 1; console.log('  FAIL ' + name + (said === undefined ? '' : ': ' + said)); } };

(async () => {
  const cluster = bootCluster();
  try {
    const env = connectionEnv(cluster);
    const run = async sql => { const r = await psqlAsync(env, sql); if (r.status !== 0) throw Error(r.stderr.trim()); return r.stdout.trim(); };
    await run(`do $$ begin create role anon; exception when duplicate_object then null; end $$;
      do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
      do $$ begin create role service_role; exception when duplicate_object then null; end $$;
      drop view if exists public.client_resource_status_v1;
      drop table if exists public.calendar_posts, public.sample_reviews, public.client_profiles cascade;
      create table public.client_profiles (slug text primary key);
      create table public.sample_reviews (client text, id text);
      create table public.calendar_posts (client text, id text, name text, scheduled_date text, primary key (client, id));
      insert into public.client_profiles values ('fx-old'), ('fx-new'), ('fx-none');
      insert into public.sample_reviews values ('fx-old', 's1');
      insert into public.calendar_posts values ('fx-new', 'p1', 'A post', '${DAY(4)}');
      create view public.client_resource_status_v1 with (security_invoker = false) as
        select p.slug as client_slug, (exists (select 1 from public.calendar_posts cp where cp.client = p.slug)) as cards_present,
          (exists (select 1 from public.sample_reviews sr where sr.client = p.slug)) as samples_present, 'x'::text as last_col
        from public.client_profiles p;
      revoke all on public.client_resource_status_v1 from public, anon, authenticated;
      grant select on public.client_resource_status_v1 to service_role;`);
    const list = () => run(`select string_agg(client_slug || '=' || cards_present || '/' || samples_present || '/' || last_col, ' ' order by client_slug) from public.client_resource_status_v1`);
    const day = id => run(`select name || '|' || coalesce(scheduled_date, 'null') || '|' || coalesce(sample, 'null') from public.calendar_posts where id = '${id}'`);
    const before = await list();
    await run(fs.readFileSync(FILE, 'utf8'));
    ok('nothing moves for the cards that were there', await list() === before && await day('p1') === `A post|${DAY(4)}|null`);

    await run(`insert into public.calendar_posts (client, id, name, scheduled_date, sample) values ('fx-new', 's1', 'Sample', '${DAY(5)}', '1')`);
    ok('a sample made with a day has none', await day('s1') === 'Sample||1', await day('s1'));
    await run(`update public.calendar_posts set name = 'Sample: one', scheduled_date = '${DAY(6)}' where id = 's1'`);
    ok('a day set later is dropped and the rest lands', await day('s1') === 'Sample: one||1', await day('s1'));
    await run(`update public.calendar_posts set scheduled_date = '${DAY(7)}' where id = 'p1'`);
    ok('a post keeps its day', await day('p1') === `A post|${DAY(7)}|null`);
    ok('the onboarding list counts it', await list() === 'fx-new=true/true/x fx-none=false/false/x fx-old=false/true/x', await list());
    await run(`update public.calendar_posts set sample = '1' where id = 'p1'`);
    ok('a post made into a sample loses its day', await day('p1') === 'A post||1');
    await run(`update public.calendar_posts set sample = '', scheduled_date = '${DAY(8)}' where id = 'p1'`);
    ok('a sample made into a post can have one', await day('p1') === `A post|${DAY(8)}|`);

    const rights = await run(`select concat_ws(',', has_function_privilege('anon', f, 'execute'), has_function_privilege('authenticated', f, 'execute'), has_function_privilege('service_role', f, 'execute'),
      has_table_privilege('anon', v, 'select'), has_table_privilege('authenticated', v, 'select'), has_table_privilege('service_role', v, 'select')) from (select 'public.calendar_sample_keep_v1()' f, 'public.client_resource_status_v1' v) x`);
    ok('nobody calls the function, and the list keeps its readers', rights === 'f,f,f,f,f,t', rights);
    await run(fs.readFileSync(FILE, 'utf8'));
    ok('running it twice changes nothing', await list() === 'fx-new=true/true/x fx-none=false/false/x fx-old=false/true/x');

    await run(fs.readFileSync(UNDO, 'utf8'));
    ok('the undo puts the list back and keeps the cards', await list() === before
      && await run('select count(*) from public.calendar_posts') === '2'
      && await run(`select count(*) from information_schema.columns where table_name = 'calendar_posts' and column_name = 'sample'`) === '0');
  } finally { if (cluster && typeof cluster.stop === 'function') cluster.stop(); }
  console.log(`calendar samples: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
