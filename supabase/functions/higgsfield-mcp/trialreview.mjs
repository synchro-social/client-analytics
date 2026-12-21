// The review bot and trial cards (21 Dec 2026). A card on trial has several versions (A to E), each with its own video,
// thumbnail and caption, so one link per card is not enough: review_queue lists every waiting version, and review_decide
// saves on one version, both through SyncView's trial-reels function (actions "waiting" and "answer").
// Switched off until SyncView turns the step on: "waiting" answers on false (or 400 unknown_action, from a trial-reels that
// does not have it yet), and then both tools behave exactly as before. Plain JavaScript with no Deno parts
// (test/higgsfield-trial-review.js).
// deps.trials(body) -> { status, json } for a POST to trial-reels. A deps object without it is the old behaviour.
import { SYNCVIEW, firstLink, isFrame } from "./videocards.mjs";

const clean = (v) => String(v == null ? "" : v).trim();
const norm = (s) => clean(s).toLowerCase().replace(/[^a-z0-9]/g, "");
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
export const PARTS = { video: "video", thumbnail: "thumbnail", graphic: "thumbnail", caption: "caption" };
export const VERSION_DOWNLOADS = 10;

// { on: false } | { on: true, waiting, cards: Set(card id) } | { error }
export async function readTrials(deps, stage) {
  if (typeof deps.trials !== "function") return { on: false };
  let r;
  try { r = await deps.trials({ action: "waiting", stage }); } catch (e) { return { error: clean(e && e.message) || "no answer" }; }
  const j = (r && r.json) || {};
  if (r && r.status === 400 && j.error === "unknown_action") return { on: false };
  if (!r || r.status < 200 || r.status > 299 || j.ok !== true) return { error: clean(j.error) || `status ${r && r.status}` };
  if (j.on !== true) return { on: false };
  return { on: true, waiting: Array.isArray(j.waiting) ? j.waiting.filter(isObj) : [], cards: new Set((Array.isArray(j.trial_cards) ? j.trial_cards : []).map(clean).filter(Boolean)) };
}

// The waiting versions as review_queue shows them, oldest first. a.client narrows, a.versions_from pages the download links.
export async function versionList(deps, a, trials, names) {
  const want = norm(a.client), now = Date.now(), problems = [];
  const list = trials.waiting.map((w) => {
    const slug = clean(w.client), t = new Date(clean(w.since)).getTime(), link = firstLink(w.frame_url) || clean(w.frame_url);
    return { client: names.get(slug) || slug, _slug: slug, card: clean(w.card) || null, card_id: clean(w.post_id), letter: clean(w.letter), trial_only: w.trial_only === true,
      parts: Array.isArray(w.parts) ? w.parts : [], revs: isObj(w.revs) ? w.revs : {},
      waiting_since: Number.isFinite(t) ? new Date(t).toISOString().slice(0, 16).replace("T", " ") + " UTC" : null,
      days_waiting: Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / 86400000)) : null,
      hook: clean(w.hook) || null, latest_edit: link || null, image: firstLink(w.thumbnail_url) || clean(w.thumbnail_url) || null,
      caption: clean(w.caption).slice(0, 1500) || null, cta: clean(w.cta) || null,
      syncview_card: `${SYNCVIEW}/#calendar/${encodeURIComponent(slug)}/${encodeURIComponent(clean(w.post_id))}` };
  }).filter((v) => !want || norm(v._slug).includes(want) || norm(v.client).includes(want))
    .sort((x, y) => (y.days_waiting ?? -1) - (x.days_waiting ?? -1) || x.client.localeCompare(y.client) || x.card_id.localeCompare(y.card_id) || x.letter.localeCompare(y.letter));
  const skip = Math.max(0, Math.floor(Number(a.versions_from)) || 0);
  if (a.downloads !== false && typeof deps.frameio === "function") {
    await Promise.all(list.slice(skip, skip + VERSION_DOWNLOADS).map(async (v) => {
      if (!isFrame(v.latest_edit)) return;
      try {
        const f = await deps.frameio(v.latest_edit);
        const r = (f && f.video && f.video.renditions) || {};
        const url = r.original || r.high_quality || (f && f.video && f.video.url) || null;
        if (url) v.download = { edit_video: url, link_expires: clean(f.video.expires_at) || null };
      } catch (e) { problems.push(`${v.card || v.card_id}, version ${v.letter} (${v.client}): ${clean(e && e.message) || "Frame.io did not answer."}`); }
    }));
  }
  const notes = [];
  if (list.length) notes.push("trial_versions: one line per version of a trial card. Decide on each with review_decide: card_id, letter, part, and revs exactly as shown here.");
  if (a.downloads !== false && list.length > skip + VERSION_DOWNLOADS) notes.push(`Trial version download links are given for ${skip + 1} to ${skip + VERSION_DOWNLOADS} of ${list.length}. Ask again with versions_from ${skip + VERSION_DOWNLOADS} for the next ones.`);
  return { list: list.map(({ _slug, ...v }) => v), notes: [...notes, ...problems] };
}

// A decision on a trial card, or null when this is not one (review_decide then goes on as it always did).
// h: { stageName, tag, maxText, mint(), timeOf(id), post(body), writeCard(body), parseList } from reviewdecide.mjs.
export async function trialDecision(deps, a, h) {
  const letter = clean(a.letter).toUpperCase(), no = (error) => ({ saved: false, error: `${error} Nothing was saved.` });
  const partIn = clean(a.part).toLowerCase();
  if (typeof deps.trials !== "function") return letter ? no("Trial versions are not in use here yet.") : null;
  if (partIn === "title" && !letter) return null;   // the YouTube title belongs to the card, not to a version
  let cardId = clean(a.card_id);
  if (!cardId && clean(a.deliverable_id)) { const d = await deps.item(clean(a.deliverable_id)); cardId = clean(d && d.card_id); }
  if (!cardId) return letter ? no("Give card_id with letter (both from review_queue's trial_versions).") : null;
  const t = await readTrials(deps, h.stageName);
  if (t.error) return no(`Could not check if this card is on trial (${t.error}). Try again in a minute.`);
  if (!t.on) return letter ? no("Deciding per trial version is not switched on yet for this stage.") : null;
  if (!t.cards.has(cardId)) return letter ? no("That card is not on trial, so leave letter out.") : null;
  if (!letter) return no("That card is on trial and has several versions, so say which one: give letter, part and revs from review_queue's trial_versions.");
  if (!/^[A-Z]$/.test(letter)) return no("letter must be one letter, like B.");

  const decision = clean(a.decision).toLowerCase(), text = clean(a.text);
  if (!["approve", "ask_change", "comment"].includes(decision)) return no("decision must be one of: approve, ask_change, comment.");
  if (decision !== "approve" && !text) return no(`${decision} needs text.`);
  if (text.length > h.maxText) return no(`text is longer than ${h.maxText} characters.`);
  const part = PARTS[partIn] || "";
  if (partIn && !part) return no("part must be one of: video, thumbnail, caption.");
  if (decision !== "approve" && !part) return no(`${decision} on a trial version needs part: video, thumbnail or caption.`);
  // The numbers the bot was shown: if a new cut came in since, SyncView refuses instead of approving something unseen.
  const shown = Object.entries(isObj(a.revs) ? a.revs : {}).filter(([k, v]) => PARTS[k] === k && Number.isInteger(v) && (!part || k === part));
  if (decision !== "comment" && !shown.length) return no("Give revs exactly as review_queue shows it for this version, so a newer cut is never decided on by mistake.");
  const given = clean(a.request_id);
  if (given && !h.timeOf(given)) return no("request_id must be the one this tool returned on your first try (or left out on a first try).");
  // Approve without part approves every waiting part, so every one of them must be among the revs the bot was shown. Not on a
  // retry: the first try may already have moved them.
  if (decision === "approve" && !part && !given) {
    const w = t.waiting.find((x) => clean(x.post_id) === cardId && clean(x.letter).toUpperCase() === letter);
    const missed = ((w && Array.isArray(w.parts) && w.parts) || []).filter((p) => !shown.some(([k]) => k === p));
    if (missed.length) return no(`Approving the whole version also approves its ${missed.join(" and ")}: give revs for ${missed.join(" and ")} too, or name one part.`);
  }
  const base = given || h.mint(), at = h.timeOf(base);
  const again = { request_id: base, retry: "Send the same request_id again to retry safely." };
  const card = await deps.card(cardId);
  if (!card) return no("No calendar card with that card_id.");

  const steps = [];
  if (decision !== "comment") {
    let r;
    try {
      r = await deps.trials({ action: "answer", stage: h.stageName, client: clean(card.client), post_id: cardId, letter, kind: decision === "approve" ? "approve" : "change",
        ...(part ? { part } : {}), ...(decision === "ask_change" ? { note: text } : {}), expected: { [letter]: Object.fromEntries(shown) }, request_id: `mcp-review-${base}` });
    } catch (e) { r = { status: 0, json: { error: clean(e && e.message) } }; }
    const j = (r && r.json) || {};
    if (r && r.status === 409 && j.error === "conflict") return no(`Version ${letter} changed since you looked (a new cut or caption came in). Read review_queue again and look at the new one.`);
    if (!r || r.status < 200 || r.status > 299 || j.ok !== true) return { saved: false, failed_step: "answer", card_state: "unknown", error: clean(j.error) || "no answer", ...again };
    steps.push("answer");
  }
  if (decision !== "approve") {
    const n = await versionNote(deps, h, { cardId, card, part, letter, text, base, at, tweak: decision === "ask_change" });
    if (!n.ok) return { saved: false, failed_step: "note", card_state: steps.length ? `the change is saved on version ${letter}, but the note is not on the card yet` : "nothing changed", error: n.error, ...again };
    steps.push("note");
  }
  return { saved: true, decision, card_id: cardId, letter, ...(part ? { part } : {}), request_id: base, steps };
}

// The note on the card, opening with the version so SyncView files it there. No status move and no expected_status: the
// answer has already moved what had to move.
async function versionNote(deps, h, n) {
  const component = n.part === "thumbnail" ? "graphic" : n.part;
  const body = `Version ${n.letter}${n.part === "video" ? "" : ", " + n.part}: ${h.tag}${n.text}`;
  const linked = component === "video" ? clean(n.card.video_deliverable_id) : component === "graphic" ? clean(n.card.graphic_deliverable_id) : "";
  if (linked) {
    return await h.post({ operation: "comment", surface: "calendar", entity: "deliverable", id: linked, source_edited_at: n.at, request_id: `mcp-review-${n.base}-note`,
      comment: { body, native_comment_id: `mcp-review-${n.base}`, parent_id: "", audience: "internal", component, is_tweak: n.tweak, round: null } });
  }
  const card = await deps.card(n.cardId);   // read again: the answer may have touched the card
  if (!card) return { ok: false, error: "the card could not be read again" };
  const col = component + "_tweaks", id = `mcp-review-${n.base}-${component}-${n.tweak ? "ask_change" : "comment"}`, list = h.parseList(card[col]);
  if (list.some((c) => c.id === id)) return { ok: true };
  list.push({ id, parent_id: null, author: "Alfred", role: "kasper", is_tweak: n.tweak, round: n.tweak ? list.filter((c) => c.is_tweak !== false && !c.deleted).length + 1 : null,
    audience: "internal", body, created_at: n.at, updated_at: n.at, done: false, done_at: "", done_by: "" });
  return await h.writeCard({ client: clean(card.client), post: { id: n.cardId, [col]: JSON.stringify(list) }, comments_base_at: clean(card.updated_at) });
}
