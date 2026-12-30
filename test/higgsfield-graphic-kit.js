'use strict';
/* Graphic kit studio actions (supabase/functions/higgsfield-mcp/graphickit.mjs). Offline, fictional data. */
const path = require('path');
let passed = 0; const failures = [];
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
(async () => {
  const K = await import(path.join(__dirname, '..', 'supabase/functions/higgsfield-mcp/graphickit.mjs'));
  const S = await import(path.join(__dirname, '..', 'supabase/functions/higgsfield-mcp/studioaction.mjs'));
  function world(o) {
    o = o || {};
    const kits = { ...(o.kits || {}) }; const vers = [...(o.vers || [])]; const st = { conflicts: o.conflicts || 0 };
    const deps = {
      current: async (s) => kits[s] || null,
      latest: async (s) => { const r = vers.filter((v) => v.client_slug === s).sort((a, b) => b.version - a.version)[0]; return r ? { version: r.version } : null; },
      versions: async (s, l) => vers.filter((v) => v.client_slug === s).sort((a, b) => b.version - a.version).slice(0, l).map((v) => ({ ...v, size: JSON.stringify(v.kit).length })),
      version: async (s, n) => vers.find((v) => v.client_slug === s && v.version === n) || null,
      insertVersion: async (row) => { if (st.conflicts > 0) { st.conflicts--; vers.push({ client_slug: row.client_slug, version: row.version, kit: { other: 1 }, created_at: 't' }); return { conflict: true }; }
        if (vers.some((v) => v.client_slug === row.client_slug && v.version === row.version)) return { conflict: true };
        vers.push({ ...row, created_at: '2026-12-09T00:00:00Z' }); return { ok: true }; },
      setCurrent: async (s, kit, by) => { kits[s] = { kit, updated_at: 'now', updated_by: by }; },
    };
    return { kits, vers, deps };
  }
  {
    const spell = world({ kits: { 'first-last': { kit: { font: 'Lora' } }, 'pat-doe': { kit: { a: 1 } }, patdoe: { kit: { a: 2 } } } });
    const deps = { ...spell.deps, stored: async () => Object.keys(spell.kits), roster: async () => [{ slug: 'sampleone', display_name: 'Dr. Sample One' }] };
    for (const typed of ['First Last', 'firstlast', 'first-last']) {
      const got = await K.graphicKit(deps, { client_slug: typed });
      ok(got.ok && got.client_slug === 'first-last' && got.kit.font === 'Lora', 'graphic_kit finds the kit for "' + typed + '"');
    }
    ok((await K.graphicKit(deps, { client: 'First Last' })).client_slug === 'first-last', 'a client name works in place of the slug');
    ok((await K.graphicKit(deps, { client_slug: 'patdoe' })).kit.a === 2, 'an exact saved spelling wins');
    const two = await K.graphicKit(deps, { client_slug: 'Pat Doe' });
    ok(!two.ok && /pat-doe/.test(two.error) && /patdoe/.test(two.error), 'two saved spellings are listed, not guessed');
    ok((await K.graphicKit(deps, { client_slug: 'Dr. Sample One' })).client_slug === 'sampleone', 'a new client typed by full name gets the roster slug');
    ok((await K.graphicKit(deps, { client_slug: '../x' })).ok === false, 'an odd slug is still refused');
  }
  const A = { client_slug: 'fixtureco', made_by: 'Pat' };
  let w = world();
  let r = await K.graphicKit(w.deps, { client_slug: 'fixtureco' });
  ok(r.ok && r.kit === null && r.version === null, 'a client with no kit answers null');
  ok((await K.graphicKit(w.deps, {})).ok === false && (await K.graphicKit(w.deps, { client_slug: '../x' })).ok === false, 'a missing or odd slug is refused');
  r = await K.graphicKitSave(w.deps, { ...A, kit: { font: 'Inter' }, note: 'first' });
  ok(r.ok && r.version === 1 && w.kits.fixtureco.kit.font === 'Inter' && w.kits.fixtureco.updated_by === 'Pat', 'first save is version 1 and live');
  r = await K.graphicKitSave(w.deps, { ...A, kit: { font: 'Lora', colour: 'red' } });
  ok(r.ok && r.version === 2 && w.vers.length === 2 && w.vers[0].kit.font === 'Inter', 'second save is version 2 and keeps version 1');
  r = await K.graphicKit(w.deps, { client_slug: 'fixtureco' });
  ok(r.version === 2 && r.kit.font === 'Lora', 'graphic_kit returns the current kit and version');
  r = await K.graphicKit(w.deps, { client_slug: 'fixtureco', version: 1 });
  ok(r.version === 1 && r.kit.font === 'Inter', 'an old version can be read');
  ok((await K.graphicKit(w.deps, { client_slug: 'fixtureco', version: 9 })).ok === false, 'a missing version is refused');
  r = await K.graphicKitHistory(w.deps, { client_slug: 'fixtureco' });
  ok(r.current_version === 2 && r.versions[0].version === 2 && r.versions[1].note === 'first' && !('kit' in r.versions[0]), 'history is newest first, without the kit body');
  r = await K.graphicKitUndo(w.deps, { ...A, to_version: 1, made_by: 'Sam' });
  ok(r.ok && r.version === 3 && r.restored_version === 1 && w.kits.fixtureco.kit.font === 'Inter' && w.vers.length === 3 && /Undo: back to version 1/.test(w.vers[2].note) && w.vers[2].made_by === 'Sam', 'undo saves the old version again as the newest and deletes nothing');
  r = await K.graphicKitUndo(w.deps, { ...A, to_version: 2 });
  ok(r.ok && r.version === 4 && w.kits.fixtureco.kit.font === 'Lora', 'an undo can be undone');
  ok((await K.graphicKitUndo(w.deps, { ...A, to_version: 99 })).ok === false && (await K.graphicKitUndo(w.deps, A)).ok === false, 'undo needs a real version');
  const n = w.vers.length;
  ok((await K.graphicKitSave(w.deps, { client_slug: 'fixtureco', kit: { a: 1 } })).ok === false && (await K.graphicKitUndo(w.deps, { client_slug: 'fixtureco', to_version: 1 })).ok === false && w.vers.length === n, 'no name, no save (nothing written)');
  ok((await K.graphicKitSave(w.deps, { client_slug: 'fixtureco', who: 'Lee', kit: { a: 1 } })).ok, 'who works as the name too');
  for (const bad of [null, [], 'text', {}, '{bad']) { const m = w.vers.length; ok((await K.graphicKitSave(w.deps, { ...A, kit: bad })).ok === false && w.vers.length === m, 'a kit that is not a non-empty object is refused: ' + JSON.stringify(bad)); }
  ok((await K.graphicKitSave(w.deps, { ...A, kit: '{"x":1}' })).ok, 'kit sent as JSON text is accepted');
  ok((await K.graphicKitSave(w.deps, { ...A, kit: { big: 'x'.repeat(K.MAX_KIT_CHARS) } })).ok === false, 'an oversize kit is refused');
  // kit that predates versions becomes version 1 first
  w = world({ kits: { oldco: { kit: { font: 'Old' }, updated_at: 't', updated_by: 'Ann' } } });
  r = await K.graphicKit(w.deps, { client_slug: 'oldco' });
  ok(r.kit.font === 'Old' && r.version === 0, 'a kit without versions reads as version 0');
  r = await K.graphicKitSave(w.deps, { client_slug: 'oldco', made_by: 'Pat', kit: { font: 'New' } });
  ok(r.version === 2 && w.vers[0].kit.font === 'Old' && w.vers[0].made_by === 'Ann', 'its old content is kept as version 1 before the new save');
  // two saves at once
  w = world({ conflicts: 1 });
  r = await K.graphicKitSave(w.deps, { ...A, kit: { a: 1 } });
  ok(r.ok && r.version === 2 && w.vers.some((v) => v.kit.other === 1), 'a clash on the version number retries with the next one and overwrites nothing');
  w = world({ conflicts: 9 });
  r = await K.graphicKitSave(w.deps, { ...A, kit: { a: 1 } });
  ok(r.ok === false && !w.kits.fixtureco, 'endless clashes end in a refusal, not a half save');
  // tables not set up
  const gone = { current: async () => ({ missing: true }), latest: async () => ({ missing: true }), versions: async () => { throw { missing: true }; }, version: async () => ({ missing: true }), insertVersion: async () => ({ missing: true }), setCurrent: async () => ({ missing: true }) };
  r = await K.graphicKitSave(gone, { ...A, kit: { a: 1 } });
  ok(r.ok === false && /not switched on/.test(r.error), 'without the table it says so and saves nothing');
  ok((await K.graphicKitHistory(gone, { client_slug: 'x' })).ok === false, 'history without the table says so');
  // through studio_action
  const txt = await S.studioAction({ graphicKit: () => world().deps }, 'graphic_kit_save', { client_slug: 'fixtureco', made_by: 'Pat', kit: { a: 1 } });
  ok(typeof txt === 'string' && JSON.parse(txt).version === 1, 'studio_action answers JSON text');
  const list = await S.studioAction({}, 'nope', {});
  ok(['graphic_kit', 'graphic_kit_save', 'graphic_kit_history', 'graphic_kit_undo'].every((a) => list.includes('- ' + a + ':')), 'the four actions are in the action list');
  ok(S.TOOL_DESCRIPTION.includes('graphic_kit_undo'), 'and in the tool description, so nobody refreshes the tool list');
  if (failures.length) { console.error(failures.length + ' failed'); process.exit(1); }
  console.log(passed + ' passed');
})();
