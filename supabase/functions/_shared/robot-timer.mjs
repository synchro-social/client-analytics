// robot-timer.mjs: the shared front door of the robots that moved off GitHub Actions to Supabase
// (2026-12-14): robot-roster-sync and robot-n8n-quota. Supabase's own timer (pg_cron through
// pg_net, migrations/2026-12-14-robots-on-supabase-3-function-timers.sql) calls them with the
// same signed header the monitoring dead-man's switch uses, so no new secret is needed for the call.
//
//   {"action":"ping"}  answers {"pong": <name>, "ready": <true when every secret it needs is set>}
//   {"action":"run"}   does the job and answers {"ok":true, ...counts only}
//
// Counts only, never client names or slugs: results are stored in pg_net's response log.
export const KEY_HEADER = 'x-monitoring-watchdog-key';

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json' },
});

export function buildRobotHandler({ name, keyOk, ready, run }) {
  return async function handler(req) {
    if (req.method !== 'POST') return json(405, { ok: false, error: 'POST only' });
    if (!keyOk(req)) return json(401, { ok: false, error: 'not allowed' });
    let body = {};
    try { body = await req.json(); } catch (_e) { body = {}; }
    const action = body && body.action;
    if (action === 'ping') {
      const missing = ready();
      return json(200, { pong: name, ready: missing.length === 0, missing });
    }
    if (action !== 'run') return json(400, { ok: false, error: 'action must be ping or run' });
    try {
      return json(200, await run(body));
    } catch (e) {
      return json(502, { ok: false, robot: name, detail: String((e && e.message) || e).slice(0, 300) });
    }
  };
}
