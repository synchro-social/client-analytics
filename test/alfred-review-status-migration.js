'use strict';
/* The Alfred Review migration re-adds deliverables_status_check with alfred_review AND every value the live check
 * held on 2026-12-02 (read from the live definition), is not marked as one the functions cope without (Postgres
 * refuses alfred_review until it runs), and the Edge Function policy list agrees with the check. */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const sql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261202150000_alfred_review_status.sql'), 'utf8');
const LIVE = ['triage', 'backlog', 'todo', 'in_progress', 'smm_approval', 'kasper_approval', 'client_approval', 'tweak', 'approved', 'scheduled', 'posted', 'canceled', 'duplicate'];
let bad = 0;
const ok = (c, m) => { if (c) console.log('  ok  ' + m); else { bad++; console.error('FAIL  ' + m); } };
const m = /add constraint deliverables_status_check check \(status = any \(array\[([\s\S]*?)\]::text\[\]\)\)/.exec(sql);
const values = m ? [...m[1].matchAll(/'([a-z_]+)'/g)].map(x => x[1]) : [];
ok(!!m, 'the migration re-adds deliverables_status_check');
ok(values.includes('alfred_review'), 'the check allows alfred_review');
ok(LIVE.every(v => values.includes(v)), 'every value of the live check is kept');
ok(values.length === LIVE.length + 1 && new Set(values).size === values.length, 'nothing else is added, no duplicates');
ok(/drop constraint if exists deliverables_status_check/.test(sql), 'the drop is idempotent');
ok(!/^-- ef-auto-deploy: functions-cope-without-this/m.test(sql), 'the functions are held until the migration runs');
import(path.join(ROOT, 'supabase/functions/production-write/policy.mjs')).then(p => {
  ok(JSON.stringify([...p.DELIVERABLE_STATUSES].filter(v => v !== 'rocio_approval' && v !== 'video_review').sort()) === JSON.stringify(values.slice().sort()), 'the gateway policy list equals the check (rocio_approval and video_review are later migrations)');
  if (bad) process.exit(1);
  console.log('alfred-review-status-migration: all checks passed');
});
