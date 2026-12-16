// The Synchro Brain repository, reached through GitLab or GitHub.
//
// Since 10 Nov 2026 the brain lives on GitLab (the GitHub account was
// suspended). Every caller was written against the GitHub REST API, so this
// adapter answers GitHub-shaped requests ("contents/<path>?ref=", "commits?path=",
// "commits/<ref>", "zipball/<ref>", PUT "contents/<path>") with GitHub-shaped
// responses, served from GitLab when BRAIN_GITLAB_TOKEN is set and from the old
// GitHub path otherwise. Callers keep their parsing unchanged.
//
// Env: BRAIN_GITLAB_TOKEN (preferred), BRAIN_GITLAB_PROJECT (default
// "synchro-social/synchro-brain"), BRAIN_GITLAB_API (default
// "https://gitlab.com/api/v4"); fallback BRAIN_GITHUB_TOKEN and BRAIN_REPO
// (default "synchro-social/synchro-brain").
// BRAIN_BACKEND (not a secret) picks the host: "github" forces GitHub when
// BRAIN_GITHUB_TOKEN exists, "gitlab" forces GitLab when BRAIN_GITLAB_TOKEN
// exists, unset keeps the old rule (GitLab token first, then GitHub token).
// A forced host whose token is missing falls back to the other one that has a
// token, so a typo never switches the brain off.
//
// Concurrency: a GitHub PUT carries the blob sha it read. GitLab's blob_id is
// the same git blob sha, so an update is refused with 409 when the file's
// current blob_id differs, and the commit itself carries last_commit_id so
// GitLab refuses a write that lands between our read and our commit (also 409).
// A PUT without sha on an existing file answers 422, as GitHub does.

const env = (k) => {
  try {
    const v = globalThis.Deno ? globalThis.Deno.env.get(k) : globalThis.process?.env?.[k];
    return String(v || "").trim();
  } catch (_e) {
    return "";
  }
};

export function brainBackend() {
  const want = env("BRAIN_BACKEND").toLowerCase();
  if (want === "github" && env("BRAIN_GITHUB_TOKEN")) return "github";
  if (want === "gitlab" && env("BRAIN_GITLAB_TOKEN")) return "gitlab";
  if (env("BRAIN_GITLAB_TOKEN")) return "gitlab";
  if (env("BRAIN_GITHUB_TOKEN")) return "github";
  return "";
}

export function brainConfigured() {
  return brainBackend() !== "";
}

// Rate limits. The brain host answers 429 ("too many requests") when many
// answers read it at once (32 failures in 24h on 2026-12-14, none retried).
// A 429 means the request was not processed, so it is safe to send again,
// writes included. Retry up to twice, wait the host's Retry-After (seconds or
// a date), capped so one answer never waits long, and fall back to a short
// pause when the header is missing.
export const RETRY_429_MAX = 2;
export const RETRY_WAIT_CAP_MS = 5000;
const RETRY_WAIT_DEFAULT_MS = [1000, 2000];
let sleepImpl = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export function _setSleepForTests(fn) {
  sleepImpl = fn || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
}

export function retryAfterMs(res, attempt = 0) {
  const raw = String((res && res.headers && res.headers.get && res.headers.get("retry-after")) || "").trim();
  let ms = NaN;
  if (/^\d+(\.\d+)?$/.test(raw)) ms = Number(raw) * 1000;
  else if (raw) {
    const at = Date.parse(raw);
    if (Number.isFinite(at)) ms = at - Date.now();
  }
  if (!Number.isFinite(ms)) ms = RETRY_WAIT_DEFAULT_MS[Math.min(attempt, RETRY_WAIT_DEFAULT_MS.length - 1)];
  return Math.max(0, Math.min(ms, RETRY_WAIT_CAP_MS));
}

// fetch that retries a 429 (see above). Any other answer is returned as is.
export async function fetchRetry429(url, init = {}) {
  let res = await fetch(url, init);
  for (let attempt = 0; res.status === 429 && attempt < RETRY_429_MAX; attempt++) {
    if (init.signal && init.signal.aborted) break;
    const wait = retryAfterMs(res, attempt);
    console.warn(`[brain-repo] 429 from the brain host, retry ${attempt + 1} of ${RETRY_429_MAX} in ${wait} ms`);
    await res.body?.cancel().catch(() => {});
    await sleepImpl(wait);
    res = await fetch(url, init);
  }
  return res;
}

// The clients folder list, kept for 60 seconds. One answer reads it two to
// four times and every answer starts with it. Only a good answer is kept.
export const CLIENT_LIST_TTL_MS = 60000;
const listCache = new Map();
export function _clearListCacheForTests() {
  listCache.clear();
}

const jsonResponse = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });

function headerOf(init, name) {
  const h = init && init.headers;
  if (!h) return "";
  if (typeof h.get === "function") return h.get(name) || "";
  const k = Object.keys(h).find((x) => x.toLowerCase() === name.toLowerCase());
  return k ? String(h[k]) : "";
}

// GitHub path (relative to /repos/<repo>/) -> Response, GitHub-shaped.
// accept overrides the Accept header in init when given.
export async function brainFetch(path, init = {}, accept = "", userAgent = "syncview-brain") {
  const isList = String(init.method || "GET").toUpperCase() === "GET" && /^contents\/clients\/?(\?|$)/.test(path);
  if (!isList) return brainFetchLive(path, init, accept, userAgent);
  const key = `${brainBackend()}|${env("BRAIN_GITLAB_PROJECT") || env("BRAIN_REPO")}|${path}`;
  const hit = listCache.get(key);
  if (hit && Date.now() - hit.at < CLIENT_LIST_TTL_MS) {
    return new Response(hit.body, { status: 200, headers: { "Content-Type": "application/json" } });
  }
  const res = await brainFetchLive(path, init, accept, userAgent);
  if (res.ok && typeof res.clone === "function") {
    const body = await res.clone().text().catch(() => "");
    if (body) listCache.set(key, { at: Date.now(), body });
  }
  return res;
}

function brainFetchLive(path, init = {}, accept = "", userAgent = "syncview-brain") {
  const mime = accept || headerOf(init, "Accept") || "application/vnd.github+json";
  if (brainBackend() === "gitlab") return gitlabFetch(path, init, mime);
  const repo = env("BRAIN_REPO") || "synchro-social/synchro-brain";
  const headers = { ...(init.headers || {}) };
  for (const k of Object.keys(headers)) if (k.toLowerCase() === "accept") delete headers[k];
  return fetchRetry429(`https://api.github.com/repos/${repo}/${path}`, {
    ...init,
    headers: {
      ...headers,
      Authorization: `Bearer ${env("BRAIN_GITHUB_TOKEN")}`,
      Accept: mime,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": userAgent,
    },
  });
}

function gl(rest, init = {}) {
  const api = env("BRAIN_GITLAB_API") || "https://gitlab.com/api/v4";
  const project = encodeURIComponent(env("BRAIN_GITLAB_PROJECT") || "synchro-social/synchro-brain");
  return fetchRetry429(`${api}/projects/${project}/${rest}`, {
    ...init,
    headers: { ...(init.headers || {}), "PRIVATE-TOKEN": env("BRAIN_GITLAB_TOKEN") },
  });
}

// Pass a GitLab failure through with its status (403/404 stay visible to callers and logs).
async function passFailure(r, what) {
  const text = await r.text().catch(() => "");
  if (r.status !== 404) console.warn(`[brain-repo] GitLab ${what} answered ${r.status}: ${text.slice(0, 200)}`);
  return jsonResponse({ message: text.slice(0, 500) || `gitlab_${r.status}` }, r.status);
}

function splitPath(path) {
  const q = path.indexOf("?");
  const base = q < 0 ? path : path.slice(0, q);
  const params = new URLSearchParams(q < 0 ? "" : path.slice(q + 1));
  return { base, params };
}

const encFile = (p) => encodeURIComponent(decodeURIComponent(p).replace(/^\/+|\/+$/g, ""));

async function listTree(dir, ref, recursive = false, signal = undefined) {
  const out = [];
  for (let page = 1; page <= 50; page++) {
    const q = new URLSearchParams({ path: dir, ref, per_page: "100", page: String(page) });
    if (recursive) q.set("recursive", "true");
    const r = await gl(`repository/tree?${q}`, { signal });
    if (!r.ok) return { response: r };
    const items = await r.json();
    out.push(...items);
    const next = r.headers.get("x-next-page");
    if (!next || items.length < 100) break;
  }
  return { items: out };
}

async function fileMeta(filePath, ref, signal = undefined) {
  const r = await gl(`repository/files/${encFile(filePath)}?ref=${encodeURIComponent(ref)}`, { signal });
  if (!r.ok) return { response: r };
  return { meta: await r.json() };
}

async function gitlabFetch(path, init, mime) {
  const signal = init.signal || undefined;
  const method = String(init.method || "GET").toUpperCase();
  const { base, params } = splitPath(path);
  const ref = params.get("ref") || env("BRAIN_BRANCH") || "main";

  if (base.startsWith("contents/") || base === "contents") {
    const filePath = decodeURIComponent(base.slice("contents".length).replace(/^\/+/, ""));
    if (method === "PUT") return gitlabPut(filePath, init);
    if (method !== "GET") return jsonResponse({ message: "unsupported" }, 405);
    if (/raw/.test(mime)) {
      const r = await gl(`repository/files/${encFile(filePath)}/raw?ref=${encodeURIComponent(ref)}`, { signal });
      if (!r.ok) return passFailure(r, `raw ${filePath}`);
      return new Response(r.body, { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }
    // JSON: a file (base64 content and sha) or a directory listing.
    const f = await fileMeta(filePath, ref, signal);
    if (f.meta) {
      const m = f.meta;
      return jsonResponse({
        type: "file", encoding: "base64", name: m.file_name, path: m.file_path, sha: m.blob_id,
        size: m.size, content: m.content, last_commit_id: m.last_commit_id,
      });
    }
    if (f.response.status !== 404 && f.response.status !== 400) return passFailure(f.response, `file ${filePath}`);
    await f.response.body?.cancel();
    const t = await listTree(filePath, ref, false, signal);
    if (t.response) return passFailure(t.response, `tree ${filePath}`);
    if (!t.items.length) return jsonResponse({ message: "Not Found" }, 404);
    return jsonResponse(t.items.map((i) => ({
      name: i.name, path: i.path, sha: i.id, type: i.type === "tree" ? "dir" : i.type === "blob" ? "file" : i.type,
    })));
  }

  // commits?path=<p>&sha=<ref>&per_page=N -> [{ sha, commit: { committer: { date }, message } }]
  if (base === "commits" && method === "GET") {
    const q = new URLSearchParams({ ref_name: params.get("sha") || ref, per_page: params.get("per_page") || "20" });
    if (params.get("path")) q.set("path", params.get("path"));
    const r = await gl(`repository/commits?${q}`, { signal });
    if (!r.ok) return passFailure(r, "commits");
    const list = await r.json();
    return jsonResponse(list.map((c) => ({
      sha: c.id,
      commit: {
        message: c.message,
        author: { name: c.author_name, date: c.authored_date },
        committer: { name: c.committer_name, date: c.committed_date },
      },
    })));
  }

  // commits/<ref>: the commit sha (plain text when the sha media type is asked for).
  if (base.startsWith("commits/") && method === "GET") {
    const r = await gl(`repository/commits/${encodeURIComponent(decodeURIComponent(base.slice(8)))}`, { signal });
    if (!r.ok) return passFailure(r, "commit");
    const c = await r.json();
    if (/sha/.test(mime)) return new Response(c.id, { status: 200, headers: { "Content-Type": "text/plain" } });
    return jsonResponse({ sha: c.id, commit: { message: c.message, committer: { date: c.committed_date } } });
  }

  // zipball/<ref>: the repository archive as a zip.
  if (base.startsWith("zipball/") && method === "GET") {
    const r = await gl(`repository/archive.zip?sha=${encodeURIComponent(decodeURIComponent(base.slice(8)))}`, { signal });
    if (!r.ok) return passFailure(r, "archive");
    return new Response(r.body, { status: 200, headers: { "Content-Type": "application/zip" } });
  }

  return jsonResponse({ message: `brain-repo: unsupported ${method} ${base}` }, 501);
}

// GitHub "create or update file contents" on GitLab's commits API.
async function gitlabPut(filePath, init) {
  let body;
  try {
    body = JSON.parse(String(init.body || "{}"));
  } catch (_e) {
    return jsonResponse({ message: "bad body" }, 400);
  }
  const branch = String(body.branch || env("BRAIN_BRANCH") || "main");
  const f = await fileMeta(filePath, branch);
  let exists = false;
  let lastCommit = "";
  if (f.meta) {
    exists = true;
    lastCommit = f.meta.last_commit_id || "";
    if (!body.sha) return jsonResponse({ message: "sha wasn't supplied" }, 422);
    if (String(body.sha) !== f.meta.blob_id) return jsonResponse({ message: "file has changed" }, 409);
  } else if (f.response.status !== 404) {
    return passFailure(f.response, `file ${filePath}`);
  } else {
    await f.response.body?.cancel();
    if (body.sha) return jsonResponse({ message: "file no longer exists" }, 409);
  }
  const action = {
    action: exists ? "update" : "create",
    file_path: filePath,
    content: String(body.content || "").replace(/\s+/g, ""),
    encoding: "base64",
  };
  if (exists && lastCommit) action.last_commit_id = lastCommit;
  const r = await gl("repository/commits", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ branch, commit_message: String(body.message || "SyncView brain write"), actions: [action] }),
  });
  if (!r.ok) {
    const text = await r.text().catch(() => "");
    // GitLab says 400 for "already exists" / "has been modified" races: GitHub's 409.
    if (r.status === 400 && /already exists|modified|changed|conflict/i.test(text)) return jsonResponse({ message: text.slice(0, 300) }, 409);
    console.warn(`[brain-repo] GitLab commit answered ${r.status}: ${text.slice(0, 200)}`);
    return jsonResponse({ message: text.slice(0, 500) || `gitlab_${r.status}` }, r.status);
  }
  const c = await r.json();
  return jsonResponse({ content: { path: filePath }, commit: { sha: c.id, html_url: c.web_url } }, exists ? 200 : 201);
}
