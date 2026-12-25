// Supabase Edge Function: calendar-placeholder-write
//
// Writer for Calendar placeholders (staff only) and, since 7 Dec 2026, promo marks and day labels (switch calendar_marks)
// Staff-only writer for Calendar placeholders (migrations/2026-11-23-calendar-placeholders.sql):
// "something of this type is planned for this day". Actions: create, update (title, kind, date), delete.
// A placeholder is not a post, so nothing here touches calendar_posts, Production or Workload.
// The browser only offers it to staff on the calendar_placeholders_staff switch; this function checks
// that switch too, so a page that routes wrongly is refused out loud.
//
// Table applied by hand 2026-11-23 (migration held the first merge); this push releases the function.
//
// Required env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and the staff role key secrets the shared write auth reads.

import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import {
  authorizeBrowserWrite,
  browserWriteAuthResponse,
  normalizeBrowserWriteClient,
} from "../_shared/browser-write-auth.ts";
import { withStaffPass } from "../_shared/staff-pass.ts";

const FN = "calendar-placeholder-write";
const FLAG_KEY = "calendar_placeholders_staff";
const MARKS_FLAG_KEY = "calendar_marks";
const KINDS = ["Reel", "Carousel", "Talking head", "Podcast", "Photo", "Story", "Other"];
const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-syncview-key, x-syncview-actor, x-syncview-role, x-syncview-source, x-syncview-client-token",
  "Cache-Control": "no-store",
};

type JsonMap = Record<string, unknown>;

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}
function clean(v: unknown): string { return String(v == null ? "" : v).trim(); }
function cleanKind(v: unknown): string { const k = clean(v); return KINDS.includes(k) ? k : "Other"; }
function cleanLabel(v: unknown): string { return clean(v).replace(/\s+/g, " ").slice(0, 40); }
function cleanKey(v: unknown): string {
  const k = clean(v);
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(k)) throw new Error("bad id");
  return k;
}
function cleanTitle(v: unknown): string { return clean(v).slice(0, 80); }
function cleanDate(v: unknown): string {
  const d = clean(v).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d + "T00:00:00Z"))) throw new Error("scheduled_date must be YYYY-MM-DD");
  return d;
}
function cleanId(v: unknown): string {
  const id = clean(v);
  if (!/^ph_[A-Za-z0-9_-]{6,40}$/.test(id)) throw new Error("bad id");
  return id;
}
function newId(): string { return "ph_" + crypto.randomUUID().replace(/-/g, "").slice(0, 16); }

Deno.serve(withStaffPass(async (req: Request) => {
  const started = Date.now();
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);

  let client = "";
  let action = "";
  let outcome = "error";
  try {
    const body = JSON.parse(await req.text()) as JsonMap;
    client = normalizeBrowserWriteClient(body.client);
    if (!client) throw new Error("client required");
    action = clean(body.action);
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const principal = await authorizeBrowserWrite(supabase, req, client, FN);
    // Promo marks and day labels (Sidney, 7 Dec 2026) share this writer; they have their own switch, calendar_marks,
    // and a CLIENT may set a day label on its own calendar (never a promo mark). Everything else here stays staff only.
    if (action === "promo_set" || action === "day_label_set") {
      const { data: mflag } = await supabase.from("syncview_runtime_flags").select("value").eq("key", MARKS_FLAG_KEY).maybeSingle();
      const mv = (mflag && mflag.value && typeof mflag.value === "object" ? mflag.value : null) as JsonMap | null;
      if (!mv || mv.enabled === false) return json({ ok: false, error: "marks_not_enabled" }, 403);
      if (principal.kind !== "staff" && (action === "promo_set" || mv.clients !== true)) return json({ ok: false, error: "staff_only" }, 403);
      const mnow = new Date().toISOString();
      const mwho = clean(principal.actor).slice(0, 80);
      if (action === "promo_set") {
        const postId = cleanKey(body.post_id);
        if (body.on === true) {
          const { error } = await supabase.from("calendar_marks").upsert(
            { client, kind: "promo", key: postId, label: "", updated_by: mwho, updated_at: mnow }, { onConflict: "client,kind,key" });
          if (error) throw new Error("promo mark failed");
        } else {
          const { error } = await supabase.from("calendar_marks").delete().eq("client", client).eq("kind", "promo").eq("key", postId);
          if (error) throw new Error("promo mark failed");
        }
        outcome = "ok";
        return json({ ok: true, on: body.on === true });
      }
      const day = cleanDate(body.date);
      const label = cleanLabel(body.label);
      if (label) {
        const { error } = await supabase.from("calendar_marks").upsert(
          { client, kind: "day", key: day, label, updated_by: mwho, updated_at: mnow }, { onConflict: "client,kind,key" });
        if (error) throw new Error("day label failed");
      } else {
        const { error } = await supabase.from("calendar_marks").delete().eq("client", client).eq("kind", "day").eq("key", day);
        if (error) throw new Error("day label failed");
      }
      outcome = "ok";
      return json({ ok: true, label });
    }
    if (principal.kind !== "staff") return json({ ok: false, error: "staff_only" }, 403);

    // Kill switch: no `calendar_placeholders_staff` row (or enabled:false) means no writes. Which staff see the
    // "add" button is decided by the page from the same row ({ "staff": [ids] } or { "all": true }).
    const { data: flag } = await supabase.from("syncview_runtime_flags").select("value").eq("key", FLAG_KEY).maybeSingle();
    const v = (flag && flag.value && typeof flag.value === "object" ? flag.value : null) as JsonMap | null;
    if (!v || v.enabled === false) return json({ ok: false, error: "placeholders_not_enabled" }, 403);

    const now = new Date().toISOString();
    const who = clean(principal.actor).slice(0, 80);
    if (action === "create") {
      const row = {
        id: newId(), client, scheduled_date: cleanDate(body.scheduled_date), kind: cleanKind(body.kind),
        title: cleanTitle(body.title), created_by: who, created_at: now, updated_at: now,
      };
      const { error } = await supabase.from("calendar_placeholders").insert(row);
      if (error) throw new Error("placeholder create failed");
      outcome = "ok";
      return json({ ok: true, placeholder: row });
    }
    if (action === "update") {
      const id = cleanId(body.id);
      const patch: JsonMap = { updated_at: now };
      if (body.title !== undefined) patch.title = cleanTitle(body.title);
      if (body.kind !== undefined) patch.kind = cleanKind(body.kind);
      if (body.scheduled_date !== undefined) patch.scheduled_date = cleanDate(body.scheduled_date);
      const { data, error } = await supabase.from("calendar_placeholders").update(patch)
        .eq("client", client).eq("id", id).is("archived_at", null).select("*");
      if (error) throw new Error("placeholder update failed");
      if (!Array.isArray(data) || !data.length) return json({ ok: false, error: "not_found" }, 404);
      outcome = "ok";
      return json({ ok: true, placeholder: data[0] });
    }
    if (action === "delete") {
      const id = cleanId(body.id);
      const { data, error } = await supabase.from("calendar_placeholders").update({ archived_at: now, updated_at: now })
        .eq("client", client).eq("id", id).is("archived_at", null).select("id");
      if (error) throw new Error("placeholder delete failed");
      if (!Array.isArray(data) || !data.length) return json({ ok: false, error: "not_found" }, 404);
      outcome = "ok";
      return json({ ok: true });
    }
    return json({ ok: false, error: "unknown action" }, 400);
  } catch (e) {
    const auth = browserWriteAuthResponse(e);
    if (auth) { outcome = "denied"; return json({ ok: false, error: auth.code }, auth.status); }
    return json({ ok: false, error: e instanceof Error ? e.message : "request failed" }, 500);
  } finally {
    console.log(JSON.stringify({ fn: FN, client, action, outcome, ms: Date.now() - started }));
  }
}));
