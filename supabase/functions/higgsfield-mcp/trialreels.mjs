// studio_action "trial_reels": one finished video becomes a family of versions
// (A as made, plus 2 to 6 with a different text hook), all posted as Instagram
// trial reels; the best one after 24 hours is posted for followers.
// Spec: synchro-pipelines editor-ai/docs/TRIAL_REELS_PLAN.md. The studio's
// tools/trial_reels.py draws and renders; this action gives the steps and keeps
// the log (one row per version in studio_trial_versions). It never posts.
// Plain JavaScript with no Deno parts; index.ts passes the database as deps:
//   deps.insert(rows), deps.list({client, batch, video}), deps.get(id), deps.find({client, batch, video, letter}),
//   deps.findByPost({post_id, letter}),
//   deps.update(id, patch), deps.author,
//   deps.cardRules(post_id) -> {rules, enabled, scheduled_at} | null, deps.v2On(client) -> boolean (both optional),
//   deps.runnerClaim(post_id) -> boolean (optional): true when a trial_runner request for that same card is working now
// insert drops post_id and deliverable_id itself when those columns are not there yet (SyncView adds them).

export const STATUSES = ["waiting", "approved", "change asked", "dropped", "on trial", "winner", "lost", "no clear winner"];
const NUMBERS = ["views", "watch_time_s", "shares", "saves", "follows"];
const LETTER_RE = /^[A-G]$/;
// A new version is added A to E only (plan 2026-11-trial-version-card, step 2); F and G already logged stay readable,
// replaceable and fillable.
const ADD_LETTERS = ["A", "B", "C", "D", "E"];
// The test client rule. Trial reels are open to every client now (Sidney, 2026-12-03); this stays exported because
// trial_requests and the Frame.io write test still use it.
export const TEST_CLIENT_RE = /^sidney[\s_-]*laruel$/i;
// Once a version is on a SyncView card (post_id), approving, change requests and dropping belong to SyncView.
const CARD_OWNED = ["approved", "change asked", "dropped", "waiting"];
// The winner is picked only on the SyncView card (Sidney, 2026-10-27): the studio never writes these.
const CARD_ONLY = ["winner", "lost", "no clear winner"];
const NO_WINNER = "the winner is picked on the SyncView card, never by the studio";

export const GUIDE = `Trial reels, step by step (studio_action "trial_reels").
1. Read the client: client_brain, studio_profile (hook_style, music) and the base rules.
2. Get the video BEFORE its hook is added (review_notes download) and transcribe it with studio_transcribe. A finished video that already has a hook: pass --cover x,y,w,h to render so the new hook replaces it.
3. Proven hooks: Sandcastles (top_hooks, search_my_videos on the client's niche) and the client's own best reels (client_brain "Proven hooks"). Not Virlo.
4. Write 4 hooks (B to E), each from a different family of the hook playbook. Save them as hooks.json and run: python <studio>/tools/trial_reels.py checks hooks.json. Answer checks 1-7 in the file; 8-10 are measured. Only hooks that pass go on.
5. SAMPLES FIRST: no hook look saved? trial_reels.py looks, show it, save the pick with studio_profile_save (hook_style). Then trial_reels.py sheet, show the sheet and WAIT for the person's picks.
6. Picks get "pick": true and one other change each ("music": a Music Bank file, with --voice the voice-only mix, or "first_frame": seconds). trial_reels.py render (the hook stays the whole video), then pre_send_check.py check with --base (a version's own *_base.mp4 when listed) and verify on every file.
7. Log: trial_reels.py rows, add post_id and deliverable_id from review_notes when the video has a card, and frame_url (the https Frame or f.io link of that version) when you have it, then studio_action "trial_reels" {"step": "log", "rows": [...]}. A new cut of a version after a change was asked, or a retry of your own run while its versions are still waiting: the same row with "replace": true (on a card, a new cut after a change was asked also restarts that version with the SMM, as "New cut ready" does). Each rejected hook's reason becomes a rule: the client's (brain_change) or everyone's (feedback_note "FEEDBACK base rule").
8. Frame.io layout: in the client's batch folder, next to the batch videos, a "Trials" folder holds one subfolder per source video ("Video 1"), and that video's trial versions go inside it (frame_upload with trial_of "Video 1"; the folders are made if missing). Whoever uploads to Frame.io pastes the links on the SyncView card; approvals and change requests happen on the card. The studio never writes links or approvals.
The trial starts on the SyncView card (Start trial, or the morning of the date); the winner is picked there, with no 24 hours.
No numbers are needed.`;

/*
 * SyncMate's log closed around the card's gates (plan 2026-11-trial-version-card, step 2, round 7 H4). A version on a card
 * that follows the new rules is moved only on SyncView: the trial starts on the card, and a new letter is added there.
 * A card follows them when its switch row says rules v2, or says nothing yet while the client's trial_versions_v2 is on
 * (round 8 L3: otherwise a studio call before the card's first read would push it onto the old rules).
 */
export const ON_TRIAL_ON_CARD = "The trial starts on the card: Start trial, or the morning of the scheduled date.";
export const NEW_LETTER_ON_CARD = "a new version of this card is added on the SyncView card, not here";
async function cardFollowsV2(deps, postId, client) {
  if (!postId || typeof deps.cardRules !== "function") return null;
  const card = await deps.cardRules(postId);
  if (!card || card.missing) return card && card.missing ? null : { rules: null, enabled: false, scheduled_at: null, v2: await v2On(deps, client) };
  const v2 = card.rules === "v2" || (card.rules == null && await v2On(deps, client));
  return { ...card, v2 };
}
async function hasRunnerClaim(deps, postId) {
  return !!postId && typeof deps.runnerClaim === "function" && (await deps.runnerClaim(postId)) === true;
}
async function v2On(deps, client) {
  return typeof deps.v2On === "function" ? (await deps.v2On(client)) === true : false;
}

const text = (v, max) => String(v == null ? "" : v).trim().slice(0, max);
const int = (v) => (v === "" || v == null ? null : Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.round(Number(v)) : NaN);

export function cleanRow(r, author) {
  const batch = text(r.batch, 81);
  if (!batch || batch.length > 80) return { error: "each row needs batch (the batch name or date, as review_notes shows it), since video numbers repeat across batches" };
  const client = text(r.client, 81), video = text(r.video, 41), letter = text(r.letter, 2).toUpperCase();
  if (!client || client.length > 80) return { error: "each row needs client (up to 80 characters)" };
  if (!video || video.length > 40) return { error: "each row needs video (its number)" };
  if (!LETTER_RE.test(letter)) return { error: `letter "${letter}" must be A to G` };
  const hook = r.hook == null ? null : text(r.hook, 301);
  if (letter !== "A" && !hook) return { error: `version ${letter} needs its hook` };
  if (hook && hook.length > 300) return { error: `version ${letter}: hook is over 300 characters` };
  const status = text(r.status || "waiting", 20);
  if (!STATUSES.includes(status)) return { error: `status "${status}" is not one of: ${STATUSES.join(", ")}` };
  if (CARD_ONLY.includes(status)) return { error: `version ${letter}: "${status}" cannot be logged, ${NO_WINNER}` };
  const ids = {};
  if (r.post_id != null && text(r.post_id, 121)) ids.post_id = text(r.post_id, 120);
  if (r.deliverable_id != null) {
    const d = text(r.deliverable_id, 60);
    if (!/^[0-9a-f-]{36}$/i.test(d)) return { error: `version ${letter}: deliverable_id is not an id` };
    ids.deliverable_id = d;
  }
  if (r.frame_url != null && String(r.frame_url).trim() !== "") {
    const f = String(r.frame_url).trim();
    if (f.length > 2000 || !/^https:\/\/\S+$/.test(f)) return { error: `version ${letter}: frame_url must be one https link (a Frame or f.io link, up to 2000 characters)` };
    ids.frame_url = f;
  }
  return { replace: r.replace === true, row: { ...ids, client, batch, video, letter, hook, hook_type: text(r.hook_type, 80) || null, other_change: text(r.other_change, 200) || null, status, member: author } };
}

function show(r) {
  const nums = NUMBERS.filter((k) => r[k] != null).map((k) => `${k.replace("_s", "")} ${r[k]}`).join(", ");
  return `${r.batch ? r.batch + " " : ""}${r.video}${r.letter} [${r.status}] ${r.hook ? `"${r.hook}"` : "(as made)"}${r.other_change ? ` + ${r.other_change}` : ""}${nums ? ` | ${nums}` : ""} (id ${r.id})`;
}

export async function trialReels(deps, args) {
  const step = text(args.step || "guide", 20).toLowerCase();
  if (step === "guide") return GUIDE;
  if (step === "log") {
    const rows = Array.isArray(args.rows) ? args.rows : [];
    if (!rows.length || rows.length > 7) return "Give rows: 1 to 7 versions (the output of trial_reels.py rows); a new version is A to E.";
    const clean = [];
    for (const r of rows) {
      const c = cleanRow(r || {}, deps.author);
      if (c.error) return "Refused, nothing logged: " + c.error + ".";
      clean.push(c.replace ? { ...c.row, __replace: true } : c.row);
    }
    // A version on a card belongs to that card: trial-reels reads it by the card (post_id) and the client's slug, so a
    // row with the display name or a free-text batch never showed on the card (live test, 18 Dec). The card decides both.
    const slugs = new Map();
    for (const r of clean.filter((x) => x.post_id)) {
      if (!slugs.has(r.post_id)) { let c = null; try { c = typeof deps.cardClient === "function" ? await deps.cardClient(r.post_id) : null; } catch (_e) { c = null; } slugs.set(r.post_id, c); }
      const slug = slugs.get(r.post_id);
      if (!slug) return `Refused, nothing logged: version ${r.letter}: no SyncView card found for post_id ${r.post_id}. Check the card id (review_notes shows it).`;
      r.client = slug; r.batch = r.post_id;
    }
    const seen = new Set(clean.map((r) => (r.post_id ? "card|" + r.post_id : r.client.toLowerCase() + "|" + r.batch + "|" + r.video) + "|" + r.letter));
    if (seen.size !== clean.length) return "Refused, nothing logged: the same letter twice for one video (or one card).";
    const swaps = [];
    for (const r of clean.filter((x) => x.__replace)) {
      // A version on a card is found by its card (post_id), as the add path does; others by client, batch, video and letter.
      let have = r.post_id ? await deps.findByPost({ post_id: r.post_id, letter: r.letter }) : null;
      if (!have) have = await deps.find({ client: r.client, batch: r.batch, video: r.video, letter: r.letter });
      if (have && have.missing) return "The trial reels log is not switched on yet (its table is waiting to be applied). Nothing logged.";
      if (!have) return `Refused, nothing logged: version ${r.letter} to replace is not logged yet; log it without replace.`;
      // A cut replaces a version after a change was asked, or (a retry of a failed or repeated run) when the version is
      // still waiting, nobody has acted on it and the same member logged it.
      const ownRetry = have.status === "waiting" && !!deps.author && have.member === deps.author;
      if (have.status !== "change asked" && !ownRetry) return `Refused, nothing logged: version ${r.letter} is "${have.status}"; a new cut replaces a version only after a change was asked (or, for a retry, while it is still waiting and you logged it yourself).`;
      swaps.push({ id: have.id, letter: r.letter, restart: have.status === "change asked" && !!have.post_id ? { client: have.client, post_id: have.post_id } : null, patch: { hook: r.hook, hook_type: r.hook_type, other_change: r.other_change, ...(r.frame_url ? { frame_url: r.frame_url } : {}), ...(r.post_id ? { client: r.client, batch: r.batch } : {}), updated_at: new Date().toISOString() } });
    }
    // SyncView adds Video A itself when a card is switched on (batch = post_id, video "card"),
    // so a version already on that card is filled in, not added a second time.
    const fresh = [], fills = [];
    for (const { __replace, ...r } of clean.filter((x) => !x.__replace)) {
      const have = r.post_id ? await deps.findByPost({ post_id: r.post_id, letter: r.letter }) : null;
      if (have && have.missing) return "The trial reels log is not switched on yet (its table is waiting to be applied). Nothing logged.";
      if (!have) {
        if (!ADD_LETTERS.includes(r.letter)) return `Refused, nothing logged: a new version is A to E; ${r.letter} is past E.`;
        // A card on the new rules (enabled, or with a date) takes a new letter only on SyncView (round 20 L1).
        const gate = r.post_id ? await cardFollowsV2(deps, r.post_id, r.client) : null;
        // The one exception: the trial bot, holding a live trial_runner claim for this same card (post_id), adds B to E itself.
        if (gate && gate.rules === "v2" && (gate.enabled || gate.scheduled_at) && !(await hasRunnerClaim(deps, r.post_id))) return `Refused, nothing logged: version ${r.letter}: ${NEW_LETTER_ON_CARD}.`;
        fresh.push(r); continue;
      }
      // Only a row SyncView seeded and nobody filled in yet; a changed cut goes through replace.
      if (have.hook || have.hook_type) return `Refused, nothing logged: version ${r.letter} on this card is already logged; a new cut needs "replace": true after a change was asked.`;
      const patch = { hook: r.hook, hook_type: r.hook_type, other_change: r.other_change, updated_at: new Date().toISOString() };
      if (r.deliverable_id) patch.deliverable_id = r.deliverable_id;
      if (r.frame_url) patch.frame_url = r.frame_url;
      // A row saved earlier under a display name or free-text batch is put back under the card's slug and id.
      if (have.client !== r.client || have.batch !== r.batch) { patch.client = r.client; patch.batch = r.batch; }
      fills.push({ id: have.id, letter: r.letter, patch });
    }
    for (const sw of swaps) await deps.update(sw.id, sw.patch);
    // A new cut of a version on a card after a change was asked restarts it exactly as "New cut ready" does: the same
    // trial-reels action (version_new_cut, part video), so the revision goes up by 1, the version is back with the SMM,
    // the ledger gets its line and the card is reconciled. Without it the card stayed at "change asked".
    const restarted = [], notRestarted = [];
    for (const sw of swaps.filter((x) => x.restart)) {
      if (typeof deps.newCut !== "function") { notRestarted.push(`${sw.letter} (restart it with New cut ready)`); continue; }
      // The studio's trial log is the trial bot's tool, and its runner claim is often closed by the time a change job
      // logs the new cut (live test, 18 Dec), so a new cut logged here is always marked as the trial bot's.
      const bot = true;
      let res;
      try { res = await deps.newCut({ ...sw.restart, letter: sw.letter, by_bot: bot }); } catch (_e) { res = { ok: false, error: "no answer" }; }
      if (res && res.ok) restarted.push(sw.letter);
      else notRestarted.push(`${sw.letter} (${(res && res.error) || "refused"}; restart it with New cut ready)`);
    }
    const restartNote = (restarted.length ? `; restarted ${restarted.join(", ")}: back with the SMM` : "") + (notRestarted.length ? `; NOT restarted on the card: ${notRestarted.join(", ")}` : "");
    for (const f of fills) await deps.update(f.id, f.patch);
    const filled = fills.length ? `; filled in ${fills.map((f) => f.letter).join(", ")} already on the card` : "";
    if (!fresh.length) return swaps.length ? `Replaced ${swaps.length} version${swaps.length === 1 ? "" : "s"} after a change was asked: ${swaps.length === clean.length ? clean.map((r) => r.letter).join(", ") : clean.filter((x) => x.__replace).map((r) => r.letter).join(", ")}${filled}${restartNote}.` : `Nothing new to add${filled}.`;
    // Version A is the card's own video. A card whose versions were logged from B on had no A, so switching the trial
    // on made B the card version and wrote the card's link over B's own cut (live test, 18 Dec). Log A first.
    for (const pid of [...new Set(fresh.filter((r) => r.post_id && r.letter !== "A").map((r) => r.post_id))]) {
      if (clean.some((r) => r.post_id === pid && r.letter === "A")) continue;
      const a = await deps.findByPost({ post_id: pid, letter: "A" });
      if (a && a.missing) return "The trial reels log is not switched on yet (its table is waiting to be applied). Nothing logged.";
      if (a) continue;
      const first = fresh.find((r) => r.post_id === pid);
      fresh.unshift({ post_id: pid, ...(first.deliverable_id ? { deliverable_id: first.deliverable_id } : {}), client: first.client, batch: first.batch, video: first.video, letter: "A", hook: null, hook_type: "original", other_change: null, status: "waiting", member: first.member });
    }
    const res = await deps.insert(fresh);
    if (res && res.missing) return "The trial reels log is not switched on yet (its table is waiting to be applied). Nothing logged; keep the rows file and log it later.";
    if (res && res.duplicate) return "Refused, nothing logged: a version with that client, batch, video and letter is already logged. Use step update with its id.";
    return `Logged ${fresh.length} version${fresh.length === 1 ? "" : "s"} for ${fresh[0].client} ${fresh[0].batch} video ${fresh[0].video}: ${fresh.map((r) => r.letter).join(", ")}${swaps.length ? `; replaced ${swaps.length}` : ""}${filled}${restartNote}.`;
  }
  if (step === "list") {
    const client = text(args.client, 81);
    // No client: every client's unfinished versions, so "is anything waiting" has an answer in one call.
    const res = await deps.list({ client, batch: args.batch == null ? null : text(args.batch, 81), video: args.video == null ? null : text(args.video, 41) });
    if (res && res.missing) return "The trial reels log is not switched on yet.";
    if (!client) {
      if (!res.length) return "No unfinished trial versions for any client.";
      const more = res.length >= 100 ? "\n(Newest 100 only; give client to see one client's.)" : "";
      return "Every client's unfinished versions (finished ones are left out; give client to see them):\n" + res.map((r) => `${r.client}: ${show(r)}`).join("\n") + more;
    }
    return res.length ? res.map(show).join("\n") : `No trial versions logged for ${client}${args.video ? " video " + args.video : ""}.`;
  }
  if (step === "update") {
    const id = text(args.id, 60);
    if (!/^[0-9a-f-]{36}$/i.test(id)) return "Give id: the version's id from step list.";
    const row = await deps.get(id);
    if (row && row.missing) return "The trial reels log is not switched on yet.";
    if (!row) return "No trial version with that id.";
    const patch = {};
    if (args.status != null) {
      const s = text(args.status, 20);
      if (!STATUSES.includes(s)) return `status must be one of: ${STATUSES.join(", ")}.`;
      if (CARD_ONLY.includes(s)) return `Refused: ${NO_WINNER}.`;
      if (row.post_id && CARD_OWNED.includes(s)) return `Refused: version ${row.letter} is on a SyncView card, so "${s}" is set on the card, not here. The studio sets only "on trial" and the numbers.`;
      if (s === "on trial" && row.post_id) {
        const gate = await cardFollowsV2(deps, row.post_id, row.client);
        if (gate && gate.v2) return `Refused: version ${row.letter} is on a SyncView card. ${ON_TRIAL_ON_CARD}`;
      }
      patch.status = s;
      if (s === "on trial") patch.posted_at = new Date().toISOString();
    }
    for (const k of NUMBERS) if (args[k] != null) {
      const n = int(args[k]);
      if (Number.isNaN(n)) return `${k} must be a whole number of 0 or more.`;
      patch[k] = n;
    }
    if (!Object.keys(patch).length) return "Give what changed: status, or the 24 hour numbers (" + NUMBERS.join(", ") + ").";
    patch.updated_at = new Date().toISOString();
    const r = await deps.update(id, patch);
    if (r && r.missing) return "The trial reels log is not switched on yet.";
    return r ? "Updated: " + show(r) : "No trial version with that id.";
  }
  return `Unknown step "${step}". Steps: guide, log, list, update.`;
}
