'use strict';
// read-feed: GET only, bearer token required, answers only for the token's slugs.
const assert = require('assert');
(async () => {
  const L = await import('../supabase/functions/read-feed/logic.mjs');
  const TOKEN = 'a'.repeat(48);
  const HASH = await L.sha256Hex(TOKEN);
  const calls = [];
  const deps = {
    now: () => new Date('2026-11-18T12:00:00Z'),
    lookupToken: async (h) => (h === HASH ? { slugs: ['client-a', 'client-b'] } : null),
    posts: async (s, f, t) => { calls.push(['posts', s, f, t]); return [{ id: '1', client: 'client-a' }, { id: '2', client: 'client-b' }]; },
    instagram: async () => [{ id: 'i', client: 'client-b' }],
    tiktok: async () => [],
    touch: async () => {},
  };
  const req = (path, { method = 'GET', auth = 'Bearer ' + TOKEN } = {}) =>
    new Request('https://x.test/read-feed' + path, { method, headers: auth ? { authorization: auth } : {} });

  for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const r = await L.handle(req('', { method: m }), deps);
    assert.strictEqual(r.status, 405, m + ' must be refused');
  }
  assert.strictEqual((await L.handle(req('', { auth: '' }), deps)).status, 401);
  assert.strictEqual((await L.handle(req('', { auth: 'Bearer ' + 'b'.repeat(48) }), deps)).status, 401);
  assert.strictEqual((await L.handle(req('?client=client-c'), deps)).status, 403);
  assert.strictEqual((await L.handle(req('?from=2026-01-01&to=2026-12-31'), deps)).status, 400);
  assert.strictEqual((await L.handle(req('?from=nope'), deps)).status, 400);

  let r = await L.handle(req(''), deps);
  assert.strictEqual(r.status, 200);
  let body = await r.json();
  assert.deepStrictEqual(body.clients.map((c) => c.client), ['client-a', 'client-b']);
  assert.strictEqual(body.from, '2026-11-17');
  assert.strictEqual(body.to, '2027-01-02');
  assert.strictEqual(body.clients[1].scheduled_uploads.instagram.length, 1);

  r = await L.handle(req('?client=client-a&from=2026-11-20&to=2026-11-30'), deps);
  body = await r.json();
  assert.deepStrictEqual(calls[calls.length - 1], ['posts', ['client-a'], '2026-11-20', '2026-11-30']);
  assert.deepStrictEqual(body.clients.map((c) => c.client), ['client-a']);
  assert.strictEqual(body.clients[0].posts.length, 1);

  const down = { ...deps, lookupToken: async () => { throw new Error('x'); } };
  assert.strictEqual((await L.handle(req(''), down)).status, 503);

  // The function source has no write call of any kind.
  const fs = require('fs');
  const src = fs.readFileSync(require('path').join(__dirname, '../supabase/functions/read-feed/index.ts'), 'utf8');
  assert.ok(!/\.(insert|upsert|delete|rpc)\(/.test(src), 'read-feed must not insert, upsert, delete or call RPCs');
  assert.strictEqual((src.match(/\.update\(/g) || []).length, 1, 'the only update is last_used_at');
  console.log('read-feed: ok');
})().catch((e) => { console.error(e); process.exit(1); });
