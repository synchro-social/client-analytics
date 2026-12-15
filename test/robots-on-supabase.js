'use strict';
/*
 * The three robots that moved off GitHub Actions to Supabase on 2026-12-14 (GitHub allows Actions only
 * to build, test or deploy this repository's code):
 *   card-calendar-status-drift  ->  plain SQL run hourly by pg_cron, in one transaction
 *   clients-roster-sync         ->  Edge Function robot-roster-sync, daily 06:41 UTC
 *   n8n-execution-quota-watchdog -> Edge Function robot-n8n-quota, daily 13:17 UTC
 * This suite pins what must stay true of the move, as text (it cannot run Postgres or Deno) and by
 * running the shared logic with the outside world faked: same times, same rules, same alerts, nothing
 * secret in a file, nothing scheduled that a person has not approved, and no workflow left behind.
 */
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const exists = rel => fs.existsSync(path.join(ROOT, rel));
const strip = sql => sql.replace(/--.*$/gm, '');
let failures = 0;
function ok(condition, message) {
  if (condition) console.log('  ok  ' + message);
  else { failures++; console.error('FAIL  ' + message); }
}
const mod = rel => import(pathToFileURL(path.join(ROOT, rel)).href);

const P1 = 'migrations/2026-12-14-robots-on-supabase-1-database.sql';
const P2 = 'migrations/2026-12-14-robots-on-supabase-2-ping.sql';
const P3 = 'migrations/2026-12-14-robots-on-supabase-3-function-timers.sql';

(async () => {
  // ---- 1. The old GitHub workflows are gone, and so is anything scheduling them -------------------
  for (const wf of ['clients-roster-sync', 'card-calendar-status-drift', 'n8n-execution-quota-watchdog',
    'linear-deliverables-reconcile', 'linear-outbound-drain', 'workload-source-freshness', 'calendar-upsert-live-delta']) {
    ok(!exists(`.github/workflows/${wf}.yml`), `${wf}.yml is deleted`);
  }
  const polish = read('.github/workflows/production-polish-gate.yml');
  const onBlock = polish.slice(polish.indexOf('\non:'), polish.indexOf('\nconcurrency:'));
  ok(/^ {2}workflow_dispatch:/m.test(onBlock) && !/^ {2}schedule:/m.test(onBlock) && !/cron:/.test(onBlock),
    'production-polish-gate keeps its push, pull request and manual triggers and has no schedule block');
  const dispatchTimer = read('migrations/2026-10-09-github-workflow-dispatch-timer.sql');
  for (const wf of ['card-calendar-status-drift', 'clients-roster-sync', 'n8n-execution-quota-watchdog', 'production-polish-gate']) {
    ok(!dispatchTimer.includes(`('${wf}.yml'`), `the old GitHub dispatch timer no longer dispatches ${wf}`);
  }

  // ---- 2. Part 1: the drift check, as SQL ----------------------------------------------------------
  const p1raw = read(P1);
  const p1 = strip(p1raw);
  ok(/^-- STATE: BUILT, NOT APPLIED/.test(p1raw), 'part 1 says it is not applied (a person applies it after the owner\'s go)');
  ok(/^begin;$/m.test(p1) && /^commit;$/m.test(p1), 'part 1 is one transaction');
  ok(p1.includes("cron.schedule('robot-card-calendar-drift', '27 * * * *'"), 'the drift check runs hourly at :27, like the workflow did');
  ok(p1.includes('public.production_native_calendar_status_map(d.status, d.origin)'),
    'the drift check uses the SAME mapping function the native bridge trigger uses');
  const drift = require('../scripts/card-calendar-status-drift-check.js');
  for (const bucket of drift.BUCKETS) {
    ok(p1.includes(`'${bucket}'`) || bucket === 'drift', `the SQL judges the '${bucket}' bucket like the JS report`);
  }
  ok(p1.includes('else \'drift\''), 'everything not excused is drift, like the JS report');
  const goLive = read('scripts/card-calendar-status-drift-check.js').match(/const BRIDGE_GO_LIVE = '([^']+)'/)[1];
  ok(p1.includes(`timestamptz '${goLive}'`), 'the SQL uses the same bridge go-live moment as the JS report');
  ok(/d\.status_at is null or d\.status_at < timestamptz/.test(p1), 'a missing status_at is pre-bridge, never drift (the conservative direction for a gate)');
  ok(p1.includes("btrim(coalesce(s.slot_status, ''), E' \\t\\r\\n') = 'N/A'"), 'an N/A slot is the SMM\'s choice and never drift (owner rule 2026-10-08)');
  ok(p1.includes('s.slot_status is not distinct from m.target'), 'agreement is an exact comparison against the raw column, like the trigger\'s own guard');
  ok(/'ok', v_ok/.test(p1) && /exception when others then[\s\S]{0,200}v_ok := false/.test(p1),
    'the timer writes ok=false when the check fails or cannot run, like the old always() heartbeat step');
  const lane = (await mod('supabase/functions/_shared/monitoring-watchdog-core.mjs')).LANES.find(l => l.key === 'card_calendar_drift');
  ok(lane && !lane.retired && lane.timer_hosts.includes('robot-card-calendar-drift') && p1.includes(`'max_age_minutes', ${lane.max_age_minutes}`),
    'the heartbeat carries the dead-man\'s-switch lane\'s own max age, so a stopped timer still pages');
  ok(/revoke all on table public\.robot_state from public, anon, authenticated;/.test(p1) && /alter table public\.robot_state enable row level security/.test(p1),
    'robot_state is closed to every browser role (all roles named) and row-level security is on');
  ok(/revoke all on function public\.card_calendar_drift_report_v1\(int\) from public, anon, authenticated, service_role;/.test(p1)
    && /revoke all on function public\.robot_card_calendar_drift_tick_v1\(\) from public, anon, authenticated, service_role;/.test(p1),
  'both new SQL functions are closed to every role, service_role included (only the timer runs them)');
  ok(!/jsonb_build_object\([^)]*client_slug|'client'/.test(p1.slice(p1.indexOf("'drift', (select"))),
    'the drift list carries ids, component and status values only: no client, card name or caption');

  // ---- 3. Parts 2 and 3: the two Edge Function timers ---------------------------------------------
  const p2raw = read(P2); const p3raw = read(P3);
  const p3 = strip(p3raw);
  ok(/^-- STATE: BUILT, NOT APPLIED/.test(p2raw) && /^-- STATE: BUILT, NOT APPLIED/.test(p3raw), 'parts 2 and 3 say they are not applied');
  ok(p3.includes("cron.schedule('robot-roster-sync', '41 6 * * *'") && p3.includes("cron.schedule('robot-n8n-quota', '17 13 * * *'"),
    'the roster sync runs at 06:41 UTC and the n8n quota check at 13:17 UTC, the same times as before');
  ok(/raise exception 'no ready ping from robot-roster-sync/.test(p3) && /raise exception 'no ready ping from robot-n8n-quota/.test(p3),
    'part 3 refuses to start a timer unless that function answered "ready" in the last hour');
  for (const [name, sql] of [['part 2', strip(p2raw)], ['part 3', p3]]) {
    ok(sql.includes("(select decrypted_secret from vault.decrypted_secrets where name = 'monitoring_watchdog_key' limit 1)"),
      `${name}: the signing key is read from Vault when the call is made, never stored in a job`);
  }
  for (const [name, raw] of [['part 1', p1raw], ['part 2', p2raw], ['part 3', p3raw]]) {
    ok(!/gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|vault\.create_secret\('(?!<paste)|eyJ[A-Za-z0-9_-]{20,}|xox[bp]-/.test(raw),
      `${name} carries no token or key`);
  }
  ok(/body := '\{"action":"run"\}'::jsonb/.test(p3), 'a timed run sends exactly {"action":"run"}: no manual overrides');

  // ---- 4. The front door: signed calls only, counts only ------------------------------------------
  const { buildRobotHandler, KEY_HEADER } = await mod('supabase/functions/_shared/robot-timer.mjs');
  let ran = 0;
  const handler = buildRobotHandler({
    name: 'robot-test', keyOk: req => req.headers.get(KEY_HEADER) === 'right', ready: () => ['SOME_SECRET'],
    run: async body => { ran++; if (body.boom) throw new Error('x'.repeat(500)); return { ok: true, n: 1 }; },
  });
  const call = (method, headers, body) => handler(new Request('https://x.test/', { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
  ok((await call('GET', {})).status === 405, 'only POST is accepted');
  ok((await call('POST', {}, { action: 'run' })).status === 401 && ran === 0, 'a call without the signed key is refused before anything runs');
  const ping = await (await call('POST', { [KEY_HEADER]: 'right' }, { action: 'ping' })).json();
  ok(ping.pong === 'robot-test' && ping.ready === false && ping.missing[0] === 'SOME_SECRET' && ran === 0,
    'a ping says which secret NAMES are missing and runs nothing');
  ok((await call('POST', { [KEY_HEADER]: 'right' }, { action: 'other' })).status === 400, 'an unknown action is refused');
  ok((await (await call('POST', { [KEY_HEADER]: 'right' }, { action: 'run' })).json()).n === 1 && ran === 1, 'a signed run does the job');
  const bad = await call('POST', { [KEY_HEADER]: 'right' }, { action: 'run', boom: 1 });
  const badBody = await bad.json();
  ok(bad.status === 502 && badBody.ok === false && badBody.detail.length <= 300, 'a failing run answers 502 with a short detail (it shows in the pg_net log)');

  // ---- 5. The roster sync: same rule, counts only --------------------------------------------------
  const { runRosterSync } = await mod('supabase/functions/_shared/roster-sync-robot.mjs');
  const csv = 'client_name,x\nAlpha One,1\nBeta Two,2\n';
  const calls = [];
  const fakeFetch = reply => async (url, options = {}) => {
    calls.push({ url: String(url), body: options.body && JSON.parse(options.body) });
    if (String(url).includes('docs.google.com')) return { ok: true, status: 200, text: async () => csv };
    return { ok: reply.ok !== false, status: reply.status || 200, json: async () => reply.json };
  };
  const base = { sheetId: 'SHEET', supabaseUrl: 'https://db.test', serviceKey: 'svc', sleepImpl: async () => {} };
  const dry = await runRosterSync({ ...base, apply: false, fetchImpl: fakeFetch({ json: { sheet_count: 2, deactivated: ['a'], reactivated: [], not_in_clients: [], applied: false } }) });
  const rpc = calls.find(c => c.url.includes('clients_roster_sync_v1'));
  ok(rpc.body.p_apply === false && rpc.body.p_current_slugs.length === 2, 'without the apply setting it is a DRY RUN, and sends one slug per client on the tab');
  ok(dry.switched_off === 1 && dry.mode.startsWith('DRY RUN') && !JSON.stringify(dry).match(/alpha|beta/i), 'the result is counts only, never a client name or slug');
  let refused = '';
  try { await runRosterSync({ ...base, apply: true, fetchImpl: fakeFetch({ json: { refused: 'too_many_switch_offs' } }) }); } catch (e) { refused = e.message; }
  ok(/REFUSED: too_many_switch_offs/.test(refused), 'a refusal by the database rule is a failure, never a quiet success');
  ok((await runRosterSync({ ...base, apply: true, fetchImpl: fakeFetch({ json: { sheet_count: 2, applied: true } }) })).mode === 'APPLY', 'with apply set it applies');
  let noSheet = '';
  try { await runRosterSync({ ...base, sheetId: '', fetchImpl: fakeFetch({ json: {} }) }); } catch (e) { noSheet = e.message; }
  ok(/CLIENTS_INFO_SHEET_ID is not set/.test(noSheet), 'a missing Sheet id stops the run instead of guessing');

  // ---- 6. The functions name their secrets, hold none, and are deliberate -------------------------
  for (const fn of ['robot-roster-sync', 'robot-n8n-quota']) {
    const src = read(`supabase/functions/${fn}/index.ts`);
    ok(src.includes('MONITORING_WATCHDOG_KEY') && src.includes('timingSafeEqual(given, secret)') && /secret\.length >= 32/.test(src),
      `${fn}: only a call signed with the 32+ character timer key runs it`);
    ok(!/eyJ[A-Za-z0-9_-]{20,}|https:\/\/[a-z0-9]{20}\.supabase\.co|xox[bp]-|hooks\.slack\.com/.test(src), `${fn}: no key, project address or webhook in the source`);
  }

  if (failures) { console.error(`\n${failures} robots-on-supabase check(s) failed`); process.exit(1); }
  console.log('\nrobots-on-supabase checks passed');
})().catch(error => { console.error(error && error.stack ? error.stack : String(error)); process.exit(1); });
