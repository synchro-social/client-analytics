// Supabase Edge Function: instagram-upload
//
// The Instagram twin of the TikTok Upload on n8n, built in Supabase on purpose (owner, 2026-09-30). The page
// (TikTok Upload tab, Instagram side) talks only to this function; it holds the Post For Me key, keeps the queue
// in the table `instagram_uploads`, and asks Post For Me how each post went. No n8n workflow is involved.
//
//   POST { action: "mint" }                          { ok, upload_url, media_url }   one-time Post For Me storage URL
//   POST { action: "create", clientName, socialAccountId, title, mediaUrl, options?, scheduledAtUTC?, timezone?,
//          idempotencyKey? }                          { ok, id, status, scheduled_for, error?, row }
//   POST { action: "create", kind: "carousel", mediaUrls: [2..10], ...same fields, no mediaUrl or cover }
//                                                    the same answer; one feed post (placement "timeline")
//   ...either create with alsoFacebook: true, facebookAccountId (and, for a carousel, itemTypes: ["image", ...])
//                                                    the same ONE Post For Me post also goes to the client's Facebook
//                                                    Page (a Reel as a Facebook Reel, an all-image carousel as a
//                                                    multi-photo post); never a trial. Each network's result is kept
//                                                    apart (row.facebook in the answer).
//   ...either create with collabs: [usernames], tags: [usernames] (people.mjs; a carousel with tags also sends itemTypes)
//   POST { action: "check_people", names: [...] }    { ok, people: { name: "ok"|"missing"|"private"|"unknown" } }
//   POST { action: "list", client? }                 { ok, rows: [...] }    newest first, refreshed from Post For Me
//   POST { action: "status", id }                    { ok, row }
//   POST { action: "cancel", id }                    { ok, row }            only a still-scheduled post
//   POST { action: "account_check", clientName }     { ok, account, state, at }  is that client's Instagram signed out?
//   POST { action: "card_posts", cardClient }        { ok, cards: { id: [...] } }  for the Calendar: how the newest
//                                                    post from each of this client's cards went, per network, both queues
//   POST { action: "failed_cards" }                 { ok, cards: [{ client, id, name, date, nets }] }  for Today: every
//                                                    client's cards whose post did not go out, with why; and
//                                                    changed: [...], those with a newer change request whose post still goes out
//                                                    loose: [...], posts made from a file that did not go out. A post
//                                                    nobody ever answered for counts as one (_shared/posts-told.mjs)
//                                                    missed: [...], videos that went out while a network the client uses
//                                                    was left out (_shared/missed-networks.mjs)
//   POST { action: "missed_networks" }              { ok, missed: [...] }   the same for the lists of the Post page, the
//                                                    ones still to go out too
//   POST { action: "skip_networks", side, id, networks }  { ok }            "Skip": left out on purpose, not told again
//   POST { action: "post_seen", side, id }           { ok }   "Done": that post without a card is not told again
//   POST { action: "let_go", cardClient, cardId }   { ok, posts }           those posts go out as they are: not told again
//   POST { action: "card_scheduled", side, id }      { ok, moved, why? }    that post's card: Approved parts to Scheduled
//   POST { action: "card_unscheduled", side, id }    { ok, moved, why? }    that post was cancelled: those parts back to Approved
//   (a create from a card that already has a post on one of its networks answers 409 card_already_out, with `nets`;
//    again: true sends it anyway)
//   (create takes cardId and cardClient, the calendar slug, when the post is made from a Calendar card)
//
// Safety: a staff role key is required; the account must be an Instagram account according to Post For Me itself;
// the account must be the one on file for that client (client_profiles.extra); and only the clients in
// INSTAGRAM_UPLOAD_ALLOWED_CLIENTS can post (nobody until it is set; "*" = everyone).
//
// Required env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, POST_FOR_ME_API_KEY, a staff role key secret
// (ROLE_KEY_ADMIN / ROLE_KEY_SMM / ROLE_KEY_CREATIVE). Optional: INSTAGRAM_UPLOAD_ALLOWED_CLIENTS.

import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { authorizeStaffKey, staffAuthFailureStatus } from "../_shared/staff-role-auth.ts";
import {
  applyCreateResponse, applyProfileSettings, applyResults, buildCreate, cancelInPostForMe, checkNetworkAccounts, clientAllowed,
  expectedAccountId, expectedFacebookAccountId, facebookPart, findClientProfile, markCancelled, needsRefresh, networkParts,
  platformMismatch, publicRow, refreshCandidates,
} from "./logic.mjs";
import { checkPeople } from "./people.mjs";
import {
  alreadyOut, alreadyOutBody, CARD_FIELDS, cardIsSample, cardPosts, cardRef, cardSlug, cardTries, CHANGED_FIELDS, changedCards, sentAlongside, SAME_MOMENT, SAME_MOMENT_NOTE, failedCards, FAILED_DAYS, letGo, moveBack, moveToScheduled, networksOf, noteMoved, noteSeen, rowNets, SAMPLE_BODY,
} from "../_shared/card-upload.mjs";
import { looseFailed, LOOSE_DAYS, sayNoAnswer, unansweredFilter, worthAsking } from "../_shared/posts-told.mjs";
import { missedNetworks, skipNetworks, USED_DAYS, withCards } from "../_shared/missed-networks.mjs";
import { createPost, findPost, STILL_SENDING, stillSending, mayStillArrive, MAY_STILL_ARRIVE, wantsFind } from "../_shared/pfm-once.mjs";
import { settleTiktokInTable } from "../_shared/tiktok-settle.mjs";
import { refreshCandidates as tiktokCandidates } from "../_shared/tiktok-queue.mjs";
import { accountHealth, DISCONNECTED_MSG } from "../_shared/account-health.mjs";
import { settleInstagramRow } from "../_shared/instagram-settle.mjs";
import { withStaffPass } from "../_shared/staff-pass.ts";

const PFM = "https://api.postforme.dev/v1";
const LIST_LIMIT = 100;
const REFRESH_PER_LIST = 10;
const CARD_POSTS_DAYS = 60;
const PFM_TIMEOUT_MS = 25000;

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Max-Age": "7200",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-syncview-key, x-syncview-actor, x-syncview-role, x-syncview-source",
  "Cache-Control": "no-store",
};

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}
const clean = (v: unknown): string => String(v == null ? "" : v).trim();

// One call to Post For Me. Never throws: a network failure is reported as { ok:false, status:0 }.
async function pfm(key: string, method: string, path: string, body?: unknown): Promise<{ ok: boolean; status: number; data: any }> {
  try {
    const resp = await fetch(PFM + path, {
      method,
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json", Accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(PFM_TIMEOUT_MS),
    });
    const data = await resp.json().catch(() => ({}));
    return { ok: resp.ok, status: resp.status, data };
  } catch {
    return { ok: false, status: 0, data: {} };
  }
}

Deno.serve(withStaffPass(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const pfmKey = Deno.env.get("POST_FOR_ME_API_KEY") || "";
  if (!supabaseUrl || !serviceKey) return json({ ok: false, error: "server not configured" }, 500);

  const auth = authorizeStaffKey(clean(req.headers.get("x-syncview-key")), ["admin", "smm", "creative"]);
  if (!auth.ok) return json({ ok: false, error: "unauthorized" }, staffAuthFailureStatus(auth));
  if (!pfmKey) return json({ ok: false, error: "Post For Me key is not set on the server (POST_FOR_ME_API_KEY)" }, 500);

  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const action = clean(body.action);
  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const actor = clean(req.headers.get("x-syncview-actor")) || auth.role || "staff";

  // Asks Post For Me how a not-yet-finished post went and saves the answer.
  const ask = (method: string, path: string, sent?: unknown) => pfm(pfmKey, method, path, sent);
  const refresh = async (row: any) => (await settleInstagramRow(row, {
    pfm: ask,
    save: (id: string, patch: Record<string, unknown>) => db.from("instagram_uploads").update(patch).eq("id", id),
  }, new Date().toISOString())).row;

  // Whether posts to one Instagram account can go out. A Post For Me that does not answer is no reason to warn.
  const health = async (accountId: string) => {
    const [acct, past] = await Promise.all([
      pfm(pfmKey, "GET", "/social-accounts/" + encodeURIComponent(accountId)),
      db.from("instagram_uploads").select("status,error,scheduled_for,created_at").eq("account_id", accountId)
        .in("status", ["posted", "failed"]).order("created_at", { ascending: false }).limit(20),
    ]);
    if (past.error) throw past.error;
    return accountHealth(acct.ok ? acct.data : null, past.data || []);
  };

  // Asks about the posts whose hour has passed without an answer, a few at a time, and gives the rows back as they are now.
  // Instagram's answers never come by themselves, and TikTok's can go missing.
  const settled = async (rows: any[], side: string, now: number) => {
    const due = rows.filter((r: any) => wantsFind(r, now) || worthAsking(r, now))
      .sort((a: any, b: any) => (Date.parse(a.last_checked_at) || 0) - (Date.parse(b.last_checked_at) || 0)).slice(0, 5);
    const fresh = new Map<string, any>();
    await Promise.all(due.map(async (r: any) => { fresh.set(r.id, side === "tiktok" ? await settleTiktokInTable(db, r, ask).then((x) => x.row) : await refresh(r)); }));
    return rows.map((r: any) => sayNoAnswer(fresh.get(r.id) || r, now));
  };

  // For Today: posts made from a file, which no card can speak for.
  const looseOnes = async (now: number) => {
    const from = new Date(now - LOOSE_DAYS * 86400000).toISOString();
    const [ig, tk, profiles] = await Promise.all([
      ...[["instagram_uploads", "options"], ["tiktok_uploads", "options_json"]].map(([table, key]) => db.from(table).select("*").is(`${key}->>card_id`, null)
        .or(`scheduled_for.gte.${from},created_at.gte.${from}`).order("created_at", { ascending: false }).limit(500)),
      db.from("client_profiles").select("slug,display_name").is("archived_at", null),
    ]);
    for (const r of [ig, tk, profiles]) if (r.error) throw r.error;
    const [instagram, tiktok] = await Promise.all([settled(ig.data || [], "instagram", now), settled(tk.data || [], "tiktok", now)]);
    return looseFailed({ instagram, tiktok }, profiles.data || [], rowNets, now);
  };

  // Videos that left out a network their client uses (_shared/missed-networks.mjs), each with its card. `settle`: a post past its
  // time is asked for first, as the lists of the Post page do by themselves.
  const missedOnes = async (now: number, settle = false) => {
    const from = new Date(now - USED_DAYS * 86400000).toISOString();
    // Every post of the window: a queue cut short would lose the other half of a video, and warn about it.
    const queue = async (table: string) => {
      const all: any[] = [];
      for (let at = 0; ; at += 1000) {
        const { data, error } = await db.from(table).select("*").or(`scheduled_for.gte.${from},created_at.gte.${from}`)
          .order("created_at", { ascending: false }).order("id").range(at, at + 999);
        if (error) throw error;
        all.push(...(data || []));
        if ((data || []).length < 1000) return all;
      }
    };
    const [ig, tk, profiles] = await Promise.all([
      queue("instagram_uploads"), queue("tiktok_uploads"),
      db.from("client_profiles").select("slug,display_name,postforme_account_id,extra").is("archived_at", null),
    ]);
    if (profiles.error) throw profiles.error;
    const rows = settle ? await Promise.all([settled(ig, "instagram", now), settled(tk, "tiktok", now)]) : [ig, tk];
    const found = missedNetworks({ instagram: rows[0], tiktok: rows[1].map((r: any) => ({ ...r, media: r.post_body?.media })) }, profiles.data || [], now);
    const clients = [...new Set(found.map((f: any) => f.client))], cards: any[] = [];
    for (let at = 0; clients.length; at += 1000) {
      const { data, error } = await db.from("calendar_posts").select("client,id,name,status,sample,caption,caption_alt").in("client", clients).order("id").range(at, at + 999);
      if (error) throw error;
      cards.push(...(data || []));
      if ((data || []).length < 1000) break;
    }
    return withCards(found, cards);
  };

  // For Today: posts still to go out from cards on which a change was asked after the post was made (changedCards).
  const stillGoingOut = async (now: number) => {
    const [ig, tk] = await Promise.all([["instagram_uploads", "options"], ["tiktok_uploads", "options_json"]].map(async ([table, key]) => {
      const { data, error } = await db.from(table).select("*").not(`${key}->>card_id`, "is", null).eq("status", "scheduled")
        .gt("scheduled_for", new Date(now).toISOString()).order("scheduled_for", { ascending: true }).limit(500);
      if (error) throw error;
      return data || [];
    }));
    const ids = [...new Set([...ig.map((r: any) => clean(r.options.card_id)), ...tk.map((r: any) => clean(r.options_json.card_id))])];
    const cards: any[] = [];
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error } = await db.from("calendar_posts").select(CHANGED_FIELDS.join(",")).in("id", ids.slice(i, i + 100));
      if (error) throw error;
      cards.push(...(data || []));
    }
    return changedCards(ig, tk, cards, now);
  };

  try {
    if (action === "mint") {
      const r = await pfm(pfmKey, "POST", "/media/create-upload-url");
      const uploadUrl = clean(r.data?.upload_url), mediaUrl = clean(r.data?.media_url);
      if (!r.ok || !uploadUrl || !mediaUrl) return json({ ok: false, error: "Post For Me did not return an upload url" }, 502);
      return json({ ok: true, upload_url: uploadUrl, media_url: mediaUrl });
    }

    // Do these Instagram accounts exist, and are they public? One wrong name makes Instagram refuse the whole post.
    if (action === "check_people") {
      const scKey = Deno.env.get("SCRAPECREATORS_API_KEY") || "";
      const people = await checkPeople(body.names, async (name: string) => {
        if (!scKey) return { status: 401, body: null };
        const r = await fetch("https://api.scrapecreators.com/v1/instagram/profile?handle=" + encodeURIComponent(name), { headers: { "x-api-key": scKey }, signal: AbortSignal.timeout(12000) });
        return { status: r.status, body: await r.json().catch(() => null) };
      });
      return json({ ok: true, people });
    }

    if (action === "create") {
      const built: any = buildCreate(body, Date.now(), actor);
      if (!built.ok) return json({ ok: false, error: built.error }, 400);
      let row: any = built.row!;
      row.options = { ...row.options, ...cardRef(body) };
      let postBody: any = built.postBody!;
      if (!clientAllowed(row.client, Deno.env.get("INSTAGRAM_UPLOAD_ALLOWED_CLIENTS"))) {
        return json({ ok: false, error: "Instagram posting is not switched on for this client yet." }, 403);
      }
      // Same idempotency key twice = the same post, never two.
      const { data: existing, error: exErr } = await db.from("instagram_uploads").select("*").eq("id", row.id).maybeSingle();
      if (exErr) throw exErr;
      if (existing && existing.post_id) return json({ ok: existing.status !== "failed", id: existing.id, status: existing.status, scheduled_for: existing.scheduled_for, row: publicRow(existing) });

      // The account must be the one on file for this client: a caller cannot swap in another client's account.
      const { data: profiles, error: pErr } = await db.from("client_profiles").select("slug,display_name,extra").is("archived_at", null);
      if (pErr) throw pErr;
      // Instagram ticked (options.network absent): its account, checked as it always was. Not ticked (P3): the
      // row's first network is checked with YouTube and LinkedIn below.
      if (!row.options.network) {
      const expected = expectedAccountId(findClientProfile(profiles || [], row.client));
      if (!expected) return json({ ok: false, error: "No Instagram account on file for this client yet. Ask Sidney to add its Post For Me Connection ID (spc_...) to the client's profile." }, 409);
      if (expected !== row.account_id) return json({ ok: false, error: "That account is not the one on file for this client." }, 403);

      // Post For Me must say this account is an Instagram one. Fail closed on anything else.
      const acct = await pfm(pfmKey, "GET", "/social-accounts/" + encodeURIComponent(row.account_id));
      if (!acct.ok) {
        return json({ ok: false, error: acct.status === 404 ? "Post For Me does not know that account id." : "Could not check the account with Post For Me. Try again." }, acct.status === 404 ? 400 : 502);
      }
      const mismatch = platformMismatch(acct.data);
      if (mismatch) return json({ ok: false, error: mismatch }, 400);
      if (accountHealth(acct.data, []).state === "disconnected") return json({ ok: false, error: DISCONNECTED_MSG, code: "account_disconnected" }, 409);
      }

      // Also to Facebook: the Page must be the one on this client's profile, and Post For Me must say it is a
      // Facebook account. Checked before anything is written, so a bad Page never leaves a half-made post.
      const fb = facebookPart(row);
      if (fb) {
        const expectedFb = expectedFacebookAccountId(findClientProfile(profiles || [], row.client));
        if (!expectedFb) return json({ ok: false, error: "No Facebook Page on file for this client. Untick Also post to Facebook, or ask Sidney to add its Post For Me Facebook connection (spc_...) to the client's profile." }, 409);
        if (expectedFb !== fb.account_id) return json({ ok: false, error: "That Facebook Page is not the one on file for this client." }, 403);
        const fbAcct = await pfm(pfmKey, "GET", "/social-accounts/" + encodeURIComponent(fb.account_id));
        if (!fbAcct.ok) {
          return json({ ok: false, error: fbAcct.status === 404 ? "Post For Me does not know that Facebook account id." : "Could not check the Facebook Page with Post For Me. Try again." }, fbAcct.status === 404 ? 400 : 502);
        }
        const fbMismatch = platformMismatch(fbAcct.data, "facebook");
        if (fbMismatch) return json({ ok: false, error: fbMismatch }, 400);
      }

      // YouTube and LinkedIn (and the first network when Instagram is not ticked): each account must be the one on
      // this client's profile and on that network according to Post For Me, before anything is written (P3,
      // OPEN_REPAIRS 652). Made for kids is then read from the profile, never from the page.
      const profile = findClientProfile(profiles || [], row.client);
      const others = await checkNetworkAccounts(row, profile, (id: string) => pfm(pfmKey, "GET", "/social-accounts/" + encodeURIComponent(id)));
      if (!others.ok) return json({ ok: false, error: others.error }, others.status);
      ({ row, postBody } = applyProfileSettings(row, postBody, profile));

      if (existing) {
        // An earlier attempt with this key never got a post id back. If Post For Me did accept it, adopt it: never a second
        // post. When it cannot be asked, nothing is sent: a lost look-up used to be read as "not there".
        const found = await findPost(ask, row.id);
        if (!found.ok) return json({ ok: false, error: "Could not check Post For Me for an earlier attempt, so nothing was sent. Try again." }, 502);
        if (found.hit) {
          const adopted = applyCreateResponse({ ...existing }, found.hit, new Date().toISOString());
          await db.from("instagram_uploads").update({ status: adopted.status, post_id: adopted.post_id, error: "", options: adopted.options, updated_at: adopted.updated_at }).eq("id", row.id);
          return json({ ok: true, id: adopted.id, status: adopted.status, scheduled_for: adopted.scheduled_for, row: publicRow(adopted) });
        }
        // Not there yet may only mean not there YET. 503, not a 4xx: the page keeps this press's key.
        if (stillSending(existing, Date.now())) return json(STILL_SENDING, 503);
        if (mayStillArrive(existing, Date.now())) return json(MAY_STILL_ARRIVE, 503);
        if (await cardIsSample(db, row.options)) return json(SAMPLE_BODY, 409);
        // Its card may have gone out by another press since this one failed: ask, as a first press does.
        if (row.options.card_id && body.again !== true) {
          const tries = await cardTries(db, row.options);
          const nets = alreadyOut(tries.instagram.filter((r: any) => r.id !== row.id), tries.tiktok.filter((r: any) => r.id !== row.id), networksOf(row));
          if (nets.length) return json(alreadyOutBody(nets), 409);
        }
        // Two presses arriving together both got this far: only the one that takes the row sends.
        const { data: taken, error: rErr } = await db.from("instagram_uploads").update({ status: row.status, error: "", options: row.options, updated_at: row.updated_at }).eq("id", row.id).eq("updated_at", existing.updated_at).select("id");
        if (rErr) throw rErr;
        if (!taken || !taken.length) return json(STILL_SENDING, 503);
      } else {
        if (await cardIsSample(db, row.options)) return json(SAMPLE_BODY, 409);
        // The card may have gone out already, on some or all of these networks ("Facebook didn't go out, Try again" sent the
        // Instagram a second time). The page then asks, and sends only the rest, or everything with again: true.
        if (row.options.card_id && body.again !== true) {
          const tries = await cardTries(db, row.options);
          const nets = alreadyOut(tries.instagram, tries.tiktok, networksOf(row));
          if (nets.length) return json(alreadyOutBody(nets), 409);
        }
        const { error: insErr } = await db.from("instagram_uploads").insert(row);
        if (insErr) throw insErr;
      }
      if (row.options.card_id && sentAlongside(await cardTries(db, row.options), networksOf(row), row.id, body.again === true, Date.now())) {
        // Nothing was sent: our row goes back to what it was, or says so.
        // Every network of the row, not only the first: a part left "uploading" would read as still on its way.
        const was = existing || { ...markCancelled(row, row.updated_at), error: SAME_MOMENT_NOTE };
        const { error: backErr } = await db.from("instagram_uploads").update({ status: was.status, error: was.error, options: was.options, updated_at: was.updated_at }).eq("id", row.id);
        if (backErr) throw backErr;
        return json(SAME_MOMENT, 503);
      }
      const next = applyCreateResponse(row, await createPost(ask, postBody), new Date().toISOString());
      const { error: upErr } = await db.from("instagram_uploads").update({
        status: next.status, post_id: next.post_id, error: next.error, posted_at: next.posted_at, options: next.options, updated_at: next.updated_at,
      }).eq("id", row.id);
      if (upErr) throw upErr;
      return json({ ok: next.status !== "failed", id: next.id, status: next.status, scheduled_for: next.scheduled_for, error: next.error || undefined, row: publicRow(next) });
    }

    if (action === "list") {
      const client = clean(body.client);
      let q = db.from("instagram_uploads").select("*").order("created_at", { ascending: false }).limit(LIST_LIMIT);
      if (client) q = q.eq("client", client);
      const { data, error } = await q;
      if (error) throw error;
      const rows = data || [];
      const stale = refreshCandidates(rows, Date.now(), REFRESH_PER_LIST).concat(rows.filter((r: any) => wantsFind(r, Date.now())).slice(0, 5));
      const fresh = new Map<string, any>();
      await Promise.all(stale.map(async (r: any) => { fresh.set(r.id, await refresh(r)); }));
      return json({ ok: true, rows: rows.map((r: any) => publicRow(fresh.get(r.id) || r)) });
    }

    if (action === "account_check") {
      const { data: profiles, error } = await db.from("client_profiles").select("slug,display_name,extra").is("archived_at", null);
      if (error) throw error;
      const account = expectedAccountId(findClientProfile(profiles || [], clean(body.clientName)));
      if (!account) return json({ ok: true, account: "", state: "", at: "" });
      return json({ ok: true, account, ...(await health(account)) });
    }

    if (action === "card_posts") {
      const slug = cardSlug(body.cardClient);
      if (!slug) return json({ ok: false, error: "cardClient required" }, 400);
      const since = new Date(Date.now() - CARD_POSTS_DAYS * 86400000).toISOString();
      const read = async (table: string, options: string) => {
        const { data, error } = await db.from(table).select("*").eq(`${options}->>card_client`, slug)
          .gte("created_at", since).order("created_at", { ascending: false }).limit(200);
        if (error) throw error;
        return data || [];
      };
      const [ig, tk] = await Promise.all([read("instagram_uploads", "options"), read("tiktok_uploads", "options_json")]);
      // Both queues are settled when somebody reads them, so here too: TikTok's results come by webhook, and one can be missed.
      const fresh = new Map<string, any>(), now = Date.now();
      const lost = (list: any[]) => list.filter((r: any) => wantsFind(r, now)).slice(0, 5);
      await Promise.all([
        ...refreshCandidates(ig, now, REFRESH_PER_LIST).concat(lost(ig)).map(async (r: any) => { fresh.set(r.id, await refresh(r)); }),
        ...[...new Set(tiktokCandidates(tk, now, REFRESH_PER_LIST).concat(lost(tk)))].map(async (r: any) => { fresh.set(r.id, await settleTiktokInTable(db, r, ask).then((x) => x.row)); }),
      ]);
      const rows = ig.map((r: any) => fresh.get(r.id) || r), tkRows = tk.map((r: any) => fresh.get(r.id) || r);
      // Posts still to go out to an Instagram that is signed out: the card says so before the day comes.
      const waiting = [...new Set(rows.filter((r: any) => r.status === "scheduled" && !r.options?.network).map((r: any) => clean(r.account_id)))].slice(0, 3) as string[];
      const out = new Set<string>();
      await Promise.all(waiting.map(async (id) => { if ((await health(id)).state) out.add(id); }));
      const said = (list: any[]) => list.map((r: any) => sayNoAnswer(r, now));
      return json({ ok: true, cards: cardPosts(said(rows), said(tkRows), out) });
    }

    if (action === "failed_cards") {
      const now = Date.now(), since = new Date(now - CARD_POSTS_DAYS * 86400000).toISOString(), due = now - FAILED_DAYS * 86400000;
      // Failed, or due and still without an answer, on any of the post's networks.
      const parts = ["options->facebook", "options->networks->youtube", "options->networks->linkedin"];
      const QUEUES = [
        ["instagram_uploads", "options", ["status", ...parts.map((p) => p + "->>status")].map((s) => s + ".eq.failed").join(",") + "," + unansweredFilter(now, parts)],
        ["tiktok_uploads", "options_json", "status.eq.failed," + unansweredFilter(now)],
      ];
      const failed = (await Promise.all(QUEUES.map(async ([table, key, which]) => {
        const { data, error } = await db.from(table).select("*").not(`${key}->>card_id`, "is", null).or(which)
          .gte("created_at", since).order("created_at", { ascending: false }).limit(300);
        if (error) throw error;
        return (data || []).filter((r: any) => Math.max(Date.parse(r.scheduled_for) || 0, Date.parse(r.created_at) || 0) > due);
      })));
      // Three lists of their own: when one cannot be read, the failed posts are told all the same, and the page keeps what it knew.
      const [changed, loose, missed] = await Promise.all([
        stillGoingOut(now).catch((e) => { console.error("still going out not read", e?.message || e); return undefined; }),
        looseOnes(now).catch((e) => { console.error("posts without a card not read", e?.message || e); return undefined; }),
        missedOnes(now, true).then((list) => list.filter((f: any) => f.out)).catch((e) => { console.error("missed networks not read", e?.message || e); return undefined; }),
      ]);
      const ids = [...new Set(failed.flatMap((rows, i) => rows.map((r: any) => clean(r[QUEUES[i][1]].card_id))))].slice(0, 200);
      if (!ids.length) return json({ ok: true, cards: [], changed, loose, missed });
      // Every try from those cards: one that went out after the failed one ends it.
      const [cards, ...tries] = await Promise.all([
        db.from("calendar_posts").select("client,id,name,status,scheduled_date").in("id", ids),
        ...QUEUES.map(([table, key]) => db.from(table).select("*").in(`${key}->>card_id`, ids).order("created_at", { ascending: false }).limit(1000)),
      ]);
      for (const r of [cards, ...tries]) if (r.error) throw r.error;
      // "Failed" on a post whose answer got lost is not known yet: it is asked for first, as the Calendar does.
      const [ig, tk] = await Promise.all(tries.map((r, i) => settled(r.data || [], i ? "tiktok" : "instagram", now)));
      return json({ ok: true, cards: failedCards(ig, tk, cards.data || [], now), changed, loose, missed });
    }

    if (action === "missed_networks") return json({ ok: true, missed: await missedOnes(Date.now()) });

    if (action === "skip_networks") {
      const id = clean(body.id), table = body.side === "tiktok" ? "tiktok_uploads" : "instagram_uploads";
      if (!id) return json({ ok: false, error: "id required" }, 400);
      const { data: row, error } = await db.from(table).select("*").eq("id", id).maybeSingle();
      if (error) throw error;
      if (!row) return json({ ok: false, error: "not found" }, 404);
      const kept = await skipNetworks(db, row, body.networks);
      return kept ? json({ ok: true }) : json({ ok: false, error: "networks required" }, 400);
    }

    if (action === "post_seen") {
      const id = clean(body.id), table = body.side === "tiktok" ? "tiktok_uploads" : "instagram_uploads";
      if (!id) return json({ ok: false, error: "id required" }, 400);
      const { data: row, error } = await db.from(table).select("*").eq("id", id).maybeSingle();
      if (error) throw error;
      if (!row) return json({ ok: false, error: "not found" }, 404);
      return json({ ok: await noteSeen(db, row, Date.now()) });
    }

    if (action === "let_go") {
      const ref = cardRef(body);
      if (!ref.card_id) return json({ ok: false, error: "cardClient and cardId required" }, 400);
      return json({ ok: true, posts: await letGo(db, ref, Date.now()) });
    }

    // A post made from a card, or cancelled: its parts go to Scheduled, or back to Approved.
    if (action === "card_scheduled" || action === "card_unscheduled") {
      const back = action === "card_unscheduled";
      const id = clean(body.id), table = body.side === "tiktok" ? "tiktok_uploads" : "instagram_uploads";
      if (!id) return json({ ok: false, error: "id required" }, 400);
      const { data: row, error } = await db.from(table).select("*").eq("id", id).maybeSingle();
      if (error) throw error;
      if (!row) return json({ ok: false, error: "not found" }, 404);
      // The person's own key and name go along, so each function decides and records this as their click.
      const anon = Deno.env.get("SUPABASE_ANON_KEY") || "";
      const call = async (name: string, payload: unknown) => {
        const headers: Record<string, string> = { "Content-Type": "application/json", apikey: anon, Authorization: `Bearer ${anon}` };
        for (const h of ["x-syncview-key", "x-syncview-actor", "x-syncview-role"]) { const v = req.headers.get(h); if (v) headers[h] = v; }
        try {
          const r = await fetch(`${supabaseUrl}/functions/v1/${name}`, { method: "POST", headers, body: JSON.stringify(payload), signal: AbortSignal.timeout(30000) });
          const answer = await r.json().catch(() => ({})) as Record<string, unknown>;
          return { ok: r.ok && answer.ok === true, conflict: answer.conflict === true };
        } catch { return { ok: false, conflict: false }; }
      };
      const out = await (back ? moveBack : moveToScheduled)({
        card: async (client: string, card: string) => {
          const { data, error: e } = await db.from("calendar_posts").select(CARD_FIELDS.join(",")).eq("client", client).eq("id", card).limit(2);
          if (e) throw e;
          return data && data.length === 1 ? data[0] : null;
        },
        items: async (ids: string[]) => {
          const { data, error: e } = await db.from("deliverables").select("id,status,updated_at").in("id", ids);
          if (e) throw e;
          return Object.fromEntries((data || []).map((d: any) => [d.id, d]));
        },
        held: async (client: string, card: string) => {
          const { data, error: e } = await db.rpc("calendar_auto_posted_trial_holds", { p_client: client, p_post_id: card });
          if (e) throw e;
          return data === true;
        },
        push: (p: any) => call("production-write", {
          operation: "status", surface: "calendar", entity: "deliverable", id: p.deliverable_id, status: back ? "approved" : "scheduled",
          request_id: `card-upload:${back ? "back:" : ""}${id}:${p.component}:${p.expected_updated_at}`.replace(/[^a-zA-Z0-9:_-]/g, "-").slice(0, 200),
          source_edited_at: new Date().toISOString(), expected_status: p.expected_status, expected_updated_at: p.expected_updated_at,
        }),
        save: (client: string, card: string, patch: Record<string, unknown>, baseAt: string) =>
          call("calendar-upsert", { client, post: { id: card, ...patch }, comments_base_at: baseAt }),
        note: (r: any, lanes: string[]) => noteMoved(db, r, lanes),
        tries: (client: string, card: string) => cardTries(db, { card_client: client, card_id: card }),
      }, row);
      return json({ ok: true, ...out });
    }

    if (action === "status" || action === "cancel") {
      const id = clean(body.id);
      if (!id) return json({ ok: false, error: "id required" }, 400);
      const { data: row, error } = await db.from("instagram_uploads").select("*").eq("id", id).maybeSingle();
      if (error) throw error;
      if (!row) return json({ ok: false, error: "not found" }, 404);
      if (action === "status") return json({ ok: true, row: publicRow(await refresh(row)) });
      if (row.status !== "scheduled" || !row.post_id) return json({ ok: false, error: "Only a scheduled post can be cancelled." }, 409);
      const outcome = await cancelInPostForMe((m: string, p: string) => pfm(pfmKey, m, p), row.post_id);
      if (outcome === "already_posted") {
        try { await refresh(row); } catch (_e) { /* the next list or status read settles the row */ }
        return json({ ok: false, error: "Already posted, could not cancel." }, 409);
      }
      if (outcome !== "cancelled") return json({ ok: false, error: "Post For Me did not cancel the post. Try again." }, 502);
      const cancelled = markCancelled(row, new Date().toISOString());
      const { error: upErr } = await db.from("instagram_uploads").update({ status: "cancelled", options: cancelled.options, updated_at: cancelled.updated_at }).eq("id", id);
      if (upErr) throw upErr;
      return json({ ok: true, row: publicRow(cancelled) });
    }

    return json({ ok: false, error: "unknown action" }, 400);
  } catch (e) {
    return json({ ok: false, error: e instanceof Error ? e.message : String(e) }, 500);
  }
}));
