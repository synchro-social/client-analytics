// robot-posts-live: once a day, does each posted card really show on the client's public Instagram and TikTok?
// (docs/ops/repairs/2026-12-31-posts-really-live.md). Called every 2 minutes from 14:00 to 15:59 UTC by pg_cron through pg_net
// (supabase/migrations/20261231000000_posts_live.sql), a few accounts at a time. Rules: ../_shared/posts-live.mjs.
//
// SILENT: it writes only post_live_reads and post_live_checks. No card, no Today line, no message to anyone.
// OFF unless the runtime flag posts_live_check says {"on": true}.
// PAID READS: one Scrape Creators call per claimed account. The claim (post_live_claim) counts the attempt BEFORE the call and
// hands out none past the day's limit, which the database holds at 80 whatever the flag says.
// Keys: MONITORING_WATCHDOG_KEY (signs the timer's call) and SCRAPECREATORS_API_KEY, both already in use. Answers are counts only.
import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { timingSafeEqual } from "../_shared/staff-role-auth.ts";
import { buildRobotHandler, KEY_HEADER } from "../_shared/robot-timer.mjs";
import { configured } from "../_shared/analytics-weekly-followers.mjs";
import { readPostsScrapeCreators } from "../_shared/analytics-weekly-posts.mjs";
import { findClientProfile } from "../_shared/tiktok-queue.mjs";
import { cardsToCheck, countedAt, decide, LOOK_BACK_DAYS, linksOnly, needsSecondLook, olderPosts, PER_TICK, readTiktokEmbed, withSecondLook } from "../_shared/posts-live.mjs";

const env = (k: string) => (Deno.env.get(k) || "").trim();
const FETCH_MS = 25000;
const HANDLE = { instagram: "instagram_handle", tiktok: "tiktok_handle" } as Record<string, string>;
// deno-lint-ignore no-explicit-any
type Any = any;

function rows(r: { data: Any; error: unknown }, what: string): Any[] {
  if (r.error) throw new Error(what + "_failed");
  return r.data || [];
}

// Never throws and never says the address or the key.
async function get(url: string, headers: Record<string, string>, as: "json" | "text"): Promise<{ status: number; body: Any; net?: string }> {
  try {
    const r = await fetch(url, { headers, signal: AbortSignal.timeout(FETCH_MS) });
    return { status: r.status, body: await (as === "json" ? r.json().catch(() => null) : r.text()) };
  } catch (e) {
    return { status: 0, body: null, net: e instanceof Error && e.name === "TimeoutError" ? "timeout" : "network_error" };
  }
}

async function readPage(network: string, handle: string): Promise<{ posts?: Any[]; error_class?: string }> {
  const name = encodeURIComponent(handle.replace(/^@/, ""));
  const path = network === "instagram" ? `/v2/instagram/user/posts?handle=${name}` : `/v3/tiktok/profile/videos?handle=${name}&sort_by=latest`;
  const r = await get("https://api.scrapecreators.com" + path, { "x-api-key": env("SCRAPECREATORS_API_KEY") }, "json");
  return r.net ? { error_class: r.net } : readPostsScrapeCreators(network, r.status, r.body);
}

async function readEmbed(handle: string): Promise<{ posts?: Any[]; error_class?: string }> {
  const r = await get(`https://www.tiktok.com/embed/@${encodeURIComponent(handle.replace(/^@/, ""))}`, { "User-Agent": "Mozilla/5.0" }, "text");
  return r.net ? { error_class: r.net } : readTiktokEmbed(r.status, r.body, handle);
}

async function checkOne(db: Any, q: Any): Promise<string> {
  const { day, client_slug: slug, network } = q, from = new Date(Date.parse(day) - (LOOK_BACK_DAYS + 6) * 86400000).toISOString();
  const done = async (patch: Record<string, unknown>) => {
    const { error } = await db.from("post_live_reads").update({ lease_until: null, updated_at: new Date().toISOString(), ...patch }).eq("day", day).eq("client_slug", slug).eq("network", network);
    if (error) throw new Error("read_not_saved");
  };
  // Everything that is free is read first: a database that does not answer costs nothing.
  const [profiles, cards, trials, sent, before] = await Promise.all([
    db.from("client_profiles").select("slug,display_name," + HANDLE[network]).eq("slug", slug).limit(1).then((r: Any) => rows(r, "profile")),
    db.from("calendar_posts").select("id,name,status,sample,scheduled_date,caption,caption_alt,platforms").eq("client", slug).eq("status", "Posted")
      .gte("scheduled_date", from.slice(0, 10)).lt("scheduled_date", day).order("id").limit(500).then((r: Any) => rows(r, "cards")),
    db.from("trial_reel_cards").select("post_id").eq("client", slug).eq("trial_only", true).then((r: Any) => rows(r, "trials")),
    // These rows carry the client's display name, not its slug, so they are matched below as the posting pages do.
    network !== "tiktok" ? [] : db.from("tiktok_uploads").select("client,title,options_json,posted_at,scheduled_for").eq("status", "posted")
      .gte("posted_at", from).order("posted_at", { ascending: false }).limit(1000).then((r: Any) => rows(r, "sent")),
    db.from("post_live_checks").select("card_id,card_day,state,reason,url,posted_at,score,views,likes,comments,first_found_at,misses,checked_at").eq("client_slug", slug).eq("network", network).order("card_day", { ascending: false }).limit(1000).then((r: Any) => rows(r, "before")),
  ]);
  const handle = String(profiles[0]?.[HANDLE[network]] || "").trim();
  if (!configured(handle)) { await done({ state: "failed", error_class: "no_account" }); return "no_account"; }
  const mine = cardsToCheck(network, { cards, trialOnly: trials.map((t: Any) => t.post_id), sent: sent.filter((u: Any) => findClientProfile(profiles, u.options_json?.card_client || u.client)) }, day);

  const page = await readPage(network, handle);
  if (!page.posts) { await done({ state: "failed", error_class: page.error_class || "provider_error" }); return "failed"; }
  let answers = decide(mine, page.posts, before), second = null;
  if (needsSecondLook(network, answers)) {
    const embed = await readEmbed(handle);
    second = embed.posts ? "ok" : embed.error_class || "provider_error";
    answers = withSecondLook(mine, answers, embed, before);
  }
  const now = new Date().toISOString(), was = new Map(before.map((b: Any) => [b.card_id, b]));
  const all = [...answers, ...olderPosts(before, page.posts, answers)];
  if (all.length) {
    const { error } = await db.from("post_live_checks").upsert(all.map((a: Any) => {
      const b = was.get(a.card_id) as Any;
      return { ...a, client_slug: slug, network, checked_at: countedAt(a, page.posts || [], b, now), first_found_at: b?.first_found_at || (a.state === "found" ? now : null), misses: a.state === "not_found" || a.state === "gone" ? (b?.misses || 0) + 1 : 0 };
    }), { onConflict: "client_slug,card_id,network" });
    if (error) throw new Error("checks_not_saved");
  }
  await done({ state: "ok", error_class: null, second_look: second, posts: page.posts.length, cards: mine.length });
  return "ok";
}

// The links of December (the owner's yes, 30 Dec 2026), from the posts the Monday numbers already stored: no provider is asked,
// so it costs nothing. It adds what it finds and changes no answer that is already there, so it can run twice.
//   {"action":"run","december":true}
const DECEMBER = ["2026-12-01", "2026-12-31"];
async function december(db: Any) {
  const all = async (what: string, page: (from: number, to: number) => Any) => {
    const out: Any[] = [];
    for (let at = 0; ; at += 1000) {
      const part = rows(await page(at, at + 999), what);
      out.push(...part);
      if (part.length < 1000) return out;
    }
  };
  const [clients, profiles, cards, trials, sent, posts, before] = await Promise.all([
    all("clients", (a, b) => db.from("clients").select("slug").eq("kind", "client").eq("active", true).order("slug").range(a, b)),
    all("profiles", (a, b) => db.from("client_profiles").select("slug,display_name").is("archived_at", null).order("slug").range(a, b)),
    all("cards", (a, b) => db.from("calendar_posts").select("client,id,name,status,sample,scheduled_date,caption,caption_alt,platforms").eq("status", "Posted")
      .gte("scheduled_date", DECEMBER[0]).lte("scheduled_date", DECEMBER[1]).order("client").order("id").range(a, b)),
    all("trials", (a, b) => db.from("trial_reel_cards").select("client,post_id").eq("trial_only", true).order("client").order("post_id").range(a, b)),
    all("sent", (a, b) => db.from("tiktok_uploads").select("id,client,title,options_json,posted_at,scheduled_for").eq("status", "posted").gte("posted_at", "2026-11-25").order("id").range(a, b)),
    all("posts", (a, b) => db.from("analytics_weekly_top_posts").select("client_slug,week_of,platform,url,title,posted_at,views,likes,comments").in("platform", ["instagram", "tiktok"]).gte("posted_at", "2026-11-25").order("client_slug").order("url").order("week_of").range(a, b)),
    all("before", (a, b) => db.from("post_live_checks").select("card_id,client_slug,network,url").order("client_slug").order("card_id").order("network").range(a, b)),
  ]);
  const now = new Date().toISOString(), today = now.slice(0, 10), end = today <= DECEMBER[1] ? today : "2027-01-01", added: Record<string, number> = { instagram: 0, tiktok: 0 };
  for (const { slug } of clients) for (const network of ["instagram", "tiktok"]) {
    const mine = cardsToCheck(network, {
      cards: cards.filter((c) => c.client === slug), trialOnly: trials.filter((t) => t.client === slug).map((t) => t.post_id),
      sent: network === "tiktok" ? sent.filter((u) => findClientProfile(profiles, u.options_json?.card_client || u.client)?.slug === slug) : [],
    } as Any, end, DECEMBER[0]);
    const page = [...new Map(posts.filter((p) => p.client_slug === slug && p.platform === network).map((p) => [p.url, p])).values()];
    const found = linksOnly(mine, page, before.filter((b) => b.client_slug === slug && b.network === network));
    if (!found.length) continue;
    // These numbers were counted on that Monday, not now.
    const monday = new Map(page.map((p) => [p.url, p.week_of]));
    const { error } = await db.from("post_live_checks").upsert(found.map((a: Any) => ({ ...a, client_slug: slug, network, checked_at: monday.get(a.url) || DECEMBER[0], first_found_at: now, misses: 0 })), { onConflict: "client_slug,card_id,network", ignoreDuplicates: true });
    if (error) throw new Error("links_not_saved");
    added[network] += found.length;
  }
  return { ok: true, added };
}

async function run(body: Record<string, unknown> = {}) {
  const db: Any = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  if (body.december === true) return await december(db);
  // The claim itself checks the switch and the day's limit, in one place and under one lock.
  const claimed = rows(await db.rpc("post_live_claim", { p_limit: PER_TICK }), "claim");
  const results: Record<string, number> = {};
  // One after the other for TikTok's own page, which refuses several at once.
  for (const q of claimed) {
    let r = "error";
    try { r = await checkOne(db, q); } catch (e) { console.error("posts live read failed", e instanceof Error ? e.message : "error"); }
    results[r] = (results[r] || 0) + 1;
  }
  return { ok: true, claimed: claimed.length, results };
}

Deno.serve(buildRobotHandler({
  name: "robot-posts-live",
  keyOk: (req: Request) => {
    const secret = env("MONITORING_WATCHDOG_KEY"), given = (req.headers.get(KEY_HEADER) || "").trim();
    return secret.length >= 32 && !!given && timingSafeEqual(given, secret);
  },
  ready: () => ["MONITORING_WATCHDOG_KEY", "SCRAPECREATORS_API_KEY"].filter((k) => !env(k)),
  run,
}));
