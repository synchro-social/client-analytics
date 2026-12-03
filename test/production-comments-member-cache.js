'use strict';
/*
 * Every comment read used to fetch the whole active team roster first, as one of
 * six database round trips in a row. The roster is the same for every caller and
 * changes rarely, so a successful read is now kept for 30 seconds per function
 * instance. This runs the real handler against a counting transport.
 *
 *   - repeated reads inside 30 s fetch the roster ONCE (red before the change)
 *   - after 30 s the roster is fetched again, so a member who was deactivated
 *     loses access within that window
 *   - a failed roster read is never kept
 *   - the cache never grants access: an actor not on the roster is still refused
 *   - the read budget, target lookup and allow audit still come before any
 *     comment is read (order pinned in production-comments-source.js)
 */
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { spawnSync } = require('child_process');

// The handler is TypeScript. Re-enter under the type stripper once.
if (!process.execArgv.includes('--experimental-strip-types')) {
  const run = spawnSync(process.execPath,
    ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', __filename],
    { stdio: 'inherit' });
  process.exit(run.status == null ? 1 : run.status);
}

const root = path.resolve(__dirname, '..');
const { extractFunction } = require('./helpers/extract-function');


let failures = 0;
function ok(condition, message) {
  if (condition) console.log('  ok  ' + message);
  else { failures++; console.error('FAIL  ' + message); }
}

const now = '2026-09-01T12:00:00.000Z';
const target = {
  id: 'fail-open-deliverable', client_slug: 'fixture-failopen',
  team: 'video', origin: 'calendar', card_id: 'fail-open-card',
};
const row = (id, extra = {}) => ({
  id, deliverable_id: target.id, native_comment_id: id,
  author_name: 'Fixture reviewer', role: 'smm', body: 'Body of ' + id,
  component: 'video', is_tweak: false, round: null,
  source_created_at: now, source_updated_at: now,
  created_at: now, updated_at: now, version: 1, audience: 'internal', ...extra,
});

let db, handler, refuse, rejectInstead, seen, memberReads, memberFail;

function reset(comments = [row('c1'), row('c2'), row('c3')]) {
  // `refuse` names which of the two production_comments queries the transport
  // turns down: the counting one ('count'), the paging one ('page'), or both.
  refuse = new Set();
  // A count can also REJECT rather than resolve with an error (an aborted
  // socket, a thrown transport). Promise.all propagates a rejection, so a fix
  // that only inspected `.error` would still 500. This switches which failure
  // shape the refused query produces.
  rejectInstead = false;
  seen = [];
  memberReads = 0;
  memberFail = false;
  db = {
    team_members: [{ id: 'reviewer', name: 'Fixture Reviewer', role: 'smm', active: true, team: null }],
    deliverables: [structuredClone(target)],
    production_comments: comments.map(c => structuredClone(c)),
    calendar_posts: [], sample_reviews: [], production_comment_card_links: [],
    client_access: [{ slug: target.client_slug, review_token: 'fictional-client' }],
    clients: [{ slug: target.client_slug, active: true }],
  };
}

class Query {
  constructor(table) { this.table = table; this.filters = []; this.cap = Infinity; this.head = false; this.single = false; }
  select(columns, options = {}) { if (this.table === 'team_members') { memberReads++; this.memberFail = memberFail; } this.columns = columns; this.head = options.head; return this; }
  eq(key, value) { this.filters.push(row => row[key] === value); return this; }
  in(key, values) { this.filters.push(row => values.includes(row[key])); return this; }
  order() { return this; }
  limit(value) { this.cap = value; return this; }
  or() { return this; }
  maybeSingle() { this.single = true; return this; }
  insert() { this.inserted = true; return this; }
  // The count query is the head/count one; the page query is the other read of
  // the same table. Discriminating by SHAPE rather than by call order is what
  // lets the fixture refuse exactly one of two concurrent queries.
  get role() {
    if (this.table !== 'production_comments' || this.inserted) return '';
    return this.head ? 'count' : 'page';
  }
  then(resolve, reject) {
    try {
      if (this.table === 'team_members' && this.memberFail) return Promise.resolve({ data: null, error: { message: 'down' } }).then(resolve, reject);
      const role = this.role;
      if (role) seen.push(role);
      if (role && refuse.has(role)) {
        if (rejectInstead) return Promise.reject(new Error('synthetic ' + role + ' rejection')).then(resolve, reject);
        return Promise.resolve({ data: null, count: null, error: { message: 'canceling statement due to statement timeout', code: '57014' } }).then(resolve, reject);
      }
      const rows = structuredClone((db[this.table] || []).filter(r => this.filters.every(fn => fn(r))));
      const data = this.head ? null : this.single ? (rows.length === 1 ? rows[0] : null) : rows.slice(0, this.cap);
      return Promise.resolve({ data, count: rows.length, error: this.single && rows.length > 1 ? {} : null }).then(resolve, reject);
    } catch (error) { return Promise.reject(error).then(resolve, reject); }
  }
}

globalThis.__memberCacheClient = () => ({
  from: table => new Query(table),
  rpc: async name => /^production_comment_read_(open|page)$/.test(name) ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } } : ({
    data: name === 'production_comment_read_authorize' ? { ok: true, authorized: true } : { ok: true, allowed: true },
    error: null,
  }),
});
globalThis.Deno = {
  env: { get: name => ({
    SUPABASE_URL: 'https://fixture.invalid',
    SUPABASE_SERVICE_ROLE_KEY: 'fictional-service',
    ROLE_KEY_SMM: 'fictional-staff',
  }[name]) },
  serve: fn => { handler = fn; },
};
globalThis.fetch = () => { throw new Error('network forbidden'); };

const staff = { 'x-syncview-key': 'fictional-staff', 'x-syncview-actor': 'Fixture Reviewer' };
async function call(extra = {}) {
  const response = await handler(new Request('https://fixture.invalid', {
    method: 'POST',
    headers: { ...staff, 'content-type': 'application/json' },
    body: JSON.stringify({ deliverable_id: target.id, ...extra }),
  }));
  return { status: response.status, body: await response.json() };
}


async function call(headers = staff) {
  const response = await handler(new Request('https://fixture.invalid', {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ deliverable_id: target.id }),
  }));
  return { status: response.status, body: await response.json() };
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'member-cache-'));
  const realNow = Date.now;
  let clock = realNow();
  Date.now = () => clock;
  try {
    const entry = path.join(root, 'supabase/functions/production-comments/index.ts');
    const original = fs.readFileSync(entry, 'utf8');
    const authCopy = path.join(tmp, 'staff-role-auth.mts');
    fs.copyFileSync(path.join(root, 'supabase/functions/_shared/staff-role-auth.ts'), authCopy);
    const source = original
      .replace(/import \{ createClient, SupabaseClient \} from "npm:[^"]+";/,
        'const createClient = globalThis.__memberCacheClient; type SupabaseClient = any;')
      .replace(/from "(\.\.?\/[^"]+)"/g, (_all, relative) => 'from ' + JSON.stringify(pathToFileURL(
        relative === '../_shared/staff-role-auth.ts' ? authCopy : path.resolve(path.dirname(entry), relative)).href));
    assert.notEqual(source, original, 'the transport substitution must actually apply');
    const entryCopy = path.join(tmp, 'handler.mts');
    fs.writeFileSync(entryCopy, source);
    await import(pathToFileURL(entryCopy).href);
    assert.ok(handler, 'the handler registered itself');

    reset();
    const first = await call();
    ok(first.status === 200 && first.body.ok === true, 'first read answers 200');
    for (let i = 0; i < 4; i++) { clock += 2000; await call(); }
    ok(memberReads === 1, 'five reads inside 30 s fetch the roster once (' + memberReads + ')');

    const stranger = await call({ ...staff, 'x-syncview-actor': 'Somebody Else' });
    ok(stranger.status === 403, 'a cached roster still refuses an actor who is not on it (' + stranger.status + ')');

    db.team_members[0].active = false;
    const stillIn = await call();
    ok(stillIn.status === 200, 'a member deactivated a moment ago still reads inside the 30 s window');
    clock += 31000;
    const gone = await call();
    ok(gone.status === 403, 'after 30 s the roster is read again and the deactivated member is refused (' + gone.status + ')');
    ok(memberReads === 2, 'exactly one more roster read (' + memberReads + ')');

    reset();
    clock += 120000;
    memberFail = true;
    const down = await call();
    ok(down.status >= 500, 'a failed roster read still fails the request (' + down.status + ')');
    memberFail = false;
    const back = await call();
    ok(back.status === 200, 'and the failure was not kept: the next read succeeds (' + back.status + ')');
    ok(memberReads === 2, 'two roster reads in total for the failure scenario (' + memberReads + ')');
  } finally {
    Date.now = realNow;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(failures === 0 ? '\nmember roster cache checks passed' : '\n' + failures + ' check(s) failed');
  process.exit(failures === 0 ? 0 : 1);
})().catch(error => { console.error(error); process.exit(1); });
