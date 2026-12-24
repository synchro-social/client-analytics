'use strict';
// Migration 20261223180000 (docs/ops/SITE_LOGGING.md) on a disposable PostgreSQL 16:
//   - the card history joins the ledgers: one change is one line, with the name when any record has it;
//   - it holds only the asked client's card, and nobody but service_role may ask;
//   - a problem report gets a name only from the team list, and a retry of a named report still counts as a retry;
//   - the problem list shows stuck saves, failed posts and unsent notices, and leaves test robots out;
//   - cleaning up old journal rows keeps every line of the history and never touches a newer row;
//   - the monthly timer (20261224060000) is one job that runs that same step;
//   - the migrations apply twice.
// Needs WRITE_REFUSAL_TEST_PG=<psql connection args> naming a THROWAWAY server.
const assert = require('assert/strict');
const cp = require('child_process');
const path = require('path');

const conn = process.env.WRITE_REFUSAL_TEST_PG;
if (!conn) { console.log('card-history-postgres: NOT_RUN (set WRITE_REFUSAL_TEST_PG to a disposable server)'); process.exit(0); }
const args = conn.split(/\s+/).filter(Boolean), db = 'card_history_' + process.pid, root = path.join(__dirname, '..');
const run = (extra, database = db) => cp.execFileSync('psql', [...args, '-X', '-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1', '-d', database, ...extra], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const psql = (sql, database) => run(['-c', sql], database), file = f => run(['-f', path.join(root, f)]);
const MIGRATION = 'supabase/migrations/20261223180000_card_history_and_site_problems.sql';
const TRIAL_WORDS = 'supabase/migrations/20261223230000_card_history_trial_words.sql';
const CLEANUP = 'supabase/migrations/20261223190000_card_change_journal_cleanup.sql';
const MONTHLY = 'supabase/migrations/20261224060000_card_change_journal_monthly.sql';
const rows = sql => JSON.parse(psql(`select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (${sql}) x`));
const history = (client = 'clienta', card = 'card1', surface = 'calendar') => rows(`select * from public.card_history_v1('${surface}', '${client}', '${card}')`);

psql(`create database ${db}`, 'postgres');
try {
  psql(`do $$begin
    if not exists (select from pg_roles where rolname='anon') then create role anon nologin; end if;
    if not exists (select from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
    if not exists (select from pg_roles where rolname='service_role') then create role service_role nologin; end if;
  end$$`);
  for (const f of ['20260913044451_write_refusal_diagnostics_preparation', '20260925180000_write_refusal_page_and_traffic', '20260927200000_write_refusal_detail_and_viewer', '20260928060000_write_refusal_attempts_and_network']) file(`supabase/migrations/${f}.sql`);
  psql(`
    create table public.calendar_posts (id text, client text, name text, video_deliverable_id text, graphic_deliverable_id text, video_tweaks text, graphic_tweaks text, caption_tweaks text, title_tweaks text);
    create table public.sample_reviews (id text, client text, name text, video_deliverable_id text, graphic_deliverable_id text, video_tweaks text, graphic_tweaks text);
    create table public.deliverables (id text, client_slug text, team text, title text, card_id text, origin text);
    create table public.calendar_post_events (id bigint generated always as identity, client text, post_id text, ts timestamptz, actor text, role text, action text, component text, from_status text, to_status text, source text, payload jsonb);
    create table public.sample_review_events (id bigint generated always as identity, client text, sample_id text, ts timestamptz, actor text, role text, action text, component text, from_status text, to_status text, source text, payload jsonb);
    create table public.deliverable_events (id bigint generated always as identity, deliverable_id text, ts timestamptz, actor text, role text, action text, from_status text, to_status text, source text, payload jsonb);
    create table public.production_comments (id text, native_comment_id text, deliverable_id text, author_name text, role text, component text, parent_id text, body text, audience text, source_created_at timestamptz, created_at timestamptz, deleted_at timestamptz);
    create table public.caption_versions (id bigint generated always as identity, client text, post_id text, field text, text text, kind text, note text, actor text, actor_role text, created_at timestamptz);
    create table public.card_change_journal (id bigint generated always as identity, relation_name text, operation text, entity_key_after jsonb, row_before jsonb, row_after jsonb, changed_columns text[], recorded_at timestamptz);
    create table public.team_members (id uuid, name text);
    create table public.clients (slug text);
    create table public.tiktok_uploads (id text, client text, title text, options_json jsonb, status text, error text, created_by text, posted_at timestamptz, created_at timestamptz, updated_at timestamptz);
    create table public.instagram_uploads (id text, client text, title text, options jsonb, status text, error text, created_by text, posted_at timestamptz, created_at timestamptz, updated_at timestamptz);
    create table public.production_notification_intents (kind text, state text, client_slug text, deliverable_id text, intended_member_id uuid, last_failure_code text, created_at timestamptz);`);
  psql(`create function public.card_change_journal_immutable() returns trigger language plpgsql set search_path to 'pg_catalog' as $f$begin raise exception using errcode = '55000', message = 'card_change_journal_immutable'; end$f$`);
  for (const f of [MIGRATION, MIGRATION, CLEANUP, CLEANUP, TRIAL_WORDS, TRIAL_WORDS]) file(f);

  const T = m => `now() - interval '${m} minutes'`;
  psql(`
    insert into team_members values ('00000000-0000-4000-8000-000000000001','Dana Designer');
    insert into deliverables values ('del_v','clienta','video','Video 1','card1','calendar'), ('del_g','clienta','graphics','Thumbnail 1','card1','calendar'), ('del_x','clientb','video','Other','card1','calendar');
    insert into calendar_posts values ('card1','clienta','Card one','del_v','del_g','[{"id":"c_1","body":"kept twice","author":"Sam","created_at":"2026-01-02T10:00:00Z"}]','not json',
      '[{"id":"c_9","body":"Shorter please","author":"Cleo Client","role":"client","created_at":"2026-01-02T11:00:00Z"},{"id":"c_8","body":"bad time","created_at":"soon"}]', null),
      ('card1','clientb','Other card','del_x',null,null,null,null,null);
    -- one status change, three records: the nameless bridge row, the named work row, and the card's overall word
    insert into calendar_post_events (client,post_id,ts,actor,role,action,component,from_status,to_status,source,payload) values
      ('clienta','card1',${T(60)},null,null,'status_change','video','In Progress','Tweaks Needed','native-bridge','{"native_from_status":"todo","native_to_status":"tweak"}'),
      ('clienta','card1',${T(60)} + interval '2 seconds','Sam','smm','status_change',null,'In Progress','Tweaks Needed','ui',null),
      ('clienta','card1',${T(50)},'Client','client','approve_graphic','graphic',null,null,'ui',null),
      ('clienta','card1',${T(40)},'Sam','smm','field_change',null,null,null,'ui','{"field":"scheduled_date"}'),
      ('clienta','card1',${T(35)},'Sam','smm','field_change',null,null,null,'ui','{"field":"cta"}'),
      ('clienta','card1',${T(39)},'Sam','smm','reorder',null,null,null,'calendar-reorder','{}'),
      ('clienta','card1',${T(38)},'staff:admin','admin','trial_version_add','video',null,null,'trial-reels','{"by":"Alex","label":"Video B"}'),
      ('clienta','card1',${T(37)},'staff:admin','admin','trial_status','video',null,'Kasper Approval','trial-reels','{"by":"Alex","label":"Video C","part":"thumbnail"}'),
      ('clienta','card1',${T(36)},'staff:admin','admin','trial_status','video',null,'Approved','trial-reels','{"by":"Alex","label":"Video C","to_word":"Approved"}'),
      ('clientb','card1',${T(37)},'Bea','smm','archive',null,'Approved','Archived','ui',null);
    insert into calendar_post_events (client,post_id,ts,actor,role,action,component,to_status,source) values
      ('clienta','card1',${T(200)},'Sam','smm','create',null,'In Progress','ui'), ('clienta','card1',${T(200)},'Sam','smm','status_change','caption','In Progress','ui');
    insert into deliverable_events (deliverable_id,ts,actor,role,action,from_status,to_status,source,payload) values
      ('del_v',${T(60)} + interval '1 second','Sam','smm','status_change','todo','tweak','ui','{}'),
      ('del_g',${T(50)} + interval '1 second','Cleo Client','client','status_change','client_approval','approved','ui','{}'),
      ('del_v',${T(30)},'Eddie','editor','attachment_change','tweak','tweak','ui','{"from_file_url":"https://f.io/a","to_file_url":"https://f.io/b"}'),
      ('del_g',${T(20)},'Sam','smm','assignee_change',null,null,'ui','{"outbound":{"payload":{"assignee_id":"00000000-0000-4000-8000-000000000001"}}}'),
      ('del_v',${T(10)},'cron','x','monitoring_heartbeat',null,null,'system','{}');
    insert into production_comments values ('pc_1','c_1','del_v','Sam','smm','video',null,'kept twice','internal','2026-01-02T10:00:00Z',now(),null);
    insert into caption_versions (client,post_id,field,text,kind,note,actor,actor_role,created_at) values ('clienta','card1','caption','old','backfill',null,null,null,${T(99)}), ('clienta','card1','caption','new','typed',null,'Sam','smm',${T(5)});
    insert into card_change_journal (relation_name,operation,entity_key_after,row_before,row_after,changed_columns,recorded_at) values
      ('calendar_posts','UPDATE','{"id":"card1","client":"clienta"}','{"scheduled_date":"2026-01-05"}','{"scheduled_date":"2026-01-08"}','{scheduled_date}',${T(40)}),
      ('calendar_posts','UPDATE','{"id":"card1","client":"clienta"}','{"asset_url":"https://f.io/a"}','{"asset_url":"https://f.io/b"}','{asset_url}',${T(30)}),
      ('calendar_posts','UPDATE','{"id":"card1","client":"clienta"}','{"scheduled_date":"2026-01-01"}','{"scheduled_date":"2026-01-05"}','{scheduled_date}',${T(90)}),
      ('calendar_posts','UPDATE','{"id":"card1","client":"clientb"}','{"cta":"a"}','{"cta":"b"}','{cta}',${T(1)});
    insert into tiktok_uploads values ('t1','clienta','Card one','{"card_id":"card1","card_client":"clienta"}','failed','Media failed to process','Sam',null,${T(3)},${T(3)}), ('t2','clienta','Fine','{}','posted',null,'Sam',${T(3)},${T(3)},${T(3)});
    insert into clients values ('clienta'), ('clientb');
    insert into sample_reviews values ('sam1','clienta','Sample one'), ('card1','clienta','A sample with the same id');
    insert into instagram_uploads values ('i2','clienta','Card one','{"card_id":"card1","card_client":"clienta","network":"linkedin","networks":{"youtube":{"account_id":"y","status":"failed","error":"Title too long"}}}','posted',null,'Sam',${T(1)},${T(4)},${T(1)});
    insert into instagram_uploads values ('i1','clienta','Card one','{"card_id":"card1","card_client":"clienta","facebook":{"status":"failed","error":"No page"}}','posted',null,'Sam',${T(2)},${T(4)},${T(2)});`);

  const h = history(), of = (kind, part) => h.filter(r => r.kind === kind && (part === undefined || r.part === part));
  assert.deepEqual(of('status', 'video').map(r => [r.who, r.was, r.now]), [['Sam', 'To Do', 'Tweaks Needed']], 'one change is one line, with the name');
  assert.equal(of('status', null).length, 0, 'the overall word that follows a part is not a line of its own');
  assert.deepEqual(of('status', 'graphic').map(r => [r.who, r.role, r.now]), [['Cleo Client', 'client', 'Approved']]);
  assert.equal(of('approved').length, 0, 'the approval is told once');
  assert.deepEqual(of('field', 'scheduled_date').map(r => [r.who, r.was, r.now]), [['Sam', '2026-01-05', '2026-01-08'], [null, '2026-01-01', '2026-01-05']], 'an old move is there without a name');
  assert.deepEqual(of('field', 'cta').map(r => [r.who, r.was, r.now, r.note]), [['Sam', null, null, 'values_unknown']], 'a named change whose values are nowhere is still told');
  assert.deepEqual(of('field', 'asset_url').map(r => [r.who, r.was, r.now]), [['Eddie', 'https://f.io/a', 'https://f.io/b']]);
  assert.deepEqual(of('assigned').map(r => [r.who, r.now]), [['Sam', 'Dana Designer']]);
  assert.deepEqual(of('trial').map(r => [r.who, r.part, r.now, r.note]), [['Alex', 'video', 'status', 'Video C: Approved'], ['Alex', 'graphic', 'status', 'Video C: Kasper Approval'], ['Alex', 'video', 'version_add', 'Video B']],
    'a trial line says the status, from either place it is kept, and which part');
  assert.deepEqual(of('note').map(r => [r.who, r.part, r.note]), [['Cleo Client', 'caption', 'Shorter please'], ['Sam', 'video', 'kept twice']], 'a note kept in two places is one line, and broken notes break nothing');
  assert.deepEqual(of('caption').map(r => [r.who, r.now]), [['Sam', 'typed']]);
  assert.deepEqual(of('post').map(r => [r.part, r.now, r.note]).sort(), [['facebook', 'failed', 'No page'], ['instagram', 'posted', null], ['linkedin', 'posted', null], ['tiktok', 'failed', 'Media failed to process'], ['youtube', 'failed', 'Title too long']], 'each network by its own name');
  assert.equal(of('created').length, 1);
  assert.equal(of('status', 'caption').length, 0, 'a new card is one line');
  assert.equal(h.length, 19);
  assert(!h.some(r => r.who === 'Bea'), 'only the asked client');
  assert.deepEqual(h.map(r => r.at), h.map(r => r.at).sort().reverse(), 'newest first');
  assert.deepEqual(history('clientb').map(r => r.kind).sort(), ['archived', 'field']);
  assert.equal(history('clienta', 'nope').length, 0);
  assert.equal(history('clienta', 'card1', 'sxr').length, 0);
  for (const role of ['anon', 'authenticated']) for (const call of [`card_history_v1('calendar','clienta','card1')`, 'site_problems_v1(7)', `production_write_refusal_name_v1(null,null)`]) {
    assert.throws(() => psql(`set role ${role}; select * from public.${call}`), /permission denied/);
  }
  assert.match(psql(`set role service_role; select count(*) from public.card_history_v1('calendar','clienta','card1')`), /19$/);

  // Problem reports.
  const id = n => `0f8fad5b-d9cb-469f-a165-7086772895${n}`, sha = v => require('crypto').createHash('sha256').update(v).digest('hex');
  const receipt = (n, more = {}) => `'${JSON.stringify({ attempt_id: id(n), origin: 'browser_claim', surface: 'calendar', operation: 'status', code: 'write_conflict', status: 409, principal_kind: 'unverified', member_id: null, identifiers: { id: sha('del_v') }, claimed_page: 'staff_page', traffic: 'person', ...more })}'::jsonb`;
  const rec = (n, more) => JSON.parse(psql(`select public.production_write_refusal_record_browser_v2(${receipt(n, more)}, '{"staff_role":"smm","ui_action":"status"}')`));
  const name = (n, who) => psql(`select public.production_write_refusal_name_v1('${id(n)}', '${who}')`);
  assert.deepEqual(rec('01'), { recorded: true, duplicate: false });
  assert.equal(name('01', 'Somebody Else'), 'f', 'only a name on the team list');
  assert.equal(name('01', ' dana designer '), 't');
  assert.deepEqual(rec('01'), { recorded: true, duplicate: true }, 'a retry of a named report is still a retry');
  rec('02', { traffic: 'automation' });
  psql(`insert into production_notification_intents values ('status_tweak','blocked','clienta','del_v','00000000-0000-4000-8000-000000000001',null,${T(9)})`);
  const p = rows('select * from public.site_problems_v1(7)');
  assert.equal(p.length, 5, 'the robot is left out');
  assert(p.some(r => /did not go out \(YouTube\)/.test(r.problem) && r.reason === 'Title too long'), 'a second network that failed');
  assert(!p.some(r => /Instagram|LinkedIn/.test(r.problem)));
  const save = p.find(r => /save/.test(r.problem));
  assert.deepEqual([save.who, save.times, save.client, save.card, save.card_id, save.changed_since], ['Dana Designer', 2, 'clienta', 'Card one', 'card1', null]);
  assert(p.some(r => /TikTok/.test(r.problem) && r.reason === 'Media failed to process' && r.card_id === 'card1'));
  assert(p.some(r => /Facebook/.test(r.problem) && r.reason === 'No page'));
  assert(p.some(r => /Slack/.test(r.problem) && r.who === 'Dana Designer'));
  psql(`insert into deliverable_events (deliverable_id,ts,action) values ('del_v',now(),'status_change')`);
  assert(rows('select * from public.site_problems_v1(7)').find(r => /save/.test(r.problem)).changed_since, 'a later change says it moved on');
  // A refused save is told on its own surface and for its own client.
  const saves = person => rows(`select * from public.site_problems_v1(7) where problem like 'A save%' and who = '${person}'`).map(r => [r.client, r.card, r.card_id, !!r.changed_since]);
  rec('11', { surface: 'sxr', member_id: null, identifiers: { card: sha('sam1'), client_slug: sha('clienta') } });
  psql(`insert into write_refusal_diagnostics.staff_names_v1 values ('${id('11')}', 'editor')`);
  assert.deepEqual(saves('editor'), [['clienta', 'Sample one', 'sam1', false]], 'a sample is found among the samples');
  psql(`insert into sample_review_events (client,sample_id,ts,action) values ('clienta','sam1',now() + interval '1 second','status_change')`);
  assert.equal(saves('editor')[0][3], true, 'and moves on by its own ledger');
  rec('12', { identifiers: { card: sha('card1'), client_slug: sha('clientb') } });
  psql(`insert into write_refusal_diagnostics.staff_names_v1 values ('${id('12')}', 'designer')`);
  assert.deepEqual(saves('designer').map(r => r.slice(0, 3)), [['clientb', 'Other card', 'card1']]);
  rec('13', { identifiers: {} });
  psql(`insert into write_refusal_diagnostics.staff_names_v1 values ('${id('13')}', 'copywriter'); update write_refusal_diagnostics.receipts_v1 set card_ref = 'card1' where attempt_id = '${id('13')}'`);
  assert.deepEqual(saves('copywriter'), [[null, null, 'card1', false]], 'two clients have this card id: it guesses neither');

  // Cleaning up journal rows older than 90 days (20261223190000): the card's history reads the same before and after.
  psql(`create trigger card_change_journal_immutable_rows before update or delete on public.card_change_journal for each row execute function public.card_change_journal_immutable();
    insert into card_change_journal (relation_name,operation,entity_key_after,row_before,row_after,changed_columns,recorded_at) values
      ('calendar_posts','UPDATE','{"id":"card1","client":"clienta"}','{"name":"Older","cta":""}','{"name":"Old","cta":"Go"}','{name,cta}',now() - interval '91 days'),
      ('calendar_posts','UPDATE','{"id":"card1","client":"clienta"}','{"status":"a"}','{"status":"b"}','{status}',now() - interval '92 days'),
      ('deliverables','UPDATE','{"id":"del_v"}','{"name":"a"}','{"name":"b"}','{name}',now() - interval '95 days')`);
  const all = JSON.stringify([history(), history('clientb')]), left = () => Number(psql('select count(*) from card_change_journal'));
  assert.equal(left(), 7);
  assert.equal(history().filter(r => ['Old', 'Go'].includes(r.now)).length, 2);
  for (const sql of ['delete from card_change_journal', `delete from card_change_journal where recorded_at < now() - interval '90 days'`, 'update card_change_journal set operation = operation',
    `set syncview.journal_cleanup = 'on'; delete from card_change_journal`, `set syncview.journal_cleanup = 'on'; update card_change_journal set operation = operation`]) assert.throws(() => psql(sql), /card_change_journal_immutable/);
  for (const role of ['anon', 'authenticated', 'service_role']) assert.throws(() => psql(`set role ${role}; select public.card_change_journal_cleanup_v1(10)`), /permission denied/);
  assert.equal(psql('select public.card_change_journal_cleanup_v1(2)'), '2', 'in small steps');
  assert.equal(psql('select public.card_change_journal_cleanup_v1(100)'), '1');
  assert.equal(psql('select public.card_change_journal_cleanup_v1(100)'), '0');
  assert.equal(left(), 4, 'nothing newer than 90 days is touched');
  assert.equal(JSON.stringify([history(), history('clientb')]), all, 'not one line of a card is lost');
  assert.throws(() => psql('select public.card_change_journal_cleanup_v1(100); delete from card_change_journal'), /card_change_journal_immutable/, 'closed again after each step');

  // The monthly timer (20261224060000), on a stand-in for pg_cron: applied twice it is one job, and its command is the step above.
  psql(`create schema cron; create table cron.job (jobid bigint generated always as identity, jobname text, schedule text, command text);
    create function cron.schedule(text, text, text) returns bigint language sql as 'insert into cron.job (jobname, schedule, command) values ($1, $2, $3) returning jobid';
    create function cron.unschedule(bigint) returns boolean language sql as 'delete from cron.job where jobid = $1 returning true'`);
  file(MONTHLY); file(MONTHLY);
  assert.equal(left(), 4, 'applying it deletes nothing');
  const jobs = rows('select jobname, schedule, command from cron.job');
  assert.deepEqual(jobs.map(j => [j.jobname, j.schedule]), [['card-change-journal-monthly', '2-57/5 9-10 1 * *']]);
  psql(`insert into card_change_journal (relation_name,operation,entity_key_after,row_before,row_after,changed_columns,recorded_at) values
    ('calendar_posts','UPDATE','{"id":"card1","client":"clienta"}','{"cta":"Go"}','{"cta":"Later"}','{cta}',now() - interval '91 days')`);
  const before = JSON.stringify(history());
  assert.match(before, /Later/);
  assert.equal(psql(jobs[0].command), '1');
  assert.equal(psql(jobs[0].command), '0', 'a step with nothing left does nothing');
  assert.equal(left(), 4);
  assert.equal(JSON.stringify(history()), before, 'the timer keeps every line too');
  console.log('card-history-postgres: OK');
} finally { psql(`drop database if exists ${db}`, 'postgres'); }
