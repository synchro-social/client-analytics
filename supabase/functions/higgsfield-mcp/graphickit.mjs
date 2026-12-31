// studio_action "graphic_kit" / "graphic_kit_save" / "graphic_kit_history" / "graphic_kit_undo": a client's graphic kit
// (fonts, colours, title spec, photo sources, title rules) with a full version history (AI editor lane, 9 Dec 2026).
// graphic_kits holds the kit that is live now; graphic_kit_versions holds every save. A save is live at once (no review) and
// can always be undone: undo saves an old version again as the newest, so history only ever grows.
// Plain JavaScript with no Deno parts, so a unit test can run it. Every action answers an object; studioaction.mjs
// stringifies it. deps (index.ts passes the database):
//   current(slug) -> { kit, updated_at, updated_by } | null          (graphic_kits)
//   latest(slug) -> { version } | null
//   versions(slug, limit) -> rows newest first, without the kit body: { version, note, made_by, created_at, size }
//   version(slug, n) -> { version, kit, note, made_by, created_at } | null
//   insertVersion(row) -> { ok: true } | { conflict: true }          (conflict = that version number was taken meanwhile)
//   setCurrent(slug, kit, madeBy)                                    (upsert graphic_kits)
//   Any dep may return { missing: true } or throw { missing: true } when the tables are not set up yet.
export const MAX_KIT_CHARS = 100000;
import { clientSlug } from "./clientslug.mjs";
const clean = (v) => String(v == null ? "" : v).trim();
const NOT_ON = { ok: false, error: "Graphic kit versions are not switched on yet (the version table has not been set up). Nothing was saved." };
const NO_NAME = { ok: false, error: "Tell me your first name first, so the history says who changed the kit. Then I'll do it. (Nothing was saved: pass it as made_by and call this again.)" };

export function slugOf(args) {
  const s = clean(args && args.client_slug).toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{0,80}$/.test(s) ? s : "";
}
const NEED_SLUG = { ok: false, error: "Give client_slug (the client's short name as the database spells it, letters, digits, dashes)." };
const missing = (r) => !!r && typeof r === "object" && r.missing === true;

function kitFrom(args) {
  let k = args && args.kit;
  if (typeof k === "string" && k.trim().startsWith("{")) { try { k = JSON.parse(k); } catch { return { error: "kit is not valid JSON text." }; } }
  if (!k || typeof k !== "object" || Array.isArray(k)) return { error: "Give kit as one JSON object (the whole kit, not a piece of it: a save replaces the kit)." };
  if (!Object.keys(k).length) return { error: "The kit is empty. A save replaces the whole kit, so an empty one would wipe it. Give the whole kit." };
  const size = JSON.stringify(k).length;
  if (size > MAX_KIT_CHARS) return { error: `The kit is ${size} characters; the limit is ${MAX_KIT_CHARS}.` };
  return { kit: k };
}
const madeBy = (a) => clean(a && (a.made_by || a.who)).slice(0, 80);

async function guard(fn) {
  try { return await fn(); } catch (e) {
    if (e && e.missing) return NOT_ON;
    return { ok: false, error: String((e && e.message) || e).slice(0, 300) };
  }
}

export function graphicKit(deps, args) {
  return guard(async () => {
    const found = await clientSlug(deps, args);
    if (found.error) return { ok: false, error: found.error };
    const slug = found.slug;
    if (!slug) return NEED_SLUG;
    const want = args && args.version != null && clean(args.version) !== "" ? Number(args.version) : null;
    if (want !== null) {
      if (!Number.isInteger(want) || want < 1) return { ok: false, error: "version must be a whole number from 1 (leave it out for the current kit)." };
      const v = await deps.version(slug, want);
      if (missing(v)) return NOT_ON;
      if (!v) return { ok: false, error: `No version ${want} for this client. Use graphic_kit_history to see the versions.` };
      return { ok: true, client_slug: slug, version: v.version, kit: v.kit, note: v.note || null, made_by: v.made_by || null, saved_at: v.created_at };
    }
    const cur = await deps.current(slug);
    if (missing(cur)) return NOT_ON;
    const latest = await deps.latest(slug);
    if (missing(latest)) return NOT_ON;
    if (!cur) return { ok: true, client_slug: slug, kit: null, version: null, message: "This client has no kit yet. Build one and save it with graphic_kit_save." };
    return { ok: true, client_slug: slug, version: latest ? latest.version : 0, kit: cur.kit, saved_at: cur.updated_at || null, made_by: cur.updated_by || null };
  });
}

// Writes the kit as the next version number, then makes it the live kit. Two saves at once: the unique number makes the
// second one retry with the next number instead of overwriting.
async function writeNewVersion(deps, slug, kit, note, who) {
  for (let i = 0; i < 4; i++) {
    const latest = await deps.latest(slug);
    if (missing(latest)) return NOT_ON;
    let n = latest ? latest.version : 0;
    if (!latest) {
      // A kit that exists but has no versions yet (made before versions): keep it as version 1 first.
      const cur = await deps.current(slug);
      if (missing(cur)) return NOT_ON;
      if (cur && cur.kit && Object.keys(cur.kit).length) {
        const r = await deps.insertVersion({ client_slug: slug, version: 1, kit: cur.kit, note: "First version (kit as it was before versions)", made_by: cur.updated_by || null });
        if (missing(r)) return NOT_ON;
        n = 1;
      }
    }
    const next = n + 1;
    const r = await deps.insertVersion({ client_slug: slug, version: next, kit, note: note || null, made_by: who });
    if (missing(r)) return NOT_ON;
    if (r && r.conflict) continue;
    const s = await deps.setCurrent(slug, kit, who);
    if (missing(s)) return NOT_ON;
    return { ok: true, version: next };
  }
  return { ok: false, error: "Someone else saved this kit at the same moment. Nothing was lost; call it again." };
}

export function graphicKitSave(deps, args) {
  return guard(async () => {
    const found = await clientSlug(deps, args);
    if (found.error) return { ok: false, error: found.error };
    const slug = found.slug;
    if (!slug) return NEED_SLUG;
    const who = madeBy(args);
    if (!who) return NO_NAME;
    const k = kitFrom(args);
    if (k.error) return { ok: false, error: k.error };
    const note = clean(args.note).slice(0, 500);
    const r = await writeNewVersion(deps, slug, k.kit, note, who);
    if (!r.ok) return r;
    return { ok: true, client_slug: slug, version: r.version, message: `Saved as version ${r.version}. It is live now. To go back: graphic_kit_undo with to_version set to the version you want.` };
  });
}

export function graphicKitHistory(deps, args) {
  return guard(async () => {
    const found = await clientSlug(deps, args);
    if (found.error) return { ok: false, error: found.error };
    const slug = found.slug;
    if (!slug) return NEED_SLUG;
    const limit = Math.min(Math.max(parseInt(args && args.limit, 10) || 20, 1), 100);
    const rows = await deps.versions(slug, limit);
    if (missing(rows)) return NOT_ON;
    if (!rows.length) return { ok: true, client_slug: slug, versions: [], message: "No versions yet for this client." };
    return { ok: true, client_slug: slug, current_version: rows[0].version, shown: rows.length, versions: rows.map((r) => ({ version: r.version, saved_at: r.created_at, made_by: r.made_by || null, note: r.note || null, size_chars: r.size ?? null })) };
  });
}

export function graphicKitUndo(deps, args) {
  return guard(async () => {
    const found = await clientSlug(deps, args);
    if (found.error) return { ok: false, error: found.error };
    const slug = found.slug;
    if (!slug) return NEED_SLUG;
    const who = madeBy(args);
    if (!who) return NO_NAME;
    const to = Number(args && args.to_version);
    if (!Number.isInteger(to) || to < 1) return { ok: false, error: "Give to_version: the version number to bring back (see graphic_kit_history)." };
    const old = await deps.version(slug, to);
    if (missing(old)) return NOT_ON;
    if (!old) return { ok: false, error: `No version ${to} for this client. Use graphic_kit_history to see the versions.` };
    const note = clean(args.note).slice(0, 400);
    const r = await writeNewVersion(deps, slug, old.kit, `Undo: back to version ${to}${note ? ". " + note : ""}`, who);
    if (!r.ok) return r;
    return { ok: true, client_slug: slug, restored_version: to, version: r.version, message: `Version ${to} is live again, saved as version ${r.version}. Nothing was deleted; every version is still in the history.` };
  });
}
