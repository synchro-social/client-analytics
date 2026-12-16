// robot-n8n-quota: the daily n8n monthly-execution quota watchdog (13:17 UTC), moved off GitHub
// Actions. Called by pg_cron through pg_net (migrations/2026-12-14-robots-on-supabase-3-function-timers.sql).
// Logic: ../_shared/n8n-quota-watchdog.mjs. Secrets (set by the owner in Supabase, never in the repo):
//   MONITORING_WATCHDOG_KEY      the same signing key the watchdog timer uses (at least 32 characters)
//   N8N_API_KEY                  an n8n API key that can read Insights and executions
//   N8N_MONTHLY_EXECUTION_CAP    the plan's monthly execution cap, a number
//   N8N_QUOTA_ALERT_WEBHOOK      optional: the alert relay URL; falls back to MONITORING_ALERT_WEBHOOK,
//                                which is the same relay
// Optional: N8N_BASE_URL, N8N_QUOTA_TIMEZONE, N8N_QUOTA_MAX_HISTORY_DAYS, N8N_QUOTA_ALERT_WORKFLOW_ID.
// What it remembers between runs (the month's count so far, the 80/90 percent markers) is in public.robot_state.
import { timingSafeEqual } from "../_shared/staff-role-auth.ts";
import { buildRobotHandler, KEY_HEADER } from "../_shared/robot-timer.mjs";
import { runQuotaCheck } from "../_shared/n8n-quota-watchdog.mjs";

const env = (k: string) => (Deno.env.get(k) || "").trim();
const base = () => env("SUPABASE_URL");
const auth = () => ({ apikey: env("SUPABASE_SERVICE_ROLE_KEY"), Authorization: "Bearer " + env("SUPABASE_SERVICE_ROLE_KEY") });

async function loadState(month: string) {
  const r = await fetch(`${base()}/rest/v1/robot_state?robot=eq.n8n_quota&key=eq.${encodeURIComponent(month)}&select=value`, { headers: auth() });
  if (!r.ok) throw new Error(`robot_state read HTTP ${r.status}`);
  const rows = await r.json();
  return rows[0] ? rows[0].value : null;
}
async function saveState(month: string, value: unknown) {
  const r = await fetch(`${base()}/rest/v1/robot_state?on_conflict=robot,key`, {
    method: "POST",
    headers: { ...auth(), "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify([{ robot: "n8n_quota", key: month, value, updated_at: new Date().toISOString() }]),
  });
  if (!r.ok) throw new Error(`robot_state write HTTP ${r.status}`);
}

Deno.serve(buildRobotHandler({
  name: "robot-n8n-quota",
  keyOk: (req: Request) => {
    const secret = env("MONITORING_WATCHDOG_KEY");
    const given = (req.headers.get(KEY_HEADER) || "").trim();
    return secret.length >= 32 && !!given && timingSafeEqual(given, secret);
  },
  ready: () => {
    const missing = ["MONITORING_WATCHDOG_KEY", "N8N_API_KEY", "N8N_MONTHLY_EXECUTION_CAP"].filter((k) => !env(k));
    if (!env("N8N_QUOTA_ALERT_WEBHOOK") && !env("MONITORING_ALERT_WEBHOOK")) missing.push("N8N_QUOTA_ALERT_WEBHOOK");
    return missing;
  },
  // A manual call may add {"dry_run":true,"cap_override":"1","thresholds_override":"0.01,0.02","send_test_alert":true};
  // the timer sends none of them, so a timed run is always the real thing.
  run: (body: Record<string, unknown>) => runQuotaCheck({
    env: {
      N8N_API_KEY: env("N8N_API_KEY"),
      N8N_BASE_URL: env("N8N_BASE_URL") || undefined,
      N8N_MONTHLY_EXECUTION_CAP: env("N8N_MONTHLY_EXECUTION_CAP"),
      N8N_QUOTA_TIMEZONE: env("N8N_QUOTA_TIMEZONE") || undefined,
      N8N_QUOTA_MAX_HISTORY_DAYS: env("N8N_QUOTA_MAX_HISTORY_DAYS") || undefined,
      N8N_QUOTA_ALERT_WEBHOOK: env("N8N_QUOTA_ALERT_WEBHOOK") || env("MONITORING_ALERT_WEBHOOK"),
      N8N_QUOTA_ALERT_WORKFLOW_ID: env("N8N_QUOTA_ALERT_WORKFLOW_ID") || undefined,
    },
    options: {
      dryRun: body.dry_run, capOverride: body.cap_override,
      thresholdsOverride: body.thresholds_override, sendDryRunAlert: body.send_test_alert,
    },
    runId: "pgcron-" + crypto.randomUUID().slice(0, 8),
    loadState,
    saveState,
  }),
}));
