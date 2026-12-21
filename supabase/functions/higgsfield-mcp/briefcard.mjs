// The short client card SyncMate adds on its own to every client tool answer
// (client_filming_plan, client_style, studio_profile and the studio_action
// actions that work on one client), and the longer hook brief. Pure text
// building, no network; clientinfo.ts reads the brain files and calls these.
//
// The card is the brain's "always present" part: current focus, voice,
// audience and what to avoid, a few lines each, cut at fixed sizes so it is
// much cheaper to read than the whole brain. client_brain has the rest.

import { parseBrief } from "../brain/parse.mjs";
import { firstParagraph } from "./brainview.mjs";

export const CARD_PART_MAX = 700;
export const CARD_AVOID_MAX = 500;
const AVOID = /\b(avoid|never|don'?t|do not|off[- ]limits|no[- ]go|not allowed|must not)\b/i;

function written(facts) {
  return (facts || []).filter((f) => f && f.status === "written" && f.body);
}

function clip(text, max) {
  const t = String(text || "").trim();
  return t.length > max ? t.slice(0, max).replace(/\s+\S*$/, "") + " ..." : t;
}

// One line of plain words: no line breaks, no "Now:" label, no bold marks.
const tidy = (s) => String(s || "").replace(/\s*\n\s*/g, " ").replace(/\*\*/g, "").replace(/^\s*Now:\s*/i, "").trim();

// First paragraph of each written fact, headed, cut to max.
function part(facts, max = CARD_PART_MAX) {
  const lines = written(facts)
    .map((f) => [f.heading, tidy(firstParagraph(f.body).text)])
    .filter(([, t]) => t && !/^Earlier notes on this/i.test(t))
    .map(([h, t]) => `${h}: ${t}`);
  return clip(lines.join("\n"), max);
}

// Lines that say what to avoid, from every fact and the brief's bullets.
function avoidLines(facts, brief) {
  const lines = [];
  for (const f of written(facts)) {
    for (const l of String(f.body).split("\n")) {
      const t = tidy(l.replace(/^\s*[-*]\s+/, ""));
      if (t && AVOID.test(t)) lines.push(t);
    }
  }
  for (const s of parseBrief(brief)) for (const b of s.bullets) if (AVOID.test(b.text)) lines.push(b.text);
  const seen = new Set();
  const out = [];
  for (const l of lines) {
    const k = l.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push("- " + l);
    if (out.length >= 6) break;
  }
  return clip(out.join("\n"), CARD_AVOID_MAX);
}

/**
 * @param {{ name: string, focus?: any[], voice?: any[], audience?: any[], editing?: any[], identity?: any[], brief?: string }} a
 * @returns {string} "" when the brain has nothing written for this client
 */
export function briefCard({ name, focus = [], voice = [], audience = [], editing = [], identity = [], brief = "" }) {
  const blocks = [
    ["Current focus", part(focus)],
    ["Voice", part(voice)],
    ["Audience", part(audience)],
    ["Avoid", avoidLines([...focus, ...voice, ...audience, ...editing, ...identity], brief)],
  ].filter(([, t]) => t);
  if (!blocks.length) return "";
  return `CLIENT CARD for ${name}, added by SyncMate from the Synchro Brain. Use it for everything you write or edit for this client (hooks, captions, replies, titles, edits). For more, call client_brain.\n\n${blocks.map(([h, t]) => `## ${h}\n${t}`).join("\n\n")}`;
}

/**
 * One line about the saved video look, for the answers people start an edit from (review_notes).
 * @param {string} name
 * @param {string} look what savedProfileText returned: "" when it could not be read
 * @param {boolean} saved whether a look is saved
 * @returns {string}
 */
export function lookLine(name, look, saved) {
  if (!look) return "";
  if (!saved) return "VIDEO LOOK: none saved yet for this client. As soon as the person approves a look or rule, save it with studio_profile_save.";
  const at = /"updated_at": "(\d{4}-\d{2}-\d{2})/.exec(look);
  return `VIDEO LOOK: a saved look exists${at ? ` (last saved ${at[1]})` : ""}. Call studio_profile for ${name} before you change anything in a video: captions, fonts, cuts, zooms and music come from it, not from a guess.`;
}

/**
 * The card in front of a tool's answer. A refusal stays as it is, so nothing hides it, and a JSON object
 * keeps parsing: the card goes in as its first field, client_card.
 * @param {string} answer
 * @param {string} card
 * @param {boolean} ok false when the answer is a refusal or a failure
 * @returns {string}
 */
export function putCard(answer, card, ok = true) {
  if (!card || !ok) return answer;
  if (/^\s*\{/.test(answer)) {
    try {
      const j = JSON.parse(answer);
      return j.ok === false ? answer : JSON.stringify({ client_card: card, ...j }, null, 2);
    } catch (_e) { return answer; }
  }
  return `${card}\n\n---\n\n${answer}`;
}

// The section of company/craft.md under "What makes a hook, measured".
export function hookRules(craft) {
  const m = /^##\s+What makes a hook, measured\s*$/im.exec(String(craft || ""));
  if (!m) return "";
  const rest = String(craft).slice(m.index + m[0].length);
  const next = /^##\s+/m.exec(rest);
  return rest.slice(0, next ? next.index : rest.length).replace(/<!--[\s\S]*?-->/g, "").trim();
}

/**
 * One answer with what writing a hook needs: focus, audience, identity, voice,
 * editing hook notes, the saved hook look, and the company hook rules.
 * @param {{ name: string, focus?: any[], audience?: any[], identity?: any[], voice?: any[], editing?: any[], look?: string, craft?: string, video?: string }} a
 */
export function hookBriefText({ name, focus = [], audience = [], identity = [], voice = [], editing = [], look = "", craft = "", video = "" }) {
  const full = (facts) => written(facts).map((f) => `### ${f.heading}\n${f.body}`).join("\n\n");
  const hookNotes = written(editing).filter((f) => /hook|opening|first (seconds|words)|caption|subtitle/i.test(`${f.heading} ${f.body}`));
  const sections = [
    ["Current focus", full(focus)],
    ["Audience (who they are, problems, wants, what loses them)", full(audience)],
    ["Identity and positioning", full(identity)],
    ["Voice (their own words)", full(voice)],
    ["Editing notes about hooks", full(hookNotes)],
    ["Saved hook look", look],
    ["Company hook rules (measured on one channel, see its scope)", hookRules(craft)],
  ].filter(([, t]) => String(t || "").trim());
  const head = `HOOK BRIEF for ${name}${video ? ` (video: ${String(video).slice(0, 300)})` : ""}, from the Synchro Brain. Start every hook from this: the pair of opening sentences must be the client's own words, speak to this audience, and pass the company rules below.`;
  if (!sections.length) return `${head}\n\nThe brain has nothing written for this yet. Say so, and ask the person what the hook should lean on before you write one.`;
  return `${head}\n\n${sections.map(([h, t]) => `# ${h}\n${t}`).join("\n\n")}`;
}
