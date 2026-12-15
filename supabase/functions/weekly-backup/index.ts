// Weekly off-site backup. A Cloudflare Worker (workers/weekly-backup) calls this
// once a week. It exports every table in the public schema to gzipped JSON lines,
// signs the file with HMAC-SHA256 and uploads the file and its signature to the
// "SyncView Backups" Shared Drive. Restore stays a manual, rehearsed step
// (docs/ops/WEEKLY_BACKUP.md). Replaces the dead GitHub track-b-backup workflow.
//
// Secrets (Edge Function secrets, never GitHub):
//   WEEKLY_BACKUP_KEY          shared with the Worker; the caller must send it
//   WEEKLY_BACKUP_HMAC_KEY     signs each backup file
//   WEEKLY_BACKUP_DRIVE_FOLDER_ID  folder in the Shared Drive
//   WEEKLY_BACKUP_GOOGLE_CREDENTIALS_JSON  key of syncview-backup@syncview-501919 (already a Content manager of the drive); falls back to GOOGLE_SERVICE_ACCOUNT_JSON
//   SUPABASE_DB_URL            provided by Supabase
import postgres from "npm:postgres@3.4.5";

const clean = (v: unknown) => String(v ?? "").trim();
const json = (o: unknown, status = 200) => Response.json(o, { status, headers: { "Cache-Control": "no-store" } });

function sameText(a: string, b: string) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] || 0) ^ (y[i] || 0);
  return d === 0;
}

const b64url = (bytes: Uint8Array) => {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

async function googleToken() {
  const c = JSON.parse((clean(Deno.env.get("WEEKLY_BACKUP_GOOGLE_CREDENTIALS_JSON")) || clean(Deno.env.get("GOOGLE_SERVICE_ACCOUNT_JSON"))) || "{}");
  const email = clean(c.client_email), key = clean(c.private_key).replace(/\\n/g, "\n");
  if (!email || !key) throw new Error("google_credentials_missing");
  const tokenUri = clean(c.token_uri) || "https://oauth2.googleapis.com/token";
  const enc = new TextEncoder(), now = Math.floor(Date.now() / 1000);
  const unsigned = b64url(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" }))) + "." +
    b64url(enc.encode(JSON.stringify({ iss: email, scope: "https://www.googleapis.com/auth/drive", aud: tokenUri, exp: now + 3600, iat: now })));
  const der = key.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "").replace(/\s+/g, "");
  const k = await crypto.subtle.importKey("pkcs8", Uint8Array.from(atob(der), (ch) => ch.charCodeAt(0)),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", k, enc.encode(unsigned)));
  const r = await fetch(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: unsigned + "." + b64url(sig) }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok || !body.access_token) throw new Error("google_login_failed");
  return String(body.access_token);
}

async function upload(tok: string, folder: string, name: string, mime: string, data: Uint8Array) {
  const boundary = "b" + crypto.randomUUID();
  const enc = new TextEncoder();
  const head = enc.encode(`--${boundary}\r\nContent-Type: application/json\r\n\r\n` +
    JSON.stringify({ name, parents: [folder] }) + `\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`);
  const tail = enc.encode(`\r\n--${boundary}--`);
  const r = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,size", {
    method: "POST",
    headers: { Authorization: "Bearer " + tok, "Content-Type": `multipart/related; boundary=${boundary}` },
    body: new Blob([head, data, tail]),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("drive_upload_failed_" + r.status + ": " + clean(body?.error?.message));
  return body;
}

// One JSON line per row, with a header line before each table:
// {"table":"x","columns":[...]} then {"row":{...}} ... Restore reads it back in order.
async function exportAll(sql: postgres.Sql) {
  const tables = await sql<{ name: string }[]>`
    select table_name as name from information_schema.tables
    where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name`;
  const gz = new CompressionStream("gzip");
  const writer = gz.writable.getWriter();
  const out = new Response(gz.readable).arrayBuffer();
  const enc = new TextEncoder();
  const counts: Record<string, number> = {};
  await sql.begin("isolation level repeatable read read only", async (tx) => {
    for (const { name } of tables) {
      await writer.write(enc.encode(JSON.stringify({ table: name }) + "\n"));
      let n = 0;
      const cursor = tx`select to_jsonb(t) as r from public.${tx(name)} t`.cursor(500);
      for await (const rows of cursor) {
        let chunk = "";
        for (const row of rows) chunk += JSON.stringify({ row: row.r }) + "\n";
        await writer.write(enc.encode(chunk));
        n += rows.length;
      }
      counts[name] = n;
    }
  });
  await writer.close();
  return { bytes: new Uint8Array(await out), counts };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "post_only" }, 405);
  const key = clean(Deno.env.get("WEEKLY_BACKUP_KEY"));
  if (!key || !sameText(clean(req.headers.get("x-backup-key")), key)) return json({ ok: false, error: "unauthorized" }, 401);
  const hmacKey = clean(Deno.env.get("WEEKLY_BACKUP_HMAC_KEY"));
  const folder = clean(Deno.env.get("WEEKLY_BACKUP_DRIVE_FOLDER_ID"));
  const dbUrl = clean(Deno.env.get("SUPABASE_DB_URL"));
  if (!hmacKey || !folder || !dbUrl) return json({ ok: false, error: "not_configured" }, 500);

  const sql = postgres(dbUrl, { max: 1, prepare: false });
  try {
    const started = Date.now();
    const { bytes, counts } = await exportAll(sql);
    const hk = await crypto.subtle.importKey("raw", new TextEncoder().encode(hmacKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const mac = hex(new Uint8Array(await crypto.subtle.sign("HMAC", hk, bytes)));
    const sha = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const name = `syncview-weekly-${stamp}.jsonl.gz`;
    const manifest = { file: name, bytes: bytes.length, sha256: sha, hmac_sha256: mac, tables: counts, created_at: new Date().toISOString() };
    const tok = await googleToken();
    const file = await upload(tok, folder, name, "application/gzip", bytes);
    await upload(tok, folder, name + ".manifest.json", "application/json", new TextEncoder().encode(JSON.stringify(manifest, null, 2)));
    return json({ ok: true, file: name, drive_id: file.id, bytes: bytes.length, sha256: sha, tables: Object.keys(counts).length, rows: Object.values(counts).reduce((a, b) => a + b, 0), ms: Date.now() - started });
  } catch (e) {
    return json({ ok: false, error: clean((e as Error).message).slice(0, 300) }, 500);
  } finally {
    await sql.end({ timeout: 5 }).catch(() => {});
  }
});
