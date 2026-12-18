#!/usr/bin/env node
// calendaridentity.mjs: who a calendar write is saved as. Offline; every name and key below is made up.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');

(async () => {
  const { writerIdentity } = await import(path.join(dir, 'calendaridentity.mjs'));
  const base = { member: 'Pat', teamLink: false, setting: { Pat: 'Pat Roster' }, smmKey: 'smm-k', adminKey: 'admin-k' };
  const dflt = { key: 'smm-k', role: 'smm', rosterName: null };
  assert.deepStrictEqual(writerIdentity(base), { key: 'admin-k', role: 'admin', rosterName: 'Pat Roster' });
  assert.deepStrictEqual(writerIdentity({ ...base, setting: '{"Pat":"Pat Roster"}' }), { key: 'admin-k', role: 'admin', rosterName: 'Pat Roster' });
  assert.deepStrictEqual(writerIdentity({ ...base, member: 'Sam' }), dflt, 'a member not listed keeps today\'s identity');
  assert.deepStrictEqual(writerIdentity({ ...base, member: 'pat' }), dflt, 'exact name only');
  assert.deepStrictEqual(writerIdentity({ ...base, teamLink: true }), dflt, 'never for the team link');
  assert.deepStrictEqual(writerIdentity({ ...base, member: '' }), dflt);
  for (const bad of [null, undefined, '', 'not json', [], 7, {}, { Pat: '' }, { Pat: 5 }, { Pat: '  ' }]) {
    assert.deepStrictEqual(writerIdentity({ ...base, setting: bad }), dflt, 'bad setting ' + JSON.stringify(bad));
  }
  assert.deepStrictEqual(writerIdentity({ ...base, adminKey: '' }), dflt, 'no admin key means the default');
  assert.deepStrictEqual(writerIdentity({ ...base, member: 'constructor', setting: {} }), dflt, 'no inherited keys');
  assert.deepStrictEqual(writerIdentity({ ...base, member: '__proto__', setting: {} }), dflt);

  // The four writers use it (the trial bot's new cut too); review_decide does not.
  const src = fs.readFileSync(path.join(dir, 'index.ts'), 'utf8');
  assert.strictEqual((src.match(/await calendarWriter\(member, teamLink, roleKey\)/g) || []).length, 4);
  assert.strictEqual((src.match(/"x-syncview-key": who\.key/g) || []).length, 4);
  const rd = src.slice(src.indexOf('function reviewDecideDeps'));
  assert.ok(!/calendarWriter|who\.key/.test(rd.slice(0, rd.indexOf('\nfunction ', 10) > 0 ? rd.indexOf('\nfunction ', 10) : rd.length)), 'review_decide stays on the SMM key');
  console.log('higgsfield-calendar-identity: ok');
})().catch((e) => { console.error(e); process.exit(1); });
