// Automatic saving, piece 3: which clients had work in the last day but no save. Used by studio_action save_gaps and by the
// daily connector check. Plain JavaScript with no Deno parts, so a unit test can run it.
// rows: hf_activity rows { member_name, who, tool, summary, ok, client } for the period.
import { placeOfRow, PLACES } from "./savenudge.mjs";
import { isDailyCheck } from "./checkins.mjs";

// "Some Client older notes" (a read of the older notes file) is the same client as "Some Client".
const norm = (s) => String(s == null ? "" : s).toLowerCase().replace(/\s+older notes\s*$/, "").replace(/[^a-z0-9]/g, "");
// A bot (the review bot, the trial bots) reviews and queues work; it has no lasting facts to save, so its calls are not "work".
const isBot = (r) => /\bbot\b/i.test(String((r && (r.who || r.member_name)) || ""));
const actionOf = (r) => { const m = /^\[([a-z0-9_]+)\]/.exec(String((r && r.summary) || "")); return m ? m[1] : ""; };
// Work on a client: a call that went through, names the client, and is not a Vault call, a check-in, a save or a
// client project's scheduled daily check (it only looks).
const isActivity = (r) => !!r && r.ok === true && r.tool !== "look_alert" && !isBot(r) && !!norm(r.client) && !placeOfRow(r)
  && !isDailyCheck(r.summary)
  && !(r.tool === "studio_action" && /^(vault_|checkin)/.test(actionOf(r)));
// Video work that a video profile save should follow: tweak notes and Frame.io actions.
const isVideoWork = (r) => isActivity(r) && r.tool === "studio_action" && (actionOf(r) === "review_notes" || /^frame_/.test(actionOf(r)));

// skip: client names to leave out (the test client, supervisor test runs).
export function saveGaps(rows, skip = []) {
  const skipped = new Set((Array.isArray(skip) ? skip : []).map(norm).filter(Boolean));
  const by = new Map();
  for (const r of Array.isArray(rows) ? rows : []) {
    const k = norm(r && r.client);
    if (!k || skipped.has(k)) continue;
    const c = by.get(k) || { client: String(r.client).replace(/\s+older notes\s*$/i, "").trim(), people: new Set(), calls: 0, video: false, saved: new Set() };
    const person = String(r.who || r.member_name || "").trim();
    if (isActivity(r)) { c.calls++; if (person) c.people.add(person); if (isVideoWork(r)) c.video = true; }
    const p = placeOfRow(r);
    if (p) c.saved.add(p);
    by.set(k, c);
  }
  const active = [...by.values()].filter((c) => c.calls > 0);
  const view = (c) => ({ client: c.client, calls: c.calls, people: [...c.people].sort(), saved: PLACES.filter((p) => c.saved.has(p.id)).map((p) => p.short) });
  // Looks that refused a save or are getting big: the daily check must act on these the same day.
  const trouble = (Array.isArray(rows) ? rows : [])
    .filter((r) => r && ((r.tool === "look_alert") || (r.tool === "studio_profile_save" && r.ok === false)))
    .filter((r) => !skipped.has(norm(r.client)))
    .map((r) => ({ client: String(r.client || ""), who: String(r.who || r.member_name || ""), what: r.tool === "look_alert" ? String(r.summary || "") : "a look save was refused or not confirmed" }));
  return {
    look_trouble: trouble,
    clients_with_work: active.length,
    no_save: active.filter((c) => c.saved.size === 0).map(view),
    video_work_no_profile_save: active.filter((c) => c.video && !c.saved.has("profile")).map(view),
  };
}
