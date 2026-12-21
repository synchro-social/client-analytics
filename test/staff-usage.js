'use strict';
// The staff usage log's server side (docs/ops/STAFF_USAGE.md): what is kept, what is dropped, and the locked table.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let passed = 0;
const ok = (c, m) => { assert.ok(c, m); passed++; console.log('  ok  ' + m); };

(async () => {
  const L = await import('../supabase/functions/staff-usage/logic.mjs');
  const now = Date.parse('2026-01-05T10:00:00Z');
  const member = { id: 'm1', name: 'Person A', role: 'smm' };
  const shape = (events, more) => L.shapeEvents({ events, ...more }, member, now);

  const [open] = shape([{ kind: 'open', page: 'calendar', tab: 'smmreview', at: '2026-01-05T09:59:50Z', ms: 1234, first: true, member_name: 'Someone Else' }], { device: 'phone' });
  assert.deepStrictEqual(open, { at: '2026-01-05T09:59:50.000Z', member_id: 'm1', member_name: 'Person A', member_role: 'smm', device: 'phone',
    kind: 'open', page: 'calendar', tab: 'smmreview', load_ms: 1234, first_load: true, decision: null, part: null });
  ok(true, 'an opened tab is one row, with the person the server checked, never one the page names');
  const [decision] = shape([{ kind: 'decision', page: 'calendar', tab: 'organizer', decision: 'changes', part: 'video' }]);
  ok(decision.decision === 'changes' && decision.part === 'video' && decision.load_ms === null, 'a change request keeps its tab and part');
  ok(shape([{ kind: 'open', page: 'calendar', ms: 90000 }, { kind: 'open', page: 'calendar', ms: -1 }, { kind: 'open', page: 'calendar', ms: 'x' }]).every(r => r.load_ms === null), 'an impossible time is left empty');
  ok(shape([{ kind: 'click', page: 'calendar' }, { kind: 'decision', page: 'calendar', decision: 'scrap' }, { kind: 'open', page: '' }, null]).length === 0, 'an unknown kind, decision or page is dropped');
  ok(shape([{ kind: 'open', page: 'https://x.test/?c=token' }]).length === 0 && shape([{ kind: 'open', page: 'calendar', tab: 'a@b.test' }])[0].tab === null, 'an address or an email is never stored');
  ok(shape(Array(100).fill({ kind: 'open', page: 'calendar' })).length === L.MAX_EVENTS, 'one call keeps at most ' + L.MAX_EVENTS + ' rows');
  ok(L.eventTime('2020-01-01', now) === '2026-01-05T10:00:00.000Z' && L.eventTime('2027-01-01', now) === '2026-01-05T10:00:00.000Z' && L.eventTime('junk', now) === '2026-01-05T10:00:00.000Z', 'a clock far off ours is replaced by ours');
  ok(L.keyFitsMember('smm', 'smm') && L.keyFitsMember('creative', 'designer') && !L.keyFitsMember('smm', 'admin') && !L.keyFitsMember('creative', 'smm') && !L.keyFitsMember(null, 'smm'), 'a key only speaks for a person of its own role');

  const fn = read('supabase/functions/staff-usage/index.ts');
  ok(fn.indexOf('matchingRoleForKey(') < fn.indexOf('createClient(Deno') && /keyFitsMember\(role, member\.role\)\) return json\([^)]*, 401\)/.test(fn), 'the key is checked before the database is opened');
  const sql = read('supabase/migrations/20261221233000_staff_usage.sql');
  ok(/enable row level security/.test(sql) && /revoke all on public\.staff_usage_events from public, anon, authenticated, service_role/.test(sql)
    && !/grant [^;]* to [^;]*(anon|authenticated)/.test(sql), 'the table has no browser access');
  console.log(`staff-usage: ${passed} checks passed`);
})().catch(e => { console.error('FAIL staff-usage:', e.message); process.exit(1); });
