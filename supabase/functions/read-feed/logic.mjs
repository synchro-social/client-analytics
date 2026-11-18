// read-feed: a read-only view of a few clients' posts for an outside helper
// (for example a client's assistant checking upcoming posts against a checklist).
//
// It can only read. There is no write, approve or comment path in this function,
// and the only accepted method is GET. A caller sends one bearer token; the
// function looks up the token's SHA-256 in public.read_feed_tokens (never the
// token itself), and answers only for the client slugs stored on that row.
// Tokens are made and revoked by hand with SQL; nothing here creates one.

export const DEFAULT_PAST_DAYS = 1;
export const DEFAULT_FUTURE_DAYS = 45;
export const MAX_RANGE_DAYS = 120;

export const POST_COLUMNS = [
  "id", "client", "name", "scheduled_date", "status", "platform", "platforms",
  "caption", "caption_alt", "caption_alt_platform", "cta",
  "asset_url", "thumbnail_url", "post_url", "posted_at",
  "video_status", "graphic_status", "caption_status", "title_status",
  "kasper_approved_at", "client_video_approved_at", "client_graphic_approved_at",
  "client_caption_approved_at", "client_title_approved_at", "updated_at",
].join(",");

export const INSTAGRAM_COLUMNS = "id,client,title,scheduled_for,timezone,status,instagram_url,posted_at";
export const TIKTOK_COLUMNS = "id,client,title,post_comment,scheduled_for,timezone,status,tiktok_url,posted_at";

const DAY_MS = 86_400_000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(String(text));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function bearerToken(header) {
  const m = /^Bearer\s+([A-Za-z0-9_\-]{32,200})\s*$/.exec(String(header || ""));
  return m ? m[1] : "";
}

const day = (d) => d.toISOString().slice(0, 10);

// -> { from, to } as YYYY-MM-DD, or { error }.
export function dateRange(params, now = new Date()) {
  const rawFrom = params.get("from");
  const rawTo = params.get("to");
  if (rawFrom && !ISO_DAY.test(rawFrom)) return { error: "from must be YYYY-MM-DD" };
  if (rawTo && !ISO_DAY.test(rawTo)) return { error: "to must be YYYY-MM-DD" };
  const from = rawFrom || day(new Date(now.getTime() - DEFAULT_PAST_DAYS * DAY_MS));
  const to = rawTo || day(new Date(now.getTime() + DEFAULT_FUTURE_DAYS * DAY_MS));
  const span = (Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / DAY_MS;
  if (!Number.isFinite(span) || span < 0) return { error: "from must be on or before to" };
  if (span > MAX_RANGE_DAYS) return { error: `the range can be at most ${MAX_RANGE_DAYS} days` };
  return { from, to };
}

// -> the slugs to answer for, or { error }. A requested client outside the token's list is refused.
export function chooseSlugs(allowed, requested) {
  const list = (Array.isArray(allowed) ? allowed : []).map(String).filter(Boolean);
  if (!list.length) return { error: "forbidden" };
  if (!requested) return { slugs: list };
  return list.includes(requested) ? { slugs: [requested] } : { error: "forbidden" };
}

export function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

// deps: { lookupToken(hash) -> {slugs}|null, posts(slugs, from, to), instagram(slugs, fromIso, toIso),
//         tiktok(slugs, fromIso, toIso), touch(hash), now() }
export async function handle(req, deps) {
  if (req.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
  const token = bearerToken(req.headers.get("authorization"));
  if (!token) return json(401, { error: "missing or malformed bearer token" });
  const hash = await sha256Hex(token);
  let row;
  try { row = await deps.lookupToken(hash); } catch { return json(503, { error: "try again shortly" }); }
  if (!row) return json(401, { error: "unknown or revoked token" });

  const url = new URL(req.url);
  const pick = chooseSlugs(row.slugs, url.searchParams.get("client"));
  if (pick.error) return json(403, { error: "this token cannot read that client" });
  const range = dateRange(url.searchParams, deps.now ? deps.now() : new Date());
  if (range.error) return json(400, { error: range.error });

  const fromIso = range.from + "T00:00:00Z";
  const toIso = range.to + "T23:59:59Z";
  let posts, ig, tt;
  try {
    [posts, ig, tt] = await Promise.all([
      deps.posts(pick.slugs, range.from, range.to),
      deps.instagram(pick.slugs, fromIso, toIso),
      deps.tiktok(pick.slugs, fromIso, toIso),
    ]);
  } catch {
    return json(503, { error: "try again shortly" });
  }
  try { await deps.touch(hash); } catch { /* best effort */ }

  const clients = pick.slugs.map((slug) => ({
    client: slug,
    posts: (posts || []).filter((p) => p.client === slug),
    scheduled_uploads: {
      instagram: (ig || []).filter((u) => u.client === slug),
      tiktok: (tt || []).filter((u) => u.client === slug),
    },
  }));
  return json(200, { from: range.from, to: range.to, generated_at: new Date().toISOString(), clients });
}
