// Who may use the Frame.io studio actions (frame_plan, frame_upload, frame_version, frame_finish, frame_comment,
// frame_upload_test) besides the filming plan user list (Sidney's and Kasper's own links).
//
// Access is data, like the Advisor: hf_team_members.frame_access = true on the person's row.
//   - a personal link: its own row (found by the link's key) must be flagged;
//   - the shared Team link: the first name the person gives in "who" must match a flagged row.
// The Team row itself never qualifies, and the Team link with no name is refused. A missing column, a failed
// read, an inactive row or anything that is not a real boolean true means no.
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

// The row that was found, as read from hf_team_members ({ name, active, frame_access }).
// lookup is what frameAccessLookup returned: a name lookup must match the row's own name exactly (ignoring case).
export function frameAccessAllowed(row, lookup) {
  if (!row || !lookup) return false;
  if (row.active !== true || row.frame_access !== true) return false;
  const name = typeof row.name === "string" ? row.name.trim() : "";
  if (!name || name === TEAM_NAME) return false;
  if (lookup.column === "name" && name.toLowerCase() !== lookup.value.toLowerCase()) return false;
  return true;
}
