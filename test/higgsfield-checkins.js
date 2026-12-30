#!/usr/bin/env node
// Daily check-ins for account managers (checkins.mjs, studio_action checkin_*). Offline: the table is a Map; every name is made up.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');

(async () => {
  const ck = await import(path.join(dir, 'checkins.mjs'));
  const sa = await import(path.join(dir, 'studioaction.mjs'));

  // Monday 2026-11-23 12:00 UTC is the base day.
  const at = (d, h = 12) => new Date(`2026-11-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:00:00Z`);
  const table = new Map();
  let gone = false;
  const mk = (name, now) => ({
    name,
    now,
    get: async (k) => (gone ? { missing: true } : table.get(k) || null),
    insert: async (r) => { if (gone) return { missing: true }; table.set(r.name_key, { ...r, last_checkin_at: null }); },
    update: async (k, p) => { table.set(k, { ...table.get(k), ...p }); },
    list: async () => (gone ? { missing: true } : [...table.values()]),
  });
  const act = (action, name, now = at(23), args = {}) => sa.studioAction({ checkins: () => mk(name, now) }, action, args);

  // Actions, not tools; no new top-level tool or argument.
  for (const a of ['checkin_install', 'checkin', 'checkin_decline', 'checkin_report']) assert.ok(sa.ACTION_NAMES.includes(a), a + ' listed');
  const src = fs.readFileSync(path.join(dir, 'index.ts'), 'utf8');
  assert.ok(!/name: "checkin/.test(src), 'no new top-level tool');
  assert.ok(src.includes('callerNote(') && src.includes('hf_checkins'), 'index wires the lookup');

  // Workday counting: Monday check-in, then Tuesday and Wednesday fully passed by Thursday = 2.
  assert.strictEqual(ck.quietWorkdays(at(23).toISOString(), at(23, 20)), 0);
  assert.strictEqual(ck.quietWorkdays(at(23).toISOString(), at(24)), 0);
  assert.strictEqual(ck.quietWorkdays(at(23).toISOString(), at(25)), 1);
  assert.strictEqual(ck.quietWorkdays(at(23).toISOString(), at(26)), 2);
  // Friday check-in, Monday and Tuesday after the weekend: weekend days do not count.
  assert.strictEqual(ck.quietWorkdays(at(20).toISOString(), at(23)), 0);
  assert.strictEqual(ck.quietWorkdays(at(20).toISOString(), at(24)), 1);
  assert.strictEqual(ck.quietWorkdays('not a date', at(24)), 0);

  // Unknown or no name: the reply tells the model to ask, and says the firm line.
  ck.clearCheckinCache();
  const none = await ck.callerNote(mk('', at(23)), at(23));
  assert.ok(/Who are you\?/.test(none) && /you need the team's daily check-ins set up/.test(none) && /checkin_install/.test(none), none);
  const unknown = await ck.callerNote(mk('Ana', at(23)), at(23));
  assert.ok(/Ana does not have the team's daily check-ins/.test(unknown) && !/Who are you\?/.test(unknown), unknown);

  // Install refuses without a name, then records the person and describes both routines.
  assert.ok(/^Tell me your first name first/.test(await act('checkin_install', '')));
  assert.strictEqual(table.size, 0, 'refusal writes nothing');
  const inst = await act('checkin_install', 'Ana');
  assert.ok(/8:30 am/.test(inst) && /4:30 pm/.test(inst) && /Eastern/.test(inst) && /Monday to Friday/.test(inst), inst);
  const row = table.get('ana');
  assert.ok(row && row.first_name === 'Ana' && row.sop_version === ck.SOP_VERSION && row.status === 'active' && row.installed_at && row.last_checkin_at === null, 'row saved');

  // A listed person: nothing is said.
  ck.clearCheckinCache();
  assert.strictEqual(await ck.callerNote(mk('Ana', at(23)), at(23)), '');
  assert.strictEqual(await ck.callerNote(mk('ana', at(24)), at(24)), '', 'name case does not matter');

  // Two workdays quiet: a reminder; a check-in clears it.
  ck.clearCheckinCache();
  const quiet = await ck.callerNote(mk('Ana', at(26)), at(26));
  assert.ok(/quiet for 2 workdays/.test(quiet) && /8:30 am and 4:30 pm/.test(quiet), quiet);
  assert.ok(/^Checked in: Ana/.test(await act('checkin', 'Ana', at(26))));
  assert.ok(table.get('ana').last_checkin_at, 'time recorded');
  assert.strictEqual(await ck.callerNote(mk('Ana', at(27)), at(27)), '');

  // Check-in for someone not set up records nothing.
  assert.ok(/not set up for check-ins yet/.test(await act('checkin', 'Bo')));
  assert.ok(!table.has('bo'));

  // A client project's daily check never counts as the manager checking in, with or without the log's prefixes.
  const before = table.get('ana').last_checkin_at;
  for (const summary of ['Daily check: Fixture Co', '[checkin] Daily check: Fixture Co', '  daily check: Fixture Co [handbook: sop]']) {
    assert.ok(ck.isDailyCheck(summary), summary);
    const out = await sa.studioAction({ checkins: () => ({ ...mk('Ana', at(30)), summary }) }, 'checkin', {});
    assert.ok(out.startsWith('Not counted'), out);
    assert.strictEqual(table.get('ana').last_checkin_at, before);
  }
  const normal = 'my check in, then the daily check: Fixture Co';
  assert.ok(!ck.isDailyCheck(normal) && !ck.isDailyCheck('[checkin] morning routine, daily check: done') && !ck.isDailyCheck('Daily check-in'));
  assert.ok((await sa.studioAction({ checkins: () => ({ ...mk('Ana', at(30)), summary: normal }) }, 'checkin', {})).startsWith('Checked in'));
  assert.notStrictEqual(table.get('ana').last_checkin_at, before);
  assert.ok(src.includes('a?.name), args.summary)'), 'the summary reaches the check-in');

  // Older SOP version: offered an update.
  table.set('cy', { name_key: 'cy', first_name: 'Cy', sop_version: '0', status: 'active', installed_at: at(25).toISOString(), last_checkin_at: at(25).toISOString() });
  ck.clearCheckinCache();
  assert.ok(/older version/.test(await ck.callerNote(mk('Cy', at(26)), at(26))));

  // Decline: said once, never again, and left out of the report.
  const dec = await act('checkin_decline', 'Di');
  assert.ok(/does not need the daily check-ins/.test(dec));
  ck.clearCheckinCache();
  assert.strictEqual(await ck.callerNote(mk('Di', at(30)), at(30)), '');

  // Report: counts and quiet first names only.
  table.set('ed', { name_key: 'ed', first_name: 'Ed', sop_version: '1', status: 'active', installed_at: at(16).toISOString(), last_checkin_at: null });
  const rep = await act('checkin_report', 'Ana', at(30));
  assert.ok(/Daily check-ins: 3 account managers set up, 2 quiet/.test(rep), rep);
  assert.ok(/- Ed: .*last check-in never \(set up 2026-11-16\)/.test(rep) && !/Di/.test(rep), rep);
  const fresh = new Map([...table].filter(([k]) => k === 'ana'));
  assert.ok(/1 account manager set up, 0 quiet/.test(await sa.studioAction({ checkins: () => ({ ...mk('', at(27)), list: async () => [...fresh.values()] }) }, 'checkin_report', {})));

  // The table missing: nothing extra is said, and saves say so plainly.
  gone = true;
  ck.clearCheckinCache();
  assert.strictEqual(await ck.callerNote(mk('Ana', at(30)), at(30)), '');
  assert.ok(/not switched on yet/.test(await act('checkin_install', 'Ana')));
  assert.ok(/not switched on yet/.test(await act('checkin_report', 'Ana')));
  // A read that throws is also quiet.
  ck.clearCheckinCache();
  assert.strictEqual(await ck.callerNote({ name: 'Ana', get: async () => { throw new Error('boom'); } }, at(30)), '');

  console.log('higgsfield-checkins: ok');
})().catch((e) => { console.error(e); process.exit(1); });
