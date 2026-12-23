// robot-frameio-space: once a day, how full Frame.io is, and one Slack message when it passes 90, 95 or 98 percent
// (repairs/2026-12-23-hidden-posts-old-files-warnings.md). Called by pg_cron through pg_net (supabase/migrations/20261224020000_frameio_space_timer.sql).
// Logic: ../_shared/frameio-space.mjs. It reads one figure from Frame.io and never touches a file there.
//
// Secrets, all in use by other functions already: MONITORING_WATCHDOG_KEY (signs the timer's call), FRAMEIO_BROKER_KEY and
// FRAMEIO_CLIENT_ID (Frame.io), SLACK_BOT_TOKEN (the message).
// Who is told: public.robot_state, robot 'frameio_space', key 'recipients', a list of Slack ids. What it remembers: key 'state'.
//   {"action":"run","dry_run":true} answers the figures, writes nothing and tells nobody.
import { timingSafeEqual } from "../_shared/staff-role-auth.ts";
import { buildRobotHandler, KEY_HEADER } from "../_shared/robot-timer.mjs";
import { readSpace, runSpaceCheck } from "../_shared/frameio-space.mjs";

const env = (k: string) => (Deno.env.get(k) || "").trim();
const base = () => env("SUPABASE_URL").replace(/\/+$/, "");
const auth = () => ({ apikey: env("SUPABASE_SERVICE_ROLE_KEY"), Authorization: "Bearer " + env("SUPABASE_SERVICE_ROLE_KEY") });
const TIMEOUT_MS = 25000;

async function space() {
  const t = await fetch(base() + "/functions/v1/frameio-token", {
    method: "POST", headers: { "x-broker-key": env("FRAMEIO_BROKER_KEY") }, signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const token = t.ok ? String((await t.json()).access_token || "") : "";
  if (!token) throw new Error(`frameio-token HTTP ${t.status}`);
  const r = await fetch("https://api.frame.io/v4/accounts", {
    headers: { Authorization: "Bearer " + token, "x-api-key": env("FRAMEIO_CLIENT_ID"), "User-Agent": "Mozilla/5.0 (SyncView)", Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!r.ok) throw new Error(`Frame.io accounts HTTP ${r.status}`);
  return readSpace(await r.json());
}
async function load(key: string) {
  const r = await fetch(`${base()}/rest/v1/robot_state?robot=eq.frameio_space&key=eq.${key}&select=value`, { headers: auth() });
  if (!r.ok) throw new Error(`robot_state read HTTP ${r.status}`);
  const rows = await r.json();
  return rows[0] ? rows[0].value : null;
}
async function save(key: string, value: unknown) {
  const r = await fetch(`${base()}/rest/v1/robot_state?on_conflict=robot,key`, {
    method: "POST", headers: { ...auth(), "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify([{ robot: "frameio_space", key, value, updated_at: new Date().toISOString() }]),
  });
  if (!r.ok) throw new Error(`robot_state write HTTP ${r.status}`);
}
async function send(channel: string, text: string) {
  try {
    const r = await fetch("https://slack.com/api/chat.postMessage", {
      method: "POST", headers: { Authorization: "Bearer " + env("SLACK_BOT_TOKEN"), "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ channel, text, unfurl_links: false, unfurl_media: false }), signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const j = await r.json().catch(() => ({}));
    if (!(r.ok && j.ok === true)) console.warn("robot-frameio-space: Slack refused", String(j.error || r.status).slice(0, 60));
    return r.ok && j.ok === true;
  } catch { return false; }
}

Deno.serve(buildRobotHandler({
  name: "robot-frameio-space",
  keyOk: (req: Request) => {
    const secret = env("MONITORING_WATCHDOG_KEY");
    const given = (req.headers.get(KEY_HEADER) || "").trim();
    return secret.length >= 32 && !!given && timingSafeEqual(given, secret);
  },
  ready: () => ["MONITORING_WATCHDOG_KEY", "FRAMEIO_BROKER_KEY", "FRAMEIO_CLIENT_ID", "SLACK_BOT_TOKEN"].filter((k) => !env(k)),
  run: (body: Record<string, unknown>) => runSpaceCheck({ space, load, save, send }, { dryRun: body.dry_run === true }),
}));
