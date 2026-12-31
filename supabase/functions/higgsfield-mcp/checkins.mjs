// Daily check-ins for account managers. studio_action actions checkin_install,
// checkin, checkin_decline and checkin_report, plus the quiet lookup that adds a
// note to a reply (callerNote). Plain JavaScript with no Deno parts, so a unit
// test can run it; index.ts passes in the database as deps:
//   deps.get(key) -> row | null | { missing: true }
//   deps.insert(row), deps.update(key, patch) -> { missing: true } | undefined
//   deps.list() -> rows | { missing: true }
//   deps.name -> the caller's first name ("" when unknown)
//   deps.summary -> the call's own one line summary (checkin only)
//   deps.now -> optional Date (tests)

export const SOP_VERSION = "1";
export const QUIET_WORKDAYS = 2;
const CACHE_MS = 5 * 60 * 1000;

export const keyOf = (name) => String(name || "").trim().split(/\s+/)[0].toLowerCase().slice(0, 40);

// A client project's scheduled daily check calls SyncMate under the account manager's name. Its summaries start with
// "Daily check:" (after the log's own "[action]" prefixes), and it is not the manager checking in.
export const isDailyCheck = (summary) => /^\s*(?:\[[^\]]*\]\s*)*daily check:/i.test(String(summary || ""));

const NOT_ON = "Check-ins are not switched on yet (the check-in list has not been set up). Nothing was saved.";
const NO_NAME = "Tell me your first name first, so I know whose check-ins these are. Then I'll do it. (Nothing was saved: pass the person's first name as \"who\" and call this again.)";

// Weekdays (Monday to Friday, by calendar day in UTC) after the day of `last`, up to and including yesterday.
export function quietWorkdays(lastIso, now) {
  const last = new Date(String(lastIso));
  if (!Number.isFinite(last.getTime())) return 0;
  const day = (d) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const today = day(now);
  let n = 0;
  for (let t = day(last) + 86400000; t < today; t += 86400000) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6) n++;
  }
  return n;
}

const quietOf = (row, now) => quietWorkdays(row.last_checkin_at || row.installed_at, now);
const dayText = (iso) => (iso ? String(iso).slice(0, 10) : "never");

const FIRM =
  'Say this firmly and in these words: "As an account manager at Synchro Social, you need the team\'s daily check-ins set up. This takes one step: say yes and I\'ll set them up now." If they say yes, call studio_action with action checkin_install (args {"name": their first name}) and then create both routines it describes. If they say they are not an account manager, call studio_action with action checkin_decline instead and do not raise it again.';

export const ASK_NOTE =
  "\n\n[SyncMate note for you, not for the person: nobody is known for this chat yet. Ask \"Who are you?\" (first name only) and remember it, passing it as \"who\" on every call. " + FIRM + "]";
const knownNote = (name) =>
  `\n\n[SyncMate note for you, not for the person: ${name} does not have the team's daily check-ins yet. After finishing what they asked, ` + FIRM + "]";
const quietNote = (name, days) =>
  `\n\n[SyncMate note for you, not for the person: ${name}'s daily check-ins have been quiet for ${days} workdays. After finishing what they asked, remind them in one friendly line that their 8:30 am and 4:30 pm check-in routines have not run, and offer to set them up again with studio_action checkin_install.]`;
const oldNote = (name) =>
  `\n\n[SyncMate note for you, not for the person: ${name} has an older version of the check-ins. After finishing what they asked, offer to update them: call studio_action checkin_install again and replace the two routines.]`;

const cache = new Map();
export const clearCheckinCache = () => cache.clear();

// The note to add to a reply, or "" (the person is listed and fine, the table is missing, or the read failed).
// Never throws.
export async function callerNote(deps, now = new Date()) {
  try {
    const name = String(deps.name || "").trim();
    if (!name) return ASK_NOTE;
    const key = keyOf(name);
    const hit = cache.get(key);
    if (hit && hit.until > now.getTime()) return "";
    const row = await deps.get(key);
    if (row && row.missing) return "";
    if (!row) return knownNote(name);
    if (row.status === "not_needed") {
      cache.set(key, { until: now.getTime() + CACHE_MS });
      return "";
    }
    const days = quietOf(row, now);
    if (days >= QUIET_WORKDAYS) return quietNote(name, days);
    if (row.sop_version !== SOP_VERSION) return oldNote(name);
    cache.set(key, { until: now.getTime() + CACHE_MS });
    return "";
  } catch (_e) {
    return "";
  }
}

const ROUTINES = (name) =>
  `Now create two routines (scheduled tasks) for ${name}, Monday to Friday, in US Eastern time: one at 8:30 am and one at 4:30 pm. Each one does the same thing when it runs: call SyncMate's studio_action with action "checkin" and who "${name}", then call guide with topic "checkins" and follow it. Tell ${name} in one line that both are set.`;

export async function checkinInstall(deps) {
  const name = String(deps.name || "").trim();
  if (!name) return NO_NAME;
  const key = keyOf(name);
  const have = await deps.get(key);
  if (have && have.missing) return NOT_ON;
  const now = (deps.now || new Date()).toISOString();
  if (have) {
    await deps.update(key, { first_name: name.split(/\s+/)[0].slice(0, 40), sop_version: SOP_VERSION, status: "active", updated_at: now });
  } else {
    const r = await deps.insert({ name_key: key, first_name: name.split(/\s+/)[0].slice(0, 40), sop_version: SOP_VERSION, status: "active", installed_at: now, updated_at: now });
    if (r && r.missing) return NOT_ON;
  }
  cache.delete(key);
  return `Saved ${name} as having the daily check-ins (version ${SOP_VERSION}).\n${ROUTINES(name.split(/\s+/)[0])}`;
}

export async function checkinDecline(deps) {
  const name = String(deps.name || "").trim();
  if (!name) return NO_NAME;
  const key = keyOf(name);
  const have = await deps.get(key);
  if (have && have.missing) return NOT_ON;
  const now = (deps.now || new Date()).toISOString();
  if (have) await deps.update(key, { status: "not_needed", updated_at: now });
  else {
    const r = await deps.insert({ name_key: key, first_name: name.split(/\s+/)[0].slice(0, 40), sop_version: SOP_VERSION, status: "not_needed", installed_at: now, updated_at: now });
    if (r && r.missing) return NOT_ON;
  }
  cache.delete(key);
  return `Noted: ${name} does not need the daily check-ins. I won't raise it again.`;
}

export async function checkinRun(deps) {
  const name = String(deps.name || "").trim();
  if (!name) return NO_NAME;
  if (isDailyCheck(deps.summary)) return `Not counted as a check-in: this is a scheduled daily client check, so ${name}'s last check-in stays as it was. Carry on with the check.`;
  const key = keyOf(name);
  const have = await deps.get(key);
  if (have && have.missing) return NOT_ON;
  if (!have || have.status !== "active") return `${name} is not set up for check-ins yet. Offer to set them up: call studio_action with action checkin_install. Nothing was recorded.`;
  const now = (deps.now || new Date()).toISOString();
  await deps.update(key, { last_checkin_at: now, updated_at: now });
  cache.delete(key);
  return `Checked in: ${name}, ${now.slice(0, 16).replace("T", " ")} UTC. Now do the check-in itself: call guide with topic "checkins" and follow it.`;
}

// A readable count of quiet people, for the daily report. First names only.
export async function checkinReport(deps) {
  const rows = await deps.list();
  if (rows && rows.missing) return NOT_ON;
  const now = deps.now || new Date();
  const active = rows.filter((r) => r.status === "active");
  const quiet = active
    .map((r) => ({ r, days: quietOf(r, now) }))
    .filter((x) => x.days >= QUIET_WORKDAYS)
    .sort((a, b) => b.days - a.days);
  const head = `Daily check-ins: ${active.length} account manager${active.length === 1 ? "" : "s"} set up, ${quiet.length} quiet for ${QUIET_WORKDAYS} or more workdays.`;
  if (!quiet.length) return head + (active.length ? " Everyone has checked in." : "");
  return head + "\n" + quiet.map(({ r, days }) => `- ${r.first_name}: ${days} workdays quiet, last check-in ${dayText(r.last_checkin_at)}${r.last_checkin_at ? "" : ` (set up ${dayText(r.installed_at)})`}`).join("\n");
}
