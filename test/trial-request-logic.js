'use strict';
/* The Make trial reels button's server rules (supabase/functions/trial-request/logic.mjs). Offline, fictional data. */
const path = require('path');
let passed = 0; const failures = [];
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }

(async () => {
  const L = await import(path.join(__dirname, '..', 'supabase/functions/trial-request/logic.mjs'));
  ok(L.cardLink({ asset_url: 'https://f.io/card' }, { file_url: 'https://f.io/sub' }) === 'https://f.io/sub', 'the sub-issue file wins');
  ok(L.cardLink({ asset_url: 'https://f.io/card' }, { file_url: '' }) === 'https://f.io/card', 'else the card link');
  ok(L.cardLink({ asset_url: 'not a link' }, null) === '', 'no web link: none');
  ok(L.approved({ video_status: 'Approved' }) && !L.approved({ video_status: 'Scheduled' }) && !L.approved({ video_status: 'Kasper Approval' }), 'only Approved counts');
  ok(L.versionsOf(undefined) === 3 && L.versionsOf(2) === 2 && L.versionsOf(6) === 6, 'versions default 3, 2 to 6 taken');
  ok(L.versionsOf(1) === null && L.versionsOf(7) === null && L.versionsOf(3.5) === null && L.versionsOf('x') === null, 'versions outside 2 to 6 refused');
  ok(L.shapeOf(null) === null && L.shapeOf({ status: 'cancelled' }) === null, 'no row or cancelled: the button');
  ok(L.shapeOf({ id: 'a', status: 'queued', versions: 4 }).status === 'queued', 'queued');
  ok(L.shapeOf({ status: 'done', result_link: 'https://f.io/x' }).result_link === 'https://f.io/x', 'done carries its link');
  ok(L.shapeOf({ status: 'done', result_link: 'javascript:alert(1)' }).result_link === null, 'a done row with a bad link: no link');
  ok(L.shapeOf({ status: 'failed', error: 'Download failed.' }).error === 'Download failed.', 'failed carries its error');
  ok(L.shapeOf({ status: 'failed' }).error === 'Something went wrong.', 'failed without text: a plain sentence');
  const by = L.newestByLink([
    { video_link: 'https://f.io/a', status: 'failed', created_at: '2026-12-01T00:00:00Z' },
    { video_link: 'https://f.io/a', status: 'queued', created_at: '2026-12-03T00:00:00Z' },
    { video_link: 'https://f.io/b', status: 'done', created_at: '2026-12-02T00:00:00Z' },
  ]);
  ok(by['https://f.io/a'].status === 'queued' && by['https://f.io/b'].status === 'done', 'the newest row per link');
  // The card shows its own newest request: a retry for the card replaces the first run's Frame link.
  const runs = [
    { id: 'old', video_link: 'https://f.io/a', post_id: null, status: 'done', result_link: 'https://f.io/first', created_at: '2026-12-04T14:56:00Z' },
    { id: 'retry', video_link: 'https://f.io/a', post_id: 'p_t1', status: 'done', result_link: 'https://f.io/second', created_at: '2026-12-04T18:38:00Z' },
    { id: 'other', video_link: 'https://f.io/a', post_id: 'p_other', status: 'queued', created_at: '2026-12-04T19:00:00Z' },
  ];
  ok(L.rowForCard('p_t1', 'https://f.io/a', runs).id === 'retry', 'a retry for the card wins over the first run');
  ok(L.shapeOf(L.rowForCard('p_t1', 'https://f.io/a', runs)).result_link === 'https://f.io/second', 'the card links to the retry\'s Frame folder');
  ok(L.rowForCard('p_t1', 'https://f.io/a', [runs[0], runs[2]]).id === 'old', 'another card\'s request with the same link is not this card\'s');
  ok(L.rowForCard('p_t1', 'https://f.io/new', runs).id === 'retry', 'the card\'s own request still shows after its video link changed');
  ok(L.rowForCard('p_t1', '', [runs[0]]) === null && L.rowForCard('p_t1', 'https://f.io/a', []) === null, 'no row of its own: the button');
  ok(L.rowForCard('p_t1', 'https://f.io/a', [Object.assign({}, runs[1], { created_at: '2026-12-04T10:00:00Z' }), runs[0]]).id === 'old', 'the newest wins either way');
  const row = L.requestRow({ clientName: 'Fixture Client', link: 'https://f.io/a', versions: 4, actor: 'Test Person' });
  ok(row.status === 'queued' && row.versions === 4 && row.note === null && row.client === 'Fixture Client' && row.requested_by === 'Test Person', 'the request row: queued, no note, the name, who asked');
  const r2 = L.requestRow({ clientName: 'Fixture Client', link: 'https://f.io/a', versions: 3, actor: 'Test Person', postId: 'p_t1' });
  ok(r2.post_id === 'p_t1', 'the request row carries the card id');
  ok(!('post_id' in row), 'no card id given: no post_id field');
  ok(!('post_id' in L.withoutPostId(r2)) && r2.post_id === 'p_t1', 'withoutPostId drops it on a copy');
  ok(L.missingPostIdColumn({ code: 'PGRST204', message: "Could not find the 'post_id' column of 'studio_trial_requests' in the schema cache" }), 'the missing column (schema cache) is recognised');
  ok(L.missingPostIdColumn({ code: '42703', message: 'column "post_id" of relation "studio_trial_requests" does not exist' }), 'the missing column (postgres) is recognised');
  ok(!L.missingPostIdColumn({ code: '23514', message: 'violates check constraint' }) && !L.missingPostIdColumn(null), 'other errors are not');
  ok(L.OPEN.includes('queued') && L.OPEN.includes('working') && !L.OPEN.includes('done'), 'queued and working are open (no second request)');
  ok(L.botWanted('sidneylaruel', '') && !L.botWanted('someclient', '') && !L.botWanted('', 'all'), 'the bot: the test client only by default');
  ok(L.botWanted('someclient', 'all') && L.botWanted('someclient', 'sidneylaruel, someclient') && !L.botWanted('sidneylaruel', 'someclient'), 'the bot: the clients list widens or replaces it');
  const bt = L.botText({ id: 'r1', client: 'Fixture Client', versions: 4, video_link: 'https://f.io/a', post_id: 'p_t1', requested_by: 'Test Person' });
  ok(bt === 'New SyncView trial request r1: Fixture Client, 4 versions of https://f.io/a, card p_t1, asked by Test Person.', 'the bot text names the request (' + bt + ')');
  ok(L.botText({ id: 'r2', client: 'Fixture Client', video_link: 'https://f.io/a' }) === 'New SyncView trial request r2: Fixture Client, 3 versions of https://f.io/a.', 'the bot text without card or name');
  ok(L.botOutcome(200) === 'sent' && L.botOutcome(429) === 'daily_cap' && L.botOutcome(500) === 'status_500', 'the bot call outcome for the log');
  // Change notes wake the trial bot (18 Dec 2026).
  const V = (o) => Object.assign({ id: '00000000-0000-0000-0000-00000000000b', letter: 'B', status: 'change asked', post_id: 'p_t1', change_part: null, change_at: '2026-12-18T10:05:00Z' }, o);
  ok(L.changeWanted(V({})) === '', 'a change asked on B wakes the bot');
  ok(L.changeWanted(V({ status: 'waiting' })) === 'not_change_asked' && L.changeWanted(null) === 'not_change_asked', 'only a change asked');
  ok(L.changeWanted(V({ letter: 'A' })) === 'version_a', 'version A is the editor\'s video');
  ok(L.changeWanted(V({ change_part: 'thumbnail' })) === 'thumbnail_only' && L.changeWanted(V({ change_part: 'video' })) === '', 'a thumbnail-only change is not the trial bot\'s');
  ok(L.changeWanted(V({ post_id: '' })) === 'no_card', 'no card, no wake');
  const C = V({ id: '00000000-0000-0000-0000-00000000000c', letter: 'C', change_at: '2026-12-18T10:07:00Z' });
  ok(L.wokenBy(C, [V({}), C]) === 'B', 'C asked 2 minutes after B: B already woke the bot');
  ok(L.wokenBy(V({}), [V({}), C]) === null, 'B, the first, wakes it');
  ok(L.wokenBy(C, [V({ change_at: '2026-12-18T09:50:00Z' }), C]) === null, 'more than 10 minutes later: a new wake');
  ok(L.wokenBy(C, [V({ change_part: 'thumbnail' }), C]) === null, 'a thumbnail change on B never woke it');
  const ct = L.changeText({ postId: 'p_t1', client: 'Fixture Client', cardName: 'Video 3', letter: 'B', by: 'kasper', note: 'a calmer hook' });
  ok(ct === 'Trial reel change asked on card p_t1: Fixture Client, Video 3, version B (asked by kasper): "a calmer hook". Do the CHANGE JOB: every version of this card with a change asked.', 'the change wake text (' + ct + ')');
  // v2 cards keep the change in parts, with change_note empty (live test, 18 Dec).
  const v2 = { change_note: null, change_by: null, change_part: null, parts: { thumbnail: { change: null }, video: { change: { by: 'smm', note: 'shorter intro', at: 'x' } } } };
  ok(JSON.stringify(L.changeOf(v2)) === JSON.stringify({ by: 'smm', note: 'shorter intro' }), 'v2 note read from parts');
  ok(JSON.stringify(L.changeOf({ change_by: 'kasper', change_note: 'top', parts: v2.parts })) === JSON.stringify({ by: 'kasper', note: 'top' }), 'v1 note wins');
  ok(L.changeOf({ change_part: 'caption', parts: { caption: { change: { note: 'cap' } }, video: { change: { note: 'vid' } } } }).note === 'cap', 'the asked part first');
  ok(L.changeOf({ parts: [] }).note === '' && L.changeOf(null).note === '', 'nothing to read');
  ok(/"shorter intro"/.test(L.changeText({ postId: 'p', letter: 'C', ...L.changeOf(v2) })), 'the wake text carries the v2 note');
  // A change goes back to who made the version (Sidney, 21 Dec 2026).
  const onPart = (part, at) => ({ [part]: { change: { by: 'smm', note: 'x', at } } });
  ok(L.changeWanted(V({ parts: onPart('caption') })) === 'no_video_change' && L.changeWanted(V({ parts: onPart('video') })) === '' && L.changeWanted(V({ parts: {} })) === '', 'a change that is only on the caption or thumbnail does not wake it; a card without parts as before');
  const early = V({ parts: onPart('video', '2026-12-18T10:04:00Z'), change_at: null }), late = Object.assign({}, C, { parts: onPart('video', '2026-12-18T10:06:00Z'), change_at: null });
  ok(L.wokenBy(late, [early, late]) === 'B' && L.wokenBy(early, [early, late]) === null, 'one wake a burst also where the time stands on the part');
  const not = (people) => L.changeText({ postId: 'p', letter: 'B', people });
  ok(not([]).endsWith('with a change asked.') && not(['D']).endsWith('with a change asked, but not version D: a person made it.') && not(['C', 'D']).endsWith('but not versions C, D: a person made those.'), 'the bot is told which versions a person made');
  ok(!L.ACTIONS.includes(L.WAKE_ACTION), 'change_wake is never a browser action');
  console.log('\ntrial-request-logic: ' + passed + ' passed, ' + failures.length + ' failed');
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
