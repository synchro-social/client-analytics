/* A CLIENT TAKES BACK THEIR OWN APPROVAL (the owner, 27 Dec 2026). A wrong tap on a phone could not be undone: a client's
   link may only answer "approved" or "tweak". For ten minutes it may also put its own approval back to "waiting for me",
   and only while the part is still exactly as that approval left it.

   Nothing here trusts the browser: the time is the database's own, and who approved is read from the ledger (video and
   thumbnail, production-write) or from the card itself (caption and title, calendar-card-write). Each function answers ''
   when it is allowed, or one word that says why not. */
export const CLIENT_TAKE_BACK_MS = 10 * 60 * 1000;

const text = (v) => String(v == null ? "" : v).trim();
const low = (v) => text(v).toLowerCase();
const PARTS = ["video", "graphic", "caption", "title"];
const TEAM_PART = { video: "video", graphics: "graphic" };

/* Young enough by the server's clock. A few seconds in the future are two servers that do not agree. */
function young(at, now) {
  const age = Number(now) - Date.parse(text(at));
  return Number.isFinite(age) && age > -60000 && age <= CLIENT_TAKE_BACK_MS;
}

/* Out, planned or gone: from then on the approval has been used. */
function cardMovedOn(card) {
  if (!card || !text(card.id)) return true;
  if (["archived", "posted", "scheduled"].includes(low(card.status)) || text(card.posted_at)) return true;
  return PARTS.some((part) => ["posted", "scheduled"].includes(low(card[part + "_status"])));
}

/* Video and thumbnail. `events` are the ledger rows of this work item, newest first. Notes do not count as moving on, and
   neither does the client's own repeated approval; anything else after the approval does. */
export function deliverableTakeBackRefusal(row, events, card, now) {
  const part = TEAM_PART[low(row && row.team)];
  if (!part || low(row.status) !== "approved") return "moved_on";
  if (low(row.origin) !== "calendar" || text(row.card_id) !== text(card && card.id)
      || text(card && card[part + "_deliverable_id"]) !== text(row.id)) return "not_on_calendar";
  if (cardMovedOn(card) || low(card[part + "_status"]) !== "approved") return "moved_on";
  const last = (Array.isArray(events) ? events : []).find((e) => !low(e && e.action).startsWith("comment")
    && !(low(e.role) === "client" && low(e.from_status) === "approved" && low(e.to_status) === "approved"));
  if (!last || last.action !== "status_change" || low(last.role) !== "client"
      || low(last.from_status) !== "client_approval" || low(last.to_status) !== "approved") return "not_their_approval";
  return young(last.ts, now) ? "" : "too_late";
}

/* Caption and title have no work item: the card is their only record. `patch` may hold nothing but the undo itself. */
export function cardTakeBackRefusal(part, patch, card, now) {
  if (part !== "caption" && part !== "title") return "invalid_take_back";
  const status = part + "_status", mark = "client_" + part + "_approved_at";
  const sent = Object.keys(patch || {}).filter((k) => !k.startsWith("_") && k !== "id" && k !== "updated_at");
  if (sent.some((k) => ![status, mark, "status"].includes(k)) || patch[status] !== "Client Approval"
      || patch[mark] !== "" || (patch.status !== undefined && ["archived", "posted", "scheduled"].includes(low(patch.status)))) return "invalid_take_back";
  if (cardMovedOn(card) || low(card[status]) !== "approved") return "moved_on";
  if (!text(card[mark])) return "not_their_approval";
  return young(card[status + "_at"], now) ? "" : "too_late";
}

/* The same undo sent again because its answer was lost: it is done already, and that is what the page is told. */
export function cardTakenBackAlready(part, card) {
  return (part === "caption" || part === "title") && !cardMovedOn(card)
    && low(card[part + "_status"]) === "client approval" && !text(card["client_" + part + "_approved_at"]);
}
