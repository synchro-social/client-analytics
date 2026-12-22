// edit-bot-wake: wakes the Claude edit bot once when a video card is assigned to Editor Bot (AI editor lane, 5 Dec 2026).
// Rules: logic.mjs. Called only by the database trigger zzz_edit_bot_wake (migration 20261205040000) with the vault key
// in X-Edit-Bot-Wake-Key and { deliverable_id, reason? } (reason "tweaks" since 17 Dec 2026, "todo" since 22 Dec 2026). One POST to the routine, never retried (the routine has no duplicate
// guard); skipped quietly when the secrets are unset; a 429 is logged as the daily cap.
// { reason: "answers" } (every 10 minutes, migration 20261222040000): wakes the bot once when a person answered its question.
// Required env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY. Optional: CLAUDE_EDIT_BOT_URL, CLAUDE_EDIT_BOT_TOKEN,
// CLAUDE_EDIT_BOT_CLIENTS (comma list of slugs or "all"; the test client when unset).

import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { frameLink } from "../higgsfield-mcp/editbot.mjs";
import { lookup, tokenSource } from "../frameio-view/logic.mjs";
import { anotherVersion, answerSweep, byTrial, clean, clientWanted, FN, outcome, stillBot, wakeText } from "./logic.mjs";

type JsonMap = Record<string, unknown>;
// deno-lint-ignore no-explicit-any
type Db = any;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const log = (o: JsonMap) => console.log(JSON.stringify({ fn: FN, ...o }));

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const key = clean(req.headers.get("x-edit-bot-wake-key"), 200);
  const { data: keyOk } = await supabase.rpc("edit_bot_wake_key_ok", { p_key: key });
  if (keyOk !== true) return json({ ok: false, error: "unauthorized" }, 401);
  let body: JsonMap = {};
  try { body = JSON.parse(await req.text()) as JsonMap; } catch (_e) { return json({ ok: false, error: "invalid_body" }, 400); }
  if (clean(body.reason, 20) === "answers") {
    const out = await answerSweep(answerDeps(supabase));
    if (out.looked || out.problems) log({ event: "answer_sweep", ...out });
    return json({ ok: true, ...out });
  }
  const id = clean(body.deliverable_id, 120);
  if (!id) return json({ ok: false, error: "deliverable_id_required" }, 400);
  return json({ ok: true, ...(await wakeCard(supabase, id, clean(body.reason, 20))) });
});

// One wake for one card, as { status } | { skipped } | { unsent }.
async function wakeCard(supabase: Db, id: string, reason: string): Promise<{ status?: number; skipped?: string; unsent?: boolean }> {
  const { data: d } = await supabase.from("deliverables").select("id,kind,assignee_id,card_id,client_slug,title").eq("id", id).maybeSingle();
  const del = d as JsonMap | null;
  if (!stillBot(del)) { log({ event: "skipped", reason: "not_editor_bot_now", id }); return { skipped: "not_editor_bot_now" }; }
  const slug = clean(del!.client_slug, 80);
  if (!clientWanted(slug, Deno.env.get("CLAUDE_EDIT_BOT_CLIENTS") || "")) return { skipped: "client_not_listed" };
  const url = Deno.env.get("CLAUDE_EDIT_BOT_URL") || "", token = Deno.env.get("CLAUDE_EDIT_BOT_TOKEN") || "";
  if (!url || !token) { log({ event: "skipped", reason: "secrets_unset", id }); return { skipped: "secrets_unset" }; }

  const postId = clean(del!.card_id, 120), tweaks = reason === "tweaks" || reason === "answer";
  if (reason === "tweaks" && postId) {
    // A look-up that fails wakes the bot as before.
    const [{ data: sw }, { data: versions }, { data: moves }] = await Promise.all([
      supabase.from("trial_reel_cards").select("enabled,rules,card_letter,trial_closed_at").eq("client", slug).eq("post_id", postId).maybeSingle(),
      supabase.from("studio_trial_versions").select("letter,status,parts").eq("post_id", postId),
      supabase.from("deliverable_events").select("payload").eq("deliverable_id", id).eq("action", "status_change").order("id", { ascending: false }).limit(1),
    ]);
    if (anotherVersion(sw, versions) && byTrial(moves && moves[0])) { log({ event: "skipped", reason: "another_version", id, post_id: postId }); return { skipped: "another_version" }; }
  }
  const [{ data: card }, { data: cl }] = await Promise.all([
    postId ? supabase.from("calendar_posts").select("name").eq("id", postId).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("clients").select("display_name").eq("slug", slug).maybeSingle(),
  ]);
  const text = wakeText({ postId, client: clean((cl as JsonMap | null)?.display_name, 80) || slug,
    cardName: clean((card as JsonMap | null)?.name, 200) || clean(del!.title, 200), by: "", tweaks });
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Authorization": "Bearer " + token, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(8000),
    });
    await r.body?.cancel();
    log({ event: "bot_" + outcome(r.status), status: r.status, id, post_id: postId, reason: reason || "assigned" });
    return { status: r.status };
  } catch (e) {
    log({ event: "bot_unsent", message: String((e as Error)?.name || e).slice(0, 80), id });
    return { unsent: true };
  }
}

// The answer sweep (logic.mjs): reads the bot's question rows, the Frame.io comments (the "Watch here" reader) and the tweak notes.
let frameTokens: ReturnType<typeof tokenSource> | null = null;
function answerDeps(supabase: Db) {
  const env = (k: string) => String(Deno.env.get(k) || "").trim();
  const read = <T>(r: { data: T; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data; };
  return {
    now: () => Date.now(),
    asks: async () => (read(await supabase.from("robot_state").select("key,value").eq("robot", "edit-bot-ask")
      .gt("value->>asked_at", new Date(Date.now() - 14 * 86400000).toISOString()).order("value->>asked_at", { ascending: false }).limit(500)) || []) as JsonMap[],
    item: async (id: string) => read(await supabase.from("deliverables").select("id,kind,assignee_id,card_id,status,status_at,file_url").eq("id", id).maybeSingle()),
    lock: async (id: string) => (read(await supabase.from("robot_state").select("value").eq("robot", "edit-bot").eq("key", id).maybeSingle()) as JsonMap | null)?.value || null,
    notes: async (id: string, since: string) => read(await supabase.from("production_comments").select("created_at").eq("deliverable_id", id).eq("component", "video")
      .eq("is_tweak", true).is("deleted_at", null).is("resolved_at", null).gt("created_at", since).limit(20)) || [],
    link: async (d: JsonMap) => {
      const card = d.card_id ? read(await supabase.from("calendar_posts").select("asset_url").eq("id", d.card_id).maybeSingle()) as JsonMap | null : null;
      return frameLink(card?.asset_url) || frameLink(d.file_url);
    },
    comments: async (link: string) => {
      if (!frameTokens) frameTokens = tokenSource({ fetchFn: fetch, brokerUrl: env("SUPABASE_URL").replace(/\/+$/, "") + "/functions/v1/frameio-token", brokerKey: env("FRAMEIO_BROKER_KEY") });
      const got = await lookup(link, { fetchFn: fetch, getToken: () => frameTokens!.get(), dropToken: () => frameTokens!.drop(), clientId: env("FRAMEIO_CLIENT_ID"), now: Date.now }, { part: "comments" }) as JsonMap;
      if (got.comments_error) throw new Error("comments not read");
      return got.comments;
    },
    mark: async (id: string, value: JsonMap, seen: JsonMap) => {
      const q = supabase.from("robot_state").update({ value, updated_at: new Date().toISOString() }).eq("robot", "edit-bot-ask").eq("key", id).eq("value->>asked_at", String(seen.asked_at));
      const rows = read(await (seen.woken_for ? q.eq("value->>woken_for", String(seen.woken_for)) : q.is("value->>woken_for", null)).select("key"));
      return !!(rows as JsonMap[] | null)?.length;
    },
    wake: async (d: JsonMap) => {
      const r = await wakeCard(supabase, String(d.id), "answer");
      return r.unsent ? "unsent" : r.skipped ? "skipped" : outcome(r.status);
    },
  };
}
