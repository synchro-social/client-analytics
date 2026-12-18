// studio_action "graphic_bot_queue" / "graphic_bot_claim" / "graphic_bot_finish": what the Claude graphics bot calls on
// Rocio's board (AI editor lane, 8 Dec 2026). Plain JavaScript with no Deno parts, so a unit test can run it.
// Only a thumbnail work item that is assigned to the Graphics Bot team member can be claimed or finished.
//   queue:  the bot's open cards (the 6 hourly sweep reads this).
//   claim:  In Progress, once. A card already In Progress answers already_claimed, unless it was claimed over an hour ago
//           (the run died): then it is taken back. No folder lookup: the bot saves into its OWN Drive folder.
//   finish: the bot uploads the PNG to <client>/<batch>/ inside its own Drive root folder "Graphics Bot" (owner: the house
//           account; Sidney, 8 Dec 2026 17:30) and hands in the file link plus drive_folder (the batch folder). The card then
//           points at that Drive file (thumbnail_url, the work item's file_url) and moves to Rocio Approval. An optional
//           image_url is copied into the private graphic-kits bucket as a backup.
// Every action answers JSON text (studioaction.mjs stringifies the result object).
// deps: item(id), openItems(), card(id), setItem(id, fromStatuses, patch, seenStatusAt), setCard(id, patch), clientName(slug),
//       tweakNotes(deliverableId) -> [{ body }] (optional), driveFile(id) -> { name, mimeType, parents } or throws, backup(slug, cardId, url)
export const BOT_DRIVE_ROOT = "1gwD42OF6xFiWYr1i4LVIhiu0k4kneut7";
export const STALE_CLAIM_MS = 60 * 60 * 1000;
export const GRAPHIC_BOT_ID = "57641ba5-d73a-4221-bdf2-aba28bc21101";
export const OPEN = ["triage", "backlog", "todo", "in_progress", "tweak"];
export const CLAIMABLE = ["triage", "backlog", "todo", "tweak"];
const clean = (v) => String(v == null ? "" : v).trim();
const safe = (v) => clean(v).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 120);

export function isBotThumbnail(d) {
  return !!d && clean(d.assignee_id) === GRAPHIC_BOT_ID && clean(d.kind) === "thumbnail";
}
// The designer's note can sit on the card (graphic_tweaks) or only in the comments (production_comments, is_tweak true,
// component graphic). Show both, card text first, without repeating the same text.
// The card field can hold a JSON list of notes ([{ body, done, ... }]) instead of plain text: read it as words, skipping
// notes already marked done.
export function cardTweakText(raw) {
  const t = clean(raw);
  if (!t || t[0] !== "[") return t;
  try {
    const list = JSON.parse(t);
    if (!Array.isArray(list)) return t;
    return list.filter((n) => n && typeof n === "object" && n.done !== true && n.is_tweak !== false)
      .map((n) => clean(n.body).replace(/^\[Review bot\]\s*/i, "")).filter(Boolean).join("\n\n");
  } catch (_e) { return t; }
}
async function tweakText(deps, d, card) {
  const parts = [];
  const onCard = cardTweakText(card && card.graphic_tweaks);
  if (onCard) parts.push(onCard);
  if (typeof deps.tweakNotes === "function" && (d.status === "tweak" || d.status === "in_progress")) {
    try {
      for (const n of (await deps.tweakNotes(d.id)) || []) {
        const t = clean(n && n.body).replace(/^\[Review bot\]\s*/i, "");
        if (t && !parts.some((p) => p.includes(t))) parts.push(t);
      }
    } catch (_e) { /* comments could not be read: the card text alone is still right */ }
  }
  return parts.join("\n\n").slice(0, 4000) || null;
}
const view = (d, card, client, tweaks) => ({
  deliverable_id: d.id, card_id: clean(d.card_id) || null, client_slug: d.client_slug, client: client || d.client_slug,
  title: clean(d.title), brief: clean(d.brief), status: d.status, tweaks: tweaks !== undefined ? tweaks : (cardTweakText(card && card.graphic_tweaks) || null),
});

export async function graphicBotQueue(deps) {
  const rows = (await deps.openItems()).filter(isBotThumbnail);
  if (!rows.length) return { message: "Nothing is waiting for the Graphics Bot." };
  const out = [];
  for (const d of rows.slice(0, 30)) {
    const card = d.card_id ? await deps.card(d.card_id) : null;
    out.push(view(d, card, await deps.clientName(d.client_slug), await tweakText(deps, d, card)));
  }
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

const FOLDER_ID = /^[A-Za-z0-9_-]{10,}$/;
export function driveFileId(v) {
  const t = clean(v);
  const m = /drive\.google\.com\/file\/d\/([A-Za-z0-9_-]+)/i.exec(t) || (/drive\.google\.com/i.test(t) ? /[?&]id=([A-Za-z0-9_-]+)/.exec(t) : null);
  if (m) return m[1];
  return FOLDER_ID.test(t) ? t : "";
}

// Is this Drive item inside the bot's root? true / false, or null when Drive cannot be read (the bot's folders are owned by
// the house account, so our Google login may not see them).
export async function underBotRoot(deps, id) {
  let cur = id;
  for (let i = 0; i < 8; i++) {
    if (cur === BOT_DRIVE_ROOT) return true;
    let f;
    try { f = await deps.driveFile(cur); } catch (_e) { return null; }
    const parents = f && Array.isArray(f.parents) ? f.parents : [];
    // A link-only reader gets no parents for the file itself: cannot confirm. Later in the chain, no parents means it ended outside.
    if (!parents.length) return i === 0 ? null : false;
    if (parents.includes(BOT_DRIVE_ROOT)) return true;
    cur = parents[0];
  }
  return false;
}

export async function graphicBotClaim(deps, a) {
  const { d, error } = await load(deps, a);
  if (error) return { ok: false, error };
  let from = CLAIMABLE, retaken = false;
  if (d.status === "in_progress") {
    const at = new Date(d.status_at || 0).getTime();
    if (!Number.isFinite(at) || at <= 0 || Date.now() - at < STALE_CLAIM_MS) {
      return { ok: false, already_claimed: true, message: "Already In Progress, so another run has it. Leave it. (A claim older than an hour can be taken back.)" };
    }
    from = ["in_progress"]; retaken = true;
  } else if (!CLAIMABLE.includes(d.status)) return { ok: false, error: `The card is "${d.status}", not waiting for the bot.` };
  const patch = retaken ? { status: "in_progress", status_at: new Date().toISOString() } : { status: "in_progress" };
  const got = await deps.setItem(d.id, from, patch, retaken ? d.status_at : undefined);
  if (!got) return { ok: false, already_claimed: true, message: "Someone else claimed it a moment ago. Leave it." };
  const card = d.card_id ? await deps.card(d.card_id) : null;
  const client = await deps.clientName(d.client_slug);
  const name = clean(card && card.name) || clean(d.title) || "thumbnail";
  return { ok: true, claimed: true, retaken_stale_claim: retaken, card: view(got, card, client, await tweakText(deps, d, card)),
    drive_root_folder_id: BOT_DRIVE_ROOT,
    note: "Save the PNG in your own Drive: Graphics Bot / <client> / <batch> /, then call graphic_bot_finish with drive_file_url and drive_folder (the batch folder id).",
    suggested_file_name: name.replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 100) + " - Thumbnail.png" };
}

// drive_file_url: the file the bot uploaded under its own Drive root (link or id). drive_folder: its batch folder id (optional).
// image_url: optional, copied to the backup bucket.
export async function graphicBotFinish(deps, a) {
  const { d, error } = await load(deps, a);
  if (error) return { ok: false, error };
  if (d.status !== "in_progress") return { ok: false, error: `Claim the card first (it is "${d.status}", it must be in_progress).` };
  const fileId = driveFileId(a.drive_file_url || a.drive_file_id);
  if (!fileId) return { ok: false, error: "Give drive_file_url: the link of the thumbnail you uploaded to your own Drive folder (Graphics Bot / client / batch)." };
  const folder = driveFileId(a.drive_folder);
  let verified = false, fileName = "";
  try {
    const f = await deps.driveFile(fileId);
    if (f) {
      fileName = clean(f.name);
      if (f.mimeType && !/^image\//i.test(f.mimeType)) return { ok: false, error: `That Drive file is ${f.mimeType}, not a picture.` };
      const inside = await underBotRoot(deps, fileId);
      if (inside === false) return { ok: false, error: "That file is not inside the Graphics Bot Drive folder. Upload it to Graphics Bot / <client> / <batch> / and try again." };
      verified = inside === true;
    }
  } catch (_e) { /* Drive could not be read: accept the link, say so below */ }
  if (!verified && folder && folder !== BOT_DRIVE_ROOT) {
    const inside = await underBotRoot(deps, folder);
    if (inside === false) return { ok: false, error: "drive_folder is not inside the Graphics Bot Drive folder." };
    verified = inside === true;
  }
  const link = "https://drive.google.com/file/d/" + fileId + "/view?usp=drive_link";
  const got = await deps.setItem(d.id, ["in_progress"], { status: "rocio_approval", file_url: link });
  if (!got) return { ok: false, error: "The card changed while it was finished (reassigned or finished). Nothing was moved." };
  if (d.card_id) await deps.setCard(d.card_id, { thumbnail_url: link, graphic_status: "Rocio Approval", thumbnail_file_id: fileId });
  let backup = null;
  if (/^https:\/\//i.test(clean(a.image_url))) { try { backup = await deps.backup(d.client_slug, d.card_id || d.id, clean(a.image_url)); } catch (_e) { backup = null; } }
  return { ok: true, finished: true, thumbnail_url: link, file_name: fileName || null, checked_under_bot_root: verified, backup_copy: backup, status: "rocio_approval", note: clean(a.note).slice(0, 500) || null };
}
