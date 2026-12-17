// edit-bot-wake: wakes the Claude edit bot once when a video card is assigned to it (AI editor lane, 5 Dec 2026),
// and when a video card assigned to it moves to Tweaks Needed (17 Dec 2026, migration 20261217220000).
// Called only by the database trigger zzz_edit_bot_wake (migration 20261205040000). Plain JavaScript, unit tested
// (test/edit-bot-wake-logic.js).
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

// tweaks: the card's own video moved to Tweaks Needed (owner, 17 Dec 2026). The bot opens its saved project pack
// for that video in the client vault, applies only the open tweak notes and delivers a new version.
export function wakeText({ postId, client, cardName, by, tweaks }) {
  if (tweaks) return clean("Tweaks needed on edit bot card " + (clean(postId, 120) || "(no card)") + ": " + (clean(client, 80) || "unknown client") + ", "
    + (clean(cardName, 200) || "untitled card") + ". Claim it again, read the open tweak notes and apply them from the saved project pack.", 4000);
  return clean("New Editor Bot card " + (clean(postId, 120) || "(no card)") + ": " + (clean(client, 80) || "unknown client") + ", "
    + (clean(cardName, 200) || "untitled card") + ", " + (clean(by, 120) ? "assigned by " + clean(by, 120) : "assigned in SyncView") + ".", 4000);
}

export function outcome(status) {
  if (status >= 200 && status < 300) return "sent";
  if (status === 429) return "daily_cap";
  return "status_" + status;
}
