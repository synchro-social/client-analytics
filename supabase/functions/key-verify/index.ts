// Supabase Edge Function: key-verify
//
// Track B B0 role-key verifier. The browser stores a role key locally and
// sends it as X-Syncview-Key; this function resolves the chosen team member
// and records verification attempts. Write-time enforcement remains controlled
// by syncview_runtime_flags.auth_enforcement.
//
// The key can also be a personal staff pass (docs/ops/STAFF_SIGN_IN.md). A pass
// says by itself who the person is, so the name asked for is not used.

import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2.49.8";
import { matchingRoleForKey, type StaffRoleKey } from "../_shared/staff-role-auth.ts";
import { isStaffPass, resolveStaffPass } from "../_shared/staff-pass.ts";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  // Browsers may reuse a preflight answer for 2 hours (Chrome's cap) instead of re-asking every 5 s.
  "Access-Control-Max-Age": "7200",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-syncview-key, x-syncview-actor",
  "Cache-Control": "no-store",
};

type JsonMap = Record<string, unknown>;
type Member = {
  id: string;
  name: string;
  email: string | null;
  role: "admin" | "smm" | "editor" | "designer";
  team: "video" | "graphics" | null;
  active: boolean;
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

function norm(s: unknown): string {
  let t = clean(s).toLowerCase();
  try { t = t.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (_e) {}
  return t.replace(/[^a-z0-9@.]+/g, "");
}

function roleCompatible(keyRole: StaffRoleKey, member: Member): boolean {
  if (keyRole === "admin") return member.role === "admin";
  if (keyRole === "smm") return member.role === "smm";
  return member.role === "editor" || member.role === "designer";
}

async function authMode(supabase: SupabaseClient): Promise<"permissive" | "enforced"> {
  const { data } = await supabase
    .from("syncview_runtime_flags")
    .select("value")
    .eq("key", "auth_enforcement")
    .maybeSingle();
  const raw = data && typeof data.value === "object" ? data.value as JsonMap : {};
  return clean(raw.mode).toLowerCase() === "enforced" ? "enforced" : "permissive";
}

// Only the columns the answer and the role check use (see the Member type above).
const MEMBER_COLUMNS = "id,name,email,role,team,active";

async function resolveMember(supabase: SupabaseClient, body: JsonMap, req: Request): Promise<Member | null> {
  const raw = body.member && typeof body.member === "object" ? body.member as JsonMap : body;
  const id = clean(raw.id || raw.member_id);
  const name = clean(raw.name || raw.actor || req.headers.get("x-syncview-actor"));
  const email = clean(raw.email);

  let rows: Member[] = [];
  if (id) {
    const { data, error } = await supabase.from("team_members").select(MEMBER_COLUMNS).eq("id", id).eq("active", true).limit(1);
    if (error) throw error;
    rows = (data || []) as Member[];
  } else {
    const { data, error } = await supabase.from("team_members").select(MEMBER_COLUMNS).eq("active", true);
    if (error) throw error;
    const targetName = norm(name);
    const targetEmail = norm(email);
    rows = ((data || []) as Member[]).filter(m => {
      if (targetEmail && norm(m.email) === targetEmail) return true;
      return !!targetName && norm(m.name) === targetName;
    });
  }
  return rows[0] || null;
}

async function logAuth(
  supabase: SupabaseClient,
  surface: string,
  actor: string | null,
  role: string | null,
  ok: boolean,
  mode: string,
  reason: string,
  payload?: JsonMap,
): Promise<void> {
  await supabase.from("syncview_auth_events").insert({
    surface,
    actor,
    role,
    ok,
    mode,
    reason,
    source: "key-verify",
    payload: payload || null,
  });
}

// A sign-in session lasts this long after the person last opened SyncView.
const SESSION_MS = 90 * 24 * 60 * 60 * 1000;

// Best effort: a failed note about the last use must not refuse a good pass.
async function notePassUse(supabase: SupabaseClient, id: string, kind: string): Promise<void> {
  const now = Date.now();
  const patch: JsonMap = { last_used_at: new Date(now).toISOString() };
  if (kind === "session") patch.expires_at = new Date(now + SESSION_MS).toISOString();
  try {
    const { error } = await supabase.from("staff_passes").update(patch).eq("id", id).is("revoked_at", null);
    if (error) console.error("staff pass use not noted", error.message);
  } catch (e) {
    console.error("staff pass use not noted", e);
  }
}

// The same answers as for a role key, for a personal pass.
async function verifyPass(supabase: SupabaseClient, key: string, surface: string): Promise<Response> {
  const [mode, pass] = await Promise.all([authMode(supabase), resolveStaffPass(key)]);
  if (!pass.ok) {
    // The database did not answer: not a refusal, so the browser keeps the sign-in and asks again.
    if (pass.status === 503) return json({ ok: false, error: "verify_failed" }, 503);
    await logAuth(supabase, surface, null, null, false, mode, "invalid_key", { via: "pass" });
    return json({ ok: false, mode, reason: "invalid_key", error: "key_not_valid" }, 401);
  }
  const { id, name, email, role, team } = pass.member;
  await Promise.all([
    notePassUse(supabase, pass.id, pass.kind),
    logAuth(supabase, surface, name, pass.role, true, mode, "valid", {
      member_id: id, member_role: role, member_team: team, via: "pass", pass_id: pass.id, pass_kind: pass.kind,
    }),
  ]);
  return json({ ok: true, mode, role: pass.role, member: { id, name, email, role, team } });
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) return json({ ok: false, error: "server_not_configured" }, 500);

    const body = await req.json().catch(() => ({})) as JsonMap;
    const key = clean(req.headers.get("x-syncview-key") || body.key);
    const surface = clean(body.surface) || "syncview";
    const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });
    if (isStaffPass(key)) return await verifyPass(supabase, key, surface);
    const role = matchingRoleForKey(key); // pure comparison, no I/O
    // The flag read and the member read do not depend on each other, so they run
    // together (one database round trip saved). The member read still happens only
    // for a recognised key, and a failed member read still ends in the 500 below.
    const [mode, member] = await Promise.all([
      authMode(supabase),
      role ? resolveMember(supabase, body, req) : Promise.resolve(null),
    ]);
    const compatible = !!role && !!member && roleCompatible(role, member);
    const reason = compatible ? "valid" : (!role ? "invalid_key" : (!member ? "member_not_found" : "role_mismatch"));
    const actor = member ? member.name : clean(body.name || body.actor || req.headers.get("x-syncview-actor")) || null;

    await logAuth(supabase, surface, actor, role, compatible, mode, reason, {
      member_id: member ? member.id : null,
      member_role: member ? member.role : null,
      member_team: member ? member.team : null,
    });

    if (!compatible) {
      return json({ ok: false, mode, reason, error: "key_not_valid" }, 401);
    }

    return json({
      ok: true,
      mode,
      role,
      member: {
        id: member.id,
        name: member.name,
        email: member.email,
        role: member.role,
        team: member.team,
      },
    });
  } catch (e) {
    console.error("key-verify failed", e);
    return json({ ok: false, error: "verify_failed" }, 500);
  }
});
