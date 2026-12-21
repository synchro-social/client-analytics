// Storage report: studio_action storage_report and the Monday note to the owner. Read only: it counts what is
// stored, it never deletes a file or changes a delete date. The numbers come from the SQL function
// vault_storage_report (migration vault_storage_report). Plain JavaScript so a unit test can run it.

const GB = 1e9;
export const CAP_BYTES = 500 * 1024 ** 3; // keep equal to client-vault and vault-watch
const INCLUDED_BYTES = 100 * 1024 ** 3;
const PRICE_PER_GB = 0.0213; // USD per GB-month over the included 100 GB (checked 2026-12-06)

// When the Monday note is worth sending.
export const NOTE_RULES = {
  grewBytes: 25 * GB, // the whole storage grew this much in a week
  clientBytes: 20 * GB, // or one client added this much
  fullBytes: 300 * 1024 ** 3, // or storage passed this
  noDateBytes: 50 * GB, // or this much footage has no delete date
};

export function size(bytes) {
  const b = Math.abs(Number(bytes) || 0);
  const sign = Number(bytes) < 0 ? "-" : "";
  if (b >= GB) return `${sign}${(b / GB).toFixed(1)} GB`;
  if (b >= 1e6) return `${sign}${(b / 1e6).toFixed(0)} MB`;
  return `${sign}${Math.ceil(b / 1e3)} KB`;
}

const TYPES = {
  video: ["mp4", "mov", "mxf", "mkv", "avi", "webm", "m4v", "braw", "r3d", "mts"],
  audio: ["wav", "mp3", "m4a", "aac", "flac", "aif", "aiff", "ogg"],
  images: ["png", "jpg", "jpeg", "webp", "gif", "heic", "tif", "tiff", "svg", "psd", "dng", "cr3", "arw"],
  documents: ["md", "txt", "pdf", "doc", "docx", "srt", "vtt", "csv", "xlsx"],
  "project and code files": ["json", "py", "js", "html", "cube", "ttf", "otf", "zip", "prproj", "drp", "xml"],
};

export function fileType(path) {
  const ext = String(path).split(".").pop().toLowerCase();
  return Object.keys(TYPES).find((t) => TYPES[t].includes(ext)) || "other";
}

const person = (who) => String(who || "").replace(/^team:/i, "").trim() || "automatic copies";
const add = (map, key, bytes) => map.set(key, (map.get(key) || 0) + bytes);
const sorted = (map) => [...map].map(([name, bytes]) => ({ name, bytes })).sort((a, b) => b.bytes - a.bytes);
const sum = (list) => list.reduce((a, x) => a + x.bytes, 0);

export function buildReport(data, now = Date.now()) {
  const names = data.clients || {};
  const due = new Set(data.due_7d || []);
  const dated = new Set(data.dated || []);
  const clients = new Map(), clientAdded = new Map(), people = new Map(), types = new Map();
  const dueSoon = new Map(), noDate = new Map();
  let vault = 0, vaultAdded = 0;
  for (const [path, rawBytes, created, who] of data.files || []) {
    const bytes = Number(rawBytes) || 0;
    const parts = String(path).split("/");
    const slug = parts[0] === "clients" ? parts[1] : null;
    const client = slug ? names[slug] || slug : "personal spaces";
    const recent = now - Date.parse(created) < 7 * 86400 * 1000;
    vault += bytes;
    add(clients, client, bytes);
    add(people, person(who), bytes);
    add(types, fileType(path), bytes);
    if (recent) { vaultAdded += bytes; add(clientAdded, client, bytes); }
    if (slug && parts[2] === "footage" && parts.length >= 5) {
      const shoot = `${slug}/${parts[3]}`;
      const label = `${client}, ${parts[3]}`;
      if (due.has(shoot)) add(dueSoon, label, bytes);
      else if (!dated.has(shoot)) add(noDate, label, bytes);
    }
  }
  const buckets = (data.buckets || []).map((b) => ({ name: b.bucket, bytes: Number(b.bytes) || 0, added: Number(b.added_7d) || 0 }))
    .sort((a, b) => b.bytes - a.bytes);
  const total = sum(buckets);
  const before = data.before || null;
  return {
    vault, vaultAdded, total,
    added: buckets.reduce((a, b) => a + b.added, 0),
    change: before && before.project_bytes != null ? total - Number(before.project_bytes) : null,
    monthly: Math.max(0, total - INCLUDED_BYTES) / 1024 ** 3 * PRICE_PER_GB,
    buckets,
    clients: sorted(clients), clientAdded: sorted(clientAdded), people: sorted(people), types: sorted(types),
    dueSoon: sorted(dueSoon), noDate: sorted(noDate),
    usage: data.usage || [], downloadLinks: data.download_links || [],
  };
}

const lines = (list, max = 10) => {
  const out = list.slice(0, max).map((x) => `- ${x.name}: ${size(x.bytes)}`);
  if (list.length > max) out.push(`- ${list.length - max} more: ${size(sum(list.slice(max)))}`);
  return out.length ? out : ["- none"];
};

const WORDS = { save_text: "text saves", upload_link: "file uploads started", delete: "deletes", link_videos: "footage linked to videos" };

function usageLines(r) {
  const by = new Map();
  const note = (who, text) => { const p = person(who); by.set(p, [...(by.get(p) || []), text]); };
  for (const u of r.usage) if (WORDS[u.action]) note(u.who, `${u.n} ${WORDS[u.action]}`);
  for (const d of r.downloadLinks) note(d.who, `${d.n} download links`);
  return by.size ? [...by].map(([p, list]) => `- ${p}: ${list.join(", ")}`) : ["- nothing"];
}

export function formatReport(r) {
  const change = r.change == null ? "no earlier reading to compare with" : `${r.change >= 0 ? "up" : "down"} ${size(Math.abs(r.change))} in a week`;
  return [
    `All storage: ${size(r.total)} of the ${size(CAP_BYTES)} limit (${change}). Extra cost about $${r.monthly.toFixed(2)} a month.`,
    `Client Vault: ${size(r.vault)}, ${size(r.vaultAdded)} of it added in the last 7 days.`,
    "", "All storage by area:", ...lines(r.buckets, 12),
    "", "Client Vault by client:", ...lines(r.clients),
    "", "Client Vault by who saved it:", ...lines(r.people),
    "", "Client Vault by file type:", ...lines(r.types),
    "", "Footage deleted in the next 7 days:", ...lines(r.dueSoon),
    "", "Footage with no delete date yet (linked to a video that is not posted):", ...lines(r.noDate),
    "", "Use of the Vault in the last 7 days:", ...usageLines(r),
    "", "Not included: how much was downloaded. Supabase does not let SyncMate read that, only how many download links were asked for. Nothing was changed by this report.",
  ].join("\n");
}

// The Monday note, or null when nothing grew a lot and nothing needs the owner.
export function mondayNote(r, rules = NOTE_RULES) {
  const why = [];
  const grew = r.change == null ? r.added : r.change;
  if (grew >= rules.grewBytes) why.push(`Storage grew ${size(grew)} this week.`);
  for (const c of r.clientAdded.filter((x) => x.bytes >= rules.clientBytes)) why.push(`${c.name} added ${size(c.bytes)} this week.`);
  if (r.total >= rules.fullBytes) why.push(`Storage is at ${size(r.total)} of the ${size(CAP_BYTES)} limit.`);
  const waiting = sum(r.noDate);
  if (waiting >= rules.noDateBytes) why.push(`${size(waiting)} of footage has no delete date, because its videos are not marked posted. Biggest: ${r.noDate.slice(0, 3).map((x) => `${x.name} (${size(x.bytes)})`).join("; ")}.`);
  if (!why.length) return null;
  return ["Vault storage, Monday note:", ...why.map((w) => `- ${w}`),
    `Total now ${size(r.total)}, about $${r.monthly.toFixed(2)} a month extra. For the full picture, ask SyncMate "how is storage?".`].join("\n");
}

const NOT_SET_UP = "The storage report is not set up yet (its database step has not been applied). Try again later.";

// deps: { data() -> what vault_storage_report returns; throws when it cannot be read }
export async function storageReport(deps) {
  let data;
  try {
    data = await deps.data();
  } catch (e) {
    const why = String((e && e.message) || e);
    return /could not find the function|does not exist|PGRST202/i.test(why) ? NOT_SET_UP : `Could not read storage: ${why.slice(0, 200)}. Try again in a minute.`;
  }
  return formatReport(buildReport(data));
}

// The scheduled Monday run. deps: { keyOk(key), data(), send(text) -> "sent" or an error word }.
export async function storageNote(deps, key, body) {
  if (!key || !(await deps.keyOk(key))) return { status: 401, body: { error: "not allowed" } };
  const note = mondayNote(buildReport(await deps.data()));
  if (body && body.dry) return { status: 200, body: { dry: true, note } };
  if (!note) return { status: 200, body: { sent: false, reason: "nothing to report" } };
  const result = await deps.send(note);
  return { status: result === "sent" ? 200 : 502, body: { sent: result === "sent", result } };
}
