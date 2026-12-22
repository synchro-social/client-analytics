// Looks that learn by themselves. The video studio sends `look` with frame_upload (only the lines
// that differ from the client's saved look). Nothing changes then: a line becomes part of the usual
// look only when the newest two APPROVED videos (two different cards) both have the same value.
// Never lists, never the rule lines, never over a value a person changed since. Every automatic
// change keeps the old value and can be undone (studio_action look_learned).
// Pure parts plus three flows; index.ts passes the reads and writes in as deps:
//   profile(client)          -> { slug, name, settings } | { error }
//   load(slug) / save(slug, state)
//   approved(slug, cardIds)  -> ids of the cards Kasper or the client approved
//   file(client, settings, author) -> true when the look was saved and read back

const NEVER = /^\s*(never|approved|safe_zone|skin|voice|framing[ _]face)/i;
const KEEP = 200;
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v) => (typeof v === "string" ? v.trim().slice(0, 120) : "");
const single = (v) => (typeof v === "number" && Number.isFinite(v)) || typeof v === "boolean" || (typeof v === "string" && v.length <= 200);
const same = (a, b) => (a === undefined ? b === undefined || b === null : a === b);
const empty = () => ({ entries: {}, applied: [], refused: {} });
const fill = (s) => ({ ...empty(), ...(isObj(s) ? s : {}) });

// The saved look's settings as one line per setting, also when a part was saved nested (as the studio reads it).
export function asLines(settings) {
  const nested = {}, lines = {};
  const walk = (v, path) => {
    if (isObj(v)) for (const [k, x] of Object.entries(v)) walk(x, [...path, k]);
    else if (path.length) nested[path.join(" ")] = v;
  };
  for (const [k, v] of Object.entries(isObj(settings) ? settings : {})) {
    if (/[ .]/.test(k.trim())) lines[k] = v;
    else walk({ [k]: v }, []);
  }
  return { ...nested, ...lines };
}

export function parseLooks(raw) {
  let v = raw;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch (_e) { return []; } }
  return (Array.isArray(v) ? v : [v]).filter((x) => isObj(x) && isObj(x.settings)).slice(0, 60).map((x) => {
    const settings = {};
    for (const [k, val] of Object.entries(x.settings)) if (single(val) && !NEVER.test(k) && k.length <= 80 && k !== "__proto__") settings[k] = val;
    return { settings, video: text(x.video), card: text(x.card), who: isObj(x.who) ? x.who : {}, count: x.count !== false };
  });
}

// The same card delivered again replaces its lines. `base` is the usual value at delivery.
export function recordLooks(state, looks, current, nowIso, by) {
  const next = fill(state);
  const entries = { ...next.entries };
  for (const l of looks) {
    if (!l.card && !l.video) continue;
    const key = l.card || `no-card:${l.video}:${nowIso}`;
    const base = {};
    for (const k of Object.keys(current || {})) if (single(current[k]) && !NEVER.test(k)) base[k] = current[k];
    delete entries[key];
    entries[key] = { ...l, count: l.count && !!l.card, base, at: nowIso, by: text(by) };
  }
  next.entries = Object.fromEntries(Object.entries(entries).sort((a, b) => a[1].at.localeCompare(b[1].at)).slice(-KEEP));
  return next;
}

export function decideLooks(state, current, approved) {
  const s = fill(state);
  const done = Object.values(s.entries).filter((e) => e.count && e.card && approved.has(e.card)).sort((a, b) => b.at.localeCompare(a.at));
  if (done.length < 2) return [];
  const [a, b] = done;
  const out = [];
  for (const [line, value] of Object.entries(a.settings)) {
    if (b.settings[line] !== value) continue;
    const now = (current || {})[line];
    if (same(now, value)) continue;
    // A person (or anything else) changed this line since these videos went out: theirs wins.
    if (!same(a.base[line], now) || !same(b.base[line], now)) continue;
    if ((s.refused[line] || []).includes(value)) continue;
    out.push({ line, from: now === undefined ? null : now, to: value, cards: [a.card, b.card], videos: [a.video, b.video].filter(Boolean), asked: [a.who[line], b.who[line]].map(text).filter(Boolean) });
  }
  return out;
}

export async function learnLooks(deps, client) {
  const p = await deps.profile(client);
  if (!p || p.error || !p.settings) return [];
  const state = fill(await deps.load(p.slug));
  const ids = Object.values(state.entries).filter((e) => e.count && e.card).map((e) => e.card);
  if (ids.length < 2) return [];
  const changes = decideLooks(state, p.settings, await deps.approved(p.slug, ids));
  if (!changes.length) return [];
  const videos = [...new Set(changes.flatMap((c) => c.videos))].join(", ");
  const settings = Object.fromEntries(changes.map((c) => [c.line, c.to]));
  // The undo record is kept BEFORE the look changes, so a failed write can never leave a change nobody can undo.
  const at = new Date().toISOString();
  const made = changes.map((c, i) => ({ id: `${Date.parse(at).toString(36)}-${i + 1}`, ...c, at, automatic: true, undone: false, confirmed: false }));
  const lines = new Set(changes.map((c) => c.line));
  state.applied = [...state.applied.filter((x) => x.confirmed !== false || !lines.has(x.line)), ...made].slice(-KEEP);
  await deps.save(p.slug, state);
  if (!(await deps.file(client, settings, `automatic (approved ${videos || "videos"})`))) return [];
  for (const m of made) m.confirmed = true;
  await deps.save(p.slug, state);
  return changes;
}

export async function noteLooks(deps, client, raw, by) {
  const looks = parseLooks(raw);
  if (!looks.length) return "";
  const p = await deps.profile(client);
  if (!p || p.error) return "Look not noted: the client's saved look could not be read. The upload is not affected.";
  if (!p.settings) return "Look not noted: this client has no saved video look yet.";
  await deps.save(p.slug, recordLooks(await deps.load(p.slug), looks, p.settings, new Date().toISOString(), by));
  await learnLooks(deps, client);
  return "Look noted. It becomes the usual look only if two approved videos share it.";
}

export async function lookLearned(deps, args, by) {
  const a = isObj(args) ? args : {};
  const client = text(a.client);
  if (!client) return "Give client: the client's name.";
  const p = await deps.profile(client);
  if (!p || p.error) return p?.error || "Could not read that client's saved look.";
  const state = fill(await deps.load(p.slug));
  const id = text(a.undo);
  if (!id) {
    const waiting = Object.values(state.entries).map(({ base: _b, ...e }) => e).slice(-10);
    return JSON.stringify({ client: p.name, learned: state.applied.slice(-20), recent_videos: waiting, undo: "call again with undo: the id" }, null, 2);
  }
  const c = state.applied.find((x) => x.id === id && !x.undone);
  if (!c) return "Nothing to undo with that id.";
  if (!same((p.settings || {})[c.line], c.to)) return `Not undone: "${c.line}" was changed again since, so the newer value stays.`;
  if (!(await deps.file(client, { [c.line]: c.from }, `${text(by) || "the team"} (undo of an automatic change)`))) return "Could not confirm the undo. Try again in a minute.";
  c.undone = true;
  state.refused[c.line] = [...(state.refused[c.line] || []), c.to];
  await deps.save(p.slug, state);
  return `Undone: ${p.name}'s "${c.line}" is back to ${c.from === null ? "not set" : JSON.stringify(c.from)}. It will not be learned again.`;
}
