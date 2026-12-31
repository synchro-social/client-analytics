// Logins stay in Slack. Older kickoff messages hold clients' logins, so nothing from Slack leaves client_slack
// without passing safeText: a message shaped like a kickoff or a list of logins is hidden whole, and elsewhere
// whatever follows a login word (same line and the next) is blanked. Better to hide too much than too little.

export const HIDDEN_ALL = "hidden: login details";
const HIDDEN = "[hidden]";

const WORD = /(pass[\s-]*words?|passwd|pass[\s-]*codes?|\bpass\b(?=\s*(?:[:=—–-]|is\b))|\bpwd\b|\bpw\b(?=\s*[:=])|contrase(?:ñ|n)a|\bclave\b|\blog[\s-]*ins?\b|\bsign[\s-]*in\b|user[\s-]*names?|\busuario\b|\b2fa\b|two[\s-]factor|(?:backup|recovery|verification)[\s-]*codes?|\bpin\b(?=\s*[:=]))/i;
const CODES = /(backup|recovery)[\s-]*codes?/i;
// The kickoff message and the form answers that follow it.
const KICKOFF = /(account access|full form answers|new client\s*[—–-]|onboarding form\s*[—–-])/i;
const PLATFORM = /(instagram|tik[\s-]*tok|you[\s-]*tube|facebook|linkedin|twitter|threads|pinterest|gmail|e-?mail|google|manychat|canva|stan|kajabi|substack|spotify|wordpress|squarespace|shopify|skool|beehiiv|apple|icloud)\b[^\n]{0,40}?[—–:=|-]\s*(?!https?:)[^\s/]+\s*\/\s*\S+/i;
const EMAIL = "[\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+";
const EMAIL_PAIR = new RegExp(`${EMAIL}\\s*(?:/|\\||\\s[-—–]\\s)\\s*(?!https?:)\\S{5,}`);
const EMAIL_ONLY = new RegExp(`^\\W*(?:[\\w ]{0,20}[:=-]\\s*)?${EMAIL}\\W*$`);
// One word mixing letters with digits or symbols: what a password on its own line looks like.
const LONE = /^(?![@#<]|https?:)(?=\S*[A-Za-z])(?=\S*[\d!$%^&*?+=#@])\S{6,40}$/;

// Slack's bold, italic, strike and code marks, and its link forms, taken off before anything is matched.
const plain = (s) => String(s == null ? "" : s)
  .replace(/<mailto:[^|>]*\|([^>]*)>/g, "$1").replace(/<(https?:[^|>]*)\|[^>]*>/g, "$1")
  .replace(/```/g, "\n").replace(/[*`~]/g, "").replace(/(^|\s)_+|_+(?=\s|$)/g, "$1");

// Every string inside blocks and attachments, only to judge the message's shape.
function deep(v, out = [], depth = 0) {
  if (typeof v === "string") out.push(v);
  else if (v && typeof v === "object" && depth < 8) for (const x of Object.values(v)) deep(x, out, depth + 1);
  return out;
}

export function looksLikeLogins(text) {
  const t = plain(text);
  if (KICKOFF.test(t) || PLATFORM.test(t) || EMAIL_PAIR.test(t)) return true;
  const lines = t.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.filter((l) => WORD.test(l)).length >= 2) return true;
  return lines.some((l, i) => EMAIL_ONLY.test(l) && LONE.test(lines[i + 1] || ""));
}

export function blankLogins(text) {
  const lines = plain(text).split("\n");
  let next = 0; // how many more content lines to blank
  return lines.map((line) => {
    if (!line.trim()) return line;
    const hit = WORD.exec(line);
    if (hit) {
      next = CODES.test(line) ? 12 : 1;
      const head = line.slice(0, hit.index + hit[0].length);
      return line.slice(head.length).trim() ? `${head} ${HIDDEN}` : head;
    }
    if (next > 0) {
      next = next > 1 && !/\d/.test(line) ? 0 : next - 1;
      return HIDDEN;
    }
    return LONE.test(line.trim()) ? HIDDEN : line;
  }).join("\n");
}

// What may be shown of one Slack message: { text, files, hidden }.
export function safeText(m) {
  const files = (m.files || []).map((f) => String(f.name || f.title || "").trim()).filter(Boolean);
  const inFiles = (m.files || []).map((f) => [f.name, f.title, f.preview, f.plain_text].filter(Boolean).join("\n")).join("\n");
  const all = [m.text, ...deep(m.blocks), ...deep(m.attachments), inFiles].filter(Boolean);
  // Blocks repeat the text, so each part is judged on its own rather than joined.
  if (all.some(looksLikeLogins)) return { text: HIDDEN_ALL, files: [], hidden: true };
  return { text: blankLogins(m.text), files: files.map(blankLogins), hidden: false };
}
