// studio_action "calendar_read": a client's calendar cards one by one, with date, status and caption, so
// the boss can read what is planned to post and when. Read only: nothing is written. Only for the filming
// plan user list (Sidney's and Kasper's own links), never the shared team link; index.ts decides that and
// passes it in as allowed().
//
// Plain JavaScript with no Deno parts, so a unit test can run it. deps:
//   allowed()         -> true or false
//   findClient(query) -> { plan?: { client_slug, client_name }, choices?: string[] }
//   cards(slug)       -> EVERY calendar card of the client { id, name, status, video_status, caption_status, scheduled_date, caption, caption_alt }
//                        (index.ts reads all pages: lessons rule 12)
//   today()           -> a Date (optional; default now)
import { bucketOf, dayOf } from "./calendarsummary.mjs";

const clean = (v) => String(v == null ? "" : v).trim();
export const DEFAULT_LIMIT = 40;
export const MAX_LIMIT = 100;
export const CAPTION_CHARS = 1500;

const WHICH = new Set(["upcoming", "past", "all"]);
const BUCKETS = new Set(["waiting", "scheduled", "live"]);

const cut = (text, max) => (text.length > max ? text.slice(0, max).trimEnd() + "... (cut, " + (text.length - max) + " more characters)" : text);

export function pick(cards, args, todayIso) {
  const which = WHICH.has(clean(args.show).toLowerCase()) ? clean(args.show).toLowerCase() : "upcoming";
  const bucket = BUCKETS.has(clean(args.status).toLowerCase()) ? clean(args.status).toLowerCase() : "";
  const from = dayOf(args.from);
  const to = dayOf(args.to);
  const rows = [];
  let leftOut = 0;
  for (const c of cards) {
    // The calendar's own settings entry is stored as a card; it is not a post, so it is neither listed nor counted.
    if (clean(c.id) === "p_cal_settings" || clean(c.name) === "__cal_settings__") continue;
    const b = bucketOf(c);
    if (b === "left_out") { leftOut++; continue; }
    if (bucket && b !== bucket) continue;
    const day = dayOf(c.scheduled_date);
    if (from && (!day || day < from)) continue;
    if (to && (!day || day > to)) continue;
    if (!from && !to) {
      if (which === "upcoming" && day && day < todayIso) continue;
      if (which === "past" && !(day && day < todayIso)) continue;
    }
    rows.push({ card: c, bucket: b, day });
  }
  // Dated cards first by date, then undated by name; ties by id so the order never shifts between calls.
  rows.sort((x, y) => (x.day && y.day ? x.day.localeCompare(y.day) : x.day ? -1 : y.day ? 1 : 0) || clean(x.card.name).localeCompare(clean(y.card.name)) || clean(x.card.id).localeCompare(clean(y.card.id)));
  if (which === "past" && !from && !to) rows.reverse();
  return { rows, leftOut };
}

export async function calendarRead(deps, args) {
  const a = args && typeof args === "object" ? args : {};
  if (!(await deps.allowed())) return "Not allowed: reading the calendar with captions is only for Sidney and Kasper's own links. Nothing was read.";
  const query = clean(a.client);
  if (!query) return "Give the client's name, for example calendar_read with client set to the name SyncView shows.";
  const found = await deps.findClient(query);
  if (!found.plan) return `Which client? ${found.choices && found.choices.length ? "Options: " + found.choices.join(", ") : "No match."}`;
  const cards = (await deps.cards(found.plan.client_slug)) || [];
  const todayIso = dayOf((deps.today ? deps.today() : new Date()).toISOString());
  const asked = Number(a.limit);
  const limit = Math.min(MAX_LIMIT, Math.max(1, Number.isFinite(asked) && asked > 0 ? Math.floor(asked) : DEFAULT_LIMIT));
  const offset = Math.max(0, Math.floor(Number(a.offset)) || 0);
  const { rows, leftOut } = pick(cards, a, todayIso);
  const page = rows.slice(offset, offset + limit);
  const list = page.map(({ card: c, bucket, day }) => {
    const caption = clean(c.caption);
    const alt = clean(c.caption_alt);
    return {
      id: clean(c.id),
      name: clean(c.name),
      date: day || null,
      video_status: clean(c.video_status) || clean(c.status) || null,
      stage: bucket === "live" ? "live (posted)" : bucket === "scheduled" ? "scheduled" : "waiting (not scheduled yet)",
      caption_status: clean(c.caption_status) || null,
      caption: caption ? cut(caption, CAPTION_CHARS) : null,
      ...(alt ? { caption_alt: cut(alt, CAPTION_CHARS) } : {}),
    };
  });
  const more = Math.max(0, rows.length - offset - page.length);
  const lines = [
    `Calendar cards for ${found.plan.client_name}, as of ${todayIso} (UTC): ${list.length} shown of ${rows.length} that match (${leftOut} N/A or archived left out), read from SyncView, nothing changed.`,
    ...list.map((r, i) => `${offset + i + 1}. ${r.date || "no date"} | ${r.name || r.id} | ${r.stage}${r.video_status ? " (" + r.video_status + ")" : ""} | caption ${r.caption_status || "no status"}${r.caption ? "" : ", none written yet"}`),
  ];
  if (more) lines.push(`${more} more match. Ask again with offset ${offset + page.length} for the next ones.`);
  lines.push("JSON: " + JSON.stringify({ today: todayIso, matches: rows.length, offset, cards: list }));
  return lines.join("\n");
}
