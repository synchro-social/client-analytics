// Who changed what in SyncView through SyncMate, how much one person may change, and how to put it back.
// Used by card_edit and the calendar changes, and read back by studio_action "change_history".
//
// Owner's rule (21 Dec 2026): calendar changes are open to the whole team, with a correct log of who did what, no way
// to abuse it, and always an undo. So:
//   - The person must be on the active team list. On the shared team link the typed first name must match exactly one
//     person there, and people who have their own link for this (OWN_LINK_ONLY) cannot be named on the shared one.
//   - The log row (with the undo) is written before anything is saved. No row, no save.
//   - At most MAX_PER_HOUR saves an hour for one person and MAX_TEAM_HOUR for everyone together.
//
// Plain JavaScript with no Deno parts, so a unit test can run it. deps.log:
//   person()             -> { name, id } or { error }
//   recent(sinceIso)     -> [{ person }] of the rows since then
//   begin(row)           -> the new row's id (throws when it cannot be written)
//   finish(id, patch)    -> finishes the row
const clean = (v) => String(v == null ? "" : v).trim();
export const MAX_PER_HOUR = 40;
export const MAX_TEAM_HOUR = 150;
export const OWN_LINK_ONLY = new Set(["sidney", "kasper"]);
const NOTHING = " Nothing was saved.";

const norm = (v) => clean(v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
// Seen 2026-12-22: refused on the shared link, Claude ran the same change through the person's other SyncMate connection,
// which logs it under that connection's name.
export const SAME_LINK = " Do not run this change through another SyncMate connection: it would be logged under that connection's name. Stop and ask the person.";
const isBot = (name) => /\bbot$/.test(norm(name));

// The one person this call is by. typed is the name given on the shared team link; a personal link names itself.
export function matchPerson({ member, teamLink, typed, members, bots = false }) {
  const active = (Array.isArray(members) ? members : []).filter((m) => m && m.active === true && clean(m.name));
  const asked = norm(teamLink ? typed : member);
  if (!asked) return { error: "Tell me your first name first, so the log shows who made this change." };
  const exact = active.filter((m) => norm(m.name) === asked);
  const hits = exact.length ? exact : active.filter((m) => norm(m.name).startsWith(asked + " "));
  if (teamLink && OWN_LINK_ONLY.has(asked.split(" ")[0])) return { error: `${clean(typed)} has a personal SyncMate link, so changes in that name only work from that link. If you are someone else, give your own first name.` + SAME_LINK };
  if (hits.length > 1 && teamLink) return { error: `More than one person on the team is called ${clean(typed)}. Give the full name.` + SAME_LINK };
  if (hits.length !== 1 && teamLink) return { error: `"${clean(typed)}" is not on SyncView's active team list, so I can't log who made this change. Give your name as SyncView shows it.` + SAME_LINK };
  const name = hits.length === 1 ? clean(hits[0].name) : clean(member);
  if (!bots && isBot(name)) return { error: "Bots cannot change the calendar." };
  return { name, id: hits.length === 1 ? clean(hits[0].id) || null : null };
}

// At the preview already: why this person may not save, or "".
export async function personProblem(deps) {
  const who = deps.log ? await deps.log.person() : null;
  return who && who.error ? who.error + NOTHING : "";
}

// Before the first write: who, the limits, and the log row. Returns { error } (nothing may be saved) or { id, person }.
export async function openChange(deps, { action, client, lines, undo }) {
  const log = deps.log;
  if (!log) return { error: "The change log is not set up." + NOTHING };
  const who = await log.person();
  if (who.error) return { error: who.error + NOTHING };
  try {
    const recent = await log.recent(new Date(Date.now() - 3600000).toISOString());
    const mine = recent.filter((r) => clean(r.person) === who.name).length;
    if (mine >= MAX_PER_HOUR) return { error: `${who.name} already made ${mine} saves in the last hour, which is the limit. Try again later, or make the change in SyncView.` + NOTHING };
    if (recent.length >= MAX_TEAM_HOUR) return { error: `The team already made ${recent.length} saves through SyncMate in the last hour, which is the limit. Try again later, or make the change in SyncView.` + NOTHING };
    const id = await log.begin({ person: who.name, team_member_id: who.id || null, action, client, lines, undo: undo || null });
    if (!id) throw new Error("no row");
    return { id, person: who.name };
  } catch (_e) {
    return { error: "The change log could not be written, so I did not make the change. Try again in a minute." + NOTHING };
  }
}

// A write that did not report saved may still have landed (a timeout, a server error, a read back that failed), so its old
// value stays in the undo. Only a clear refusal (a 4xx answer or a conflict) surely changed nothing.
export const maybeLanded = (r) => (r && r.json && r.json.native_committed === true) || !(r && ((r.status >= 400 && r.status < 500 && r.status !== 408) || (r.json && r.json.conflict)));
const UNSURE = " Not every part was confirmed as saved, so check in the preview what each one reads now, and leave out what never changed.";

// After the writes. A failure here never changes the answer: the started row already holds the planned undo.
export async function closeChange(deps, id, { saved, of, results, undo }) {
  try { await deps.log.finish(id, { state: saved === of ? "saved" : saved > 0 ? "partly" : "failed", results: results || null, undo: undo || null }); } catch (_e) { /* the started row stays */ }
}

// What the answer of a saving action adds.
export const undoAnswer = (action, undo, id, unsure = false) => ({
  change_id: id,
  ...(undo ? { undo: { action, args: undo, how: `To put it back, call ${action} with these args (preview first, then confirm). It also works later: change_history with id "${id}".${unsure ? UNSURE : ""}` } } : {}),
});

const MAX_LIST = 50;
export async function changeHistory(deps, args) {
  const a = args && typeof args === "object" ? args : {};
  if (!(await deps.allowed())) return "Not allowed: this link is not active, or the shared team link was used without a first name (who). Nothing was read.";
  const id = clean(a.id);
  if (id) {
    const r = /^[0-9a-f-]{36}$/i.test(id) ? await deps.one(id) : null;
    if (!r) return `No change with id "${id.slice(0, 40)}".`;
    return JSON.stringify({ id: r.id, when: r.created_at, by: r.person, through: r.link_name, action: r.action, client: r.client, state: r.state, changes: r.lines, results: r.results || undefined,
      undo: r.undo ? { action: r.action, args: r.undo, how: `To put it back, call ${r.action} with these args: preview first, show the person, then confirm. If someone changed it again since, the preview shows what it reads now.${r.state === "saved" ? "" : UNSURE}` } : null,
      ...(r.state === "started" ? { note: "This save was started but its end was never logged. Check in SyncView whether it landed." } : {}) }, null, 1);
  }
  let slug = "";
  if (clean(a.client)) {
    const found = await deps.findClient(clean(a.client));
    if (!found.plan) return `Which client? ${found.choices && found.choices.length ? "Options: " + found.choices.join(", ") : "No match."}`;
    slug = found.plan.client_slug;
  }
  const days = Math.max(1, Math.min(90, Number(a.days) || 7));
  const rows = await deps.list({ client: slug, since: new Date(Date.now() - days * 86400000).toISOString() });
  const by = norm(a.person);
  const hit = (rows || []).filter((r) => !by || norm(r.person) === by || norm(r.person).startsWith(by + " "));
  const limit = Math.max(1, Math.min(MAX_LIST, Number(a.limit) || 20));
  const items = hit.slice(0, limit).map((r) => ({ id: r.id, when: r.created_at, by: r.person, action: r.action, client: r.client, state: r.state, can_undo: !!r.undo,
    changes: (Array.isArray(r.lines) ? r.lines : []).slice(0, 5).map((l) => (String(l).length > 200 ? String(l).slice(0, 200) + "..." : String(l))) }));
  return JSON.stringify({ days, total: hit.length, shown: items.length, items, next: items.length ? "For the full change and its undo, call change_history with its id." : "No changes made through SyncMate in that time." }, null, 1);
}
