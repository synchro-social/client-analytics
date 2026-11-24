// Forgiving inputs for the two saves chats most often get the shape of wrong:
// studio_profile_save (profile sent as JSON text, in a code fence, or under another
// name) and brain_change (what_changed sent as change, text, note and so on).
// Pure function: takes the tool name and its arguments, returns the arguments to use.
// Only fills a field that is missing or the wrong type; never overrides a good one.

const clean = (v) => String(v == null ? "" : v).trim();
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

export function parseJsonObject(raw, depth = 0) {
  if (isObj(raw)) return raw;
  if (typeof raw !== "string" || depth > 2) return null;
  const t = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  // JSON text, or JSON text that was encoded again (a quoted string holding the object).
  if (!t.startsWith("{") && !t.startsWith('"')) return null;
  try { const v = JSON.parse(t); return isObj(v) ? v : typeof v === "string" ? parseJsonObject(v, depth + 1) : null; } catch { return null; }
}

// Names a chat may use for the change text, best guess first. "summary" is last: it is the log line every call carries.
export const CHANGE_ALIASES = ["change", "text", "what", "note", "fact", "content", "update", "summary"];
export const PROFILE_ALIASES = ["data", "json", "video_profile", "profile_json"];

export function forgiveArgs(name, args) {
  const a = isObj(args) ? args : {};
  if (name === "studio_profile_save") {
    if (isObj(a.profile)) return a;
    let p = parseJsonObject(a.profile);
    if (!p) for (const k of PROFILE_ALIASES) { p = parseJsonObject(a[k]); if (p) break; }
    return p ? { ...a, profile: p } : a;
  }
  if (name === "brain_change") {
    if (clean(a.what_changed)) return a;
    for (const k of CHANGE_ALIASES) if (clean(a[k])) return { ...a, what_changed: clean(a[k]) };
  }
  return a;
}
