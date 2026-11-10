'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SQL = fs.readFileSync(path.join(ROOT, 'migrations/2026-07-05-b0-linear-auth-scaffold.sql'), 'utf8');
const CFG = fs.readFileSync(path.join(ROOT, 'supabase/config.toml'), 'utf8');
const TOKEN_FN = fs.readFileSync(path.join(ROOT, 'supabase/functions/client-token-verify/index.ts'), 'utf8');
const KEY_FN = fs.readFileSync(path.join(ROOT, 'supabase/functions/key-verify/index.ts'), 'utf8');
const STAFF_ROLE_AUTH = fs.readFileSync(path.join(ROOT, 'supabase/functions/_shared/staff-role-auth.ts'), 'utf8');
const CAL_UPSERT = fs.readFileSync(path.join(ROOT, 'supabase/functions/calendar-upsert/index.ts'), 'utf8');
const CAL_REORDER = fs.readFileSync(path.join(ROOT, 'supabase/functions/calendar-reorder/index.ts'), 'utf8');
const SXR_UPSERT = fs.readFileSync(path.join(ROOT, 'supabase/functions/sample-review-upsert/index.ts'), 'utf8');
const SXR_REORDER = fs.readFileSync(path.join(ROOT, 'supabase/functions/sample-review-reorder/index.ts'), 'utf8');
const INDEX = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const SEED = fs.readFileSync(path.join(ROOT, 'scripts/b0-seed-auth-scaffold.js'), 'utf8');
const EDGE_WRITERS = [CAL_UPSERT, CAL_REORDER, SXR_UPSERT, SXR_REORDER].join('\n');

function ok(cond, msg) {
  if (!cond) {
    console.error('FAIL b0-auth-scaffold-source:', msg);
    process.exit(1);
  }
}

[
  'create table if not exists public.team_members',
  'create table if not exists public.clients',
  'create table if not exists public.client_access',
  'create table if not exists public.client_access_events',
  'create table if not exists public.syncview_auth_events',
  'create table if not exists public.flag_flips',
  'syncview_runtime_flags_touch_updated_at',
  'syncview_runtime_flags_log_flip',
  "'auth_enforcement'",
  '{"mode":"permissive"}',
  "'prod_authority'",
  '{"video":"linear","graphics":"linear"}',
].forEach(token => ok(SQL.includes(token), 'migration token missing: ' + token));

ok(/alter publication supabase_realtime add table public\.clients/.test(SQL), 'clients must be realtime-enabled');
ok(/alter publication supabase_realtime add table public\.team_members/.test(SQL), 'team_members must be realtime-enabled');
ok(/alter publication supabase_realtime add table public\.flag_flips/.test(SQL), 'flag_flips must be realtime-enabled');
ok(/revoke all on public\.client_access from anon/.test(SQL), 'client_access must stay service-role-only');

ok(/\[functions\.client-token-verify\]\s*verify_jwt = false/.test(CFG), 'client-token-verify config missing');
ok(/\[functions\.key-verify\]\s*verify_jwt = false/.test(CFG), 'key-verify config missing');

[
  'timingSafeEqual',
  'client_access_events',
  'auth_enforcement',
  'permissive',
  'fresh_link_required',
  'CLIENT_ENTRY_VIEWS',
  'CLIENT_ENTRY_PROTOCOL',
  'const strict = body.strict === true',
  '.select("slug,review_token,client:clients!inner(slug,display_name,active)")',
  'client.active === true',
].forEach(token => ok(TOKEN_FN.includes(token), 'client-token-verify token missing: ' + token));
ok((TOKEN_FN.match(/\.maybeSingle\(\)/g) || []).length >= 1
  && !TOKEN_FN.includes('.from("clients")'),
  'strict client/token proof must use one joined snapshot, not split client and token reads');
ok(/const allowed = valid \|\| \(!strict && mode !== "enforced"\)/.test(TOKEN_FN),
  'strict client entry must require an active client and current token without changing the global flag');
ok(/!CLIENT_ENTRY_VIEWS\.has\(view\)/.test(TOKEN_FN),
  'client-token-verify must reject unsupported client-entry views');
// Every database call is bounded, the audit insert cannot hold the answer, and the budgets fit inside the
// browser's 8 s preflight (a 150 s hang on 2026-11-10 showed a client "We could not verify this link").
{
  const n = (re) => Number((TOKEN_FN.match(re) || [])[1]);
  const read = n(/const READ_TIMEOUT_MS = (\d+);/), audit = n(/const AUDIT_TIMEOUT_MS = (\d+);/);
  ok(read > 0 && audit > 0 && 2 * read + audit < 8000, 'client-token-verify stage budgets must sum under the browser 8 s');
  ok(/bounded\("auth_mode", READ_TIMEOUT_MS/.test(TOKEN_FN) && /bounded\("token_lookup", READ_TIMEOUT_MS/.test(TOKEN_FN)
    && /bounded\("audit_insert", AUDIT_TIMEOUT_MS/.test(TOKEN_FN), 'every client-token-verify database call must be bounded');
  ok((TOKEN_FN.match(/\.abortSignal\(signal\)/g) || []).length === 3, 'each bounded call must pass its abort signal');
  ok(/audit row skipped/.test(TOKEN_FN), 'a slow audit insert must be skipped, not fail the verdict');
  ok(/"verify_timeout" \}, 503\)/.test(TOKEN_FN), 'a timed-out read must answer a retryable 5xx');
}
ok(/reason: !allowed && strict \? "invalid_link" : reason/.test(TOKEN_FN)
  && /slug: valid \|\| !strict \? slug : undefined/.test(TOKEN_FN),
  'strict denials must not expose whether a client, token row, or token value matched');

[
  'ROLE_KEY_ADMIN',
  'ROLE_KEY_SMM',
  'ROLE_KEY_CREATIVE',
  'timingSafeEqual',
  'matchingRoleForKey',
].forEach(token => ok(STAFF_ROLE_AUTH.includes(token), 'shared staff role auth token missing: ' + token));

[
  'team_members',
  'syncview_auth_events',
  'roleCompatible',
].forEach(token => ok(KEY_FN.includes(token), 'key-verify token missing: ' + token));
ok(KEY_FN.includes('../_shared/staff-role-auth.ts'), 'key-verify must import the shared role-key resolver');

[
  'CLIENT_TOKEN_VERIFY_URL',
  'SYNCVIEW_CLIENT_ENTRY_VIEWS',
  'SYNCVIEW_CLIENT_ENTRY_KEYS',
  '_syncviewPreflightClientEntry',
  '_syncviewVerifyClientLinkAccess',
  'strict: true',
  'SYNCVIEW_CLIENT_ENTRY_PROTOCOL',
  'json.active !== true',
  'json.strict !== true',
  'json.protocol !== SYNCVIEW_CLIENT_ENTRY_PROTOCOL',
  'json.valid !== true',
  "_clientEntryParams.has('c')",
  'X-Syncview-Client-Token',
].forEach(token => ok(INDEX.includes(token), 'browser token missing: ' + token));

ok((INDEX.match(/await _syncviewVerifyClientLinkAccess/g) || []).length >= 3,
  'all verified client-link boot paths must re-check the exact in-memory capability');
ok((INDEX.match(/fetch\(CLIENT_TOKEN_VERIFY_URL/g) || []).length === 1,
  'client entry must have one centralized preflight verifier request');
ok(!INDEX.includes('client-token verifier unavailable; preserving permissive client-link behavior'),
  'client entry must never preserve permissive access after verifier failure');
ok((EDGE_WRITERS.match(/x-syncview-client-token/g) || []).length >= 4,
  'Edge Function CORS must allow the client-token header');

[
  'Clients Info',
  'Video Editors',
  'Social Media Managers',
  '--apply',
  '--manifest',
  'The script never prints token values',
].forEach(token => ok(SEED.includes(token), 'B0 seed script token missing: ' + token));

console.log('B0 auth scaffold source checks passed');
