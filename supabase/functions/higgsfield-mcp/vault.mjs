// Client Vault actions: studio_action vault_* forward to the edge function client-vault with the CALLER's own pass
// (header x-syncmate-key), never a service key. client-vault does its own pass check and keeps the files; this file
// only maps the action names and tells the person plainly what came back. Plain JavaScript so a unit test can run it.
//
// deps: { pass() -> the caller's pass or null, who (first name, for the shared team pass), url, fetch, timeout(ms),
//         findClient(name) -> { slug, name, choices } (optional),
//         cards(slug) -> the client's calendar cards [{ id, name, scheduled_date, status }],
//         shoot(slug, shoot) -> { card_ids } or null, setShoot(slug, shoot, ids, was) -> false when the list changed meanwhile, log (changelog.mjs) }

import { closeChange, openChange } from "./changelog.mjs";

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
    const safe = safeName(typed);
    // Different names can clean to the same one ("a:b" and "a*b"), so a cleaned name carries a mark of what was typed.
    body.name = safe === typed ? typed : withMark(safe, mark(typed));
    if (body.name !== typed) renamed = `Saved under the name "${body.name}" (the Client Vault does not allow some of the characters or folders in "${typed.slice(0, 160)}"). Tell the person.\n`;
  }
  if (actionName === "vault_link_videos") {
    const stop = await oneCardPerName(deps, body);
    if (stop) return stop;
  }
  // Reading takes the file's path, but it is often asked for by name, the way it was saved. Find that one file.
  if (BY_PATH.has(actionName) && !body.path) {
    const found = await pathByName(deps, pass, body, typedName(args));
    if (found.say) return found.say;
    body.path = found.path;
    delete body.name;
  }
  let got = await send(deps, pass, body);
  // The vault only knows clients by their slug. People type the normal name, so when the vault does not know the
  // client, look the name up and ask once more. A name it already knows is never changed.
  if (NOT_KNOWN.test(got.why || "") && typeof deps.findClient === "function") {
    const fix = await withSlug(deps, body, WRITES.has(actionName));
    if (fix.ask) return fix.ask;
    if (fix.body) got = await send(deps, pass, fix.body);
  }
  if (actionName === "vault_upload_link" && got.out && body.area === "footage") {
    const free = await keepFootage(deps, pass, body, got);
    if (free.note) renamed = free.note;
    got = free.got;
  }
  if (got.lost) return got.lost;
  if (got.why !== undefined) return `The Client Vault said no (${got.status}): ${got.why}`;
  const out = got.out.length > MAX_OUT ? got.out.slice(0, MAX_OUT) + "\n... (cut: ask for one area or one folder at a time)" : got.out;
  return renamed + out;
}

// The vault links a name like "Video 2" to every card called that, in every batch. So each name is turned into its one
// card id here, and when a name fits several cards nothing is linked and the caller picks.
async function oneCardPerName(deps, body) {
  if (!Array.isArray(body.videos) || typeof deps.cards !== "function") return "";
  let cards, slug;
  try {
    slug = await fullSlug(deps, body.client);
    cards = await deps.cards(slug);
  } catch { return "Could not check which cards those video names mean, so nothing was linked. Try again in a minute, or give the card ids."; }
  const choose = [];
  body.videos = body.videos.map((v) => {
    const typed = String(v).trim();
    if (typed.startsWith("p_")) return typed;
    const n = typed.replace(/^video\s*/i, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const named = new RegExp(`^Video ${n}(\\D|$)`, "i");
    const all = cards.filter((c) => named.test(String(c.name || "")));
    const live = all.filter((c) => c.status !== "Archived");
    const hits = live.length ? live : all;
    if (hits.length === 1) return hits[0].id;
    if (hits.length > 1) choose.push({ asked: typed, cards: hits.map((c) => ({ id: c.id, name: c.name, date: c.scheduled_date || null, status: c.status || null })) });
    return typed;
  });
  if (!choose.length) return "";
  return `Nothing was linked: ${choose.length === 1 ? "a name fits" : "some names fit"} more than one card. Pick the right card for each (ask the person if the date and status do not settle it), then call vault_link_videos again with card ids.\n${JSON.stringify(choose)}`;
}

// { path } of the one file with that name in the client's area (context when none is given), or { say } in plain words.
async function pathByName(deps, pass, body, name) {
  const how = 'Give "path" exactly as vault_list or vault_everything shows it.';
  if (!name || !body.client) return { say: how };
  const area = body.area || "context";
  const client = await fullSlug(deps, body.client);
  const listed = await send(deps, pass, { action: "list", client, area, ...(body.who ? { who: body.who } : {}) });
  if (listed.why !== undefined) return { say: `The Client Vault said no (${listed.status}): ${listed.why}` };
  let paths;
  try { paths = JSON.parse(listed.out).files.map((f) => String(f.path)); } catch { return { say: listed.lost || how }; }
  const hits = paths.filter((p) => p === name || p.endsWith(`/${name}`));
  if (hits.length === 1) return { path: hits[0] };
  if (hits.length) return { say: `More than one file is called that. ${how}\n${hits.slice(0, 10).join("\n")}` };
  return { say: `No file called "${name.slice(0, 120)}" in that client's ${area} files. ${how}` };
}

// The slug for a client given as a slug or a full name. A partial name is left as typed, so nothing follows a guess.
async function fullSlug(deps, client) {
  const typed = String(client || "").trim();
  const hit = typeof deps.findClient === "function" ? await deps.findClient(typed) : null;
  return hit && hit.slug && (squash(typed) === squash(hit.slug) || squash(typed) === squash(hit.name)) ? hit.slug : typed;
}

// Takes cards off a shoot folder (restore: true puts them back). Logged in the change log with its undo, before it is saved.
export async function vaultUnlink(deps, args) {
  if (!(await deps.pass())) return "Could not use the Client Vault: your personal pass was not found for this call. Reconnect SyncMate with your personal link and try again.";
  const a = args && typeof args === "object" ? args : {};
  const shoot = String(a.shoot || "").trim();
  const asked = [...new Set([a.videos].flat().map((x) => String(x || "").trim()).filter(Boolean))];
  if (!String(a.client || "").trim() || !shoot || !asked.length) return "Give client, shoot and videos (the card ids to unlink, as vault_everything lists them). Nothing was changed.";
  const restore = a.restore === true;
  let client, row, known;
  try {
    client = await fullSlug(deps, a.client);
    row = await deps.shoot(client, shoot);
    if (row && restore) known = new Set((await deps.cards(client)).map((c) => c.id));
  } catch { return "Could not read that footage folder, so nothing was changed. Try again in a minute."; }
  if (!row) return `No footage folder "${shoot.slice(0, 60)}" for that client (give the full client name). Nothing was changed.`;
  const linked = row.card_ids || [];
  const ids = asked.filter((id) => (restore ? known.has(id) && !linked.includes(id) : linked.includes(id)));
  if (!ids.length) return `Nothing to ${restore ? "put back" : "unlink"}. Cards linked to ${shoot} now: ${linked.join(", ") || "none"}. Give card ids.`;
  const after = restore ? [...linked, ...ids] : linked.filter((id) => !ids.includes(id));
  const undo = { client, shoot, videos: ids, ...(restore ? {} : { restore: true }) };
  const change = await openChange(deps, { action: "vault_unlink_videos", client, lines: [`${restore ? "Linked" : "Unlinked"} footage folder ${shoot}: ${ids.join(", ")}`], undo });
  if (change.error) return change.error;
  let wrote;
  try { wrote = await deps.setShoot(client, shoot, after, linked); } catch {
    await closeChange(deps, change.id, { saved: 0, of: 1, results: { error: "write not confirmed" }, undo });
    return "The change was not confirmed as saved. Check the folder with vault_everything before trying again.";
  }
  if (wrote === false) {
    await closeChange(deps, change.id, { saved: 0, of: 1, results: { error: "folder changed meanwhile" }, undo: null });
    return "Someone else changed that folder's cards at the same moment, so nothing was changed. Call this again.";
  }
  await closeChange(deps, change.id, { saved: 1, of: 1, results: null, undo });
  return JSON.stringify({ shoot, [restore ? "linked_again" : "unlinked"]: ids, linked_now: after, change_id: change.id, undo: { action: "vault_unlink_videos", args: undo } });
}

// The vault replaces raw footage sent again under a name it has, and keeps no old copy. So when the name is taken,
// ask for a link under the next free one. If the folder cannot be read, no link is handed out.
async function keepFootage(deps, pass, body, got) {
  let link, list;
  try { link = JSON.parse(got.out); } catch { return { got }; }
  const at = /^clients\/([^/]+)\/footage\/[^/]+\/(.+)$/.exec(String(link.path || ""));
  if (!at) return { got };
  const listed = await send(deps, pass, { action: "list", client: at[1], area: "footage", ...(body.who ? { who: body.who } : {}) });
  try { list = JSON.parse(listed.out).files.map((f) => f.path); } catch { return { got: { lost: "Could not check whether that footage name is already taken, so no upload link was made. Try again in a minute." } }; }
  const folder = link.path.slice(0, -at[2].length);
  if (!list.includes(link.path)) return { got };
  let n = 2;
  while (list.includes(folder + withMark(at[2], n))) n++;
  const name = withMark(at[2], n);
  return { got: await send(deps, pass, { ...body, client: at[1], name }), note: `A file called "${at[2]}" is already there and would have been replaced, so this one is saved as "${name}". Tell the person.\n` };
}

// "clip.mp4" + 2 -> "clip-2.mp4", kept inside 120 characters.
function withMark(name, extra) {
  const parts = name.split("/");
  const file = parts.pop();
  const ext = /\.[A-Za-z0-9]{1,8}$/.exec(file)?.[0] || "";
  const tail = `-${extra}${ext}`;
  return [...parts, file.slice(0, file.length - ext.length).slice(0, 120 - tail.length).trim() + tail].join("/");
}

function mark(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0").slice(0, 6);
}

const NAMED = new Set(["vault_save", "vault_upload_link"]);
const BY_PATH = new Set(["vault_read", "vault_download_link"]);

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
