// Client context for the team's chat app: the client list, a client's
// filming plan (the Google Doc SyncView links in filming_plans, read as text
// the same way production-write does), and the client's written voice and
// title guidance from the Synchro Brain (same repository and token the
// brain Edge Function uses). The one write is brainChange, which files a
// change exactly like SyncView's "Send a change" button (shared code in
// ../brain/change.mjs); it never edits a fact file.

import type { SupabaseClient } from "npm:@supabase/supabase-js@2.49.8";
import { findClientFolder, parseAudience, parseBrainFacts } from "../brain/parse.mjs";
import { b64, MAX_CHANGE_CHARS, changePath, recordChange } from "../brain/change.mjs";
import { brainConfigured, brainFetch } from "../_shared/brain-repo.mjs";
import { handbookChangeReply, handbookChangeText, handbookPagesIn, handbookPageName, handbookPath, handbookReply } from "./handbook.mjs";
import { SIDE_FILES, brainView, foundNothing, missedTopicRow, parsePendingSave, sideFileNote, sideFileView, sidePointers, sideTopic } from "./brainview.mjs";
import { briefCard, hookBriefText, putCard } from "./briefcard.mjs";
import { outcomeOf } from "./who.mjs";
import { checkQuestionId, markAnswered, questionFor, reopenQuestion } from "./questions.mjs";
const SAY_WHAT_CHANGED = "Say what changed first: send the new fact in plain words as the what_changed argument, for example {\"client\": \"<client>\", \"what_changed\": \"<the fact, as the person said it>\"}. Nothing was saved.";

type Plan = { client_slug: string; client_name: string; doc_id: string; plan_months: string };

const PLAN_MAX_CHARS = 40_000;
const BRIEF_MAX_CHARS = 20_000;
// For titles only: voice.md whole, plus editing.md facts about thumbnail or
// on-screen wording. Visual specs (fonts, colours, layout) are deliberately
// left out: the designer's latest Canva thumbnail is the source for those.
const TITLE_FACTS = /thumbnail|on-screen|title|hook/i;

function norm(s: string): string {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

// Every client the tools know: the ones with a filming plan row, plus every active client on SyncView's roster. A new
// client has no plan row until one is linked, and used to be refused by every tool as "Which client?" until then.
async function plans(db: SupabaseClient): Promise<Plan[]> {
  const [planRows, roster] = await Promise.all([
    db.from("filming_plans").select("client_slug,client_name,doc_id,plan_months").order("client_name"),
    db.from("clients").select("slug,display_name").eq("active", true).eq("kind", "client"),
  ]);
  if (planRows.error) throw new Error("Could not read the client list.");
  if (roster.error) console.error("client roster read failed:", roster.error.message);
  const all = (planRows.data || []) as Plan[];
  const known = new Set(all.map((p) => p.client_slug));
  const added = ((roster.data || []) as Array<{ slug: string; display_name: string }>)
    .filter((c) => c.slug && !known.has(c.slug))
    .map((c) => ({ client_slug: c.slug, client_name: c.display_name || c.slug, doc_id: "", plan_months: "" }));
  if (!added.length) return all;
  return [...all, ...added].sort((a, b) => String(a.client_name).localeCompare(String(b.client_name)));
}

// slug -> name, for the same clients.
export async function clientNameMap(db: SupabaseClient): Promise<Map<string, string>> {
  return new Map((await plans(db)).map((p) => [String(p.client_slug), String(p.client_name)]));
}

// Match a typed client name loosely: exact slug/name first, then "contains".
export async function findClient(db: SupabaseClient, query: string): Promise<{ plan?: Plan; choices?: string[] }> {
  const q = norm(query);
  if (!q) return { choices: [] };
  const all = await plans(db);
  const exact = all.find((p) => norm(p.client_slug) === q || norm(p.client_name) === q);
  if (exact) return { plan: exact };
  const hits = all.filter((p) => norm(p.client_name).includes(q) || norm(p.client_slug).includes(q) || q.includes(norm(p.client_slug)));
  if (hits.length === 1) return { plan: hits[0] };
  return { choices: (hits.length ? hits : all).map((p) => p.client_name) };
}

// The Client Vault keeps files for every client on SyncView's roster, also the ones without a filming plan, which
// findClient does not know. So: the full name on the roster first, then the usual loose match.
export async function findVaultClient(db: SupabaseClient, query: string): Promise<{ slug: string; name: string; choices: string[] }> {
  const q = norm(query);
  if (q) {
    const { data, error } = await db.from("clients").select("slug,display_name").eq("active", true);
    if (error) console.error("vault roster read failed:", error.message);
    const hit = (data || []).find((c) => norm(c.slug) === q || norm(c.display_name) === q);
    if (hit) return { slug: hit.slug, name: hit.display_name || hit.slug, choices: [] };
  }
  const f = await findClient(db, query);
  return { slug: f.plan?.client_slug || "", name: f.plan?.client_name || "", choices: f.choices || [] };
}

export async function listClients(db: SupabaseClient): Promise<string> {
  const all = await plans(db);
  return all.length ? "Clients:\n" + all.map((p) => `- ${p.client_name}${p.doc_id ? "" : " (no filming plan linked)"}`).join("\n") : "No clients found.";
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MAX_TABS = 16;

// The house format keeps a header on the master Doc's first page and each
// month's plan in its own Docs tab (NEW_CLIENT_ONBOARDING §6a). A plain export
// returns only the first tab, so read the tab ids from the Doc page (the Doc
// is shared by link) and export each tab as text.
export async function planTabs(docId: string): Promise<Array<{ id: string; name: string; text: string }>> {
  const base = `https://docs.google.com/document/d/${encodeURIComponent(docId)}`;
  const page = await fetch(`${base}/edit`);
  const html = page.ok ? await page.text() : "";
  // Tab names sit in the page model as {"ty":"ac","d":["t.<id>",[1,"<name>"],[<order>]]}.
  const names = new Map<string, string>();
  for (const m of html.matchAll(/\{"ty":"ac","d":\["(t\.[a-z0-9]{6,20})",\[1,"([^"]{1,80})"\]/g)) names.set(m[1], m[2]);
  // Export every tab id found; names only label the ones whose name parsed.
  const ids = [...new Set([...names.keys(), ...[...html.matchAll(/"(t\.[a-z0-9]{6,20})"/g)].map((m) => m[1])])].slice(0, MAX_TABS);
  const targets = ids.length ? ids : [""];
  const tabs = await Promise.all(targets.map(async (id) => {
    const res = await fetch(`${base}/export?format=txt${id ? `&tab=${encodeURIComponent(id)}` : ""}`);
    return { id, name: names.get(id) || "", text: res.ok ? (await res.text()).replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n") : "" };
  }));
  return tabs.filter((t) => t.text.trim());
}

// Fallback label when the Doc page gives no tab name: the month (and year)
// the tab mentions most.
export function tabMonth(text: string): string {
  const counts = new Map<string, number>();
  for (const m of text.matchAll(/\b(january|february|march|april|may|june|july|august|september|october|november|december)\b(?:\s+(\d{4}))?/gi)) {
    const key = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase() + (m[2] ? " " + m[2] : "");
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  let best = "", n = 0;
  for (const [k, v] of counts) if (v > n || (v === n && k.length > best.length)) { best = k; n = v; }
  return best || "no month found";
}

export async function filmingPlan(db: SupabaseClient, client: string, month: string): Promise<string> {
  const found = await findClient(db, client);
  if (!found.plan) return `Which client? ${found.choices?.length ? "Options: " + found.choices.join(", ") : "No match."}`;
  const p = found.plan;
  if (!p.doc_id) return `${p.client_name} has no filming plan linked in SyncView.`;
  const tabs = await planTabs(p.doc_id);
  if (!tabs.length) return `Could not open ${p.client_name}'s filming plan. It may not be shared by link.`;
  const labelled = tabs.map((t, i) => ({ ...t, n: i + 1, month: t.name || tabMonth(t.text) }));
  const want = String(month || "").trim().toLowerCase();
  const list = labelled.map((t) => `${t.n}. ${t.month}`).join("\n");
  let pick = labelled.length === 1 ? labelled[0] : undefined;
  if (want) {
    const byNumber = /^\d+$/.test(want) ? labelled.find((t) => String(t.n) === want) : undefined;
    const monthWord = MONTHS.find((m) => want.includes(m));
    const scored = labelled
      .map((t) => ({ t, hits: (t.text.toLowerCase().match(new RegExp(monthWord || want.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")) || []).length }))
      .filter((x) => x.hits > 0)
      .sort((a, b) => (b.t.month.toLowerCase().startsWith(monthWord || want) ? 1 : 0) - (a.t.month.toLowerCase().startsWith(monthWord || want) ? 1 : 0) || b.hits - a.hits);
    // A tab whose name matches wins; body text is the fallback.
    const byName = labelled.find((t) => t.name && t.name.toLowerCase().includes(monthWord || want));
    pick = byNumber || byName || scored[0]?.t;
    if (!pick) return `${p.client_name}'s filming plan has no tab for "${month}". Tabs found:\n${list}\nAsk for one by month or number.`;
  }
  if (!pick) return `${p.client_name}'s filming plan has ${labelled.length} tabs:\n${list}\nAsk for one by month or number.`;
  const cut = pick.text.length > PLAN_MAX_CHARS;
  return `${p.client_name} filming plan, tab ${pick.n} (${pick.month})${labelled.length > 1 ? `. Other tabs:\n${list}\n` : ""}\n\n${pick.text.slice(0, PLAN_MAX_CHARS)}${cut ? "\n\n[cut here]" : ""}`;
}

// The brain repository through GitLab (BRAIN_GITLAB_TOKEN) or, without it,
// GitHub; GitHub-shaped either way (../_shared/brain-repo.mjs).
export function gh(path: string, raw = false, init: RequestInit = {}): Promise<Response> {
  return brainFetch(path, init, raw ? "application/vnd.github.raw+json" : "application/vnd.github+json", "syncview-higgsfield-mcp");
}

// The written voice and title facts for one client slug, or the reason there
// are none. Shared with the thumbnail-titles functions, which seed each
// client's thumbnail title prompt from the same facts this connector shows.
export async function titleStyleFacts(clientSlug: string, clientName = "", exclude: RegExp | null = null): Promise<{ text: string; reason: string; facts: Array<{ file: string; heading: string; body: string }> }> {
  if (!brainConfigured()) return { text: "", reason: "brain_not_connected", facts: [] };
  const ref = encodeURIComponent(Deno.env.get("BRAIN_BRANCH") || "main");
  const list = await gh(`contents/clients?ref=${ref}`);
  if (!list.ok) return { text: "", reason: `brain_unreadable_${list.status}`, facts: [] };
  const folders = ((await list.json()) as Array<{ name: string; type: string }>).filter((i) => i.type === "dir").map((i) => i.name);
  const folder = findClientFolder(folders, clientSlug) || (clientName ? findClientFolder(folders, clientName) : null);
  if (!folder) return { text: "", reason: "no_brain_folder", facts: [] };
  const read = async (file: string) => {
    const r = await gh(`contents/clients/${folder}/${file}.md?ref=${ref}`, true);
    return r.ok ? await r.text() : "";
  };
  const [voice, editing] = await Promise.all([read("voice"), read("editing")]);
  const facts = [
    ...parseBrainFacts(voice, "voice"),
    ...parseBrainFacts(editing, "editing").filter((f: { heading: string }) => TITLE_FACTS.test(f.heading) && !/font|colou?r|spec/i.test(f.heading)),
  ].filter((f: { status: string; body: string; heading: string }) => f.status === "written" && f.body && !(exclude && exclude.test(f.heading)));
  if (!facts.length) return { text: "", reason: "no_written_facts", facts: [] };
  const text = facts.map((f: { file: string; heading: string; spec: string; body: string }) =>
    `## ${f.heading} (${f.file})\n${f.body}`).join("\n\n");
  return { text: text.slice(0, BRIEF_MAX_CHARS), reason: "", facts: facts.map((f: { file: string; heading: string; body: string }) => ({ file: f.file, heading: f.heading, body: f.body })) };
}

export async function clientStyle(db: SupabaseClient, client: string): Promise<string> {
  if (!brainConfigured()) return "The Synchro Brain is not connected on the server (no brain token set).";
  const found = await findClient(db, client);
  if (!found.plan) return `Which client? ${found.choices?.length ? "Options: " + found.choices.join(", ") : "No match."}`;
  const style = await titleStyleFacts(found.plan.client_slug, found.plan.client_name);
  if (style.reason.startsWith("brain_unreadable_")) return `Could not read the Synchro Brain (${style.reason.slice(17)}).`;
  if (style.reason === "no_brain_folder") return `${found.plan.client_name} has no folder in the Synchro Brain yet.`;
  if (!style.text) return `${found.plan.client_name}: the Synchro Brain has no written voice or title facts yet. Match the wording style of the client's recent Canva thumbnail titles.`;
  return `${found.plan.client_name}, voice and title guidance from the Synchro Brain (written facts only; fonts and colours come from the latest Canva thumbnail, not from here):\n\n${style.text}`;
}

// The client files client_brain reads, in this order after brief.md. money.md,
// history.md (old notes moved out of the live facts) and everything under
// inputs/ are never in it. Two exceptions, both in clientBrain: the side files
// (call-notes, editor-spec, history), opened on their own topic or when a topic
// is nowhere in these files; and this client's own saves nobody filed yet
// (pendingSaves), where one that mentions money or a password is never shown.
const BRAIN_FILES = ["identity", "voice", "editing", "relationship"];

export async function brainFolder(slug: string, name: string): Promise<{ folder?: string; folders: string[]; error?: string }> {
  const ref = encodeURIComponent(Deno.env.get("BRAIN_BRANCH") || "main");
  const list = await gh(`contents/clients?ref=${ref}`);
  if (!list.ok) return { folders: [], error: `Could not read the Synchro Brain (${list.status}).` };
  const folders = ((await list.json()) as Array<{ name: string; type: string }>).filter((i) => i.type === "dir").map((i) => i.name);
  return { folders, folder: findClientFolder(folders, slug) || findClientFolder(folders, name) || undefined };
}

// One client's brain: focus.md first (what the content is focused on right
// now; always sent whole), then brief.md and every written fact of identity,
// voice, editing, relationship and audience in full, each with its fact id,
// when it all fits; when it does not, the longest facts are shortened. With a topic (a fact id, heading words or a file name) the
// matching facts come in full. Nothing is cut silently: what does not fit is
// named (brainview.mjs).
// asker (optional): who this call is for and how to read and write the offer
// log; when given, the overview ends with at most one open question that
// person may answer (questions.mjs, POLICY/questions.md in the brain).
export type Asker = {
  member: string;
  who: string;
  teamLink: boolean;
  automated?: boolean;
  recordMiss?: (row: Record<string, unknown>) => void;
  offeredSince: (sinceIso: string) => Promise<string[]>;
  recordOffer: (row: Record<string, unknown>) => Promise<void>;
};

// The client's questions.md, through the same repository and branch as the
// fact files. A missing file reads as empty; any other failure throws.
async function readQuestionsFile(folder: string): Promise<{ text: string; sha: string }> {
  const ref = encodeURIComponent(Deno.env.get("BRAIN_BRANCH") || "main");
  const r = await gh(`contents/clients/${folder}/questions.md?ref=${ref}`);
  if (r.status === 404) return { text: "", sha: "" };
  if (!r.ok) throw new Error(`questions_${r.status}`);
  const j = await r.json() as { content?: string; sha?: string };
  const bin = atob(String(j.content || "").replace(/\s+/g, ""));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return { text: new TextDecoder().decode(bytes), sha: String(j.sha || "") };
}

// The change files saved for exactly this client's folder, oldest first, or null when
// they cannot be listed. The directory holds thousands of files and the contents listing
// stops at 1000 (oldest first), which hides the newest; the tree listing has no such limit.
export async function changeFileNames(folder: string, ref: string): Promise<string[] | null> {
  let all: string[] | null = null;
  const t = await gh(`git/trees/${ref}:inputs/syncview-changes`, false);
  if (t.ok) {
    const tj = await t.json();
    if (Array.isArray(tj?.tree) && !tj.truncated) all = tj.tree.map((x: { path: string }) => x.path);
  }
  if (!all) {
    const d = await gh(`contents/inputs/syncview-changes?ref=${ref}`, false);
    if (d.status === 404) return [];
    if (!d.ok) return null;
    all = (await d.json()).map((x: { name: string }) => x.name);
  }
  // <date>-<folder>-<8 hex>.md: the folder part must be exactly this client's.
  return (all as string[]).filter((n: string) => /^\d{4}-\d{2}-\d{2}-(.+)-[0-9a-f]{8}\.md$/.exec(n)?.[1] === folder).sort();
}

// The saves for this client that have no line in the brain's change log yet (the
// brain's own scripts/unfiled_changes.py uses the same test). A change file is never
// edited, so its text is kept. Any failure says so in the answer, never an error.
// A file name holds only the day, so a cap would drop same-day saves at random: keep it far above a real backlog
// (32 for one client in December 2026).
const PENDING_FILES_MAX = 150;
const changeTexts = new Map<string, string>();
export async function changeText(name: string, ref: string): Promise<string> {
  if (!changeTexts.has(name)) {
    const r = await gh(`contents/inputs/syncview-changes/${name}?ref=${ref}`, true);
    if (!r.ok) throw new Error(String(r.status));
    const text = await r.text();
    if (changeTexts.size > 500) changeTexts.clear();
    changeTexts.set(name, text);
    return text;
  }
  return changeTexts.get(name) as string;
}
async function pendingSaves(folder: string): Promise<{ saves: unknown[]; failed?: boolean }> {
  try {
    const ref = encodeURIComponent(Deno.env.get("BRAIN_BRANCH") || "main");
    const [names, log] = await Promise.all([changeFileNames(folder, ref), gh(`contents/PROPOSALS/syncview-changes-log.md?ref=${ref}`, true)]);
    if (!names) return { saves: [], failed: true };
    if (!names.length) return { saves: [] };
    if (!log.ok) return { saves: [], failed: true };
    const filed = await log.text();
    const open = names.filter((n) => !filed.includes(`inputs/syncview-changes/${n}`)).slice(-PENDING_FILES_MAX);
    const saves = await Promise.all(open.map(async (n) => parsePendingSave(await changeText(n, ref), folder)));
    return { saves: saves.filter(Boolean) };
  } catch (_e) {
    return { saves: [], failed: true };
  }
}

export async function clientBrain(db: SupabaseClient, client: string, topic = "", asker?: Asker): Promise<string> {
  if (!brainConfigured()) return "The Synchro Brain is not connected on the server (no brain token set).";
  const found = await findClient(db, client);
  if (!found.plan) return `Which client? ${found.choices?.length ? "Options: " + found.choices.join(", ") : "No match."}`;
  const p = found.plan;
  const where = await brainFolder(p.client_slug, p.client_name);
  if (where.error) return where.error;
  if (!where.folder) return `${p.client_name} has no folder in the Synchro Brain yet.`;
  const ref = encodeURIComponent(Deno.env.get("BRAIN_BRANCH") || "main");
  // Only a missing file (404) reads as empty; any other failure is reported, never a silent gap.
  const read = async (file: string) => {
    const r = await gh(`contents/clients/${where.folder}/${file}.md?ref=${ref}`, true);
    if (r.status === 404) return "";
    if (!r.ok) throw new Error(String(r.status));
    return await r.text();
  };
  // A side file is its own answer, outside the overview and its cut.
  const side = sideTopic(topic);
  let sideText = "";
  if (side) {
    let text: string;
    try {
      text = sideText = await read(side.file);
    } catch (e) {
      return `Could not read the Synchro Brain (${(e as Error).message}). Try again in a minute; do not answer as if ${p.client_name} had no ${side.file}.md.`;
    }
    // A client without history.md still answers the topic "history" the old way (a fact headed History).
    if (!text.trim() && side.file !== "history") return `${p.client_name} has no ${side.file}.md in the Synchro Brain.`;
  }
  const sideFactsOf = (text: string, file: string) => parseBrainFacts(text, file).filter((f: { status: string; body: string }) => f.status === "written" && f.body);
  // A topic the brain could not answer is counted (hf_activity), never in the way of the answer.
  const counted = (text: string, asked: string) => {
    if (asker?.recordMiss && foundNothing(text, p.client_name, asked)) asker.recordMiss(missedTopicRow({ member: asker.member, who: asker.who, folder: where.folder, topic }));
    return text;
  };
  if (side && sideText.trim()) {
    return counted(sideFileView({ name: p.client_name, file: side.file, facts: sideFactsOf(sideText, side.file), text: sideText, filter: side.filter }), side.filter);
  }
  let brief: string, audience: string, focus: string, dreams: string, texts: string[];
  const pendingRead = pendingSaves(where.folder);
  try {
    [brief, audience, focus, dreams, ...texts] = await Promise.all([read("brief"), read("audience"), read("focus"), read("dreams"), ...BRAIN_FILES.map(read)]);
  } catch (e) {
    return `Could not read the Synchro Brain (${(e as Error).message}). Try again in a minute; do not answer as if ${p.client_name} had no brain facts.`;
  }
  const written = (f: { status: string; body: string }) => f.status === "written" && !!f.body;
  const focusFacts = parseBrainFacts(focus, "focus").filter(written);
  const facts = [
    ...BRAIN_FILES.flatMap((f, i) => parseBrainFacts(texts[i], f)),
    ...parseAudience(audience),
  ].filter((f: { status: string; body: string }) => f.status === "written" && f.body);
  const parts = { name: p.client_name, brief, focus: focusFacts, facts, topic, dreams, pending: await pendingRead };
  let view = brainView(parts);
  // Nothing in the main files: look inside the side files too (older notes, call notes, specs).
  if (foundNothing(view, p.client_name, topic)) {
    try {
      const names = Object.keys(SIDE_FILES);
      const sideTexts = await Promise.all(names.map(read));
      view = brainView({ ...parts, side: names.flatMap((f, i) => sideFactsOf(sideTexts[i], f)) });
    } catch (_e) {
      return `${view}\n\nThe older notes and call notes could not be read just now, so they were not searched.`;
    }
    counted(view, topic);
  }
  // On the overview, say which side files exist when the main files point at one.
  // One extra directory listing, only when something points; a failure just leaves the line out.
  if (!String(topic || "").trim()) {
    const pointed = sidePointers([brief, ...focusFacts.map((f: { body: string }) => f.body), ...facts.map((f: { body: string }) => f.body)].join("\n"));
    if (pointed.length) {
      try {
        const dir = await gh(`contents/clients/${where.folder}?ref=${ref}`);
        if (dir.ok) {
          const names = new Set(((await dir.json()) as Array<{ name: string }>).map((i) => i.name));
          view += sideFileNote(pointed.filter((f: string) => names.has(`${f}.md`)));
        }
      } catch { /* the line is a hint only */ }
    }
  }
  // A question rides only on the overview (no topic), at most one per call.
  if (!asker || String(topic || "").trim()) return view;
  const note = await questionFor(
    { member: asker.member, who: asker.who, teamLink: asker.teamLink, automated: asker.automated === true, folder: where.folder, clientName: p.client_name },
    {
      readQuestions: async () => (await readQuestionsFile(where.folder as string)).text,
      offeredSince: asker.offeredSince,
      recordOffer: asker.recordOffer,
    },
  );
  return note ? `${view}\n${note}` : view;
}

// Files a change exactly like SyncView's "Send a change" button. The
// brain-side workflow and POLICY/syncview-changes.md decide where it goes.
// With questionId, the change answers that open question. The question is
// checked (refused in plain words when it is not an open question of this
// client), then CLAIMED first: questions.md is rewritten with status:
// answered and the answered line (date, who, the input file the answer is
// about to be saved as), conditional on the file not having changed. Only the
// caller whose claim lands files the answer, so two people answering at once
// never both file one. If filing then fails, the claim is undone.
export async function brainChange(db: SupabaseClient, client: string, whatChanged: string, factId: string, member: string, questionId = ""): Promise<string> {
  if (!brainConfigured()) return "The Synchro Brain is not connected on the server (no brain token set).";
  const found = await findClient(db, client);
  if (!found.plan) return `Which client? ${found.choices?.length ? "Options: " + found.choices.join(", ") : "No match."}`;
  const p = found.plan;
  const where = await brainFolder(p.client_slug, p.client_name);
  if (where.error) return where.error;
  const qid = String(questionId || "").trim();
  const branch = Deno.env.get("BRAIN_BRANCH") || "main";
  const file = {
    slug: p.client_slug,
    text: whatChanged,
    heading: "",
    from: `${member} via Claude connector`,
    role: "Claude connector",
    folders: where.folders,
    gh: (path: string, init: RequestInit) => gh(path, false, init),
    branch,
  };
  if (qid) {
    const text = String(whatChanged || "").trim();
    if (!text) return SAY_WHAT_CHANGED;
    if (text.length > MAX_CHANGE_CHARS) return "That is too long to send in one change; split it up.";
    if (!where.folder) return `Could not use question "${qid}": ${p.client_name} has no Synchro Brain folder, so it has no open questions. Nothing was saved.`;
    let current;
    try {
      current = await readQuestionsFile(where.folder);
    } catch (e) {
      return `Could not read ${p.client_name}'s open questions (${(e as Error).message}). Nothing was saved; try again in a minute.`;
    }
    const checked = checkQuestionId(current.text, qid, where.folder, p.client_name);
    if (!checked.ok || !checked.question) return checked.message as string;
    const question = checked.question;
    const path = changePath(p.client_slug, where.folders);
    const claim = await markQuestionAnswered(where.folder, question.id, `${new Date().toISOString().slice(0, 10)}, ${member}, ${path}`);
    if (claim === "closed") return `Could not use question "${question.id}": someone else answered it a moment ago. Nothing was saved. If what the person said is still new, save it without question_id.`;
    if (claim !== "ok") return `Could not mark question "${question.id}" answered, so nothing was saved. Try again in a minute.`;
    let result;
    try {
      result = await recordChange({ ...file, factId: factId || question.fact || "", questionId: question.id, question: question.heading, path });
    } catch (e) {
      await reopenClaim(where.folder, question.id, path);
      return `Could not save the answer (${(e as Error).message}). Nothing was saved and the question is open again; try again in a minute.`;
    }
    if (!result.ok) {
      await reopenClaim(where.folder, question.id, path);
      return result.error === "text_too_long" ? "That is too long to send in one change; split it up." : SAY_WHAT_CHANGED;
    }
    return `Sent, and question ${question.id} is marked answered. It waits for the next Brain filing run for ${p.client_name}'s brain.`;
  }
  // Same slug and folder match as SyncView's button, so the file is identical.
  const result = await recordChange({ ...file, factId });
  if (!result.ok) return result.error === "text_too_long" ? "That is too long to send in one change; split it up." : SAY_WHAT_CHANGED;
  if (!findClientFolder(where.folders, p.client_slug)) return `Sent, but ${p.client_name} has no Synchro Brain folder yet, so a person has to place it by hand. It will not show in client_brain until then; say that instead of "Saved".`;
  return `Sent. It waits for the next Brain filing run for ${p.client_name}'s brain.`;
}

// Marks one question answered in questions.md (status and answered line),
// conditional on the file's sha. "ok" when written; "closed" when it is no
// longer open (someone else's claim landed first); "failed" otherwise. Re-reads
// and retries once when the file changed in between.
async function markQuestionAnswered(folder: string, id: string, line: string): Promise<"ok" | "closed" | "failed"> {
  for (let attempt = 0; attempt < 2; attempt++) {
    let file;
    try {
      file = await readQuestionsFile(folder);
    } catch (_e) {
      return "failed";
    }
    const next = markAnswered(file.text, id, line);
    if (next === null) return "closed";
    if (!file.sha) return "failed";
    const r = await putQuestions(folder, next, file.sha, `Question ${id} answered (Synchro connector)`);
    if (r.ok) return "ok";
    if (r.status !== 409 && r.status !== 422) return "failed";
  }
  return "failed";
}

// Undoes this call's claim when filing the answer failed (best effort).
async function reopenClaim(folder: string, id: string, inputPath: string): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const file = await readQuestionsFile(folder);
      const next = reopenQuestion(file.text, id, inputPath);
      if (next === null || !file.sha) return;
      const r = await putQuestions(folder, next, file.sha, `Question ${id} reopened: the answer could not be saved (Synchro connector)`);
      if (r.ok || (r.status !== 409 && r.status !== 422)) return;
    } catch (_e) {
      return;
    }
  }
}

function putQuestions(folder: string, text: string, sha: string, message: string): Promise<Response> {
  return gh(`contents/clients/${folder}/questions.md`, false, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, content: b64(text), sha, branch: Deno.env.get("BRAIN_BRANCH") || "main" }),
  });
}

// ---- The client card and the hook brief (briefcard.mjs) ----

// Reads some brain files for one client; every failure reads as "nothing".
async function readBrainFiles(db: SupabaseClient, client: string, files: string[]): Promise<{ name: string; texts: Record<string, string> } | null> {
  try {
    if (!brainConfigured() || !String(client || "").trim()) return null;
    const found = await findClient(db, client);
    if (!found.plan) return null;
    const where = await brainFolder(found.plan.client_slug, found.plan.client_name);
    if (where.error || !where.folder) return null;
    const ref = encodeURIComponent(Deno.env.get("BRAIN_BRANCH") || "main");
    const texts: Record<string, string> = {};
    await Promise.all(files.map(async (f) => {
      const r = await gh(`contents/clients/${where.folder}/${f}.md?ref=${ref}`, true);
      texts[f] = r.ok ? await r.text() : "";
    }));
    return { name: found.plan.client_name, texts };
  } catch (_e) {
    return null;
  }
}

// A few minutes of memory per client, so a busy chat does not hit the brain
// repository on every call (it has rate limited before).
const CARD_CACHE = new Map<string, { at: number; text: string }>();
const CARD_TTL_MS = 5 * 60 * 1000;

// The short client card, or "" when there is nothing to show or it cannot be read.
export async function clientCard(db: SupabaseClient, client: string): Promise<string> {
  const key = String(client || "").trim().toLowerCase();
  const hit = CARD_CACHE.get(key);
  if (hit && Date.now() - hit.at < CARD_TTL_MS) return hit.text;
  const got = await readBrainFiles(db, client, ["focus", "voice", "audience", "editing", "identity", "brief"]);
  if (!got) return "";
  const w = (file: string) => parseBrainFacts(got.texts[file], file);
  const text = briefCard({ name: got.name, focus: w("focus"), voice: w("voice"), audience: parseAudience(got.texts.audience), editing: w("editing"), identity: w("identity"), brief: got.texts.brief });
  if (CARD_CACHE.size > 200) CARD_CACHE.clear();
  CARD_CACHE.set(key, { at: Date.now(), text });
  return text;
}

// The client's card in front of a tool's answer. A failed read leaves the answer as it was.
// A refused or failed answer gets no card. extra: one more line for the end of the card (the saved video look).
export async function withClientCard(db: SupabaseClient, client: string, answer: string, extra: () => Promise<string> = async () => ""): Promise<string> {
  if (!outcomeOf("", answer).ok) return answer;
  const [card, more] = await Promise.all([clientCard(db, client), extra()]);
  return putCard(answer, [card, more].filter(Boolean).join("\n\n"));
}

// studio_action hook_brief: everything writing a hook needs, in one answer.
export async function hookBrief(db: SupabaseClient, client: string, video: string, look: string): Promise<string> {
  if (!String(client || "").trim()) return "Give the client's name. Nothing was read.";
  const got = await readBrainFiles(db, client, ["focus", "audience", "identity", "voice", "editing"]);
  if (!got) return `Could not read ${client}'s brain just now (or the client was not found). Call client_brain for ${client} and say so; do not write hooks from memory.`;
  let craft = "";
  try {
    const ref = encodeURIComponent(Deno.env.get("BRAIN_BRANCH") || "main");
    const r = await gh(`contents/company/craft.md?ref=${ref}`, true);
    craft = r.ok ? await r.text() : "";
  } catch (_e) { /* the rules just stay out */ }
  const w = (file: string) => parseBrainFacts(got.texts[file], file);
  return hookBriefText({ name: got.name, focus: w("focus"), audience: parseAudience(got.texts.audience), identity: w("identity"), voice: w("voice"), editing: w("editing"), look, craft, video });
}

// The team handbook (company/handbook-*.md in the brain). Page: a name like
// "team", "start" for the index, or empty for the index. Read only.
export async function handbookRead(page: string): Promise<string> {
  if (!brainConfigured()) return "The Synchro Brain is not connected on the server (no brain token set).";
  const name = handbookPageName(page);
  if (!name) return `"${page}" is not a handbook page name. Ask for the index (handbook "start") to see the pages.`;
  const ref = encodeURIComponent(Deno.env.get("BRAIN_BRANCH") || "main");
  const list = await gh(`contents/company?ref=${ref}`);
  if (!list.ok) return `Could not read the Synchro Brain (${list.status}). Try again in a minute; do not answer as if the handbook said nothing.`;
  const pages = handbookPagesIn(((await list.json()) as Array<{ name: string }>).map((i) => i.name));
  if (!pages.includes(name)) return pages.length ? `The handbook has no page "${name}". Pages: ${pages.join(", ")}.` : "The handbook is not in the Synchro Brain yet.";
  const r = await gh(`contents/${handbookPath(name)}?ref=${ref}`, true);
  if (!r.ok) return `Could not read the handbook page "${name}" (${r.status}). Try again in a minute.`;
  return handbookReply(name, await r.text(), pages);
}

// Files a handbook change like a client change (same inbox, same format). The
// first line of the filed text says which page and whether it may be applied.
export async function handbookChange(page: string, whatChanged: string, factId: string, member: string): Promise<string> {
  if (!brainConfigured()) return "The Synchro Brain is not connected on the server (no brain token set).";
  const name = handbookPageName(page);
  if (!name) return `"${page}" is not a handbook page name. Nothing was saved.`;
  const ref = encodeURIComponent(Deno.env.get("BRAIN_BRANCH") || "main");
  const list = await gh(`contents/company?ref=${ref}`);
  if (!list.ok) return `Could not read the Synchro Brain (${list.status}). Nothing was saved; try again in a minute.`;
  const pages = handbookPagesIn(((await list.json()) as Array<{ name: string }>).map((i) => i.name));
  if (!pages.includes(name)) return `The handbook has no page "${name}". Pages: ${pages.join(", ")}. Nothing was saved.`;
  if (!String(whatChanged || "").trim()) return SAY_WHAT_CHANGED;
  const folder = `handbook-${name}`;
  const result = await recordChange({
    slug: folder,
    text: handbookChangeText(name, whatChanged),
    factId,
    heading: `Handbook page ${name}`,
    from: `${member} via Claude connector`,
    role: "Claude connector",
    folders: [folder],
    gh: (path: string, init: RequestInit) => gh(path, false, init),
    branch: Deno.env.get("BRAIN_BRANCH") || "main",
  });
  if (!result.ok) return result.error === "text_too_long" ? "That is too long to send in one change; split it up." : SAY_WHAT_CHANGED;
  return handbookChangeReply(name, true);
}
