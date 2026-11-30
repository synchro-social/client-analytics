// studio_action "request_trials" and "trial_requests": a REQUEST QUEUE for trial reels (step 2 of automatic trial
// reels). A teammate's Claude asks for a trial reel of a video; the request is stored here as 'queued' and NOTHING is
// made. A later runner (step 3) picks queued rows up. Spec: synchro-pipelines editor-ai/docs/TRIAL_REELS_PLAN.md.
// Plain JavaScript with no Deno parts; index.ts passes the database as deps:
//   deps.author, deps.insert(row) -> {row} | {missing: true}, deps.findQueued({client, video_link}) -> row | null | {missing: true},
//   deps.list({id, status, limit}) -> rows | {missing: true},
//   deps.isTestClient(client) -> boolean (optional; default is the trial reels test client rule).
import { TEST_CLIENT_RE } from "./trialreels.mjs";

export const REQUEST_STATUSES = ["queued", "working", "done", "failed", "cancelled"];
const TEST_ONLY = "Refused: trial reel requests run only on the test client until Sidney says otherwise.";
const NOT_SET_UP = "The trial reel request queue is not set up yet (its table is waiting to be applied). Nothing was queued.";
const NOT_SET_UP_READ = "The trial reel request queue is not set up yet (its table is waiting to be applied).";
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (v, max) => String(v == null ? "" : v).trim().slice(0, max);

const isTest = (deps, client) => (typeof deps.isTestClient === "function" ? deps.isTestClient(client) === true : TEST_CLIENT_RE.test(client));

function validLink(s) {
  if (!/^https?:\/\/\S+$/i.test(s)) return false;
  try { const u = new URL(s); return (u.protocol === "http:" || u.protocol === "https:") && !!u.hostname; } catch { return false; }
}

export async function requestTrials(deps, args) {
  const client = text(args.client, 81);
  if (!client || client.length > 80) return "Give client (up to 80 characters).";
  if (!isTest(deps, client)) return TEST_ONLY;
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
