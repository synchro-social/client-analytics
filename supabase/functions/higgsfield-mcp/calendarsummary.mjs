// studio_action "calendar_summary": how a client's Calendar cards stand, counted by status and by
// scheduled date, so the account manager can tell when a shoot has to happen. Read only: nothing is
// written (index.ts writes the usual one activity row per call).
//
// Plain JavaScript with no Deno parts, so a unit test can run it. deps:
//   findClient(query) -> { plan?: { client_slug, client_name }, choices?: string[] }
//   cards(slug)       -> EVERY calendar card of the client { id, name, status, video_status, scheduled_date }
//                        (index.ts reads all pages: lessons rule 12)
//   today()           -> a Date (optional; default now)
//
// Words used in the answer:
//   waiting   = the video is not scheduled yet (anything from "In Progress" to "Approved", or no status)
//   scheduled = the video status is "Scheduled"
//   live      = the video status is "Posted"
// Cards marked N/A or Archived are left out and counted once, so the numbers add up.

const clean = (v) => String(v == null ? "" : v).trim();
const lower = (v) => clean(v).toLowerCase();
const DAY = 86_400_000;
export const WEEKS_SHOWN = 12;

// "2026-10-20", "2026-10-20T10:00:00Z", "10/20/2026" -> "2026-10-20"; "" when it is not a date.
export function dayOf(raw) {
  const t = clean(raw);
  if (!t) return "";
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  let y, mo, d;
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; } else {
    m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!m) return "";
    y = +m[3]; mo = +m[1]; d = +m[2];
  }
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return "";
  return dt.toISOString().slice(0, 10);
}
const dayNum = (iso) => Math.round(Date.parse(iso + "T00:00:00Z") / DAY);
const isoOf = (n) => new Date(n * DAY).toISOString().slice(0, 10);
// The Monday of that day's week.
const weekStart = (iso) => { const n = dayNum(iso); return isoOf(n - ((n + 3) % 7)); };

// "waiting" | "scheduled" | "live" | "left_out"
export function bucketOf(card) {
  const status = lower(card.status);
  if (status === "archived") return "left_out";
  const video = lower(card.video_status) || status;
  if (video === "n/a" || video === "archived") return "left_out";
  if (video === "posted") return "live";
  if (video === "scheduled") return "scheduled";
  return "waiting";
}

const count = (map, key) => map.set(key, (map.get(key) || 0) + 1);
const sorted = (map) => [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

export function summarize(cards, today) {
  const t = dayOf(today.toISOString());
  const buckets = { waiting: 0, scheduled: 0, live: 0, left_out: 0 };
  const byStatus = new Map();
  const weeks = new Map();
  let waitingNoDate = 0, overdue = 0, upcoming = 0, liveLast30 = 0, lastScheduled = "", nextScheduled = "";
  for (const c of cards) {
    const b = bucketOf(c);
    buckets[b]++;
    if (b === "left_out") continue;
    count(byStatus, clean(c.video_status) || clean(c.status) || "(no status)");
    const day = dayOf(c.scheduled_date);
    if (b === "live") {
      if (day && dayNum(t) - dayNum(day) <= 30 && day <= t) liveLast30++;
      continue;
    }
    if (!day) { if (b === "waiting") waitingNoDate++; continue; }
    if (day < t) { overdue++; continue; }
    upcoming++;
    if (!lastScheduled || day > lastScheduled) lastScheduled = day;
    if (!nextScheduled || day < nextScheduled) nextScheduled = day;
    const w = weekStart(day);
    const row = weeks.get(w) || { waiting: 0, scheduled: 0 };
    row[b]++;
    weeks.set(w, row);
  }
  return {
    today: t,
    total: cards.length,
    counts: buckets,
    by_video_status: sorted(byStatus).map(([status, n]) => ({ status, cards: n })),
    dated: {
      upcoming_cards: upcoming,
      next_date: nextScheduled || null,
      last_date: lastScheduled || null,
      days_covered: lastScheduled ? dayNum(lastScheduled) - dayNum(t) + 1 : 0,
      waiting_with_no_date: waitingNoDate,
      past_date_not_live: overdue,
      live_in_last_30_days: liveLast30,
    },
    weeks: [...weeks.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(0, WEEKS_SHOWN)
      .map(([week_of, r]) => ({ week_of, waiting: r.waiting, scheduled: r.scheduled })),
    weeks_more: Math.max(0, weeks.size - WEEKS_SHOWN),
  };
}

export async function calendarSummary(deps, args) {
  const a = args && typeof args === "object" ? args : {};
  const query = clean(a.client);
  if (!query) return "Give the client's name, for example calendar_summary with client set to the name SyncView shows.";
  const found = await deps.findClient(query);
  if (!found.plan) return `Which client? ${found.choices && found.choices.length ? "Options: " + found.choices.join(", ") : "No match."}`;
  const cards = await deps.cards(found.plan.client_slug);
  const s = summarize(cards || [], deps.today ? deps.today() : new Date());
  const c = s.counts, d = s.dated;
  const lines = [
    `Calendar for ${found.plan.client_name}, as of ${s.today} (UTC): ${s.total} cards, read from SyncView, nothing changed.`,
    `Videos: ${c.waiting} waiting (not scheduled yet), ${c.scheduled} scheduled, ${c.live} live (posted). ${c.left_out} left out (N/A or archived).`,
    s.by_video_status.length ? "By video status: " + s.by_video_status.map((r) => `${r.status} ${r.cards}`).join(", ") + "." : "No video cards to count.",
    d.upcoming_cards
      ? `Dated from today on: ${d.upcoming_cards} cards, from ${d.next_date} to ${d.last_date}, so the calendar is covered for ${d.days_covered} days from today.`
      : "Nothing is dated from today on, so the calendar has no days covered ahead.",
    `Waiting with no date: ${d.waiting_with_no_date}. Past their date and not live: ${d.past_date_not_live}. Posted in the last 30 days: ${d.live_in_last_30_days}.`,
  ];
  if (s.weeks.length) {
    lines.push("Week by week (Monday, waiting / scheduled):");
    for (const w of s.weeks) lines.push(`- ${w.week_of}: ${w.waiting} / ${w.scheduled}`);
    if (s.weeks_more) lines.push(`- ${s.weeks_more} more weeks after these.`);
  }
  lines.push("JSON: " + JSON.stringify(s));
  return lines.join("\n");
}
