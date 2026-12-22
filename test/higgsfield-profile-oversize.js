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
  console.log('higgsfield-profile-oversize ✅');
})().catch((e) => { console.error(e); process.exit(1); });
