// The team's toolkit downloads, served by the connector's "toolkit_latest"
// tool (and "studio_latest", kept as an alias for toolkit "studio"). Plain
// JavaScript with no Deno parts, so a unit test can run it (index.ts imports
// it and passes in the storage reads and the log).
//
// The zips live in the PRIVATE Supabase Storage bucket "studio": one
// synchro-video-studio-<version>.zip per version, plus a small latest.json
// ({"version": "...", "file": "...", "notes": "..."}) naming the current one.
// Sidney uploads both in the dashboard; the connector only reads. Every call is
// logged in hf_studio_downloads (who, when, which version was given out), so
// the team can see who is on which version.
//
// Toolkits (since 2026-10-17, item 1 PR 2). Each toolkit has its own place in
// the same bucket and its own latest.json:
//   studio        the folder studio/ (since 2026-10-17); while studio/ has no
//                 latest.json the top of the bucket is read, as before, so
//                 the files can be moved at any time. Zips named
//                 synchro-video-studio-<version>.zip
//   filming-plan  the folder filming-plan/; zips named
//                 synchro-filming-plan-<version>.zip
// A studio log row is exactly the row it was before toolkits existed (the
// table's toolkit column defaults to "studio"); every other toolkit's row
// carries its name.

export const STUDIO_BUCKET = "studio";
export const LATEST_FILE = "latest.json";
// A signed link is valid about 10 minutes.
export const LINK_SECONDS = 600;

export const VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z._-]{0,39}$/;
export const NOTES_MAX = 2000;
// A studio zip at the top of the bucket: no "/", so no folder and no "..".
export const STUDIO_FILE_RE = /^synchro-video-studio-[0-9A-Za-z._-]{1,40}\.zip$/;

export const NO_VERSION =
  "No studio version uploaded yet. Ask the account owner to upload the studio zip and latest.json to the studio/ folder of the studio bucket.";

// The file name used when latest.json gives none.
export function studioFileFor(version) {
  return `synchro-video-studio-${version}.zip`;
}

export const TOOLKITS = {
  studio: {
    prefix: "studio/",
    // Read when studio/latest.json is missing: the old place, the top of the bucket.
    fallbackPrefix: "",
    fileRe: STUDIO_FILE_RE,
    fileFor: studioFileFor,
    pattern: "synchro-video-studio-<version>.zip",
    noVersion: NO_VERSION,
  },
  "filming-plan": {
    prefix: "filming-plan/",
    fileRe: /^synchro-filming-plan-[0-9A-Za-z._-]{1,40}\.zip$/,
    fileFor: (version) => `synchro-filming-plan-${version}.zip`,
    pattern: "synchro-filming-plan-<version>.zip",
    noVersion: "No filming-plan toolkit version uploaded yet. Ask the account owner to upload the toolkit zip and latest.json to the filming-plan/ folder of the studio bucket.",
  },
  // Jeremy AI, the live sales-call coach (Mac and Windows). The app itself asks for this to
  // update, so latest.json is what decides when a new version reaches the team.
  "jeremy-ai": {
    prefix: "jeremy-ai/",
    fileRe: /^jeremy-ai-[0-9A-Za-z._-]{1,40}\.zip$/,
    fileFor: (version) => `jeremy-ai-${version}.zip`,
    pattern: "jeremy-ai-<version>.zip",
    noVersion: "Jeremy AI is not uploaded yet. Ask the account owner to run the jeremy-ai-release workflow in synchro-pipelines.",
  },
  // The team's Whisper dictation app (Windows). One fixed zip, no latest.json:
  // `fixed` is what latest.json would say.
  whisper: {
    prefix: "whisper/",
    fileRe: /^SynchroWhisper-Windows\.zip$/,
    fileFor: () => "SynchroWhisper-Windows.zip",
    pattern: "SynchroWhisper-Windows.zip",
    noVersion: "The Whisper app is not uploaded yet. Ask the account owner to upload SynchroWhisper-Windows.zip to the whisper/ folder of the studio bucket.",
    fixed: {
      version: "2",
      file: "SynchroWhisper-Windows.zip",
      notes: "Windows only. Unzip, double-click Install Whisper.bat (the installer downloads the speech model, a few minutes). Ctrl+Space starts and stops dictating; text pastes where the cursor is. Runs on the computer, nothing is sent anywhere.",
    },
  },
};
export const TOOLKIT_NAMES = Object.keys(TOOLKITS);

// latest.json as text in, either { version, file, notes } or { error }.
// kit: one of TOOLKITS (studio when left out).
export function parseLatest(text, kit = TOOLKITS.studio) {
  let j;
  try {
    j = JSON.parse(String(text ?? ""));
  } catch (_e) {
    return { error: "latest.json is not valid JSON" };
  }
  if (!j || typeof j !== "object" || Array.isArray(j)) return { error: "latest.json is not an object" };
  const version = typeof j.version === "string" ? j.version.trim() : "";
  if (!VERSION_RE.test(version)) return { error: "latest.json has no valid version" };
  // The file is taken as given (the uploaded names carry a "v", e.g. -v0.1.zip)
  // when it is a studio zip at the top of the bucket; only when it is absent is
  // it worked out from the version.
  const given = typeof j.file === "string" ? j.file.trim() : "";
  const file = given || kit.fileFor(version);
  if (!kit.fileRe.test(file) || file.includes("..")) {
    const where = kit.prefix ? `in the ${kit.prefix} folder` : "at the top of the bucket";
    return { error: `latest.json names "${file.slice(0, 80)}", expected a ${kit.pattern} ${where}` };
  }
  const notes = typeof j.notes === "string" ? j.notes.trim().slice(0, NOTES_MAX) : "";
  return { version, file, notes };
}

// The log row for one call. version and file are null when nothing was given out.
// toolkit is left out for "studio" (the column's default), so a studio row is
// byte for byte what it was before toolkits existed.
export function downloadRow({ member, who, version, file, toolkit }) {
  const row = {
    member_name: String(member ?? "").slice(0, 80),
    who: who ? String(who).slice(0, 40) : null,
    version: version || null,
    file: file || null,
  };
  if (toolkit && toolkit !== "studio") row.toolkit = toolkit;
  return row;
}

// The whole tool. deps:
//   exists(name)            -> Promise<boolean>   (is that object in the bucket?)
//   readText(name)          -> Promise<string>
//   sign(name, seconds)     -> Promise<string>    (a signed download link)
//   log(row)                -> void               (fire and forget; never awaited for the answer)
// Any dep may throw; the reply then starts with "Could not", which the
// activity log reads as a failure.
export async function studioLatest(deps, { member, who }) {
  return await toolkitLatest(deps, "studio", { member, who });
}

// The same for any toolkit by name. All bucket names passed to deps carry the
// toolkit's folder (none for studio). An unknown name is logged nowhere.
export async function toolkitLatest(deps, name, { member, who }) {
  const kitName = typeof name === "string" ? name.trim().toLowerCase() : "";
  const kit = Object.prototype.hasOwnProperty.call(TOOLKITS, kitName) ? TOOLKITS[kitName] : null;
  if (!kit) return `Give name: ${TOOLKIT_NAMES.map((n) => `"${n}"`).join(" or ")}. "studio" is the video studio (any video work, installed with studio_latest), "filming-plan" is the filming plan toolkit, "jeremy-ai" is the sales-call coach app and "whisper" is the Windows dictation app.`;
  let prefix = kit.prefix;
  const at = (f) => prefix + f;
  const say = (text, version, file) => {
    try {
      deps.log(downloadRow({ member, who, version, file, toolkit: kitName }));
    } catch (_e) {
      // the log must never break the tool
    }
    return text;
  };
  let present;
  try {
    present = await deps.exists(at(kit.fixed ? kit.fixed.file : LATEST_FILE));
  } catch (e) {
    return say(`Could not read the studio bucket (${errText(e)}). Try again in a minute; if it keeps failing, tell the account owner.`);
  }
  if (!present && typeof kit.fallbackPrefix === "string") {
    prefix = kit.fallbackPrefix;
    try {
      present = await deps.exists(at(LATEST_FILE));
    } catch (e) {
      return say(`Could not read the studio bucket (${errText(e)}). Try again in a minute; if it keeps failing, tell the account owner.`);
    }
  }
  if (!present) return say(kit.noVersion);
  let latest;
  try {
    latest = kit.fixed ? parseLatest(JSON.stringify(kit.fixed), kit) : parseLatest(await deps.readText(at(LATEST_FILE)), { ...kit, prefix });
  } catch (e) {
    return say(`Could not read latest.json (${errText(e)}). Tell the account owner.`);
  }
  if (latest.error) return say(`Could not use latest.json: ${latest.error}. Tell the account owner.`);
  let url;
  try {
    url = await deps.sign(at(latest.file), LINK_SECONDS);
  } catch (e) {
    return say(`Could not make a download link for ${latest.file} (${errText(e)}). Tell the account owner the file may be missing from the ${prefix ? prefix + " folder of the " : ""}studio bucket.`);
  }
  if (typeof url !== "string" || !/^https:\/\//.test(url)) {
    return say(`Could not make a download link for ${latest.file}. Tell the account owner.`);
  }
  const body = { version: latest.version, download_url: url, notes: latest.notes, expires: "in about 10 minutes" };
  return say(JSON.stringify(body), latest.version, latest.file);
}

function errText(e) {
  return String((e && e.message) || e || "unknown error").replace(/\s+/g, " ").slice(0, 200);
}
