// analytics-read — one client's analytics rows from the Supabase mirror of the
// Sheets (docs/plans/2026-09-24-sheets-to-supabase.md, Phase 1).
//
// NOT YET USED BY THE PAGE. Phase 2 switches the site to it behind a flag.
//
// Access (owner decision 2026-09-25): the caller is either a staff member,
// proven by a role key in X-Syncview-Key, or a client, proven by the link
// token for exactly that client (client_access.review_token, active client
// only, strict: no permissive fallback). Either way the answer holds ONE
// client's rows. The tables have RLS on with no policies and no browser
// grants, so this function (service_role) is the only reader.
//
// Staff reads work while analytics_mirror_read_enabled is off, so parity and
// timing can be checked before any client depends on it; client-link reads
// need the flag on.
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2.49.8";
import { authorizeStaffKey, timingSafeEqual } from "../_shared/staff-role-auth.ts";
import {
  clientSlug,
  profileForClientLink,
  topVideosCutoff,
} from "../_shared/sheets-mirror.mjs";
import { withStaffPass } from "../_shared/staff-pass.ts";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  // Browsers may reuse a preflight answer for 2 hours (Chrome's cap) instead of re-asking every 5 s.
  "Access-Control-Max-Age": "7200",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-syncview-key, x-syncview-client-token",
  "Cache-Control": "no-store",
};

const PAGE = 1000; // PostgREST returns at most this many rows per request
const READ_DATASETS = ["metrics", "top_videos", "market_research_briefs", "content_summaries", "client_profile"] as const;
type ReadDataset = typeof READ_DATASETS[number];
type JsonMap = Record<string, unknown>;
// What the admin list returns: every profile field, the provenance columns,
// and nothing internal (row_hash is a copy-job detail).
const CLIENT_PROFILE_ADMIN_COLUMNS = "slug,display_name,email,competitors,keywords,specific_keywords,content_description,instagram_handle,tiktok_handle,youtube_channel_id,slack_channel_id,creative_channel_id,upload_post_profile,postforme_account_id,extra,source,sheet_synced_at,archived_at,created_at,updated_at,updated_by";
// The Slack person "Notify client" tags (migrations/2026-10-23-client-slack-mention.sql).
// Selected only once a probe finds the column, so the Clients tab keeps loading
// before that migration is applied. A found column is remembered; a missing one
// is asked again on the next call, so applying it needs no redeploy.
const SLACK_MENTION_COLUMN = "slack_mention_user_id";
let slackMentionColumnSeen = false;
async function clientProfileAdminColumns(supabase: SupabaseClient): Promise<string> {
  if (!slackMentionColumnSeen) {
    const { error } = await supabase.from("client_profiles").select(SLACK_MENTION_COLUMN).limit(1);
    slackMentionColumnSeen = !error;
  }
  return slackMentionColumnSeen ? CLIENT_PROFILE_ADMIN_COLUMNS + "," + SLACK_MENTION_COLUMN : CLIENT_PROFILE_ADMIN_COLUMNS;
}

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

function clean(v: unknown): string {
  return String(v == null ? "" : v).trim();
}

// On for everyone with {"enabled": true}; on for named clients only with
// {"enabled": false, "clients": ["<slug>"]}, so one test client can use the
// mirror while the flag stays off for the rest.
async function flagValue(supabase: SupabaseClient, key: string): Promise<JsonMap> {
  const { data } = await supabase.from("syncview_runtime_flags").select("value").eq("key", key).maybeSingle();
  return data && data.value && typeof data.value === "object" ? data.value as JsonMap : {};
}
function flagOnFor(v: JsonMap, slug: string): boolean {
  if (v.enabled === true) return true;
  return Array.isArray(v.clients) && v.clients.map(clean).includes(slug);
}
// The roster switch (Sheets move, slice 1: docs/ops/ROSTER_PAGE_SWITCH_STEPS.md): with
// "roster": "database" a client link may read its OWN profile row even when the numbers
// read is not on for it, so its page never downloads the Clients Info tab. Only a call
// asking for client_profile alone qualifies; the link token is still checked.
function rosterProfileOnly(v: JsonMap, datasets: string[]): boolean {
  return v.roster === "database" && datasets.length === 1 && datasets[0] === "client_profile";
}

// Pages through a query until a short page comes back.
async function readAll(
  build: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>,
): Promise<unknown[]> {
  const rows: unknown[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw error;
    const page = data || [];
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}

// Pages through a table in parallel: the first page brings the total, the
// rest are fetched a few at a time. The staff overview reads every client, so
// the sequential readAll above would cost one round trip per 1000 rows.
async function readAllParallel(
  build: (from: number, to: number, count: boolean) => PromiseLike<{ data: unknown[] | null; error: unknown; count?: number | null }>,
): Promise<unknown[]> {
  const first = await build(0, PAGE - 1, true);
  if (first.error) throw first.error;
  const rows: unknown[][] = [first.data || []];
  const total = Number(first.count || 0);
  const starts: number[] = [];
  for (let from = PAGE; from < total; from += PAGE) starts.push(from);
  for (let i = 0; i < starts.length; i += 6) {
    const batch = await Promise.all(starts.slice(i, i + 6).map(async (from) => {
      const { data, error } = await build(from, from + PAGE - 1, false);
      if (error) throw error;
      return data || [];
    }));
    rows.push(...batch);
  }
  return rows.flat();
}

// Rows as one header plus arrays of values: the same data in roughly the size
// of the Sheet CSV, instead of repeating every column name on every row.
function columnar(columns: string[], rows: unknown[]): { columns: string[]; rows: unknown[][] } {
  return { columns, rows: (rows as JsonMap[]).map((r) => columns.map((c) => r[c] ?? null)) };
}

// JSON, gzipped when the caller accepts it (every browser does). The staff
// answers are megabytes of repetitive text, which compresses about tenfold.
async function jsonMaybeGzip(req: Request, obj: unknown): Promise<Response> {
  const text = JSON.stringify(obj);
  if (!/\bgzip\b/.test(req.headers.get("accept-encoding") || "") || typeof CompressionStream !== "function") {
    return new Response(text, { status: 200, headers: { ...CORS, "Content-Type": "application/json" } });
  }
  const gz = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(gz, {
    status: 200,
    headers: { ...CORS, "Content-Type": "application/json", "Content-Encoding": "gzip", "Vary": "Accept-Encoding" },
  });
}

const METRICS_COLUMNS = ["date", "client_name", "ig_followers", "ig_avg_views", "ig_avg_likes", "tiktok_followers",
  "tiktok_avg_plays", "yt_subscribers", "yt_total_views", "ig_views_gained_today", "tiktok_plays_gained_today",
  "ig_views_this_month", "tiktok_plays_this_month", "yt_views_gained_today", "yt_shorts_views", "yt_longs_views",
  "analytics_receipt"];
const TOP_VIDEO_COLUMNS = ["scraped_date", "client_name", "platform", "period", "rank", "caption", "video_url", "views",
  "likes", "comments", "shares"];
// The Clients Info columns the staff pages read, under their Sheet names.
const STAFF_PROFILE_COLUMNS = "slug,display_name,email,competitors,keywords,specific_keywords,content_description,"
  + "instagram_handle,tiktok_handle,youtube_channel_id,slack_channel_id,creative_channel_id,roam_channel_id,"
  + "upload_post_profile,postforme_account_id,extra";

// The newest complete whole-dataset receipt per dataset: proof the copy of
// every client finished, which the staff pages need before trusting a read.
async function snapshotReceipts(supabase: SupabaseClient, names: string[]): Promise<JsonMap> {
  const found = await Promise.all(names.map(async (dataset) => {
    const { data, error } = await supabase.from("analytics_ingest_receipts")
      .select("source,run_id,rows_received,rows_written,complete,full_snapshot,created_at")
      .eq("dataset", dataset).eq("complete", true).eq("full_snapshot", true)
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (error) throw error;
    return [dataset, data || null] as const;
  }));
  return Object.fromEntries(found);
}

// The newest COMPLETE receipt that proves this client was covered: either a
// call that listed this client, or a whole-dataset copy (backfill, daily
// Clients Info copy). A receipt for other clients never vouches for this one,
// so Phase 2 can trust "empty + covered" as a real "no rows".
async function coveringReceipts(supabase: SupabaseClient, slug: string): Promise<JsonMap> {
  const names = ["metrics", "top_videos", "market_research_briefs", "content_summaries", "client_profiles"];
  const cols = "source,run_id,run_part,rows_received,rows_written,complete,full_snapshot,created_at";
  const newest = async (dataset: string, narrow: (q: any) => any) => {
    const { data, error } = await narrow(supabase.from("analytics_ingest_receipts").select(cols)
      .eq("dataset", dataset).eq("complete", true))
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (error) throw error;
    return data as JsonMap | null;
  };
  const found = await Promise.all(names.map(async (dataset) => {
    const [forClient, snapshot] = await Promise.all([
      newest(dataset, (q) => q.contains("client_slugs", [slug])),
      newest(dataset, (q) => q.eq("full_snapshot", true)),
    ]);
    const pick = [forClient, snapshot].filter(Boolean)
      .sort((x, y) => String(y!.created_at).localeCompare(String(x!.created_at)))[0] || null;
    return [dataset, pick] as const;
  }));
  return Object.fromEntries(found);
}

async function clientTokenValid(supabase: SupabaseClient, slug: string, token: string): Promise<boolean> {
  if (!slug || !token) return false;
  const { data, error } = await supabase
    .from("client_access")
    .select("slug,review_token,client:clients!inner(slug,active)")
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw error;
  const raw = (data as JsonMap | null)?.client;
  const client = (Array.isArray(raw) ? raw[0] : raw) as JsonMap | null | undefined;
  const stored = clean((data as JsonMap | null)?.review_token);
  const active = !!client && client.active === true && clean(client.slug) === slug;
  return active && !!stored && timingSafeEqual(token, stored);
}

Deno.serve(withStaffPass(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  const started = performance.now();
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) return json({ ok: false, error: "server_not_configured" }, 500);

    const body = await req.json().catch(() => ({})) as JsonMap;

    // Clients admin tab (read-only, step 1 of the plan's "Later: a Clients
    // admin tab"): every client's profile row, active and archived, for ADMIN
    // staff only. Never reachable by a client link token, and never by the
    // smm or creative role keys.
    if (clean(body.action) === "list_client_profiles") {
      const staffKey = clean(req.headers.get("x-syncview-key"));
      if (!staffKey || !authorizeStaffKey(staffKey, ["admin"]).ok) return json({ ok: false, error: "unauthorized" }, 401);
      const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });
      const columns = await clientProfileAdminColumns(supabase);
      const rows = await readAll((a, b) => supabase.from("client_profiles").select(columns)
        .order("display_name").order("slug").range(a, b));
      const { data: authority } = await supabase.from("syncview_runtime_flags").select("value")
        .eq("key", "client_profiles_authority").maybeSingle();
      return json({
        ok: true,
        principal: "staff",
        authority: authority && typeof authority.value === "object" ? authority.value : null,
        clients: rows,
        elapsed_ms: Math.round(performance.now() - started),
      });
    }

    // Staff pages that show every client (the Analytics overview, and the
    // per-client pages' videos and briefs): the whole roster in one answer.
    // Any staff role key; never a client link token. Works whatever the read
    // flag says, like the one-client staff read, so it can be checked first.
    const scope = clean(body.scope);
    if (scope === "overview" || scope === "extras") {
      const staffKey = clean(req.headers.get("x-syncview-key"));
      if (!staffKey || !authorizeStaffKey(staffKey, ["admin", "smm", "creative"]).ok) {
        return json({ ok: false, error: "unauthorized" }, 401);
      }
      const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });
      if (scope === "overview") {
        // metrics: false = the client list alone, for staff pages that show no
        // numbers (Analytics is hidden). Anything else reads both, as before.
        const [metrics, profiles, receipts] = await Promise.all([
          body.metrics === false ? Promise.resolve([]) : readAllParallel((a, b, count) => supabase.from("analytics_metrics")
            .select(METRICS_COLUMNS.join(","), count ? { count: "exact" } : undefined)
            .order("date").order("seq").range(a, b)),
          readAll((a, b) => supabase.from("client_profiles").select(STAFF_PROFILE_COLUMNS)
            .is("archived_at", null).order("slug").range(a, b)),
          snapshotReceipts(supabase, ["metrics", "client_profiles"]),
        ]);
        const latest = (metrics as JsonMap[]).reduce((m, r) => (String(r.date) > m ? String(r.date) : m), "");
        return await jsonMaybeGzip(req, {
          ok: true, principal: "staff", scope, receipts, latest_metrics_date: latest || null,
          data: { metrics: columnar(METRICS_COLUMNS, metrics), client_profiles: profiles },
          elapsed_ms: Math.round(performance.now() - started),
        });
      }
      const cutoff = topVideosCutoff();
      const [videos, briefs, summaries, receipts] = await Promise.all([
        readAllParallel((a, b, count) => supabase.from("analytics_top_videos")
          .select(TOP_VIDEO_COLUMNS.join(","), count ? { count: "exact" } : undefined)
          .gte("scraped_date", cutoff).order("scraped_date").order("seq").range(a, b)),
        readAll((a, b) => supabase.from("analytics_market_research_briefs")
          .select("id,client_name,date,raw_json,raw_json_2,raw_json_3").order("id").range(a, b)),
        readAll((a, b) => supabase.from("analytics_content_summaries")
          .select("date,client_name,bullets").order("seq").range(a, b)),
        snapshotReceipts(supabase, ["top_videos", "market_research_briefs", "content_summaries"]),
      ]);
      return await jsonMaybeGzip(req, {
        ok: true, principal: "staff", scope, receipts, top_videos_since: cutoff,
        data: {
          top_videos: columnar(TOP_VIDEO_COLUMNS, videos),
          market_research_briefs: briefs,
          content_summaries: summaries,
        },
        elapsed_ms: Math.round(performance.now() - started),
      });
    }

    const slug = clientSlug(body.slug || body.client_slug || body.client);
    if (!slug) return json({ ok: false, error: "missing_client" }, 400);
    const asked = Array.isArray(body.datasets) ? body.datasets.map(clean) : [...READ_DATASETS];
    const datasets = asked.filter((d): d is ReadDataset => (READ_DATASETS as readonly string[]).includes(d));
    if (!datasets.length) return json({ ok: false, error: "no_known_dataset" }, 400);

    const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });

    // Who is asking. A staff key wins; otherwise the client's own link token.
    const staffKey = clean(req.headers.get("x-syncview-key"));
    let principal: "staff" | "client" | null = null;
    if (staffKey) {
      const auth = authorizeStaffKey(staffKey, ["admin", "smm", "creative"]);
      if (!auth.ok) return json({ ok: false, error: "unauthorized" }, 401);
      principal = "staff";
    } else {
      const token = clean(req.headers.get("x-syncview-client-token") || body.token);
      const flag = await flagValue(supabase, "analytics_mirror_read_enabled");
      if (!flagOnFor(flag, slug) && !rosterProfileOnly(flag, datasets)) {
        return json({ ok: false, error: "mirror_read_disabled" }, 503);
      }
      if (!(await clientTokenValid(supabase, slug, token))) {
        return json({ ok: false, error: "fresh_link_required" }, 410);
      }
      principal = "client";
    }

    // The datasets are independent: fetch them, and the receipts, at once.
    const out: JsonMap = {};
    const cutoff = topVideosCutoff();
    const readers: Record<ReadDataset, () => Promise<unknown>> = {
      metrics: () => readAll((a, b) => supabase.from("analytics_metrics")
        .select("date,client_name,ig_followers,ig_avg_views,ig_avg_likes,tiktok_followers,tiktok_avg_plays,yt_subscribers,yt_total_views,ig_views_gained_today,tiktok_plays_gained_today,ig_views_this_month,tiktok_plays_this_month,yt_views_gained_today,yt_shorts_views,yt_longs_views,analytics_receipt")
        .eq("client_slug", slug).order("date").order("seq").range(a, b)),
      top_videos: () => readAll((a, b) => supabase.from("analytics_top_videos")
        .select("scraped_date,client_name,platform,period,rank,caption,video_url,views,likes,comments,shares")
        .eq("client_slug", slug).gte("scraped_date", cutoff).order("scraped_date").order("seq").range(a, b)),
      market_research_briefs: () => readAll((a, b) => supabase.from("analytics_market_research_briefs")
        .select("id,client_name,date,raw_json,raw_json_2,raw_json_3")
        .eq("client_slug", slug).order("id").range(a, b)),
      content_summaries: () => readAll((a, b) => supabase.from("analytics_content_summaries")
        .select("date,client_name,bullets")
        .eq("client_slug", slug).order("seq").range(a, b)),
      client_profile: async () => {
        const { data, error } = await supabase.from("client_profiles").select("*")
          .eq("slug", slug).is("archived_at", null).maybeSingle();
        if (error) throw error;
        return principal === "staff" ? (data || null) : profileForClientLink(data as JsonMap | null);
      },
    };
    const [values, receipts] = await Promise.all([
      Promise.all(datasets.map((d) => readers[d]())),
      coveringReceipts(supabase, slug),
    ]);
    datasets.forEach((d, i) => { out[d] = values[i]; });

    return json({
      ok: true,
      slug,
      principal,
      top_videos_since: datasets.includes("top_videos") ? cutoff : undefined,
      // A read with zero rows is a real "no rows" only when the dataset's
      // latest receipt is complete; the page decides from this (plan, Phase 2).
      receipts,
      data: out,
      elapsed_ms: Math.round(performance.now() - started),
    });
  } catch (e) {
    console.error("analytics-read failed", e instanceof Error ? e.message : String(e));
    return json({ ok: false, error: "read_failed" }, 500);
  }
}));
