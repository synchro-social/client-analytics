// as_link (22 Dec 2026): studio_profile and review_notes can hand their JSON back as a short-lived download link, so a
// session does not have to type it out again. The caller gets only what the same call would have shown; the file sits in
// a private bucket under an unguessable name. Plain JavaScript with no Deno parts, so a unit test can run it.
import { actionArgs, actionName } from "./studioaction.mjs";

export const LINK_SECONDS = 3600;

export const wantsLink = (name, args) => {
  const v = name === "studio_profile" ? args?.as_link
    : name === "studio_action" && actionName(args?.action) === "review_notes" ? actionArgs(args?.args).as_link : false;
  return v === true || v === "true";
};

// store(json) uploads and returns the signed link. An answer with no JSON in it (a refusal, a first draft) is left alone,
// and so is any answer when the upload fails.
export async function asLink(text, store) {
  const s = String(text == null ? "" : text);
  const start = s.search(/^\{/m);
  if (start < 0) return s;
  const close = s.indexOf("\n}", start);
  if (close < 0) return s;
  const json = s.slice(start, close + 2);
  let parsed, url;
  try { parsed = JSON.parse(json); url = await store(json); } catch (_e) { return s; }
  if (!url) return s;
  // Reminders that live inside the JSON stay in front of the session.
  const notes = [parsed.save_owed, parsed.save_to_profile].filter(Boolean).map((n) => `${n}\n\n`).join("");
  return `${notes}${s.slice(0, start)}The JSON is in this file (link works for 1 hour; download it, do not paste it around): ${url}${s.slice(close + 2)}`;
}
