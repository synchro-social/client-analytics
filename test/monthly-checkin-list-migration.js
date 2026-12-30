'use strict';
// The monthly check-in list (docs/ops/NEW_CLIENT_ONBOARDING.md 6j): private, off by default, and no addresses in the repo.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase/migrations/20261230150000_monthly_checkin_list.sql'), 'utf8');
let passed = 0;
const ok = (c, m) => { assert.ok(c, m); passed++; console.log('  ok  ' + m); };
for (const name of ['monthly_checkin_list', 'monthly_checkin_send_v1']) {
  ok(sql.includes(`revoke all on public.${name} from public, anon, authenticated, service_role;`), name + ' is closed to every role by name');
}
ok(/monthly_checkin_list enable row level security/.test(sql) && /security_invoker = true/.test(sql), 'row security is on, and the view does not go around it');
ok(!/grant [^;]* to [^;]*(anon|authenticated|public)\b/.test(sql), 'no browser role can read it');
for (const flag of ['wants_email', 'cc_on', 'slack_reminder_on']) ok(sql.includes(`${flag} boolean not null default false`), flag + ' starts off');
ok(/where l\.wants_email and c\.active and c\.kind = 'client' and p\.archived_at is null/.test(sql), 'off, inactive, test and archived clients drop out');
ok(!/insert into|@[a-z]/i.test(sql), 'no client and no address is written in the public repo');
const cc = fs.readFileSync(path.join(__dirname, '..', 'supabase/migrations/20261230160000_monthly_checkin_cc.sql'), 'utf8');
ok(/case when l\.cc_on then array_to_string\(l\.cc_emails, ','\) else '' end as cc_list/.test(cc), 'CC addresses go out only while cc_on is on');
ok(/where l\.wants_email and c\.active and c\.kind = 'client' and p\.archived_at is null/.test(cc) && /security_invoker = true/.test(cc), 'adding CC keeps the same clients out');
ok(cc.includes('revoke all on public.monthly_checkin_send_v1 from public, anon, authenticated, service_role;') && !/grant [^;]* to [^;]*(anon|authenticated|public)\b/.test(cc), 'the view stays closed to browsers');
ok(!/insert into|@[a-z]/i.test(cc), 'no CC address is written in the public repo');
const slack = fs.readFileSync(path.join(__dirname, '..', 'supabase/migrations/20261230170000_monthly_checkin_slack.sql'), 'utf8');
ok(/case when l\.slack_reminder_on then l\.slack_channel_id else '' end as slack_channel/.test(slack), 'a Slack channel goes out only while slack_reminder_on is on');
ok(/case when l\.cc_on then/.test(slack) && /where l\.wants_email and c\.active and c\.kind = 'client' and p\.archived_at is null/.test(slack) && /security_invoker = true/.test(slack), 'adding Slack keeps the CC switch and the same clients out');
ok(slack.includes('revoke all on public.monthly_checkin_send_v1 from public, anon, authenticated, service_role;') && !/grant [^;]* to [^;]*(anon|authenticated|public)\b/.test(slack), 'the view is still closed to browsers');
ok(!/insert into|@[a-z]|\b[CGU]0[A-Z0-9]{7,}\b/i.test(slack), 'no address, channel or person is written in the public repo');
console.log(`monthly-checkin-list-migration: ${passed} checks passed`);
