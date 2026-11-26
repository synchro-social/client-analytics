'use strict';
/*
 * A note saved back beside its own canonical twin must not hold the card.
 *
 * The stored note list can end up with two rows per note: the browser's own
 * copy (id c_...) and the server's twin (canonical: true, id pc_...). The
 * coverage test counted both against the one-per-note thread, failed, and the
 * card stayed on legacy_retained with every note button greyed out
 * ("Notes are still loading"). Rows already marked canonical are not legacy
 * messages and must not be counted.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SHIPPED = fs.readFileSync(path.join(__dirname, '..', 'src', 'index', '120-calendar-flags-write-repair.js.part'), 'utf8');
let failures = 0;
const ok = (c, m) => { if (c) console.log('  ok  ' + m); else { failures++; console.error('FAIL  ' + m); } };

function extract(name) {
  const start = SHIPPED.indexOf('function ' + name + '(');
  if (start < 0) throw new Error('missing ' + name);
  const end = SHIPPED.indexOf('\n    }\n', start);
  return SHIPPED.slice(start, end + 7);
}
const ctx = vm.createContext({});
vm.runInContext(extract('_prodCommentProvenanceKey') + '\n' + extract('_prodCanonicalCoversLegacy'), ctx);
const covers = ctx._prodCanonicalCoversLegacy;

const base = { body: 'Tweaks are on Frame.', author: 'Kasper', created_at: '2026-11-25T17:16:14.258+00:00' };
const mine = Object.assign({ id: 'c_1' }, base);
const twin = Object.assign({ id: 'pc_1', canonical: true }, base);

ok(covers([twin], [mine, twin]) === true, 'own copy plus its canonical twin is covered by one canonical row');
ok(covers([twin], [twin]) === true, 'a canonical-only list is covered');
ok(covers([twin], [mine]) === true, 'a plain legacy note with a canonical twin is covered');
ok(covers([], [mine]) === false, 'a legacy note with no canonical twin is still held');
ok(covers([twin], [mine, Object.assign({}, mine, { id: 'c_2', body: 'Other' })]) === false, 'a different legacy note is still held');
ok(covers([twin], [mine, Object.assign({}, mine, { id: 'c_3' })]) === false, 'two identical plain legacy notes still need two canonical copies');
if (failures) process.exit(1);
console.log('canonical-coverage-stale-twin: all passed');
