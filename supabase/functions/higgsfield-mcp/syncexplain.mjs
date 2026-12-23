// guide "syncexplain" (23 Dec 2026): the guide text is an hf_guides row; the slide script is ONE shared copy in the
// Brain repository (team-skills/syncexplain/). Every call reads it fresh and hands it over as short-lived private
// download links, so nobody types it out and nobody keeps an old one. Plain JavaScript with no Deno parts, so a
// unit test can run it: index.ts passes read(path) -> text and store(text) -> link.

export const SCRIPT_TOPIC = "syncexplain";
export const SCRIPT_DIR = "team-skills/syncexplain/";
export const SCRIPT_FILES = ["syncexplain.js", "slides-example.js"];

export async function withScriptLinks(topic, text, deps) {
  if (topic !== SCRIPT_TOPIC) return text;
  try {
    const links = await Promise.all(SCRIPT_FILES.map(async (f) => {
      const body = await deps.read(SCRIPT_DIR + f);
      if (!String(body || "").trim()) throw new Error(`${f} is empty`);
      const url = await deps.store(body);
      if (!url) throw new Error(`no link for ${f}`);
      return `- ${f}: ${url}`;
    }));
    return `${text}\n\nThe newest script (links work for 1 hour; download into a new empty folder, do not retype or reuse an older copy):\n${links.join("\n")}`;
  } catch (e) {
    return `${text}\n\nThe slide script could not be fetched just now (${String((e && e.message) || e).slice(0, 120)}). Ask again in a minute. Do not draw the slides another way.`;
  }
}
