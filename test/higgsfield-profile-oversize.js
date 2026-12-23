'use strict';
const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');
(async () => {
  const m = await import(pathToFileURL(path.join(__dirname, '..', 'supabase/functions/higgsfield-mcp/profile.mjs')).href);
  const long = 'x'.repeat(1503);
  const r = m.trimOversize({ music: long, handle: '@a', settings: { 'captions y': 1, note: long }, hook_style: { font: 'A', box: long } });
  assert.deepStrictEqual(r.profile, { handle: '@a', settings: { 'captions y': 1 } });
  assert.strictEqual(r.skipped.length, 3);
  assert.ok(r.skipped[0].includes('music is 3 characters over'));
  assert.deepStrictEqual(m.profileProblems(r.profile), []);
  assert.strictEqual(m.trimOversize({ handle: '@a' }), null);
  assert.strictEqual(m.trimOversize({ music: long }), null);
  // One-video notes: only a numbered video name with nothing lasting in it; anything unclear stays a rule.
  const o = m.oneVideoNotes({ notes: ['a'], video9_lessons: 'old' }, { video6_lessons: 'crop 1.0x', video7_rule: 'always 1.0x', video9_lessons: 'x', batch2: 'y' }, '2026-01-02');
  assert.deepStrictEqual(o.names, ['video6_lessons']);
  assert.deepStrictEqual(o.change.notes, ['a', '2026-01-02 video6_lessons: crop 1.0x']);
  const fresh = m.oneVideoNotes({}, { video6_lessons: 'crop' }, '2026-01-02').change;
  assert.strictEqual(fresh.notes, '2026-01-02 video6_lessons: crop');
  assert.deepStrictEqual(m.profileProblems(fresh), []);
  assert.ok('video7_rule' in o.change && 'video9_lessons' in o.change && 'batch2' in o.change);
  // Look fields over the aim are saved, not refused; only past the hard limit.
  const heavy = Object.fromEntries(['subtitles', 'music', 'camera', 'hook_style', 'avoid', 'rules', 'notes_x', 'preferred_style', 'thumbnail', 'fonts', 'colours', 'cta_style'].map((k) => [k, 'h'.repeat(1400)]));
  assert.strictEqual(m.splitProfileForCap(heavy, null).ok, true);
  // A capped read names what it left out and says how to get it.
  const block = m.movedRulesBlock({ entries: Array.from({ length: 30 }, (_, i) => ({ field: 'r' + i, note: 'z'.repeat(1000), rule: true })) });
  assert.ok(block.startsWith('NOT ALL RULES ARE SHOWN') && block.includes('older notes') && block.includes('r0') && block.includes('BEFORE EDITING'));
  assert.ok(block.length < m.MOVED_READ_MAX + 2000);
  assert.ok(m.lookAlert({ a: 'x'.repeat(16000) }, null).includes('getting big'));
  assert.strictEqual(m.lookAlert({ a: 'x' }, null), '');
  console.log('higgsfield-profile-oversize ✅');
})().catch((e) => { console.error(e); process.exit(1); });
