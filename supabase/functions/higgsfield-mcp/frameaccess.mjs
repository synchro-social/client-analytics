// Who may use the Frame.io studio actions (frame_plan, frame_upload, frame_version, frame_finish, frame_comment,
// frame_upload_test): every active team member, besides the filming plan user list.
//
//   - a personal link: its own row (found by the link's key) must be active;
//   - the shared Team link: the person gives a real first name in "who" (letters); no row is needed.
// The Team row itself never qualifies, "Team" as a name never qualifies, and the Team link with no name is refused.
// An inactive row, a failed read or no key means no. The old hf_team_members.frame_access column is kept but unused.
// Who did it is still recorded in the activity log (member plus who).
//
// Plain JavaScript with no Deno parts, so a unit test can run it (index.ts imports it).

import { TEAM_NAME, cleanWho } from "./who.mjs";

// What to look the row up by: the link's own key on a personal link, the given first name on the Team link.
// null when there is nothing to look up (a Team link call without a name, or no key).
export function frameAccessLookup(member, who, pass) {
  if (member === TEAM_NAME) {
    const name = cleanWho(who);
    return /\p{L}/u.test(name) ? { column: "name", value: name } : null;
  }
  return typeof pass === "string" && /^[0-9a-f]{16,64}$/i.test(pass) ? { column: "token", value: pass } : null;
}

// row is the personal link's row as read from hf_team_members ({ name, active }); a name lookup (Team link) needs no row.
// lookup is what frameAccessLookup returned.
export function frameAccessAllowed(row, lookup) {
  if (!lookup) return false;
  if (lookup.column === "name") return lookup.value.trim().toLowerCase() !== TEAM_NAME.toLowerCase();
  if (!row || row.active !== true) return false;
  const name = typeof row.name === "string" ? row.name.trim() : "";
  return !!name && name !== TEAM_NAME;
}
