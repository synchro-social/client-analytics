'use strict';
/*
 * A CALENDAR CARD'S SAVE LANDS WHOLE OR NOT AT ALL (repairs/2026-12-24-card-saves-whole.md): the REAL handler of
 * supabase/functions/calendar-card-write/index.ts on a real, disposable PostgreSQL with
 * supabase/migrations/20261225000000_card_saves_whole.sql. Only the sign-in and the thumbnail follow-ups are stand-ins. The
 * database is reached the way the API does it: each call its own transaction, as service_role, with the request's headers set.
 * All ids and words are invented.
 *
 *  - fields, notes and history land together, in one change of the row; the answer has the shape it had;
 *  - when any part of it is refused, nothing is saved: not the notes either;
 *  - a card that somebody else saved between the read and the write is read and decided on again: their note, their other fields and
 *    their link are kept, and the history says what the status really was before;
 *  - a card made, or deleted, in between; a card that never stops moving (503, nothing written);
 *  - two saves at the same moment, in two sessions: both land, no note is lost;
 *  - history that cannot be written never stops the save;
 *  - only service_role may call the function, and a field that is not a column is refused.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { stripTypeScriptTypes } = require('node:module');
const { bootCluster, connectionEnv, psqlAsync, MIGRATIONS, jsonRows, scalar } = require('../scripts/native-intake-manifest/harness');

if (process.env.F63_REQUIRE_POSTGRES !== '1') {
  console.log('SKIP card saves whole: F63 disposable PostgreSQL required');
  process.exit(0);
}
const host = process.env.F42_REHEARSAL_SOCKET || process.env.F42_REHEARSAL_PGHOST || process.env.PGHOST || '';
if (host !== '' && !['localhost', '127.0.0.1', '::1'].includes(host) && !host.startsWith('/')) {
  throw Error('requires loopback or self-managed disposable PostgreSQL');
}
for (const key of ['PGHOSTADDR', 'PGSERVICE', 'PGSERVICEFILE']) delete process.env[key];

const ROOT = path.resolve(__dirname, '..');
const FN = path.join(ROOT, 'supabase/functions/calendar-card-write');
const FILE = path.join(ROOT, 'supabase/migrations/20261225000000_card_saves_whole.sql');
const CLIENT = 'fixture-client';
const SIG = 'public.calendar_card_save_v1(text,text,jsonb,jsonb,jsonb,text,text,text,text,text)';
const lit = (v) => (v == null ? 'null' : `'${String(v).replace(/'/g, "''")}'`);

let cluster, env, passed = 0, failed = 0;
const ok = (name, value) => { if (value) { passed += 1; console.log('  ok ' + name); } else { failed += 1; console.log('  FAIL ' + name); } };

/* The API's side: one call, one transaction, as service_role, with the request's headers. */
async function api(headers, sql) {
  const r = await psqlAsync(env, `begin; set local role service_role; set local request.headers = ${lit(JSON.stringify(headers))};\n${sql};\ncommit;`);
  if (r.status !== 0) return { data: null, error: { code: (/ERROR:\s+(\w{5}):/.exec(r.stderr) || [])[1], message: r.stderr.trim().split('\n')[0] } };
  return { data: r.stdout.trim() ? JSON.parse(r.stdout.trim()) : null, error: null };
}
let calls = [];
let writer = 'staff';   // whose key the made-up sign-in check says it saw
let beforeSave = null;   // what somebody else does between this save's read and its write
function createClient(_url, _key, options) {
  const headers = (options && options.global && options.global.headers) || {};
  return {
    from(table) {
      const where = [], by = [];
      let most = '';
      const q = {
        select() { return q; },
        eq(column, value) { where.push(`"${column}" = ${lit(value)}`); return q; },
        order(column, o) { by.push(`"${column}" ${o.ascending ? 'asc' : 'desc'}`); return q; },
        limit(n) { most = ' limit ' + n; return q; },
        async rows() { calls.push('read ' + table); return api(headers, `select coalesce(json_agg(t), '[]') from (select * from public.${table} where ${where.join(' and ')}${by.length ? ' order by ' + by.join() : ''}${most}) t`); },
        async maybeSingle() { const r = await q.rows(); return r.error ? r : { data: r.data[0] || null, error: null }; },
        then(a, b) { return q.rows().then(a, b); },
      };
      return q;
    },
    async rpc(name, args) {
      if (beforeSave) await beforeSave();
      calls.push('rpc ' + name);
      const given = Object.entries(args).filter(([, v]) => v !== undefined)
        .map(([k, v]) => `${k} => ${v !== null && typeof v === 'object' ? lit(JSON.stringify(v)) + '::jsonb' : lit(v)}`);
      return api(headers, `select public.${name}(${given.join(', ')})`);
    },
  };
}

async function loadHandler() {
  const logic = { ...await import(path.join(FN, 'logic.mjs')), ...await import(path.join(FN, '../_shared/client-take-back.mjs')) };
  const src = fs.readFileSync(path.join(FN, 'index.ts'), 'utf8');
  const body = stripTypeScriptTypes(src.replace(/constructor\(readonly status: number, readonly code: string\) \{\s*super\(code\);/,
    'status: number; code: string; constructor(status: number, code: string) { super(code); this.status = status; this.code = code;'))
    .replace(/^import [\s\S]*?from "[^"]+";$/gm, '');
  let handler = null;
  const names = Object.keys(logic);
  new Function('Deno', 'createClient', 'authorizeBrowserWrite', 'browserWriteAuthResponse', 'normalizeBrowserWriteClient', 'captureGraphicTweakBaseline',
    'scanGraphicTweakResolution', 'shouldScanGraphicTweakResolution', 'thumbnailRevisionV2AllowsClient', 'thumbnailRevisionV2Config', 'withStaffPass', 'console', ...names, body)(
    { env: { get: () => 'x' }, serve: (h) => { handler = h; } }, createClient, async () => ({ kind: writer }), () => null, (v) => String(v || '').trim().toLowerCase(),
    async () => null, async () => null, () => false, () => false, async () => ({}), (h) => h, { log() {}, warn() {}, error() {} }, ...names.map((n) => logic[n]));
  return async (post, extra = {}) => {
    calls = [];
    const res = await handler(new Request('https://fixture.invalid/calendar-card-write', { method: 'POST',
      headers: { 'x-syncview-actor': 'Fixture', 'x-syncview-role': 'smm' }, body: JSON.stringify({ client: CLIENT, post, comments_base_at: '', ...extra }) }));
    return { status: res.status, body: await res.json() };
  };
}

const row = (id) => jsonRows(cluster, `select * from public.calendar_posts where client = '${CLIENT}' and id = '${id}'`)[0];
const events = (id) => jsonRows(cluster, `select action, component, from_status, to_status, actor, role, source, payload from public.calendar_post_events where post_id = '${id}' order by id`);
const changes = (id) => Number(scalar(cluster, `select count(*) from public.fixture_changes where id = '${id}'`));
const noteIds = (cell) => JSON.parse(cell || '[]').map((c) => c.id).join();
const note = (id, body = 'words') => ({ id, body, created_at: '2026-12-24T10:00:00.000Z' });
let n = 0;
function card(fields = {}) {
  const id = 'whole-' + (++n);
  const f = { status: 'In Progress', video_status: 'In Progress', graphic_status: 'In Progress', caption_status: 'In Progress', updated_at: '2026-12-24T09:00:00.000Z', ...fields };
  cluster.exec(`insert into public.calendar_posts(client, id, ${Object.keys(f).join(', ')}) values ('${CLIENT}', '${id}', ${Object.values(f).map(lit).join(', ')});
    delete from public.fixture_changes where id = '${id}';`);
  return id;
}
/* Somebody else's own save, once (or every time). */
const meanwhile = (sql, always) => { beforeSave = async () => { if (!always) beforeSave = null; cluster.exec(typeof sql === 'function' ? sql() : sql); }; };

(async () => {
  try {
    cluster = bootCluster();
    env = connectionEnv(cluster);
    const { ALLOWED } = await import(path.join(FN, 'logic.mjs'));
    const stamps = ['video_urgent_pinged_at', 'video_urgent_status_at', 'kasper_urgent_pinged_at', 'kasper_urgent_status_at', 'video_status_at', 'graphic_status_at', 'caption_status_at', 'title_status_at'];
    cluster.exec([...new Set([...ALLOWED, 'thumb_rev', 'updated_at', 'tweaks'])].filter((c) => c !== 'id' && !stamps.includes(c))
      .map((c) => `alter table public.calendar_posts add column if not exists ${c} text;`).join('\n')
      + stamps.map((c) => `alter table public.calendar_posts add column if not exists ${c} timestamptz;`).join('\n')
      + `alter table public.calendar_posts add column if not exists note_reactions jsonb not null default '[]';
      create table if not exists public.calendar_post_events (id bigint generated always as identity primary key, client text not null, post_id text not null,
        ts timestamptz not null default now(), actor text, role text, action text not null, component text, from_status text, to_status text,
        source text not null default 'ui', payload jsonb, created_at timestamptz not null default now());
      create table public.fixture_changes (id text, header text);
      create function public.fixture_change() returns trigger language plpgsql security definer as $$ begin
        insert into public.fixture_changes values (new.id, current_setting('request.headers', true)); return null; end $$;
      create trigger fixture_change after insert or update on public.calendar_posts for each row execute function public.fixture_change();
      insert into public.syncview_runtime_flags(key, value) values ('calendar_card_write_clients', '{"all": true}') on conflict (key) do update set value = excluded.value;
      grant usage on schema public to service_role;
      grant select, insert, update, delete on public.calendar_posts, public.calendar_post_events, public.syncview_runtime_flags to service_role;
      alter default privileges in schema public grant all on functions to anon, authenticated, service_role;`);
    // The live rule for joining notes, from its own file.
    const merge = fs.readFileSync(path.join(MIGRATIONS, '2026-06-18-atomic-comment-merge.sql'), 'utf8').replace(/\r/g, '');
    cluster.exec(merge.slice(merge.indexOf('create or replace function _calmerge_is_expired_tomb'), merge.indexOf('create or replace function calendar_merge_comments')));
    const when = /^-- ef-auto-deploy-applied-when: (.*)$/m.exec(fs.readFileSync(FILE, 'utf8'))[1];
    ok('the "is it applied" read says no before', scalar(cluster, when) === 'f');
    cluster.runFile(FILE);
    cluster.runFile(FILE);   // safe to run twice
    ok('and yes after', scalar(cluster, when) === 't');
    ok('only service_role may call it', ['anon', 'authenticated', 'public', 'service_role'].map((r) => scalar(cluster, `select has_function_privilege('${r}', '${SIG}', 'execute')`)).join() === 'f,f,f,t');

    const save = await loadHandler();

    // One save with everything in it.
    let id = card({ caption: 'Old words', video_tweaks: JSON.stringify([note('n1')]) });
    let r = await save({ id, caption: 'New words', video_status: 'Tweaks Needed', video_tweaks: JSON.stringify([note('n2')]) }, { caption_origin: { kind: 'typed' } });
    let now = row(id);
    ok('fields, notes and history land together', r.body.ok === true && now.caption === 'New words' && now.video_status === 'Tweaks Needed'
      && noteIds(now.video_tweaks) === 'n1,n2' && now.tweaks === now.video_tweaks && events(id).map((e) => e.action + ':' + (e.component || '')).join() === 'status_change:video,comment_add:video');
    ok('as one change of the card, with the caption\'s origin on it', changes(id) === 1
      && JSON.parse(scalar(cluster, `select header from public.fixture_changes where id = '${id}'`))['x-syncview-caption-origin'].length > 10);
    ok('the answer has the shape it had', r.status === 200 && r.body.post.id === id && r.body.post.caption === 'New words' && r.body.post.video_status === 'Tweaks Needed'
      && !('client' in r.body.post) && r.body.post.updated_at === now.updated_at);
    ok('one read of the card and one write', calls.filter((c) => c === 'rpc calendar_card_save_v1').length === 1 && !calls.some((c) => /merge_comments/.test(c)));
    ok('the history names the person', events(id).every((e) => e.actor === 'Fixture' && e.role === 'smm' && e.source === 'ui'));

    // A part of it is refused.
    cluster.exec(`create function public.fixture_refuse() returns trigger language plpgsql as $$ begin
      if new.caption = 'refuse me' then raise exception 'refused'; end if; return new; end $$;
      create trigger fixture_refuse before update on public.calendar_posts for each row execute function public.fixture_refuse();`);
    id = card({ caption: 'Stays', video_tweaks: JSON.stringify([note('n1')]) });
    r = await save({ id, caption: 'refuse me', video_tweaks: JSON.stringify([note('n2')]) });
    now = row(id);
    ok('refused: an error is answered', r.status === 500 && r.body.ok === false && r.body.error === 'calendar update failed');
    ok('and nothing is saved, not the notes either', now.caption === 'Stays' && noteIds(now.video_tweaks) === 'n1' && !events(id).length && changes(id) === 0);

    // Somebody else saves in between. Their time on the card is later than the moment this save was asked at.
    const later = new Date(Date.now() + 60000).toISOString();
    id = card({ video_status: 'In Progress', name: 'Old name', caption_tweaks: JSON.stringify([note('n1')]) });
    meanwhile(`update public.calendar_posts set video_status = 'Kasper Approval', name = 'Their name', linear_issue_id = 'their-link', caption_tweaks = ${lit(JSON.stringify([note('n1'), note('theirs')]))}, updated_at = '${later}' where id = '${id}'`);
    r = await save({ id, video_status: 'Approved', linear_issue_id: '', caption_tweaks: JSON.stringify([note('n1'), note('mine')]) });
    now = row(id);
    ok('somebody else saved in between: read and decided again', r.body.ok === true && calls.filter((c) => c === 'rpc calendar_card_save_v1').length === 2);
    ok('their name, their link and both notes are there, and my status', now.name === 'Their name' && now.linear_issue_id === 'their-link'
      && noteIds(now.caption_tweaks) === 'n1,theirs,mine' && now.video_status === 'Approved');
    ok('my save carries a later time than theirs, on the card and in the answer', now.updated_at > later && r.body.post.updated_at === now.updated_at);
    const status = events(id).find((e) => e.action === 'status_change');
    ok('the history says what the status really was, once', status.from_status === 'Kasper Approval' && events(id).filter((e) => e.action === 'status_change').length === 1);
    ok('and does not claim their link was taken off, or their note is mine', !events(id).some((e) => /link/.test(e.action)) && JSON.stringify(events(id).find((e) => e.action === 'comment_add').payload.added) === '["mine"]');

    // The same with the time the page last saw the card, as Kasper's page, SyncMate and the auto-posted job send it: the known answer.
    id = card({ name: 'Old name', updated_at: '2026-12-24T09:00:00.000Z', caption_tweaks: JSON.stringify([note('n1')]) });
    meanwhile(`update public.calendar_posts set cta = 'Theirs', updated_at = '2026-12-24T09:05:00.000Z' where id = '${id}'`);
    r = await save({ id, name: 'Mine', caption_tweaks: JSON.stringify([note('n1'), note('mine')]) }, { comments_base_at: '2026-12-24T09:00:00.000Z' });
    now = row(id);
    ok('with a base time: "someone else updated this card", even for another field, and nothing is written', r.status === 200 && r.body.conflict === true
      && /someone else updated this card \(name\)/.test(r.body.error) && now.name === 'Old name' && now.cta === 'Theirs' && noteIds(now.caption_tweaks) === 'n1' && !events(id).length);

    // The same moment written another way is not a change: urgent times are time columns.
    id = card({ video_urgent_pinged_at: '2026-12-24T09:30:00.123456+02:00', video_status_at: '2026-12-24T09:30:00Z' });
    r = await save({ id, name: 'Named' });
    ok('time columns do not look like a change', r.body.ok === true && calls.filter((c) => c === 'rpc calendar_card_save_v1').length === 1);

    // New cards.
    r = await save({ id: 'whole-new', name: 'A new card', status: 'In Progress', video_status: 'In Progress', caption_tweaks: JSON.stringify([note('n1')]) });
    now = row('whole-new');
    ok('a new card, with its notes and its history line', r.body.ok === true && now.name === 'A new card' && noteIds(now.caption_tweaks) === 'n1' && JSON.stringify(now.note_reactions) === '[]'
      && events('whole-new').map((e) => e.action).includes('create'));
    meanwhile(`insert into public.calendar_posts(client, id, name, caption) values ('${CLIENT}', 'whole-both', 'Theirs first', 'Their words')`);
    r = await save({ id: 'whole-both', name: 'Mine', status: 'In Progress' });
    ok('a card somebody else made in between is updated, not refused', r.body.ok === true && row('whole-both').name === 'Mine' && row('whole-both').caption === 'Their words' && !events('whole-both').some((e) => e.action === 'create'));
    r = await save({ id: 'whole-empty', video_status: 'Approved' });
    ok('a status for a card that is not there makes no card', r.status === 400 && /phantom-row guard/.test(r.body.error) && !row('whole-empty'));
    id = card();
    meanwhile(`delete from public.calendar_posts where id = '${id}'`);
    r = await save({ id, video_status: 'Approved' });
    ok('nor for one deleted in between (it used to answer "saved")', r.status === 400 && r.body.ok === false && !row(id));

    // A card that never stops moving.
    id = card({ name: 'Start' });
    let turn = 0;
    meanwhile(() => `update public.calendar_posts set cta = 'turn ${++turn}' where id = '${id}'`, true);
    r = await save({ id, name: 'Mine' });
    beforeSave = null;
    ok('a card that never stops moving: 503, and nothing of mine is written', r.status === 503 && r.body.error === 'card_busy' && row(id).name === 'Start' && turn === 4 && !events(id).length);

    // Many people at the same moment, each in a session of their own.
    id = card({ graphic_tweaks: '' });
    const all = await Promise.all([1, 2, 3].map((i) => save({ id, graphic_tweaks: JSON.stringify([note('p' + i)]), [['name', 'cta', 'caption'][i - 1]]: 'by ' + i })));
    now = row(id);
    ok('three saves at the same moment all land, with all notes', all.every((x) => x.body.ok === true) && noteIds(now.graphic_tweaks).split(',').sort().join() === 'p1,p2,p3'
      && [now.name, now.cta, now.caption].join() === 'by 1,by 2,by 3' && events(id).filter((e) => e.action === 'comment_add').length === 3);

    // A client takes back their own approval of a caption (test/client-take-back.js has the rule).
    writer = 'client';
    const minutesAgo = (m) => new Date(Date.now() - m * 60000).toISOString();
    const approved = (m) => ({ caption: 'Their words', caption_status: 'Approved', caption_status_at: minutesAgo(m), client_caption_approved_at: minutesAgo(m), caption_tweaks: JSON.stringify([note('n1')]) });
    const takeBack = { caption_status: 'Client Approval', client_caption_approved_at: '' };
    const said = (m) => cluster.exec(`insert into public.calendar_post_events (client, post_id, ts, role, action, component, from_status, to_status) values ('${CLIENT}', '${id}', now() - interval '${m} minutes', 'client', 'status_change', 'caption', 'Client Approval', 'Approved')`);
    id = card(approved(2)); said(2);
    r = await save({ id, ...takeBack }, { take_back: 'caption' });
    now = row(id);
    ok('a client takes back a caption: it waits for them again, words and notes stay', r.body.ok === true && now.caption_status === 'Client Approval' && !now.client_caption_approved_at
      && now.caption === 'Their words' && noteIds(now.caption_tweaks) === 'n1' && events(id).some((e) => e.component === 'caption' && e.to_status === 'Client Approval' && e.role === 'client'));
    id = card(approved(2)); said(2);
    meanwhile(`update public.calendar_posts set status = 'Scheduled' where id = '${id}'`);
    r = await save({ id, ...takeBack }, { take_back: 'caption' });
    ok('planned by the team in the same moment: refused, and the caption stays approved', r.status === 409 && r.body.reason === 'moved_on' && row(id).caption_status === 'Approved');
    id = card(approved(11)); said(11);
    r = await save({ id, ...takeBack }, { take_back: 'caption' });
    ok('eleven minutes later: refused', r.status === 409 && r.body.reason === 'too_late' && changes(id) === 0);
    r = await save({ id, caption: 'x' });
    ok('and a client saves nothing else here', r.status === 403 && row(id).caption === 'Their words');
    writer = 'staff';

    // History that cannot be written.
    cluster.exec('alter table public.calendar_post_events add constraint fixture_no check (false) not valid;');
    id = card();
    r = await save({ id, video_status: 'Approved' });
    ok('history that cannot be written never stops the save', r.body.ok === true && row(id).video_status === 'Approved' && !events(id).length);
    cluster.exec('alter table public.calendar_post_events drop constraint fixture_no;');

    // The function by itself.
    const seen = lit(JSON.stringify(row(id)));
    const direct = (fields) => api({}, `select public.calendar_card_save_v1('${CLIENT}', '${id}', ${seen}::jsonb, ${lit(JSON.stringify(fields))}::jsonb, '[]'::jsonb)`);
    r = await direct({ name: 'x', no_such_field: 'y' });
    ok('a field that is not a column is refused, and nothing is saved', /not a field of a card: no_such_field/.test(r.error.message) && row(id).name !== 'x');
    r = await direct({ client: 'other', id: 'other', name: 'Named' });
    ok('a save can never move a card to another client or id', r.data.saved === true && row(id).name === 'Named' && !jsonRows(cluster, `select 1 from public.calendar_posts where client = 'other'`).length);

    cluster.runFile(FILE.replace('.sql', '.ROLLBACK.sql'));
    ok('the undo file takes it away', scalar(cluster, when) === 'f');
  } finally {
    if (cluster) cluster.stop();
  }
  console.log(`\ncard-saves-whole-postgres: ${passed} passed, ${failed} failed`);
  assert.equal(failed, 0);
})().catch((e) => { console.error(e); process.exit(1); });
