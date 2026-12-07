// projects-hub-read: pure request handling, separated from Deno so Node tests can drive it.
// The page gets projects, their latest updates and the tasks in one JSON reply.

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-syncview-key, x-syncview-actor, x-syncview-role',
  'Cache-Control': 'no-store',
};

export const UPDATES_PER_PROJECT = 30;
export const DONE_WORDS = ['done', 'completed', 'complete', 'closed', 'shipped'];

function json(obj, status = 200, cors = CORS) {
  return new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

const text = (v, max) => (v === null || v === undefined ? null : String(v).slice(0, max));
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

export function projectOut(r, updates) {
  const mine = updates.filter((u) => u.project_id === r.id).slice(0, UPDATES_PER_PROJECT);
  const stamps = [r.updated_at, ...(mine.length ? [mine[0].created_at] : [])].filter(Boolean).sort();
  return {
    id: r.id, name: text(r.name, 200), status: text(r.status, 60) || 'active', owner: text(r.owner, 100),
    summary: text(r.summary, 2000), details: obj(r.details), sort_order: Number(r.sort_order) || 0,
    parent_id: r.parent_id || null, notes: text(r.notes, 4000),
    importance: r.importance === 'minor' ? 'minor' : 'major',
    waiting_on: text(r.waiting_on, 100), priority: ['high', 'medium', 'low'].includes(r.priority) ? r.priority : null,
    due_date: r.due_date || null, done_at: r.done_at || null, link: text(r.link, 500),
    last_activity: stamps.length ? stamps[stamps.length - 1] : null,
    updates: mine.map((u) => ({ id: u.id, body: text(u.body, 4000), kind: text(u.kind, 40), details: obj(u.details), created_at: u.created_at })),
  };
}

export function taskOut(r) {
  const status = text(r.status, 60) || 'todo';
  return {
    id: r.id, project_id: r.project_id || null, title: text(r.title, 300), status, owner: text(r.owner, 100),
    due_date: r.due_date || null, details: obj(r.details), done_at: r.done_at || null,
    done: DONE_WORDS.includes(status.toLowerCase()) || !!r.done_at,
  };
}

// deps: { cors (optional, the browser headers the function answers with), authorize(key) -> {ok, role}, failureStatus(auth) -> 401|403, load() -> {projects, updates, tasks} }
export async function handle(req, deps) {
  const cors = deps.cors || CORS;
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'GET') return json({ ok: false, error: 'method_not_allowed' }, 405, cors);
  const key = (req.headers.get('x-syncview-key') || '').trim();
  const auth = deps.authorize(key);
  if (!auth.ok) return json({ ok: false, error: auth.role ? 'forbidden' : 'unauthorized' }, deps.failureStatus(auth), cors);
  let raw;
  try {
    raw = await deps.load();
  } catch (e) {
    return json({ ok: false, error: 'read_failed' }, 500, cors);
  }
  const updates = [...raw.updates].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const projects = raw.projects.filter((p) => !p.archived).map((p) => projectOut(p, updates));
  const ids = new Set(projects.map((p) => p.id));
  const tasks = raw.tasks.map(taskOut).filter((t) => !t.project_id || ids.has(t.project_id));
  return json({ ok: true, generated_at: new Date().toISOString(), projects, tasks }, 200, cors);
}
