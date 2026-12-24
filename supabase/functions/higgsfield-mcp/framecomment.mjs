// studio_action "frame_comment": post a comment on a Frame.io video, at a time in the video if
// given. Built for Kasper's review bot (Sidney, 23 Nov 2026: "our clients don't read Frame.io").
// Frame.io only: it never touches a SyncView card, a status or any client-facing text.
// Only people on the filming plan user list (Sidney and Kasper's own links), never the shared team link.
// Plain JavaScript with no Deno parts, so a unit test can run it. deps:
//   allowed()                -> true or false
//   lookup(link)             -> the frameio-view video lookup ({ video: { file_id, account_id, fps, name } }), or throws
//   post(path, body)         -> { status, json } for a POST to Frame.io's V4 API, or throws
// The comment is labelled so nobody mistakes it for a person: "[LABEL] text".

export const MAX_TEXT = 2000;
const clean = (v) => String(v == null ? "" : v).trim();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseSeconds(raw) {
  if (raw == null || clean(raw) === "") return { none: true };
  const t = clean(raw);
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/.exec(t);          // 1:15 or 0:01:15
  const n = m ? (Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3])) : Number(t);
  return Number.isFinite(n) && n >= 0 && n < 86400 ? { seconds: n } : { bad: true };
}

export async function frameComment(deps, args) {
  const a = args && typeof args === "object" ? args : {};
  if (!(await deps.allowed())) return "Not allowed: Frame.io is not switched on for this link or this name. Nothing was posted. On the shared team link, pass the person's first name as \"who\" and call this again.";
  const link = clean(a.video);
  if (!link) return "Give video: the Frame.io link to the video (the card's latest_edit). Nothing was posted.";
  const body = clean(a.text);
  if (!body) return "Give text: the comment to post. Nothing was posted.";
  if (body.length > MAX_TEXT) return `That comment is longer than ${MAX_TEXT} characters; shorten it. Nothing was posted.`;
  const when = parseSeconds(a.time);
  if (when.bad) return 'Give time as seconds (75.5) or minutes and seconds (1:15). Nothing was posted.';
  const label = clean(a.label).replace(/[^\p{L}\p{N} _-]/gu, "").slice(0, 20) || "ALFRED";
  const text = `[${label}] ${body}`;

  let facts;
  try { facts = await deps.lookup(link); } catch (e) { return `Could not find that video on Frame.io: ${clean(e && e.message) || "no answer"}. Nothing was posted.`; }
  const v = (facts && facts.video) || {};
  if (!UUID.test(clean(v.file_id)) || !UUID.test(clean(v.account_id))) return "Frame.io did not say which video this is. Paste the video's own link. Nothing was posted.";
  const data = { text };
  let at = null;
  if (!when.none) {
    if (!(Number(v.fps) > 0)) return "Frame.io did not give this video's frame rate, so the time cannot be placed. Post it without time, or try again. Nothing was posted.";
    data.timestamp = Math.round(when.seconds * Number(v.fps));
    at = Math.round((data.timestamp / Number(v.fps)) * 100) / 100;
  }
  let res;
  try { res = await deps.post(`/accounts/${v.account_id}/files/${v.file_id}/comments`, { data }); } catch (e) { return `Frame.io did not answer: ${clean(e && e.message) || "no answer"}. Nothing was posted; check the video before trying again.`; }
  if (res.status === 401) return "The Frame.io connection needs to be signed in again. Nothing was posted.";
  if (res.status === 403) return "Frame.io refused: the connected Frame.io login is not allowed to comment on this video. Tell Sidney. Nothing was posted.";
  if (res.status === 404) return "Frame.io does not have that video any more. Nothing was posted.";
  if (res.status === 429) return "Frame.io is busy right now. Nothing was posted; try again in a minute.";
  if (res.status < 200 || res.status >= 300) return `Frame.io refused (${res.status}). Nothing was posted.`;
  const id = clean(res.json && res.json.data && res.json.data.id);
  return `Posted on Frame.io${clean(v.name) ? ` (${clean(v.name).slice(0, 80)})` : ""}${at != null ? ` at ${at} s` : ""}: ${text}${id ? `\ncomment_id: ${id}` : ""}\nFrame.io only: no SyncView card or status was changed.`;
}
