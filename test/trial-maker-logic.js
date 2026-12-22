'use strict';
/* Who made a trial version, the bot or a person (supabase/functions/_shared/trial-maker.mjs). Offline, fictional data. */
const path = require('path');
let passed = 0; const failures = [];
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
(async () => {
  const M = await import(path.join(__dirname, '..', 'supabase/functions/_shared/trial-maker.mjs'));
  const L = await import(path.join(__dirname, '..', 'supabase/functions/trial-request/logic.mjs'));
  const row = (o) => Object.assign({ letter: 'B', video: '7', hook: 'Fictional hook', hook_type: null }, o);
  ok(M.maybeBotMade(row()) && M.maybeBotMade(row({ hook: '', hook_type: 'question' })), 'a version with its hook and the video it was cut from may be the bot\'s');
  ok(!M.maybeBotMade(row({ video: 'card' })) && !M.maybeBotMade(row({ hook: ' ' })) && !M.maybeBotMade(row({ video: null })), 'one staff added on the card is a person\'s');
  ok(!M.maybeBotMade(row({ letter: 'A', hook_type: 'original' })) && !M.maybeBotMade(null), 'Version A is always the editor\'s, also when the bot logs a row for it');
  ok(M.botWanted('sidneylaruel', '') && !M.botWanted('someclient', '') && M.botWanted('SomeClient', 'other, someclient') && M.botWanted('someclient', 'all') && !M.botWanted('', 'all'), 'the clients the bot works for');
  ok(L.botWanted === M.botWanted, 'the function that wakes the bot asks the same rule');
  console.log('\ntrial-maker-logic: ' + passed + ' passed, ' + failures.length + ' failed');
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
