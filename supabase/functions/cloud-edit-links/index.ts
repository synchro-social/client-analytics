import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { PASS_HEADER } from "./signin.mjs";

const BUCKET = "cloud-edit-footage";
const MAX_BUCKET_BYTES = 500 * 1024 * 1024 * 1024; // refuse new uploads above 500 GB (Sidney, 2026-12-06)
const JOB_RE = /^[a-z0-9-]{3,40}$/;
const FILE_RE = /^[A-Za-z0-9._-]{1,120}$/;

const sb = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), {
    status,
    headers: {
      "content-type": "application/json",
      "access-control-allow-origin": "*",
      "access-control-allow-headers": `content-type, ${PASS_HEADER}`,
      "access-control-allow-methods": "POST, OPTIONS",
    },
  });

async function bucketBytes(): Promise<number> {
  const { data, error } = await sb.rpc("cloud_edit_bucket_bytes");
  if (error) throw error;
  return Number(data ?? 0);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return json({});
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let b: any;
  let badJson = false;
  try { b = await req.json(); } catch { badJson = true; }
  // Open to the team by Sidney's decision (2026-12-03): no pass is needed. A pass sent in the header is ignored.
  if (badJson) return json({ error: "bad json" }, 400);
  try {
    if (b.action === "new_job") {
      const job = (b.client ? String(b.client).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16) : "job") +
        "-" + crypto.randomUUID().slice(0, 8);
      return json({ job });
    }
    if (b.action === "upload_link") {
      if (!JOB_RE.test(b.job) || !FILE_RE.test(b.filename)) return json({ error: "bad job or filename" }, 400);
      if (await bucketBytes() > MAX_BUCKET_BYTES) return json({ error: "footage store is full, delete old jobs" }, 507);
      const path = `${b.job}/${b.filename}`;
      const { data, error } = await sb.storage.from(BUCKET).createSignedUploadUrl(path);
      if (error) throw error;
      return json({ path, upload_url: data.signedUrl, how: "PUT the file bytes to upload_url (header Content-Type: the file type)" });
    }
    if (b.action === "download_link") {
      const [job, ...rest] = String(b.path ?? "").split("/");
      if (!JOB_RE.test(job) || !FILE_RE.test(rest.join("/"))) return json({ error: "bad path" }, 400);
      const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(b.path, 3600);
      if (error) throw error;
      return json({ path: b.path, download_url: data.signedUrl, expires: "1 hour" });
    }
    if (b.action === "list") {
      if (!JOB_RE.test(b.job)) return json({ error: "bad job" }, 400);
      const { data, error } = await sb.storage.from(BUCKET).list(b.job);
      if (error) throw error;
      return json({ files: data.map((f: any) => ({ name: f.name, bytes: f.metadata?.size })) });
    }
    if (b.action === "delete_job") {
      if (!JOB_RE.test(b.job)) return json({ error: "bad job" }, 400);
      const { data, error } = await sb.storage.from(BUCKET).list(b.job);
      if (error) throw error;
      const paths = data.map((f: any) => `${b.job}/${f.name}`);
      if (paths.length) {
        const r = await sb.storage.from(BUCKET).remove(paths);
        if (r.error) throw r.error;
      }
      return json({ deleted: paths.length });
    }
    if (b.action === "usage") return json({ bucket_bytes: await bucketBytes(), cap_bytes: MAX_BUCKET_BYTES });
    return json({ error: "unknown action", actions: ["new_job", "upload_link", "download_link", "list", "delete_job", "usage"] }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 500);
  }
});
