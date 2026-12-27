'use strict';
// SyncLinear's short dates (27 Dec 2026). A note, a created or an updated time was cut from its UTC text, so everything done after
// 6 PM in the app's own time zone was shown under tomorrow's date. A plain day (a due date) must stay that day.
// Runs the two functions as they are in the source, with the app's real time zone.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', 'index', f), 'utf8');
const views = read('220-production-attribution-views.js.part');
const dates = read('068-core-workload-dates.js.part');
const cut = (text, from, to) => { const a = text.indexOf(from), b = text.indexOf(to, a); assert.ok(a >= 0 && b > a, 'found ' + from); return text.slice(a, b); };
const code = cut(dates, 'const WL_WORKLOAD_TIME_ZONE', '\n') + '\n' + cut(dates, 'function wlWorkloadTodayISO', 'function wlTodayISO')
  + "const PROD_MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];\nconst _prodPolicyTodayISO = () => '2026-12-26';\n"
  + (views.includes('const _prodDays') ? cut(views, 'const _prodDays', 'function _prodFmtDate(') : '') + cut(views, 'function _prodFmtDate(', 'function _prodStatusType');
const { short, full } = new Function(code + '\nreturn { short: _prodFmtDate, full: _prodFmtDateFull };')();
const cases = [
  ['2026-12-27T03:12:00.123456+00:00', 'Dec 26', 'an evening note is today'],
  ['2026-12-27T05:59:59Z', 'Dec 26', 'up to midnight'],
  ['2026-12-27T06:00:00Z', 'Dec 27', 'then the next day'],
  ['2026-12-27 03:12:00+00', 'Dec 26', 'the database\'s own spelling'],
  ['2026-12-27', 'Dec 27', 'a due date is that day'],
  ['', '', 'nothing stays nothing'],
];
for (const [v, want, what] of cases) assert.equal(short(v), want, what);
assert.equal(full('2027-01-01T03:00:00Z'), 'Dec 31', 'the year turns in the app\'s time zone too');
assert.equal(full('2025-06-04'), 'Jun 4, 2025', 'another year is named');
assert.equal(short('not a date'), 'not a date', 'odd text is left alone');
console.log('production-evening-dates: ' + (cases.length + 3) + ' checks passed');
