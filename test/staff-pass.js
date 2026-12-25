'use strict';
/*
 * Personal staff passes: the wrapper that goes around a function's handler, and key-verify with a pass.
 * Executed, not read: a pass must arrive at the handler as the role key of the person's own role with the
 * person's own name, and anything that is not a pass must arrive untouched.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { stripTypeScriptTypes } = require('module');
const os = require('os');
const ROOT = path.resolve(__dirname, '..');
const FN = path.join(ROOT, 'supabase', 'functions');
let passed = 0;
const ok = (c, m) => { assert.ok(c, m); passed++; console.log('  ok  ' + m); };

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'staff-pass-'));
  const file = path.join(dir, 'staff-pass.mjs');
  fs.writeFileSync(file, stripTypeScriptTypes(fs.readFileSync(path.join(FN, '_shared/staff-pass.ts'), 'utf8')));
  const P = await import(pathToFileURL(file).href);

  const NOW = Date.parse('2026-12-25T12:00:00Z');
  const pass = P.newStaffPass();
  const hash = await P.staffPassHash(pass);
  ok(/^svp_[A-Za-z0-9_-]{43}$/.test(pass) && pass !== P.newStaffPass(), 'a new pass has the pass shape and is new each time');
  const row = (over, member) => ({ id: 'p1', kind: 'session', expires_at: '2027-01-01T00:00:00Z', revoked_at: null,
    member: { id: 'm1', name: 'Fixture Editor', email: null, role: 'editor', team: 'video', active: true, ...member }, ...over });
  const secrets = { SUPABASE_URL: 'https://x.invalid', SUPABASE_SERVICE_ROLE_KEY: 'svc', ROLE_KEY_ADMIN: 'k-admin', ROLE_KEY_SMM: 'k-smm', ROLE_KEY_CREATIVE: 'k-creative' };
  const setup = (answer, env = secrets) => {
    const calls = [];
    const deps = { env: n => env[n], now: () => NOW, fetchFn: async (url, init) => { calls.push({ url: String(url), init }); return answer(calls.length); } };
    const seen = [];
    const handler = P.withStaffPass(async (req, info) => { seen.push({ req, info, body: req.method === 'POST' ? await req.text() : null }); return new Response('handled'); }, deps);
    return { calls, seen, handler };
  };
  const rows = list => () => new Response(JSON.stringify(list), { status: 200 });
  const post = (headers, body = '{"a":1}') => new Request('https://x.invalid/functions/v1/f?q=2', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });

  let t = setup(rows([row()]));
  let res = await t.handler(post({ 'X-Syncview-Key': pass, 'X-Syncview-Actor': 'Somebody Else', 'X-Syncview-Role': 'admin', 'X-Other': 'kept' }), { remote: 1 });
  ok(res.status === 200 && t.seen.length === 1, 'a good pass reaches the handler');
  const got = t.seen[0];
  ok(got.req.headers.get('x-syncview-key') === 'k-creative', 'an editor arrives with the creative role key');
  ok(got.req.headers.get('x-syncview-actor') === 'Fixture Editor' && got.req.headers.get('x-syncview-role') === 'creative', 'under their own name and role, whatever the browser said');
  ok(got.req.headers.get('x-other') === 'kept' && got.body === '{"a":1}' && got.req.method === 'POST' && got.req.url.endsWith('/f?q=2') && got.info.remote === 1, 'the rest of the request is the same');
  ok(t.calls.length === 1 && t.calls[0].url.includes('token_hash=eq.' + hash) && !t.calls[0].url.includes(pass), 'one lookup, by the hash, never the pass itself');

  for (const [role, key] of [['admin', 'k-admin'], ['smm', 'k-smm'], ['designer', 'k-creative']]) {
    t = setup(rows([row({}, { role })])); await t.handler(post({ 'X-Syncview-Key': pass }));
    ok(t.seen[0].req.headers.get('x-syncview-key') === key, role + ' arrives with the right role key');
  }
  t = setup(rows([row({ kind: 'robot', expires_at: null })])); await t.handler(post({ 'X-Syncview-Key': pass }));
  ok(t.seen.length === 1, 'a robot pass without an end date works');
  t = setup(rows([row({ parent_id: 'c1', issuer: { role: 'admin', active: true } })])); await t.handler(post({ 'X-Syncview-Key': pass }));
  ok(t.seen.length === 1, 'a sign-in made with a code works while the admin who made the code is one');
  t = setup(rows([row({}, { name: 'Fixtúre Ñame 名' })])); await t.handler(post({ 'X-Syncview-Key': pass }));
  ok(t.seen[0].req.headers.get('x-syncview-actor') === 'Fixture Name', 'a name a header cannot carry loses only what does not fit');
  t = setup(rows([row({}, { name: 'Fixtu\u0301re \u00d1ame' })])); await t.handler(post({ 'X-Syncview-Key': pass }));
  ok(t.seen[0].req.headers.get('x-syncview-actor') === 'Fixt\u00fare \u00d1ame', 'an accented name keeps its accents');
  const creds = fs.readFileSync(path.join(ROOT, 'supabase/functions/client-credentials/index.ts'), 'utf8');
  ok(/const signedIn = clean\(req\.headers\.get\("x-syncview-actor"\)\);\s*if \(auth\.via === "role" && signedIn\) actor\.name = signedIn;/.test(creds), 'the client password log names the signed-in person, not a name from the body');

  const refused = [
    ['unknown', []], ['switched-off person', [row({}, { active: false })]], ['revoked', [row({ revoked_at: '2026-12-24T00:00:00Z' })]],
    ['expired', [row({ expires_at: '2026-12-25T12:00:00Z' })]], ['emergency code', [row({ kind: 'code' })]], ['person that is gone', [row({ member: null })]],
    ['sign-in from a code whose maker was switched off', [row({ parent_id: 'c1', issuer: { role: 'admin', active: false } })]],
    ['sign-in from a code whose maker is no longer an admin', [row({ parent_id: 'c1', issuer: { role: 'smm', active: true } })]], ['sign-in from a code nobody made', [row({ parent_id: 'c1', issuer: null })]],
    ['unknown role', [row({}, { role: 'owner' })]],
  ];
  for (const [name, list] of refused) {
    t = setup(rows(list)); res = await t.handler(post({ 'X-Syncview-Key': pass }));
    ok(res.status === 401 && t.seen.length === 0 && res.headers.get('access-control-allow-origin') === '*', name + ': 401 the browser can read, handler never runs');
  }
  t = setup(rows([row()])); res = await t.handler(post({ 'X-Syncview-Key': 'svp_short' }));
  ok(res.status === 401 && t.calls.length === 0, 'a malformed pass is refused without a lookup');

  t = setup(n => { if (n === 1) throw new Error('dropped'); return new Response(JSON.stringify([row()])); }); res = await t.handler(post({ 'X-Syncview-Key': pass }));
  ok(res.status === 200 && t.calls.length === 2, 'a dropped connection is tried once more');
  t = setup(() => new Response('no', { status: 500 })); res = await t.handler(post({ 'X-Syncview-Key': pass }));
  ok(res.status === 503 && t.calls.length === 2 && t.seen.length === 0, 'a database that does not answer is 503, not a refused person');
  t = setup(rows([row()]), { ...secrets, ROLE_KEY_CREATIVE: '' }); res = await t.handler(post({ 'X-Syncview-Key': pass }));
  ok(res.status === 503 && t.seen.length === 0, 'a missing role secret is 503');

  for (const headers of [{ 'X-Syncview-Key': 'k-smm', 'X-Syncview-Actor': 'A' }, { 'X-Syncview-Client-Token': 'tok' }, {}]) {
    t = setup(rows([])); const req = post(headers); await t.handler(req);
    ok(t.calls.length === 0 && t.seen[0].req === req, 'untouched and without a lookup: ' + (Object.keys(headers)[0] || 'no key') + ' ' + (headers['X-Syncview-Key'] || ''));
  }

  // Every function that checks a staff key accepts a pass, except the named ones.
  const EXCEPT = {
    'calendar-upsert': 'frozen: open on purpose (AGENTS.md), never deployed by the lane',
    'sample-review-upsert': 'frozen: open on purpose (AGENTS.md), never deployed by the lane',
    'key-verify': 'reads the pass itself, also from the body',
    'calendar-auto-posted': 'only sends the key', 'higgsfield-mcp': 'only sends the key',
  };
  let wrapped = 0;
  for (const slug of fs.readdirSync(FN)) {
    const at = path.join(FN, slug, 'index.ts');
    if (slug === '_shared' || !fs.existsSync(at)) continue;
    const src = fs.readFileSync(at, 'utf8');
    if (!/authorizeBrowserWrite|authorizeStaffKey|matchingRoleForKey|handleB4Write/.test(src)) continue;
    if (EXCEPT[slug]) continue;
    assert.ok(/^Deno\.serve\(withStaffPass\(/m.test(src), slug + ' checks a staff key but does not accept a personal pass: wrap its handler, Deno.serve(withStaffPass(...))');
    wrapped++;
  }
  ok(wrapped >= 55, wrapped + ' functions accept a personal pass');

  const sql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261225010000_staff_passes.sql'), 'utf8');
  ok(/revoke all on public\.staff_logins, public\.staff_passes from public, anon, authenticated, service_role;/.test(sql) && !/grant[^;]*to (anon|authenticated|public)/.test(sql), 'the browser roles get nothing on the two tables');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('staff-pass: ' + passed + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });
