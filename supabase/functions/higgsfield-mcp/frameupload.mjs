// studio_action "frame_plan", "frame_upload", "frame_version" and "frame_finish": put a client's finished videos
// into the client's Frame.io folder, optionally stacked as a new version on top of the old file, then share the folder.
// Built on frameuploadtest.mjs (the live write test): same folder search (CLIENTS project > "<year>" > "<N>. <Month> <year>" >
// client folder; a missing folder for the current or asked month is made on go, never an older month used instead), same Frame.io V4 calls through deps.call. The cloud NEVER gets file bytes: frame_upload returns one-time
// upload addresses and the person's PC helper PUTs the bytes. Nothing in Frame.io is ever deleted, renamed or overwritten.
// Plain JavaScript with no Deno parts, so a unit test can run it. deps (same object as the write test's, plus an optional clock):
//   allowed()                          -> true or false (Sidney's and Kasper's own links only)
//   call(method, path, body)           -> { status, json, text } for one Frame.io V4 call (path starts with /accounts), or throws
//   now()                              -> milliseconds (optional; Date.now by default)
//   today()                            -> a Date, which month it is (optional; the real date by default)
//
// V4 FIELD NAMES NOT YET CONFIRMED LIVE (each sits in ONE small function below so a live failure is a one-line fix; every
// failure answers with Frame.io's status and message, never a key or token):
//   * stack call:   POST /accounts/{a}/folders/{folder}/version_stacks  body {data:{file_ids:[old,new]}}   (createStack; the order in
//                   file_ids that puts the NEW file on top is assumed to be [old,new], as asked; check the first real stack)
//   * add to stack: PATCH /accounts/{a}/files/{new}/move  body {data:{parent_id:<stack id>}}                (moveInto; documented, untested for stacks)
//   * reorder:      PATCH /accounts/{a}/version_stacks/{stack}/versions  body {data:{target_file_id,move_to:"top"}}  (moveToTop)
//   * stack read:   GET /accounts/{a}/version_stacks/{id} and .../children (oldest to newest assumed)       (stackInfo, stackKids)
//   * file status:  data.status on a file ("created"/"uploaded"/"processing" are not finished)              (fileState)
//   * file parent:  data.parent_id on a file                                                               (fileInfo)
//   * shares:       GET/POST /accounts/{a}/projects/{project}/shares, body {data:{name,access,asset_ids}},
//                   the short link in data.short_url (must start https://f.io/)                              (listShares, makeShare)
// local_upload (name, file_size -> upload_urls[], media_type) is the same call the live write test already uses.

import { Step, ask, clean, findProject, folderIn, isFolder, listAll, safeText, same, squash } from "./frameuploadtest.mjs";

export const MAX_FILES = 40;
export const MAX_BYTES = 20 * 1024 * 1024 * 1024;
export const STACKS_PER_MINUTE = 9; // Frame.io allows 10 a minute; keep one spare
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHORT_LINK = /^https:\/\/f\.io\/[A-Za-z0-9_-]+$/;
const NOT_DONE = new Set(["created", "uploading", "uploaded", "processing", "queued", "pending", "transcoding"]);
const BROKEN = new Set(["failed", "error", "errored", "upload_failed"]);
const NOT_ALLOWED = "Refused: Frame.io is not switched on for this link or this name. Nothing was changed. On the shared team link, pass the person's first name as \"who\" and call this again.";

const stackTimes = [];     // when this server last made stacks (best effort: it forgets on restart, Frame.io's own 429 is the real limit)
const stackedOld = new Set(); // old file ids stacked by this server
export function resetPacing() { stackTimes.length = 0; stackedOld.clear(); }

const nameOf = (x) => clean(x && x.name);
const mb = (n) => (n >= 1048576 ? `${Math.round((n / 1048576) * 10) / 10} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const failText = (e) => (e instanceof Step ? e.message : null);

// ---------- one-function Frame.io calls ----------

const fileInfo = async (deps, acct, id) => {
  const r = await ask(deps, "reading a file", "GET", `/accounts/${acct}/files/${id}`);
  const d = (r.json && r.json.data) || {};
  return { id: clean(d.id) || id, name: nameOf(d), parent: clean(d.parent_id), status: clean(d.status).toLowerCase(), type: clean(d.type) };
};
// A stack id or a file id: { id, name, parent, status, type } or null when Frame.io has no such version stack (404).
const stackInfo = async (deps, acct, id) => {
  let r;
  try { r = await deps.call("GET", `/accounts/${acct}/version_stacks/${id}`); } catch (e) { throw new Step(`Failed at reading a version stack: Frame.io did not answer (${safeText({ text: e && e.message }) || "no reason given"}).`); }
  if (r && (r.status === 404 || r.status === 422)) return null; // Frame answers 422 "not a ..." when the id is of another kind
  if (!r || r.status < 200 || r.status >= 300) throw new Step(`Failed at reading a version stack: Frame.io answered ${r && r.status ? r.status : "nothing"}${safeText(r) ? ` (${safeText(r)})` : ""}.`);
  const d = (r.json && r.json.data) || {};
  return { id: clean(d.id) || id, name: nameOf(d), parent: clean(d.parent_id), status: "", type: "version_stack" };
};
const stackKids = (deps, acct, stackId) => listAll(deps, "reading the versions in the stack", `/accounts/${acct}/version_stacks/${stackId}/children`);
const moveInto = (deps, acct, fileId, parentId) => deps.call("PATCH", `/accounts/${acct}/files/${fileId}/move`, { data: { parent_id: parentId } });
const moveToTop = (deps, acct, stackId, fileId) => deps.call("PATCH", `/accounts/${acct}/version_stacks/${stackId}/versions`, { data: { target_file_id: fileId, move_to: "top" } });
const fileState = (status) => (BROKEN.has(status) ? "broken" : NOT_DONE.has(status) ? "waiting" : "done");
const createStack = (deps, acct, folder, oldId, newId) =>
  deps.call("POST", `/accounts/${acct}/folders/${folder}/version_stacks`, { data: { file_ids: [oldId, newId] } });
const listShares = (deps, acct, project) => listAll(deps, "reading the project's shares", `/accounts/${acct}/projects/${project}/shares`);
const makeShare = (deps, acct, project, name, folderId) =>
  ask(deps, "making the share", "POST", `/accounts/${acct}/projects/${project}/shares`, { data: { type: "asset", name, access: "public", asset_ids: [folderId] } });

// ---------- trial versions: Trials > Video N inside the client's batch folder ----------

export const TRIALS_FOLDER = "Trials";
// trial_of is the source video's label, e.g. "Video 1" (a bare number becomes "Video 1"). Null when not a trial upload.
export function trialLabel(raw) {
  const t = clean(raw);
  if (!t) return { label: "" };
  if (/^\d{1,3}$/.test(t)) return { label: "Video " + Number(t) };
  if (t.length > 60 || /[\\/]/.test(t)) return { error: 'Fix trial_of: the source video\'s label, like "Video 1" (no slashes).' };
  return { label: t };
}
// Looks for Trials > label under the client folder. { trials|null, sub|null, subKids|null }. Reads only.
async function findTrial(deps, where, label) {
  const trials = (where.kids || []).find((k) => isFolder(k) && same(k.name, TRIALS_FOLDER)) || null;
  if (!trials) return { trials: null, sub: null, subKids: null };
  const inTrials = await folderIn(deps, 'reading the "Trials" folder', where.acct, clean(trials.id));
  const sub = inTrials.find((k) => isFolder(k) && same(k.name, label)) || null;
  return { trials, sub, subKids: sub ? await folderIn(deps, `reading the "${label}" folder`, where.acct, clean(sub.id)) : null };
}
async function makeFolder(deps, acct, parentId, name, what) {
  const made = await ask(deps, what, "POST", `/accounts/${acct}/folders/${parentId}/folders`, { data: { name } });
  const f = (made.json && made.json.data) || {};
  if (!clean(f.id)) throw new Step(`Failed at ${what}: Frame.io answered ${made.status} but gave no folder. Check Frame.io before trying again.`);
  return f;
}

// ---------- finding the client's folder ----------

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const NAMED_MONTH = /^(?:\d{1,2}\s*[.\-_)]*\s*)?([a-z]{3,9})\.?,?\s*(20\d\d)?$/i;
const isYear = (f) => isFolder(f) && /^20\d\d$/.test(clean(f.name));
const monthName = (t) => `${t.m}. ${MONTHS[t.m - 1]} ${t.y}`;
// "11. November 2026", "12. Dec", "December 2026" -> { m, y } (y is 0 when not written). Null when it is not a month.
export function readMonth(raw) {
  const hit = NAMED_MONTH.exec(clean(raw));
  if (!hit) return null;
  const m = MONTHS.findIndex((x) => x.toLowerCase().startsWith(hit[1].toLowerCase())) + 1;
  return m ? { m, y: Number(hit[2]) || 0 } : null;
}
// The month it is now for the team (Costa Rica, UTC-6).
function thisMonth(deps) {
  const d = new Date((typeof deps.today === "function" ? deps.today() : new Date()).getTime() - 6 * 3600000);
  return { m: d.getUTCMonth() + 1, y: d.getUTCFullYear() };
}
// The month a person asked for ("12", "December", "December 2026"). Without a year: up to two months ahead, else the latest past one.
function askedMonth(raw, now) {
  const t = clean(raw);
  const got = /^(?:[1-9]|0[1-9]|1[0-2])$/.test(t) ? { m: Number(t), y: 0 } : readMonth(t);
  if (!got || got.y) return got;
  const ahead = (got.m - now.m + 12) % 12;
  return { m: got.m, y: ahead <= 2 ? now.y + (got.m < now.m ? 1 : 0) : now.y - (got.m > now.m ? 1 : 0) };
}

// { acct, project, months (searched, newest first), clientFolder|null, inMonth, target, old, similar, odd, kids|null }
// target is where a new client folder goes: { name, id ("" when it must be made), yearId ("" when it must be made), year }.
async function locate(deps, client, month) {
  const now = thisMonth(deps);
  const asked = clean(month) ? askedMonth(month, now) : null;
  if (clean(month) && !asked) throw new Step(`Failed: "${clean(month).slice(0, 40)}" is not a month. Give a month name or number. Nothing was changed.`);
  const want = asked || now;
  const { acct, root, project } = await findProject(deps);
  const years = (await folderIn(deps, "reading the project's folders", acct, root)).filter(isYear);
  // In January and February last year's folders are still in use.
  const look = new Set(asked ? [want.y] : now.m <= 2 ? [now.y, now.y - 1] : [now.y]);
  const all = [], odd = [];
  for (const y of years.filter((f) => look.has(Number(clean(f.name))))) {
    for (const f of (await folderIn(deps, `reading the "${nameOf(y)}" folder`, acct, clean(y.id))).filter(isFolder)) {
      const got = readMonth(f.name);
      if (got && (!got.y || got.y === Number(clean(y.name)))) all.push({ f, m: got.m, y: Number(clean(y.name)) }); else odd.push(nameOf(f));
    }
  }
  all.sort((a, b) => (b.y - a.y) || (b.m - a.m));
  const isWanted = (x) => x.m === want.m && x.y === want.y;
  const hitMonth = all.find(isWanted);
  const year = years.find((f) => Number(clean(f.name)) === want.y);
  const target = { name: hitMonth ? nameOf(hitMonth.f) : monthName(want), id: hitMonth ? clean(hitMonth.f.id) : "", yearId: year ? clean(year.id) : "", year: String(want.y) };
  const search = asked ? all.filter(isWanted) : all;
  const base = { acct, root, project, months: search.map((x) => x.f), target, odd };
  const similar = [], me = squash(client);
  for (const x of search) {
    const inside = (await folderIn(deps, `reading the "${nameOf(x.f)}" folder`, acct, clean(x.f.id))).filter(isFolder);
    const hit = inside.find((f) => squash(f.name) === me);
    if (hit) return { ...base, clientFolder: hit, inMonth: nameOf(x.f), old: !asked && !isWanted(x), similar: [], kids: await folderIn(deps, "reading the client folder", acct, clean(hit.id)) };
    for (const f of inside) { const n = squash(f.name); if (Math.min(n.length, me.length) >= 4 && (n.includes(me) || me.includes(n))) similar.push(`"${nameOf(f)}" in "${nameOf(x.f)}" (folder_id: ${clean(f.id)})`); }
  }
  return { ...base, clientFolder: null, inMonth: "", old: false, similar, kids: null };
}
// Things the person should see before saying go.
function monthNotes(where) {
  if (where.direct) return [];
  const out = [];
  if (where.old) out.push(`Check the month: this is an older month's folder. Right for changes to that batch. For a new batch, call again with month "${where.target.name.replace(/^\d+\.\s*/, "")}".`);
  if (where.similar.length) out.push(`A folder with a similar name is already there: ${where.similar.slice(0, 5).join("; ")}. If that is this client, use its folder_id instead of making a new folder.`);
  if (!where.clientFolder && where.odd.length) out.push(`Folders not read as a month: ${where.odd.slice(0, 10).join(", ")}.`);
  return out;
}
const newPlace = (where) => `"${where.target.name}"${where.target.id ? "" : " (that month folder is missing, so it is made too)"}`;

// ---------- any folder in the CLIENTS project (folder_id) or the folder of an old file (old_file_id) ----------

const FOLDER_DEPTH = 14;
const folderInfo = async (deps, acct, id) => {
  const d = ((await ask(deps, "reading a folder", "GET", `/accounts/${acct}/folders/${id}`)).json || {}).data || {};
  return { id: clean(d.id) || id, name: nameOf(d), parent: clean(d.parent_id) };
};
// The folder, only when it sits somewhere inside the CLIENTS project (any depth, subfolders included). Throws a Step otherwise.
async function insideClients(deps, acct, root, folderId) {
  const f = await folderInfo(deps, acct, folderId);
  const top = clean(root).toLowerCase();
  if (f.id.toLowerCase() === top) throw new Step("Stopped: that is the top of the CLIENTS project, not a client's folder. Nothing was changed.");
  let cur = f;
  for (let i = 0; i < FOLDER_DEPTH && cur.parent; i++) {
    if (cur.parent.toLowerCase() === top) return f;
    cur = await folderInfo(deps, acct, cur.parent);
  }
  throw new Step("Stopped: that folder is not inside the CLIENTS project, so I will not put anything in it. Nothing was changed.");
}
// null when neither folder_id nor old_file_id is given. Otherwise { where, oldRef|null } with a where like locate()'s, for that folder.
// old_file_id may be a loose file, a file inside a version stack, or a stack id: oldRef is the file or stack a new version goes on.
async function resolveDirect(deps, a) {
  const fid = clean(a.folder_id), oid = clean(a.old_file_id);
  if (!fid && !oid) return null;
  if (fid && !UUID.test(fid)) throw new Step("Fix folder_id: a Frame.io folder id (folder_id from frame_plan). Nothing was changed.");
  if (oid && !UUID.test(oid)) throw new Step("Fix old_file_id: a Frame.io file or version stack id (from frame_plan). Nothing was changed.");
  const { acct, project, root } = await findProject(deps);
  let folderId = fid, oldRef = null;
  if (oid) {
    const o = await readOld(deps, acct, oid);
    let ref = o;
    if (o.type !== "version_stack" && o.parent) { const s = await stackInfo(deps, acct, o.parent); if (s) ref = s; }
    folderId = ref.type === "version_stack" ? ref.parent : o.parent;
    if (!folderId) throw new Step("Stopped: Frame.io did not say which folder that old file is in. Nothing was changed.");
    if (fid && fid.toLowerCase() !== folderId.toLowerCase()) throw new Step("Stopped: folder_id and the old file's own folder are different. Give only one of them, or the matching pair. Nothing was changed.");
    oldRef = { id: ref.id, type: ref.type === "version_stack" ? "version_stack" : "file", name: ref.name || o.name };
  }
  const folder = await insideClients(deps, acct, root, folderId);
  const kids = await folderIn(deps, "reading the folder", acct, folder.id);
  return { where: { acct, project, months: [], clientFolder: folder, inMonth: "", kids, direct: true }, oldRef };
}

// For each wanted file name, the existing same-name files or stacks in the client folder.
function matchesFor(kids, names) {
  const out = [];
  for (const n of names) {
    const old = (kids || []).filter((k) => k && (k.type === "file" || k.type === "version_stack") && same(k.name, n)).map((k) => ({ id: clean(k.id), type: k.type }));
    if (old.length) out.push({ name: n, old });
  }
  return out;
}

const describe = (where) => where.direct ? `the folder "${nameOf(where.clientFolder)}" you pointed at` : where.clientFolder
  ? `found in "${where.inMonth}"`
  : `not there yet; it would be made in ${newPlace(where)} (looked in: ${where.months.map(nameOf).join(", ") || "no month folder found"})`;

function parseFiles(raw) {
  if (!Array.isArray(raw) || !raw.length) return { error: "Give files: a list like [{name, size}] of the finished videos to upload (size in bytes)." };
  if (raw.length > MAX_FILES) return { error: `At most ${MAX_FILES} files in one go; split the list.` };
  const files = [];
  for (const f of raw) {
    const name = clean(f && f.name);
    const size = Number(f && f.size);
    if (!name || /[\\/]/.test(name) || name.length > 200) return { error: `Fix this file name: "${name.slice(0, 60)}" (needs a plain file name, no folders).` };
    if (!Number.isInteger(size) || size < 1 || size > MAX_BYTES) return { error: `Fix the size of "${name.slice(0, 60)}": whole bytes, at least 1 and at most 20 GB.` };
    files.push({ name, size, type: clean(f && f.type) });
  }
  const seen = new Set();
  for (const f of files) {
    if (seen.has(f.name.toLowerCase())) return { error: `Fix this: "${f.name.slice(0, 60)}" is in the list twice. Rename one or drop it, then ask again.` };
    seen.add(f.name.toLowerCase());
  }
  return { files };
}

const gate = async (deps) => ((await deps.allowed()) ? "" : NOT_ALLOWED);

// ---------- frame_plan ----------

export async function framePlan(deps, args) {
  const a = args && typeof args === "object" ? args : {};
  const no = await gate(deps); if (no) return no;
  let client = clean(a.client);
  const isDirect = !!(clean(a.folder_id) || clean(a.old_file_id));
  if (!client && !isDirect) return "Give client: the client's name as it is written in the Frame.io folder (or folder_id / old_file_id to point at a folder). Nothing was changed.";
  const tl = trialLabel(a.trial_of); if (tl.error) return tl.error;
  if (isDirect && tl.label) return "Fix this: trial_of cannot be combined with folder_id or old_file_id. Nothing was changed.";
  let names = [];
  if (a.files != null) { const p = parseFiles(a.files); if (p.error) return p.error; names = p.files.map((f) => f.name); }
  try {
    const dir = await resolveDirect(deps, a);
    const where = dir ? dir.where : await locate(deps, client, a.month);
    if (!client) client = nameOf(where.clientFolder);
    const lines = [`Frame.io plan for ${client} (read only, nothing changed):`, `${dir ? "Folder" : "Client folder"}: ${describe(where)}.`, ...monthNotes(where)];
    if (dir && dir.oldRef) lines.push(`The old ${dir.oldRef.type === "version_stack" ? "version stack" : "file"} ${dir.oldRef.name || ""} (${dir.oldRef.id}) is in the folder "${nameOf(where.clientFolder)}" (folder_id: ${clean(where.clientFolder.id)}). A new file uploaded there stacks on it.`);
    if (where.kids) {
      const files = where.kids.filter((k) => k && k.type === "file"), stacks = where.kids.filter((k) => k && k.type === "version_stack"), dirs = where.kids.filter(isFolder);
      lines.push(`It holds ${files.length} file(s), ${stacks.length} version stack(s) and ${dirs.length} folder(s).`);
      const top = where.kids.filter((k) => k && k.name).slice(0, 25);
      const counts = new Map();
      for (const k of top.filter((x) => x.type === "version_stack").slice(0, 15)) {
        try { counts.set(clean(k.id), (await stackKids(deps, where.acct, clean(k.id))).length); } catch (e) { if (!failText(e)) throw e; }
      }
      const stackTag = (k) => ` (stack, stack_id: ${clean(k.id)}, ${counts.has(clean(k.id)) ? `${counts.get(clean(k.id))} version(s)` : "versions not counted"})`;
      const shown = top.map((k) => `- ${nameOf(k)}${k.type === "folder" ? " (folder)" : k.type === "version_stack" ? stackTag(k) : ""}`);
      if (shown.length) lines.push(...shown, where.kids.length > 25 ? `...and ${where.kids.length - 25} more.` : "");
      lines.push(`folder_id: ${clean(where.clientFolder.id)}`);
    }
    let nameKids = where.kids;
    if (tl.label) {
      const t = where.kids ? await findTrial(deps, where, tl.label) : { trials: null, sub: null, subKids: null };
      nameKids = t.subKids;
      lines.push(`Trial layout: "${TRIALS_FOLDER}" > "${tl.label}" inside the client folder.`,
        where.clientFolder ? (t.trials ? `"${TRIALS_FOLDER}" exists${t.sub ? `; "${tl.label}" exists and holds ${t.subKids.length} item(s)` : `; "${tl.label}" is not there yet and would be made`}.` : `"${TRIALS_FOLDER}" is not there yet and would be made, with "${tl.label}" inside.`) : "The client folder is not there yet, so all three would be made.");
      if (t.sub) lines.push(`trial folder_id: ${clean(t.sub.id)}`);
    }
    if (names.length) {
      const m = matchesFor(nameKids, names);
      if (!m.length) lines.push("None of the files you listed has the same name as something already there, so there is nothing to stack on.");
      else lines.push(`Same name already there (stack candidates): ${m.map((x) => `${x.name}${x.old.length > 1 ? ` (${x.old.length} copies, so stacking needs a choice)` : x.old[0].type === "version_stack" ? ` (already a stack, stack_id: ${x.old[0].id}; pass it as old_file_id to add a version)` : ""}`).join("; ")}.`);
    }
    return lines.filter(Boolean).join("\n");
  } catch (e) { const t = failText(e); if (t) return t; throw e; }
}

// ---------- frame_upload ----------

export async function frameUpload(deps, args) {
  const a = args && typeof args === "object" ? args : {};
  const no = await gate(deps); if (no) return no;
  let client = clean(a.client);
  const isDirect = !!(clean(a.folder_id) || clean(a.old_file_id));
  if (!client && !isDirect) return "Give client: the client's name as it is written in the Frame.io folder (or folder_id / old_file_id to point at a folder). Nothing was changed.";
  const parsed = parseFiles(a.files); if (parsed.error) return parsed.error + " Nothing was changed.";
  const files = parsed.files;
  let stack = clean(a.stack || "ask").toLowerCase();
  if (!["ask", "yes", "no"].includes(stack)) return 'Give stack as "ask", "yes" or "no". Nothing was changed.';
  const tl = trialLabel(a.trial_of); if (tl.error) return tl.error + " Nothing was changed.";
  if (isDirect && tl.label) return "Fix this: trial_of cannot be combined with folder_id or old_file_id. Nothing was changed.";
  if (clean(a.old_file_id)) {
    if (files.length !== 1) return "Fix this: old_file_id stacks ONE new file on that old file. Give exactly one file, or use folder_id for several. Nothing was changed.";
    if (stack === "no") return 'Fix this: old_file_id means "stack on that file", so stack "no" does not fit. Nothing was changed.';
    stack = "yes";
  }
  const go = a.go === true;
  const steps = [];
  try {
    const dir = await resolveDirect(deps, a);
    const where = dir ? dir.where : await locate(deps, client, a.month);
    if (!client) client = nameOf(where.clientFolder);
    const trial = tl.label && where.kids ? await findTrial(deps, where, tl.label) : { trials: null, sub: null, subKids: null };
    const matches = dir && dir.oldRef ? [{ name: files[0].name, old: [{ id: dir.oldRef.id, type: dir.oldRef.type }] }] : matchesFor(tl.label ? trial.subKids : where.kids, files.map((f) => f.name));
    const many = matches.filter((m) => m.old.length > 1);
    if (stack === "yes" && many.length) {
      const w = many.map((m) => `${m.name} (${m.old.length} files with that name)`).join("; ");
      return `Stopped: cannot stack these safely: ${w}. Stack only works on one old file or stack per name. Choose stack "no" for them or sort them out in Frame.io first. Nothing was changed.`;
    }
    const sizeLine = (f) => `${f.name} (${mb(f.size)})`;
    if (!go) {
      const lines = ["Frame.io upload plan (nothing is uploaded yet):", `Client: ${client}`,
        tl.label ? `Folder: ${where.clientFolder ? `"${where.inMonth}" > ${nameOf(where.clientFolder)}` : `"${where.target.name}" > ${client} (will be created)`} > ${trial.trials ? `"${TRIALS_FOLDER}"` : `"${TRIALS_FOLDER}" (will be created)`} > ${trial.sub ? `"${tl.label}"` : `"${tl.label}" (will be created)`}. Trial versions go there, next to the batch videos, never mixed in with them.`
        : dir ? `Folder: "${nameOf(where.clientFolder)}" (${describe(where)}; folder_id: ${clean(where.clientFolder.id)})${dir.oldRef ? `. The new file stacks on the old ${dir.oldRef.type === "version_stack" ? "version stack" : "file"} ${dir.oldRef.name || ""} in that folder.` : ""}`
        : `Folder: ${where.clientFolder ? `"${where.inMonth}" > ${nameOf(where.clientFolder)} (${describe(where)})` : `"${where.target.name}" > ${client} (will be created: ${describe(where)})`}`,
        ...monthNotes(where),
        `Files (${files.length}):`, ...files.map((f, i) => `${i + 1}. ${sizeLine(f)}`)];
      if (stack === "yes") lines.push(matches.length ? `Stacking: YES. The new file goes on top of the old one for: ${matches.map((m) => m.name).join(", ")}. The old ones stay underneath.` : "Stacking: YES, but nothing has the same name yet, so these are plain new files.");
      else if (stack === "no") lines.push(matches.length ? `Stacking: NO. These will be separate files next to the old ones with the same name: ${matches.map((m) => m.name).join(", ")}.` : "Stacking: NO (nothing has the same name anyway).");
      else if (matches.length) lines.push(`These already exist in the folder: ${matches.map((m) => m.name).join(", ")}.`, "Question: stack the new ones on top (old kept underneath), or upload as separate files? Tell me which, then say go.");
      else lines.push("Stacking: none needed, nothing has the same name.");
      lines.push("Nothing will be deleted, renamed or overwritten in Frame.io.", "Say go, or tell me what to change. (After go, call studio_action frame_upload again with the same args and go: true.)");
      return lines.join("\n");
    }
    if (stack === "ask" && matches.length) return `Stopped: ${matches.map((m) => m.name).join(", ")} already exist(s) in the folder and you have not said whether to stack. Ask the person: stack the new ones on top, or upload as separate files? Then call again with stack "yes" or "no". Nothing was changed.`;

    // go: make the client folder if it is missing, then one local_upload per file
    let folder = where.clientFolder;
    if (dir) steps.push(`used the folder "${nameOf(folder)}" you pointed at`);
    else if (!folder) {
      const to = where.target;
      let monthId = to.id;
      if (!monthId) {
        let yearId = to.yearId;
        if (!yearId) { yearId = clean((await makeFolder(deps, where.acct, where.root, to.year, `creating the "${to.year}" folder`)).id); steps.push(`created the "${to.year}" folder`); }
        monthId = clean((await makeFolder(deps, where.acct, yearId, to.name, `creating the "${to.name}" folder`)).id);
        steps.push(`created the "${to.name}" folder`);
      }
      folder = await makeFolder(deps, where.acct, monthId, client, `creating the client folder in "${to.name}"`);
      steps.push(`created the client folder in "${to.name}"`);
    } else steps.push(`used the existing client folder in "${where.inMonth}"`);
    let target = folder;
    if (tl.label) {
      let tf = trial.trials;
      if (!tf) { tf = await makeFolder(deps, where.acct, clean(folder.id), TRIALS_FOLDER, `creating the "${TRIALS_FOLDER}" folder`); steps.push(`created "${TRIALS_FOLDER}"`); }
      else steps.push(`used the existing "${TRIALS_FOLDER}" folder`);
      target = trial.sub;
      if (!target) { target = await makeFolder(deps, where.acct, clean(tf.id), tl.label, `creating the "${tl.label}" folder in "${TRIALS_FOLDER}"`); steps.push(`created "${tl.label}" in "${TRIALS_FOLDER}"`); }
      else steps.push(`used the existing "${tl.label}" folder`);
    }
    const uploads = [];
    for (const f of files) {
      const made = await ask(deps, `asking Frame.io for an upload address for ${f.name}`, "POST", `/accounts/${where.acct}/folders/${clean(target.id)}/files/local_upload`, { data: { name: f.name, file_size: f.size } });
      const d = (made.json && made.json.data) || {};
      const parts = Array.isArray(d.upload_urls) ? d.upload_urls.map((u) => ({ url: clean(u && u.url), size: Number(u && u.size) || 0 })).filter((u) => /^https:\/\//i.test(u.url)) : [];
      if (!clean(d.id) || !parts.length) throw new Step(`Failed at asking Frame.io for an upload address for ${f.name}: it gave no file or no address.`);
      const m = stack === "yes" ? matches.find((x) => same(x.name, f.name)) : null;
      uploads.push({ name: f.name, file_id: clean(d.id), old_file_id: m ? m.old[0].id : null, content_type: clean(f.type) || clean(d.media_type) || "application/octet-stream", parts });
      steps.push(`made ${f.name} in Frame.io (waiting for its bytes)`);
    }
    const body = { account_id: where.acct, folder_id: clean(target.id), folder_url: clean(target.view_url) || null, ...(tl.label ? { client_folder_id: clean(folder.id), trial_of: tl.label } : {}), uploads };
    return `Frame.io is ready for ${uploads.length} file(s) in ${tl.label ? `${client}'s "${TRIALS_FOLDER}" > "${tl.label}" folder` : `${client}'s folder${where.clientFolder ? "" : " (folder made just now)"}`}.\n`
      + "Upload addresses are one-time and expire, so the PC helper should send the bytes now: for each upload, PUT the file's bytes in order to its parts (part 1 first; each part is `size` bytes except the last) with headers Content-Type = content_type and x-amz-acl = private. File bytes never come here.\n"
      + (uploads.some((u) => u.old_file_id) ? "Then, for each upload that has old_file_id, call studio_action frame_version with old_file_id and new_file_id (file_id), one at a time.\n" : "")
      + (tl.label ? `Then call frame_finish with this client, folder_id and trial_of "${tl.label}".\n` : dir ? `Then call frame_finish with client "${nameOf(folder)}" (this folder's own name) and this folder_id.\n` : "Then call frame_finish with this client and folder_id.\n") + "Nothing was deleted, renamed or overwritten.\n```json\n" + JSON.stringify(body, null, 1) + "\n```";
  } catch (e) {
    const t = failText(e);
    if (t) return `Frame.io upload did not finish. ${t}\nDone before that: ${steps.length ? steps.join("; ") : "nothing"}. Nothing was deleted.`;
    throw e;
  }
}

// ---------- frame_version ----------

export async function frameVersion(deps, args) {
  const a = args && typeof args === "object" ? args : {};
  const no = await gate(deps); if (no) return no;
  const oldId = clean(a.old_file_id), newId = clean(a.new_file_id);
  if (!UUID.test(oldId) || !UUID.test(newId)) return "Give old_file_id and new_file_id: the two Frame.io file ids (new_file_id is file_id from frame_upload; old_file_id from its upload list). Nothing was changed.";
  if (oldId.toLowerCase() === newId.toLowerCase()) return "Fix this: old_file_id and new_file_id are the same file. Nothing was changed.";
  if (stackedOld.has(oldId.toLowerCase())) return "Stopped: that old file was already stacked a moment ago. A file is stacked once only. Nothing was changed.";
  const now = typeof deps.now === "function" ? deps.now() : Date.now();
  while (stackTimes.length && now - stackTimes[0] >= 60000) stackTimes.shift();
  if (stackTimes.length >= STACKS_PER_MINUTE) return `Paused, call again: Frame.io allows 10 version stacks a minute and ${stackTimes.length} were just made. Try this one again in about ${Math.max(1, Math.ceil((60000 - (now - stackTimes[0])) / 1000))} seconds. Nothing was changed.`;
  try {
    const { acct } = await findProject(deps);
    const newF = await fileInfo(deps, acct, newId);
    const oldF = await readOld(deps, acct, oldId);
    const st = newF.status === "created" || newF.status === "uploading" ? "waiting" : fileState(newF.status) === "broken" ? "broken" : "done"; // stacking only needs the bytes in, not processing
    if (st === "broken") return `Stopped: Frame.io says the new file ${newF.name || ""} failed (${newF.status}). Upload it again. Nothing was changed.`;
    if (st === "waiting") return `Paused, call again: the new file ${newF.name || ""} is still ${newF.status || "not finished"} in Frame.io. Check the helper has sent all its bytes, then try again in a minute. Nothing was changed.`;
    let stack = oldF.type === "version_stack" ? oldF : (oldF.parent && oldF.parent !== newF.parent ? await stackInfo(deps, acct, oldF.parent) : null);
    if (stack) return addToStack(deps, acct, stack, newF, now);
    if (!oldF.parent) return "Stopped: Frame.io did not say which folder the old file is in, so it cannot be stacked. Nothing was changed.";
    let movedNote = "";
    if (oldF.parent !== newF.parent) { // different folders: bring the new file next to the old one first (a move only; nothing deleted or renamed)
      const moved = await moveNewNextTo(deps, acct, newF, oldF.parent);
      if (moved.error) return moved.error;
      movedNote = moved.note;
    }
    let res;
    try { res = await createStack(deps, acct, oldF.parent, oldId, newId); } catch (e) { return `Frame.io did not answer when stacking (${safeText({ text: e && e.message }) || "no reason given"}). Check the folder before trying again.`; }
    stackTimes.push(now);
    if (res && res.status === 429) return "Paused, call again: Frame.io says it is busy with version stacks (10 a minute). Try again in a minute. Nothing was changed.";
    if (!res || res.status < 200 || res.status >= 300) return `Failed at making the version stack: Frame.io answered ${res && res.status ? res.status : "nothing"}${safeText(res) ? ` (${safeText(res)})` : ""}. Nothing was deleted.`;
    stackedOld.add(oldId.toLowerCase());
    const id = clean(res.json && res.json.data && res.json.data.id);
    return `Stacked: ${newF.name || "the new file"} is now a newer version on top, with the old file kept underneath.${movedNote}${id ? `\nstack_id: ${id}` : ""}\nThe order Frame.io puts on top was not confirmed live yet: open it once and check the new one is on top. Nothing was deleted or renamed.`;
  } catch (e) { const t = failText(e); if (t) return t; throw e; }
}

// The old id may be a loose file, a file inside a stack, or a version stack id (some Frame.io answers for a stack id come from /files too).
async function readOld(deps, acct, id) {
  let r;
  try { r = await deps.call("GET", `/accounts/${acct}/files/${id}`); } catch (e) { throw new Step(`Failed at reading a file: Frame.io did not answer (${safeText({ text: e && e.message }) || "no reason given"}).`); }
  if (r && (r.status === 404 || r.status === 422)) { // a stack id read as a file answers 422 "is not a file" (seen live)
    const s = await stackInfo(deps, acct, id);
    if (s) return s;
    throw new Step("Stopped: Frame.io has no file or version stack with that old_file_id. Nothing was changed.");
  }
  if (!r || r.status < 200 || r.status >= 300) throw new Step(`Failed at reading a file: Frame.io answered ${r && r.status ? r.status : "nothing"}${safeText(r) ? ` (${safeText(r)})` : ""}.`);
  const d = (r.json && r.json.data) || {};
  return { id: clean(d.id) || id, name: nameOf(d), parent: clean(d.parent_id), status: clean(d.status).toLowerCase(), type: clean(d.type) };
}

// The new file was uploaded somewhere else: move it into the old file's folder (only inside the CLIENTS project), then stack.
// { note } on success, { error } (plain text, nothing changed) otherwise.
async function moveNewNextTo(deps, acct, newF, folderId) {
  let target;
  try {
    const { root } = await findProject(deps);
    target = await insideClients(deps, acct, root, folderId);
  } catch (e) { const t = failText(e); if (t) return { error: t }; throw e; }
  let mv;
  try { mv = await moveInto(deps, acct, newF.id, folderId); } catch (e) { return { error: `Frame.io did not answer when moving the new file next to the old one (${safeText({ text: e && e.message }) || "no reason given"}). Nothing was stacked. Check where ${newF.name || "the new file"} is before trying again.` }; }
  if (mv && mv.status === 429) return { error: "Paused, call again: Frame.io says it is busy. Try again in a minute. Nothing was changed." };
  if (!mv || mv.status < 200 || mv.status >= 300) return { error: `Failed at moving the new file next to the old one: Frame.io answered ${mv && mv.status ? mv.status : "nothing"}${safeText(mv) ? ` (${safeText(mv)})` : ""}. Nothing was stacked; the new file stays where it was. Nothing was deleted or renamed.` };
  newF.parent = folderId;
  return { note: `\nThe new file was in another folder, so it was moved into the old file's folder "${target.name}" first.` };
}

// Put the new file into an existing version stack, then on top. Never deletes, renames or overwrites.
async function addToStack(deps, acct, stack, newF, now) {
  const fail = (what, res, tail) => `Failed at ${what}: Frame.io answered ${res && res.status ? res.status : "nothing"}${safeText(res) ? ` (${safeText(res)})` : ""}. ${tail}`;
  if (newF.parent === stack.id) return "Stopped: the new file is already inside that version stack. Nothing was changed.";
  let movedNote = "";
  if (stack.parent && newF.parent !== stack.parent) {
    const moved = await moveNewNextTo(deps, acct, newF, stack.parent);
    if (moved.error) return moved.error;
    movedNote = moved.note;
  }
  let mv;
  try { mv = await moveInto(deps, acct, newF.id, stack.id); } catch (e) { return `Frame.io did not answer when adding the file to the stack (${safeText({ text: e && e.message }) || "no reason given"}). Check the stack before trying again. Nothing was changed as far as known.`; }
  if (mv && mv.status === 429) return "Paused, call again: Frame.io says it is busy. Try again in a minute. Nothing was changed.";
  if (!mv || mv.status < 200 || mv.status >= 300) return fail("adding the new file to the version stack", mv, "Nothing was changed: no separate stack was made, nothing was deleted.");
  const kids = (await stackKids(deps, acct, stack.id).catch((e) => { if (failText(e)) return null; throw e; }));
  const last = kids && kids.length ? clean(kids[kids.length - 1].id) : "";
  const head = `${newF.name || "the new file"} is now inside the version stack (stack_id: ${stack.id})`;
  if (last.toLowerCase() === newF.id.toLowerCase()) return `Stacked: ${head}, already on top. The older versions stay underneath.${movedNote} Nothing was deleted or renamed.`;
  stackTimes.push(now);
  let top;
  try { top = await moveToTop(deps, acct, stack.id, newF.id); } catch (e) { return `Added to the stack, but moving it to the top got no answer from Frame.io (${safeText({ text: e && e.message }) || "no reason given"}). ${head}; open it and check which version is on top. Nothing was deleted or renamed.`; }
  if (!top || top.status < 200 || top.status >= 300) return fail("moving the new version to the top", top, `${head} but may not be on top: open it and move it by hand if needed. Nothing was deleted or renamed.`);
  return `Stacked: ${head} and moved to the top. The older versions stay underneath.${movedNote}\nThe stack order is read as oldest to newest; check once in Frame.io that the new one is on top. Nothing was deleted or renamed.`;
}

// ---------- frame_finish ----------

// file_id: a share holding this one file and nothing else, so its link never opens the client's other videos.
async function shareOneFile(deps, fileId, make) {
  if (!UUID.test(fileId)) return "Give file_id: the file's id from frame_upload. Nothing was changed.";
  try {
    const { acct, project, root } = await findProject(deps);
    const f = await fileInfo(deps, acct, fileId);
    const state = fileState(f.status);
    if (state === "broken") return `Stopped: Frame.io says ${f.name || "that file"} failed. Upload it again. No share was made.`;
    if (state === "waiting") return `Paused, call again: ${f.name || "that file"} is not processed yet (${f.status}). Try again in a minute. No share was made.`;
    const stack = f.parent ? await stackInfo(deps, acct, f.parent) : null;
    await insideClients(deps, acct, root, stack ? stack.parent : f.parent);
    // Reused only when Frame.io says it holds this file and nothing else; when it does not say, a new share is made.
    const name = `${f.name} (one file ${fileId.toLowerCase()})`;
    const held = (s) => [].concat(s.asset_ids || [], (s.assets || []).map((x) => x && x.id)).map((x) => clean(x).toLowerCase()).filter(Boolean);
    let share = (await listShares(deps, acct, project)).find((s) => nameOf(s) === name && held(s).length > 0 && held(s).every((x) => x === fileId.toLowerCase()));
    if (!share) {
      if (!make) return "There is no share for this one file yet. Call again with share: true to make one. Nothing was changed.";
      const r = (await makeShare(deps, acct, project, name, fileId)).json;
      share = (r && r.data) || {};
    }
    const link = clean(share.short_url);
    if (!SHORT_LINK.test(link)) return "The share exists but Frame.io gave no short link (f.io/...). Use the file's own Frame link instead.";
    return `Short link (this one file only): ${link}\nNothing was deleted or renamed.`;
  } catch (e) { const t = failText(e); if (t) return t; throw e; }
}

export async function frameFinish(deps, args) {
  const a = args && typeof args === "object" ? args : {};
  const no = await gate(deps); if (no) return no;
  const client = clean(a.client), folderId = clean(a.folder_id);
  if (clean(a.file_id)) return shareOneFile(deps, clean(a.file_id), a.share === true);
  if (!client) return "Give client: the client's name. Nothing was changed.";
  const tl = trialLabel(a.trial_of); if (tl.error) return tl.error + " Nothing was changed.";
  if (!UUID.test(folderId)) return "Give folder_id: the folder's id from frame_plan or frame_upload. Nothing was changed.";
  try {
    const { acct, project } = await findProject(deps);
    const folder = (await ask(deps, "reading the folder", "GET", `/accounts/${acct}/folders/${folderId}`)).json;
    const fname = nameOf(folder && folder.data);
    if (tl.label ? squash(fname) !== squash(tl.label) : squash(fname) !== squash(client)) return `Stopped: that folder is called "${fname.slice(0, 60)}", not ${tl.label || client}. Check the folder_id. Nothing was changed.`;
    const kids = await folderIn(deps, "reading the folder", acct, folderId);
    const files = kids.filter((k) => k && k.type === "file");
    const waiting = files.filter((f) => fileState(clean(f.status).toLowerCase()) === "waiting"), broken = files.filter((f) => fileState(clean(f.status).toLowerCase()) === "broken");
    const stacks = kids.filter((k) => k && k.type === "version_stack").length;
    if (broken.length) return `Stopped: Frame.io marks ${broken.length} file(s) as failed: ${broken.slice(0, 8).map((f) => nameOf(f)).join(", ")}. Upload those again. No share was made.`;
    if (waiting.length) return `Paused, call again: ${waiting.length} of ${files.length} file(s) are not processed yet: ${waiting.slice(0, 8).map((f) => `${nameOf(f)} (${clean(f.status) || "?"})`).join(", ")}. Try again in a minute. No share was made.`;
    const checked = `Checked ${files.length} file(s)${stacks ? ` and ${stacks} version stack(s) (stacks are listed by Frame.io, their files are not checked one by one)` : ""}: all processed.`;
    const shareName = `${fname} delivery`;
    const shares = await listShares(deps, acct, project);
    const holds = (s) => [].concat(s.asset_ids || [], (s.assets || []).map((x) => x && x.id)).map(clean).includes(folderId);
    let share = shares.find((s) => holds(s)) || shares.find((s) => same(s.name, shareName));
    let how = "reused the folder's existing share";
    if (!share) {
      if (a.share !== true) return `${checked}\nThere is no share on this folder yet. Say go and I will make one (call frame_finish again with share: true). Nothing was changed.`;
      share = (await makeShare(deps, acct, project, shareName, folderId)).json;
      share = (share && share.data) || {};
      how = "made a new share on the folder";
    }
    const link = clean(share.short_url);
    if (!SHORT_LINK.test(link)) return `${checked}\nThe share exists but Frame.io gave no short link (f.io/...). I will not hand out a long or per-file link; open the share in Frame.io and copy its short link. Nothing else was changed.`;
    return `${checked}\nShare ${how}.\nShort link (the whole folder, not one file): ${link}\nWriting this link onto the SyncView card is not done by this action; paste it there by hand. Nothing was deleted or renamed.`;
  } catch (e) { const t = failText(e); if (t) return t; throw e; }
}
