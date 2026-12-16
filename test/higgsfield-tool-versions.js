#!/usr/bin/env node
// Shared tool version history (sharedtools.mjs): every tool_save is kept as a version, tool_history lists them,
// tool_undo saves an old one again as the newest. Offline, the tables are Maps; every name is made up.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');

(async () => {
  const st = await import(path.join(dir, 'sharedtools.mjs'));
  const sa = await import(path.join(dir, 'studioaction.mjs'));
  const who = await import(path.join(dir, 'who.mjs'));

  function world(o) {
    o = o || {};
    const table = new Map(Object.entries(o.rows || {}));
    const vers = [...(o.vers || [])];
    const state = { conflicts: o.conflicts || 0, missing: !!o.missing };
    const gone = () => { if (state.missing) throw { missing: true }; };
    const depsFor = (author) => () => ({
      author,
      get: async (n) => table.get(n) || null,
      insert: async (r) => { table.set(r.name, { ...r, status: 'new', created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z' }); },
      update: async (n, patch) => { table.set(n, { ...table.get(n), ...patch }); },
      list: async () => [...table.values()],
      latestVersion: async (n) => { gone(); const r = vers.filter((v) => v.name === n).sort((a, b) => b.version - a.version)[0]; return r ? { version: r.version } : null; },
      insertVersion: async (row) => {
        gone();
        if (state.conflicts > 0) { state.conflicts--; vers.push({ name: row.name, version: row.version, bundle: 'other', what: 'w', use: 'u', created_at: 't' }); return { conflict: true }; }
        if (vers.some((v) => v.name === row.name && v.version === row.version)) return { conflict: true };
        vers.push({ ...row, created_at: row.created_at || '2026-12-11T00:00:00Z' }); return { ok: true };
      },
      versions: async (n, l) => { gone(); return vers.filter((v) => v.name === n).sort((a, b) => b.version - a.version).slice(0, l).map((v) => ({ ...v, size: v.bundle.length })); },
      version: async (n, k) => { gone(); return vers.find((v) => v.name === n && v.version === k) || null; },
    });
    const run = (author, action, args) => sa.studioAction({ tools: depsFor(author) }, action, args);
    return { table, vers, run, state };
  }
  const good = { name: 'kit-example', what: 'Example kit', use: 'Run before editing', client: 'Example Co', bundle: 'v-one' };

  // A teammate may update a kit (kit-...): the version is kept, the kit's client stays when the save names none, and with
  // no way to keep the version the save is refused and nothing changes.
  {
    const t = world();
    await t.run('Ana', 'tool_save', good);
    const up = await t.run('Bo', 'tool_save', { name: 'kit-example', what: 'w2', use: 'u2', bundle: 'v-bo' });
    assert.ok(/^Updated/.test(up) && /Saved as version 2/.test(up), up);
    assert.strictEqual(t.table.get('kit-example').client, 'Example Co', 'the client is kept');
    assert.strictEqual(t.vers.find((v) => v.version === 2).made_by, 'Bo');
    const off = world({ rows: { 'kit-example': { name: 'kit-example', what: 'w', use: 'u', client: 'Example Co', bundle: 'v-one', member: 'Ana' } }, missing: true });
    const no = await off.run('Bo', 'tool_save', good);
    assert.ok(/^Refused: .*could not be undone/.test(no), no);
    assert.strictEqual(off.table.get('kit-example').bundle, 'v-one', 'nothing changed');
  }

  // Listed as actions, not as tools.
  for (const a of ['tool_history', 'tool_undo']) assert.ok(sa.ACTION_NAMES.includes(a), a + ' listed');
  assert.ok(!/name: "tool_(history|undo)"/.test(fs.readFileSync(path.join(dir, 'index.ts'), 'utf8')), 'no new top-level tool');

  // Every save is a version; the old text survives a second save.
  let w = world();
  let r = await w.run('Ana', 'tool_save', good);
  assert.ok(/^Saved the shared tool/.test(r) && /Saved as version 1/.test(r), r);
  r = await w.run('Ana', 'tool_save', { ...good, bundle: 'v-two' });
  assert.ok(/^Updated/.test(r) && /Saved as version 2/.test(r), r);
  assert.strictEqual(w.table.get('kit-example').bundle, 'v-two');
  assert.deepStrictEqual(w.vers.map((v) => [v.version, v.bundle]), [[1, 'v-one'], [2, 'v-two']], 'both versions kept');

  // History: newest first, no bundle text.
  const h = await w.run('Bo', 'tool_history', { name: 'Kit Example' });
  assert.ok(/version 2 is live/.test(h) && h.indexOf('version 2 |') < h.indexOf('version 1 |') && !/v-one|v-two/.test(h), h);
  assert.ok(/^No saved versions/.test(await w.run('Bo', 'tool_history', { name: 'nope' })));
  assert.ok(/^Give name/.test(await w.run('Bo', 'tool_history', {})));

  // Undo saves the old version again as the newest; nothing is deleted.
  r = await w.run('Ana', 'tool_undo', { name: 'kit-example', to_version: 1 });
  assert.ok(/Version 1 of "kit-example" is live again, saved as version 3/.test(r), r);
  assert.strictEqual(w.table.get('kit-example').bundle, 'v-one');
  assert.strictEqual(w.vers.length, 3);
  assert.ok(/Undo: back to version 1/.test(w.vers[2].note) && w.vers[2].made_by === 'Ana');
  assert.strictEqual(w.vers[1].bundle, 'v-two', 'the overwritten text is still there');
  r = await w.run('Ana', 'tool_undo', { name: 'kit-example', to_version: 2 });
  assert.ok(/saved as version 4/.test(r) && w.table.get('kit-example').bundle === 'v-two', 'an undo can be undone');

  // Undo refusals count as failures in the activity log, and change nothing.
  const n = w.vers.length;
  for (const bad of [
    await w.run('Ana', 'tool_undo', { name: 'kit-example', to_version: 99 }),
    await w.run('Ana', 'tool_undo', { name: 'kit-example' }),
    await w.run('Ana', 'tool_undo', { name: 'nope', to_version: 1 }),
    await w.run('Ana', 'tool_undo', {}),
  ]) assert.strictEqual(who.outcomeOf('studio_action', bad).ok, false, bad.slice(0, 50));
  assert.strictEqual(w.vers.length, n);
  assert.strictEqual(who.whoRefusal('Team', 'studio_action', '', { action: 'tool_undo' }), who.WHO_REQUIRED_REPLY, 'the team link must name who undoes');
  assert.strictEqual(who.whoRefusal('Team', 'studio_action', 'Cam', { action: 'tool_undo' }), '');

  // A tool saved before versions: its old text becomes version 1 first.
  w = world({ rows: { 'kit-old': { name: 'kit-old', what: 'w', use: 'u', client: null, bundle: 'old-text', member: 'Ana', status: 'new', created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-02T00:00:00Z' } } });
  r = await w.run('Ana', 'tool_save', { name: 'kit-old', what: 'w', use: 'u', bundle: 'new-text' });
  assert.ok(/Saved as version 2/.test(r) && w.vers[0].bundle === 'old-text' && w.vers[0].made_by === 'Ana' && w.vers[0].created_at === '2026-10-02T00:00:00Z', r);

  // Two saves at once: the clash retries with the next number and overwrites nothing.
  w = world({ conflicts: 1 });
  r = await w.run('Ana', 'tool_save', good);
  assert.ok(/Saved as version 2/.test(r) && w.vers.some((v) => v.bundle === 'other'), r);

  // Version table not set up: the save still works as before, history says so.
  w = world({ missing: true });
  r = await w.run('Ana', 'tool_save', good);
  assert.ok(/^Saved the shared tool/.test(r) && !/version/.test(r) && w.table.has('kit-example'), r);
  assert.ok(/not switched on/.test(await w.run('Ana', 'tool_history', { name: 'kit-example' })));
  assert.ok(/not switched on/.test(await w.run('Ana', 'tool_undo', { name: 'kit-example', to_version: 1 })));

  // Deps without any version support at all (the old shape) still save.
  const plain = new Map();
  const old = await sa.studioAction({ tools: () => ({ author: 'Ana', get: async (k) => plain.get(k) || null, insert: async (x) => { plain.set(x.name, x); }, update: async () => {}, list: async () => [] }) }, 'tool_save', good);
  assert.ok(/^Saved the shared tool/.test(old));

  // The migration is additive, service role only, and the function copes without it.
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '20261211070000_hf_tool_versions.sql'), 'utf8');
  assert.ok(/functions-cope-without-this/.test(sql) && /ef-auto-deploy-applied-when: select to_regclass\('public\.hf_tool_versions'\)/.test(sql));
  assert.ok(/enable row level security/.test(sql) && /grant select, insert on public\.hf_tool_versions to service_role/.test(sql) && !/grant[^;]*(update|delete)/i.test(sql));
  assert.ok(/from public\.hf_tools/.test(sql) && /where not exists/.test(sql), 'backfills version 1 once');

  console.log('higgsfield-tool-versions: all passed');
})().catch((e) => { console.error(e); process.exit(1); });
