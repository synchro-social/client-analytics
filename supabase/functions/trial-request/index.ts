// trial-request: the Make trial reels button on an approved video card (Sidney, 2026-12-03). Rules: logic.mjs.
//
// Who may call: a SyncView staff key only (the shared browser write auth). Client review links are refused.
// Actions (POST JSON, every one names client = the client's slug):
//   status { post_ids: [...] }        -> { ok, cards: { <post_id>: null | { status, versions, result_link?, error? } } }
//   create { post_id, versions 2..6 } -> { ok, card: { status: "queued", ... } }  (refuses a second open request)
//   change_wake { version_id }        -> { ok, bot | skipped }  database trigger only, with the vault wake key (18 Dec 2026)
// The video link is read from the card on the server; the client's name from the clients table. The row goes into
// studio_trial_requests (service role only), the queue the trial reels bot works from, with the card's id (post_id)
// so the bot attaches its versions to the card; written without it while that column is not there yet.
// Required env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and the staff role key secrets the shared write auth reads.
// Optional: CLAUDE_TRIAL_BOT_URL and CLAUDE_TRIAL_BOT_TOKEN (wake the Claude trial bot once per new request),
// CLAUDE_TRIAL_BOT_CLIENTS (comma list of slugs or "all"; the test client when unset).

import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2.49.8";
import {
  authorizeBrowserWrite,
  browserWriteAuthResponse,
  normalizeBrowserWriteClient,
} from "../_shared/browser-write-auth.ts";
import { ACTIONS, approved, botOutcome, botText, botWanted, cardLink, changeOf, changeText, changeWanted, clean, FN, MAX_CARDS, missingPostIdColumn, OPEN, requestRow, rowForCard, shapeOf, versionsOf, WAKE_ACTION, withoutPostId, wokenBy } from "./logic.mjs";
import { maybeBotMade } from "../_shared/trial-maker.mjs";
import { withStaffPass } from "../_shared/staff-pass.ts";

type JsonMap = Record<string, unknown>;

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Max-Age": "7200",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-syncview-key, x-syncview-actor, x-syncview-role, x-syncview-source, x-syncview-client-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

class Refusal extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}

function db(): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
}

async function clientName(supabase: SupabaseClient, slug: string): Promise<string> {
  const { data } = await supabase.from("clients").select("slug,display_name").eq("slug", slug).maybeSingle();
  return clean((data as JsonMap | null)?.display_name, 80) || slug;
}

// The cards asked about, each with its one video link ("" when it has none) and whether its Video is Approved.
async function cardsWithLinks(supabase: SupabaseClient, client: string, ids: string[]): Promise<Record<string, { link: string; approved: boolean }>> {
  const { data: cards, error } = await supabase.from("calendar_posts").select("id,client,video_status,asset_url,video_deliverable_id").eq("client", client).in("id", ids);
  if (error) throw new Refusal(503, "card_unreadable");
  const dIds = ((cards || []) as JsonMap[]).map((c) => clean(c.video_deliverable_id, 80)).filter(Boolean);
  const subs: Record<string, JsonMap> = {};
  if (dIds.length) {
    const { data: ds, error: dErr } = await supabase.from("deliverables").select("id,file_url").in("id", dIds);
    if (dErr) throw new Refusal(503, "deliverable_unreadable");
    for (const d of (ds || []) as JsonMap[]) subs[clean(d.id, 80)] = d;
  }
  const out: Record<string, { link: string; approved: boolean }> = {};
  for (const c of (cards || []) as JsonMap[]) {
    out[clean(c.id, 120)] = { link: cardLink(c, subs[clean(c.video_deliverable_id, 80)]), approved: approved(c) };
  }
  return out;
}

// Every request row a card may show: the rows made for these cards (post_id) and the rows with these video links
// (older rows carry no card id). rowForCard (logic.mjs) picks each card's own newest row.
async function rowsFor(supabase: SupabaseClient, name: string, links: string[], postIds: string[]): Promise<JsonMap[]> {
  const out: JsonMap[] = [];
  const client = name.replace(/[\\%_]/g, (m) => "\\" + m);
  if (links.length) {
    let { data, error }: { data: unknown; error: unknown } = await supabase.from("studio_trial_requests").select("id,created_at,client,video_link,versions,status,result_link,error,post_id")
      .ilike("client", client).in("video_link", links).order("created_at", { ascending: false }).limit(200);
    if (error && missingPostIdColumn(error)) {
      ({ data, error } = await supabase.from("studio_trial_requests").select("id,created_at,client,video_link,versions,status,result_link,error")
        .ilike("client", client).in("video_link", links).order("created_at", { ascending: false }).limit(200));
    }
    if (error) throw new Refusal(503, "queue_unreadable");
    out.push(...((data || []) as JsonMap[]));
  }
  if (postIds.length) {
    const { data, error } = await supabase.from("studio_trial_requests").select("id,created_at,client,video_link,versions,status,result_link,error,post_id")
      .ilike("client", client).in("post_id", postIds).order("created_at", { ascending: false }).limit(200);
    if (error && !missingPostIdColumn(error)) throw new Refusal(503, "queue_unreadable");
    out.push(...((data || []) as JsonMap[]));
  }
  return out;
}

// One POST to the trial bot's routine with `text`; never retried (logic.mjs botOutcome names the answer in the log).
async function postToBot(text: string, id: string | null): Promise<string> {
  const url = Deno.env.get("CLAUDE_TRIAL_BOT_URL") || "", token = Deno.env.get("CLAUDE_TRIAL_BOT_TOKEN") || "";
  if (!url || !token) { console.log(JSON.stringify({ fn: FN, event: "bot_skipped", reason: "secrets_unset", id })); return "secrets_unset"; }
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Authorization": "Bearer " + token, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(8000),
    });
    await r.body?.cancel();
    return botOutcome(r.status);
  } catch (e) {
    console.log(JSON.stringify({ fn: FN, event: "bot_unsent", message: String((e as Error)?.name || e).slice(0, 80), id }));
    return "unsent";
  }
}

// A trial version moved to "change asked" wakes the trial bot (logic.mjs changeWanted, wokenBy). Called only by the
// database trigger zzz_trial_change_wake with the edit bot's wake key (X-Edit-Bot-Wake-Key, vault edit_bot_wake_key),
// never by a browser. Always answers 200 once the key is good: a wake that is skipped or lost never blocks anything,
// and the bot's 6-hourly sweep picks up any change still open.
async function changeWake(req: Request, body: JsonMap): Promise<Response> {
  const supabase = db();
  const { data: keyOk } = await supabase.rpc("edit_bot_wake_key_ok", { p_key: clean(req.headers.get("x-edit-bot-wake-key"), 200) });
  if (keyOk !== true) return json({ ok: false, error: "unauthorized" }, 401);
  const id = clean(body.version_id, 60);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ ok: false, error: "version_id_required" }, 400);
  const skip = (reason: string) => { console.log(JSON.stringify({ fn: FN, event: "change_skipped", reason, id })); return json({ ok: true, skipped: reason }); };
  const { data: v } = await supabase.from("studio_trial_versions").select("id,letter,status,post_id,change_part,change_by,change_note,change_at,parts,video,hook,hook_type").eq("id", id).maybeSingle();
  const why = changeWanted(v);
  if (why) return skip(why);
  const ver = v as JsonMap;
  const postId = clean(ver.post_id, 120);
  const { data: card } = await supabase.from("calendar_posts").select("id,client,name").eq("id", postId).maybeSingle();
  const slug = clean((card as JsonMap | null)?.client, 80);
  if (!card || !botWanted(slug, Deno.env.get("CLAUDE_TRIAL_BOT_CLIENTS") || "")) return skip(card ? "client_not_listed" : "card_not_found");
  // A version the bot made goes back to the bot, one a person made goes to that person (_shared/trial-maker.mjs). When the
  // request cannot be read, the bot is told as before: better one look too many than a change nobody makes.
  const { data: asked, error: askedError } = await supabase.from("studio_trial_requests").select("id").eq("post_id", postId).limit(1);
  const botMade = (x: JsonMap) => maybeBotMade(x) && (!!askedError || !!(asked || []).length);
  if (!botMade(ver)) return skip("person_made");
  const { data: rows } = await supabase.from("studio_trial_versions").select("id,letter,status,post_id,change_part,change_at,parts,video,hook,hook_type").eq("post_id", postId);
  const sibs = (rows || []) as JsonMap[];
  const first = wokenBy(ver, sibs.filter(botMade));
  if (first) return skip("card_woken_by_" + first);
  const text = changeText({ postId, client: await clientName(supabase, slug), cardName: clean((card as JsonMap).name, 200), letter: clean(ver.letter, 1),
    ...changeOf(ver), people: sibs.filter((x) => !botMade(x) && !changeWanted(x)).map((x) => clean(x.letter, 1)).sort() });
  const outcome = await postToBot(text, id);
  console.log(JSON.stringify({ fn: FN, event: "change_bot_" + outcome, id, post_id: postId, letter: clean(ver.letter, 1) }));
  return json({ ok: true, bot: outcome });
}

// Wakes the Claude trial bot once for a new request (logic.mjs botWanted). One POST, never retried: the routine has no
// duplicate guard, so even a timeout is left alone (the 6-hourly sweep picks up anything missed). Never fails the request.
async function wakeTrialBot(slug: string, row: JsonMap | null): Promise<void> {
  const url = Deno.env.get("CLAUDE_TRIAL_BOT_URL") || "", token = Deno.env.get("CLAUDE_TRIAL_BOT_TOKEN") || "";
  const id = clean(row?.id, 60) || null;
  if (!row || !botWanted(slug, Deno.env.get("CLAUDE_TRIAL_BOT_CLIENTS") || "")) return;
  if (!url || !token) { console.log(JSON.stringify({ fn: FN, event: "bot_skipped", reason: "secrets_unset", id })); return; }
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Authorization": "Bearer " + token, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
      body: JSON.stringify({ text: botText(row) }),
      signal: AbortSignal.timeout(8000),
    });
    await r.body?.cancel();
    console.log(JSON.stringify({ fn: FN, event: "bot_" + botOutcome(r.status), status: r.status, id }));
  } catch (e) {
    console.log(JSON.stringify({ fn: FN, event: "bot_unsent", message: String((e as Error)?.name || e).slice(0, 80), id }));
  }
}

Deno.serve(withStaffPass(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);
  let body: JsonMap;
  try { body = JSON.parse(await req.text()) as JsonMap; } catch (_e) { return json({ ok: false, error: "invalid_body" }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ ok: false, error: "invalid_body" }, 400);
  const action = clean(body.action, 20).toLowerCase();
  if (action === WAKE_ACTION) {
    try { return await changeWake(req, body); } catch (e) {
      console.error(JSON.stringify({ fn: FN, event: "change_error", message: String((e as Error)?.message || e).slice(0, 300) }));
      return json({ ok: false, error: "server_error" }, 500);
    }
  }
  const client = normalizeBrowserWriteClient(body.client);
  const supabase = db();
  try {
    if (!ACTIONS.includes(action)) throw new Refusal(400, "unknown_action");
    if (!client) throw new Refusal(400, "invalid_client");
    const principal = await authorizeBrowserWrite(supabase, req, client, FN);
    if (principal.kind !== "staff") throw new Refusal(403, "staff_only");
    const name = await clientName(supabase, client);

    if (action === "status") {
      const ids = [...new Set((Array.isArray(body.post_ids) ? body.post_ids : []).map((v) => clean(v, 120)).filter(Boolean))].slice(0, MAX_CARDS);
      if (!ids.length) return json({ ok: true, cards: {} });
      const cards = await cardsWithLinks(supabase, client, ids);
      const known = ids.filter((id) => cards[id]);
      const rows = await rowsFor(supabase, name, [...new Set(known.map((id) => cards[id].link).filter(Boolean))], known);
      const out: JsonMap = {};
      for (const id of ids) out[id] = cards[id] ? shapeOf(rowForCard(id, cards[id].link, rows)) : null;
      return json({ ok: true, cards: out });
    }

    // create
    const postId = clean(body.post_id, 120);
    if (!postId) throw new Refusal(400, "post_id_required");
    const versions = versionsOf(body.versions);
    if (versions == null) throw new Refusal(400, "versions_2_to_6");
    const card = (await cardsWithLinks(supabase, client, [postId]))[postId];
    if (!card) throw new Refusal(404, "card_not_found");
    if (!card.approved) throw new Refusal(409, "video_not_approved");
    if (!card.link) throw new Refusal(409, "no_video_link");
    const have = rowForCard(postId, card.link, await rowsFor(supabase, name, [card.link], [postId]));
    if (have && OPEN.includes(clean(have.status, 20))) return json({ ok: true, already: true, card: shapeOf(have) });
    const actor = clean(req.headers.get("x-syncview-actor"), 120) || principal.actor;
    const row = requestRow({ clientName: name, link: card.link, versions, actor, postId });
    let { data, error }: { data: unknown; error: unknown } = await supabase.from("studio_trial_requests").insert(row).select("*").maybeSingle();
    if (error && missingPostIdColumn(error)) {
      ({ data, error } = await supabase.from("studio_trial_requests").insert(withoutPostId(row)).select("*").maybeSingle());
    }
    if (error) throw new Refusal(503, "queue_write_failed");
    await wakeTrialBot(client, data as JsonMap | null);
    console.log(JSON.stringify({ fn: FN, event: "requested", client, post_id: postId, versions, id: (data as JsonMap | null)?.id || null }));
    return json({ ok: true, card: shapeOf(data as JsonMap) });
  } catch (e) {
    const auth = browserWriteAuthResponse(e);
    if (auth) return json({ ok: false, error: auth.code }, auth.status);
    if (e instanceof Refusal) return json({ ok: false, error: e.code }, e.status);
    console.error(JSON.stringify({ fn: FN, event: "error", message: String((e as Error)?.message || e).slice(0, 300) }));
    return json({ ok: false, error: "server_error" }, 500);
  }
}));
