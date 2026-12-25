// Supabase Edge Function: brain
//
// Reads one client's editor brief and facts from the private Synchro Brain repository for the
// SyncView Templates page, and records a "Send a change" submission there.
//
// The public site never sees the brain token. Reads return only the
// client files (identity, voice, editing, editor-spec, call-notes, relationship, plus brief.md and
// audience.md) of the one client asked for, parsed into facts; nothing under inputs/, company/ or POLICY/ is
// ever read back. A change is written verbatim as a new file under
// inputs/syncview-changes/ (brain rule 5); a brain-side workflow processes it
// into facts. This function never edits a fact file.
//
// A third action, "folders", lists the client's recent Frame folder and Raw
// footage links from production batches (the page cannot read `batches`
// directly). It reads only those columns, newest first. With `taskIds` (the
// work items of the cards on screen) it also says which batch each one is in
// and that batch's own two folders, so a card can open its own.
//
// All actions require a SyncView staff key (client review tokens are refused:
// the brain is staff-only).
//
// Required env:
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY   (staff-key auth helper)
//   BRAIN_GITLAB_TOKEN (preferred, GitLab project token) or BRAIN_GITHUB_TOKEN
//   (old GitHub path); see ../_shared/brain-repo.mjs
// Optional env:
//   BRAIN_GITLAB_PROJECT default "synchro-social/synchro-brain"
//   BRAIN_REPO   default "synchro-social/synchro-brain" (GitHub fallback only)
//   BRAIN_BRANCH default "main"

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.49.8";
import {
  authorizeBrowserWrite,
  browserWriteAuthResponse,
  normalizeBrowserWriteClient,
} from "../_shared/browser-write-auth.ts";
import { findClientFolder, parseAudience, parseBrainFacts, parseBrief } from "./parse.mjs";
import { recordChange as recordBrainChange } from "./change.mjs";
import { brainConfigured, brainFetch } from "../_shared/brain-repo.mjs";
import { withStaffPass } from "../_shared/staff-pass.ts";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  // Browsers may reuse a preflight answer for 2 hours (Chrome's cap) instead of re-asking every 5 s.
  "Access-Control-Max-Age": "7200",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-syncview-key, x-syncview-actor, x-syncview-role, x-syncview-source, x-syncview-client-token",
  "Cache-Control": "no-store",
};
// editor-spec: exact editing values (colours, sizes, sound levels); the team connector skips it.
// call-notes: full point by point write ups of calls and workshops (optional, most clients have none).
const FILES = ["identity", "voice", "editing", "editor-spec", "call-notes", "relationship"];
const CACHE_MS = 3 * 60 * 1000;
const cache = new Map<string, { at: number; body: unknown }>();
let folderCache: { at: number; names: string[] } | null = null;

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

// The brain repository through GitLab (BRAIN_GITLAB_TOKEN) or, without it, GitHub; GitHub-shaped either way.
function gh(path: string, init: RequestInit = {}): Promise<Response> {
  return brainFetch(path, init, "", "syncview-brain");
}

async function clientFolders(): Promise<string[]> {
  if (folderCache && Date.now() - folderCache.at < CACHE_MS) return folderCache.names;
  const ref = Deno.env.get("BRAIN_BRANCH") || "main";
  const r = await gh(`contents/clients?ref=${encodeURIComponent(ref)}`);
  if (!r.ok) throw new Error(`brain_list_${r.status}`);
  const items = await r.json() as Array<{ name: string; type: string }>;
  const names = items.filter((i) => i.type === "dir").map((i) => i.name);
  folderCache = { at: Date.now(), names };
  return names;
}

async function readFile(folder: string, file: string): Promise<string | null> {
  const ref = Deno.env.get("BRAIN_BRANCH") || "main";
  const r = await gh(`contents/clients/${folder}/${file}.md?ref=${encodeURIComponent(ref)}`, {
    headers: { Accept: "application/vnd.github.raw+json" },
  });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`brain_read_${r.status}`);
  return await r.text();
}

async function readClient(slug: string) {
  const hit = cache.get(slug);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.body;
  const folder = findClientFolder(await clientFolders(), slug);
  if (!folder) {
    const body = { ok: true, found: false, facts: [] };
    cache.set(slug, { at: Date.now(), body });
    return body;
  }
  const [texts, briefText, audienceText] = await Promise.all([
    Promise.all(FILES.map((f) => readFile(folder, f))),
    readFile(folder, "brief"),
    readFile(folder, "audience"),
  ]);
  const facts = FILES.flatMap((f, i) => texts[i] == null ? [] : parseBrainFacts(texts[i] as string, f));
  const brief = briefText == null ? [] : parseBrief(briefText);
  // A client with no audience.md (404) still loads; only written sections come back.
  const audience = audienceText == null ? [] : parseAudience(audienceText);
  const body = { ok: true, found: true, folder, facts, brief, audience, read_at: new Date().toISOString() };
  cache.set(slug, { at: Date.now(), body });
  return body;
}

async function recordChange(slug: string, body: Record<string, unknown>, principal: { actor: string; role: string }) {
  const result = await recordBrainChange({
    slug,
    text: body.text,
    factId: body.factId,
    heading: body.heading,
    from: body.from,
    role: principal.role,
    folders: await clientFolders(),
    gh,
    branch: Deno.env.get("BRAIN_BRANCH") || "main",
  });
  return json(result, result.ok ? 200 : 400);
}

async function recentFolders(db: SupabaseClient, slug: string) {
  // Walk the client's batches newest first, a page at a time, until both
  // lists hold 8 unique links or history runs out. Each list de-duplicates
  // on its own, so one folder used for both kinds shows in both.
  const frame: Array<{ url: string; name: string; at: string }> = [];
  const raw: Array<{ url: string; name: string; at: string }> = [];
  const seen = { frame: new Set<string>(), raw: new Set<string>() };
  const PAGE = 100;
  for (let from = 0; from < 2000 && (frame.length < 8 || raw.length < 8); from += PAGE) {
    const { data, error } = await db
      .from("batches")
      .select("name,created_at,footage_folder_url,delivery_folder_url")
      .eq("client_slug", slug)
      .order("created_at", { ascending: false })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const rows = (data || []) as Array<Record<string, string | null>>;
    for (const b of rows) {
      for (const [kind, list, url] of [["frame", frame, b.delivery_folder_url], ["raw", raw, b.footage_folder_url]] as const) {
        const u = String(url || "").trim();
        if (!/^https?:\/\//i.test(u) || seen[kind].has(u) || list.length >= 8) continue;
        seen[kind].add(u);
        list.push({ url: u, name: String(b.name || ""), at: String(b.created_at || "") });
      }
    }
    if (rows.length < PAGE) break;
  }
  return { ok: true, frame, raw };
}

async function ownFolders(db: SupabaseClient, slug: string, asked: unknown) {
  const ids = [...new Set((Array.isArray(asked) ? asked : []).map((id) => String(id || "").trim()))]
    .filter((id) => /^[\w-]{1,80}$/.test(id)).slice(0, 1000);
  const tasks: Record<string, string> = {};
  const batches: Record<string, { name: string; at: string; frame: string; raw: string }> = {};
  const PAGE = 100;
  const link = (url: string | null) => /^https?:\/\//i.test(String(url || "").trim()) ? String(url).trim() : "";
  // Only this client's own rows, whatever ids were sent.
  const inPages = async (table: string, columns: string, keys: string[]) => {
    const pages: string[][] = [];
    for (let at = 0; at < keys.length; at += PAGE) pages.push(keys.slice(at, at + PAGE));
    const answers = await Promise.all(pages.map((page) => db.from(table).select(columns).eq("client_slug", slug).in("id", page)));
    return answers.flatMap(({ data, error }) => {
      if (error) throw error;
      return (data || []) as unknown as Array<Record<string, string | null>>;
    });
  };
  for (const row of await inPages("deliverables", "id,batch_id", ids)) if (row.batch_id) tasks[String(row.id)] = String(row.batch_id);
  const batchIds = [...new Set(Object.values(tasks))];
  for (const b of await inPages("batches", "id,name,created_at,footage_folder_url,delivery_folder_url", batchIds)) {
    batches[String(b.id)] = { name: String(b.name || ""), at: String(b.created_at || ""), frame: link(b.delivery_folder_url), raw: link(b.footage_folder_url) };
  }
  return { tasks, batches };
}

Deno.serve(withStaffPass(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method not allowed" }, 405);
  try {
    const body = await req.json().catch(() => ({})) as Record<string, unknown>;
    const slug = normalizeBrowserWriteClient(body.clientName);
    if (!slug) return json({ ok: false, error: "clientName required" }, 400);
    if (req.headers.get("x-syncview-client-token")) return json({ ok: false, error: "staff_only" }, 403);

    const db = createClient(Deno.env.get("SUPABASE_URL") || "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "", {
      auth: { persistSession: false },
    });
    const principal = await authorizeBrowserWrite(db, req, slug, "brain");

    if (body.action === "folders") {
      const [recent, own] = await Promise.all([recentFolders(db, slug), ownFolders(db, slug, body.taskIds)]);
      return json({ ...recent, ...own });
    }
    if (!brainConfigured()) return json({ ok: false, error: "brain_not_configured" }, 503);
    if (body.action === "read") return json(await readClient(slug));
    if (body.action === "change") return await recordChange(slug, body, principal);
    return json({ ok: false, error: "unknown_action" }, 400);
  } catch (error) {
    const auth = browserWriteAuthResponse(error);
    if (auth) return json({ ok: false, error: auth.code }, auth.status);
    console.error("[brain]", error);
    return json({ ok: false, error: "brain_unavailable" }, 502);
  }
}));
