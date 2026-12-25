// Supabase Edge Function: ads-hub-read
//
// Admin-only read API for the Ads Hub page (Kasper tab > More > Pipeline & Admin > Ads Hub).
// Reads the four locked ads_hub_* tables with the service role (none has anon or
// authenticated access) and returns daily rows, weekly reach, entities and the refresh
// stamp. Same gate as kasper-ad-performance-read: only the admin role key opens it.
// Logs counts only. Request handling lives in logic.mjs so Node tests can drive it.
//
// Deploys on merge (docs/ops/EF_AUTO_DEPLOY.md). The migration
// 20261123230000_ads_hub.sql must be applied first.

import { createClient } from "npm:@supabase/supabase-js@2";
import { authorizeStaffKey, staffAuthFailureStatus } from "../_shared/staff-role-auth.ts";
import { handle, KEEP_DAYS } from "./logic.mjs";
import { withStaffPass } from "../_shared/staff-pass.ts";

const PAGE = 1000;

// deno-lint-ignore no-explicit-any
async function fetchAll(supabase: any, table: string, columns: string, order: string, filter?: (q: any) => any) {
  const out: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = supabase.from(table).select(columns).order(order, { ascending: true }).range(from, from + PAGE - 1);
    if (filter) q = filter(q);
    const { data, error } = await q;
    if (error) throw new Error(table + ": " + error.message);
    out.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

Deno.serve(withStaffPass((req: Request) =>
  handle(req, {
    // Authenticate first; the service-role client is only built inside load().
    authorize: (key: string) => authorizeStaffKey(key, ["admin"]),
    failureStatus: staffAuthFailureStatus,
    load: async () => {
      const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      const since = new Date(Date.now() - KEEP_DAYS * 864e5).toISOString().slice(0, 10);
      const [daily, entities, weekly, logRes] = await Promise.all([
        fetchAll(supabase, "ads_hub_daily", "date,ad_id,campaign_id,adset_id,spend,impressions,reach,link_clicks,results,landing_page_views,video_plays,thruplays", "date", (q) => q.gte("date", since)),
        fetchAll(supabase, "ads_hub_entities", "kind,id,name,campaign_id,adset_id,effective_status,objective,daily_budget,created_time,result_label,frequency_7d,thumb", "id"),
        fetchAll(supabase, "ads_hub_weekly_reach", "week_start,level,entity_id,reach,spend", "week_start"),
        supabase.from("ads_hub_refresh_log").select("finished_at,ok,source,error").order("id", { ascending: false }).limit(20),
      ]);
      if (logRes.error) throw new Error("ads_hub_refresh_log: " + logRes.error.message);
      console.log(JSON.stringify({ fn: "ads-hub-read", daily: daily.length, entities: entities.length, weekly: weekly.length }));
      return { daily, entities, weekly, log: logRes.data || [] };
    },
  })
));
