'use strict';
/*
 * A FILE REPLACED ON A CARD REACHES ITS TASK (repairs/2026-12-23-hidden-posts-old-files-warnings.md), on a real, disposable PostgreSQL:
 * supabase/migrations/20261224010000_card_file_reaches_task.sql. All ids and links are invented.
 *
 * A new link on the card goes to the card's own task of that part, on the Calendar and in Samples, with the task's clock held and
 * one history line without the link. Nothing happens for a link taken off, a task that holds no file, a task of another card, the
 * same link, or a save that touches something else; attaching on the task does not come back round; and a task that cannot be
 * written never stops the card's save.
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { bootCluster, MIGRATIONS, jsonRows, scalar } = require('../scripts/native-intake-manifest/harness');

if (process.env.F63_REQUIRE_POSTGRES !== '1') {
  console.log('SKIP card file reaches task: F63 disposable PostgreSQL required');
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
const file = (id) => scalar(cluster, `select coalesce(file_url, '') from public.deliverables where id = '${id}'`);
const clock = (id) => scalar(cluster, `select updated_at from public.deliverables where id = '${id}'`);
const lines = (id) => jsonRows(cluster, `select action, actor, source, payload from public.deliverable_events where deliverable_id = '${id}' and action <> 'create' order by id`);
const set = (table, card, sql) => cluster.exec(`update public.${table} set ${sql} where id = '${card}';`);
let n = 0;
/* One card with its two tasks, each side holding the same links. */
function card(table, video, thumb) {
  const id = 'card-' + (++n), origin = table === 'calendar_posts' ? 'calendar' : 'samples', q = (v) => (v === null ? 'null' : `'${v}'`);
  cluster.exec(`
    insert into public.${table}(id, client, status, asset_url, thumbnail_url) values ('${id}', 'fixture-client', 'In Progress', ${q(video)}, ${q(thumb)});
    insert into public.deliverables(id, batch_id, client_slug, team, kind, title, status, origin, card_id, file_url)
      values ('${id}-v', 'batch-v', 'fixture-client', 'video', 'video', 'Fixture', 'in_progress', '${origin}', '${id}', ${q(video)}),
             ('${id}-g', 'batch-g', 'fixture-client', 'graphics', 'thumbnail', 'Fixture', 'in_progress', '${origin}', '${id}', ${q(thumb)});
    update public.${table} set video_deliverable_id = '${id}-v', graphic_deliverable_id = '${id}-g' where id = '${id}';`);
  return id;
}

try {
  cluster = bootCluster();
  cluster.exec(['calendar_posts', 'sample_reviews'].flatMap((t) => ['asset_url', 'thumbnail_url', 'thumb_rev', 'caption', 'updated_at']
    .map((c) => `alter table public.${t} add column if not exists ${c} text;`)).join('\n') + `
    insert into public.batches(id, client_slug, team, name, status, purpose)
    values ('batch-v', 'fixture-client', 'video', 'Fixture batch', 'active', 'calendar'), ('batch-g', 'fixture-client', 'graphics', 'Fixture batch', 'active', 'calendar');`);
  // The live clock rule: a rename holds it (the function alone, from its own migration).
  const rename = require('node:fs').readFileSync(path.join(MIGRATIONS, '2026-09-23-rename-propagation.sql'), 'utf8').replace(/\r/g, '');
  const at = rename.indexOf('create or replace function public.track_b_deliverable_touch_timestamps()');
  const tag = /as (\$\w*\$)/.exec(rename.slice(at))[1];
  const body = rename.indexOf(tag, at) + tag.length;
  cluster.exec(rename.slice(at, rename.indexOf(tag, body) + tag.length) + ';');
  cluster.runFile(path.join(LIVE, '20261224010000_card_file_reaches_task.sql'));
  cluster.runFile(path.join(LIVE, '20261224010000_card_file_reaches_task.sql'));   // safe to run twice

  for (const table of ['calendar_posts', 'sample_reviews']) {
    let id = card(table, 'https://f.example/v1', 'https://d.example/t1');
    const before = clock(id + '-v');
    set(table, id, `asset_url = 'https://f.example/v2'`);
    ok(`${table}: a new video link reaches the video task only`, file(id + '-v') === 'https://f.example/v2' && file(id + '-g') === 'https://d.example/t1');
    ok(`${table}: the task's clock is held`, clock(id + '-v') === before);
    const said = lines(id + '-v');
    ok(`${table}: one history line, by SyncView, without the link`, said.length === 1 && said[0].action === 'file_from_card' && said[0].actor === 'SyncView'
      && said[0].source === 'system' && !JSON.stringify(said[0]).includes('example') && lines(id + '-g').length === 0);
    set(table, id, `asset_url = 'https://f.example/v3', thumbnail_url = 'https://d.example/t2'`);
    ok(`${table}: both in one save reach both`, file(id + '-v') === 'https://f.example/v3' && file(id + '-g') === 'https://d.example/t2');
    set(table, id, `asset_url = 'https://f.example/v3', caption = 'words'`);
    ok(`${table}: the same link again, or another field, adds nothing`, lines(id + '-v').length === 2);
    set(table, id, `asset_url = '', thumbnail_url = null`);
    ok(`${table}: a link taken off leaves the task`, file(id + '-v') === 'https://f.example/v3' && file(id + '-g') === 'https://d.example/t2');
    set(table, id, `asset_url = 'https://f.example/v4'`);
    ok(`${table}: and the next one put on reaches it`, file(id + '-v') === 'https://f.example/v4');

    id = card(table, null, null);
    set(table, id, `asset_url = 'https://f.example/first', thumbnail_url = 'https://d.example/first'`);
    ok(`${table}: a task that holds no file is left empty`, file(id + '-v') === '' && file(id + '-g') === '' && !lines(id + '-v').length);
  }

  // Tasks that are not this card's.
  const other = card('calendar_posts', 'https://f.example/o', 'https://d.example/o');
  let id = card('calendar_posts', 'https://f.example/m', 'https://d.example/m');
  set('calendar_posts', id, `video_deliverable_id = '${other}-v', graphic_deliverable_id = '${id}-v'`);
  set('calendar_posts', id, `asset_url = 'https://f.example/m2', thumbnail_url = 'https://d.example/m2'`);
  ok('another card\'s task, or a task of the other part, is never written', file(other + '-v') === 'https://f.example/o' && file(id + '-v') === 'https://f.example/m');

  // Attaching on the task writes the card the same link: nothing comes back round, and the clock moves as before.
  id = card('calendar_posts', 'https://f.example/a1', 'https://d.example/a1');
  const was = clock(id + '-v');
  cluster.exec(`begin; select set_config('app.event_written', '1', true);
    update public.deliverables set file_url = 'https://f.example/a2' where id = '${id}-v';
    update public.calendar_posts set asset_url = 'https://f.example/a2' where id = '${id}'; commit;`);
  ok('an attach on the task does not come back round', !lines(id + '-v').length && clock(id + '-v') !== was);

  // What a surrounding change had set is as it was afterwards.
  const kept = scalar(cluster, `select set_config('app.event_written', 'x', false) || set_config('syncview.rename_origin', 'y', false);
    update public.calendar_posts set asset_url = 'https://f.example/a3' where id = '${id}';
    select current_setting('app.event_written') || current_setting('syncview.rename_origin');`);
  ok('the settings it uses are put back', String(kept).trim().split(/\s+/).pop() === 'xy' && file(id + '-v') === 'https://f.example/a3');

  cluster.exec(`create function public.fixture_refuse() returns trigger language plpgsql as $$ begin raise exception 'refused'; end $$;
    create trigger fixture_refuse before update on public.deliverables for each row execute function public.fixture_refuse();`);
  set('calendar_posts', id, `asset_url = 'https://f.example/a4'`);
  ok('a task that cannot be written never stops the card\'s save', scalar(cluster, `select asset_url from public.calendar_posts where id = '${id}'`) === 'https://f.example/a4'
    && file(id + '-v') === 'https://f.example/a3' && lines(id + '-v').length === 1);
  cluster.exec('drop trigger fixture_refuse on public.deliverables; drop function public.fixture_refuse();');

  ok('no browser role may call the function', Number(scalar(cluster, `select count(*) from pg_proc p, aclexplode(p.proacl) a where p.proname = 'card_file_to_task' and a.grantee <> p.proowner`)) === 0);
} finally {
  if (cluster) cluster.stop();
}
console.log(`\ncard-file-reaches-task-postgres: ${passed} passed, ${failed} failed`);
assert.equal(failed, 0);
