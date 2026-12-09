// graphic-bot-wake: wakes the Claude graphics bot once when a thumbnail card is assigned to Graphics Bot (AI editor lane, 8 Dec 2026).
// Rules: logic.mjs. Called only by the database trigger zzz_graphic_bot_wake (migration 20261208160000) with the vault key
// in X-Graphic-Bot-Wake-Key and { deliverable_id }. One POST to the routine, never retried (the routine has no duplicate
// guard); skipped quietly when the secrets are unset; a 429 is logged as the daily cap.
// Required env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY. Optional: CLAUDE_GRAPHIC_BOT_URL, CLAUDE_GRAPHIC_BOT_TOKEN.
// Every client (no list).

import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { clean, FN, outcome, stillBot, wakeText } from "./logic.mjs";

type JsonMap = Record<string, unknown>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const log = (o: JsonMap) => console.log(JSON.stringify({ fn: FN, ...o }));

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const key = clean(req.headers.get("x-graphic-bot-wake-key"), 200);
  const { data: keyOk } = await supabase.rpc("graphic_bot_wake_key_ok", { p_key: key });
  if (keyOk !== true) return json({ ok: false, error: "unauthorized" }, 401);
  let body: JsonMap = {};
  try { body = JSON.parse(await req.text()) as JsonMap; } catch (_e) { return json({ ok: false, error: "invalid_body" }, 400); }
  const id = clean(body.deliverable_id, 120);
  if (!id) return json({ ok: false, error: "deliverable_id_required" }, 400);

  const { data: d } = await supabase.from("deliverables").select("id,kind,assignee_id,card_id,client_slug,title").eq("id", id).maybeSingle();
  const del = d as JsonMap | null;
  if (!stillBot(del)) { log({ event: "skipped", reason: "not_graphic_bot_now", id }); return json({ ok: true, skipped: "not_editor_bot_now" }); }
  const slug = clean(del!.client_slug, 80);
  const url = Deno.env.get("CLAUDE_GRAPHIC_BOT_URL") || "", token = Deno.env.get("CLAUDE_GRAPHIC_BOT_TOKEN") || "";
  if (!url || !token) { log({ event: "skipped", reason: "secrets_unset", id }); return json({ ok: true, skipped: "secrets_unset" }); }

  const postId = clean(del!.card_id, 120);
  const [{ data: card }, { data: cl }] = await Promise.all([
    postId ? supabase.from("calendar_posts").select("name").eq("id", postId).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("clients").select("display_name").eq("slug", slug).maybeSingle(),
  ]);
  const text = wakeText({ postId, deliverableId: id, client: clean((cl as JsonMap | null)?.display_name, 80) || slug,
    cardName: clean((card as JsonMap | null)?.name, 200) || clean(del!.title, 200), tweaks: clean(body.reason, 20) === "tweaks" });
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Authorization": "Bearer " + token, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(8000),
    });
    await r.body?.cancel();
    log({ event: "bot_" + outcome(r.status), status: r.status, id, post_id: postId });
    return json({ ok: true, status: r.status });
  } catch (e) {
    log({ event: "bot_unsent", message: String((e as Error)?.name || e).slice(0, 80), id });
    return json({ ok: true, unsent: true });
  }
});
