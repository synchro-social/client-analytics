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
// The older-notes overflow, in the same brain folder (see splitProfileForCap).
export const OLDER_FILE = "video-profile-older.json";
export const PROFILE_MARKER = "VIDEO PROFILE";
export const SCHEMA_VERSION = 1;
// The whole input file must stay under the brain's 8000 character limit
// (MAX_CHANGE_CHARS), with room for the lines around the JSON.
export const PROFILE_MAX_CHARS = 15000;
// The older-notes file holds rules still in force, so it gets more room than an ordinary brain change: its
// filing passes OLDER_CHANGE_MAX_CHARS to recordChange (the file plus the lines around the JSON).
export const OLDER_MAX_CHARS = 200000;
// The profile aims at PROFILE_MAX_CHARS; when the look fields alone are longer it is still saved, up to this.
export const PROFILE_HARD_CHARS = 40000;
// What a profile read shows of the rules filed apart; anything past it is named and pointed to.
export const MOVED_READ_MAX = 20000;
// Past these a save is recorded for the daily check (lookAlert).
const NEAR_OLDER = 40000;
export const OLDER_CHANGE_MAX_CHARS = OLDER_MAX_CHARS + 1000;
const TEXT_MAX = 1500;
const LIST_MAX = 30;
const DEPTH_MAX = 4;

// The proposed fields. Documented for Claude in the tool description and in
// the PR; anything else a teammate adds is kept.
export const PROFILE_FIELDS = {
  colours: "object: accent, bg, paper, grey (hex like #1a1a1a, or words)",
  fonts: "object: main, accent, subtitles (font names)",
  subtitles: "object: style, size, position, case, highlight, box, shadow, words_per_line (any of these, text)",
  hook_style: "text, or an object (font, size, colour, box, box_colour, y, seconds, case): how the first seconds and written hooks look",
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
const TEXT_FIELDS = new Set(["music", "preferred_style", "handle", "cta_style", "camera", "notes"]);
const LIST_FIELDS = new Set(["avoid"]);
// Text, or an object of single values (the trial reels tool reads the object form).
const TEXT_OR_OBJECT_FIELDS = new Set(["hook_style"]);
const TEXT_OR_LIST_FIELDS = new Set(["platform"]);
// Set by the connector on save, never by the caller.
// older_notes is the pointer to the older-notes file, kept by splitProfileForCap.
const STAMP_FIELDS = new Set(["schema", "updated_by", "updated_at", "older_notes"]);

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

// Raw words nobody has checked yet (a save not filed in the brain) are shown to
// everyone, so this test is much wider than MONEY and SECRET above: any mention
// of a login or of pay holds the text back. A false alarm costs little, because
// the reader is still told that a save is waiting.
const UNCHECKED = new RegExp(
  "\\b(?:pass\\s?words?|passwd|pass\\s?codes?|pass\\s?phrases?|pwd?|pins?|log[- ]?ins?|logged in|sign[- ]?ins?|credentials?|contrase\u00f1as?|contrasenas?|claves?|tokens?|secrets?|2fa|otp)(?![a-z])" +
  "|\\bkeys?\\b\\s*(?:is|are|[:=])" +
  "|\\b(?:pay|pays|paying|paid|payments?|owe[sd]?|owing|fees?|rates?|budgets?|prices?|priced|salar(?:y|ies)|wages?|charg(?:e|es|ed|ing)|refund\\w*|deposits?)\\b" +
  "|\\b(?:\\d[\\d,.]*\\s?k|\\d[\\d,.]{2,})\\s?(?:a|per|each|/)\\s?(?:month|week|year|video|hour)\\b",
  "i",
);
// A number with a k is an amount, except the picture sizes 2K, 4K, 6K and 8K: written with a
// capital K, or next to a word about footage. Editors' saves are full of those.
const AMOUNT_K = /\b(?![2468]K\b)(?![2468]\s?k\s+(?:raw|footage|video|clips?|file|export|portrait|resolution|camera|render)\b)\d[\d,.]*\s?[kK]\b/;
export function uncheckedMoneyOrSecret(text) {
  const t = String(text || "").normalize("NFC");
  return MONEY.test(t) || SECRET.test(t) || UNCHECKED.test(t) || AMOUNT_K.test(t);
}

// Check a profile (or a partial one) the caller sent. Returns a list of plain
// problems; empty means fine.
export function profileProblems(p) {
  const out = [];
  if (!isObj(p)) return ["The profile must be a JSON object, not text or a list. Send it as the profile argument, for example {\"hook_style\": \"...\", \"music\": \"...\"}."];
  const walk = (v, path, depth) => {
    if (depth > DEPTH_MAX) { out.push(`${path} is nested too deep.`); return; }
    if (typeof v === "string") {
      if (v.length > TEXT_MAX) out.push(`${path} is longer than ${TEXT_MAX} characters (${v.length - TEXT_MAX} over).`);
      const money = MONEY.exec(v);
      if (money) {
        const w = money[0].trim().slice(0, 40);
        const amount = /\d/.test(w);
        out.push(amount
          ? `${path} has an amount of money ("${w}"). The Synchro Brain keeps every amount out of these files, whatever it is for, and refuses the same text when filing. Say what it is for and leave the number out, then save again.`
          : `${path} mentions money (the words "${w}"); money never goes in a video profile. Reword it without that word and save again.`);
      }
      if (SECRET.test(v)) out.push(`${path} looks like a password or key; leave it out.`);
    } else if (Array.isArray(v)) {
      if (v.length > LIST_MAX) out.push(`${path} has more than ${LIST_MAX} items (${v.length - LIST_MAX} over).`);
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
    if (TEXT_OR_OBJECT_FIELDS.has(k)) {
      if (isObj(v)) {
        for (const [ik, iv] of Object.entries(v)) {
          if (iv !== null && typeof iv !== "string" && typeof iv !== "number" && typeof iv !== "boolean") out.push(`${k}.${ik} must be text or a number.`);
        }
      } else if (typeof v !== "string") out.push(`${k} must be text or an object (${PROFILE_FIELDS[k]}).`);
    }
    if (OBJECT_FIELDS.has(k) && isObj(v)) {
      for (const [ik, iv] of Object.entries(v)) {
        if (iv !== null && typeof iv !== "string" && typeof iv !== "number" && typeof iv !== "boolean") out.push(`${k}.${ik} must be text.`);
      }
    }
  }
  walk(p, "profile", 0);
  return [...new Set(out)];
}

// Too long must not lose the rest of a save: take out only what is over a size limit and say what. A list, or a
// hook look (saved whole), goes out entirely, so a partial one never replaces the saved one. null when nothing
// is too long or nothing would be left.
export function trimOversize(p) {
  if (!isObj(p)) return null;
  const skipped = [];
  const over = (v, path) => {
    if (typeof v === "string" && v.length > TEXT_MAX) return `${path} is ${v.length - TEXT_MAX} characters over the limit of ${TEXT_MAX}`;
    if (Array.isArray(v) && v.length > LIST_MAX) return `${path} has ${v.length - LIST_MAX} items more than the limit of ${LIST_MAX}`;
    if (Array.isArray(v)) return v.map((x, i) => over(x, `${path}[${i}]`)).find(Boolean) || "";
    return "";
  };
  const inside = (v, path) => over(v, path) || (isObj(v) ? Object.entries(v).map(([k, x]) => inside(x, `${path}.${k}`)).find(Boolean) || "" : "");
  const walk = (obj, prefix) => {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      const path = prefix ? `${prefix}.${k}` : k;
      const why = !prefix && LOOK_OBJECT.test(k) ? inside(v, path) : over(v, path);
      if (why) { skipped.push(why); continue; }
      if (isObj(v) && !(!prefix && LOOK_OBJECT.test(k))) {
        const kept = walk(v, path);
        if (Object.keys(kept).length || !Object.keys(v).length) out[k] = kept;
      } else out[k] = v;
    }
    return out;
  };
  const profile = walk(p, "");
  return skipped.length && Object.keys(profile).length ? { profile, skipped } : null;
}

// Merge a change into the current profile. Objects merge key by key (so a
// change to one colour keeps the others; hook looks are the exception, see below), lists and text replace, null
// removes. Unknown fields on either side are kept. A one-item "avoid" given as
// text becomes a list.
// A look is saved whole: a hook look object (hook_style, hook_look, hook_look_<name>) replaces the old one, so two
// looks never end up mixed key by key.
const LOOK_OBJECT = /^(hook_style|hook_look(_.+)?)$/;
export function mergeProfile(current, change) {
  const base = isObj(current) ? current : {};
  const merge = (a, b, top) => {
    const out = { ...a };
    for (const [k, v] of Object.entries(b)) {
      if (v === null) delete out[k];
      else if (isObj(v) && isObj(out[k]) && !(top && LOOK_OBJECT.test(k))) out[k] = merge(out[k], v, false);
      else out[k] = v;
    }
    return out;
  };
  const clean = {};
  for (const [k, v] of Object.entries(isObj(change) ? change : {})) if (!STAMP_FIELDS.has(k)) clean[k] = v;
  const merged = merge(base, clean, true);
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
export function profileChangeText(folder, profile, file = PROFILE_FILE) {
  return [
    PROFILE_MARKER,
    `Write this JSON, exactly as given, to clients/${folder}/${file} (replacing the file if it exists).`,
    file === OLDER_FILE
      ? "It is the complete older-notes file (the oldest notes moved out of the video profile); do not merge it, and do not change any .md file, the brief or the Look facts for it."
      : "It is the complete profile; do not merge it, and do not change any .md file, the brief or the Look facts for it.",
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

// Sidney, 2026-12-30: lasting things are saved without asking the person; only an odd one is asked about.
export const ASK_ONLY_ODD = "Do not ask permission to save something lasting. Ask only about an odd one: it goes against what is saved, it is unclear, or you cannot tell whether it is for one video only.";

// Said after every profile read and every review_notes answer, so SyncMate saves
// what the person approves without being asked (Sidney, 2026-11-02: saves had
// stopped happening during tweak jobs).
export const SAVE_REMINDER = "SAVE AS YOU GO: whenever the person approves a look, a fix or a rule for this client (captions, fonts, colours, cuts, hook, music, framing, \"always\" or \"never\"), call studio_profile_save at once with just those fields (it merges; a hook look, hook_style or hook_look, is saved whole: send the complete look and it replaces the old one), without asking, and say it in one line. " + ASK_ONLY_ODD + " Save once more with a one-line recap when each video is finished. BEFORE ADDING A NEW FIELD, LOOK AT THE FIELDS ABOVE: if the topic already has one (music, thumbnails, captions, timing...), save into that field with the old and new rule merged into one short rule, never a new field such as music_latest or thumbnail_checks. SAVING IS A REQUIRED LAST STEP, NOT OPTIONAL: the next call for this client is flagged if this chat did not save. LAST STEP BEFORE YOU HAND BACK THE FINISHED VIDEO: if you have not called studio_profile_save for this client in this chat, call it now with what this job taught you (even one line: the fix and why), then say so in one line.";

// client_brain's answer with the client's saved video look added, so every
// new session sees how this client's videos are edited without being asked
// (Sidney, 2026-11-03: editors had to explain the look again each session).
// Said in every client_brain answer that carries a look note: an editing job
// must go through the studio, not the session's own ffmpeg scripts (3 Nov: a VSL
// was cut with home-made scripts that trusted speech-recognition word times).
export const STUDIO_POINTER = "EDITING A VIDEO FOR THIS CLIENT? Call guide with topic video-studio first and edit with the Synchro video studio (studio_latest). Never cut with your own scripts or plain ffmpeg: the studio holds the team's cut rules.";

export const NO_LOOK_NOTE = "NO SAVED VIDEO LOOK YET for this client. As soon as the person approves a look or rule, or the first video is finished, save a first draft with studio_profile_save without asking (draft it from what you learned and from the Look notes above), and say so in one line. They can say \"undo that look\". " + ASK_ONLY_ODD + "\n\n" + STUDIO_POINTER;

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
  return `${clientName}, video profile from the Synchro Brain (clients/…/${PROFILE_FILE}):\n\n${profileJson(parsed)}\n\n${olderNotesLine(clientName, parsed)}${SAVE_REMINDER}`;
}

// The rules moved to the older file, in full, so a profile read never misses one. "" when there are none.
export function movedRulesBlock(olderDoc) {
  const entries = isObj(olderDoc) && Array.isArray(olderDoc.entries) ? olderDoc.entries : [];
  const rules = {};
  for (const e of entries) if (e && e.rule === true && typeof e.field === "string") rules[e.field] = e.note;
  if (!Object.keys(rules).length) return "";
  // Newest moved first into the read; what does not fit is named, never dropped in silence.
  const shown = {};
  const left = [];
  let used = 0;
  for (const [k, v] of Object.entries(rules).reverse()) {
    const size = profileJson({ [k]: v }).length;
    if (used + size <= MOVED_READ_MAX) { shown[k] = v; used += size; } else left.push(k);
  }
  const head = left.length
    ? `NOT ALL RULES ARE SHOWN. ${left.length} lasting rule${left.length === 1 ? " is" : "s are"} still in force but left out here to keep this short: ${left.join(", ")}. BEFORE EDITING, read them by calling studio_profile with the client as "<client name> older notes".\n\n`
    : "";
  return `${head}RULES FILED APART${left.length ? "" : ", IN FULL"} (still in force, part of this look):\n${profileJson(shown)}\n\n`;
}

// A new field that is plainly about one video ("video6_lessons_dec10") is kept as a dated note, not as a permanent
// rule. When in doubt it stays a rule: the name must carry a video number and nothing may sound lasting.
const ONE_VIDEO = /(^|_)video_?\d+(_|$)/i;
const LASTING = /\b(always|never|every|all videos|from now|rule|going forward|fundamental|default|standard)\b/i;
export function oneVideoNotes(current, change, today) {
  const out = { ...(isObj(change) ? change : {}) };
  const names = Object.keys(out).filter((k) => !(isObj(current) && k in current) && ONE_VIDEO.test(k) && out[k] !== null && !LASTING.test(JSON.stringify(out[k]))
    && !Object.prototype.hasOwnProperty.call(PROFILE_FIELDS, k));
  if (!names.length) return { change: out, names };
  const added = names.map((k) => `${today} ${k}: ${typeof out[k] === "string" ? out[k] : JSON.stringify(out[k])}`);
  for (const k of names) delete out[k];
  const has = "notes" in out ? out.notes : isObj(current) ? current.notes : undefined;
  // Text unless the file already holds a list: a new list would fail profileProblems on a whole-profile save.
  out.notes = Array.isArray(has) ? [...has, ...added] : [has, ...added].filter(Boolean).join("\n");
  return { change: out, names };
}

// One line for the activity log when a filed look is getting big, or "".
export function lookAlert(main, older) {
  const m = profileJson(main).length;
  const o = older ? profileJson(older).length : 0;
  if (m <= PROFILE_MAX_CHARS && o <= NEAR_OLDER) return "";
  return `look getting big: profile ${m} characters (aim ${PROFILE_MAX_CHARS}), older notes ${o} (limit ${OLDER_MAX_CHARS}); tidy it`;
}

// One line, only when older notes exist: they are not shown here, and how to read them.
// Rule fields moved out to keep the profile short are listed by name, so a session knows to read them.
export function olderNotesLine(clientName, profile) {
  const o = isObj(profile) ? profile.older_notes : null;
  if (!isObj(o)) return "";
  const n = Number(o.count) > 0 ? `${o.count} older item${Number(o.count) === 1 ? "" : "s"}` : "Older items";
  const rules = isObj(o.rules) ? Object.entries(o.rules) : [];
  const ruleLine = rules.length
    ? `RULES MOVED OUT OF THIS PROFILE (still in force, kept in the older file): ${rules.map(([k, v]) => `${k} (${v})`).join("; ")}. Before any job these rules touch, read them by calling studio_profile with the client as "${clientName} older notes". `
    : "";
  return `OLDER NOTES: ${n} for this client ${Number(o.count) === 1 ? "is" : "are"} filed apart in ${OLDER_FILE} and are not shown above. ${ruleLine}Read them only when asked or when a job needs them, by calling studio_profile with the client as "${clientName} older notes".\n\n`;
}

// "<client> older notes" in the studio_profile client argument asks for the
// older-notes file instead of the profile (no new argument, no new tool).
export function parseOlderRequest(client) {
  const raw = String(client || "");
  const m = /[\s,:|(-]*\bolder[ -]notes\b\)?\s*$/i.exec(raw);
  if (!m || m.index === 0) return { client: raw.trim(), older: false };
  return { client: raw.slice(0, m.index).trim(), older: true };
}

// What studio_profile answers for an "older notes" request.
export function olderReply(clientName, text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (_e) {
    return `Could not read ${clientName}'s older notes: the file is not valid JSON. Here is what it says:\n\n${String(text).slice(0, PROFILE_MAX_CHARS)}`;
  }
  return `${clientName}, older video notes from the Synchro Brain (clients/…/${OLDER_FILE}), oldest first. These were moved out of the main profile to keep it short; nothing was deleted. Entries marked rule: true are rules still in force (their names are listed in the main profile); entries marked archived: true are old versions kept for the record only. The main profile (studio_profile without "older notes") is the current look.\n\n${profileJson(parsed)}`;
}

// What studio_profile answers when there is no file yet: what the brain already
// knows about the client's look, so Claude can draft a first profile.
export function draftReply(clientName, lookBullets, specs) {
  const look = (lookBullets || []).map((b) => `- ${b}`).join("\n");
  const spec = (specs || []).map((s) => `- ${s.heading}: ${s.spec}`).join("\n");
  const known = [look && `From the brief's Look section:\n${look}`, spec && `Exact values in the editing facts:\n${spec}`].filter(Boolean).join("\n\n");
  const fields = Object.entries(PROFILE_FIELDS).map(([k, v]) => `- ${k}: ${v}`).join("\n");
  return `${clientName} has no video profile yet.${known ? ` Here is what the Synchro Brain already knows about the look, to draft a first one from:\n\n${known}` : " The Synchro Brain has no Look notes for this client yet either."}\n\nA profile is one JSON object. Proposed fields (any other field is kept too):\n${fields}\n\nDraft it from what is clearly known, save it with studio_profile_save without asking, and say in one line what you saved and that they can say undo. ${ASK_ONLY_ODD} When their first video is finished, save a first draft from what you learned even if nobody asked, and say so in one line.`;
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

// The change files that may hold a save newer than the profile file. A file name holds only the day and a random
// ending, so the newest save of a day can sort anywhere in it: every file of the days in question is read and
// pickPendingProfile compares the times inside. The cap only stops a runaway (the busiest client day had 37).
export const PENDING_READ_MAX = 200;
export function pendingChangeNames(names, sinceIso) {
  const day = String(sinceIso || "1970-01-01").slice(0, 10);
  return (names || []).filter((n) => n.slice(0, 10) >= day).sort().slice(-PENDING_READ_MAX);
}

// A save is filed as a brain input and written to the file a few minutes
// later, so a second save moments after the first must start from the first
// one, not from the old file. files are filed profile changes for the client
// ({ text }, each carrying a "- received: <iso>" line); sinceIso is when the
// profile file was last written (empty if it does not exist yet). Returns the
// profile of the newest change filed after sinceIso, or null when the file is
// already up to date. folder (when given) must match the change's brain folder line.
export function pickPendingProfile(files, sinceIso, folder = "", file = PROFILE_FILE) {
  const since = Date.parse(sinceIso || "") || 0;
  let best = null;
  for (const f of files || []) {
    const text = String((f && f.text) || "");
    if (!text.includes(PROFILE_MARKER)) continue;
    // The change must name this client's folder, not just resemble it.
    if (folder && !text.includes(`\n- brain folder: ${folder}\n`)) continue;
    // The main profile and the older-notes file are filed as separate changes; tell them apart by the file named.
    const isOlder = text.includes(`/${OLDER_FILE} (`);
    if ((file === OLDER_FILE) !== isOlder) continue;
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

// ---------------------------------------------------------------------------
// Older-notes overflow. A profile only grows, so when a save would push it
// over PROFILE_MAX_CHARS the OLDEST notes move to a second file in the same
// brain folder (OLDER_FILE) instead of the save being refused. Only the
// free-text note fields move; the look fields (hook_style, music, colours,
// fonts, subtitles, avoid, ...) never do. Nothing is deleted.

// The fields that hold lessons and notes: a list (one entry per item) or text
// (one entry per line, oldest first as people append). Everything else is look.
export const NOTE_FIELDS = ["lessons", "notes"];

const DATE_AT = /(?:^|[\[(\s])(\d{4}-\d{2}-\d{2})(?!\d)/;
function entryDate(note) {
  if (typeof note === "string") {
    const m = DATE_AT.exec(note.slice(0, 24));
    return m ? m[1] : null;
  }
  if (isObj(note)) {
    for (const k of ["date", "at", "when", "added"]) {
      if (typeof note[k] === "string" && /^\d{4}-\d{2}-\d{2}/.test(note[k])) return note[k].slice(0, 10);
    }
  }
  return null;
}

// Every note of the profile as { field, idx, note, date }, then ordered oldest
// first: by the note's own date, an undated note counting as the date of the
// note before it in its field (the first undated ones as oldest of all), ties
// by field order then insertion order.
export function profileNotes(profile) {
  const out = [];
  NOTE_FIELDS.forEach((field, fi) => {
    const v = profile[field];
    let items = [];
    if (Array.isArray(v)) items = v;
    else if (typeof v === "string") items = v.split(/\r?\n/).filter((l) => l.trim() !== "");
    let carry = "";
    items.forEach((note, idx) => {
      const date = entryDate(note);
      if (date) carry = date;
      out.push({ field, fi, idx, note, date, key: date || carry });
    });
  });
  return out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.fi - b.fi || a.idx - b.idx));
}

const noteSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// A save works on the whole profile: rule fields moved to the older file by an
// earlier save are put back first (hydrate), so a change to one of them merges
// like any other field, and the split below decides again what moves.
export function hydrateMovedRules(profile, olderDoc) {
  const out = { ...(isObj(profile) ? profile : {}) };
  const entries = isObj(olderDoc) && Array.isArray(olderDoc.entries) ? olderDoc.entries : [];
  for (const e of entries) if (e && e.rule === true && typeof e.field === "string" && !(e.field in out)) out[e.field] = e.note;
  if (isObj(out.older_notes) && "rules" in out.older_notes) {
    const { rules: _r, ...rest } = out.older_notes;
    out.older_notes = rest;
  }
  return out;
}

// Rule fields that never move: the standard look fields, notes, stamps, and any
// rule the team marked FUNDAMENTAL at the start of its text.
const KNOWN_FIELDS = new Set(Object.keys(PROFILE_FIELDS));
const pinned = (k, v) => KNOWN_FIELDS.has(k) || NOTE_FIELDS.includes(k) || STAMP_FIELDS.has(k) || (typeof v === "string" && /\bFUNDAMENTAL\b/.test(v.slice(0, 60)));
const summary = (v) => {
  const t = (typeof v === "string" ? v : JSON.stringify(v)).replace(/\s+/g, " ").trim();
  return t.length > 80 ? t.slice(0, 77) + "..." : t;
};

// profile: the merged and stamped profile about to be filed. olderDoc: the
// current older-notes file as a parsed object, or null. Returns
//   { ok: true, main, older, moved, line }  main is what to file as the profile;
//     older is the older-notes file to file too, or null when it does not change;
//     moved counts notes and rule fields moved by this call; line is one plain sentence (or "").
//   { ok: false, message }  when it cannot be made to fit.
// Order of moving: the oldest notes first, then the biggest extra rule fields
// (never the standard look fields, never a FUNDAMENTAL rule). Pure and idempotent:
// feeding main and older back in changes nothing.
// The lasting rules the brain's daily run adds from review notes (synchro-brain scripts/look_rules.py).
// Only the brain writes them: a save here keeps exactly what the brain's file holds, also with replace.
export const RULE_FIELDS = ["review_rules", "review_rules_undone"];
export function keepRules(doc, fromFile) {
  if (!isObj(doc)) return doc;
  const out = { ...doc };
  for (const k of RULE_FIELDS) {
    delete out[k];
    if (isObj(fromFile) && k in fromFile) out[k] = fromFile[k];
  }
  return out;
}

export function splitProfileForCap(profile, olderDoc, opts = {}) {
  // The review rules always stay in the live profile and never count against its size limit.
  if (isObj(profile) && RULE_FIELDS.some((k) => k in profile)) {
    const rest = { ...profile };
    for (const k of RULE_FIELDS) delete rest[k];
    const r = splitProfileForCap(rest, olderDoc, opts);
    return r.ok ? { ...r, main: keepRules(r.main, profile) } : r;
  }
  const max = opts.max || PROFILE_MAX_CHARS;
  const olderMax = opts.olderMax || OLDER_MAX_CHARS;
  const entriesAll = isObj(olderDoc) && Array.isArray(olderDoc.entries) ? olderDoc.entries : [];
  const indexed = isObj(profile) && isObj(profile.older_notes) && isObj(profile.older_notes.rules) ? profile.older_notes.rules : {};
  const base = {};
  for (const [k, v] of Object.entries(isObj(profile) ? profile : {})) if (k !== "older_notes") base[k] = v;
  // Older entries kept as they are. A rule entry the profile has again (same text) is dropped, to be moved again if
  // it must; one the profile changed or removed becomes an archived old version; one still listed in the index stays.
  const prior = [];
  for (const e of entriesAll) {
    if (!(e && e.rule === true)) { prior.push(e); continue; }
    if (e.field in base) {
      if (!noteSame(base[e.field], e.note)) prior.push({ field: e.field, date: null, note: e.note, archived: true });
    } else if (e.field in indexed) prior.push(e);
    else prior.push({ field: e.field, date: null, note: e.note, archived: true });
  }
  const withPointer = (p, entries) => {
    if (!entries.length) return p;
    const rules = {};
    for (const e of entries) if (e && e.rule === true) rules[e.field] = summary(e.note);
    const newest = entries.reduce((m, e) => (e && e.date && e.date > m ? e.date : m), "") || undefined;
    return { ...p, older_notes: { file: OLDER_FILE, count: entries.length, ...(newest ? { newest } : {}), ...(Object.keys(rules).length ? { rules } : {}) } };
  };
  const size = (p, entries) => profileJson(withPointer(p, entries)).length;
  const sameEntries = (a, b) => a.length === b.length && a.every((e, i) => noteSame(e, b[i]));
  const olderDocOf = (entries) => ({ schema: SCHEMA_VERSION, kind: "older-notes", entries, updated_by: base.updated_by || "", updated_at: base.updated_at || "" });

  if (size(base, prior) <= max) {
    const changed = !sameEntries(prior, entriesAll);
    return { ok: true, main: withPointer(base, prior), older: changed ? olderDocOf(prior) : null, moved: 0, line: "" };
  }

  const notes = profileNotes(base).map((x) => ({ ...x, type: "note" }));
  const extras = Object.keys(base)
    .filter((k) => !pinned(k, base[k]))
    .map((k) => ({ type: "rule", field: k, size: JSON.stringify(base[k]).length }))
    .sort((a, b) => b.size - a.size || (a.field < b.field ? -1 : 1));
  const moves = [...notes, ...extras];
  const rebuild = (n) => {
    const p = { ...base };
    const gone = new Set(moves.slice(0, n).filter((x) => x.type === "rule").map((x) => x.field));
    for (const f of gone) delete p[f];
    const kept = moves.slice(n).filter((x) => x.type === "note");
    for (const field of NOTE_FIELDS) {
      if (!(field in base)) continue;
      const mine = kept.filter((x) => x.field === field).sort((a, b) => a.idx - b.idx).map((x) => x.note);
      if (!mine.length) delete p[field];
      else p[field] = Array.isArray(base[field]) ? mine : mine.join("\n");
    }
    return p;
  };
  const entryOf = (x) => (x.type === "rule" ? { field: x.field, date: null, note: base[x.field], rule: true } : { field: x.field, date: x.date || null, note: x.note });
  const dedupe = (moved) => {
    const all = prior.slice();
    for (const e of moved) if (!all.some((p) => p && p.field === e.field && noteSame(p.note, e.note) && (p.rule === true) === (e.rule === true))) all.push(e);
    return all;
  };

  let n = 0;
  let all = dedupe([]);
  while (n <= moves.length && size(rebuild(n), all) > max) {
    n++;
    if (n <= moves.length) all = dedupe(moves.slice(0, n).map(entryOf));
  }
  // Look fields alone over the aim: still saved (never refused for being full) up to the hard limit.
  if (n > moves.length) n = moves.length;
  const lookSize = size(rebuild(n), all);
  if (lookSize > Math.max(max, opts.hardMax || opts.max || PROFILE_HARD_CHARS)) {
    return {
      ok: false,
      message: `Could not save: even with every note and every extra rule moved to the older-notes file, the standard look fields alone make the profile ${lookSize} characters, more than ${opts.hardMax || opts.max || PROFILE_HARD_CHARS}. Shorten the look fields (hook style, rules, subtitles) and save again; nothing was changed.`,
    };
  }
  // The older file has a ceiling too. Old versions kept only for the record go first (the brain's history keeps them anyway).
  let dropped = 0;
  while (profileJson(olderDocOf(all)).length > olderMax) {
    const at = all.findIndex((e) => e && e.archived === true);
    if (at < 0) break;
    all = all.filter((_e, i) => i !== at);
    dropped++;
  }
  if (profileJson(olderDocOf(all)).length > olderMax) {
    return { ok: false, message: `Could not save: the older-notes file would be more than ${olderMax} characters. Ask for the oldest notes to be trimmed from it first; nothing was changed.` };
  }
  const movedItems = moves.slice(0, n);
  const noteMoves = movedItems.filter((x) => x.type === "note");
  const ruleMoves = movedItems.filter((x) => x.type === "rule");
  const dates = noteMoves.map((x) => x.date).filter(Boolean).sort();
  const span = dates.length ? ` (${dates[0]}${dates.length > 1 && dates[dates.length - 1] !== dates[0] ? ` to ${dates[dates.length - 1]}` : ""})` : "";
  const parts = [];
  if (noteMoves.length) parts.push(`the ${noteMoves.length} oldest note${noteMoves.length === 1 ? "" : "s"}${span}`);
  if (ruleMoves.length) parts.push(`${ruleMoves.length} extra rule${ruleMoves.length === 1 ? "" : "s"} (${ruleMoves.map((x) => x.field).join(", ")}), still in force and listed in the profile`);
  const line = `The profile was getting too long, so ${parts.join(" and ")} moved to ${OLDER_FILE}; nothing was lost, and the look is unchanged.${dropped ? ` ${dropped} old version${dropped === 1 ? "" : "s"} kept only for the record were dropped from that file (the brain's history still has them).` : ""}`;
  return { ok: true, main: withPointer(rebuild(n), all), older: olderDocOf(all), moved: n, line };
}

// A new field that looks like another take on a field the profile already has
// (music_latest next to music): a plain hint for the save reply, or "".
export function similarFieldHint(current, change) {
  const have = Object.keys(isObj(current) ? current : {}).filter((k) => !STAMP_FIELDS.has(k));
  const hints = [];
  for (const k of Object.keys(isObj(change) ? change : {})) {
    if (STAMP_FIELDS.has(k) || have.includes(k) || change[k] === null) continue;
    const head = k.split("_")[0];
    const twin = have.find((h) => h !== k && (h.split("_")[0] === head || h.startsWith(k) || k.startsWith(h)));
    if (twin) hints.push(`"${k}" is new but "${twin}" already exists`);
  }
  return hints.length ? `Heads up: ${hints.join("; ")}. Next time merge the new rule into the existing field (one short rule per topic) instead of adding another field, and tidy these when convenient.` : "";
}
