// Looks that learn by themselves (lookauto.mjs): what counts, what never does, and undo.
const assert = require('assert');
const path = require('path');
(async () => {
  const L = await import(path.join(__dirname, '../supabase/functions/higgsfield-mcp/lookauto.mjs'));
  assert.deepStrictEqual(L.asLines({ captions: { draw: { size: 50 } }, 'captions draw font': 'x' }), { 'captions draw size': 50, 'captions draw font': 'x' });
  let state = null; let settings = { size: 50 }; const approved = new Set();
  const deps = {
    by: 'Fixture', profile: async () => ({ slug: 'fixture', name: 'Fixture', settings }),
    load: async () => state, save: async (_s, v) => { state = v; },
    approved: async () => approved,
    file: async (_c, s) => { for (const [k, v] of Object.entries(s)) { if (v === null) delete settings[k]; else settings[k] = v; } return true; },
  };
  const send = (card, s, more) => L.noteLooks(deps, 'Fixture', { settings: s, video: card, card, ...more }, 'Fixture');
  await send('a', { size: 60, 'never zoom': true, list: [1] });
  assert.deepStrictEqual(state.entries.a.settings, { size: 60 });
  await send('b', { size: 60 });
  assert.strictEqual(settings.size, 50, 'not approved yet');
  approved.add('a'); await L.learnLooks(deps, 'Fixture');
  assert.strictEqual(settings.size, 50, 'one approved video is not enough');
  await send('t', { size: 60 }, { count: false }); approved.add('t');
  await send('c', {}); approved.add('b'); approved.add('c');
  await L.learnLooks(deps, 'Fixture');
  assert.strictEqual(settings.size, 50, 'the newest approved video has the old value again');
  await send('c', { size: 60 });
  assert.strictEqual(settings.size, 60, 'newest two approved agree');
  const undone = await L.lookLearned(deps, { client: 'Fixture', undo: state.applied[0].id }, 'Fixture');
  assert.ok(undone.startsWith('Undone')); assert.strictEqual(settings.size, 50);
  await L.learnLooks(deps, 'Fixture');
  assert.strictEqual(settings.size, 50, 'never learned again after an undo');
  state = null; await send('d', { size: 70 }); await send('e', { size: 70 });
  settings.size = 55; approved.add('d'); approved.add('e'); await L.learnLooks(deps, 'Fixture');
  assert.strictEqual(settings.size, 55, 'a value a person saved later wins');
  // The record is kept before the look changes: a write that cannot be confirmed still has an undo.
  settings = { size: 55 }; state = null; await send('f', { size: 80 }); await send('g', { size: 80 });
  approved.add('f'); approved.add('g');
  const file = deps.file; deps.file = async (c, s) => { await file(c, s); return false; };
  await L.learnLooks(deps, 'Fixture'); deps.file = file;
  assert.strictEqual(settings.size, 80);
  assert.ok((await L.lookLearned(deps, { client: 'Fixture', undo: state.applied[0].id }, 'Fixture')).startsWith('Undone'));
  console.log('PASS higgsfield-look-auto');
})().catch((e) => { console.error(e); process.exit(1); });
