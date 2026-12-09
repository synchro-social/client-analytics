'use strict';
/* The graphics bot wake rules (supabase/functions/graphic-bot-wake/logic.mjs). Offline, fictional data. */
const path = require('path');
let passed = 0; const failures = [];
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
(async () => {
  const L = await import(path.join(__dirname, '..', 'supabase/functions/graphic-bot-wake/logic.mjs'));
  ok(L.stillBot({ assignee_id: L.GRAPHIC_BOT_ID, kind: 'thumbnail' }), 'a thumbnail assigned to Graphics Bot');
  ok(!L.stillBot({ assignee_id: 'someone-else', kind: 'thumbnail' }) && !L.stillBot({ assignee_id: L.GRAPHIC_BOT_ID, kind: 'video' }) && !L.stillBot(null), 'reassigned, a video, or gone: skipped');
  const t = L.wakeText({ postId: 'p_t1', deliverableId: 'd_1', client: 'Fixture Client', cardName: 'Thumb 1' });
  ok(t === 'New Graphics Bot card p_t1 (work item d_1): Fixture Client, Thumb 1, assigned in SyncView.', 'the text names the card (' + t + ')');
  const tw = L.wakeText({ postId: 'p_t1', deliverableId: 'd_1', client: 'Fixture Client', cardName: 'Thumb 1', tweaks: true });
  ok(/^Tweaks needed on Graphics Bot card p_t1 \(work item d_1\)/.test(tw), 'the tweaks wake says tweaks (' + tw + ')');
  ok(L.outcome(200) === 'sent' && L.outcome(429) === 'daily_cap' && L.outcome(500) === 'status_500', 'call outcomes');
  console.log('\ngraphic-bot-wake-logic: ' + passed + ' passed, ' + failures.length + ' failed');
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
