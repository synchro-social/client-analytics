// frame-notes: what was asked on a video in Frame.io, version by version, and writing a round of timed notes there.
// Separate from Deno so Node tests can drive it.
//
// Frame.io keeps a comment on the version it was written on. Once a new cut is stacked, the link shows the new version
// and the comments that asked for it are on the one before. `askedNotes` reads both.
import { API, commentsFor, fail, openContext, parseFrameLink, resolveLink, stackFiles, videoFacts } from "../frameio-view/logic.mjs";

export const MAX_BODY = 60000;
export const MAX_NOTES = 40;
export const MAX_TEXT = 2000;
export const MAX_REASON = 300;
export const LOOK_BACK = 4; // how many older versions are asked for comments before giving up

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const clean = (v) => String(v == null ? "" : v).trim();

// Null when anything is missing or off: nothing is guessed.
export function shapeRequest(body) {
  const action = body?.action, link = clean(body?.link), member = clean(body?.member_id);
  if (action === "asked") return link && link.length <= 2000 ? { action, link } : null;
  if (!UUID.test(member)) return null;
  if (action === "tick") {
    const state = body.state, reason = clean(body.reason).slice(0, MAX_REASON), comment = clean(body.comment_id).toLowerCase();
    if (!UUID.test(comment) || !["done", "not_done", ""].includes(state)) return null;
    if (state === "not_done" && !reason) return null;
    return { action, member, comment, state, reason: state === "not_done" ? reason : "" };
  }
  if (action === "post") {
    const file = clean(body.file_id);
    const raw = Array.isArray(body.notes) ? body.notes : [];
    if (!link || link.length > 2000 || !UUID.test(file) || !raw.length || raw.length > MAX_NOTES) return null;
    const notes = raw.map((n) => ({ text: clean(n?.text), seconds: n?.seconds == null ? null : Number(n.seconds) }));
    const good = notes.every((n) => n.text && n.text.length <= MAX_TEXT && (n.seconds === null || (n.seconds >= 0 && n.seconds < 86400)));
    return good ? { action, member, link, file: file.toLowerCase(), notes } : null;
  }
  return null;
}

// Frame.io puts a comment without a time on the first frame, so a note on the whole video says so in words.
const WHOLE = "Whole video: ";

// Every note goes in through one Frame.io account, Kasper's. Anyone else's says whose it is.
export const signed = (text, name) => (/^kasper\b/i.test(clean(name)) || !clean(name) ? text : "[" + clean(name).replace(/[\[\]]/g, "").slice(0, 40) + "] " + text);
export function unsigned(comment) {
  const m = /^\[([^\[\]]{1,40})\] ([\s\S]+)$/.exec(comment.text || "");
  const text = m ? m[2] : comment.text || "", whole = text.startsWith(WHOLE);
  return { ...comment, author: m ? m[1] : comment.author, text: whole ? text.slice(WHOLE.length) : text, whole };
}

// The edit bot writes "Done in v3 ..." as a note of its own: an answer, not something asked.
const ANSWERS = /^edit bot$/i;

async function versions(ctx, found) {
  const stack = found.stackId || clean(found.file.parent_id);
  const list = UUID.test(stack) ? await stackFiles(ctx, found.acct, stack) : [];
  return list.some((f) => f.id === found.file.id) ? list : [found.file];
}

/* The comments on the version the link plays, and those on the newest older version that has any.
   { versions, current: { version, file_id, comments }, previous: the same or null } */
export async function askedNotes(rawLink, deps) {
  const link = parseFrameLink(rawLink);
  if (!link) throw fail("unsupported_link");
  const { ctx, end } = openContext(deps);
  try {
    const found = await resolveLink(ctx, link, deps.cache);
    const list = await versions(ctx, found);
    const at = list.findIndex((f) => f.id === found.file.id);
    const read = async (i) => {
      const got = await commentsFor(ctx, found.acct, list[i].id, null);
      const comments = got.comments.map(unsigned).filter((c) => !ANSWERS.test(c.author));
      if (!comments.length) return { version: list.length - i, file_id: list[i].id, comments: [] };
      const { fps } = await videoFacts(ctx, found.acct, list[i].id);
      // The seconds need this version's own frame rate; commentsFor sorted without them.
      const timed = comments.map((c) => ({ ...c, time_seconds: !c.whole && c.frame != null && fps ? Math.round((c.frame / fps) * 100) / 100 : null }));
      timed.sort((a, b) => (a.time_seconds ?? 1e9) - (b.time_seconds ?? 1e9) || a.created_at.localeCompare(b.created_at));
      return { version: list.length - i, file_id: list[i].id, comments: timed };
    };
    const current = await read(at);
    let previous = null;
    for (let i = at + 1; i < list.length && i <= at + LOOK_BACK && !previous; i++) {
      const got = await read(i);
      if (got.comments.length) previous = got;
    }
    return { ok: true, versions: list.length, current, previous };
  } finally { end(); }
}

/* Writes the notes on the exact version they were written about. A note already there (same words, same frame) is not
   written again, so a retry after a lost answer never doubles it. */
export async function postNotes(ask, name, deps) {
  const link = parseFrameLink(ask.link);
  if (!link) throw fail("unsupported_link");
  const { ctx, end } = openContext(deps);
  try {
    const found = await resolveLink(ctx, link, deps.cache);
    const list = await versions(ctx, found);
    // A newer cut may have been stacked since the note was written: it still goes on the cut it is about.
    if (!list.some((f) => f.id === ask.file)) throw fail("file_not_in_share");
    const { fps } = await videoFacts(ctx, found.acct, ask.file);
    // Without the frame rate a timed note would land on the wrong moment.
    if (!fps && ask.notes.some((n) => n.seconds !== null)) throw fail("frameio_unavailable");
    // Already there, from an earlier try: the same words at the same frame, else within a second (words that came back into
    // the box are read again as whole seconds). Each one on Frame.io answers for one note only.
    const there = (await commentsFor(ctx, found.acct, ask.file, null)).comments.map((c) => ({ text: c.text, frame: c.frame || 0 }));
    const taken = (text, frame) => {
      const same = there.filter((c) => c.text === text && Math.abs(c.frame - frame) <= (fps || 0));
      const hit = same.sort((a, b) => Math.abs(a.frame - frame) - Math.abs(b.frame - frame))[0];
      if (hit) there.splice(there.indexOf(hit), 1);
      return !!hit;
    };
    let posted = 0;
    for (const n of ask.notes) {
      const text = signed(n.seconds === null ? WHOLE + n.text : n.text, name), frame = n.seconds === null ? 0 : Math.round(n.seconds * fps);
      if (taken(text, frame)) continue;
      await postOne(ctx, found.acct, ask.file, { text, timestamp: frame });
      posted++;
    }
    return { ok: true, posted, already: ask.notes.length - posted };
  } finally { end(); }
}

async function postOne(ctx, acct, file, data) {
  for (let attempt = 0; attempt < 2; attempt++) {
    let resp;
    try {
      resp = await ctx.fetchFn(API + "/accounts/" + acct + "/files/" + file + "/comments", {
        method: "POST", body: JSON.stringify({ data }), signal: ctx.signal(15000),
        headers: { Authorization: "Bearer " + (await ctx.token()), "x-api-key": ctx.clientId, Accept: "application/json", "Content-Type": "application/json" },
      });
    } catch { throw fail(ctx.timedOut() ? "timeout" : "frameio_unavailable"); }
    if (resp.status === 401 && attempt === 0) { ctx.dropToken(); continue; }
    if (resp.ok) return;
    throw fail(resp.status === 401 ? "frameio_login_needed" : resp.status === 429 ? "frameio_busy" : resp.status === 404 || resp.status === 403 ? "link_not_found" : "frameio_unavailable");
  }
}
