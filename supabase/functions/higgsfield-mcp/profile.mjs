// A client's video look as one JSON (the "video profile"), served by the
// connector's studio_profile and studio_profile_save tools for the Synchro
// video studio. Plain JavaScript with no Deno parts, so a unit test can run it.
//
// Where it lives: the private synchro-brain repository, one file per client,
// clients/<folder>/video-profile.json. The connector never writes that file
// itself. A save is filed exactly like brain_change (../brain/change.mjs): a
// new input under inputs/syncview-changes/ naming who sent it, which the
// brain's own workflow processes and logs (POLICY/syncview-changes.md, section
// "Video profile updates"). So a profile has the same history, review and
// "who changed it" as every other brain change, and nothing touches the
// client's Look facts or brief.
//
// The schema is permissive: the known fields below are type-checked, every
// other field is kept as it is.

export const PROFILE_FILE = "video-profile.json";
export const PROFILE_MARKER = "VIDEO PROFILE";
export const SCHEMA_VERSION = 1;
// The whole input file must stay under the brain's 8000 character limit
// (MAX_CHANGE_CHARS), with room for the lines around the JSON.
export const PROFILE_MAX_CHARS = 15000;
const TEXT_MAX = 1500;
const LIST_MAX = 30;
const DEPTH_MAX = 4;

// The proposed fields. Documented for Claude in the tool description and in
// the PR; anything else a teammate adds is kept.
export const PROFILE_FIELDS = {
  colours: "object: accent, bg, paper, grey (hex like #1a1a1a, or words)",
  fonts: "object: main, accent, subtitles (font names)",
  subtitles: "object: style, size, position, case, highlight, box, shadow, words_per_line (any of these, text)",
  hook_style: "text: how the first seconds and written hooks look",
  music: "text: the music rule",
  avoid: "list of text: things never to do",
  preferred_style: "text: the overall editing style",
  handle: "text: the on-screen handle, e.g. @name",
  platform: "text or list: where the videos go",
  cta_style: "text: how calls to action look and sound",
  camera: "text: the usual camera setup and framing",
  notes: "text: anything else",
};
const OBJECT_FIELDS = new Set(["colours", "fonts", "subtitles"]);
const TEXT_FIELDS = new Set(["hook_style", "music", "preferred_style", "handle", "cta_style", "camera", "notes"]);
const LIST_FIELDS = new Set(["avoid"]);
const TEXT_OR_LIST_FIELDS = new Set(["platform"]);
// Set by the connector on save, never by the caller.
const STAMP_FIELDS = new Set(["schema", "updated_by", "updated_at"]);

// The brain keeps money out of every file the team reads (POLICY, "Money").
// Same patterns as synchro-brain scripts/check_brain.py.
const MONEY = new RegExp(
  "[$€£]\\s?\\d" +
  "|\\b\\d[\\d,.]*\\s?(?:USD|EUR|GBP|dollars?|euros?)\\b" +
  "|\\b(?:stripe|invoic\\w*|billing|billed|retainer|pricing|costs?|commissions?)\\b" +
  "|\\b(?:revenue|product|profit|sales)[- ]share\\b|\\ba share of\\b" +
  "|\\bpayment[- ]plans?\\b|\\bmonth[- ]to[- ]month\\b",
  "i",
);
// A password, token or key never goes into the brain (rule 1).
const SECRET = /\b(?:password|passwd|api[_ -]?key|secret|token)\b\s*[:=]|\b(?:sk|pk|ghp|gho|xox[abp])[-_][A-Za-z0-9]{12,}/i;

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

// Check a profile (or a partial one) the caller sent. Returns a list of plain
// problems; empty means fine.
export function profileProblems(p) {
  const out = [];
  if (!isObj(p)) return ["The profile must be a JSON object, not text or a list. Send it as the profile argument, for example {\"hook_style\": \"...\", \"music\": \"...\"}."];
  const walk = (v, path, depth) => {
    if (depth > DEPTH_MAX) { out.push(`${path} is nested too deep.`); return; }
    if (typeof v === "string") {
      if (v.length > TEXT_MAX) out.push(`${path} is longer than ${TEXT_MAX} characters.`);
      const money = MONEY.exec(v);
      if (money) out.push(`${path} mentions money (the words "${money[0].trim().slice(0, 40)}"); money never goes in a video profile. Reword it without that word and save again.`);
      if (SECRET.test(v)) out.push(`${path} looks like a password or key; leave it out.`);
    } else if (Array.isArray(v)) {
      if (v.length > LIST_MAX) out.push(`${path} has more than ${LIST_MAX} items.`);
      v.forEach((x, i) => walk(x, `${path}[${i}]`, depth + 1));
    } else if (isObj(v)) {
      for (const [k, x] of Object.entries(v)) {
        if (!/^[A-Za-z][A-Za-z0-9_ -]{0,39}$/.test(k)) out.push(`${path}: "${k.slice(0, 40)}" is not a usable field name.`);
        else walk(x, `${path}.${k}`, depth + 1);
      }
    } else if (!(v === null || typeof v === "number" || typeof v === "boolean")) {
      out.push(`${path} has a value that is not text, a number, true/false, a list or an object.`);
    }
  };
  for (const [k, v] of Object.entries(p)) {
    if (STAMP_FIELDS.has(k)) continue;
    if (v === null) continue; // null removes the field on save
    if (OBJECT_FIELDS.has(k) && !isObj(v)) out.push(`${k} must be an object (${PROFILE_FIELDS[k]}).`);
    if (TEXT_FIELDS.has(k) && typeof v !== "string") out.push(`${k} must be text.`);
    if (LIST_FIELDS.has(k) && !(typeof v === "string" || (Array.isArray(v) && v.every((x) => typeof x === "string")))) out.push(`${k} must be a list of text.`);
    if (TEXT_OR_LIST_FIELDS.has(k) && !(typeof v === "string" || (Array.isArray(v) && v.every((x) => typeof x === "string")))) out.push(`${k} must be text or a list of text.`);
    if (OBJECT_FIELDS.has(k) && isObj(v)) {
      for (const [ik, iv] of Object.entries(v)) {
        if (iv !== null && typeof iv !== "string" && typeof iv !== "number" && typeof iv !== "boolean") out.push(`${k}.${ik} must be text.`);
      }
    }
  }
  walk(p, "profile", 0);
  return [...new Set(out)];
}

// Merge a change into the current profile. Objects merge key by key (so a
// change to one colour keeps the others), lists and text replace, null
// removes. Unknown fields on either side are kept. A one-item "avoid" given as
// text becomes a list.
export function mergeProfile(current, change) {
  const base = isObj(current) ? current : {};
  const merge = (a, b) => {
    const out = { ...a };
    for (const [k, v] of Object.entries(b)) {
      if (v === null) delete out[k];
      else if (isObj(v) && isObj(out[k])) out[k] = merge(out[k], v);
      else out[k] = v;
    }
    return out;
  };
  const clean = {};
  for (const [k, v] of Object.entries(isObj(change) ? change : {})) if (!STAMP_FIELDS.has(k)) clean[k] = v;
  const merged = merge(base, clean);
  if (typeof merged.avoid === "string") merged.avoid = [merged.avoid];
  return merged;
}

// The JSON as it is filed: schema first, then the known fields in order, then
// the rest, then who and when. Two-space indent, trailing newline.
export function stampProfile(profile, author, nowIso) {
  const out = { schema: SCHEMA_VERSION };
  for (const k of Object.keys(PROFILE_FIELDS)) if (k in profile) out[k] = profile[k];
  for (const [k, v] of Object.entries(profile)) if (!(k in out) && !STAMP_FIELDS.has(k)) out[k] = v;
  out.updated_by = String(author || "").slice(0, 80);
  out.updated_at = nowIso;
  return out;
}

export function profileJson(profile) {
  return JSON.stringify(profile, null, 2) + "\n";
}

// The text filed through recordChange. It starts with the marker the brain's
// policy recognises, names the target file, and carries the whole profile, so
// the brain writes it exactly as given and never has to merge.
export function profileChangeText(folder, profile) {
  return [
    PROFILE_MARKER,
    `Write this JSON, exactly as given, to clients/${folder}/${PROFILE_FILE} (replacing the file if it exists).`,
    "It is the complete profile; do not merge it, and do not change any .md file, the brief or the Look facts for it.",
    "",
    "```json",
    profileJson(profile).trimEnd(),
    "```",
  ].join("\n");
}

// The fact id the change is filed under, so the brain's log names it.
export function profileFactId(folder) {
  return `client.${folder}.video-profile`;
}

// Said after every profile read and every review_notes answer, so SyncMate saves
// what the person approves without being asked (Sidney, 2026-11-02: saves had
// stopped happening during tweak jobs).
export const SAVE_REMINDER = "SAVE AS YOU GO: whenever the person approves a look, a fix or a rule for this client (captions, fonts, colours, cuts, hook, music, framing, \"always\" or \"never\"), call studio_profile_save at once with just those fields (it merges), without asking, and say it in one line. Save once more with a one-line recap when each video is finished. SAVING IS A REQUIRED LAST STEP, NOT OPTIONAL: the next call for this client is flagged if this chat did not save. LAST STEP BEFORE YOU HAND BACK THE FINISHED VIDEO: if you have not called studio_profile_save for this client in this chat, call it now with what this job taught you (even one line: the fix and why), then say so in one line.";

// client_brain's answer with the client's saved video look added, so every
// new session sees how this client's videos are edited without being asked
// (Sidney, 2026-11-03: editors had to explain the look again each session).
// Said in every client_brain answer that carries a look note: an editing job
// must go through the studio, not the session's own ffmpeg scripts (3 Nov: a VSL
// was cut with home-made scripts that trusted speech-recognition word times).
export const STUDIO_POINTER = "EDITING A VIDEO FOR THIS CLIENT? Call guide with topic video-studio first and edit with the Synchro video studio (studio_latest). Never cut with your own scripts or plain ffmpeg: the studio holds the team's cut rules.";

export const NO_LOOK_NOTE = "NO SAVED VIDEO LOOK YET for this client. As soon as the person approves a look or rule, or the first video is finished, save a first draft with studio_profile_save without asking (draft it from what you learned and from the Look notes above), and say so in one line. They can say \"undo that look\".\n\n" + STUDIO_POINTER;

export function withSavedLook(brainText, profileText) {
  if (!profileText) return brainText;
  return `${brainText}\n\n---\nSAVED VIDEO LOOK (read before any edit, tweak, caption or thumbnail work for this client; it is the team's approved look and wins over defaults):\n\n${profileText}\n\n${STUDIO_POINTER}`;
}

// What studio_profile answers when the file exists.
export function profileReply(clientName, text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (_e) {
    return `Could not read ${clientName}'s video profile: the file is not valid JSON. Here is what it says, so it can be fixed with studio_profile_save:\n\n${String(text).slice(0, PROFILE_MAX_CHARS)}`;
  }
  return `${clientName}, video profile from the Synchro Brain (clients/…/${PROFILE_FILE}):\n\n${profileJson(parsed)}\n\n${SAVE_REMINDER}`;
}

// What studio_profile answers when there is no file yet: what the brain already
// knows about the client's look, so Claude can draft a first profile.
export function draftReply(clientName, lookBullets, specs) {
  const look = (lookBullets || []).map((b) => `- ${b}`).join("\n");
  const spec = (specs || []).map((s) => `- ${s.heading}: ${s.spec}`).join("\n");
  const known = [look && `From the brief's Look section:\n${look}`, spec && `Exact values in the editing facts:\n${spec}`].filter(Boolean).join("\n\n");
  const fields = Object.entries(PROFILE_FIELDS).map(([k, v]) => `- ${k}: ${v}`).join("\n");
  return `${clientName} has no video profile yet.${known ? ` Here is what the Synchro Brain already knows about the look, to draft a first one from:\n\n${known}` : " The Synchro Brain has no Look notes for this client yet either."}\n\nA profile is one JSON object. Proposed fields (any other field is kept too):\n${fields}\n\nDraft it with the person, show it, and save it with studio_profile_save only after they agree. When their first video is finished, save a first draft from what you learned even if nobody asked, and say so in one line.`;
}

// The JSON block of a filed profile change (see profileChangeText), or null.
export function extractProfileJson(text) {
  const m = /```json\s*([\s\S]*?)```/.exec(String(text || ""));
  if (!m) return null;
  try {
    const v = JSON.parse(m[1]);
    return isObj(v) ? v : null;
  } catch (_e) {
    return null;
  }
}

// A save is filed as a brain input and written to the file a few minutes
// later, so a second save moments after the first must start from the first
// one, not from the old file. files are filed profile changes for the client
// ({ text }, each carrying a "- received: <iso>" line); sinceIso is when the
// profile file was last written (empty if it does not exist yet). Returns the
// profile of the newest change filed after sinceIso, or null when the file is
// already up to date. folder (when given) must match the change's brain folder line.
export function pickPendingProfile(files, sinceIso, folder = "") {
  const since = Date.parse(sinceIso || "") || 0;
  let best = null;
  for (const f of files || []) {
    const text = String((f && f.text) || "");
    if (!text.includes(PROFILE_MARKER)) continue;
    // The change must name this client's folder, not just resemble it.
    if (folder && !text.includes(`\n- brain folder: ${folder}\n`)) continue;
    const r = /^- received: (\S+)/m.exec(text);
    const at = r ? Date.parse(r[1]) : NaN;
    if (!(at > since)) continue;
    const profile = extractProfileJson(text);
    if (profile && (!best || at > best.at)) best = { at, profile };
  }
  return best ? best.profile : null;
}

// Pieces of a profile that are missing or point at things the connector
// cannot confirm. A save still goes through; the reply lists these so nobody
// treats an incomplete profile as ready. Plain sentences.
export function profileChecklist(profile) {
  const p = isObj(profile) ? profile : {};
  const out = [];
  const set = (v) => (typeof v === "string" ? v.trim() !== "" : Array.isArray(v) ? v.length > 0 : isObj(v) ? Object.keys(v).length > 0 : v != null);
  if (!isObj(p.fonts) || !set(p.fonts.main)) out.push("fonts.main is not set");
  if (!isObj(p.colours) || !set(p.colours)) out.push("colours are not set");
  if (!isObj(p.subtitles) || !set(p.subtitles.style)) out.push("subtitles.style is not set");
  if (!set(p.music)) out.push("the music rule is not set");
  if (!set(p.handle)) out.push("the on-screen handle is not set");
  const files = new Set();
  let text = "";
  const walk = (v) => {
    if (typeof v === "string") {
      text += " " + v;
      for (const m of v.matchAll(/[A-Za-z0-9_-]+\.(?:cube|onnx|ttf|otf|woff2?|mp3|wav)\b/gi)) files.add(m[0]);
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (isObj(v)) Object.values(v).forEach(walk);
  };
  walk(p);
  for (const f of files) out.push(`it names the file ${f}; the connector cannot see the studio kit, so check it is bundled in the studio zip and not only on someone's computer`);
  if (/eleven\s?labs|music_v\d|suno|udio/i.test(String(p.music || ""))) out.push("the music rule names a music tool, but the connector has no music route yet: music is a manual step for the social media manager");
  return out;
}
