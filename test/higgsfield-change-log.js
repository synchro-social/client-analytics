#!/usr/bin/env node
// SyncMate's change log (changelog.mjs): who is let in under which name, the hourly limits, and change_history.
// Offline; every name below is made up except the two personal-link owners' first names.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');

(async () => {
  const m = await import(path.join(dir, 'changelog.mjs'));
  const members = [
    { id: '1', name: 'Zoë Vale', active: true }, { id: '2', name: 'Sam Okoye', active: true }, { id: '3', name: 'Sam Lund', active: true },
    { id: '4', name: 'Gone Person', active: false }, { id: '5', name: 'Helper Bot', active: true }, { id: '6', name: 'Lee', active: true }, { id: '7', name: 'Lee Marsh', active: true },
  ];
  const team = (typed, extra) => m.matchPerson({ member: 'Team', teamLink: true, typed, members, ...extra });
  assert.deepStrictEqual(team('zoe'), { name: 'Zoë Vale', id: '1' }, 'accents and capitals do not matter');
  assert.strictEqual(team('Sam Lund').id, '3'); assert.ok(/full name/.test(team('Sam').error));
  assert.strictEqual(team('Lee').id, '6', 'an exact name wins');
  for (const bad of ['Gone', 'Nobody', 'Zo', 'Editors']) assert.ok(/not on SyncView's active team list/.test(team(bad).error), bad);
  assert.ok(/first name first/.test(team('').error) && /first name first/.test(team(undefined).error));
  for (const own of ['Sidney', 'KASPER', 'kasper x']) assert.ok(/personal SyncMate link/.test(team(own).error), own);
  for (const no of ['Sidney', 'Nobody']) assert.ok(/Do not run this change through another SyncMate connection/.test(team(no).error), no);
  assert.ok(/Bots/.test(team('Helper Bot').error)); assert.strictEqual(team('Helper Bot', { bots: true }).id, '5');
  assert.strictEqual(m.matchPerson({ member: 'Kasper', teamLink: false, typed: 'Zoe', members }).name, 'Kasper', 'a personal link names itself, whatever is typed');
  assert.ok(/Bots/.test(m.matchPerson({ member: 'Helper Bot', teamLink: false, members }).error));

  // Only a clear refusal surely changed nothing; everything else stays in the undo.
  for (const r of [null, { status: 0 }, { status: 408 }, { status: 502, json: {} }, { status: 200, json: { ok: true } }, { status: 409, json: { native_committed: true } }]) assert.ok(m.maybeLanded(r), JSON.stringify(r));
  for (const r of [{ status: 403, json: {} }, { status: 200, json: { ok: false, conflict: true } }]) assert.ok(!m.maybeLanded(r), JSON.stringify(r));

  // change_history: list, filters, one change with its undo call.
  const id = '11111111-2222-3333-4444-555555555555';
  const rows = [
    { id, created_at: '2026-12-21', person: 'Zoë Vale', link_name: 'Team', action: 'calendar_move', client: 'testclient', state: 'saved', lines: ['1. A: x -> y'], undo: { client: 'Test Client', moves: [{ id: 'a', date: 'unscheduled' }] } },
    { id: 'b', created_at: '2026-12-20', person: 'Sam Lund', link_name: 'Team', action: 'card_edit', client: 'testclient', state: 'failed', lines: [], undo: null },
  ];
  let ok = true; const asked = [];
  const deps = { allowed: async () => ok, findClient: async (q) => (q === 'test' ? { plan: { client_slug: 'testclient' } } : { choices: ['Test Client'] }), one: async (x) => rows.find((r) => r.id === x) || null, list: async (q) => { asked.push(q); return rows; } };
  const all = JSON.parse(await m.changeHistory(deps, {}));
  assert.ok(all.total === 2 && all.items[0].can_undo && !all.items[1].can_undo);
  assert.deepStrictEqual(JSON.parse(await m.changeHistory(deps, { person: 'zoe', client: 'test' })).items.map((i) => i.id), [id]);
  assert.strictEqual(asked[1].client, 'testclient');
  assert.ok(/Which client/.test(await m.changeHistory(deps, { client: 'zzz' })));
  const one = JSON.parse(await m.changeHistory(deps, { id }));
  assert.ok(one.undo.action === 'calendar_move' && one.undo.args.moves[0].date === 'unscheduled' && one.by === 'Zoë Vale');
  assert.ok(/No change with id/.test(await m.changeHistory(deps, { id: 'nope' })));
  ok = false; assert.ok(/^Not allowed/.test(await m.changeHistory(deps, {})));

  // Every action that changes a card or calendar goes through the log: the writers are only reached after openChange.
  for (const f of ['calendaredit.mjs', 'calendarplace.mjs', 'calendartrial.mjs', 'cardedit.mjs']) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    const open = src.indexOf('await openChange('), write = src.search(/await deps\.(write|post)\(/);
    assert.ok(open > 0 && write > open && src.includes('await closeChange('), f);
  }
  const mig = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '20261221230000_syncmate_changes.sql'), 'utf8');
  assert.ok(/ef-auto-deploy-applied-when/.test(mig) && !/functions-cope-without-this/.test(mig), 'the function waits for the table');
  assert.ok(/revoke all on table public\.syncmate_changes from public, anon, authenticated, service_role/.test(mig));
  console.log('higgsfield-change-log: ok');
})().catch((e) => { console.error(e); process.exit(1); });
