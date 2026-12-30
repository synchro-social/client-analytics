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

async function upload(tok: string, folder: string, name: string, mime: string, data: Uint8Array<ArrayBuffer>) {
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

// The database is ~1 GB of JSON, far more than one Edge Function call can hold
// (256 MB memory, 2 s CPU). So the backup runs in steps: each call exports up to
// PART_BYTES of rows (one table at a time, 256 KB of table pages per read), gzips that slice,
// signs it and uploads it as one part into a dated folder, then returns where
// it stopped. The Worker calls again with that state until done=true; the last
// call writes manifest.json (every part's size, SHA-256, HMAC, and rows per
// table). Lines: {"table":"x"} starts a table, {"row":{...}} is one row.
// Not one transactional snapshot: tables are read minutes apart.
const PART_BYTES = 8 * 1024 * 1024;
const BLOCKS = 32; // at most 256 KB of table pages per read
// ...and at most this much text. Big values live outside those pages, so 32 pages can
// hold 27 MB of rows; two such reads in one call ran out of memory on 27 Dec 2026.
const READ_BYTES = 4 * 1024 * 1024;

type Part = { name: string; bytes: number; sha256: string; hmac_sha256: string };
type State = { run: string; folder: string; t: number; block: number; blocks: number; part: number; parts: Part[]; counts: Record<string, number> };

async function gzip(text: string) {
  const s = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

async function folderFor(tok: string, parent: string, name: string) {
  const r = await fetch("https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id", {
    method: "POST",
    headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json" },
    body: JSON.stringify({ name, parents: [parent], mimeType: "application/vnd.google-apps.folder" }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("drive_folder_failed_" + r.status + ": " + clean(body?.error?.message));
  return String(body.id);
}

async function step(sql: postgres.Sql, st: State, hk: CryptoKey, tok: string) {
  const tables = (await sql<{ name: string }[]>`
    select table_name as name from information_schema.tables
    where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name`).map((r) => r.name);
  let buf = "", rows = 0;
  while (st.t < tables.length && buf.length < PART_BYTES) {
    const name = tables[st.t];
    if (st.block < 0) {
      buf += JSON.stringify({ table: name }) + "\n";
      st.block = 0;
      st.blocks = Number((await sql`select pg_relation_size(${"public." + JSON.stringify(name)}::regclass) / 8192 as n`)[0].n);
    }
    // A block range read: no sort, no index, touches only these pages.
    const from = `(${st.block},0)`, to = st.block + BLOCKS >= st.blocks ? "(4294967295,0)" : `(${st.block + BLOCKS},0)`; // last range is open-ended
    // The server measures first and sends only the pages that fit READ_BYTES (always at
    // least one page). next_block says where it stopped; null = the whole range came.
    const page = await sql<{ j: string; next_block: string | null }[]>`
      with r as materialized (
        select to_jsonb(t)::text as j, ((t.ctid::text)::point)[0]::bigint as b from public.${sql(name)} t
        where t.ctid >= ${from}::tid and t.ctid < ${to}::tid),
      s as (select b, sum(sum(octet_length(j))) over (order by b) as total, min(b) over () as first from r group by b),
      cut as (select min(b) as b from s where total > ${READ_BYTES} and b > first)
      select r.j, cut.b::text as next_block from r cross join cut where cut.b is null or r.b < cut.b`;
    for (const r of page) buf += '{"row":' + r.j + "}\n";
    rows += page.length;
    st.counts[name] = (st.counts[name] || 0) + page.length;
    const next = page.length ? page[0].next_block : null;
    st.block = next === null ? st.block + BLOCKS : Number(next);
    if (next === null && st.block >= st.blocks) { st.t++; st.block = -1; }
  }
  if (buf) {
    const bytes = await gzip(buf);
    const name = `part-${String(st.part).padStart(4, "0")}.jsonl.gz`;
    const mac = hex(new Uint8Array(await crypto.subtle.sign("HMAC", hk, bytes)));
    const sha = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
    await upload(tok, st.folder, name, "application/gzip", bytes);
    st.parts.push({ name, bytes: bytes.length, sha256: sha, hmac_sha256: mac });
    st.part++;
  }
  const done = st.t >= tables.length;
  if (done) {
    const manifest = { run: st.run, created_at: new Date().toISOString(), tables: st.counts, parts: st.parts,
      note: "Each part is signed on its own: HMAC-SHA256 of the .gz bytes with WEEKLY_BACKUP_HMAC_KEY." };
    await upload(tok, st.folder, "manifest.json", "application/json", new TextEncoder().encode(JSON.stringify(manifest, null, 2)));
  }
  return { done, rows };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "post_only" }, 405);
  const key = clean(Deno.env.get("WEEKLY_BACKUP_KEY"));
  if (!key || !sameText(clean(req.headers.get("x-backup-key")), key)) return json({ ok: false, error: "unauthorized" }, 401);
  const hmacKey = clean(Deno.env.get("WEEKLY_BACKUP_HMAC_KEY"));
  const root = clean(Deno.env.get("WEEKLY_BACKUP_DRIVE_FOLDER_ID"));
  const dbUrl = clean(Deno.env.get("SUPABASE_DB_URL"));
  if (!hmacKey || !root || !dbUrl) return json({ ok: false, error: "not_configured" }, 500);

  const body = await req.json().catch(() => ({}));
  const run = async () => {
    const sql = postgres(dbUrl, { max: 1, prepare: false });
    try {
      const tok = await googleToken();
      let st = body?.state as State | undefined;
      if (!st || !st.folder) {
        const name = "syncview-weekly-" + new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
        st = { run: name, folder: await folderFor(tok, root, name), t: 0, block: -1, blocks: 0, part: 0, parts: [], counts: {} };
      }
      const hk = await crypto.subtle.importKey("raw", new TextEncoder().encode(hmacKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      const { done, rows } = await step(sql, st, hk, tok);
      if (!done && body?.chain) {
        // The next call answers at once (it works in the background), so this
        // wait is short and no call stays alive for the whole chain.
        // Supabase rate-limits a chain of calls that start each other
        // ("Rate limit exceeded for trace ... Retry after N ms", seen 15 Dec
        // after ~90 steps), so wait as told and try again.
        for (let i = 0; ; i++) {
          let status = 0, text = "";
          try {
            const r = await fetch(clean(Deno.env.get("SUPABASE_URL")) + "/functions/v1/weekly-backup", {
              method: "POST",
              headers: { "x-backup-key": key, "Content-Type": "application/json" },
              body: JSON.stringify({ chain: true, state: st }),
            });
            status = r.status; text = await r.text();
          } catch (e) { text = clean((e as Error).message); } // the runtime throws the rate limit
          if (status === 202) break;
          if (i >= 8) throw new Error("next_step_refused_" + status + ": " + text.slice(0, 200));
          const ms = Number((text.match(/Retry after (\d+)ms/) || [])[1]) || 5000;
          await new Promise((res) => setTimeout(res, ms + 500));
        }
      }
      return { ok: true, done, rows_this_step: rows, parts: st.part, state: st };
    } catch (e) {
      console.error("weekly-backup failed", clean((e as Error).message).slice(0, 300));
      return { ok: false, error: clean((e as Error).message).slice(0, 300) };
    } finally {
      await sql.end({ timeout: 5 }).catch(() => {});
    }
  };
  // chain=true (what the Worker sends): answer at once and work in the
  // background, then start the next step. A run that stops part way has no
  // manifest.json in its folder. Without chain: one step, answered with state.
  if (body?.chain) {
    // deno-lint-ignore no-explicit-any
    (globalThis as any).EdgeRuntime.waitUntil(run());
    return json({ ok: true, started: true }, 202);
  }
  const out = await run();
  return json(out, out.ok ? 200 : 500);
});
