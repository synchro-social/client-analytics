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
assert.equal(c.checkRepairNumbers('## 5. a\n## 6. b\n', ['## 6. new']).length, 1);
assert.equal(c.checkRepairNumbers('## 5. a\n', ['## 6. x', '## 6. y']).length, 1);
assert.equal(c.checkRepairNumbers('## 5. a\n', ['## 6. x']).length, 0);
// 4
assert.equal(c.checkBuilt(['index.html', 'js/sv-a.js', 'src/index/010.part']).length, 2);
console.log('safety checks unit: ok');
