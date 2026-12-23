'use strict';
/*
 * ARCHIVING OR RESTORING A CARD MOVES ITS TASKS IN THE SAME SAVE (docs/ops/repairs/2026-12-23-calendar-and-client-link-faults.md),
 * on a real, disposable PostgreSQL: supabase/migrations/20261224020000_archive_moves_tasks_with_card.sql together with the live
 * status bridges. All ids are invented. Every check is the card's one save and nothing after it: that is a page closed at once.
 *
 * Calendar cards and samples alike. The rules of a restore are the approved ones (docs/plans/2026-09-29-calendar-unarchive.md, 3.4).
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { bootCluster, MIGRATIONS, jsonRows, scalar } = require('../scripts/native-intake-manifest/harness');

if (process.env.F63_REQUIRE_POSTGRES !== '1') {
  console.log('SKIP archive moves tasks: F63 disposable PostgreSQL required');
  process.exit(0);
}
const host = process.env.F42_REHEARSAL_SOCKET || process.env.F42_REHEARSAL_PGHOST || process.env.PGHOST || '';
if (host !== '' && !['localhost', '127.0.0.1', '::1'].includes(host) && !host.startsWith('/')) {
  throw Error('requires loopback or self-managed disposable PostgreSQL');
}
for (const key of ['PGHOSTADDR', 'PGSERVICE', 'PGSERVICEFILE']) delete process.env[key];

let cluster, passed = 0, failed = 0;
const ok = (name, value) => { if (value) { passed += 1; console.log('  ok ' + name); } else { failed += 1; console.log('  FAIL ' + name); } };
const LIVE = path.resolve(__dirname, '..', 'supabase', 'migrations');
const status = (id) => scalar(cluster, `select status from public.deliverables where id = '${id}'`);
const lines = (id) => jsonRows(cluster, `select action, from_status, to_status, actor, source from public.deliverable_events where deliverable_id = '${id}' and action <> 'create' order by id`);
let n = 0;
const KINDS = {
  calendar: { table: 'calendar_posts', events: 'calendar_post_events', ref: 'post_id', origin: 'calendar', surface: 'calendar' },
  sample: { table: 'sample_reviews', events: 'sample_review_events', ref: 'sample_id', origin: 'samples', surface: 'sxr' },
};
/* One card with its two tasks, at the statuses given. */
function card(k, video, graphic) {
  const id = 'card-' + (++n);
  cluster.exec(`
    insert into public.${k.table}(id, client, status, video_status, graphic_status, updated_at)
      values ('${id}', 'fixture-client', 'In Progress', 'In Progress', 'In Progress', '2026-12-23T00:00:00.000Z');
    insert into public.deliverables(id, batch_id, client_slug, team, kind, title, status, origin, card_id)
      values ('${id}-v', 'batch-v', 'fixture-client', 'video', 'video', 'Fixture card', '${video}', '${k.origin}', '${id}'),
             ('${id}-g', 'batch-g', 'fixture-client', 'graphics', 'thumbnail', 'Fixture card', '${graphic}', '${k.origin}', '${id}');
    update public.${k.table} set video_deliverable_id = '${id}-v', graphic_deliverable_id = '${id}-g' where id = '${id}';`);
  return id;
}
/* The one save the upsert function makes, and its own history line after it. */
const save = (k, id, word) => cluster.exec(`update public.${k.table} set status = '${word}', updated_at = to_char(clock_timestamp() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') where id = '${id}';`
  + (word === 'Archived' ? `insert into public.${k.events}(client, ${k.ref}, action, to_status, source) values ('fixture-client', '${id}', 'archive', 'Archived', 'ui');` : ''));
const both = (id) => status(id + '-v') + ' ' + status(id + '-g');
const cardWord = (k, id) => scalar(cluster, `select status from public.${k.table} where id = '${id}'`);

try {
  cluster = bootCluster();
  for (const file of ['2026-07-03-a1-calendar-upsert.sql', 'calendar-status-at-migration.sql', 'sample-reviews-migration.sql']) cluster.runFile(path.join(MIGRATIONS, file));
  cluster.exec(['calendar_posts', 'sample_reviews'].flatMap((t) => ['video_status', 'graphic_status', 'caption_status', 'client_video_approved_at', 'client_graphic_approved_at', 'kasper_approved_at', 'updated_at', 'video_deliverable_id', 'graphic_deliverable_id']
    .map((c) => `alter table public.${t} add column if not exists ${c} text;`)).join('\n') + `
    alter table public.calendar_posts add column if not exists order_index numeric;
    alter table public.sample_reviews add column if not exists video_status_at timestamptz, add column if not exists graphic_status_at timestamptz;
    insert into public.batches(id, client_slug, team, name, status, purpose)
    values ('batch-v', 'fixture-client', 'video', 'Fixture batch', 'active', 'calendar'), ('batch-g', 'fixture-client', 'graphics', 'Fixture batch', 'active', 'calendar');`);
  for (const file of ['2026-09-18-native-calendar-status-bridge.sql', '2026-10-01-native-sample-status-bridge.sql', '2026-10-01-calendar-overall-status-bridge.sql']) cluster.runFile(path.join(MIGRATIONS, file));
  if (!process.env.ARCHIVE_WITHOUT_FIX) for (let i = 0; i < 2; i += 1) cluster.runFile(path.join(LIVE, '20261224020000_archive_moves_tasks_with_card.sql'));   // safe to run twice

  for (const [name, k] of Object.entries(KINDS)) {
    let id = card(k, 'client_approval', 'tweak');
    save(k, id, 'Archived');
    ok(`${name}: the archive save alone puts both tasks in Backlog`, both(id) === 'backlog backlog');
    const said = lines(id + '-v').filter((l) => l.action === 'card_archived');
    ok(`${name}: one history line for each, by SyncView, never as a person's status change`, said.length === 1 && said[0].from_status === 'client_approval'
      && said[0].to_status === 'backlog' && said[0].actor === 'SyncView' && said[0].source === 'system' && !lines(id + '-v').some((l) => l.action === 'status_change'));
    ok(`${name}: the card stays archived`, cardWord(k, id) === 'Archived');
    save(k, id, 'Archived');
    ok(`${name}: the same save again adds nothing`, lines(id + '-v').filter((l) => l.action === 'card_archived').length === 1);
    save(k, id, 'In Progress');
    ok(`${name}: the restore save alone puts each back where it was`, both(id) === 'client_approval tweak' && lines(id + '-g').pop().action === 'card_restored');
    ok(`${name}: and the card is live`, cardWord(k, id) !== 'Archived');
    save(k, id, 'Archived'); save(k, id, 'In Progress');
    ok(`${name}: a second round does the same`, both(id) === 'client_approval tweak');

    id = card(k, 'canceled', 'duplicate');
    save(k, id, 'Archived');
    ok(`${name}: a canceled and a duplicate task stay as they are`, both(id) === 'canceled duplicate');
    save(k, id, 'In Progress');
    ok(`${name}: also on the way back`, both(id) === 'canceled duplicate');

    id = card(k, 'posted', 'approved');
    save(k, id, 'Archived'); save(k, id, 'In Progress');
    ok(`${name}: finished tasks come back finished`, both(id) === 'posted approved');

    id = card(k, 'backlog', 'todo');
    save(k, id, 'Archived'); save(k, id, 'In Progress');
    ok(`${name}: a task already in Backlog comes back as To do`, both(id) === 'todo todo');

    // A page from before this file parks the task again, Backlog to Backlog, as an ordinary status change.
    id = card(k, 'smm_approval', 'todo');
    save(k, id, 'Archived');
    cluster.exec(`insert into public.deliverable_events(deliverable_id, batch_id, client_slug, action, from_status, to_status, source, payload)
      values ('${id}-v', 'batch-v', 'fixture-client', 'status_change', 'backlog', 'backlog', 'ui', '{"surface":"${k.surface}"}');`);
    save(k, id, 'In Progress');
    ok(`${name}: a second park from an old page does not lose the first answer`, status(id + '-v') === 'smm_approval');

    // Parked by the page in the old way, before this file: the record is an ordinary status change.
    id = card(k, 'kasper_approval', 'todo');
    cluster.exec(`alter table public.${k.table} disable trigger user;`);
    save(k, id, 'Archived');
    cluster.exec(`alter table public.${k.table} enable trigger user;
      update public.deliverables set status = 'backlog' where id in ('${id}-v', '${id}-g');
      delete from public.deliverable_events where deliverable_id in ('${id}-v', '${id}-g') and action <> 'create';
      insert into public.deliverable_events(deliverable_id, batch_id, client_slug, action, from_status, to_status, source, payload)
      values ('${id}-v', 'batch-v', 'fixture-client', 'status_change', 'kasper_approval', 'backlog', 'ui', '{"surface":"${k.surface}"}');`);
    save(k, id, 'In Progress');
    ok(`${name}: a card archived the old way comes back too, and with no record it is To do`, both(id) === 'kasper_approval todo');

    // Somebody moved the task after the archive.
    id = card(k, 'client_approval', 'client_approval');
    save(k, id, 'Archived');
    cluster.exec(`update public.deliverables set status = 'todo' where id = '${id}-v';
      insert into public.deliverable_events(deliverable_id, batch_id, client_slug, action, from_status, to_status, source, payload)
      values ('${id}-g', 'batch-g', 'fixture-client', 'status_change', 'todo', 'backlog', 'ui', '{"surface":"production"}');`);
    save(k, id, 'In Progress');
    ok(`${name}: a task somebody moved since is left alone`, both(id) === 'todo backlog');

    // A slot that names another card's task.
    const other = card(k, 'todo', 'todo');
    id = card(k, 'todo', 'todo');
    cluster.exec(`update public.${k.table} set video_deliverable_id = '${other}-v', graphic_deliverable_id = null where id = '${id}';`);
    save(k, id, 'Archived');
    ok(`${name}: another card's task is never moved`, status(other + '-v') === 'todo' && status(id + '-v') === 'todo');

    // The task cannot be written: the archive still lands.
    id = card(k, 'todo', 'todo');
    cluster.exec(`create function public.fixture_refuse() returns trigger language plpgsql as $$ begin raise exception 'refused'; end $$;
      create trigger fixture_refuse before update on public.deliverables for each row execute function public.fixture_refuse();`);
    save(k, id, 'Archived');
    ok(`${name}: a task that cannot be moved never stops the archive`, cardWord(k, id) === 'Archived' && both(id) === 'todo todo');
    cluster.exec('drop trigger fixture_refuse on public.deliverables; drop function public.fixture_refuse();');
  }
  ok('no browser role may call the function', Number(scalar(cluster, `select count(*) from pg_proc p, aclexplode(p.proacl) a where p.proname = 'card_archive_moves_tasks' and a.grantee <> p.proowner`)) === 0);
} finally {
  if (cluster) cluster.stop();
}
console.log(`\narchive-moves-tasks-postgres: ${passed} passed, ${failed} failed`);
assert.equal(failed, 0);
