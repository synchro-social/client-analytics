// The connector's shared tools, as studio_action actions: tool_save, tool_list,
// tool_get. A client kit or a tool a session made is saved once and every
// teammate's Claude gets the latest. Plain JavaScript with no Deno parts, so a
// unit test can run it; index.ts passes in the database as deps:
//   deps.get(name) -> row | null
//   deps.insert(row), deps.update(name, patch)
//   deps.list(client|null) -> rows without the bundle, newest first
//   deps.author -> who is calling (a member name, or "First (team)")
// Version history (optional; without these deps, or without the table, saves work as before):
//   deps.latestVersion(name) -> { version } | null
//   deps.insertVersion(row) -> { ok: true } | { conflict: true }   (conflict = that number was taken meanwhile)
//   deps.versions(name, limit) -> rows newest first, without the bundle: { version, made_by, note, created_at, size }
//   deps.version(name, n) -> { version, what, use, client, bundle, made_by, note, created_at } | null
//   Any of them may throw { missing: true } when the version table is not set up yet.

export const BUNDLE_MAX = 20_000;
export const NAME_RE = /^[a-z0-9][a-z0-9._-]{0,59}$/;
const LIST_LIMIT = 60;

// A bundle that looks like it holds a key is refused before anything is written.
const SECRET_PATTERNS = [
  /(?:password|passwd|api[_-]?key|secret|token|[_-]key)\w*["']?\s*[:=]\s*["'][^"'\s]{12,}["']/i,
  // Unquoted .env and shell style values: API_KEY=abcdefghijklmnop1234
  /(?:password|passwd|api[_-]?key|secret|token|[_-]key)\w*\s*[:=]\s*[^\s"'`(){}\[\],;]{12,}/i,
  /\b(?:sk|pk|rk|ghp|gho|ghs|github_pat|xox[abprs])[-_][A-Za-z0-9_-]{16,}/,
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bBearer\s+[A-Za-z0-9._~+/-]{24,}/,
];
export const looksLikeKey = (text) => SECRET_PATTERNS.some((re) => re.test(String(text)));

const when = (t) => {
  const d = new Date(String(t));
  return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 16).replace("T", " ") + " UTC" : "unknown time";
};
const text = (v, max) => String(v == null ? "" : v).trim().slice(0, max);

// Keeps this save as the next version of the tool. A tool that predates versions is kept as version 1 first.
// Returns the version number, null when versions are not set up, or "failed" on any other trouble.
// A save never fails because of its history.
async function recordVersion(deps, name, row, prev, note) {
  if (typeof deps.latestVersion !== "function" || typeof deps.insertVersion !== "function") return null;
  try {
    for (let i = 0; i < 4; i++) {
      const latest = await deps.latestVersion(name);
      let n = latest ? latest.version : 0;
      if (!latest && prev) {
        const seed = await deps.insertVersion({ name, version: 1, what: prev.what, use: prev.use, client: prev.client || null, bundle: prev.bundle, made_by: prev.member, note: "First version (as it was before versions)", created_at: prev.updated_at || prev.created_at || new Date().toISOString() });
        if (seed && seed.conflict) continue;
        n = 1;
      }
      const r = await deps.insertVersion({ name, version: n + 1, what: row.what, use: row.use, client: row.client || null, bundle: row.bundle, made_by: deps.author, note: note || null });
      if (r && r.conflict) continue;
      return n + 1;
    }
    return "failed";
  } catch (e) {
    return e && e.missing ? null : "failed";
  }
}
const versionNote = (v) => (v === null ? "" : v === "failed" ? " (Could not keep this save in the version history.)" : ` Saved as version ${v}. Every version is kept: tool_history lists them, tool_undo brings one back.`);

// A client kit ("kit-<client>") belongs to the team: every save keeps the old version and any version can be brought back,
// so anyone may update it. Before 16 Dec 2026 only the first maker could, and about half of all kit saves were refused.
const isTeamKit = (name) => /^kit-/.test(name);

export async function toolSave(deps, args) {
  const name = text(args.name, 80).toLowerCase().replace(/\s+/g, "-");
  if (!NAME_RE.test(name)) return "Give a name for the tool: lowercase letters, numbers, dots, dashes or underscores, up to 60 characters (for example \"kit-example-client\").";
  const what = text(args.what, 301);
  const use = text(args.use, 601);
  if (!what) return "Give what: one line saying what the tool is.";
  if (what.length > 300) return "Refused: what is too long, keep it to 300 characters.";
  if (!use) return "Give use: when and how someone should use the tool.";
  if (use.length > 600) return "Refused: use is too long, keep it to 600 characters.";
  const client = text(args.client, 81);
  if (client.length > 80) return "Refused: client is too long, keep it to 80 characters.";
  const bundle = typeof args.bundle === "string" ? args.bundle : "";
  if (!bundle.trim()) return "Give bundle: the tool's text (from the kit bundler).";
  if (bundle.length > BUNDLE_MAX) return `Refused: the bundle is ${bundle.length} characters; the limit is ${BUNDLE_MAX}. Trim it and save again.`;
  if (looksLikeKey(bundle) || looksLikeKey(what) || looksLikeKey(use)) {
    return "Refused: the text looks like it holds a key, token or password. Take it out (keys never go in a shared tool) and save again.";
  }
  const row = { name, what, use, client: client || null, bundle, member: deps.author };
  const have = await deps.get(name);
  if (have) {
    if (have.member !== deps.author && !isTeamKit(name)) return `Refused: the name "${name}" is already used by ${have.member}. Pick another name, or ask ${have.member} to update theirs.`;
    // An update keeps the kit's client when the save names none.
    row.client = row.client || have.client || null;
    // A teammate's overwrite must be undoable: the version is recorded first, and with no version nothing is changed.
    const other = have.member !== deps.author;
    const first = other ? await recordVersion(deps, name, row, have, "") : undefined;
    if (other && (first === null || first === "failed")) return `Refused: "${name}" belongs to ${have.member}'s kit list and this save could not be kept in its version history, so it could not be undone. Nothing was changed. Try again in a minute.`;
    await deps.update(name, { what, use, client: row.client, bundle, updated_at: new Date().toISOString() });
    const v = other ? first : await recordVersion(deps, name, row, have, "");
    return `Updated the shared tool "${name}" (${bundle.length} characters). Everyone's Claude gets this version with tool_get.${versionNote(v)}`;
  }
  await deps.insert(row);
  const v = await recordVersion(deps, name, row, null, "");
  return `Saved the shared tool "${name}" (${bundle.length} characters). Everyone's Claude can now list it with tool_list and get it with tool_get.${versionNote(v)}`;
}

export async function toolList(deps, args) {
  const client = text(args.client, 80);
  // Matched without case, spaces or hyphens, so "First Last" finds a kit saved for "first-last".
  const squash = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const all = await deps.list(null);
  const rows = client ? all.filter((r) => squash(r.client) === squash(client)) : all;
  if (!rows.length) return client ? `No shared tools for "${client}" yet.` : "No shared tools saved yet.";
  const offset = Math.max(0, Math.floor(Number(args.offset)) || 0);
  const shown = rows.slice(offset, offset + LIST_LIMIT);
  if (!shown.length) return `No shared tools from number ${offset + 1}: there are ${rows.length}.`;
  const lines = shown.map((r) =>
    `- ${r.name}: ${r.what} | use: ${r.use} | client: ${r.client || "any"} | made by ${r.member} | ${r.status} | ${when(r.updated_at || r.created_at)}`);
  const left = rows.length - (offset + shown.length);
  const more = left > 0 ? `\n(${left} more: call tool_list again with offset ${offset + shown.length}.)` : "";
  return `Shared tools ${offset + 1} to ${offset + shown.length} of ${rows.length}, newest first:\n${lines.join("\n")}${more}\nGet one with tool_get {name}.`;
}

export async function toolGet(deps, args) {
  const name = text(args.name, 80).toLowerCase().replace(/\s+/g, "-");
  if (!name) return "Give name: the tool to get (see tool_list).";
  const row = await deps.get(name);
  if (!row) return `Could not find a shared tool called "${name}". Use tool_list to see the names.${name.startsWith("kit-") ? " A client's graphic kit (covers, title graphics) is not a shared tool: read it with studio_action graphic_kit, args client_slug." : ""}`;
  return `Shared tool "${row.name}" (${row.status}), made by ${row.member}, saved ${when(row.updated_at || row.created_at)}.\nWhat: ${row.what}\nUse: ${row.use}\nClient: ${row.client || "any"}\n--- bundle ---\n${row.bundle}`;
}

const NOT_ON = "Refused: tool versions are not switched on yet (the version table has not been set up). Nothing was changed.";
const nameOf = (args) => text(args.name, 80).toLowerCase().replace(/\s+/g, "-");

export async function toolHistory(deps, args) {
  const name = nameOf(args);
  if (!name) return "Give name: the tool to show the versions of (see tool_list).";
  if (typeof deps.versions !== "function") return NOT_ON;
  const limit = Math.min(Math.max(parseInt(args.limit, 10) || 20, 1), 100);
  let rows;
  try { rows = await deps.versions(name, limit); } catch (e) {
    if (e && e.missing) return NOT_ON;
    return `Could not read the versions: ${String((e && e.message) || e).slice(0, 200)}`;
  }
  if (!rows.length) return `No saved versions for "${name}". Use tool_list to see the names.`;
  const lines = rows.map((r) => `- version ${r.version} | ${when(r.created_at)} | ${r.made_by || "unknown"} | ${r.size == null ? "?" : r.size} characters${r.note ? " | " + r.note : ""}`);
  return `Versions of "${name}", newest first (version ${rows[0].version} is live):\n${lines.join("\n")}\nBring one back with tool_undo {name, to_version}.`;
}

export async function toolUndo(deps, args) {
  const name = nameOf(args);
  if (!name) return "Give name: the tool to bring a version back for (see tool_list).";
  const to = Number(args.to_version);
  if (!Number.isInteger(to) || to < 1) return "Give to_version: the version number to bring back (see tool_history).";
  if (typeof deps.version !== "function") return NOT_ON;
  const have = await deps.get(name);
  if (!have) return `Could not find a shared tool called "${name}". Use tool_list to see the names.`;
  if (have.member !== deps.author && !isTeamKit(name)) return `Refused: the name "${name}" belongs to ${have.member}. Ask ${have.member} to undo it.`;
  let old;
  try { old = await deps.version(name, to); } catch (e) {
    if (e && e.missing) return NOT_ON;
    return `Could not read the version: ${String((e && e.message) || e).slice(0, 200)}`;
  }
  if (!old) return `Refused: there is no version ${to} of "${name}". Use tool_history to see the versions.`;
  const row = { what: old.what, use: old.use, client: old.client || null, bundle: old.bundle };
  await deps.update(name, { ...row, updated_at: new Date().toISOString() });
  const v = await recordVersion(deps, name, row, have, `Undo: back to version ${to}`);
  const saved = typeof v === "number" ? `saved as version ${v}` : "live now";
  return `Version ${to} of "${name}" is live again, ${saved}. Nothing was deleted; every version is still in the history.${v === "failed" ? " (Could not keep this undo in the version history.)" : ""}`;
}
