// trial-reels, the v2 rules (plan docs/plans/2026-11-trial-version-card/plan.md, step 1a-bis): pure functions with no
// Deno parts, so test/trial-v2-logic.js runs them in Node. Nothing reads this file yet; step 1b and later wire it in.
//
// A card is decided 'v1' or 'v2' once, on its first read under the trial_versions_v2 flag (decideRules, 2.2). On v2:
//   - a version's approval lives in its parts (video, thumbnail, caption), each with its own stamps and change note,
//     in studio_trial_versions.parts; null parts means "the whole version follows its one status and stamps";
//   - no rule reads the card's status to route a version (round 8 H1): the card's status is only a placement value,
//     written from the versions by routeStatusFor;
//   - an empty thumbnail, caption or call to action inherits Version A's (S4, Q-U), and an inherited part follows
//     Version A's approval (16.4).

import { STATUS, live, passed, mainLetter, sentOnWhole, kasperOnRoute, clean } from "./logic.mjs";

/** Adding stops at E on v2 (Q17); the table's own check still allows F and G, so old rows stay valid. */
export const V2_LETTERS = ["A", "B", "C", "D", "E"];
export const PARTS = ["video", "thumbnail", "caption"];
/** The card's component names (calendar_posts *_status) to a version's part. */
export const COMPONENT_PART = Object.freeze({ video: "video", graphic: "thumbnail", caption: "caption" });
/** The part words, least advanced first. Tweaks Needed is not ranked: on any counted version it wins (2.2). */
const RANK = ["In Progress", "For SMM Approval", "Alfred Review", "Kasper Approval", "Client Approval", "Approved"];
export const TWEAKS = "Tweaks Needed";
/** Alfred reviews a version between the SMM and Kasper (Sidney, 21 Dec 2026), while the switch trial_alfred_review is on. */
export const ALFRED = "Alfred Review";
/** Lifecycle words (16.1): a version in one of these is not routed by its parts. */
const LIFECYCLE = [STATUS.dropped, STATUS.trial, STATUS.winner, STATUS.lost, "no clear winner"];
export const lifecycleOf = (v) => (v && LIFECYCLE.includes(v.status) ? v.status : null);

/** Counted (H1): live and not passed by the client. The route value, the pips, the grid and "at least two" use it. */
export const counted = (v) => live(v) && !passed(v);

const hasLink = (v) => !!clean(v && v.frame_url, 2048);
const own = (v, field) => {
  const s = v && v[field];
  return s === null || s === undefined ? "" : String(s).trim();
};
/** The version field a part reads: the thumbnail part reads thumbnail_url; the caption part reads caption (and the
 *  call to action rides with it, 21.3). */
const PART_FIELD = Object.freeze({ thumbnail: "thumbnail_url", caption: "caption" });

/** One part's record, normalised. A missing record (parts null, or the part absent) has rev 0 (round 10 L6).
 *  alfred_wait: the SMM's OK sent it to Alfred; his approve (alfred_ok_at), or a person sending it past him, ends it. */
export function emptyPart() {
  return { smm_ok_at: null, alfred_wait: false, alfred_ok_at: null, kasper_ok_at: null, client_ok_at: null, kasper_skipped: false, client_needed: true,
    change: null, rev: 0, approved_value: null, held: false };
}
function normPart(p) {
  const e = emptyPart();
  if (!p || typeof p !== "object") return e;
  return {
    smm_ok_at: p.smm_ok_at || null, alfred_wait: p.alfred_wait === true, alfred_ok_at: p.alfred_ok_at || null,
    kasper_ok_at: p.kasper_ok_at || null, client_ok_at: p.client_ok_at || null,
    kasper_skipped: p.kasper_skipped === true, client_needed: p.client_needed !== false,
    change: p.change && typeof p.change === "object" ? p.change : null,
    rev: Number.isInteger(p.rev) && p.rev >= 0 ? p.rev : 0, approved_value: p.approved_value == null ? null : String(p.approved_value),
    held: p.held === true, ...(p.client_asked === true ? { client_asked: true } : {}), ...(p.na === true ? { na: true } : {}),
  };
}
const hasParts = (v) => !!(v && v.parts && typeof v.parts === "object" && !Array.isArray(v.parts));

/*
 * A second change on a part that is still being fixed is added to the first, never put in its place: whoever fixes it needs
 * both. `note` is everything asked, for whoever reads the change as one text; `notes` is each reviewer's own words, so one
 * can be taken back alone (withdrawPatchV2). A change nobody wrote words for (a status pick) gives way to the first words.
 */
const notesOf = (change) => (Array.isArray(change.notes) ? change.notes : [{ by: change.by || null, note: change.note || null, at: change.at || null }]);
function changeOf(notes, needsClient) {
  const last = notes[notes.length - 1];
  return Object.assign({ by: last.by, note: notes.map((n) => n.note).filter(Boolean).join("\n\n") || null, at: last.at, needs_client: needsClient }, notes.length > 1 ? { notes } : {});
}

/** The part as stored, or, with parts null, the version's one status and stamps read as that part (today's meaning). */
export function partRecord(v, part) {
  if (hasParts(v)) return normPart(v.parts[part]);
  const p = emptyPart();
  p.smm_ok_at = v.smm_ok_at || null;
  p.kasper_ok_at = v.kasper_ok_at || null;
  p.client_ok_at = v.client_ok_at || null;
  if (v.status === STATUS.change) p.change = { by: v.change_by || null, note: v.change_note || null, at: v.change_at || null, needs_client: true };
  return p;
}

/*
 * A short, stable key of what was approved (21.3): the video link as it is, and a hash of the thumbnail URL and of the
 * caption with its call to action. FNV-1a, 32 bits, hex: the same in Node and Deno, and enough to notice an edit.
 */
export function valueKey(part, value) {
  if (part === "video") return clean(value, 2048);
  const s = String(value == null ? "" : value);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return part.slice(0, 1) + h.toString(16).padStart(8, "0");
}

/*
 * One part's word, from its own record. `current`, when given, is the part's value now (the link, the thumbnail URL,
 * the caption plus call to action): an approval whose stored value differs reads For SMM Approval (21.3).
 * Lifecycle states are not part words; callers check lifecycleOf first.
 */
export function ownPartWord(v, part, current) {
  if (!hasParts(v)) {
    if (v.status === STATUS.change) return TWEAKS;
    if (v.status === STATUS.approved) return "Approved";
    if (!hasLink(v)) return "In Progress";
    if (!v.smm_ok_at) return "For SMM Approval";
    if (!v.kasper_ok_at) return "Kasper Approval";
    return "Client Approval";
  }
  const p = partRecord(v, part);
  if (p.change) return TWEAKS;
  // Polish (Sidney, 17 Nov, item 2: "it behaves exactly the same as a normal card"): a part someone set to In Progress,
  // or a new version's part, reads In Progress until a person moves it on, as a card's status does.
  if (p.held) return "In Progress";
  if (part === "video" && !hasLink(v)) return "In Progress";
  if (!p.smm_ok_at) return "For SMM Approval";
  // A value that changed since the SMM's stamp goes back to the SMM before anyone later on the route sees it: Kasper and
  // the client would be refused on it (answerParts, value_changed), so it never waits on them (Codex on #2636).
  if (current !== undefined && p.approved_value !== null && p.approved_value !== valueKey(part, current)) return "For SMM Approval";
  if (p.alfred_wait) return ALFRED;
  if (!p.kasper_ok_at && !p.kasper_skipped) return "Kasper Approval";
  if (!p.client_ok_at && p.client_needed) return "Client Approval";
  return "Approved";
}

/*
 * Polish (Sidney, 17 Nov, item 2: "it's just like four cards inside of one"): where a new version's parts start.
 *   - The card's own version (the first live one, Version A): exactly where the card's own status pills stand, so turning
 *     the trial on changes nothing the team sees. `card` carries video_status, graphic_status and caption_status, and
 *     what each part is now (current: {video, thumbnail, caption}, as currentValues reads it) for an approval's anchor.
 *   - Every later version: In Progress on each of its parts, as a new card starts. A part it takes from Version A
 *     (16.4) still reads Version A's word; these records only count once it has its own.
 * `alfred`: the Alfred step is on for this client, so a card that waits on Alfred goes on waiting on him.
 * N/A on the thumbnail or the caption means this post has no such part, so nobody is asked about it (one added later has another
 * value, and starts at the SMM). A trial always has a video: N/A there is a clip somebody scrapped or never started, and
 * the whole version starts In Progress. Nobody ever approved it.
 */
const CARD_STATUS_COLUMN = Object.freeze({ video: "video_status", thumbnail: "graphic_status", caption: "caption_status" });
export function startParts({ first, card, current, alfred }) {
  const out = {};
  const onCard = (p) => clean(card && card[CARD_STATUS_COLUMN[p]], 40) || "In Progress";
  const unused = (p) => p !== "video" && onCard(p) === "N/A" && onCard("video") !== "N/A";
  for (const p of PARTS) {
    const r = emptyPart();
    const word = !first || (onCard(p) === "N/A" && !unused(p)) ? "In Progress" : onCard(p);
    const at = new Date(0).toISOString();
    const key = () => valueKey(p, (current && current[p]) || "");
    if (word === "In Progress") r.held = true;
    else if (word === ALFRED && alfred) Object.assign(r, { smm_ok_at: at, alfred_wait: true, smm_ok_by: "system: carried from the card", approved_value: key() });
    else if (word === "Kasper Approval") Object.assign(r, { smm_ok_at: at, smm_ok_by: "system: carried from the card", approved_value: key() });
    else if (word === "Client Approval") Object.assign(r, { smm_ok_at: at, kasper_ok_at: at, smm_ok_by: "system: carried from the card", approved_value: key() });
    else if (["Approved", "Scheduled", "Posted", "N/A"].includes(word)) Object.assign(r, { smm_ok_at: at, kasper_ok_at: at, client_ok_at: at, smm_ok_by: "system: carried from the card", approved_value: key() });
    else if (word === TWEAKS) r.change = { by: "smm", note: null, at, needs_client: true };
    // Nobody approved a thumbnail the post does not have: the record says so (skipUnusedThumbnail).
    if (word === "N/A" && p === "thumbnail") r.na = true;
    // "For SMM Approval" (or anything unknown) is the empty record: it waits on the SMM.
    out[p] = r;
  }
  return out;
}

/** Does this version's thumbnail or caption part follow Version A's (16.4)? Never for A, never for the video. */
export function inherits(v, part, cardLetter) {
  if (part === "video" || !v || v.letter === "A") return false;
  // The card's version keeps its fields on the card, so it owns them while it is the card's (3.3).
  if (cardLetter && v.letter === cardLetter) return false;
  // The call to action rides with the caption (21.3): a version with its own call to action owns its caption part,
  // so a CTA nobody reviewed never borrows Version A's approval (Codex on #2633).
  if (part === "caption") return !own(v, "caption") && !own(v, "cta");
  return !own(v, PART_FIELD[part]);
}

/*
 * The version an empty thumbnail, caption or call to action follows: Version A, and once A is dropped the card's own
 * version. Nobody can answer a dropped version, so a part that went on reading A's word there could never be approved
 * again. Falls back to A when the card's version is not known.
 */
export function followed(versions, cardLetter) {
  const vs = versions || [];
  const a = vs.find((x) => x.letter === "A") || null;
  return a && a.status !== STATUS.dropped ? a : vs.find((x) => cardLetter && x.letter === cardLetter && x.status !== STATUS.dropped) || a;
}

/** A part's word as everyone reads it: an inherited part is the version's it follows, otherwise the version's own. */
export function partWord(v, part, versions, opts) {
  const o = opts || {};
  const of = (inherits(v, part, o.cardLetter) && followed(versions, o.cardLetter)) || v;
  return ownPartWord(of, part, o.current && o.current[of.letter] ? o.current[of.letter][part] : undefined);
}

/** All three parts approved, inherited ones read through Version A (16.1's approvedByParts). */
export function approvedByParts(v, versions, opts) {
  return PARTS.every((p) => partWord(v, p, versions, opts) === "Approved");
}

/** The least-advanced word of a set: Tweaks Needed wins, then the lowest rank; null for none. */
export function leastWord(words) {
  const ws = (words || []).filter(Boolean);
  if (!ws.length) return null;
  if (ws.includes(TWEAKS)) return TWEAKS;
  return ws.reduce((m, w) => (RANK.indexOf(w) < RANK.indexOf(m) ? w : m));
}

/*
 * The Schedule and Start gate (3.4, 16.6 M9): every live version approved by its parts or dropped, a version the client
 * passed on blocks until it is dropped or asked again, and at least two counted versions. Returns {ok} or the first
 * reason, in letter order, with the version and part it is about, for the strip's one line.
 */
export function gate(versions, opts) {
  const vs = [...(versions || [])].sort((a, b) => a.letter.localeCompare(b.letter));
  for (const v of vs.filter(live)) {
    if (passed(v)) return { ok: false, reason: "passed", letter: v.letter };
    if (lifecycleOf(v) && lifecycleOf(v) !== STATUS.trial) continue;
    for (const p of PARTS) {
      if (partWord(v, p, vs, opts) !== "Approved") {
        return { ok: false, reason: "not_approved", letter: v.letter, part: p, borrowed_from: inherits(v, p, opts && opts.cardLetter) ? (followed(vs, opts && opts.cardLetter) || { letter: "A" }).letter : null };
      }
    }
  }
  if (vs.filter(counted).length < 2) return { ok: false, reason: "needs_two" };
  return { ok: true };
}

/*
 * The placement value (2.2): where the card's work item for one component sits on boards and in Workload. Never shown
 * as a trial card's status. A winner gives Posted; Schedule or a version on trial gives Scheduled (until the winner, the
 * writer does not move the card again); otherwise, over the counted versions, Tweaks Needed wins, then the
 * least-advanced part. Null when no counted version has a word (nothing to place).
 */
export function routeStatusFor(versions, card) {
  const c = card || {};
  const part = COMPONENT_PART[c.component || "video"];
  if (!part) return null;
  if (clean(c.winner_letter, 1)) return "Posted";
  const vs = versions || [];
  if (c.scheduled_at || vs.some((v) => v.status === STATUS.trial)) return "Scheduled";
  const open = vs.filter((v) => counted(v) && !lifecycleOf(v)), theirs = open.filter((v) => !botFixes(v, part));
  // Every one of them is with the trial bot: nothing for the team to do, and nothing to review.
  if (open.length && !theirs.length) return "In Progress";
  return leastWord(theirs.map((v) => partWord(v, part, vs, { cardLetter: c.card_letter, current: c.current })));
}

/*
 * Whose change is it to fix (21 Dec 2026, Sidney: a change goes back to who made the version)? The trial bot's, when it made this
 * version, works for this client, and the change is on the video; the team's in every other case. index.ts puts
 * `bot_made` and `bot_on` on the rows (_shared/trial-maker.mjs). A version the bot is fixing asks nothing of the team,
 * so the work item does not go to Tweaks Needed for it: an editor, or the editor bot, would start on the same change.
 */
export function botFixes(v, part) {
  return part === "video" && v.bot_made === true && v.bot_on === true && counted(v) && !lifecycleOf(v) && ownPartWord(v, part) === TWEAKS;
}
/* Who made a version, for staff: the trial bot, or a person by name. No name for a row whose maker nobody wrote down. */
const NOT_A_NAME = /^(staff|client|system):|^syncview$/i;
function madeBy(v) {
  const bot = v.bot_made === true, name = clean(v.member, 80);
  return { bot, name: bot || v.video !== "card" || NOT_A_NAME.test(name) ? null : name || null };
}

/** May the client answer this part of this version now (stage order on parts; never from the card's status)? */
export function clientMayAnswer(v, part, versions, opts) {
  // An On-trial version a staff edit sent back to the client may be approved by them (16.1, Q1); no other lifecycle.
  if (!counted(v) || (lifecycleOf(v) && lifecycleOf(v) !== STATUS.trial)) return false;
  if (inherits(v, part, opts && opts.cardLetter)) return false;
  return ownPartWord(v, part) === "Client Approval";
}

/*
 * S1 and Q1 (3.6; plan step 1b): once a v2 card is Scheduled or Posted, the client leaves notes only. A change or a pass
 * is refused (card_scheduled), and an Approve is allowed only on a version the team sent back to the client
 * ("Needs the client's OK again"): a part of it that waits on the client, the one named when a part is named. Answers
 * null (go on) or "card_scheduled".
 */
export function scheduledClientRefusal(versions, { kind, letter, part, cardLetter }) {
  if (kind !== "approve") return "card_scheduled";
  const vs = versions || [];
  const v = vs.find((x) => x.letter === letter);
  if (!v) return "card_scheduled";
  const parts = part ? [part] : PARTS;
  return parts.some((p) => clientMayAnswer(v, p, vs, { cardLetter })) ? null : "card_scheduled";
}

/*
 * The effective thumbnail, caption or call to action of a version (3.3, Q-U). v1 and null keep today's reading,
 * coalesce(version, card). On v2: the card's version reads the card; any other version its own value, else Version
 * A's: the card's column while A is the card's version (or until the one-time settle is done, 2.2), A's row otherwise.
 * Once A is dropped it is the card's own version instead (`followed`).
 */
export const FIELDS = ["thumbnail_url", "caption", "cta"];
export function effectiveField(v, field, ctx) {
  const x = ctx || {};
  const card = x.card || {};
  const pick = (s) => (s === null || s === undefined || String(s).trim() === "" ? null : String(s).trim());
  if (x.rules !== "v2") return pick(v && v[field]) || pick(card[field]);
  const cardLetter = x.cardLetter || "A";
  if (v && v.letter === cardLetter) return pick(card[field]);
  const mine = pick(v && v[field]);
  if (mine) return mine;
  if (cardLetter === "A" || x.settled === false) return pick(card[field]);
  // The version it follows: Version A's row, or the card once A is dropped (its own version keeps its fields there).
  const of = followed(x.versions, cardLetter);
  return of && of.letter === cardLetter ? pick(card[field]) : pick(of && of[field]);
}
export function effectiveFields(v, ctx) {
  return Object.fromEntries(FIELDS.map((f) => [f, effectiveField(v, f, ctx)]));
}

/*
 * The rules decision (2.2, Q-P): made once, on the first read under the v2 flag, from the card's state at that moment.
 * Posted, Scheduled, or a version on trial or decided: v1, today's behaviour exactly. Otherwise v2, and the card is
 * converted so that nothing reads its status again:
 *   - a card sent on whole (sentOnWhole for Kasper or the client) gives every live version's three parts the SMM's
 *     stamp, as the system ("carried from the card's send");
 *   - kasperOnRoute, computed once with the card's status: false gives every live version's parts kasper_skipped.
 * cardStatus is the video's, and it speaks for the video only (Sidney, 23 Dec 2026: a caption waits for the account
 * manager's approval before the client sees it): a thumbnail or caption the card (`card`) still has with the account manager gets
 * neither stamp, and a version that already has parts keeps them, because startParts read them off the card just now.
 * Versions that need neither keep parts null. card_letter is mainLetter now (never a blind 'A'); a card version
 * outside A to E stays v1. Returns { rules, card_letter, parts: { <version id>: parts } }.
 */
const BEFORE_SMM_OK = ["", "In Progress", "Rocio Approval", "Video Review", "For SMM Approval", TWEAKS];
export function decideRules(versions, { cardStatus, card, mainLink, now }) {
  const vs = versions || [];
  const status = clean(cardStatus, 40);
  const letter = mainLetter(vs, mainLink);
  const v1 = { rules: "v1", card_letter: letter, parts: {} };
  if (["Posted", "Scheduled"].includes(status)) return v1;
  if (vs.some((v) => [STATUS.trial, STATUS.winner, STATUS.lost].includes(v.status))) return v1;
  if (!V2_LETTERS.includes(letter)) return v1;
  const whole = sentOnWhole(vs, "kasper", status) || sentOnWhole(vs, "client", status);
  const skipKasper = !kasperOnRoute(vs, status);
  const unread = (p) => p !== "video" && !!card && BEFORE_SMM_OK.includes(clean(card[CARD_STATUS_COLUMN[p]], 40));
  const parts = {};
  if (whole || skipKasper) {
    for (const v of vs.filter((x) => live(x) && !hasParts(x))) {
      const rec = {};
      for (const p of PARTS) {
        const r = rec[p] = partRecord(v, p);
        if (unread(p) && v.status !== STATUS.approved) continue;
        if (v.status === STATUS.approved) {
          r.smm_ok_at = r.smm_ok_at || now; r.client_ok_at = r.client_ok_at || now;
          if (!skipKasper) r.kasper_ok_at = r.kasper_ok_at || now;
        }
        if (whole && !r.smm_ok_at) { r.smm_ok_at = now; r.smm_ok_by = "system: carried from the card's send"; }
        if (skipKasper) r.kasper_skipped = true;
      }
      parts[v.id] = rec;
    }
  }
  return { rules: "v2", card_letter: letter, parts };
}

/*
 * One reviewer's answer on parts of one version (the v2 answer; step 2 wires it into answerPatches). Returns the new
 * parts object, or {error}. `toClient` is the SMM's "Approve to client": it sets kasper_skipped on this version's
 * answered parts only. A change asked restarts nothing else; an approve stamps only the named parts.
 * `current` is each part's value as the reviewer saw it ({video: link, thumbnail: url, caption: caption + "|" + cta}):
 * an approve stores its key as the part's approved_value, so a later edit reads For SMM Approval again (21.3). An
 * approve without it is refused: no approval may go unanchored.
 * `alfred`: the Alfred step is on, so the SMM's approve goes to him before Kasper; `skipAlfred` is their "Send to Kasper
 * anyway", and "Approve to client" goes past both.
 */
export const STAGES = ["smm", "alfred", "kasper", "client"];
export function answerParts(v, { stage, kind, parts, note, toClient, needsClient, alfred, skipAlfred, now, current }) {
  if (!STAGES.includes(stage)) return { error: "stage_invalid" };
  if (!["approve", "change"].includes(kind)) return { error: "kind_invalid" };
  const which = (parts && parts.length ? parts : PARTS).filter((p) => PARTS.includes(p));
  if (!which.length) return { error: "part_invalid" };
  if (!live(v)) return { error: "version_dropped" };
  if (kind === "change" && !clean(note, 4000)) return { error: "note_required" };
  if (kind === "approve" && (!current || which.some((p) => current[p] === undefined))) return { error: "value_required" };
  const next = {};
  for (const p of PARTS) next[p] = partRecord(v, p);
  for (const p of which) {
    const r = next[p];
    const word = ownPartWord(v, p);
    // A reviewer's answer moves the part on, as it would a card's status (item 2): it is no longer held at In Progress.
    r.held = false;
    if (kind === "change") {
      r.change = changeOf([...(r.change ? notesOf(r.change).filter((n) => n.note) : []), { by: stage, note: clean(note, 4000), at: now }],
        needsClient !== false || (!!r.change && r.change.needs_client !== false));
      r.rev += 1;
      continue;
    }
    if (word === TWEAKS) return { error: "change_open" };
    // Each stamp anchors the value it was given for (21.3). The value changed since an earlier stamp: Kasper and the
    // client are refused (they would approve something the SMM never saw); the SMM's approve starts the part again.
    const key = valueKey(p, current[p]);
    if (r.approved_value !== null && r.approved_value !== key) {
      if (stage !== "smm") return { error: "value_changed" };
      // What goes on from here is not what the others saw, so the part's number moves with it (see expectedCheck).
      Object.assign(r, { smm_ok_at: null, alfred_ok_at: null, kasper_ok_at: null, client_ok_at: null, rev: r.rev + 1 });
    }
    r.approved_value = key;
    if (stage === "smm") {
      r.smm_ok_at = r.smm_ok_at || now;
      if (toClient) r.kasper_skipped = true;
      else r.kasper_skipped = false; // the SMM's Approve to Kasper puts him back on this part's route (round 10 M3)
      r.alfred_wait = !!alfred && !toClient && !skipAlfred;
      if (r.alfred_wait) r.alfred_ok_at = null;
    } else if (stage === "alfred") {
      if (word !== ALFRED) return { error: "stage_order" };
      Object.assign(r, { alfred_wait: false, alfred_ok_at: now });
    } else if (stage === "kasper") {
      if (word !== "Kasper Approval") return { error: "stage_order" };
      r.kasper_ok_at = now;
    } else {
      if (word !== "Client Approval") return { error: "stage_order" };
      r.client_ok_at = now;
    }
  }
  return { parts: next };
}

/*
 * Step 1b: what a reader gets back for a card whose switch row says rules = 'v2'. Built on readShape (logic.mjs) with
 * the card's status left out (cardStatus null: no rule reads it on v2), then each version gets its own part words and
 * where it waits, read from its parts:
 *   parts    {video, thumbnail, caption}: the word everyone shows (inherited parts read Version A's), or the lifecycle
 *   waits    {smm, alfred, kasper, client}: does any of its own parts wait on that reviewer (an inherited part waits on A)
 *   place    the least-advanced part as today's place words (smm, alfred, kasper, client, approved, new_cut) or the lifecycle
 *   ready    (client) may the client answer any part of it now
 * and the card gets rules, card_letter, and no card-level push: card_behind is always false on v2, because only
 * trial-reels moves a v2 card (the placement reconcile, step 4), never the page's "today's approve".
 */
const PLACE_OF_WORD = Object.freeze({ "In Progress": "smm", "For SMM Approval": "smm", [ALFRED]: "alfred", "Kasper Approval": "kasper", "Client Approval": "client", "Approved": "approved", "Tweaks Needed": "new_cut" });
const WAIT_WORD = Object.freeze({ smm: ["For SMM Approval"], alfred: [ALFRED], kasper: ["Kasper Approval"], client: ["Client Approval"] });
// Alfred is the team's own step: a client link reads what waits on him as waiting on Kasper, as it always has.
const clientWord = (w) => (w === ALFRED ? "Kasper Approval" : w);
export function readShapeV2(base, versions, { client, cardLetter, card, mainLink, posted }) {
  const vs = versions || [];
  const byId = new Map(vs.map((v) => [v.id, v]));
  // What each part is now, from the server's own reads (the card's columns, the work item's link), so an approval whose
  // value was edited since (through the card, Kasper's board, caption-generate, Production) reads For SMM Approval and
  // waits on the SMM again (21.3; Codex on #2638).
  const current = Object.fromEntries(vs.map((v) => [v.letter, currentValues(v, vs, { card, cardLetter, mainLink })]));
  const opts = { cardLetter, current };
  // Step 3 (the readers; plan 16.4, review H1, M9): a v2 version's effective thumbnail, caption and call to action are
  // its own, else Version A's, read from the card while the card's version is A and from A's row otherwise (never the
  // card's while another version is on it). A card with a winner keeps today's reading until step 5 (16.4 L7).
  const ctx = { rules: "v2", card: card || {}, cardLetter: cardLetter || "A", versions: vs };
  const rows = (base.versions || []).map((row) => {
    const v = byId.get(row.id);
    if (!v) return row;
    const life = lifecycleOf(v);
    const real = Object.fromEntries(PARTS.map((p) => [p, partWord(v, p, vs, opts)]));
    const words = life ? Object.fromEntries(PARTS.map((p) => [p, life])) : real;
    const own = PARTS.filter((p) => !inherits(v, p, cardLetter));
    // Step 4 (16.1): On trial is a lifecycle state, not an approval: an On-trial version stays editable, and a part an
    // edit restarted waits on its reviewer again (the SMM tab, Kasper, Today), the version staying On trial.
    const routed = !life || life === STATUS.trial;
    // A card that is Posted is out: nobody asks the client about it any more (scheduledClientRefusal would refuse their answer).
    const waits = Object.fromEntries(Object.entries(WAIT_WORD).filter(([stage]) => !client || stage !== "alfred").map(([stage, ws]) =>
      [stage, routed && counted(v) && !(posted && stage === "client") && own.some((p) => ws.includes(ownPartWord(v, p, current[v.letter][p])))]));
    const least = life || (passed(v) ? "client_dropped" : PLACE_OF_WORD[leastWord(PARTS.map((p) => words[p]))] || "smm");
    // Each part's rev, which a part-scoped write sends back as expected_revision {part, rev} (16.6, round 9 M3).
    const revs = Object.fromEntries(PARTS.map((p) => [p, partRecord(v, p).rev]));
    const out = Object.assign({}, row, { parts: client ? Object.fromEntries(PARTS.map((p) => [p, clientWord(words[p])])) : words, waits, revs, ready: client ? waits.client : row.ready });
    // Step 5 (16.4 L7): after a winner the versions keep reading Version A's row for what they inherit (the card is the
    // winner's now), so every version has its effective fields, winner or not.
    out.effective = effectiveFields(v, ctx);
    // A version's own call to action, beside its own thumbnail and caption (the base row's), so the staff card can show
    // and edit it on the version's tab (step 3). The client link reads only the effective one.
    // Step 4: each part's own word under a lifecycle word too (an On-trial version's part pills on the card, the Post
    // tab's "all three parts approved"); `parts` keeps the lifecycle word where a surface shows one word per version.
    out.part_words = client ? Object.fromEntries(PARTS.map((p) => [p, clientWord(real[p])])) : real;
    if (!client) {
      // changes: what is asked on each of its own parts, by whom and when, for the team only. made_by and bot_fixing: who made it, and
      // whether the trial bot is on its change now (botFixes).
      const asked = own.map((p) => [p, partRecord(v, p).change]).filter(([, c]) => c);
      Object.assign(out, { cta: v.cta || null, place: least, card_status: life || passed(v) ? null : leastWord(PARTS.map((p) => words[p])), made_by: madeBy(v),
        changes: Object.fromEntries(asked.map(([p, c]) => [p, { by: c.by || null, note: c.note || null, at: c.at || null }])) }, botFixes(v, "video") ? { bot_fixing: true } : {});
    }
    // Step 8 (16.2, 16.3): the client link says "Your team is updating Version C" for a live, counted version that does
    // not wait on the client yet but will (one of its own parts still needs the client's OK and is with the team).
    else out.updating = routed && counted(v) && !life && !waits.client
      && own.some((p) => { const r = partRecord(v, p); return r.client_needed && !r.client_ok_at; });
    // Which of its own parts the client was asked about by hand, on a card that otherwise skips them; and which part this
    // post does not have (its word is Approved for every rule, and the page shows N/A).
    const byHand = own.filter((p) => partRecord(v, p).client_asked === true), of = inherits(v, "thumbnail", cardLetter) ? followed(vs, cardLetter) : v;
    if (byHand.length) out.asked = byHand;
    // Which parts are its own. The client link does not read a version's own fields, so without this the page took a version's
    // own caption for Version A's.
    if (client) out.own = own;
    if (of && isUnused(of, "thumbnail")) out.unused = ["thumbnail"];
    return out;
  });
  const countedRows = vs.filter((v) => counted(v) && !lifecycleOf(v));
  const out = Object.assign({}, base, { versions: rows, rules: "v2", card_letter: cardLetter || null,
    card_approvable: countedRows.length > 0 && countedRows.every((v) => approvedByParts(v, vs, opts)) });
  if (!client) {
    out.card_behind = false;
    out.stages_done = Object.fromEntries(STAGES.map((s) => [s, countedRows.length > 0 && !rows.some((r) => r.waits && r.waits[s])]));
  }
  return out;
}

/*
 * The urgent ping to Kasper on a v2 trial card (OPEN_REPAIRS 738). A normal card keeps its ping's marker in its own
 * columns, tied to the card's status; a trial card's status is only a placement value (routeStatusFor), so its marker
 * is kept on the card's trial row (trial_reel_cards.kasper_ping) and tied to what waited on Kasper when it was sent:
 * one key per own part at Kasper Approval, "<letter>.<part>.<rev>". The same rule as readShapeV2's waits.kasper: a
 * counted version, not in a lifecycle state other than On trial, never an inherited part (it waits on Version A).
 * The marker is live while a part it was sent for still waits on him; it is never cleared, it only stops matching.
 */
export function kasperWaiting(versions, opts) {
  return waitingVersions(versions, "kasper", opts).flatMap((w) => w.parts.map((p) => ({ letter: w.letter, part: p, key: w.letter + "." + p + "." + w.revs[p] })));
}
/*
 * What waits on Alfred or on Kasper on one card, version by version: its waiting parts, each part's rev (what an answer sends
 * back as `expected`), and since when (the oldest OK that sent one of them there; null when it was carried from before
 * the trial). The "waiting" action answers it to the review bot.
 */
export function waitingVersions(versions, stage, opts) {
  const o = opts || {};
  const out = [];
  for (const v of [...(versions || [])].sort((a, b) => String(a.letter).localeCompare(String(b.letter)))) {
    const life = lifecycleOf(v);
    if (!counted(v) || (life && life !== STATUS.trial)) continue;
    const parts = PARTS.filter((p) => !inherits(v, p, o.cardLetter)
      && WAIT_WORD[stage].includes(ownPartWord(v, p, o.current && o.current[v.letter] ? o.current[v.letter][p] : undefined)));
    if (!parts.length) continue;
    const at = parts.map((p) => { const r = partRecord(v, p); return Math.max(Date.parse(r.smm_ok_at || "") || 0, Date.parse((stage !== "alfred" && r.alfred_ok_at) || "") || 0); }).filter((t) => t > 0);
    out.push({ letter: v.letter, parts, revs: Object.fromEntries(parts.map((p) => [p, partRecord(v, p).rev])), since: at.length ? new Date(Math.min(...at)).toISOString() : null });
  }
  return out;
}
/** The marker a ping stores: when, by whom (a page label, never a name the page did not send), and what waited. */
export function kasperPingMark(versions, { by, now, cardLetter, current }) {
  const waiting = kasperWaiting(versions, { cardLetter, current });
  if (!waiting.length) return { error: "not_waiting_on_kasper" };
  return { mark: { at: now, by: clean(by, 80) || null, keys: waiting.map((w) => w.key) }, letters: [...new Set(waiting.map((w) => w.letter))] };
}
/** What a staff reader gets: which versions and parts wait on Kasper now, and the ping while it is still live. */
export function kasperPingRead(mark, versions, opts) {
  const waiting = kasperWaiting(versions, opts);
  const m = mark && typeof mark === "object" && !Array.isArray(mark) && clean(mark.at, 40) ? mark : null;
  const keys = m && Array.isArray(m.keys) ? m.keys.map((k) => String(k)) : [];
  const live = !!m && waiting.some((w) => keys.includes(w.key));
  return { waits: [...new Set(waiting.map((w) => w.letter))], parts: PARTS.filter((p) => waiting.some((w) => w.part === p)),
    live, at: live ? clean(m.at, 40) : null, by: live ? clean(m.by, 80) || null : null };
}

/*
 * Step 2: answers on a v2 card write the version's parts. What each part is now, as a reviewer sees it, is computed on
 * the server, never taken from the page: the video link (the card's own link for the card's version), and the
 * effective thumbnail and caption-with-call-to-action (21.3). The approval stores its key (answerParts).
 */
export function currentValues(v, versions, { card, cardLetter, mainLink, settled }) {
  const ctx = { rules: "v2", card: card || {}, cardLetter: cardLetter || "A", versions, settled };
  const link = v.letter === (cardLetter || "A") && clean(mainLink, 2048) ? clean(mainLink, 2048) : clean(v.frame_url, 2048);
  const f = effectiveFields(v, ctx);
  return { video: link, thumbnail: f.thumbnail_url || "", caption: (f.caption || "") + "|" + (f.cta || "") };
}

/** A v2 version's stored status (16.1): its lifecycle word, else read from its parts: change asked, approved, waiting. */
export function statusFromParts(v, versions, opts) {
  const life = lifecycleOf(v);
  if (life) return life;
  const words = PARTS.map((p) => partWord(v, p, versions, opts));
  if (words.includes(TWEAKS)) return STATUS.change;
  return words.every((w) => w === "Approved") ? STATUS.approved : STATUS.waiting;
}

const STAGE_WORD = Object.freeze({ smm: ["In Progress", "For SMM Approval"], alfred: [ALFRED], kasper: ["Kasper Approval"], client: ["Client Approval"] });

/*
 * Never answer an old screen (21 Dec 2026). `expected` is what the reader saw, {"B": {"video": 3}}: each listed part must still
 * have that rev, and every part this press would write ({letter, part}) must be listed, so nobody approves a cut, a
 * caption or a version that came in after they looked. Answers null (go on), "conflict", or "expected_revision_invalid".
 */
export function expectedCheck(versions, expected, writes) {
  if (expected === undefined || expected === null) return null;
  const isObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  if (!isObj(expected)) return "expected_revision_invalid";
  const listed = [];
  for (const [letter, revs] of Object.entries(expected)) {
    if (!/^[A-G]$/.test(letter) || !isObj(revs)) return "expected_revision_invalid";
    for (const [part, rev] of Object.entries(revs)) {
      if (!PARTS.includes(part) || !Number.isInteger(rev) || rev < 0) return "expected_revision_invalid";
      listed.push({ letter, part, rev });
    }
  }
  const moved = listed.some((e) => { const v = (versions || []).find((x) => x.letter === e.letter); return !v || partRecord(v, e.part).rev !== e.rev; });
  return moved || (writes || []).some((w) => !listed.some((e) => e.letter === w.letter && e.part === w.part)) ? "conflict" : null;
}

/*
 * The same answer again: a press whose reply got lost is sent once more, and must read as done, not as a refusal. An approve
 * is already so when the part is past this reviewer on their own OK with no change open; a change when the open one is
 * theirs, in the same words. `rev` is the number the reader saw, when they sent one: an approve of an older cut than
 * the one approved is not the same answer.
 */
function alreadyAnswered(v, part, { stage, kind, note, toClient, skipAlfred, rev }, current) {
  const r = partRecord(v, part);
  if (kind === "change") return !!r.change && notesOf(r.change).some((n) => n.by === stage && clean(n.note, 4000) === clean(note, 4000));
  if (r.change || (rev !== undefined && rev !== r.rev)) return false;
  const past = RANK.indexOf(ownPartWord(v, part, current));
  if (stage === "smm") return past > RANK.indexOf(toClient ? "Kasper Approval" : skipAlfred ? ALFRED : "For SMM Approval");
  if (past <= RANK.indexOf(STAGE_WORD[stage][0])) return false;
  return stage === "alfred" ? !!r.alfred_ok_at : stage === "kasper" ? !!r.kasper_ok_at && !r.kasper_skipped : !!r.client_ok_at;
}

/*
 * One reviewer's answer on a v2 card (step 2): approve, change, pass, or approve_all. Approve and approve_all take each
 * of the version's own parts (never an inherited one: it follows Version A) that waits on this reviewer, or only the
 * named `part`. A change names its part (default video). A pass is the client's "Not this one", as on v1. Returns
 * { patches: [{ id, letter, from, patch }] } with the whole new parts object and the status it implies, or { error }; with
 * `already: true` and nothing to write when this very answer is there already. `expected` is what the reader saw.
 */
export function answerPatchesV2(versions, { stage, kind, letter, note, part, toClient, needsClient, alfred, skipAlfred, expected, card, cardLetter, mainLink, settled }, now) {
  if (!STAGES.includes(stage)) return { error: "stage_invalid" };
  if (!["approve", "change", "approve_all", "pass"].includes(kind)) return { error: "kind_invalid" };
  if (kind === "pass" && stage !== "client") return { error: "pass_client_only" };
  if (part != null && part !== "" && !PARTS.includes(part)) return { error: "part_invalid" };
  if (kind === "change" && !clean(note, 4000)) return { error: "note_required" };
  if (expectedCheck([], expected) === "expected_revision_invalid") return { error: "expected_revision_invalid" };
  const opts = { cardLetter };
  // The words this press answers: the SMM's "Send to Kasper anyway" also takes a part that waits on Alfred.
  const words = stage === "smm" && skipAlfred ? [...STAGE_WORD.smm, ALFRED] : STAGE_WORD[stage];
  const seen = (v, p) => { const e = expected && expected[v.letter]; return e && Number.isInteger(e[p]) ? e[p] : undefined; };
  const one = (v, vs) => {
    if (!live(v)) return { error: "version_dropped" };
    if ([STATUS.winner, STATUS.lost].includes(v.status)) return { error: "version_on_trial" };
    if (!clean(v.frame_url, 2048) && kind !== "change") return { error: "version_has_no_link" };
    if (kind === "pass") {
      if (passed(v)) return { error: "version_passed" };
      if (!PARTS.some((p) => !inherits(v, p, cardLetter) && ownPartWord(v, p) === "Client Approval")) return { error: "stage_order" };
      if (!vs.some((x) => x.letter !== v.letter && counted(x))) return { error: "last_live_version" };
      const old = expectedCheck(versions, expected, []);
      return old ? { error: old } : { patch: { client_pass_at: now } };
    }
    const own = PARTS.filter((p) => !inherits(v, p, cardLetter));
    const now_ = currentValues(v, vs, { card, cardLetter, mainLink, settled });
    const already = (p) => own.includes(p) && alreadyAnswered(v, p, { stage, kind: kind === "change" ? "change" : "approve", note, toClient, skipAlfred, rev: seen(v, p) }, now_[p]);
    let which;
    if (kind === "change") {
      which = [part || "video"];
      if (inherits(v, which[0], cardLetter)) return { error: "part_inherited" };
      if (already(which[0])) return { already: true };
    } else {
      // Each part's word as readShapeV2 reads it (with what the part is now), so a part whose value changed since the
      // SMM's OK, which the page shows as waiting on the SMM, is the part this approve takes (17 Dec: an SMM's Approve
      // was refused nothing_waiting five times on a version the page said waited on them).
      which = (part ? [part] : own).filter((p) => own.includes(p) && words.includes(ownPartWord(v, p, now_[p])));
      if (!which.length && (part ? [part] : own).some(already) && !expectedCheck(versions, expected, [])) return { already: true };
    }
    const bad = kind === "approve_all" ? null : expectedCheck(versions, expected, which.map((p) => ({ letter: v.letter, part: p })));
    if (bad) return { error: bad };
    if (!which.length) return { error: part && !own.includes(part) ? "part_inherited" : "nothing_waiting" };
    const r = answerParts(v, { stage, kind: kind === "change" ? "change" : "approve", parts: which, note, toClient, needsClient, alfred, skipAlfred, now, current: now_ });
    if (r.error) return r;
    const after = Object.assign({}, v, { parts: r.parts });
    const next = vs.map((x) => (x.id === v.id ? after : x));
    const patch = { parts: r.parts, status: statusFromParts(after, next, opts) };
    // The client's own approve clears their "Not this one", as on v1.
    if (stage === "client" && passed(v)) patch.client_pass_at = null;
    return { patch };
  };
  let targets;
  if (kind === "approve_all") {
    const waiting = (v) => PARTS.filter((p) => !inherits(v, p, cardLetter) && words.includes(ownPartWord(v, p, currentValues(v, versions, { card, cardLetter, mainLink, settled })[p])));
    targets = versions.filter((v) => counted(v) && !lifecycleOf(v) && waiting(v).length && clean(v.frame_url, 2048));
    // Every version at once: a version (or a part) that came in after the reader looked is never approved with the rest.
    const bad = expectedCheck(versions, expected, targets.flatMap((v) => waiting(v).map((p) => ({ letter: v.letter, part: p }))));
    if (bad) return { error: bad };
    if (!targets.length) return { patches: [] };
  } else {
    const v = versions.find((x) => x.letter === letter);
    if (!v) return { error: "version_not_found" };
    targets = [v];
  }
  const patches = [];
  let work = versions;
  for (const v0 of targets) {
    const v = work.find((x) => x.id === v0.id);
    const r = one(v, work);
    if (r.error) return { error: r.error };
    if (r.already) return { patches: [], already: true };
    patches.push({ id: v.id, letter: v.letter, from: v.status, patch: r.patch });
    work = work.map((x) => (x.id === v.id ? Object.assign({}, x, r.patch) : x));
  }
  return { patches };
}

/*
 * The client changed the card's caption and approves it in the same press (the caption step of their review page). The
 * page has stored their words on the card; the value the team approved is gone with it, so a plain approve would find the
 * part waiting on the SMM again. Their OK covers their own words, and the team's OKs stand, as on a normal card, when
 * the part waited on the client with exactly the old words (`from`) and the card holds exactly the new ones (`to`):
 * a caption nobody showed the client is never approved. The part's number moves, because its words did.
 */
export function editedApprovePatchV2(versions, { letter, from, to, expected, card, cardLetter }, now) {
  const v = versions.find((x) => x.letter === letter);
  if (!v) return { error: "version_not_found" };
  if (!live(v)) return { error: "version_dropped" };
  if ([STATUS.winner, STATUS.lost].includes(v.status)) return { error: "version_on_trial" };
  const text = (s) => String(s == null ? "" : s).trim();
  const f = effectiveFields(v, { rules: "v2", card: card || {}, cardLetter: cardLetter || "A", versions });
  const value = (words) => text(words) + "|" + (f.cta || "");
  const r = partRecord(v, "caption");
  // Only the card's own version: its words are the card's, which is what the client's page edits.
  if (letter !== (cardLetter || "A") || text(to) !== (f.caption || "")) return { error: "value_changed" };
  if (!r.change && r.client_ok_at && r.approved_value === valueKey("caption", value(to))) return { patches: [], already: true };
  const bad = expectedCheck(versions, expected, [{ letter, part: "caption" }]);
  if (bad) return { error: bad };
  if (ownPartWord(v, "caption", value(from)) !== "Client Approval") return { error: r.change ? "change_open" : "value_changed" };
  const parts = Object.assign(explicitParts(v), { caption: Object.assign({}, r, { client_ok_at: now, approved_value: valueKey("caption", value(to)), rev: r.rev + 1 }) });
  return { patches: [{ id: v.id, letter, from: v.status, patch: withStatus(v, versions, parts, { cardLetter }, passed(v) ? { client_pass_at: null } : {}) }] };
}

/* The parts object of a version made explicit (parts null reads as its one status and stamps, partRecord). */
export function explicitParts(v) {
  return Object.fromEntries(PARTS.map((p) => [p, partRecord(v, p)]));
}
/* The Alfred step is off for this client: a part sent to him while it was on waits on Kasper, as it does without the step, so
   nothing stays with a reviewer who no longer gets it. Read-side only, as skipClientStep. */
export function skipAlfredStep(versions) {
  const waits = (r) => !!r && r.alfred_wait === true;
  return versions.map((v) => (hasParts(v) && PARTS.some((p) => waits(v.parts[p]))
    ? Object.assign({}, v, { parts: Object.fromEntries(Object.entries(v.parts).map(([p, r]) => [p, waits(r) ? Object.assign({}, r, { alfred_wait: false }) : r])) }) : v));
}
/* Clients do not review trials (Sidney, 8 Dec 2026): with the switch off, every v2 version except the card's own
   skips the client step, so its parts read Approved once the team has approved them instead of Client Approval.
   On a card marked Trial only no version waits on the client, the card's own included (Sidney, 21 Dec 2026): cardLetter "".
   Read-side only: it changes what the version rows say, never the rows stored until a normal write carries it. */
export function skipClientStep(versions, cardLetter) {
  return versions.map((v) => {
    if (!hasParts(v) || (cardLetter && v.letter === cardLetter)) return v;
    const parts = Object.assign({}, v.parts);
    // The client was asked about this part by hand (statusPatchV2): they stay on its route.
    for (const p of PARTS) if (!parts[p] || (parts[p].client_needed !== false && parts[p].client_asked !== true)) parts[p] = Object.assign({}, parts[p] || {}, { client_needed: false });
    return Object.assign({}, v, { parts });
  });
}
/* The card's thumbnail is marked N/A (Dec 2026): this post has none, so nobody is asked about it, on the card's version and on
   every version that shows its thumbnail, until somebody picks another word. The card's own column is the one place that says so,
   as on an ordinary card. A version with a thumbnail of its own keeps its own approval.
   Every rule reads such a part as approved, and a write to another part saves it that way too. `na` goes with it wherever it is
   saved: nobody approved it. So once the card no longer says N/A, a part with that mark reads In Progress, never Approved.
   `unused` is for this read alone and is never saved (normPart leaves it out). */
export function skipUnusedThumbnail(versions, card, cardLetter) {
  if (!card) return versions;
  const none = clean(card.graphic_status, 40) === "N/A" && clean(card.video_status, 40) !== "N/A";
  const marked = (v) => hasParts(v) && !!v.parts.thumbnail && v.parts.thumbnail.na === true;
  if (!none && !versions.some(marked)) return versions;
  const letter = cardLetter || "A", at = new Date(0).toISOString();
  const put = (v, thumbnail) => Object.assign({}, v, { parts: Object.assign({}, v.parts, { thumbnail }) });
  return versions.map((v) => {
    if (!hasParts(v)) return v;
    if (none && !inherits(v, "thumbnail", letter) && (v.letter === letter || !own(v, "thumbnail_url"))) {
      const value = effectiveField(v, "thumbnail_url", { rules: "v2", card, cardLetter: letter, versions }) || "";
      return put(v, Object.assign(normPart(v.parts.thumbnail), { smm_ok_at: at, kasper_ok_at: at, client_ok_at: at, alfred_wait: false, held: false, change: null,
        approved_value: valueKey("thumbnail", value), na: true, unused: true }));
    }
    return marked(v) && !v.parts.thumbnail.change ? put(v, notApproved(v.parts.thumbnail)) : v;
  });
}
const notApproved = (p) => { const r = normPart(p); return Object.assign(emptyPart(), { rev: r.rev, client_needed: r.client_needed, held: true }); };
const isUnused = (v, part) => hasParts(v) && !!v.parts[part] && v.parts[part].unused === true;
/*
 * Trial only switched on or off: the versions the client is asked about change route, the card's own one, and every other one too while
 * clients review trials (`review`). On, a version that was only waiting on the client is approved now, and its row says so. Off,
 * every part the client has not approved asks them again, but never on a card that is scheduled, running or won
 * (`locked`): there the client can no longer answer. `versions` are the rows as stored.
 */
export function feedPatchV2(versions, { cardLetter, trialOnly, locked, review }) {
  if (!trialOnly && locked) return [];
  const asked = (v) => (review || v.letter === (cardLetter || "A")) && hasParts(v) && live(v) && !lifecycleOf(v);
  const partsOf = (v) => {
    const parts = explicitParts(v);
    for (const p of PARTS) parts[p] = Object.assign({}, parts[p], { client_needed: parts[p].client_ok_at ? false : !trialOnly || parts[p].client_asked === true });
    return parts;
  };
  // Each one's word is read with the others on their new route too: a version may show Version A's thumbnail or caption.
  const after = (versions || []).map((v) => (asked(v) ? Object.assign({}, v, { parts: partsOf(v) }) : v));
  return (versions || []).filter(asked).flatMap((v) => {
    const parts = partsOf(v), patch = withStatus(v, after, parts, { cardLetter });
    const same = patch.status === v.status && PARTS.every((p) => parts[p].client_needed === partRecord(v, p).client_needed);
    return same ? [] : [{ id: v.id, letter: v.letter, from: v.status, patch }];
  });
}
/* A part starts again through the SMM (16.1, 21.3): its stamps, change and approved value go, its rev goes up; the
   route is the full one again (Kasper back on it, the client at the end). */
/* Step 8 (16.2): a restart keeps where the part's route ends. A staff send-back on a Scheduled card is "team only" unless
   the sender ticked "Needs the client's OK again" (change.needs_client), so its restart ends at Approved after the team,
   never waiting on a client who cannot act; with no change record the part keeps its own choice. */
export function restartPart(parts, part) {
  const was = parts[part] || emptyPart();
  const clientNeeded = was.change ? was.change.needs_client !== false : was.client_needed !== false;
  // A part held at In Progress stays there (item 2): a new link or cut is not a person moving it on.
  return Object.assign({}, parts, { [part]: Object.assign(emptyPart(), { rev: (was.rev || 0) + 1, client_needed: clientNeeded, held: was.held === true },
    was.client_asked === true ? { client_asked: true } : {}) });
}
const withStatus = (v, versions, parts, opts, extra) => {
  const after = Object.assign({}, v, { parts });
  const next = (versions || []).map((x) => (x.id === v.id ? after : x));
  return Object.assign({ parts, status: statusFromParts(after, next, opts) }, extra || {});
};

/*
 * A version's own thumbnail, caption or call to action on a v2 card (step 2, 8 "only the part that changed restarts").
 * The thumbnail restarts the thumbnail part; the caption or the call to action the caption part (21.3). A field the
 * request leaves out stays; an empty one goes back to Version A's (inherits again). The card's version keeps its fields
 * on the card (version_is_card), as before. An On-trial version stays editable and stays On trial (16.1).
 */
export function fieldsPatchV2(versions, { letter, thumbnail_url, caption, cta, cardLetter, card, mainLink }) {
  const v = versions.find((x) => x.letter === letter);
  if (!v) return { error: "version_not_found" };
  if (!live(v)) return { error: "version_dropped" };
  if ([STATUS.winner, STATUS.lost].includes(v.status)) return { error: "version_on_trial" };
  if (letter === (cardLetter || "A")) return { error: "version_is_card" };
  if (thumbnail_url === undefined && caption === undefined && cta === undefined) return { error: "nothing_to_set" };
  const patch = {};
  const text = (raw, max, err) => {
    const s = String(raw == null ? "" : raw);
    if (s.trim().length > max) return { error: err };
    return { value: s.trim() ? s.trim() : null };
  };
  if (thumbnail_url !== undefined) {
    const s = clean(thumbnail_url, 2049);
    if (s && (s.length > 2048 || !/^https:\/\/[^\s<>"']+$/i.test(s))) return { error: s.length > 2048 ? "thumbnail_too_long" : "thumbnail_not_https" };
    if ((s || null) !== (v.thumbnail_url || null)) patch.thumbnail_url = s || null;
  }
  if (caption !== undefined) {
    const t = text(caption, 4000, "caption_too_long");
    if (t.error) return t;
    if (t.value !== (v.caption || null)) patch.caption = t.value;
  }
  if (cta !== undefined) {
    const t = text(cta, 1000, "cta_too_long");
    if (t.error) return t;
    if (t.value !== (v.cta || null)) patch.cta = t.value;
  }
  if (!Object.keys(patch).length) return { patch: null };
  let parts = explicitParts(v);
  const restarted = [];
  if ("thumbnail_url" in patch) { parts = restartPart(parts, "thumbnail"); restarted.push("thumbnail"); }
  if ("caption" in patch || "cta" in patch) { parts = restartPart(parts, "caption"); restarted.push("caption"); }
  return { patch: withStatus(Object.assign({}, v, patch), versions, parts, { cardLetter }, patch), restarted };
}

/* A new video link on a v2 version: only the video part restarts, and only when it replaces a link (a first paste
   keeps what the part had). Never on a decided version. */
export function linkPatchV2(versions, letter, link, opts) {
  const v = versions.find((x) => x.letter === letter);
  if (!v) return { error: "version_not_found" };
  if (!live(v)) return { error: "version_dropped" };
  if ([STATUS.winner, STATUS.lost].includes(v.status)) return { error: "version_on_trial" };
  const had = clean(v.frame_url, 2048);
  if (link === had) return { patch: null };
  if (link && versions.some((x) => x.letter !== letter && clean(x.frame_url, 2048) === link)) return { error: "link_used_by_another_version" };
  const parts = had && link ? restartPart(explicitParts(v), "video") : explicitParts(v);
  return { patch: withStatus(Object.assign({}, v, { frame_url: link || null }), versions, parts, opts, { frame_url: link || null }), restarted: !!(had && link) };
}

/* "New cut ready" / "New thumbnail ready" on a v2 version (step 2, round 8 M4): the part with a change asked starts
   again at the SMM. Also a version's first hand-over (21 Dec 2026): a part still In Progress that has its file goes to the SMM,
   and that is no new cut of an older one (revision stays). A part that is with the SMM is as asked (two editors at once). */
export function newCutPatchV2(versions, letter, part, opts) {
  const p = part || "video";
  if (!["video", "thumbnail"].includes(p)) return { error: "part_invalid" };
  const v = versions.find((x) => x.letter === letter);
  if (!v) return { error: "version_not_found" };
  if (!live(v)) return { error: "version_dropped" };
  if ([STATUS.winner, STATUS.lost].includes(v.status)) return { error: "version_on_trial" };
  const word = ownPartWord(v, p), fixes = word === TWEAKS, first = !fixes && partRecord(v, p).held;
  const itsOwn = !inherits(v, p, opts && opts.cardLetter);
  if (first && !itsOwn) return { error: "part_inherited" };
  if (!fixes && !first) return itsOwn && word === "For SMM Approval" ? { patch: null, already: true } : { error: "version_not_change_asked" };
  if (p === "video" && !clean(v.frame_url, 2048)) return { error: "version_has_no_link" };
  const parts = restartPart(explicitParts(v), p);
  parts[p].held = false;
  return { patch: withStatus(v, versions, parts, opts, p === "video" && fixes ? { revision: (Number(v.revision) || 0) + 1 } : {}) };
}

/*
 * The status picker on a v2 version (V1, D1; per part arrives with step 4's part pills): one word set on each of the
 * version's own parts, or on `part` alone. Approved anchors the values as they are now (21.3). The client's pass goes,
 * as on v1 ("ask again", 21.8). A word that is already so writes nothing ({ patch: null }): Tweaks Needed again never wipes
 * the note of the change that is open. A part set back to the team starts a new round, so its rev goes up (what a
 * reviewer still has on screen no longer matches); moved on, or back to Kasper by his own Undo, it is the same one.
 * `alfred`: the Alfred step is on for this client, and only then is Alfred Review a word here. `by`: who asks a change.
 */
export function statusPatchV2(versions, { letter, status, part, card, cardLetter, mainLink, needsClient, alfred, by, trialOnly }, now) {
  // N/A is for the card's thumbnail alone: the caller marks the card's column with it (skipUnusedThumbnail reads it there).
  const words = [...(part === "thumbnail" && letter === (cardLetter || "A") ? ["N/A"] : []), "In Progress", "For SMM Approval", ...(alfred ? [ALFRED] : []), "Kasper Approval", "Client Approval", "Tweaks Needed", "Approved"];
  const word = clean(status, 40);
  if (!words.includes(word)) return { error: "status_invalid" };
  if (part != null && part !== "" && !PARTS.includes(part)) return { error: "part_invalid" };
  const v = versions.find((x) => x.letter === letter);
  if (!v) return { error: "version_not_found" };
  if (!live(v)) return { error: "version_dropped" };
  if ([STATUS.winner, STATUS.lost].includes(v.status)) return { error: "version_on_trial" };
  if (!clean(v.frame_url, 2048) && [ALFRED, "Kasper Approval", "Client Approval", "Approved"].includes(word)) return { error: "version_has_no_link" };
  const own = PARTS.filter((p) => !inherits(v, p, cardLetter));
  // A word for the whole version says nothing about a part this post does not have.
  const which = part ? [part] : own.filter((p) => !isUnused(v, p));
  if (which.some((p) => !own.includes(p))) return { error: "part_inherited" };
  const cur = currentValues(v, versions, { card, cardLetter, mainLink });
  if (!passed(v) && which.every((p) => (isUnused(v, p) ? "N/A" : ownPartWord(v, p, cur[p])) === word)) return { patch: null };
  const parts = explicitParts(v);
  for (const p of which) {
    const r = parts[p].na && !parts[p].change ? notApproved(parts[p]) : Object.assign({}, parts[p]);
    const hadChange = !!r.change, wasOut = !!r.smm_ok_at;
    const stamps = (s, k, c) => Object.assign(r, { smm_ok_at: s ? r.smm_ok_at || now : null, kasper_ok_at: k ? r.kasper_ok_at || now : null, client_ok_at: c ? r.client_ok_at || now : null, change: null });
    // Item 2: In Progress is a place of its own, as on a card; every other word moves the part off it.
    r.held = word === "In Progress";
    if (word !== TWEAKS) r.alfred_wait = word === ALFRED;
    if (word === ALFRED || word === "In Progress" || word === "For SMM Approval") r.alfred_ok_at = null;
    if ((word === TWEAKS && !hadChange) || (wasOut && (word === "In Progress" || word === "For SMM Approval"))) r.rev += 1;
    if (word === "In Progress" || word === "For SMM Approval") stamps(false, false, false);
    else if (word === ALFRED || word === "Kasper Approval") Object.assign(stamps(true, false, false), { kasper_skipped: false });
    // On a card marked Trial only the client is skipped, unless somebody asks them by hand (Sidney, 30 Dec 2026): that is this
    // press, and it stays with the part, so a fix they asked for comes back to them. Approved takes them off again.
    else if (word === "Client Approval") Object.assign(stamps(true, !r.kasper_skipped, false), { client_needed: true }, trialOnly ? { client_asked: true } : {});
    else if (word === "Approved" || word === "N/A") Object.assign(stamps(true, !r.kasper_skipped, true), { approved_value: valueKey(p, cur[p]) });
    else r.change = { by: by || "smm", note: null, at: now, needs_client: needsClient !== false };
    if (word === "N/A") r.na = true; else delete r.na;
    if (word === "Approved" || word === "N/A") delete r.client_asked;
    else if (word !== "Tweaks Needed") r.approved_value = [ALFRED, "Kasper Approval", "Client Approval"].includes(word) ? valueKey(p, cur[p]) : null;
    parts[p] = r;
  }
  const extra = passed(v) ? { client_pass_at: null } : {};
  return { patch: withStatus(v, versions, parts, { cardLetter }, extra) };
}

/*
 * Step 8 (plan 3.6): deleting a change comment reopens that part. The part's change record goes and the part reads
 * where its stamps put it again (a change never clears them). Only the change the comment asked for: with `note`, the
 * open change must carry those words (a deleted older comment never withdraws a newer change), and what others asked
 * on the same part stays asked. A client withdraws only their own change, also one that came in without its words
 * (route.mjs carried).
 */
export function withdrawPatchV2(versions, { letter, part, note, by, cardLetter }) {
  const v = versions.find((x) => x.letter === letter);
  if (!v) return { error: "version_not_found" };
  if (!PARTS.includes(part)) return { error: "part_invalid" };
  if (!live(v)) return { error: "version_dropped" };
  const parts = explicitParts(v);
  const r = Object.assign({}, parts[part]);
  if (!r.change) return { error: "no_change" };
  const notes = notesOf(r.change), words = clean(note, 4000), mine = (n) => by !== "client" || n.by === "client";
  const said = words ? notes.filter((n) => clean(n.note, 4000) === words || (by === "client" && n.by === "client" && !n.note)) : notes;
  if (!notes.some(mine)) return { error: "not_yours" };
  if (!said.some(mine)) return { error: said.length ? "not_yours" : "change_moved" };
  const gone = words ? said.filter(mine).slice(-1) : said.filter(mine), left = notes.filter((n) => !gone.includes(n));
  r.change = left.length ? changeOf(left, r.change.needs_client !== false) : null;
  parts[part] = r;
  return { patch: withStatus(v, versions, parts, { cardLetter }) };
}

/* Bring back on a v2 version: reviewed again from the start, every part restarted. Version A's approved thumbnail and caption
   stay approved: nobody can have changed them while it was away, and the versions that show them must not lose their OK
   because A came back. */
export function restorePatchV2(versions, letter, opts) {
  const v = versions.find((x) => x.letter === letter);
  if (!v) return { error: "version_not_found" };
  if (v.status !== STATUS.dropped) return { patch: null };
  let parts = explicitParts(v);
  for (const p of PARTS) if (letter !== "A" || p === "video" || ownPartWord(v, p) !== "Approved") parts = restartPart(parts, p);
  const back = Object.assign({}, v, { status: STATUS.waiting });
  return { patch: Object.assign(withStatus(back, versions, parts, opts), passed(v) ? { client_pass_at: null } : {}) };
}

/* Import from Frame (V2) and the card-link heal on a v2 card: each replaced link restarts only the version's video part,
   as a pasted link does (linkPatchV2), never the v1 version-level reset that leaves the old part stamps standing
   (Codex on #2638). `updates` are importPlan's (or healMainPatch's) changes; each keeps its id, letter and from. */
export function linkUpdatesV2(versions, updates, cardLetter) {
  const out = [];
  for (const u of updates || []) {
    const link = clean(u && u.patch && u.patch.frame_url, 2048);
    const r = linkPatchV2(versions, u.letter, link, { cardLetter });
    if (r.error) return { error: r.error };
    if (r.patch) out.push(Object.assign({}, u, { patch: r.patch, restarted: !!r.restarted }));
  }
  return { updates: out };
}

/*
 * Concurrency (16.6, round 9 M3): answer, version_status_set, version_fields_set and version_link_set may say what they
 * were made against. A number is the version's `revision` (the video cut counter, on either rules); {part, rev} is one
 * part's rev, on a v2 card only. Left out, nothing is checked (pages from before send none). Answers null (go on),
 * "conflict" (it moved since) or "expected_revision_invalid".
 */
export function revisionCheck(v, expected, opts) {
  if (expected === undefined || expected === null || expected === "") return null;
  if (typeof expected === "object") {
    if (Array.isArray(expected) || !(opts && opts.v2) || !PARTS.includes(expected.part) || !Number.isInteger(expected.rev) || expected.rev < 0) return "expected_revision_invalid";
    return partRecord(v, expected.part).rev === expected.rev ? null : "conflict";
  }
  const n = typeof expected === "number" ? expected : /^\d{1,9}$/.test(String(expected)) ? Number(expected) : NaN;
  if (!Number.isInteger(n) || n < 0) return "expected_revision_invalid";
  return (Number(v.revision) || 0) === n ? null : "conflict";
}

/*
 * Two people on one version at the same moment (21 Dec 2026). `changes` were worked out on `fresh`; may they go in for somebody who
 * pressed on `before`? Yes when both hold:
 *   - everything they write over still reads as it did then: another part answered meanwhile is no reason to refuse this
 *     one. The version's own status and revision follow from its parts, so they do not count. A write about the version
 *     as a whole (the client's "Not this one", Drop) is about what they saw of it: the same link, the same part numbers.
 *   - nothing of what the press wanted (`asked`, worked out on `before`) is left out in silence: a part that `changes` no
 *     longer write reads as asked already, or its version is dropped.
 * `change`: a change is asked on the cut they saw, so an OK somebody gave that same cut meanwhile never loses it.
 * `approve`: a part that is as far as they wanted it, or further, and has no change open, is as asked (two people
 * approved it, and the next reviewer was quick).
 */
export function sameGround(before, fresh, changes, { change, approve, asked } = {}) {
  const same = (a, b) => JSON.stringify(a == null ? null : a) === JSON.stringify(b == null ? null : b);
  const asSeen = (was, is) => same(was, is) || (!!change && was.rev === is.rev && same(was.change, is.change));
  const of = (vs, c) => (vs || []).find((v) => v.id === c.id);
  const fits = (changes || []).every((c) => {
    const was = of(before, c), is = of(fresh, c), patch = c.patch || {};
    if (!was || !is) return false;
    if (!patch.parts && !(same(was.frame_url, is.frame_url) && PARTS.every((p) => partRecord(was, p).rev === partRecord(is, p).rev))) return false;
    return Object.keys(patch).every((k) => {
      if (k === "status" || k === "revision") return true;
      if (k !== "parts") return same(was[k], is[k]);
      return PARTS.every((p) => same(patch.parts[p], partRecord(is, p)) || asSeen(partRecord(was, p), partRecord(is, p)));
    });
  });
  const writes = (c, v, p) => !!(c && c.patch && c.patch.parts) && !same(c.patch.parts[p], partRecord(v, p));
  return fits && (asked || []).every((c) => {
    const was = of(before, c), is = of(fresh, c), now = (changes || []).find((x) => x.id === c.id);
    return !!was && !!is && (!live(is) || PARTS.every((p) => {
      if (!writes(c, was, p) || writes(now, is, p)) return true;
      const wanted = ownPartWord(Object.assign({}, was, { parts: c.patch.parts }), p), there = ownPartWord(is, p);
      return there === wanted || (!!approve && there !== TWEAKS && RANK.indexOf(there) > RANK.indexOf(wanted));
    }));
  });
}

/*
 * Kasper's history on a v2 card (plan step 1b, rounds 15 and 16 H1) is built from the trial-reels ledger alone, per
 * version and per part. A row adds what a v2 answer or status pick did: the part it was about, and when a write by anyone
 * but Kasper moved a part past him (his OK stamped for him by a status pick, or kasper_skipped set by "to the client"),
 * kasper_skipped: true with those parts, so his history names the person who did it. Kasper's own decisions are his
 * rows: an answer given at his stage, or anything he does himself (`kasper`: the roster says the caller is him; he works
 * with an admin key, so the role alone never told). `stage` is whom an answer was given for, `by` who gave it.
 */
export function ledgerPayloadV2(before, change, { part, role, stage, by, kasper } = {}) {
  const out = Object.assign({ part: part || null }, stage ? { stage } : {}, by ? { by } : {});
  const after = change && change.patch && change.patch.parts;
  if (!after || typeof after !== "object" || kasper || stage === "kasper" || String(role || "").toLowerCase() === "kasper") return out;
  const was = before || {};
  const skipped = PARTS.filter((p) => {
    const a = after[p], b = partRecord(was, p);
    if (!a || b.kasper_ok_at || b.kasper_skipped) return false;
    return !!(a.kasper_ok_at || a.kasper_skipped === true);
  });
  // Where the part went, in the card's words (Client Approval, Approved): a v2 row's to_status is the version's own
  // status ("waiting" on an SMM's Approve to the client), which says nothing about the move (Codex on #2649).
  if (skipped.length) {
    const afterV = Object.assign({}, was, change.patch, { parts: after });
    Object.assign(out, { kasper_skipped: true, parts_skipped: skipped, to_word: ownPartWord(afterV, skipped[0]) });
  }
  return out;
}


/*
 * Step 4 (plan 3.4, 16.6): Schedule, Start trial and the morning rule.
 *
 * Is this v2 card scheduled? The server and the page read the same answer (found live on 10 Nov, #2648): the switch
 * row's scheduled_at, or the card's video already Scheduled or Posted (a status the bridge carried from Production).
 */
export function isScheduled(sw, card) {
  return !!(sw && sw.scheduled_at) || ["Scheduled", "Posted"].includes(clean(card && card.video_status, 40));
}

/* Today's date and hour in US Eastern (daylight saving from the time zone database), the clock the morning rule and
   the Posted robot both keep. */
export function easternNow(nowMs) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(nowMs));
  const get = (t) => (parts.find((p) => p.type === t) || {}).value || "";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) };
}

/* The first hour of the scheduled date at which the morning rule starts a trial (Q-N: 06:00 US Eastern). */
export const MORNING_HOUR_ET = 6;

/*
 * The morning rule (3.4, Q-N): a scheduled v2 trial starts on the morning of its date, "on or before today" in US
 * Eastern, never "equals today": from 06:00 on the date itself, at any hour once the date has passed (so a card
 * scheduled late starts on the next read, "Starts now: the date has passed"). It needs the card's video to read
 * Scheduled (2.2 item 4: a person who moved the video off Scheduled holds the start) and the switch row's
 * scheduled_at. The gate is checked by the caller.
 */
export function morningDue({ scheduledAt, scheduledDate, cardStatus, nowMs }) {
  if (!scheduledAt) return false;
  if (clean(cardStatus, 40) !== "Scheduled") return false;
  const date = clean(scheduledDate, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const et = easternNow(nowMs);
  return date < et.date || (date === et.date && et.hour >= MORNING_HOUR_ET);
}

/*
 * Start trial and the morning rule's one write (3.4, 16.1): every counted version that is not already in a lifecycle
 * state goes On trial, with no 24 h end (trial_ends_at stays empty on v2; the winner can be picked any time, step 5).
 * The gate is the Schedule gate: every live version approved by its parts or dropped, a passed version blocks, at least
 * two counted. Already on trial: nothing to do (idempotent, so two reads never start it twice). A picked winner or a
 * trial that ended without one is refused.
 */
export function trialStartPatchesV2(versions, { now, cardLetter, current, closed }) {
  const vs = versions || [];
  if (vs.some((v) => v.status === STATUS.winner)) return { error: "winner_picked" };
  if (closed) return { error: "trial_closed" };
  if (vs.some((v) => v.status === STATUS.trial)) return { patches: [] };
  const g = gate(vs, { cardLetter, current });
  if (!g.ok) return { error: g.reason === "needs_two" ? "needs_two" : "not_all_approved", gate: g };
  return { patches: vs.filter((v) => counted(v) && !lifecycleOf(v))
    .map((v) => ({ id: v.id, letter: v.letter, from: v.status, patch: { status: STATUS.trial, posted_at: now, trial_ends_at: null } })) };
}

/*
 * Schedule and Unschedule (3.4, 2.2 item 4). Schedule needs the gate and writes only the switch row's scheduled_at;
 * the card's date is the card's own (the page saves it as today). Unschedule clears scheduled_at, and is refused once
 * the trial runs. Both are refused on a card whose video is Posted (Q-W: "move it back there first"), after a winner
 * and on a closed trial. Answers { patch } for the switch row, or { error, gate }.
 */
export function scheduleCheckV2(versions, { schedule, sw, card, cardLetter, current, now }) {
  const vs = versions || [];
  if (clean(card && card.video_status, 40) === "Posted") return { error: "card_posted" };
  if (vs.some((v) => v.status === STATUS.winner) || clean(sw && sw.winner_letter, 1)) return { error: "winner_picked" };
  if (sw && sw.trial_closed_at) return { error: "trial_closed" };
  if (!schedule) {
    if (vs.some((v) => v.status === STATUS.trial)) return { error: "trial_running" };
    return { patch: { scheduled_at: null } };
  }
  const g = gate(vs, { cardLetter, current });
  if (!g.ok) return { error: g.reason === "needs_two" ? "needs_two" : "not_all_approved", gate: g };
  return { patch: sw && sw.scheduled_at ? {} : { scheduled_at: now } };
}

/*
 * Clear, Schedule, Unschedule and Start trial are refused for Kasper (decided 10 Nov, with #2652): he works with an
 * admin key, so staffAllows cannot tell him from an admin. The verified staff identity's roster member id is compared
 * with the runtime flag trial_reels_kasper_members ({"member_ids": [...]}); never a name string. No ids listed: no one
 * is refused (the flag is how the supervisor names him; a missing flag is not a reason to refuse every admin).
 */
export const KASPER_ACTIONS = ["schedule", "unschedule", "trial_start", "trial_clear", "winner_undo"];

/*
 * Who may turn a card's trial on or off (Sidney, 17 Nov 2026: "I don't want other people to play around with the old
 * or the new version"): the runtime flag trial_reels_switch_staff, {"staff": [member id or full name, ...]} or
 * {"all": true}, the same shape as the page's staff switches. `member` is the verified staff member ({id, name}).
 * Missing, unreadable or wrongly shaped: nobody. A "*" entry is not a wildcard. Names compare trimmed and lower-cased,
 * as the page does.
 */
export function switchStaffAllows(flagValue, member) {
  const v = flagValue && typeof flagValue === "object" && !Array.isArray(flagValue) ? flagValue : null;
  if (!v || !member) return false;
  const id = clean(member.id, 80).toLowerCase(), name = clean(member.name, 200).toLowerCase();
  if (!id && !name) return false;
  if (v.all === true) return true;
  const list = Array.isArray(v.staff) ? v.staff.filter((x) => typeof x === "string" && x.trim() && x.trim() !== "*").map((x) => x.trim().toLowerCase()) : [];
  return (!!id && list.includes(id)) || (!!name && list.includes(name));
}
export function kasperMemberIds(flagValue) {
  const ids = flagValue && typeof flagValue === "object" && !Array.isArray(flagValue) && Array.isArray(flagValue.member_ids) ? flagValue.member_ids : [];
  return ids.map((x) => clean(x, 80).toLowerCase()).filter((x) => /^[0-9a-f-]{8,}$/.test(x));
}

/*
 * Step 5 (plan 3.3, 3.4 point 5, 16.3, 16.7): the swap protocol's server rules. The page writes the card's columns (the
 * link through Production's attach, the thumbnail, caption and call to action through the card save); trial-reels keeps
 * the marker (swap_record) and the version rows, and refuses everything else while a marker is pending.
 *
 * swap_record: {attempt_id, direction (pick | clear), state (pending | done), started_at, by, target, before: {card_letter},
 * steps_done: [...]}. One attempt at a time: a new one starts only on an empty or done record.
 */
export const SWAP_DIRECTIONS = ["pick", "clear", "drop", "settle", "off"];
export const SWAP_STEPS = ["fields_filed", "link", "fields", "card_save", "versions", "reconciled"];
export const swapPending = (sw) => !!(sw && sw.swap_record && typeof sw.swap_record === "object" && sw.swap_record.state === "pending");
/** "Did not finish" is offered only after about two minutes without progress (16.3). */
export const SWAP_STALL_MS = 2 * 60 * 1000;
export function swapStalled(rec, nowMs) {
  if (!rec || rec.state !== "pending") return false;
  const at = Date.parse(rec.progress_at || rec.started_at || "");
  return Number.isFinite(at) && nowMs - at >= SWAP_STALL_MS;
}

/* What became of this attempt: "finished", "put_back", or "" while it runs or when the marker is another attempt's. The last step
   of a swap is asked again when its answer got lost; an attempt that went through answers as done, never as a refusal. */
export function swapOutcome(sw, attemptId) {
  const rec = sw && sw.swap_record, id = clean(attemptId, 64);
  if (!id || !rec || typeof rec !== "object" || rec.state !== "done" || clean(rec.attempt_id, 64) !== id) return "";
  return rec.put_back === true || rec.direction === "put_back" ? "put_back" : "finished";
}

/*
 * swap_begin (16.3): may this attempt start? Pick: no winner yet, the target is On trial and all three of its parts read
 * Approved (the Pick refuses a version whose parts are not all approved, 3.4), with a link. Clear: a winner is picked and
 * the record is a done pick (never a drop or settle). Answers { record } (pending) or { error }.
 */
export function swapBeginCheck(versions, sw, { direction, letter, attemptId, by, now, cardLetter, current }) {
  if (!SWAP_DIRECTIONS.includes(direction)) return { error: "direction_invalid" };
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(clean(attemptId, 80))) return { error: "attempt_invalid" };
  if (swapPending(sw)) return { error: "swap_in_progress" };
  const vs = versions || [];
  const cl = cardLetter || (sw && sw.card_letter) || "A";
  if (direction === "pick") {
    if (clean(sw && sw.winner_letter, 1) || vs.some((v) => v.status === STATUS.winner)) return { error: "winner_picked" };
    const v = vs.find((x) => x.letter === letter);
    if (!v) return { error: "version_not_found" };
    if (v.status !== STATUS.trial) return { error: "version_not_on_trial" };
    if (!clean(v.frame_url, 2048)) return { error: "version_has_no_link" };
    const parts = Object.fromEntries(PARTS.map((p) => [p, partWord(v, p, vs, { cardLetter: cl, current })]));
    if (!PARTS.every((p) => parts[p] === "Approved")) return { error: "not_all_approved", part: PARTS.find((p) => parts[p] !== "Approved") };
  } else if (direction === "clear") {
    const rec = sw && sw.swap_record;
    if (!clean(sw && sw.winner_letter, 1)) return { error: "no_winner" };
    // A Clear that was put back leaves its own marker, with the pick's card version in it: the winner stands, and Clear may run again.
    if (!rec || !["pick", "clear"].includes(rec.direction) || rec.state !== "done") return { error: "clear_needs_pick" };
  }
  let target = direction === "pick" ? letter : null;
  if (["drop", "settle", "off"].includes(direction) && (clean(sw && sw.winner_letter, 1) || vs.some((v) => v.status === STATUS.winner))) return { error: "winner_picked" };
  if (direction === "drop") {
    // Q-T (Sidney, 6 Nov): dropping the card's version makes the first other live counted version with a link the card;
    // on a Scheduled card it must also have all three parts approved.
    if (letter !== cl) return { error: "not_card_version" };
    const next = nextCardVersion(vs, cl, { scheduled: !!(sw && sw.scheduled_at), current });
    if (next.error) return next;
    target = next.letter;
  } else if (direction === "settle") {
    if (!settleDue(vs, sw)) return { error: "settle_not_due" };
    target = cl;
  } else if (direction === "off") {
    // 23.1: the version that stays on the card when the trial is switched off (default: the card's own).
    const v = vs.find((x) => x.letter === letter);
    if (!v || !live(v)) return { error: "version_not_found" };
    if (!clean(v.frame_url, 2048)) return { error: "version_has_no_link" };
    if (sw && sw.scheduled_at && !PARTS.every((p) => partWord(v, p, vs, { cardLetter: cl, current }) === "Approved")) return { error: "not_all_approved" };
    target = letter;
  }
  const before = direction === "clear" ? clean(sw.swap_record.before && sw.swap_record.before.card_letter, 1) || "A" : cl;
  if (direction === "clear") target = before;
  const settled = !!(sw && sw.swap_record && sw.swap_record.settled) || direction === "settle";
  return { record: { attempt_id: clean(attemptId, 64), direction, state: "pending", started_at: now, progress_at: now, by: clean(by, 80),
    target, dropping: direction === "drop" ? letter : null, settled,
    before: { card_letter: before, winner_letter: clean(sw && sw.winner_letter, 1) || null }, steps_done: [] } };
}

/* Q-T: the version that becomes the card when the card's version is dropped: the first other live counted version, in
   letter order, with a link; on a Scheduled card it must have all three parts approved. */
export function nextCardVersion(versions, cardLetter, { scheduled, current } = {}) {
  const vs = [...(versions || [])].sort((a, b) => a.letter.localeCompare(b.letter));
  const others = vs.filter((v) => v.letter !== cardLetter && counted(v) && ![STATUS.winner, STATUS.lost].includes(v.status) && clean(v.frame_url, 2048));
  if (!others.length) return { error: "no_next_card_version" };
  // The first one is the one; on a Scheduled card it is refused until it is approved ("Version B is not approved yet").
  const first = others[0];
  if (scheduled && !PARTS.every((p) => partWord(first, p, vs, { cardLetter, current }) === "Approved")) return { error: "next_not_approved", letter: first.letter };
  return { letter: first.letter };
}

/* The one-time settle (2.2, round 7 H2): a card the old Drop moved (its version is not A) whose Version A row has none of
   its own thumbnail, caption or call to action, and that was never settled. */
export function settleDue(versions, sw) {
  if (!sw || sw.rules !== "v2") return false;
  const cl = clean(sw.card_letter, 1) || "A";
  if (cl === "A" || (sw.swap_record && sw.swap_record.settled)) return false;
  const a = (versions || []).find((v) => v.letter === "A");
  return !!a && !own(a, "thumbnail_url") && !own(a, "caption") && !own(a, "cta");
}

/*
 * The outgoing card version's four fields, filed into its own row before the card changes (16.3, 3.3): its link stays
 * its row's link; its thumbnail, caption and call to action are the card's. Written as explicit values on its row so the
 * version keeps them once another version is the card. Answers the row patch, or null when nothing differs.
 */
export function fileCardFieldsPatch(versions, cardLetter, card) {
  const v = (versions || []).find((x) => x.letter === cardLetter);
  if (!v) return null;
  const pick = (s) => (s === null || s === undefined || String(s).trim() === "" ? null : String(s).trim());
  const patch = {};
  for (const f of FIELDS) if (pick(card && card[f]) !== pick(v[f])) patch[f] = pick(card && card[f]);
  return Object.keys(patch).length ? patch : null;
}

const KEPT = [["thumbnail", ["thumbnail_url"]], ["caption", ["caption", "cta"]]];
/*
 * Version A is dropped and other versions show its thumbnail or caption. Where the card holds the same value they follow
 * the card's version from now on (`followed`) and nothing changes on screen. Where it does not (the new card version has
 * its own), A's value and the answers it has so far become the version's own: it goes on showing what it showed, and the
 * part can still be answered. The new card version takes A's answers for what it showed of A. `card` is the card as it is after the drop. Answers changes for applyChanges.
 */
export function keepDroppedPatches(versions, letter, { card, cardLetter }) {
  const a = (versions || []).find((v) => v.letter === "A");
  if (letter !== "A" || !a) return [];
  const out = [];
  const shown = (fields) => fields.every((f) => clean(a[f], 20000) === clean(card && card[f], 20000));
  // The new card version showed A's thumbnail or caption, and the card still holds it: A's answers come with it. Without them
  // a thumbnail everyone had approved would read In Progress, and a Scheduled card could not start its trial.
  const next = versions.find((v) => v.letter === cardLetter);
  if (next && live(next) && next.letter !== "A") {
    const parts = explicitParts(next), took = KEPT.filter(([part, fields]) => inherits(next, part, "A") && shown(fields));
    for (const [part] of took) parts[part] = Object.assign({}, partRecord(a, part), { rev: (Number(parts[part].rev) || 0) + 1 });
    if (took.length) out.push({ id: next.id, letter: next.letter, from: next.status, patch: { parts } });
  }
  for (const v of versions) {
    if (!live(v) || v.letter === "A" || v.letter === cardLetter) continue;
    const patch = {};
    for (const [part, fields] of KEPT) {
      if (!inherits(v, part, cardLetter)) continue;
      if (!fields.some((f) => own(a, f)) || shown(fields)) continue;
      for (const f of fields) if (own(a, f)) patch[f] = a[f];
      const parts = patch.parts || explicitParts(v);
      patch.parts = Object.assign({}, parts, { [part]: Object.assign({}, partRecord(a, part), { rev: (Number(parts[part] && parts[part].rev) || 0) + 1 }) });
    }
    if (patch.parts) out.push({ id: v.id, letter: v.letter, from: v.status, patch });
  }
  return out;
}

/* The pick (3.4 point 5): the winner becomes 'winner', every other On-trial version 'lost' ("Not chosen"); dropped and
   passed versions stay as they are. */
export function winnerPatchesV2(versions, letter) {
  return (versions || []).flatMap((v) => {
    if (v.letter === letter) return [{ id: v.id, letter: v.letter, from: v.status, patch: { status: STATUS.winner } }];
    if (v.status === STATUS.trial) return [{ id: v.id, letter: v.letter, from: v.status, patch: { status: STATUS.lost } }];
    return [];
  });
}

/*
 * Clear the winner (3.3, Sidney 6 Nov): every version that was in the trial goes back to the start: its lifecycle word
 * goes and each of its parts restarts at For SMM Approval (the client link then says "Your team is updating Version B"
 * until the team approves again). Dropped versions stay dropped.
 */
export function clearPatchesV2(versions) {
  return (versions || []).flatMap((v) => {
    if (![STATUS.winner, STATUS.lost, STATUS.trial, "no clear winner"].includes(v.status)) return [];
    let parts = explicitParts(v);
    for (const p of PARTS) parts = restartPart(parts, p);
    return [{ id: v.id, letter: v.letter, from: v.status, patch: { status: STATUS.waiting, parts, posted_at: null, trial_ends_at: null } }];
  });
}

/* End the trial without a winner (16.7): every On-trial version becomes "no clear winner". */
export function endTrialPatchesV2(versions) {
  const vs = versions || [];
  if (vs.some((v) => v.status === STATUS.winner)) return { error: "winner_picked" };
  const on = vs.filter((v) => v.status === STATUS.trial);
  if (!on.length) return { error: "trial_not_running" };
  return { patches: on.map((v) => ({ id: v.id, letter: v.letter, from: v.status, patch: { status: "no clear winner" } })) };
}
