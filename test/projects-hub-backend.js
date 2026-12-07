'use strict';
// Projects Hub backend: the admin-only reader and the locked-down migration.
// Everything here is made-up text; no real project, client or staff names belong in this public repo.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let passed = 0;
const ok = (c, m) => { assert.ok(c, m); passed++; console.log('  ok  ' + m); };

(async () => {
  const R = await import('../supabase/functions/projects-hub-read/logic.mjs');
  const raw = {
    projects: [
      { id: 'p1', name: 'Project one', status: 'active', owner: 'Owner A', summary: 'Sum', details: { 'Next step': 'Do it' }, sort_order: 2, archived: false, updated_at: '2026-01-05T10:00:00Z' },
      { id: 'p2', name: 'Project two', status: 'Weird Word', owner: null, summary: null, details: ['not', 'an', 'object'], sort_order: 1, archived: false, updated_at: '2026-01-01T10:00:00Z' },
      { id: 'p3', name: 'Old project', status: 'done', archived: true, details: {}, updated_at: '2026-01-01T10:00:00Z' },
    ],
    updates: [
      { id: 1, project_id: 'p1', body: 'first', kind: 'note', details: {}, created_at: '2026-01-03T10:00:00Z' },
      { id: 2, project_id: 'p1', body: 'second', kind: null, details: { link: 'x' }, created_at: '2026-01-07T10:00:00Z' },
    ],
    tasks: [
      { id: 't1', project_id: 'p1', title: 'Task one', status: 'todo', owner: null, due_date: '2026-01-08', details: {}, done_at: null },
      { id: 't2', project_id: null, title: 'Loose task', status: 'Done', due_date: null, details: {}, done_at: null },
      { id: 't3', project_id: 'p3', title: 'Task on archived project', status: 'todo', details: {}, done_at: null },
      { id: 't4', project_id: 'p2', title: 'Finished by date', status: 'whatever', details: {}, done_at: '2026-01-06T00:00:00Z' },
    ],
  };
  let loads = 0;
  const deps = {
    authorize: (k) => (k === 'ADMIN' ? { ok: true, role: 'admin' } : k === 'SMM' ? { ok: false, role: 'smm' } : { ok: false, role: null }),
    failureStatus: (a) => (a.role ? 403 : 401),
    load: async () => { loads++; return raw; },
  };
  const get = (key, method = 'GET', d = deps) => R.handle(new Request('https://x.test/projects-hub-read', { method, headers: key ? { 'x-syncview-key': key } : {} }), d);
  ok((await get('')).status === 401, 'no key is refused with 401');
  ok((await get('nope')).status === 401, 'an unknown key is refused with 401');
  ok((await get('SMM')).status === 403, 'a non-admin role key is refused with 403');
  ok(loads === 0, 'nothing is read from the database before the key is accepted');
  for (const m of ['POST', 'PUT', 'DELETE']) ok((await get('ADMIN', m)).status === 405, m + ' is refused');
  const res = await get('ADMIN');
  const body = await res.json();
  ok(res.status === 200 && body.ok === true, 'admin key gets the data');
  ok(res.headers.get('cache-control') === 'no-store', 'reply is never cached');
  ok(body.projects.length === 2 && !body.projects.some((p) => p.id === 'p3'), 'archived projects are left out');
  const p1 = body.projects.find((p) => p.id === 'p1');
  ok(p1.updates.length === 2 && p1.updates[0].body === 'second', 'updates come newest first');
  ok(p1.last_activity === '2026-01-07T10:00:00Z', 'last activity is the newest of the project and its updates');
  ok(p1.details['Next step'] === 'Do it', 'free-form details are passed through');
  const p2 = body.projects.find((p) => p.id === 'p2');
  ok(JSON.stringify(p2.details) === '{}' && p2.status === 'Weird Word' && p2.updates.length === 0, 'bad details become an empty object, unknown status words pass through');
  ok(body.tasks.length === 3 && !body.tasks.some((t) => t.id === 't3'), 'tasks on archived projects are left out');
  ok(body.tasks.find((t) => t.id === 't2').done === true && body.tasks.find((t) => t.id === 't4').done === true && body.tasks.find((t) => t.id === 't1').done === false, 'done is worked out from the status word or the done date');
  const bad = await get('ADMIN', 'GET', { ...deps, load: async () => { throw new Error('boom'); } });
  ok(bad.status === 500 && (await bad.json()).error === 'read_failed', 'a database failure is a plain 500 with no detail');

  // ---- migration
  const mig = read('supabase/migrations/20261124170000_projects_hub.sql');
  for (const t of ['projects_hub_projects', 'projects_hub_updates', 'projects_hub_tasks']) {
    ok(new RegExp('alter table public\\.' + t + ' enable row level security;').test(mig), t + ' has row level security on');
    ok(new RegExp('revoke all on public\\.' + t + ' from public, anon, authenticated, service_role;').test(mig), t + ' revokes all four roles');
    ok(new RegExp('grant select, insert, update, delete on public\\.' + t + ' to service_role;').test(mig), t + ' grants only service_role');
  }
  ok(/revoke all on sequence public\.projects_hub_updates_id_seq from public, anon, authenticated, service_role;/.test(mig), 'the updates sequence revokes all four roles');
  ok(!/to (anon|authenticated|public)\b/.test(mig.replace(/^\s*--.*$/gm, '')), 'nothing is granted to a browser role');
  // ---- v2 columns
  const raw2 = { projects: [{ id: 'q1', name: 'N', status: 'active', importance: 'minor', priority: 'high', waiting_on: 'W', due_date: '2026-12-01', done_at: null, link: 'https://x.test', source_id: 'hidden-key', details: {}, archived: false, updated_at: new Date().toISOString() }, { id: 'q2', name: 'M', status: 'x', importance: 'weird', priority: 'urgent', details: {}, archived: false, updated_at: new Date().toISOString() }], updates: [], tasks: [] };
  const v2 = await (await get('ADMIN', 'GET', { ...deps, load: async () => raw2 })).json();
  const q1 = v2.projects.find((p) => p.id === 'q1'), q2 = v2.projects.find((p) => p.id === 'q2');
  ok(q1.importance === 'minor' && q1.priority === 'high' && q1.waiting_on === 'W' && q1.due_date === '2026-12-01' && q1.link === 'https://x.test', 'the new project fields are passed through');
  ok(!('source_id' in q1) && !JSON.stringify(v2).includes('hidden-key'), 'source_id is never returned');
  ok(q2.importance === 'major' && q2.priority === null, 'an unknown importance or priority falls back to safe values');
  const mig2 = read('supabase/migrations/20261126170000_projects_hub_minimal.sql');
  ok(/importance text not null default 'major'/.test(mig2) && /check \(importance in \('major', 'minor'\)\)/.test(mig2) && /unique index if not exists projects_hub_projects_source_id_key/.test(mig2), 'the v2 migration adds importance with a check and a unique source_id');
  ok(!/\b(drop|delete|truncate)\b/i.test(mig2.replace(/^\s*--.*$/gm, '')) && !/\bgrant\b/i.test(mig2.replace(/^\s*--.*$/gm, '')), 'the v2 migration only adds, never drops or grants');
  // ---- tree columns
  const raw3 = { projects: [{ id: 'c1', name: 'Child', parent_id: 'p1', notes: 'Some notes', details: {}, archived: false, updated_at: new Date().toISOString() }, { id: 'c2', name: 'Top', details: {}, archived: false, updated_at: new Date().toISOString() }], updates: [], tasks: [] };
  const v3 = await (await get('ADMIN', 'GET', { ...deps, load: async () => raw3 })).json();
  ok(v3.projects.find((p) => p.id === 'c1').parent_id === 'p1' && v3.projects.find((p) => p.id === 'c1').notes === 'Some notes', 'parent_id and notes are passed through');
  ok(v3.projects.find((p) => p.id === 'c2').parent_id === null && v3.projects.find((p) => p.id === 'c2').notes === null, 'a top level project has no parent and no notes');
  const mig3 = read('supabase/migrations/20261207030000_projects_hub_tree.sql');
  const code3 = mig3.replace(/^\s*--.*$/gm, '');
  ok(/add column if not exists parent_id uuid references public\.projects_hub_projects \(id\) on delete set null/.test(code3) && /add column if not exists notes text/.test(code3) && /parent_id <> id/.test(code3), 'the tree migration adds parent_id (never to itself) and notes');
  ok(!/\b(drop|truncate)\b|(?<!on )\bdelete\b/i.test(code3) && !/\bgrant\b/i.test(code3), 'the tree migration only adds, never drops or grants');
  console.log('projects-hub-backend: ' + passed + ' checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
