// Client Vault actions: studio_action vault_* forward to the edge function client-vault with the CALLER's own pass
// (header x-syncmate-key), never a service key. client-vault does its own pass check and keeps the files; this file
// only maps the action names and tells the person plainly what came back. Plain JavaScript so a unit test can run it.
//
// deps: { pass() -> the caller's pass or null, who (first name, for the shared team pass), url, fetch, timeout(ms),
//         findClient(name) -> { slug, name, choices } (optional) }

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
  let renamed = "";
  if (NAMED.has(actionName)) {
    // A file name sent as "filename" or "file" used to be dropped, and the vault answered "bad name".
    const typed = typedName(args);
    if (!typed) return 'Which file name should it be saved as? Pass it as "name" and call this again. Nothing was saved.';
    body.name = safeName(typed);
    if (body.name !== typed) renamed = `Saved under the name "${body.name}" (the Client Vault does not allow some of the characters or folders in "${typed.slice(0, 160)}"). Tell the person.\n`;
  }
  let got = await send(deps, pass, body);
  // The vault only knows clients by their slug. People type the normal name, so when the vault does not know the
  // client, look the name up and ask once more. A name it already knows is never changed.
  if (NOT_KNOWN.test(got.why || "") && typeof deps.findClient === "function") {
    const fix = await withSlug(deps, body, WRITES.has(actionName));
    if (fix.ask) return fix.ask;
    if (fix.body) got = await send(deps, pass, fix.body);
  }
  if (got.lost) return got.lost;
  if (got.why !== undefined) return `The Client Vault said no (${got.status}): ${got.why}`;
  const out = got.out.length > MAX_OUT ? got.out.slice(0, MAX_OUT) + "\n... (cut: ask for one area or one folder at a time)" : got.out;
  return renamed + out;
}

const NAMED = new Set(["vault_save", "vault_upload_link"]);

// The file name as the caller gave it, under any of the spellings Claude uses.
export const typedName = (a) => String(a?.name || a?.filename || a?.file || "").trim();

// The vault's name rules (client-vault paths.mjs): up to 3 parts split by "/", each at most 120 characters, starting
// with a letter or digit, made of letters, digits, spaces and . _ ( ) & + , -
// Returns the name made to fit. A name with letters or digits that have no plain form is returned as typed, so the
// vault refuses it: cleaning it could turn two different files into the same name.
export function safeName(typed) {
  const plain = typed.normalize("NFKD").replace(/\p{M}/gu, "");
  if (/(?![A-Za-z0-9])[\p{L}\p{N}]/u.test(plain)) return typed;
  let parts = plain.replace(/\\/g, "/").split("/").map((p) => p.trim()).filter(Boolean);
  if (parts.includes("..")) return typed;
  // A path from someone's computer: only the file name means anything in the vault.
  if (/^([A-Za-z]:)?[\\/]|^~/.test(typed)) parts = parts.slice(-1);
  parts = parts.map((p) => p.replace(/['\u2018\u2019`]/g, "").replace(/[^A-Za-z0-9 ._()&+,-]+/g, "-").replace(/^[^A-Za-z0-9]+/, "").trim());
  if (!parts.length || parts.some((p) => !p)) return typed;
  if (parts.length > 3) parts = [parts[0], parts[1], parts.slice(2).join(" - ")];
  return parts.map((p) => {
    if (p.length <= 120) return p;
    const ext = /\.[A-Za-z0-9]{1,8}$/.exec(p)?.[0] || "";
    return p.slice(0, 120 - ext.length).trim() + ext;
  }).join("/");
}

// The vault's own words when the client part of a call is not a slug it has.
const NOT_KNOWN = /unknown client slug|need client and (?:area|shoot)|bad path/i;
// These change a client's files, so they only follow a full match of the name.
const WRITES = new Set(["vault_save", "vault_upload_link", "vault_link_videos", "vault_delete"]);
const squash = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

// { body } with the client's slug in place of the name, { ask } when several clients fit, {} when nothing better is known.
// exactOnly: a partial name is asked about, never followed.
async function withSlug(deps, body, exactOnly) {
  const path = /^clients\/([^/]+)\/(.+)$/.exec(String(body.path || ""));
  const typed = String(body.client || (path && path[1]) || "").trim();
  if (!typed) return {};
  let hit;
  try { hit = await deps.findClient(typed); } catch { return {}; }
  if (!hit || !hit.slug) return hit && hit.choices && hit.choices.length ? { ask: `Which client? Options: ${hit.choices.join(", ")}` } : {};
  if (exactOnly && squash(typed) !== squash(hit.slug) && squash(typed) !== squash(hit.name)) return { ask: `Which client? "${typed.slice(0, 60)}" is not a full name. Did you mean ${hit.name}? Nothing was changed; call again with the full name.` };
  if (hit.slug === typed) return {};
  return { body: { ...body, ...(body.client ? { client: hit.slug } : {}), ...(path ? { path: `clients/${hit.slug}/${path[2]}` } : {}) } };
}

// One call to the vault: { out } when it worked, { status, why } when it said no, { lost } when it did not answer.
async function send(deps, pass, body) {
  let res;
  try {
    res = await deps.fetch(deps.url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-syncmate-key": pass },
      body: JSON.stringify(body),
      signal: deps.timeout ? deps.timeout(60000) : undefined,
    });
  } catch (e) {
    return { lost: `Could not reach the Client Vault: ${String((e && e.message) || e).slice(0, 200)}. Try again in a minute.` };
  }
  const raw = await res.text();
  let json = null;
  try { json = JSON.parse(raw); } catch { /* not JSON */ }
  if (!res.ok) return { status: res.status, why: json && (json.error || json.message) ? String(json.error || json.message) : raw.slice(0, 200) };
  return { out: json === null ? raw : JSON.stringify(json, null, 1) };
}
