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
  console.log('\ntrial-request-logic: ' + passed + ' passed, ' + failures.length + ' failed');
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
