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
  ok(tw.startsWith('Tweaks needed on edit bot card p_t1: Fixture Client, Video 1.') && tw.includes('project pack'), 'the tweak text names the card and the pack (' + tw + ')');
  ok(L.outcome(200) === 'sent' && L.outcome(429) === 'daily_cap' && L.outcome(500) === 'status_500', 'call outcomes');
  console.log('\nedit-bot-wake-logic: ' + passed + ' passed, ' + failures.length + ' failed');
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
