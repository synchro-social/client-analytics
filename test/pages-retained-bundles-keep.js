'use strict';
// Which older bundles the Pages publish keeps (scripts/pages-retained-bundles.js, OPEN_REPAIRS 720).
// An open tab only ever fetches its own build's lazy areas after load (040 svArea); sv-full and the parts are written
// in only while a page loads, and index.html is served with max-age=600. So:
//   - the newest --full=N kept builds keep every bundle, sv-full included;
//   - older kept builds and the legacy set keep every bundle except sv-full;
//   - nothing that is not a content-hashed js/sv-* bundle is ever added.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { keepRetained } = require('../scripts/pages-retained-bundles');

const FULL = 'js/sv-full-0123456789ab.js';
const LAZY = 'js/sv-16-tiktok-0123456789ab.js';
const PART = 'js/sv-11-core-0123456789ab.js';
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };

for (const n of [10, 3, 0]) {
  for (let i = 0; i < 30; i++) {
    ok(keepRetained(FULL, i, n) === (i < n), `sv-full of kept build ${i} with --full=${n}: ${i < n ? 'kept' : 'dropped'}`);
    ok(keepRetained(LAZY, i, n) && keepRetained(PART, i, n), `lazy areas and parts of kept build ${i} always stay (--full=${n})`);
  }
  ok(!keepRetained(FULL, 'legacy', n), `the legacy set never keeps sv-full (--full=${n})`);
  ok(keepRetained(LAZY, 'legacy', n) && keepRetained(PART, 'legacy', n), `the legacy set keeps its lazy areas and parts (--full=${n})`);
}
for (const rel of ['index.html', 'js/split.json', 'js/sv-full.js', 'js/sv-full-XYZ.js', 'nav-icons/a.png']) {
  ok(!keepRetained(rel, 0, 10), `never added: ${rel}`);
}

// The script applies the rule on both paths (legacy and rebuilt builds), with the builds counted newest first.
const src = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'pages-retained-bundles.js'), 'utf8');
ok(/filter\(e => keepRetained\(e\.rel, 'legacy', 0\)\)/.test(src), 'the legacy set goes through keepRetained');
ok(/for \(const \[place, sha\] of commits\.entries\(\)\)/.test(src) && /keepRetained\(rel, place, fullBuilds\)/.test(src), 'each rebuilt build goes through keepRetained with its newest-first place');
ok(/const fullBuilds = fullArg \? Number\(fullArg\.split\('='\)\[1\]\) : 10;/.test(src), '--full defaults to 10');
ok(/out\.filter\(sha => sha !== headSha\)\.slice\(0, keep\)/.test(src), 'recentBuildCommits stays newest first (rev-list order), so place 0 is the newest kept build');

console.log(`pages-retained-bundles-keep: ${checks} checks passed`);
