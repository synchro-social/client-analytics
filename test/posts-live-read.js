'use strict';
// posts-live-read: what the Calendar may know about a client's live posts (supabase/functions/posts-live-read). Offline, made-up clients.
// Proves: only a staff key, or that client's own active link, gets an answer; the answer holds links and numbers and nothing else
// (not that a post is missing, not that two posts fit); an address that is not Instagram's or TikTok's never leaves; a number the
// page did not give is absent, a real zero stays; a database that does not answer is an error, never an empty yes.
const assert = require('assert/strict');
const path = require('path');
const { spawnSync } = require('child_process');
const { pathToFileURL } = require('url');
const ROOT = path.join(__dirname, '..');
if (!process.env.POSTS_LIVE_READ_CHILD) {
  // The function imports its database client by npm: name; the fixture hands it the one below.
  const r = spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', '--import', pathToFileURL(path.join(ROOT, 'test/fixtures/posts-live-register.mjs')).href, __filename], { stdio: 'inherit', env: { ...process.env, POSTS_LIVE_READ_CHILD: '1' } });
  process.exit(r.status == null ? 1 : r.status);
}
(async () => {
  let checks = 0;
  const ok = (v, m) => { assert.ok(v, m); checks++; }, same = (a, b, m) => { assert.deepEqual(a, b, m); checks++; };
  const IG = 'https://www.instagram.com/p/Fixture0001/', TT = 'https://www.tiktok.com/@fixture/video/7000000000000000001';
  const row = (o) => ({ client_slug: 'fixtureone', card_id: 'a', network: 'instagram', state: 'found', reason: null, url: IG, views: null, likes: 40, comments: 0, score: 1, card_day: '2026-06-15', checked_at: '2027-06-20T14:10:00+00:00', ...o });
  const { publicResults } = await import(pathToFileURL(path.join(ROOT, 'supabase/functions/_shared/posts-live-read.mjs')).href);
  same(publicResults([row(), row({ network: 'tiktok', url: TT, views: '900', likes: 12, comments: 3 })]),
    { live: { a: { instagram: IG, tiktok: TT } }, stats: { a: { instagram: { likes: 40, comments: 0, day: '2027-06-20' }, tiktok: { views: 900, likes: 12, comments: 3, day: '2027-06-20' } } } }, 'links and numbers; an unknown number is absent, a zero stays');
  same(publicResults([row({ checked_at: '2026-12-31T01:24:00+00:00' }), row({ card_id: 'b', checked_at: null })]), { live: { a: { instagram: IG }, b: { instagram: IG } }, stats: {} }, 'numbers from before the first daily check are old: only the link leaves');
  for (const [o, m] of [[{ state: 'not_found' }, 'missing'], [{ state: 'gone' }, 'taken down'], [{ state: 'unsure' }, 'unsure'], [{ reason: 'more_than_one_fits' }, 'two posts fit'], [{ url: 'https://example.invalid/x' }, 'another site'], [{ url: 'javascript:alert(1)' }, 'a script'], [{ url: TT }, 'the other network'], [{ url: null }, 'no address']])
    same(publicResults([row(o)]), { live: {}, stats: {} }, m + ': nothing leaves');
  same(publicResults(null), { live: {}, stats: {} });

  const env = { SUPABASE_URL: 'https://db.invalid', SUPABASE_SERVICE_ROLE_KEY: 'x', ROLE_KEY_SMM: 'fixture-staff-key', ROLE_KEY_ADMIN: 'fixture-admin-key', ROLE_KEY_CREATIVE: 'fixture-creative-key' };
  let handler; globalThis.Deno = { env: { get: (k) => env[k] }, serve: (h) => { handler = h; } };
  const T = {
    client_access: [{ slug: 'fixtureone', review_token: 'token-one' }, { slug: 'fixturetwo', review_token: 'token-two' }, { slug: 'fixtureold', review_token: 'token-old' }],
    clients: [{ slug: 'fixtureone', active: true }, { slug: 'fixturetwo', active: true }, { slug: 'fixtureold', active: false }],
    post_live_checks: [row(), row({ card_id: 'm', state: 'not_found', url: null }), row({ card_id: 'w', reason: 'more_than_one_fits' }), row({ card_id: 'z', client_slug: 'fixturetwo' }), row({ card_id: 'o', client_slug: 'fixtureold' })],
  };
  let down = ''; const wrote = [];
  globalThis.__db = { from: (t) => {
    let list = T[t] || [], one = false;
    const b = new Proxy({}, { get: (_, k) => k === 'then'
      ? (res, rej) => Promise.resolve(t === down ? { data: null, error: { code: 'XX000' } } : { data: one ? list[0] || null : list, error: null }).then(res, rej)
      : (...a) => { if (k === 'eq' || k === 'is') list = list.filter((r) => r[a[0]] === a[1]); if (k === 'maybeSingle') one = true; if (['insert', 'update', 'upsert', 'delete'].includes(k)) wrote.push(t); return b; } });
    return b;
  } };
  await import(pathToFileURL(path.join(ROOT, 'supabase/functions/posts-live-read/index.ts')).href);
  const call = async (headers, body = { client: 'fixtureone' }, method = 'POST') => { const r = await handler(new Request('https://x.invalid', { method, headers, body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined })); return { status: r.status, body: await r.json().catch(() => null) }; };
  const staff = { 'x-syncview-key': 'fixture-staff-key' }, link = (t) => ({ 'x-syncview-client-token': t });
  const yes = { ok: true, live: { a: { instagram: IG } }, stats: { a: { instagram: { likes: 40, comments: 0, day: '2027-06-20' } } } };
  same(await call(staff), { status: 200, body: yes }, 'the team');
  same(await call(link('token-one')), { status: 200, body: yes }, "the client's own link");
  for (const [h, m] of [[{}, 'nobody'], [{ 'x-syncview-key': 'wrong' }, 'a wrong key'], [link('wrong'), 'a wrong link'], [link('token-two'), "another client's link"], [{ ...staff, ...link('token-one') }, 'two at once']]) {
    const r = await call(h); ok(r.status === 401 && !r.body.live, m + ' gets nothing');
  }
  ok((await call(link('token-old'), { client: 'fixtureold' })).status === 401, 'a client who left gets nothing');
  ok((await call(staff, {})).status === 400 && (await call(staff, '{')).status === 400 && (await call(staff, { client: 'x'.repeat(2000) })).status === 413 && (await call(staff, '', 'GET')).status === 405, 'a bad question is refused');
  down = 'post_live_checks'; same((await call(staff)).status, 503, 'the database does not answer: an error, not an empty list');
  down = 'client_access'; same((await call(link('token-one'))).status, 503);
  same(wrote, [], 'it writes nothing');
  console.log(`posts-live-read: ${checks} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
