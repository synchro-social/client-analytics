// How full is Frame.io, and does somebody have to be told? (Sidney, 23 Dec 2026; repairs/2026-12-23-hidden-posts-old-files-warnings.md). Used by
// robot-frameio-space, once a day. Every client video lives in one Frame.io account; on 10 Dec it was full and nobody could upload.
//
// One Slack message each time the account passes 90, 95 and 98 percent, never the same line twice while it stays above it. When
// space is freed, the lines above the new level are armed again. The people it goes to are not in this public file: they are Slack
// ids in public.robot_state (robot 'frameio_space', key 'recipients'), and with none there the check runs and nobody is written to.

export const LINES = [90, 95, 98];
const GB = 1e9;
const num = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : NaN; };

/** GET /v4/accounts -> { used, total, percent } in bytes, or null when the answer has no usable figures. The answer also lists
 *  accounts we are only a guest in: ours is the one we own, the largest if there are several. */
export function readSpace(answer) {
  const ours = (Array.isArray(answer && answer.data) ? answer.data : [])
    .filter((a) => a && [].concat(a.roles || a.role || []).some((r) => String((r && r.name) || r).toLowerCase() === "owner") && num(a.storage_limit) > 0)
    .sort((a, b) => num(b.storage_limit) - num(a.storage_limit))[0];
  const used = num(ours && ours.storage_usage === null ? NaN : ours && ours.storage_usage), total = num(ours && ours.storage_limit);
  if (!ours || !(used >= 0)) return null;
  return { used, total, percent: Math.floor((used / total) * 1000) / 10 };
}

/** told: the lines already told about. Answers the line to tell now (0 = none) and what to remember. */
export function decide(percent, told) {
  const over = LINES.filter((l) => percent >= l);
  const kept = (Array.isArray(told) ? told : []).map(Number).filter((l) => over.includes(l));
  const top = over.length ? over[over.length - 1] : 0;
  return { line: top && !kept.includes(top) ? top : 0, told: over };
}

const gb = (bytes) => Math.round(bytes / GB).toLocaleString("en-US");
export function messageText(space) {
  const left = Math.max(0, space.total - space.used);
  return `Frame.io is ${Math.floor(space.percent)}% full: ${gb(space.used)} of ${gb(space.total)} GB, ${gb(left)} GB left. When it is full nobody can upload. `
    + "Delete raw footage that is not needed any more (Frame.io keeps deleted files for 30 days), or add space.";
}

/** io: space() -> readSpace's answer; load(key), save(key, value); send(to, text) -> true when Slack took it. Counts only in the answer. */
export async function runSpaceCheck(io, { dryRun = false, now = new Date() } = {}) {
  const space = await io.space();
  if (!space) throw new Error("Frame.io did not say how much space is used");
  const before = (await io.load("state")) || {};
  const to = [...new Set(((await io.load("recipients")) || []).map(String).filter((v) => /^[UWCG][A-Z0-9]{6,}$/.test(v)))];
  const next = decide(space.percent, before.told);
  let sent = 0;
  const missed = [];
  if (next.line && !dryRun) {
    for (const who of to) { if (await io.send(who, messageText(space))) sent++; else missed.push(who); }
  }
  // A line nobody heard about is not told yet: tomorrow's run tries again.
  const told = next.line && !sent ? next.told.filter((l) => l !== next.line) : next.told;
  if (!dryRun) await io.save("state", { percent: space.percent, used: space.used, total: space.total, told, at: now.toISOString() });
  return { ok: !missed.length, percent: space.percent, line: next.line, recipients: to.length, sent };
}
