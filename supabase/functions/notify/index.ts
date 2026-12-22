// Manual-only notification sender. SQL triggers commit durable intents; this
// function does not run automatically and never invokes n8n.
//
// Required deployment configuration before a deliberate manual invocation:
//   NOTIFY_RUNNER_KEY  service-only caller secret, sent as X-Notify-Runner-Key
//   SLACK_BOT_TOKEN    Slack bot token allowed to post in configured channels
// Optional:
//   NOTIFY_FORMAT      "compact" | "card" | "line" turns on the rich layout for
//                      creative-channel posts. Unset keeps the plain SQL text.
//   NOTIFY_URGENT_FORMAT  "compact" | "card" | "line" turns on the rich layout for
//                      the urgent editor ping (client, title, who pinged, a real
//                      "Open in SyncView" link). Unset keeps today's plain line
//                      byte for byte, bare address included.
//   NOTIFY_PREVIEW_SLACK_USER_ID  the only DM the preview action may post to.
//                      Kept out of the repo. Unset means preview is refused.

import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { timingSafeEqual } from "../_shared/staff-role-auth.ts";
import { postSlackChannelMessage } from "./slack-api.ts";
import { postSlackDirectPreview } from "./slack-api.ts";
import { postSlackDirectUrgentPreview, postSlackUrgentMessage } from "./slack-api.ts";
import { formatNotification, formatUrgent, isNotifyVariant, NOTIFY_VARIANTS, type NotifyInput, type NotifyVariant, type SlackMessage } from "./format.ts";
import { urgentWebsiteText } from "./urgent-link.ts";
import { botWanted, maybeBotMade } from "../_shared/trial-maker.mjs";

type Claim = { intent_id: string; attempt: number; destination_channel_id: string; text: string; client_msg_id: string; allow_mentions: boolean };
type JsonMap = Record<string, unknown>;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type, x-notify-runner-key",
  "Cache-Control": "no-store",
};
const MAX_BODY_BYTES = 2048;
const MAX_LIMIT = 10;

function clean(value: unknown): string { return String(value == null ? "" : value).trim(); }
function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: { ...CORS, "content-type": "application/json" } });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);
  const runnerKey = clean(Deno.env.get("NOTIFY_RUNNER_KEY"));
  if (!runnerKey) return json({ ok: false, error: "server_not_configured" }, 503);
  if (!timingSafeEqual(clean(req.headers.get("x-notify-runner-key")), runnerKey)) {
    return json({ ok: false, error: "unauthorized" }, 401);
  }
  let body: JsonMap = {};
  try {
    const declared = Number(req.headers.get("content-length") || 0);
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return json({ ok: false, error: "payload_too_large" }, 413);
    const raw = await req.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) return json({ ok: false, error: "payload_too_large" }, 413);
    const parsed = JSON.parse(raw || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json({ ok: false, error: "invalid_body" }, 400);
    body = parsed as JsonMap;
  } catch { return json({ ok: false, error: "invalid_body" }, 400); }
  const action = clean(body.action || "send");
  if (action !== "send" && action !== "health" && action !== "preview") return json({ ok: false, error: "action" }, 400);
  const limit = body.limit == null ? 10 : Number(body.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) return json({ ok: false, error: "limit" }, 400);

  const url = clean(Deno.env.get("SUPABASE_URL"));
  const serviceKey = clean(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  if (!url || !serviceKey) return json({ ok: false, error: "server_not_configured" }, 503);
  const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  if (action === "health") {
    const health = await supabase.rpc("production_notification_health_summary");
    const data = health.data as JsonMap | null;
    const keys = ["pending_stale", "sending_stale", "blocked", "unknown", "retryable_overdue", "total_open"];
    if (health.error || !data || typeof data !== "object" || Array.isArray(data)
        || keys.some(key => typeof data[key] !== "number" || !Number.isSafeInteger(data[key]) || Number(data[key]) < 0)) {
      return json({ ok: false, error: "notification_monitor_unavailable" }, 503);
    }
    const counts = Object.fromEntries(keys.map(key => [key, Number(data[key])]));
    const debt = counts.pending_stale + counts.sending_stale + counts.blocked + counts.unknown + counts.retryable_overdue;
    if (!Number.isSafeInteger(debt) || debt > counts.total_open) {
      return json({ ok: false, error: "notification_monitor_unavailable" }, 503);
    }
    return json({ ok: debt === 0, ...counts }, debt ? 503 : 200);
  }
  const slackToken = clean(Deno.env.get("SLACK_BOT_TOKEN"));
  if (!slackToken) return json({ ok: false, error: "server_not_configured" }, 503);
  if (action === "preview") return await preview(supabase, slackToken, body);
  const format = clean(Deno.env.get("NOTIFY_FORMAT"));
  const urgentFormat = clean(Deno.env.get("NOTIFY_URGENT_FORMAT"));
  const urgentVariant: NotifyVariant | null = isNotifyVariant(urgentFormat) ? urgentFormat : null;
  const claim = await supabase.rpc("production_notification_claim", { p_limit: limit });
  if (claim.error || !Array.isArray(claim.data)) return json({ ok: false, error: "notification_claim_unavailable" }, 503);

  const counts = { sent: 0, retryable: 0, blocked: 0, unknown: 0, skipped: 0, receipt_failed: 0 };
  const rows = claim.data as Claim[];
  // Trial version card (Q-Z): status intents raised by trial-reels' placement push are checked before posting.
  const trial = await trialRoutePlan(supabase, rows);
  const rich = isNotifyVariant(format) ? await richPlan(supabase, rows, format, trial) : new Map<string, RichPlan>();
  const done = new Map<string, { kind: string; messageId?: string; code?: string }>();
  for (const row of rows) {
    let text = clean(row.text);
    const plan = rich.get(row.intent_id);
    const earlier = plan?.partnerId ? done.get(plan.partnerId) : undefined;
    let lookupFailed = false;
    let urgentMessage: SlackMessage | null = null;
    if (row.allow_mentions === true) {
      try {
        const columns = "id,kind,state,attempt_count,destination_channel_id,deliverable_id,message"
          + (urgentVariant ? ",client_slug,actor_member_id,intended_member_id" : "");
        const intent = await supabase.from("production_notification_intents")
          .select(columns)
          .eq("id", row.intent_id).single();
        if (intent.error) throw new Error("urgent_link_lookup_failed");
        // The claim is validated here whichever layout is used; the rich layout is built only after it passes.
        text = urgentWebsiteText(row, intent.data, { explicitLink: urgentVariant !== null });
        if (urgentVariant) urgentMessage = await urgentRichMessage(supabase, row, intent.data, urgentVariant);
      } catch { lookupFailed = true; }
    }
    // The second half of a merged status+comment pair shares its partner's one
    // post: it records the same Slack receipt instead of posting again.
    // Any outcome is mirrored, never re-posted: an unknown merged post may
    // already be in the channel, so the partner must not post again.
    const trialSkip = trial.skip.get(row.intent_id);
    const trialLine = trial.lines.get(row.intent_id);
    if (trialLine && !plan) text = trialLine + ": " + text;
    const result = trialSkip
      ? { kind: "skipped" as const, code: trialSkip }
      : earlier && plan?.skip
      ? (earlier.kind === "sent" ? { kind: "sent" as const, messageId: earlier.messageId as string }
        : { kind: earlier.kind as "retryable" | "blocked" | "unknown", code: earlier.code || "merged_partner_not_sent" })
      : lookupFailed
      ? { kind: "retryable" as const, code: "urgent_link_context_unavailable" }
      : urgentMessage
      ? await postSlackUrgentMessage(slackToken, clean(row.destination_channel_id), urgentMessage, clean(row.client_msg_id))
      : plan && !plan.skip
      ? await postSlackChannelMessage(slackToken, clean(row.destination_channel_id), plan.message.text, clean(row.client_msg_id), false, fetch, plan.message.blocks, plan.message.attachments)
      : await postSlackChannelMessage(slackToken, clean(row.destination_channel_id), text, clean(row.client_msg_id), row.allow_mentions === true);
    done.set(row.intent_id, result.kind === "sent" ? { kind: "sent", messageId: result.messageId } : { kind: result.kind, code: result.code });
    const args = result.kind === "sent"
      ? { p_intent_id: row.intent_id, p_attempt: row.attempt, p_outcome: "sent", p_provider_message_id: result.messageId, p_failure_code: null }
      : { p_intent_id: row.intent_id, p_attempt: row.attempt, p_outcome: result.kind, p_provider_message_id: null, p_failure_code: result.code };
    const receipt = await supabase.rpc("production_notification_record_delivery", args);
    if (receipt.error) { counts.receipt_failed++; continue; }
    counts[result.kind]++;
  }
  const failed = counts.receipt_failed + counts.blocked + counts.unknown;
  return json({ ok: failed === 0, claimed: claim.data.length, ...counts }, failed ? 502 : 200);
});

/*
 * TRIAL VERSION CARD, Q-Z (plan 2026-11-trial-version-card, step 4; round 17 M3, round 18 L4): trial-reels moves a v2
 * trial card's work item with a request id that starts trial-route:. Its status intent is delivered only if the pushed
 * status still equals the work item's current status AND its receipt is the newest status_change of that item at
 * delivery time; otherwise it is recorded skipped (a stale or superseded push sends no card, and the re-push of the
 * current value sends one). It is never merged with a comment (that pairing is by actor, and the push's actor is the
 * robot admin). A delivered one names the versions it is about ("Version C needs tweaks"), read from the version rows.
 * Any read that fails leaves every intent as today (no skip, no names): a lookup problem never stops a delivery.
 */
type TrialPlan = { skip: Map<string, string>; lines: Map<string, string>; ids: Set<string> };
const STATUS_KINDS = ["status_smm_approval", "status_tweak"];
function requestIdOf(event: JsonMap): string {
  const p = event && typeof event.payload === "object" && event.payload ? event.payload as JsonMap : {};
  const out = p.outbound && typeof p.outbound === "object" ? p.outbound as JsonMap : {};
  return clean(out.dedup_key || p.dedup_key || p.request_id).replace(/^write-ui:status:deliverable:[^:]+:/, "");
}
// Which versions a pushed status is about: a part with a change open (Tweaks), or a part with a link and no SMM OK yet.
// A video change on a version the trial bot made is the bot's to fix, not the editor's (`botMade`, see trialBotMade).
function trialVersionLine(kind: string, part: string, versions: JsonMap[], botMade = false): string {
  const want = kind === "status_tweak" ? "tweak" : "smm";
  const live = versions.filter(v => !["dropped", "lost", "winner"].includes(clean(v.status)) && !v.client_pass_at);
  const hit = live.filter(v => {
    const parts = v.parts && typeof v.parts === "object" ? v.parts as JsonMap : null;
    const rec = parts && parts[part] && typeof parts[part] === "object" ? parts[part] as JsonMap : null;
    if (!rec) return want === "tweak" ? clean(v.status) === "change asked" : !v.smm_ok_at && !!clean(v.frame_url);
    if (want === "tweak") return !!rec.change && !(botMade && part === "video" && maybeBotMade(v));
    return !rec.change && !rec.held && !rec.smm_ok_at && (part !== "video" || !!clean(v.frame_url));
  }).map(v => clean(v.letter)).filter(Boolean).sort();
  if (!hit.length) return "";
  const names = hit.length === 1 ? "Version " + hit[0] : "Versions " + hit.slice(0, -1).join(", ") + " and " + hit[hit.length - 1];
  return names + (want === "tweak" ? (hit.length === 1 ? " needs tweaks" : " need tweaks") : (hit.length === 1 ? " is ready for SMM approval" : " are ready for SMM approval"));
}
// Whether the trial bot works for this client and made versions on this card: then it also makes the changes asked on them.
async function trialBotMade(supabase: Db, client: string, postId: string, versions: JsonMap[]): Promise<boolean> {
  if (!versions.some(maybeBotMade) || !botWanted(client, Deno.env.get("CLAUDE_TRIAL_BOT_CLIENTS") || "")) return false;
  const asked = await supabase.from("studio_trial_requests").select("id").eq("post_id", postId).limit(1);
  return !asked.error && Array.isArray(asked.data) && asked.data.length > 0;
}
async function trialRoutePlan(supabase: Db, claims: Claim[]): Promise<TrialPlan> {
  const plan: TrialPlan = { skip: new Map(), lines: new Map(), ids: new Set() };
  try {
    const ids = claims.filter(c => c.allow_mentions !== true).map(c => c.intent_id);
    if (!ids.length) return plan;
    const intents = await supabase.from("production_notification_intents").select("id,kind,deliverable_id,source_event_id,client_slug").in("id", ids);
    if (intents.error || !Array.isArray(intents.data)) return plan;
    const status = (intents.data as JsonMap[]).filter(r => STATUS_KINDS.includes(clean(r.kind)) && r.source_event_id != null);
    if (!status.length) return plan;
    const evs = await supabase.from("deliverable_events").select("id,deliverable_id,to_status,payload").in("id", status.map(r => r.source_event_id));
    if (evs.error || !Array.isArray(evs.data)) return plan;
    const byEvent = new Map((evs.data as JsonMap[]).map(e => [String(e.id), e]));
    const ours = status.filter(r => { const e = byEvent.get(String(r.source_event_id)); return !!e && requestIdOf(e).startsWith("trial-route:"); });
    if (!ours.length) return plan;
    const delIds = [...new Set(ours.map(r => clean(r.deliverable_id)))];
    const [dels, newest] = await Promise.all([
      supabase.from("deliverables").select("id,status,kind,card_id,client_slug").in("id", delIds),
      supabase.from("deliverable_events").select("id,deliverable_id").in("deliverable_id", delIds).eq("action", "status_change").order("id", { ascending: false }).limit(500),
    ]);
    if (dels.error || newest.error || !Array.isArray(dels.data) || !Array.isArray(newest.data)) return plan;
    const del = new Map((dels.data as JsonMap[]).map(d => [clean(d.id), d]));
    const top = new Map<string, number>();
    for (const e of newest.data as JsonMap[]) { const k = clean(e.deliverable_id); top.set(k, Math.max(top.get(k) || 0, Number(e.id) || 0)); }
    for (const r of ours) {
      const id = clean(r.id), e = byEvent.get(String(r.source_event_id)) as JsonMap, d = del.get(clean(r.deliverable_id));
      plan.ids.add(id);
      if (!d) continue;
      if (clean(d.status) !== clean(e.to_status)) plan.skip.set(id, "trial_route_superseded");
      else if ((top.get(clean(d.id)) || 0) !== Number(e.id)) plan.skip.set(id, "trial_route_not_newest");
    }
    // The versions each delivered card is about, from the version rows of its calendar card.
    for (const r of ours) {
      const id = clean(r.id);
      if (plan.skip.has(id)) continue;
      const d = del.get(clean(r.deliverable_id));
      if (!d || !clean(d.card_id)) continue;
      const vs = await supabase.from("studio_trial_versions").select("letter,status,frame_url,smm_ok_at,client_pass_at,parts,video,hook,hook_type").eq("post_id", clean(d.card_id)).ilike("client", clean(d.client_slug).replace(/[\\%_]/g, "\\$&"));
      if (vs.error || !Array.isArray(vs.data)) continue;
      const part = clean(d.kind) === "graphic" ? "thumbnail" : "video", rows = vs.data as JsonMap[];
      const botMade = clean(r.kind) === "status_tweak" && part === "video" && await trialBotMade(supabase, clean(d.client_slug), clean(d.card_id), rows);
      const line = trialVersionLine(clean(r.kind), part, rows, botMade);
      if (line) plan.lines.set(id, line);
    }
  } catch { return { skip: new Map(), lines: new Map(), ids: new Set() }; }
  return plan;
}

// The rich urgent layout. Everything shown (client name, card title, who
// pinged) is read here, at send time, from the rows the claimed intent points
// at; nothing is stored in the repository. The editor mention comes from the
// intent's own text and must equal the assigned editor's Slack ID, or the plain
// line (with its explicit link) goes instead. Any failure returns null: a
// formatting problem never stops an urgent delivery.
// `intent` is loosely typed on purpose: its column list is built at run time, so the
// Supabase client cannot infer the row shape and types it as an error placeholder.
async function urgentRichMessage(supabase: Db, row: Claim, intent: Db, variant: NotifyVariant): Promise<SlackMessage | null> {
  try {
    const mention = /^<@([UW][A-Z0-9]{8,})>/.exec(clean(row.text));
    const clientSlug = clean(intent.client_slug), deliverableId = clean(intent.deliverable_id);
    const memberIds = [clean(intent.intended_member_id), clean(intent.actor_member_id)].filter(Boolean);
    if (!mention || !clientSlug || !deliverableId || !clean(intent.intended_member_id)) return null;
    const [dels, clients, members] = await Promise.all([
      supabase.from("deliverables").select("id,title,client_slug").eq("id", deliverableId).maybeSingle(),
      supabase.from("clients").select("slug,display_name").eq("slug", clientSlug).maybeSingle(),
      supabase.from("team_members").select("id,name,slack_user_id").in("id", memberIds),
    ]);
    if (dels.error || clients.error || members.error || !dels.data || clean(dels.data.client_slug) !== clientSlug) return null;
    const people = new Map(((members.data || []) as JsonMap[]).map(m => [clean(m.id), m]));
    const editor = people.get(clean(intent.intended_member_id));
    if (!editor || clean(editor.slack_user_id) !== mention[1]) return null;
    const actor = people.get(clean(intent.actor_member_id));
    return formatUrgent({
      editorSlackId: mention[1], title: clean(dels.data.title), deliverableId,
      clientName: clients.data ? clean(clients.data.display_name) : "", pingedBy: actor ? clean(actor.name) : "",
    }, variant);
  } catch { return null; }
}

type RichPlan = { message: SlackMessage; partnerId?: string; skip?: boolean };
const MERGE_WINDOW_MS = 120_000;
// deno-lint-ignore no-explicit-any
type Db = any;

// Everything the layout needs, read once per batch. Any read that fails leaves
// the row on its plain SQL text: a formatting problem never stops a delivery.
async function loadContext(supabase: Db, intentIds: string[]) {
  const intents = await supabase.from("production_notification_intents")
    .select("id,kind,destination_kind,destination_channel_id,client_slug,deliverable_id,source_comment_id,actor_member_id,created_at")
    .in("id", intentIds);
  if (intents.error || !Array.isArray(intents.data)) return null;
  const rows = (intents.data as JsonMap[]).filter(r => r.destination_kind === "client_creative_channel" && r.kind !== "urgent");
  const ids = (key: string) => [...new Set(rows.map(r => clean(r[key])).filter(Boolean))];
  const [dels, clients, comments] = await Promise.all([
    ids("deliverable_id").length ? supabase.from("deliverables").select("id,title,client_slug,origin,card_id").in("id", ids("deliverable_id")) : { data: [] },
    ids("client_slug").length ? supabase.from("clients").select("slug,display_name").in("slug", ids("client_slug")) : { data: [] },
    ids("source_comment_id").length ? supabase.from("production_comments").select("id,author_name,body").in("id", ids("source_comment_id")) : { data: [] },
  ]);
  if (dels.error || clients.error || comments.error) return null;
  const byKey = (list: unknown, key: string) => new Map(((list || []) as JsonMap[]).map(r => [clean(r[key]), r]));
  return { rows, dels: byKey(dels.data, "id"), clients: byKey(clients.data, "slug"), comments: byKey(comments.data, "id") };
}

function inputFor(ctx: NonNullable<Awaited<ReturnType<typeof loadContext>>>, status: JsonMap | null, comment: JsonMap | null): NotifyInput | null {
  const anchor = (status || comment) as JsonMap;
  const del = ctx.dels.get(clean(anchor.deliverable_id));
  if (!del || clean(del.client_slug) !== clean(anchor.client_slug)) return null;
  const client = ctx.clients.get(clean(anchor.client_slug));
  const c = comment ? ctx.comments.get(clean(comment.source_comment_id)) : null;
  if (comment && !c) return null;
  return {
    status: status ? clean(status.kind) as NotifyInput["status"] : null,
    title: clean(del.title), clientName: client ? clean(client.display_name) : "",
    deliverableId: clean(del.id), clientSlug: clean(del.client_slug),
    cardId: clean(del.origin) === "calendar" ? clean(del.card_id) || null : null,
    comment: c ? { author: clean(c.author_name), body: clean(c.body) } : null,
  };
}

// A status change and the comment that came with it (same card, same person,
// within two minutes, both in this batch) become one post, sent on whichever
// comes first; the other intent records the same Slack receipt.
async function richPlan(supabase: Db, claims: Claim[], variant: NotifyVariant, trial?: TrialPlan): Promise<Map<string, RichPlan>> {
  const plans = new Map<string, RichPlan>();
  let ctx;
  try { ctx = await loadContext(supabase, claims.filter(c => c.allow_mentions !== true).map(c => c.intent_id)); } catch { return plans; }
  if (!ctx) return plans;
  const byId = new Map(ctx.rows.map(r => [clean(r.id), r]));
  const paired = new Set<string>();
  const order = claims.map(c => c.intent_id).filter(id => byId.has(id));
  for (const id of order) {
    if (paired.has(id)) continue;
    const row = byId.get(id) as JsonMap;
    const isStatus = clean(row.kind).startsWith("status_");
    const inTrial = (r: JsonMap) => !!trial && trial.ids.has(clean(r.id));
    const partner = inTrial(row) ? undefined : order.map(o => byId.get(o) as JsonMap).find(o => o !== row && !paired.has(clean(o.id)) && !inTrial(o)
      && clean(o.kind).startsWith("status_") !== isStatus && clean(o.deliverable_id) === clean(row.deliverable_id)
      && clean(o.destination_channel_id) === clean(row.destination_channel_id)
      && row.actor_member_id != null && clean(o.actor_member_id) === clean(row.actor_member_id)
      && Math.abs(Date.parse(clean(o.created_at)) - Date.parse(clean(row.created_at))) <= MERGE_WINDOW_MS);
    const status = isStatus ? row : partner && !isStatus ? partner : null;
    const comment = isStatus ? partner || null : row;
    const input = inputFor(ctx, status, comment);
    if (!input) continue;
    const line = trial && trial.lines.get(id);
    if (line) input.versions = line;
    const message = formatNotification(input, variant);
    plans.set(id, { message });
    if (partner) {
      const pid = clean(partner.id);
      paired.add(id); paired.add(pid);
      plans.set(pid, { message, partnerId: id, skip: true });
    }
  }
  return plans;
}

// Owner-only preview. Renders sample posts from real rows of ONE named client
// through formatNotification and sends them to one person's DM with the bot.
// It reads nothing from, and writes nothing to, the notification outbox.
async function preview(supabase: Db, token: string, body: JsonMap): Promise<Response> {
  // Only the pinned secret decides the recipient; the runner key is shared
  // with automated callers and does not prove who is asking.
  const target = clean(Deno.env.get("NOTIFY_PREVIEW_SLACK_USER_ID"));
  if (!/^[UW][A-Z0-9]{8,}$/.test(target)) return json({ ok: false, error: "preview_target" }, 400);
  const slug = clean(body.client_slug);
  if (!/^[a-z0-9][a-z0-9_-]{1,80}$/.test(slug)) return json({ ok: false, error: "client_slug" }, 400);
  const variants = body.variant == null ? NOTIFY_VARIANTS : isNotifyVariant(body.variant) ? [body.variant] : null;
  if (!variants) return json({ ok: false, error: "variant" }, 400);
  const client = await supabase.from("clients").select("slug,display_name").eq("slug", slug).maybeSingle();
  const del = await supabase.from("deliverables").select("id,title,client_slug,origin,card_id")
    .eq("client_slug", slug).eq("origin", "calendar").not("card_id", "is", null)
    .order("updated_at", { ascending: false }).limit(1).maybeSingle();
  if (client.error || del.error || !client.data || !del.data) return json({ ok: false, error: "preview_data_unavailable" }, 404);
  if (body.kind != null && body.kind !== "creative" && body.kind !== "urgent") return json({ ok: false, error: "kind" }, 400);
  if (body.kind === "urgent") {
    // The urgent layout, rendered from the same real rows and sent to the pinned
    // direct message only. The mention is the PERSON RUNNING THE PREVIEW, never
    // an editor, so nothing in this action can notify anyone else.
    const results: string[] = [];
    for (const variant of variants) {
      const intro = await postSlackDirectPreview(token, target, "Preview: urgent " + variant, [{ type: "section", text: { type: "mrkdwn", text: "*Preview · urgent · variant `" + variant + "`*  (only you see this; the mention below is you)", verbatim: true } }]);
      results.push(intro.kind);
      if (intro.kind !== "sent") break;
      const message = formatUrgent({
        editorSlackId: target, title: clean(del.data.title), clientName: clean(client.data.display_name),
        deliverableId: clean(del.data.id), pingedBy: "Preview (not a real ping)",
      }, variant);
      results.push((await postSlackDirectUrgentPreview(token, target, message)).kind);
    }
    const sent = results.filter(r => r === "sent").length;
    return json({ ok: sent === results.length, sent, attempted: results.length }, sent === results.length ? 200 : 502);
  }
  const comment = await supabase.from("production_comments").select("author_name,body")
    .eq("client_slug", slug).is("deleted_at", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
  const base: NotifyInput = {
    title: clean(del.data.title), clientName: clean(client.data.display_name), deliverableId: clean(del.data.id),
    clientSlug: slug, cardId: clean(del.data.card_id) || null,
  };
  const sampleComment = comment.data ? { author: clean(comment.data.author_name), body: clean(comment.data.body) } : { author: "Preview", body: "Sample comment text." };
  const samples: NotifyInput[] = [
    { ...base, status: "status_tweak", comment: sampleComment },
    { ...base, status: "status_smm_approval" },
    { ...base, comment: sampleComment },
  ];
  const results: string[] = [];
  for (const variant of variants) {
    const intro = await postSlackDirectPreview(token, target, "Preview: " + variant, [{ type: "section", text: { type: "mrkdwn", text: "*Preview · variant `" + variant + "`* (status + comment, status only, comment only)", verbatim: true } }]);
    results.push(intro.kind);
    if (intro.kind !== "sent") break;
    for (const sample of samples) {
      const message = formatNotification(sample, variant);
      results.push((await postSlackDirectPreview(token, target, message.text, message.blocks, fetch, message.attachments)).kind);
    }
  }
  const sent = results.filter(r => r === "sent").length;
  return json({ ok: sent === results.length, sent, attempted: results.length }, sent === results.length ? 200 : 502);
}
