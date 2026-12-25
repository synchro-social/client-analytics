// Checks a Google ID token (the signed note Google gives the browser after somebody picks their account).
// Google's own rules: https://developers.google.com/identity/gsi/web/guides/verify-google-id-token

const CERTS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
const CERTS_KEEP_MS = 60 * 60 * 1000;
const CERTS_AGAIN_MS = 60 * 1000;
const CLOCK_SLACK_S = 60;

export type GoogleIdentity = { sub: string; email: string };
export type GoogleResult =
  | { ok: true; identity: GoogleIdentity }
  | { ok: false; status: 401 | 503; code: "google_not_valid" | "google_email_not_verified" | "google_unavailable" };
type Jwk = JsonWebKey & { kid?: string };
type Claims = Record<string, unknown>;

const NOT_VALID: GoogleResult = { ok: false, status: 401, code: "google_not_valid" };

function bytes(part: string): Uint8Array<ArrayBuffer> {
  const raw = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function readJson(part: string): Claims | null {
  try {
    const value = JSON.parse(new TextDecoder().decode(bytes(part)));
    return value && typeof value === "object" ? value : null;
  } catch (_e) {
    return null;
  }
}

export function googleVerifier(fetchFn: typeof fetch = fetch, now: () => number = Date.now) {
  let keys: Jwk[] = [];
  let readAt = 0;

  // Google changes its keys every few weeks: read again after an hour, or when a token names one we do not have.
  async function keyFor(kid: string): Promise<Jwk | null | undefined> {
    const known = keys.find((k) => k.kid === kid);
    const age = now() - readAt;
    if (known && age < CERTS_KEEP_MS) return known;
    if (!known && keys.length && age < CERTS_AGAIN_MS) return null;
    try {
      const res = await fetchFn(CERTS_URL, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) throw new Error("certs " + res.status);
      const body = await res.json();
      if (!Array.isArray(body?.keys) || !body.keys.length) throw new Error("certs shape");
      keys = body.keys;
      readAt = now();
    } catch (e) {
      console.error("google keys not read", (e as Error)?.message);
      return known; // undefined: could not ask
    }
    return keys.find((k) => k.kid === kid) || null;
  }

  return async function verify(token: unknown, clientId: string): Promise<GoogleResult> {
    const parts = String(token == null ? "" : token).split(".");
    if (parts.length !== 3 || !clientId) return NOT_VALID;
    const head = readJson(parts[0]);
    const claims = readJson(parts[1]);
    if (!head || !claims || head.alg !== "RS256" || typeof head.kid !== "string") return NOT_VALID;
    const jwk = await keyFor(head.kid);
    if (jwk === undefined) return { ok: false, status: 503, code: "google_unavailable" };
    if (jwk === null) return NOT_VALID;
    let signed = false;
    try {
      const rsa = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
      const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e }, rsa, false, ["verify"]);
      signed = await crypto.subtle.verify(rsa.name, key, bytes(parts[2]), new TextEncoder().encode(parts[0] + "." + parts[1]));
    } catch (_e) { /* not a token we can read: refused below */ }
    const seconds = now() / 1000;
    if (
      !signed || claims.aud !== clientId || !ISSUERS.includes(String(claims.iss)) ||
      !(Number(claims.exp) > seconds - CLOCK_SLACK_S) || !(Number(claims.iat) < seconds + CLOCK_SLACK_S)
    ) return NOT_VALID;
    const sub = typeof claims.sub === "string" ? claims.sub : "";
    const email = String(claims.email || "").trim().toLowerCase();
    if (!sub || !email) return NOT_VALID;
    // Google answers for an address only when it runs the mailbox: a Gmail address, or the company's own Google account (hd).
    const domain = email.slice(email.lastIndexOf("@") + 1);
    const google = domain === "gmail.com" || String(claims.hd || "").toLowerCase() === domain;
    if (claims.email_verified !== true || !google) return { ok: false, status: 401, code: "google_email_not_verified" };
    return { ok: true, identity: { sub, email } };
  };
}
