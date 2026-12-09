// The connector's guide_save and guide_history, as studio_action actions.
// guide_save writes a NEW hf_guides row (the newest row per topic is live, so
// older rows stay as history and an undo is deleting the newest row). Only the
// topics in SAVEABLE_TOPICS can be written this way; every other guide changes
// through its owner as before. Plain JavaScript with no Deno parts, so a unit
// test can run it; index.ts passes in the database as deps:
//   deps.insert({ topic, body, written_by })
//   deps.recent(topic, limit) -> rows { created_at, written_by, body }, newest first

import { cleanTopic } from "./guides.mjs";

export const SAVEABLE_TOPICS = ["pizarra"];
export const GUIDE_BODY_MAX = 20_000;
export const WRITTEN_BY_MAX = 80;
const HISTORY_LIMIT = 10;

const when = (t) => {
  const d = new Date(String(t));
  return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 16).replace("T", " ") + " UTC" : "unknown time";
};

export async function guideSave(deps, args) {
  const topic = cleanTopic(args.topic);
  if (!topic) return "Give topic: the guide to save (allowed: " + SAVEABLE_TOPICS.join(", ") + ").";
  if (!SAVEABLE_TOPICS.includes(topic)) return `Refused: the guide "${topic}" cannot be saved this way. Only these can: ${SAVEABLE_TOPICS.join(", ")}.`;
  const body = typeof args.body === "string" ? args.body : "";
  if (!body.trim()) return "Give body: the whole new text of the guide.";
  if (body.length > GUIDE_BODY_MAX) return `Refused: the guide is ${body.length} characters; the limit is ${GUIDE_BODY_MAX}. Shorten it and save again.`;
  const by = String(args.written_by == null ? "" : args.written_by).trim();
  if (!by) return "Give written_by: who is changing the guide.";
  if (by.length > WRITTEN_BY_MAX) return `Refused: written_by is too long, keep it to ${WRITTEN_BY_MAX} characters.`;
  await deps.insert({ topic, body, written_by: by });
  return `Saved a new version of the guide "${topic}" (${body.length} characters, by ${by}). It is live now. The old versions are kept; guide_history lists them.`;
}

export async function guideHistory(deps, args) {
  const topic = cleanTopic(args.topic);
  if (!topic) return "Give topic: the guide to look up (allowed: " + SAVEABLE_TOPICS.join(", ") + ").";
  if (!SAVEABLE_TOPICS.includes(topic)) return `Refused: history is only kept for these guides: ${SAVEABLE_TOPICS.join(", ")}.`;
  const rows = await deps.recent(topic, HISTORY_LIMIT);
  if (!rows.length) return `No versions of the guide "${topic}" yet.`;
  const lines = rows.map((r, i) => `${i === 0 ? "live" : "older"} | ${when(r.created_at)} | by ${r.written_by} | ${String(r.body || "").length} characters`);
  return `Last ${rows.length} versions of the guide "${topic}", newest first:\n${lines.join("\n")}`;
}
