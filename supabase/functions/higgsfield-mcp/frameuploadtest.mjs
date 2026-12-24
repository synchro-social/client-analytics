// studio_action "frame_upload_test": a minimal Frame.io WRITE test for the test client only.
// It finds the client's folder (CLIENTS project > "2026" > "<N>. <Month> 2026" > client folder, names matched
// without regard to case), makes one subfolder "Connector test" there (reused when it exists) and puts one tiny
// text file in it (skipped when it is already there). It never deletes or renames anything. A missing client folder is made in the newest month folder; a missing project, year or month folder is reported, never made. Ids come from Frame.io at run time.
// Plain JavaScript with no Deno parts, so a unit test can run it. deps:
//   allowed()                          -> true or false
//   isTestClient(name)                 -> true or false (optional; production leaves it out and the TEST_CLIENT_RE guard is used)
//   call(method, path, body)           -> { status, json, text } for one Frame.io V4 call (path starts with /accounts), or throws
//   put(url, bytes, headers)           -> { status, text } for the upload PUT of the bytes, or throws
// Nothing returned or thrown may hold a token: errors are cleaned by safeText before they are shown.

import { TEST_CLIENT_RE } from "./trialreels.mjs";

export const PROJECT_NAME = "clients";
export const YEAR_NAME = "2026";
export const SUBFOLDER = "Connector test";
export const FILE_NAME = "connector-test.txt";
export const FILE_TEXT = "Connector write test. Safe to delete.\n";
export const MONTH_RE = /^\s*(\d{1,2})\s*\.\s*(january|february|march|april|may|june|july|august|september|october|november|december)\s+2026\s*$/i;
const MAX_PAGES = 20;

export const clean = (v) => String(v == null ? "" : v).trim();
export const same = (a, b) => clean(a).toLowerCase() === clean(b).toLowerCase();
export const squash = (v) => clean(v).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

// Frame.io's own words for a failure, with anything that could be a token or a signed address taken out.
export function safeText(res) {
  const j = res && res.json;
  let t = "";
  if (j && Array.isArray(j.errors) && j.errors.length) t = j.errors.map((e) => [e && e.title, e && e.detail].filter(Boolean).join(": ")).filter(Boolean).join("; ");
  else if (j && (j.message || j.error || j.detail)) t = clean(j.message || j.error || j.detail);
  if (!t) t = clean(res && res.text);
  return t.replace(/https?:\/\/\S+/gi, "[link]").replace(/bearer\s+\S+/gi, "[token]").replace(/[A-Za-z0-9_\-.~+/=]{40,}/g, "[cut]").replace(/\s+/g, " ").slice(0, 300);
}

export class Step extends Error {}
export const stop = (step, res) => new Step(`Failed at ${step}: Frame.io answered ${res && res.status ? res.status : "nothing"}${safeText(res) ? ` (${safeText(res)})` : ""}.`);

export async function ask(deps, step, method, path, body) {
  let res;
  try { res = await deps.call(method, path, body); } catch (e) { throw new Step(`Failed at ${step}: Frame.io did not answer (${safeText({ text: e && e.message }) || "no reason given"}).`); }
  if (!res || res.status < 200 || res.status >= 300) throw stop(step, res);
  return res;
}

export async function listAll(deps, step, path) {
  const out = [];
  let next = path + (path.includes("?") ? "&" : "?") + "page_size=100";
  for (let page = 0; next; page++) {
    if (page >= MAX_PAGES) throw new Step(`Failed at ${step}: the list is longer than ${MAX_PAGES} pages, so it cannot be searched safely.`);
    const res = await ask(deps, step, "GET", next);
    for (const x of ((res.json && res.json.data) || [])) if (x) out.push(x);
    const n = clean(res.json && res.json.links && res.json.links.next).replace(/^https:\/\/api\.frame\.io\/v4/i, "");
    next = n.startsWith("/accounts/") ? n : "";
  }
  return out;
}

export const folderIn = async (deps, step, acct, folderId) => (await listAll(deps, step, `/accounts/${acct}/folders/${folderId}/children`));
export const isFolder = (x) => x && x.type === "folder";

// The CLIENTS project's root folder: { acct, root, project }.
export async function findProject(deps) {
  const accounts = await listAll(deps, "listing the Frame.io accounts", "/accounts");
  for (const a of accounts) {
    const acct = clean(a.id);
    if (!acct) continue;
    for (const w of await listAll(deps, "listing the workspaces", `/accounts/${acct}/workspaces`)) {
      for (const p of await listAll(deps, "listing the projects", `/accounts/${acct}/workspaces/${clean(w.id)}/projects`)) {
        if (same(p.name, PROJECT_NAME) && clean(p.root_folder_id)) return { acct, root: clean(p.root_folder_id), project: clean(p.id) };
      }
    }
  }
  throw new Step('Failed: no Frame.io project named "CLIENTS" is visible to the connected Frame.io login. Nothing was changed.');
}

export async function frameUploadTest(deps, args) {
  const a = args && typeof args === "object" ? args : {};
  if (!(await deps.allowed())) return "Not allowed: Frame.io is not switched on for this link or this name. Nothing was changed. On the shared team link, pass the person's first name as \"who\" and call this again.";
  const client = clean(a.client);
  if (!client) return "Give client: the test client's name. Nothing was changed.";
  const isTest = typeof deps.isTestClient === "function" ? deps.isTestClient : (c) => TEST_CLIENT_RE.test(c);
  if (!isTest(client)) return "Refused: the Frame.io write test runs only on the test client. Nothing was changed.";
  const steps = [];
  try {
    const { acct, root } = await findProject(deps);
    steps.push("found the CLIENTS project");
    const year = (await folderIn(deps, "reading the project's folders", acct, root)).find((f) => isFolder(f) && same(f.name, YEAR_NAME));
    if (!year) throw new Step(`Failed: the CLIENTS project has no "${YEAR_NAME}" folder. Nothing was changed.`);
    const months = (await folderIn(deps, `reading the "${YEAR_NAME}" folder`, acct, clean(year.id)))
      .filter((f) => isFolder(f) && MONTH_RE.test(clean(f.name)))
      .sort((x, y) => Number(MONTH_RE.exec(clean(y.name))[1]) - Number(MONTH_RE.exec(clean(x.name))[1]));
    if (!months.length) throw new Step(`Failed: no month folder like "11. November 2026" inside "${YEAR_NAME}". Nothing was changed.`);
    let clientFolder = null, inMonth = "";
    for (const m of months) {
      const hit = (await folderIn(deps, `reading the "${clean(m.name)}" folder`, acct, clean(m.id))).find((f) => isFolder(f) && squash(f.name) === squash(client));
      if (hit) { clientFolder = hit; inMonth = clean(m.name); break; }
    }
    let clientNote;
    if (clientFolder) { steps.push(`FOUND the client folder in "${inMonth}" (not created)`); clientNote = "found, not created"; }
    else {
      const newest = months[0];
      const looked = months.map((m) => clean(m.name)).join(", ");
      const made = await ask(deps, `creating the client folder in "${clean(newest.name)}" (looked in: ${looked})`, "POST", `/accounts/${acct}/folders/${clean(newest.id)}/folders`, { data: { name: client } });
      clientFolder = (made.json && made.json.data) || {};
      if (!clean(clientFolder.id)) throw new Step(`Failed at creating the client folder: Frame.io answered ${made.status} but gave no folder. Check "${clean(newest.name)}" before trying again.`);
      inMonth = clean(newest.name);
      steps.push(`CREATED the client folder in "${inMonth}" (it was missing from all ${months.length} month folders: ${looked})`);
      clientNote = "created just now";
    }

    let sub = (await folderIn(deps, "reading the client folder", acct, clean(clientFolder.id))).find((f) => isFolder(f) && same(f.name, SUBFOLDER));
    if (sub) steps.push(`reused the existing "${SUBFOLDER}" folder`);
    else {
      const made = await ask(deps, `creating the "${SUBFOLDER}" folder`, "POST", `/accounts/${acct}/folders/${clean(clientFolder.id)}/folders`, { data: { name: SUBFOLDER } });
      sub = (made.json && made.json.data) || {};
      if (!clean(sub.id)) throw new Step(`Failed at creating the "${SUBFOLDER}" folder: Frame.io answered ${made.status} but gave no folder. Check the client folder before trying again.`);
      steps.push(`created the "${SUBFOLDER}" folder`);
    }
    const link = clean(sub.view_url) || "(Frame.io gave no link: open the client folder and look for \"" + SUBFOLDER + "\")";

    const existing = (await folderIn(deps, `reading the "${SUBFOLDER}" folder`, acct, clean(sub.id))).find((f) => f && f.type === "file" && same(f.name, FILE_NAME));
    if (existing) steps.push(`left the existing ${FILE_NAME} alone`);
    else {
      const bytes = new TextEncoder().encode(FILE_TEXT);
      const made = await ask(deps, "asking Frame.io for an upload address", "POST", `/accounts/${acct}/folders/${clean(sub.id)}/files/local_upload`, { data: { name: FILE_NAME, file_size: bytes.length } });
      const d = (made.json && made.json.data) || {};
      const url = clean(d.upload_urls && d.upload_urls[0] && d.upload_urls[0].url);
      if (!url) throw new Step("Failed at asking Frame.io for an upload address: it gave none. The empty file may now sit in the folder.");
      let put;
      try { put = await deps.put(url, bytes, { "Content-Type": clean(d.media_type) || "text/plain", "x-amz-acl": "private" }); }
      catch (e) { throw new Step(`Failed at sending the file: the upload address did not answer (${safeText({ text: e && e.message }) || "no reason given"}).`); }
      if (!put || put.status < 200 || put.status >= 300) throw stop("sending the file", put);
      steps.push(`uploaded ${FILE_NAME} (${bytes.length} bytes)`);
    }
    return `Frame.io write test passed: ${steps.join("; ")}.\nClient folder: ${clientNote}, in "${inMonth}".\nConnector test folder: ${link}\nNothing was deleted or renamed.`;
  } catch (e) {
    if (e instanceof Step) return `Frame.io write test did not finish. ${e.message}\nDone before that: ${steps.length ? steps.join("; ") : "nothing"}. Nothing was deleted.`;
    throw e;
  }
}
