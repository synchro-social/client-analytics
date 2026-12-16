#!/usr/bin/env node
// Automatic saving, piece 1 (savenudge.mjs): an answer about one client ends with a SAVE CHECK. Offline, fictional data.
'use strict';
const assert = require('assert');
const path = require('path');
const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');

(async () => {
  const n = await import(path.join(dir, 'savenudge.mjs'));
  const note = n.readNudge('Fixture Co');
  assert.ok(/SAVE CHECK for Fixture Co/.test(note) && /brain_change/.test(note) && /studio_profile_save/.test(note) && /tool_save/.test(note) && /graphic_kit_save/.test(note) && /vault_save/.test(note));
  assert.ok(note.length < 700, 'short');

  // Plain text gets it at the end; a JSON object keeps parsing and gets a field; a list is left alone.
  assert.strictEqual(n.withNudge('hello', note), 'hello\n\n' + note);
  const j = JSON.parse(n.withNudge('{"ok":true,"kit":{}}', note));
  assert.strictEqual(j.ok, true); assert.strictEqual(j.save_reminder, note);
  assert.strictEqual(n.withNudge('[1,2]', note), '[1,2]');
  assert.strictEqual(n.withNudge('{"a":1', note), '{"a":1');
  assert.strictEqual(n.withNudge('x', ''), 'x');
  assert.strictEqual(JSON.parse(n.withNudge('{"save_reminder":"mine"}', note)).save_reminder, 'mine', 'never overwritten');

  // Saves are places, not reads; answers with their own reminder are skipped.
  assert.strictEqual(n.placeOfCall('brain_change', ''), 'brain');
  assert.strictEqual(n.placeOfCall('studio_action', 'tool_save'), 'kit');
  assert.strictEqual(n.placeOfCall('studio_action', 'graphic_kit_save'), 'graphic');
  assert.strictEqual(n.placeOfCall('client_brain', ''), null);
  assert.ok(n.alreadyReminded('x SAVE AS YOU GO y') && n.alreadyReminded(note) && !n.alreadyReminded('plain'));

  // Source wiring: the note is added in callTool and can be switched off.
  const src = require('fs').readFileSync(path.join(dir, 'index.ts'), 'utf8');
  assert.ok(/withNudge\(text, saveCheckNote\(name, rawArgs, text\)\)/.test(src) && /HF_SAVE_NUDGE/.test(src));
  console.log('higgsfield-save-nudge: ok');
})().catch((e) => { console.error(e); process.exit(1); });
