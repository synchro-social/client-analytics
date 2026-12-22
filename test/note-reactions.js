'use strict';
// Emoji reactions on notes, the server's side: what a request may ask, who may ask it, the locked function, and what a
// reaction does to Messages' count of new notes. The buttons: docs/syncview-design/tests/note-reactions-browser.js.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let passed = 0;
const ok = (c, m) => { assert.ok(c, m); passed++; console.log('  ok  ' + m); };

(async () => {
  const L = await import('../supabase/functions/note-reactions/logic.mjs');
  const ask = { surface: 'calendar', client: 'fixtureclient', card_id: 'p_1', note_ids: ['a', 'a', 'pc_a'], emoji: '❤️', member_id: '00000000-0000-4000-8000-000000000001', on: true };
  const got = L.shapeRequest(ask);
  ok(got && got.ids.join() === 'a,pc_a' && got.on === true, 'a reaction names the card, the note by its ids, the emoji and the person');
  const bad = [{ surface: 'kasper' }, { client: '' }, { client: 'A b' }, { card_id: '' }, { card_id: 'x&y=1' }, { note_ids: [] }, { note_ids: 'a' }, { note_ids: [''] }, { note_ids: ['a', 'b', 'c', 'd', 'e'] },
    { emoji: '💩' }, { emoji: 'a longer text' }, { emoji: undefined }, { member_id: 'm1' }, { on: 'yes' }, { on: undefined }];
  ok(bad.every(b => L.shapeRequest({ ...ask, ...b }) === null) && L.shapeRequest(null) === null && L.shapeRequest([]) === null, 'anything missing, unknown or odd is refused, never guessed');
  ok(L.keyFitsMember('smm', 'smm') && L.keyFitsMember('creative', 'designer') && !L.keyFitsMember('smm', 'admin') && !L.keyFitsMember('creative', 'smm') && !L.keyFitsMember(null, 'smm'), 'a key only speaks for a person of its own role');

  const page = read('src/index/197-note-reactions.js.part');
  const all = page.match(/SV_REACT_ALL = \[([^\]]+)\]/)[1].match(/'([^']+)'/g).map(x => x.slice(1, -1));
  assert.deepStrictEqual(all, L.EMOJI); ok(true, 'the page offers exactly the emojis the server takes');

  const fn = read('supabase/functions/note-reactions/index.ts');
  ok(fn.indexOf('matchingRoleForKey(') < fn.indexOf('createClient(Deno') && /keyFitsMember\(role, member\.role\)\) return json\([^)]*, 401\)/.test(fn), 'the key is checked before the database is opened, and must fit the person');
  ok(/p_name: member\.name/.test(fn), 'the name is the one on file, never one the page sends');
  const sql = read('supabase/migrations/20261222000000_note_reactions.sql');
  ok(/revoke all on function public\.note_reaction_set\([^)]*\) from public, anon, authenticated, service_role;/.test(sql)
    && /grant execute on function public\.note_reaction_set\([^)]*\) to service_role;/.test(sql) && (sql.match(/grant /g) || []).length === 1, 'only the function may call the database side');
  ok(!/updated_at\s*=/.test(sql), 'a reaction leaves updated_at alone, so it never refuses a teammate\'s save');

  // Messages: a reacted note is answered.
  const inbox = await import('../supabase/functions/production-comments/inbox.mjs');
  const client = { role: 'client', author: 'Client', author_member_id: '', is_tweak: false, id: 'a', root_id: 'a', body: 'Lovely', audience: 'client' };
  const me = { id: 'm1', name: 'Someone', role: 'smm' };
  ok(inbox.countsAsNew(client, me) === true && inbox.countsAsNew({ ...client, reacted: true }, me) === false, 'a client\'s plain note with an emoji on it is no longer new');
  // The same through a whole conversation: the entry may name the note by the id of its saved row.
  const at = n => new Date(Date.now() - n * 3600e3).toISOString();
  const card = { id: 'p_1', client: 'fixtureclient', name: 'A card', updated_at: at(1), video_tweaks: JSON.stringify([
    { id: 'a', role: 'client', author: 'Client', body: 'Lovely', is_tweak: false, audience: 'client', created_at: at(3), updated_at: at(3) },
    { id: 'b', role: 'client', author: 'Client', body: 'A question?', is_tweak: false, audience: 'client', created_at: at(2), updated_at: at(2) }]) };
  const unread = reactions => { const p = { ...card, note_reactions: reactions }; return inbox.buildConversation(p, inbox.collectMessages(p, []), me, '', Date.now()); };
  const before = unread([]), after = unread([{ n: ['pc_a', 'a'], e: '❤️', m: 'm2', by: 'Another' }]);
  ok(before.unread === 2 && after.unread === 1 && after.first_unread_id === 'b', 'one emoji takes one note off the count, for everyone');
  ok(after.note_reactions.length === 1 && !('note_reactions' in inbox.buildConversation(card, inbox.collectMessages(card, []), me, '', Date.now())), 'the conversation carries the emojis, and nothing where the card has no list yet');
  const lone = (msg, more = []) => { const p = { ...card, video_tweaks: JSON.stringify([...more, { ...msg, audience: 'client', created_at: at(1), updated_at: at(1) }]), note_reactions: [{ n: ['x'], e: '❤️', m: 'm2', by: 'Another' }] };
    return inbox.countsAsNew(inbox.collectMessages(p, []).find(m => m.id === 'x'), me); };
  const change = { id: 'r', role: 'client', author: 'Client', body: 'Cut it', is_tweak: true, audience: 'client', created_at: at(4), updated_at: at(4) };
  ok(lone({ id: 'x', role: 'client', author: 'Client', body: 'Cut it', is_tweak: true }) === true, 'a change request with an emoji on it is still new');
  ok(lone({ id: 'x', parent_id: 'r', role: 'client', author: 'Client', body: 'And this', is_tweak: false }, [change]) === true, 'so is a client\'s reply under a change request');
  ok(lone({ id: 'x', role: 'smm', author: 'Another', author_member_id: 'm2', body: 'Done', is_tweak: false }) === true, 'and a teammate\'s note');
  console.log(`note-reactions: ${passed} checks passed`);
})().catch(e => { console.error('FAIL note-reactions:', e.message); process.exit(1); });
