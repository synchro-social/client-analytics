'use strict';
/*
 * A SCRAPPED CLIP CLOSES ITS OPEN TASKS (OPEN_REPAIRS 911), on a real, disposable PostgreSQL:
 * supabase/migrations/20261223020000_scrapped_clip_closes_tasks.sql together with the live status bridge. All ids are invented.
 *
 * The save that makes all three parts N/A closes the open video and thumbnail tasks, never a finished one or another card's;
 * one N/A part closes nothing; a part used again opens what this rule closed, at the card's new word, and leaves alone what a
 * person closed or moved; the card is never written by it; and a task that cannot be closed does not stop the scrap.
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { bootCluster, MIGRATIONS, jsonRows, scalar } = require('../scripts/native-intake-manifest/harness');

if (process.env.F63_REQUIRE_POSTGRES !== '1') {
  console.log('SKIP scrapped clip closes tasks: F63 disposable PostgreSQL required');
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
const set = (card, v, g, c) => cluster.exec(`update public.calendar_posts set video_status = '${v}', graphic_status = '${g}', caption_status = '${c}' where id = '${card}';`);
const parts = (card) => Object.values(jsonRows(cluster, `select video_status v, graphic_status g, caption_status c from public.calendar_posts where id = '${card}'`)[0]).join('|');
let n = 0;
/* One card with its two tasks, at the statuses given. */
function clip(video, graphic, words) {
  const id = 'clip-' + (++n);
  cluster.exec(`
    insert into public.calendar_posts(id, client, status, video_status, graphic_status, caption_status, updated_at)
      values ('${id}', 'fixture-client', 'In Progress', '${words[0]}', '${words[1]}', '${words[2]}', '2026-12-23T00:00:00.000Z');
    insert into public.deliverables(id, batch_id, client_slug, team, kind, title, status, origin, card_id)
      values ('${id}-v', 'batch-v', 'fixture-client', 'video', 'video', 'Fixture clip', '${video}', 'calendar', '${id}'),
             ('${id}-g', 'batch-g', 'fixture-client', 'graphics', 'thumbnail', 'Fixture clip', '${graphic}', 'calendar', '${id}');
    update public.calendar_posts set video_deliverable_id = '${id}-v', graphic_deliverable_id = '${id}-g' where id = '${id}';`);
  return id;
}

try {
  cluster = bootCluster();
  cluster.runFile(path.join(MIGRATIONS, '2026-07-03-a1-calendar-upsert.sql'));
  cluster.runFile(path.join(MIGRATIONS, 'calendar-status-at-migration.sql'));
  cluster.exec(['video_status', 'graphic_status', 'caption_status', 'client_video_approved_at', 'client_graphic_approved_at', 'kasper_approved_at', 'updated_at']
    .map((c) => `alter table public.calendar_posts add column if not exists ${c} text;`).join('\n') + `
    alter table public.calendar_posts add column if not exists order_index numeric;
    insert into public.batches(id, client_slug, team, name, status, purpose)
    values ('batch-v', 'fixture-client', 'video', 'Fixture batch', 'active', 'calendar'), ('batch-g', 'fixture-client', 'graphics', 'Fixture batch', 'active', 'calendar');`);
  cluster.runFile(path.join(MIGRATIONS, '2026-09-18-native-calendar-status-bridge.sql'));
  cluster.runFile(path.join(MIGRATIONS, '2026-10-01-calendar-overall-status-bridge.sql'));
  cluster.runFile(path.join(LIVE, '20261223020000_scrapped_clip_closes_tasks.sql'));
  cluster.runFile(path.join(LIVE, '20261223020000_scrapped_clip_closes_tasks.sql'));   // safe to run twice

  let id = clip('tweak', 'client_approval', ['Tweaks Needed', 'Client Approval', 'Client Approval']);
  const events = Number(scalar(cluster, 'select count(*) from public.calendar_post_events'));
  set(id, 'N/A', 'Client Approval', 'Client Approval');
  ok('one part N/A is not a scrap: nothing closes', status(id + '-v') === 'tweak' && status(id + '-g') === 'client_approval');
  set(id, 'N/A', 'N/A', 'N/A');
  ok('all three N/A closes both open tasks', status(id + '-v') === 'canceled' && status(id + '-g') === 'canceled');
  let said = lines(id + '-v');
  ok('one history line each, in its own words, by SyncView', said.length === 1 && said[0].action === 'scrap_closed' && said[0].from_status === 'tweak'
    && said[0].to_status === 'canceled' && said[0].actor === 'SyncView' && said[0].source === 'system' && lines(id + '-g').length === 1);
  ok('the card is not written by it', parts(id) === 'N/A|N/A|N/A' && Number(scalar(cluster, 'select count(*) from public.calendar_post_events')) === events);
  cluster.exec(`update public.calendar_posts set caption_status = 'N/A', video_status = 'N/A' where id = '${id}';`);
  ok('the same save again adds nothing', lines(id + '-v').length === 1);

  set(id, 'Tweaks Needed', 'N/A', 'N/A');
  ok('the video used again at its old word: its task is back where it was, the thumbnail stays closed', status(id + '-v') === 'tweak' && status(id + '-g') === 'canceled');
  ok('and the card keeps the word it was given', parts(id) === 'Tweaks Needed|N/A|N/A' && lines(id + '-v').pop().action === 'scrap_reopened');
  set(id, 'Tweaks Needed', 'For SMM Approval', 'N/A');
  ok('the thumbnail used again at another word: its task reads that word', status(id + '-g') === 'smm_approval' && parts(id) === 'Tweaks Needed|For SMM Approval|N/A');
  set(id, 'N/A', 'N/A', 'N/A');
  ok('scrapped a second time closes them again', status(id + '-v') === 'canceled' && status(id + '-g') === 'canceled');

  id = clip('todo', 'todo', ['In Progress', 'In Progress', 'In Progress']);
  set(id, 'N/A', 'N/A', 'N/A'); set(id, 'In Progress', 'In Progress', 'In Progress');
  ok('To do goes back to To do, not to In progress', status(id + '-v') === 'todo' && status(id + '-g') === 'todo');

  for (const done of ['approved', 'scheduled', 'posted', 'duplicate']) {
    id = clip(done, 'in_progress', ['Approved', 'In Progress', 'In Progress']);
    set(id, 'N/A', 'N/A', 'N/A');
    ok(`a task that is ${done} stays, the open one beside it closes`, status(id + '-v') === done && !lines(id + '-v').length && status(id + '-g') === 'canceled');
  }

  id = clip('in_progress', 'canceled', ['In Progress', 'N/A', 'N/A']);
  set(id, 'N/A', 'N/A', 'N/A'); set(id, 'In Progress', 'In Progress', 'N/A');
  ok('a task a person closed is not opened again', status(id + '-g') === 'canceled' && status(id + '-v') === 'in_progress');
  set(id, 'N/A', 'N/A', 'N/A');
  cluster.exec(`update public.deliverables set status = 'todo' where id = '${id}-v'; update public.deliverables set status = 'canceled' where id = '${id}-v';`);
  set(id, 'In Progress', 'N/A', 'N/A');
  ok('nor one a person moved and closed after the scrap', status(id + '-v') === 'canceled');

  // A slot that names another card's task, or none.
  const other = clip('todo', 'todo', ['In Progress', 'In Progress', 'In Progress']);
  id = clip('todo', 'todo', ['In Progress', 'In Progress', 'In Progress']);
  cluster.exec(`update public.calendar_posts set video_deliverable_id = '${other}-v', graphic_deliverable_id = null where id = '${id}';`);
  set(id, 'N/A', 'N/A', 'N/A');
  ok('another card\'s task is never closed', status(other + '-v') === 'todo' && status(id + '-v') === 'todo');

  // Parts with no word at all, as on old cards.
  cluster.exec(`update public.calendar_posts set video_status = null, graphic_status = null, caption_status = null where id = '${other}'; update public.calendar_posts set caption_status = 'N/A' where id = '${other}';`);
  ok('a card whose other parts have no word is not a scrap', status(other + '-v') === 'todo');

  // The task cannot be written: the scrap still lands.
  id = clip('todo', 'todo', ['In Progress', 'In Progress', 'In Progress']);
  cluster.exec(`create function public.fixture_refuse() returns trigger language plpgsql as $$ begin raise exception 'refused'; end $$;
    create trigger fixture_refuse before update on public.deliverables for each row execute function public.fixture_refuse();`);
  set(id, 'N/A', 'N/A', 'N/A');
  ok('a task that cannot be closed never stops the scrap', parts(id) === 'N/A|N/A|N/A' && status(id + '-v') === 'todo' && !lines(id + '-v').length);
  cluster.exec('drop trigger fixture_refuse on public.deliverables; drop function public.fixture_refuse();');

  ok('no browser role may call the function', Number(scalar(cluster, `select count(*) from pg_proc p, aclexplode(p.proacl) a where p.proname = 'calendar_scrapped_clip_tasks' and a.grantee <> p.proowner`)) === 0);
} finally {
  if (cluster) cluster.stop();
}
console.log(`\nscrapped-clip-closes-tasks-postgres: ${passed} passed, ${failed} failed`);
assert.equal(failed, 0);
