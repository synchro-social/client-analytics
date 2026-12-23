'use strict';
const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');
(async () => {
  const m = await import(pathToFileURL(path.join(__dirname, '..', 'supabase/functions/higgsfield-mcp/syncexplain.mjs')).href);
  const read = [];
  const deps = { read: async (p) => { read.push(p); return 'code of ' + p; }, store: async (t) => 'https://x/' + t.length };
  assert.strictEqual(await m.withScriptLinks('brain', 'G', deps), 'G');
  assert.strictEqual(read.length, 0);
  const out = await m.withScriptLinks('syncexplain', 'G', deps);
  assert.deepStrictEqual(read, ['team-skills/syncexplain/syncexplain.js', 'team-skills/syncexplain/slides-example.js']);
  assert.ok(out.startsWith('G\n\n') && out.includes('- syncexplain.js: https://x/') && out.includes('- slides-example.js: https://x/'));
  const down = await m.withScriptLinks('syncexplain', 'G', { ...deps, read: async () => { throw new Error('down'); } });
  assert.ok(down.startsWith('G') && down.includes('could not be fetched') && !down.includes('https://'));
  console.log('higgsfield-syncexplain ✅');
})().catch((e) => { console.error(e); process.exit(1); });
