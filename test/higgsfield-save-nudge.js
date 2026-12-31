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
  assert.ok(/withNudge\(text, await saveCheckNote\(name, rawArgs, text, member\)\)/.test(src) && /HF_SAVE_NUDGE/.test(src));
  // Piece 2: after a save, the END OF JOB CHECK names the places not yet saved today.
  const saved = n.savedPlaces([
    { tool: 'brain_change', ok: true, client: 'fixture-co', summary: 'x' },
    { tool: 'studio_action', ok: true, client: 'Fixture Co', summary: '[graphic_kit_save] s' },
    { tool: 'studio_profile_save', ok: false, client: 'Fixture Co', summary: 'failed' },
    { tool: 'brain_change', ok: true, client: 'Other Co', summary: 'x' },
  ], 'Fixture Co');
  assert.deepStrictEqual([...saved].sort(), ['brain', 'graphic']);
  const e = n.nudgeFor('studio_action', { action: 'tool_save', args: { client: 'Fixture Co', name: 'kit-x' } }, saved, true);
  assert.ok(/END OF JOB CHECK for Fixture Co/.test(e) && /Saved to video kit/.test(e) && /video profile \(studio_profile_save\)/.test(e) && /recap/.test(e) && !/graphic kit \(/.test(e) && !/brain \(/.test(e));
  assert.strictEqual(n.nudgeFor('studio_action', { action: 'tool_save', args: { client: 'Fixture Co' } }, saved, false), null, 'a refused save gets none');
  assert.ok(/everything has been saved/.test(n.endNudge('F', 'recap', new Set(['brain', 'profile', 'kit', 'graphic']))));
  assert.ok(/END OF JOB CHECK/.test(n.nudgeFor('studio_action', { action: 'frame_finish', args: { client: 'Fixture Co' } }, new Set(), true)), 'a finished job');
  assert.ok(/SAVE CHECK/.test(n.nudgeFor('client_brain', { client: 'Fixture Co' }, new Set(), true)));
  assert.ok(n.replyOk('Saved the shared tool') && !n.replyOk('Refused: x') && !n.replyOk('{"ok":false}') && n.replyOk('{"ok":true}'));

  // The Vault copy.
  const cp = await import(path.join(dir, 'savecopy.mjs'));
  const T = Date.UTC(2026, 11, 16, 9, 30);
  const kit = cp.copyPlan('studio_action', { action: 'tool_save', args: { client: 'Fixture Co', name: 'kit-x', what: 'w', use: 'u', bundle: 'KITTEXT' } }, 'Saved the shared tool "kit-x"', T);
  assert.strictEqual(kit.file, 'saves/video-kit-2026-12-16.md'); assert.ok(kit.body.includes('KITTEXT') && kit.body.includes('09:30 UTC'));
  const gk = cp.copyPlan('studio_action', { action: 'graphic_kit_save', args: { client_slug: 'fixture-co', kit: { fonts: ['A'] } } }, '{"ok":true,"client_slug":"fixture-co","version":3}', T);
  const gc = cp.copyPlan('studio_action', { action: 'graphic_kit_save', args: { client_slug: ' Fixture Co ', kit: { a: 1 } } }, '{"ok":true,"client_slug":"fixture-co","version":4}', T);
  assert.strictEqual(gc.client, 'fixture-co', 'the cleaned slug wins');
  assert.ok(gk.slug && gk.file === 'saves/graphic-kit-2026-12-16.md' && gk.body.includes('Version: 3') && gk.body.includes('"fonts"'));
  const pf = cp.copyPlan('studio_profile_save', { client: 'Fixture Co' }, 'Saved and read back: it matches.\n\nThis is what was sent:\n\n{"a":1}', T);
  assert.ok(pf.file === 'saves/video-profile-2026-12-16.md' && pf.body.includes('{"a":1}'));
  assert.strictEqual(cp.copyPlan('studio_profile_save', { client: 'F' }, 'Could not save', T), null);
  assert.strictEqual(cp.copyPlan('studio_action', { action: 'tool_save', args: { client: 'F', bundle: 'api_key = "abcdefghijklmnop1234"' } }, 'Saved the shared tool', T), null, 'keys are never copied');
  assert.strictEqual(cp.copyPlan('studio_action', { action: 'tool_save', args: { name: 'kit-x', bundle: 'b' } }, 'Saved the shared tool', T), null, 'no client, no copy');
  const calls = [];
  const deps = { vault: async (a, x) => { calls.push([a, x]); return '{"saved":true}'; }, resolve: async () => 'fixture-co' };
  assert.strictEqual(await cp.saveCopy(deps, pf), 'copied');
  assert.deepStrictEqual([calls[0][0], calls[0][1].client, calls[0][1].area, calls[0][1].name], ['vault_save', 'fixture-co', 'context', 'saves/video-profile-2026-12-16.md']);
  assert.strictEqual(await cp.saveCopy({ ...deps, enabled: false }, pf), 'off');
  assert.strictEqual(await cp.saveCopy({ ...deps, vault: async () => { throw new Error('x'); } }, pf), 'failed');
  assert.ok(/copyToVault\(name, rawArgs, member, passOf, text\)/.test(src) && /HF_VAULT_SAVE_COPY/.test(src));
  // Piece 3: clients with work but no save.
  const g = await import(path.join(dir, 'savegaps.mjs'));
  const sa = (client, action, ok = true, who = 'Pat') => ({ member_name: 'Pat', who, tool: 'studio_action', client, ok, summary: `[${action}] x` });
  const rows = [
    sa('Alpha Co', 'review_notes'), sa('Alpha Co', 'graphic_kit_save'),
    { member_name: 'Pat', tool: 'client_brain', client: 'Beta Co', ok: true, summary: null },
    sa('Gamma Co', 'review_notes'), { member_name: 'Pat', tool: 'brain_change', client: 'gamma-co', ok: true, summary: null },
    sa('Test Co', 'review_notes'),
    sa('Delta Co', 'vault_read'), sa('Eps Co', 'review_notes', false),
  ];
  // A client project's daily check only looks, so it is not work that owes a save.
  const looks = ['Daily check: Gamma Co', '[calendar_read] Daily check: Gamma Co', 'Daily check: Gamma Co [handbook: sop]']
    .map((summary) => ({ member_name: 'Pat', tool: 'client_brain', client: 'Gamma Co', ok: true, summary }));
  assert.strictEqual(g.saveGaps(looks).clients_with_work, 0);
  assert.strictEqual(g.saveGaps([{ ...looks[0], summary: 'captions, after the daily check: fine' }]).clients_with_work, 1);
  const r = g.saveGaps(rows, ['test co']);
  assert.deepStrictEqual(r.no_save.map((c) => c.client), ['Beta Co']);
  assert.deepStrictEqual(r.video_work_no_profile_save.map((c) => c.client).sort(), ['Alpha Co', 'Gamma Co']);
  assert.strictEqual(r.clients_with_work, 3);
  assert.deepStrictEqual(r.video_work_no_profile_save.find((c) => c.client === 'Gamma Co').saved, ['brain']);
  const r2 = g.saveGaps([
    { member_name: 'Fixture Bot', tool: 'studio_action', client: 'Bot Only Co', ok: true, summary: '[review_notes] x' },
    { member_name: 'Team', who: 'Fixture Bot', tool: 'studio_action', client: 'Bot Only Co', ok: true, summary: '[review_notes] x' },
    { member_name: 'Pat', tool: 'studio_profile', client: 'Older Co older notes', ok: true, summary: null },
    { member_name: 'Pat', tool: 'studio_profile_save', client: 'Older Co', ok: true, summary: null },
  ]);
  assert.deepStrictEqual([r2.clients_with_work, r2.no_save.length], [1, 0], 'bots are not work; "older notes" is the same client');
  const t = g.saveGaps([{ member_name: 'Pat', tool: 'studio_profile_save', client: 'Full Co', ok: false }, { member_name: 'Pat', tool: 'look_alert', client: 'Big Co', ok: true, summary: 'look getting big' }]);
  assert.deepStrictEqual(t.look_trouble.map((x) => x.client), ['Full Co', 'Big Co']);
  assert.strictEqual(t.clients_with_work, 0);
  const sa2 = await import(path.join(dir, 'studioaction.mjs'));
  const denied = await sa2.saveGapsRun({ allowed: async () => false, rows: async () => { throw new Error('read'); } }, {});
  assert.strictEqual(denied.ok, false);
  const ran = await sa2.saveGapsRun({ allowed: async () => true, rows: async (since) => { assert.ok(!isNaN(Date.parse(since))); return rows; } }, { hours: 500, skip: 'Test Co' });
  assert.strictEqual(ran.hours, 72); assert.strictEqual(ran.no_save.length, 1);
  console.log('higgsfield-save-nudge: ok');
})().catch((e) => { console.error(e); process.exit(1); });
