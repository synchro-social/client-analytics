'use strict';
/* The edit bot wake rules (supabase/functions/edit-bot-wake/logic.mjs). Offline, fictional data. */
const path = require('path');
let passed = 0; const failures = [];
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
(async () => {
  const L = await import(path.join(__dirname, '..', 'supabase/functions/edit-bot-wake/logic.mjs'));
  ok(L.clientWanted('sidneylaruel', '') && !L.clientWanted('someclient', '') && !L.clientWanted('', 'all'), 'the test client only by default');
  ok(L.clientWanted('someclient', 'all') && L.clientWanted('someclient', 'sidneylaruel, someclient') && !L.clientWanted('sidneylaruel', 'someclient'), 'the list widens or replaces it');
  ok(L.stillBot({ assignee_id: L.EDITOR_BOT_ID, kind: 'video' }), 'a video assigned to Editor Bot');
  ok(!L.stillBot({ assignee_id: 'someone-else', kind: 'video' }) && !L.stillBot({ assignee_id: L.EDITOR_BOT_ID, kind: 'graphic' }) && !L.stillBot(null), 'reassigned, a graphic, or gone: skipped');
  const t = L.wakeText({ postId: 'p_t1', client: 'Fixture Client', cardName: 'Video 1', by: '' });
  ok(t === 'New Editor Bot card p_t1: Fixture Client, Video 1, assigned in SyncView.', 'the text names the card (' + t + ')');
  ok(L.wakeText({ postId: 'p_t1', client: 'Fixture Client', cardName: 'Video 1', by: 'Test Person' }).endsWith('assigned by Test Person.'), 'with a name');
  const tw = L.wakeText({ postId: 'p_t1', client: 'Fixture Client', cardName: 'Video 1', by: '', tweaks: true });
  ok(tw.startsWith('Tweaks needed on edit bot card p_t1: Fixture Client, Video 1.') && tw.includes('project pack if there is one') && tw.includes('current edit'), 'the tweak text names the card and covers a video with no pack (' + tw + ')');
  // A trial card's work item also goes to Tweaks Needed for a change on Version B to E, which is not this bot's video (Sidney, 21 Dec 2026).
  const sw = (o) => Object.assign({ enabled: true, rules: 'v2', card_letter: 'A', trial_closed_at: null }, o);
  const ver = (letter, asked, status) => ({ letter, status: status || 'waiting', parts: { video: { change: asked ? { by: 'smm', note: 'x' } : null }, thumbnail: { change: null } } });
  ok(L.anotherVersion(sw(), [ver('A'), ver('B', true)]) && L.anotherVersion(sw({ card_letter: 'B' }), [ver('A', true), ver('B')]), 'a change only on another version: it stays asleep');
  ok(!L.anotherVersion(sw(), [ver('A', true), ver('B', true)]) && !L.anotherVersion(sw(), [ver('A'), ver('B')]), 'a change on the card\'s own video wakes it, and so does a hand move with nothing asked');
  ok(!L.anotherVersion(null, null) && !L.anotherVersion(sw({ enabled: false }), [ver('B', true)]) && !L.anotherVersion(sw({ rules: 'v1' }), [ver('B', true)]) && !L.anotherVersion(sw({ trial_closed_at: 't' }), [ver('B', true)])
    && !L.anotherVersion(sw(), [ver('B', true, 'dropped')]), 'no trial running, the old rules, or a dropped version: as before');
  const move = (id) => ({ payload: { request_id: id } });
  ok(L.byTrial(move('trial-route:p1:video:x')) && L.byTrial({ payload: { outbound: { dedup_key: 'write-ui:status:deliverable:d1:trial-route:p1:video:x' } } }), 'the trial\'s own move of the work item is known by its request id');
  ok(!L.byTrial(move('calendar:p1:trial-route:x')) && !L.byTrial(move('')) && !L.byTrial(null), 'a person\'s move, or no history line: it wakes');
  ok(L.outcome(200) === 'sent' && L.outcome(429) === 'daily_cap' && L.outcome(500) === 'status_500', 'call outcomes');
  // The answer sweep: one wake per answer to the bot's question.
  const NOW = Date.parse('2026-12-22T12:00:00Z'), at = (m) => new Date(NOW - m * 60000).toISOString();
  const sweepWorld = (comments, over = {}) => {
    const w = { row: { asked_for: at(60), asked_at: at(50) }, d: { id: 'd1', kind: 'video', assignee_id: L.EDITOR_BOT_ID, status: 'tweak', status_at: at(60) }, notes: [], lock: null, wakes: 0, say: 'sent', comments, ...over };
    w.run = () => L.answerSweep({ now: () => NOW, asks: async () => [{ key: 'd1', value: { ...w.row } }], item: async () => w.d, lock: async () => w.lock, notes: async () => w.notes, link: async () => 'https://f.io/x',
      comments: async () => { if (w.comments === 'down') throw new Error('down'); return w.comments; }, mark: async (id, v, seen) => { if (seen.woken_for !== w.row.woken_for) return false; w.row = v; return true; }, wake: async () => { w.wakes++; return w.say; } });
    return w;
  };
  const q = { text: '[Edit Bot] What should I change?', created_at: at(50), done: false, replies: [] };
  const wakes = async (n, m, ...a) => { const w = sweepWorld(...a); await w.run(); await w.run(); ok(w.wakes === n, m); return w; };
  await wakes(0, 'only its own question: no wake', [q]);
  await wakes(0, 'a comment from before the question: no wake', [q, { text: 'old', created_at: at(55), done: false }]);
  await wakes(0, 'an answer already marked done: no wake', [q, { text: 'x', created_at: at(5), done: true }]);
  let w = await wakes(1, 'a separate comment after it wakes the bot once, over two sweeps', [q, { text: 'Lower the music', created_at: at(5), done: false }]);
  w.comments.push({ text: 'And trim the end', created_at: at(1), done: false }); await w.run(); ok(w.wakes === 2, 'a later answer wakes it again');
  await wakes(1, 'a reply under the question counts', [{ ...q, replies: [{ text: 'Lower the music', created_at: at(5) }] }]);
  await wakes(1, 'a SyncView tweak note counts, even with Frame down', 'down', { notes: [{ created_at: at(5) }] });
  w = await wakes(1, 'one wake for a tweak note', [q], { notes: [{ created_at: at(9) }] });
  w.comments.push({ text: 'And trim the end', created_at: at(1), done: false }); await w.run(); ok(w.wakes === 2, 'a later Frame.io answer after that note still wakes it');
  const answered = [q, { text: 'Lower the music', created_at: at(5), done: false }];
  await wakes(0, 'a run already on the card: no wake', answered, { lock: { run_id: 'r', beat_at: at(3) } });
  await wakes(0, 'the card moved since the question: no wake', answered, { d: { id: 'd1', kind: 'video', assignee_id: L.EDITOR_BOT_ID, status: 'tweak', status_at: at(20) } });
  await wakes(2, 'a refused wake is tried again next time', answered, { say: 'daily_cap' });
  await wakes(1, 'a wake with no answer is not repeated', answered, { say: 'unsent' });
  await wakes(0, 'Frame down: no wake and no crash', 'down');

  console.log('\nedit-bot-wake-logic: ' + passed + ' passed, ' + failures.length + ' failed');
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
