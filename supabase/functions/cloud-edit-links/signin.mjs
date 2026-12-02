// Sign-in for cloud-edit-links: the same personal SyncMate pass the Synchro
// connector (higgsfield-mcp) checks, looked up the same way in hf_team_members
// (columns token, name, active) with the service role client. Plain JavaScript
// with no Deno parts so a unit test can run it (index.ts imports it).
//
// The pass is never logged, echoed or returned; a missing, unknown or inactive
// pass all answer the same way.

export const PASS_HEADER = "x-syncmate-key";

// Same shape check as higgsfield-mcp's memberForPass: a hex pass of 16 to 64
// characters, so a malformed value never reaches the database.
export function validPassShape(pass) {
  return typeof pass === "string" && /^[0-9a-f]{16,64}$/i.test(pass);
}

// The pass the caller sent: the x-syncmate-key header first, then the body
// field "key".
export function passFrom(headers, body) {
  const fromHeader = headers && typeof headers.get === "function" ? String(headers.get(PASS_HEADER) || "").trim() : "";
  if (fromHeader) return fromHeader;
  const fromBody = body && typeof body === "object" && typeof body.key === "string" ? body.key.trim() : "";
  return fromBody;
}

// The member's name when the pass belongs to an active member, else null.
export async function memberForPass(db, pass) {
  if (!validPassShape(pass)) return null;
  const { data } = await db.from("hf_team_members").select("name,active").eq("token", pass).maybeSingle();
  return data && data.active ? String(data.name) : null;
}

export const SIGN_IN_NEEDED = { error: "sign in needed" };
