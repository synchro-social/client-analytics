// Who made each video on the Higgsfield plan (studio_action "plan_log" and "plan_log_report").
// The plan makes videos outside SyncMate, so nothing else knows who made what or on which model.
// plan_log writes nothing itself: the activity log already writes one row per call, and activityRow (who.mjs) builds that
// row's summary from planLogSummary below, so the row is exactly "[plan_log] model, client, credits[, job X][, made Y]".
// Plain JavaScript with no Deno parts, so a unit test can run it.

const MODEL_MAX = 60;
const MADE_MAX = 50;
const CREDITS_MAX = 100000;

// A short plain label: letters, digits and a few joiners. Commas can never appear, so the summary splits cleanly.
function piece(raw, max) {
  if (typeof raw !== "string") return "";
  return raw.replace(/[^\p{L}\p{N} ._/+-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, max).trim();
}

// null when credits are not given; NaN when they are given but not a sane number.
function creditsOf(raw) {
  if (raw == null || raw === "") return null;
  const n = typeof raw === "number" ? raw : Number(String(raw).replace(/credits?$/i, "").trim());
  if (!Number.isFinite(n) || n < 0 || n > CREDITS_MAX) return NaN;
  return Math.round(n * 100) / 100;
}

// The args of a plan_log call, cleaned. error is set when the call must be refused.
export function planLogParse(args) {
  const a = args && typeof args === "object" && !Array.isArray(args) ? args : {};
  const model = piece(a.model, MODEL_MAX);
  const client = piece(typeof a.client === "string" ? a.client : a.client_slug, 80);
  const credits = creditsOf(a.credits);
  const job = piece(typeof a.job_id === "string" ? a.job_id : a.job, 40).replace(/ /g, "");
  const made = piece(a.made, MADE_MAX);
  let error = "";
  if (!model) error = "Give the model that made it (for example Kling 3.0 Turbo or Seedance 2.0).";
  else if (!client) error = "Give the client it was made for (their name). For something that is not for a client, say \"internal\".";
  else if (Number.isNaN(credits)) error = `Give credits as a plain number between 0 and ${CREDITS_MAX}, or leave it out.`;
  return { model, client, credits, job, made, error };
}

// The log row's summary for a plan_log call, or "" when the call is not valid (the generic summary is used then).
export function planLogSummary(args) {
  const p = planLogParse(args);
  if (p.error) return "";
  const bits = [p.model, p.client, p.credits == null ? "credits n/a" : `${p.credits} credits`];
  if (p.job) bits.push(`job ${p.job}`);
  if (p.made) bits.push(`made ${p.made}`);
  return bits.join(", ");
}

export function planLog(args) {
  const p = planLogParse(args);
  if (p.error) return p.error;
  return `Logged: ${p.model} for ${p.client}${p.credits == null ? "" : `, ${p.credits} credits`}. Nothing else was needed.`;
}

// One log row back into its parts. Rows that are not plan_log rows return null.
export function parsePlanLogRow(row) {
  const m = /^\[plan_log\] (.*)$/.exec(String((row && row.summary) || ""));
  if (!m) return null;
  const bits = m[1].split(", ");
  if (bits.length < 3) return null;
  const c = /^(\d+(?:\.\d+)?) credits$/.exec(bits[2]);
  return { model: bits[0], client: bits[1], credits: c ? Number(c[1]) : null, person: String(row.who || row.member_name || "").trim() || "unknown" };
}

const round2 = (n) => Math.round(n * 100) / 100;

// rows: hf_activity rows { member_name, who, tool, summary, ok } for the period. Counts only plan_log calls that went through.
export function planLogReport(rows, hours) {
  const byModel = new Map();
  const byPerson = new Map();
  let videos = 0;
  let credits = 0;
  let unknown = 0;
  const bump = (map, key, other, r) => {
    const e = map.get(key) || { videos: 0, credits: 0, unknown_credits: 0, [other.kind]: new Map() };
    e.videos++;
    if (r.credits == null) e.unknown_credits++; else e.credits += r.credits;
    e[other.kind].set(other.value, (e[other.kind].get(other.value) || 0) + 1);
    map.set(key, e);
  };
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || row.tool !== "studio_action" || row.ok !== true) continue;
    const r = parsePlanLogRow(row);
    if (!r) continue;
    videos++;
    if (r.credits == null) unknown++; else credits += r.credits;
    bump(byModel, r.model, { kind: "people", value: r.person }, r);
    bump(byPerson, r.person, { kind: "models", value: r.model }, r);
  }
  const list = (map, nameKey, otherKind) => [...map.entries()].map(([name, e]) => ({
    [nameKey]: name,
    videos: e.videos,
    credits: round2(e.credits),
    unknown_credits: e.unknown_credits,
    [otherKind]: [...e[otherKind].entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).map(([n, c]) => `${n} (${c})`),
  })).sort((x, y) => y.credits - x.credits || y.videos - x.videos || String(x[nameKey]).localeCompare(String(y[nameKey])));
  return {
    hours,
    videos_logged: videos,
    credits_logged: round2(credits),
    logged_without_credits: unknown,
    by_model: list(byModel, "model", "people"),
    by_person: list(byPerson, "person", "models"),
  };
}

// deps.allowed(): the gate, deps.rows(sinceIso): the hf_activity rows from index.ts.
export async function planLogReportRun(deps, args) {
  if (!(await deps.allowed())) return JSON.stringify({ ok: false, error: "Not allowed: this report is only for Sidney and Kasper's own links. Nothing was read." }, null, 2);
  const a = args && typeof args === "object" ? args : {};
  const hours = Math.min(Math.max(Math.floor(Number(a.hours)) || 24, 1), 1080);
  const since = new Date(Date.now() - hours * 3600 * 1000).toISOString();
  const rows = await deps.rows(since);
  return JSON.stringify({ ok: true, ...planLogReport(rows, hours) }, null, 2);
}
