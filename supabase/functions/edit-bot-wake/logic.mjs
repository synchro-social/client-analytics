// edit-bot-wake: wakes the Claude edit bot once when a video card is assigned to it (AI editor lane, 5 Dec 2026),
// and when a video card assigned to it moves to Tweaks Needed (17 Dec 2026, migration 20261217220000).
// Since 22 Dec 2026 also when a video already assigned to it moves into To Do (migration 20261222220000), worded as a new card.
// Called only by the database trigger zzz_edit_bot_wake (migration 20261205040000). Plain JavaScript, unit tested
// (test/edit-bot-wake-logic.js).
import { isOwnComment, lockLive } from "../higgsfield-mcp/editbot.mjs";
export const FN = "edit-bot-wake";
export const EDITOR_BOT_ID = "88bafe14-3567-47f0-97f0-bf1e2ea4fdb1";
export const DEFAULT_CLIENTS = ["sidneylaruel"];

export const clean = (v, max) => String(v == null ? "" : v).trim().slice(0, max);

// CLAUDE_EDIT_BOT_CLIENTS: comma list of slugs, or "all"; the test client when unset.
export function clientWanted(slug, list) {
  const s = clean(slug, 80).toLowerCase();
  if (!s) return false;
  const raw = clean(list, 2000).toLowerCase();
  const allowed = raw ? raw.split(",").map((x) => x.trim()).filter(Boolean) : DEFAULT_CLIENTS;
  return allowed.includes("all") || allowed.includes(s);
}

// The deliverable still has to be a video assigned to Editor Bot when the call lands (a quick reassign is skipped).
export function stillBot(d) {
  return !!d && clean(d.assignee_id, 60) === EDITOR_BOT_ID && clean(d.kind, 20) === "video";
}

// On a trial card the work item also goes to Tweaks Needed for a change on Version B to E, and this bot only edits the card's
// own video: that change is for whoever made the version (Sidney, 21 Dec 2026). So it stays asleep while the only video
// changes asked are on other versions. A hand move wakes it, whatever is asked elsewhere (byTrial).
export function anotherVersion(sw, versions) {
  if (!sw || sw.enabled !== true || sw.rules !== "v2" || sw.trial_closed_at) return false;
  const own = clean(sw.card_letter, 1) || "A";
  const asked = (versions || []).filter((v) => !["dropped", "lost", "winner"].includes(clean(v.status, 20)) && v.parts && v.parts.video && v.parts.video.change).map((v) => clean(v.letter, 1));
  return asked.length > 0 && !asked.includes(own);
}

// Was the work item's last move the trial's own (trial-reels names its writes trial-route:, route.mjs isOurs), not a person's?
export function byTrial(event) {
  const p = event && event.payload && typeof event.payload === "object" ? event.payload : {};
  const out = p.outbound && typeof p.outbound === "object" ? p.outbound : {};
  return /^(write-ui:status:deliverable:[^:]+:)?trial-route:/.test(clean(out.dedup_key || p.dedup_key || p.request_id, 400));
}

// tweaks: the card's own video moved to Tweaks Needed (owner, 17 Dec 2026). The bot applies only the open tweak notes
// and delivers a new version. It opens its saved project pack for that video when one exists; a video a person edited
// has none, so the text must not promise one (23 Dec 2026).
export function wakeText({ postId, client, cardName, by, tweaks }) {
  if (tweaks) return clean("Tweaks needed on edit bot card " + (clean(postId, 120) || "(no card)") + ": " + (clean(client, 80) || "unknown client") + ", "
    + (clean(cardName, 200) || "untitled card") + ". Claim it again, read the open tweak notes and apply them. Use the saved project pack if there is one; a person's edit has none, so work from the current edit (guide edit-bot, step T2).", 4000);
  return clean("New Editor Bot card " + (clean(postId, 120) || "(no card)") + ": " + (clean(client, 80) || "unknown client") + ", "
    + (clean(cardName, 200) || "untitled card") + ", " + (clean(by, 120) ? "assigned by " + clean(by, 120) : "assigned in SyncView") + ".", 4000);
}

export function outcome(status) {
  if (status >= 200 && status < 300) return "sent";
  if (status === 429) return "daily_cap";
  return "status_" + status;
}

// When did a person last answer the bot's question? Any open Frame.io comment, or reply, written after the question, and
// any SyncView tweak note after it. "" when nobody has.
export function newestAnswer(comments, notes, askedAt) {
  const since = new Date(askedAt || 0).getTime(), found = [];
  for (const c of comments || []) {
    if (c.done === true) continue;
    for (const x of [c, ...(c.replies || [])]) if (clean(x.text, 4000) && !isOwnComment(x.text)) found.push(x.created_at);
  }
  for (const n of notes || []) found.push(n.created_at);
  const newest = Math.max(0, ...found.map((v) => new Date(v || 0).getTime()).filter((t) => Number.isFinite(t) && t > since));
  return newest ? new Date(newest).toISOString() : "";
}

// Every 10 minutes (migration 20261222040000): the videos the bot asked about ("what should I change?"), and only those. A
// person's answer wakes the bot once. The answer is marked before the wake, so two sweeps never wake it twice.
// deps: asks() -> [{ key, value }], item(id), lock(id), comments(link), notes(id, since), link(d) -> the video's Frame link,
//       mark(id, value, seen) -> boolean (atomic), wake(d) -> "sent" | "skipped" | "unsent" | another outcome, now()
export async function answerSweep(deps) {
  const out = { looked: 0, woken: 0, problems: 0 };
  for (const { key, value } of await deps.asks()) {
    try {
      const d = await deps.item(key);
      if (!stillBot(d) || d.status !== "tweak" || !value || !value.asked_at) continue;
      if (new Date(value.asked_for || 0).getTime() !== new Date(d.status_at || 0).getTime()) continue;   // the card moved since
      if (lockLive(await deps.lock(key), deps.now())) continue;                                        // a run is on it already
      out.looked++;
      const notes = await deps.notes(key, value.asked_at);
      // A tweak note not acted on yet is enough by itself; otherwise Frame.io may hold a newer answer.
      let answer = newestAnswer([], notes, value.asked_at);
      if (!answer || (value.woken_for && answer <= value.woken_for)) {
        const link = await deps.link(d);
        answer = newestAnswer(link ? await deps.comments(link) : [], notes, value.asked_at);
      }
      if (!answer || (value.woken_for && answer <= value.woken_for)) continue;
      const marked = { ...value, woken_for: answer };
      if (!(await deps.mark(key, marked, value))) continue;
      const sent = await deps.wake(d);
      if (sent === "sent") out.woken++;
      // A clear refusal (the daily cap, an error) is tried again next time; no answer at all may have landed, so it is not.
      else { out.problems++; if (sent !== "unsent") await deps.mark(key, value, marked); }
    } catch (_e) { out.problems++; }   // one video that cannot be read never stops the others
  }
  return out;
}
