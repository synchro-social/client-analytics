// Supabase Edge Function: trial-reels
//
// One video, several versions (A to G) that differ in the text hook, each posted as an Instagram trial reel, the
// winner kept after 24 h. This is the SyncView half: the card's switch, each version's Frame.io link, each
// reviewer's answer, the trial timer and the winner. Plan: docs/features/TRIAL_REELS_PLAN.md (approved as #2352).
// The rules are in logic.mjs.
//
// What it never does:
//   * write the card's status: the page calls today's saves (Approve to Kasper, Kasper's approve, the client's
//     approve) when a stage is finished, so every existing rule, notification and sync runs unchanged;
//   * write the card's one link (deliverables.file_url and, through the existing projection, calendar_posts.asset_url):
//     that stays today's Production attach (production-write "attachment"). For the version that is on the card it
//     only checks that the card already carries the same link, then copies it;
//   * touch any Section 4 function, the drift robot or the projection triggers.
//
// Who may call: a staff key for everything; a client review link for read and answer only, with its review token
// when the page has one and without one when it has none (owner, Q5: the client link works like today), and only for
// a client that the page switch trial_reels_pages lists (today: the test client only).
//
// Production's Assets ask read with probe: true (staff only) for each version link's sharing state, the same check
// and the same words as its Deliverable file row (see probeLink).
//
// Required env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and the staff role key secrets the shared write auth reads.

import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2.49.8";
import * as V2mod from "./v2.mjs";
import * as RouteMod from "./route.mjs";
/* The v2 rules (trial version card plan) are plain JavaScript; this is their one typed boundary in this file. */
type V2Result = { error?: string; patch?: JsonMap | null; patches?: Change[]; already?: boolean; restarted?: unknown; updates?: Change[];
  rules?: string; card_letter?: string | null; parts?: JsonMap; [k: string]: unknown };
const V2 = V2mod as unknown as Record<string, (...args: unknown[]) => V2Result>;
const V2_LETTERS = (V2mod as unknown as { V2_LETTERS: string[] }).V2_LETTERS;
// deno-lint-ignore no-explicit-any
const Route = RouteMod as any;
import { botWanted, maybeBotMade } from "../_shared/trial-maker.mjs";
import {
  authorizeBrowserWrite,
  BrowserWriteAuthError,
  browserWriteAuthResponse,
  normalizeBrowserWriteClient,
} from "../_shared/browser-write-auth.ts";
import {
  ACTIONS,
  addVersion,
  answerPatches,
  changePart,
  clean,
  cleanLink,
  deliverableUuid,
  CLIENT_ACTIONS,
  TOKENLESS_ACTIONS,
  dropPatch,
  newCutPatch,
  FLAG_KEY,
  flagAllows,
  healMainPatch,
  LETTERS,
  ledgerRows,
  oneRowPerLetter,
  staffAllows,
  LIST_MANY_ACTION,
  LIST_MANY_ALL,
  WAITING_ACTION,
  WAITING_STAGES,
  flagOnForSome,
  listManyPlan,
  likeExact,
  linkPatch,
  pressText,
  requestIdOf,
  scrapCardPatch,
  scrapRefusal,
  probeHostAllowed,
  probeSignIn,
  probeUrl,
  probeVerdict,
  readShape,
  settleWinner,
  trialPatches,
  undoWinnerPatches,
  winnerPatches,
  autoTrialPatches,
  fieldsAvailable,
  versionFieldsPatch,
  statusLedgerRows,
  versionStatusPatches,
  importPlan,
} from "./logic.mjs";
import { withStaffPass } from "../_shared/staff-pass.ts";

const FN = "trial-reels";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-syncview-key, x-syncview-actor, x-syncview-role, x-syncview-source, x-syncview-client-token",
  "Access-Control-Max-Age": "7200",
  "Cache-Control": "no-store",
};

type JsonMap = Record<string, unknown>;
type Version = Record<string, unknown> & { id: string; letter: string; status: string };
type Change = { id: string; letter: string; from: string; patch: JsonMap; from_word?: string | null; to_word?: string | null };
type Principal = { kind: "staff" | "client"; actor: string; role: string; source: string };

class Refusal extends Error {
  // extra: what the page needs to say why (the gate's reason, version and part), never anything about another client.
  constructor(readonly status: number, readonly code: string, readonly extra: JsonMap | null = null) {
    super(code);
  }
}

// One client for the life of the worker, so its connections to the database are reused between requests.
let sbClient: SupabaseClient | null = null;
function db(): SupabaseClient {
  return sbClient || (sbClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  }));
}
// Work that should finish after the answer has gone (the platform keeps the worker for it where it can).
function keepRunning(p: Promise<unknown>): void {
  const rt = (globalThis as unknown as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  try { rt?.waitUntil?.(p); } catch (_e) { /* the answer is already correct without it */ }
}

/* Every change is said at once to the staff pages that have the card open (owner, 2026-10-28: "if a client does
   something on the trial, like approves, it shows immediately on the calendar"). One Realtime broadcast on the fixed
   channel trial-reels whose only field is the first 12 hex of sha256(post_id): anyone with the publishable key can
   join a public channel, so it names no client and no card; a staff page hashes the cards it holds and reads only a
   match through this function. Best effort, after the answer: a page that misses it catches up on its 30 s read. */
async function shortHash(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 12);
}
function announce(_client: string, postId: string): void {
  const url = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key || !postId) return;
  const sent = shortHash(postId).then((h) => fetch(url.replace(/\/$/, "") + "/realtime/v1/api/broadcast", {
    method: "POST",
    headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ topic: "trial-reels", event: "changed", payload: { h } }] }),
  })).then((r) => { if (!r.ok) console.warn(JSON.stringify({ fn: FN, announce: "http_" + r.status })); })
    .catch(() => console.warn(JSON.stringify({ fn: FN, announce: "failed" })));
  keepRunning(sent);
}

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

/* The switches, one read for a card or for a list of any length (a card used to ask for each on its own):
     trial_reels_pages        the page switch: a client it does not list is refused
     trial_versions_v2        the v2 rules, and a version's own thumbnail and caption (a page from before cannot write
                              fields a newer page would then show differently)
     trial_versions_v2_start  Start trial and the morning rule (plan 16.5)
     trial_clients_review     clients review every trial version. Absent or off (Sidney, 8 Dec 2026), only the card's own
                              version ever waits on the client
     trial_alfred_review      the Alfred step, SMM to Alfred to Kasper (Sidney, 21 Dec 2026). Absent or off, the SMM's OK goes
                              to Kasper as before and the review bot is told there is nothing to look at
     trial_reels_kasper_members  Kasper's roster ids: an answer he gives never reads as one that skipped him */
const FLAGS = { pages: FLAG_KEY, v2: "trial_versions_v2", start: "trial_versions_v2_start", review: "trial_clients_review",
  alfred: "trial_alfred_review", kasper: "trial_reels_kasper_members" } as const;
type Flags = Record<keyof typeof FLAGS, unknown>;
let lastFlags: Flags | null = null;
async function readFlags(supabase: SupabaseClient): Promise<Flags> {
  const { data, error } = await supabase.from("syncview_runtime_flags").select("key,value").in("key", Object.values(FLAGS));
  if (error) throw new Refusal(503, "switch_unreadable");
  const of = (key: string) => ((data || []) as JsonMap[]).find((r) => r.key === key)?.value;
  return lastFlags = Object.fromEntries(Object.entries(FLAGS).map(([name, key]) => [name, of(key)])) as Flags;
}
/* What is on for one client. */
type On = { v2: boolean; start: boolean; review: boolean; alfred: boolean };
const onFor = (flags: Flags, client: string): On => ({ v2: flagAllows(flags.v2, client), start: flagAllows(flags.start, client),
  review: flagAllows(flags.review, client), alfred: flagAllows(flags.alfred, client) });

/* SPEED (2026-12-21): what a list needs of its cards, read together. Each card used to ask for its own versions, card row,
   link and switches, about seven questions a card: Kasper's queue reads every client's cards on every opening, and waited
   about two seconds on it. Now every card's versions and card rows are two questions, and the links one more, however
   many cards there are. The answers are the ones each card got before. */
/* The rows of a table whose column is one of these values, asked in groups so the address stays short. An answer at the
   platform's 1,000 row cap may be missing rows, so that group is asked again in halves: a row is never left out in silence. */
const IN_GROUP = 80, ROW_CAP = 1000;
async function readIn(supabase: SupabaseClient, table: string, columns: string, column: string, values: string[], refusal: string): Promise<JsonMap[]> {
  const uniq = [...new Set(values.filter(Boolean))];
  if (!uniq.length) return [];
  if (uniq.length > IN_GROUP) {
    const groups: string[][] = [];
    for (let i = 0; i < uniq.length; i += IN_GROUP) groups.push(uniq.slice(i, i + IN_GROUP));
    return (await Promise.all(groups.map((g) => readIn(supabase, table, columns, column, g, refusal)))).flat();
  }
  const { data, error } = await supabase.from(table).select(columns).in(column, uniq);
  if (error) throw new Refusal(503, refusal);
  const rows = (data || []) as unknown as JsonMap[];
  if (rows.length < ROW_CAP || uniq.length === 1) return rows;
  const half = Math.ceil(uniq.length / 2);
  return (await Promise.all([uniq.slice(0, half), uniq.slice(half)].map((g) => readIn(supabase, table, columns, column, g, refusal)))).flat();
}
type Listed = { versions: Version[]; card: JsonMap; link: string; seen: string };
// A card's client, case aside (the studio may spell it otherwise; readVersionRows asks with ILIKE), and its id.
const listedKey = (client: unknown, postId: unknown) => clean(client, 80).toLowerCase() + "|" + clean(postId, 120);
/* rows: switch rows of any number of clients. A card whose row is gone is left out, as before; a read that failed refuses
   the whole list (the page keeps what it holds and asks again), so a card never looks like an ordinary one by accident. */
async function readListed(supabase: SupabaseClient, rows: JsonMap[], flags: Flags): Promise<Map<string, Listed>> {
  const ids = rows.map((r) => clean(r.post_id, 120));
  const [versionRows, cardRows] = await Promise.all([
    readIn(supabase, "studio_trial_versions", "*", "post_id", ids, "versions_unreadable"),
    readIn(supabase, "calendar_posts", CARD_COLUMNS, "id", ids, "card_unreadable"),
  ]);
  const cards = new Map(cardRows.map((c) => [listedKey(c.client, c.id), c]));
  const wanted = rows.map((sw) => cards.get(listedKey(sw.client, sw.post_id))).filter(Boolean) as JsonMap[];
  const [itemRows] = await Promise.all([
    readIn(supabase, "deliverables", "id,file_url,status,updated_at", "id", wanted.flatMap((c) => [clean(c.video_deliverable_id, 80), clean(c.graphic_deliverable_id, 80)]), "deliverable_unreadable"),
    askBotCards(supabase, (versionRows as Version[]).filter((v) => maybeBotMade(v)).map((v) => clean(v.post_id, 120)))]);
  withMakers(versionRows as Version[]);
  const items = new Map(itemRows.map((d) => [String(d.id), d]));
  const versionsOf = new Map<string, Version[]>();
  for (const v of versionRows as Version[]) {
    const key = listedKey(v.client, v.post_id), list = versionsOf.get(key);
    if (list) list.push(v); else versionsOf.set(key, [v]);
  }
  const out = new Map<string, Listed>();
  for (const sw of rows) {
    const key = listedKey(sw.client, sw.post_id), card = cards.get(key);
    if (!card) continue;
    const on = onFor(flags, clean(sw.client, 80)), stored = versionsOf.get(key) || [], video = items.get(clean(card.video_deliverable_id, 80)), graphic = items.get(clean(card.graphic_deliverable_id, 80));
    out.set(key, { versions: versionsSeen(stored, sw, on, card), card, link: clean(video?.file_url, 2048) || clean(card.asset_url, 2048),
      seen: JSON.stringify([on, sw, card, video, graphic, stored.map((v) => [v.id, v.updated_at, v.bot_made]).sort()]) });
  }
  return out;
}

/* Every card of one client whose switch is on (rows: its trial_reel_cards rows with enabled = true), as the list
   answers it, from what readListed read. The writes a read may make (the rules, the link's copy, the start) still go one
   card at a time, side by side. */
async function listCards(supabase: SupabaseClient, client: string, rows: JsonMap[], who: Principal, flags: Flags, read: Map<string, Listed>, readonly = false): Promise<JsonMap> {
  const on = onFor(flags, client);
  const listed = await Promise.all(rows.map(async (sw) => {
    const id = clean(sw.post_id, 120);
    const got = read.get(listedKey(sw.client, id));
    if (!got) return null;
    const { versions: first, card, link } = got;
    // A readonly list (Production's, plan 3.5, round 9 M5) writes nothing at all: no decision, heal or start.
    if (readonly) return [id, wholeCard(first, { who, link, card, sw, on })] as const;
    const now = await decideIfDue(supabase, client, id, sw, first, card, link, on);
    if (who.kind === "staff" && !V2.swapPending(sw)) await healMain(supabase, client, id, now, link, who, isV2(sw) ? clean(sw.card_letter, 1) || "A" : null);
    // The Posted auto-start is the v1 rule (3.4): a v2 trial starts only by Start trial or the morning rule (step 4).
    const { versions, winner } = isV2(sw) ? { versions: await startIfMorning(supabase, client, id, now, card, sw, link, on), winner: sw.winner_letter }
      : await startIfPosted(supabase, client, id, now, card, who, sw, on, link);
    return [id, wholeCard(versions, { who, link, card, sw: { ...sw, winner_letter: winner }, on })] as const;
  }));
  const cards: JsonMap = {};
  for (const entry of listed) if (entry) cards[entry[0]] = entry[1];
  return cards;
}

/* The switch rows of the cards on trial, for these clients or (null) for every client, past the platform's row cap. */
async function readSwitchRows(supabase: SupabaseClient, clients: string[] | null): Promise<JsonMap[]> {
  const rows: JsonMap[] = [];
  for (let from = 0; ; from += ROW_CAP) {
    let q = supabase.from("trial_reel_cards").select("*").eq("enabled", true);
    if (clients) q = q.in("client", clients);
    const { data, error } = await q.order("client", { ascending: true }).order("post_id", { ascending: true }).range(from, from + ROW_CAP - 1);
    if (error) throw new Refusal(503, "switch_row_unreadable");
    rows.push(...((data || []) as JsonMap[]));
    if (!data || data.length < ROW_CAP) return rows;
  }
}

/* list_many (OPEN_REPAIRS 631): the lists of many clients in one request, for Kasper's queue and the staff pages that
   read every client. Staff key only (the same shared auth; a staff key is not tied to one client). The page switch is
   read once and checked per client exactly as a single list does: a client it leaves out is not read and not in the
   answer. One query for the switch rows of every client asked, then each client as a single list answers it. A
   function from before this answers 400 unknown_action, and the page then asks one client at a time.
   clients: "all" (2026-12-21) asks for every client that has a card on trial, and only those are in the answer, marked
   all: true. Kasper's queue asks it while the page is still loading, before the page knows its client list; a function
   from before answers 400 invalid_clients and the page names its clients as before. */
async function listMany(supabase: SupabaseClient, req: Request, body: JsonMap): Promise<Response> {
  const all = body.clients === LIST_MANY_ALL;
  const requested = Array.isArray(body.clients) ? (body.clients as unknown[]).map((c) => normalizeBrowserWriteClient(c)) : null;
  const first = all ? LIST_MANY_ALL : requested && requested.find(Boolean);
  if (!first) throw new Refusal(400, "invalid_clients");
  const flagsP = begun(readFlags(supabase));
  const principal = await principalFor(supabase, req, first, LIST_MANY_ACTION);
  if (principal.kind !== "staff") throw new Refusal(403, "staff_only");
  if (!staffAllows(principal.role, LIST_MANY_ACTION)) throw new Refusal(403, "role_not_allowed");
  const everyP = all ? begun(readSwitchRows(supabase, null)) : null;
  const flags = await flagsP;
  const readonly = body.readonly === true;
  const clients: JsonMap = {};
  let rows: JsonMap[], allowed: string[];
  if (everyP) {
    rows = await everyP;
    allowed = [...new Set(rows.map((r) => clean(r.client, 80).toLowerCase()))].filter((slug) => flagAllows(flags.pages, slug));
  } else {
    const plan = listManyPlan(requested, flags.pages);
    if (plan.error) throw new Refusal(400, plan.error);
    allowed = plan.clients as string[];
    if (!allowed.length) return json({ ok: true, clients });
    rows = await readSwitchRows(supabase, allowed);
  }
  const byClient: Record<string, JsonMap[]> = {};
  for (const slug of allowed) byClient[slug] = [];
  for (const row of rows) {
    const slug = clean(row.client, 80).toLowerCase();
    if (byClient[slug]) byClient[slug].push(row);
  }
  const read = await readListed(supabase, Object.values(byClient).flat(), flags);
  const answers = await Promise.all(allowed.map(async (slug) => [slug, await listCards(supabase, slug, byClient[slug], principal, flags, read, readonly)] as const));
  for (const [slug, cards] of answers) {
    clients[slug] = { cards };
    if (!readonly) routeListed(supabase, slug, cards, read, onFor(flags, slug));
  }
  return json(all ? { ok: true, all: true, clients } : { ok: true, clients });
}

/* waiting (21 Dec 2026, Sidney: Alfred reviews trials too): every version that waits on Alfred, or on Kasper, for the review
   bot (higgsfield-mcp trialreview.mjs). One line a version, with what the reviewer looks at and each waiting part's number,
   which its answer sends back as `expected`, so a part that moved since is never decided on. trial_cards names every
   running trial card, waiting or not, because the bot must not decide on one as if it were an ordinary card.
   One switch, trial_alfred_review, turns on both lists: `on` is false until it names a client, and only the cards of the
   clients it names are here. Reads only: no rule is decided, no link copied, no trial started. */
async function waitingList(supabase: SupabaseClient, req: Request, body: JsonMap): Promise<Response> {
  const stage = clean(body.stage, 10).toLowerCase();
  if (!WAITING_STAGES.includes(stage)) throw new Refusal(400, "stage_invalid");
  const flagsP = begun(readFlags(supabase));
  const principal = await principalFor(supabase, req, LIST_MANY_ALL, WAITING_ACTION);
  if (principal.kind !== "staff") throw new Refusal(403, "staff_only");
  if (!staffAllows(principal.role, WAITING_ACTION)) throw new Refusal(403, "role_not_allowed");
  // Switches that cannot be read just now are those this worker read last: the bot may not decide on any card without this list.
  const flags = await flagsP.catch((e) => { if (lastFlags) return lastFlags; throw e; });
  if (!flagOnForSome(flags.alfred)) return json({ ok: true, stage, on: false, waiting: [], trial_cards: [] });
  const rows = (await readSwitchRows(supabase, null)).filter((sw) => isV2(sw) && !clean(sw.winner_letter, 1) && !sw.trial_closed_at
    && flagAllows(flags.pages, clean(sw.client, 80)) && flagAllows(flags.alfred, clean(sw.client, 80)));
  const read = await readListed(supabase, rows, flags);
  const waiting: JsonMap[] = [], trialCards: string[] = [];
  for (const sw of rows) {
    const got = read.get(listedKey(sw.client, sw.post_id));
    if (!got || clean(got.card.status, 40) === "Archived") continue;
    const { versions, card, link } = got;
    const cardLetter = clean(sw.card_letter, 1) || "A", postId = clean(sw.post_id, 120);
    trialCards.push(postId);
    // A winner being picked, or a version dropped: nothing can be answered for those few seconds.
    if (V2.swapPending(sw)) continue;
    const seen = { rules: "v2", card: v2Card(card), cardLetter, versions };
    for (const w of V2.waitingVersions(versions, stage, { cardLetter, current: currentOf(versions, card, cardLetter, link) }) as unknown as JsonMap[]) {
      const v = versions.find((x) => x.letter === w.letter)!;
      waiting.push({ client: clean(sw.client, 80).toLowerCase(), post_id: postId, card: clean(card.name, 200) || null, trial_only: sw.trial_only === true, ...w,
        frame_url: (v.letter === cardLetter && link) || clean(v.frame_url, 2048) || null, hook: v.hook || null, ...(V2.effectiveFields(v, seen) as JsonMap) });
    }
  }
  return json({ ok: true, stage, on: true, waiting, trial_cards: trialCards });
}

/* Staff key, or a client review token, through the shared auth. A client link with no token at all is let through
   for reading and answering only (TOKENLESS_ACTIONS; owner, Q5), and only because the switch check below names its client. */
async function principalFor(supabase: SupabaseClient, req: Request, client: string, action: string): Promise<Principal> {
  try {
    return await authorizeBrowserWrite(supabase, req, client, FN) as Principal;
  } catch (e) {
    if (e instanceof BrowserWriteAuthError && e.code === "credentials_required" && TOKENLESS_ACTIONS.includes(action)) {
      return { kind: "client", actor: "client:" + client, role: "client", source: FN };
    }
    throw e;
  }
}

const REVISION_CHECKED = ["answer", "version_status_set", "version_fields_set", "version_link_set"];
const CARD_COLUMNS = "id,client,name,status,video_status,video_status_at,graphic_status,graphic_status_at,caption_status,caption_status_at,asset_url,video_deliverable_id,graphic_deliverable_id,thumbnail_url,caption,cta,scheduled_date";
async function readCard(supabase: SupabaseClient, client: string, postId: string): Promise<JsonMap> {
  const { data, error } = await supabase.from("calendar_posts")
    .select(CARD_COLUMNS)
    .eq("client", client).eq("id", postId).maybeSingle();
  if (error) throw new Refusal(503, "card_unreadable");
  if (!data) throw new Refusal(404, "card_not_found");
  return data as JsonMap;
}

/* The card's one link, as Production shows it today: the video sub-issue's file_url, or the card's own link when the
   sub-issue has none or there is no sub-issue. */
async function mainLink(supabase: SupabaseClient, card: JsonMap): Promise<string> {
  const deliverableId = clean(card.video_deliverable_id, 80);
  if (deliverableId) {
    const { data, error } = await supabase.from("deliverables").select("file_url").eq("id", deliverableId).maybeSingle();
    if (error) throw new Refusal(503, "deliverable_unreadable");
    const fileUrl = clean(data && (data as JsonMap).file_url, 2048);
    if (fileUrl) return fileUrl;
  }
  return clean(card.asset_url, 2048);
}

// The card's version rows as stored.
async function readVersionRows(supabase: SupabaseClient, client: string, postId: string): Promise<Version[]> {
  // Together with its trial request, so whose each version is costs nobody a wait.
  const [{ data, error }] = await Promise.all([supabase.from("studio_trial_versions").select("*").eq("post_id", postId).ilike("client", likeExact(client)), askBotCards(supabase, [postId])]);
  if (error) throw new Refusal(503, "versions_unreadable");
  return withMakers((data || []) as Version[]);
}
/* Whose each version is, on the rows every rule reads (v2.mjs botFixes, madeBy): `bot_made`, and `bot_on` while the trial bot works for
   that client. A card with a trial request stays known to this worker. A request that cannot be read just now makes the version a
   person's: then the team sees the change too, and nobody misses it. */
const botCards = new Set<string>();
async function askBotCards(supabase: SupabaseClient, postIds: string[]): Promise<void> {
  const ask = postIds.filter((id) => id && !botCards.has(id));
  if (!ask.length) return;
  try { for (const r of await readIn(supabase, "studio_trial_requests", "post_id", "post_id", ask, "requests_unreadable")) botCards.add(clean(r.post_id, 120)); }
  catch (_e) { console.warn(JSON.stringify({ fn: FN, makers: "requests_unreadable", cards: ask.length })); }
}
function withMakers(rows: Version[]): Version[] {
  const clients = Deno.env.get("CLAUDE_TRIAL_BOT_CLIENTS") || "";
  for (const v of rows) if (maybeBotMade(v) && botCards.has(clean(v.post_id, 120))) Object.assign(v, { bot_made: true, bot_on: botWanted(v.client, clients) });
  return rows;
}
// One row a letter, seen through the card's own winner letter (settleWinner): a winner the studio writes on a row is never read.
const versionsStored = (rows: Version[], sw: JsonMap | null | undefined) =>
  settleWinner(oneRowPerLetter(rows.filter((v) => LETTERS.includes(String(v.letter)))) as Version[], sw?.winner_letter) as Version[];
/* The versions as every rule and reader sees them: only those the client is asked about ever wait on the client. While
   clients do not review trials that is the card's own version alone, and on a card marked Trial only no version at all
   (Sidney, 21 Dec 2026: "skip the client"): the SMM, Kasper, then ready. A part somebody sent to the client by hand is the
   exception to both. Nothing waits on Alfred while his step is off, nor on anybody for a thumbnail the card marks N/A. */
function versionsSeen(rows: Version[], sw: JsonMap | null | undefined, { review, alfred }: { review: boolean; alfred: boolean }, card: JsonMap | null): Version[] {
  const kept = versionsStored(rows, sw), all = isV2(sw) ? V2.skipUnusedThumbnail(kept, card, clean(sw?.card_letter, 1) || "A") as unknown as Version[] : kept;
  const stored = alfred ? all : V2.skipAlfredStep(all) as unknown as Version[];
  if (sw?.trial_only !== true && review) return stored;
  return V2.skipClientStep(stored, sw?.trial_only === true ? "" : clean(sw?.card_letter, 1) || "A") as unknown as Version[];
}
async function readVersions(supabase: SupabaseClient, client: string, postId: string, sw: JsonMap | null | undefined, on: On, card: JsonMap | null): Promise<Version[]> {
  return versionsSeen(await readVersionRows(supabase, client, postId), sw, on, card);
}

/* Posted starts the trial (logic.mjs autoTrialPatches): on any request that reads a card whose video is Posted and
   whose approved versions are not on trial yet, they go on trial here, with a trial_start ledger row and the broadcast.
   Answers the versions as they now are. A refused write leaves them as read (the next request tries again). */
// Answers the versions as they now are, and the card's winner (one picked at Posted when only one version was left).
async function startIfPosted(supabase: SupabaseClient, client: string, postId: string, versions: Version[], card: JsonMap,
  who: Principal, sw: JsonMap, on: On, link?: string): Promise<{ versions: Version[]; winner: unknown }> {
  const winnerLetter = sw.winner_letter;
  const r = autoTrialPatches(versions, { cardStatus: card.video_status, postedAt: card.video_status_at, nowMs: Date.now(), mainLink: link });
  if (!r.patches.length) return { versions, winner: winnerLetter };
  const now = new Date().toISOString();
  /* The card's winner first: it is the only truth (settleWinner), so a refused write leaves nothing done and the next
     read tries again. The other order left a version row saying winner with no card winner: read as on trial with no
     24 h, nothing retried and no pick showed (Codex on #2444). If the version's own write is then refused (it changed
     since the read, or the database refused it), the card's winner is taken back, so it never names a cut nobody
     approved (Codex on #2445); the next read starts again from the version as it now is. */
  let wroteWinner = false;
  try {
    if (r.winner) {
      const { error } = await supabase.from("trial_reel_cards").update({ winner_letter: r.winner, updated_at: now, updated_by: "posted" })
        .eq("client", client).eq("post_id", postId);
      if (error) throw new Error("winner_write_failed");
      wroteWinner = true;
    }
    await applyChanges(supabase, versions, r.patches as Change[], now);
  } catch (_e) {
    if (wroteWinner) {
      const { error } = await supabase.from("trial_reel_cards").update({ winner_letter: winnerLetter ?? null, updated_at: now, updated_by: "posted" })
        .eq("client", client).eq("post_id", postId).eq("winner_letter", r.winner as string);
      if (error) console.warn(JSON.stringify({ fn: FN, auto_trial: "winner_not_taken_back", post_id: postId }));
    }
    console.warn(JSON.stringify({ fn: FN, auto_trial: "not_started", post_id: postId }));
    return { versions, winner: winnerLetter };
  }
  const { error } = await supabase.from("calendar_post_events").insert(ledgerRows(client, postId, r.patches as Change[], who, now, r.winner ? "winner_set" : "trial_start"));
  if (error) console.warn(JSON.stringify({ fn: FN, ledger: "insert_failed", post_id: postId }));
  announce(client, postId);
  const winner = r.winner || winnerLetter;
  return { versions: await readVersions(supabase, client, postId, { ...sw, winner_letter: winner }, on, card), winner };
}

/* SPEED (session Swift, 2026-10-27, OPEN_REPAIRS 554): every read a request may need starts at once and each answer
   is looked at in the old order, so a request is refused for exactly the same reason as before; only the waiting
   overlaps. A read started and never looked at (a refused request) must not surface as an unhandled rejection. */
function begun<T>(p: Promise<T>): Promise<T> {
  p.catch(() => null);
  return p;
}

/* What a reader gets back (step 1b of the trial version card plan). A card whose switch row says rules = 'v2' is read
   from its version rows and their parts, never from the card's status (v2.mjs readShapeV2); every other card (rules
   v1 or null, 21.5) reads exactly as before. Nothing writes rules = 'v2' until step 2 decides it. */
const isV2 = (sw: JsonMap | null | undefined) => !!sw && sw.rules === "v2";
const PART_OF = (V2mod as unknown as { COMPONENT_PART: Record<string, string> }).COMPONENT_PART;
function shapeFor(versions: Version[], o: { client: boolean; link: string; card: JsonMap; sw: JsonMap | null | undefined; on: On }): JsonMap {
  if (!isV2(o.sw)) {
    const old = readShape(versions, { client: o.client, mainLink: o.link, cardStatus: o.card.video_status, card: o.card }) as JsonMap;
    // A card from before the v2 rules: its other versions ask the client for nothing either while clients do not review trials.
    if (o.client && !o.on.review) old.versions = (old.versions as JsonMap[]).map((v) => (v.on_card ? v : { ...v, ready: false }));
    return { ...old, trial_only: o.sw?.trial_only === true };
  }
  const base = readShape(versions, { client: o.client, mainLink: o.link, cardStatus: null, card: o.card });
  const cardLetter = clean(o.sw!.card_letter, 1) || null;
  const out = V2.readShapeV2(base, versions, { client: o.client, cardLetter, card: v2Card(o.card), mainLink: o.link, posted: clean(o.card.video_status, 40) === "Posted" }) as JsonMap;
  // Step 4 (#2648): the page's notes-only check reads the server's own answer, so a card with scheduled_at set and its
  // status not yet Scheduled offers the client no Ask for a change and no "Not this one".
  out.scheduled = V2.isScheduled(o.sw, o.card) as unknown as boolean;
  // Trial only (Sidney, 7 Dec 2026): the trial is tested as trial reels and never goes to the feed. The client sees the tag.
  out.trial_only = o.sw!.trial_only === true;
  out.trial_closed = !!o.sw!.trial_closed_at;
  if (!o.client) {
    // The strip (step 4): the Schedule and Start gate with its one reason, when it was scheduled from the strip,
    // whether the trial ended without a winner, and whether Start trial is switched on for this client (16.5).
    out.gate = V2.gate(versions, { cardLetter: cardLetter || "A", current: currentOf(versions, o.card, cardLetter, o.link) }) as unknown as JsonMap;
    out.scheduled_at = o.sw!.scheduled_at || null;
    out.start_on = o.on.start;
    // The Alfred step is on for this client: the page offers Alfred Review and sends the SMM's OK to him first.
    if (o.on.alfred) out.alfred = true;
    const rec = o.sw!.swap_record as JsonMap | null;
    out.swap = rec && typeof rec === "object" ? { state: rec.state, direction: rec.direction, attempt_id: rec.attempt_id, target: rec.target || null,
      started_at: rec.started_at || null, progress_at: rec.progress_at || null, before: rec.before || null, steps_done: rec.steps_done || [],
      stalled: V2.swapStalled(rec, Date.now()) } : null;
    out.swap_count = Number(o.sw!.swap_count) || 0;
    // 2.2: the one-time settle a staff page runs on a card the old Drop moved.
    out.settle_due = V2.settleDue(versions, o.sw) as unknown as boolean;
    // The urgent ping to Kasper (OPEN_REPAIRS 738): which versions wait on him now, and the ping while it is live.
    // Left out once a winner is picked: the card is an ordinary card again and its own columns carry a ping.
    if (!clean(o.sw!.winner_letter, 1)) {
      out.kasper_ping = V2.kasperPingRead(o.sw!.kasper_ping, versions,
        { cardLetter: cardLetter || "A", current: currentOf(versions, o.card, cardLetter, o.link) }) as unknown as JsonMap;
    }
  }
  return out;
}
/* A whole card, the same in a list, in a read and in the answer to every write, so a page can keep whichever it got. For
   staff it names the card's two sub-issues: SyncLinear shows the versions on those, and only there. */
function wholeCard(versions: Version[], o: { who: Principal; link: string; card: JsonMap; sw: JsonMap; on: On }): JsonMap {
  const client = o.who.kind === "client";
  return { enabled: true, winner_letter: o.sw.winner_letter || null, ...shapeFor(versions, { client, link: o.link, card: o.card, sw: o.sw, on: o.on }),
    ...(client ? {} : { video_deliverable_id: o.card.video_deliverable_id || null, graphic_deliverable_id: o.card.graphic_deliverable_id || null }) };
}
/* What each version's parts are now, as the server reads them (v2.mjs currentValues): the gate reads approvals against
   it, as readShapeV2 does. */
function currentOf(versions: Version[], card: JsonMap, cardLetter: string | null, link: string): JsonMap {
  return Object.fromEntries(versions.map((v) => [v.letter, V2.currentValues(v, versions, { card: v2Card(card), cardLetter: cardLetter || "A", mainLink: link })]));
}

/*
 * The morning rule (plan 3.4, Q-N): on a staff or client read of a v2 card, from 06:00 US Eastern on its scheduled date
 * (or any time once the date has passed), every counted version goes On trial, if the gate passes. Never from the
 * Post tab. Its history line is the system's, not the reader's (review L8). Idempotent: a card already on trial is not
 * started twice, and a refused write leaves the versions as read (the next read tries again). A failure is logged
 * server-side with the card id and reason (the watchdog signal step 1a names), never shown to the reader.
 */
const SYSTEM: Principal = { kind: "staff", actor: "system: trial date", role: "system", source: FN };
async function startIfMorning(supabase: SupabaseClient, client: string, postId: string, versions: Version[], card: JsonMap, sw: JsonMap,
  link: string, on: On): Promise<Version[]> {
  if (sw.winner_letter || sw.trial_closed_at || sw.enabled !== true) return versions;
  // Every write made inside a read is skipped while a swap is pending (16.3, round 7 M5).
  if (V2.swapPending(sw)) return versions;
  if (versions.some((v) => v.status === "on trial" || v.status === "winner")) return versions;
  if (!V2.morningDue({ scheduledAt: sw.scheduled_at, scheduledDate: card.scheduled_date, cardStatus: card.video_status, nowMs: Date.now() })) return versions;
  if (!on.start) return versions;
  const cardLetter = clean(sw.card_letter, 1) || "A";
  const now = new Date().toISOString();
  const r = V2.trialStartPatchesV2(versions, { now, cardLetter, current: currentOf(versions, card, cardLetter, link) });
  if (r.error || !(r.patches || []).length) {
    if (r.error) console.warn(JSON.stringify({ fn: FN, morning: "not_started", post_id: postId, reason: r.error, letter: (r.gate as JsonMap | undefined)?.letter || null }));
    return versions;
  }
  try {
    await applyChanges(supabase, versions, r.patches as Change[], now);
  } catch (e) {
    console.warn(JSON.stringify({ fn: FN, morning: "write_refused", post_id: postId, code: e instanceof Refusal ? e.code : "error" }));
    return versions;
  }
  const { error } = await supabase.from("calendar_post_events").insert(ledgerRows(client, postId, r.patches as Change[], SYSTEM, now, "trial_start"));
  if (error) console.warn(JSON.stringify({ fn: FN, ledger: "insert_failed", post_id: postId }));
  announce(client, postId);
  return await readVersions(supabase, client, postId, sw, on, card);
}

/* Kasper and Clear, Schedule, Unschedule, Start (decided 10 Nov): refused by roster member id (v2.mjs kasperMemberIds),
   resolved from the verified staff key's role and the page's actor exactly as the Production gateway resolves it. */
function normalizeActor(value: unknown): string {
  let text = clean(value, 200).toLowerCase();
  try { text = text.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (_e) { /* exact ASCII names still match */ }
  return text.replace(/[^a-z0-9@.]+/g, "");
}
async function assertNotKasper(supabase: SupabaseClient, req: Request, principal: Principal): Promise<void> {
  if (principal.kind !== "staff") return;
  const { data: flag, error: flagError } = await supabase.from("syncview_runtime_flags").select("value").eq("key", "trial_reels_kasper_members").maybeSingle();
  if (flagError) throw new Refusal(503, "switch_unreadable");
  const ids = V2.kasperMemberIds(flag && (flag as JsonMap).value) as unknown as string[];
  if (!ids.length) return;
  const actor = normalizeActor(req.headers.get("x-syncview-actor"));
  if (!actor) throw new Refusal(403, "roster_actor_required");
  const { data, error } = await supabase.from("team_members").select("id,name,role,active").eq("active", true);
  if (error) throw new Refusal(503, "roster_lookup_unavailable");
  const keyRole = clean(principal.role, 20).toLowerCase();
  const matches = ((data || []) as JsonMap[]).filter((m) => normalizeActor(m.name) === actor && clean(m.role, 20).toLowerCase() === keyRole);
  if (matches.length !== 1) throw new Refusal(403, "roster_actor_not_unique");
  if (ids.includes(clean(matches[0].id, 80).toLowerCase())) throw new Refusal(403, "kasper_not_allowed");
}

/* Item 7 (Sidney, 17 Nov 2026): only the staff listed on trial_reels_switch_staff turn a card's trial on or off, on
   every client (v2.mjs switchStaffAllows). The verified staff key's role and the page's actor resolve to one roster
   member exactly as assertNotKasper resolves it; anything else is refused. Every other action is unchanged, so a trial
   card that is on keeps working for everyone. */
async function assertSwitchStaff(supabase: SupabaseClient, req: Request, principal: Principal): Promise<void> {
  if (principal.kind !== "staff") throw new Refusal(403, "switch_not_allowed");
  const actor = normalizeActor(req.headers.get("x-syncview-actor"));
  if (!actor) throw new Refusal(403, "roster_actor_required");
  // The switch row and the roster are asked together: one round trip, not two.
  const [{ data: flag, error: flagError }, { data, error }] = await Promise.all([
    supabase.from("syncview_runtime_flags").select("value").eq("key", "trial_reels_switch_staff").maybeSingle(),
    supabase.from("team_members").select("id,name,role,active").eq("active", true)]);
  if (flagError) throw new Refusal(503, "switch_unreadable");
  const value = flag && (flag as JsonMap).value;
  if (error) throw new Refusal(503, "roster_lookup_unavailable");
  const keyRole = clean(principal.role, 20).toLowerCase();
  const matches = ((data || []) as JsonMap[]).filter((m) => normalizeActor(m.name) === actor && clean(m.role, 20).toLowerCase() === keyRole);
  if (matches.length !== 1) throw new Refusal(403, "roster_actor_not_unique");
  if (!V2.switchStaffAllows(value, { id: matches[0].id, name: matches[0].name })) throw new Refusal(403, "switch_not_allowed");
}

/* Who did it, for the history's words only (21 Dec 2026): a staff key says a role ("staff:smm"), the page's actor and that
   role name one roster member. Never decides what anyone may do (assertNotKasper and assertSwitchStaff do), so a name
   that cannot be read is simply left out. */
async function personOf(supabase: SupabaseClient, req: Request, principal: Principal): Promise<{ id: string; name: string } | null> {
  const actor = normalizeActor(req.headers.get("x-syncview-actor"));
  if (principal.kind !== "staff" || !actor) return null;
  const { data, error } = await supabase.from("team_members").select("id,name,role,active").eq("active", true);
  if (error) return null;
  const keyRole = clean(principal.role, 20).toLowerCase();
  const matches = ((data || []) as JsonMap[]).filter((m) => normalizeActor(m.name) === actor && clean(m.role, 20).toLowerCase() === keyRole);
  return matches.length === 1 ? { id: clean(matches[0].id, 80).toLowerCase(), name: clean(matches[0].name, 80) } : null;
}

/* THE SAME PRESS TWICE (21 Dec 2026). On a slow line a save lands and its answer gets lost; the page sends the press again
   with the same request_id. Every history line of a press carries that id and what was pressed (`mark`, a short hash of
   logic.mjs pressText), so the second one finds the first and answers 200 { already: true } with the card as it now is, and
   nothing is written again. The same id on something else is a press of its own. An unreadable history reads as "not
   seen": the rules below then answer, as they did before. */
type Press = { id: string; mark: string };
async function pressSeen(supabase: SupabaseClient, client: string, postId: string, press: Press): Promise<boolean> {
  const { data, error } = await supabase.from("calendar_post_events").select("id").eq("client", client).eq("post_id", postId)
    .eq("payload->>request_id", press.id).eq("payload->>press", press.mark).limit(1);
  return !error && Array.isArray(data) && data.length > 0;
}
/* The id of a version row this press adds: always the same for the same press, so the table itself refuses a second copy,
   also when the two are on their way at the same moment. */
async function pressRowId(client: string, postId: string, press: Press, letter = ""): Promise<string> {
  if (!press.id) return crypto.randomUUID();
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode([client, postId, press.id, press.mark, letter].join("|")))).slice(0, 16);
  d[6] = (d[6] & 0x0f) | 0x40; d[8] = (d[8] & 0x3f) | 0x80;
  const h = [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join("-");
}

/*
 * Step 2 (plan 2.2, Q-P): a card's rules are decided once, on its first read under the v2 switch, from its state at that
 * moment (v2.mjs decideRules), and written with the conversion's parts in one transaction (trial_rules_decide, only if
 * null, nothing if a version moved since this read). Skipped while a swap is pending (16.3), before the migration is
 * applied (the switch row has no rules column yet: the card stays as today), and on a readonly read. Answers the
 * versions as they now are. A failure leaves the card undecided; the next read tries again.
 */
async function decideIfDue(supabase: SupabaseClient, client: string, postId: string, sw: JsonMap, versions: Version[], card: JsonMap,
  link: string, on: On): Promise<Version[]> {
  if (!sw || sw.enabled !== true || !Object.prototype.hasOwnProperty.call(sw, "rules") || sw.rules != null) return versions;
  const rec = sw.swap_record as JsonMap | null;
  if (rec && rec.state === "pending") return versions;
  if (!on.v2) return versions;
  const d = V2.decideRules(versions, { cardStatus: card.video_status, card, mainLink: link, now: new Date().toISOString() });
  const seen = Object.fromEntries(versions.map((v) => [v.id, v.updated_at]));
  const { data, error } = await supabase.rpc("trial_rules_decide", { p_client: client, p_post_id: postId, p_rules: d.rules,
    p_card_letter: d.card_letter, p_parts: d.parts || {}, p_seen: seen });
  if (error) { console.warn(JSON.stringify({ fn: FN, rules: "not_decided", post_id: postId, code: (error as { code?: string }).code || null })); return versions; }
  if (!data) return versions;
  if (data === d.rules) { sw.rules = d.rules; sw.card_letter = d.card_letter; }
  else { const fresh = await readSwitch(supabase, client, postId); if (fresh) Object.assign(sw, { rules: fresh.rules, card_letter: fresh.card_letter }); }
  return Object.keys(d.parts || {}).length ? await readVersions(supabase, client, postId, sw, on, card) : versions;
}
/* The card's own four fields, which the card's version reads (v2.mjs effectiveField). */
const v2Card = (card: JsonMap) => ({ thumbnail_url: card.thumbnail_url ?? null, caption: card.caption ?? null, cta: card.cta ?? null });
/* Drop and Bring back on a v2 card (step 2): dropping the card's version waits for step 5's swap (version_is_card,
   round 10 M7); a version on trial may be dropped (16.1); Bring back restarts every part. */
function dropPatchV2(versions: Version[], letter: string, restore: boolean, cardLetter: string): { error?: string; patch?: JsonMap | null } {
  const v = versions.find((x) => x.letter === letter);
  if (!v) return { error: "version_not_found" };
  if (restore) return V2.restorePatchV2(versions, letter, { cardLetter }) as { error?: string; patch?: JsonMap | null };
  if (["winner", "lost"].includes(String(v.status))) return { error: "version_on_trial" };
  if (v.status === "dropped") return { patch: null };
  if (letter === cardLetter) return { error: "version_is_card" };
  if (!versions.some((x) => x.letter !== letter && x.status !== "dropped")) return { error: "last_live_version" };
  return { patch: { status: "dropped" } };
}
/* The card's status, for the v1 rules only: on v2 no rule reads it (plan 2.2, round 8 H1). */
const statusFor = (card: JsonMap, sw: JsonMap | null | undefined) => (isV2(sw) ? null : card.video_status);

/* A version row SyncView adds itself (addVersion). The studio's table keys a row by (client, batch, video, letter), so a
   row made here takes the card's id as its batch and "card" as its video; post_id is what every read goes by. */
// Answers once the row is in, with the ledger line still on its way: the caller waits for it alongside its read-back.
/* Item 2 (Sidney, 17 Nov): on a v2 card (or a card not yet decided, of a client on trial_versions_v2) a new version's
   parts start where a card starts (v2.mjs startParts): the first live one at the card's own statuses, every later one at
   In Progress. Elsewhere: null, today's rows. */
function startPartsFor(v2: boolean, first: boolean, card: JsonMap, link: string, alfred: boolean): JsonMap | null {
  if (!v2) return null;
  const c = v2Card(card);
  const current = { video: clean(link, 2048), thumbnail: clean(c.thumbnail_url, 2048), caption: String(c.caption || "") + "|" + String(c.cta || "") };
  return V2.startParts({ first, card, current, alfred }) as unknown as JsonMap;
}
async function insertVersion(supabase: SupabaseClient, client: string, card: JsonMap, postId: string, letter: string, link: string, principal: Principal, now: string, say: Say,
  o: { parts?: JsonMap | null; id?: string; maker: string }): Promise<{ ledger: Promise<void> }> {
  if (postId.length > 80) throw new Refusal(400, "post_id_too_long");
  const { error } = await supabase.from("studio_trial_versions").insert({
    id: o.id || crypto.randomUUID(), client, batch: postId, video: "card", letter, post_id: postId,
    deliverable_id: deliverableUuid(card.video_deliverable_id), frame_url: link, status: "waiting", revision: 0,
    member: o.maker, created_at: now, updated_at: now,
    ...(o.parts ? { parts: o.parts } : {}),
  });
  // Two staff adding at once reach the same letter: the table's unique key refuses the second.
  if (error) throw (error as { code?: string }).code === "23505" ? new Refusal(409, "conflict") : new Refusal(500, "write_failed");
  return { ledger: say(ledgerRows(client, postId, [{ id: "", letter, from: "", patch: { status: "waiting" } }], principal, now, "version_add") as JsonMap[]) };
}
/* Writes history lines, each with who did it and the press it came from. Best effort: the save itself is done. */
type Say = (rows: JsonMap | JsonMap[]) => Promise<void>;

/* A staff read catches the main version's copy up with the card's one link (logic.mjs healMainPatch). Best effort: a
   row that moved meanwhile is left for the next read, and the read answers as if nothing was copied. */
async function healMain(supabase: SupabaseClient, client: string, postId: string, versions: Version[], link: string, principal: Principal, v2CardLetter: string | null = null): Promise<void> {
  let c = healMainPatch(versions, link) as Change | null;
  if (!c) return;
  // v2: the copy restarts only the video part (linkUpdatesV2), never the v1 version-level reset.
  if (v2CardLetter) {
    const u2 = V2.linkUpdatesV2(versions, [c], v2CardLetter);
    const ups = (u2.updates || []) as Change[];
    if (u2.error || !ups.length) return;
    c = ups[0];
  }
  const now = new Date().toISOString();
  try {
    await applyChanges(supabase, versions, [c], now);
  } catch (_e) {
    return;
  }
  Object.assign(versions.find((v) => v.id === c.id)!, c.patch, { updated_at: now });
  announce(client, postId);
  const { error } = await supabase.from("calendar_post_events").insert(ledgerRows(client, postId, [c], principal, now, "version_link_set"));
  if (error) console.warn(JSON.stringify({ fn: FN, ledger: "insert_failed", post_id: postId }));
}

async function readSwitch(supabase: SupabaseClient, client: string, postId: string): Promise<JsonMap | null> {
  const { data, error } = await supabase.from("trial_reel_cards").select("*").eq("client", client).eq("post_id", postId).maybeSingle();
  if (error) throw new Refusal(503, "switch_row_unreadable");
  return (data || null) as JsonMap | null;
}

/* EACH VERSION LINK'S SHARING STATE, for Production's "Deliverable file · Video X" rows (plan section 0b). The rule is
   the Production gateway's (logic.mjs probeVerdict); this copy exists because that probe lives inside a Section 4 function.
   It is a REPORT, never a gate: no write here depends on it. Only the providers' own hosts are ever opened, redirects
   included, and a verdict is kept for a few minutes so a page reopened at once does not ask the providers again. */
const PROBE_TIMEOUT_MS = 6_000;
const PROBE_MAX_REDIRECTS = 3;
const PROBE_KEEP_MS = 5 * 60_000;
const probeKept = new Map<string, { at: number; out: JsonMap }>();

async function probeSample(res: Response, max = 8_192): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    while (size < max) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      parts.push(value.slice(0, max - size));
      size += Math.min(value.length, max - size);
    }
  } finally {
    await reader.cancel().catch(() => null);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { bytes.set(p, at); at += p.length; }
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

/* A link already being checked is waited on, not checked a second time (a read that stopped waiting leaves its
   checks running, and the page's next read joins them). */
const probeInflight = new Map<string, Promise<JsonMap>>();
function probeLink(raw: string): Promise<JsonMap> {
  const link = clean(raw, 2048);
  const checkedAt = new Date().toISOString();
  if (!link) return Promise.resolve({ state: "missing", checked_at: checkedAt });
  if (!probeHostAllowed(link)) return Promise.resolve({ state: "invalid", checked_at: checkedAt });
  const kept = probeKept.get(link);
  if (kept && Date.now() - kept.at < PROBE_KEEP_MS) return Promise.resolve(kept.out);
  const running = probeInflight.get(link);
  if (running) return running;
  const p = probeLinkNow(link, checkedAt).finally(() => probeInflight.delete(link));
  probeInflight.set(link, p);
  return p;
}
async function probeLinkNow(link: string, checkedAt: string): Promise<JsonMap> {
  let out: JsonMap;
  try {
    let current = probeUrl(link);
    out = { state: "unavailable", checked_at: checkedAt };
    for (let hop = 0; hop <= PROBE_MAX_REDIRECTS; hop++) {
      if (!probeHostAllowed(current)) throw new Error("redirect_unapproved");
      const res = await fetch(current, {
        method: "GET", redirect: "manual", signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
        headers: { accept: "*/*", range: "bytes=0-8191" },
      });
      if (res.status >= 300 && res.status < 400) {
        const next = clean(res.headers.get("location"), 4096);
        await res.body?.cancel().catch(() => null);
        if (!next || hop === PROBE_MAX_REDIRECTS) throw new Error("redirect_unverified");
        current = new URL(next, current).toString();
        if (probeSignIn(current)) { out = { state: "permission_denied", http_status: res.status, checked_at: checkedAt }; break; }
        continue;
      }
      const sample = res.ok ? await probeSample(res) : (await res.body?.cancel().catch(() => null), "");
      out = {
        state: probeVerdict({ status: res.status, contentType: res.headers.get("content-type"), disposition: res.headers.get("content-disposition"), sample }),
        http_status: res.status, checked_at: checkedAt,
      };
      break;
    }
  } catch (_e) {
    // No http_status: the check could not look. Production paints that "Not checked", not "Unavailable".
    out = { state: "unavailable", checked_at: checkedAt };
  }
  probeKept.set(link, { at: Date.now(), out });
  return out;
}

/* Each patch is written only if the row has not changed since it was read (updated_at), so the studio's writes and
   ours can never silently undo each other. A set of patches (Approve all, the trial, the winner) is all or nothing:
   when a row has moved, the rows already written by this request are put back as they were read (each only if still
   as written), and the request answers conflict, so no half-made winner or half-started trial is ever left. */
async function applyChanges(supabase: SupabaseClient, versions: Version[], changes: Change[], now: string): Promise<void> {
  const write = async (c: Change) => {
    const before = versions.find((v) => v.id === c.id);
    let q = supabase.from("studio_trial_versions").update({ ...c.patch, updated_at: now }).eq("id", c.id);
    if (before && before.updated_at) q = q.eq("updated_at", before.updated_at as string);
    const { data, error } = await q.select("id");
    return { c, error: !!error, landed: !error && Array.isArray(data) && data.length === 1 };
  };
  // Several rows: the first letter goes alone, then the rest together. Two people pressing at the same moment both begin with
  // that row, so one of them gets all of it and the other writes nothing (when all went out at once, each took a row,
  // and both were refused).
  const rows = [...changes].sort((a, b) => String(a.letter).localeCompare(String(b.letter)));
  const results = rows.length ? [await write(rows[0])] : [];
  if (results.length && results[0].landed) results.push(...await Promise.all(rows.slice(1).map(write)));
  const failed = results.find((r) => !r.landed);
  if (!failed) return;
  await undoWritten(supabase, versions, results.filter((r) => r.landed).map((r) => r.c), now);
  throw failed.error ? new Refusal(500, "write_failed") : new Refusal(409, "conflict");
}

async function undoWritten(supabase: SupabaseClient, versions: Version[], written: Change[], now: string): Promise<void> {
  for (const c of written.reverse()) {
    const before = versions.find((v) => v.id === c.id);
    if (!before) continue;
    const back: JsonMap = { updated_at: before.updated_at || null };
    for (const k of Object.keys(c.patch)) back[k] = (before as JsonMap)[k] ?? null;
    const { error } = await supabase.from("studio_trial_versions").update(back).eq("id", c.id).eq("updated_at", now);
    if (error) console.warn(JSON.stringify({ fn: FN, undo: "failed", id: c.id }));
  }
}

/*
 * THE PLACEMENT RECONCILE (plan 2.2 items 1 to 7, step 4; rules in route.mjs). Only trial-reels moves a v2 trial card's
 * work items, server to server with the admin role key and the roster actor CALENDAR_AUTO_POSTED_ACTOR, exactly as
 * calendar-auto-posted does (no new secret, no Section 4 change: a call to the Production gateway's status operation with its
 * compare-and-set, never a change to it). It runs after the caller has its answer (keepRunning), on every call that can
 * change a version or the switch row and on every staff read and list that is not readonly. Judge, compute, push, in that
 * order; every write to route_written is conditional on its rv; a push refused by the compare-and-set changes nothing,
 * so a person's move made after the read is never overwritten: it is judged by the next reconcile and then yields.
 * At most three passes: after a push the card is reconciled again at once, so two answers a second apart converge in
 * the calls themselves. A failure is logged with the card id and code, never shown to the caller.
 *
 * The caption has no work item, and some cards have none for their thumbnail or video either: there the card's own column is
 * the part's only place, written here by the same rules (21 Dec 2026; before that the caption was put back seconds
 * after a person moved it, a client's own OK included).
 */
/* `own` names the step that places the card itself: the direction of a pick, Clear or Drop of the card's version, or "unschedule";
   "" is any other look (route.mjs forced, mayLeave). Answers whether everything was found as it should be. A look that
   could not settle something (`again`: another write at the same moment, a move whose history line is still on its way)
   is done once more after a moment, and otherwise by the next one. */
const ROUTE_PASSES = 3, ROUTE_AGAIN_MS = 1200;
const archived = (card: JsonMap) => clean(card.status, 40) === "Archived";
type Look = { pushed: boolean; again: boolean; ended?: boolean };
const pause = (ms: number) => new Promise((res) => setTimeout(res, ms));
async function reconcileCard(supabase: SupabaseClient, client: string, postId: string, on: On, own = ""): Promise<boolean> {
  try {
    for (let pass = 0, waited = false; pass < ROUTE_PASSES; pass++) {
      const look = await reconcileOnce(supabase, client, postId, on, own);
      // The trial ended while this was still placing its card: what End settled is settled again.
      if (look.ended && pass > 0) await settleAfterEnd(supabase, client, postId, on);
      if (look.again && !waited) { waited = true; await pause(ROUTE_AGAIN_MS); }
      else if (!look.pushed) return pass === 0 && !look.again;
    }
  } catch (e) { console.warn(JSON.stringify({ fn: FN, route: "failed", post_id: postId, code: e instanceof Refusal ? e.code : "error" })); }
  return false;
}
/* The only write this function makes to the card row itself: the status of a part that has no work item, with the card's one
   status, which follows from its parts, and its updated_at, without which an open page takes the change for an old one.
   Conditional on the row as read, and worked out again when somebody saved the card at that moment. `change` answers what
   to write on the row as it is now, or null to leave it alone. Answers true when the row is as asked. */
async function writeCard(supabase: SupabaseClient, client: string, postId: string, change: (row: JsonMap) => JsonMap | null): Promise<boolean> {
  for (let left = 3; left >= 0; left--) {
    const { data, error } = await supabase.from("calendar_posts").select("status,video_status,graphic_status,caption_status,updated_at").eq("client", client).eq("id", postId).maybeSingle();
    if (error) throw new Refusal(503, "card_unreadable");
    const row = data as JsonMap | null, asked = row && change(row);
    if (!row || !asked) return false;
    const was = clean(row.status, 40) || "In Progress", whole = was === "Archived" ? null : Route.overallStatus({ ...row, ...asked }) as string | null;
    const patch: JsonMap = { ...asked, ...(whole && whole !== was ? { status: whole } : {}) };
    if (!Object.keys(patch).length) return true;
    let q = supabase.from("calendar_posts").update({ ...patch, updated_at: new Date(Math.max(Date.now(), (Date.parse(String(row.updated_at || "")) || 0) + 1)).toISOString() }).eq("client", client).eq("id", postId);
    q = row.updated_at == null ? q.is("updated_at", null) : q.eq("updated_at", row.updated_at as string);
    const { data: wrote, error: refused } = await q.select("id");
    if (refused) throw new Refusal(500, "write_failed");
    if (Array.isArray(wrote) && wrote.length === 1) return true;
  }
  return false;
}
/* A part with no work item takes the versions' word (the caption always; the thumbnail or the video of a card made without one):
   on its value as the reader saw it, with the history line that says it was this function (route.mjs judgeWord). */
async function followVersions(supabase: SupabaseClient, client: string, postId: string, component: string, from: string, to: string, words?: string): Promise<boolean> {
  const column = component + "_status";
  if (!(await writeCard(supabase, client, postId, (row) => ((clean(row[column], 40) || "In Progress") === from ? { [column]: to } : null)))) return false;
  const name = component === "graphic" ? "thumbnail" : component;
  const { error } = await supabase.from("calendar_post_events").insert({ client, post_id: postId, ts: new Date().toISOString(), actor: SYSTEM.actor, role: SYSTEM.role,
    action: Route.FOLLOWS, component, from_status: from, to_status: to, source: FN, payload: { words: words || "The " + name + " follows the trial versions to " + to } });
  if (error) console.warn(JSON.stringify({ fn: FN, ledger: "insert_failed", post_id: postId }));
  announce(client, postId);
  return true;
}
/* The newest history line about a part's status, and whether a work item's newest move was this function's own. */
async function lastLine(supabase: SupabaseClient, client: string, postId: string, component: string): Promise<JsonMap | null> {
  const { data, error } = await supabase.from("calendar_post_events").select("id,ts,actor,role,action,from_status,to_status").eq("client", client).eq("post_id", postId)
    .eq("component", component).in("action", ["status_change", Route.FOLLOWS]).order("id", { ascending: false }).limit(1);
  if (error) throw new Refusal(503, "history_unreadable");
  return ((data || []) as JsonMap[])[0] || null;
}
async function lastMove(supabase: SupabaseClient, itemId: string): Promise<JsonMap | null> {
  const { data, error } = await supabase.from("deliverable_events").select("id,ts,payload").eq("deliverable_id", itemId).eq("action", "status_change").order("id", { ascending: false }).limit(1);
  if (error) throw new Refusal(503, "history_unreadable");
  return ((data || []) as JsonMap[])[0] || null;
}
/*
 * After "End the trial" (live pass 4, Dec 2026): the card is an ordinary card again, but its video, thumbnail and caption
 * still read Scheduled from the trial. They go back to the words of the card's own version (the one the card keeps), so
 * the team and the client read what the version says. A part that is Posted stays (route.mjs mayLeave), and so does one
 * somebody moved after the trial ended. Best effort, never shown to the caller; a push the gateway refuses is logged and
 * left (the card keeps its column, as before).
 */
async function settleAfterEnd(supabase: SupabaseClient, client: string, postId: string, on: On): Promise<void> {
  try {
    const [sw, rows, card] = await Promise.all([readSwitch(supabase, client, postId), readVersionRows(supabase, client, postId), readCard(supabase, client, postId)]);
    if (!sw || !isV2(sw) || !sw.trial_closed_at || archived(card)) return;
    const versions = versionsSeen(rows, sw, on, card), cardLetter = clean(sw.card_letter, 1) || "A", v = versions.find((x) => x.letter === cardLetter);
    if (!v) return;
    const current = currentOf(versions, card, cardLetter, await mainLink(supabase, card)), ended = Date.parse(String(sw.trial_closed_at)) || 0;
    const since = (move: JsonMap | null) => !!move && Date.parse(String(move.ts || "")) > ended;
    for (const [component, key] of Route.COMPONENTS as [string, string][]) {
      const word = V2.partWord(v, PART_OF[component], versions, { cardLetter, current }) as unknown as string, column = clean(card[component + "_status"], 40), id = key ? clean(card[key], 80) : "";
      if (column === Route.NOT_USED) continue;
      if (!id) {
        const line = column === "Scheduled" ? await lastLine(supabase, client, postId, component) : null;
        if (column === "Scheduled" && !(since(line) && line!.action !== Route.FOLLOWS)) await followVersions(supabase, client, postId, component, column, word);
        continue;
      }
      const { data: item } = await supabase.from("deliverables").select("id,status,updated_at,file_url").eq("id", id).maybeSingle();
      const W = item && Route.slugToCal((item as JsonMap).status);
      if (!W || W === word || W === "Posted") continue;
      const move = await lastMove(supabase, id);
      if (since(move) && !Route.isOurs(move)) continue;
      const res = await pushPlacement(id, word, item as JsonMap, Route.requestIdFor(postId, component, nonce()));
      if (!res.ok) console.warn(JSON.stringify({ fn: FN, route: "end_settle_refused", post_id: postId, component, code: res.error }));
    }
  } catch (_e) {
    console.warn(JSON.stringify({ fn: FN, route: "end_settle_error", post_id: postId }));
  }
}
// A conditional write of route_written: on its rv, or (the first) on it being null. True when this write landed.
async function writeRoute(supabase: SupabaseClient, client: string, postId: string, before: JsonMap | null, next: JsonMap): Promise<boolean> {
  let q = supabase.from("trial_reel_cards").update({ route_written: next }).eq("client", client).eq("post_id", postId);
  q = before ? q.eq("route_written->>rv", String(Number(before.rv) || 0)) : q.is("route_written", null);
  const { data, error } = await q.select("post_id");
  return !error && Array.isArray(data) && data.length === 1;
}
async function pushPlacement(deliverableId: string, status: string, item: JsonMap, requestId: string): Promise<{ ok: boolean; error?: string }> {
  const url = clean(Deno.env.get("SUPABASE_URL"), 300).replace(/\/$/, "");
  const anon = clean(Deno.env.get("SUPABASE_ANON_KEY"), 400);
  const adminKey = clean(Deno.env.get("ROLE_KEY_ADMIN"), 400);
  const actor = clean(Deno.env.get("CALENDAR_AUTO_POSTED_ACTOR"), 200);
  if (!url || !anon || !adminKey || !actor) return { ok: false, error: "route_secret_missing" };
  try {
    const res = await fetch(url + "/functions/v1/production-write", {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: anon, Authorization: "Bearer " + anon, "x-syncview-key": adminKey,
        "x-syncview-actor": actor, "x-syncview-source": FN },
      body: JSON.stringify({ operation: "status", surface: "calendar", entity: "deliverable", id: deliverableId, status: Route.CAL_TO_SLUG[status],
        request_id: requestId, source_edited_at: new Date().toISOString(), expected_status: item.status, expected_updated_at: item.updated_at }),
      signal: AbortSignal.timeout(30000),
    });
    const body = await res.json().catch(() => ({})) as JsonMap;
    if (!res.ok || body.ok !== true) return { ok: false, error: clean(body.error || body.code, 80) || "http_" + res.status };
    return { ok: true };
  } catch (_e) {
    return { ok: false, error: "gateway_unreachable" };
  }
}
const nonce = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(36).padStart(2, "0")).join("").slice(0, 12);
/*
 * A person's move of a work item, or of the card's own column, reaches the versions it is about (route.mjs carried), by the same
 * rules as a press on the card. A rule that refuses one leaves that move standing on the card. Logged with the receipt it
 * came from, and a receipt is never carried twice, so an old drag can never reach a later send-back (round 19 L3).
 * False when it could not be written: the move then stays unjudged, and the next look tries again.
 */
type Move = { letter: string; part: string; how: string; word: string; by: string };
async function carry(supabase: SupabaseClient, client: string, postId: string, versions: Version[], moves: Move[],
  o: { receipt: string; actor: string | null; component: string; cardLetter: string; card: JsonMap; link: string; alfred: boolean; trialOnly: boolean }): Promise<boolean> {
  const { data: seen, error: seenError } = await supabase.from("calendar_post_events").select("id").eq("client", client).eq("post_id", postId)
    .eq("action", "trial_carried").eq("payload->>receipt_id", o.receipt).limit(1);
  if (seenError) return false;
  if (Array.isArray(seen) && seen.length) return true;
  const now = new Date().toISOString(), ctx = { card: v2Card(o.card), cardLetter: o.cardLetter, mainLink: o.link };
  const changes: Change[] = [], lines: JsonMap[] = [];
  let work = versions;
  for (const m of moves) {
    const r = m.how === "cut" ? V2.newCutPatchV2(work, m.letter, m.part, { cardLetter: o.cardLetter })
      : m.how === "client_ok" ? V2.answerPatchesV2(work, { stage: "client", kind: "approve", letter: m.letter, part: m.part, ...ctx }, now)
      : V2.statusPatchV2(work, { letter: m.letter, part: m.part, status: m.word, by: m.by, needsClient: true, alfred: o.alfred, trialOnly: o.trialOnly, ...ctx }, now);
    const patch = (r.patches ? r.patches[0]?.patch : r.patch) as JsonMap | null | undefined;
    if (r.error || !patch) continue;
    const v = work.find((x) => x.letter === m.letter)!, from = V2.ownPartWord(v, m.part) as unknown as string;
    changes.push({ id: v.id, letter: m.letter, from: v.status, patch });
    lines.push({ client, post_id: postId, ts: now, actor: o.actor || "production", role: "system", action: "trial_carried", component: o.component, from_status: from, to_status: m.word, source: FN,
      payload: { letter: m.letter, part: m.part, receipt_id: o.receipt, words: "Version " + m.letter + " takes " + m.word + " from the card" } });
    work = work.map((x) => (x.id === v.id ? Object.assign({}, x, patch) : x));
  }
  if (!changes.length) return true;
  try { await applyChanges(supabase, versions, changes, now); }
  catch (_e) { return false; }
  const { error } = await supabase.from("calendar_post_events").insert(lines);
  if (error) console.warn(JSON.stringify({ fn: FN, ledger: "insert_failed", post_id: postId }));
  announce(client, postId);
  return true;
}
/* A work item with the status receipts this card has not judged yet; for one never looked at, only the newest (route.mjs seedComp).
   The item first, then its receipts: a move made in between is then missing from the item, not from the receipts, and the
   push's compare-and-set refuses. Null when the item is gone. */
async function readItem(supabase: SupabaseClient, id: string, rw: unknown, component: string): Promise<{ item: JsonMap; events: JsonMap[] } | null> {
  const { data: item, error } = await supabase.from("deliverables").select("id,status,updated_at,file_url").eq("id", id).maybeSingle();
  if (error) throw new Refusal(503, "deliverable_unreadable");
  if (!item) return null;
  const q = supabase.from("deliverable_events").select("id,action,from_status,to_status,actor,payload").eq("deliverable_id", id).eq("action", "status_change");
  const { data: events, error: evError } = Route.knows(rw, component)
    ? await q.gt("id", Route.compState(rw, component).judged_id).order("id", { ascending: true }).limit(200)
    : await q.order("id", { ascending: false }).limit(1);
  if (evError) throw new Refusal(503, "history_unreadable");
  return { item: item as JsonMap, events: (events || []) as JsonMap[] };
}
async function reconcileOnce(supabase: SupabaseClient, client: string, postId: string, on: On, own: string): Promise<Look> {
  const [sw, rows, card] = await Promise.all([readSwitch(supabase, client, postId), readVersionRows(supabase, client, postId), readCard(supabase, client, postId)]);
  if (!sw || !isV2(sw)) return { pushed: false, again: false };
  // An archived card's tasks are parked in Backlog on purpose: nothing is judged or moved until it is restored. Only a step that places
  // the card itself still finishes.
  if (!own && archived(card)) return { pushed: false, again: false };
  const cardLetter = clean(sw.card_letter, 1) || "A";
  let versions = versionsSeen(rows, sw, on, card);
  // A card with a winner, or whose trial ended, is an ordinary card: only the pick's or Clear's own step moves it (2.2 item 7), and
  // while a swap is pending nothing else does (round 18 L1; step 5).
  const one = Route.mirrorsOne(sw, versions) as boolean;
  if (!own && (V2.swapPending(sw) || !(one || Route.inScope(sw, versions)))) return { pushed: false, again: false, ended: !!sw.trial_closed_at };
  const placed = !!sw.scheduled_at || !!clean(sw.winner_letter, 1) || versions.some((v) => v.status === "on trial");
  const parts = Route.COMPONENTS as [string, string][], itemOf = (key: string) => (key ? clean(card[key], 80) : "");
  const items = new Map(await Promise.all(parts.filter(([, key]) => itemOf(key)).map(async ([component, key]) => [component, await readItem(supabase, itemOf(key), sw.route_written, component)] as const)));
  // Archived between our read of the card and of its tasks.
  if (!own && [...items.values()].some((it) => it?.item.status === "backlog") && archived(await readCard(supabase, client, postId))) return { pushed: false, again: false };
  const link = clean(items.get("video")?.item.file_url, 2048) || clean(card.asset_url, 2048);
  const current = () => currentOf(versions, card, cardLetter, link);
  const computedOf = (component: string) => Route.computedFor(versions, sw, component, current()) as string | null;
  const versionsAt = Math.max(0, ...versions.map((v) => Date.parse(String(v.updated_at || "")) || 0));
  let rw = (sw.route_written && typeof sw.route_written === "object" ? sw.route_written : null) as JsonMap | null, pushed = false, again = false;
  const keep = async (component: string, state: JsonMap): Promise<boolean> => {
    const next = Route.nextRouteWritten(rw, component, state) as JsonMap, landed = await writeRoute(supabase, client, postId, rw, next);
    if (landed) rw = next;
    return landed;
  };
  // What a person's move does to the versions. A step that places the card itself only looks: the card was elsewhere when it was made.
  const reached = async (component: string, person: JsonMap, receipt: string): Promise<boolean> => {
    const moves = own ? [] : Route.carried(person, versions, component, { one, placed, cardLetter, alfred: on.alfred, current: current() }) as Move[];
    if (!moves.length) return true;
    if (!(await carry(supabase, client, postId, versions, moves, { receipt, actor: person.actor as string | null, component, cardLetter, card, link, alfred: on.alfred, trialOnly: sw.trial_only === true }))) return false;
    versions = await readVersions(supabase, client, postId, sw, on, card);
    return true;
  };

  for (const [component, key] of parts) {
    const column = clean(card[component + "_status"], 40) || "In Progress", id = itemOf(key), it = items.get(component);
    // A part the card marks N/A is not part of this post, so its work item stays where it is, as on a normal card.
    if (column === Route.NOT_USED || (id && !it)) continue;

    if (!it) {
      // No work item: the card's own column is the only place its word stands (route.mjs judgeWord).
      const mem = Route.wordState(rw, component) as { last: string; yield: string | null } | null, columnAt = Date.parse(String(card[component + "_status_at"] || "")) || 0;
      let line: JsonMap | null = null;
      if (!mem || mem.last !== column) {
        line = await lastLine(supabase, client, postId, component);
        if ((mem || columnAt > versionsAt) && Route.lineComing(line, column, columnAt, Date.now())) { again = true; continue; }
      }
      const judged = () => Route.judgeWord(mem, column, computedOf(component), { line, columnAt, versionsAt }) as { person: JsonMap | null; mem: { last: string; yield: string | null } };
      let j = judged();
      if (j.person) {
        if (!(await reached(component, j.person, line && line.to_status === column ? "line:" + line.id : component + ":" + columnAt))) { again = true; continue; }
        j = judged();
      }
      const to = computedOf(component), force = Route.forced(own, column) as boolean;
      let state = { last: column, yield: to === j.mem.yield ? j.mem.yield : null };
      if (to && to !== column && Route.CAL_TO_SLUG[column] && (force || !state.yield)) {
        const ours = column === "Scheduled" && (line || await lastLine(supabase, client, postId, component))?.action === Route.FOLLOWS;
        if (Route.mayLeave(column, to, { own, ours })) {
          if (!(await followVersions(supabase, client, postId, component, column, to))) { again = true; continue; }
          pushed = true;
          state = { last: to, yield: null };
        }
      }
      if ((!mem || mem.last !== state.last || mem.yield !== state.yield) && !(await keep(component, state))) return { pushed, again: true };
      continue;
    }

    const W = Route.slugToCal(it.item.status) as string | null, state = Route.compState(rw, component);
    let next = state;
    if (!Route.knows(rw, component)) {
      // The first look at this work item (2.2 item 6): nothing from before is judged, and the item stands where it is, unless the
      // card itself reads the versions' word already (a scrapped clip that starts again): then the item is behind.
      const computed = computedOf(component);
      next = Route.seedComp({ events: it.events, W: column === computed ? computed : W, computed });
    } else {
      let j = Route.judge(state, it.events, computedOf(component));
      if (j.person) {
        if (!(await reached(component, j.person, String(j.person.id)))) { again = true; continue; }
        j = Route.judge(state, it.events, computedOf(component));
      }
      next = { judged_id: j.judged_id, yield: j.yield, blocked: state.blocked };
    }
    const to = computedOf(component);
    // The versions moved on from what a person's move stood over: that move is history, also where the card happens to agree.
    if (next.yield && to !== next.yield) next = { ...next, yield: null };
    if ((!Route.knows(rw, component) || next.judged_id !== state.judged_id || next.yield !== state.yield) && !(await keep(component, next))) return { pushed, again: true };
    const candidateHash = Route.urlHash(clean(it.item.file_url, 2048) || clean(card.thumbnail_url, 2048));
    if (!Route.shouldPush({ W, computed: to, state: next, candidateHash, force: Route.forced(own, W) })) continue;
    if (!Route.mayLeave(W, to, { own, ours: W === "Scheduled" && Route.isOurs(await lastMove(supabase, id)) })) continue;
    // Claim, then push (round 18 M1): only one reconcile per rv pushes, and the claim clears yield and blocked.
    const claimed = { judged_id: next.judged_id, yield: null, blocked: null };
    if (!(await keep(component, claimed))) return { pushed, again: true };
    const res = await pushPlacement(id, to!, it.item, Route.requestIdFor(postId, component, nonce()));
    pushed = true;
    if (!res.ok) {
      console.warn(JSON.stringify({ fn: FN, route: "push_refused", post_id: postId, component, code: res.error }));
      if (res.error === "artifact_not_resolvable") await keep(component, { ...claimed, blocked: { code: res.error, candidate_url_hash: candidateHash } });
      if (res.error === "route_secret_missing") return { pushed: false, again: false };
    }
  }
  // The card's one status fell behind its parts (a caption written alone, before 22 Dec 2026).
  const whole = Route.overallStatus(card), was = clean(card.status, 40) || "In Progress";
  if (!pushed && !again && whole && whole !== was && was !== "Archived") await writeCard(supabase, client, postId, () => ({}));
  return { pushed, again };
}
/* The last step of a swap whose versions are written (`rec`, its marker as it stands): the card's work items take their new
   place (Posted after a pick, the pre-Schedule column after Clear; a settle moves nothing), then the marker says done, unless
   another copy of the same press said so first. */
async function endSwap(supabase: SupabaseClient, client: string, postId: string, rec: JsonMap, on: On): Promise<void> {
  if (rec.direction !== "settle") await reconcileCard(supabase, client, postId, on, clean(rec.direction, 10));
  const steps = [...new Set([...((rec.steps_done as string[]) || []), "reconciled"])];
  const { error } = await supabase.from("trial_reel_cards").update({ swap_record: { ...rec, state: "done", steps_done: steps, done_at: new Date().toISOString() } })
    .eq("client", client).eq("post_id", postId).eq("swap_record->>attempt_id", clean(rec.attempt_id, 64)).eq("swap_record->>state", "pending");
  if (error) throw new Refusal(500, "write_failed");
}
/* The cards of a list, looked at after its answer. A card that was found as it should be is not looked at again while it reads
   the same (`seen`: its rows, its switch row and its work items), and at least every ten minutes: Kasper's queue reads
   every client's cards on every opening, and nearly all of them have nothing to do. */
const SETTLED_MS = 10 * 60_000, SETTLED_MAX = 1000;
const settledAs = new Map<string, { seen: string; at: number }>();
function routeListed(supabase: SupabaseClient, client: string, cards: JsonMap, read: Map<string, Listed>, on: On): void {
  const looks = Object.keys(cards).filter((id) => (cards[id] as JsonMap).rules === "v2").map(async (id) => {
    const key = listedKey(client, id), seen = read.get(key)?.seen || "", was = settledAs.get(key);
    if (was && was.seen === seen && Date.now() - was.at < SETTLED_MS) return;
    const settled = await reconcileCard(supabase, client, id, on);
    if (settledAs.size >= SETTLED_MAX) settledAs.clear();
    if (settled) settledAs.set(key, { seen, at: Date.now() }); else settledAs.delete(key);
  });
  if (looks.length) keepRunning(Promise.all(looks).catch(() => null));
}
/* read with settle: true (21 Dec 2026): a page that just saw the work item move (SyncLinear) asks for the card once that move
   has reached the versions, instead of drawing the old words and changing them a moment later. Never longer than this. */
const SETTLE_MS = 4000;
/* How long a press may still be at its last step (a push waits 30 s for the gateway), and how often its second copy looks. */
const FIRST_COPY_MS = 35_000, FIRST_COPY_LOOKS = 8;

Deno.serve(withStaffPass(async (req: Request) => {
  const started = Date.now();
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);

  let body: JsonMap;
  try { body = JSON.parse(await req.text()) as JsonMap; }
  catch (_e) { return json({ ok: false, error: "invalid body" }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ ok: false, error: "invalid body" }, 400);

  const action = clean(body.action, 40).toLowerCase();
  const client = normalizeBrowserWriteClient(body.client);
  const postId = clean(body.post_id, 120);
  // One press, one id (requestIdOf): a page that lost the answer sends the same press again with it.
  const asked = requestIdOf(body.request_id) as { id?: string; error?: string };
  const press: Press = { id: asked.id || "", mark: asked.id ? await shortHash(pressText(body)) : "" };
  let outcome = "error";
  let principal: Principal | null = null;
  let on: On | null = null;
  let routeAfter = "";
  const supabase = db();

  /* What a press leaves for last comes after its history line: the work items' new place after a pick, a Clear, a Drop of the card's
     version or End trial, and the swap's marker. A first copy that stopped in between left that undone, so the second one
     does it: only what is left, and nothing when all is done. */
  const lastStep = async (): Promise<void> => {
    if (action === "trial_end") return await settleAfterEnd(supabase, client, postId, on!);
    if (!["winner_set", "winner_undo", "swap_finish"].includes(action)) return;
    // The first copy may still be at it, and moving a work item takes seconds: it is waited for, and only what a copy that stopped has
    // left is done here. After that the card is answered as it stands, and the page follows it.
    for (let left = FIRST_COPY_LOOKS; left > 0; left--) {
      const sw = await readSwitch(supabase, client, postId);
      if (!isV2(sw) || !V2.swapPending(sw)) return;
      const rec = sw!.swap_record as JsonMap, steps = (rec.steps_done as string[]) || [];
      if (clean(rec.attempt_id, 64) !== clean(body.attempt_id, 64) || !steps.includes("versions")) return;
      if (!(Date.now() - Date.parse(String(rec.progress_at || "")) < FIRST_COPY_MS)) {
        await endSwap(supabase, client, postId, rec, on!);
        routeAfter = "";
        return;
      }
      if (left > 1) await pause(1000);
    }
  };
  /* The answer to a press that landed before: the card as it is now, read again, and nothing of the press written twice. */
  const alreadyNow = async (): Promise<Response> => {
    await lastStep();
    const [sw, card, rows] = await Promise.all([readSwitch(supabase, client, postId), readCard(supabase, client, postId), readVersionRows(supabase, client, postId)]);
    outcome = "already";
    const done = { ok: true, already: true, changed: [], ...(action === "card_scrap" ? { scrapped: true } : {}) };
    if (!sw || sw.enabled !== true) return json({ ...done, enabled: false });
    return json({ ...done, ...wholeCard(versionsSeen(rows, sw, on!, card), { who: principal!, link: await mainLink(supabase, card), card, sw, on: on! }) });
  };
  /* Did this press land while its copy was on the way? Its history line says so, or the version rows it added. */
  const landedMeanwhile = async (): Promise<boolean> => {
    if (await pressSeen(supabase, client, postId, press)) return true;
    if (action !== "version_add" && action !== "versions_import") return false;
    const letters = action === "version_add" ? [""] : (Array.isArray(body.items) ? body.items as JsonMap[] : []).slice(0, LETTERS.length).map((it) => clean(it && it.letter, 1).toUpperCase());
    const { data } = await supabase.from("studio_trial_versions").select("id").in("id", await Promise.all(letters.map((l) => pressRowId(client, postId, press, l)))).limit(1);
    return Array.isArray(data) && data.length > 0;
  };

  try {
    if (action === LIST_MANY_ACTION) {
      const res = await listMany(supabase, req, body);
      outcome = "ok";
      return res;
    }
    if (action === WAITING_ACTION) {
      // The bot decides nothing, on any card, while it cannot read this list: a database that stumbled once is asked again first.
      let res: Response;
      try { res = await waitingList(supabase, req, body); }
      catch (e) {
        if (!(e instanceof Refusal) || e.status !== 503) throw e;
        await new Promise((r) => setTimeout(r, 200));
        res = await waitingList(supabase, req, body);
      }
      outcome = "ok";
      return res;
    }
    if (!ACTIONS.includes(action)) throw new Refusal(400, "unknown_action");
    if (!client) throw new Refusal(400, "invalid_client");
    if (!postId && action !== "list") throw new Refusal(400, "post_id_required");
    // Started together, looked at in this order (begun): the key, the switches, the card, its switch row, its
    // versions, then the card's one link (which waits only on the card).
    const one = action !== "list", writes = one && action !== "read";
    const principalP = begun(principalFor(supabase, req, client, action));
    const flagsP = begun(readFlags(supabase));
    const cardP = one ? begun(readCard(supabase, client, postId)) : null;
    const swP = one ? begun(readSwitch(supabase, client, postId)) : null;
    const rowsP = one ? begun(readVersionRows(supabase, client, postId)) : null;
    const linkP = cardP ? begun(cardP.then((c) => mainLink(supabase, c))) : null;
    const listP = one ? null : begun(readSwitchRows(supabase, [client]));
    // Who may turn the switch, whether this press landed before, and the presser's name for the history: beside the reads too,
    // so none of them adds a wait.
    const switchStaffP = action === "switch_set" || action === "feed_set" ? begun(principalP.then((who) => assertSwitchStaff(supabase, req, who))) : null;
    const seenP = writes && press.id ? begun(pressSeen(supabase, client, postId, press)) : null;
    const personP = writes ? begun(principalP.then((who) => personOf(supabase, req, who))) : null;
    principal = await principalP;
    if (principal.kind === "client" && !CLIENT_ACTIONS.includes(action)) throw new Refusal(403, "staff_only");
    if (principal.kind === "staff" && !staffAllows(principal.role, action)) throw new Refusal(403, "role_not_allowed");
    const flags = await flagsP;
    if (!flagAllows(flags.pages, client)) throw new Refusal(403, "not_enabled");
    on = onFor(flags, client);

    // Every card of this client whose switch is on, in one answer (the Calendar draws them all at once). The cards
    // are read side by side; a card that cannot be read is left out, as before.
    if (action === "list") {
      const rows = await listP!;
      const listed = await readListed(supabase, rows, flags), cards = await listCards(supabase, client, rows, principal, flags, listed);
      outcome = "ok";
      if (principal.kind === "staff") routeListed(supabase, client, cards, listed, on);
      return json({ ok: true, cards });
    }
    if (writes && asked.error) throw new Refusal(400, asked.error);

    const card = await cardP!;
    const sw = await swP!;
    const now = new Date().toISOString();
    // The placement reconcile follows every call on a v2 card but a client's read (2.2 item 1), after the answer; also on a card
    // whose rules this very call decides.
    routeAfter = sw && (isV2(sw) || !sw.rules) && !(principal.kind === "client" && action === "read") ? postId : "";
    if (seenP && await seenP) return await alreadyNow();
    // Step 5 (16.3): while a swap is pending, version writes are refused (swap_in_progress), except the steps that carry
    // that attempt's id; reads go on, and the writes a read would make are skipped.
    const SWAP_FREE = ["read", "list", "swap_step", "swap_putback", "swap_finish", "winner_set", "winner_undo"];
    if (isV2(sw) && V2.swapPending(sw) && !SWAP_FREE.includes(action)
      && !(action === "switch_set" && clean(body.attempt_id, 64) === clean((sw!.swap_record as JsonMap).attempt_id, 64))) throw new Refusal(409, "swap_in_progress");

    /* Every history line of this request: who pressed (the roster's name) and the press it belongs to. What the line itself says
       wins (the trial bot signs its own). Best effort, as before: the save is done by then. */
    const say: Say = async (rows) => {
      const lines = Array.isArray(rows) ? rows : [rows], person = await personP!;
      if (!lines.length) return;
      const tag: JsonMap = { ...(person ? { by: person.name } : {}), ...(press.id ? { request_id: press.id, press: press.mark } : {}) };
      const { error } = await supabase.from("calendar_post_events").insert(lines.map((row) => (Object.keys(tag).length ? { ...row, payload: { ...tag, ...((row.payload as JsonMap) || {}) } } : row)));
      if (error) console.warn(JSON.stringify({ fn: FN, ledger: "insert_failed", post_id: postId }));
    };
    /* Who made a version added here: the person by name, else what their key says. */
    const maker = async (): Promise<string> => clean((await personP!)?.name || principal!.actor, 80) || "syncview";
    const line = (what: string, payload: JsonMap | null = null, more: JsonMap = {}): JsonMap => ({ client, post_id: postId, ts: now, actor: principal!.actor, role: principal!.role,
      action: what, component: "video", source: FN, payload, ...more });

    if (action === "switch_set") {
      await (switchStaffP || assertSwitchStaff(supabase, req, principal));
      const enabled = body.enabled === true;
      const had = await rowsP!;
      // As asked already (a second press, two people at once, the last step of a switch-off asked again): nothing starts over.
      const isOn = sw?.enabled === true, over = body.attempt_id ? (V2.swapOutcome(sw, body.attempt_id) as unknown as string) === "finished" : !enabled || had.length > 0;
      if (isOn === enabled && over) return await alreadyNow();
      // Q-W (step 5): a v2 card that is Posted, or has a winner, cannot be switched back on.
      if (enabled && isV2(sw) && sw!.enabled !== true && (clean(card.video_status, 40) === "Posted" || clean(sw!.winner_letter, 1))) {
        throw new Refusal(409, clean(sw!.winner_letter, 1) ? "winner_picked" : "card_posted");
      }
      // On again: what the card's parts went through while it was off, or in its last trial, is not judged as moves of this one.
      const row = { client, post_id: postId, enabled, updated_at: now, updated_by: principal.actor, ...(enabled && sw && sw.enabled !== true ? { route_written: null } : {}) };
      const offRec = sw && isV2(sw) && !enabled && body.attempt_id ? sw.swap_record as JsonMap | null : null;
      if (offRec) {
        // 23.1: a switch-off that chose another version ends its marker here, in the same write as enabled = false.
        if (offRec.state !== "pending" || offRec.direction !== "off" || clean(offRec.attempt_id, 64) !== clean(body.attempt_id, 64)) throw new Refusal(409, "attempt_not_current");
        const { data, error } = await supabase.from("trial_reel_cards").update({ ...row, card_letter: clean(offRec.target, 1),
          swap_record: { ...offRec, state: "done", steps_done: [...new Set([...((offRec.steps_done as string[]) || []), "versions"])], done_at: now } })
          .eq("client", client).eq("post_id", postId).eq("swap_record->>attempt_id", clean(offRec.attempt_id, 64)).eq("swap_record->>state", "pending").select("post_id");
        if (error) throw new Refusal(500, "write_failed");
        if (!Array.isArray(data) || data.length !== 1) throw new Refusal(409, "swap_in_progress");
      } else {
        const { error } = sw
          ? await supabase.from("trial_reel_cards").update(row).eq("client", client).eq("post_id", postId)
          : await supabase.from("trial_reel_cards").insert({ ...row, created_at: now });
        // Two people switched it on at the same moment: the other one's row is there, so it is on.
        if (error && !sw && (error as { code?: string }).code === "23505") return await alreadyNow();
        if (error) throw new Refusal(500, "write_failed");
      }
      // A card switched on with no version yet starts with Video A: the video it already carries (best effort; the
      // list then offers "Add Video B"). The versions and the link were read with the card.
      const who = principal, alfred = on.alfred;
      const seed = async () => {
        if (!enabled) return;
        try {
          const first = cleanLink(await linkP!).link;
          const v2 = (!sw || !sw.rules || isV2(sw)) && on!.v2;
          // A clip somebody scrapped, or never started: the trial starts it from the beginning (v2.mjs startParts), so the card does too.
          if (v2 && clean(card.video_status, 40) === Route.NOT_USED) {
            const unused = (Route.COMPONENTS as [string, string][]).map(([c]) => c).filter((c) => clean(card[c + "_status"], 40) === Route.NOT_USED);
            if (await writeCard(supabase, client, postId, () => Object.fromEntries(unused.map((c) => [c + "_status", "In Progress"])))) {
              await say(unused.map((component) => line("status_change", null, { component, from_status: Route.NOT_USED, to_status: "In Progress" })));
            }
          }
          if (!had.length && first) await (await insertVersion(supabase, client, card, postId, "A", first, who, now, say, { parts: startPartsFor(v2, true, card, first, alfred), id: await pressRowId(client, postId, press), maker: await maker() })).ledger;
          // Switched back on after a trial that was switched off (Sidney, 7 Dec 2026): the old versions must not come back
          // with their old statuses. The card's own version starts again exactly where the card stands (as a new trial
          // does) and the others are dropped (Bring back still restores them).
          else if (had.length && sw && sw.enabled !== true && v2 && isV2(sw) && !clean(sw.winner_letter, 1)) {
            const keep = clean(sw.card_letter, 1) || "A";
            const live = versionsStored(had, sw).filter((r) => r.status !== "dropped");
            const cardRow = live.find((r) => r.letter === keep);
            const startParts = startPartsFor(true, true, card, first as string, alfred);
            const reset = { status: "waiting", parts: startParts, smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, client_pass_at: null, change_by: null, change_note: null, change_at: null, change_part: null, revision: 0, trial_ends_at: null, updated_at: now };
            if (cardRow) await supabase.from("studio_trial_versions").update(reset).eq("client", client).eq("post_id", postId).eq("letter", keep);
            const others = live.filter((r) => r.letter !== keep);
            if (others.length) await supabase.from("studio_trial_versions").update({ status: "dropped", updated_at: now }).eq("client", client).eq("post_id", postId).in("letter", others.map((r) => String(r.letter)));
            // The old schedule goes with the old trial: a card switched back on starts unscheduled (live pass 4: a leftover
            // scheduled_at made the card read Scheduled and lifted its caption).
            if (sw.trial_closed_at || sw.scheduled_at) await supabase.from("trial_reel_cards").update({ trial_closed_at: null, scheduled_at: null }).eq("client", client).eq("post_id", postId);
          }
        } catch (_e) {
          console.warn(JSON.stringify({ fn: FN, seed: "skipped", post_id: postId }));
        }
      };
      await Promise.all([say(line(enabled ? "trial_on" : "trial_off")), seed()]);
      outcome = "ok";
      announce(client, postId);
      return json({ ok: true, enabled });
    }

    // Where the trial goes (Sidney, 7 Dec 2026): to the feed (a winner is picked) or "trial only" (never posted to the feed).
    // Trial only skips the client's OK (Sidney, 21 Dec 2026), so the card's own version takes its new route in its row here.
    if (action === "feed_set") {
      await (switchStaffP || assertSwitchStaff(supabase, req, principal));
      if (!sw || sw.enabled !== true) throw new Refusal(409, "trial_reels_off");
      const trialOnly = body.trial_only === true, was = sw.trial_only === true;
      const setFeed = async (value: boolean) => (await supabase.from("trial_reel_cards").update({ trial_only: value, updated_at: now, updated_by: principal!.actor }).eq("client", client).eq("post_id", postId)).error;
      let rows = await rowsP!, changes: Change[] = [];
      if (trialOnly !== was) {
        if (await setFeed(trialOnly)) throw new Refusal(500, "write_failed");
        sw.trial_only = trialOnly;
        for (let again = 2; isV2(sw); again--) {
          const stored = V2.skipUnusedThumbnail(versionsStored(rows, sw), card, clean(sw.card_letter, 1) || "A") as unknown as Version[];
          const locked = V2.isScheduled(sw, card) as unknown as boolean || !!clean(sw.winner_letter, 1) || stored.some((v) => v.status === "on trial");
          changes = V2.feedPatchV2(stored, { cardLetter: clean(sw.card_letter, 1) || "A", trialOnly, locked, review: on.review }) as unknown as Change[];
          try { await applyChanges(supabase, stored, changes, now); break; }
          catch (e) {
            // Somebody answered on that version just now: worked out again on what it says now.
            if (again && e instanceof Refusal && e.code === "conflict") { rows = await readVersionRows(supabase, client, postId); continue; }
            await setFeed(was);
            throw e;
          }
        }
        await say(line(trialOnly ? "trial_only_on" : "trial_only_off"));
        rows = changes.length ? await readVersionRows(supabase, client, postId) : rows;
        announce(client, postId);
      }
      outcome = "ok";
      return json({ ok: true, ...(trialOnly === was ? { already: true } : {}), changed: changes.map((c) => c.letter),
        ...wholeCard(versionsSeen(rows, sw, on, card), { who: principal, link: await linkP!, card, sw, on }) });
    }

    /*
     * Scrap the clip, all its versions (Sidney, 21 Dec 2026; the rules are logic.mjs scrapRefusal and scrapCardPatch). The trial goes off
     * first, so nothing answers or places the versions any more, then the card's parts read N/A, as Scrap leaves them on
     * an ordinary card; a card that cannot be written puts the trial back on. A card with no trial is the page's own to
     * scrap (scrapped: false). The work items stay where they are, as on an ordinary card.
     */
    if (action === "card_scrap") {
      if (!sw || sw.enabled !== true) {
        outcome = "ok";
        return json({ ok: true, enabled: false, scrapped: false });
      }
      const versions = versionsStored(await rowsP!, sw);
      const readWhole = async (): Promise<JsonMap> => {
        const { data, error } = await supabase.from("calendar_posts").select("status,video_status,graphic_status,caption_status,title_status,updated_at,"
          + "client_video_approved_at,client_graphic_approved_at,client_caption_approved_at,client_title_approved_at,kasper_approved_at").eq("client", client).eq("id", postId).maybeSingle();
        if (error || !data) throw new Refusal(503, "card_unreadable");
        const no = scrapRefusal(versions, sw, data);
        if (no) throw new Refusal(409, no);
        return data as unknown as JsonMap;
      };
      let whole = await readWhole();
      const { data: off, error } = await supabase.from("trial_reel_cards").update({ enabled: false, updated_at: now, updated_by: principal.actor })
        .eq("client", client).eq("post_id", postId).eq("enabled", true).is("scheduled_at", null).is("winner_letter", null).select("post_id");
      if (error) throw new Refusal(500, "write_failed");
      if (!Array.isArray(off) || off.length !== 1) throw new Refusal(409, "conflict");
      let moves: { component: string | null; from: string | null; to: string }[] = [];
      try {
        for (let again = 2; ; again--) {
          const s = scrapCardPatch(whole, now);
          let q = supabase.from("calendar_posts").update(s.patch).eq("client", client).eq("id", postId);
          q = whole.updated_at == null ? q.is("updated_at", null) : q.eq("updated_at", whole.updated_at as string);
          const { data, error: refused } = await q.select("id");
          if (refused) throw new Refusal(500, "write_failed");
          moves = s.moves;
          if (Array.isArray(data) && data.length === 1) break;
          if (!again) throw new Refusal(409, "conflict");
          whole = await readWhole();
        }
      } catch (e) {
        const { error: stuck } = await supabase.from("trial_reel_cards").update({ enabled: true, updated_at: now }).eq("client", client).eq("post_id", postId).eq("enabled", false).eq("updated_at", now);
        if (stuck) console.warn(JSON.stringify({ fn: FN, scrap: "trial_not_put_back", post_id: postId }));
        throw e;
      }
      // A trial the bot has not started on yet: nobody needs it any more. One it is making finishes, and lands on a card that is off.
      const { error: asked } = await supabase.from("studio_trial_requests").update({ status: "cancelled", updated_at: now }).eq("post_id", postId).eq("status", "queued");
      if (asked) console.warn(JSON.stringify({ fn: FN, scrap: "request_not_cancelled", post_id: postId }));
      await say([line("trial_off", { scrapped: true }),
        ...moves.map((m) => line("status_change", null, { component: m.component, from_status: m.from, to_status: m.to }))]);
      routeAfter = "";
      outcome = "ok";
      announce(client, postId);
      return json({ ok: true, enabled: false, scrapped: true });
    }

    // A read of a card whose switch is off is an answer, not a refusal: Production asks on every video sub-issue of a
    // listed client, and a 409 there was a red console error for every ordinary card (session Packet, OPEN_REPAIRS
    // 557). No versions key, so a page from before this reads it as no versions here, today's single row.
    if (action === "read" && (!sw || sw.enabled !== true)) {
      outcome = "ok";
      return json({ ok: true, enabled: false });
    }
    // Everything else is about the versions of a card whose switch is on.
    if (!sw || sw.enabled !== true) throw new Refusal(409, "trial_reels_off");
    const link = await linkP!;
    const read = await decideIfDue(supabase, client, postId, sw, versionsSeen(await rowsP!, sw, on, card), card, link, on);
    if (principal.kind === "staff" && !V2.swapPending(sw)) await healMain(supabase, client, postId, read, link, principal, isV2(sw) ? clean(sw.card_letter, 1) || "A" : null);
    const auto = isV2(sw) ? { versions: await startIfMorning(supabase, client, postId, read, card, sw, link, on), winner: sw.winner_letter }
      : await startIfPosted(supabase, client, postId, read, card, principal, sw, on, link);
    const versions = auto.versions;
    if (auto.winner !== sw.winner_letter) sw.winner_letter = auto.winner;
    const v2 = isV2(sw), cardLetter = clean(sw.card_letter, 1) || "A";
    // The card as it stands with these versions: the answer to every write below, and to a read.
    const answer = (seen: Version[]): JsonMap => wholeCard(seen, { who: principal!, link, card, sw, on: on! });

    /*
     * The urgent ping to Kasper on a v2 trial card (OPEN_REPAIRS 738). The page sends the Slack message as it does for a
     * normal card, then asks for the marker here: a normal card's marker lives in the card's own columns and both card
     * writers drop it unless the card's status is Kasper Approval, which a trial card's placement status often is not.
     * Refused when nothing waits on him (not_waiting_on_kasper). Writes only the switch row's kasper_ping and one ledger
     * line; no version, no card column, no status. Before the column exists the write fails and the page is told
     * (ping_mark_unavailable); the message has gone out by then, as on a normal card whose marker save fails.
     */
    if (action === "kasper_ping") {
      if (!v2) throw new Refusal(409, "not_v2");
      if (clean(sw.winner_letter, 1)) throw new Refusal(409, "winner_picked");
      const r = V2.kasperPingMark(versions, { by: clean(body.by, 80), now, cardLetter, current: currentOf(versions, card, cardLetter, link) });
      if (r.error) throw new Refusal(409, r.error);
      const { data: wrote, error } = await supabase.from("trial_reel_cards").update({ kasper_ping: r.mark as JsonMap })
        .eq("client", client).eq("post_id", postId).select("post_id");
      if (error || !Array.isArray(wrote) || wrote.length !== 1) throw new Refusal(503, "ping_mark_unavailable");
      sw.kasper_ping = r.mark;
      await say(line("kasper_urgent_ping", { pinged_at: now, versions: r.letters }));
      outcome = "ok";
      announce(client, postId);
      return json({ ok: true, changed: [], ...answer(versions) });
    }

    /*
     * Step 4 (plan 3.4, 16.6): Schedule, Unschedule and Start trial on a v2 card, from the trial strip (SMM and admin;
     * never an editor, staffAllows; never Kasper's member, assertNotKasper). The gate is held here, not only by the
     * button. Schedule and Unschedule write only the switch row's scheduled_at; Start puts every counted version On
     * trial with no 24 h end and sets scheduled_at in the same request when it is empty (round 21 M2). Start runs only
     * for a client the sub-switch trial_versions_v2_start lists (16.5). The placement push that follows is the
     * reconcile's (2.2), not this action's.
     */
    if (action === "schedule" || action === "unschedule" || (action === "trial_start" && isV2(sw))) {
      if (!v2) throw new Refusal(409, "not_v2");
      await assertNotKasper(supabase, req, principal);
      const current = currentOf(versions, card, cardLetter, link);
      let starts: Change[] = [];
      let swPatch: JsonMap = {};
      if (action === "trial_start") {
        if (!on.start) throw new Refusal(409, "start_off");
        if (clean(card.video_status, 40) === "Posted") throw new Refusal(409, "card_posted");
        const r = V2.trialStartPatchesV2(versions, { now, cardLetter, current, closed: !!sw.trial_closed_at });
        if (r.error) throw new Refusal(409, r.error, r.gate ? { gate: r.gate as JsonMap } : null);
        starts = (r.patches || []) as Change[];
        if (!sw.scheduled_at) swPatch = { scheduled_at: now };
      } else {
        const r = V2.scheduleCheckV2(versions, { schedule: action === "schedule", sw, card, cardLetter, current, now });
        if (r.error) throw new Refusal(409, r.error, r.gate ? { gate: r.gate as JsonMap } : null);
        swPatch = (r.patch || {}) as JsonMap;
      }
      // The versions first: a version that moved since this read refuses the whole start (conflict), and then the
      // switch row was never touched.
      await applyChanges(supabase, versions, starts, now);
      if (Object.keys(swPatch).length) {
        const { error } = await supabase.from("trial_reel_cards").update({ ...swPatch, updated_at: now, updated_by: principal.actor })
          .eq("client", client).eq("post_id", postId);
        if (error) {
          await undoWritten(supabase, versions, [...starts], now);
          throw new Refusal(500, "write_failed");
        }
        Object.assign(sw, swPatch);
      }
      const [after] = await Promise.all([readVersions(supabase, client, postId, sw, on, card), say(starts.length ? ledgerRows(client, postId, starts, principal, now, "trial_start") as JsonMap[]
        : Object.keys(swPatch).length ? line(action === "schedule" ? "trial_schedule" : "trial_unschedule", { scheduled_date: clean(card.scheduled_date, 10) || null }) : [])]);
      outcome = "ok";
      if (starts.length || Object.keys(swPatch).length) announce(client, postId);
      return json({ ok: true, changed: starts.map((c) => c.letter), ...answer(after) });
    }

    /*
     * Step 5 (16.3, 3.4 point 5, 16.7): the swap protocol on a v2 card. The page drives the card's own writes; these
     * actions keep the marker and the version rows.
     *   swap_begin    {direction: pick | clear, letter, attempt_id}: a checked write of the pending marker (only over an
     *                 empty or done record), then the outgoing card version's four fields filed into its own row.
     *   swap_step     {attempt_id, step}: the page says a step is done (link, fields, card_save); progress_at moves.
     *   winner_set    {attempt_id} (pick): the winner and Not chosen, winner_letter and card_letter, then its own
     *                 reconcile (Posted, inline), then the marker done.
     *   winner_undo   {attempt_id} (clear): every trial version back to For SMM Approval, no winner, the card's version
     *                 back, Unscheduled; its own reconcile; the marker done.
     *   swap_putback  {attempt_id}: the page has put the card back; the marker done, the versions untouched.
     *   trial_end     End the trial without a winner: On trial -> no clear winner, trial_closed_at.
     * A last step asked again after its attempt went through answers as done (v2.mjs swapOutcome).
     * Clear, like Schedule and Start, is refused for Kasper's member.
     */
    const swapWas = v2 ? V2.swapOutcome(sw, body.attempt_id) as unknown as string : "";
    if (v2 && ["swap_begin", "swap_step", "swap_putback", "swap_finish", "trial_end"].includes(action)) {
      const rec = (sw!.swap_record || null) as JsonMap | null;
      const writeSwitch = async (patch: JsonMap, cond: (q: any) => any) => {
        let q = supabase.from("trial_reel_cards").update({ ...patch, updated_at: now, updated_by: principal!.actor }).eq("client", client).eq("post_id", postId);
        q = cond(q);
        const { data, error } = await q.select("post_id");
        if (error) throw new Refusal(500, "write_failed");
        if (!Array.isArray(data) || data.length !== 1) throw new Refusal(409, "swap_in_progress");
      };
      const sameAttempt = (q: any) => q.eq("swap_record->>attempt_id", clean(body.attempt_id, 64)).eq("swap_record->>state", "pending");
      if ((action === "swap_finish" && swapWas === "finished") || (action === "swap_putback" && swapWas === "put_back")) return await alreadyNow();
      if (action === "swap_begin") {
        const direction = clean(body.direction, 10).toLowerCase();
        if (direction === "clear") await assertNotKasper(supabase, req, principal);
        // An attempt that is over never starts again under its own id.
        if (swapWas) throw new Refusal(409, "attempt_not_current");
        const r = V2.swapBeginCheck(versions, sw, { direction, letter: clean(body.letter, 1).toUpperCase(), attemptId: body.attempt_id, by: principal.actor,
          now, cardLetter, current: currentOf(versions, card, cardLetter, link) }) as JsonMap;
        if (r.error) throw new Refusal(409, String(r.error), r.part || r.letter ? { part: r.part || null, letter: r.letter || null } : null);
        await writeSwitch({ swap_record: r.record }, (q: any) => (rec ? q.eq("swap_record->>attempt_id", clean(rec.attempt_id, 64)).eq("swap_record->>state", "done") : q.is("swap_record", null)));
        // The outgoing card version's thumbnail, caption and call to action go into its own row first (16.3); the settle
        // files the card's into Version A's row (2.2: they were A's all along).
        let filed: Change[] = [];
        if (direction !== "clear") {
          const fileTo = direction === "settle" ? "A" : cardLetter;
          const patch = V2.fileCardFieldsPatch(versions, fileTo, v2Card(card)) as unknown as JsonMap | null;
          const v = versions.find((x) => x.letter === fileTo);
          if (patch && v) {
            filed = [{ id: v.id, letter: v.letter, from: v.status, patch }];
            try { await applyChanges(supabase, versions, filed, now); }
            catch (e) {
              await writeSwitch({ swap_record: rec }, sameAttempt).catch(() => null);
              throw e;
            }
          }
          await writeSwitch({ swap_record: { ...(r.record as JsonMap), steps_done: ["fields_filed"] } }, sameAttempt);
        }
        await say(line("trial_" + direction + "_begin", { letter: (r.record as JsonMap).target, attempt_id: (r.record as JsonMap).attempt_id }));
      } else if (action === "swap_step") {
        if (!rec || rec.state !== "pending" || clean(rec.attempt_id, 64) !== clean(body.attempt_id, 64)) throw new Refusal(409, "attempt_not_current");
        const step = clean(body.step, 20);
        if (!["link", "fields", "card_save"].includes(step)) throw new Refusal(400, "step_invalid");
        const steps = [...new Set([...((rec.steps_done as string[]) || []), step])];
        await writeSwitch({ swap_record: { ...rec, steps_done: steps, progress_at: now } }, sameAttempt);
      } else if (action === "swap_finish") {
        // The last step of a Drop of the card's version (Q-T) and of the one-time settle (2.2).
        if (!rec || rec.state !== "pending" || clean(rec.attempt_id, 64) !== clean(body.attempt_id, 64) || !["drop", "settle"].includes(String(rec.direction))) throw new Refusal(409, "attempt_not_current");
        let dropped: Change[] = [], kept: Change[] = [];
        if (rec.direction === "drop") {
          const old = versions.find((x) => x.letter === clean(rec.dropping, 1));
          if (old && old.status !== "dropped") dropped = [{ id: old.id, letter: old.letter, from: old.status, patch: { status: "dropped" } }];
          // The versions that showed Version A's thumbnail or caption go on showing it (v2.mjs keepDroppedPatches).
          kept = dropped.length ? V2.keepDroppedPatches(versions, old!.letter, { card: v2Card(card), cardLetter: clean(rec.target, 1) }) as unknown as Change[] : [];
          await applyChanges(supabase, versions, [...dropped, ...kept], now);
        }
        const swPatch: JsonMap = rec.direction === "drop" ? { card_letter: clean(rec.target, 1) } : {};
        const steps = [...new Set([...((rec.steps_done as string[]) || []), "versions"])];
        try { await writeSwitch({ ...swPatch, swap_record: { ...rec, steps_done: steps, progress_at: now } }, sameAttempt); }
        catch (e) { await undoWritten(supabase, versions, [...dropped, ...kept], now); throw e; }
        await say(ledgerRows(client, postId, dropped, principal, now, "version_drop") as JsonMap[]);
        await endSwap(supabase, client, postId, { ...rec, steps_done: steps, progress_at: now }, on);
        routeAfter = "";
      } else if (action === "swap_putback") {
        if (!rec || rec.state !== "pending" || clean(rec.attempt_id, 64) !== clean(body.attempt_id, 64)) throw new Refusal(409, "attempt_not_current");
        await writeSwitch({ swap_record: { ...rec, state: "done", put_back: true, direction: rec.direction === "pick" ? "put_back" : rec.direction, done_at: now } }, sameAttempt);
        await say(line("trial_put_back", { attempt_id: rec.attempt_id }));
      } else {
        const r = V2.endTrialPatchesV2(versions) as JsonMap;
        if (r.error) throw new Refusal(409, String(r.error));
        const ends = (r.patches || []) as Change[];
        await applyChanges(supabase, versions, ends, now);
        const { error } = await supabase.from("trial_reel_cards").update({ trial_closed_at: now, scheduled_at: null, updated_at: now, updated_by: principal.actor }).eq("client", client).eq("post_id", postId);
        if (error) { await undoWritten(supabase, versions, [...ends], now); throw new Refusal(500, "write_failed"); }
        await say(ledgerRows(client, postId, ends, principal, now, "trial_end") as JsonMap[]);
        await settleAfterEnd(supabase, client, postId, on);
      }
      const fresh = await readSwitch(supabase, client, postId);
      if (fresh) Object.assign(sw!, fresh);
      outcome = "ok";
      announce(client, postId);
      return json({ ok: true, changed: [], ...answer(await readVersions(supabase, client, postId, sw, on, card)) });
    }

    if (v2 && (action === "winner_set" || action === "winner_undo")) {
      const rec = (sw!.swap_record || null) as JsonMap | null;
      const want = action === "winner_set" ? "pick" : "clear";
      if (swapWas === "finished" && rec!.direction === want) return await alreadyNow();
      if (!rec || rec.state !== "pending" || rec.direction !== want || clean(rec.attempt_id, 64) !== clean(body.attempt_id, 64)) throw new Refusal(409, "attempt_not_current");
      if (action === "winner_undo") await assertNotKasper(supabase, req, principal);
      const target = clean(rec.target, 1);
      // Finish on an attempt that stopped after its versions were written (or the same press while its first copy still moves
      // the work item): the versions and the count are never written twice, only what is left is done.
      const written = ((rec.steps_done as string[]) || []).includes("versions");
      const changes = (written ? [] : action === "winner_set" ? V2.winnerPatchesV2(versions, target) : V2.clearPatchesV2(versions)) as unknown as Change[];
      await applyChanges(supabase, versions, changes, now);
      const swPatch: JsonMap = written ? {} : action === "winner_set"
        ? { winner_letter: target, card_letter: target, swap_count: (Number(sw!.swap_count) || 0) + 1 }
        : { winner_letter: null, card_letter: clean((rec.before as JsonMap || {}).card_letter, 1) || "A", scheduled_at: null, trial_closed_at: null, swap_count: (Number(sw!.swap_count) || 0) + 1 };
      const steps = [...new Set([...((rec.steps_done as string[]) || []), "versions"])];
      const { data: wrote, error } = await supabase.from("trial_reel_cards").update({ ...swPatch, swap_record: { ...rec, steps_done: steps, progress_at: now }, updated_at: now, updated_by: principal.actor })
        .eq("client", client).eq("post_id", postId).eq("swap_record->>attempt_id", clean(rec.attempt_id, 64)).eq("swap_record->>state", "pending").select("post_id");
      if (error || !Array.isArray(wrote) || wrote.length !== 1) { await undoWritten(supabase, versions, [...changes], now); throw new Refusal(error ? 500 : 409, error ? "write_failed" : "swap_in_progress"); }
      // The history first: the push below can take seconds, and the page's second try must find this press there.
      await say(ledgerRows(client, postId, changes, principal, now, action) as JsonMap[]);
      // Its own reconcile, inline (2.2 item 7). Then done.
      await endSwap(supabase, client, postId, { ...rec, steps_done: steps, progress_at: now }, on);
      routeAfter = "";
      const fresh = await readSwitch(supabase, client, postId);
      if (fresh) Object.assign(sw!, fresh);
      outcome = "ok";
      announce(client, postId);
      return json({ ok: true, changed: changes.map((c) => c.letter), ...answer(await readVersions(supabase, client, postId, sw, on, card)) });
    }

    // An ended trial takes no new versions: nothing would ever review or run them (it runs again once it is switched off and on).
    if (v2 && sw.trial_closed_at && (action === "version_add" || action === "versions_import")) throw new Refusal(409, "trial_closed");

    if (action === "version_add") {
      for (let again = 2, seen = versions; ; again--) {
        const r = addVersion(seen, body.link, link);
        if (r.error || !r.letter || !r.link) throw new Refusal(r.error === "attach_first" ? 409 : 400, r.error || "version_has_no_link");
        // Adding stops at E on a v2 card (Q17); old F and G rows stay valid and readable.
        if (v2 && !V2_LETTERS.includes(r.letter)) throw new Refusal(400, "no_letter_left_v2");
        const parts = startPartsFor(v2 || (!sw.rules && on.v2), !seen.some((x) => x.status !== "dropped"), card, r.link, on.alfred);
        let ledger: Promise<void>;
        try { ({ ledger } = await insertVersion(supabase, client, card, postId, r.letter, r.link, principal, now, say, { parts, id: await pressRowId(client, postId, press), maker: await maker() })); }
        catch (e) {
          // Somebody added a version at the same moment and took the letter: this one takes the next.
          if (!again || !(e instanceof Refusal) || e.code !== "conflict") throw e;
          seen = await readVersions(supabase, client, postId, sw, on, card);
          continue;
        }
        const [after] = await Promise.all([readVersions(supabase, client, postId, sw, on, card), ledger]);
        outcome = "ok";
        announce(client, postId);
        return json({ ok: true, changed: [r.letter], ...answer(after) });
      }
    }

    if (action === "versions_import") {
      // V2: several letters' links from a Frame folder, all or nothing (logic.mjs importPlan). The updates go first
      // (they can be put back); then every new row in one insert. If that insert is refused, the updates are put back.
      if (v2 && Array.isArray(body.items) && (body.items as JsonMap[]).some((it) => !V2_LETTERS.includes(String(it && it.letter)))) throw new Refusal(400, "letter_invalid");
      const plan = importPlan(versions, body.items, link);
      if (plan.error) throw new Refusal(plan.error === "attach_first" || plan.error === "version_is_card" ? 409 : 400, plan.error);
      if (postId.length > 80) throw new Refusal(400, "post_id_too_long");
      let updates = (plan.updates || []) as Change[];
      if (v2) {
        const u2 = V2.linkUpdatesV2(versions, updates, cardLetter);
        if (u2.error) throw new Refusal(400, u2.error);
        updates = (u2.updates || []) as Change[];
      }
      const inserts = (plan.inserts || []) as { letter: string; link: string }[];
      await applyChanges(supabase, versions, updates, now);
      if (inserts.length) {
        const noneLive = !versions.some((x) => x.status !== "dropped");
        const rows = await Promise.all(inserts.map(async (x, i) => {
          const parts = startPartsFor(v2 || (!sw.rules && on!.v2), noneLive && i === 0, card, x.link, on!.alfred);
          return { ...(parts ? { parts } : {}),
            id: await pressRowId(client, postId, press, x.letter), client, batch: postId, video: "card", letter: x.letter, post_id: postId,
            deliverable_id: deliverableUuid(card.video_deliverable_id), frame_url: x.link, status: "waiting", revision: 0,
            member: await maker(), created_at: now, updated_at: now };
        }));
        const { error } = await supabase.from("studio_trial_versions").insert(rows);
        if (error) {
          await undoWritten(supabase, versions, [...updates], now);
          // Two staff adding the same letter at once: the table's unique key refuses the second.
          throw (error as { code?: string }).code === "23505" ? new Refusal(409, "conflict") : new Refusal(500, "write_failed");
        }
      }
      const added = inserts.map((x) => ({ id: "", letter: x.letter, from: "", patch: { status: "waiting" } }));
      const [after] = await Promise.all([readVersions(supabase, client, postId, sw, on, card), say(ledgerRows(client, postId, [...updates, ...added], principal, now, "versions_import") as JsonMap[])]);
      outcome = "ok";
      if (updates.length || added.length) announce(client, postId);
      return json({ ok: true, changed: [...updates, ...added].map((c) => c.letter), restarted: plan.replacesAnswered || [], ...answer(after) });
    }

    if (action === "read") {
      const out: JsonMap = { ok: true, ...answer(versions) };
      // settle: a person just moved one of the card's sub-issues. That move is carried to the versions first, for SETTLE_MS at
      // most (it goes on after the answer when it takes longer), and the card is read again.
      if (body.settle === true && principal.kind === "staff" && v2) {
        const moved = reconcileCard(supabase, client, postId, on);
        keepRunning(moved);
        let timer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([moved, new Promise((res) => { timer = setTimeout(res, SETTLE_MS); })]);
        clearTimeout(timer);
        routeAfter = "";
        const [sw2, card2, rows2] = await Promise.all([readSwitch(supabase, client, postId), readCard(supabase, client, postId), readVersionRows(supabase, client, postId)]);
        if (!sw2 || sw2.enabled !== true) { outcome = "ok"; return json({ ok: true, enabled: false }); }
        Object.assign(out, wholeCard(versionsSeen(rows2, sw2, on, card2), { who: principal, link, card: card2, sw: sw2, on }));
      }
      if (principal.kind === "staff" && body.probe === true) {
        const rows = out.versions as JsonMap[];
        const checks = rows.map((r) => probeLink(clean(r.frame_url, 2048)));
        // probe_budget_ms (Production's first read): wait that long at most. A link still being checked answers
        // "checking", its check runs on, and probe_pending tells the page to ask once more without a budget; that
        // read joins the running checks or finds their verdicts kept. Without it, the read waits for every check.
        const budget = Math.min(Math.max(Number(body.probe_budget_ms) || 0, 0), PROBE_TIMEOUT_MS);
        let states: (JsonMap | null)[];
        if (budget > 0) {
          let timer: ReturnType<typeof setTimeout> | undefined;
          const late = new Promise<null>((res) => { timer = setTimeout(() => res(null), budget); });
          states = await Promise.all(checks.map((c) => Promise.race([c, late])));
          clearTimeout(timer);
          if (states.some((x) => !x)) {
            out.probe_pending = true;
            keepRunning(Promise.allSettled(checks));
          }
        } else states = await Promise.all(checks);
        out.link_states = Object.fromEntries(rows.map((r, i) => [r.letter, states[i] || { state: "checking" }]));
      }
      outcome = "ok";
      return json(out);
    }

    const letter = clean(body.letter, 1).toUpperCase();
    const byClient = principal.kind === "client";
    // A client link answers only as the client; staff say which stage they answer for.
    const stage = byClient ? "client" : clean(body.stage, 10).toLowerCase();
    const kind = clean(body.kind, 20).toLowerCase();
    const cp = changePart(body.part);
    // S1 and step 8 (16.2): on a Scheduled v2 card a staff send-back is "team only" unless the sender ticked "Needs the
    // client's OK again" (needs_client: true); before Scheduled the route ends at the client as always.
    const scheduledNow = V2.isScheduled(sw, card) as unknown as boolean;
    const needsClient = scheduledNow ? body.needs_client === true : true;
    const ctx = { card: v2Card(card), cardLetter, mainLink: link };

    /* What this press writes, worked out from these versions; `already` when what it asks is so. Refusals are thrown. It is
       asked again on fresh versions when somebody else wrote at the same moment (below). */
    const plan = (vs: Version[]): { changes: Change[]; extra?: JsonMap; already?: boolean } => {
      const v = vs.find((x) => x.letter === letter);
      const changed = (patch: unknown, words: JsonMap = {}): Change[] => [{ id: v!.id, letter, from: v!.status, patch: patch as JsonMap, ...words } as Change];
      // 16.6 (round 9 M3): a write made against an older revision of this version, or of this part, is refused, never
      // applied over what moved. A client link's held change reads it as version_moved (step 1c drops or re-asks it).
      // What is already as asked is no such write: the same press again, whose first copy moved the revision itself.
      const moved = v && REVISION_CHECKED.includes(action) && body.expected_revision !== undefined
        ? V2.revisionCheck(v, body.expected_revision, { v2 }) as unknown as string | null : null;
      if (moved && moved !== "conflict") throw new Refusal(400, moved);
      const refuse = (code: string, conflicts: string[]): never => { throw new Refusal(conflicts.includes(code) ? 409 : 400, code === "conflict" && byClient ? "version_moved" : code); };
      const settle = (r: { error?: string }, already: boolean, conflicts: string[] = []) => {
        if (moved && !already) refuse("conflict", ["conflict"]);
        if (r.error) refuse(r.error, [...conflicts, "conflict"]);
      };

      if (action === "answer") {
        // The client's "Not this one" needs the client_pass_at column (migration 20261028150000). Until it is applied the
        // rows read back without it, and only a pass is refused; every other answer and action works as before.
        if (kind === "pass" && vs.length && !Object.prototype.hasOwnProperty.call(vs[0], "client_pass_at")) throw new Refusal(503, "pass_unavailable");
        // A part this function does not know is never read as "the whole version".
        if (cp.error) throw new Refusal(400, cp.error);
        // V4: a change on a version's thumbnail or caption needs the V3 switch and F2's columns, as the fields do.
        if (cp.part && cp.part !== "video") {
          if (!on!.v2) throw new Refusal(403, "fields_off");
          if (!fieldsAvailable(vs)) throw new Refusal(503, "fields_unavailable");
        }
        // S1 and Q1 (3.6, plan step 1b): once a v2 card is Scheduled or Posted the client leaves notes only. A change or a
        // pass is refused here, on the server, not only by the page, and an Approve only goes on for a version the team
        // sent back to the client ("Needs the client's OK again"; v2.mjs scheduledClientRefusal).
        if (v2 && byClient && scheduledNow) {
          const no = V2.scheduledClientRefusal(vs, { kind, letter, part: cp.part || null, cardLetter }) as unknown as string | null;
          if (no) throw new Refusal(409, no);
        }
        const wordsChanged = body.edited_from !== undefined || body.edited_to !== undefined;
        // Their own words approved with the edit that made them (v2.mjs editedApprovePatchV2): the caption step of the client's page.
        if (wordsChanged && (!v2 || stage !== "client" || kind !== "approve" || cp.part !== "caption" || typeof body.edited_from !== "string" || typeof body.edited_to !== "string")) throw new Refusal(400, "edited_invalid");
        // What the reader saw is only known by part on a v2 card.
        if (!v2 && body.expected !== undefined && body.expected !== null) throw new Refusal(400, "expected_revision_invalid");
        const r = (wordsChanged ? V2.editedApprovePatchV2(vs, { letter, from: body.edited_from, to: body.edited_to, expected: body.expected, card: ctx.card, cardLetter }, now)
          : v2 ? V2.answerPatchesV2(vs, { stage, kind, letter, note: body.note, part: cp.part || null, toClient: body.to_client === true, needsClient, alfred: on!.alfred,
            skipAlfred: body.skip_alfred === true, expected: body.expected, ...ctx }, now)
          : answerPatches(vs, { stage, kind, letter, note: body.note, cardStatus: statusFor(card, sw), part: body.part }, now)) as V2Result;
        settle(r, r.already === true && (kind === "change" || wordsChanged), ["value_changed", "change_open"]);
        return { changes: (r.patches || []) as Change[], already: r.already === true };
      }
      if (action === "change_withdraw") {
        // Step 8 (plan 3.6): a deleted change comment reopens that part (v2 only; a client only their own change).
        if (!v2) throw new Refusal(409, "v2_only");
        const r = V2.withdrawPatchV2(vs, { letter, part: cp.part || "video", note: body.note == null ? null : String(body.note), by: byClient ? "client" : "staff", cardLetter });
        if (r.error) throw new Refusal(r.error === "not_yours" ? 403 : r.error === "change_moved" || r.error === "no_change" ? 409 : 400, r.error);
        return { changes: changed(r.patch) };
      }
      if (action === "version_status_set") {
        // V1: the card's own status picker on one version (admin and SMM keys; staffAllows). Never writes the card.
        if (!v2) {
          if (body.all === true) throw new Refusal(400, "set_all_needs_v2");
          const r = versionStatusPatches(vs, { letter, status: body.status, cardStatus: statusFor(card, sw) }, now) as V2Result;
          settle(r, false, ["status_follows_card"]);
          return { changes: r.patches as Change[] };
        }
        const pick = { status: body.status, ...ctx, needsClient, alfred: on!.alfred, trialOnly: sw!.trial_only === true };
        const words = { from_word: null, to_word: clean(body.status, 40) };
        // Every part of every version, or one part of one version: a press that names both is not guessed at.
        if (body.all === true && (cp.error || cp.part)) throw new Refusal(400, "part_invalid");
        if (body.all !== true) {
          if (cp.error) throw new Refusal(400, cp.error);
          const r = V2.statusPatchV2(vs, { letter, part: cp.part || null, ...pick }, now);
          settle(r, !r.error && !r.patch);
          return r.patch ? { changes: changed(r.patch, words) } : { changes: [], already: true };
        }
        // Set all (Juan, 23 Nov 2026): one word on every part of every live version in one request, instead of eight
        // taps a card. A version that cannot take the word (no link for a review word, on trial, decided) is skipped
        // and named; the rest are set. v2 cards only: a v1 version has one status of its own already.
        const changes: Change[] = [], skipped: string[] = [];
        for (const x of vs) {
          if (["dropped", "winner", "lost", "on trial"].includes(String(x.status))) continue;
          const r = V2.statusPatchV2(vs, { letter: x.letter, part: null, ...pick }, now);
          if (r.error === "status_invalid") throw new Refusal(400, r.error);
          if (r.error) skipped.push(String(x.letter));
          else if (r.patch) changes.push({ id: x.id, letter: x.letter, from: x.status, patch: r.patch, ...words } as Change);
        }
        return { changes, extra: skipped.length ? { skipped } : {}, already: !changes.length && !skipped.length };
      }
      if (action === "version_fields_set") {
        // V3: a version's own thumbnail and caption. Needs F2's columns (migration 20261102200000) and the V3 switch.
        if (!on!.v2) throw new Refusal(403, "fields_off");
        if (!fieldsAvailable(vs)) throw new Refusal(503, "fields_unavailable");
        const r = (v2 ? V2.fieldsPatchV2(vs, { letter, thumbnail_url: body.thumbnail_url, caption: body.caption, cta: body.cta, cardLetter })
          : versionFieldsPatch(vs, { letter, thumbnail_url: body.thumbnail_url, caption: body.caption, mainLink: link })) as V2Result;
        settle(r, !r.error && !r.patch, ["version_is_card"]);
        return { changes: r.patch ? changed(r.patch) : [], extra: { restarted: !!r.restarted }, already: !r.patch };
      }
      if (action === "version_link_set") {
        let r = linkPatch(vs, letter, body.link, link) as V2Result;
        // v2: the same checks (the link, attach first), then only the video part restarts, and an On-trial version stays
        // editable (16.1).
        if (v2 && (!r.error || (r.error === "version_on_trial" && v?.status === "on trial"))) {
          const c = cleanLink(body.link);
          r = c.error ? { error: c.error } : V2.linkPatchV2(vs, letter, c.link || "", { cardLetter });
        }
        settle(r, !r.error && !r.patch, ["attach_first"]);
        return { changes: r.patch ? changed(r.patch) : [], extra: { restarted: !!r.restarted }, already: !r.patch };
      }
      if (action === "version_drop" || action === "version_restore") {
        const r = (v2 ? dropPatchV2(vs, letter, action === "version_restore", cardLetter) : dropPatch(vs, letter, action === "version_restore", link)) as V2Result;
        settle(r, false, ["attach_first", "version_is_card"]);
        const kept = v2 && r.patch && action === "version_drop" ? V2.keepDroppedPatches(vs, letter, { card: v2Card(card), cardLetter }) as unknown as Change[] : [];
        return { changes: r.patch ? [...changed(r.patch), ...kept] : [], already: !r.patch };
      }
      if (action === "version_new_cut") {
        const r = (v2 ? V2.newCutPatchV2(vs, letter, clean(body.part, 12).toLowerCase() || "video", { cardLetter }) : newCutPatch(vs, letter)) as V2Result;
        if (r.error) throw new Refusal(400, r.error);
        return { changes: r.patch ? changed(r.patch) : [], already: !r.patch };
      }
      if (action === "trial_start") {
        // The trial starts by itself once the card is Posted (above); asked for before that, it is refused.
        if (clean(card.video_status, 40) !== "Posted") throw new Refusal(409, "trial_starts_when_posted");
        if (!vs.some((x) => x.status === "on trial")) throw new Refusal(400, trialPatches(vs, Date.now()).error || "nothing_approved");
        return { changes: [] };
      }
      if (action === "winner_set") {
        const r = winnerPatches(vs, letter, link, { nowMs: Date.now(), cardStatus: card.video_status }) as V2Result;
        settle(r, false, ["attach_first"]);
        return { changes: r.patches as Change[] };
      }
      if (action === "winner_undo") {
        const r = undoWinnerPatches(vs, link, { cardStatus: card.video_status }) as V2Result;
        settle(r, false, ["attach_first"]);
        return { changes: r.patches as Change[] };
      }
      return { changes: [] };
    };

    /* Two people on one version at the same moment (21 Dec 2026): the later write finds the row moved, and the press used to be
       refused and lost although the two touched different parts. On a v2 card it is worked out again from the versions as
       they are now and goes through when all it writes over still reads as the presser saw it, and nothing they asked for
       is left out (v2.mjs sameGround); otherwise it is refused as before, and nothing is written. */
    let base = versions, todo = plan(base);
    const wanted = todo.changes;
    for (let again = v2 ? 2 : 0; todo.changes.length; again--) {
      try { await applyChanges(supabase, base, todo.changes, now); break; }
      catch (e) {
        if (!again || !(e instanceof Refusal) || e.code !== "conflict") throw e;
        const seen = await readVersions(supabase, client, postId, sw, on, card);
        // A rule that refuses it now did not refuse it on what they saw: somebody else moved it, they did nothing wrong.
        let next: ReturnType<typeof plan> | null = null;
        try { next = plan(seen); } catch (_no) { /* said below */ }
        if (!next || !((next.already && body.all !== true) || (V2.sameGround(versions, seen, next.changes, { change: kind === "change", approve: kind === "approve" || kind === "approve_all", asked: wanted }) as unknown as boolean))) {
          throw new Refusal(409, byClient ? "version_moved" : "conflict");
        }
        base = seen;
        todo = next;
      }
    }
    const changes = todo.changes;
    if (todo.already) {
      outcome = "already";
      return json({ ok: true, already: true, changed: [], ...(todo.extra || {}), ...answer(base) });
    }
    // The thumbnail of the card's own version was set to N/A, or has a word again: the card's column says which (v2.mjs
    // skipUnusedThumbnail). Before the history line, so a press that stopped here is done in full when it is sent again.
    if (v2 && (action === "version_status_set" || action === "answer")) {
      const at = clean(card.graphic_status, 40) || "In Progress", mine = changes.find((c) => c.letter === cardLetter), was = base.find((x) => x.letter === cardLetter);
      const none = body.all !== true && cp.part === "thumbnail" && clean(body.status, 40) === Route.NOT_USED && action === "version_status_set";
      const next = mine && was ? { ...was, ...mine.patch } as Version : null;
      const back = !none && at === Route.NOT_USED && !!next && (cp.part === "thumbnail" || JSON.stringify(V2.partRecord(next, "thumbnail")) !== JSON.stringify(V2.partRecord(was, "thumbnail")));
      const after = next ? base.map((x) => (x === was ? next : x)) : base;
      const to = none ? Route.NOT_USED : back ? Route.computedFor(after, sw, "graphic", currentOf(after, card, cardLetter, link)) as string | null : null;
      if (to && to !== at) {
        const said = none ? "The thumbnail is N/A: this post has none" : "The thumbnail is used again: " + to;
        if (!(await followVersions(supabase, client, postId, "graphic", at, to, said))) throw new Refusal(409, "conflict");
        card.graphic_status = to;
      }
    }
    // Read back what the page should now show, while the card's winner and the ledger are written. The ledger still
    // waits for the card's winner, so a refused winner write leaves no ledger line, as before.
    const picks = action === "winner_set" || action === "winner_undo";
    if (picks) sw.winner_letter = action === "winner_set" ? letter : null;
    const afterP = begun(readVersions(supabase, client, postId, sw, on, card));
    if (picks) {
      const { error } = await supabase.from("trial_reel_cards").update({ winner_letter: sw.winner_letter, updated_at: now, updated_by: principal.actor })
        .eq("client", client).eq("post_id", postId);
      if (error) throw new Refusal(500, "write_failed");
    }
    const ledger = async () => {
      let rows = (action === "version_status_set" ? statusLedgerRows(client, postId, changes, principal!, now)
        : ledgerRows(client, postId, action === "version_drop" ? changes.filter((c) => c.patch.status === "dropped") : changes, principal!, now, action === "answer" ? kind : action)) as JsonMap[];
      const add = (more: (row: JsonMap, i: number) => JsonMap) => { rows = rows.map((row, i) => ({ ...row, payload: { ...((row.payload as JsonMap) || {}), ...more(row, i) } })); };
      // The trial bot's new cut (higgsfield-mcp trialreels.mjs, a replace after a change was asked) says so in the line.
      if (action === "version_new_cut" && clean(body.by, 20) === "trial_bot") {
        add((row) => ({ by: "trial_bot", note: `Version ${(row.payload as JsonMap)?.letter || letter} new cut by the trial bot` }));
      }
      // v2: each row names its part, and a move past Kasper by anyone else says so (Kasper's history, plan step 1b).
      if (v2 && (action === "answer" || action === "version_status_set")) {
        const person = await personP!, kasper = !!person && (V2.kasperMemberIds(flags.kasper) as unknown as string[]).includes(person.id);
        add((_row, i) => ({ ...(body.edited_to !== undefined ? { edited: true } : {}), ...(V2.ledgerPayloadV2(base.find((x) => x.id === changes[i]?.id), changes[i],
          { part: cp.part || null, role: principal!.role, stage: action === "answer" ? stage : "", kasper }) as unknown as JsonMap) }));
      }
      await say(rows);
    };
    const [after] = await Promise.all([afterP, ledger()]);
    outcome = "ok";
    if (changes.length || picks) announce(client, postId);
    return json({ ok: true, changed: changes.map((c) => c.letter), ...(todo.extra || {}), ...answer(after) });
  } catch (e) {
    if (e instanceof Refusal) {
      /* Two copies of one press on their way at once: the second finds the first's work half visible and is refused by some rule.
         If the first has landed, the press did what it asked, and that is the answer. A moment later once more: the
         history line comes last. */
      if (press.id && principal && on && action !== "read" && action !== "list" && (e.status === 400 || e.status === 409)) {
        try {
          for (const wait of [0, 250]) {
            if (wait) await new Promise((res) => setTimeout(res, wait));
            if (await landedMeanwhile()) return await alreadyNow();
          }
        } catch (_e) { /* the refusal stands */ }
      }
      outcome = "refused:" + e.code;
      return json({ ok: false, error: e.code, ...(e.extra || {}) }, e.status);
    }
    const auth = browserWriteAuthResponse(e);
    if (auth) {
      outcome = "denied:" + auth.code;
      return json({ ok: false, error: auth.code }, auth.status);
    }
    outcome = "error";
    return json({ ok: false, error: "request_failed" }, 500);
  } finally {
    if (routeAfter && on) keepRunning(reconcileCard(supabase, client, routeAfter, on, action === "unschedule" && outcome === "ok" ? action : ""));
    console.log(JSON.stringify({ fn: FN, action, client, post_id: postId, who: principal ? principal.role : null, outcome, ms: Date.now() - started }));
  }
}));
