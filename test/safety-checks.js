'use strict';
const assert = require('assert/strict');
const c = require('../scripts/safety-checks');
const four = 'public, anon, authenticated, service_role';
// 1
assert.equal(c.checkFixtureDates('test/calendar-x.js', ["const d = '2026-10-06';"], 'plain').length, 1);
assert.equal(c.checkFixtureDates('test/calendar-x.js', ["const d = '2026-10-06'; // fixed-date-ok"], 'plain').length, 0);
assert.equal(c.checkFixtureDates('test/calendar-x.js', ["const d = '2026-10-06';"], 'await ctx.clock.setFixedTime(T)').length, 0);
assert.equal(c.checkFixtureDates('test/storage-steward.js', ["const d = '2026-10-06';"], 'plain').length, 0);
// 2
assert.equal(c.checkRevokes('migrations/a.sql', 'revoke all on public.t from anon;').length, 1);
assert.equal(c.checkRevokes('migrations/a.sql', `revoke all on public.t from ${four};`).length, 0);
assert.equal(c.checkRevokes('migrations/a.sql', 'revoke all on public.t from public, anon;\nrevoke all on public.t from authenticated, service_role;').length, 0);
assert.equal(c.checkRevokes('migrations/a.sql', 'revoke all on public.t from anon; -- revoke-roles-ok\n').length, 1);
assert.equal(c.checkRevokes('migrations/a.sql', 'revoke all on public.t /* revoke-roles-ok */ from anon;').length, 0);
// 3
assert.equal(c.checkClosedLogbook(['## 934. new'], []).length, 1);
assert.match(c.checkClosedLogbook(['', '## 934. new', '- why'], [])[0], /docs\/ops\/repairs\//);
assert.equal(c.checkClosedLogbook(['## A note with no number'], []).length, 1);
assert.equal(c.checkClosedLogbook(['## 5. [closed] a'], ['## 5. a']).length, 0); // an old heading reworded
assert.equal(c.checkClosedLogbook(['- a dated line under an old note'], []).length, 0);
const note = 'docs/ops/repairs/2026-12-24-month-waiting-posts.md';
assert.equal(c.checkNoteFile(note, '# Title\n\n- why\n').length, 0);
assert.equal(c.checkNoteFile(note, '## 934. Title\n').length, 1);
for (const bad of ['934.md', '2026-12-24.md', '2026-13-24-words.md', '2026-12-24-Month.md', '2026-12-24-a/note.md', '2026-12-24-words.txt'])
  assert.equal(c.checkNoteFile('docs/ops/repairs/' + bad, '# Title\n').length, 1, bad);
assert.equal(c.checkNoteFile('docs/ops/repairs/README.md', 'anything').length, 0);
assert.equal(c.checkNoteFile('docs/ops/MONITORING.md', 'anything').length, 0);
// 4
assert.equal(c.checkBuilt(['index.html', 'js/sv-a.js', 'src/index/010.part']).length, 2);
console.log('safety checks unit: ok');
