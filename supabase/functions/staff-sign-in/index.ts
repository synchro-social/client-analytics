// Supabase Edge Function: staff-sign-in
//
// Opens SyncView for one person: with their Google account, or with an emergency code that does not need Google. It
// answers with a personal pass (docs/ops/STAFF_SIGN_IN.md), which the browser then sends where the role key goes.
// An admin makes and cancels emergency codes here too, and signing out cancels the pass.

import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { googleVerifier } from "./google.ts";
import { signIn, type Code, type Login, type Store } from "./sign-in.ts";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Max-Age": "7200",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, x-syncview-key",
  "Cache-Control": "no-store",
};
const MAX_BODY = 8000;
const MEMBER = "id,name,email,role,team,active";
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const google = googleVerifier();

function openStore(): Store {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const login = async (column: string, value: string): Promise<Login | null> => {
    const { data, error } = await db.from("staff_logins").select(`member_id,google_sub,member:team_members(${MEMBER})`).eq(column, value).maybeSingle();
    if (error) throw error;
    return data as unknown as Login | null;
  };
  return {
    async settings() {
      const { data, error } = await db.from("syncview_runtime_flags").select("value").eq("key", "staff_google_sign_in").maybeSingle();
      if (error) throw error;
      return data?.value;
    },
    loginBySub: (sub) => login("google_sub", sub),
    loginByEmail: (email) => login("email", email),
    async bind(memberId, sub) {
      const { data, error } = await db.from("staff_logins").update({ google_sub: sub, updated_at: new Date().toISOString() })
        .eq("member_id", memberId).is("google_sub", null).select("member_id");
      if (error) throw error;
      return (data || []).length === 1;
    },
    async member(id) {
      if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
      const { data, error } = await db.from("team_members").select(MEMBER).eq("id", id).maybeSingle();
      if (error) throw error;
      return data;
    },
    async addPass(row) {
      const { data, error } = await db.from("staff_passes").insert(row).select("id").single();
      if (error) throw error;
      return data.id;
    },
    async cancel(id) {
      const { error } = await db.from("staff_passes").update({ revoked_at: new Date().toISOString() })
        .or(`id.eq.${id},parent_id.eq.${id}`).is("revoked_at", null);
      if (error) throw error;
    },
    async used(id) {
      const { error } = await db.from("staff_passes").update({ last_used_at: new Date().toISOString() }).eq("id", id);
      if (error) console.error("code use not noted", error.message);
    },
    async codes() {
      const { data, error } = await db.from("staff_passes")
        .select("id,member_id,created_at,last_used_at,member:team_members!staff_passes_member_id_fkey(name),issuer:team_members!staff_passes_issued_by_fkey!inner(id)")
        .eq("kind", "code").is("revoked_at", null).eq("issuer.active", true).eq("issuer.role", "admin")   // the only codes that still work
       .order("created_at", { ascending: false }).limit(200);
      if (error) throw error;
      return (data || []).map((row) => {
        const { member, issuer: _issuer, ...rest } = row as unknown as Omit<Code, "member"> & { member: { name: string } | null; issuer: unknown };
        return { ...rest, member: member?.name || "" };
      });
    },
    async log(event) {
      const { error } = await db.from("syncview_auth_events").insert({ ...event, surface: "staff-sign-in", mode: "pass", source: "staff-sign-in" });
      if (error) console.error("sign-in not logged", error.message);
    },
  };
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY) return json({ ok: false, error: "too_large" }, 413);
    let body: unknown = null;
    try { body = JSON.parse(raw); } catch (_e) { /* answered below */ }
    if (!body || typeof body !== "object") return json({ ok: false, error: "bad_request" }, 400);
    const answer = await signIn(body as Record<string, unknown>, req.headers.get("x-syncview-key") || "", { store: openStore(), google });
    return json(answer.body, answer.status);
  } catch (e) {
    console.error("staff-sign-in failed", (e as { code?: string })?.code || (e as Error)?.message);
    return json({ ok: false, error: "unavailable" }, 503);
  }
});
