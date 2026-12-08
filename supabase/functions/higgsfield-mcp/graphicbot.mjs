// studio_action "graphic_bot_queue" / "graphic_bot_claim" / "graphic_bot_finish": what the Claude graphics bot calls on
// Rocio's board (AI editor lane, 8 Dec 2026). Plain JavaScript with no Deno parts, so a unit test can run it.
// Only a thumbnail work item that is assigned to the Graphics Bot team member can be claimed or finished.
//   queue:  the bot's open cards (the 6 hourly sweep reads this).
//   claim:  In Progress, once. A card already In Progress answers already_claimed (the wake and the sweep never both work it).
//   finish: the picture goes into the private graphic-kits bucket at <client_slug>/thumbnails/<card id>/<n>.png, the card
//           gets its link, graphic status "Rocio Approval", work item status rocio_approval.
// deps: item(id), openItems(), card(id), setItem(id, fromStatuses, patch) -> row or null, setCard(id, patch),
//       upload(path, bytes), nextNumber(prefix), sign(path), fetchImage(url) -> { bytes } , clientName(slug)
export const GRAPHIC_BOT_ID = "57641ba5-d73a-4221-bdf2-aba28bc21101";
export const OPEN = ["triage", "backlog", "todo", "in_progress", "tweak"];
export const CLAIMABLE = ["triage", "backlog", "todo", "tweak"];
export const MAX_BYTES = 8 * 1024 * 1024;
const clean = (v) => String(v == null ? "" : v).trim();
const safe = (v) => clean(v).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 120);

export function isBotThumbnail(d) {
  return !!d && clean(d.assignee_id) === GRAPHIC_BOT_ID && clean(d.kind) === "thumbnail";
}
const view = (d, card, client) => ({
  deliverable_id: d.id, card_id: clean(d.card_id) || null, client_slug: d.client_slug, client: client || d.client_slug,
  title: clean(d.title), brief: clean(d.brief), status: d.status, tweaks: clean(card && card.graphic_tweaks) || null,
});

export async function graphicBotQueue(deps) {
  const rows = (await deps.openItems()).filter(isBotThumbnail);
  if (!rows.length) return { message: "Nothing is waiting for the Graphics Bot." };
  const out = [];
  for (const d of rows.slice(0, 30)) out.push(view(d, d.card_id ? await deps.card(d.card_id) : null, await deps.clientName(d.client_slug)));
  return { count: rows.length, cards: out };
}

async function load(deps, a) {
  const id = clean(a && a.deliverable_id);
  if (!id) return { error: "Give deliverable_id (the work item id the wake or the queue gave you)." };
  const d = await deps.item(id);
  if (!d) return { error: "No work item with that id." };
  if (!isBotThumbnail(d)) return { error: "That card is not a thumbnail assigned to the Graphics Bot (it may have been reassigned). Leave it alone." };
  return { d };
}

export async function graphicBotClaim(deps, a) {
  const { d, error } = await load(deps, a);
  if (error) return { ok: false, error };
  if (d.status === "in_progress") return { ok: false, already_claimed: true, message: "Already In Progress, so another run has it. Leave it." };
  if (!CLAIMABLE.includes(d.status)) return { ok: false, error: `The card is "${d.status}", not waiting for the bot.` };
  const got = await deps.setItem(d.id, CLAIMABLE, { status: "in_progress" });
  if (!got) return { ok: false, already_claimed: true, message: "Someone else claimed it a moment ago. Leave it." };
  const card = d.card_id ? await deps.card(d.card_id) : null;
  return { ok: true, claimed: true, card: view(got, card, await deps.clientName(d.client_slug)) };
}

// image_url: an https link the gateway downloads; png_base64: the bytes themselves. One of them.
export async function graphicBotFinish(deps, a) {
  const { d, error } = await load(deps, a);
  if (error) return { ok: false, error };
  if (d.status !== "in_progress") return { ok: false, error: `Claim the card first (it is "${d.status}", it must be in_progress).` };
  let bytes = null;
  const b64 = clean(a.png_base64).replace(/^data:image\/png;base64,/, "");
  if (b64) bytes = deps.fromBase64(b64);
  else if (/^https:\/\//i.test(clean(a.image_url))) bytes = (await deps.fetchImage(clean(a.image_url))).bytes;
  if (!bytes || !bytes.length) return { ok: false, error: "Give image_url (an https link) or png_base64." };
  if (bytes.length > MAX_BYTES) return { ok: false, error: "The picture is over 8 MB. Make it smaller." };
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  if (!isPng) return { ok: false, error: "The picture must be a PNG." };
  const slug = safe(d.client_slug), cardId = safe(d.card_id || d.id);
  if (!slug) return { ok: false, error: "The card has no client." };
  const prefix = `${slug}/thumbnails/${cardId}`;
  const path = `${prefix}/${await deps.nextNumber(prefix)}.png`;
  await deps.upload(path, bytes);
  const link = await deps.sign(path);
  const got = await deps.setItem(d.id, ["in_progress"], { status: "rocio_approval" });
  if (!got) return { ok: false, error: "The card changed while the picture was saved (reassigned or finished). Nothing was moved.", stored_at: path };
  if (d.card_id) await deps.setCard(d.card_id, { thumbnail_url: link, graphic_status: "Rocio Approval" });
  return { ok: true, finished: true, stored_at: path, thumbnail_url: link, status: "rocio_approval", note: clean(a.note).slice(0, 500) || null };
}
