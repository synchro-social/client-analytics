'use strict';
/* The edit bot's studio actions (supabase/functions/higgsfield-mcp/editbot.mjs). Offline, fictional data. */
const path = require('path');
let passed = 0; const failures = [];
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
(async () => {
  const E = await import(path.join(__dirname, '..', 'supabase/functions/higgsfield-mcp/editbot.mjs'));
  const S = await import(path.join(__dirname, '..', 'supabase/functions/higgsfield-mcp/studioaction.mjs'));
  const BOT = E.EDITOR_BOT_ID, HOUR = 3600 * 1000, url = 'https://f.io/abc123';
  function world() {
    let clock = Date.parse('2026-12-21T12:00:00Z'), n = 0;
    const base = { kind: 'video', assignee_id: BOT, client_slug: 'fixtureco', status_at: '2026-12-21T10:00:00Z' };
    const items = { a: { ...base, id: 'a', card_id: 'pa', title: 'Video 1', status: 'todo' }, b: { ...base, id: 'b', card_id: 'pb', title: 'Video 2', status: 'tweak' },
      t: { ...base, id: 't', kind: 'thumbnail', status: 'todo' }, o: { ...base, id: 'o', assignee_id: 'someone', status: 'todo' } };
    const cards = { pa: { id: 'pa', name: 'Video 1' }, pb: { id: 'pb', name: 'Video 2', asset_url: 'https://f.io/old', graphic_status: 'Tweaks Needed', status: 'Tweaks Needed' } };
    const locks = {}, notes = [];
    const deps = { now: () => clock, newRunId: () => 'run' + (++n), item: async (id) => (items[id] ? { ...items[id] } : null), openItems: async () => Object.values(items),
      card: async (id) => cards[id] || null, clientName: async (s) => 'Fixture ' + s, locks: async (ids) => Object.fromEntries(ids.filter((i) => locks[i]).map((i) => [i, { ...locks[i] }])),
      takeLock: async (id, v, seen) => { if (seen ? !locks[id] || locks[id].run_id !== seen.run_id || locks[id].beat_at !== seen.beat_at : !!locks[id]) return false; locks[id] = v; return true; },
      setItem: async (id, from, patch) => { const d = items[id]; if (!from.includes(d.status)) return null; Object.assign(d, patch, { status_at: new Date(clock).toISOString() }); return d; },
      setCard: async (id, patch) => { Object.assign(cards[id], patch); }, tweakNotes: async (id, since) => notes.filter((x) => x.id === id && x.created_at > since) };
    return { items, cards, locks, notes, deps, wait: (ms) => { clock += ms; }, note: (id, body) => notes.push({ id, body, author_name: 'Pat', created_at: new Date(clock).toISOString() }) };
  }
  const claim = (w, id, run_id) => E.editBotClaim(w.deps, { deliverable_id: id, run_id });
  const finish = (w, id, run_id, frame_url = url) => E.editBotFinish(w.deps, { deliverable_id: id, run_id, frame_url });

  let w = world();
  let q = await E.editBotQueue(w.deps);
  ok(q.count === 2 && q.cards[0].deliverable_id === 'b' && q.free === 2, 'queue lists only the bot\'s videos, tweaks first');
  ok(!(await claim(w, 't')).ok && !(await claim(w, 'o')).ok && !(await claim(w, 'nope')).ok && !(await claim(w)).ok, 'a thumbnail, someone else\'s card, an unknown id and no id are refused');

  // The bug this exists for: a person sets the card back to Tweaks Needed while a run is busy, and a second wake arrives.
  const c = await claim(w, 'b');
  ok(c.ok && c.job === 'tweak' && c.card.current_edit === 'https://f.io/old' && w.items.b.status === 'in_progress', 'claim takes a tweak and sets In Progress');
  w.items.b.status = 'tweak'; w.wait(60000); w.note('b', 'Trim the start');
  ok((await claim(w, 'b')).already_claimed === true, 'a card flipped back to Tweaks Needed mid run is not taken by a second run');
  q = await E.editBotQueue(w.deps);
  ok(q.free === 1 && q.cards.find((x) => x.deliverable_id === 'b').free === false, 'and the queue shows it busy');
  w.wait(60000);
  const f1 = await finish(w, 'b', c.run_id);
  ok(!f1.ok && f1.new_notes.length === 1 && w.cards.pb.asset_url === 'https://f.io/old' && w.items.b.status === 'tweak', 'finish hands back the new note first and writes nothing');
  const f2 = await finish(w, 'b', c.run_id);
  ok(f2.finished && w.items.b.status === 'video_review' && w.items.b.file_url === url && w.cards.pb.asset_url === url, 'the second finish hands it in on the item and the card');
  ok(w.cards.pb.status === 'Tweaks Needed' && !('video_status' in w.cards.pb), 'a card whose thumbnail is still in Tweaks Needed keeps its overall status: the database works statuses out');
  ok((await finish(w, 'b', c.run_id)).lost === true, 'a finished run cannot write again');
  w.items.b.status = 'tweak';
  ok((await claim(w, 'b')).ok, 'a new tweak round after that can be claimed at once');

  // the card note: only after the hand-in, and a note that fails never undoes it
  w = world(); const said = []; let cn = await claim(w, 'a');
  w.deps.cardNote = async (...x) => { said.push(x); return true; };
  let fn = await E.editBotFinish(w.deps, { deliverable_id: 'a', run_id: cn.run_id, frame_url: url, note: 'Music lowered' });
  ok(fn.finished && fn.note_saved && said.length === 1 && said[0][1] === '[Edit Bot] Music lowered', 'finish leaves the note on the card, with the bot\'s label');
  w = world(); cn = await claim(w, 'a'); w.deps.cardNote = async () => { throw new Error('down'); };
  fn = await E.editBotFinish(w.deps, { deliverable_id: 'a', run_id: cn.run_id, frame_url: url, note: 'x' });
  ok(fn.finished && fn.note_saved === false && w.items.a.status === 'video_review', 'a note that fails leaves the hand-in alone and says so');

  // two wakes at the same moment
  w = world();
  const two = await Promise.all([claim(w, 'a'), claim(w, 'a')]);
  ok(two.filter((x) => x.ok).length === 1, 'two claims at the same moment: one wins');

  // a run that died, a run that is still alive
  w = world();
  const old = await claim(w, 'b');
  w.wait(1.5 * HOUR);
  ok((await claim(w, 'b', old.run_id)).renewed === true, 'claiming again with the run_id keeps the lock alive');
  w.wait(1.5 * HOUR);
  ok((await claim(w, 'b')).already_claimed === true, 'so it is still protected 3 hours in');
  w.wait(HOUR);
  const taken = await claim(w, 'b');
  ok(taken.ok && taken.took_over_dead_run && taken.job === 'tweak', 'a silent run is taken over after 2 hours, still as a tweak');
  ok((await claim(w, 'b', old.run_id)).lost && (await finish(w, 'b', old.run_id)).lost && w.items.b.status === 'in_progress', 'and the old run can no longer write');

  // a renewal lands between a takeover's read and its write
  w = world();
  const h = await claim(w, 'a'); w.wait(3 * HOUR);
  const take = w.deps.takeLock; let once = true;
  w.deps.takeLock = async (id, v, seen) => { if (once) { once = false; w.locks[id] = { ...w.locks[id], beat_at: new Date(w.deps.now()).toISOString() }; } return take(id, v, seen); };
  ok((await claim(w, 'a')).already_claimed === true && w.locks.a.run_id === h.run_id, 'a renewal just before a takeover keeps the card with its owner');

  // a takeover while the old run is reading the notes
  w = world();
  const s1 = await claim(w, 'a'); w.wait(3 * HOUR);
  const read = w.deps.tweakNotes; w.deps.tweakNotes = async (...x) => { w.deps.tweakNotes = read; await claim(w, 'a'); return read(...x); };
  ok((await finish(w, 'a', s1.run_id)).lost === true && w.items.a.status === 'in_progress' && !w.items.a.file_url, 'a run that loses the card while finishing writes nothing');

  // the card write fails after the work item moved
  w = world();
  const p1 = await claim(w, 'a'); const setCard = w.deps.setCard;
  w.deps.setCard = async () => { throw new Error('down'); };
  await finish(w, 'a', p1.run_id).catch(() => {}); w.deps.setCard = setCard;
  ok(w.items.a.status === 'video_review' && !w.cards.pa.asset_url && (await finish(w, 'a', p1.run_id)).finished && w.cards.pa.asset_url === url, 'a hand-in cut off half way is completed by calling finish again');

  // a person moved the card on
  w = world();
  const m = await claim(w, 'a');
  w.items.a.status = 'kasper_approval';
  const mv = await finish(w, 'a', m.run_id);
  ok(mv.moved_on && !mv.finished && w.items.a.status === 'kasper_approval' && !w.cards.pa.asset_url, 'a card a person moved on keeps its status and link');
  ok(!(await claim(w, 'a')).ok, 'and is not claimable');

  // links, and an In Progress card without a lock
  w = world();
  const l = await claim(w, 'a');
  for (const bad of ['', 'https://example.com/x', 'https://frame.io.example.com/x', 'http://f.io/x']) ok(!(await finish(w, 'a', l.run_id, bad)).ok, 'refused link: ' + (bad || 'none'));
  ok(E.frameLink('https://next.frame.io/project/1/view/2') !== '', 'a full Frame.io link is accepted');
  w = world(); w.items.a.status = 'in_progress'; w.items.a.status_at = new Date(w.deps.now()).toISOString();
  ok((await claim(w, 'a')).already_claimed === true, 'a fresh In Progress without a lock counts as busy');
  // ask: a card that came back with no note gets one question per return
  const askWorld = (comments = []) => {
    const x = world(); let mark = null; x.posts = []; x.comments = comments; x.say = 'Posted on Frame.io: x';
    x.items.b.status_at = new Date(x.deps.now()).toISOString();
    Object.assign(x.deps, { frameRead: async () => ({ comments: x.comments }), comment: async (link, t) => { x.posts.push([link, t]); return x.say; }, asked: async () => mark && { ...mark },
      takeAsk: async (id, v, seen) => { if (JSON.stringify(seen) !== JSON.stringify(mark)) return false; mark = v; return true; } });
    x.ask = () => E.editBotAsk(x.deps, { deliverable_id: 'b' });
    return x;
  };
  const quiet = async (x, m) => { const r = await x.ask(); ok(r.asked === false && !x.posts.length, m + ' (' + (r.message || r.error) + ')'); return r; };
  const MIN = 60000, own = { text: '[Edit Bot] ' + E.ASK_TEXT, done: false, replies: [] };
  w = askWorld(); await quiet(w, 'not in the first 5 minutes'); w.wait(6 * MIN);
  ok((await w.ask()).asked === true && w.posts.length === 1 && w.posts[0][0] === 'https://f.io/old' && w.items.b.status === 'tweak' && !w.locks.b, 'asks once on the current video and leaves the card alone');
  w.comments = [own]; w.wait(6 * HOUR);
  ok((await w.ask()).already_asked && w.posts.length === 1, 'the next sweep does not ask again about the same return');
  w.items.b.status_at = new Date(w.deps.now()).toISOString(); w.wait(6 * MIN);
  ok((await w.ask()).asked === true && w.posts.length === 2, 'a new return with no note is asked about once more, its own old question is not a note');
  w = askWorld(); w.wait(6 * MIN);
  ok((await Promise.all([w.ask(), w.ask()])).filter((r) => r.asked).length === 1 && w.posts.length === 1, 'two runs at the same moment: one question');
  w = askWorld([{ text: 'Cut the pause', done: false }]); w.wait(6 * MIN); await quiet(w, 'an open Frame note');
  w = askWorld([{ ...own, replies: [{ text: 'Lower the music' }] }]); w.wait(6 * MIN); await quiet(w, 'a reply to its question counts as a note');
  w = askWorld(); w.note('b', 'Trim'); w.wait(6 * MIN); ok((await quiet(w, 'a SyncView note')).notes.length === 1, 'and hands the note back');
  w = askWorld(); w.items.b.status = 'smm_approval'; w.wait(6 * MIN); await quiet(w, 'a card that is not at Tweaks Needed');
  w = askWorld(); w.wait(6 * MIN); await claim(w, 'b'); w.items.b.status = 'tweak'; await quiet(w, 'a card a run is working on');
  w = askWorld(); w.wait(6 * MIN); w.deps.frameRead = async () => ({ comments: [], comments_error: true }); await quiet(w, 'notes that cannot be read');
  w = askWorld(); w.wait(6 * MIN); w.say = 'Frame.io refused (500). Nothing was posted.';
  ok((await w.ask()).ok === false, 'a refused post is an error'); w.say = 'Posted on Frame.io: x';
  ok((await w.ask()).asked === true, 'and can be tried again');
  w = askWorld(); w.wait(6 * MIN); w.say = 'Frame.io did not answer: timeout'; await w.ask(); w.say = 'Posted on Frame.io: x';
  ok((await w.ask()).already_asked === true, 'a post with no answer may have landed, so it is never repeated');

  const text = await S.studioAction({ editBot: () => world().deps }, 'edit_bot_claim', { deliverable_id: 'a' });
  ok(JSON.parse(text).claimed === true, 'the action answers JSON text');

  const index = require('fs').readFileSync(path.join(__dirname, '..', 'supabase/functions/higgsfield-mcp/index.ts'), 'utf8').split('\n');
  const at = index.findIndex((x) => x.includes('from "./editbot.mjs"')), body = index.findIndex((x) => /^(async )?function /.test(x));
  ok(at >= 0 && at < body, 'index.ts imports editbot.mjs at the top, not inside a function');

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
// The card note is signed by the edit bot with the creative key, never the review bot's sender.
{
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'supabase/functions/higgsfield-mcp/index.ts'), 'utf8');
  const fn = src.slice(src.indexOf('async function editBotComment('), src.indexOf('function editBotDeps('));
  require('assert').ok(/ROLE_KEY_CREATIVE/.test(fn) && /EDITOR_BOT_ID/.test(fn) && !/review_bot_actor/.test(fn), 'edit bot signs its own note');
  require('assert').ok(/await editBotComment\(\{\s*operation: "comment"/.test(src) && /audience: "internal"/.test(src), 'the note goes through it, team-only');
}
