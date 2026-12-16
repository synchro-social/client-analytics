// Automatic saving, piece 2: every video profile, video kit and graphic kit save also files a dated copy in that client's
// Client Vault, so the Vault never goes stale. One file per kind per day under context/saves/ (a later save the same day
// replaces that day's file; the Vault keeps its versions). The real versions stay where they are: this copy is for reading.
// Plain JavaScript with no Deno parts, so a unit test can run it. Never throws.
import { looksLikeKey } from "./sharedtools.mjs";

const KINDS = { profile: "video-profile", kit: "video-kit", graphic: "graphic-kit" };
const NAMES = { profile: "video profile", kit: "video kit", graphic: "graphic kit" };
const MAX_BODY = 400000;

const inner = (args) => (args && typeof args.args === "object" && args.args && !Array.isArray(args.args) ? args.args : {});
const str = (v) => (typeof v === "string" ? v.trim() : "");

// What to copy for a finished save, or null (not a save, a refused save, no client, or text that looks like a key).
// Returns { client, slug (true when client is already the vault slug), kind, file, body }.
export function copyPlan(tool, args, reply, now) {
  const a = args && typeof args === "object" ? args : {};
  const text = String(reply == null ? "" : reply);
  const when = new Date(now === undefined ? Date.now() : now).toISOString();
  const day = when.slice(0, 10);
  let kind = null, client = "", slug = false, content = "", extra = "";
  if (tool === "studio_profile_save") {
    if (!/Saved and read back: it matches\./.test(text)) return null;
    const at = text.indexOf("This is what was sent:");
    if (at < 0) return null;
    kind = "profile"; client = str(a.client); content = text.slice(at + "This is what was sent:".length).trim();
  } else if (tool === "studio_action") {
    const action = str(a.action).toLowerCase();
    const i = inner(a);
    if (action === "tool_save") {
      if (!/^(Saved|Updated) the shared tool/.test(text)) return null;
      kind = "kit"; client = str(i.client);
      extra = `Name: ${str(i.name)}\nWhat: ${str(i.what)}\nUse: ${str(i.use)}\n\n`;
      content = typeof i.bundle === "string" ? i.bundle : "";
    } else if (action === "graphic_kit_save") {
      let j = null;
      try { j = JSON.parse(text); } catch { /* not JSON */ }
      if (!j || j.ok !== true) return null;
      kind = "graphic"; client = str(j.client_slug) || str(i.client_slug).toLowerCase(); slug = true; // the slug the save cleaned, never the raw one
      extra = `Version: ${j.version}\n\n`;
      content = typeof i.kit === "string" ? i.kit : JSON.stringify(i.kit, null, 2);
    }
  }
  if (!kind || !client || !content) return null;
  if (looksLikeKey(content) || looksLikeKey(extra)) return null;
  const body = `# ${NAMES[kind]}, copy of ${day}\nA read-only copy of the ${NAMES[kind]} as saved at ${when.slice(11, 16)} UTC on ${day} (the last save that day). The live one is kept in its own place and can differ if it was saved again later.\n\n${extra}${content}\n`;
  if (body.length > MAX_BODY) return null;
  return { client, slug, kind, file: `saves/${KINDS[kind]}-${day}.md`, body };
}

// deps: { vault(action, args) -> reply text (vault.mjs), resolve(client) -> vault slug or null, enabled? }
export async function saveCopy(deps, plan) {
  try {
    if (!plan) return "skipped";
    if (deps.enabled === false) return "off";
    const slug = plan.slug ? plan.client : await deps.resolve(plan.client);
    if (!slug) return "no client";
    const saved = await deps.vault("vault_save", { client: slug, area: "context", name: plan.file, text: plan.body });
    return /"saved"/.test(saved) ? "copied" : "not saved";
  } catch {
    return "failed";
  }
}
