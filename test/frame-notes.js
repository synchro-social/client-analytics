'use strict';
// What was asked on a video in Frame.io, version by version, and writing a round of timed notes there
// (supabase/functions/frame-notes). A fake Frame.io; nothing here touches the network.
// Run: node test/frame-notes.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
let passed = 0;
const ok = (c, m) => { assert.ok(c, m); passed++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); passed++; };

const id = (c, n) => `${c.repeat(8)}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ACCT = id('a', 1), SHARE = id('b', 1), STACK = id('c', 1), V1 = id('d', 1), V2 = id('d', 2), V3 = id('d', 3), MEMBER = id('e', 1);
const LINK = 'https://f.io/abc123';

// Three versions stacked, newest first as Frame.io gives them once sorted by day. `on` holds each version's comments.
function frame(on, opts = {}) {
  const posts = [], asked = [];
  const reply = (status, data, headers = {}) => ({ ok: status < 300, status, headers: { get: k => headers[k.toLowerCase()] || null }, json: async () => data });
  const file = (fid, day) => ({ id: fid, name: 'Sample.mp4', type: 'file', status: 'transcoded', media_type: 'video/mp4', parent_id: STACK, created_at: `2026-12-0${day}T00:00:00Z` });
  const files = { [V1]: file(V1, 1), [V2]: file(V2, 2), [V3]: file(V3, 3) };
  const fetchFn = async (url, init = {}) => {
    if (url === LINK) return reply(302, {}, { location: 'https://next.frame.io/share/' + SHARE });
    const m = url.replace('https://api.frame.io/v4', '').replace('/accounts/' + ACCT, '');
    asked.push((init.method || 'GET') + ' ' + m);
    if (m === '/accounts') return reply(200, { data: [{ id: ACCT }] });
    if (m === '/shares/' + SHARE) return reply(200, { data: { id: SHARE, enabled: true, expiration: null } });
    if (m === '/shares/' + SHARE + '/assets') return reply(200, { data: [{ id: STACK, type: 'version_stack', head_version: files[V3] }] });
    if (m.startsWith('/version_stacks/' + STACK + '/children')) return reply(200, { data: [files[V1], files[V3], files[V2]], links: { next: null } });
    const hit = /^\/files\/([0-9a-f-]{36})(\/\w+)?/.exec(m);
    if (hit && files[hit[1]]) {
      if (hit[2] === '/comments' && init.method === 'POST') {
        if (opts.refuse) return reply(opts.refuse, {});
        if (opts.failAfter != null && posts.length >= opts.failAfter) return reply(500, {});
        const d = JSON.parse(init.body).data; posts.push({ file: hit[1], ...d });
        (on[hit[1]] = on[hit[1]] || []).push({ id: id('f', 90 + posts.length), text: d.text, timestamp: d.timestamp, created_at: '2026-12-09T00:00:00Z', owner: { name: 'Kasper Test' } });
        return reply(201, { data: {} });
      }
      if (hit[2] === '/comments') return reply(200, { data: on[hit[1]] || [], links: { next: null } });
      if (hit[2] === '/metadata') return reply(200, { data: { metadata: opts.noRate ? [] : [{ field_definition_name: 'Frame Rate', value: hit[1] === V2 ? 30 : 25 }] } });
      return reply(200, { data: files[hit[1]] });
    }
    return reply(404, {});
  };
  return { posts, asked, deps: { fetchFn, getToken: async () => 'token-for-tests', dropToken: () => {}, clientId: 'client-id', now: Date.now, cache: new Map() } };
}
const note = (n, frameNo, text, more = {}) => ({ id: id('f', n), timestamp: frameNo, text, created_at: `2026-12-02T10:00:0${n}Z`, completed_at: null, owner: { name: 'Kasper Test' }, replies: [], ...more });

(async () => {
  const L = await import('../supabase/functions/frame-notes/logic.mjs');
  const code = async p => { try { await p; return 'no error'; } catch (e) { return e.code || 'other: ' + e.message; } };

  // ---- the ask
  const tick = { action: 'tick', member_id: MEMBER, comment_id: id('f', 1), state: 'done' };
  const post = { action: 'post', member_id: MEMBER, link: LINK, file_id: V3, notes: [{ text: ' Cut this ', seconds: 3.2 }, { text: 'Louder', seconds: null }] };
  eq(L.shapeRequest({ action: 'asked', link: LINK }), { action: 'asked', link: LINK }, 'asking needs only the link');
  eq(L.shapeRequest(tick), { action: 'tick', member: MEMBER, comment: id('f', 1), state: 'done', reason: '' }, 'a tick names the person, the note and the state');
  ok(L.shapeRequest({ ...tick, state: 'not_done', reason: ' no footage ' }).reason === 'no footage' && L.shapeRequest({ ...tick, state: 'not_done', reason: ' ' }) === null, '"Can\'t do it" always says why');
  ok(L.shapeRequest({ ...tick, reason: 'left over' }).reason === '', 'Done carries no reason');
  eq(L.shapeRequest(post).notes, [{ text: 'Cut this', seconds: 3.2 }, { text: 'Louder', seconds: null }], 'a round keeps each note with its second, or none');
  const odd = [null, {}, { action: 'asked' }, { ...tick, member_id: 'x' }, { ...tick, comment_id: 'x' }, { ...tick, state: 'maybe' }, { ...post, file_id: '' }, { ...post, notes: [] }, { ...post, notes: 'a' },
    { ...post, notes: [{ text: '', seconds: 1 }] }, { ...post, notes: [{ text: 'a', seconds: -1 }] }, { ...post, notes: [{ text: 'a', seconds: 'soon' }] }, { ...post, notes: [{ text: 'a'.repeat(2001), seconds: 1 }] },
    { ...post, notes: Array(41).fill({ text: 'a', seconds: 1 }) }, { ...post, link: '' }, { action: 'delete', member_id: MEMBER }];
  ok(odd.every(b => L.shapeRequest(b) === null), 'anything missing or odd is refused, never guessed');

  // ---- what was asked
  const on = {
    [V1]: [note(1, 10, 'From the first cut')],
    [V2]: [note(3, 0, 'Whole video: Softer music'), note(2, 60, '[Sidney Test] Zoom here'), note(4, 90, 'Done in v3', { owner: { name: 'Edit bot' } }), note(5, 30, 'Cut this')],
    [V3]: [],
  };
  let f = frame(on), got = await L.askedNotes(LINK, f.deps);
  eq([got.versions, got.current.version, got.current.file_id, got.current.comments.length], [3, 3, V3, 0], 'the link plays version 3, which has no notes yet');
  ok(got.previous.version === 2 && got.previous.file_id === V2, 'what was asked is read from the version before, not the first one');
  eq(got.previous.comments.map(c => [c.text, c.time_seconds, c.author]), [['Cut this', 1, 'Kasper Test'], ['Zoom here', 2, 'Sidney Test'], ['Softer music', null, 'Kasper Test']],
    'notes come in video order at that version\'s own speed, the whole video last, with the real author, and without the edit bot\'s answer');
  got = await L.askedNotes(LINK, frame({ ...on, [V2]: [note(4, 90, 'Done in v2', { owner: { name: 'Edit bot' } })] }).deps);
  ok(got.previous.version === 1, 'a version with nothing asked on it is passed over');
  got = await L.askedNotes(LINK, frame({}).deps);
  ok(got.previous === null && !got.current.comments.length, 'no notes anywhere: nothing to show');
  eq(await code(L.askedNotes('https://example.test/x', frame({}).deps)), 'unsupported_link', 'a link that is not Frame.io is refused');

  // ---- a round of notes
  const round = L.shapeRequest(post);
  f = frame({});
  eq(await L.postNotes(round, 'Kasper Test', f.deps), { ok: true, posted: 2, already: 0 }, 'both notes are written');
  eq(f.posts, [{ file: V3, text: 'Cut this', timestamp: 80 }, { file: V3, text: 'Whole video: Louder', timestamp: 0 }], 'at the right frame, and a note on the whole video says so');
  eq(await L.postNotes(round, 'Kasper Test', f.deps), { ok: true, posted: 0, already: 2 }, 'sending the same round again writes nothing twice');
  f = frame({}); await L.postNotes({ ...round, file: V2 }, 'Sidney Test', f.deps);
  ok(f.posts.every(p => p.file === V2) && f.posts[0].timestamp === 96 && f.posts[0].text === '[Sidney Test] Cut this', 'a round written before a newer cut arrived stays on its own cut, and anyone but Kasper is named');
  const cut = { failAfter: 1 }; f = frame({}, cut);
  eq(await code(L.postNotes(round, 'Kasper Test', f.deps)), 'frameio_unavailable', 'Frame.io stopping halfway is a failure to retry');
  cut.failAfter = null;
  eq(await L.postNotes(round, 'Kasper Test', f.deps), { ok: true, posted: 1, already: 1 }, 'and the retry writes only what is missing');
  // Words that came back into the box are read again as whole seconds (3.2 s became 3 s).
  const again = { ...round, notes: [{ text: 'Cut this', seconds: 3 }, { text: 'Cut this', seconds: 3.6 }, { text: 'Cut this', seconds: 9 }] };
  eq(await L.postNotes(again, 'Kasper Test', f.deps), { ok: true, posted: 2, already: 1 }, 'the same words within a second are the note already there, once: a second one beside it and a later one are written');
  f = frame({}, { noRate: true });
  ok(await code(L.postNotes(round, 'Kasper Test', f.deps)) === 'frameio_unavailable' && !f.posts.length, 'without the video\'s speed nothing is written, rather than on the wrong moment');
  f = frame({});
  ok(await code(L.postNotes({ ...round, file: id('d', 9) }, 'Kasper Test', f.deps)) === 'file_not_in_share' && !f.posts.length, 'a video the link does not hold is refused');
  eq(await code(L.postNotes(round, 'Kasper Test', frame({}, { refuse: 429 }).deps)), 'frameio_busy', 'Frame.io asking to slow down is told apart');

  // ---- the function and its table
  const fn = read('supabase/functions/frame-notes/index.ts');
  ok(fn.indexOf('matchingRoleForKey(') < fn.indexOf('createClient(env') && /keyFitsMember\(role, member\.role\)\) return json\([^)]*, 401\)/.test(fn), 'the key is checked before the database is opened, and must fit the person');
  ok(/postNotes\(ask, member\.name, deps\)/.test(fn) && /by_name: member\.name/.test(fn), 'the name is the one on file, never one the page sends');
  ok(!/console\.\w+\([^)]*(link|text|token|name\b(?!\)))[^)]*\)/.test(fn.replace(/\(e as Error\)\?\.name/g, '')), 'nothing about a client, a note or a login is logged');
  const sql = read('supabase/migrations/20261224000000_frame_note_ticks.sql');
  ok(/enable row level security/.test(sql) && /revoke all on table public\.frame_note_ticks from public, anon, authenticated, service_role;/.test(sql) && (sql.match(/^grant /gm) || []).length === 1 && /to service_role;/.test(sql), 'only the function may read or write the ticks');
  ok(/ef-auto-deploy: functions-cope-without-this/.test(sql) && /can_tick: !got\.error/.test(fn), 'before the table is made the notes still show, without ticks');
  console.log(`frame-notes: ${passed} checks passed`);
})().catch(e => { console.error('FAIL frame-notes:', e.message); process.exit(1); });
