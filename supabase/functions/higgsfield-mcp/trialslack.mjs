// Posts the trial reel Ready / Failed message in the Trial Reels Slack channel as the Trial Reels app
// (Sidney, 2026-12-04), so the person asked is really pinged. Plain JavaScript with no Deno parts: the
// caller passes fetchFn, the app's bot token (a function secret, never logged or returned) and the
// channel settings (from the database, not from this file).
//   config: { channel, owner } where owner is the Slack id to tag when the requester cannot be found.
// Returns { posted: true } or { posted: false, reason } and never throws. A failure here must never
// stop a request from being finished.

const PEOPLE_PAGES = 5;

// Slack formatting that could ping a whole channel or break out of the message is turned into plain text.
const plain = (v, max) => String(v == null ? "" : v).replace(/[<>&]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();

async function api(fetchFn, token, method, body, query) {
  const r = await fetchFn(`https://slack.com/api/${method}${query || ""}`, {
    method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json; charset=utf-8" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return await r.json();
}

// The Slack id of the person named, or null: full name or display name matches exactly, else a first name
// that only one active person has.
export async function findPerson(fetchFn, token, name) {
  const want = norm(name);
  if (!want) return null;
  const people = [];
  let cursor = "";
  for (let i = 0; i < PEOPLE_PAGES; i++) {
    const j = await api(fetchFn, token, "users.list", null, `?limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    if (!j || !j.ok) return null; // e.g. missing_scope: fall back to tagging the owner
    for (const m of j.members || []) if (!m.deleted && !m.is_bot && m.id !== "USLACKBOT") people.push(m);
    cursor = (j.response_metadata && j.response_metadata.next_cursor) || "";
    if (!cursor) break;
  }
  const names = (m) => [m.real_name, m.name, m.profile && m.profile.real_name, m.profile && m.profile.display_name].map(norm).filter(Boolean);
  const exact = people.filter((m) => names(m).includes(want));
  if (exact.length === 1) return exact[0].id;
  if (exact.length > 1) return null;
  if (!want.includes(" ")) {
    const first = people.filter((m) => names(m).some((n) => n.split(" ")[0] === want));
    if (first.length === 1) return first[0].id;
  }
  return null;
}

export function messageFor(kind, row, who, owner, link, reason) {
  const client = plain(row.client, 80), video = plain(row.video_link, 200), smm = plain(row.requested_by, 80);
  const tag = who ? `<@${who}>` : owner ? `<@${owner}>${smm ? ` (for ${smm})` : ""}` : smm || "Hi";
  if (kind === "ready") return `${tag} your trial reels for ${client} ${video} are ready. Here is the Frame folder: ${plain(link, 200)}. You can now toggle on the trial reel in SyncView.`;
  return `${tag}${owner && who && owner !== who ? ` <@${owner}>` : ""} trial reels for ${client} ${video} did not finish: ${plain(reason, 300)}. Please tell Sidney.`;
}

export async function postTrialMessage({ fetchFn, token, config, kind, row, link, reason }) {
  try {
    const channel = config && typeof config.channel === "string" ? config.channel : "";
    if (!token || !channel || !fetchFn) return { posted: false, reason: "the Trial Reels Slack app is not set up yet" };
    const owner = config && typeof config.owner === "string" ? config.owner : "";
    const who = row && row.requested_by ? await findPerson(fetchFn, token, row.requested_by).catch(() => null) : null;
    const text = messageFor(kind, row || {}, who, owner, link, reason);
    const j = await api(fetchFn, token, "chat.postMessage", { channel, text, link_names: false, unfurl_links: false });
    if (!j || !j.ok) return { posted: false, reason: `Slack refused the post (${plain(j && j.error, 60) || "no answer"})` };
    return { posted: true };
  } catch (_e) {
    return { posted: false, reason: "Slack could not be reached" };
  }
}
