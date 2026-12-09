// Client Vault actions: studio_action vault_* forward to the edge function client-vault with the CALLER's own pass
// (header x-syncmate-key), never a service key. client-vault does its own pass check and keeps the files; this file
// only maps the action names and tells the person plainly what came back. Plain JavaScript so a unit test can run it.
//
// deps: { pass() -> the caller's pass or null, who (first name, for the shared team pass), url, fetch, timeout(ms) }

export const VAULT_ACTIONS = {
  vault_everything: "everything",
  vault_list: "list",
  vault_save: "save_text",
  vault_read: "read_text",
  vault_upload_link: "upload_link",
  vault_download_link: "download_link",
  vault_link_videos: "link_videos",
  vault_delete: "delete",
  vault_usage: "usage",
};

// What each action may send on (anything else is dropped, and "action" can never be overridden).
const ALLOWED = ["client", "area", "name", "text", "path", "shoot", "videos"];
const MAX_OUT = 30000;

export async function vault(deps, actionName, args) {
  const action = Object.prototype.hasOwnProperty.call(VAULT_ACTIONS, actionName) ? VAULT_ACTIONS[actionName] : null;
  if (!action) return `Unknown vault action "${String(actionName).slice(0, 40)}".`;
  const pass = await deps.pass();
  if (!pass) return "Could not use the Client Vault: your personal pass was not found for this call. Reconnect SyncMate with your personal link and try again.";
  const body = { action };
  for (const k of ALLOWED) if (args && args[k] !== undefined && args[k] !== null && args[k] !== "") body[k] = args[k];
  if (deps.who) body.who = String(deps.who).slice(0, 40);
  let res;
  try {
    res = await deps.fetch(deps.url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-syncmate-key": pass },
      body: JSON.stringify(body),
      signal: deps.timeout ? deps.timeout(60000) : undefined,
    });
  } catch (e) {
    return `Could not reach the Client Vault: ${String((e && e.message) || e).slice(0, 200)}. Try again in a minute.`;
  }
  const raw = await res.text();
  let json = null;
  try { json = JSON.parse(raw); } catch { /* not JSON */ }
  if (!res.ok) {
    const why = json && (json.error || json.message) ? String(json.error || json.message) : raw.slice(0, 200);
    return `The Client Vault said no (${res.status}): ${why}`;
  }
  const out = json === null ? raw : JSON.stringify(json, null, 1);
  return out.length > MAX_OUT ? out.slice(0, MAX_OUT) + "\n... (cut: ask for one area or one folder at a time)" : out;
}
