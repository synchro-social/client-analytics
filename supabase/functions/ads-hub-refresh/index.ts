// Supabase Edge Function: ads-hub-refresh
//
// Pulls ad numbers from the Meta Marketing API into the locked ads_hub_* tables.
// No model is involved. Called every 3 hours by pg_cron (docs/ops/ADS_HUB.md) with the
// shared secret in x-ads-hub-cron, or by hand with the admin role key. Needs the secret
// META_ADS_TOKEN (ads_read on the ad account); without it the run is logged as failed
// and nothing else changes, so the page keeps showing the last good data.
//
// POST body (optional): {"backfill_days": 90} for the first fill.
// Logs counts only. The migration 20261123230000_ads_hub.sql must be applied first.

import { createClient } from "npm:@supabase/supabase-js@2";
import { authorizeStaffKey, timingSafeEqual } from "../_shared/staff-role-auth.ts";
import { refresh, scrub, TokenError } from "./logic.mjs";
import { withStaffPass } from "../_shared/staff-pass.ts";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-syncview-key, x-ads-hub-cron",
  "Cache-Control": "no-store",
};
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

async function thumbB64(url: string): Promise<string | null> {
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    const buf = new Uint8Array(await r.arrayBuffer());
    if (buf.length > 80000) return null; // the table caps a picture at 120k of text
    let bin = "";
    for (const b of buf) bin += String.fromCharCode(b);
    return "data:" + (r.headers.get("content-type") || "image/jpeg") + ";base64," + btoa(bin);
  } catch (_e) {
    return null;
  }
}

Deno.serve(withStaffPass(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

  const cron = Deno.env.get("ADS_HUB_CRON_SECRET") || "";
  const cronGiven = (req.headers.get("x-ads-hub-cron") || "").trim();
  const cronOk = !!cron && !!cronGiven && timingSafeEqual(cronGiven, cron);
  if (!cronOk) {
    const auth = authorizeStaffKey((req.headers.get("x-syncview-key") || "").trim(), ["admin"]);
    if (!auth.ok) return json({ ok: false, error: auth.role ? "forbidden" : "unauthorized" }, auth.role ? 403 : 401);
  }

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const source = "meta-marketing-api";
  const started = await supabase.from("ads_hub_refresh_log").insert({ source, ok: null }).select("id").single();
  const logId = started.data?.id;
  const finish = (ok: boolean, rows: number, error: string | null) =>
    logId ? supabase.from("ads_hub_refresh_log").update({ finished_at: new Date().toISOString(), ok, rows_written: rows, error }).eq("id", logId) : Promise.resolve();

  const token = Deno.env.get("META_ADS_TOKEN");
  if (!token) {
    await finish(false, 0, "META_ADS_TOKEN is not set");
    return json({ ok: false, error: "token_missing" }, 503);
  }

  let backfill = 0;
  try {
    const body = await req.json();
    backfill = Math.min(Math.max(Number(body?.backfill_days) || 0, 0), 400);
  } catch (_e) { /* no body is fine */ }

  try {
    const have = await supabase.from("ads_hub_entities").select("id").eq("kind", "ad").not("thumb", "is", null);
    const upsert = async (table: string, rows: Record<string, unknown>[], conflict: string) => {
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await supabase.from(table).upsert(rows.slice(i, i + 500).map((r) => ({ ...r, updated_at: new Date().toISOString() })), { onConflict: conflict });
        if (error) throw new Error(table + ": " + error.message);
      }
    };
    const res = await refresh({
      token,
      account: Deno.env.get("ADS_HUB_ACCOUNT_ID") || "24069488506082034",
      version: Deno.env.get("META_API_VERSION") || "v21.0",
      fetchJson: async (url: string, headers: Record<string, string>) => {
        const r = await fetch(url, { headers });
        return { status: r.status, body: await r.json().catch(() => ({})) };
      },
      now: () => new Date(),
      backfillDays: backfill || undefined,
      haveThumb: new Set((have.data || []).map((r: { id: string }) => r.id)),
      thumbB64,
      writeDaily: (rows: Record<string, unknown>[]) => upsert("ads_hub_daily", rows, "date,ad_id"),
      writeEntities: (rows: Record<string, unknown>[]) => upsert("ads_hub_entities", rows, "kind,id"),
      writeWeekly: (rows: Record<string, unknown>[]) => upsert("ads_hub_weekly_reach", rows, "week_start,level,entity_id"),
    });
    await finish(true, res.rows, null);
    console.log(JSON.stringify({ fn: "ads-hub-refresh", ...res }));
    return json({ ok: true, ...res });
  } catch (e) {
    const raw = e instanceof TokenError ? "TOKEN_EXPIRED: " + e.message : String((e as Error)?.message || e);
    const msg = scrub(raw, Deno.env.get("META_ADS_TOKEN"));
    await finish(false, 0, msg.slice(0, 500));
    return json({ ok: false, error: e instanceof TokenError ? "token_expired" : "refresh_failed" }, 502);
  }
}));
