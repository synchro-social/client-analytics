// Personal staff passes (docs/ops/STAFF_SIGN_IN.md).
//
// A pass is one person's own key. It travels in X-Syncview-Key, where the shared
// role keys travel, and starts with "svp_". withStaffPass() goes around a
// function's handler: it looks the pass up, checks that the person is still
// active on the team list, and hands the handler the request it would have had
// from a shared role key, with the person's real name on it. So no function's
// own sign-in check changes, and a request without a pass is not touched at all.
//
// Only the SHA-256 of a pass is stored. A pass is never cached here: switching a
// person off on the team list, or revoking a pass, counts from the next request.

export const STAFF_PASS_PREFIX = "svp_";
const STAFF_PASS_SHAPE = /^svp_[A-Za-z0-9_-]{43}$/;
/** Passes that open functions. An emergency code ("code") only opens the sign-in function. */
export const STAFF_PASS_KINDS = ["session", "robot"];
const LOOKUP_TIMEOUT_MS = 5000;

export type StaffPassMember = {
  id: string;
  name: string;
  email: string | null;
  role: "admin" | "smm" | "editor" | "designer";
  team: "video" | "graphics" | null;
  active: boolean;
};
export type StaffPassResult =
  | { ok: true; id: string; kind: string; role: "admin" | "smm" | "creative"; member: StaffPassMember; issued_by?: string | null }
  | { ok: false; status: 401 | 503; code: string };
export type StaffPassDeps = {
  env?: (name: string) => string | undefined;
  fetchFn?: typeof fetch;
  now?: () => number;
};

const REFUSED: StaffPassResult = { ok: false, status: 401, code: "staff_pass_not_valid" };
const UNAVAILABLE: StaffPassResult = { ok: false, status: 503, code: "authorization_unavailable" };
const ROLE_SECRETS = { admin: "ROLE_KEY_ADMIN", smm: "ROLE_KEY_SMM", creative: "ROLE_KEY_CREATIVE" };

function edgeEnv(name: string): string | undefined {
  return Deno.env.get(name);
}

export function isStaffPass(key: unknown): boolean {
  return String(key == null ? "" : key).trim().startsWith(STAFF_PASS_PREFIX);
}

export async function staffPassHash(pass: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(pass));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function newStaffPass(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return STAFF_PASS_PREFIX +
    btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function roleForStaffMember(role: unknown): "admin" | "smm" | "creative" | null {
  if (role === "admin" || role === "smm") return role;
  return role === "editor" || role === "designer" ? "creative" : null;
}

/** Who a pass belongs to, read fresh from the database. Never throws. */
export async function resolveStaffPass(
  given: unknown,
  deps: StaffPassDeps = {},
  kinds: readonly string[] = STAFF_PASS_KINDS,
): Promise<StaffPassResult> {
  const pass = String(given == null ? "" : given).trim();
  if (!STAFF_PASS_SHAPE.test(pass)) return REFUSED;
  const env = deps.env || edgeEnv;
  const fetchFn = deps.fetchFn || fetch;
  const url = env("SUPABASE_URL");
  const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return UNAVAILABLE;
  const query = url + "/rest/v1/staff_passes?token_hash=eq." + await staffPassHash(pass) +
    "&select=id,kind,expires_at,revoked_at,parent_id,issued_by,member:team_members!staff_passes_member_id_fkey(id,name,email,role,team,active)" +
    ",issuer:team_members!staff_passes_issued_by_fkey(role,active)&limit=1";
  let rows: unknown = null;
  // One more try: a dropped connection must not look like a refused person.
  for (let attempt = 0; attempt < 2 && !rows; attempt++) {
    try {
      const res = await fetchFn(query, {
        headers: { Accept: "application/json", apikey: serviceKey, Authorization: "Bearer " + serviceKey },
        signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
      });
      if (res.ok) rows = await res.json();
      else await res.body?.cancel();
    } catch (_e) { /* tried again, then reported as unavailable */ }
  }
  if (!Array.isArray(rows)) return UNAVAILABLE;
  const row = rows[0] as
    | {
      id: string;
      kind: string;
      expires_at: string | null;
      revoked_at: string | null;
      parent_id?: string | null;
      issued_by?: string | null;
      member: StaffPassMember | null;
      issuer?: { role: string; active: boolean } | null;
    }
    | undefined;
  if (!row || row.revoked_at || !kinds.includes(row.kind)) return REFUSED;
  if (row.expires_at && !(Date.parse(row.expires_at) > (deps.now || Date.now)())) return REFUSED;
  // The admin who made an emergency code has seen it. It, and every sign-in made with it, ends when they stop being an admin.
  if ((row.kind === "code" || row.parent_id) && !(row.issuer?.active === true && row.issuer.role === "admin")) return REFUSED;
  const member = row.member;
  if (!member || member.active !== true) return REFUSED;
  const role = roleForStaffMember(member.role);
  return role ? { ok: true, id: row.id, kind: row.kind, role, member, issued_by: row.issued_by || null } : REFUSED;
}

/** A name as a header can carry it: accents stay when they fit, otherwise the letters without them. */
export function headerName(name: unknown): string {
  const text = String(name == null ? "" : name).normalize("NFC").trim();
  if (/^[\x20-\x7e\xa0-\xff]*$/.test(text)) return text;
  return text.normalize("NFD").replace(/[^\x20-\x7e]/g, "").trim();
}

function refusal(result: { status: number; code: string }): Response {
  return new Response(JSON.stringify({ ok: false, error: result.code }), {
    status: result.status,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "no-store",
      "Content-Type": "application/json",
    },
  });
}

/** Goes around a handler: Deno.serve(withStaffPass(handler)). */
export function withStaffPass<Rest extends unknown[]>(
  handler: (req: Request, ...rest: Rest) => Response | Promise<Response>,
  deps: StaffPassDeps = {},
): (req: Request, ...rest: Rest) => Response | Promise<Response> {
  return (req: Request, ...rest: Rest) => {
    const key = req.headers.get("x-syncview-key");
    if (req.method === "OPTIONS" || !isStaffPass(key)) return handler(req, ...rest);
    return (async () => {
      const found = await resolveStaffPass(key, deps);
      if (!found.ok) return refusal(found);
      const roleKey = (deps.env || edgeEnv)(ROLE_SECRETS[found.role]);
      if (!roleKey) return refusal({ status: 503, code: "authorization_unavailable" });
      const headers = new Headers(req.headers);
      headers.set("x-syncview-key", roleKey);
      headers.set("x-syncview-actor", headerName(found.member.name));
      headers.set("x-syncview-role", found.role);
      return await handler(new Request(req, { headers }), ...rest);
    })();
  };
}
