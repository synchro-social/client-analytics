// studio_action "edit_bot_queue" / "edit_bot_claim" / "edit_bot_finish": what the Claude edit bot calls to take and hand in a
// video card (21 Dec 2026). Before this the claim was only the card's status, so when a person moved a card back to Tweaks
// Needed while a run was busy, the next wake started a second run on the same card. Plain JavaScript with no Deno parts, so a
// unit test can run it. Only a video work item assigned to the edit bot's team member can be claimed or finished.
//   queue:  the bot's open cards, each marked free or busy (the 6 hourly sweep reads this).
//   claim:  one run per card. The lock is a row in robot_state (robot "edit-bot", key = the work item id), not the status.
//           It answers a run_id; calling claim again with that run_id keeps the lock alive. A lock nobody has touched for
//           LOCK_MS belongs to a run that died and can be taken over.
//   finish: only the run that holds the lock. A tweak note that arrived after the claim is handed back once, before anything
//           is written. A card a person has moved on is left exactly where it is.
//   ask:    a card sent back with no note at all gets one Frame.io comment asking what to change (Sidney, 22 Dec 2026). Once per
//           return: the row robot "edit-bot-ask" holds the status_at it asked for, and is taken before anything is posted.
// ask deps, on top of the ones below: frameRead(link) -> { comments, comments_error }, comment(link, text) -> frame_comment's answer,
//       asked(id) -> value | null, takeAsk(id, value, seen | null) -> boolean (atomic)
// deps: item(id), openItems(), card(id), clientName(slug), setItem(id, fromStatuses, patch), setCard(id, patch),
//       tweakNotes(id, sinceIso) -> [{ body, author_name, created_at }], locks(ids) -> { id: value }, now() -> ms, newRunId(),
//       takeLock(id, value, seenLock | null) -> boolean (atomic: false when the lock is no longer the one seen, renewals included)
export const EDITOR_BOT_ID = "88bafe14-3567-47f0-97f0-bf1e2ea4fdb1";
export const LOCK_MS = 2 * 60 * 60 * 1000;
export const EDIT_OPEN = ["tweak", "todo", "in_progress"];
// Where a handed-in video waits: the board /video_review (Sidney, 22 Dec 2026). The calendar card says "Video Review".
export const HANDED_IN = "video_review";
export const BOT_LABEL = "Edit Bot";
export const ASK_WAIT_MS = 5 * 60 * 1000;
export const ASK_TEXT = "This video came back to me with no note, so I have not changed anything. What should I change? Reply here, or add a tweak note on the card in SyncView, and I will pick it up on my next check.";
const clean = (v) => String(v == null ? "" : v).trim();
const iso = (ms) => new Date(ms).toISOString();
const time = (v) => { const t = new Date(v || 0).getTime(); return Number.isFinite(t) ? t : 0; };

export function isBotVideo(d) {
  return !!d && clean(d.assignee_id) === EDITOR_BOT_ID && clean(d.kind) === "video";
}
export const lockLive = (lock, now) => !!lock && !lock.released_at && now - time(lock.beat_at) < LOCK_MS;
// Is a run on this card now? Without any lock row, a fresh In Progress still counts as busy (a person or an older run set it).
function busy(d, lock, now) {
  if (lockLive(lock, now)) return true;
  if (d.status !== "in_progress") return false;
  return now - Math.max(time(d.status_at), time(lock && !lock.released_at ? lock.beat_at : 0)) < LOCK_MS;
}
const noteView = (n) => ({ from: clean(n.author_name) || null, at: n.created_at, note: clean(n.body).slice(0, 2000) });

async function load(deps, a) {
  const id = clean(a && a.deliverable_id);
  if (!id) return { error: "Give deliverable_id (from edit_bot_queue, or the work item of the card the wake named)." };
  const d = await deps.item(id);
  if (!d) return { error: "No work item with that id." };
  if (!isBotVideo(d)) return { error: "That card is not a video assigned to the edit bot (it may have been reassigned). Leave it alone." };
  return { d, lock: (await deps.locks([d.id]))[d.id] || null };
}

export async function editBotQueue(deps) {
  const rank = { tweak: 0, todo: 1, in_progress: 2 };
  const rows = (await deps.openItems()).filter((d) => isBotVideo(d) && EDIT_OPEN.includes(d.status))
    .sort((x, y) => rank[x.status] - rank[y.status] || clean(x.due_date || "9999").localeCompare(clean(y.due_date || "9999")) || clean(x.title).localeCompare(clean(y.title)));
  if (!rows.length) return { message: "Nothing is waiting for the edit bot." };
  const locks = await deps.locks(rows.map((d) => d.id));
  const now = deps.now();
  const cards = rows.map((d) => ({ deliverable_id: d.id, card_id: clean(d.card_id) || null, client_slug: d.client_slug, title: clean(d.title),
    status: d.status, due_date: d.due_date || null, free: !busy(d, locks[d.id] || null, now) }));
  return { count: cards.length, free: cards.filter((c) => c.free).length, cards };
}

export async function editBotClaim(deps, a) {
  const { d, lock, error } = await load(deps, a);
  if (error) return { ok: false, error };
  const now = deps.now(), mine = clean(a.run_id);
  if (mine) {
    if (!lock || lock.run_id !== mine || lock.released_at) return { ok: false, lost: true, message: "This run no longer holds the card. Stop: do not upload or change anything." };
    if (!(await deps.takeLock(d.id, { ...lock, beat_at: iso(now) }, lock))) return { ok: false, lost: true, message: "Another run took the card over. Stop here." };
    return { ok: true, claimed: true, renewed: true, run_id: mine };
  }
  if (!EDIT_OPEN.includes(d.status)) return { ok: false, error: `The card is "${d.status}", not waiting for the bot. Leave it.` };
  if (busy(d, lock, now)) {
    return { ok: false, already_claimed: true, message: "Another run is working on this card. Leave it: new notes are handed to that run when it finishes." };
  }
  // What the run is: a tweak when the card is at Tweaks Needed, or when the run that died was one.
  const tweak = d.status === "tweak" || (d.status === "in_progress" && !!lock && lock.tweak === true);
  const runId = deps.newRunId();
  const next = { run_id: runId, claimed_at: iso(now), beat_at: iso(now), notes_seen_at: iso(now), tweak, released_at: null };
  if (!(await deps.takeLock(d.id, next, lock))) return { ok: false, already_claimed: true, message: "Another run claimed it a moment ago. Leave it." };
  const got = await deps.setItem(d.id, [d.status], { status: "in_progress" });
  if (!got) {
    await deps.takeLock(d.id, { ...next, released_at: iso(deps.now()) }, next);
    return { ok: false, already_claimed: true, message: "The card changed a moment ago. Read edit_bot_queue again." };
  }
  const card = d.card_id ? await deps.card(d.card_id) : null;
  return { ok: true, claimed: true, run_id: runId, job: tweak ? "tweak" : "edit", took_over_dead_run: d.status === "in_progress",
    card: { deliverable_id: d.id, card_id: clean(d.card_id) || null, client_slug: d.client_slug, client: (await deps.clientName(d.client_slug)) || d.client_slug,
      name: clean(card && card.name) || clean(d.title), title: clean(d.title), brief: clean(d.brief), current_edit: clean(card && card.asset_url) || clean(d.file_url) || null },
    note: "Keep run_id. Call edit_bot_claim again with it before each render and before the Frame upload: if it answers lost, stop. Hand in with edit_bot_finish." };
}

export function frameLink(v) {
  const t = clean(v);
  return /^https:\/\/(f\.io\/|([a-z0-9-]+\.)*frame\.io\/)\S+$/i.test(t) ? t : "";
}

export async function editBotFinish(deps, a) {
  let { d, lock, error } = await load(deps, a);
  if (error) return { ok: false, error };
  const runId = clean(a.run_id);
  if (!runId) return { ok: false, error: "Give run_id (edit_bot_claim answered it)." };
  if (!lock || lock.run_id !== runId || lock.released_at) return { ok: false, lost: true, error: "This run does not hold the card, so nothing was changed. Leave the card as it is." };
  const link = frameLink(a.frame_url);
  if (!link) return { ok: false, error: "Give frame_url: the Frame.io link of this one file." };
  const release = () => deps.takeLock(d.id, { ...lock, beat_at: iso(deps.now()), released_at: iso(deps.now()) }, lock);
  // An earlier finish of this run moved the work item but could not write the card: only that last step is left.
  const resume = d.status === HANDED_IN && !!lock.handing_in && clean(d.file_url) === lock.handing_in && lock.handing_in === link;
  if (!resume && !["in_progress", "tweak"].includes(d.status)) {
    await release();
    return { ok: true, finished: false, moved_on: true, status: d.status, message: `A person moved the card to "${d.status}" while you worked, so its status and link were left alone. Say on the card what you uploaded.` };
  }
  const at = iso(deps.now());
  const fresh = resume ? [] : await deps.tweakNotes(d.id, lock.notes_seen_at || lock.claimed_at);
  if (fresh.length) {
    if (!(await deps.takeLock(d.id, { ...lock, beat_at: at, notes_seen_at: at, tweak: true }, lock))) return { ok: false, lost: true, error: "Another run took the card over. Nothing was changed." };
    return { ok: false, new_notes: fresh.map(noteView), message: "These notes arrived while you worked. Nothing was handed in yet: do them (or check your version already covers them), then call edit_bot_finish again." };
  }
  // Renew before writing: a run whose lock was taken over while it read the notes stops here, and nobody can take it over now.
  const held = { ...lock, beat_at: iso(deps.now()), handing_in: link };
  if (!(await deps.takeLock(d.id, held, lock))) return { ok: false, lost: true, error: "Another run took the card over. Nothing was changed." };
  lock = held;
  const got = resume || await deps.setItem(d.id, [d.status], { status: HANDED_IN, file_url: link });
  if (!got) return { ok: false, error: "The card changed while it was being handed in. Nothing was moved. Call edit_bot_finish again." };
  // Only the link. The database trigger zzz_native_calendar_status_project carries the work item's status to the card's video
  // status and works out the card's overall status from all its parts, so writing either here could only make it wrong.
  if (d.card_id) await deps.setCard(d.card_id, { asset_url: link });
  await release();
  const out = { ok: true, finished: true, status: HANDED_IN, frame_url: link };
  const note = clean(a.note);
  if (!note) return out;
  // The video is handed in either way: a note that will not save is reported, never a reason to undo or repeat the hand-in.
  try { out.note_saved = await deps.cardNote(d.id, `[${BOT_LABEL}] ${note.replace(new RegExp(`^(\\[${BOT_LABEL}\\]\\s*)+`, "i"), "").slice(0, 2000)}`, runId); } catch { out.note_saved = false; }
  if (!out.note_saved) out.note_problem = "The video was handed in, but the note was not saved on the card. Leave it as a Frame comment instead.";
  return out;
}

// A comment this bot wrote itself (frame_comment puts the label in front). Never a note to act on; a person's reply to it is.
export const isOwnComment = (text) => new RegExp(`^\\[${BOT_LABEL}\\]`, "i").test(clean(text));

export async function editBotAsk(deps, a) {
  const { d, lock, error } = await load(deps, a);
  if (error) return { ok: false, error };
  const now = deps.now(), no = (message) => ({ ok: true, asked: false, message });
  if (d.status !== "tweak") return no(`The card is "${d.status}", not at Tweaks Needed. Nothing was posted.`);
  if (lockLive(lock, now)) return no("A run is working on this card. Nothing was posted.");
  if (!time(d.status_at)) return no("SyncView does not say when the card came back. Nothing was posted.");
  if (now - time(d.status_at) < ASK_WAIT_MS) return no("The card came back less than 5 minutes ago; the note may still be on its way. Look again later. Nothing was posted.");
  const seen = await deps.asked(d.id);
  if (seen && time(seen.asked_for) === time(d.status_at)) return { ...no("You already asked about this return. Do not ask again: stop here."), already_asked: true };
  const notes = await deps.tweakNotes(d.id, (lock && lock.released_at) || iso(0));
  if (notes.length) return { ...no("There is a note on the card after all. Claim the card and do it. Nothing was posted."), notes: notes.map(noteView) };
  const card = d.card_id ? await deps.card(d.card_id) : null;
  const link = frameLink(card && card.asset_url) || frameLink(d.file_url);
  if (!link) return no("The card has no Frame.io video to comment on. Nothing was posted.");
  let frame;
  try { frame = await deps.frameRead(link); } catch (e) { frame = { error: clean(e && e.message) || "no answer" }; }
  if (!frame || frame.error || frame.comments_error || !Array.isArray(frame.comments)) return no("The Frame.io notes could not be read, so it is not sure there are none. Nothing was posted.");
  const open = frame.comments.filter((c) => c.done !== true && (!isOwnComment(c.text) || (c.replies || []).some((r) => clean(r.text) && !isOwnComment(r.text))));
  if (open.length) return no("There is an open Frame.io note after all: read it with review_notes and claim the card. Nothing was posted.");
  // Taken before posting, so two runs can never both ask.
  const mark = { asked_for: d.status_at, asked_at: iso(now) };
  if (!(await deps.takeAsk(d.id, mark, seen))) return { ...no("Another run just asked. Stop here."), already_asked: true };
  const said = clean(await deps.comment(link, ASK_TEXT));
  if (/^Posted on Frame\.io/.test(said)) return { ok: true, asked: true, message: "Asked on Frame.io what to change. Leave the card as it is and stop." };
  // No answer from Frame.io may still have posted it, so the mark stays: rather no question than two.
  if (/^Frame\.io did not answer/.test(said)) return { ok: false, asked: false, error: said };
  await deps.takeAsk(d.id, { asked_for: null, asked_at: null }, mark);
  return { ok: false, asked: false, error: said || "Nothing was posted." };
}
