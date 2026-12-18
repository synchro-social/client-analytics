// edit-bot-wake: wakes the Claude edit bot once when a video card is assigned to Editor Bot (AI editor lane, 5 Dec 2026).
// Rules: logic.mjs. Called only by the database trigger zzz_edit_bot_wake (migration 20261205040000) with the vault key
// in X-Edit-Bot-Wake-Key and { deliverable_id, reason? } (reason "tweaks" since 17 Dec 2026). One POST to the routine, never retried (the routine has no duplicate
// guard); skipped quietly when the secrets are unset; a 429 is logged as the daily cap.
// Required env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY. Optional: CLAUDE_EDIT_BOT_URL, CLAUDE_EDIT_BOT_TOKEN,
// CLAUDE_EDIT_BOT_CLIENTS (comma list of slugs or "all"; the test client when unset).

import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { clean, clientWanted, FN, outcome, stillBot, wakeText } from "./logic.mjs";

type JsonMap = Record<string, unknown>;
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
  const id = clean(body.deliverable_id, 120);
  if (!id) return json({ ok: false, error: "deliverable_id_required" }, 400);

  const { data: d } = await supabase.from("deliverables").select("id,kind,assignee_id,card_id,client_slug,title").eq("id", id).maybeSingle();
  const del = d as JsonMap | null;
  if (!stillBot(del)) { log({ event: "skipped", reason: "not_editor_bot_now", id }); return json({ ok: true, skipped: "not_editor_bot_now" }); }
  const slug = clean(del!.client_slug, 80);
  if (!clientWanted(slug, Deno.env.get("CLAUDE_EDIT_BOT_CLIENTS") || "")) return json({ ok: true, skipped: "client_not_listed" });
  const url = Deno.env.get("CLAUDE_EDIT_BOT_URL") || "", token = Deno.env.get("CLAUDE_EDIT_BOT_TOKEN") || "";
  if (!url || !token) { log({ event: "skipped", reason: "secrets_unset", id }); return json({ ok: true, skipped: "secrets_unset" }); }

  const postId = clean(del!.card_id, 120);
  const [{ data: card }, { data: cl }] = await Promise.all([
    postId ? supabase.from("calendar_posts").select("name").eq("id", postId).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("clients").select("display_name").eq("slug", slug).maybeSingle(),
  ]);
  const text = wakeText({ postId, client: clean((cl as JsonMap | null)?.display_name, 80) || slug,
    cardName: clean((card as JsonMap | null)?.name, 200) || clean(del!.title, 200), by: "", tweaks: clean(body.reason, 20) === "tweaks" });
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Authorization": "Bearer " + token, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(8000),
    });
    await r.body?.cancel();
    log({ event: "bot_" + outcome(r.status), status: r.status, id, post_id: postId, reason: clean(body.reason, 20) || "assigned" });
    return json({ ok: true, status: r.status });
  } catch (e) {
    log({ event: "bot_unsent", message: String((e as Error)?.name || e).slice(0, 80), id });
    return json({ ok: true, unsent: true });
  }
});
