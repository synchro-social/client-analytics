// studio_action "graphic_bot_queue" / "graphic_bot_claim" / "graphic_bot_finish": what the Claude graphics bot calls on
// Rocio's board (AI editor lane, 8 Dec 2026). Plain JavaScript with no Deno parts, so a unit test can run it.
// Only a thumbnail work item that is assigned to the Graphics Bot team member can be claimed or finished.
//   queue:  the bot's open cards (the 6 hourly sweep reads this).
//   claim:  In Progress, once (a card already In Progress answers already_claimed). Returns the card's Google Drive
//           thumbnail folder, found (the card's own, else the client's other cards') or made when the client has none.
//   finish: the BOT uploads the PNG to that Drive folder itself (Sidney, 8 Dec 2026: our Google login owns no Drive
//           storage, so it can make folders but never files) and hands in the file link. The card then points at Drive
//           (thumbnail_url, the work item's file_url), moves to Rocio Approval; an optional image_url is copied into the
//           private graphic-kits bucket as a backup.
// deps: item(id), openItems(), card(id), setItem(id, fromStatuses, patch), setCard(id, patch), clientName(slug),
//       clientFolder(slug), driveParent(folderId), driveFolder(parentId, name), driveFile(id), backup(slug, cardId, url)
export const GRAPHIC_BOT_ID = "57641ba5-d73a-4221-bdf2-aba28bc21101";
export const OPEN = ["triage", "backlog", "todo", "in_progress", "tweak"];
export const CLAIMABLE = ["triage", "backlog", "todo", "tweak"];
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

const folderUrl = (id) => "https://drive.google.com/drive/folders/" + id;
const FOLDER_ID = /^[A-Za-z0-9_-]{10,}$/;
export function driveFileId(v) {
  const t = clean(v);
  const m = /drive\.google\.com\/file\/d\/([A-Za-z0-9_-]+)/i.exec(t) || (/drive\.google\.com/i.test(t) ? /[?&]id=([A-Za-z0-9_-]+)/.exec(t) : null);
  if (m) return m[1];
  return FOLDER_ID.test(t) ? t : "";
}

// The card's thumbnail folder: its own, else the client's other cards', else a new one next to the client's siblings.
export async function findOrMakeFolder(deps, d, card, clientName) {
  let id = clean(card && card.thumbnail_folder_id);
  let how = "card";
  if (!id) { id = clean(await deps.clientFolder(d.client_slug)); how = "client"; }
  if (!id) {
    const parent = clean(await deps.driveParent());
    if (!parent) return { folder: null, how: "none", note: "The client has no thumbnail folder and no sibling folder could be found to put a new one next to. Make or pick a folder yourself and pass it to finish as drive_folder." };
    const made = await deps.driveFolder(parent, (clientName || d.client_slug) + " Thumbnails");
    if (!made) return { folder: null, how: "none", note: "A new thumbnail folder could not be made. Make or pick a folder yourself and pass it to finish as drive_folder." };
    id = clean(made); how = "made";
  }
  if (how !== "card" && d.card_id) await deps.setCard(d.card_id, { thumbnail_folder_id: id, thumbnail_folder_url: folderUrl(id), thumbnail_folder_resolved_at: new Date().toISOString() });
  return { folder: { id, url: folderUrl(id) }, how };
}

export async function graphicBotClaim(deps, a) {
  const { d, error } = await load(deps, a);
  if (error) return { ok: false, error };
  if (d.status === "in_progress") return { ok: false, already_claimed: true, message: "Already In Progress, so another run has it. Leave it." };
  if (!CLAIMABLE.includes(d.status)) return { ok: false, error: `The card is "${d.status}", not waiting for the bot.` };
  const got = await deps.setItem(d.id, CLAIMABLE, { status: "in_progress" });
  if (!got) return { ok: false, already_claimed: true, message: "Someone else claimed it a moment ago. Leave it." };
  const card = d.card_id ? await deps.card(d.card_id) : null;
  const client = await deps.clientName(d.client_slug);
  let found = { folder: null, how: "none", note: "Folder lookup failed; make or pick a folder yourself and pass it to finish as drive_folder." };
  try { found = await findOrMakeFolder(deps, d, card, client); } catch (_e) { /* the claim stands; the bot is told */ }
  const name = clean(card && card.name) || clean(d.title) || "thumbnail";
  return { ok: true, claimed: true, card: view(got, card, client), drive_folder: found.folder, folder_source: found.how, folder_note: found.note || null,
    suggested_file_name: name.replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 100) + " - Thumbnail.png" };
}

// drive_file_url: the file the bot uploaded to the card's Drive folder (link or id). image_url: optional, copied to the backup bucket.
export async function graphicBotFinish(deps, a) {
  const { d, error } = await load(deps, a);
  if (error) return { ok: false, error };
  if (d.status !== "in_progress") return { ok: false, error: `Claim the card first (it is "${d.status}", it must be in_progress).` };
  const fileId = driveFileId(a.drive_file_url || a.drive_file_id);
  if (!fileId) return { ok: false, error: "Give drive_file_url: the link of the thumbnail you uploaded to the card's Drive folder (graphic_bot_claim returned the folder)." };
  const card = d.card_id ? await deps.card(d.card_id) : null;
  const wantFolder = clean(card && card.thumbnail_folder_id) || clean(a.drive_folder);
  let verified = false, fileName = "";
  try {
    const f = await deps.driveFile(fileId);
    if (f) {
      fileName = clean(f.name);
      if (f.mimeType && !/^image\//i.test(f.mimeType)) return { ok: false, error: `That Drive file is ${f.mimeType}, not a picture.` };
      if (wantFolder && Array.isArray(f.parents) && f.parents.length && !f.parents.includes(wantFolder)) return { ok: false, error: "That file is not in the card's thumbnail folder. Upload it to the folder graphic_bot_claim gave you." };
      verified = true;
    }
  } catch (_e) { /* Drive could not be read: accept the link, say so below */ }
  const link = "https://drive.google.com/file/d/" + fileId + "/view?usp=drive_link";
  const got = await deps.setItem(d.id, ["in_progress"], { status: "rocio_approval", file_url: link });
  if (!got) return { ok: false, error: "The card changed while it was finished (reassigned or finished). Nothing was moved." };
  if (d.card_id) {
    const patch = { thumbnail_url: link, graphic_status: "Rocio Approval", thumbnail_file_id: fileId };
    if (wantFolder) Object.assign(patch, { thumbnail_folder_id: wantFolder, thumbnail_folder_url: folderUrl(wantFolder), thumbnail_folder_resolved_at: new Date().toISOString() });
    await deps.setCard(d.card_id, patch);
  }
  let backup = null;
  if (/^https:\/\//i.test(clean(a.image_url))) { try { backup = await deps.backup(d.client_slug, d.card_id || d.id, clean(a.image_url)); } catch (_e) { backup = null; } }
  return { ok: true, finished: true, thumbnail_url: link, file_name: fileName || null, checked_in_drive: verified, backup_copy: backup, status: "rocio_approval", note: clean(a.note).slice(0, 500) || null };
}
