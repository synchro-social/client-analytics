// robot-roster-sync: the daily Clients Info roster sync (06:41 UTC), moved off GitHub Actions.
// Called by pg_cron through pg_net (migrations/2026-12-14-robots-on-supabase-3-function-timers.sql).
// Logic: ../_shared/roster-sync-robot.mjs. Secrets (set by the owner in Supabase, never in the repo):
//   MONITORING_WATCHDOG_KEY      the same signing key the watchdog timer uses (at least 32 characters)
//   CLIENTS_INFO_SHEET_ID        the roster Sheet's id (already set for the roster functions)
//   CLIENTS_ROSTER_SYNC_APPLY    'true' to switch clients on/off; anything else is a DRY RUN
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the platform.
import { timingSafeEqual } from "../_shared/staff-role-auth.ts";
import { buildRobotHandler, KEY_HEADER } from "../_shared/robot-timer.mjs";
import { runRosterSync } from "../_shared/roster-sync-robot.mjs";

const env = (k: string) => (Deno.env.get(k) || "").trim();

Deno.serve(buildRobotHandler({
  name: "robot-roster-sync",
  keyOk: (req: Request) => {
    const secret = env("MONITORING_WATCHDOG_KEY");
    const given = (req.headers.get(KEY_HEADER) || "").trim();
    return secret.length >= 32 && !!given && timingSafeEqual(given, secret);
  },
  ready: () => ["MONITORING_WATCHDOG_KEY", "CLIENTS_INFO_SHEET_ID"].filter((k) => !env(k)),
  run: () => runRosterSync({
    sheetId: env("CLIENTS_INFO_SHEET_ID"),
    supabaseUrl: env("SUPABASE_URL"),
    serviceKey: env("SUPABASE_SERVICE_ROLE_KEY"),
    apply: env("CLIENTS_ROSTER_SYNC_APPLY") === "true",
  }),
}));
