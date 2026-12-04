// studio_action "request_trials" and "trial_requests": a REQUEST QUEUE for trial reels (step 2 of automatic trial
// reels). A teammate's Claude asks for a trial reel of a video; the request is stored here as 'queued' and NOTHING is
// made. A later runner (step 3) picks queued rows up. Spec: synchro-pipelines editor-ai/docs/TRIAL_REELS_PLAN.md.
// Plain JavaScript with no Deno parts; index.ts passes the database as deps:
//   deps.author, deps.insert(row) -> {row} | {missing: true}, deps.findQueued({client, video_link}) -> row | null | {missing: true},
//   deps.list({id, status, limit}) -> rows | {missing: true}.
// Open to every client since 2026-12-03 (Sidney); there is no client allow-list here any more.

export const REQUEST_STATUSES = ["queued", "working", "done", "failed", "cancelled"];
const NOT_SET_UP = "The trial reel request queue is not set up yet (its table is waiting to be applied). Nothing was queued.";
const NOT_SET_UP_READ = "The trial reel request queue is not set up yet (its table is waiting to be applied).";
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (v, max) => String(v == null ? "" : v).trim().slice(0, max);

function validLink(s) {
  if (!/^https?:\/\/\S+$/i.test(s)) return false;
  try { const u = new URL(s); return (u.protocol === "http:" || u.protocol === "https:") && !!u.hostname; } catch { return false; }
}

export async function requestTrials(deps, args) {
  const client = text(args.client, 81);
  if (!client || client.length > 80) return "Give client (up to 80 characters).";
  const link = text(args.video_link == null ? args.link : args.video_link, 2001);
  if (!link) return "Give video_link: the link to the video (starting with http or https).";
  if (link.length > 2000 || !validLink(link)) return "Refused: video_link must be a web link starting with http:// or https://, up to 2000 characters. Nothing was queued.";
  const note = args.note == null || args.note === "" ? null : text(args.note, 501);
  if (note && note.length > 500) return "Refused: the note is over 500 characters. Nothing was queued.";
  let versions = 3;
  if (args.versions != null && args.versions !== "") {
    versions = Number(args.versions);
    if (!Number.isInteger(versions) || versions < 2 || versions > 6) return "Refused: versions must be a whole number from 2 to 6 (default 3). Nothing was queued.";
  }
  const have = await deps.findQueued({ client, video_link: link });
  if (have && have.missing) return NOT_SET_UP;
  if (have) return `Already queued: request ${have.id} for this video is waiting (queued, nothing is made yet). No second request was added.`;
  const res = await deps.insert({ requested_by: deps.author || null, client, video_link: link, note, versions, status: "queued" });
  if (res && res.missing) return NOT_SET_UP;
  const id = res && res.row && res.row.id ? res.row.id : "(no id returned)";
  return `Request ${id} is queued: ${versions} trial versions of this video for ${client}${note ? `, note "${note}"` : ""}. Queued, nothing is made yet: a later step picks it up. Check it any time with trial_requests.`;
}

function show(r) {
  const bits = [`${r.id} [${r.status}]`, r.client, r.video_link, `${r.versions} versions`];
  if (r.requested_by) bits.push(`by ${r.requested_by}`);
  if (r.note) bits.push(`note "${r.note}"`);
  if (r.result_link) bits.push(`result ${r.result_link}`);
  if (r.error) bits.push(`error: ${r.error}`);
  if (r.created_at) bits.push(String(r.created_at));
  return bits.join(" | ");
}

export async function trialRequests(deps, args) {
  const rid = text(args.id == null || args.id === "" ? args.request_id : args.id, 60);
  const status = text(args.status, 20).toLowerCase();
  if (rid && !ID_RE.test(rid)) return "Give id: the request id from request_trials or trial_requests.";
  if (status && !REQUEST_STATUSES.includes(status)) return `status must be one of: ${REQUEST_STATUSES.join(", ")}.`;
  const rows = await deps.list({ id: rid || null, status: status || null, limit: 20 });
  if (rows && rows.missing) return NOT_SET_UP_READ;
  const list = (Array.isArray(rows) ? rows : []).slice(0, 20);
  if (!list.length) return rid ? "No trial reel request with that id." : `No trial reel requests${status ? ` with status ${status}` : ""} yet.`;
  return list.map(show).join("\n");
}

// ---------- Step 3: the runner's side of the queue (studio_action "trial_runner") ----------
// The runner is a Claude session on the studio account. It claims one queued request, makes the versions with the studio
// tools, uploads them to the client's Frame.io folder (frame_plan, frame_upload, frame_finish), then reports back here.
// This action only moves the request through its states and writes the message to send. It never makes, uploads or
// sends anything itself. Extra deps: deps.claimNext() -> row | null | {missing: true} (oldest queued row,
// switched to working in one step so two runners never take the same one), deps.get(id), deps.update(id, patch) -> row | null.
export const RUNNER_GUIDE = `Trial reel runner, step by step (studio_action "trial_runner"). 1. step "claim": takes the oldest queued request and marks it working. Nothing queued means there is nothing to do.
2. Make the versions: transcribe the video, write the hooks, render, check (studio_action "trial_reels", step "guide" has the full list). If the claim answer gives a card post_id, log the versions with that post_id; with none, look the card up from review_notes as before.
3. Upload them to the client's Frame.io folder with frame_plan, frame_upload and frame_finish. The Frame.io account is the shared one already set up; no separate login.
4. step "finish" with id and result_link (the short f.io folder link): marks the request done and gives the message to send to the person who asked.
5. Do not post the Ready or Failed message yourself: step finish and step fail post it in the Trial Reels channel as the Trial Reels app (so the person asked is really pinged) and tell you so. Only if the answer says it was not posted by the server, post it yourself as the Trial Reels app. The message is only the tag, "finished" and the Frame link: never add anything to it, and never post your own report (versions, hooks, music, length, cost, to-do list) in Slack; give that to the person in your chat reply only, short. Messages to anyone else are always drafts only.
6. Anything fails: step "fail" with id and a plain reason. The request is kept, never retried silently.`;

const SHORT_LINK = /^https:\/\/f\.io\/[A-Za-z0-9_-]+$/;

function dmFor(r) {
  const who = r.requested_by ? `Hi ${String(r.requested_by).split(/\s+/)[0]}, ` : "Hi, ";
  return `${who}the trial reels for ${r.client} are finished: ${r.result_link}`;
}

export async function trialRunner(deps, args) {
  const step = text(args.step || "guide", 20).toLowerCase();
  if (step === "guide") return RUNNER_GUIDE;
  if (step === "claim") {
    const row = await deps.claimNext();
    if (row && row.missing) return NOT_SET_UP_READ;
    if (!row) return "Nothing is queued. Nothing to do.";
    return `Claimed request ${row.id} (now working): ${row.versions} trial versions of ${row.video_link} for ${row.client}${row.requested_by ? `, asked by ${row.requested_by}` : ""}${row.note ? `, note "${row.note}"` : ""}${row.post_id ? `. Card post_id: ${row.post_id}. Use it as post_id when you log the versions (trial_reels log), instead of looking the card up from review_notes` : ""}. Next: make the versions (trial_reels guide), then step finish or fail.`;
  }
  if (step === "finish" || step === "fail") {
    const id = text(args.id, 60);
    if (!ID_RE.test(id)) return "Give id: the request id from step claim.";
    const row = await deps.get(id);
    if (row && row.missing) return NOT_SET_UP_READ;
    if (!row) return "No trial reel request with that id.";
    if (row.status !== "working") return `Refused: request ${id} is "${row.status}"; only a working request can be ${step === "finish" ? "finished" : "failed"}.`;
    const now = new Date().toISOString();
    if (step === "fail") {
      const reason = text(args.error || args.reason, 501);
      if (!reason) return "Give error: a plain reason it failed.";
      await deps.update(id, { status: "failed", error: reason.slice(0, 500), updated_at: now });
      const sent = typeof deps.post === "function" ? await deps.post({ kind: "failed", row, reason: reason.slice(0, 500) }) : { posted: false, reason: "no Slack poster" };
      return `Request ${id} marked failed: ${reason.slice(0, 500)}. It stays in the list; nothing is retried by itself. ` +
        (sent.posted ? "The Failed message is already posted in the Trial Reels channel by the Trial Reels app (it tags the person who asked and Sidney): do not post it yourself." : `Not posted by the server (${sent.reason}): post the Failed message yourself as the Trial Reels app, tagging the person who asked and Sidney.`);
    }
    const link = text(args.result_link, 301);
    if (!SHORT_LINK.test(link)) return "Give result_link: the short Frame.io folder link (https://f.io/...). Nothing changed.";
    const done = await deps.update(id, { status: "done", result_link: link, error: null, updated_at: now });
    const merged = { ...row, ...(done || {}), result_link: link };
    const sent = typeof deps.post === "function" ? await deps.post({ kind: "ready", row: merged, link }) : { posted: false, reason: "no Slack poster" };
    if (sent.posted) return `Request ${id} marked done. The Ready message is already posted in the Trial Reels channel by the Trial Reels app, tagging ${row.requested_by || "the person who asked"}: do not post it yourself.`;
    return `Request ${id} marked done. Not posted by the server (${sent.reason}): post the Ready message yourself as the Trial Reels app, tagging ${row.requested_by || "the person who asked"}, with only the tag, "finished" and the Frame link:\n${dmFor(merged)}`;
  }
  return `Unknown step "${step}". Steps: guide, claim, finish, fail.`;
}
