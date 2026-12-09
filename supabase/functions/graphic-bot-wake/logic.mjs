// graphic-bot-wake: wakes the Claude graphics bot once when a thumbnail card is assigned to Graphics Bot (AI editor lane, 8 Dec 2026).
// Called only by the database trigger zzz_graphic_bot_wake (migration 20261208160000). Plain JavaScript, unit tested
// (test/graphic-bot-wake-logic.js). Every client from day one: there is no client list.
export const FN = "graphic-bot-wake";
export const GRAPHIC_BOT_ID = "57641ba5-d73a-4221-bdf2-aba28bc21101";

export const clean = (v, max) => String(v == null ? "" : v).trim().slice(0, max);

// The deliverable still has to be a thumbnail assigned to Graphics Bot when the call lands (a quick reassign is skipped).
export function stillBot(d) {
  return !!d && clean(d.assignee_id, 60) === GRAPHIC_BOT_ID && clean(d.kind, 20) === "thumbnail";
}

export function wakeText({ postId, deliverableId, client, cardName, tweaks }) {
  if (tweaks) return clean("Tweaks needed on Graphics Bot card " + (clean(postId, 120) || "(no card)") + " (work item " + (clean(deliverableId, 120) || "unknown") + "): "
    + (clean(client, 80) || "unknown client") + ", " + (clean(cardName, 200) || "untitled card") + ". Claim it again to read the tweak note.", 4000);
  return clean("New Graphics Bot card " + (clean(postId, 120) || "(no card)") + " (work item " + (clean(deliverableId, 120) || "unknown") + "): "
    + (clean(client, 80) || "unknown client") + ", " + (clean(cardName, 200) || "untitled card") + ", assigned in SyncView.", 4000);
}

export function outcome(status) {
  if (status >= 200 && status < 300) return "sent";
  if (status === 429) return "daily_cap";
  return "status_" + status;
}
