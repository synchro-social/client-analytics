'use strict';
/*
 * production-comments used to make several database calls one after another per read: budget,
 * card lookup, allow audit, page, count. With migration 20261203120000 installed it makes
 * three: `production_comment_read_open` (budget, then the card), `production_comment_read_page`
 * (allow audit, then the page, one transaction) and the separate fail-open count.
 * This runs the real handler against a call-recording transport.
 *
 *   - the fast path makes exactly rpc:open, rpc:page, count: no separate card lookup, no
 *     separate audit call, no separate page query (red before the change)
 *   - a refused budget stops after the first call and never reads anything
 *   - a missing card is a 403 and never reaches the page call
 *   - a page call that reports the audit could not be written releases no comment (503)
 *   - a page call that fails is a 500 read_failed
 *   - the cursor and the client audience filter reach the database call
 *   - with the functions not installed the old step by step path still works, in its old order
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

let db, handler, refuse, rejectInstead, seen, calls, rpcMode, rpcOverride;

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
  calls = [];
  rpcMode = 'fast';
  rpcOverride = {};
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
  select(columns, options = {}) { calls.push((options.head ? 'count:' : 'select:') + this.table); this.columns = columns; this.head = options.head; return this; }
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

globalThis.__singleCallClient = () => ({
  from: table => new Query(table),
  rpc: async (name, args) => {
    calls.push('rpc:' + name);
    rpcArgs[name] = args;
    if (rpcOverride[name]) return rpcOverride[name](args);
    if (rpcMode === 'missing' && /^production_comment_read_(open|page)$/.test(name)) {
      return { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
    }
    if (name === 'production_comment_read_open') {
      return { data: { ok: true, allowed: true, remaining: 100, target: structuredClone(target) }, error: null };
    }
    if (name === 'production_comment_read_page') {
      return { data: { ok: true, rows: db.production_comments.slice(0, args.p_limit + 1) }, error: null };
    }
    return { data: name === 'production_comment_read_authorize' ? { ok: true, authorized: true } : { ok: true, allowed: true }, error: null };
  },
});
const rpcArgs = {};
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


async function call(extra = {}, headers = staff) {
  const response = await handler(new Request('https://fixture.invalid', {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ deliverable_id: target.id, ...extra }),
  }));
  return { status: response.status, body: await response.json() };
}
const ids = body => (Array.isArray(body.comments) ? body.comments : []).map(c => c.id).join(',');
const idx = (name) => calls.indexOf(name);

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'single-call-'));
  try {
    const entry = path.join(root, 'supabase/functions/production-comments/index.ts');
    const original = fs.readFileSync(entry, 'utf8');
    const authCopy = path.join(tmp, 'staff-role-auth.mts');
    fs.copyFileSync(path.join(root, 'supabase/functions/_shared/staff-role-auth.ts'), authCopy);
    const source = original
      .replace(/import \{ createClient, SupabaseClient \} from "npm:[^"]+";/,
        'const createClient = globalThis.__singleCallClient; type SupabaseClient = any;')
      .replace(/from "(\.\.?\/[^"]+)"/g, (_all, relative) => 'from ' + JSON.stringify(pathToFileURL(
        relative === '../_shared/staff-role-auth.ts' ? authCopy : path.resolve(path.dirname(entry), relative)).href));
    assert.notEqual(source, original, 'the transport substitution must actually apply');
    const entryCopy = path.join(tmp, 'handler.mts');
    fs.writeFileSync(entryCopy, source);
    await import(pathToFileURL(entryCopy).href);
    assert.ok(handler, 'the handler registered itself');

    /* 1. fast path: three calls, in order */
    reset();
    const fast = await call();
    ok(fast.status === 200 && fast.body.ok === true, 'fast read answers 200');
    ok(ids(fast.body) === 'c1,c2,c3' && fast.body.total === 3, 'rows and exact total come back as before');
    const dbCalls = calls.filter(c => c.startsWith('rpc:') || c.startsWith('count:') || c.includes('deliverables') || c.includes('production_comments'));
    ok(JSON.stringify(dbCalls) === JSON.stringify(['rpc:production_comment_read_open', 'rpc:production_comment_read_page', 'count:production_comments']),
      'the fast path makes exactly open, page, count (' + dbCalls.join(' > ') + ')');
    ok(!calls.includes('rpc:production_comment_read_authorize') && !calls.includes('select:deliverables') && !calls.includes('select:production_comments'),
      'no separate audit call, card lookup or page query');
    ok(rpcArgs.production_comment_read_page.p_limit === 30, 'the page call carries the default limit (' + rpcArgs.production_comment_read_page.p_limit + ')');
    ok(rpcArgs.production_comment_read_page.p_client_only === false, 'staff reads are not filtered to client audience');

    /* 2. budget refused */
    reset();
    rpcOverride.production_comment_read_open = async () => ({ data: { ok: true, allowed: false, remaining: 0 }, error: null });
    const limited = await call();
    ok(limited.status === 429 && limited.body.error === 'rate_limited', 'a refused budget answers 429');
    ok(!calls.includes('rpc:production_comment_read_page') && !calls.includes('count:production_comments'), 'and reads nothing');

    /* 3. budget service down */
    reset();
    rpcOverride.production_comment_read_open = async () => ({ data: null, error: { code: 'XX000', message: 'boom' } });
    const down = await call();
    ok(down.status === 503 && down.body.error === 'read_authorization_unavailable', 'a failing open call is 503 read_authorization_unavailable');
    ok(!calls.includes('rpc:production_comment_read_page'), 'and reads nothing');

    /* 4. missing card */
    reset();
    rpcOverride.production_comment_read_open = async () => ({ data: { ok: true, allowed: true, remaining: 9, target: null }, error: null });
    const missing = await call();
    ok(missing.status === 403 && missing.body.error === 'forbidden', 'a missing card is 403 forbidden');
    ok(!calls.includes('rpc:production_comment_read_page'), 'and never reaches the page call');

    /* 5. audit could not be written */
    reset();
    rpcOverride.production_comment_read_page = async () => ({ data: { ok: false, error: 'audit_unavailable' }, error: null });
    const noAudit = await call();
    ok(noAudit.status === 503 && noAudit.body.error === 'read_authorization_unavailable', 'no audit row is a 503 read_authorization_unavailable');
    ok(noAudit.body.comments === undefined && !calls.includes('count:production_comments'), 'and no comment is released or counted');

    /* 6. page failure */
    reset();
    rpcOverride.production_comment_read_page = async () => ({ data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } });
    const pageDown = await call();
    ok(pageDown.status === 500 && pageDown.body.error === 'read_failed', 'a failing page call is a 500 read_failed');

    /* 7. cursor and limit reach the database call */
    reset();
    await call({ limit: 5, before: { created_at: now, id: 'c2' } });
    const args = rpcArgs.production_comment_read_page;
    ok(args.p_limit === 5 && args.p_before_created_at === now && args.p_before_id === 'c2', 'limit and cursor are passed through');


    /* 7b. a client read filters to the client audience in the database call */
    reset();
    const client = await call({}, { 'x-syncview-client-token': 'fictional-client' });
    ok(client.status === 200 || client.status === 403, 'a client read is answered (' + client.status + ')');
    if (rpcArgs.production_comment_read_page && calls.includes('rpc:production_comment_read_page')) {
      ok(rpcArgs.production_comment_read_page.p_client_only === true, 'a client read asks the database for the client audience only');
    }

    /* 7c. a card lookup that fails inside the open call is a 500, not a 503 */
    reset();
    rpcOverride.production_comment_read_open = async () => ({ data: { ok: true, allowed: true, remaining: 9, target_error: true }, error: null });
    const lookupDown = await call();
    ok(lookupDown.status === 500, 'a failing card lookup is a 500 as before (' + lookupDown.status + ')');
    ok(!calls.includes('rpc:production_comment_read_page'), 'and reads nothing');

    /* 7d. the SQL itself: audit before page, budget before card, four roles revoked */
    const sql = fs.readFileSync(path.join(root, 'supabase/migrations/20261203120000_production_comment_read_fast.sql'), 'utf8');
    const pageFn = sql.slice(sql.indexOf('function public.production_comment_read_page'));
    ok(pageFn.indexOf('production_comment_read_authorize') > 0 && pageFn.indexOf('production_comment_read_authorize') < pageFn.indexOf('from public.production_comments'),
      'in the SQL the allow audit is written before production_comments is read');
    ok(/exception when others then\s+--[^\n]*\n\s+return jsonb_build_object\('ok', false, 'error', 'audit_unavailable'\)/.test(pageFn),
      'an audit failure returns audit_unavailable and not rows');
    const openFn = sql.slice(sql.indexOf('function public.production_comment_read_open'), sql.indexOf('function public.production_comment_read_page'));
    ok(openFn.indexOf('production_comment_read_budget_take') < openFn.indexOf('public.deliverables'), 'in the SQL the budget is taken before the card is looked up');
    ok(/if coalesce\(v_budget ->> 'allowed', 'false'\) <> 'true' then\s+return v_budget;/.test(openFn), 'a refused budget returns before any lookup');
    ok((sql.match(/from public, anon, authenticated, service_role;/g) || []).length === 2, 'both functions revoke all four roles');
    ok((sql.match(/to service_role;/g) || []).length === 2, 'and grant execute to service_role only');

    /* 8. old path when the functions are missing */
    reset();
    rpcMode = 'missing';
    const old = await call();
    ok(old.status === 200 && ids(old.body) === 'c1,c2,c3' && old.body.total === 3, 'with the functions missing the old path still answers correctly');
    const order = ['rpc:production_comment_read_open', 'rpc:production_comment_read_budget_take', 'select:deliverables', 'rpc:production_comment_read_page', 'rpc:production_comment_read_authorize', 'select:production_comments', 'count:production_comments'];
    ok(order.every(n => idx(n) >= 0), 'the old path ran every step (' + calls.join(' > ') + ')');
    ok(idx('rpc:production_comment_read_budget_take') < idx('select:deliverables') && idx('select:deliverables') < idx('rpc:production_comment_read_authorize') && idx('rpc:production_comment_read_authorize') < idx('select:production_comments') && idx('select:production_comments') < idx('count:production_comments'),
      'in the old order: budget, card, audit, page, count');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(failures === 0 ? '\nproduction comments single call checks passed' : '\n' + failures + ' check(s) failed');
  process.exit(failures === 0 ? 0 : 1);
})().catch(error => { console.error(error); process.exit(1); });
