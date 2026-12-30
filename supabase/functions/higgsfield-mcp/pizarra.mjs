// studio_action "pizarra_*": the design boards of the graphics page (brief, references, fonts, palette, layouts, samples),
// kept in Supabase instead of on a person's own account (AI editor lane request, 9 Dec 2026).
// pizarra_boards lists the clients that have a board; pizarra_board_versions holds every save. A save replaces the whole
// board as a NEW version and the old ones stay, so history only ever grows. Reference images and fonts go in the private
// graphic-kits bucket under pizarra/<client_slug>/, uploaded through a 2 hour link and shown through a 1 hour link.
// Plain JavaScript with no Deno parts, so a unit test can run it. Every action answers an object; studioaction.mjs
// stringifies it. deps (index.ts passes the database and storage):
//   allowed() -> true or false                                        (who may use the pizarra actions)
//   author -> the name to record when made_by is not given
//   id() -> a short random text, used in file names
//   list() -> [{ client_slug, updated_at, version, made_by }]         (every client with a board, newest first)
//   clientNames() -> Map(slug -> client name)
//   latest(slug) -> { version, board, made_by, created_at } | null
//   insertVersion(row) -> { ok: true } | { conflict: true }           (conflict = that version number was taken meanwhile)
//   registerBoard(slug, by)                                           (insert the client into pizarra_boards if new)
//   uploadLink(path) -> { url }                                       (2 hour signed upload link)
//   imageLink(path, seconds) -> { url }                               (signed download link)
//   put(path, bytes, contentType) -> { ok: true } | { exists: true }  (store bytes; never overwrites)
//   read(path) -> { bytes, contentType } | null                       (the stored file)
//   Any dep may return { missing: true } or throw { missing: true } when the tables are not set up yet.
export const MAX_BOARD_CHARS = 1000000;
export const UPLOAD_SECONDS = 7200;
export const IMAGE_SECONDS = 3600;
export const MAX_FILE_BYTES = 6 * 1024 * 1024;
import { clientSlug } from "./clientslug.mjs";
export const PREFIX = "pizarra/";
export const FILE_TYPES = ["png", "jpg", "jpeg", "webp", "gif", "ttf", "otf", "woff", "woff2"];
const clean = (v) => String(v == null ? "" : v).trim();
const NOT_ON = { ok: false, error: "Pizarra boards are not switched on yet (the board tables have not been set up). Nothing was saved." };
const NOT_ALLOWED = { ok: false, error: "The pizarra boards are for Rocio and Sidney. Ask one of them." };
const NO_NAME = { ok: false, error: "Tell me your first name first, so the history says who changed the board. Then I'll do it. (Nothing was saved: pass it as made_by and call this again.)" };
const NEED_SLUG = { ok: false, error: "Give client_slug (the client's short name as the database spells it, letters, digits, dashes)." };
const missing = (r) => !!r && typeof r === "object" && r.missing === true;

export function slugOf(args) {
  const s = clean(args && args.client_slug).toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{0,80}$/.test(s) ? s : "";
}

// A file name that is safe as the last part of a storage path: letters, digits, dot, dash, underscore; a known type.
export function fileNameOf(raw) {
  const base = clean(raw).split(/[\\/]/).pop().replace(/[^A-Za-z0-9._-]/g, "_").replace(/^[._-]+/, "").slice(0, 80);
  const m = /\.([A-Za-z0-9]+)$/.exec(base);
  if (!base || !m || !FILE_TYPES.includes(m[1].toLowerCase())) return "";
  return base;
}

// The one shape a stored picture or font path may have: pizarra/<slug>/<file>. No dots-only parts, no climbing out.
export function pathOk(raw) {
  const p = clean(raw);
  if (p.length > 200 || !p.startsWith(PREFIX)) return false;
  const parts = p.split("/");
  if (parts.length !== 3) return false;
  return /^[a-z0-9][a-z0-9_-]{0,80}$/.test(parts[1]) && /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}$/.test(parts[2]) && !parts[2].includes("..");
}

function boardFrom(args) {
  let b = args && args.board;
  if (typeof b === "string" && b.trim().startsWith("{")) { try { b = JSON.parse(b); } catch { return { error: "board is not valid JSON text." }; } }
  if (!b || typeof b !== "object" || Array.isArray(b)) return { error: "Give board as one JSON object (the whole board, not a piece of it: a save replaces the board)." };
  if (!Object.keys(b).length) return { error: "The board is empty. A save replaces the whole board, so an empty one would wipe it. Give the whole board." };
  const size = JSON.stringify(b).length;
  if (size > MAX_BOARD_CHARS) return { error: `The board is ${size} characters; the limit is ${MAX_BOARD_CHARS}. Keep pictures as uploaded files (pizarra_upload_link) and put only their paths in the board.` };
  return { board: b };
}

async function guard(deps, fn) {
  try {
    if (!(await deps.allowed())) return NOT_ALLOWED;
    return await fn();
  } catch (e) {
    if (e && e.missing) return NOT_ON;
    return { ok: false, error: String((e && e.message) || e).slice(0, 300) };
  }
}

export function pizarraList(deps) {
  return guard(deps, async () => {
    const [rows, names] = await Promise.all([deps.list(), deps.clientNames()]);
    if (missing(rows)) return NOT_ON;
    const nm = names instanceof Map ? names : new Map();
    return { ok: true, count: rows.length, boards: rows.map((r) => ({ client_slug: r.client_slug, name: nm.get(r.client_slug) || r.client_slug, version: r.version, updated: r.updated_at, made_by: r.made_by || null })) };
  });
}

export function pizarraGet(deps, args) {
  return guard(deps, async () => {
    const found = await clientSlug(deps, args);
    if (found.error) return { ok: false, error: found.error };
    const slug = found.slug;
    if (!slug) return NEED_SLUG;
    const b = await deps.latest(slug);
    if (missing(b)) return NOT_ON;
    if (!b) return { ok: true, client_slug: slug, board: null, version: null, message: "This client has no board yet. Build one and save it with pizarra_save." };
    return { ok: true, client_slug: slug, version: b.version, board: b.board, made_by: b.made_by || null, saved_at: b.created_at };
  });
}

export function pizarraSave(deps, args) {
  return guard(deps, async () => {
    const found = await clientSlug(deps, args);
    if (found.error) return { ok: false, error: found.error };
    const slug = found.slug;
    if (!slug) return NEED_SLUG;
    const who = clean((args && (args.made_by || args.who)) || deps.author).slice(0, 80);
    if (!who) return NO_NAME;
    const k = boardFrom(args);
    if (k.error) return { ok: false, error: k.error };
    for (let i = 0; i < 4; i++) {
      const latest = await deps.latest(slug);
      if (missing(latest)) return NOT_ON;
      const next = (latest ? latest.version : 0) + 1;
      const r = await deps.insertVersion({ client_slug: slug, version: next, board: k.board, made_by: who });
      if (missing(r)) return NOT_ON;
      if (r && r.conflict) continue;
      const g = await deps.registerBoard(slug, who);
      if (missing(g)) return NOT_ON;
      return { ok: true, client_slug: slug, version: next, message: `Saved as version ${next}. Older versions are kept.` };
    }
    return { ok: false, error: "Someone else saved this board at the same moment. Nothing was lost; call it again." };
  });
}

export function pizarraUploadLink(deps, args) {
  return guard(deps, async () => {
    const found = await clientSlug(deps, args);
    if (found.error) return { ok: false, error: found.error };
    const slug = found.slug;
    if (!slug) return NEED_SLUG;
    const name = fileNameOf(args && args.name);
    if (!name) return { ok: false, error: `Give name: the file's name ending in one of ${FILE_TYPES.join(", ")} (letters, digits, dots and dashes).` };
    const path = `${PREFIX}${slug}/${clean(deps.id()).replace(/[^A-Za-z0-9]/g, "").slice(0, 12) || "f"}-${name}`;
    if (!pathOk(path)) return { ok: false, error: "That file name cannot be stored. Try a shorter, plainer name." };
    const r = await deps.uploadLink(path);
    if (missing(r)) return NOT_ON;
    return { ok: true, path, upload_url: r.url, expires: "2 hours", how: "PUT the file's bytes to upload_url (header Content-Type: the file's type). Then put path in the board and show it with pizarra_image." };
  });
}

const TYPE_OF = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", ttf: "font/ttf", otf: "font/otf", woff: "font/woff", woff2: "font/woff2" };
export const typeOfName = (name) => TYPE_OF[String(name).split(".").pop().toLowerCase()] || "";

// Bytes from base64 text (plain or a data: link). Returns { bytes } or { error }. The size is checked from the text first,
// so a huge string is never decoded.
export function decodeBase64(raw) {
  let t = clean(raw);
  const m = /^data:[^;,]*;base64,/i.exec(t);
  if (m) t = t.slice(m[0].length);
  t = t.replace(/\s+/g, "");
  if (!t) return { error: "data_base64 is empty." };
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(t) || t.length % 4 === 1) return { error: "data_base64 is not valid base64 text." };
  const approx = Math.floor((t.length * 3) / 4);
  if (approx > MAX_FILE_BYTES + 3) return { error: `The file is about ${Math.round(approx / 1024)} KB; the limit is ${Math.round(MAX_FILE_BYTES / 1024)} KB. Shrink it first (a photo at about 1600 px wide as a JPEG is plenty).` };
  const bin = atob(t);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  if (!bytes.length || bytes.length > MAX_FILE_BYTES) return { error: `The file must be between 1 byte and ${Math.round(MAX_FILE_BYTES / 1024)} KB.` };
  return { bytes };
}
const toBase64 = (bytes) => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };

// Same path and file type rules as the upload link, but the bytes come in the call (for pages that cannot reach a link).
export function pizarraUpload(deps, args) {
  return guard(deps, async () => {
    const found = await clientSlug(deps, args);
    if (found.error) return { ok: false, error: found.error };
    const slug = found.slug;
    if (!slug) return NEED_SLUG;
    const name = fileNameOf(args && args.name);
    if (!name) return { ok: false, error: `Give name: the file's name ending in one of ${FILE_TYPES.join(", ")} (letters, digits, dots and dashes).` };
    const type = typeOfName(name);
    const given = clean(args && args.content_type).toLowerCase();
    if (given && given !== type && !(type === "image/jpeg" && given === "image/jpg")) return { ok: false, error: `content_type ${given.slice(0, 40)} does not match the file name (${name} is ${type}).` };
    const d = decodeBase64(args && args.data_base64);
    if (d.error) return { ok: false, error: d.error };
    const path = `${PREFIX}${slug}/${clean(deps.id()).replace(/[^A-Za-z0-9]/g, "").slice(0, 12) || "f"}-${name}`;
    if (!pathOk(path)) return { ok: false, error: "That file name cannot be stored. Try a shorter, plainer name." };
    const r = await deps.put(path, d.bytes, type);
    if (missing(r)) return NOT_ON;
    if (r && r.exists) return { ok: false, error: "A file with that name was just stored. Call again." };
    return { ok: true, path, bytes: d.bytes.length, content_type: type };
  });
}

export function pizarraImage(deps, args) {
  return guard(deps, async () => {
    const path = clean(args && args.path);
    if (!pathOk(path)) return { ok: false, error: "That is not a pizarra file path. It looks like pizarra/<client_slug>/<file>, as pizarra_upload_link gave it." };
    const asData = args && (args.as_data === true || /^(true|yes|1)$/i.test(clean(args.as_data)));
    if (asData) {
      const f = await deps.read(path);
      if (missing(f)) return NOT_ON;
      if (!f || !f.bytes) return { ok: false, error: "No file at that path (or it is not uploaded yet)." };
      if (f.bytes.length > MAX_FILE_BYTES) return { ok: false, error: `That file is over ${Math.round(MAX_FILE_BYTES / 1024)} KB, too big to send as data. Use pizarra_image without as_data for a link.` };
      return { ok: true, path, content_type: f.contentType || typeOfName(path), data_base64: toBase64(f.bytes) };
    }
    const r = await deps.imageLink(path, IMAGE_SECONDS);
    if (missing(r)) return NOT_ON;
    if (!r || !r.url) return { ok: false, error: "No file at that path (or it is not uploaded yet)." };
    return { ok: true, path, url: r.url, expires: "1 hour" };
  });
}
