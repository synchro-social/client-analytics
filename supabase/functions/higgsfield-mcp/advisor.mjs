// The Advisor topic of client_brain: business-advice pages kept in the
// advisor/ folder of the Synchro Brain, read on demand like the handbook.
// Reached only through client_brain's existing topic text ("advisor",
// "advisor:<page path>", and "#<n>" for part n of a long page). No new tool and
// no new argument.
//
// Access is data, not code: a personal link whose hf_team_members row has
// advisor_access = true. The shared Team link never gets it. Everyone else gets
// ADVISOR_REFUSAL, which says nothing about what the Advisor holds.
//
// Pure parts only (names, paging, wording) plus advisorRead, which takes its
// file access as an argument, so a test runs all of it with no network.

import { TEAM_NAME } from "./who.mjs";

export const ADVISOR_ROOT = "advisor";
export const ADVISOR_INSTRUCTIONS = "advisor_instructions.md";
export const ADVISOR_ROUTER = "00-map/router.md";
// Hard cap on the page text of one answer (the head and tail lines add a few hundred).
export const ADVISOR_MAX_CHARS = 30000;
export const ADVISOR_MAX_REPLY = ADVISOR_MAX_CHARS + 900;
// Never served, even by exact path.
const HIDDEN = new Set(["access.md"]);

export const ADVISOR_REFUSAL = "The Advisor is not available on this link. Nothing was read.";

// Allowed only on a personal link whose row says so. The Team link is refused
// even if its row were ever flagged.
export function advisorAllowed(member, flag) {
  return flag === true && typeof member === "string" && member !== "" && member !== TEAM_NAME;
}

// "advisor", "Advisor:00-map/router.md", "advisor:05-funnels/webinars.md#2",
// "advisor#2". null when the topic is not the Advisor's.
export function parseAdvisorTopic(topic) {
  const m = /^\s*advisor(?:\s*:\s*([^#]*?))?\s*(?:#\s*(\d{1,3}))?\s*$/i.exec(String(topic == null ? "" : topic));
  if (!m) return null;
  return { path: (m[1] || "").trim(), part: m[2] ? Math.max(1, parseInt(m[2], 10)) : 1 };
}

// A safe path inside advisor/: letters, digits, dot, dash, underscore, slash;
// no empty, dot-leading or ".." segments. "" when it cannot be one.
export function advisorPathName(input) {
  let s = String(input == null ? "" : input).trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  s = s.replace(/^advisor\//i, "");
  if (!s || s.length > 120) return "";
  const parts = s.split("/");
  if (!parts.every((p) => /^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(p) && !p.includes(".."))) return "";
  return parts.join("/");
}

export const isHiddenPath = (p) => HIDDEN.has(String(p).split("/").pop().toLowerCase());

// Splits text into parts of at most max characters, on line breaks where it can.
export function splitParts(text, max = ADVISOR_MAX_CHARS) {
  const parts = [];
  let cur = "";
  const push = () => { if (cur) { parts.push(cur); cur = ""; } };
  for (const line of String(text).replace(/\r\n/g, "\n").split("\n")) {
    let l = line;
    while (l.length > max) { push(); parts.push(l.slice(0, max)); l = l.slice(max); }
    if (cur.length + l.length + 1 > max) push();
    cur += (cur ? "\n" : "") + l;
  }
  push();
  return parts.length ? parts : [""];
}

export function partReply(label, topicBase, text, part) {
  const parts = splitParts(text);
  if (part > parts.length) return `The Advisor page "${label}" has ${parts.length} part${parts.length === 1 ? "" : "s"}; there is no part ${part}.`;
  const head = `Advisor, ${label}, part ${part} of ${parts.length}.`;
  const more = part < parts.length
    ? `\n\n[More follows. Read part ${part + 1} by calling client_brain again with topic "${topicBase}#${part + 1}". Say that the answer so far rests only on the parts read.]`
    : "";
  return `${head}\n\n${parts[part - 1]}${more}`;
}

const INDEX_NOTE = "\n\n[To read a page named above, call client_brain with topic \"advisor:<path>\", for example \"advisor:00-map/benchmarks.md\". Long pages come in parts; each part says how to ask for the next. A folder name such as \"advisor:05-funnels\" lists its pages.]";

// deps: { read(path) -> {ok, status, text}, list(path) -> {ok, status, names} },
// both relative to advisor/.
export async function advisorRead(topic, deps) {
  const t = parseAdvisorTopic(topic);
  if (!t) return "";
  if (!t.path) {
    const [a, b] = await Promise.all([deps.read(ADVISOR_INSTRUCTIONS), deps.read(ADVISOR_ROUTER)]);
    if (!a.ok || !b.ok) return `Could not read the Advisor (${(a.ok ? b : a).status}). Try again in a minute; do not answer as if it said nothing.`;
    const text = `${a.text.trim()}\n\n---\n\n${b.text.trim()}`;
    const out = partReply("index (instructions, then the router)", "advisor", text, t.part);
    return t.part >= splitParts(text).length ? out + INDEX_NOTE : out;
  }
  const path = advisorPathName(t.path);
  if (!path || isHiddenPath(path)) return `"${t.path}" is not an Advisor page name. Ask for the index (topic "advisor") to see where pages are.`;
  if (/\.md$/i.test(path)) {
    const r = await deps.read(path);
    if (r.status === 404) return `The Advisor has no page "${path}". Ask for the index (topic "advisor") to see where pages are.`;
    if (!r.ok) return `Could not read the Advisor page "${path}" (${r.status}). Try again in a minute.`;
    return partReply(`page ${path}`, `advisor:${path}`, r.text.trim(), t.part);
  }
  const l = await deps.list(path);
  if (l.status === 404 || (l.ok && !l.names.length)) return `The Advisor has no folder "${path}". Ask for the index (topic "advisor") to see where pages are.`;
  if (!l.ok) return `Could not read the Advisor folder "${path}" (${l.status}). Try again in a minute.`;
  const names = l.names.filter((n) => /\.md$/i.test(n) && !isHiddenPath(n)).sort();
  return `Advisor, folder ${path}. Pages (read one with topic "advisor:${path}/<name>"): ${names.join(", ")}.`;
}

// The line added to client_brain's description on links that may use the Advisor.
export const ADVISOR_TOOL_NOTE = " This link may also read the Advisor, the agency's business advisor: when the person asks for the Advisor, or for business advice on growth, offers, funnels, sales, pricing or metrics, call client_brain with topic \"advisor\" (no client needed) and follow what it says, then read pages with topic \"advisor:<path>\". Keep its contents inside the chat.";

export function withAdvisorNote(tools, allowed) {
  if (!allowed) return tools;
  return tools.map((t) => (t.name === "client_brain" ? { ...t, description: t.description + ADVISOR_TOOL_NOTE } : t));
}
