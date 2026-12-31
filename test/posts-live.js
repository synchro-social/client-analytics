'use strict';
// Did a post really go live? (repairs/2026-12-31-posts-really-live.md). The rules of _shared/posts-live.mjs, then the Edge Function
// robot-posts-live itself, offline: made-up cards, a made-up page, and a count of every paid read. Made-up people only.
const { spawnSync } = require('child_process');
const path = require('path');
if (process.argv[2] !== 'child') {
  const r = spawnSync(process.execPath, ['--no-warnings', '--experimental-strip-types', '--import', path.join(__dirname, 'fixtures/posts-live-register.mjs'), __filename, 'child'], { stdio: 'inherit' });
  process.exit(r.status === null ? 1 : r.status);
}
const assert = require('assert/strict');
const fs = require('fs');
const { pathToFileURL } = require('url');
const ROOT = path.resolve(__dirname, '..');
let passed = 0;
const ok = (v, m) => { assert.ok(v, m); passed++; }, same = (a, b, m) => { assert.deepEqual(a, b, m); passed++; };

const TODAY = '2026-06-20', KEY = 'k'.repeat(40);
const on = (d, h = 17) => `2026-06-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:00:00.000Z`;
const A = 'Three habits that keep you stuck and what to do about each one', B = 'Nobody tells you that rest is part of the work', C = 'The one question to ask before saying yes again';
const card = (id, d, caption, more) => ({ id, name: 'Video ' + id, status: 'Posted', scheduled_date: `2026-06-${String(d).padStart(2, '0')}`, caption, caption_alt: '', sample: '', platforms: '', ...more });
const post = (n, d, title) => ({ url: `https://www.instagram.com/p/${n}/`, title, posted_at: on(d) });
const old = [post('OLD1', 5, 'something else entirely from long before'), post('OLD2', 3, 'another thing from even longer ago')];

(async () => {
  const L = await import(pathToFileURL(path.join(ROOT, 'supabase/functions/_shared/posts-live.mjs')).href);

  // ── words ──
  ok(L.likeness(A + ' #habits', A) > 0.9 && L.likeness(B, A) < 0.5, 'the same words, and other words');
  ok(L.likeness('Three habits that keep you stuck', A) === 1, 'a public caption cut short still fits');
  ok(L.likeness('Yes you can', 'Yes you can') === 0, 'too few words prove nothing');
  ok(L.likeness('rest rest rest rest', B) < 0.5, 'a repeated word counts once');
  ok(L.likeness('¿Qué harías mañana si pudieras?', 'Que harias manana si pudieras') === 1, 'accents do not matter');

  // ── which cards ──
  const ids = (n, o) => L.cardsToCheck(n, o, TODAY).map((c) => c.id);
  same(ids('instagram', { trialOnly: ['trial'], cards: [card('ok', 15, A), card('today', 20, A), card('early', 9, A), card('trial', 15, A), card('story', 15, A, { name: 'Class Story 2' }), card('thumb', 15, A, { name: 'YouTube Thumbnail Ep. 4' }), card('bare', 15, 'Hi'), card('sample', 15, A, { sample: '1' }), card('wait', 15, A, { status: 'Approved' }), card('tt', 15, A, { platforms: 'tiktok,youtube' })] }), ['ok'], 'Instagram: posted cards with words, from yesterday back');
  const sent = [{ title: A, options_json: {}, posted_at: on(15) }, { title: '#mindset', options_json: { card_id: 'linked' }, posted_at: on(16) }];
  same(ids('tiktok', { cards: [card('ok', 14, A), card('hand', 14, C), card('linked', 14, B)], sent }), ['ok', 'linked'], 'TikTok: only what SyncView sent there');
  ok(L.cardsToCheck('tiktok', { cards: [card('ok', 14, A)], sent }, TODAY)[0].day === '2026-06-15', 'on the day it was sent');

  // ── the answer ──
  const cards = (...c) => L.cardsToCheck('instagram', { cards: c }, TODAY), by = (list) => Object.fromEntries(list.map((a) => [a.card_id, a.reason ? a.state + ':' + a.reason : a.state]));
  const go = (c, p, b) => by(L.decide(c, p, b));
  let r = L.decide(cards(card('a', 15, A)), [post('X', 16, A), ...old]);
  ok(r[0].state === 'found' && r[0].url.endsWith('/X/') && r[0].card_day === '2026-06-15', 'found, with its link');
  same(go(cards(card('a', 15, A)), old), { a: 'not_found' }, 'not on the page');
  same(go(cards(card('a', 15, A)), []), { a: 'unsure:page_empty' }, 'an empty page says nothing');
  same(go(cards(card('a', 12, A)), [post('N', 18, B)]), { a: 'unsure:page_too_short' }, 'nor does one that does not reach back');
  same(go(cards(card('a', 12, A)), [post('PIN', 1, C), post('N', 18, B)]), { a: 'unsure:page_too_short' }, 'an old pinned post is not reach');
  same(go(cards(card('a', 15, A)), [post('N', 15, 'completely rewritten words on that very day'), ...old]), { a: 'unsure:other_words_that_day' }, 'a rewritten caption');
  same(go(cards(card('a', 11, A)), [post('X', 18, A), ...old]), { a: 'not_found' }, 'the same words a week later are another post');
  const twin = cards(card('a', 14, A), card('b', 16, A));
  same(go(twin, [post('X', 16, A), ...old]), { a: 'unsure:same_words_as_another_card', b: 'found:more_than_one_fits' }, 'one post answers one card, the nearest, and says it was a choice');
  same(L.decide(twin, [post('X', 16, A), post('Y', 14, A), ...old]).map((a) => a.url.slice(-2, -1)), ['Y', 'X'], 'two posts, each to its own day');
  same(go(cards(card('a', 15, A)), [post('X', 15, A), post('Y', 17, A), ...old]), { a: 'found:more_than_one_fits' }, 'one card, two posts with its words: out, but which one is not sure');
  same(go(cards(card('a', 15, A), card('b', 16, B)), [post('X', 15, A), post('Y', 16, B), ...old]), { a: 'found', b: 'found' }, 'cards with words of their own are clear');
  const was = { card_id: 'a', state: 'found', reason: null, url: post('X').url, posted_at: on(15), score: 1 };
  ok(L.decide(cards(card('a', 15, C)), [post('X', 15, A), ...old], [was])[0].state === 'found', 'a card edited after it was found stays found');
  r = L.decide(cards(card('a', 15, A)), [post('Z', 17, A), ...old], [was]);
  ok(r[0].state === 'gone' && r[0].url === was.url, 'taken down later: gone, and it never moves to another post');
  ok(L.decide(cards(card('a', 15, A)), [post('N', 18, B)], [was])[0].state === 'found', 'pushed off the page is not gone');

  // ── a look that proves nothing, and posts of older cards ──
  const kept = { ...was, reason: 'more_than_one_fits', views: 900, likes: 40, comments: 3 }, a15 = cards(card('a', 15, A));
  for (const b of [was, kept, { ...was, state: 'gone' }]) {
    const e = L.decide(a15, [], [b])[0];
    same([e.state, e.reason, e.url], [b.state, b.reason, b.url], 'an empty page changes nothing about a post that was found');
  }
  same([L.decide(a15, [], [kept])[0].views, L.decide(a15, [], [kept])[0].likes], [900, 40], 'nor its numbers');
  same(go(cards(card('new', 14, A)), [post('X', 12, A), ...old], [{ ...was, card_id: 'older', posted_at: on(12) }]), { new: 'unsure:same_words_as_another_card' }, 'the post of a card too old to be looked at is not given to a newer one');

  // ── the numbers ──
  const nums = (a) => [a.views, a.likes, a.comments], seen = { ...was, views: 900, likes: 40, comments: 3 }, one = cards(card('a', 15, A));
  same(nums(L.decide(one, [{ ...post('X', 15, A), views: 1200, likes: 50, comments: 0 }, ...old])[0]), [1200, 50, 0], 'the numbers of the page, and a real zero stays zero');
  same(nums(L.decide(one, [{ ...post('X', 15, A), views: null, likes: 50, comments: 4 }, ...old])[0]), [null, 50, 4], 'views the page does not give are not zero');
  same(nums(L.decide(one, [{ ...post('X', 15, A), views: 1200, likes: 50, comments: 4 }, ...old], [seen])[0]), [1200, 50, 4], 'a later look brings them up to date');
  same(nums(L.decide(one, [post('N', 18, B)], [seen])[0]), [900, 40, 3], 'pushed off the page keeps the last ones');
  ok(L.decide(one, [post('X', 15, A), post('Y', 16, A), ...old], [{ ...seen, reason: 'more_than_one_fits' }])[0].reason === 'more_than_one_fits', 'a link that was a choice stays marked');

  // ── TikTok's own page ──
  const vid = (d, n = 1) => String((BigInt(Date.parse(on(d)) / 1000) << 32n) + BigInt(n));
  const embed = (list) => `<html><script id="__FRONTITY_CONNECT_STATE__" type="application/json">${JSON.stringify({ source: { data: { '/embed/@x': { isError: false, videoList: list } } } })}</script></html>`;
  const E = L.readTiktokEmbed(200, embed([{ id: vid(15), desc: A }, { id: vid(16), desc: B, privateItem: true }]), 'x');
  same(E.posts, [{ url: `https://www.tiktok.com/@x/video/${vid(15)}`, title: A, posted_at: on(15) }], 'the video, its day from its number, never a private one');
  ok(L.readTiktokEmbed(429, '', 'x').error_class === 'rate_limited' && L.readTiktokEmbed(200, '<html>', 'x').error_class === 'unexpected_shape', 'a refusal or another page is an error, not an empty list');
  const tk = [{ id: 'a', day: '2026-06-15', texts: [A] }], first = L.decide(tk, old);
  ok(L.needsSecondLook('tiktok', first) && !L.needsSecondLook('instagram', first), 'only TikTok is looked at twice');
  ok(L.withSecondLook(tk, first, E)[0].state === 'found', 'the second page has it');
  same(by(L.withSecondLook(tk, first, { error_class: 'rate_limited' })), { a: 'unsure:second_look_failed' }, 'without the second page nothing is claimed');
  const tkWas = { ...was, url: `https://www.tiktok.com/@x/video/${vid(15)}` }, tkGone = L.decide(tk, old, [tkWas]);
  ok(tkGone[0].state === 'gone' && L.withSecondLook(tk, tkGone, { error_class: 'rate_limited' }, [tkWas])[0].state === 'found', 'nor does it take away a post that was found');
  ok(L.decide(tk, [{ url: `https://www.tiktok.com/@renamed/video/${vid(15)}`, title: A, posted_at: on(15) }, ...old], [tkWas])[0].state === 'found', 'the same video under another address is the same video');
  same(by(L.withSecondLook(tk, first, { posts: old })), { a: 'not_found' }, 'both pages agree');
  ok(L.withSecondLook(tk, [{ ...was, card_day: '2026-06-15', state: 'gone', url: 'https://www.tiktok.com/@old/video/' + vid(15) }], E, [{ ...was, url: 'https://www.tiktok.com/@old/video/' + vid(15) }])[0].state === 'found', 'the paid page dropped it, TikTok still has it, under any account name');

  // ── the function: silent, off by default, one paid read per claim ──
  const env = { MONITORING_WATCHDOG_KEY: KEY, SCRAPECREATORS_API_KEY: 'sc-secret', SUPABASE_URL: 'https://db.invalid', SUPABASE_SERVICE_ROLE_KEY: 'x' };
  let handler; globalThis.Deno = { env: { get: (k) => env[k] }, serve: (h) => { handler = h; } };
  const wrote = [], fetched = [];
  let claims = [], fail = '', data = {}, page = () => ({ status: 200, body: {} });
  globalThis.__db = {
    rpc: async (name, a) => { assert.equal(name, 'post_live_claim'); assert.ok(a.p_limit <= 4); return { data: claims, error: null }; },
    from: (t) => {
      const q = { op: 'select' }, b = new Proxy({}, { get: (_, k) => k === 'then'
        ? (res, rej) => Promise.resolve(t === fail && q.op === 'select' ? { data: null, error: new Error('down') } : { data: q.op === 'select' ? data[t] || [] : null, error: null }).then(res, rej)
        : (...a) => { if (['update', 'upsert', 'insert', 'delete'].includes(k)) { q.op = k; wrote.push([t, k, a[0]]); } return b; } });
      return b;
    },
  };
  globalThis.fetch = async (url, o) => { fetched.push(String(url)); const p = page(String(url), o); return { status: p.status, ok: p.status < 400, json: async () => p.body, text: async () => p.body }; };
  await import(pathToFileURL(path.join(ROOT, 'supabase/functions/robot-posts-live/index.ts')).href);
  const call = async (body = { action: 'run' }, key = KEY) => { wrote.length = fetched.length = 0; const x = await handler(new Request('https://x.invalid', { method: 'POST', headers: { 'x-monitoring-watchdog-key': key }, body: JSON.stringify(body) })); return { status: x.status, text: await x.text() }; };
  ok((await call({ action: 'run' }, 'wrong')).status === 401 && !fetched.length, 'only the timer may call');
  ok(/"claimed":0/.test((await call()).text) && !fetched.length && !wrote.length, 'switched off or past the limit: nothing is read, nothing is written');

  const claim = (network) => [{ day: TODAY, client_slug: 'fixtureclient', network, attempts: 1 }];
  data = { client_profiles: [{ slug: 'fixtureclient', display_name: 'Fixture Client', instagram_handle: 'maple', tiktok_handle: '@maple' }], calendar_posts: [card('a', 15, A), card('b', 16, B)], tiktok_uploads: [{ client: 'Fixture Client', title: A, options_json: {}, posted_at: on(15) }, { client: 'Somebody Else', title: B, options_json: {}, posted_at: on(16) }] };
  const unix = (d) => Date.parse(on(d)) / 1000;
  page = () => ({ status: 200, body: { items: [{ code: 'X', caption: { text: A }, taken_at: unix(15) }, { code: 'O', caption: { text: 'something from long before' }, taken_at: unix(2) }] } });
  claims = claim('instagram');
  let out = await call();
  same(wrote.find((w) => w[0] === 'post_live_checks')[2].map((x) => [x.card_id, x.state, x.misses, !!x.first_found_at]), [['a', 'found', 0, true], ['b', 'not_found', 1, false]], 'both answers are kept');
  ok(fetched.length === 1 && wrote.find((w) => w[0] === 'post_live_reads')[2].state === 'ok', 'one paid read');
  ok(!/maple|fixtureclient|sc-secret/.test(out.text), 'the answer holds counts only');
  ok(wrote.every((w) => /^post_live_/.test(w[0])), 'SILENT: nothing is written but its own record');

  // Older posts on the same page get new numbers for free; a look that proves nothing keeps the old day with the old numbers.
  const olderRow = (id, n, more) => ({ card_id: id, card_day: '2026-06-01', state: 'found', reason: null, url: `https://www.instagram.com/p/${n}/`, posted_at: on(1), score: 1, views: 1, likes: 1, comments: 1, misses: 0, first_found_at: 'then', checked_at: 'then', ...more });
  data.post_live_checks = [olderRow('old', 'O'), olderRow('gone', 'O2', { state: 'gone' }), olderRow('off', 'OFF'), olderRow('a', 'NOTHERE', { posted_at: on(1) })];
  page = () => ({ status: 200, body: { items: [{ code: 'O', caption: { text: 'something from long before' }, taken_at: unix(2), play_count: 500, like_count: 50, comment_count: 5 }] } });
  await call();
  const saved = Object.fromEntries(wrote.find((w) => w[0] === 'post_live_checks')[2].map((x) => [x.card_id, x]));
  same([saved.old.views, saved.old.likes, saved.old.comments, saved.old.card_day, saved.old.first_found_at], [500, 50, 5, '2026-06-01', 'then'], 'an older post on the page gets its new numbers');
  ok(saved.old.checked_at !== 'then' && fetched.length === 1, 'counted today, with the one read');
  ok(!saved.off && !saved.gone, 'what is not on the page is left alone');
  same([saved.a.state, saved.a.likes, saved.a.checked_at], ['found', 1, 'then'], 'numbers that were not counted again keep their day');
  data.post_live_checks = [olderRow('some', 'O'), olderRow('none', 'P')];
  page = () => ({ status: 200, body: { items: [{ code: 'O', caption: { text: 'something from long before' }, taken_at: unix(2), like_count: 50 }, { code: 'P', caption: { text: 'another old one' }, taken_at: unix(1) }] } });
  await call();
  const part = Object.fromEntries(wrote.find((w) => w[0] === 'post_live_checks')[2].map((x) => [x.card_id, x]));
  same([part.some.views, part.some.likes, part.some.checked_at !== 'then'], [null, 50, true], 'a number the page leaves out is not carried over under the new day');
  same([part.none.views, part.none.likes, part.none.checked_at], [1, 1, 'then'], 'a post without any number keeps its old ones, and their day');
  data.post_live_checks = [];

  claims = claim('tiktok');
  page = (u) => u.includes('/embed/') ? { status: 200, body: embed([{ id: vid(15), desc: A }]) } : { status: 200, body: { aweme_list: [{ share_url: 'https://www.tiktok.com/@maple/video/1?x=1', desc: 'something from long before', create_time: unix(2) }] } };
  await call();
  ok(fetched.length === 2 && fetched[1] === 'https://www.tiktok.com/embed/@maple' && wrote.find((w) => w[0] === 'post_live_checks')[2][0].state === 'found', 'TikTok: the free second page finds it');

  same(wrote.find((w) => w[0] === 'post_live_checks')[2].map((x) => x.card_id), ['a'], 'a send is found by the display name, and one of another client is not ours');

  page = () => ({ status: 404, body: {} }); claims = claim('instagram');
  await call();
  ok(!wrote.some((w) => w[0] === 'post_live_checks') && wrote[0][2].state === 'failed' && wrote[0][2].error_class === 'not_found', 'an account that cannot be opened is no answer about its posts');
  fail = 'calendar_posts'; await call();
  ok(!fetched.length, 'a database that does not answer costs no paid read'); fail = '';
  data.client_profiles = [{ instagram_handle: 'N/A' }]; await call();
  ok(!fetched.length && wrote[0][2].error_class === 'no_account', 'no account, no read');

  // ── December, from what the Monday numbers stored ──
  const D = (d) => `2026-12-${String(d).padStart(2, '0')}T17:00:00.000Z`, dec = (id, d, caption, more) => card(id, 1, caption, { client: 'fixtureclient', scheduled_date: D(d).slice(0, 10), ...more });
  const stored = (n, d, title) => ({ client_slug: 'fixtureclient', platform: 'instagram', url: `https://www.instagram.com/p/${n}/`, title, posted_at: D(d), week_of: '2026-12-07', views: 70, likes: 7, comments: 1 });
  data = { clients: [{ slug: 'fixtureclient' }], client_profiles: [{ slug: 'fixtureclient', display_name: 'Fixture Client' }],
    calendar_posts: [dec('a', 3, A), dec('b', 4, B), dec('c', 5, C), dec('x', 3, A, { client: 'someoneelse' })],
    tiktok_uploads: [{ client: 'Fixture Client', title: A, options_json: {}, posted_at: D(3) }],
    analytics_weekly_top_posts: [stored('A', 3, A), stored('A', 3, A), stored('C', 5, C), { ...stored('T', 3, A), platform: 'tiktok', url: 'https://www.tiktok.com/@maple/video/7' }],
    post_live_checks: [{ card_id: 'c', client_slug: 'fixtureclient', network: 'instagram', url: stored('C').url }] };
  out = await call({ action: 'run', december: true });
  same(wrote.flatMap((w) => w[2].map((x) => [w[0], x.card_id, x.network, x.state])), [['post_live_checks', 'a', 'instagram', 'found'], ['post_live_checks', 'a', 'tiktok', 'found']], 'links only: no missing post is written, and an answer already there stays');
  ok(!fetched.length && /"instagram":1,"tiktok":1/.test(out.text), 'and no paid read');
  ok(wrote.every((w) => w[2].every((x) => x.views === 70 && x.likes === 7 && x.comments === 1)), 'with the numbers that were stored');
  ok(wrote.every((w) => w[2].every((x) => x.checked_at === '2026-12-07')), 'and the Monday they were counted on');

  // ── the database holds the switch and the limit ──
  const sql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261231000000_posts_live.sql'), 'utf8');
  ok(/'posts_live_check', '\{"on": false\}'/.test(sql) && (sql.match(/value ->> 'on' = 'true'/g) || []).length === 2, 'it starts switched off, and the timer and the claim both ask');
  ok(/select 80 - coalesce\(sum\(attempts\), 0\)/.test(sql) && /attempts between 0 and 2/.test(sql) && /pg_advisory_xact_lock/.test(sql), 'at most 80 paid reads a day, two per account');
  ok(!/calendar_posts/.test(sql), 'no card is touched');
  console.log(`posts-live: ${passed} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
