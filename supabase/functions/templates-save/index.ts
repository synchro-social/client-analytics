// Supabase Edge Function: templates-save
//
// A4 port of the SyncView Templates settings writer. Browser calls are routed
// here only by the settings_ef_clients runtime flag; the n8n Sheets writer
// remains the fallback/default.
//
// Required env:
//   SUPABASE_URL
//   SUPABASE_SERVICE_ROLE_KEY

import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import {
  authorizeBrowserWrite,
  BrowserWriteAuthError,
  browserWriteAuthResponse,
  normalizeBrowserWriteClient,
} from "../_shared/browser-write-auth.ts";
import { withStaffPass } from "../_shared/staff-pass.ts";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-syncview-key, x-syncview-actor, x-syncview-role, x-syncview-source, x-syncview-client-token",
  "Cache-Control": "no-store",
};

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

function clean(v: unknown): string {
  return String(v == null ? "" : v).trim();
}

function patchObject(v: unknown): Record<string, string> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    // Target identity is owned by the authenticated top-level clientName.
    if (!k || k === "client_slug" || k === "client_name" || k === "updated_at") continue;
    out[k] = String(val == null ? "" : val);
  }
  return out;
}

Deno.serve(withStaffPass(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method not allowed" }, 405);

  try {
    const body = await req.json().catch(() => ({})) as Record<string, unknown>;
    const clientName = clean(body.clientName);
    // The page sends the client's id beside the name: after a rename the name
    // alone spells another one.
    const clientSlug = normalizeBrowserWriteClient(body.clientSlug || clientName);
    if (!clientName || !clientSlug) return json({ ok: false, error: "clientName required" }, 400);

    const patch = patchObject(body.patch);
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!supabaseUrl || !serviceKey) return json({ ok: false, error: "server not configured" }, 500);

    const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const actor = await authorizeBrowserWrite(db, req, clientSlug, "templates-save");
    // A client's link proves the id, not the name sent beside it, and that name
    // is saved in the row. It has to spell the id or be the name the client has
    // today, or their row could show up as another client's.
    if (actor.kind !== "staff" && normalizeBrowserWriteClient(clientName) !== clientSlug) {
      const { data: client, error: clientError } = await db
        .from("clients")
        .select("display_name")
        .eq("slug", clientSlug)
        .maybeSingle();
      if (clientError) throw new BrowserWriteAuthError(503, "authorization_unavailable");
      if (!client || clean(client.display_name) !== clientName) {
        throw new BrowserWriteAuthError(401, "invalid_client_token");
      }
    }
    const { data: existing, error: readError } = await db
      .from("templates")
      .select("data")
      .eq("client_slug", clientSlug)
      .maybeSingle();
    if (readError) throw readError;

    const now = new Date().toISOString();
    const prev = existing && existing.data && typeof existing.data === "object" ? existing.data as Record<string, unknown> : {};
    const next: Record<string, string> = { ...Object.fromEntries(Object.entries(prev).map(([k, v]) => [k, String(v == null ? "" : v)])), client_name: clientName, ...patch };

    const { data: saved, error: saveError } = await db
      .from("templates")
      .upsert({
        client_slug: clientSlug,
        data: next,
        updated_at: now,
        updated_by: actor.actor || "syncview",
      }, { onConflict: "client_slug" })
      .select("data,updated_at")
      .single();
    if (saveError) throw saveError;

    const { error: eventError } = await db.from("settings_events").insert({
      surface: "templates",
      client_slug: clientSlug,
      actor: actor.actor,
      role: actor.role,
      action: "save",
      source: actor.source,
      payload: { changed_keys: Object.keys(patch).sort() },
    });
    if (eventError) throw eventError;

    const data = saved && saved.data && typeof saved.data === "object" ? saved.data as Record<string, unknown> : next;
    return json({ ok: true, template: { ...data, updated_at: saved?.updated_at || now } });
  } catch (e) {
    const auth = browserWriteAuthResponse(e);
    if (auth) return json({ ok: false, error: auth.code }, auth.status);
    return json({ ok: false, error: e instanceof Error ? e.message : String(e) }, 500);
  }
}));
