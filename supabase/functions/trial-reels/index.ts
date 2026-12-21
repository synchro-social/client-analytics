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
type V2Result = { error?: string; patch?: JsonMap | null; patches?: Change[]; restarted?: unknown; updates?: Change[];
  rules?: string; card_letter?: string | null; parts?: JsonMap; [k: string]: unknown };
const V2 = V2mod as unknown as Record<string, (...args: unknown[]) => V2Result>;
const V2_LETTERS = (V2mod as unknown as { V2_LETTERS: string[] }).V2_LETTERS;
// deno-lint-ignore no-explicit-any
const Route = RouteMod as any;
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
  listManyPlan,
  likeExact,
  linkPatch,
  probeHostAllowed,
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
async function cardHash(postId: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(postId));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 12);
}
function announce(_client: string, postId: string): void {
  const url = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key || !postId) return;
  const sent = cardHash(postId).then((h) => fetch(url.replace(/\/$/, "") + "/realtime/v1/api/broadcast", {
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

async function readFlag(supabase: SupabaseClient): Promise<unknown> {
  const { data, error } = await supabase.from("syncview_runtime_flags").select("value").eq("key", FLAG_KEY).maybeSingle();
  if (error) throw new Refusal(503, "switch_unreadable");
  return data && (data as JsonMap).value;
}

/* V3's switch (trial_versions_v2): the new field writes go only to a listed client, so a page from before cannot write
   fields a newer page would then show differently. Read only by the actions that need it. */
const FIELDS_FLAG_KEY = "trial_versions_v2";
async function assertFieldsOn(supabase: SupabaseClient, client: string): Promise<void> {
  const { data, error } = await supabase.from("syncview_runtime_flags").select("value").eq("key", FIELDS_FLAG_KEY).maybeSingle();
  if (error) throw new Refusal(503, "switch_unreadable");
  if (!flagAllows(data && (data as JsonMap).value, client)) throw new Refusal(403, "fields_off");
}

async function assertSwitchOn(supabase: SupabaseClient, client: string): Promise<void> {
  if (!flagAllows(await readFlag(supabase), client)) throw new Refusal(403, "not_enabled");
}

/* SPEED (2026-12-21): what a list needs of its cards, read together. Each card used to ask for its own versions, card row,
   link and switches, about seven questions a card: Kasper's queue reads every client's cards on every opening, and waited
   about two seconds on it. Now the four switches are one read, every card's versions and card rows are two, and the links
   one more, however many cards there are. The answers are the ones each card got before. */
type ListFlags = { read: boolean; pages: unknown; v2: unknown; start: unknown; review: unknown };
async function readListFlags(supabase: SupabaseClient): Promise<ListFlags> {
  const { data, error } = await supabase.from("syncview_runtime_flags").select("key,value")
    .in("key", [FLAG_KEY, FIELDS_FLAG_KEY, START_FLAG_KEY, REVIEW_FLAG_KEY]);
  const of = (key: string) => ((data || []) as JsonMap[]).find((r) => r.key === key)?.value;
  // Unreadable: the caller refuses on the page switch, and the other three read as off, as each did on its own.
  return error ? { read: false, pages: null, v2: null, start: null, review: null }
    : { read: true, pages: of(FLAG_KEY), v2: of(FIELDS_FLAG_KEY), start: of(START_FLAG_KEY), review: of(REVIEW_FLAG_KEY) };
}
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
type Listed = { versions: Version[]; card: JsonMap; link: string };
// A card's client, case aside (the studio may spell it otherwise; readVersionRows asks with ILIKE), and its id.
const listedKey = (client: unknown, postId: unknown) => clean(client, 80).toLowerCase() + "|" + clean(postId, 120);
/* rows: switch rows of any number of clients. A card whose row is gone is left out, as before; a read that failed refuses
   the whole list (the page keeps what it holds and asks again), so a card never looks like an ordinary one by accident. */
async function readListed(supabase: SupabaseClient, rows: JsonMap[], flags: ListFlags): Promise<Map<string, Listed>> {
  const ids = rows.map((r) => clean(r.post_id, 120));
  const [versionRows, cardRows] = await Promise.all([
    readIn(supabase, "studio_trial_versions", "*", "post_id", ids, "versions_unreadable"),
    readIn(supabase, "calendar_posts", CARD_COLUMNS, "id", ids, "card_unreadable"),
  ]);
  const cards = new Map(cardRows.map((c) => [listedKey(c.client, c.id), c]));
  const wanted = rows.map((sw) => cards.get(listedKey(sw.client, sw.post_id))).filter(Boolean) as JsonMap[];
  const fileUrls = new Map((await readIn(supabase, "deliverables", "id,file_url", "id", wanted.map((c) => clean(c.video_deliverable_id, 80)), "deliverable_unreadable"))
    .map((d) => [String(d.id), clean(d.file_url, 2048)]));
  const versionsOf = new Map<string, Version[]>();
  for (const v of versionRows as Version[]) {
    const key = listedKey(v.client, v.post_id), list = versionsOf.get(key);
    if (list) list.push(v); else versionsOf.set(key, [v]);
  }
  const out = new Map<string, Listed>();
  for (const sw of rows) {
    const key = listedKey(sw.client, sw.post_id), card = cards.get(key);
    if (!card) continue;
    const mine = versionRowsOf(versionsOf.get(key) || [], flagAllows(flags.review, clean(sw.client, 80)), sw.card_letter);
    out.set(key, { versions: settleWinner(mine, sw.winner_letter) as Version[], card,
      link: fileUrls.get(clean(card.video_deliverable_id, 80)) || clean(card.asset_url, 2048) });
  }
  return out;
}

/* Every card of one client whose switch is on (rows: its trial_reel_cards rows with enabled = true), as the list
   answers it, from what readListed read. The writes a read may make (the rules, the link's copy, the start) still go one
   card at a time, side by side. */
async function listCards(supabase: SupabaseClient, client: string, rows: JsonMap[], who: Principal, flags: ListFlags, read: Map<string, Listed>, readonly = false): Promise<JsonMap> {
  const flagOn = Promise.resolve(flagAllows(flags.v2, client));
  const start = flagAllows(flags.start, client), startOn = Promise.resolve(start);
  const listed = await Promise.all(rows.map(async (sw) => {
    const id = clean(sw.post_id, 120);
    const got = read.get(listedKey(sw.client, id));
    if (!got) return null;
    const { versions: first, card, link } = got;
    // A readonly list (Production's, plan 3.5, round 9 M5) writes nothing at all: no decision, heal or start.
    if (readonly) return [id, { enabled: true, winner_letter: sw.winner_letter || null, ...shapeFor(first, { client: who.kind === "client", link, card, sw, startOn: start }) }] as const;
    const now = await decideIfDue(supabase, client, id, sw, first, card, link, flagOn);
    if (who.kind === "staff" && !V2.swapPending(sw)) await healMain(supabase, client, id, now, link, who, isV2(sw) ? clean(sw.card_letter, 1) || "A" : null);
    // The Posted auto-start is the v1 rule (3.4): a v2 trial starts only by Start trial or the morning rule (step 4).
    const { versions, winner } = isV2(sw) ? { versions: await startIfMorning(supabase, client, id, now, card, sw, link, startOn), winner: sw.winner_letter }
      : await startIfPosted(supabase, client, id, now, card, who, sw.winner_letter, link);
    return [id, { enabled: true, winner_letter: winner || null,
      ...shapeFor(versions, { client: who.kind === "client", link, card, sw, startOn: start }) }] as const;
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
  const flagsP = begun(readListFlags(supabase));
  const principal = await principalFor(supabase, req, first, LIST_MANY_ACTION);
  if (principal.kind !== "staff") throw new Refusal(403, "staff_only");
  if (!staffAllows(principal.role, LIST_MANY_ACTION)) throw new Refusal(403, "role_not_allowed");
  const everyP = all ? begun(readSwitchRows(supabase, null)) : null;
  const flags = await flagsP;
  if (!flags.read) throw new Refusal(503, "switch_unreadable");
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
    if (!readonly) routeLater(supabase, slug, Object.keys(cards).filter((id) => (cards[id] as JsonMap).rules === "v2"));
  }
  return json(all ? { ok: true, all: true, clients } : { ok: true, clients });
}

/* Staff key, or a client review token, through the shared auth. A client link with no token at all is let through
   for read and answer only (owner, Q5), and only because the switch check below names its client. */
const REVISION_CHECKED = ["answer", "version_status_set", "version_fields_set", "version_link_set"];
async function principalFor(supabase: SupabaseClient, req: Request, client: string, action: string): Promise<Principal> {
  try {
    return await authorizeBrowserWrite(supabase, req, client, FN) as Principal;
  } catch (e) {
    if (e instanceof BrowserWriteAuthError && e.code === "credentials_required" && CLIENT_ACTIONS.includes(action)) {
      return { kind: "client", actor: "client:" + client, role: "client", source: FN };
    }
    throw e;
  }
}

const CARD_COLUMNS = "id,client,video_status,video_status_at,graphic_status,caption_status,asset_url,video_deliverable_id,graphic_deliverable_id,thumbnail_url,caption,cta,scheduled_date";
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

// The card's version rows as stored, one per letter (readVersions settles them against the card's winner).
async function readVersionRows(supabase: SupabaseClient, client: string, postId: string): Promise<Version[]> {
  // The card's own letter is asked beside the other two reads, not after them: it is only used when clients do not review
  // trials, but waiting to find that out cost every write one more database round trip (the speed check in the Deno test).
  const [{ data, error }, reviewOn, { data: cardRow }] = await Promise.all([
    supabase.from("studio_trial_versions").select("*").eq("post_id", postId).ilike("client", likeExact(client)),
    clientsReviewTrials(supabase, client),
    supabase.from("trial_reel_cards").select("card_letter").eq("post_id", postId).ilike("client", likeExact(client)).maybeSingle()]);
  if (error) throw new Refusal(503, "versions_unreadable");
  return versionRowsOf((data || []) as Version[], reviewOn, cardRow && (cardRow as JsonMap).card_letter);
}
function versionRowsOf(data: Version[], reviewOn: boolean, cardLetter: unknown): Version[] {
  const rows = oneRowPerLetter(data.filter((v) => LETTERS.includes(String(v.letter)))) as Version[];
  if (reviewOn) return rows;
  // Clients do not review trials: the card's own version keeps its route, every other version skips the client step.
  return (V2mod as unknown as { skipClientStep: (v: Version[], c: string) => Version[] }).skipClientStep(rows, clean(cardLetter, 1) || "A");
}
/* Switch trial_clients_review (Sidney, 8 Dec 2026): ON lets clients review trial versions as before. Absent or off, they
   do not: trial versions never wait on Client Approval. */
const REVIEW_FLAG_KEY = "trial_clients_review";
async function clientsReviewTrials(supabase: SupabaseClient, client: string): Promise<boolean> {
  const { data, error } = await supabase.from("syncview_runtime_flags").select("value").eq("key", REVIEW_FLAG_KEY).maybeSingle();
  return !error && flagAllows(data && (data as JsonMap).value, client);
}
// Seen through the card's own winner letter (settleWinner): a winner the studio writes on a row is never read.
async function readVersions(supabase: SupabaseClient, client: string, postId: string, winnerLetter: unknown): Promise<Version[]> {
  return settleWinner(await readVersionRows(supabase, client, postId), winnerLetter) as Version[];
}

/* Posted starts the trial (logic.mjs autoTrialPatches): on any request that reads a card whose video is Posted and
   whose approved versions are not on trial yet, they go on trial here, with a trial_start ledger row and the broadcast.
   Answers the versions as they now are. A refused write leaves them as read (the next request tries again). */
// Answers the versions as they now are, and the card's winner (one picked at Posted when only one version was left).
async function startIfPosted(supabase: SupabaseClient, client: string, postId: string, versions: Version[], card: JsonMap,
  who: Principal, winnerLetter: unknown, link?: string): Promise<{ versions: Version[]; winner: unknown }> {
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
  return { versions: await readVersions(supabase, client, postId, winner), winner };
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
function shapeFor(versions: Version[], o: { client: boolean; link: string; card: JsonMap; sw: JsonMap | null | undefined; startOn?: boolean }): JsonMap {
  if (!isV2(o.sw)) return { ...(readShape(versions, { client: o.client, mainLink: o.link, cardStatus: o.card.video_status, card: o.card }) as JsonMap), trial_only: o.sw?.trial_only === true };
  const base = readShape(versions, { client: o.client, mainLink: o.link, cardStatus: null, card: o.card });
  const cardLetter = clean(o.sw!.card_letter, 1) || null;
  const out = V2.readShapeV2(base, versions, { client: o.client, cardLetter, card: v2Card(o.card), mainLink: o.link }) as JsonMap;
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
    out.start_on = o.startOn === true;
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
/* What each version's parts are now, as the server reads them (v2.mjs currentValues): the gate reads approvals against
   it, as readShapeV2 does. */
function currentOf(versions: Version[], card: JsonMap, cardLetter: string | null, link: string): JsonMap {
  return Object.fromEntries(versions.map((v) => [v.letter, V2.currentValues(v, versions, { card: v2Card(card), cardLetter: cardLetter || "A", mainLink: link })]));
}
/* Step 2: is the v2 switch (trial_versions_v2) on for this client? Read once per request. */
async function v2FlagOn(supabase: SupabaseClient, client: string): Promise<boolean> {
  const { data, error } = await supabase.from("syncview_runtime_flags").select("value").eq("key", FIELDS_FLAG_KEY).maybeSingle();
  return !error && flagAllows(data && (data as JsonMap).value, client);
}
/* Step 4's own sub-switch (plan 16.5): Start trial and the morning rule run only for a client trial_versions_v2_start
   lists, until step 5 (the winner) merges. Off, a v2 trial is scheduled but never started. */
const START_FLAG_KEY = "trial_versions_v2_start";
async function v2StartOn(supabase: SupabaseClient, client: string): Promise<boolean> {
  const { data, error } = await supabase.from("syncview_runtime_flags").select("value").eq("key", START_FLAG_KEY).maybeSingle();
  return !error && flagAllows(data && (data as JsonMap).value, client);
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
  link: string, startOn: Promise<boolean>): Promise<Version[]> {
  if (sw.winner_letter || sw.trial_closed_at || sw.enabled !== true) return versions;
  // Every write made inside a read is skipped while a swap is pending (16.3, round 7 M5).
  if (V2.swapPending(sw)) return versions;
  if (versions.some((v) => v.status === "on trial" || v.status === "winner")) return versions;
  if (!V2.morningDue({ scheduledAt: sw.scheduled_at, scheduledDate: card.scheduled_date, cardStatus: card.video_status, nowMs: Date.now() })) return versions;
  if (!(await startOn)) return versions;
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
  return await readVersions(supabase, client, postId, sw.winner_letter);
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

/*
 * Step 2 (plan 2.2, Q-P): a card's rules are decided once, on its first read under the v2 switch, from its state at that
 * moment (v2.mjs decideRules), and written with the conversion's parts in one transaction (trial_rules_decide, only if
 * null, nothing if a version moved since this read). Skipped while a swap is pending (16.3), before the migration is
 * applied (the switch row has no rules column yet: the card stays as today), and on a readonly read. Answers the
 * versions as they now are. A failure leaves the card undecided; the next read tries again.
 */
async function decideIfDue(supabase: SupabaseClient, client: string, postId: string, sw: JsonMap, versions: Version[], card: JsonMap,
  link: string, flagOn: Promise<boolean>): Promise<Version[]> {
  if (!sw || sw.enabled !== true || !Object.prototype.hasOwnProperty.call(sw, "rules") || sw.rules != null) return versions;
  const rec = sw.swap_record as JsonMap | null;
  if (rec && rec.state === "pending") return versions;
  if (!(await flagOn)) return versions;
  const d = V2.decideRules(versions, { cardStatus: card.video_status, mainLink: link, now: new Date().toISOString() });
  const seen = Object.fromEntries(versions.map((v) => [v.id, v.updated_at]));
  const { data, error } = await supabase.rpc("trial_rules_decide", { p_client: client, p_post_id: postId, p_rules: d.rules,
    p_card_letter: d.card_letter, p_parts: d.parts || {}, p_seen: seen });
  if (error) { console.warn(JSON.stringify({ fn: FN, rules: "not_decided", post_id: postId, code: (error as { code?: string }).code || null })); return versions; }
  if (!data) return versions;
  if (data === d.rules) { sw.rules = d.rules; sw.card_letter = d.card_letter; }
  else { const fresh = await readSwitch(supabase, client, postId); if (fresh) Object.assign(sw, { rules: fresh.rules, card_letter: fresh.card_letter }); }
  return Object.keys(d.parts || {}).length ? await readVersions(supabase, client, postId, sw.winner_letter) : versions;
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
function startPartsFor(v2: boolean, first: boolean, card: JsonMap, link: string): JsonMap | null {
  if (!v2) return null;
  const c = v2Card(card);
  const current = { video: clean(link, 2048), thumbnail: clean(c.thumbnail_url, 2048), caption: String(c.caption || "") + "|" + String(c.cta || "") };
  return V2.startParts({ first, card, current }) as unknown as JsonMap;
}
async function insertVersion(supabase: SupabaseClient, client: string, card: JsonMap, postId: string, letter: string, link: string, principal: Principal, now: string, parts: JsonMap | null = null): Promise<{ ledger: Promise<void> }> {
  if (postId.length > 80) throw new Refusal(400, "post_id_too_long");
  const { error } = await supabase.from("studio_trial_versions").insert({
    id: crypto.randomUUID(), client, batch: postId, video: "card", letter, post_id: postId,
    deliverable_id: deliverableUuid(card.video_deliverable_id), frame_url: link, status: "waiting", revision: 0,
    member: clean(principal.actor, 80) || "syncview", created_at: now, updated_at: now,
    ...(parts ? { parts } : {}),
  });
  // Two staff adding at once reach the same letter: the table's unique key refuses the second.
  if (error) throw (error as { code?: string }).code === "23505" ? new Refusal(409, "conflict") : new Refusal(500, "write_failed");
  const ledger = (async () => {
    const { error } = await supabase.from("calendar_post_events").insert(ledgerRows(client, postId, [{ id: "", letter, from: "", patch: { status: "waiting" } }], principal, now, "version_add"));
    if (error) console.warn(JSON.stringify({ fn: FN, ledger: "insert_failed", post_id: postId }));
  })();
  return { ledger };
}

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
    // No http_status: the check could not look (a private Frame.io project redirects to its sign-in host, which is not
    // opened). Production paints that "Not checked", not "Unavailable".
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
  // The rows are different rows, so their writes go out together; the first one (in order) that did not land decides
  // the answer, as when they went one by one.
  const results = await Promise.all(changes.map(async (c) => {
    const before = versions.find((v) => v.id === c.id);
    let q = supabase.from("studio_trial_versions").update({ ...c.patch, updated_at: now }).eq("id", c.id);
    if (before && before.updated_at) q = q.eq("updated_at", before.updated_at as string);
    const { data, error } = await q.select("id");
    return { error: !!error, landed: !error && Array.isArray(data) && data.length === 1 };
  }));
  const failed = results.find((r) => !r.landed);
  if (!failed) return;
  await undoWritten(supabase, versions, changes.filter((_c, i) => results[i].landed), now);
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
 */
const ROUTE_PASSES = 3;
async function reconcileCard(supabase: SupabaseClient, client: string, postId: string, own = false): Promise<void> {
  for (let pass = 0; pass < ROUTE_PASSES; pass++) {
    let pushed = false;
    try { pushed = await reconcileOnce(supabase, client, postId, own); }
    catch (e) { console.warn(JSON.stringify({ fn: FN, route: "failed", post_id: postId, code: e instanceof Refusal ? e.code : "error" })); break; }
    if (!pushed) break;
  }
  await captionFollowsVideo(supabase, client, postId, own);
}
/*
 * The caption follows the video (Sidney, 23 Nov 2026): the caption has no work item, so the placement push above never
 * moved it, and a card went Scheduled and Posted on its video and thumbnail with the caption left at Approved. After
 * every reconcile the caption takes the video's placement (Scheduled, Posted), through route.mjs captionFollows. A v2
 * card only, and only when the card has a schedule or a winner (or this is a pick or Clear's own reconcile, which can
 * also undo it). Best effort: a failure is logged and never shown to the caller; the next reconcile tries again.
 */
/* The only write this function makes to the card row itself: the caption's status, on its current value (a conditional write). */
async function writeCaptionStatus(supabase: SupabaseClient, client: string, postId: string, current: unknown, to: string): Promise<{ data: unknown; error: unknown }> {
  let q = supabase.from("calendar_posts").update({ caption_status: to }).eq("client", client).eq("id", postId);
  q = current == null ? q.is("caption_status", null) : q.eq("caption_status", current as string);
  return await q.select("id");
}
async function captionFollowsVideo(supabase: SupabaseClient, client: string, postId: string, own: boolean): Promise<void> {
  try {
    const sw = await readSwitch(supabase, client, postId);
    if (!sw || !isV2(sw)) return;
    const card = await readCard(supabase, client, postId);
    const versions = await readVersions(supabase, client, postId, sw.winner_letter);
    const live = Route.inScope(sw, versions) || Route.mirrorsOne(sw, versions);
    // Nothing scheduled or won: only a caption this left at Scheduled is taken back (Unschedule), and a live trial card's
    // caption takes the versions' least-advanced caption word, as its video and thumbnail do.
    if (!own && !live && !sw.scheduled_at && !clean(sw.winner_letter, 1) && clean(card.caption_status, 40) !== "Scheduled") return;
    const link = await mainLink(supabase, card);
    const cur = currentOf(versions, card, clean(sw.card_letter, 1) || "A", link);
    const video = Route.computedFor(versions, sw, "video", cur);
    // A card with ONE live version, not scheduled and not won, is not placed: its video column is only the version's own
    // word (or a leftover Scheduled), so the caption must not follow it up to Scheduled (Dec 2026 pass 3: trial off then
    // on flipped Caption to Scheduled). It takes the version's word instead, taking back a Scheduled or Posted left behind.
    const plain = !Route.inScope(sw, versions) && !sw.scheduled_at && !clean(sw.winner_letter, 1) && Route.mirrorsOne(sw, versions);
    // The caption only follows the video up to Scheduled or Posted while the card really is placed: scheduled, on trial
    // or won. Otherwise a leftover Scheduled video column (from an earlier trial) must never lift the caption, and a
    // caption this left at Scheduled is taken back to the versions' word (live pass 4: trial off then on, End the trial).
    const placed = !!sw.scheduled_at || !!clean(sw.winner_letter, 1) || versions.some((v) => v.status === "on trial");
    let to = plain || !placed ? null : Route.captionFollows(video, clean(card.caption_status, 40));
    if (!to && !placed && clean(card.caption_status, 40) === "Scheduled") {
      const w = clean(Route.computedFor(versions, sw, "caption", cur), 40);
      if (w && w !== "Scheduled" && w !== "Posted") to = w;
    }
    if (!to && live) to = Route.captionPlacement(Route.computedFor(versions, sw, "caption", cur), clean(card.caption_status, 40), { takeBack: plain });
    // Clear winner: the caption the pick had moved up to Posted comes back with the video (only when the last thing to
    // touch the caption was this function's own move to Posted, never a Posted a person set).
    if (!to && own && !sw.scheduled_at && !clean(sw.winner_letter, 1) && clean(card.caption_status, 40) === "Posted") {
      const { data: last } = await supabase.from("calendar_post_events").select("action,to_status,from_status").eq("client", client).eq("post_id", postId)
        .eq("component", "caption").order("ts", { ascending: false }).limit(1);
      const ev = Array.isArray(last) ? last[0] as JsonMap | undefined : undefined;
      if (ev && ev.action === "trial_caption_follows" && ev.to_status === "Posted") {
        const w = clean(Route.computedFor(versions, sw, "caption", cur), 40);
        const back = w && w !== "Scheduled" && w !== "Posted" ? w : clean(ev.from_status, 40);
        if (back && back !== "Posted") to = back;
      }
    }
    if (!to) return;
    const now = new Date().toISOString();
    const { data, error } = await writeCaptionStatus(supabase, client, postId, card.caption_status, to) as { data: unknown; error: unknown };
    if (error || !Array.isArray(data) || !data.length) {
      if (error) console.warn(JSON.stringify({ fn: FN, caption: "follow_failed", post_id: postId }));
      return;
    }
    const { error: le } = await supabase.from("calendar_post_events").insert({ client, post_id: postId, ts: now, actor: SYSTEM.actor, role: SYSTEM.role,
      action: "trial_caption_follows", component: "caption", from_status: clean(card.caption_status, 40) || null, to_status: to, source: FN,
      payload: { words: "The caption follows the trial versions to " + to } });
    if (le) console.warn(JSON.stringify({ fn: FN, ledger: "insert_failed", post_id: postId }));
    announce(client, postId);
  } catch (_e) {
    console.warn(JSON.stringify({ fn: FN, caption: "follow_error", post_id: postId }));
  }
}
/*
 * After "End the trial" (live pass 4, Dec 2026): the card is an ordinary card again, but its video, thumbnail and caption
 * still read Scheduled from the trial. They go back to the words of the card's own version (the one the card keeps), so
 * the team and the client read what the version says. Best effort, never shown to the caller; a push the gateway
 * refuses is logged and left (the card keeps its column, as before).
 */
async function settleAfterEnd(supabase: SupabaseClient, client: string, postId: string): Promise<void> {
  try {
    const sw = await readSwitch(supabase, client, postId);
    if (!sw || !isV2(sw) || !sw.trial_closed_at) return;
    const versions = await readVersions(supabase, client, postId, sw.winner_letter);
    const keep = clean(sw.card_letter, 1) || "A";
    const v = versions.find((x) => x.letter === keep);
    if (!v) return;
    const { data: cardRow } = await supabase.from("calendar_posts").select("id,video_status,graphic_status,caption_status,video_deliverable_id,graphic_deliverable_id").eq("client", client).eq("id", postId).maybeSingle();
    if (!cardRow) return;
    const card = cardRow as JsonMap;
    const wordOf = (part: string) => clean(((V2 as unknown) as { partWord: (...a: unknown[]) => string }).partWord(v, part, versions, { cardLetter: keep }), 40);
    for (const [component, key] of Route.COMPONENTS as [string, string][]) {
      const id = clean(card[key], 80);
      const word = wordOf(component === "graphic" ? "thumbnail" : "video");
      if (!id || !word || word === "Scheduled" || word === "Posted") continue;
      const { data: item } = await supabase.from("deliverables").select("id,status,updated_at,file_url").eq("id", id).maybeSingle();
      if (!item || Route.slugToCal((item as JsonMap).status) === word) continue;
      const res = await pushPlacement(id, word, item as JsonMap, Route.requestIdFor(postId, component, nonce()));
      if (!res.ok) console.warn(JSON.stringify({ fn: FN, route: "end_settle_refused", post_id: postId, component, code: res.error }));
    }
    const cap = wordOf("caption"), cur = clean(card.caption_status, 40);
    if (cap && cap !== "Scheduled" && cap !== "Posted" && cur !== cap && (cur === "Scheduled" || cur === "Posted")) {
      await writeCaptionStatus(supabase, client, postId, card.caption_status, cap);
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
 * The exactly-one mapping (2.2): that version's "Fixed / New cut ready", logged with the receipt id; refused when a
 * "marked fixed" row for that receipt already exists, so an old drag can never map a later send-back (round 19 L3).
 * True when the version is now fixed (or was by this receipt already); false when it could not be written.
 */
async function markFixed(supabase: SupabaseClient, client: string, postId: string, versions: Version[], sw: JsonMap, map: { letter: string; part: string },
  receipt: { id: number; actor?: unknown }): Promise<boolean> {
  const { data: seen, error: seenError } = await supabase.from("calendar_post_events").select("id").eq("client", client).eq("post_id", postId)
    .eq("action", "trial_marked_fixed").eq("payload->>receipt_id", String(receipt.id)).limit(1);
  if (seenError) return false;
  if (Array.isArray(seen) && seen.length) return true;
  const r = V2.newCutPatchV2(versions, map.letter, map.part, { cardLetter: clean(sw.card_letter, 1) || "A" });
  if (r.error || !r.patch) return true;
  const v = versions.find((x) => x.letter === map.letter)!;
  const now = new Date().toISOString();
  try { await applyChanges(supabase, versions, [{ id: v.id, letter: map.letter, from: v.status, patch: r.patch as JsonMap }], now); }
  catch (_e) { return false; }
  const { error } = await supabase.from("calendar_post_events").insert({ client, post_id: postId, ts: now, actor: clean(receipt.actor, 80) || "production",
    role: "system", action: "trial_marked_fixed", component: map.part === "thumbnail" ? "graphic" : "video", source: FN,
    payload: { letter: map.letter, part: map.part, receipt_id: receipt.id, words: "Version " + map.letter + " marked fixed in Production" } });
  if (error) console.warn(JSON.stringify({ fn: FN, ledger: "insert_failed", post_id: postId }));
  announce(client, postId);
  return true;
}
async function reconcileOnce(supabase: SupabaseClient, client: string, postId: string, own = false): Promise<boolean> {
  const sw = await readSwitch(supabase, client, postId);
  if (!sw || !isV2(sw)) return false;
  let versions = await readVersions(supabase, client, postId, sw.winner_letter);
  // `own`: the pick's or Clear's own reconcile (2.2 item 7), the one push a card with a winner gets (Posted), and the one
  // that takes a cleared card back from Posted; it pushes over any yield (a forced claim).
  if (!own && !Route.inScope(sw, versions) && !Route.mirrorsOne(sw, versions)) return false;
  // While a swap is pending only its own step pushes (round 18 L1; step 5).
  if (!own && sw.swap_record && (sw.swap_record as JsonMap).state === "pending") return false;
  const { data: cardRow, error: cardError } = await supabase.from("calendar_posts")
    .select("id,client,video_status,asset_url,video_deliverable_id,graphic_deliverable_id,thumbnail_url,caption,cta").eq("client", client).eq("id", postId).maybeSingle();
  if (cardError || !cardRow) return false;
  const card = cardRow as JsonMap;
  const link = await mainLink(supabase, card);
  const items: { component: string; id: string; item: JsonMap; events: JsonMap[] }[] = [];
  for (const [component, key] of Route.COMPONENTS as [string, string][]) {
    const id = clean(card[key], 80);
    if (!id) continue;
    const { data: item, error } = await supabase.from("deliverables").select("id,status,updated_at,file_url").eq("id", id).maybeSingle();
    if (error || !item) continue;
    const state = Route.compState(sw.route_written, component);
    const { data: events, error: evError } = await supabase.from("deliverable_events").select("id,action,from_status,to_status,actor,payload")
      .eq("deliverable_id", id).eq("action", "status_change").gt("id", state.judged_id).order("id", { ascending: true }).limit(200);
    if (evError) continue;
    items.push({ component, id, item: item as JsonMap, events: (events || []) as JsonMap[] });
  }
  if (!items.length) return false;
  const computedOf = (component: string) => Route.computedFor(versions, sw, component, currentOf(versions, card, clean(sw.card_letter, 1) || "A", link));
  let rw = (sw.route_written && typeof sw.route_written === "object" ? sw.route_written : null) as JsonMap | null;
  // The first reconcile seeds every component (2.2 item 6): nothing from before is judged, the column stands.
  if (!rw) {
    const seed: JsonMap = { rv: 1 };
    for (const it of items) seed[it.component] = Route.seedComp({ events: it.events, W: Route.slugToCal(it.item.status), computed: computedOf(it.component) });
    await writeRoute(supabase, client, postId, null, seed);
    return false;
  }
  let pushed = false;
  for (const it of items) {
    const W = Route.slugToCal(it.item.status);
    let state = Route.compState(rw, it.component);
    let computed = computedOf(it.component);
    const j = Route.judge(state, it.events, computed);
    let judgedId = j.judged_id;
    if (j.person) {
      const scheduled = !!sw.scheduled_at || versions.some((v) => v.status === "on trial");
      const map = Route.exactlyOne(j.person, versions, it.component, { scheduled });
      if (map) {
        const last = it.events.filter((e) => !Route.isOurs(e)).pop() || {};
        // A mapping that could not be written leaves the receipt unjudged: the next reconcile tries again (round 18 M4).
        if (!(await markFixed(supabase, client, postId, versions, sw, map, { id: j.person.id, actor: (last as JsonMap).actor }))) judgedId = state.judged_id;
      }
    }
    if (judgedId !== state.judged_id || j.yield !== state.yield) {
      const comp = { judged_id: judgedId, yield: j.yield, blocked: state.blocked };
      const next: JsonMap = Route.nextRouteWritten(rw, it.component, comp);
      if (!(await writeRoute(supabase, client, postId, rw, next))) return pushed;
      rw = next;
      state = comp;
    }
    versions = await readVersions(supabase, client, postId, sw.winner_letter);
    computed = computedOf(it.component);
    const candidateHash = Route.urlHash(clean(it.item.file_url, 2048) || clean(card.thumbnail_url, 2048));
    if (!Route.shouldPush({ W, computed, state, candidateHash, force: own })) continue;
    // Claim, then push (round 18 M1): only one reconcile per rv pushes, and the claim clears yield and blocked.
    const claimed = { judged_id: state.judged_id, yield: null, blocked: null };
    const next: JsonMap = Route.nextRouteWritten(rw, it.component, claimed);
    if (!(await writeRoute(supabase, client, postId, rw, next))) return pushed;
    rw = next;
    const res = await pushPlacement(it.id, computed, it.item, Route.requestIdFor(postId, it.component, nonce()));
    pushed = true;
    if (!res.ok) {
      console.warn(JSON.stringify({ fn: FN, route: "push_refused", post_id: postId, component: it.component, code: res.error }));
      if (res.error === "artifact_not_resolvable") {
        const blocked: JsonMap = Route.nextRouteWritten(rw, it.component, Object.assign({}, claimed, { blocked: { code: res.error, candidate_url_hash: candidateHash } }));
        if (await writeRoute(supabase, client, postId, rw, blocked)) rw = blocked;
      }
      if (res.error === "route_secret_missing") return false;
    }
  }
  return pushed;
}
// The cards a request leaves for the reconcile (after its answer).
function routeLater(supabase: SupabaseClient, client: string, ids: string[]): void {
  const uniq = [...new Set(ids.filter(Boolean))];
  if (!uniq.length) return;
  keepRunning(Promise.all(uniq.map((id) => reconcileCard(supabase, client, id))).catch(() => null));
}

Deno.serve(async (req: Request) => {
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
  let outcome = "error";
  let principal: Principal | null = null;
  let routeAfter = "";
  const supabase = db();

  try {
    if (action === LIST_MANY_ACTION) {
      const res = await listMany(supabase, req, body);
      outcome = "ok";
      return res;
    }
    if (!ACTIONS.includes(action)) throw new Refusal(400, "unknown_action");
    if (!client) throw new Refusal(400, "invalid_client");
    if (!postId && action !== "list") throw new Refusal(400, "post_id_required");
    // Started together, looked at in this order (begun): the key, the page switch, the card, its switch row, its
    // versions, then the card's one link (which waits only on the card).
    const principalP = begun(principalFor(supabase, req, client, action));
    const switchOnP = begun(assertSwitchOn(supabase, client));
    const one = action !== "list";
    const cardP = one ? begun(readCard(supabase, client, postId)) : null;
    const swP = one ? begun(readSwitch(supabase, client, postId)) : null;
    const rowsP = one ? begun(readVersionRows(supabase, client, postId)) : null;
    // The v2 switch is asked beside the reads above, so the actions that need it (add, link edits) do not wait one more round trip for it.
    const v2FlagP = one ? begun(v2FlagOn(supabase, client)) : null;
    // A switch change checks the roster beside the reads too (it is looked at, and can refuse, where it always was).
    const switchStaffP = action === "switch_set" ? begun(principalP.then((who) => assertSwitchStaff(supabase, req, who))) : null;
    const linkP = cardP ? begun(cardP.then((c) => mainLink(supabase, c))) : null;
    // Step 4's sub-switch, read with everything else so it adds no wait (only a v2 card looks at it).
    const startOnP = one ? begun(v2StartOn(supabase, client)) : null;
    const listP = one ? null : begun(readSwitchRows(supabase, [client]));
    const listFlagsP = one ? null : begun(readListFlags(supabase));
    principal = await principalP;
    if (principal.kind === "client" && !CLIENT_ACTIONS.includes(action)) throw new Refusal(403, "staff_only");
    if (principal.kind === "staff" && !staffAllows(principal.role, action)) throw new Refusal(403, "role_not_allowed");
    await switchOnP;

    // Every card of this client whose switch is on, in one answer (the Calendar draws them all at once). The cards
    // are read side by side; a card that cannot be read is left out, as before.
    if (action === "list") {
      const rows = await listP!, flags = await listFlagsP!;
      const cards = await listCards(supabase, client, rows, principal, flags, await readListed(supabase, rows, flags));
      outcome = "ok";
      if (principal.kind === "staff") routeLater(supabase, client, Object.keys(cards).filter((id) => (cards[id] as JsonMap).rules === "v2"));
      return json({ ok: true, cards });
    }

    const card = await cardP!;
    const sw = await swP!;
    const now = new Date().toISOString();
    // Step 5 (16.3): while a swap is pending, version writes are refused (swap_in_progress), except the steps that carry
    // that attempt's id; reads go on, and the writes a read would make are skipped.
    const SWAP_FREE = ["read", "list", "swap_step", "swap_putback", "swap_finish", "winner_set", "winner_undo"];
    if (isV2(sw) && V2.swapPending(sw) && !SWAP_FREE.includes(action)
      && !(action === "switch_set" && clean(body.attempt_id, 64) === clean((sw!.swap_record as JsonMap).attempt_id, 64))) throw new Refusal(409, "swap_in_progress");
    // The placement reconcile follows every call on a v2 card but a client's read (2.2 item 1), after the answer.
    routeAfter = isV2(sw) && !(principal.kind === "client" && action === "read") ? postId : "";

    if (action === "switch_set") {
      await (switchStaffP || assertSwitchStaff(supabase, req, principal));
      const enabled = body.enabled === true;
      // Q-W (step 5): a v2 card that is Posted, or has a winner, cannot be switched back on.
      if (enabled && isV2(sw) && sw!.enabled !== true && (clean(card.video_status, 40) === "Posted" || clean(sw!.winner_letter, 1))) {
        throw new Refusal(409, clean(sw!.winner_letter, 1) ? "winner_picked" : "card_posted");
      }
      const row = { client, post_id: postId, enabled, updated_at: now, updated_by: principal.actor };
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
        if (error) throw new Refusal(500, "write_failed");
      }
      const event = supabase.from("calendar_post_events").insert({
        client, post_id: postId, ts: now, actor: principal.actor, role: principal.role, action: enabled ? "trial_on" : "trial_off",
        component: "video", source: FN, payload: null,
      });
      // A card switched on with no version yet starts with Video A: the video it already carries (best effort; the
      // list then offers "Add Video B"). The versions and the link were read with the card.
      const who = principal;
      const seed = async () => {
        if (!enabled) return;
        try {
          const had = await rowsP!;
          const first = cleanLink(await linkP!).link;
          const v2 = (!sw || !sw.rules || isV2(sw)) && await v2FlagP!;
          if (!had.length && first) await (await insertVersion(supabase, client, card, postId, "A", first, who, now, startPartsFor(v2, true, card, first))).ledger;
          // Switched back on after a trial that was switched off (Sidney, 7 Dec 2026): the old versions must not come back
          // with their old statuses. The card's own version starts again exactly where the card stands (as a new trial
          // does) and the others are dropped (Bring back still restores them).
          else if (had.length && sw && sw.enabled !== true && v2 && isV2(sw) && !clean(sw.winner_letter, 1)) {
            const keep = clean(sw.card_letter, 1) || "A";
            const live = (had as JsonMap[]).filter((r) => r.status !== "dropped");
            const cardRow = live.find((r) => r.letter === keep);
            const startParts = startPartsFor(true, true, card, cleanLink(await linkP!).link as string);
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
      await Promise.all([event, seed()]);
      outcome = "ok";
      announce(client, postId);
      return json({ ok: true, enabled });
    }

    // Where the trial goes (Sidney, 7 Dec 2026): to the feed (a winner is picked) or "trial only" (never posted to the feed).
    // A marker for the team and the client: it moves no status. Needs the trial_only column; without it the write is refused.
    if (action === "feed_set") {
      await assertSwitchStaff(supabase, req, principal);
      if (!sw || sw.enabled !== true) throw new Refusal(409, "trial_reels_off");
      const trialOnly = body.trial_only === true;
      const { error } = await supabase.from("trial_reel_cards").update({ trial_only: trialOnly, updated_at: now, updated_by: principal.actor }).eq("client", client).eq("post_id", postId);
      if (error) throw new Refusal(500, "write_failed");
      await supabase.from("calendar_post_events").insert({
        client, post_id: postId, ts: now, actor: principal.actor, role: principal.role, action: trialOnly ? "trial_only_on" : "trial_only_off",
        component: "video", source: FN, payload: null,
      });
      outcome = "ok";
      announce(client, postId);
      return json({ ok: true, trial_only: trialOnly });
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
    const read = await decideIfDue(supabase, client, postId, sw, settleWinner(await rowsP!, sw.winner_letter) as Version[], card, link,
      begun(v2FlagOn(supabase, client)));
    if (principal.kind === "staff" && !V2.swapPending(sw)) await healMain(supabase, client, postId, read, link, principal, isV2(sw) ? clean(sw.card_letter, 1) || "A" : null);
    const auto = isV2(sw) ? { versions: await startIfMorning(supabase, client, postId, read, card, sw, link, startOnP!), winner: sw.winner_letter }
      : await startIfPosted(supabase, client, postId, read, card, principal, sw.winner_letter, link);
    const versions = auto.versions;
    if (auto.winner !== sw.winner_letter) sw.winner_letter = auto.winner;
    const startOn = isV2(sw) ? await startOnP! : false;
    const shape = () => shapeFor(versions, { client: principal!.kind === "client", link, card, sw, startOn });

    /*
     * The urgent ping to Kasper on a v2 trial card (OPEN_REPAIRS 738). The page sends the Slack message as it does for a
     * normal card, then asks for the marker here: a normal card's marker lives in the card's own columns and both card
     * writers drop it unless the card's status is Kasper Approval, which a trial card's placement status often is not.
     * Refused when nothing waits on him (not_waiting_on_kasper). Writes only the switch row's kasper_ping and one ledger
     * line; no version, no card column, no status. Before the column exists the write fails and the page is told
     * (ping_mark_unavailable); the message has gone out by then, as on a normal card whose marker save fails.
     */
    if (action === "kasper_ping") {
      if (!isV2(sw)) throw new Refusal(409, "not_v2");
      if (clean(sw.winner_letter, 1)) throw new Refusal(409, "winner_picked");
      const cardLetter = clean(sw.card_letter, 1) || "A";
      const r = V2.kasperPingMark(versions, { by: clean(body.by, 80), now, cardLetter, current: currentOf(versions, card, cardLetter, link) });
      if (r.error) throw new Refusal(409, r.error);
      const { data: wrote, error } = await supabase.from("trial_reel_cards").update({ kasper_ping: r.mark as JsonMap })
        .eq("client", client).eq("post_id", postId).select("post_id");
      if (error || !Array.isArray(wrote) || wrote.length !== 1) throw new Refusal(503, "ping_mark_unavailable");
      sw.kasper_ping = r.mark;
      const { error: le } = await supabase.from("calendar_post_events").insert({ client, post_id: postId, ts: now, actor: principal.actor, role: principal.role,
        action: "kasper_urgent_ping", component: "video", source: FN, payload: { pinged_at: now, versions: r.letters } });
      if (le) console.warn(JSON.stringify({ fn: FN, ledger: "insert_failed", post_id: postId }));
      outcome = "ok";
      announce(client, postId);
      return json({ ok: true, changed: [], winner_letter: null, ...shape() });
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
      if (!isV2(sw)) throw new Refusal(409, "not_v2");
      await assertNotKasper(supabase, req, principal);
      const cardLetter = clean(sw.card_letter, 1) || "A";
      const current = currentOf(versions, card, cardLetter, link);
      let starts: Change[] = [];
      let swPatch: JsonMap = {};
      if (action === "trial_start") {
        if (!startOn) throw new Refusal(409, "start_off");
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
      const ledger = async () => {
        const rows = starts.length ? ledgerRows(client, postId, starts, principal!, now, "trial_start")
          : Object.keys(swPatch).length ? [{ client, post_id: postId, ts: now, actor: principal!.actor, role: principal!.role,
            action: action === "schedule" ? "trial_schedule" : "trial_unschedule", component: "video", source: FN,
            payload: { scheduled_date: clean(card.scheduled_date, 10) || null } }] : [];
        if (!rows.length) return;
        const { error } = await supabase.from("calendar_post_events").insert(rows);
        if (error) console.warn(JSON.stringify({ fn: FN, ledger: "insert_failed", post_id: postId }));
      };
      const [after] = await Promise.all([readVersions(supabase, client, postId, sw.winner_letter), ledger()]);
      outcome = "ok";
      if (starts.length || Object.keys(swPatch).length) announce(client, postId);
      return json({ ok: true, changed: starts.map((c) => c.letter), winner_letter: sw.winner_letter || null,
        ...shapeFor(after, { client: false, link, card, sw, startOn }) });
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
     * Clear, like Schedule and Start, is refused for Kasper's member.
     */
    if (isV2(sw) && ["swap_begin", "swap_step", "swap_putback", "swap_finish", "trial_end"].includes(action)) {
      const rec = (sw!.swap_record || null) as JsonMap | null;
      const cardLetter = clean(sw!.card_letter, 1) || "A";
      const writeSwitch = async (patch: JsonMap, cond: (q: any) => any) => {
        let q = supabase.from("trial_reel_cards").update({ ...patch, updated_at: now, updated_by: principal!.actor }).eq("client", client).eq("post_id", postId);
        q = cond(q);
        const { data, error } = await q.select("post_id");
        if (error) throw new Refusal(500, "write_failed");
        if (!Array.isArray(data) || data.length !== 1) throw new Refusal(409, "swap_in_progress");
      };
      const sameAttempt = (q: any) => q.eq("swap_record->>attempt_id", clean(body.attempt_id, 64)).eq("swap_record->>state", "pending");
      if (action === "swap_begin") {
        const direction = clean(body.direction, 10).toLowerCase();
        if (direction === "clear") await assertNotKasper(supabase, req, principal);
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
        const { error } = await supabase.from("calendar_post_events").insert({ client, post_id: postId, ts: now, actor: principal.actor, role: principal.role,
          action: "trial_" + direction + "_begin", component: "video", source: FN,
          payload: { letter: (r.record as JsonMap).target, attempt_id: (r.record as JsonMap).attempt_id } });
        if (error) console.warn(JSON.stringify({ fn: FN, ledger: "insert_failed", post_id: postId }));
      } else if (action === "swap_step") {
        if (!rec || rec.state !== "pending" || clean(rec.attempt_id, 64) !== clean(body.attempt_id, 64)) throw new Refusal(409, "attempt_not_current");
        const step = clean(body.step, 20);
        if (!["link", "fields", "card_save"].includes(step)) throw new Refusal(400, "step_invalid");
        const steps = [...new Set([...((rec.steps_done as string[]) || []), step])];
        await writeSwitch({ swap_record: { ...rec, steps_done: steps, progress_at: now } }, sameAttempt);
      } else if (action === "swap_finish") {
        // The last step of a Drop of the card's version (Q-T) and of the one-time settle (2.2).
        if (!rec || rec.state !== "pending" || clean(rec.attempt_id, 64) !== clean(body.attempt_id, 64) || !["drop", "settle"].includes(String(rec.direction))) throw new Refusal(409, "attempt_not_current");
        let dropped: Change[] = [];
        if (rec.direction === "drop") {
          const old = versions.find((x) => x.letter === clean(rec.dropping, 1));
          if (old && old.status !== "dropped") dropped = [{ id: old.id, letter: old.letter, from: old.status, patch: { status: "dropped" } }];
          await applyChanges(supabase, versions, dropped, now);
        }
        const swPatch: JsonMap = rec.direction === "drop" ? { card_letter: clean(rec.target, 1) } : {};
        const steps = [...new Set([...((rec.steps_done as string[]) || []), "versions"])];
        try { await writeSwitch({ ...swPatch, swap_record: { ...rec, steps_done: steps, progress_at: now } }, sameAttempt); }
        catch (e) { await undoWritten(supabase, versions, [...dropped], now); throw e; }
        if (rec.direction === "drop") await reconcileCard(supabase, client, postId, true);
        await writeSwitch({ swap_record: { ...rec, state: "done", steps_done: [...steps, "reconciled"], done_at: new Date().toISOString() } }, sameAttempt);
        if (dropped.length) {
          const { error } = await supabase.from("calendar_post_events").insert(ledgerRows(client, postId, dropped, principal, now, "version_drop"));
          if (error) console.warn(JSON.stringify({ fn: FN, ledger: "insert_failed", post_id: postId }));
        }
        routeAfter = "";
      } else if (action === "swap_putback") {
        if (!rec || rec.state !== "pending" || clean(rec.attempt_id, 64) !== clean(body.attempt_id, 64)) throw new Refusal(409, "attempt_not_current");
        await writeSwitch({ swap_record: { ...rec, state: "done", direction: rec.direction === "pick" ? "put_back" : rec.direction, done_at: now } }, sameAttempt);
        const { error } = await supabase.from("calendar_post_events").insert({ client, post_id: postId, ts: now, actor: principal.actor, role: principal.role,
          action: "trial_put_back", component: "video", source: FN, payload: { attempt_id: rec.attempt_id } });
        if (error) console.warn(JSON.stringify({ fn: FN, ledger: "insert_failed", post_id: postId }));
      } else {
        const r = V2.endTrialPatchesV2(versions) as JsonMap;
        if (r.error) throw new Refusal(409, String(r.error));
        const ends = (r.patches || []) as Change[];
        await applyChanges(supabase, versions, ends, now);
        const { error } = await supabase.from("trial_reel_cards").update({ trial_closed_at: now, scheduled_at: null, updated_at: now, updated_by: principal.actor }).eq("client", client).eq("post_id", postId);
        if (error) { await undoWritten(supabase, versions, [...ends], now); throw new Refusal(500, "write_failed"); }
        const { error: le } = await supabase.from("calendar_post_events").insert(ledgerRows(client, postId, ends, principal, now, "trial_end"));
        if (le) console.warn(JSON.stringify({ fn: FN, ledger: "insert_failed", post_id: postId }));
        await settleAfterEnd(supabase, client, postId);
      }
      const fresh = await readSwitch(supabase, client, postId);
      if (fresh) Object.assign(sw!, fresh);
      const after = await readVersions(supabase, client, postId, sw!.winner_letter);
      outcome = "ok";
      announce(client, postId);
      return json({ ok: true, changed: [], winner_letter: sw!.winner_letter || null, ...shapeFor(after, { client: false, link, card, sw, startOn }) });
    }

    if (isV2(sw) && (action === "winner_set" || action === "winner_undo")) {
      const rec = (sw!.swap_record || null) as JsonMap | null;
      const want = action === "winner_set" ? "pick" : "clear";
      if (!rec || rec.state !== "pending" || rec.direction !== want || clean(rec.attempt_id, 64) !== clean(body.attempt_id, 64)) throw new Refusal(409, "attempt_not_current");
      if (action === "winner_undo") await assertNotKasper(supabase, req, principal);
      const target = clean(rec.target, 1);
      const changes = (action === "winner_set" ? V2.winnerPatchesV2(versions, target) : V2.clearPatchesV2(versions)) as unknown as Change[];
      await applyChanges(supabase, versions, changes, now);
      const swPatch: JsonMap = action === "winner_set"
        ? { winner_letter: target, card_letter: target, swap_count: (Number(sw!.swap_count) || 0) + 1 }
        : { winner_letter: null, card_letter: clean((rec.before as JsonMap || {}).card_letter, 1) || "A", scheduled_at: null, trial_closed_at: null, swap_count: (Number(sw!.swap_count) || 0) + 1 };
      const steps = [...new Set([...((rec.steps_done as string[]) || []), "versions"])];
      const { data: wrote, error } = await supabase.from("trial_reel_cards").update({ ...swPatch, swap_record: { ...rec, steps_done: steps, progress_at: now }, updated_at: now, updated_by: principal.actor })
        .eq("client", client).eq("post_id", postId).eq("swap_record->>attempt_id", clean(rec.attempt_id, 64)).eq("swap_record->>state", "pending").select("post_id");
      if (error || !Array.isArray(wrote) || wrote.length !== 1) { await undoWritten(supabase, versions, [...changes], now); throw new Refusal(error ? 500 : 409, error ? "write_failed" : "swap_in_progress"); }
      // Its own reconcile, inline (2.2 item 7): Posted after a pick, the pre-Schedule column after Clear. Then done.
      await reconcileCard(supabase, client, postId, true);
      await supabase.from("trial_reel_cards").update({ swap_record: { ...rec, state: "done", steps_done: [...steps, "reconciled"], progress_at: now, done_at: new Date().toISOString() } })
        .eq("client", client).eq("post_id", postId).eq("swap_record->>attempt_id", clean(rec.attempt_id, 64));
      const { error: le } = await supabase.from("calendar_post_events").insert(ledgerRows(client, postId, changes, principal, now, action));
      if (le) console.warn(JSON.stringify({ fn: FN, ledger: "insert_failed", post_id: postId }));
      routeAfter = "";
      const fresh = await readSwitch(supabase, client, postId);
      if (fresh) Object.assign(sw!, fresh);
      const after = await readVersions(supabase, client, postId, sw!.winner_letter);
      outcome = "ok";
      announce(client, postId);
      return json({ ok: true, changed: changes.map((c) => c.letter), winner_letter: sw!.winner_letter || null, ...shapeFor(after, { client: false, link, card, sw, startOn }) });
    }

    if (action === "version_add") {
      const r = addVersion(versions, body.link, link);
      if (r.error || !r.letter || !r.link) throw new Refusal(r.error === "attach_first" ? 409 : 400, r.error || "version_has_no_link");
      // Adding stops at E on a v2 card (Q17); old F and G rows stay valid and readable.
      if (isV2(sw) && !V2_LETTERS.includes(r.letter)) throw new Refusal(400, "no_letter_left_v2");
      const v2 = isV2(sw) || (!sw.rules && await v2FlagP!);
      const { ledger } = await insertVersion(supabase, client, card, postId, r.letter, r.link, principal, now, startPartsFor(v2, !versions.some((x) => x.status !== "dropped"), card, r.link));
      const [after] = await Promise.all([readVersions(supabase, client, postId, sw.winner_letter), ledger]);
      outcome = "ok";
      announce(client, postId);
      return json({ ok: true, changed: [r.letter], winner_letter: sw.winner_letter || null,
        ...shapeFor(after, { client: principal.kind === "client", link, card, sw, startOn }) });
    }

    if (action === "versions_import") {
      // V2: several letters' links from a Frame folder, all or nothing (logic.mjs importPlan). The updates go first
      // (they can be put back); then every new row in one insert. If that insert is refused, the updates are put back.
      if (isV2(sw) && Array.isArray(body.items) && (body.items as JsonMap[]).some((it) => !V2_LETTERS.includes(String(it && it.letter)))) throw new Refusal(400, "letter_invalid");
      const plan = importPlan(versions, body.items, link);
      if (plan.error) throw new Refusal(plan.error === "attach_first" || plan.error === "version_is_card" ? 409 : 400, plan.error);
      if (postId.length > 80) throw new Refusal(400, "post_id_too_long");
      let updates = (plan.updates || []) as Change[];
      if (isV2(sw)) {
        const u2 = V2.linkUpdatesV2(versions, updates, clean(sw.card_letter, 1) || "A");
        if (u2.error) throw new Refusal(400, u2.error);
        updates = (u2.updates || []) as Change[];
      }
      const inserts = (plan.inserts || []) as { letter: string; link: string }[];
      await applyChanges(supabase, versions, updates, now);
      if (inserts.length) {
        const v2 = isV2(sw) || (!sw.rules && await v2FlagP!);
        const noneLive = !versions.some((x) => x.status !== "dropped");
        const rows = inserts.map((x, i) => ({
          ...(startPartsFor(v2, noneLive && i === 0, card, x.link) ? { parts: startPartsFor(v2, noneLive && i === 0, card, x.link) } : {}),
          id: crypto.randomUUID(), client, batch: postId, video: "card", letter: x.letter, post_id: postId,
          deliverable_id: deliverableUuid(card.video_deliverable_id), frame_url: x.link, status: "waiting", revision: 0,
          member: clean(principal!.actor, 80) || "syncview", created_at: now, updated_at: now,
        }));
        const { error } = await supabase.from("studio_trial_versions").insert(rows);
        if (error) {
          await undoWritten(supabase, versions, [...updates], now);
          // Two staff adding the same letter at once: the table's unique key refuses the second.
          throw (error as { code?: string }).code === "23505" ? new Refusal(409, "conflict") : new Refusal(500, "write_failed");
        }
      }
      const added = inserts.map((x) => ({ id: "", letter: x.letter, from: "", patch: { status: "waiting" } }));
      const ledger = async () => {
        if (!updates.length && !added.length) return;
        const { error } = await supabase.from("calendar_post_events").insert(ledgerRows(client, postId, [...updates, ...added], principal!, now, "versions_import"));
        if (error) console.warn(JSON.stringify({ fn: FN, ledger: "insert_failed", post_id: postId }));
      };
      const [after] = await Promise.all([readVersions(supabase, client, postId, sw.winner_letter), ledger()]);
      outcome = "ok";
      if (updates.length || added.length) announce(client, postId);
      return json({ ok: true, changed: [...updates, ...added].map((c) => c.letter), restarted: plan.replacesAnswered || [], winner_letter: sw.winner_letter || null,
        ...shapeFor(after, { client: principal.kind === "client", link, card, sw, startOn }) });
    }

    if (action === "read") {
      const out: JsonMap = { ok: true, enabled: true, winner_letter: sw.winner_letter || null, ...shape() };
      if (principal.kind === "staff") {
        // Production draws the versions only on the card's own video sub-issue.
        out.video_deliverable_id = card.video_deliverable_id || null;
        // Step 4 (3.5): the thumbnail sub-issue shows each version's thumbnail part.
        if (isV2(sw)) out.graphic_deliverable_id = card.graphic_deliverable_id || null;
        if (body.probe === true) {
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
      }
      outcome = "ok";
      return json(out);
    }

    const letter = clean(body.letter, 1).toUpperCase();
    let changes: Change[] = [];
    let extra: JsonMap = {};

    // 16.6 (round 9 M3): a write made against an older revision of this version, or of this part, is refused, never
    // applied over what moved. A client link's held change reads it as version_moved (step 1c drops or re-asks it).
    if (REVISION_CHECKED.includes(action) && body.expected_revision !== undefined) {
      const at = versions.find((x) => x.letter === letter);
      const bad = at ? (V2.revisionCheck(at, body.expected_revision, { v2: isV2(sw) }) as unknown as string | null) : null;
      if (bad) throw new Refusal(bad === "conflict" ? 409 : 400, bad === "conflict" && principal.kind === "client" ? "version_moved" : bad);
    }

    if (action === "answer") {
      // A client link answers only as the client; staff say which stage they answer for.
      const stage = principal.kind === "client" ? "client" : clean(body.stage, 10).toLowerCase();
      const kind = clean(body.kind, 20).toLowerCase();
      // The client's "Not this one" needs the client_pass_at column (migration 20261028150000). Until it is applied the
      // rows read back without it, and only a pass is refused; every other answer and action works as before.
      if (kind === "pass" && versions.length && !Object.prototype.hasOwnProperty.call(versions[0], "client_pass_at")) throw new Refusal(503, "pass_unavailable");
      // V4: a change on a version's thumbnail or caption needs the V3 switch and F2's columns, as the fields do.
      const cp = changePart(body.part);
      if (cp.part && cp.part !== "video") {
        await assertFieldsOn(supabase, client);
        if (!fieldsAvailable(versions)) throw new Refusal(503, "fields_unavailable");
      }
      // S1 and Q1 (3.6, plan step 1b): once a v2 card is Scheduled or Posted the client leaves notes only. A change or a
      // pass is refused here, on the server, not only by the page, and an Approve only goes on for a version the team
      // sent back to the client ("Needs the client's OK again"; v2.mjs scheduledClientRefusal).
      if (isV2(sw) && principal.kind === "client" && (sw.scheduled_at || ["Scheduled", "Posted"].includes(clean(card.video_status, 40)))) {
        const no = V2.scheduledClientRefusal(versions, { kind, letter, part: cp.part || null, cardLetter: clean(sw.card_letter, 1) || "A" }) as unknown as string | null;
        if (no) throw new Refusal(409, no);
      }
      // Step 8 (16.2): on a Scheduled v2 card a staff send-back is "team only" unless the sender ticked "Needs the client's
      // OK again" (needs_client: true); before Scheduled the route ends at the client as always.
      const scheduledNow = !!sw.scheduled_at || ["Scheduled", "Posted"].includes(clean(card.video_status, 40));
      const r = isV2(sw)
        ? V2.answerPatchesV2(versions, { stage, kind, letter, note: body.note, part: cp.part || null, toClient: body.to_client === true,
          needsClient: scheduledNow ? body.needs_client === true : true, card: v2Card(card), cardLetter: clean(sw.card_letter, 1) || "A", mainLink: link }, now)
        : answerPatches(versions, { stage, kind, letter, note: body.note, cardStatus: statusFor(card, sw), part: body.part }, now);
      if (r.error) throw new Refusal(400, r.error);
      changes = r.patches as Change[];
    } else if (action === "change_withdraw") {
      // Step 8 (plan 3.6): a deleted change comment reopens that part (v2 only; a client only their own change).
      if (!isV2(sw)) throw new Refusal(409, "v2_only");
      const r = V2.withdrawPatchV2(versions, { letter, part: changePart(body.part).part || "video", note: body.note == null ? null : String(body.note),
        by: principal.kind === "client" ? "client" : "staff", cardLetter: clean(sw.card_letter, 1) || "A" });
      if (r.error) throw new Refusal(r.error === "not_yours" ? 403 : r.error === "change_moved" || r.error === "no_change" ? 409 : 400, r.error);
      const v = versions.find((x) => x.letter === letter)!;
      changes = [{ id: v.id, letter, from: v.status, patch: r.patch as JsonMap }];
    } else if (action === "version_status_set") {
      // V1: the card's own status picker on one version (admin and SMM keys; staffAllows). Never writes the card.
      if (body.all === true) {
        // Set all (Juan, 23 Nov 2026): one word on every part of every live version in one request, instead of eight
        // taps a card. A version that cannot take the word (no link for a review word, on trial, decided) is skipped
        // and named; the rest are set. v2 cards only: a v1 version has one status of its own already.
        if (!isV2(sw)) throw new Refusal(400, "set_all_needs_v2");
        const scheduledNow = !!sw.scheduled_at || ["Scheduled", "Posted"].includes(clean(card.video_status, 40));
        const skipped: string[] = [];
        for (const v of versions) {
          if (String(v.status) === "dropped" || ["winner", "lost", "on trial"].includes(String(v.status))) continue;
          const r = V2.statusPatchV2(versions, { letter: v.letter, status: body.status, part: null, card: v2Card(card), cardLetter: clean(sw.card_letter, 1) || "A", mainLink: link,
            needsClient: scheduledNow ? body.needs_client === true : true }, now);
          if (r.error === "status_invalid") throw new Refusal(400, r.error);
          if (r.error || !r.patch) { if (r.error) skipped.push(String(v.letter)); continue; }
          changes.push({ id: v.id, letter: v.letter, from: v.status, patch: r.patch, from_word: null, to_word: clean(body.status, 40) } as Change);
        }
        if (skipped.length) extra = { skipped };
      } else if (isV2(sw)) {
        const scheduledNow = !!sw.scheduled_at || ["Scheduled", "Posted"].includes(clean(card.video_status, 40));
        const r = V2.statusPatchV2(versions, { letter, status: body.status, part: changePart(body.part).part || null, card: v2Card(card), cardLetter: clean(sw.card_letter, 1) || "A", mainLink: link,
          needsClient: scheduledNow ? body.needs_client === true : true }, now);
        if (r.error) throw new Refusal(400, r.error);
        const v = versions.find((x) => x.letter === letter)!;
        changes = [{ id: v.id, letter, from: v.status, patch: r.patch, from_word: null, to_word: clean(body.status, 40) } as Change];
      } else {
        const r = versionStatusPatches(versions, { letter, status: body.status, cardStatus: statusFor(card, sw) }, now);
        if (r.error) throw new Refusal(r.error === "status_follows_card" ? 409 : 400, r.error);
        changes = r.patches as Change[];
      }
    } else if (action === "version_fields_set") {
      // V3: a version's own thumbnail and caption. Needs F2's columns (migration 20261102200000) and the V3 switch.
      await assertFieldsOn(supabase, client);
      if (!fieldsAvailable(versions)) throw new Refusal(503, "fields_unavailable");
      const r = isV2(sw)
        ? V2.fieldsPatchV2(versions, { letter, thumbnail_url: body.thumbnail_url, caption: body.caption, cta: body.cta, cardLetter: clean(sw.card_letter, 1) || "A" })
        : versionFieldsPatch(versions, { letter, thumbnail_url: body.thumbnail_url, caption: body.caption, mainLink: link });
      if (r.error) throw new Refusal(r.error === "version_is_card" ? 409 : 400, r.error);
      const v = versions.find((x) => x.letter === letter)!;
      if (r.patch) changes = [{ id: v.id, letter, from: v.status, patch: r.patch }];
      extra = { restarted: !!r.restarted };
    } else if (action === "version_link_set") {
      let r = linkPatch(versions, letter, body.link, link) as V2Result;
      // v2: the same checks (the link, attach first), then only the video part restarts, and an On-trial version stays
      // editable (16.1).
      if (isV2(sw) && (!r.error || (r.error === "version_on_trial" && versions.find((x) => x.letter === letter)?.status === "on trial"))) {
        const c = cleanLink(body.link);
        if (c.error) throw new Refusal(400, c.error);
        r = V2.linkPatchV2(versions, letter, c.link || "", { cardLetter: clean(sw.card_letter, 1) || "A" });
      }
      if (r.error) throw new Refusal(r.error === "attach_first" ? 409 : 400, r.error);
      const v = versions.find((x) => x.letter === letter)!;
      if (r.patch) changes = [{ id: v.id, letter, from: v.status, patch: r.patch }];
      extra = { restarted: !!r.restarted };
    } else if (action === "version_drop" || action === "version_restore") {
      const r = isV2(sw) ? dropPatchV2(versions, letter, action === "version_restore", clean(sw.card_letter, 1) || "A")
        : dropPatch(versions, letter, action === "version_restore", link);
      if (r.error) throw new Refusal(r.error === "attach_first" || r.error === "version_is_card" ? 409 : 400, r.error);
      const v = versions.find((x) => x.letter === letter)!;
      if (r.patch) changes = [{ id: v.id, letter, from: v.status, patch: r.patch }];
    } else if (action === "version_new_cut") {
      const r = isV2(sw) ? V2.newCutPatchV2(versions, letter, clean(body.part, 12).toLowerCase() || "video", { cardLetter: clean(sw.card_letter, 1) || "A" })
        : newCutPatch(versions, letter);
      if (r.error || !r.patch) throw new Refusal(400, r.error || "version_not_change_asked");
      const v = versions.find((x) => x.letter === letter)!;
      changes = [{ id: v.id, letter, from: v.status, patch: r.patch }];
    } else if (action === "trial_start") {
      // The trial starts by itself once the card is Posted (above); asked for before that, it is refused.
      if (clean(card.video_status, 40) !== "Posted") throw new Refusal(409, "trial_starts_when_posted");
      if (!versions.some((v) => v.status === "on trial")) throw new Refusal(400, trialPatches(versions, Date.now()).error || "nothing_approved");
    } else if (action === "winner_set") {
      const r = winnerPatches(versions, letter, link, { nowMs: Date.now(), cardStatus: card.video_status });
      if (r.error) throw new Refusal(r.error === "attach_first" ? 409 : 400, r.error);
      changes = r.patches as Change[];
    } else if (action === "winner_undo") {
      const r = undoWinnerPatches(versions, link, { cardStatus: card.video_status });
      if (r.error) throw new Refusal(r.error === "attach_first" ? 409 : 400, r.error);
      changes = r.patches as Change[];
    }

    await applyChanges(supabase, versions, changes, now);
    // Read back what the page should now show, while the card's winner and the ledger are written. The ledger still
    // waits for the card's winner, so a refused winner write leaves no ledger line, as before.
    const afterP = begun(readVersions(supabase, client, postId,
      action === "winner_set" ? letter : action === "winner_undo" ? null : sw.winner_letter));
    if (action === "winner_set" || action === "winner_undo") {
      const { error } = await supabase.from("trial_reel_cards").update({ winner_letter: action === "winner_set" ? letter : null, updated_at: now, updated_by: principal.actor })
        .eq("client", client).eq("post_id", postId);
      if (error) throw new Refusal(500, "write_failed");
    }
    const ledger = async () => {
      if (!changes.length) return;
      let rows = action === "version_status_set" ? statusLedgerRows(client, postId, changes, principal!, now)
        : ledgerRows(client, postId, changes, principal!, now, action === "answer" ? clean(body.kind, 20).toLowerCase() : action);
      // v2: each row names its part, and a move past Kasper by anyone else says so (Kasper's history, plan step 1b).
      // The trial bot's new cut (higgsfield-mcp trialreels.mjs, a replace after a change was asked) says so in the line.
      if (action === "version_new_cut" && clean(body.by, 20) === "trial_bot") {
        rows = (rows as JsonMap[]).map((row) => ({ ...row, payload: { ...((row.payload as JsonMap) || {}), by: "trial_bot",
          note: `Version ${(row.payload as JsonMap)?.letter || letter} new cut by the trial bot` } }));
      }
      if (isV2(sw) && (action === "answer" || action === "version_status_set")) {
        const part = changePart(body.part).part || null;
        rows = (rows as JsonMap[]).map((row, i) => ({ ...row, payload: { ...((row.payload as JsonMap) || {}),
          ...(V2.ledgerPayloadV2(versions.find((x) => x.id === changes[i]?.id), changes[i], { part, role: principal!.role }) as unknown as JsonMap) } }));
      }
      const { error } = await supabase.from("calendar_post_events").insert(rows);
      if (error) console.warn(JSON.stringify({ fn: FN, ledger: "insert_failed", post_id: postId }));
    };
    const [after] = await Promise.all([afterP, ledger()]);
    const fresh = shapeFor(after, { client: principal.kind === "client", link, card, sw, startOn });
    outcome = "ok";
    if (changes.length || action === "winner_set" || action === "winner_undo") announce(client, postId);
    return json({ ok: true, changed: changes.map((c) => c.letter), ...extra, ...fresh });
  } catch (e) {
    if (e instanceof Refusal) {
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
    if (routeAfter) routeLater(supabase, client, [routeAfter]);
    console.log(JSON.stringify({ fn: FN, action, client, post_id: postId, who: principal ? principal.role : null, outcome, ms: Date.now() - started }));
  }
});
