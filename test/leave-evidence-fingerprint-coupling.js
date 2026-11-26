'use strict';
/*
 * The leave-lifecycle evidence packet is fingerprinted by TOKEN MATCH, and a
 * CSS class name is a token.
 *
 * qa/pto-lifecycle/run.js hashes only the lines of index.html that match
 * PTO_SOURCE_TOKEN, on the stated intent that "unrelated edits don't stale the
 * PTO evidence". A class name like `pto-card-head` matches that token wherever
 * it appears — including in a completely different feature's markup.
 *
 * On 2026-08-24 the Kasper Ad Performance panel (#1127) shipped reusing six of
 * those class names for its card chrome. No leave code changed, no leave pixel
 * moved, and the published 101-screenshot packet became "stale for the current
 * source tree" — turning that lane red on main for every subsequent PR. The
 * only sanctioned way out is a human re-review of all 101 shots, so the false
 * alarm is expensive as well as wrong.
 *
 * Pinned here: the panel styles itself, so the coupling cannot return by
 * accident.
 *
 * Removed 2026-11-26 (Sidney's call): the second assertion, that the published
 * 101-screenshot packet still matched the current source fingerprint. It went
 * red on every legitimate leave change and could only be cleared by a human
 * re-review of every screenshot, which was judged not worth the cost.
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

let failures = 0;
function ok(condition, message) {
  if (condition) console.log('  ok  ' + message);
  else { failures++; console.error('FAIL  ' + message); }
}

// ---- 1. The panel wears its own class names --------------------------------
/*
 * Sliced by function boundary rather than by scanning the whole file: the
 * leave feature is of course entitled to its own class names, and only THIS
 * panel is being held to the rule.
 */
const panelStart = source.indexOf('const _kadState = {');
const panelEnd = source.indexOf('function _kasperRenderSalesIntake(');
ok(panelStart > 0 && panelEnd > panelStart,
  'the ad-performance panel is still findable between its state object and the next Kasper panel');
const panel = source.slice(panelStart, panelEnd);
const borrowed = (panel.match(/["' ](pto-[a-z-]+)/g) || []).map(match => match.slice(1));
ok(borrowed.length === 0,
  'the ad-performance panel uses none of the leave feature’s class names'
    + (borrowed.length ? ' — found ' + [...new Set(borrowed)].join(', ') : ''));

// ---- 2. Its own rules exist, so the markup is not unstyled -----------------
for (const selector of ['.kad-card', '.kad-card-head', '.kad-card-title',
  '.kad-card-sub', '.kad-section-title', '.kad-refresh']) {
  ok(source.includes('\n        ' + selector + ' {'),
    selector + ' is defined, so dropping the borrowed name did not drop the styling');
}

if (failures) {
  console.error(`\n${failures} leave-evidence coupling check(s) failed`);
  process.exit(1);
}
console.log('\nleave-evidence fingerprint coupling checks passed');
