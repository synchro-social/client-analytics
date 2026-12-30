// The slug a client's graphic kit or pizarra board is stored under, from whatever the caller typed. Those tables
// often spell it "first-last" while people, and SyncView's roster, write "First Last" or "firstlast".
//   deps.stored() -> [slug]                          the slugs already saved under (optional)
//   deps.roster() -> [{ slug, display_name }]        SyncView's clients (optional)
const squash = (v) => String(v == null ? "" : v).normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g, "");
const SAFE = /^[a-z0-9][a-z0-9_-]{0,80}$/;

export async function clientSlug(deps, args) {
  const typed = String((args && (args.client_slug || args.client)) || "").trim();
  const low = typed.toLowerCase();
  const asTyped = SAFE.test(low) ? low : "";
  if (!squash(typed) || /[\\/]|\.\./.test(typed)) return { slug: asTyped };
  let stored = [], roster = [];
  try { stored = deps.stored ? await deps.stored() : []; } catch { return { slug: asTyped }; }
  if (stored.includes(low)) return { slug: low };
  const like = (names) => stored.filter((s) => names.some((n) => squash(n) && squash(s) === squash(n)));
  let hits = like([typed]);
  let row;
  if (!hits.length) {
    try { roster = deps.roster ? await deps.roster() : []; } catch { roster = []; }
    row = roster.find((c) => squash(c.slug) === squash(typed) || squash(c.display_name) === squash(typed));
    if (row) hits = like([row.slug, row.display_name]);
  }
  if (hits.length === 1) return { slug: hits[0] };
  if (hits.length > 1) return { slug: "", error: `More than one saved spelling fits "${typed.slice(0, 60)}": ${hits.join(", ")}. Call this again with one of them as client_slug. Nothing was changed.` };
  // Nothing saved yet: keep what was typed, or the roster's slug for a full name.
  return { slug: asTyped || (row && SAFE.test(row.slug) ? row.slug : "") };
}
