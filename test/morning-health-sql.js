'use strict';
// scripts/morning-health.sql is pasted into the live database by the supervisor every morning
// (docs/ops/MORNING_HEALTH.md), so it must stay one read-only statement.
const fs = require('fs');
const path = require('path');
const sql = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'morning-health.sql'), 'utf8')
  .split('\n').filter((l) => !l.trim().startsWith('--')).join('\n').trim();
let failures = 0;
const ok = (cond, msg) => { if (!cond) { failures += 1; console.error('FAIL ' + msg); } else console.log('ok   ' + msg); };
ok(/^with\b/i.test(sql) && sql.endsWith(';') && sql.indexOf(';') === sql.length - 1, 'one statement, a with ... select');
// The sentences it prints are in quotes ('... timer call(s) ...'); only the SQL around them is checked.
const code = sql.replace(/'(?:[^']|'')*'/g, "''");
ok(!/\b(insert|update|delete|truncate|drop|alter|create|grant|revoke|call|copy|do)\b/i.test(code), 'no word that writes or changes anything');
ok(!/\b(perform|pg_sleep|dblink|net\.http_(?!response)|cron\.(schedule|unschedule|alter_job))/i.test(code), 'calls nothing that acts');
for (const col of ['as line', 'as ok', 'as detail']) ok(sql.includes(col), `returns the "${col.slice(3)}" column`);
ok(fs.readFileSync(path.join(__dirname, '..', 'docs', 'ops', 'MORNING_HEALTH.md'), 'utf8').includes('scripts/morning-health.sql'), 'the runbook names the file');
if (failures) { console.error(`morning-health-sql: ${failures} failure(s)`); process.exit(1); }
console.log('morning-health-sql: read-only, one statement');
