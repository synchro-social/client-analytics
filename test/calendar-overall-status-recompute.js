'use strict';
// A card save that carries an overall `status` must derive it from the parts,
// never send a value queued earlier: on 2026-11-30 a Set all to Posted was
// undone 1.6 s later by a second save holding the overall that the Production
// bridge had computed before the caption moved.
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'src/index/170-calendar-links-status.js.part'), 'utf8');
let passed = 0;
function ok(c, m) { if (!c) { console.error('FAIL ' + m); process.exit(1); } passed++; console.log('  ok  ' + m); }
const body = src.slice(src.indexOf('async function _calFlushCardSave('));
const guard = /else if \('status' in edits && !wasNewRow\) \{\s*ownView\.status = computeOverallStatus\(ownView\);\s*edits\.status = ownView\.status;\s*ownStatus\.status = ownView\.status;/;
ok(guard.test(body), 'a status-only bucket recomputes the overall from the parts before sending');
const i = body.indexOf("else if ('status' in edits && !wasNewRow)");
ok(i > body.indexOf('const ownView = ') && i < body.indexOf('let wirePost;'), 'the recompute sits before the payload is built');
console.log(`calendar-overall-status-recompute: ${passed} checks passed`);
// Reorder survives a later status change: the whole-card send leaves out order and date unless edited.
const strip = /for \(const k of \['order_index', 'scheduled_date', 'sample'\]\) \{\s*if \(!\(k in edits\)\) delete wirePost\[k\];/;
ok(strip.test(body), 'a whole-card send of an existing card drops order_index and scheduled_date it did not edit');
