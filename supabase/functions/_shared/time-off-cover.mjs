// Who covers for an account manager who is away (Sidney, 23 Dec 2026).
//
// An admin names the person on the approved time off itself (pto_requests.cover_member_id, set by the pto function).
// Nothing else is stored: the cover is that row, read on the days it is for, so it starts and ends by itself, and a
// cancelled or moved leave takes its cover with it. For those days the covering person also sees the away manager's
// roster clients on Today, in the client menu (smm-weekly-reports) and in Messages (production-comments). It never
// changes who owns a client.

const clean = (value) => String(value == null ? "" : value).trim();
export const COVER_TIME_ZONE = "America/Guatemala"; // the same day the time off page counts in (pto/policy.js)

export function coverToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: COVER_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function shiftDay(iso, days) {
  const date = new Date(iso + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

// The roster entry of a staff member. Same match as svRosterEntryFor (src/index/098-smm-clients.js.part): email, then
// full name, then a first name only one active entry has.
export function rosterEntryFor(managers, member) {
  const norm = (v) => clean(v).toLowerCase().replace(/\s+/g, " ");
  const list = (Array.isArray(managers) ? managers : []).filter((m) => m && m.active !== false && clean(m.name));
  const email = norm(member && member.email);
  const name = norm(member && member.name);
  const first = name.split(" ")[0];
  const byFirst = first ? list.filter((m) => norm(m.name).split(" ")[0] === first) : [];
  return (email && list.find((m) => norm(m.email) === email))
    || (name && list.find((m) => norm(m.name) === name))
    || (byFirst.length === 1 ? byFirst[0] : null);
}

// The covers that touch [from, to], as "also sees" grants with their days. A person who is away and runs no clients
// gives none.
export function coverGrants(requests, members, managers, from, to) {
  const byId = new Map((Array.isArray(members) ? members : []).map((m) => [clean(m && m.id), m]));
  const out = [];
  for (const row of Array.isArray(requests) ? requests : []) {
    if (!row || clean(row.status) !== "approved") continue;
    const start = clean(row.start_date).slice(0, 10), end = clean(row.end_date).slice(0, 10);
    const away = byId.get(clean(row.member_id)), cover = byId.get(clean(row.cover_member_id));
    if (!start || !end || end < from || start > to || !away || !cover || cover.active === false || cover === away) continue;
    const entry = rosterEntryFor(managers, away);
    if (!entry || !clean(entry.slug)) continue;
    out.push({ viewer_member_id: clean(cover.id), viewer_name: clean(cover.name), manager_slug: clean(entry.slug), away_name: clean(away.name), from: start, until: end });
  }
  return out.sort((a, b) => a.from.localeCompare(b.from) || a.until.localeCompare(b.until));
}

// Best effort, like the "also sees" list: a failed read, or the column not added yet, means no covers, never an error.
export async function loadCoverGrants(supabase, managers, from, to) {
  try {
    const { data, error } = await supabase.from("pto_requests")
      .select("member_id,cover_member_id,start_date,end_date,status")
      .eq("status", "approved").not("cover_member_id", "is", null)
      .gte("end_date", from).lte("start_date", to).limit(200);
    if (error || !Array.isArray(data) || !data.length) return [];
    const ids = [...new Set(data.flatMap((r) => [clean(r.member_id), clean(r.cover_member_id)]))];
    const people = await supabase.from("team_members").select("id,name,email,active").in("id", ids);
    if (people.error) return [];
    return coverGrants(data, people.data, managers, from, to);
  } catch (_error) {
    return [];
  }
}
