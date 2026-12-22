// What client_brain sends, as pure text building (no network), shared with the
// unit test and the size measurement. By default: the whole brain (brief and
// every written fact in full) when it fits the budget; when it does not, the
// longest facts are shortened to their first paragraph, one by one, until the
// rest fits in full, then the named list of facts that still did not fit. With
// a topic: the facts it names, in full; when no heading or id holds it, the
// paragraphs whose text does. Whatever does not fit is named, never silently cut.
// Saves the team made that nobody filed yet come under their own heading.
//
// The facts come only from the fixed file list in clientinfo.ts (focus,
// brief, identity, voice, editing, relationship, audience). focus.md (what the
// content is focused on right now) is part of the head: always sent whole,
// before the brief, never left out. history.md holds old
// notes; it is served only on the topic "history", like call-notes.md and
// editor-spec.md (the side files, sideFileView below: each its own answer,
// outside the 60,000 cut, never in the overview). dreams.md (what the brain dreamt:
// our read of the client, not facts) is sent whole after the brief, under its
// "Dreamt by the brain" heading, and on the topic "dreams".

import { parseBrief } from "../brain/parse.mjs";
import { uncheckedMoneyOrSecret } from "./profile.mjs";

export const BRAIN_MAX_CHARS = 60_000;
// A first paragraph longer than this is shortened too (rare; keeps one huge
// opening paragraph from crowding out the rest).
export const FIRST_PARAGRAPH_MAX = 1_500;
export const BRAIN_FILE_NAMES = ["focus", "brief", "identity", "voice", "editing", "relationship", "audience"];

const ASK = "call client_brain again with topic set to its fact id (or a heading word such as \"Caption style\", or a file name such as editing)";

function norm(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

// The first paragraph: the body up to its first blank line, capped.
export function firstParagraph(body) {
  const text = String(body || "").trim();
  const paras = text.split(/\n[ \t]*\n/);
  // A paragraph ending in ":" introduces what follows, so the next one comes along.
  let n = 1;
  while (n < paras.length && /:\**\s*$/.test(paras[n - 1])) n++;
  const first = paras.slice(0, n).join("\n\n").trim();
  const cut = first.length > FIRST_PARAGRAPH_MAX ? first.slice(0, FIRST_PARAGRAPH_MAX).replace(/\s+\S*$/, "") + " …" : first;
  return { text: cut, more: n < paras.length || cut !== first };
}

export function briefSections(brief) {
  return parseBrief(brief).map((s) => ({ heading: s.heading, text: `## ${s.heading}\n${s.bullets.map((b) => `- ${b.text}`).join("\n")}` }));
}

function label(f, more) {
  return `### ${f.heading} (${f.file}; fact id: ${f.id || "none"}${more ? "; more" : ""})`;
}

function fullFact(f) {
  return `${label(f, false)}\n${f.body}${f.sure ? `\nHow sure we are: ${f.sure}` : ""}`;
}

function shortFact(f) {
  const p = firstParagraph(f.body);
  return `${label(f, p.more)}\n${p.text}${f.sure ? `\nHow sure we are: ${f.sure}` : ""}`;
}

// "editing.md: id, id; audience.md: id" for the facts that did not fit.
function leftOutLine(facts) {
  const byFile = new Map();
  for (const f of facts) {
    if (!byFile.has(f.file)) byFile.set(f.file, []);
    byFile.get(f.file).push(f.id || `"${f.heading}" (no id)`);
  }
  return [...byFile].map(([file, ids]) => `${file}.md (${ids.length}): ${ids.join(", ")}`).join("\n");
}

// Add blocks in order while they fit; name every one that does not.
function fit(head, blocks, facts, ask = ASK) {
  let out = head;
  const left = [];
  for (let i = 0; i < blocks.length; i++) {
    if (left.length) { left.push(facts[i]); continue; }
    const rest = facts.slice(i + 1);
    const room = BRAIN_MAX_CHARS - (rest.length ? footer(rest, ask).length : 0);
    if (out.length + 2 + blocks[i].length <= room) out += (out ? "\n\n" : "") + blocks[i];
    else left.push(facts[i]);
  }
  return left.length ? out + footer(left, ask) : out;
}

// The list of left-out facts is itself bounded: past this size it names only
// the files and how many facts each lost, so the reply stays within budget.
const FOOTER_MAX = 12_000;

function footer(left, ask = ASK) {
  const head = `\n\n# Left out for length\n\nThese facts did not fit in this answer and were not sent. To read one, ${ask}:\n`;
  const ids = leftOutLine(left);
  if (head.length + ids.length <= FOOTER_MAX) return head + ids;
  const counts = new Map();
  for (const f of left) counts.set(f.file, (counts.get(f.file) || 0) + 1);
  return head + [...counts].map(([file, n]) => `${file}.md: ${n} facts (too many to list; ask with the file name, or a heading word)`).join("\n");
}

// Every fact in full, then the longest ones cut to their first paragraph until
// the answer fits (the later one first when two are as long).
function shortenToFit(head, facts) {
  const blocks = facts.map(fullFact);
  const shorts = facts.map(shortFact);
  let size = head.length + blocks.reduce((n, b) => n + 2 + b.length, 0);
  const order = facts.map((_, i) => i).filter((i) => shorts[i].length < blocks[i].length)
    .sort((a, b) => blocks[b].length - blocks[a].length || b - a);
  for (const i of order) {
    if (size <= BRAIN_MAX_CHARS) break;
    size -= blocks[i].length - shorts[i].length;
    blocks[i] = shorts[i];
  }
  // fit() keeps room for its left-out list, so it is only for what still does not fit.
  return size <= BRAIN_MAX_CHARS ? [head, ...blocks].join("\n\n") : fit(head, blocks, facts);
}

// ---- Searching inside the text --------------------------------------------

const HIT_PARAGRAPH_MAX = 1_500;
export const TEXT_HITS_MAX_CHARS = 20_000;

// Does the text hold the topic: the words together, or (loose) every word
// somewhere in it. Words match from their start, so "caption" finds "captions".
function holds(text, topic, loose = true) {
  const want = norm(topic);
  if (!want) return false;
  const hay = " " + norm(text);
  return hay.includes(" " + want) || (loose && want.split(" ").every((w) => hay.includes(" " + w)));
}

// The paragraphs that hold the topic: [{ fact, text }], in reading order; the
// words together win over the words apart.
export function textHits(facts, topic) {
  const find = (loose) => facts.flatMap((fact) => String(fact.body || "").split(/\n[ \t]*\n/)
    .filter((p) => holds(p, topic, loose)).map((text) => ({ fact, text: text.trim() })));
  const together = find(false);
  return together.length ? together : find(true);
}

function hitText(text, topic) {
  if (text.length <= HIT_PARAGRAPH_MAX) return text;
  // A long list: its matching lines only, when that helps.
  const lines = text.split("\n").filter((l) => holds(l, topic)).join("\n");
  const t = lines || text;
  if (t.length <= HIT_PARAGRAPH_MAX) return t;
  // Still too long: the part around the words asked for, never just the opening.
  const starts = [...t.matchAll(/\S+/g)].map((m) => m.index);
  const near = String(topic).length + 20;
  const first = norm(topic).split(" ")[0];
  let i = starts.findIndex((at) => norm(t.slice(at, at + near)).startsWith(norm(topic)));
  if (i < 0) i = starts.findIndex((at) => holds(t.slice(at, at + near).split(/\s/)[0], first, false));
  const from = i < 0 ? 0 : starts[Math.max(0, i - 30)];
  const cut = t.slice(from, from + HIT_PARAGRAPH_MAX);
  return (from ? "… " : "") + (from + HIT_PARAGRAPH_MAX < t.length ? cut.replace(/\s+\S*$/, "") + " …" : cut);
}

function hitsBlock(hits, topic, room = TEXT_HITS_MAX_CHARS) {
  let out = "";
  let last = null;
  let sent = 0;
  for (const h of hits) {
    const add = (h.fact === last ? "\n\n" : `${out ? "\n\n" : ""}### ${h.fact.heading} (${h.fact.file}; fact id: ${h.fact.id || "none"})\n`) + hitText(h.text, topic);
    if (out.length + add.length > room) break;
    out += add;
    last = h.fact;
    sent++;
  }
  return sent < hits.length ? `${out}\n\n(${hits.length - sent} more paragraphs hold these words; ask with more exact words to see them.)` : out;
}

// ---- Saves nobody filed yet ------------------------------------------------

export const PENDING_MAX_CHARS = 6_000;
const PENDING_TEXT_MAX = 1_200;

// One inputs/syncview-changes file as { at, date, from, factId, text, withheld },
// or null when it is not a plain save for this folder (a video profile has its
// own reader, studioprofile.ts). Nobody has checked these words yet, so one that
// mentions money, a password or a key is never shown: only that it waits.
export function parsePendingSave(raw, folder) {
  const src = String(raw || "").replace(/\r\n/g, "\n");
  const at = src.search(/^## .*word for word\s*$/m);
  if (at < 0) return null;
  const head = src.slice(0, at);
  const val = (k) => ((new RegExp(`^- ${k}: *(.*)$`, "m").exec(head) || [])[1] || "").trim();
  if (val("brain folder") !== folder) return null;
  const text = src.slice(at).replace(/^.*\n/, "").trim();
  if (!text || /^VIDEO PROFILE\b/.test(text)) return null;
  const withheld = uncheckedMoneyOrSecret(text);
  const factId = val("fact id");
  return {
    at: val("received"),
    date: val("received").slice(0, 10),
    from: val("sent by \\(as typed\\)").replace(/\s+via Claude connector\s*$/i, ""),
    factId: /^client\./.test(factId) ? factId : "",
    text: withheld ? "" : text,
    withheld,
  };
}

// The block for the saves, newest first (a file name holds only the day, so by
// the time inside each), or "". failed: they could not be read.
export function pendingBlock({ saves = [], failed = false } = {}) {
  if (failed) return "# Added by the team, not filed yet\n\nCould not check for new saves just now, so something the team added lately may be missing here.";
  if (!saves.length) return "";
  let out = "# Added by the team, not filed yet\n\nThe team's own words, saved but not checked or filed into the facts yet. When you use one, say it is not filed yet; where it disagrees with a fact, say so.\n";
  let left = 0;
  for (const s of [...saves].reverse().sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")))) {
    const text = s.text.length > PENDING_TEXT_MAX ? s.text.slice(0, PENDING_TEXT_MAX).replace(/\s+\S*$/, "") + " …" : s.text;
    const about = [s.from, s.factId ? `about ${s.factId}` : ""].filter(Boolean).join("; ");
    const line = `\n- The team added this on ${s.date || "an unknown date"}, not filed yet${about ? ` (${about})` : ""}: ${s.withheld ? "not shown, because it mentions money or a password." : text.replace(/\n/g, "\n  ")}`;
    if (left || out.length + line.length > PENDING_MAX_CHARS) left++;
    else out += line;
  }
  return left ? `${out}\n- And ${left} older ${left === 1 ? "save" : "saves"} not shown for length.` : out;
}

// The side files: facts that live next to the main files and are never in the
// overview or its 60,000 character cut. Asked for by topic, each is its own
// answer with its own budget.
export const SIDE_FILES = {
  "call-notes": "full call notes",
  "editor-spec": "exact editing specs",
  "history": "older notes",
};

// "call-notes", "call notes", "editor-spec.md", "history: approval flow" ->
// { file, filter }, or null when the topic is not a side file.
export function sideTopic(topic) {
  const m = /^\s*(call[- ]notes|editor[- ]spec|history)(?:\.md)?\s*(?:[:/]\s*(.+?))?\s*$/i.exec(String(topic || ""));
  if (!m) return null;
  return { file: m[1].toLowerCase().replace(/\s+/g, "-"), filter: String(m[2] || "").trim() };
}

// The files in SIDE_FILES that the main text points at ("call-notes.md").
export function sidePointers(text) {
  return Object.keys(SIDE_FILES).filter((f) => new RegExp("\\b" + f.replace("-", "[- ]") + "\\.md\\b", "i").test(text));
}

// One line for the overview, outside the budget, naming the side files that
// exist and that the main files point at.
export function sideFileNote(names) {
  if (!names.length) return "";
  const list = names.map((f) => `${f}.md (${SIDE_FILES[f]}; topic "${f}")`).join(", ");
  return `\n\nSide files for this client, not part of the answer above: ${list}. Call client_brain again with that topic to read one in full.`;
}

// A side file as its own answer. facts: its written facts (parseBrainFacts);
// text: the raw file, used only when it holds no fact blocks.
export function sideFileView({ name, file, facts, text = "", filter = "" }) {
  const what = SIDE_FILES[file];
  const f = String(filter || "").trim();
  if (!facts.length) {
    const raw = String(text || "").trim();
    if (!raw) return `${name}: ${file}.md has no written facts yet.`;
    const cut = raw.length > BRAIN_MAX_CHARS ? raw.slice(0, BRAIN_MAX_CHARS).replace(/\s+\S*$/, "") + "\n\n[This file is longer than this answer can hold; the rest was not sent.]" : raw;
    return `${name}, ${file}.md from the Synchro Brain (${what}):\n\n${cut}`;
  }
  let hits = facts;
  if (f) {
    const want = norm(f);
    hits = facts.filter((x) => norm(x.id || "").includes(want) || norm(x.heading).includes(want));
    if (!hits.length) {
      const inText = textHits(facts, f);
      if (inText.length) return `${name}, ${file}.md from the Synchro Brain (${what}): no heading matches "${f}", but these paragraphs hold the words.\n\n${hitsBlock(inText, f)}`;
      return `${name}: no fact in ${file}.md matches "${f}". These are its facts; ask again with one of their headings:\n` + facts.map((x) => `- ${x.heading} (fact id: ${x.id || "none"})`).join("\n");
    }
  }
  const ask = `call client_brain again with topic "${file}: " and a heading word`;
  const head = `${name}, ${file}.md from the Synchro Brain (${what}), ${f ? `the facts matching "${f}"` : "every written fact"}, in full.\n\n# Facts`;
  const blocks = hits.map((x) => {
    const b = fullFact(x);
    const room = BRAIN_MAX_CHARS - head.length - 400;
    return b.length > room ? b.slice(0, room) + `\n\n[This fact is longer than this answer can hold; the rest of ${x.id || x.heading} was not sent.]` : b;
  });
  return fit(head, blocks, hits, ask);
}

// dreams.md, capped, always under one heading that says these are not facts.
export const DREAMS_MAX_CHARS = 6_000;
export function dreamsBlock(dreams) {
  const body = String(dreams || "").replace(/^# .*\n+/, "").trim();
  if (!body) return "";
  const cut = body.length > DREAMS_MAX_CHARS ? body.slice(0, DREAMS_MAX_CHARS).replace(/\s+\S*$/, "") + " …" : body;
  return `# Dreamt by the brain (our read of this client, not facts; each line names the facts it came from)\n\n${cut.replace(/^## /gm, "### ")}`;
}

const missLine = (name, topic) => `${name}: no fact matches "${topic}" in the Synchro Brain.`;

// Did this answer (brainView or sideFileView) find nothing on the topic?
export function foundNothing(view, name, topic) {
  const t = String(topic || "").trim();
  return !!t && (view.startsWith(missLine(name, t)) || (view.startsWith(`${name}: no fact in `) && /^[^\n]*\.md matches "/.test(view)));
}

// The hf_activity row that counts a topic the brain could not answer.
export const MISSED_TOPIC_TOOL = "brain_topic_missed";
export function missedTopicRow({ member, who = "", folder, topic }) {
  return {
    member_name: String(member || "").slice(0, 80),
    who: who || null,
    tool: MISSED_TOPIC_TOOL,
    client: String(folder || "").slice(0, 120) || null,
    summary: String(topic || "").replace(/\s+/g, " ").trim().slice(0, 200),
    ok: true,
    error: null,
  };
}

// The one place the reply text is built. focus and facts: written facts
// only, each { file, heading, id, body, sure? }, in reading order.
// pending: { saves, failed } (parsePendingSave). side: the side files' facts,
// given only on a second try, when the main files had nothing on the topic
// (foundNothing below).
/**
 * @param {{ name: string, brief: string, focus?: any[], facts: any[], topic?: string, dreams?: string, pending?: { saves?: any[], failed?: boolean }, side?: any[] }} args
 * @returns {string}
 */
export function brainView({ name, brief, focus = [], facts, topic = "", dreams = "", pending = {}, side = [] }) {
  const sections = briefSections(brief);
  const briefText = sections.map((s) => s.text).join("\n\n");
  const t = String(topic || "").trim();
  const dreamText = dreamsBlock(dreams);
  const waiting = pendingBlock(pending);
  if (!briefText && !facts.length && !focus.length && !(pending.saves || []).length) return `${name}: the Synchro Brain has no written brief or facts yet.`;

  if (!t) {
    const focusBlock = focus.length ? `# Current focus\n\n${focus.map(fullFact).join("\n\n")}\n\n` : "";
    const briefBlock = `${focusBlock}# Brief\n\n${briefText || "(no brief written yet)"}${waiting ? "\n\n" + waiting : ""}${dreamText ? "\n\n" + dreamText : ""}\n\n# Facts`;
    // The whole brain first; sent as is when it fits.
    const whole = `${name}, from the Synchro Brain: the brief and every written fact, in full.\n\n${briefBlock}\n\n${facts.length ? facts.map(fullFact).join("\n\n") : "(no written facts yet)"}`;
    if (whole.length <= BRAIN_MAX_CHARS) return whole;
    const head = `${name}, from the Synchro Brain. The whole brain is too long for one answer, so the longest facts show only their first paragraph and are marked "more"; the current focus, the brief and every other fact are in full. When you need more on a topic, ${ASK}.\n\n${briefBlock}`;
    return shortenToFit(head, facts);
  }

  const want = norm(t.replace(/\.md$/i, ""));
  if (want === "dreams" || want === "dreamt" || want === "dreamt by the brain") {
    return dreamText ? `${name}, from the Synchro Brain:\n\n${dreamText}` : `${name}: the brain has dreamt nothing about this client yet.`;
  }
  // With a topic, focus facts are searched like any other.
  facts = [...focus, ...facts];

  // A file name: that whole file, in full.
  const file = BRAIN_FILE_NAMES.find((f) => f === want);
  if (file === "brief") return `${name}, brief from the Synchro Brain, in full.\n\n${briefText || "(no brief written yet)"}`;
  let hits = file ? facts.filter((f) => f.file === file) : [];
  let how = file ? `every written fact in ${file}.md` : "";
  // A fact id, whole or by a dotted ending ("editing.subtitle-spec").
  if (!file) {
    const id = t.toLowerCase();
    hits = facts.filter((f) => f.id && (f.id.toLowerCase() === id || (id.includes(".") && f.id.toLowerCase().endsWith("." + id))));
    how = "the fact with that id";
  }
  // Heading words: every fact whose heading (or own name) holds them, exact
  // headings first. Only the file and the fact's own name in the id count:
  // "client.<folder>." is in every id, so matching it would hit every fact.
  if (!hits.length && !file && want) {
    const own = (f) => norm(String(f.id || "").split(".").slice(2).join(" "));
    const exact = facts.filter((f) => norm(f.heading) === want);
    hits = [...exact, ...facts.filter((f) => !exact.includes(f) && (norm(f.heading).includes(want) || own(f).includes(want)))];
    how = `the facts whose heading matches "${t}"`;
  }
  const briefHits = file ? [] : sections.filter((s) => norm(s.heading) === want || norm(s.heading).includes(want));
  // Saves about this topic: sent for one of these facts, or holding the words.
  const ids = new Set(hits.map((f) => f.id).filter(Boolean));
  const saves = (pending.saves || []).filter((s) => ids.has(s.factId) || (!file && holds(s.text, t)));
  const waitingPart = saves.length ? `\n\n${pendingBlock({ saves })}` : "";
  if (!hits.length && !briefHits.length) {
    const inText = textHits(facts, t);
    const found = inText.length ? inText : textHits(side, t);
    if (found.length || saves.length) {
      const where = !found.length ? "no written fact holds it, but the team saved something about it"
        : inText.length ? "no heading matches, but these paragraphs of its facts hold the words"
        : "nothing in the current facts, but these paragraphs of its older notes and side files hold the words (older notes may be out of date)";
      return `${name}, from the Synchro Brain, on "${t}": ${where}.${waitingPart}${found.length ? `\n\n# Paragraphs\n\n${hitsBlock(found, t)}` : ""}`;
    }
    const list = facts.map((f) => `- ${f.heading} (${f.file}; fact id: ${f.id || "none"})`);
    let out = `${missLine(name, t)} These are the written facts; ask again with one of their ids or headings:`;
    for (const line of list) {
      if (out.length + line.length + 40 > BRAIN_MAX_CHARS) { out += "\n(and more)"; break; }
      out += "\n" + line;
    }
    return out;
  }
  if (!hits.length) return `${name}, brief from the Synchro Brain, sections matching "${t}":\n\n${briefHits.map((s) => s.text).join("\n\n")}${waitingPart}`;

  const briefPart = waitingPart + (briefHits.length ? `\n\n# Brief sections matching "${t}"\n\n${briefHits.map((s) => s.text).join("\n\n")}` : "");
  const head = `${name}, from the Synchro Brain: ${how}, in full.${briefPart}\n\n# Facts`;
  // One fact longer than the whole budget is cut, and says so with its id.
  const blocks = hits.map((f) => {
    const b = fullFact(f);
    const room = BRAIN_MAX_CHARS - head.length - 400;
    return b.length > room ? b.slice(0, room) + `\n\n[This fact is longer than this answer can hold; the rest of ${f.id || f.heading} was not sent.]` : b;
  });
  return fit(head, blocks, hits);
}
