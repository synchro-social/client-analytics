// Cloudflare Worker: once a week, asks the weekly-backup Edge Function to take
// and upload a backup. Holds only the shared call key (secret WEEKLY_BACKUP_KEY).
// Setup: docs/ops/WEEKLY_BACKUP.md.
const URL_ = "https://uzltbbrjidmjwwfakwve.supabase.co/functions/v1/weekly-backup";

async function run(env) {
  const r = await fetch(URL_, { method: "POST", headers: { "x-backup-key": env.WEEKLY_BACKUP_KEY, "Content-Type": "application/json" }, body: "{\"chain\":true}" });
  const body = await r.text();
  console.log("weekly-backup", r.status, body.slice(0, 500));
  if (!r.ok) throw new Error("weekly-backup failed: " + r.status); // 202 = started
  return body;
}

export default {
  async scheduled(_event, env, ctx) { ctx.waitUntil(run(env)); },
};
