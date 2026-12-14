// Who a calendar write is saved as (studio_action calendar_move, calendar_caption, calendar_placeholder,
// calendar_day_label, calendar_trial_only). Today every member writes with the SMM role key under their own SyncMate
// name. A member listed in fp_settings key calendar_admin_members (a JSON object: SyncMate member name -> roster name)
// writes with the admin role key under that roster name instead. The mapping lives only in the database.
// The member comes from the authenticated link, never from anything the caller types, and the team link never maps.
// A missing, unreadable or malformed setting, or a missing admin key, gives today's identity.

export function writerIdentity({ member, teamLink, setting, smmKey, adminKey }) {
  const dflt = { key: smmKey, role: "smm", rosterName: null };
  try {
    const name = String(member || "").trim();
    if (teamLink || !name || !adminKey) return dflt;
    let map = setting;
    if (typeof map === "string") map = JSON.parse(map);
    if (!map || typeof map !== "object" || Array.isArray(map)) return dflt;
    if (!Object.prototype.hasOwnProperty.call(map, name)) return dflt;
    const roster = typeof map[name] === "string" ? map[name].trim() : "";
    if (!roster) return dflt;
    return { key: adminKey, role: "admin", rosterName: roster };
  } catch (_e) {
    return dflt;
  }
}
