// trial-reels: the rules, as plain JavaScript with no Deno parts, so test/trial-reels-logic.js runs them in Node.
// index.ts reads and writes the database and calls these to decide what changes.
// Plan: docs/features/TRIAL_REELS_PLAN.md (approved as #2352). One row per version lives in studio_trial_versions;
// the card's switch in trial_reel_cards. The card's own status is never written here: the page calls today's saves.

export const FLAG_KEY = "trial_reels_pages";
export const LETTERS = ["A", "B", "C", "D", "E", "F", "G"];
// The status words are #2349's. SyncView writes these seven and never "no clear winner".
export const STATUS = Object.freeze({
  waiting: "waiting",
  approved: "approved",
  change: "change asked",
  dropped: "dropped",
  trial: "on trial",
  winner: "winner",
  lost: "lost",
});
export const STAGES = ["smm", "kasper", "client"];
export const TRIAL_MS = 24 * 60 * 60 * 1000;
export const ACTIONS = ["list", "read", "switch_set", "version_link_set", "version_drop", "version_restore", "version_new_cut", "version_add", "answer", "trial_start", "winner_set", "winner_undo", "version_status_set", "version_fields_set", "versions_import", "schedule", "unschedule", "swap_begin", "swap_step", "swap_putback", "swap_finish", "trial_end", "change_withdraw", "kasper_ping", "feed_set", "card_scrap"];
// What a client review link may do. Everything else needs a staff key.
// change_withdraw: a client deleting their own change comment reopens that part (only their own; v2.mjs withdrawPatchV2).
// card_scrap: the client's Scrap clip on a card with trial versions, as on any other card (scrapRefusal below).
export const CLIENT_ACTIONS = ["list", "read", "answer", "change_withdraw", "card_scrap"];
// What of it a link may do without its own token, by the client's name alone (owner, Q5: links from before tokens). Scrapping a
// whole clip is not on it.
export const TOKENLESS_ACTIONS = ["list", "read", "answer", "change_withdraw"];

/* Many clients' lists in one request (session Trialchange, OPEN_REPAIRS 631). Kasper's queue asked once per client
   (48 at once on 2 Nov), and the platform refused part of such a burst (RATE_LIMIT_EXCEEDED). Staff only: a client link
   reads its own client. At most LIST_MANY_MAX clients a request; the browser sends more as several. */
export const LIST_MANY_ACTION = "list_many";
export const LIST_MANY_MAX = 50;
export const LIST_MANY_ALL = "all";   // clients: "all" asks for every client that has a card on trial (Kasper's queue)

/* What waits on Alfred or on Kasper, version by version, across every client (21 Dec 2026): the review bot's list
   (higgsfield-mcp trialreview.mjs). It names no card and no client, as list_many. Admin and SMM keys only. */
export const WAITING_ACTION = "waiting";
export const WAITING_STAGES = ["alfred", "kasper"];
/** Is a switch on for anyone at all? The bot asks it before it reads anything else. */
export const flagOnForSome = (value) => !!value && typeof value === "object" && !Array.isArray(value)
  && (value.all === true || (Array.isArray(value.clients) && value.clients.some((c) => !!clean(c, 80))));

/* The same press sent twice (21 Dec 2026): a page makes one request_id per press and sends it again when the answer got lost. */
export function requestIdOf(raw) {
  if (raw === undefined || raw === null || raw === "") return { id: "" };
  return typeof raw === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(raw) ? { id: raw } : { error: "request_id_invalid" };
}
/* What was pressed, as one text: the request without its id, the card it names and what the reader had on screen (a second try may
   send newer numbers). The same id on anything else is another press, never "already done". */
export function pressText(body) {
  const sorted = (x) => (Array.isArray(x) ? x.map(sorted) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x);
  const { client: _c, post_id: _p, request_id: _r, expected: _e, expected_revision: _v, ...press } = body || {};
  return JSON.stringify(sorted(press));
}

/** Which of the asked clients a list_many answers: the slugs (already normalised by the caller), each once, and only
 *  those the page switch names, exactly as a single list checks (flagAllows). A client the switch leaves out gets
 *  nothing at all, not an empty list. */
export function listManyPlan(requested, flagValue) {
  if (!Array.isArray(requested)) return { error: "invalid_clients" };
  const slugs = [...new Set(requested.map((c) => clean(c, 80).toLowerCase()).filter(Boolean))];
  if (!slugs.length) return { error: "invalid_clients" };
  if (slugs.length > LIST_MANY_MAX) return { error: "too_many_clients" };
  return { clients: slugs.filter((slug) => flagAllows(flagValue, slug)) };
}

export const clean = (v, max = 200) => String(v == null ? "" : v).trim().slice(0, max);

/*
 * What each staff key may do. Admin and SMM keys: everything. A creative key (an editor): only paste a version's link,
 * since whoever uploads a version to Frame.io pastes its link (Q9). The automation key: read only.
 * This is now the only guard on who may do what (trial version card, round 17 L3): the placement push carries the admin
 * key, so production-write's role policy no longer backstops any trial move. A new action is refused for an editor and
 * the automation key until it is listed here; test/trial-reels-role-matrix.js pins every action for every key.
 */
export function staffAllows(role, action) {
  if (action === "list" || action === "list_many" || action === "read") return true;
  const r = clean(role, 20).toLowerCase();
  if (r === "admin" || r === "smm") return true;
  // An editor pastes a version's link, says its new cut is ready, imports versions from a Frame folder (V2), and sets
  // a version's own thumbnail and caption (V3); everything else is the SMM's or an admin's.
  // kasper_ping (OPEN_REPAIRS 738): the urgent ping's marker on a trial card, as on a normal card, where any staff page
  // may send the ping.
  return r === "creative" && (action === "version_link_set" || action === "version_new_cut" || action === "version_add" || action === "versions_import"
    || action === "version_fields_set" || action === "kasper_ping");
}

/** An ILIKE pattern that matches exactly this text, case aside: `_` and `%` are wildcards in ILIKE, and slugs carry `_`. */
export const likeExact = (text) => String(text).replace(/[\\%_]/g, "\\$&");

/*
 * The card's video sub-issue id as studio_trial_versions.deliverable_id takes it: that column is a uuid, while the
 * card names its sub-issue "del_<uuid>" (found live, 2026-10-27: version_add answered write_failed on every card with
 * a sub-issue). The uuid part, as the studio's log stores it, or null when there is none.
 */
export function deliverableUuid(id) {
  const s = clean(id, 80).replace(/^del_/i, "");
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s) ? s.toLowerCase() : null;
}

/** The page switch: {"clients": [...]} or {"all": true}. Anything else, missing or unreadable, is off. */
export function flagAllows(value, slug) {
  if (!value || typeof value !== "object" || Array.isArray(value) || !slug) return false;
  if (value.all === true) return true;
  const list = Array.isArray(value.clients) ? value.clients : [];
  return list.some((c) => clean(c, 80).toLowerCase() === slug.toLowerCase());
}

/*
 * Where a version's link may point: the providers today's Production attach takes for a Deliverable file (Frame.io,
 * Google Drive, Dropbox; production-write/policy.mjs assetUrlType), so a version that wins can always become the
 * card's one link. A Google Doc is a brief, not a video, and stays out, as it does there.
 */
export const LINK_HOSTS = ["frame.io", "app.frame.io", "next.frame.io", "f.io", "drive.google.com", "dropbox.com", "www.dropbox.com"];
// Where the sharing check may follow a redirect: the providers above and their own file hosts (as production-write's probe).
const PROBE_REDIRECT_HOSTS = ["drive.usercontent.google.com", "dl.dropboxusercontent.com", "storage.googleapis.com"];
const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/\.$/, ""); } catch (_e) { return ""; } };

/** A version link: an https address on one of the providers above, with no credential in it. */
export function cleanLink(raw) {
  const s = clean(raw, 2049);
  if (!s) return { link: "" };
  if (s.length > 2048) return { error: "link_too_long" };
  if (!/^https:\/\/[^\s<>"']+$/i.test(s)) return { error: "link_not_https" };
  let u;
  try { u = new URL(s); } catch (_e) { return { error: "link_not_https" }; }
  if (u.username || u.password || !LINK_HOSTS.includes(hostOf(s)) || u.pathname === "/") return { error: "link_host_unsupported" };
  return { link: s };
}

/** May the sharing check open this address (the first request, or a redirect it was sent)? */
export function probeHostAllowed(url) {
  if (!/^https:\/\//i.test(String(url || ""))) return false;
  const h = hostOf(url);
  return LINK_HOSTS.includes(h) || PROBE_REDIRECT_HOSTS.includes(h) || h.endsWith(".googleusercontent.com");
}

/** A link that sends its visitor to the provider's sign-in page is not shared (that page itself is never opened). */
export function probeSignIn(url) {
  return /^https:/i.test(String(url || "")) && ["accounts.frame.io", "accounts.google.com"].includes(hostOf(url));
}

/** The address the check opens: a Drive file's download URL and a Dropbox share's raw URL, as production-write's assetProbeUrl. */
export function probeUrl(raw) {
  const url = new URL(raw);
  const host = hostOf(raw);
  if (host === "drive.google.com") {
    const id = (url.pathname.match(/\/file\/d\/([A-Za-z0-9_-]+)/i) || [])[1] || url.searchParams.get("id");
    if (id) {
      const p = new URL("https://drive.google.com/uc");
      p.searchParams.set("export", "download");
      p.searchParams.set("id", id);
      const key = url.searchParams.get("resourcekey");
      if (key) p.searchParams.set("resourcekey", key);
      return p.toString();
    }
  }
  if (host === "dropbox.com" || host === "www.dropbox.com") {
    url.searchParams.delete("dl");
    url.searchParams.set("raw", "1");
  }
  return url.toString();
}

/*
 * The sharing check's verdict, the same rule as production-write's providerEvidenceState (a copy: that probe lives
 * inside a Section 4 function and cannot move to _shared without changing it). A live provider page is enough
 * (owner ruling 2026-08-16: Frame.io never serves the video's bytes at a share link), unless it is a sign-in or
 * request-access wall. The words are Production's own: available, permission_denied, expired, unavailable.
 */
export function probeVerdict({ status, contentType, disposition, sample }) {
  if (status === 401 || status === 403) return "permission_denied";
  if (status === 404 || status === 410) return "expired";
  if (!(status >= 200 && status < 300)) return "unavailable";
  const type = String(contentType || "").toLowerCase().split(";")[0].trim();
  if (String(disposition || "").toLowerCase().includes("attachment") || /^(?:image|video|audio)\//.test(type)
      || /^application\/(?:pdf|octet-stream|zip|vnd[.])/.test(type)) return "available";
  if (type !== "text/html" && type !== "application/xhtml+xml") return "unavailable";
  const body = String(sample || "").toLowerCase();
  if (!body) return "unavailable";
  if (/accounts[.]google[.]com|servicelogin|request access|access denied|permission denied|not authorized|(?:sign|log)[ -]?in|type\s*=\s*["']password["']/i.test(body)) {
    return "permission_denied";
  }
  return "available";
}

export const live = (v) => v.status !== STATUS.dropped;
/*
 * The client's "Not this one" (owner, 2026-10-28): client_pass_at on the version, its status left as it was. A passed
 * version is not waiting for anyone: the client stage, the card's Approved and the trial count without it, and the team
 * drops it (only the team drops, Q2, so the card's link never moves for the client). Cleared by a new cut, a new link,
 * Bring back, or the client's own approve. A row with no pass never names the column, so every other write works
 * before the migration that adds it is applied.
 */
export const passed = (v) => !!v.client_pass_at;
const counted = (v) => live(v) && !passed(v);
// A version's answers start again: the client's pass goes, and (V4) the part a change was asked on, so a new cut never
// reads as "thumbnail change asked". Each key only when it is set, so a row without the column writes nothing new.
const clearPass = (v) => ({ ...(passed(v) ? { client_pass_at: null } : {}), ...(v && v.change_part ? { change_part: null } : {}) });

/* V4 (plan combined.md row V4): the part of a version a change is asked on. The review page names it; null is the
   video, today's meaning (F2's change_part column). Only a non-video part needs the V3 switch (index.ts). */
export const CHANGE_PARTS = ["video", "thumbnail", "caption"];
export function changePart(raw) {
  if (raw === undefined || raw === null || raw === "") return { part: null };
  const p = clean(raw, 12).toLowerCase();
  return CHANGE_PARTS.includes(p) ? { part: p } : { error: "part_invalid" };
}

/*
 * One row per letter. Two writers add rows: the AI editor's studio log, keyed by its batch and video number, and
 * SyncView's version_add, keyed by the card's id and "card". Both key rows by (client, batch, video, letter), so a
 * card switched on before the studio logged it can end up with two "Video A" rows (Codex on PR 2373). Every read
 * keeps the earliest written for each letter (then the smaller id), so each letter names one version; the other row
 * is never read or written here.
 */
export function oneRowPerLetter(rows) {
  const keep = new Map();
  for (const r of rows || []) {
    const was = keep.get(r.letter);
    const key = (x) => String(x.created_at || "9999") + "|" + String(x.id || "");
    if (!was || key(r) < key(was)) keep.set(r.letter, r);
  }
  return [...keep.values()];
}

/*
 * A version added from SyncView (2026-10-27, found live): until now a card listed only the rows the AI editor's studio
 * log writes, so a card it had not logged showed no versions and nowhere to paste a link. The next free letter, A to
 * G, with its link. The first live version is the one on the card, so its link must already be the card's (the page
 * saves the card's link first, as it does for Video A). Never once the trial has started.
 */
export function addVersion(versions, rawLink, mainLink) {
  if (versions.some((v) => [STATUS.trial, STATUS.winner, STATUS.lost].includes(v.status))) return { error: "version_on_trial" };
  const used = new Set(versions.map((v) => v.letter));
  const letter = LETTERS.find((l) => !used.has(l));
  if (!letter) return { error: "no_letter_left" };
  const c = cleanLink(rawLink);
  if (c.error) return { error: c.error };
  if (!c.link) return { error: "version_has_no_link" };
  if (versions.some((x) => clean(x.frame_url, 2048) === c.link)) return { error: "link_used_by_another_version" };
  if (!versions.some(live) && c.link !== clean(mainLink, 2048)) return { error: "attach_first" };
  return { letter, link: c.link };
}

/*
 * The winner is SyncView's alone (owner, 2026-10-27): trial_reel_cards.winner_letter is the only source of truth, and
 * a "winner" or "lost" the studio (the AI editor) writes on a version's row means nothing. Every read and rule sees
 * the versions through this. With a winner letter, that version is the winner and every other one on trial or
 * decided is lost; with none, nothing is decided, so a stored "winner" or "lost" reads as on trial (where SyncView's
 * own Undo puts them).
 */
export function settleWinner(versions, winnerLetter) {
  const w = clean(winnerLetter, 1).toUpperCase();
  const pick = LETTERS.includes(w) ? w : "";
  return versions.map((v) => {
    const decided = v.status === STATUS.winner || v.status === STATUS.lost;
    if (pick && v.letter === pick) return v.status === STATUS.winner ? v : { ...v, status: STATUS.winner };
    if (pick && (decided || v.status === STATUS.trial)) return v.status === STATUS.lost ? v : { ...v, status: STATUS.lost };
    if (!pick && decided) return { ...v, status: STATUS.trial };
    return v;
  });
}
const okField = (stage) => stage + "_ok_at";

/*
 * The version that is the card's one link: the winner once picked; else the live version whose link the card carries;
 * else the first live one (Video A while it is not dropped). The team may drop the version on the card (default (c),
 * 2026-10-27, awaiting the owner): today's attach first puts the next live version's link on the card, so "on the
 * card" moves to it, and only then is the old one dropped.
 */
export function mainLetter(versions, mainLink) {
  const w = versions.find((v) => v.status === STATUS.winner);
  if (w) return w.letter;
  const rest = [...versions].sort((a, b) => LETTERS.indexOf(a.letter) - LETTERS.indexOf(b.letter)).filter(live);
  const link = clean(mainLink, 2048);
  const carried = link && rest.find((v) => clean(v.frame_url, 2048) === link);
  return carried ? carried.letter : rest.length ? rest[0].letter : "A";
}

/*
 * Per-version routing (Sidney, 2026-10-29: "Other videos should go to Kasper while one of them is out for a change"):
 * each live version has its own place, and the card moves on once nothing waits for a reviewer and one version has
 * passed them. Plan section 5, "Per-version routing".
 *
 * Kasper is on the card's route unless the card reached the client with no version through him (the SMM sent it
 * straight to the client, today's "Approve to client" or the status menu).
 */
const PAST_KASPER = ["Client Approval", "Approved", "Scheduled", "Posted"];
export function kasperOnRoute(versions, cardStatus) {
  const s = clean(cardStatus, 40);
  // No card status (a caller that has none): only a version through Kasper puts him on the route, as before.
  return (versions || []).some((v) => live(v) && !!v.kasper_ok_at) || (!!s && !PAST_KASPER.includes(s));
}
/* Where a version is: smm, kasper, client (waiting for the client), approved, new_cut (change asked), client_dropped,
   dropped, or its trial state (on trial, winner, lost). */
export function placeOf(v, versions, cardStatus) {
  if (!live(v)) return "dropped";
  if ([STATUS.trial, STATUS.winner, STATUS.lost].includes(v.status)) return v.status;
  if (v.status === STATUS.change) return "new_cut";
  if (passed(v)) return "client_dropped";
  if (v.status === STATUS.approved) return "approved";
  // A card sent on whole (today's Approve or the status menu, no SMM OK on any version) counts every version as through
  // the SMM for the stage it was sent to (Codex on PR 2452: else Kasper's OK on one version finished his stage).
  if (!v.smm_ok_at && !sentOnWhole(versions, "kasper", cardStatus) && !sentOnWhole(versions, "client", cardStatus)) return "smm";
  if (!v.kasper_ok_at && kasperOnRoute(versions, cardStatus)) return "kasper";
  return "client";
}
/* Through the team, so the client may see and answer it: the SMM's OK, and Kasper's when he is on the route. */
function throughTeam(v, versions, cardStatus) {
  return !!v.smm_ok_at && (!!v.kasper_ok_at || !kasperOnRoute(versions, cardStatus));
}

/*
 * Is this reviewer done, so the card moves on? The client: every version not dropped is approved (as before). The SMM
 * and Kasper: no live version waits for them and at least one has their OK (and is not waiting for a new cut). A
 * version waiting for its new cut, or still behind with an earlier reviewer, does not hold the card. At least one
 * version must remain.
 */
export function stageDone(versions, stage, cardStatus) {
  const rest = versions.filter(counted);
  if (!rest.length) return false;
  if (stage === "client") return rest.every((v) => v.status === STATUS.approved || v.status === STATUS.trial || v.status === STATUS.winner || v.status === STATUS.lost);
  const open = rest.filter((v) => v.status === STATUS.waiting || v.status === STATUS.approved);
  if (open.some((v) => placeOf(v, versions, cardStatus) === stage)) return false;
  return open.some((v) => !!v[okField(stage)]);
}

/** The card is Approved once no version is waiting or has a change asked, and at least one is approved (owner, Q4). */
export function cardApprovable(versions) {
  const rest = versions.filter(counted);
  return rest.length > 0 && rest.every((v) => v.status === STATUS.approved);
}

/** One reviewer's answer on one version, or on every version still open ("approve_all"). Returns the patches by id. */
/*
 * The stage order, held by the server and not only by the card's status: Kasper answers a version only after the SMM,
 * and the client only after the SMM (the SMM may send a version straight to the client, as "Approve to client" does
 * today, so the client's turn does not wait on Kasper).
 */
export function stageReady(v, stage, sentWhole, versions, cardStatus) {
  if (stage === "smm") return true;
  if (sentWhole) return true;
  // The client answers a version once it is through the team (per-version routing): never while it is with Kasper.
  if (stage === "client" && versions) return throughTeam(v, versions, cardStatus);
  return !!v.smm_ok_at;
}

/*
 * The team sent the card on today's way (today's Approve before the review page asked per version, or the status menu)
 * while the SMM had looked at no version: every version then counts as through the SMM for the stage the card was sent
 * to, or the client link would show them all "with the team" and nothing could move (Sidney, 2026-10-27). Once the SMM
 * has looked at one version, one it has not seen stays with the team (Probe rule-miss 13).
 */
const SENT_TO = Object.freeze({
  kasper: ["Kasper Approval"],
  client: ["Client Approval", "Approved", "Scheduled", "Posted"],
});
export function sentOnWhole(versions, stage, cardStatus) {
  return (SENT_TO[stage] || []).includes(clean(cardStatus, 40)) && !versions.some((v) => live(v) && v.smm_ok_at);
}

export function answerPatches(versions, { stage, kind, letter, note, cardStatus, part }, now) {
  if (!STAGES.includes(stage)) return { error: "stage_invalid" };
  const cp = changePart(part);
  if (cp.error) return { error: cp.error };
  if (cp.part && kind !== "change") return { error: "part_change_only" };
  const whole = sentOnWhole(versions, stage, cardStatus);
  if (!["approve", "change", "approve_all", "pass"].includes(kind)) return { error: "kind_invalid" };
  if (kind === "pass" && stage !== "client") return { error: "pass_client_only" };
  // Open for this reviewer: live, not decided, not waiting on a new cut, with a link to watch, its turn, not yet answered.
  const open = (v) => live(v) && v.status !== STATUS.change && v.status !== STATUS.trial && v.status !== STATUS.winner && v.status !== STATUS.lost
    && !!clean(v.frame_url, 2048) && stageReady(v, stage, whole, versions, cardStatus)
    && (stage === "client" ? v.status === STATUS.waiting && !passed(v) : !v[okField(stage)]);
  let targets;
  if (kind === "approve_all") targets = versions.filter(open);
  else {
    const v = versions.find((x) => x.letter === letter);
    if (!v) return { error: "version_not_found" };
    if (!live(v)) return { error: "version_dropped" };
    if ([STATUS.trial, STATUS.winner, STATUS.lost].includes(v.status)) return { error: "version_on_trial" };
    if (kind === "pass") {
      if (v.status !== STATUS.waiting) return { error: v.status === STATUS.change ? "change_open" : "version_answered" };
      if (passed(v)) return { error: "version_passed" };
      if (!clean(v.frame_url, 2048)) return { error: "version_has_no_link" };
      if (!stageReady(v, stage, whole, versions, cardStatus)) return { error: "stage_order" };
      if (!versions.some((x) => x.letter !== v.letter && counted(x))) return { error: "last_live_version" };
    }
    if (kind === "approve") {
      // A change asked waits for its new cut (Q3); nothing to watch, nothing to approve; and each stage in its turn.
      if (v.status === STATUS.change) return { error: "change_open" };
      if (!clean(v.frame_url, 2048)) return { error: "version_has_no_link" };
      if (!stageReady(v, stage, whole, versions, cardStatus)) return { error: "stage_order" };
    }
    targets = [v];
  }
  if (!targets.length) return { patches: [] };
  const patches = targets.map((v) => {
    if (kind === "change") {
      const text = clean(note, 4000);
      // The part, when the page names one (V4): the video writes null (today's meaning), a thumbnail or caption its word.
      const named = cp.part ? { change_part: cp.part === "video" ? null : cp.part } : {};
      return { id: v.id, letter: v.letter, from: v.status, patch: { status: STATUS.change, change_by: stage, change_note: text || null, change_at: now, ...named } };
    }
    if (kind === "pass") return { id: v.id, letter: v.letter, from: v.status, patch: { client_pass_at: now } };
    const patch = { [okField(stage)]: now };
    if (stage === "client") Object.assign(patch, { status: STATUS.approved }, clearPass(v));
    return { id: v.id, letter: v.letter, from: v.status, patch };
  });
  if (kind === "change" && !clean(note, 4000)) return { error: "note_required" };
  return { patches };
}

/*
 * V2 (plan combined.md row V2; variants.md 4.3): several versions' links from a Frame folder, in one write, all or
 * nothing. Everything is decided here before anything is written: a new letter becomes a new row (addVersion's rules),
 * an existing letter takes its link by today's rules (linkChange: a replaced link on an answered version starts it
 * again), and anything wrong refuses the whole import. The version on the card changes from its own row (today's
 * attach first), never here. replacesAnswered lists the letters that would start again, so the page asks first.
 */
export const IMPORT_MAX = LETTERS.length;
export function importPlan(versions, items, mainLink) {
  if (!Array.isArray(items) || !items.length) return { error: "nothing_to_import" };
  if (items.length > IMPORT_MAX) return { error: "too_many_versions" };
  if (versions.some((v) => [STATUS.trial, STATUS.winner, STATUS.lost].includes(v.status))) return { error: "version_on_trial" };
  if (!versions.some(live)) return { error: "attach_first" };
  const main = mainLetter(versions, mainLink);
  const seenLetters = new Set(), seenLinks = new Set();
  const updates = [], inserts = [], replacesAnswered = [];
  for (const item of items) {
    const letter = String((item && item.letter) || "");
    if (!LETTERS.includes(letter)) return { error: "letter_invalid" };
    if (seenLetters.has(letter)) return { error: "letter_twice" };
    seenLetters.add(letter);
    const c = cleanLink(item && item.link);
    if (c.error) return { error: c.error };
    if (!c.link) return { error: "version_has_no_link" };
    if (seenLinks.has(c.link)) return { error: "link_twice" };
    seenLinks.add(c.link);
    if (letter === main) return { error: "version_is_card" };
    if (versions.some((x) => x.letter !== letter && clean(x.frame_url, 2048) === c.link)) return { error: "link_used_by_another_version" };
    const v = versions.find((x) => x.letter === letter);
    if (!v) { inserts.push({ letter, link: c.link }); continue; }
    if (!live(v)) return { error: "version_dropped" };
    if (c.link === clean(v.frame_url, 2048)) continue;
    const patch = linkChange(v, c.link);
    const restarted = patch.status === STATUS.waiting && Object.prototype.hasOwnProperty.call(patch, "revision");
    // A version waiting for its new cut takes it without a question; an answered one is asked about first.
    if (restarted && v.status !== STATUS.change) replacesAnswered.push(letter);
    updates.push({ id: v.id, letter, from: v.status, patch, restarted });
  }
  return { updates, inserts, replacesAnswered };
}

/**
 * A version's Frame.io link (from the card's version row or Production's "Deliverable file · Video X" row).
 * The version that is the card's one link (main) is saved through today's Production attach FIRST; here it is only
 * copied, and only when the card already carries the same link, so the two can never disagree on screen.
 * A new link on a version with a change asked starts it again: revision + 1, the three OKs and the change cleared,
 * back to waiting, so it takes the normal route (SMM, Kasper, then the client; owner, Q3).
 */
export function linkPatch(versions, letter, rawLink, mainLink) {
  const v = versions.find((x) => x.letter === letter);
  if (!v) return { error: "version_not_found" };
  const c = cleanLink(rawLink);
  if (c.error) return { error: c.error };
  if (letter === mainLetter(versions, mainLink) && c.link !== clean(mainLink, 2048)) return { error: "attach_first" };
  if (c.link === clean(v.frame_url, 2048)) return { patch: null, letter };
  if (!live(v)) return { error: "version_dropped" };
  if ([STATUS.trial, STATUS.winner, STATUS.lost].includes(v.status)) return { error: "version_on_trial" };
  // One link, one version: the same link on two versions would be the same video reviewed twice.
  if (c.link && versions.some((x) => x.letter !== letter && clean(x.frame_url, 2048) === c.link)) return { error: "link_used_by_another_version" };
  const patch = linkChange(v, c.link);
  return { patch, letter, restarted: patch.status === STATUS.waiting };
}

/*
 * A new cut starts the version again (plan section 2: revision goes up, the three OKs and the status go back to
 * waiting): a new link on a version with a change asked (Q3), and a link that REPLACES another on a version already
 * answered by anyone, so no approval ever covers a video its reviewer did not see. A first paste (no link before)
 * keeps what the version had. A decided version (on trial, winner, lost) never restarts.
 */
function linkChange(v, link) {
  const patch = { frame_url: link || null };
  const had = clean(v.frame_url, 2048);
  const replaced = !!had && !!link && had !== link;
  // A client's pass is an answer too (a card sent straight to the client may be passed with no OK on it).
  const answered = v.status === STATUS.approved || !!(v.smm_ok_at || v.kasper_ok_at || v.client_ok_at || v.client_pass_at);
  if (link && (v.status === STATUS.change || (replaced && answered && [STATUS.waiting, STATUS.approved].includes(v.status)))) {
    Object.assign(patch, {
      revision: (Number(v.revision) || 0) + 1, status: STATUS.waiting,
      smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, change_by: null, change_note: null, change_at: null,
    }, clearPass(v));
  }
  return patch;
}

/*
 * The copy of the card's one link, caught up. Production's own Deliverable file row (today's attach) is how the
 * version on the card gets a new link from Production, and nothing tells this log; so a staff read copies file_url
 * into that version's frame_url, with the same restart as a link pasted here (Q3).
 * Not while the page is moving the card's link between versions: when the card's link is ANOTHER version's link (a
 * winner pick, or its Undo, between today's attach and winner_set / winner_undo), nothing is copied.
 */
export function healMainPatch(versions, mainLink) {
  const link = clean(mainLink, 2048);
  const letter = mainLetter(versions, mainLink);
  const v = versions.find((x) => x.letter === letter);
  if (!link || !v || clean(v.frame_url, 2048) === link) return null;
  if (versions.some((x) => x.letter !== letter && clean(x.frame_url, 2048) === link)) return null;
  return { id: v.id, letter, from: v.status, patch: linkChange(v, link) };
}

/*
 * "New cut ready" (default (b), 2026-10-27, awaiting the owner): the editor's new cut of a version asked to change sits
 * at the same link (Frame.io keeps one link across uploads), so pasting can't restart it. This action does what a new
 * link does: revision up, every OK and the change cleared, status waiting, so the SMM and Kasper review it again
 * before the client (Q3). Only on a version with a change asked.
 */
export function newCutPatch(versions, letter) {
  const v = versions.find((x) => x.letter === letter);
  if (!v) return { error: "version_not_found" };
  if (v.status !== STATUS.change) return { error: "version_not_change_asked" };
  if (!clean(v.frame_url, 2048)) return { error: "version_has_no_link" };
  return { patch: { revision: (Number(v.revision) || 0) + 1, status: STATUS.waiting, smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, change_by: null, change_note: null, change_at: null, ...clearPass(v) } };
}

/** Only the team drops a version (owner, Q2), and never one that is out on trial or decided. */
export function dropPatch(versions, letter, restore, mainLink) {
  const v = versions.find((x) => x.letter === letter);
  if (!v) return { error: "version_not_found" };
  if ([STATUS.trial, STATUS.winner, STATUS.lost].includes(v.status)) return { error: "version_on_trial" };
  // Brought back: reviewed again from the start, so no earlier OK stands for it.
  if (restore) {
    return v.status === STATUS.dropped
      ? { patch: { status: STATUS.waiting, smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, change_by: null, change_note: null, change_at: null, ...clearPass(v) } }
      : { patch: null };
  }
  if (!restore && v.status !== STATUS.dropped && !versions.some((x) => x.letter !== letter && live(x))) return { error: "last_live_version" };
  // The version on the card: today's attach first puts the next live version's link on the card (409, attach_first).
  if (letter === mainLetter(versions, mainLink)) return { error: "attach_first" };
  return v.status === STATUS.dropped ? { patch: null } : { patch: { status: STATUS.dropped } };
}

/*
 * Scrap the whole clip (Sidney, 21 Dec 2026: clients and the team scrap a card with trial versions as they do any other).
 * The trial goes off, the versions keep their history, and the card's parts read N/A, as the ordinary Scrap leaves them.
 * Never on a card that is scheduled, on trial, posted or won: N/A takes nothing off the platform.
 */
export function scrapRefusal(versions, sw, card) {
  const placed = ["video_status", "graphic_status", "caption_status"].some((k) => ["Scheduled", "Posted"].includes(clean(card && card[k], 40)));
  const running = (versions || []).some((v) => [STATUS.trial, STATUS.winner, STATUS.lost].includes(v.status));
  return clean(sw && sw.winner_letter, 1) || (sw && sw.scheduled_at) || placed || running ? "card_scheduled" : null;
}
/** The card's own columns for a scrap, and what moved, one entry a part (component null: the overall status). A title
 *  only when it has a status; the approval stamps go, as the page clears them when a part leaves the approvals. */
export function scrapCardPatch(card, now) {
  const c = card || {}, patch = {}, moves = [];
  for (const [key, component] of [["video_status", "video"], ["graphic_status", "graphic"], ["caption_status", "caption"], ["title_status", "title"], ["status", null]]) {
    const from = clean(c[key], 40);
    if (from === "N/A" || (component === "title" && !from)) continue;
    patch[key] = "N/A";
    moves.push({ component, from: from || null, to: "N/A" });
  }
  for (const key of ["client_video_approved_at", "client_graphic_approved_at", "client_caption_approved_at", "client_title_approved_at", "kasper_approved_at"]) if (clean(c[key], 40)) patch[key] = "";
  patch.updated_at = now;
  return { patch, moves };
}

/** The SMM posted the approved versions as trial reels by hand: each goes on trial with its 24 h timer. */
export function trialPatches(versions, nowMs) {
  const ready = versions.filter((v) => v.status === STATUS.approved);
  if (!ready.length) return { error: "nothing_approved" };
  // Every live version approved first: the trial never starts with some still waiting or asked to change.
  if (!cardApprovable(versions)) return { error: "not_all_approved" };
  const at = new Date(nowMs).toISOString();
  const ends = new Date(nowMs + TRIAL_MS).toISOString();
  return { patches: ready.map((v) => ({ id: v.id, letter: v.letter, from: v.status, patch: { status: STATUS.trial, posted_at: at, trial_ends_at: ends } })) };
}

/*
 * Posted starts the trial (owner, 2026-10-28): once the card's video is Posted, every approved live version goes on
 * trial, its 24 h counted from the card's Posted time (video_status_at; now when that is unknown). A version not
 * approved (waiting, change asked, dropped by the client) stays off it and the team drops it; with none approved there
 * is no trial. Once started it stays, even if the card leaves Posted before a winner (nothing is lost). Nothing to do
 * answers no patches.
 */
export function autoTrialPatches(versions, { cardStatus, postedAt, nowMs, mainLink }) {
  if (clean(cardStatus, 40) !== "Posted") return { patches: [] };
  const linkIs = (v) => mainLink !== undefined && !!clean(mainLink, 2048) && clean(mainLink, 2048) === clean(v.frame_url, 2048);
  /* A card the old write order left stuck (Codex on #2444): its one live version reads on trial with no 24 h end (a
     "winner" row and no card winner), so nothing would start and no pick shows. The next read makes it the winner. */
  const held = versions.filter((v) => live(v) && !passed(v));
  if (held.length === 1 && held[0].status === STATUS.trial && !held[0].trial_ends_at && linkIs(held[0])
    && !versions.some((v) => v.status === STATUS.winner || v.status === STATUS.lost)) {
    const w = held[0];
    return { winner: w.letter, patches: [{ id: w.id, letter: w.letter, from: w.status, patch: { status: STATUS.winner, posted_at: w.posted_at || new Date(nowMs).toISOString() } }] };
  }
  if (versions.some((v) => [STATUS.trial, STATUS.winner, STATUS.lost].includes(v.status))) return { patches: [] };
  const ready = versions.filter((v) => v.status === STATUS.approved && !passed(v));
  if (!ready.length) return { patches: [] };
  const t = Date.parse(clean(postedAt, 40));
  const startMs = Number.isFinite(t) ? t : nowMs;
  const at = new Date(startMs).toISOString(), ends = new Date(startMs + TRIAL_MS).toISOString();
  /* One live version left (the only one not dropped, nor the client's "Not this one"): nothing to compare, so Posted
     makes it the winner at once, with no 24 h and no trophy step (Supervisor's call, Trialeyes E16, 2026-10-29). Only
     when the card already carries its link, as a winner the SMM picks must; otherwise the trial starts as before. */
  const inPlay = versions.filter((v) => live(v) && !passed(v));
  if (ready.length === 1 && inPlay.length === 1 && mainLink !== undefined && clean(mainLink, 2048) && clean(mainLink, 2048) === clean(ready[0].frame_url, 2048)) {
    const w = ready[0];
    return { winner: w.letter, patches: [{ id: w.id, letter: w.letter, from: w.status, patch: { status: STATUS.winner, posted_at: at } }] };
  }
  return { patches: ready.map((v) => ({ id: v.id, letter: v.letter, from: v.status, patch: { status: STATUS.trial, posted_at: at, trial_ends_at: ends } })) };
}

/**
 * The SMM picks the winner (staff only). The card's one link must already be the winner's (the page saves it through
 * today's Production attach first), so the card, Production and this log agree.
 */
export function winnerPatches(versions, letter, mainLink, opts) {
  const o = opts || {};
  const w = versions.find((x) => x.letter === letter);
  if (!w) return { error: "version_not_found" };
  if (w.status !== STATUS.trial) return { error: "version_not_on_trial" };
  // The card is Posted for the whole trial (it starts there), so the pick is made on a Posted card (owner, 2026-10-28).
  // The 24 h first (the page shows the trophy only then; the server holds the same line).
  const nowMs = Number.isFinite(o.nowMs) ? o.nowMs : Date.now();
  if (versions.some((v) => v.status === STATUS.trial && v.trial_ends_at && Date.parse(v.trial_ends_at) > nowMs)) return { error: "trial_not_over" };
  if (!w.frame_url) return { error: "version_has_no_link" };
  if (clean(mainLink, 2048) !== clean(w.frame_url, 2048)) return { error: "attach_first" };
  return {
    patches: versions.filter((v) => v.status === STATUS.trial).map((v) => ({
      id: v.id, letter: v.letter, from: v.status, patch: { status: v.letter === letter ? STATUS.winner : STATUS.lost },
    })),
  };
}

/**
 * Undo of the winner pick (the page's Undo toast, as Kasper's approve has): every decided version goes back on trial.
 * The card's one link must already be back on Video A's (the page puts it back through today's Production attach
 * first), so the card and this log agree at every step.
 */
export function undoWinnerPatches(versions, mainLink, opts) {
  if (!versions.some((v) => v.status === STATUS.winner)) return { error: "no_winner" };
  // Back on trial, the card carries the first live version again (Video A unless it was dropped).
  const a = [...versions].sort((x, y) => LETTERS.indexOf(x.letter) - LETTERS.indexOf(y.letter)).find(live);
  if (!a || clean(mainLink, 2048) !== clean(a.frame_url, 2048)) return { error: "attach_first" };
  return {
    patches: versions.filter((v) => v.status === STATUS.winner || v.status === STATUS.lost).map((v) => ({
      id: v.id, letter: v.letter, from: v.status, patch: { status: STATUS.trial },
    })),
  };
}

/** What a reader gets back. A client link sees no hook family, no notes from the team, and once a winner is picked only the winner (owner, Q8). */
export function readShape(versions, { client, mainLink, cardStatus, card }) {
  const sorted = [...versions].sort((a, b) => LETTERS.indexOf(a.letter) - LETTERS.indexOf(b.letter));
  const main = mainLetter(sorted, mainLink);
  const winner = sorted.find((v) => v.status === STATUS.winner);
  // A client read answers for the client's turn; a staff read for Kasper's (the SMM's is never held back).
  const whole = sentOnWhole(sorted, client ? "client" : "kasper", cardStatus);
  const rows = (client ? (winner ? [winner] : sorted.filter((v) => live(v) && v.status !== STATUS.lost)) : sorted).map((v) => {
    const isMain = v.letter === main;
    const base = {
      id: v.id, letter: v.letter, status: v.status, revision: Number(v.revision) || 0, updated_at: v.updated_at || null,
      // For the version on the card, the link shown is the card's own link (file_url, or the card's link with no task).
      frame_url: isMain && clean(mainLink, 2048) ? clean(mainLink, 2048) : (v.frame_url || null),
      on_card: isMain,
      client_ok_at: v.client_ok_at || null,
      // The client's own "Not this one" (shown to the team as "Client passed").
      client_pass_at: v.client_pass_at || null,
      // V4: the part a change is asked on (video, thumbnail or caption); null with no change, or a video change.
      change_part: v.status === STATUS.change ? (v.change_part || null) : null,
      // The SMM has looked at it, so Kasper and the client may answer it (stage order). A yes or no only: a client
      // read carries no team timestamps (Probe rule-miss 13).
      ready: client ? throughTeam(v, sorted, cardStatus) || whole : !!v.smm_ok_at || whole,
      // V3: the thumbnail and caption this version shows and posts with (its own, else the card's). Once a winner is
      // picked the card carries the winner's, so a version that lost reads only its own (never the winner's as its own).
      effective: effectiveFields(v, winner && v.letter !== winner.letter ? null : card),
    };
    if (client) return base;
    return Object.assign(base, {
      hook: v.hook || null, thumbnail_url: v.thumbnail_url || null, caption: v.caption || null, smm_ok_at: v.smm_ok_at || null, kasper_ok_at: v.kasper_ok_at || null,
      change_by: v.change_by || null, change_note: v.change_note || null, change_at: v.change_at || null,
      posted_at: v.posted_at || null, trial_ends_at: v.trial_ends_at || null,
      // Where it is now (per-version routing): every staff surface says it per version.
      place: placeOf(v, sorted, cardStatus),
      // The same place in the card's status words, for the version's status picker (V1); null where it has none.
      card_status: versionCardStatus(v, sorted, cardStatus),
      // The picker words the function would refuse for the card's own state (status_follows_card), so the page greys them
      // out with the reason instead of offering a pick that can only fail. Same rule as the write, asked ahead.
      blocked_words: blockedWords(sorted, v, cardStatus),
    });
  });
  const mainRow = sorted.find((v) => v.letter === main);
  // Every reader learns when the card can move to Approved, so the page (the client's too) sends today's approve then.
  const out = { versions: rows, main_letter: main, card_approvable: cardApprovable(sorted) };
  if (!client) {
    out.stages_done = { smm: stageDone(sorted, "smm", cardStatus), kasper: stageDone(sorted, "kasper", cardStatus), client: stageDone(sorted, "client", cardStatus) };
    // The client stage is done but the card has not moved: the page offers today's approve save again.
    out.card_behind = out.card_approvable && !["Approved", "Scheduled", "Posted"].includes(clean(cardStatus, 40));
    out.main_copy_behind = !!(mainRow && clean(mainLink, 2048) && clean(mainRow.frame_url, 2048) !== clean(mainLink, 2048));
    // The main version's own link as stored (its row above shows the card's link): what a page puts the card back to
    // when a winner it tried is refused (two staff picking at once, Probe bug 9).
    out.main_url = (mainRow && clean(mainRow.frame_url, 2048)) || null;
    const ends = sorted.map((v) => v.trial_ends_at).filter(Boolean).sort().pop() || null;
    out.trial_ends_at = ends;
  }
  return out;
}

/*
 * A version's status set with the card's own status picker (plan combined.md row V1; Sidney's D1, 2 Nov 2026).
 * The words are the card's video-part list (CAL_STATUSES, page 120) up to and including Approved. N/A is left out
 * (Drop covers "not this one"); Scheduled and Posted stay card-only, because Posted starts the trial for the whole
 * post (supervisor, 2 Nov). Each word is stored in the columns the review already uses, no new one:
 *   In Progress, For SMM Approval  waiting, no OK          (one state: no link reads In Progress, a link For SMM Approval)
 *   Kasper Approval                waiting, the SMM's OK
 *   Client Approval                waiting, the SMM's and Kasper's OKs (Kasper's only where he is on the card's route)
 *   Approved                       approved, all three OKs, the same way (an SMM may go straight to Approved, as on a card)
 *   Tweaks Needed                  change asked by the SMM, no note needed (as on a card); OKs kept, as a change keeps them
 * Admin and SMM keys only (staffAllows); a client link never. The card's own status is never written here: once every
 * live version is Approved, card_approvable tells the page, which calls today's approve.
 */
export const VERSION_STATUSES = ["In Progress", "For SMM Approval", "Kasper Approval", "Client Approval", "Tweaks Needed", "Approved"];
const REVIEW_WORDS = ["For SMM Approval", "Kasper Approval", "Client Approval", "Approved"];

/** A version's place in the card's words, or null where the picker has nothing to say (dropped, passed, on trial, decided). */
export function versionCardStatus(v, versions, cardStatus) {
  if (!v) return null;
  const place = placeOf(v, versions || [v], cardStatus);
  if (place === "smm") return clean(v.frame_url, 2048) ? "For SMM Approval" : "In Progress";
  return { kasper: "Kasper Approval", client: "Client Approval", approved: "Approved", new_cut: "Tweaks Needed" }[place] || null;
}

export function versionStatusPatches(versions, { letter, status, cardStatus }, now) {
  const word = clean(status, 40);
  if (!VERSION_STATUSES.includes(word)) return { error: "status_invalid" };
  const v = versions.find((x) => x.letter === letter);
  if (!v) return { error: "version_not_found" };
  if (!live(v)) return { error: "version_dropped" };
  if ([STATUS.trial, STATUS.winner, STATUS.lost].includes(v.status)) return { error: "version_on_trial" };
  const link = !!clean(v.frame_url, 2048);
  // The card refuses its review statuses on an empty part (_calReviewBlockReason): nothing to watch, nothing to review.
  if (!link && REVIEW_WORDS.includes(word)) return { error: "version_has_no_link" };
  const want = word === "In Progress" || word === "For SMM Approval" ? (link ? "For SMM Approval" : "In Progress") : word;
  const from = versionCardStatus(v, versions, cardStatus);
  if (from === want && !passed(v)) return { patches: [] };
  const noChange = { change_by: null, change_note: null, change_at: null };
  // Kasper's OK only where Kasper is on the card's route (a card the SMM sent straight to the client has none to give).
  const kasperOk = kasperOnRoute(versions, cardStatus) ? (v.kasper_ok_at || now) : (v.kasper_ok_at || null);
  const patch = {
    "In Progress": { status: STATUS.waiting, smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, ...noChange },
    "For SMM Approval": { status: STATUS.waiting, smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, ...noChange },
    "Kasper Approval": { status: STATUS.waiting, smm_ok_at: v.smm_ok_at || now, kasper_ok_at: null, client_ok_at: null, ...noChange },
    "Client Approval": { status: STATUS.waiting, smm_ok_at: v.smm_ok_at || now, kasper_ok_at: kasperOk, client_ok_at: null, ...noChange },
    "Approved": { status: STATUS.approved, smm_ok_at: v.smm_ok_at || now, kasper_ok_at: kasperOk, client_ok_at: v.client_ok_at || now, ...noChange },
    "Tweaks Needed": { status: STATUS.change, change_by: "smm", change_note: null, change_at: now },
  }[word];
  Object.assign(patch, clearPass(v));
  // The card's own state can place a version elsewhere (a card sent on whole to the client counts every version
  // through the SMM): a pick that would read back as another word is refused, never shown as something it is not.
  const after = { ...v, ...patch };
  const next = versions.map((x) => (x.id === v.id ? after : x));
  const to = versionCardStatus(after, next, cardStatus);
  if (to !== want) return { error: "status_follows_card" };
  // One pick never moves another version (Codex on #2535): a card sent on whole counts every version through the SMM
  // only while none has the SMM's OK, so stamping one would send the others back with the team.
  const others = (vs) => vs.filter((x) => x.id !== v.id && live(x)).map((x) => x.letter + ":" + placeOf(x, vs, cardStatus)).join();
  if (others(versions) !== others(next)) return { error: "status_follows_card" };
  return { patches: [{ id: v.id, letter: v.letter, from: v.status, from_word: from, to_word: to, patch }] };
}

/** The picker words that versionStatusPatches would refuse with status_follows_card for this version, as things stand. */
export function blockedWords(versions, v, cardStatus) {
  if (!live(v) || [STATUS.trial, STATUS.winner, STATUS.lost].includes(v.status)) return [];
  return VERSION_STATUSES.filter((w) => versionStatusPatches(versions, { letter: v.letter, status: w, cardStatus }, new Date(0).toISOString()).error === "status_follows_card");
}

/** The ledger row of a version status pick: the card's status_change shape, under its own action. */
export function statusLedgerRows(client, postId, changes, actor, now) {
  return changes.map((c) => ({
    client, post_id: postId, ts: now, actor: actor.actor || null, role: actor.role || null,
    action: "trial_status", component: "video", from_status: c.from_word || null, to_status: c.to_word || null,
    source: "trial-reels", payload: { letter: c.letter, label: "Video " + c.letter },
  }));
}

/*
 * V3 (plan combined.md row V3): each version's own thumbnail and caption (studio_trial_versions.thumbnail_url and
 * caption, migration 20261102200000). The rule for empty is the card's: coalesce(version.field, card.field). The
 * version on the card IS the card, so its fields are set on the card, never on its row.
 * The winner copy onto the card and its Undo are the page's, through today's card save: this function never writes
 * the card. Undo lives only on the pick's toast, so the page keeps the card's fields from before the pick itself.
 */
export function effectiveFields(v, card) {
  const c = card || {};
  const pick = (own, theirs) => clean(own, 4000) || clean(theirs, 4000) || null;
  return { thumbnail_url: pick(v && v.thumbnail_url, c.thumbnail_url), caption: pick(v && v.caption, c.caption) };
}

/** Do the rows carry F2's columns yet? Before the migration is applied they do not, and version_fields_set refuses. */
export function fieldsAvailable(rows) {
  return (rows || []).length > 0 && Object.prototype.hasOwnProperty.call(rows[0], "caption") && Object.prototype.hasOwnProperty.call(rows[0], "thumbnail_url");
}

function cleanThumb(raw) {
  const s = clean(raw, 2049);
  if (!s) return { value: null };
  if (s.length > 2048) return { error: "thumbnail_too_long" };
  let u;
  try { u = new URL(s); } catch (_e) { return { error: "thumbnail_not_https" }; }
  if (u.protocol !== "https:" || u.username || u.password || !/^https:\/\/[^\s<>"']+$/i.test(s)) return { error: "thumbnail_not_https" };
  return { value: s };
}

/** One version's thumbnail and/or caption. A field the request leaves out stays as it is; an empty one goes back to the card's. */
export function versionFieldsPatch(versions, { letter, thumbnail_url, caption, mainLink }) {
  const v = versions.find((x) => x.letter === letter);
  if (!v) return { error: "version_not_found" };
  if (!live(v)) return { error: "version_dropped" };
  if ([STATUS.trial, STATUS.winner, STATUS.lost].includes(v.status)) return { error: "version_on_trial" };
  if (letter === mainLetter(versions, mainLink)) return { error: "version_is_card" };
  /** @type {Record<string, unknown>} */
  const patch = {};
  if (thumbnail_url !== undefined) {
    const t = cleanThumb(thumbnail_url);
    if (t.error) return { error: t.error };
    if (t.value !== (v.thumbnail_url || null)) patch.thumbnail_url = t.value;
  }
  if (caption !== undefined) {
    const raw = String(caption == null ? "" : caption);
    if (raw.trim().length > 4000) return { error: "caption_too_long" };
    const text = raw.trim() ? raw.trim() : null;
    if (text !== (v.caption || null)) patch.caption = text;
  }
  if (thumbnail_url === undefined && caption === undefined) return { error: "nothing_to_set" };
  if (!Object.keys(patch).length) return { patch: null };
  // An answered version starts again through the SMM, as a replaced video link does (linkChange): no approval ever
  // covers a thumbnail or caption its reviewer did not see.
  const answered = v.status === STATUS.approved || v.status === STATUS.change || !!(v.smm_ok_at || v.kasper_ok_at || v.client_ok_at || v.client_pass_at);
  if (answered) {
    Object.assign(patch, {
      revision: (Number(v.revision) || 0) + 1, status: STATUS.waiting,
      smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, change_by: null, change_note: null, change_at: null,
    }, clearPass(v));
  }
  return { patch, restarted: answered };
}

/** One ledger row per changed version, in calendar_post_events, so the card's history shows "Video C: change asked". */
export function ledgerRows(client, postId, changes, actor, now, action) {
  return changes.map((c) => ({
    client, post_id: postId, ts: now, actor: actor.actor || null, role: actor.role || null,
    action: "trial_" + action, component: "video", from_status: c.from || null, to_status: c.patch && c.patch.status ? c.patch.status : null,
    source: "trial-reels", payload: { letter: c.letter, label: "Video " + c.letter },
  }));
}
