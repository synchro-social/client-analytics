// Activity line in the Client Vault: after a SyncMate call that works on one client, one line is added to that
// client's file context/activity-log.md (time, who, tool, what). It reuses vault.mjs, so it goes through the
// client-vault function with the CALLER's own pass. It never blocks or breaks the main call (the caller runs it in
// the background and every failure here is swallowed), and the line is built from fixed words only: no arguments,
// no links, no file contents, no money. Plain JavaScript so a unit test can run it.

export const ACTIVITY_FILE = "activity-log.md";
export const MAX_LINES = 150;
const HEADER = [
  "# Activity log",
  "One line per SyncMate call about this client: when (UTC), who, which tool, what. No links, files or money. Newest at the bottom; only the last " + MAX_LINES + " lines are kept.",
  "",
];

// What a tool does, in fixed words. A tool not listed here gets "used <tool>".
const SUMMARY = {
  client_brain: "read the brain",
  client_style: "read the style",
  client_record: "read the client record",
  client_filming_plan: "read the filming plan",
  brain_change: "saved a brain change",
  studio_profile: "read the video profile",
  studio_profile_save: "saved the video profile",
  pipeline_pass: "asked for a filming pipeline pass",
  feedback_note: "saved a feedback note",
};
const SKIP_TOOLS = new Set(["clients"]);
const SAFE = /[^a-z0-9_]/g;

// The client a call is about, or null when it names none or must not be logged (vault calls, check-ins).
export function activityTarget(tool, args) {
  const name = String(tool || "");
  if (!name || SKIP_TOOLS.has(name)) return null;
  const a = args && typeof args === "object" ? args : {};
  if (name === "studio_action") {
    const action = String(a.action || "").trim().toLowerCase().replace(SAFE, "");
    if (!action || action.startsWith("vault_") || action.startsWith("checkin")) return null;
    const inner = a.args && typeof a.args === "object" ? a.args : {};
    const c = typeof inner.client === "string" && inner.client.trim() ? inner.client : typeof inner.client_slug === "string" ? inner.client_slug : "";
    return c.trim() ? { client: c.trim(), tool: name, action, slug: typeof inner.client === "string" && inner.client.trim() ? false : true } : null;
  }
  const c = typeof a.client === "string" ? a.client.trim() : "";
  return c ? { client: c, tool: name, action: "", slug: false } : null;
}

export function activityLine(now, who, target) {
  const when = new Date(now).toISOString().slice(0, 16).replace("T", " ") + " UTC";
  const person = String(who || "").replace(/[^A-Za-z0-9 .'-]/g, "").trim().slice(0, 40) || "someone";
  const tool = String(target.tool).replace(SAFE, "").slice(0, 40);
  const what = target.action ? `ran ${target.action.slice(0, 40)}` : SUMMARY[target.tool] || `used ${tool}`;
  return `- ${when} | ${person} | ${tool}${target.action ? " " + target.action.slice(0, 40) : ""} | ${what}`;
}

// Add a line to the end of the file text, keeping the header and the last MAX_LINES lines.
export function appendLine(existing, line) {
  const lines = String(existing || "").split("\n").filter((l) => l.startsWith("- "));
  lines.push(line);
  return HEADER.join("\n") + "\n" + lines.slice(-MAX_LINES).join("\n") + "\n";
}

// deps: { vault(action, args) -> reply text (vault.mjs), resolve(target) -> vault client slug or null,
//         who, now(), enabled? }. Never throws.
export async function logActivity(deps, tool, args) {
  try {
    if (deps.enabled === false) return "off";
    const target = activityTarget(tool, args);
    if (!target) return "skipped";
    const slug = target.slug ? target.client : await deps.resolve(target);
    if (!slug) return "no client";
    const path = `clients/${slug}/context/${ACTIVITY_FILE}`;
    const read = await deps.vault("vault_read", { path });
    let existing = "";
    if (/^The Client Vault said no \(404\)/.test(read)) existing = "";
    else {
      let j = null;
      try { j = JSON.parse(read); } catch { /* not JSON */ }
      // Anything else (an error, a cut or odd answer): leave the file alone rather than overwrite it.
      if (!j || typeof j.text !== "string") return "unreadable";
      existing = j.text;
    }
    const text = appendLine(existing, activityLine(deps.now ? deps.now() : Date.now(), deps.who, target));
    const saved = await deps.vault("vault_save", { client: slug, area: "context", name: ACTIVITY_FILE, text });
    return /"saved"/.test(saved) ? "logged" : "not saved";
  } catch {
    return "failed";
  }
}
