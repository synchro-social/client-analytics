'use strict';
/* time-off-cover.js -- who covers for an account manager who is away (Sidney, 23 Dec 2026).
 *
 * Runs the shared server module (supabase/functions/_shared/time-off-cover.mjs) and the page's rule 7
 * (src/index/098-smm-clients.js.part) against invented people:
 *   - a cover counts on the days of that time off only, and only while the time off stays approved
 *   - the person who covers sees those clients in Messages, nobody else does, and nobody loses theirs
 *   - the page groups them per person, with the day it ends, and says who covers beside who runs a client
 *   - any failed read, or the column not added yet, means no covers and never an error
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');
const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
let failures = 0;
const ok = (c, m) => { if (c) console.log('  ok  ' + m); else { failures++; console.error('FAIL  ' + m); } };

const people = [
  { id: 'ana', name: 'Ana Fixture', email: 'ana@example.invalid', active: true },
  { id: 'maya', name: 'Maya Fixture', email: 'maya@example.invalid', active: true },
  { id: 'gone', name: 'Gone Fixture', email: '', active: false },
  { id: 'edit', name: 'Edit Fixture', email: '', active: true },
];
const managers = [
  { slug: 'mgr-ana', name: 'Ana', email: '', active: true, source_clients: ['Alpha Fixture', 'Beta Fixture'] },
  { slug: 'mgr-maya', name: 'Maya Fixture', email: '', active: true, source_clients: ['Gamma Fixture', 'Beta Fixture'] },
];
const leave = (over) => ({ status: 'approved', member_id: 'ana', cover_member_id: 'maya', start_date: '2031-05-12', end_date: '2031-05-14', ...over });

(async () => {
  const mod = await import(pathToFileURL(path.join(root, 'supabase/functions/_shared/time-off-cover.mjs')).href);
  const inbox = await import(pathToFileURL(path.join(root, 'supabase/functions/production-comments/inbox.mjs')).href);

  const on = (day, rows = [leave()]) => mod.coverGrants(rows, people, managers, day, day);
  ok(on('2031-05-12').length === 1 && on('2031-05-14').length === 1, 'the first and the last day count');
  ok(!on('2031-05-11').length && !on('2031-05-15').length, 'the day before and the day after do not');
  const grant = on('2031-05-13')[0];
  ok(JSON.stringify(grant) === JSON.stringify({ viewer_member_id: 'maya', viewer_name: 'Maya Fixture', manager_slug: 'mgr-ana', away_name: 'Ana Fixture', from: '2031-05-12', until: '2031-05-14' }),
    'the person away is found on the roster by first name when that is all it has');
  for (const [row, why] of [[{ status: 'cancelled' }, 'a cancelled leave'], [{ status: 'pending' }, 'a leave not approved'], [{ cover_member_id: null }, 'nobody chosen'],
    [{ cover_member_id: 'gone' }, 'someone who left'], [{ cover_member_id: 'ana' }, 'the person away'], [{ member_id: 'edit' }, 'a person who runs no clients']]) {
    ok(!on('2031-05-13', [leave(row)]).length, 'no cover for ' + why);
  }
  ok(mod.shiftDay('2031-12-31', 1) === '2032-01-01' && mod.shiftDay('2031-01-01', -1) === '2030-12-31', 'days step over a new year');
  ok(mod.coverToday(new Date('2031-05-13T03:00:00Z')) === '2031-05-12' && mod.coverToday(new Date('2031-05-13T07:00:00Z')) === '2031-05-13', "the day is the team's own, not the server's");

  // Reads: best effort.
  const client = answers => ({ from: table => { const a = answers[table]; const q = { then: (y, n) => Promise.resolve(a).then(y, n) };
    for (const m of ['select', 'eq', 'not', 'gte', 'lte', 'limit', 'in']) q[m] = () => q; return q; } });
  const good = { pto_requests: { data: [leave()], error: null }, team_members: { data: people, error: null } };
  ok((await mod.loadCoverGrants(client(good), managers, '2031-05-13', '2031-05-13')).length === 1, 'covers are read from the time off and the staff list');
  ok((await mod.loadCoverGrants(client({ ...good, pto_requests: { data: null, error: { code: '42703' } } }), managers, '2031-05-13', '2031-05-13')).length === 0, 'the column not there yet: no covers, no error');
  ok((await mod.loadCoverGrants(client({ ...good, team_members: { data: null, error: {} } }), managers, '2031-05-13', '2031-05-13')).length === 0, 'the staff list not readable: no covers, no error');
  ok((await mod.loadCoverGrants({ from() { throw new Error('down'); } }, managers, '2031-05-13', '2031-05-13')).length === 0, 'a read that throws: no covers, no error');

  // Messages: the same scope rule, with the cover as one more grant.
  const clients = ['alpha', 'beta', 'gamma', 'delta'].map(n => ({ slug: n + 'fixture', display_name: n[0].toUpperCase() + n.slice(1) + ' Fixture', active: true }));
  const scope = (id, name, role, grants) => { const s = inbox.inboxScope({ id, name, role }, managers, grants, clients); return s === 'all' ? s : [...s].sort().join(); };
  ok(scope('maya', 'Maya Fixture', 'smm', []) === 'betafixture,gammafixture', 'before: Maya reads her own clients');
  ok(scope('maya', 'Maya Fixture', 'smm', on('2031-05-13')) === 'alphafixture,betafixture,gammafixture', "while covering: Ana's too, and no one else's");
  ok(scope('ana', 'Ana Fixture', 'smm', on('2031-05-13')) === 'alphafixture,betafixture', 'Ana keeps her own');
  ok(scope('edit', 'Edit Fixture', 'editor', [{ ...grant, viewer_member_id: 'edit' }]) === '', 'a cover never opens Messages to an editor');

  // The page: rule 7.
  const src = read('src/index/098-smm-clients.js.part').split('\n').filter(l => !/^import /.test(l)).join('\n').split('\nexport {')[0];
  const box = { clientMap: {} };
  vm.createContext(box);
  vm.runInContext(src + '\nthis.api = { svCoverGroups, svWhoRuns };', box);
  const { svCoverGroups, svWhoRuns } = box.api;
  const next = { ...grant, from: '2031-05-15', until: '2031-05-16' };
  const plain = v => JSON.stringify(v);
  ok(plain(svCoverGroups([grant, next], managers, 'maya', '2031-05-13')) === plain([{ away: 'Ana', until: '2031-05-14', names: ['Alpha Fixture', 'Beta Fixture'] }]), 'one group per person away, with its last day and their clients');
  ok(!svCoverGroups([grant], managers, 'maya', '2031-05-15').length && !svCoverGroups([grant], managers, 'maya', '2031-05-11').length, 'a page left open overnight drops it, and does not show it early');
  ok(!svCoverGroups([grant], managers, 'ana', '2031-05-13').length && !svCoverGroups([grant], managers, '', '2031-05-13').length && !svCoverGroups(null, managers, 'maya', '2031-05-13').length, 'nobody else gets a group');
  ok(svWhoRuns('Alpha Fixture', managers, [grant], '2031-05-13') === 'Ana, Maya covers', 'search says who runs a client and who covers');
  ok(svWhoRuns('Alpha Fixture', managers, [grant], '2031-05-20') === 'Ana' && svWhoRuns('Delta Fixture', managers, [grant], '2031-05-13') === '', 'only the name on other days, nothing for a client nobody runs');

  // Wiring.
  const sql = read('supabase/migrations/20261224030000_time_off_cover.sql');
  ok(/^-- ef-auto-deploy: functions-cope-without-this$/m.test(sql) && !/\bgrant\b[^\n]*\bto\s+(anon|authenticated|public)/i.test(sql.replace(/^--.*$/gm, '')), 'the migration opens nothing to a browser and does not hold the functions');
  ok(/drop column if exists cover_member_id/.test(read('supabase/migrations/20261224030000_time_off_cover.ROLLBACK.sql')), 'and has its undo');
  ok(/loadCoverGrants\(supabase, managers\.data \|\| \[\], today, today\)/.test(read('supabase/functions/production-comments/index.ts')), 'Messages adds the covers of today only');
  ok(/\bcovers,\n/.test(read('supabase/functions/smm-weekly-reports/index.ts')), 'the roster answer carries the covers');

  if (failures) { console.error(`${failures} failed`); process.exit(1); }
  console.log('time-off-cover: PASS');
})().catch(e => { console.error(e); process.exit(1); });
