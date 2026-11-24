// studio_action "sound_bank": the team's Sound Bank (a Google Sheet shared by link: tabs
// Film Score, Viral Songs, SFX), searchable by feel, type, who it suits and so on. Read only.
// The sheet is read as CSV through Google's public "anyone with the link" view, so no
// Google key is held here. Plain JavaScript with no Deno parts, so a unit test can run it.
//   deps.csv(tab) -> the tab as CSV text, or throws

export const SOUND_BANK_SHEET = "1Cjf3MFhsB2DZJEm9WKW7e1LZFCOcb2d28n8z8Te4r2M";
export const TABS = { film_score: "Film Score", viral_songs: "Viral Songs", sfx: "SFX" };
export const DEFAULT_LIMIT = 40, MAX_LIMIT = 100;

const clean = (v) => String(v == null ? "" : v).trim();
const norm = (s) => clean(s).toLowerCase().replace(/[^a-z0-9&]+/g, " ").trim();

// A small CSV reader: quoted fields, doubled quotes, commas and newlines inside quotes.
export function parseCsv(text) {
  const rows = [];
  let row = [], field = "", q = false;
  const s = String(text || "").replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else q = false; } else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((x) => clean(x))) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => clean(x))) rows.push(row);
  return rows;
}

export function csvUrl(tab, sheet = SOUND_BANK_SHEET) {
  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheet)}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tab)}`;
}

export async function soundBank(deps, args) {
  const a = args && typeof args === "object" ? args : {};
  const key = norm(a.tab || "film score").replace(/ /g, "_");
  if (!Object.prototype.hasOwnProperty.call(TABS, key)) return `Give tab as one of: ${Object.keys(TABS).join(", ")} (default film_score).`;
  let text;
  try { text = await deps.csv(TABS[key]); } catch (e) { return `Could not read the Sound Bank: ${clean(e && e.message) || "no answer"}. Open it in Google Sheets instead.`; }
  const rows = parseCsv(text);
  if (rows.length < 2) return `The Sound Bank's ${TABS[key]} tab came back empty. Open it in Google Sheets instead.`;
  const header = rows[0].map(clean);
  const col = (name) => header.findIndex((h) => norm(h) === norm(name));
  const items = rows.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h, clean(r[i])]).filter(([h, v]) => h && v && v !== "▶ Open folder")));
  // Filters: any header name works as an argument (feel, type, best_for, energy, vibe, ...); the match is "contains".
  const filters = [];
  for (const [k, v] of Object.entries(a)) {
    if (["tab", "find", "limit", "offset"].includes(k) || clean(v) === "") continue;
    const i = col(k.replace(/_/g, " "));
    if (i < 0) return `The ${TABS[key]} tab has no "${k}" column. Columns: ${header.filter(Boolean).join(", ")}.`;
    filters.push([header[i], norm(v)]);
  }
  const find = norm(a.find);
  const hit = (it) => filters.every(([h, w]) => {
    // "Feel" also matches "Also feels", "Best for" also "Also good for": the tag in either column fits.
    const alt = h === "Feel" ? it["Also feels"] : h === "Best for" ? it["Also good for"] : "";
    return norm(it[h]).includes(w) || norm(alt).includes(w);
  }) && (!find || norm(Object.values(it).join(" ")).includes(find));
  const all = items.filter(hit);
  const limit = Math.min(MAX_LIMIT, Math.max(1, Math.floor(Number(a.limit)) || DEFAULT_LIMIT));
  const offset = Math.max(0, Math.floor(Number(a.offset)) || 0);
  const page = all.slice(offset, offset + limit);
  const note = [
    `Rows are in the sheet's own order. Use the name to find the folder in the Film Score Packs folder in Drive; the sheet's ▶ Open folder links are not readable here.`,
    offset + limit < all.length ? `More: ask again with offset ${offset + limit}.` : "That is the whole result.",
    "Narrow with feel, type, best_for, energy, vibe (any column name) or find (any word). Keys: every sound comes in 12 keys; use the same key for every layer.",
  ];
  return `${TABS[key]}: ${all.length} of ${items.length} sounds match${filters.length || find ? " your filters" : ""}${all.length > page.length ? `, showing ${page.length}` : ""}.\n${JSON.stringify({ tab: TABS[key], columns: header.filter(Boolean), sounds: page, notes: note }, null, 1)}`;
}
