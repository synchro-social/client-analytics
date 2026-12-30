// The real trial-reels Edge Function (supabase/functions/trial-reels/index.ts), run under Deno against an in-memory
// stand-in for the database's REST API. Fully offline: fictional client, cards and links, fake role keys.
//   deno run --allow-env --allow-net=127.0.0.1 --allow-read --node-modules-dir=auto test/trial-reels-function-deno.ts
// It walks a card through the whole flow and checks the refusals that keep the card's one link and status safe.

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {
  syncview_runtime_flags: [{ key: "trial_reels_pages", value: { clients: ["fixtureclient"] } }],
  calendar_posts: [
    { id: "p1", client: "fixtureclient", video_status: "Client Approval", asset_url: "https://f.io/fixture-a", video_deliverable_id: "11111111-1111-4111-8111-111111111111" },
    { id: "p2", client: "fixtureclient", video_status: "In Progress", asset_url: "", video_deliverable_id: null },
    { id: "p9", client: "otherclient", video_status: "In Progress", asset_url: "", video_deliverable_id: null },
  ],
  deliverables: [{ id: "11111111-1111-4111-8111-111111111111", file_url: "https://f.io/fixture-a" }],
  deliverable_events: [],
  studio_trial_versions: ["A", "B", "C", "D", "E"].map((l, i) => ({
    id: "v" + l, client: "fixtureclient", batch: "Fixture batch", video: "7", letter: l, hook: "Fictional hook " + l, status: "waiting",
    post_id: "p1", frame_url: l === "E" ? null : "https://f.io/fixture-" + l.toLowerCase(), revision: 0,
    smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, change_by: null, change_note: null, change_at: null,
    posted_at: null, trial_ends_at: null, updated_at: "2026-10-27T09:00:0" + i + ".000Z",
  })),
  trial_reel_cards: [],
  calendar_post_events: [],
  studio_trial_requests: [],
  client_access: [{ slug: "fixtureclient", review_token: "fixture-review-token" }],
  clients: [{ slug: "fixtureclient", active: true }],
};

// ILIKE as Postgres reads it: `%` (PostgREST also takes `*`) is any run, `_` is any one character, `\` escapes.
function ilike(val: string, pattern: string): boolean {
  let re = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "\\" && i + 1 < pattern.length) re += pattern[++i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    else if (c === "%" || c === "*") re += ".*";
    else if (c === "_") re += ".";
    else re += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp("^" + re + "$", "is").test(val);
}

function matches(row: Row, params: URLSearchParams): boolean {
  for (const [k, v] of params) {
    if (["select", "order", "limit", "offset", "on_conflict", "columns"].includes(k)) continue;
    // A JSON path filter (route_written->>rv, payload->>receipt_id), as PostgREST reads it.
    const path = k.split("->>");
    let cell: unknown = row[path[0]];
    if (path.length > 1) { const o = cell && typeof cell === "object" ? cell as Row : null; cell = o ? o[path[1]] : null; }
    if (v === "is.null") { if (cell !== null && cell !== undefined) return false; continue; }
    if (v.startsWith("gt.")) { if (!(Number(cell) > Number(v.slice(3)))) return false; continue; }
    const val = String(cell ?? "");
    if (v.startsWith("eq.") && val !== v.slice(3)) return false;
    if (v.startsWith("ilike.") && !ilike(val, v.slice(6))) return false;
    if (v.startsWith("in.(") && !v.slice(4, -1).split(",").map((x) => x.replace(/^"|"$/g, "")).includes(val)) return false;
  }
  return true;
}

const moved = { id: "" };
// The next N writes to (or reads of) this table are refused (a database error), set by a check below.
const refuse: Record<string, number> = {}, refuseRead: Record<string, number> = {};
// What somebody else does between our read and our write: run once, just before the next write to this table.
const meanwhile: { table: string; run: (() => void) | null } = { table: "", run: null };
// The same just before a read is answered: `of` is how that read starts.
const atRead: { of: string; run: null | (() => void) } = { of: "", run: null };
// The keys these tables hold unique: a second row with the same one is refused (23505), as live does.
// From the checks of 21 December on, a new row has every column (as live's tables answer it) and a card's rules are decided by the
// database's own function, trial_rules_decide, as its migration writes it.
const live = { on: false };
const COLUMNS: Record<string, Row> = {
  trial_reel_cards: { winner_letter: null, rules: null, card_letter: null, trial_only: false, scheduled_at: null, trial_closed_at: null, swap_record: null, swap_count: 0, route_written: null, kasper_ping: null },
  studio_trial_versions: { hook: null, thumbnail_url: null, caption: null, cta: null, parts: null, smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, client_pass_at: null, change_by: null, change_note: null,
    change_at: null, change_part: null, posted_at: null, trial_ends_at: null, revision: 0 },
};
function decideRules(b: Row): string | null {
  const sw = tables.trial_reel_cards.find((r) => r.client === b.p_client && r.post_id === b.p_post_id);
  if (!sw) return null;
  if (sw.rules != null) return String(sw.rules);
  const row = (id: string) => tables.studio_trial_versions.find((r) => r.id === id);
  if (Object.entries((b.p_seen || {}) as Row).some(([id, at]) => !row(id) || row(id)!.updated_at !== at)) return null;
  for (const [id, parts] of Object.entries((b.p_parts || {}) as Row)) Object.assign(row(id)!, { parts, updated_at: new Date().toISOString() });
  Object.assign(sw, { rules: b.p_rules, card_letter: b.p_card_letter, updated_at: new Date().toISOString() });
  return String(b.p_rules);
}
const UNIQUE: Record<string, string[][]> = { studio_trial_versions: [["id"], ["client", "batch", "video", "letter"]], trial_reel_cards: [["client", "post_id"]] };
const W_on = () => tables.studio_trial_versions.some((r) => r.status === "on trial");
const broadcasts: Row[] = [];
// The placement pushes production-write received (step 4), how it answers them, and the receipts' id counter.
const pushes: { body: Row; headers: Record<string, string> }[] = [];
const pushAnswer: { code: string } = { code: "" };
let eventSeq = 100;
// Each answer of the stand-in database can be made to take this long (the speed checks at the end).
const latency = { ms: 0 };
// The reads it was asked (table and address), while a check listens; and its row cap (the platform answers at most 1,000 rows).
const asked: { on: boolean; reads: string[]; cap: number; last: number } = { on: false, reads: [], cap: 0, last: 0 };
const realServe = Deno.serve.bind(Deno);
const db = realServe({ port: 0, hostname: "127.0.0.1", onListen() {} }, async (req) => {
  asked.last = performance.now();
  if (latency.ms) await new Promise((r) => setTimeout(r, latency.ms));
  const u = new URL(req.url);
  const t = u.pathname.replace(/^\/rest\/v1\//, "");
  // Realtime's broadcast endpoint (the function says each change to the staff pages that have the client open).
  if (u.pathname === "/realtime/v1/api/broadcast" && req.method === "POST") { broadcasts.push(await req.json()); return new Response("{}", { status: 202 }); }
  // production-write's status operation, as the placement reconcile calls it (step 4): recorded, answered by the check.
  if (u.pathname === "/functions/v1/production-write" && req.method === "POST") {
    const body = await req.json();
    pushes.push({ body, headers: Object.fromEntries(req.headers) });
    const item = tables.deliverables.find((d) => d.id === body.id);
    const code = pushAnswer.code;
    if (code) return new Response(JSON.stringify({ ok: false, error: code }), { status: 409, headers: { "content-type": "application/json" } });
    if (!item || item.status !== body.expected_status || item.updated_at !== body.expected_updated_at) {
      return new Response(JSON.stringify({ ok: false, error: "write_conflict" }), { status: 409, headers: { "content-type": "application/json" } });
    }
    const from = item.status;
    item.status = body.status; item.updated_at = new Date(Date.now() + pushes.length).toISOString();
    tables.deliverable_events.push({ id: ++eventSeq, deliverable_id: body.id, action: "status_change", from_status: from, to_status: body.status, actor: "Fixture Admin",
      payload: { outbound: { dedup_key: "write-ui:status:deliverable:" + body.id + ":" + body.request_id } } });
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
  }
  if (live.on && t === "rpc/trial_rules_decide") return new Response(JSON.stringify(decideRules(await req.json())), { status: 200, headers: { "content-type": "application/json" } });
  const rows = tables[t];
  if (!rows) return new Response(JSON.stringify({ message: "no table " + t }), { status: 404 });
  const single = (req.headers.get("accept") || "").includes("vnd.pgrst.object");
  const out = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
  if (req.method === "GET") {
    if (atRead.run && (t + decodeURIComponent(u.search)).startsWith(atRead.of)) { const run = atRead.run; atRead.run = null; run(); }
    if (asked.on) asked.reads.push(t + "?" + decodeURIComponent(u.search));
    if (refuseRead[t] > 0) { refuseRead[t]--; return out({ code: "57014", message: "fixture refused this read" }, 503); }
    let all = rows.filter((r) => matches(r, u.searchParams));
    // The history is read newest first and one line at a time: the order and the limit count there.
    const [by, way] = (u.searchParams.get("order") || "").split(".");
    if (by === "id" && t.endsWith("_events")) all = [...all].sort((a, b) => (Number(a.id) - Number(b.id)) * (way === "desc" ? -1 : 1));
    if (t.endsWith("_events") && u.searchParams.get("limit")) all = all.slice(0, Number(u.searchParams.get("limit")));
    const hit = asked.cap ? all.slice(Number(u.searchParams.get("offset")) || 0).slice(0, asked.cap) : all;
    return single ? (hit.length ? out(hit[0]) : out({ message: "none" }, 406)) : out(hit);
  }
  if (req.method === "POST" || req.method === "PATCH") {
    if (refuse[t] > 0) { refuse[t]--; return out({ code: "57014", message: "fixture refused this write" }, 503); }
    if (meanwhile.run && meanwhile.table === t) { const run = meanwhile.run; meanwhile.run = null; run(); }
  }
  if (req.method === "POST") {
    const body = await req.json();
    // studio_trial_versions.deliverable_id is a uuid column: Postgres refuses anything else (22P02), as live does.
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (t === "studio_trial_versions" && (Array.isArray(body) ? body : [body]).some((r: Row) => r.deliverable_id != null && !uuid.test(String(r.deliverable_id)))) {
      return out({ code: "22P02", message: "invalid input syntax for type uuid" }, 400);
    }
    const list = (Array.isArray(body) ? body : [body]) as Row[];
    const taken = (r: Row, i: number) => (UNIQUE[t] || []).some((cols) => [...rows, ...list.slice(0, i)].some((x) => cols.every((c) => x[c] != null && String(x[c]) === String(r[c]))));
    if (list.some(taken)) return out({ code: "23505", message: "duplicate key value violates unique constraint" }, 409);
    for (const r of list) rows.push({ ...(live.on ? COLUMNS[t] || {} : {}), ...(t === "calendar_post_events" ? { id: ++eventSeq } : {}), ...r });
    return out(list, 201);
  }
  if (req.method === "PATCH") {
    const body = await req.json();
    // A row the studio touches between our read and our write (set by a check below).
    const id = (u.searchParams.get("id") || "").replace(/^eq\./, "");
    if (moved.id && id === moved.id) { const row = rows.find((r) => r.id === id); if (row) row.updated_at = "2026-10-27T23:59:59.000Z"; moved.id = ""; }
    const hit = rows.filter((r) => matches(r, u.searchParams));
    for (const r of hit) Object.assign(r, body);
    return out(hit);
  }
  return out({ message: "method" }, 405);
});

Deno.env.set("SUPABASE_URL", "http://127.0.0.1:" + db.addr.port);
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "fixture-service-key");
Deno.env.set("ROLE_KEY_SMM", "fixture-smm-key");
Deno.env.set("ROLE_KEY_ADMIN", "fixture-admin-key");
Deno.env.set("ROLE_KEY_CREATIVE", "fixture-creative-key");
Deno.env.set("SUPABASE_ANON_KEY", "fixture-anon-key");
Deno.env.set("CALENDAR_AUTO_POSTED_ACTOR", "Fixture Admin");

// The work an answer leaves running (EdgeRuntime.waitUntil, as the platform has it), so a check can wait for its end.
const running = new Set<Promise<unknown>>();
(globalThis as unknown as Row).EdgeRuntime = { waitUntil: (p: Promise<unknown>) => { const q = p.catch(() => null).finally(() => running.delete(q)); running.add(q); } };
const calm = async () => { while (running.size) await Promise.all([...running]); };
type Handler = (req: Request) => Promise<Response>;
const registered: { h: Handler | null } = { h: null };
(Deno as unknown as { serve: unknown }).serve = (h: Handler) => { registered.h = h; return { finished: Promise.resolve() }; };
await import("../supabase/functions/trial-reels/index.ts");
(Deno as unknown as { serve: unknown }).serve = realServe;
if (!registered.h) throw new Error("trial-reels did not register a handler");
const handler: Handler = registered.h;

let passed = 0;
const failures: string[] = [];
function ok(c: unknown, m: string) { if (!c) { failures.push(m); console.error("FAIL  " + m); } else { passed++; console.log("  ok  " + m); } }
// Headers every call carries while a check sets them (the page's roster actor, step 4's Kasper check).
const extraHeaders: Record<string, string> = {};
async function call(body: Row, who: "smm" | "admin" | "creative" | "client-token" | "client-none" = "smm") {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (who === "smm") headers["x-syncview-key"] = "fixture-smm-key";
  if (who === "admin") headers["x-syncview-key"] = "fixture-admin-key";
  if (who === "creative") headers["x-syncview-key"] = "fixture-creative-key";
  if (who === "client-token") headers["x-syncview-client-token"] = "fixture-review-token";
  // A staff call with no named actor is sent as the roster's "Fixture Switcher" (assertSwitchStaff needs a named, active roster
  // member; a check that is about a missing or different actor sets its own through extraHeaders).
  headers["x-syncview-actor"] = "Fixture Switcher";
  Object.assign(headers, extraHeaders);
  const res = await handler(new Request("http://fn/trial-reels", { method: "POST", headers, body: JSON.stringify({ client: "fixtureclient", post_id: "p1", ...body }) }));
  return { status: res.status, body: await res.json() as Row };
}
const v = (l: string) => tables.studio_trial_versions.find((r) => r.letter === l)!;

// Each step is checked right after it runs (the rows are shared and later steps change them).
async function step(body: Row, who: "smm" | "admin" | "creative" | "client-token" | "client-none" = "smm") {
  const q = console.log; console.log = () => {};
  try { return await call(body, who); } finally { console.log = q; }
}
const off = await step({ action: "read" });
ok(off.status === 200 && off.body.ok === true && off.body.enabled === false && !("versions" in off.body),
  "a read of a card whose switch is off answers enabled: false with no versions (no 409 in Production's console)");
const offWrite = await step({ action: "version_add", link: "https://f.io/x" });
ok(offWrite.status === 409 && offWrite.body.error === "trial_reels_off", "any other action on a card whose switch is off still answers trial_reels_off");
// Turning the switch on is a roster-checked staff action (assertSwitchStaff): the person who sends it is a named, active
// roster member holding the same role as the key, and the trial_reels_switch_staff flag lists them. Every switch_set
// below runs as this person until a later step replaces the roster.
tables.syncview_runtime_flags.push({ key: "trial_reels_switch_staff", value: { all: true } });
// Clients review a trial only where trial_clients_review lists them (default off since 2026-12-08): these checks are about the
// route that includes the client, so the fixture client is listed. The "clients do not review" route has its own checks below.
tables.syncview_runtime_flags.push({ key: "trial_clients_review", value: { clients: ["fixtureclient"] } });
tables.team_members = [
  { id: "0000aaaa-0000-4000-8000-0000000000a1", name: "Fixture Switcher", role: "smm", active: true },
  { id: "0000aaaa-0000-4000-8000-0000000000a2", name: "Fixture Switcher", role: "admin", active: true },
];
const on = await step({ action: "switch_set", enabled: true });
ok(on.body.ok === true && tables.trial_reel_cards.length === 1, "switch_set turns the card's switch on");
const listed = await step({ action: "list", post_id: "" });
ok(listed.body.ok === true && Object.keys(listed.body.cards as Row).join() === "p1" && ((listed.body.cards as Row).p1 as Row).main_letter === "A", "list: every card of the client whose switch is on, in one answer");
// What an answer says on the channel is sent after it: count once it is out.
await calm();
const bRead = broadcasts.length;
const readStaff = await step({ action: "read" });
await calm();
ok(broadcasts.length === bRead, "a read says nothing on the channel (only changes do)");
ok(readStaff.body.ok === true && (readStaff.body.versions as Row[]).length === 5 && readStaff.body.main_letter === "A", "staff read: five versions, Video A on the card");
{
  const q = console.log; console.log = () => {};
  const r = await handler(new Request("http://fn", { method: "POST", headers: { "content-type": "application/json", "x-syncview-key": "fixture-smm-key" }, body: JSON.stringify({ action: "read", client: "otherclient", post_id: "p9" }) }));
  console.log = q;
  const b = await r.json() as Row;
  ok(r.status === 403 && b.error === "not_enabled", "a client the switch does not list is refused");
}
// list_many (OPEN_REPAIRS 631): many clients' lists in one request, the same auth and switch check as one list.
{
  const many = await step({ action: "list_many", clients: ["fixtureclient", "otherclient"] });
  const got = (many.body.clients || {}) as Row;
  ok(many.status === 200 && many.body.ok === true && Object.keys(got).join() === "fixtureclient",
    "list_many: a client the switch does not list gets nothing at all (" + Object.keys(got).join() + ")");
  ok(JSON.stringify((got.fixtureclient as Row || {}).cards) === JSON.stringify(listed.body.cards),
    "list_many: each client's cards are exactly what its own list answers");
  const none = await step({ action: "list_many", clients: ["otherclient"] });
  ok(none.status === 200 && Object.keys((none.body.clients || {}) as Row).length === 0, "list_many: only clients the switch leaves out: an empty answer, nothing read");
  const byToken = await step({ action: "list_many", clients: ["fixtureclient"] }, "client-token");
  ok(byToken.status === 403 && byToken.body.error === "staff_only", "list_many: a client link's token cannot read many lists (" + byToken.status + " " + byToken.body.error + ")");
  const noKey = await step({ action: "list_many", clients: ["fixtureclient"] }, "client-none");
  ok(noKey.status === 401 || noKey.status === 403, "list_many: no key at all is refused (" + noKey.status + ")");
  const tooMany = await step({ action: "list_many", clients: Array.from({ length: 51 }, (_, i) => "c" + i) });
  ok(tooMany.status === 400 && tooMany.body.error === "too_many_clients", "list_many: at most 50 clients a request");
  const empty = await step({ action: "list_many", clients: [] });
  ok(empty.status === 400 && empty.body.error === "invalid_clients", "list_many: no client asked is refused");
  const creative = await step({ action: "list_many", clients: ["fixtureclient"] }, "creative");
  ok(creative.status === 200 && Object.keys((creative.body.clients || {}) as Row).join() === "fixtureclient", "list_many: any staff role may read, as with one list");
}
const clientWrite = await step({ action: "version_drop", letter: "D" }, "client-none");
ok(clientWrite.status === 401 || (clientWrite.status === 403 && clientWrite.body.error === "staff_only"), "a client link with no token cannot drop a version (" + clientWrite.status + " " + clientWrite.body.error + ")");
const clientTokenWrite = await step({ action: "version_drop", letter: "D" }, "client-token");
ok(clientTokenWrite.status === 403 && clientTokenWrite.body.error === "staff_only", "a client link with its token cannot drop a version either");
const clientRead = await step({ action: "read" }, "client-none");
ok(clientRead.body.ok === true && !(clientRead.body.versions as Row[]).some((x) => "hook" in x), "a client link with no token can read (owner, Q5), without hooks");
const drop = await step({ action: "version_drop", letter: "D" });
ok(drop.body.ok === true && v("D").status === "dropped", "the team drops Video D");
const dropMain = await step({ action: "version_drop", letter: "A" });
ok(dropMain.status === 409 && dropMain.body.error === "attach_first" && v("A").status !== "dropped", "the version on the card is dropped only after today's attach moved the card to the next live version");
const eLink = await step({ action: "version_link_set", letter: "E", link: "https://f.io/fixture-e" });
ok(eLink.body.ok === true && v("E").frame_url === "https://f.io/fixture-e", "Video E's link is pasted");
const kasperEarly = await step({ action: "answer", stage: "kasper", kind: "approve", letter: "B" }, "admin");
ok(kasperEarly.status === 400 && kasperEarly.body.error === "stage_order", "Kasper cannot answer a version before the SMM has (the server holds the order)");
const smmAll = await step({ action: "answer", stage: "smm", kind: "approve_all" });
ok(smmAll.body.ok === true && ["A", "B", "C", "E"].every((l) => v(l).smm_ok_at) && !v("D").smm_ok_at, "SMM Approve all stamps every live version");
ok((smmAll.body.stages_done as Row).smm === true, "the SMM's stage reports done, so the page can call today's Approve to Kasper");
const kasperAll = await step({ action: "answer", stage: "kasper", kind: "approve_all" }, "admin");
ok((kasperAll.body.stages_done as Row).kasper === true, "Kasper's stage reports done");
const clientB = await step({ action: "answer", kind: "approve", letter: "B" }, "client-token");
ok(clientB.body.ok === true && v("B").status === "approved", "the client (with its token) approves Video B");
const clientC = await step({ action: "answer", kind: "change", letter: "C", note: "Bigger opening text" }, "client-none");
ok(clientC.body.ok === true && v("C").status === "change asked" && v("C").change_by === "client", "the client (no token) asks a change on Video C (" + clientC.status + " " + clientC.body.error + ")");
// The client's "Not this one" (2026-10-28): before the client_pass_at column exists, only the pass is refused.
const passEarly = await step({ action: "answer", kind: "pass", letter: "E" }, "client-none");
ok(passEarly.status === 503 && passEarly.body.error === "pass_unavailable" && v("E").status === "waiting", "before the migration, a client pass answers pass_unavailable and changes nothing");
for (const r of tables.studio_trial_versions) r.client_pass_at = null;
const passStaff = await step({ action: "answer", stage: "smm", kind: "pass", letter: "E" });
ok(passStaff.status === 400 && passStaff.body.error === "pass_client_only", "staff cannot pass (the team drops)");
await calm();
const b0 = broadcasts.length;
const passE = await step({ action: "answer", kind: "pass", letter: "E" }, "client-none");
await calm();
{
  const m = ((broadcasts.slice(b0)[0] || {}).messages as Row[] || [])[0] || {};
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("p1"));
  const h = [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 12);
  ok(m.topic === "trial-reels" && m.event === "changed" && JSON.stringify(m.payload) === JSON.stringify({ h }),
    "a client's answer is said at once on the one trial-reels channel, as a 12-hex hash of the card and nothing else (" + JSON.stringify(m) + ")");
  ok(!/fixtureclient|"p1"/.test(JSON.stringify(broadcasts)), "no broadcast carries a client slug or a card id");
}
ok(passE.body.ok === true && !!v("E").client_pass_at && v("E").status === "waiting" && ((passE.body.versions as Row[]).find((x) => x.letter === "E") as Row).client_pass_at,
  "the client passes on Video E: client_pass_at set, its status left as it was, and the answer says so");
ok(tables.calendar_post_events.some((e) => e.action === "trial_pass" && (e.payload as Row).letter === "E"), "the card's history gets a trial_pass row for Video E");
const unpass = await step({ action: "answer", kind: "approve", letter: "E" }, "client-none");
ok(unpass.body.ok === true && v("E").status === "approved" && v("E").client_pass_at === null, "the client changes their mind: approving Video E takes the pass back");
const aNoAttach = await step({ action: "version_link_set", letter: "A", link: "https://f.io/fixture-a2" });
ok(aNoAttach.status === 409 && aNoAttach.body.error === "attach_first" && v("A").frame_url === "https://f.io/fixture-a", "Video A's link is refused until today's attach has put it on the card (one link, never two)");
const cNew = await step({ action: "version_link_set", letter: "C", link: "https://f.io/fixture-c2" });
ok(cNew.body.restarted === true && v("C").status === "waiting" && v("C").revision === 1 && !v("C").kasper_ok_at, "a new cut of Video C starts it again through the SMM and Kasper (owner, Q3)");
const events = tables.calendar_post_events.map((e) => String(e.action));
ok(events.includes("trial_on") && events.includes("trial_change") && !events.some((a) => a.startsWith("approve_")), "the card's history gets trial_ rows, never approve_ rows");
ok(tables.calendar_posts[0].video_status === "Client Approval" && tables.deliverables[0].file_url === "https://f.io/fixture-a", "the card's status and its one link were never written");

// The rest of the route: approvals, the trial, the winner.
await step({ action: "answer", stage: "smm", kind: "approve", letter: "C" });
await step({ action: "answer", stage: "kasper", kind: "approve", letter: "C" }, "admin");
const all = await step({ action: "answer", kind: "approve_all" }, "client-none");
ok(all.body.card_approvable === true && !("card_behind" in all.body), "the client's last answer tells its page the card can move to Approved (today's approve save)");
const staffAfter = await step({ action: "read" });
ok(staffAfter.body.card_behind === true, "until that save lands, staff see card_behind and the page offers it again");
// Posted starts the trial (owner, 2026-10-28): asked for before, it is refused; once the card is Posted, the next read
// puts every approved version on trial, its 24 h counted from the card's Posted time, with a trial_start ledger row.
const early = await step({ action: "trial_start" });
ok(early.status === 409 && early.body.error === "trial_starts_when_posted" && !W_on(), "the trial cannot be started by hand before the card is Posted (" + early.status + " " + early.body.error + ")");
// Posted an hour ago, so the 24 h are never up yet, whatever day the suite runs (a fixed date went stale on 2026-10-29).
const postedAt = new Date(Date.now() - 3600000).toISOString(), trialEndsAt = new Date(Date.parse(postedAt) + 86400000).toISOString();
Object.assign(tables.calendar_posts[0], { video_status: "Posted", video_status_at: postedAt });
await calm();
const bT = broadcasts.length;
const trial = await step({ action: "read" });
await calm();
ok(trial.body.ok === true && ["A", "B", "C", "E"].every((l) => v(l).status === "on trial" && v(l).posted_at === postedAt && v(l).trial_ends_at === trialEndsAt),
  "the card is Posted: the next read puts every approved version on trial, 24 h from the card's Posted time");
ok(tables.calendar_post_events.filter((e) => e.action === "trial_trial_start").length === 4 && broadcasts.length > bT, "with a trial_start ledger row per version, said on the channel");
const again = await step({ action: "read" });
ok(again.body.ok === true && tables.calendar_post_events.filter((e) => e.action === "trial_trial_start").length === 4, "a second read starts nothing again");
const tooSoon = await step({ action: "winner_set", letter: "C" });
ok(tooSoon.status === 400 && tooSoon.body.error === "trial_not_over", "no winner before the 24 h are up");
for (const r of tables.studio_trial_versions) if (r.status === "on trial") r.trial_ends_at = new Date(Date.now() - 60000).toISOString();   // the 24 h pass
const winEarly = await step({ action: "winner_set", letter: "C" });
ok(winEarly.status === 409 && winEarly.body.error === "attach_first", "the winner is refused until the card's link is the winner's");
tables.deliverables[0].file_url = "https://f.io/fixture-c2";   // what today's attach does for the winner
const win = await step({ action: "winner_set", letter: "C" });
ok(win.body.ok === true && v("C").status === "winner" && ["A", "B", "E"].every((l) => v(l).status === "lost") && tables.trial_reel_cards[0].winner_letter === "C", "Video C wins, the others are lost");
const undoEarly = await step({ action: "winner_undo" });
ok(undoEarly.status === 409 && undoEarly.body.error === "attach_first" && v("C").status === "winner", "Undo is refused until the card's link is back on Video A's");
tables.deliverables[0].file_url = "https://f.io/fixture-a";   // what today's attach does when the page puts A back
const undo = await step({ action: "winner_undo" });
ok(undo.body.ok === true && ["A", "B", "C", "E"].every((l) => v(l).status === "on trial") && tables.trial_reel_cards[0].winner_letter === null, "Undo: every version back on trial, no winner");
tables.deliverables[0].file_url = "https://f.io/fixture-c2";
await step({ action: "winner_set", letter: "C" });
const clientAfter = await step({ action: "read" }, "client-none");
ok((clientAfter.body.versions as Row[]).length === 1 && (clientAfter.body.versions as Row[])[0].letter === "C", "the client link now sees only the winner (owner, Q8)");

// The versions read is exact, case aside: the studio may store the slug in any case, and a longer slug that starts
// with this one is another client. (ILIKE with the slug's `_` and `%` escaped; the slug normalizer drops both today.)
tables.studio_trial_versions.push(
  { ...v("A"), id: "stray", client: "fixtureclientx", post_id: "p2" },
  { ...v("A"), id: "mine", client: "FIXTURECLIENT", post_id: "p2" },
);
await step({ action: "switch_set", enabled: true, post_id: "p2" });
const exact = await step({ action: "read", post_id: "p2" });
const exactIds = ((exact.body.versions || []) as Row[]).map((r) => r.id);
ok(exact.body.ok === true && exactIds.length === 1 && exactIds[0] === "mine", "the versions read matches this client exactly (case aside), never a longer slug");

// Production's rows: each version link's sharing state (staff only), from the providers' own answers. No real network:
// every address that is not the stand-in database is answered here.
const realFetch = globalThis.fetch;
const probed: string[] = [];
globalThis.fetch = ((input: Request | URL | string, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname === "127.0.0.1") return realFetch(input, init);
  probed.push(url.toString());
  const html = (body: string, status = 200) => Promise.resolve(new Response(body, { status, headers: { "content-type": "text/html" } }));
  if (url.pathname === "/fixture-a") return html("<html>Frame.io review</html>");
  if (url.pathname === "/fixture-probe-denied") return html("", 403);
  if (url.pathname === "/fixture-probe-private") return Promise.resolve(new Response(null, { status: 302, headers: { location: "https://accounts.frame.io/login" } }));
  return Promise.reject(new Error("unexpected address in the test: " + url));
}) as typeof fetch;
tables.studio_trial_versions.push(
  { ...v("A"), id: "p2b", letter: "B", client: "fixtureclient", post_id: "p2", frame_url: "https://f.io/fixture-probe-denied" },
  { ...v("A"), id: "p2c", letter: "C", client: "fixtureclient", post_id: "p2", frame_url: "https://f.io/fixture-probe-private" },
  { ...v("A"), id: "p2d", letter: "D", client: "fixtureclient", post_id: "p2", frame_url: "https://example.com/fixture" },
  { ...v("A"), id: "p2e", letter: "E", client: "fixtureclient", post_id: "p2", frame_url: null },
);
tables.studio_trial_versions.find((r) => r.id === "mine")!.frame_url = "https://f.io/fixture-a";
const probe = await step({ action: "read", post_id: "p2", probe: true });
const ls = (probe.body.link_states || {}) as Record<string, Row>;
ok(ls.A?.state === "available" && ls.A?.http_status === 200 && ls.B?.state === "permission_denied" && ls.E?.state === "missing",
  "each version's link answers Production's own words: available, permission denied, missing");
ok(ls.C?.state === "permission_denied" && ls.C?.http_status === 302 && ls.D?.state === "invalid" && !probed.some((u) => /accounts\.frame\.io|example\.com/.test(u)),
  "a private Frame.io project's sign-in redirect says the link is not shared and is never followed, and a link off the providers is never opened");
const before = probed.length;
await step({ action: "read", post_id: "p2", probe: true });
ok(probed.length === before, "a page reopened at once does not ask the providers again");
const noProbe = await step({ action: "read", post_id: "p2" });
const clientProbe = await step({ action: "read", post_id: "p2", probe: true }, "client-none");
ok(!("link_states" in noProbe.body) && !("link_states" in clientProbe.body) && !("video_deliverable_id" in clientProbe.body), "only a staff read that asks gets the states; a client link never does");
globalThis.fetch = realFetch;

// A new Deliverable file saved through Production's own row is copied to the version on the card by the next staff read.
const winnerRow = () => tables.studio_trial_versions.find((r) => r.post_id === "p1" && r.letter === "C")!;
tables.deliverables[0].file_url = "https://f.io/fixture-c3";
const healRead = await step({ action: "read" });
ok(healRead.body.video_deliverable_id === "11111111-1111-4111-8111-111111111111" && winnerRow().frame_url === "https://f.io/fixture-c3"
  && tables.calendar_post_events.some((e) => e.action === "trial_version_link_set" && (e.payload as Row)?.letter === "C"),
  "Production's new file lands on the winner's own link, with a ledger row, and the read names the card's video sub-issue");
tables.deliverables[0].file_url = "https://f.io/fixture-c4";
await step({ action: "read" }, "client-none");
ok(winnerRow().frame_url === "https://f.io/fixture-c3", "a client read never writes");
tables.deliverables[0].file_url = "https://f.io/fixture-a";
await step({ action: "read" });
ok(winnerRow().frame_url === "https://f.io/fixture-c3", "nothing is copied while the card's link is another version's (mid winner pick or Undo)");
// Probe, batch 1: the rules the server holds by itself.
{
  const q = console.log; console.log = () => {};
  const r = await handler(new Request("http://fn", { method: "POST", headers: { "content-type": "application/json" }, body: "null" }));
  console.log = q;
  ok(r.status === 400 && ((await r.json()) as Row).error === "invalid body", "a body of null is refused cleanly, not a crash");
}
// Default (b): an editor says the new cut of a version asked to change is ready (same Frame.io link).
const eRev = Number(v("E").revision) || 0;
Object.assign(v("E"), { status: "change asked", smm_ok_at: "2026-10-27T08:00:00.000Z", kasper_ok_at: "2026-10-27T08:00:00.000Z", change_note: "Fixture note", change_by: "kasper" });
const newCut = await step({ action: "version_new_cut", letter: "E" }, "creative");
ok(newCut.body.ok === true && v("E").status === "waiting" && v("E").revision === eRev + 1 && !v("E").smm_ok_at && !v("E").kasper_ok_at && !v("E").change_note,
  "an editor's New cut ready puts Video E back to waiting, every OK cleared, for the SMM and Kasper again (" + newCut.status + " " + newCut.body.error + ")");
const newCutAgain = await step({ action: "version_new_cut", letter: "E" }, "creative");
ok(newCutAgain.status === 400 && newCutAgain.body.error === "version_not_change_asked", "New cut ready only on a version with a change asked");
const creativeDrop = await step({ action: "version_drop", letter: "B" }, "creative");
ok(creativeDrop.status === 403 && creativeDrop.body.error === "role_not_allowed", "an editor's key cannot drop a version, pick or start the trial");
// All or nothing: a row the studio touched mid-write puts back the rows already written.
tables.calendar_posts.push({ id: "p3", client: "fixtureclient", video_status: "For SMM Approval", asset_url: "https://f.io/p3-a", video_deliverable_id: null });
for (const l of ["A", "B", "C"]) tables.studio_trial_versions.push({ ...v("A"), id: "p3" + l, letter: l, post_id: "p3", status: "waiting", frame_url: "https://f.io/p3-" + l.toLowerCase(), smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, change_by: null, change_note: null, change_at: null, trial_ends_at: null, updated_at: "2026-10-27T09:00:00.000Z" });
await step({ action: "switch_set", enabled: true, post_id: "p3" });
moved.id = "p3C";
const half = await step({ action: "answer", stage: "smm", kind: "approve_all", post_id: "p3" });
const p3 = (l: string) => tables.studio_trial_versions.find((r) => r.id === "p3" + l)!;
ok(half.status === 409 && half.body.error === "conflict" && !p3("A").smm_ok_at && !p3("B").smm_ok_at && p3("A").updated_at === "2026-10-27T09:00:00.000Z",
  "a row moved mid-write: the rows already written are put back, and the request answers conflict");

// The winner is SyncView's alone (owner, 2026-10-27): a "winner" the studio writes on a row is never read.
Object.assign(p3("B"), { status: "winner" }); Object.assign(p3("C"), { status: "lost" });
const studioOnly = await step({ action: "read", post_id: "p3" }, "client-none");
const soRows = (studioOnly.body.versions || []) as Row[];
ok(studioOnly.body.ok === true && soRows.length === 3 && !soRows.some((r) => r.status === "winner"), "a studio-written winner with no winner letter on the card: the client still sees every version, none a winner");
const soUndo = await step({ action: "winner_undo", post_id: "p3" });
ok(soUndo.status === 400 && soUndo.body.error === "no_winner", "and there is no winner to undo");
Object.assign(v("A"), { status: "winner" });
const cardWins = await step({ action: "read" }, "client-none");
const cwRows = (cardWins.body.versions || []) as Row[];
ok(cwRows.length === 1 && cwRows[0].letter === "C" && cardWins.body.main_letter === "C", "the studio writing winner on Video A changes nothing: the card's letter (C) is the winner");
const staffWins = await step({ action: "read" });
ok(((staffWins.body.versions || []) as Row[]).find((r) => r.letter === "A")?.status === "lost", "staff see Video A as lost, as the card says");

// A card the AI editor has not logged (found live, 2026-10-27): SyncView adds its versions itself.
tables.calendar_posts.push({ id: "p4", client: "fixtureclient", video_status: "For SMM Approval", asset_url: "https://f.io/p4-main", video_deliverable_id: null });
tables.calendar_posts.push({ id: "p5", client: "fixtureclient", video_status: "For SMM Approval", asset_url: "", video_deliverable_id: null });
const p4 = () => tables.studio_trial_versions.filter((r) => r.post_id === "p4");
await step({ action: "switch_set", enabled: true, post_id: "p4" });
ok(p4().length === 1 && p4()[0].letter === "A" && p4()[0].frame_url === "https://f.io/p4-main" && p4()[0].batch === "p4" && p4()[0].video === "card",
  "a card switched on with no version starts with Video A, the link it already carries");
const addB = await step({ action: "version_add", post_id: "p4", link: "https://f.io/p4-b" }, "creative");
ok(addB.body.ok === true && p4().some((r) => r.letter === "B" && r.frame_url === "https://f.io/p4-b" && r.status === "waiting")
  && ((addB.body.versions || []) as Row[]).length === 2, "version_add adds Video B with its link (an editor's key may), and answers the two versions");
const addDup = await step({ action: "version_add", post_id: "p4", link: "https://f.io/p4-b" });
ok(addDup.status === 400 && addDup.body.error === "link_used_by_another_version", "a link another version already has is refused");
const addClient = await step({ action: "version_add", post_id: "p4", link: "https://f.io/p4-c" }, "client-token");
ok(addClient.status === 403 && p4().length === 2, "a client link cannot add a version");
await step({ action: "switch_set", enabled: true, post_id: "p5" });
const addFirst = await step({ action: "version_add", post_id: "p5", link: "https://f.io/p5-a" });
ok(addFirst.status === 409 && addFirst.body.error === "attach_first" && !tables.studio_trial_versions.some((r) => r.post_id === "p5"),
  "with no link on the card, the first version waits until the card carries its link (the page saves it first)");
tables.calendar_posts.find((r) => r.id === "p5")!.asset_url = "https://f.io/p5-a";
const addFirst2 = await step({ action: "version_add", post_id: "p5", link: "https://f.io/p5-a" });
ok(addFirst2.body.ok === true && (addFirst2.body.changed as string[])[0] === "A", "then Video A is added");

// The studio logs this card after SyncView seeded its Video A: still one Video A (Codex on PR 2373).
tables.studio_trial_versions.push({ ...p4()[0], id: "studio-p4-a", batch: "Fixture batch", video: "9", frame_url: "https://f.io/p4-studio-a", created_at: "2099-01-01T00:00:00.000Z" });
const afterStudio = await step({ action: "read", post_id: "p4" });
const asRows = (afterStudio.body.versions || []) as Row[];
ok(asRows.filter((r) => r.letter === "A").length === 1 && asRows.find((r) => r.letter === "A")!.id !== "studio-p4-a", "a later studio row for the same letter is not a second Video A");

// A card whose video sub-issue is named as live names it, "del_<uuid>" (found live, 2026-10-27: every add answered
// write_failed, because studio_trial_versions.deliverable_id is a uuid column).
tables.calendar_posts.push({ id: "p6", client: "fixtureclient", video_status: "For SMM Approval", asset_url: "https://f.io/p6-main", video_deliverable_id: "del_66666666-6666-4666-8666-666666666666" });
tables.deliverables.push({ id: "del_66666666-6666-4666-8666-666666666666", file_url: "https://f.io/p6-main" });
const p6 = () => tables.studio_trial_versions.filter((r) => r.post_id === "p6");
await step({ action: "switch_set", enabled: true, post_id: "p6" });
ok(p6().length === 1 && p6()[0].letter === "A" && p6()[0].deliverable_id === "66666666-6666-4666-8666-666666666666", "a card with a del_ sub-issue starts with Video A, its sub-issue stored as the uuid");
const addP6 = await step({ action: "version_add", post_id: "p6", link: "https://f.io/p6-b" });
ok(addP6.body.ok === true && p6().length === 2, "and version_add adds Video B there (" + addP6.status + " " + addP6.body.error + ")");

// Sent for approval today's way, before any version went through the SMM (Sidney, 2026-10-27): the card is at Client
// Approval, so the client link answers each version, and a staff read says each one is ready for the client.
tables.calendar_posts.push({ id: "p7", client: "fixtureclient", video_status: "Kasper Approval", asset_url: "https://f.io/p7-main", video_deliverable_id: null });
const p7 = () => tables.studio_trial_versions.filter((r) => r.post_id === "p7");
await step({ action: "switch_set", enabled: true, post_id: "p7" });
await step({ action: "version_add", post_id: "p7", link: "https://f.io/p7-b" });
const p7Early = await step({ action: "answer", post_id: "p7", kind: "approve", letter: "B" }, "client-none");
ok(p7Early.status === 400 && p7Early.body.error === "stage_order", "a card still at Kasper Approval: the client waits for its turn");
const p7Kasper = await step({ action: "answer", post_id: "p7", stage: "kasper", kind: "approve", letter: "B" }, "admin");
ok(p7Kasper.body.ok === true && !!p7().find((r) => r.letter === "B")!.kasper_ok_at, "sent to Kasper with no version through the SMM: Kasper answers Video B");
tables.calendar_posts.find((r) => r.id === "p7")!.video_status = "Client Approval";
const p7Read = await step({ action: "read", post_id: "p7" }, "client-none");
ok(((p7Read.body.versions || []) as Row[]).length === 2 && ((p7Read.body.versions || []) as Row[]).every((r) => r.ready === true), "sent on to the client: a client read says both versions are ready");
const p7Client = await step({ action: "answer", post_id: "p7", kind: "approve_all" }, "client-none");
ok(p7Client.body.ok === true && p7().every((r) => r.status === "approved"), "and the client's Approve all approves them (" + p7Client.status + " " + p7Client.body.error + ")");
// SPEED (session Swift, OPEN_REPAIRS 554). The owner found every trial action slow: each request waited on about eight
// database answers one after another, and Production's read on every version link's check (about 2 s live). Here
// every database answer takes 100 ms, so a request's time counts the answers it waited on in a row. Today: two for a
// read, four for a write (the card's winner adds one), and a link check never holds a budgeted read past its budget.
{
  const RT = 100;
  tables.calendar_posts.push({ id: "p20", client: "fixtureclient", video_status: "For SMM Approval", asset_url: "https://f.io/p20-a", video_deliverable_id: "20202020-2020-4020-8020-202020202020" });
  tables.deliverables.push({ id: "20202020-2020-4020-8020-202020202020", file_url: "https://f.io/p20-a" });
  tables.trial_reel_cards.push({ client: "fixtureclient", post_id: "p20", enabled: true, winner_letter: null });
  ["A", "B", "C"].forEach((l, i) => tables.studio_trial_versions.push({ ...v("A"), id: "p20" + l, letter: l, post_id: "p20", status: "waiting",
    frame_url: "https://f.io/p20-" + l.toLowerCase(), smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, created_at: "2026-10-27T09:00:0" + i + ".000Z", updated_at: "2026-10-27T09:00:0" + i + ".000Z" }));
  // The providers answer slowly here (live: about 2 s for a Frame.io link and its redirects).
  const slowFetch = globalThis.fetch;
  let providerCalls = 0;
  globalThis.fetch = ((input: Request | URL | string, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname === "127.0.0.1") return slowFetch(input, init);
    providerCalls++;
    return new Promise<Response>((r) => setTimeout(() => r(new Response("<html>Frame.io review</html>", { status: 200, headers: { "content-type": "text/html" } })), 1500));
  }) as typeof fetch;
  latency.ms = RT;
  const timed = async (body: Row, who: "smm" | "admin" = "admin") => {
    const t0 = performance.now();
    const r = await step({ post_id: "p20", ...body }, who);
    return { ...r, trips: (performance.now() - t0) / RT };
  };
  const plan: [string, Row, number][] = [
    ["read", { action: "read" }, 2.5],
    ["list", { action: "list", post_id: "" }, 3.5],
    ["drop", { action: "version_drop", letter: "C" }, 4.5],
    ["restore", { action: "version_restore", letter: "C" }, 4.5],
    ["paste a link", { action: "version_link_set", letter: "B", link: "https://f.io/p20-b2" }, 4.5],
    ["approve", { action: "answer", stage: "smm", kind: "approve", letter: "B" }, 4.5],
    ["add a version", { action: "version_add", link: "https://f.io/p20-d" }, 4.5],
    ["switch", { action: "switch_set", enabled: true }, 3.5],
  ];
  for (const [name, body, most] of plan) {
    const r = await timed(body);
    ok(r.body.ok === true && r.trips <= most, name + ": answers after " + r.trips.toFixed(1) + " database answers in a row (at most " + most + "; " + r.status + " " + (r.body.error || "") + ")");
  }
  const first = await timed({ action: "read", probe: true, probe_budget_ms: 250 });
  const fs = (first.body.link_states || {}) as Record<string, Row>;
  ok(first.body.ok === true && first.trips * RT < 2 * RT + 250 + 150 && first.body.probe_pending === true && fs.A?.state === "checking",
    "Production's first read answers within its budget (" + Math.round(first.trips * RT) + " ms), the links it is still checking as \"checking\"");
  const callsAfterFirst = providerCalls;
  const second = await timed({ action: "read", probe: true });
  const ss = (second.body.link_states || {}) as Record<string, Row>;
  ok(ss.A?.state === "available" && !second.body.probe_pending && providerCalls === callsAfterFirst,
    "its follow-up read joins the checks already running instead of starting them again, and gets their verdicts");
  const third = await timed({ action: "read", probe: true, probe_budget_ms: 250 });
  ok(!third.body.probe_pending && (third.body.link_states as Record<string, Row>).A?.state === "available" && third.trips <= 2.5, "a page reopened at once gets the kept verdicts in the first read");
  latency.ms = 0;
  globalThis.fetch = slowFetch;
}

// One live version left (Trialeyes E16, Supervisor's call, 2026-10-29): Posted makes it the winner at once, with no
// 24 h trial and no trophy step, and the card's winner is written; the client then sees only it.
{
  for (const r of tables.studio_trial_versions) {
    Object.assign(r, r.letter === "A"
      ? { status: "approved", posted_at: null, trial_ends_at: null, client_pass_at: null, frame_url: "https://f.io/fixture-one" }
      : { status: "dropped", posted_at: null, trial_ends_at: null });
  }
  tables.deliverables[0].file_url = "https://f.io/fixture-one";
  tables.trial_reel_cards[0].winner_letter = null;
  Object.assign(tables.calendar_posts[0], { video_status: "Approved", video_status_at: "2026-10-29T09:00:00.000Z" });
  const before = await step({ action: "read" });
  ok(before.body.ok === true && v("A").status === "approved", "one live version, not Posted yet: nothing starts");
  Object.assign(tables.calendar_posts[0], { video_status: "Posted", video_status_at: "2026-10-29T10:00:00.000Z" });
  const one = await step({ action: "read" });
  ok(one.body.ok === true && v("A").status === "winner" && !v("A").trial_ends_at && tables.trial_reel_cards[0].winner_letter === "A" && one.body.winner_letter === "A",
    "one live version: Posted makes it the winner at once, no 24 h trial (" + v("A").status + ", winner " + tables.trial_reel_cards[0].winner_letter + ")");
  ok(tables.calendar_post_events.some((e) => e.action === "trial_winner_set"), "with a winner_set ledger row");
}

// Codex on #2444: the card's winner write refused once must never leave the card stuck (a version row saying winner,
// read as on trial with no 24 h, so nothing retries and no pick shows). The next read makes A the winner.
{
  for (const r of tables.studio_trial_versions) {
    Object.assign(r, r.letter === "A"
      ? { status: "approved", posted_at: null, trial_ends_at: null, client_pass_at: null, frame_url: "https://f.io/fixture-one" }
      : { status: "dropped", posted_at: null, trial_ends_at: null });
  }
  tables.trial_reel_cards[0].winner_letter = null;
  Object.assign(tables.calendar_posts[0], { video_status: "Posted", video_status_at: "2026-10-29T10:00:00.000Z" });
  refuse.trial_reel_cards = 1;
  const failed = await step({ action: "read" });
  ok(failed.body.ok === true && tables.trial_reel_cards[0].winner_letter === null && v("A").status === "approved",
    "a refused winner write leaves the card as read: A still approved, no winner (" + v("A").status + ", winner " + tables.trial_reel_cards[0].winner_letter + ")");
  refuse.trial_reel_cards = 0;
  const again = await step({ action: "read" });
  ok(again.body.ok === true && v("A").status === "winner" && tables.trial_reel_cards[0].winner_letter === "A" && again.body.winner_letter === "A",
    "the next read makes A the winner (" + v("A").status + ", winner " + tables.trial_reel_cards[0].winner_letter + ")");
}
// Codex on #2445: the version changed between the read and the write (the studio, or another request), so its write
// is refused as a conflict: the card's winner written first is taken back, never left naming a cut nobody approved.
{
  for (const r of tables.studio_trial_versions) {
    Object.assign(r, r.letter === "A"
      ? { status: "approved", posted_at: null, trial_ends_at: null, client_pass_at: null, frame_url: "https://f.io/fixture-one" }
      : { status: "dropped", posted_at: null, trial_ends_at: null });
  }
  tables.trial_reel_cards[0].winner_letter = null;
  moved.id = "vA";
  const conflict = await step({ action: "read" });
  ok(conflict.body.ok === true && tables.trial_reel_cards[0].winner_letter === null && v("A").status === "approved",
    "a version changed mid-read: its write is refused and the card's winner is taken back (" + v("A").status + ", winner " + tables.trial_reel_cards[0].winner_letter + ")");
  moved.id = "";
  const after = await step({ action: "read" });
  ok(after.body.ok === true && v("A").status === "winner" && tables.trial_reel_cards[0].winner_letter === "A", "the next read, on the version as it now is, makes A the winner");
}

// A card already stuck by the old order (a "winner" row, no card winner): the next read heals it.
{
  for (const r of tables.studio_trial_versions) {
    Object.assign(r, r.letter === "A"
      ? { status: "winner", posted_at: "2026-10-29T10:00:00.000Z", trial_ends_at: null, client_pass_at: null, frame_url: "https://f.io/fixture-one" }
      : { status: "dropped", posted_at: null, trial_ends_at: null });
  }
  tables.trial_reel_cards[0].winner_letter = null;
  const healed = await step({ action: "read" });
  ok(healed.body.ok === true && tables.trial_reel_cards[0].winner_letter === "A" && healed.body.winner_letter === "A" && v("A").status === "winner",
    "a card already stuck (winner row, no card winner) is healed by the next read (winner " + tables.trial_reel_cards[0].winner_letter + ")");
}

// Per-version routing (Sidney, 2026-10-29): each version has its own place, the client sees and answers only versions
// through the team, and a reviewer is done once nothing waits for them and one version passed them.
{
  const NOW = "2026-10-29T12:00:00.000Z";
  const set = (l: string, over: Row) => Object.assign(v(l), { status: "waiting", smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, client_pass_at: null,
    change_by: null, change_note: null, change_at: null, posted_at: null, trial_ends_at: null, frame_url: "https://f.io/fixture-" + l.toLowerCase() }, over);
  set("A", { smm_ok_at: NOW, kasper_ok_at: NOW });
  set("B", { smm_ok_at: NOW });
  set("C", {});
  set("D", { status: "dropped" });
  set("E", { status: "dropped" });
  tables.trial_reel_cards[0].winner_letter = null;
  Object.assign(tables.calendar_posts[0], { video_status: "Client Approval", asset_url: "https://f.io/fixture-a" });
  tables.deliverables[0].file_url = "https://f.io/fixture-a";
  const cRead = await step({ action: "read" }, "client-token");
  const ready = ((cRead.body.versions || []) as Row[]).filter((x) => x.ready).map((x) => x.letter).join();
  ok(cRead.body.ok === true && ready === "A", "the client link: only A has come through the team; B is still with Kasper, C with the SMM (" + ready + ")");
  const early = await step({ action: "answer", stage: "client", kind: "approve", letter: "B" }, "client-token");
  ok(early.status === 400 && early.body.error === "stage_order" && !v("B").client_ok_at, "the client cannot answer B while it is with Kasper (" + early.status + " " + early.body.error + ")");
  const sRead = await step({ action: "read" });
  const places = ((sRead.body.versions || []) as Row[]).map((x) => x.letter + ":" + x.place).join();
  ok(places === "A:client,B:kasper,C:smm,D:dropped,E:dropped", "the staff read says where each version is (" + places + ")");
  // At Kasper's stage: A and C through him, B asked to change: he is done, so the card goes on to the client now.
  Object.assign(tables.calendar_posts[0], { video_status: "Kasper Approval" });
  set("B", { status: "change asked", change_by: "kasper", change_note: "Fictional note", change_at: NOW, smm_ok_at: NOW });
  set("C", { smm_ok_at: NOW, kasper_ok_at: NOW });
  const kRead = await step({ action: "read" });
  ok(kRead.body.stages_done && (kRead.body.stages_done as Row).kasper === true, "A and C through Kasper, B waiting for its new cut: Kasper is done, the card goes on");
  set("C", { smm_ok_at: NOW });
  const kWait = await step({ action: "read" });
  ok((kWait.body.stages_done as Row).kasper === false, "C still waits for Kasper: he is not done");
}

// V1 (plan combined.md, D1): a version's status set with the card's own picker, through the real function.
{
  tables.calendar_posts.push({ id: "pv1", client: "fixtureclient", video_status: "For SMM Approval", asset_url: "https://f.io/pv1-a", video_deliverable_id: null });
  for (const l of ["A", "B"]) tables.studio_trial_versions.push({ ...v("A"), id: "pv1" + l, letter: l, post_id: "pv1", status: "waiting", frame_url: "https://f.io/pv1-" + l.toLowerCase(), revision: 0, smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, client_pass_at: null, change_by: null, change_note: null, change_at: null, posted_at: null, trial_ends_at: null, updated_at: "2026-11-02T09:00:00.000Z" });
  await step({ action: "switch_set", enabled: true, post_id: "pv1" });
  const pv1 = (l: string) => tables.studio_trial_versions.find((r) => r.id === "pv1" + l)!;
  const ev0 = tables.calendar_post_events.length;
  const set = await step({ action: "version_status_set", post_id: "pv1", letter: "B", status: "Approved" });
  ok(set.body.ok === true && pv1("B").status === "approved" && !!pv1("B").smm_ok_at && !!pv1("B").kasper_ok_at && !!pv1("B").client_ok_at && pv1("A").status === "waiting",
    "V1: the SMM sets Video B straight to Approved: all three OKs, Video A untouched (" + set.status + " " + set.body.error + ")");
  const rows = tables.calendar_post_events.slice(ev0).filter((e) => e.post_id === "pv1" && e.action !== "trial_on");
  ok(rows.length === 1 && rows[0].action === "trial_status" && rows[0].component === "video" && rows[0].from_status === "For SMM Approval"
    && rows[0].to_status === "Approved" && rows[0].source === "trial-reels" && (rows[0].payload as Row).letter === "B",
    "V1: one trial_status ledger row, in the card's words (" + JSON.stringify(rows.map((r) => r.action)) + ")");
  ok(((set.body.versions || []) as Row[]).find((r) => r.letter === "B")?.card_status === "Approved", "V1: the answer names B's status in the card's words");
  ok(tables.calendar_posts.find((c) => c.id === "pv1")!.video_status === "For SMM Approval", "V1: the card's own status is never written");
  const admin = await step({ action: "version_status_set", post_id: "pv1", letter: "A", status: "Kasper Approval" }, "admin");
  ok(admin.body.ok === true && !!pv1("A").smm_ok_at && !pv1("A").kasper_ok_at, "V1: an admin key may set it too");
  const creative = await step({ action: "version_status_set", post_id: "pv1", letter: "A", status: "Approved" }, "creative");
  ok(creative.status === 403 && creative.body.error === "role_not_allowed" && pv1("A").status === "waiting", "V1: an editor's key may not");
  const client = await step({ action: "version_status_set", post_id: "pv1", letter: "A", status: "Approved" }, "client-token");
  ok(client.status === 403 && client.body.error === "staff_only", "V1: a client link may not");
  const posted = await step({ action: "version_status_set", post_id: "pv1", letter: "A", status: "Posted" });
  ok(posted.status === 400 && posted.body.error === "status_invalid", "V1: Posted stays card-only");
  const evN = tables.calendar_post_events.length;
  const same = await step({ action: "version_status_set", post_id: "pv1", letter: "B", status: "Approved" });
  ok(same.body.ok === true && tables.calendar_post_events.length === evN, "V1: the same status again writes no ledger row");
}

// V3 (plan combined.md): a version's own thumbnail and caption, through the real function.
{
  tables.calendar_posts.push({ id: "pv3", client: "fixtureclient", video_status: "For SMM Approval", asset_url: "https://f.io/pv3-a", video_deliverable_id: null,
    thumbnail_url: "https://e.example/pv3-card.jpg", caption: "Card words" });
  const pv3row = (l: string, over: Row = {}) => ({ ...v("A"), id: "pv3" + l, letter: l, post_id: "pv3", status: "waiting", frame_url: "https://f.io/pv3-" + l.toLowerCase(), revision: 0,
    smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, client_pass_at: null, change_by: null, change_note: null, change_at: null, posted_at: null, trial_ends_at: null,
    updated_at: "2026-11-02T09:00:00.000Z", ...over });
  for (const l of ["A", "B"]) { const r = pv3row(l); delete (r as Row).thumbnail_url; delete (r as Row).caption; tables.studio_trial_versions.push(r); }
  await step({ action: "switch_set", enabled: true, post_id: "pv3" });
  const pv3 = (l: string) => tables.studio_trial_versions.find((r) => r.id === "pv3" + l)!;
  const off = await step({ action: "version_fields_set", post_id: "pv3", letter: "B", caption: "B words" });
  ok(off.status === 403 && off.body.error === "fields_off", "V3: with trial_versions_v2 off, a version's fields are refused (" + off.status + " " + off.body.error + ")");
  const offPart = await step({ action: "answer", post_id: "pv3", stage: "smm", kind: "change", letter: "B", note: "Brighter", part: "thumbnail" });
  ok(offPart.status === 403 && offPart.body.error === "fields_off" && pv3("B").status === "waiting",
    "V4: with trial_versions_v2 off, a change on a version's thumbnail is refused and writes nothing (" + offPart.status + " " + offPart.body.error + ")");
  tables.syncview_runtime_flags.push({ key: "trial_versions_v2", value: { clients: ["fixtureclient"] } });
  const early = await step({ action: "version_fields_set", post_id: "pv3", letter: "B", caption: "B words" });
  ok(early.status === 503 && early.body.error === "fields_unavailable" && !("caption" in pv3("B")), "V3: before F2's columns exist, refused and nothing written");
  for (const l of ["A", "B"]) Object.assign(pv3(l), { thumbnail_url: null, caption: null });
  const set = await step({ action: "version_fields_set", post_id: "pv3", letter: "B", caption: "B words" }, "creative");
  ok(set.body.ok === true && pv3("B").caption === "B words" && pv3("B").thumbnail_url === null, "V3: an editor sets Video B's caption; its thumbnail stays the card's");
  const rows = (set.body.versions || []) as Row[];
  const eff = (l: string) => (rows.find((r) => r.letter === l)?.effective || {}) as Row;
  ok(eff("B").caption === "B words" && eff("B").thumbnail_url === "https://e.example/pv3-card.jpg" && eff("A").caption === "Card words",
    "V3: the read's effective fields: B's own caption, the card's thumbnail; A reads the card");
  const onCard = await step({ action: "version_fields_set", post_id: "pv3", letter: "A", caption: "x" });
  ok(onCard.status === 409 && onCard.body.error === "version_is_card", "V3: the version on the card is set on the card, not here");
  const client = await step({ action: "version_fields_set", post_id: "pv3", letter: "B", caption: "x" }, "client-token");
  ok(client.status === 403 && client.body.error === "staff_only", "V3: a client link may not");
  const cRead = await step({ action: "read", post_id: "pv3" }, "client-token");
  const cB = ((cRead.body.versions || []) as Row[]).find((r) => r.letter === "B") as Row;
  ok(cB && (cB.effective as Row).caption === "B words" && !("caption" in cB), "V3: a client read carries B's effective fields, not its own columns");
  ok(tables.calendar_posts.find((c) => c.id === "pv3")!.caption === "Card words", "V3: the card's own caption is never written by trial-reels");
  // V4: a change on one part of a version, through the real function.
  const badPart = await step({ action: "answer", post_id: "pv3", stage: "smm", kind: "change", letter: "B", note: "x", part: "sound" });
  ok(badPart.status === 400 && badPart.body.error === "part_invalid" && pv3("B").status === "waiting", "V4: an unknown part is refused");
  const thumbChg = await step({ action: "answer", post_id: "pv3", stage: "smm", kind: "change", letter: "B", note: "Brighter", part: "thumbnail" });
  const tB = ((thumbChg.body.versions || []) as Row[]).find((r) => r.letter === "B") as Row;
  ok(thumbChg.body.ok === true && pv3("B").status === "change asked" && pv3("B").change_part === "thumbnail" && tB && tB.change_part === "thumbnail",
    "V4: the SMM's change on Video B's thumbnail is stored and read back with its part (" + thumbChg.status + " " + thumbChg.body.error + ")");
  const cut = await step({ action: "version_new_cut", post_id: "pv3", letter: "B" }, "creative");
  ok(cut.body.ok === true && pv3("B").status === "waiting" && pv3("B").change_part === null, "V4: the new cut clears the part with the change");
}

// V2 (plan combined.md): several versions from a Frame folder in one write, through the real function. Own card id pv2.
{
  tables.calendar_posts.push({ id: "pv2", client: "fixtureclient", video_status: "For SMM Approval", asset_url: "https://f.io/pv2-a", video_deliverable_id: null });
  tables.studio_trial_versions.push({ ...v("A"), id: "pv2A", letter: "A", post_id: "pv2", status: "waiting", frame_url: "https://f.io/pv2-a", revision: 0,
    smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, client_pass_at: null, change_by: null, change_note: null, change_at: null, posted_at: null, trial_ends_at: null,
    updated_at: "2026-11-02T09:00:00.000Z" });
  await step({ action: "switch_set", enabled: true, post_id: "pv2" });
  const rowsOf = () => tables.studio_trial_versions.filter((r) => r.post_id === "pv2");
  const F = (n: number) => "https://next.frame.io/share/fixture-share/view/fixture-pv2-" + n;
  const ev0 = tables.calendar_post_events.filter((e) => e.post_id === "pv2" && e.action === "trial_versions_import").length;
  const bad = await step({ action: "versions_import", post_id: "pv2", items: [{ letter: "B", link: F(1) }, { letter: "C", link: "https://example.com/x" }] }, "creative");
  ok(bad.status === 400 && bad.body.error === "link_host_unsupported" && rowsOf().length === 1, "V2: one bad row refuses the whole import and writes nothing (" + bad.status + " " + bad.body.error + ")");
  const onCard = await step({ action: "versions_import", post_id: "pv2", items: [{ letter: "A", link: F(9) }] });
  ok(onCard.status === 409 && onCard.body.error === "version_is_card", "V2: the version on the card is not changed by an import");
  const imp = await step({ action: "versions_import", post_id: "pv2", items: [{ letter: "B", link: F(1) }, { letter: "C", link: F(2) }] }, "creative");
  ok(imp.body.ok === true && rowsOf().map((r) => r.letter + "=" + r.frame_url).sort().join() === ["A=https://f.io/pv2-a", "B=" + F(1), "C=" + F(2)].join(),
    "V2: an editor imports B and C in one write (" + imp.status + " " + imp.body.error + ")");
  ok(((imp.body.versions || []) as Row[]).map((r) => r.letter).join() === "A,B,C", "V2: the answer lists A, B and C");
  ok(tables.calendar_post_events.filter((e) => e.post_id === "pv2" && e.action === "trial_versions_import").length === ev0 + 2, "V2: one ledger row per version imported");
  const client = await step({ action: "versions_import", post_id: "pv2", items: [{ letter: "D", link: F(3) }] }, "client-token");
  ok(client.status === 403 && client.body.error === "staff_only" && rowsOf().length === 3, "V2: a client link may not import");
  ok(tables.calendar_posts.find((c) => c.id === "pv2")!.asset_url === "https://f.io/pv2-a", "V2: the card's link is never written by an import");
}

// expected_revision (plan 2026-11-trial-version-card 16.6, round 9 M3), through the real function. Own card ids pr1 (v1)
// and pr2 (v2: its switch row says rules v2, card letter A).
{
  const row = (pid: string, l: string, over: Row = {}) => ({ ...v("A"), id: pid + l, letter: l, post_id: pid, status: "waiting", frame_url: "https://f.io/" + pid + "-" + l.toLowerCase(),
    revision: 0, smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, client_pass_at: null, change_by: null, change_note: null, change_at: null, posted_at: null,
    trial_ends_at: null, thumbnail_url: null, caption: null, cta: null, parts: null, updated_at: "2026-11-09T09:00:00.000Z", ...over });
  tables.calendar_posts.push({ id: "pr1", client: "fixtureclient", video_status: "For SMM Approval", asset_url: "https://f.io/pr1-a", video_deliverable_id: null });
  tables.studio_trial_versions.push(row("pr1", "A"), row("pr1", "B", { revision: 2 }));
  await step({ action: "switch_set", enabled: true, post_id: "pr1" });
  const at = (pid: string, l: string) => tables.studio_trial_versions.find((r) => r.id === pid + l)!;
  const stale = await step({ action: "answer", post_id: "pr1", stage: "smm", kind: "approve", letter: "B", expected_revision: 1 });
  ok(stale.status === 409 && stale.body.error === "conflict" && !at("pr1", "B").smm_ok_at, "revision (v1): an approve made before B's new cut is refused, conflict, nothing written (" + stale.status + " " + stale.body.error + ")");
  const fresh = await step({ action: "answer", post_id: "pr1", stage: "smm", kind: "approve", letter: "B", expected_revision: 2 });
  ok(fresh.body.ok === true && !!at("pr1", "B").smm_ok_at, "revision (v1): made against B's current revision, it goes through");
  const none = await step({ action: "answer", post_id: "pr1", stage: "smm", kind: "approve", letter: "A" });
  ok(none.body.ok === true, "revision: left out (pages from before), nothing is checked");
  const obj = await step({ action: "version_status_set", post_id: "pr1", letter: "A", status: "Approved", expected_revision: { part: "video", rev: 0 } });
  ok(obj.status === 400 && obj.body.error === "expected_revision_invalid", "revision: {part, rev} on a v1 card is refused, never guessed");

  tables.calendar_posts.push({ id: "pr2", client: "fixtureclient", video_status: "Client Approval", asset_url: "https://f.io/pr2-a", video_deliverable_id: null,
    thumbnail_url: "https://e.example/pr2-card.jpg", caption: "Card words", cta: null });
  const T0 = "2026-11-08T10:00:00.000Z";
  const p = (rev: number) => ({ smm_ok_at: T0, kasper_ok_at: T0, client_ok_at: null, kasper_skipped: false, client_needed: true, change: null, rev, approved_value: null });
  tables.studio_trial_versions.push(row("pr2", "A", { parts: { video: p(0), thumbnail: p(0), caption: p(0) } }),
    row("pr2", "B", { caption: "B words", parts: { video: p(0), thumbnail: p(0), caption: p(2) } }));
  await step({ action: "switch_set", enabled: true, post_id: "pr2" });
  Object.assign(tables.trial_reel_cards.find((c) => c.post_id === "pr2")!, { rules: "v2", card_letter: "A" });
  const read = await step({ action: "read", post_id: "pr2" });
  const revsB = (((read.body.versions || []) as Row[]).find((r) => r.letter === "B") || {}).revs;
  ok(JSON.stringify(revsB) === JSON.stringify({ video: 0, thumbnail: 0, caption: 2 }), "revision (v2): the read gives each part's rev (" + JSON.stringify(revsB) + ")");
  const held = await step({ action: "answer", post_id: "pr2", kind: "change", letter: "B", part: "caption", note: "Shorter", expected_revision: { part: "caption", rev: 1 } }, "client-token");
  ok(held.status === 409 && held.body.error === "version_moved" && !(at("pr2", "B").parts as Row & { caption: Row }).caption.change,
    "revision (v2): a client's held caption change made before the caption restarted is refused, version_moved, nothing written (" + held.status + " " + held.body.error + ")");
  const staffStale = await step({ action: "answer", post_id: "pr2", stage: "client", kind: "approve", letter: "B", part: "caption", expected_revision: { part: "caption", rev: 1 } }, "admin");
  ok(staffStale.status === 409 && staffStale.body.error === "conflict", "revision (v2): the same from a staff key reads conflict");
  const other = await step({ action: "answer", post_id: "pr2", kind: "approve", letter: "B", part: "video", expected_revision: { part: "video", rev: 0 } }, "client-token");
  ok(other.body.ok === true && !!((at("pr2", "B").parts as Record<string, Row>).video.client_ok_at),
    "revision (v2): a restart on the caption does not move the video: the client's approve of B's video goes through (" + other.status + " " + other.body.error + ")");
  const bad = await step({ action: "answer", post_id: "pr2", stage: "smm", kind: "approve", letter: "B", expected_revision: { part: "sound", rev: 0 } });
  ok(bad.status === 400 && bad.body.error === "expected_revision_invalid", "revision (v2): an unknown part is refused");
}

// Kasper's history on a v2 card (plan step 1b, round 16 H1), through the real function: the ledger row of a move past
// Kasper by someone else says so, with the part and the letter. Own card id ph1.
{
  const T0 = "2026-11-08T10:00:00.000Z";
  const p = (o: Row) => ({ smm_ok_at: T0, kasper_ok_at: null, client_ok_at: null, kasper_skipped: false, client_needed: true, change: null, rev: 0, approved_value: null, ...o });
  const row = (l: string) => ({ ...v("A"), id: "ph1" + l, letter: l, post_id: "ph1", status: "waiting", frame_url: "https://f.io/ph1-" + l.toLowerCase(), revision: 0,
    smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, client_pass_at: null, change_by: null, change_note: null, change_at: null, posted_at: null,
    trial_ends_at: null, thumbnail_url: null, caption: null, cta: null, parts: { video: p({}), thumbnail: p({}), caption: p({}) }, updated_at: "2026-11-09T09:00:00.000Z" });
  tables.calendar_posts.push({ id: "ph1", client: "fixtureclient", video_status: "Kasper Approval", asset_url: "https://f.io/ph1-a", video_deliverable_id: null,
    thumbnail_url: null, caption: "Card words", cta: null });
  tables.studio_trial_versions.push(row("A"), row("B"));
  await step({ action: "switch_set", enabled: true, post_id: "ph1" });
  Object.assign(tables.trial_reel_cards.find((c) => c.post_id === "ph1")!, { rules: "v2", card_letter: "A" });
  const ev0 = tables.calendar_post_events.length;
  const set = await step({ action: "version_status_set", post_id: "ph1", letter: "B", status: "Client Approval" });
  const led = tables.calendar_post_events.slice(ev0).filter((e) => e.post_id === "ph1" && e.source === "trial-reels");
  const pay = (led[0] && led[0].payload) as Row | undefined;
  ok(set.body.ok === true && led.length === 1 && !!pay && pay.letter === "B" && pay.kasper_skipped === true && JSON.stringify(pay.parts_skipped) === JSON.stringify(["video"]) && pay.to_word === "Client Approval",
    "history: the SMM sets B (its video, the status pick's part) to Client Approval past Kasper: its ledger row says kasper_skipped, with the part (" + JSON.stringify(pay) + ")");
}

// S1 and Q1 (plan 2026-11-trial-version-card, step 1b), through the real function. Own card id ps1: a v2 card that is
// Scheduled, A approved, B sent back to the client.
{
  const T0 = "2026-11-08T10:00:00.000Z";
  const p = (o: Row) => ({ smm_ok_at: T0, kasper_ok_at: T0, client_ok_at: null, kasper_skipped: false, client_needed: true, change: null, rev: 0, approved_value: null, ...o });
  const row = (l: string, parts: Row) => ({ ...v("A"), id: "ps1" + l, letter: l, post_id: "ps1", status: "waiting", frame_url: "https://f.io/ps1-" + l.toLowerCase(), revision: 0,
    smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, client_pass_at: null, change_by: null, change_note: null, change_at: null, posted_at: null,
    trial_ends_at: null, thumbnail_url: null, caption: null, cta: null, parts, updated_at: "2026-11-09T09:00:00.000Z" });
  tables.calendar_posts.push({ id: "ps1", client: "fixtureclient", video_status: "Scheduled", asset_url: "https://f.io/ps1-a", video_deliverable_id: null,
    thumbnail_url: null, caption: "Card words", cta: null });
  tables.studio_trial_versions.push(row("A", { video: p({ client_ok_at: T0 }), thumbnail: p({ client_ok_at: T0 }), caption: p({ client_ok_at: T0 }) }),
    row("B", { video: p({}), thumbnail: p({ client_ok_at: T0 }), caption: p({ client_ok_at: T0 }) }));
  await step({ action: "switch_set", enabled: true, post_id: "ps1" });
  Object.assign(tables.trial_reel_cards.find((c) => c.post_id === "ps1")!, { rules: "v2", card_letter: "A" });
  const at = (l: string) => tables.studio_trial_versions.find((r) => r.id === "ps1" + l)!;
  const change = await step({ action: "answer", post_id: "ps1", kind: "change", letter: "B", part: "video", note: "Shorter" }, "client-token");
  ok(change.status === 409 && change.body.error === "card_scheduled", "S1: on a Scheduled v2 card a client change is refused (" + change.status + " " + change.body.error + ")");
  const pass = await step({ action: "answer", post_id: "ps1", kind: "pass", letter: "B" }, "client-token");
  ok(pass.status === 409 && pass.body.error === "card_scheduled", "S1: ... and \"Not this one\" too");
  const notSent = await step({ action: "answer", post_id: "ps1", kind: "approve", letter: "A", part: "video" }, "client-token");
  ok(notSent.status === 409 && notSent.body.error === "card_scheduled", "Q1: an Approve on a version nothing sent back is refused");
  const sentBack = await step({ action: "answer", post_id: "ps1", kind: "approve", letter: "B", part: "video" }, "client-token");
  ok(sentBack.body.ok === true && !!((at("B").parts as Record<string, Row>).video.client_ok_at),
    "Q1: the client's Approve on the version sent back to them goes through (" + sentBack.status + " " + sentBack.body.error + ")");
  // Step 8 (16.2): on this Scheduled card a staff send-back is team only unless "Needs the client's OK again" is ticked.
  const teamOnly = await step({ action: "answer", post_id: "ps1", kind: "change", letter: "A", part: "thumbnail", stage: "smm", note: "Brighter" });
  const tw = (at("A").parts as Record<string, Row>).thumbnail.change as Row;
  ok(teamOnly.body.ok === true && !!tw && tw.needs_client === false, "step 8: a staff send-back on a Scheduled card is team only by default (" + teamOnly.status + " " + JSON.stringify(tw) + ")");
  const toClient = await step({ action: "answer", post_id: "ps1", kind: "change", letter: "A", part: "caption", stage: "smm", note: "Shorter", needs_client: true });
  const cw = (at("A").parts as Record<string, Row>).caption.change as Row;
  ok(toClient.body.ok === true && !!cw && cw.needs_client === true, "step 8: with \"Needs the client's OK again\" ticked it ends at the client (" + toClient.status + " " + JSON.stringify(cw) + ")");
}

// Step 8 (plan 3.6), through the real function: deleting a change comment withdraws that change (change_withdraw). Own
// card id pw1, a v2 card at Client Approval: the client's own change can be withdrawn by the client, the team's not.
{
  const T0 = "2026-11-08T10:00:00.000Z";
  const p = (o: Row) => ({ smm_ok_at: T0, kasper_ok_at: T0, client_ok_at: null, kasper_skipped: false, client_needed: true, change: null, rev: 0, approved_value: null, ...o });
  const row = (l: string, parts: Row) => ({ ...v("A"), id: "pw1" + l, letter: l, post_id: "pw1", status: "waiting", frame_url: "https://f.io/pw1-" + l.toLowerCase(), revision: 0,
    smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, client_pass_at: null, change_by: null, change_note: null, change_at: null, posted_at: null,
    trial_ends_at: null, thumbnail_url: null, caption: null, cta: null, parts, updated_at: "2026-11-09T09:00:00.000Z" });
  tables.calendar_posts.push({ id: "pw1", client: "fixtureclient", video_status: "Client Approval", asset_url: "https://f.io/pw1-a", video_deliverable_id: null,
    thumbnail_url: null, caption: "Card words", cta: null });
  tables.studio_trial_versions.push(row("A", { video: p({}), thumbnail: p({}), caption: p({}) }),
    row("B", { video: p({ change: { by: "client", note: "Shorter hook", at: T0, needs_client: true } }), thumbnail: p({}), caption: p({ change: { by: "smm", note: "Team words", at: T0, needs_client: true } }) }));
  await step({ action: "switch_set", enabled: true, post_id: "pw1" });
  Object.assign(tables.trial_reel_cards.find((c) => c.post_id === "pw1")!, { rules: "v2", card_letter: "A" });
  const at = (l: string) => tables.studio_trial_versions.find((r) => r.id === "pw1" + l)!;
  const notMine = await step({ action: "change_withdraw", post_id: "pw1", letter: "B", part: "caption", note: "Team words" }, "client-token");
  ok(notMine.status === 403 && notMine.body.error === "not_yours" && !!(at("B").parts as Record<string, Row>).caption.change,
    "step 8: a client cannot withdraw the team's change (" + notMine.status + " " + notMine.body.error + ")");
  const older = await step({ action: "change_withdraw", post_id: "pw1", letter: "B", part: "video", note: "Something else" }, "client-token");
  ok(older.status === 409 && older.body.error === "change_moved", "step 8: a comment that is not the open change withdraws nothing (" + older.status + ")");
  const mine = await step({ action: "change_withdraw", post_id: "pw1", letter: "B", part: "video", note: "Shorter hook" }, "client-token");
  ok(mine.body.ok === true && (at("B").parts as Record<string, Row>).video.change === null,
    "step 8: the client's own deleted change comment reopens B's video (" + mine.status + " " + mine.body.error + ")");
  const team = await step({ action: "change_withdraw", post_id: "pw1", letter: "B", part: "caption", note: "Team words" });
  ok(team.body.ok === true && (at("B").parts as Record<string, Row>).caption.change === null, "step 8: staff withdraw the team's change (" + team.status + ")");
}

// Step 4 (plan 3.4, 16.6), through the real function: Schedule, Unschedule and Start trial on a v2 card with the gate
// held on the server, the start sub-switch, Kasper's member refused, `scheduled` in every v2 read, and the morning rule.
{
  const T0 = "2026-11-08T10:00:00.000Z";
  const ok4 = (o: Row = {}) => ({ smm_ok_at: T0, kasper_ok_at: T0, client_ok_at: T0, kasper_skipped: false, client_needed: true, change: null, rev: 0, approved_value: null, ...o });
  const all = () => ({ video: ok4(), thumbnail: ok4(), caption: ok4() });
  const row = (pid: string, l: string, parts: Row, extra: Row = {}) => ({ ...v("A"), id: pid + l, letter: l, post_id: pid, status: "waiting", frame_url: "https://f.io/" + pid + "-" + l.toLowerCase(), revision: 0,
    smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, client_pass_at: null, change_by: null, change_note: null, change_at: null, posted_at: null,
    trial_ends_at: null, thumbnail_url: null, caption: null, cta: null, parts, updated_at: "2026-11-09T09:00:00.000Z", ...extra });
  const card = (pid: string, o: Row = {}) => ({ id: pid, client: "fixtureclient", video_status: "Approved", asset_url: "https://f.io/" + pid + "-a", video_deliverable_id: null,
    thumbnail_url: null, caption: "Card words", cta: null, scheduled_date: new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10), ...o });
  const sw = (pid: string) => tables.trial_reel_cards.find((c) => c.post_id === pid)!;
  const at = (id: string) => tables.studio_trial_versions.find((r) => r.id === id)!;
  const on = async (pid: string) => { await step({ action: "switch_set", enabled: true, post_id: pid }); Object.assign(sw(pid), { rules: "v2", card_letter: "A" }); };

  tables.calendar_posts.push(card("pg4"));
  tables.studio_trial_versions.push(row("pg4", "A", all()), row("pg4", "B", { video: ok4({ smm_ok_at: null }), thumbnail: ok4(), caption: ok4() }));
  await on("pg4");
  const r0 = await step({ action: "read", post_id: "pg4" });
  const g0 = r0.body.gate as Row;
  ok(r0.body.scheduled === false && g0 && g0.ok === false && g0.reason === "not_approved" && g0.letter === "B" && g0.part === "video" && r0.body.start_on === false,
    "step 4: a staff read carries scheduled false, the gate's first reason (B's video) and start_on false (" + JSON.stringify(g0) + ")");
  const ed = await step({ action: "schedule", post_id: "pg4" }, "creative");
  ok(ed.status === 403 && ed.body.error === "role_not_allowed", "step 4: an editor's key may not Schedule");
  const s0 = await step({ action: "schedule", post_id: "pg4" });
  ok(s0.status === 409 && s0.body.error === "not_all_approved" && (s0.body.gate as Row).letter === "B" && !sw("pg4").scheduled_at,
    "step 4: Schedule with Version B unapproved is refused on the server, with the reason, and writes nothing (" + s0.status + " " + s0.body.error + ")");
  at("pg4B").parts = all();
  const ev0 = tables.calendar_post_events.filter((e) => e.post_id === "pg4" && e.action === "trial_schedule").length;
  const s1 = await step({ action: "schedule", post_id: "pg4" });
  ok(s1.body.ok === true && !!sw("pg4").scheduled_at && s1.body.scheduled === true && (s1.body.gate as Row).ok === true,
    "step 4: with every version approved, Schedule writes scheduled_at and answers scheduled (" + s1.status + " " + s1.body.error + ")");
  ok(tables.calendar_post_events.filter((e) => e.post_id === "pg4" && e.action === "trial_schedule").length === ev0 + 1, "step 4: Schedule writes one history line");
  for (let i = 0; i < 40 && tables.calendar_posts.find((c) => c.id === "pg4")!.video_status !== "Scheduled"; i++) await new Promise((r) => setTimeout(r, 25));
  ok(tables.calendar_posts.find((c) => c.id === "pg4")!.video_status === "Scheduled", "step 4: after the answer the card reads Scheduled, also when it has no work item (the reconcile places it)");
  const cr = await step({ action: "read", post_id: "pg4" }, "client-token");
  ok(cr.body.scheduled === true && !("gate" in cr.body), "step 4 (#2648): the client's read says scheduled from scheduled_at, before the card's status does, and carries no gate");
  const off0 = await step({ action: "trial_start", post_id: "pg4" });
  ok(off0.status === 409 && off0.body.error === "start_off" && !tables.studio_trial_versions.some((r) => r.post_id === "pg4" && r.status === "on trial"),
    "step 4 (16.5): Start trial is refused while trial_versions_v2_start is off, and starts nothing");
  tables.syncview_runtime_flags.push({ key: "trial_versions_v2_start", value: { clients: ["fixtureclient"] } });
  tables.team_members = [
    { id: "0000aaaa-0000-4000-8000-000000000001", name: "Fixture Reviewer", role: "admin", active: true },
    { id: "0000aaaa-0000-4000-8000-000000000002", name: "Fixture Owner", role: "admin", active: true },

    { id: "0000aaaa-0000-4000-8000-0000000000a1", name: "Fixture Switcher", role: "smm", active: true },
    { id: "0000aaaa-0000-4000-8000-0000000000a2", name: "Fixture Switcher", role: "admin", active: true },
    { id: "0000aaaa-0000-4000-8000-000000000003", name: "Fixture Reviewer", role: "smm", active: true },
    { id: "0000aaaa-0000-4000-8000-000000000004", name: "Fixture Owner", role: "smm", active: true },
  ];
  tables.syncview_runtime_flags.push({ key: "trial_reels_kasper_members", value: { member_ids: ["0000aaaa-0000-4000-8000-000000000001"] } });
  extraHeaders["x-syncview-actor"] = "Fixture Reviewer";
  const kStart = await step({ action: "trial_start", post_id: "pg4" }, "admin");
  const kUn = await step({ action: "unschedule", post_id: "pg4" }, "admin");
  ok(kStart.status === 403 && kStart.body.error === "kasper_not_allowed" && kUn.status === 403 && kUn.body.error === "kasper_not_allowed" && !!sw("pg4").scheduled_at,
    "step 4 (10 Nov): Kasper's member, on an admin key, may not Start trial or Unschedule (" + kStart.body.error + ", " + kUn.body.error + ")");
  extraHeaders["x-syncview-actor"] = "";
  const noActor = await step({ action: "unschedule", post_id: "pg4" }, "admin");
  ok(noActor.status === 403 && noActor.body.error === "roster_actor_required", "step 4: with Kasper named, an admin call with no roster actor is refused");
  extraHeaders["x-syncview-actor"] = "Fixture Owner";
  const un = await step({ action: "unschedule", post_id: "pg4" }, "admin");
  ok(un.body.ok === true && !sw("pg4").scheduled_at, "step 4: another admin's Unschedule clears scheduled_at");
  const st = await step({ action: "trial_start", post_id: "pg4" }, "admin");
  const onTrial = tables.studio_trial_versions.filter((r) => r.post_id === "pg4" && r.status === "on trial");
  ok(st.body.ok === true && onTrial.length === 2 && onTrial.every((r) => r.trial_ends_at === null && !!r.posted_at) && !!sw("pg4").scheduled_at,
    "step 4: Start trial puts both versions On trial with no 24 h end, and sets scheduled_at when it was empty (" + st.status + " " + st.body.error + ")");
  ok(tables.calendar_post_events.filter((e) => e.post_id === "pg4" && e.action === "trial_trial_start" && e.actor !== "system: trial date").length === 2,
    "step 4: Start trial writes its history line");
  const again = await step({ action: "trial_start", post_id: "pg4" }, "admin");
  ok(again.body.ok === true && (again.body.changed as string[]).length === 0, "step 4: a second Start trial starts nothing twice");
  const unRun = await step({ action: "unschedule", post_id: "pg4" }, "admin");
  ok(unRun.status === 409 && unRun.body.error === "trial_running", "step 4: Unschedule is refused once the trial runs");

  // Start on a card whose video is Posted (Q-W). (The roster actor stays set: Kasper is still named.)
  tables.calendar_posts.push(card("pp4", { video_status: "Posted" }));
  tables.studio_trial_versions.push(row("pp4", "A", all()), row("pp4", "B", all()));
  await on("pp4");
  const posted = await step({ action: "trial_start", post_id: "pp4" }, "admin");
  const postedS = await step({ action: "schedule", post_id: "pp4" }, "admin");
  ok(posted.status === 409 && posted.body.error === "card_posted" && postedS.status === 409 && postedS.body.error === "card_posted",
    "step 4 (Q-W): Start trial and Schedule are refused on a card whose video is Posted (" + posted.body.error + ", " + postedS.body.error + ")");

  // The morning rule (Q-N): from 06:00 US Eastern on the date, any time once it has passed; never before; never when a
  // person moved the video off Scheduled; the system writes its history line.
  const V2m = await import("../supabase/functions/trial-reels/v2.mjs");
  const et = (V2m.easternNow as (n: number) => { date: string })(Date.now()).date;
  const yesterday = new Date(Date.parse(et + "T12:00:00Z") - 86_400_000).toISOString().slice(0, 10);
  const tomorrow = new Date(Date.parse(et + "T12:00:00Z") + 86_400_000).toISOString().slice(0, 10);
  for (const [pid, date, status] of [["pm1", yesterday, "Scheduled"], ["pm2", tomorrow, "Scheduled"], ["pm3", yesterday, "In Progress"]]) {
    tables.calendar_posts.push(card(pid, { scheduled_date: date, video_status: status }));
    tables.studio_trial_versions.push(row(pid, "A", all()), row(pid, "B", all()));
    await on(pid);
    sw(pid).scheduled_at = T0;
  }
  const m1 = await step({ action: "read", post_id: "pm1" });
  const m1rows = tables.studio_trial_versions.filter((r) => r.post_id === "pm1");
  ok(m1.body.ok === true && m1rows.every((r) => r.status === "on trial" && r.trial_ends_at === null),
    "step 4 (Q-N): a staff read of a card scheduled for a past date starts the trial");
  ok(tables.calendar_post_events.some((e) => e.post_id === "pm1" && String(e.actor) === "system: trial date"), "step 4 (L8): the morning start's history line is the system's, not the reader's");
  await step({ action: "list", post_id: "" });
  ok(tables.studio_trial_versions.filter((r) => r.post_id === "pm2").every((r) => r.status === "waiting"), "step 4: a card scheduled for tomorrow does not start");
  ok(tables.studio_trial_versions.filter((r) => r.post_id === "pm3").every((r) => r.status === "waiting"), "step 4 (2.2 item 4): a card whose video was moved off Scheduled does not start");
  tables.calendar_posts.push(card("pm4", { scheduled_date: yesterday, video_status: "Scheduled" }));
  tables.studio_trial_versions.push(row("pm4", "A", all()), row("pm4", "B", all()));
  await on("pm4");
  sw("pm4").scheduled_at = T0;
  await step({ action: "list", post_id: "" });
  ok(tables.studio_trial_versions.filter((r) => r.post_id === "pm4").every((r) => r.status === "on trial"), "step 4: the list starts a due trial too (the Calendar's read)");
  const ro = await call({ action: "list_many", clients: ["fixtureclient"], readonly: true });
  ok(ro.body.ok === true, "step 4: Production's readonly list still answers");

  // A v1 card has no Schedule.
  tables.calendar_posts.push(card("pv14"));
  tables.studio_trial_versions.push(row("pv14", "A", all()), row("pv14", "B", all()));
  await step({ action: "switch_set", enabled: true, post_id: "pv14" });
  Object.assign(sw("pv14"), { rules: "v1", card_letter: "A" });
  const v1s = await step({ action: "schedule", post_id: "pv14" });
  ok(v1s.status === 409 && v1s.body.error === "not_v2", "step 4: Schedule on a v1 card is refused (not_v2)");
  delete extraHeaders["x-syncview-actor"];
}

// Step 4 part 3 (plan 2.2): the placement reconcile, through the real function. Own card pr4 with its own work item.
{
  const settle = async (ms = 400) => { await new Promise((r) => setTimeout(r, ms)); };
  const until = async (fn: () => boolean, ms = 3000) => { const end = Date.now() + ms; while (Date.now() < end && !fn()) await settle(50); return fn(); };
  const T0 = "2026-11-08T10:00:00.000Z";
  const okp = () => ({ smm_ok_at: T0, kasper_ok_at: T0, client_ok_at: T0, kasper_skipped: false, client_needed: true, change: null, rev: 0, approved_value: null });
  const wait = () => ({ smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, kasper_skipped: false, client_needed: true, change: null, rev: 0, approved_value: null });
  const DID = "22222222-2222-4222-8222-222222222222";
  tables.deliverables.push({ id: DID, status: "in_progress", updated_at: "2026-11-15T10:00:00.000Z", file_url: "https://f.io/pr4-a" });
  tables.deliverable_events.push({ id: 7, deliverable_id: DID, action: "status_change", from_status: "backlog", to_status: "in_progress", actor: "Someone", payload: {} });
  tables.calendar_posts.push({ id: "pr4", client: "fixtureclient", video_status: "In Progress", asset_url: "https://f.io/pr4-a", video_deliverable_id: DID,
    graphic_deliverable_id: null, thumbnail_url: null, caption: "Card words", cta: null, scheduled_date: "2026-12-30" });
  const row = (l: string, parts: Row) => ({ ...v("A"), id: "pr4" + l, letter: l, post_id: "pr4", status: "waiting", frame_url: "https://f.io/pr4-" + l.toLowerCase(), revision: 0,
    smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, client_pass_at: null, change_by: null, change_note: null, change_at: null, posted_at: null,
    trial_ends_at: null, thumbnail_url: null, caption: null, cta: null, parts, updated_at: "2026-11-09T09:00:00.000Z" });
  tables.studio_trial_versions.push(row("A", { video: wait(), thumbnail: okp(), caption: okp() }), row("B", { video: wait(), thumbnail: okp(), caption: okp() }));
  await step({ action: "switch_set", enabled: true, post_id: "pr4" });
  const sw4 = () => tables.trial_reel_cards.find((c) => c.post_id === "pr4")!;
  Object.assign(sw4(), { rules: "v2", card_letter: "A" });
  const item = () => tables.deliverables.find((d) => d.id === DID)!;
  const rw = () => sw4().route_written as Row | null;

  // 1. The first staff read seeds: nothing from before is judged, the column stands (no push).
  const p0 = pushes.length;
  await step({ action: "read", post_id: "pr4" });
  await until(() => !!rw());
  ok(rw() && ((rw()!.video as Row).judged_id === 7) && ((rw()!.video as Row).yield === "For SMM Approval") && pushes.length === p0,
    "reconcile (2.2 item 6): the first read seeds route_written (judged_id the newest receipt, yield the computed value) and pushes nothing (" + JSON.stringify(rw()) + ")");
  await step({ action: "read", post_id: "pr4" }); await settle();
  ok(pushes.length === p0, "reconcile: while the computed value equals what was yielded, nothing is pushed over the column");

  // 2. A version changes (A's video asked to change): the computed value moves, so it is pushed, with the compare-and-set.
  const a = tables.studio_trial_versions.find((r) => r.id === "pr4A")!;
  (a.parts as Row).video = { ...wait(), change: { by: "smm", note: "Shorter", at: T0, needs_client: true }, rev: 1 }; a.status = "change asked"; a.updated_at = "2026-11-09T09:30:00.000Z";
  await step({ action: "read", post_id: "pr4" });
  await until(() => pushes.length > p0);
  const push1 = pushes[p0];
  ok(push1 && push1.body.operation === "status" && push1.body.status === "tweak" && push1.body.expected_status === "in_progress" && push1.body.expected_updated_at === "2026-11-15T10:00:00.000Z"
    && /^trial-route:pr4:video:[a-z0-9]{8,16}$/.test(String(push1.body.request_id)) && /^[a-zA-Z0-9][a-zA-Z0-9:_-]{7,199}$/.test(String(push1.body.request_id)),
    "reconcile: a version change pushes the placement (Tweaks Needed) with production-write's compare-and-set and a trial-route: request id (" + JSON.stringify(push1 && push1.body) + ")");
  ok(push1 && push1.headers["x-syncview-key"] === "fixture-admin-key" && push1.headers["x-syncview-actor"] === "Fixture Admin" && push1.body.surface === "calendar",
    "reconcile (2.2 item 1): the push carries the admin role key and the roster actor CALENDAR_AUTO_POSTED_ACTOR, surface calendar");
  await settle(300);
  ok(item().status === "tweak" && pushes.length === p0 + 1, "reconcile: once the column is the computed value, the next pass pushes nothing more");
  const p1 = pushes.length;
  await step({ action: "read", post_id: "pr4" }); await settle();
  ok(pushes.length === p1 && (rw()!.video as Row).yield === null, "reconcile (2.2 item 2 (b)): our own receipt is never read as a person's move (no yield, no push)");
  ok(tables.calendar_posts.find((c) => c.id === "pr4")!.video_status === "In Progress", "reconcile: trial-reels never writes the card itself (the status bridge carries Production onto it)");

  // 3. The editor drags the sub-issue out of Tweaks Needed. In Progress only says somebody is on it: it stands, and no version moves.
  //    For SMM Approval says the new cut is there: with one version being fixed, that is the one (map rule 15).
  const drag = (to: string, from: string, at: string) => {
    tables.deliverable_events.push({ id: ++eventSeq, deliverable_id: DID, action: "status_change", from_status: from, to_status: to, actor: "Fixture Editor", payload: { outbound: { dedup_key: "write-ui:status:deliverable:" + DID + ":ui-drag-" + eventSeq } } });
    Object.assign(item(), { status: to, updated_at: at });
    return eventSeq;
  };
  const carriedLines = () => tables.calendar_post_events.filter((e) => e.post_id === "pr4" && e.action === "trial_carried");
  const p2 = pushes.length;
  drag("in_progress", "tweak", "2026-11-16T09:00:00.000Z");
  await step({ action: "read", post_id: "pr4" }); await settle();
  ok(!!((a.parts as Row).video as Row).change && carriedLines().length === 0 && pushes.length === p2 && item().status === "in_progress", "reconcile: an editor who starts on a change (In Progress) has not made it yet: the change stays open, and so does their move");
  const dragId = drag("smm_approval", "in_progress", "2026-11-16T09:10:00.000Z");
  await step({ action: "read", post_id: "pr4" });
  await until(() => carriedLines().length > 0);
  const fixed = carriedLines();
  ok(fixed.length === 1 && (fixed[0].payload as Row).letter === "A" && Number((fixed[0].payload as Row).receipt_id) === dragId && fixed[0].actor === "Fixture Editor",
    "reconcile (one being fixed): the editor's hand-over is Version A's new cut, logged with the receipt and the editor (" + JSON.stringify(fixed.map((f) => f.payload)) + ")");
  ok(((a.parts as Row).video as Row).change === null && item().status === "smm_approval" && pushes.length === p2, "reconcile: A's video waits on the SMM again, and the card, already there, is not pushed");
  await step({ action: "read", post_id: "pr4" }); await settle();
  ok(carriedLines().length === 1, "reconcile (round 19 L3): the same receipt never maps twice");

  // 4. Two versions being fixed: nobody can tell whose cut it is, so no version moves and the card stands (yield), across several staff reads.
  for (const l of ["A", "B"]) { const r = tables.studio_trial_versions.find((x) => x.id === "pr4" + l)!; (r.parts as Row).video = { ...wait(), change: { by: "smm", note: "Again", at: T0, needs_client: true }, rev: 3 }; r.status = "change asked"; r.updated_at = "2026-11-16T09:30:0" + l.charCodeAt(0) % 10 + ".000Z"; }
  await step({ action: "read", post_id: "pr4" });
  await until(() => item().status === "tweak");
  drag("smm_approval", "tweak", "2026-11-16T10:00:00.000Z");
  const p3 = pushes.length;
  for (let i = 0; i < 3; i++) { await step({ action: "read", post_id: "pr4" }); await settle(200); }
  ok(pushes.length === p3 && item().status === "smm_approval" && (rw()!.video as Row).yield === "Tweaks Needed" && carriedLines().length === 1,
    "reconcile (two being fixed): the hand-over changes no version and stays across three staff reads; yield is Tweaks Needed");

  // 5. A push refused by the compare-and-set changes nothing; a missing secret pushes nothing and says so in the log.
  const b = tables.studio_trial_versions.find((r) => r.id === "pr4B")!;
  (b.parts as Row).video = okp(); b.status = "waiting"; b.updated_at = "2026-11-16T11:00:00.000Z";
  const a2 = tables.studio_trial_versions.find((r) => r.id === "pr4A")!;
  (a2.parts as Row).video = { ...okp(), kasper_ok_at: null, client_ok_at: null }; a2.status = "waiting"; a2.updated_at = "2026-11-16T11:00:01.000Z";
  pushAnswer.code = "write_conflict";
  const p4 = pushes.length;
  await step({ action: "read", post_id: "pr4" });
  await until(() => pushes.length > p4);
  await settle(300);
  ok(item().status === "smm_approval" && pushes.length >= p4 + 1, "reconcile: a push refused by the compare-and-set leaves the column as the person put it");
  pushAnswer.code = "";
  Deno.env.delete("CALENDAR_AUTO_POSTED_ACTOR");
  const warn = console.warn; const warned: string[] = []; console.warn = (m: string) => { warned.push(String(m)); };
  const p5 = pushes.length;
  await step({ action: "read", post_id: "pr4" }); await settle(400);
  console.warn = warn;
  Deno.env.set("CALENDAR_AUTO_POSTED_ACTOR", "Fixture Admin");
  ok(pushes.length === p5 && warned.some((m) => /route_secret_missing/.test(m) && /pr4/.test(m)), "reconcile: with the actor secret missing nothing is pushed, and the log names the card and the code");
  await step({ action: "read", post_id: "pr4" });
  await until(() => item().status === "kasper_approval");
  ok(item().status === "kasper_approval", "reconcile: the next staff read pushes the current value (Kasper Approval)");

  // 6. Schedule: the computed value is Scheduled.
  for (const l of ["A", "B"]) { const r = tables.studio_trial_versions.find((x) => x.id === "pr4" + l)!; r.parts = { video: okp(), thumbnail: okp(), caption: okp() }; r.status = "approved"; r.updated_at = "2026-11-16T12:00:0" + (l === "A" ? 1 : 2) + ".000Z"; }
  extraHeaders["x-syncview-actor"] = "Fixture Owner";
  const sch = await step({ action: "schedule", post_id: "pr4" }, "admin");
  delete extraHeaders["x-syncview-actor"];
  await until(() => item().status === "scheduled");
  ok(sch.body.ok === true && item().status === "scheduled", "reconcile: Schedule moves the work item to Scheduled through the push (" + sch.body.error + ", " + item().status + ")");

  // 7. A v1 card and a card out of scope are never pushed.
  const p6 = pushes.length;
  Object.assign(sw4(), { rules: "v1" });
  await step({ action: "read", post_id: "pr4" }); await settle();
  ok(pushes.length === p6, "reconcile: a v1 card is never reconciled");
  Object.assign(sw4(), { rules: "v2" });
}

// Step 5 (16.3, 3.4 point 5, 16.7): the swap protocol, through the real function. Own card pw5 with its own work item.
{
  const settle = async (ms = 300) => { await new Promise((r) => setTimeout(r, ms)); };
  const T0 = "2026-11-08T10:00:00.000Z";
  const okp = () => ({ smm_ok_at: T0, kasper_ok_at: T0, client_ok_at: T0, kasper_skipped: false, client_needed: true, change: null, rev: 0, approved_value: null });
  const DID = "33333333-3333-4333-8333-333333333333";
  tables.deliverables.push({ id: DID, status: "scheduled", updated_at: "2026-11-15T10:00:00.000Z", file_url: "https://f.io/pw5-a" });
  tables.calendar_posts.push({ id: "pw5", client: "fixtureclient", video_status: "Scheduled", asset_url: "https://f.io/pw5-a", video_deliverable_id: DID, graphic_deliverable_id: null,
    thumbnail_url: "https://e.example/pw5-card.jpg", caption: "Card words, A", cta: "Link in bio", scheduled_date: "2026-12-30" });
  const row = (l: string, st: string) => ({ ...v("A"), id: "pw5" + l, letter: l, post_id: "pw5", status: st, frame_url: "https://f.io/pw5-" + l.toLowerCase(), revision: 0,
    smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, client_pass_at: null, change_by: null, change_note: null, change_at: null, posted_at: T0,
    trial_ends_at: null, thumbnail_url: null, caption: l === "B" ? "B words" : null, cta: null, parts: { video: okp(), thumbnail: okp(), caption: okp() }, updated_at: "2026-11-09T09:00:00.000Z" });
  tables.studio_trial_versions.push(row("A", "on trial"), row("B", "on trial"), row("C", "dropped"));
  extraHeaders["x-syncview-actor"] = "Fixture Owner";
  await step({ action: "switch_set", enabled: true, post_id: "pw5" }, "admin");
  const sw5 = () => tables.trial_reel_cards.find((c) => c.post_id === "pw5")!;
  Object.assign(sw5(), { rules: "v2", card_letter: "A", scheduled_at: T0, swap_count: 0 });
  const at = (l: string) => tables.studio_trial_versions.find((r) => r.id === "pw5" + l)!;
  const item = () => tables.deliverables.find((d) => d.id === DID)!;
  await step({ action: "read", post_id: "pw5" }, "admin"); await settle(500);   // the reconcile seeds

  const ed = await step({ action: "swap_begin", post_id: "pw5", direction: "pick", letter: "B", attempt_id: "att-pick-0001" }, "creative");
  ok(ed.status === 403, "step 5: an editor's key may not start a pick");
  const notOn = await step({ action: "swap_begin", post_id: "pw5", direction: "pick", letter: "C", attempt_id: "att-pick-0001" }, "admin");
  ok(notOn.status === 409 && notOn.body.error === "version_not_on_trial", "step 5: the pick refuses a version that is not On trial (" + notOn.body.error + ")");
  const b0 = await step({ action: "swap_begin", post_id: "pw5", direction: "pick", letter: "B", attempt_id: "att-pick-0001" }, "admin");
  const rec = () => sw5().swap_record as Row;
  ok(b0.body.ok === true && rec().state === "pending" && rec().direction === "pick" && rec().target === "B" && (rec().steps_done as string[]).includes("fields_filed"),
    "step 5 (16.3): swap_begin writes the pending marker (" + JSON.stringify(b0.body.error || rec()) + ")");
  ok(at("A").thumbnail_url === "https://e.example/pw5-card.jpg" && at("A").caption === "Card words, A" && at("A").cta === "Link in bio",
    "step 5 (16.3): the outgoing card version's thumbnail, caption and call to action are filed into its own row first");
  ok(((b0.body.swap as Row) || {}).state === "pending", "step 5: a staff read carries the marker for the strip");
  const busy = await step({ action: "answer", post_id: "pw5", kind: "approve", letter: "B", stage: "smm" }, "admin");
  const twice = await step({ action: "swap_begin", post_id: "pw5", direction: "pick", letter: "A", attempt_id: "att-pick-0002" }, "admin");
  ok(busy.status === 409 && busy.body.error === "swap_in_progress" && twice.status === 409 && twice.body.error === "swap_in_progress",
    "step 5 (16.3): while pending, version writes and a second attempt are refused (swap_in_progress)");
  const stepOk = await step({ action: "swap_step", post_id: "pw5", attempt_id: "att-pick-0001", step: "link" }, "admin");
  ok(stepOk.body.ok === true && (rec().steps_done as string[]).includes("link"), "step 5: swap_step records a step");
  const wrong = await step({ action: "winner_set", post_id: "pw5", attempt_id: "att-pick-9999" }, "admin");
  ok(wrong.status === 409 && wrong.body.error === "attempt_not_current", "step 5: the winner write checks the attempt id");
  const pushes0 = pushes.length;
  const win = await step({ action: "winner_set", post_id: "pw5", attempt_id: "att-pick-0001" }, "admin");
  ok(win.body.ok === true && at("B").status === "winner" && at("A").status === "lost" && at("C").status === "dropped" && sw5().winner_letter === "B" && sw5().card_letter === "B" && sw5().swap_count === 1,
    "step 5 (3.4): the pick makes B the winner, A Not chosen, C stays dropped; winner_letter and card_letter B (" + win.body.error + ")");
  ok(rec().state === "done" && (rec().steps_done as string[]).includes("reconciled") && item().status === "posted" && pushes.length > pushes0,
    "step 5 (2.2 item 7): the pick's own reconcile pushes Posted inline, then the marker is done (" + item().status + ")");
  await step({ action: "read", post_id: "pw5" }, "admin"); await settle(300);
  ok(item().status === "posted", "step 5: after the winner nothing reconciles the card again (21.9 L8)");

  // Clear: Kasper's member refused; then back to the start.
  extraHeaders["x-syncview-actor"] = "Fixture Reviewer";
  const kc = await step({ action: "swap_begin", post_id: "pw5", direction: "clear", attempt_id: "att-clr-0001" }, "admin");
  ok(kc.status === 403 && kc.body.error === "kasper_not_allowed", "step 5: Kasper's member may not Clear the winner");
  extraHeaders["x-syncview-actor"] = "Fixture Owner";
  const c0 = await step({ action: "swap_begin", post_id: "pw5", direction: "clear", attempt_id: "att-clr-0001" }, "admin");
  ok(c0.body.ok === true && rec().direction === "clear" && rec().target === "A", "step 5: Clear starts with the version that was the card before (A)");
  const clr = await step({ action: "winner_undo", post_id: "pw5", attempt_id: "att-clr-0001" }, "admin");
  const words = (l: string) => JSON.stringify(((clr.body.versions as Row[]) || []).find((x) => x.letter === l)?.parts);
  ok(clr.body.ok === true && at("A").status === "waiting" && at("B").status === "waiting" && at("C").status === "dropped" && !sw5().winner_letter && sw5().card_letter === "A" && !sw5().scheduled_at && sw5().swap_count === 2,
    "step 5 (3.3): Clear: no winner, the card's version back to A, unscheduled, every trial version back in review (" + clr.body.error + ")");
  ok(/For SMM Approval/.test(words("A")) && /For SMM Approval/.test(words("B")) && !/Approved/.test(words("B")), "step 5 (3.3): every part restarts at For SMM Approval (" + words("B") + ")");
  ok(item().status === "smm_approval" && rec().state === "done", "step 5: Clear's own reconcile takes the item from Posted to For SMM Approval (" + item().status + ")");

  // Put back: a pick begun and put back leaves the versions as they were.
  for (const l of ["A", "B"]) { const r = at(l); r.parts = { video: okp(), thumbnail: okp(), caption: okp() }; r.status = "on trial"; r.updated_at = "2026-11-16T09:00:0" + (l === "A" ? 1 : 2) + ".000Z"; }
  Object.assign(sw5(), { scheduled_at: T0 });
  await step({ action: "swap_begin", post_id: "pw5", direction: "pick", letter: "A", attempt_id: "att-pick-0003" }, "admin");
  const pb = await step({ action: "swap_putback", post_id: "pw5", attempt_id: "att-pick-0003" }, "admin");
  ok(pb.body.ok === true && rec().state === "done" && rec().direction === "put_back" && at("A").status === "on trial" && !sw5().winner_letter,
    "step 5 (16.3): Put back ends the marker and leaves the versions on trial");
  ok(tables.calendar_post_events.some((e) => e.post_id === "pw5" && e.action === "trial_put_back"), "step 5: Put back writes its history line");

  // End the trial without a winner (16.7).
  const end = await step({ action: "trial_end", post_id: "pw5" }, "admin");
  ok(end.body.ok === true && at("A").status === "no clear winner" && at("B").status === "no clear winner" && !!sw5().trial_closed_at,
    "step 5 (16.7): End the trial without a winner: no clear winner, trial_closed_at set");
  const end2 = await step({ action: "trial_end", post_id: "pw5" }, "admin");
  ok(end2.status === 409 && end2.body.error === "trial_not_running", "step 5: a second End is refused");
  for (const body of [{ action: "version_add", link: "https://f.io/after-the-end" }, { action: "versions_import", items: [{ letter: "D", link: "https://f.io/after-the-end" }] }]) {
    const late = await step({ ...body, post_id: "pw5" }, "admin");
    ok(late.status === 409 && late.body.error === "trial_closed" && !tables.studio_trial_versions.some((r) => r.post_id === "pw5" && /after-the-end/.test(String(r.frame_url))),
      "step 5: an ended trial takes no new versions (" + body.action + ": " + late.body.error + ")");
  }

  // Q-W: a v2 card with a winner cannot be switched back on.
  Object.assign(sw5(), { winner_letter: "B", trial_closed_at: null, enabled: false });
  const back = await step({ action: "switch_set", enabled: true, post_id: "pw5" }, "admin");
  ok(back.status === 409 && back.body.error === "winner_picked", "step 5 (Q-W): a v2 card with a winner is not switched back on (" + back.body.error + ")");
  delete extraHeaders["x-syncview-actor"];
}

// Step 5 part 3 (Q-T, 2.2 settle, 23.1), through the real function. Own card pd5.
{
  const T0 = "2026-11-08T10:00:00.000Z";
  const okp = () => ({ smm_ok_at: T0, kasper_ok_at: T0, client_ok_at: T0, kasper_skipped: false, client_needed: true, change: null, rev: 0, approved_value: null });
  const wait = () => ({ smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, kasper_skipped: false, client_needed: true, change: null, rev: 0, approved_value: null });
  tables.calendar_posts.push({ id: "pd5", client: "fixtureclient", video_status: "For SMM Approval", asset_url: "https://f.io/pd5-a", video_deliverable_id: null, graphic_deliverable_id: null,
    thumbnail_url: "https://e.example/pd5-card.jpg", caption: "Card words", cta: null, scheduled_date: "2026-12-30" });
  const row = (l: string, parts: Row, extra: Row = {}) => ({ ...v("A"), id: "pd5" + l, letter: l, post_id: "pd5", status: "waiting", frame_url: "https://f.io/pd5-" + l.toLowerCase(), revision: 0,
    smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, client_pass_at: null, change_by: null, change_note: null, change_at: null, posted_at: null,
    trial_ends_at: null, thumbnail_url: null, caption: null, cta: null, parts, updated_at: "2026-11-09T09:00:00.000Z", ...extra });
  tables.studio_trial_versions.push(row("A", { video: okp(), thumbnail: okp(), caption: okp() }), row("B", { video: wait(), thumbnail: okp(), caption: okp() }, { caption: "B words" }),
    row("C", { video: okp(), thumbnail: okp(), caption: okp() }));
  extraHeaders["x-syncview-actor"] = "Fixture Owner";
  await step({ action: "switch_set", enabled: true, post_id: "pd5" }, "admin");
  const sw = () => tables.trial_reel_cards.find((c) => c.post_id === "pd5")!;
  Object.assign(sw(), { rules: "v2", card_letter: "A", swap_count: 0 });
  const at = (l: string) => tables.studio_trial_versions.find((r) => r.id === "pd5" + l)!;
  const rec = () => sw().swap_record as Row;

  // Drop the card's version: B is next in letter order and the card is not scheduled.
  const notCard = await step({ action: "swap_begin", post_id: "pd5", direction: "drop", letter: "B", attempt_id: "att-drop-0001" }, "admin");
  ok(notCard.status === 409 && notCard.body.error === "not_card_version", "Q-T: the Drop swap is only for the card's own version");
  Object.assign(sw(), { scheduled_at: T0 });
  const sched = await step({ action: "swap_begin", post_id: "pd5", direction: "drop", letter: "A", attempt_id: "att-drop-0001" }, "admin");
  ok(sched.status === 409 && sched.body.error === "next_not_approved" && sched.body.letter === "B", "Q-T: on a Scheduled card the next version must have all three parts approved (" + sched.body.error + " " + sched.body.letter + ")");
  Object.assign(sw(), { scheduled_at: null });
  const d0 = await step({ action: "swap_begin", post_id: "pd5", direction: "drop", letter: "A", attempt_id: "att-drop-0001" }, "admin");
  ok(d0.body.ok === true && rec().direction === "drop" && rec().target === "B" && rec().dropping === "A" && at("A").thumbnail_url === "https://e.example/pd5-card.jpg" && at("A").caption === "Card words",
    "Q-T: Drop of A begins with B as the next card version, and A's fields filed into its row (" + (d0.body.error || "") + ")");
  const fin = await step({ action: "swap_finish", post_id: "pd5", attempt_id: "att-drop-0001" }, "admin");
  ok(fin.body.ok === true && at("A").status === "dropped" && sw().card_letter === "B" && rec().state === "done", "Q-T: swap_finish drops A, B is the card, the marker is done (" + (fin.body.error || "") + ")");
  ok(tables.calendar_post_events.some((e) => e.post_id === "pd5" && e.action === "trial_version_drop"), "Q-T: the drop writes its history line");

  // The one-time settle: card_letter B, A's row now has its fields (filed above), so it is not due; empty them to make it due.
  Object.assign(at("A"), { thumbnail_url: null, caption: null, cta: null, status: "waiting" });
  const r1 = await step({ action: "read", post_id: "pd5" }, "admin");
  ok(r1.body.settle_due === true, "settle (2.2): a card whose version is not A, with nothing on A's row, is due");
  const s0 = await step({ action: "swap_begin", post_id: "pd5", direction: "settle", attempt_id: "att-settle-001" }, "admin");
  ok(s0.body.ok === true && at("A").thumbnail_url === "https://e.example/pd5-card.jpg" && at("A").caption === "Card words", "settle: the card's thumbnail and caption are filed into A's row (they were A's)");
  const s1 = await step({ action: "swap_finish", post_id: "pd5", attempt_id: "att-settle-001" }, "admin");
  ok(s1.body.ok === true && rec().state === "done" && rec().settled === true && s1.body.settle_due === false, "settle: done once, and never due again");

  // Switch off choosing a version (23.1): the marker, then switch_set off with the attempt ends it in one write.
  const o0 = await step({ action: "swap_begin", post_id: "pd5", direction: "off", letter: "C", attempt_id: "att-off-00001" }, "admin");
  ok(o0.body.ok === true && rec().direction === "off" && rec().target === "C", "23.1: switching off choosing Version C begins its swap");
  const plain = await step({ action: "switch_set", enabled: false, post_id: "pd5" }, "admin");
  ok(plain.status === 409 && plain.body.error === "swap_in_progress", "23.1: a plain switch-off is refused while that swap is pending");
  const off = await step({ action: "switch_set", enabled: false, post_id: "pd5", attempt_id: "att-off-00001" }, "admin");
  ok(off.body.ok === true && sw().enabled === false && sw().card_letter === "C" && rec().state === "done", "23.1: switch_set off with the attempt sets enabled false, C as the card, and the marker done in one write");
  delete extraHeaders["x-syncview-actor"];
}

/* A LIST READS ITS CARDS TOGETHER (2026-12-21). Kasper's queue waited about two seconds on list_many: every card asked
   the database its own seven questions. Now a list asks the same handful however many cards it has, and each card in it
   is exactly what a read of that card alone answers, over every kind of card the checks above left behind. */
{
  // What Kasper's tab sends, on cards of two clients: v1, v2, scheduled, won, ended, dropped versions, no sub-issue.
  tables.syncview_runtime_flags.find((f) => f.key === "trial_reels_pages")!.value = { all: true };
  tables.calendar_posts.push({ id: "pm1", client: "otherclient", video_status: "Kasper Approval", caption_status: "Kasper Approval", asset_url: "https://f.io/pm1-a", video_deliverable_id: null, caption: "Fictional caption" });
  tables.trial_reel_cards.push({ client: "otherclient", post_id: "pm1", enabled: true, winner_letter: null, rules: "v2", card_letter: "B" },
    { client: "otherclient", post_id: "pm-gone", enabled: true, winner_letter: null, rules: "v2", card_letter: "A" },
    { client: "otherclient", post_id: "pm-off", enabled: false, winner_letter: null, rules: "v2", card_letter: "A" });
  ["A", "B"].forEach((l) => tables.studio_trial_versions.push({ ...v("A"), id: "pm1" + l, client: "OtherClient", letter: l, post_id: "pm1", status: "waiting", parts: null,
    frame_url: "https://f.io/pm1-" + l.toLowerCase(), smm_ok_at: "2026-12-20T09:00:00.000Z", kasper_ok_at: null, client_ok_at: null, updated_at: "2026-12-20T09:00:00.000Z" }));
  // The same card id at another client is another card: its version never lands on this one.
  tables.studio_trial_versions.push({ ...v("A"), id: "pm1x", client: "fixtureclient", letter: "C", post_id: "pm1", frame_url: "https://f.io/not-this-client" });

  const everything = await step({ action: "list_many", clients: "all" }, "admin");
  const slugs = Object.keys((everything.body.clients || {}) as Row).sort();
  ok(everything.body.ok === true && everything.body.all === true && slugs.join() === "fixtureclient,otherclient", "list_many all: every client with a card on trial, and the answer says it is all of them (" + slugs.join() + ")");
  const cardsOf = (answer: Row, slug: string) => (((answer.clients || {}) as Row)[slug] as Row || {}).cards as Record<string, Row> || {};
  const total = slugs.reduce((n, slug) => n + Object.keys(cardsOf(everything.body, slug)).length, 0);
  ok(total >= 8 && !!cardsOf(everything.body, "otherclient").pm1 && !cardsOf(everything.body, "otherclient")["pm-gone"] && !cardsOf(everything.body, "otherclient")["pm-off"],
    "list_many all: a card whose row is gone, or whose switch is off, is left out and the rest still come (" + total + " cards)");
  const pm1 = cardsOf(everything.body, "otherclient").pm1;
  ok(((pm1?.versions || []) as Row[]).map((x) => x.letter).join() === "A,B", "a version is matched to its card by the client too, its spelling aside");
  const named = await step({ action: "list_many", clients: slugs }, "admin");
  ok(JSON.stringify(named.body.clients) === JSON.stringify(everything.body.clients), "list_many all answers the same cards as naming the clients");

  const differ: string[] = [];
  for (const slug of slugs) {
    for (const [id, card] of Object.entries(cardsOf(everything.body, slug))) {
      const { body: alone } = await step({ action: "read", client: slug, post_id: id }, "admin");
      const { ok: _ok, ...rest } = alone;
      // The ping's age and a stalled swap are counted from now: the same words, not the same millisecond.
      if (JSON.stringify(Object.entries(rest).sort()) !== JSON.stringify(Object.entries(card).sort())) differ.push(id);
    }
  }
  ok(!differ.length, "each card in the list is what a read of that card alone answers (different: " + (differ.join() || "none") + ")");
  const single = await step({ action: "list", client: "otherclient", post_id: "" }, "admin");
  ok(JSON.stringify((single.body.cards as Row).pm1) === JSON.stringify(pm1), "one client's own list is read the same way");

  // The questions asked do not grow with the cards.
  const questions = async () => {
    // The work an earlier answer left running (the placement reconcile) asks its own questions: let it finish.
    while (performance.now() - asked.last < 80) await new Promise((r) => setTimeout(r, 20));
    asked.reads = []; asked.on = true;
    const r = await step({ action: "list_many", clients: "all", readonly: true }, "admin");
    asked.on = false;
    return { n: asked.reads.length, cards: Object.keys(cardsOf(r.body, "otherclient")).length, body: r.body };
  };
  const few = await questions();
  for (let i = 0; i < 60; i++) {
    const id = "pmx" + i;
    tables.calendar_posts.push({ id, client: "otherclient", video_status: "For SMM Approval", asset_url: "https://f.io/" + id, video_deliverable_id: null });
    tables.trial_reel_cards.push({ client: "otherclient", post_id: id, enabled: true, winner_letter: null, rules: "v2", card_letter: "A" });
    ["A", "B", "C"].forEach((l) => tables.studio_trial_versions.push({ ...v("A"), id: id + l, client: "otherclient", letter: l, post_id: id, status: "waiting", parts: null, frame_url: "https://f.io/" + id + l, updated_at: "2026-12-20T09:00:00.000Z" }));
  }
  const many = await questions();
  ok(few.n <= 6 && many.n <= 8 && many.cards === few.cards + 60, "sixty more cards: " + many.n + " questions to the database instead of " + few.n + " (at most 8, it was about seven a card)");
  latency.ms = 100;
  const t0 = performance.now();
  const slow = await step({ action: "list_many", clients: "all", readonly: true }, "admin");
  const trips = (performance.now() - t0) / 100;
  latency.ms = 0;
  ok(slow.body.ok === true && trips <= 3.8, "and waits on " + trips.toFixed(1) + " database answers in a row (at most 3.8)");

  // More cards than one question names, and an answer cut at the platform's row cap: nothing is left out.
  for (let i = 0; i < 60; i++) {
    const id = "pmy" + i;
    tables.calendar_posts.push({ id, client: "otherclient", video_status: "For SMM Approval", asset_url: "https://f.io/" + id, video_deliverable_id: null });
    tables.trial_reel_cards.push({ client: "otherclient", post_id: id, enabled: true, winner_letter: null, rules: "v2", card_letter: "A" });
    ["A", "B", "C", "D", "E", "F", "G"].forEach((l) => tables.studio_trial_versions.push({ ...v("A"), id: id + l, client: "otherclient", letter: l, post_id: id, status: "waiting", parts: null, frame_url: "https://f.io/" + id + l, updated_at: "2026-12-20T09:00:00.000Z" }));
  }
  const whole = (await questions()).body;
  asked.cap = 1000;
  tables.studio_trial_versions.unshift(...Array.from({ length: 700 }, (_, i) => ({ ...v("A"), id: "dup" + i, client: "elsewhere", letter: "A", post_id: "pmx" + (i % 60) })));
  const capped = (await questions()).body;
  asked.cap = 0;
  ok(Object.keys(cardsOf(whole, "otherclient")).length === few.cards + 120 && JSON.stringify(capped.clients) === JSON.stringify(whole.clients),
    "more cards than one question can name, and an answer at the row cap: the same whole list (" + Object.keys(cardsOf(capped, "otherclient")).length + " cards)");

  // A database that will not answer refuses the list, so the page keeps what it holds instead of drawing trial cards as ordinary ones.
  const cut = tables.studio_trial_versions;
  delete tables.studio_trial_versions;
  const broken = await step({ action: "list_many", clients: "all", readonly: true }, "admin");
  tables.studio_trial_versions = cut;
  ok(broken.status === 503 && broken.body.error === "versions_unreadable", "the versions could not be read: the list is refused, never answered without them (" + broken.status + " " + broken.body.error + ")");

  tables.syncview_runtime_flags.find((f) => f.key === "trial_reels_pages")!.value = { clients: ["otherclient"] };
  const only = await step({ action: "list_many", clients: "all", readonly: true }, "admin");
  ok(Object.keys((only.body.clients || {}) as Row).join() === "otherclient", "list_many all: a client the page switch leaves out is not in the answer");
  ok((await step({ action: "list_many", clients: "all" }, "client-token")).status !== 200 && (await step({ action: "list_many", clients: "all" }, "client-none")).status !== 200,
    "list_many all: never for a client link, with or without its token");
}

/* 21 DECEMBER 2026 (Sidney: "make sure everything is thought about, tested, seen"): a press lands once, an answer names what it
   was given on, two people at once, Trial only without the client, the Alfred step, Scrap. Cards of a client of its own. */
{
  const C = "pressclient", T0 = "2026-12-20T10:00:00.000Z";
  const flag = (key: string, value: unknown) => {
    tables.syncview_runtime_flags = tables.syncview_runtime_flags.filter((f) => f.key !== key);
    if (value !== null) tables.syncview_runtime_flags.push({ key, value });
  };
  flag("trial_reels_pages", { all: true }); flag("trial_versions_v2", { all: true }); flag("trial_versions_v2_start", { all: true });
  tables.clients.push({ slug: C, active: true });
  tables.client_access.push({ slug: C, review_token: "press-review-token" });
  tables.studio_trial_requests = [];
  live.on = true;
  const { valueKey } = await import("../supabase/functions/trial-reels/v2.mjs") as unknown as { valueKey: (part: string, value: string) => string };

  type Who = "smm" | "admin" | "creative" | "client-token" | "client-none";
  const ask = (id: string, body: Row, who: Who = "smm") => step({ client: C, post_id: id, ...body }, who);
  const asClient = async (id: string, body: Row) => {
    extraHeaders["x-syncview-client-token"] = "press-review-token";
    try { return await ask(id, body, "client-token"); } finally { delete extraHeaders["x-syncview-client-token"]; }
  };
  // Requests on their way at the same moment, on a database that takes a moment to answer.
  const together = async (...calls: [Row, Who][]) => {
    const q = console.log; console.log = () => {}; latency.ms = 15;
    try { return await Promise.all(calls.map(([body, who]) => call({ client: C, ...body }, who))); } finally { latency.ms = 0; console.log = q; }
  };

  const part = (o: Row = {}): Row => ({ smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, kasper_skipped: false, client_needed: true, change: null, rev: 0, approved_value: null, ...o });
  const AT: Record<string, () => Row> = { smm: () => part(), kasper: () => part({ smm_ok_at: T0 }), client: () => part({ smm_ok_at: T0, kasper_ok_at: T0 }),
    done: () => part({ smm_ok_at: T0, kasper_ok_at: T0, client_ok_at: T0 }) };
  const post = (id: string, o: Row = {}) => tables.calendar_posts.push({ id, client: C, name: "Fictional card " + id, status: "For SMM Approval", video_status: "For SMM Approval",
    graphic_status: "For SMM Approval", caption_status: "For SMM Approval", asset_url: "https://f.io/" + id + "-a", video_deliverable_id: null, graphic_deliverable_id: null,
    thumbnail_url: "https://e.example/" + id + ".jpg", caption: "Card words", cta: null, scheduled_date: null, updated_at: T0, ...o });
  /* A card on trial. Each version says where its video, thumbnail and caption wait: "smm kasper done". */
  const trial = (id: string, versions: Record<string, string>, o: { sw?: Row; card?: Row } = {}) => {
    post(id, o.card);
    for (const [i, [letter, at]] of Object.entries(versions).entries()) {
      const [video, thumbnail, caption] = at.split(" ");
      tables.studio_trial_versions.push({ id: id + letter, client: C, batch: id, video: "card", letter, post_id: id, member: "fixture", hook: "Fictional hook " + letter, status: "waiting", revision: 0,
        frame_url: "https://f.io/" + id + "-" + letter.toLowerCase(), thumbnail_url: letter === "A" ? null : "https://e.example/" + id + letter + ".jpg", caption: letter === "A" ? null : "Words " + letter, cta: null,
        smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, client_pass_at: null, change_by: null, change_note: null, change_at: null, change_part: null, posted_at: null, trial_ends_at: null,
        parts: { video: AT[video](), thumbnail: AT[thumbnail](), caption: AT[caption]() }, created_at: T0, updated_at: "2026-12-20T10:00:0" + i + ".000Z" });
    }
    tables.trial_reel_cards.push({ client: C, post_id: id, enabled: true, winner_letter: null, rules: "v2", card_letter: "A", trial_only: false, scheduled_at: null, trial_closed_at: null, swap_record: null,
      swap_count: 0, route_written: null, kasper_ping: null, updated_at: T0, ...o.sw });
  };
  const ver = (id: string, letter: string) => tables.studio_trial_versions.find((r) => r.client === C && r.post_id === id && r.letter === letter)!;
  const partOf = (id: string, letter: string, p: string) => (ver(id, letter).parts as Record<string, Row>)[p];
  const swOf = (id: string) => tables.trial_reel_cards.find((r) => r.client === C && r.post_id === id)!;
  const cardOf = (id: string) => tables.calendar_posts.find((r) => r.id === id)!;
  const lines = (id: string, action = "") => tables.calendar_post_events.filter((e) => e.post_id === id && (!action || e.action === action));
  const word = (body: Row, letter: string, p: string) => ((((body.versions || []) as Row[]).find((x) => x.letter === letter) || {}).parts as Row || {})[p];
  const letters = (id: string) => tables.studio_trial_versions.filter((r) => r.post_id === id).map((r) => r.letter).sort().join("");
  // Everything a press may write, but the placement's own notes.
  const snap = (id: string) => JSON.stringify([tables.studio_trial_versions.filter((r) => r.post_id === id), { ...swOf(id), route_written: null }, cardOf(id),
    lines(id).filter((e) => e.action !== "trial_caption_follows").length]);
  let presses = 0;
  const newPress = () => "press-" + String(++presses).padStart(4, "0") + "-fixture";
  const why = (r: { status: number; body: Row }) => r.status + " " + (r.body.error || (r.body.already ? "already" : "ok"));

  /* 1. THE SAME PRESS TWICE. A slow line: the save landed, its answer was lost, the page sends it again. */
  const twice = async (name: string, id: string, body: Row, who: Who = "smm", from: (id: string, body: Row, who: Who) => ReturnType<typeof ask> = ask) => {
    const request_id = newPress();
    const a = await from(id, { ...body, request_id }, who);
    await calm();
    const was = snap(id), said = tables.calendar_post_events.filter((e) => ((e.payload || {}) as Row).request_id === request_id);
    const b = await from(id, { ...body, request_id }, who);
    await calm();
    ok(a.body.ok === true && !a.body.already && said.length > 0 && (who.startsWith("client") || said.every((e) => (e.payload as Row).by === "Fixture Switcher")),
      name + ": lands, and its history line keeps the press and the person's name (" + why(a) + ", " + said.length + " lines)");
    ok(b.status === 200 && b.body.ok === true && b.body.already === true && JSON.stringify(b.body.changed) === "[]" && snap(id) === was, name + ": sent again, it answers as done and writes nothing (" + why(b) + ")");
    return a;
  };
  {
    post("ra");
    await twice("switch on", "ra", { action: "switch_set", enabled: true });
    ok(letters("ra") === "A", "switch on twice: one Version A (" + letters("ra") + ")");
    await twice("add a version", "ra", { action: "version_add", link: "https://f.io/ra-b" });
    ok(letters("ra") === "AB", "add a version twice: one Version B, never a C (" + letters("ra") + ")");
    await twice("paste a link", "ra", { action: "version_link_set", letter: "B", link: "https://f.io/ra-b2" });
    await twice("a version's own thumbnail and caption", "ra", { action: "version_fields_set", letter: "B", thumbnail_url: "https://e.example/ra-b.jpg", caption: "Words B" });
    await twice("pick a status", "ra", { action: "version_status_set", letter: "B", part: "video", status: "For SMM Approval" });
    await twice("approve", "ra", { action: "answer", stage: "smm", kind: "approve", letter: "B", part: "video" });
    await twice("ping Kasper", "ra", { action: "kasper_ping", by: "Calendar" });
    await twice("ask for a change", "ra", { action: "answer", stage: "kasper", kind: "change", letter: "B", part: "video", note: "Shorter" }, "admin");
    await twice("take the change back", "ra", { action: "change_withdraw", letter: "B", part: "video", note: "Shorter" }, "admin");
    await ask("ra", { action: "answer", stage: "kasper", kind: "change", letter: "B", part: "video", note: "Louder" }, "admin");
    await twice("new cut ready", "ra", { action: "version_new_cut", letter: "B", part: "video" });
    const cutRev = Number(partOf("ra", "B", "video").rev);
    ok(cutRev > 0 && ver("ra", "B").status === "waiting" && partOf("ra", "B", "video").change === null, "and it waits on the SMM again (" + ver("ra", "B").status + ", number " + cutRev + ")");
    await twice("drop a version", "ra", { action: "version_drop", letter: "B" });
    await twice("bring it back", "ra", { action: "version_restore", letter: "B" });
    await twice("links from a Frame folder", "ra", { action: "versions_import", items: [{ letter: "C", link: "https://f.io/ra-c" }, { letter: "D", link: "https://f.io/ra-d" }] });
    ok(letters("ra") === "ABCD", "links from a folder twice: C and D once each (" + letters("ra") + ")");
    await twice("mark it Trial only", "ra", { action: "feed_set", trial_only: true });
    await twice("and back to trial + feed", "ra", { action: "feed_set", trial_only: false });

    trial("rb", { A: "done done done", B: "done done done" });
    await twice("Schedule", "rb", { action: "schedule" });
    await twice("Unschedule", "rb", { action: "unschedule" });
    await ask("rb", { action: "schedule" });
    await twice("Start trial", "rb", { action: "trial_start" });
    await twice("begin a pick", "rb", { action: "swap_begin", direction: "pick", letter: "B", attempt_id: "rb-pick-0001" });
    await twice("pick the winner", "rb", { action: "winner_set", attempt_id: "rb-pick-0001" });
    ok(swOf("rb").swap_count === 1 && swOf("rb").winner_letter === "B", "the pick counts once (" + swOf("rb").swap_count + ")");
    await twice("begin Clear winner", "rb", { action: "swap_begin", direction: "clear", attempt_id: "rb-clear-001" });
    await twice("Clear winner", "rb", { action: "winner_undo", attempt_id: "rb-clear-001" });
    ok(swOf("rb").swap_count === 2 && !swOf("rb").winner_letter && partOf("rb", "B", "video").rev === 1, "Clear counts once, and restarts each part once (" + swOf("rb").swap_count + ", " + partOf("rb", "B", "video").rev + ")");

    trial("rc", { A: "done done done", B: "done done done" });
    await ask("rc", { action: "trial_start" });
    await twice("End the trial", "rc", { action: "trial_end" });

    trial("rd", { A: "done done done", B: "done done done" });
    await twice("begin to drop the card's version", "rd", { action: "swap_begin", direction: "drop", letter: "A", attempt_id: "rd-drop-0001" });
    await twice("drop the card's version", "rd", { action: "swap_finish", attempt_id: "rd-drop-0001" });
    await twice("begin to switch off with another version", "rd", { action: "swap_begin", direction: "off", letter: "B", attempt_id: "rd-off-00001" });
    await twice("switch off with another version", "rd", { action: "switch_set", enabled: false, attempt_id: "rd-off-00001" });

    trial("re", { A: "smm smm smm", B: "smm smm smm" });
    await twice("scrap the clip", "re", { action: "card_scrap" });
    trial("rf", { A: "client client client", B: "smm smm smm" });
    await twice("the client approves", "rf", { action: "answer", kind: "approve", letter: "A", part: "video" }, "client-token", (id, body) => asClient(id, body));

    // The page's own press ids only: anything else is refused before it writes, and a read never minds.
    const was = snap("ra");
    const bad = await ask("ra", { action: "version_add", link: "https://f.io/ra-e", request_id: "no spaces please" });
    const read = await ask("ra", { action: "read", request_id: "no" });
    ok(bad.status === 400 && bad.body.error === "request_id_invalid" && snap("ra") === was && read.body.ok === true, "a press id that is not one is refused and writes nothing; a read goes on (" + why(bad) + ", " + why(read) + ")");
    // The history could not be written the first time: the version row itself still knows the press.
    trial("rg", { A: "smm smm smm" });
    refuse.calendar_post_events = 1;
    const add = { action: "version_add", link: "https://f.io/rg-b", request_id: newPress() };
    await ask("rg", add); refuse.calendar_post_events = 0;
    const again = await ask("rg", add);
    ok(letters("rg") === "AB" && again.body.already === true, "add a version whose history line was lost: sent again, still one Version B (" + letters("rg") + ", " + why(again) + ")");
  }

  /* 2. THE SAME PRESS TWICE AT THE SAME MOMENT: the second copy leaves before the first is done. */
  {
    const copies = async (name: string, id: string, body: Row, who: Who = "smm") => {
      const sent: [Row, Who] = [{ post_id: id, ...body, request_id: newPress() }, who];
      const [a, b] = await together(sent, sent);
      await calm();
      ok(a.body.ok === true && b.body.ok === true, name + ": two copies at the same moment both answer as done (" + why(a) + ", " + why(b) + ")");
    };
    trial("sa", { A: "smm smm smm" });
    await copies("add a version", "sa", { action: "version_add", link: "https://f.io/sa-b" });
    ok(letters("sa") === "AB" && lines("sa", "trial_version_add").length === 1, "one version came of it, and one history line (" + letters("sa") + ", " + lines("sa", "trial_version_add").length + ")");
    await copies("approve", "sa", { action: "answer", stage: "smm", kind: "approve", letter: "A" });
    ok(lines("sa", "trial_approve").length === 1, "one approve in the history (" + lines("sa", "trial_approve").length + ")");
    await copies("ask for a change", "sa", { action: "answer", stage: "kasper", kind: "change", letter: "A", part: "video", note: "Shorter" }, "admin");
    ok(partOf("sa", "A", "video").rev === 1 && lines("sa", "trial_change").length === 1, "one change, its number moved once (" + partOf("sa", "A", "video").rev + ")");
    await copies("drop a version", "sa", { action: "version_drop", letter: "B" });
    await copies("scrap the clip", "sa", { action: "card_scrap" });
    ok(lines("sa", "trial_off").length === 1, "one scrap in the history");
    post("sb");
    await copies("switch on", "sb", { action: "switch_set", enabled: true });
    ok(tables.trial_reel_cards.filter((r) => r.post_id === "sb").length === 1 && letters("sb") === "A", "one trial, one Version A (" + letters("sb") + ")");
    trial("sc", { A: "done done done", B: "done done done" }, { sw: { scheduled_at: T0 } });
    await copies("Start trial", "sc", { action: "trial_start" });
    await copies("begin a pick", "sc", { action: "swap_begin", direction: "pick", letter: "A", attempt_id: "sc-pick-0001" });
    await copies("pick the winner", "sc", { action: "winner_set", attempt_id: "sc-pick-0001" });
    ok(swOf("sc").swap_count === 1 && lines("sc", "trial_winner_set").length === 2, "the pick is written once: one winner, one Not chosen (" + swOf("sc").swap_count + ", " + lines("sc", "trial_winner_set").length + ")");
  }

  /* 3. TWO PEOPLE AT ONCE. */
  {
    trial("ta", { A: "smm smm smm" });
    const [a, b] = await together([{ post_id: "ta", action: "version_add", link: "https://f.io/ta-one" }, "smm"], [{ post_id: "ta", action: "version_add", link: "https://f.io/ta-two" }, "admin"]);
    ok(a.body.ok === true && b.body.ok === true && letters("ta") === "ABC" && ["B", "C"].map((l) => ver("ta", l).frame_url).sort().join() === "https://f.io/ta-one,https://f.io/ta-two",
      "two people add a version at the same moment: one is B, the other C, neither link is lost (" + why(a) + ", " + why(b) + ", " + letters("ta") + ")");

    // While the SMM approves the video, somebody approves the caption of the same version.
    trial("tb", { A: "smm smm smm", B: "smm smm smm" });
    const other = (change: () => void) => { meanwhile.table = "studio_trial_versions"; meanwhile.run = () => { change(); ver("tb", "B").updated_at = "2026-12-21T09:00:0" + (presses++ % 10) + ".000Z"; }; };
    other(() => Object.assign(partOf("tb", "B", "caption"), { smm_ok_at: T0 }));
    const video = await ask("tb", { action: "answer", stage: "smm", kind: "approve", letter: "B", part: "video", expected: { B: { video: 0 } } });
    ok(video.body.ok === true && !!partOf("tb", "B", "video").smm_ok_at && partOf("tb", "B", "caption").smm_ok_at === T0,
      "one approves the video while another approves the caption: both stand (" + why(video) + ")");
    // The same part: the later one saw something else, so it is refused and nothing of it is written.
    other(() => Object.assign(partOf("tb", "B", "thumbnail"), { change: { by: "smm", note: "Brighter", at: T0, needs_client: true }, rev: 1 }));
    const thumb = await ask("tb", { action: "answer", stage: "smm", kind: "approve", letter: "B", part: "thumbnail" });
    ok(thumb.status === 409 && thumb.body.error === "conflict" && !!partOf("tb", "B", "thumbnail").change && !partOf("tb", "B", "thumbnail").smm_ok_at,
      "one approves the thumbnail while another asks for a change on it: refused, and the change stands (" + why(thumb) + ")");
    // A new link came in while the version was dropped by somebody else: the drop stands, the link is not lost in silence.
    other(() => Object.assign(ver("tb", "B"), { status: "dropped" }));
    const link = await ask("tb", { action: "version_link_set", letter: "B", link: "https://f.io/tb-late" });
    ok(link.status >= 400 && ver("tb", "B").status === "dropped" && ver("tb", "B").frame_url === "https://f.io/tb-b", "a link pasted on a version somebody just dropped is refused, never half written (" + why(link) + ")");
    meanwhile.run = null;
    // Two editors say the same new cut is ready: one new round, and both are told it is done.
    trial("tc", { A: "done done done", B: "smm smm smm" });
    Object.assign(ver("tc", "B"), { status: "change asked", revision: 1 });
    Object.assign(partOf("tc", "B", "video"), { change: { by: "kasper", note: "Shorter", at: T0, needs_client: true }, rev: 1 });
    const cut: Row = { post_id: "tc", action: "version_new_cut", letter: "B", part: "video" };
    const [c1, c2] = await together([cut, "creative"], [cut, "smm"]);
    const c3 = await ask("tc", { ...cut }, "creative");
    ok([c1, c2, c3].every((r) => r.body.ok === true && word(r.body, "B", "video") === "For SMM Approval") && c3.body.already === true && partOf("tc", "B", "video").rev === 2 && ver("tc", "B").revision === 2 && lines("tc").length === 1,
      "New cut ready pressed by two at once, and once more later: one new round, nobody is refused (" + [c1, c2, c3].map(why).join(", ") + "; " + lines("tc").length + " line)");
  }

  /* 4. AN ANSWER NAMES WHAT IT WAS GIVEN ON (`expected`): the review bot, the client's page and Kasper's tab answer what they
     looked at, never what came in after. */
  {
    trial("ua", { A: "kasper kasper kasper", B: "kasper kasper kasper", C: "smm smm smm" });
    partOf("ua", "B", "video").rev = 4;
    const was = snap("ua");
    const kasper = (letter: string, expected: unknown, more: Row = {}) => ask("ua", { action: "answer", stage: "kasper", kind: "approve", letter, part: "video", expected, ...more }, "admin");
    const old = await kasper("B", { B: { video: 3 } });
    const none = await kasper("B", { B: { caption: 0 } });
    const gone = await kasper("B", { B: { video: 4 }, E: { video: 0 } });
    const all = await ask("ua", { action: "answer", stage: "kasper", kind: "approve_all", expected: { A: { video: 0, thumbnail: 0, caption: 0 } } }, "admin");
    const change = await ask("ua", { action: "answer", stage: "kasper", kind: "change", letter: "B", part: "video", note: "Shorter", expected: { B: { video: 3 } } }, "admin");
    ok([old, none, gone, all, change].every((r) => r.status === 409 && r.body.error === "conflict") && snap("ua") === was,
      "an answer given on an older cut, or that would also approve what the reader never saw, is refused and writes nothing (" + [old, none, gone, all, change].map(why).join(", ") + ")");
    const wrong = [await kasper("B", "4"), await kasper("B", { B: { video: "4" } }), await kasper("B", { B: { sound: 1 } }), await kasper("B", [1])];
    ok(wrong.every((r) => r.status === 400 && r.body.error === "expected_revision_invalid") && snap("ua") === was, "what is not a list of numbers is refused (" + wrong.map(why).join(", ") + ")");
    const right = await kasper("B", { B: { video: 4 } });
    ok(right.body.ok === true && !!partOf("ua", "B", "video").kasper_ok_at && !partOf("ua", "B", "caption").kasper_ok_at, "the numbers the reader saw: it lands, on that part only (" + why(right) + ")");
    const every = await ask("ua", { action: "answer", stage: "kasper", kind: "approve_all", expected: { A: { video: 0, thumbnail: 0, caption: 0 }, B: { thumbnail: 0, caption: 0 } } }, "admin");
    ok(every.body.ok === true && !!partOf("ua", "A", "caption").kasper_ok_at && !partOf("ua", "C", "video").kasper_ok_at, "Approve all with every number: all of them land, and nobody else's (" + why(every) + ")");
    trial("ub", { A: "client client client" });
    partOf("ub", "A", "video").rev = 2;
    const cli = await asClient("ub", { action: "answer", kind: "approve", letter: "A", part: "video", expected: { A: { video: 1 } } });
    const cliOk = await asClient("ub", { action: "answer", kind: "approve", letter: "A", part: "video", expected: { A: { video: 2 } } });
    ok(cli.status === 409 && cli.body.error === "version_moved" && cliOk.body.ok === true && !!partOf("ub", "A", "video").client_ok_at && word(cliOk.body, "A", "video") === "Approved",
      "the client's page reads an old cut as version_moved, and gets the whole card back when it lands (" + why(cli) + ", " + why(cliOk) + ")");
    // A part name this function does not know is not "the whole version".
    const typo = await ask("ua", { action: "answer", stage: "smm", kind: "approve", letter: "C", part: "captions" });
    ok(typo.status === 400 && typo.body.error === "part_invalid" && !partOf("ua", "C", "video").smm_ok_at, "an answer on a part that does not exist approves nothing (" + why(typo) + ")");
    trial("uc", { A: "smm smm smm" }, { sw: { rules: "v1" } });
    const v1 = await ask("uc", { action: "answer", stage: "smm", kind: "approve", letter: "A", expected: { A: { video: 0 } } });
    ok(v1.status === 400 && v1.body.error === "expected_revision_invalid", "a card on the old rules has no part numbers (" + why(v1) + ")");
  }

  /* 5. TRIAL ONLY SKIPS THE CLIENT (Sidney, 21 Dec 2026: "yes, skip the client"): SMM, Kasper, ready. */
  {
    trial("va", { A: "client client client", B: "kasper kasper kasper" });
    const before = await ask("va", { action: "read" });
    const on1 = await ask("va", { action: "feed_set", trial_only: true });
    ok(word(before.body, "A", "video") === "Client Approval" && on1.body.ok === true && on1.body.trial_only === true && word(on1.body, "A", "video") === "Approved" && word(on1.body, "A", "caption") === "Approved",
      "marked Trial only, Version A no longer waits on the client: it reads Approved at once, in the same answer (" + word(before.body, "A", "video") + " to " + word(on1.body, "A", "video") + ")");
    ok(ver("va", "A").status === "approved" && partOf("va", "A", "video").client_needed === false, "and its row says so, so the calendar, SyncLinear and the messages agree (" + ver("va", "A").status + ")");
    const cli = await asClient("va", { action: "read" });
    ok((cli.body.versions as Row[]).every((x) => x.ready === false), "the client's page asks for nothing on it");
    const kasperOk = await ask("va", { action: "answer", stage: "kasper", kind: "approve", letter: "B" }, "admin");
    ok(word(kasperOk.body, "B", "video") === "Approved", "Kasper's approve makes a version ready (" + word(kasperOk.body, "B", "video") + ")");
    const gate = await ask("va", { action: "schedule" });
    ok(gate.body.ok === true, "and the trial can be scheduled without the client (" + why(gate) + ")");
    await ask("va", { action: "unschedule" }); await calm();
    const off1 = await ask("va", { action: "feed_set", trial_only: false });
    ok(word(off1.body, "A", "video") === "Client Approval" && ver("va", "A").status === "waiting" && word(off1.body, "B", "video") === "Approved", "back to trial + feed: the card's own version asks the client again, the others do not ("
      + word(off1.body, "A", "video") + ", " + word(off1.body, "B", "video") + ")");
    // Somebody answers on Version A at that moment, and a write the database refuses.
    meanwhile.table = "studio_trial_versions"; meanwhile.run = () => { Object.assign(partOf("va", "A", "thumbnail"), { client_ok_at: T0 }); ver("va", "A").updated_at = "2026-12-21T10:00:00.000Z"; };
    const busy = await ask("va", { action: "feed_set", trial_only: true });
    ok(busy.body.ok === true && partOf("va", "A", "thumbnail").client_ok_at === T0 && partOf("va", "A", "video").client_needed === false, "marked Trial only while the client approves the thumbnail: both stand (" + why(busy) + ")");
    refuse.studio_trial_versions = 1;
    const failed = await ask("va", { action: "feed_set", trial_only: false });
    refuse.studio_trial_versions = 0;
    ok(failed.status === 500 && swOf("va").trial_only === true, "a version that could not be written leaves the card marked as it was (" + why(failed) + ")");
  }

  /* 5b. ASKED BY HAND, AND A POST WITH NO THUMBNAIL (Sidney, 30 Dec 2026): Trial only skips the client unless somebody picks
     the client's approval; N/A on the thumbnail is the card's own column, and nobody is asked about it. */
  {
    const pick = (id: string, letter: string, p: string, status: string) => ask(id, { action: "version_status_set", letter, part: p, status });
    const kinds = (body: Row, letter: string) => ((body.versions as Row[]) || []).find((x) => x.letter === letter) || {};
    trial("vb", { A: "kasper kasper kasper", B: "kasper kasper kasper" }, { sw: { trial_only: true } });
    const one = await pick("vb", "B", "video", "Client Approval");
    const page = await asClient("vb", { action: "read" });
    ok(one.body.ok === true && word(one.body, "B", "video") === "Client Approval" && JSON.stringify(kinds(page.body, "B").asked) === '["video"]' && kinds(page.body, "B").ready === true && kinds(page.body, "A").ready === false,
      "Trial only: the client is asked about the one version that was sent to them (" + word(one.body, "B", "video") + ", " + why(page) + ")");
    const yes = await asClient("vb", { action: "answer", kind: "approve", letter: "B", part: "video", expected: { B: { video: (kinds(page.body, "B").revs as Row)?.video } } });
    ok(yes.body.ok === true && !!partOf("vb", "B", "video").client_ok_at, "and their approval lands (" + why(yes) + ")");
    const all = await ask("vb", { action: "version_status_set", all: true, status: "Client Approval" });
    ok(all.body.ok === true && ["A", "B"].every((l) => word(all.body, l, "caption") === "Client Approval") && swOf("vb").trial_only === true, "Set all asks them about every version; the card stays Trial only (" + why(all) + ")");
    trial("vd", { A: "smm smm smm", B: "smm smm smm", C: "smm smm smm" }, { card: { thumbnail_url: null } });
    ver("vd", "B").thumbnail_url = null;
    const na = await pick("vd", "A", "thumbnail", "N/A");
    ok(na.body.ok === true && cardOf("vd").graphic_status === "N/A" && ["A", "B"].every((l) => JSON.stringify(kinds(na.body, l).unused) === '["thumbnail"]') && word(na.body, "C", "thumbnail") === "For SMM Approval",
      "N/A on the thumbnail: the card says it, the versions that show it follow, one with its own does not (" + why(na) + ", " + cardOf("vd").graphic_status + ")");
    const naB = await pick("vd", "B", "thumbnail", "N/A"), naV = await pick("vd", "A", "video", "N/A");
    ok(naB.status >= 400 && naV.status >= 400, "only for a thumbnail, on the version that owns it (" + why(naB) + ", " + why(naV) + ")");
    const twice = await pick("vd", "A", "thumbnail", "N/A");
    ok(twice.status === 200 && cardOf("vd").graphic_status === "N/A", "asked twice, done once (" + why(twice) + ")");
    const every = await ask("vd", { action: "version_status_set", all: true, status: "Approved" }); await calm();
    ok(every.body.ok === true && cardOf("vd").graphic_status === "N/A" && word(every.body, "B", "video") === "Approved", "Set all leaves N/A alone (" + why(every) + ", " + cardOf("vd").graphic_status + ")");
    const again = await pick("vd", "A", "thumbnail", "Kasper Approval"); await calm();
    ok(again.body.ok === true && !kinds(again.body, "A").unused && word(again.body, "A", "thumbnail") === "Kasper Approval" && cardOf("vd").graphic_status === "Kasper Approval",
      "another word: the thumbnail is used again (" + word(again.body, "A", "thumbnail") + ", " + cardOf("vd").graphic_status + ")");
    // The card's column could not be written after the version was: the same press again finishes it, both ways.
    trial("ve", { A: "done kasper done", B: "done done done" });
    for (const to of ["N/A", "Client Approval"]) {
      await calm(); refuse.calendar_posts = 1;
      const half = await pick("ve", "A", "thumbnail", to);
      refuse.calendar_posts = 0;
      const stuck = String(cardOf("ve").graphic_status), done = await pick("ve", "A", "thumbnail", to);
      ok(half.status >= 400 && stuck !== to && done.body.ok === true && cardOf("ve").graphic_status === to, to + ", saved on the version only: the same press again finishes the card (" + why(half) + ", " + stuck + " to " + cardOf("ve").graphic_status + ")");
    }
  }

  /* 6. ALFRED (Sidney, 21 Dec 2026): SMM, Alfred, Kasper, each version on its own, behind trial_alfred_review. Off until
     SyncMate's half is live, and then the bot reads what waits through "waiting" and answers with the numbers it got. */
  {
    trial("wa", { A: "smm smm smm", B: "smm smm smm" });
    const offAlfred = await ask("wa", { action: "waiting", stage: "alfred", client: "" }), offKasper = await ask("wa", { action: "waiting", stage: "kasper", client: "" });
    ok([offAlfred, offKasper].every((r) => r.status === 200 && r.body.on === false && JSON.stringify([r.body.waiting, r.body.trial_cards]) === "[[],[]]"),
      "waiting: off for Alfred and for Kasper until the switch is on, and nothing is listed (" + why(offAlfred) + ")");
    await ask("wa", { action: "answer", stage: "smm", kind: "approve", letter: "A" });
    const plainRead = await ask("wa", { action: "read" });
    ok(word(plainRead.body, "A", "video") === "Kasper Approval" && !("alfred" in plainRead.body), "with the switch off, the SMM's approve goes to Kasper as before (" + word(plainRead.body, "A", "video") + ")");
    flag("trial_alfred_review", { clients: [C] });
    const smm = await ask("wa", { action: "answer", stage: "smm", kind: "approve", letter: "B" });
    ok(smm.body.alfred === true && word(smm.body, "B", "video") === "Alfred Review" && word(smm.body, "A", "video") === "Kasper Approval",
      "on: the SMM's approve sends the version to Alfred; what was with Kasper already stays there (" + word(smm.body, "B", "video") + ", " + word(smm.body, "A", "video") + ")");
    const early = await ask("wa", { action: "answer", stage: "kasper", kind: "approve", letter: "B" }, "admin");
    ok(early.status === 400 && ["stage_order", "nothing_waiting"].includes(String(early.body.error)), "Kasper cannot answer it before Alfred has (" + why(early) + ")");
    const cli = await asClient("wa", { action: "read" });
    ok(!/alfred/i.test(JSON.stringify(cli.body)) && word(cli.body, "B", "video") === "Kasper Approval", "a client link never reads Alfred's name: Kasper Approval (" + word(cli.body, "B", "video") + ")");
    trial("wb", { A: "done done done", B: "kasper done done" }, { card: { status: "Kasper Approval" }, sw: { trial_only: true } });
    trial("wc", { A: "kasper kasper kasper" }, { card: { status: "Archived" } });
    trial("wd", { A: "kasper kasper kasper" }, { sw: { winner_letter: "A" } });
    trial("we", { A: "kasper kasper kasper", B: "done done done" }, { sw: { swap_record: { state: "pending", attempt_id: "we-pick-0001", direction: "pick" } } });
    trial("wf", { A: "kasper kasper kasper" }, { sw: { enabled: false } });
    const w = await ask("", { action: "waiting", stage: "alfred", client: "" });
    const mine = (r: { body: Row }) => ((r.body.waiting || []) as Row[]).filter((x) => x.client === C);
    const row = mine(w).find((x) => x.post_id === "wa") || {};
    ok(w.body.on === true && mine(w).length === 1 && row.letter === "B" && JSON.stringify(row.parts) === '["video","thumbnail","caption"]' && JSON.stringify(row.revs) === '{"video":0,"thumbnail":0,"caption":0}'
      && row.frame_url === "https://f.io/wa-b" && row.thumbnail_url === "https://e.example/waB.jpg" && row.caption === "Words B" && row.hook === "Fictional hook B" && row.card === "Fictional card wa" && row.trial_only === false && !!row.since,
      "waiting: one line for Version B, with its video, thumbnail, caption, hook, the waiting parts and their numbers (" + JSON.stringify(row).slice(0, 300) + ")");
    const running = (w.body.trial_cards || []) as string[];
    ok(["wa", "wb", "we"].every((id) => running.includes(id)) && !["wc", "wd", "wf", "uc"].some((id) => running.includes(id)),
      "trial_cards: every running trial card, also one where nothing waits; not one that is archived, won, switched off or on the old rules (" + running.filter((x) => x.startsWith("w")).join() + ")");
    const k = await ask("", { action: "waiting", stage: "kasper", client: "" });
    ok(mine(k).some((x) => x.post_id === "wa" && x.letter === "A") && mine(k).some((x) => x.post_id === "wb" && x.letter === "B" && JSON.stringify(x.parts) === '["video"]' && x.trial_only === true) && !mine(k).some((x) => x.post_id === "we"),
      "waiting for Kasper: his versions, only their waiting parts, never a card whose winner is being picked (" + mine(k).map((x) => String(x.post_id) + x.letter).join() + ")");
    const refused = [await ask("", { action: "waiting", stage: "client", client: "" }), await step({ client: C, action: "waiting", stage: "alfred" }, "client-none")];
    extraHeaders["x-syncview-client-token"] = "press-review-token";
    refused.push(await step({ client: C, action: "waiting", stage: "alfred" }, "client-token"));
    delete extraHeaders["x-syncview-client-token"];
    ok(refused[0].status === 400 && refused[0].body.error === "stage_invalid" && refused.slice(1).every((r) => r.status === 401 || r.status === 403), "waiting: only Alfred's and Kasper's lists, only for staff (" + refused.map(why).join(", ") + ")");
    // The bot's answer, as SyncMate's half sends it (higgsfield-mcp trialreview.mjs), with the numbers from the list.
    const say = (stage: string, kind: string, letter: string, revs: Row, more: Row = {}) => ask("wa", { action: "answer", stage, kind, letter, expected: { [letter]: revs }, request_id: newPress(), ...more });
    const seenOld = await say("alfred", "approve", "B", { video: 9, thumbnail: 0, caption: 0 });
    const alfredOk = await say("alfred", "approve", "B", row.revs as Row);
    ok(seenOld.status === 409 && seenOld.body.error === "conflict" && word(alfredOk.body, "B", "video") === "Kasper Approval" && word(alfredOk.body, "B", "caption") === "Kasper Approval",
      "Alfred's approve sends the version on to Kasper, and one given on an older cut is refused (" + why(seenOld) + ", " + word(alfredOk.body, "B", "video") + ")");
    const last = (lines("wa", "trial_approve").pop() || {}).payload as Row || {};
    ok(last.stage === "alfred" && last.letter === "B" && !last.kasper_skipped, "the history says it was Alfred's answer, and not one that skipped Kasper (" + JSON.stringify(last) + ")");
    await ask("wa", { action: "version_status_set", letter: "B", status: "For SMM Approval" });
    await ask("wa", { action: "answer", stage: "smm", kind: "approve", letter: "B" });
    const alfredNo = await say("alfred", "change", "B", { video: partOf("wa", "B", "video").rev }, { part: "video", note: "The hook is cut off" });
    ok(word(alfredNo.body, "B", "video") === "Tweaks Needed" && word(alfredNo.body, "B", "caption") === "Alfred Review" && (partOf("wa", "B", "video").change as Row || {}).by === "alfred",
      "Alfred's change goes on that part only, in his name (" + word(alfredNo.body, "B", "video") + ", " + word(alfredNo.body, "B", "caption") + ")");
    const cut = await ask("wa", { action: "version_new_cut", letter: "B", part: "video" });
    ok(word(cut.body, "B", "video") === "For SMM Approval" && word(cut.body, "A", "video") === "Kasper Approval", "a new cut goes back to the SMM; the other version stays where it was (" + word(cut.body, "B", "video") + ")");
    const anyway = await ask("wa", { action: "answer", stage: "smm", kind: "approve", letter: "B", skip_alfred: true });
    ok(["video", "thumbnail", "caption"].every((p) => word(anyway.body, "B", p) === "Kasper Approval"), "Send to Kasper anyway: past Alfred, also the parts that already waited on him (" + ["video", "thumbnail", "caption"].map((p) => word(anyway.body, "B", p)).join() + ")");
    const picked = await ask("wa", { action: "version_status_set", letter: "B", status: "Alfred Review" });
    ok(word(picked.body, "B", "video") === "Alfred Review", "Alfred Review can be picked on a version (" + why(picked) + ")");
    flag("trial_alfred_review", null);
    const offPick = await ask("wa", { action: "version_status_set", letter: "A", status: "Alfred Review" });
    const offBack = await ask("wa", { action: "read" });
    ok(offPick.status === 400 && offPick.body.error === "status_invalid" && word(offBack.body, "B", "video") === "Kasper Approval" && partOf("wa", "B", "video").alfred_wait === true,
      "off again: it cannot be picked, and what waited on Alfred waits on Kasper, never on a reviewer who no longer gets it (" + why(offPick) + ", " + word(offBack.body, "B", "video") + ")");
    const offKasperOk = await ask("wa", { action: "answer", stage: "kasper", kind: "approve", letter: "B" }, "admin");
    ok(offKasperOk.body.ok === true && word(offKasperOk.body, "B", "video") === "Approved" && partOf("wa", "B", "video").alfred_wait === false, "and Kasper can approve it (" + why(offKasperOk) + ", " + word(offKasperOk.body, "B", "video") + ")");
    // The bot decides nothing, on any card, while it cannot read its list: one stumble of the database is no reason to stop it.
    refuseRead.syncview_runtime_flags = 1;
    const stumble = await ask("", { action: "waiting", stage: "kasper", client: "" });
    refuseRead.syncview_runtime_flags = 9;
    const down = await ask("", { action: "waiting", stage: "kasper", client: "" });
    refuseRead.syncview_runtime_flags = 0;
    ok(stumble.status === 200 && stumble.body.on === false && down.status === 200 && down.body.on === false, "waiting: while the switch cannot be read it is what it was a moment ago, and the bot goes on (" + why(stumble) + ", " + why(down) + ")");
  }

  /* 7. SCRAP THE CLIP (Sidney, 21 Dec 2026: "go ahead"): the client's own link, or the team, all versions in one press. */
  {
    const NA = (id: string) => ["video_status", "graphic_status", "caption_status", "status"].every((k) => cardOf(id)[k] === "N/A");
    trial("xa", { A: "client client client", B: "kasper kasper kasper" }, { card: { video_status: "Client Approval", graphic_status: "Client Approval", caption_status: "Approved", status: "Client Approval", client_caption_approved_at: T0 } });
    tables.studio_trial_requests.push({ id: "req-xa", post_id: "xa", client: C, status: "queued" }, { id: "req-xa2", post_id: "xa", client: C, status: "working" });
    const cli = await asClient("xa", { action: "card_scrap", request_id: newPress() });
    await calm();
    ok(cli.body.ok === true && cli.body.scrapped === true && cli.body.enabled === false && NA("xa") && cardOf("xa").client_caption_approved_at === "" && swOf("xa").enabled === false,
      "the client scraps a trial card: every part reads N/A, old approvals go, the trial is off (" + why(cli) + ")");
    ok(cardOf("xa").updated_at !== T0, "the card says it changed, so every open page draws it");
    const said = lines("xa", "status_change").map((e) => (e.component || "card") + ":" + e.from_status + ">" + e.to_status + ":" + e.actor).sort();
    ok(said.length === 4 && said.every((s) => s.endsWith(">N/A:client:" + C)) && lines("xa", "trial_off").some((e) => (e.payload as Row).scrapped === true), "its history says who did it, part by part (" + said.join(" ") + ")");
    ok(tables.studio_trial_requests.map((r) => r.status).join() === "cancelled,working", "a trial the bot has not started on is taken off its list; one it is making is left to finish");
    const after = await asClient("xa", { action: "read" });
    ok(after.body.enabled === false && ver("xa", "B").status === "waiting", "the versions are kept as they were, on a card with no trial");
    trial("xb", { A: "smm smm smm" });
    const smm = await ask("xb", { action: "card_scrap" });
    const none = await ask("xb", { action: "card_scrap" });
    ok(smm.body.scrapped === true && NA("xb") && none.body.ok === true && none.body.scrapped === false && none.body.enabled === false, "the SMM can too; a card with no trial is the page's own to scrap (" + why(smm) + ", " + none.body.scrapped + ")");
    const editor = await ask("ta", { action: "card_scrap" }, "creative");
    ok(editor.status === 403 && swOf("ta").enabled === true, "an editor cannot (" + why(editor) + ")");
    // Scheduled, running or won: never.
    trial("xc", { A: "done done done", B: "done done done" }, { sw: { scheduled_at: T0 } });
    trial("xd", { A: "done done done", B: "done done done" }, { card: { caption_status: "Scheduled" } });
    trial("xe", { A: "done done done" }, { sw: { winner_letter: "A" } });
    trial("xf", { A: "done done done", B: "done done done" });
    ver("xf", "B").status = "on trial";
    trial("xg", { A: "done done done", B: "done done done" }, { sw: { swap_record: { state: "pending", attempt_id: "xg-pick-0001", direction: "pick" } } });
    const no: Awaited<ReturnType<typeof asClient>>[] = [];
    for (const id of ["xc", "xd", "xe", "xf", "xg"]) no.push(await asClient(id, { action: "card_scrap" }));
    ok(no.every((r) => r.status === 409) && no.slice(0, 4).every((r) => r.body.error === "card_scheduled") && no[4].body.error === "swap_in_progress" && ["xc", "xd", "xe", "xf", "xg"].every((id) => swOf(id).enabled === true && cardOf(id).video_status !== "N/A"),
      "a clip that is scheduled, running, won or being picked is never scrapped (" + no.map(why).join(", ") + ")");
    // The card could not be written, and a card somebody saves at the same moment.
    trial("xh", { A: "smm smm smm" });
    await calm();
    refuse.calendar_posts = 1;
    const failed = await asClient("xh", { action: "card_scrap" });
    refuse.calendar_posts = 0;
    ok(failed.status === 500 && swOf("xh").enabled === true && cardOf("xh").video_status === "For SMM Approval", "a card that cannot be written keeps its trial: never half scrapped (" + why(failed) + ")");
    await calm();
    meanwhile.table = "calendar_posts"; meanwhile.run = () => { Object.assign(cardOf("xh"), { caption: "New words", updated_at: "2026-12-21T11:00:00.000Z" }); };
    const busy = await asClient("xh", { action: "card_scrap" });
    ok(busy.body.scrapped === true && NA("xh") && cardOf("xh").caption === "New words", "somebody saves the caption at that moment: scrapped, and their words are kept (" + why(busy) + ")");
    trial("xi", { A: "smm smm smm" });
    await calm();
    meanwhile.table = "calendar_posts"; meanwhile.run = () => { Object.assign(cardOf("xi"), { video_status: "Posted", updated_at: "2026-12-21T11:00:00.000Z" }); };
    const posted = await asClient("xi", { action: "card_scrap" });
    ok(posted.status === 409 && posted.body.error === "card_scheduled" && swOf("xi").enabled === true && cardOf("xi").video_status === "Posted", "somebody posts it at that moment: not scrapped, and the trial is back on (" + why(posted) + ")");
  }

  /* 8. THE CLIENT'S OWN WORDS, AND PARTS THE CARD DOES NOT USE. */
  {
    trial("ya", { A: "done done client", B: "smm smm smm" }, { card: { caption: "Our words" } });
    partOf("ya", "A", "caption").approved_value = valueKey("caption", "Our words|");
    cardOf("ya").caption = "Their words";     // the page stored what they typed
    const plain = await asClient("ya", { action: "answer", kind: "approve", letter: "A", part: "caption" });
    ok(plain.status >= 400 && !partOf("ya", "A", "caption").client_ok_at, "an approve alone cannot carry an edited caption (" + why(plain) + ")");
    const wrong = await asClient("ya", { action: "answer", kind: "approve", letter: "A", part: "caption", edited_from: "Other words", edited_to: "Their words" });
    const half = await asClient("ya", { action: "answer", kind: "approve", letter: "A", part: "caption", edited_to: "Their words" });
    const asSmm = await ask("ya", { action: "answer", stage: "smm", kind: "approve", letter: "A", part: "caption", edited_from: "Our words", edited_to: "Their words" });
    ok(wrong.status === 409 && wrong.body.error === "value_changed" && half.body.error === "edited_invalid" && asSmm.body.error === "edited_invalid" && !partOf("ya", "A", "caption").client_ok_at,
      "words the team never sent, half of it, or anybody but the client: refused (" + [wrong, half, asSmm].map(why).join(", ") + ")");
    const id = newPress();
    const edited = await asClient("ya", { action: "answer", kind: "approve", letter: "A", part: "caption", edited_from: "Our words", edited_to: "Their words", expected: { A: { caption: 0 } }, request_id: id });
    const said = (lines("ya", "trial_approve").pop() || {}).payload as Row || {};
    ok(edited.body.ok === true && word(edited.body, "A", "caption") === "Approved" && partOf("ya", "A", "caption").rev === 1 && said.edited === true && said.part === "caption",
      "the client edits the caption and approves it in one press: approved, and the history says it was edited (" + why(edited) + ", " + word(edited.body, "A", "caption") + ")");
    const twiceEdited = await asClient("ya", { action: "answer", kind: "approve", letter: "A", part: "caption", edited_from: "Our words", edited_to: "Their words", request_id: id });
    ok(twiceEdited.body.already === true && partOf("ya", "A", "caption").rev === 1, "sent again: already done");

    // A card whose thumbnail is N/A: its trial never waits for one.
    post("yb", { graphic_status: "N/A", video_status: "Kasper Approval" });
    const on2 = await ask("yb", { action: "switch_set", enabled: true });
    const yb = await ask("yb", { action: "read" });
    ok(on2.body.ok === true && word(yb.body, "A", "thumbnail") === "Approved" && word(yb.body, "A", "video") === "Kasper Approval", "a card with its thumbnail at N/A goes on trial with that part done, not waiting on the SMM ("
      + word(yb.body, "A", "thumbnail") + ")");
    trial("yc", { A: "done done kasper", B: "done done kasper" }, { card: { caption_status: "N/A" } });
    await ask("yc", { action: "read" }); await calm();
    ok(cardOf("yc").caption_status === "N/A", "and a caption at N/A is never moved by the trial (" + cardOf("yc").caption_status + ")");
  }

  /* 9. SyncLinear asks for the card once a move of its work item has reached the versions (settle). */
  {
    const DID = "55555555-5555-4555-8555-555555555555";
    trial("za", { A: "smm done done", B: "done done done" }, { card: { video_deliverable_id: DID, video_status: "Tweaks Needed" } });
    Object.assign(partOf("za", "A", "video"), { change: { by: "smm", note: "Shorter", at: T0, needs_client: true }, rev: 1 }); ver("za", "A").status = "change asked";
    tables.deliverables.push({ id: DID, status: "tweak", updated_at: T0, file_url: "https://f.io/za-a" });
    await ask("za", { action: "read" }); await calm();     // seeds the placement
    tables.deliverable_events.push({ id: ++eventSeq, deliverable_id: DID, action: "status_change", from_status: "tweak", to_status: "smm_approval", actor: "Fixture Editor", payload: {} });
    Object.assign(tables.deliverables.find((d) => d.id === DID)!, { status: "smm_approval", updated_at: "2026-12-21T10:00:00.000Z" });
    const now1 = await ask("za", { action: "read", settle: true });
    ok(word(now1.body, "A", "video") === "For SMM Approval", "the editor hands the new cut over: the read that waits for it already says so (" + word(now1.body, "A", "video") + ")");
    ok(now1.body.video_deliverable_id === DID && "graphic_deliverable_id" in now1.body, "a staff answer names the card's work items");
    const list = await step({ client: C, post_id: "", action: "list" }, "smm"), cliList = await (async () => { extraHeaders["x-syncview-client-token"] = "press-review-token"; try { return await step({ client: C, post_id: "", action: "list" }, "client-token"); } finally { delete extraHeaders["x-syncview-client-token"]; } })();
    ok(((list.body.cards as Row).za as Row).video_deliverable_id === DID && !("video_deliverable_id" in ((cliList.body.cards as Row).za as Row)), "so does the list, and never to a client link");
  }

  /* 10. THE HISTORY SAYS WHOSE ANSWER IT WAS. Kasper works with an admin key, so the roster says it is him. */
  {
    trial("ka", { A: "kasper kasper kasper", B: "kasper kasper kasper" });
    extraHeaders["x-syncview-actor"] = "Fixture Reviewer";     // the roster's Kasper (trial_reels_kasper_members)
    await ask("ka", { action: "answer", stage: "kasper", kind: "approve", letter: "A" }, "admin");
    const his = (lines("ka", "trial_approve").pop() || {}).payload as Row || {};
    await ask("ka", { action: "version_status_set", letter: "B", part: "video", status: "Client Approval" }, "admin");
    const pick = (lines("ka", "trial_status").pop() || {}).payload as Row || {};
    extraHeaders["x-syncview-actor"] = "Fixture Owner";
    await ask("ka", { action: "version_status_set", letter: "B", part: "caption", status: "Client Approval" }, "admin");
    const owner = (lines("ka", "trial_status").pop() || {}).payload as Row || {};
    delete extraHeaders["x-syncview-actor"];
    ok(his.stage === "kasper" && his.by === "Fixture Reviewer" && !his.kasper_skipped && pick.by === "Fixture Reviewer" && !pick.kasper_skipped && owner.kasper_skipped === true && owner.by === "Fixture Owner",
      "Kasper's own answers and picks never read as going past him; another admin's do, with their name (" + JSON.stringify([his, pick, owner]).slice(0, 400) + ")");
  }

  /* 11. The old rules: a client link is asked for nothing on the versions that are not the card's. */
  {
    flag("trial_clients_review", { clients: ["fixtureclient"] });
    trial("la", { A: "client client client", B: "client client client" }, { sw: { rules: "v1" }, card: { video_status: "Client Approval" } });
    for (const l of ["A", "B"]) Object.assign(ver("la", l), { parts: null, smm_ok_at: T0, kasper_ok_at: T0 });
    const cli = await asClient("la", { action: "read" });
    ok((cli.body.versions as Row[]).map((x) => x.letter + ":" + x.ready).join() === "A:true,B:false", "a card on the old rules: the client answers the card's own version, not Version B (" + (cli.body.versions as Row[]).map((x) => x.letter + ":" + x.ready).join() + ")");
  }

  /* 12. A pick or a Clear that stopped half way. */
  {
    trial("ma", { A: "done done done", B: "done done done" });
    await ask("ma", { action: "trial_start" });
    await ask("ma", { action: "swap_begin", direction: "pick", letter: "B", attempt_id: "ma-pick-0001" });
    await ask("ma", { action: "winner_set", attempt_id: "ma-pick-0001" });
    await ask("ma", { action: "swap_begin", direction: "clear", attempt_id: "ma-clear-001" });
    const back = await ask("ma", { action: "swap_putback", attempt_id: "ma-clear-001" });
    const clear2 = await ask("ma", { action: "swap_begin", direction: "clear", attempt_id: "ma-clear-002" });
    ok(back.body.ok === true && clear2.body.ok === true && ((swOf("ma").swap_record as Row).before as Row).card_letter === "A", "Clear winner put back, then asked again: it runs, back to Version A (" + why(back) + ", " + why(clear2) + ")");
    const reuse = await ask("ma", { action: "swap_begin", direction: "clear", attempt_id: "ma-clear-001" });
    ok(reuse.status === 409, "an attempt that is over never starts again (" + why(reuse) + ")");
    // The function stopped after it wrote the versions: Finish does the rest, and counts nothing twice.
    const rec = swOf("ma").swap_record as Row;
    Object.assign(swOf("ma"), { winner_letter: null, card_letter: "A", swap_count: 2, swap_record: { ...rec, steps_done: ["versions"] } });
    for (const l of ["A", "B"]) Object.assign(ver("ma", l), { status: "waiting", parts: { video: part({ rev: 1 }), thumbnail: part({ rev: 1 }), caption: part({ rev: 1 }) } });
    const finish = await ask("ma", { action: "winner_undo", attempt_id: "ma-clear-002" });
    ok(finish.body.ok === true && (swOf("ma").swap_record as Row).state === "done" && swOf("ma").swap_count === 2 && partOf("ma", "A", "video").rev === 1, "Finish on a Clear whose versions were written: done, nothing written twice (" + why(finish) + ", " + swOf("ma").swap_count + ")");
  }

  /* 13. What an independent reading of these changes found (22 December 2026). */
  {
    const later = (id: string, letters: string, change: (l: string) => void) => {
      meanwhile.table = "studio_trial_versions";
      meanwhile.run = () => { for (const l of letters) { change(l); ver(id, l).updated_at = "2026-12-21T12:00:0" + (presses++ % 10) + ".000Z"; } };
    };
    const newLink = (id: string) => (l: string) => { Object.assign(ver(id, l), { frame_url: "https://f.io/" + id + "-new" }); (ver(id, l).parts as Record<string, Row>).video = part({ rev: Number(partOf(id, l, "video").rev) + 1 }); };
    const askedChange = (id: string, p = "video") => (l: string) => { ver(id, l).status = "change asked"; Object.assign(partOf(id, l, p), { change: { by: "smm", note: "Louder", at: T0, needs_client: true }, rev: Number(partOf(id, l, p).rev) + 1 }); };

    // Scrapping a whole clip takes the link's own token. The client's name alone reads and answers, as before.
    trial("na", { A: "client client client", B: "kasper kasper kasper" });
    const before = snap("na");
    const bare = await ask("na", { action: "card_scrap" }, "client-none");
    await calm();
    const bareRead = await ask("na", { action: "read" }, "client-none");
    ok(bare.status === 401 && bare.body.error === "credentials_required" && snap("na") === before && bareRead.body.ok === true && bareRead.body.enabled !== false,
      "a scrap with no key and no token is refused and changes nothing; that link still reads (" + why(bare) + ")");

    // A scrapped clip whose trial is switched on again starts over: nobody approved it.
    trial("nb", { A: "done done done", B: "kasper kasper kasper" }, { card: { video_status: "Approved", graphic_status: "Approved", caption_status: "Approved", status: "Approved" } });
    await ask("nb", { action: "card_scrap" });
    const again = await ask("nb", { action: "switch_set", enabled: true });
    const nb = await ask("nb", { action: "read" }), nbLink = await asClient("nb", { action: "read" });
    ok(again.body.ok === true && ["video", "thumbnail", "caption"].every((p) => word(nb.body, "A", p) === "In Progress" && !partOf("nb", "A", p).smm_ok_at && !partOf("nb", "A", p).kasper_ok_at && !partOf("nb", "A", p).client_ok_at)
      && ver("nb", "A").status === "waiting" && ver("nb", "B").status === "dropped" && (nbLink.body.versions as Row[]).every((x) => x.ready === false),
      "a scrapped clip put on trial again: Version A starts In Progress, with nobody's approval on it (" + ["video", "thumbnail", "caption"].map((p) => word(nb.body, "A", p)).join(", ") + ")");
    post("nc", { video_status: "N/A", graphic_status: "N/A", caption_status: "Approved" });
    await ask("nc", { action: "switch_set", enabled: true });
    const nc = await ask("nc", { action: "read" });
    ok(word(nc.body, "A", "video") === "In Progress" && word(nc.body, "A", "thumbnail") === "In Progress" && word(nc.body, "A", "caption") === "Approved", "a first trial on a card whose video reads N/A: the same ("
      + ["video", "thumbnail", "caption"].map((p) => word(nc.body, "A", p)).join(", ") + ")");

    // The client's "Not this one" is about the video they saw.
    trial("nd", { A: "client client client", B: "kasper kasper kasper" });
    later("nd", "A", newLink("nd"));
    const pass = await asClient("nd", { action: "answer", kind: "pass", letter: "A" });
    ok(pass.status === 409 && pass.body.error === "version_moved" && !ver("nd", "A").client_pass_at, "the client says Not this one while its video is replaced: refused, never put on a cut they did not see (" + why(pass) + ")");
    trial("ne", { A: "client client client", B: "kasper kasper kasper" });
    partOf("ne", "A", "video").rev = 2;
    const oldPass = await asClient("ne", { action: "answer", kind: "pass", letter: "A", expected: { A: { video: 1 } } });
    ok(oldPass.status === 409 && oldPass.body.error === "version_moved" && !ver("ne", "A").client_pass_at, "nor from a page that still shows an older cut (" + why(oldPass) + ")");
    later("ne", "A", () => Object.assign(partOf("ne", "A", "caption"), { client_ok_at: T0 }));
    const goodPass = await asClient("ne", { action: "answer", kind: "pass", letter: "A", expected: { A: { video: 2 } } });
    ok(goodPass.body.ok === true && !!ver("ne", "A").client_pass_at && partOf("ne", "A", "caption").client_ok_at === T0, "the same video, another part approved meanwhile: it lands, and the approval stands (" + why(goodPass) + ")");
    // Drop is about the version they saw too.
    trial("nf", { A: "smm smm smm", B: "smm smm smm", C: "smm smm smm" });
    later("nf", "B", newLink("nf"));
    const drop = await ask("nf", { action: "version_drop", letter: "B" });
    later("nf", "C", () => Object.assign(partOf("nf", "C", "caption"), { smm_ok_at: T0 }));
    const dropC = await ask("nf", { action: "version_drop", letter: "C" });
    ok(drop.status === 409 && ver("nf", "B").status === "waiting" && dropC.body.ok === true && ver("nf", "C").status === "dropped", "dropped while its new cut comes in: refused; while a part of it is approved: dropped (" + why(drop) + ", " + why(dropC) + ")");

    // One id, another press: never "already done".
    trial("nh", { A: "smm smm smm", B: "smm smm smm" });
    const id = newPress();
    const first: Row = { action: "answer", stage: "smm", kind: "approve", letter: "A", part: "video", expected: { A: { video: 0 } }, request_id: id };
    const others: Row[] = [{ ...first, letter: "B", expected: { B: { video: 0 } } }, { ...first, part: "caption", expected: { A: { caption: 0 } } }, { ...first, kind: "change", part: "thumbnail", note: "Brighter", expected: { A: { thumbnail: 0 } } },
      { action: "version_add", link: "https://f.io/nh-c", request_id: id }, { action: "version_add", link: "https://f.io/nh-d", request_id: id }, { action: "version_drop", letter: "D", request_id: id }];
    const landed = [await ask("nh", first)];
    for (const body of others) landed.push(await ask("nh", body));
    ok(landed.every((r) => r.body.ok === true && !r.body.already) && !!partOf("nh", "B", "video").smm_ok_at && !!partOf("nh", "A", "caption").smm_ok_at && !!partOf("nh", "A", "thumbnail").change
      && ver("nh", "C").frame_url === "https://f.io/nh-c" && ver("nh", "D").status === "dropped", "the same press id on seven different presses: each one lands (" + landed.map(why).join(", ") + ")");
    await calm();
    const same = snap("nh"), second = await ask("nh", { ...first, expected: { A: { video: 7 } } }), addTwice = await ask("nh", others[3]);
    await calm();
    ok(second.body.already === true && addTwice.body.already === true && snap("nh") === same, "and the very same press again is still done already, also with newer numbers (" + why(second) + ", " + why(addTwice) + ")");

    // Approve all and Set all: nothing they were pressed for is left out in silence.
    trial("ni", { A: "kasper kasper kasper", B: "kasper kasper kasper" });
    later("ni", "AB", askedChange("ni"));
    const allMoved = await ask("ni", { action: "answer", stage: "kasper", kind: "approve_all" }, "admin");
    trial("nj", { A: "kasper kasper kasper", B: "kasper kasper kasper" });
    later("nj", "B", askedChange("nj"));
    const oneMoved = await ask("nj", { action: "answer", stage: "kasper", kind: "approve_all" }, "admin");
    trial("nk", { A: "smm smm smm", B: "smm smm smm" });
    later("nk", "B", askedChange("nk", "thumbnail"));
    const whole = await ask("nk", { action: "answer", stage: "smm", kind: "approve", letter: "B" });
    trial("nl", { A: "smm smm smm", B: "smm smm smm" });
    later("nl", "AB", (l) => { ver("nl", l).status = "on trial"; });
    const setAll = await ask("nl", { action: "version_status_set", all: true, status: "Tweaks Needed" });
    ok([allMoved, oneMoved, whole, setAll].every((r) => r.status === 409 && r.body.error === "conflict") && ["A", "B"].every((l) => !partOf("ni", l, "caption").kasper_ok_at && !partOf("nj", l, "video").kasper_ok_at)
      && !partOf("nk", "B", "video").smm_ok_at, "approved while a change is asked on all of it, on one version, or on one part, or set on a trial somebody just started: refused, nothing half done (" + [allMoved, oneMoved, whole, setAll].map(why).join(", ") + ")");
    trial("nm", { A: "kasper kasper kasper", B: "kasper kasper kasper", C: "kasper kasper kasper" });
    later("nm", "AC", (l) => { if (l === "C") ver("nm", "C").status = "dropped"; else for (const p of ["video", "thumbnail", "caption"]) partOf("nm", "A", p).kasper_ok_at = T0; });
    const rest = await ask("nm", { action: "answer", stage: "kasper", kind: "approve_all" }, "admin");
    trial("nn", { A: "smm smm smm", B: "smm smm smm" });
    later("nn", "A", () => { for (const p of ["video", "thumbnail", "caption"]) partOf("nn", "A", p).smm_ok_at = T0; });
    const setRest = await ask("nn", { action: "version_status_set", all: true, status: "Kasper Approval" });
    ok(rest.body.ok === true && !!partOf("nm", "B", "video").kasper_ok_at && partOf("nm", "A", "video").kasper_ok_at === T0 && setRest.body.ok === true && !!partOf("nn", "B", "video").smm_ok_at && partOf("nn", "A", "video").smm_ok_at === T0,
      "what is so already, or was dropped, does not stand in the way of the rest (" + why(rest) + ", " + why(setRest) + ")");

    // The function stopped after a last step's history line: the same press again does what was left, before it says "already".
    const item = (n: number, status: string) => { const uuid = "13131313-0000-4000-8000-00000000000" + n; tables.deliverables.push({ id: uuid, status, file_url: null, updated_at: T0 }); return uuid; };
    const itemOf = (cardId: string) => tables.deliverables.find((d) => d.id === cardOf(cardId).video_deliverable_id)!;
    const stopped = (cardId: string, itemStatus: string) => {
      const rec = swOf(cardId).swap_record as Row | null;
      if (rec) swOf(cardId).swap_record = { ...rec, state: "pending", progress_at: "2026-12-21T12:00:00.000Z", steps_done: (rec.steps_done as string[]).filter((x) => x !== "reconciled") };
      Object.assign(itemOf(cardId), { status: itemStatus, updated_at: "2026-12-21T12:30:00.000Z" });
    };
    trial("no", { A: "done done done", B: "done done done" }, { card: { video_deliverable_id: item(1, "approved"), video_status: "Approved" } });
    await ask("no", { action: "trial_start" });
    await ask("no", { action: "swap_begin", direction: "pick", letter: "B", attempt_id: "no-pick-0001" });
    const pick: Row = { action: "winner_set", attempt_id: "no-pick-0001", request_id: newPress() };
    await ask("no", pick); await calm();
    stopped("no", "scheduled");
    const pickLines = lines("no", "trial_winner_set").length, pickAgain = await ask("no", pick);
    ok(pickAgain.body.already === true && (swOf("no").swap_record as Row).state === "done" && itemOf("no").status === "posted" && swOf("no").swap_count === 1 && lines("no", "trial_winner_set").length === pickLines,
      "a pick that stopped before its last step, sent again: the card is Posted and the pick is over, counted once (" + why(pickAgain) + ", " + (swOf("no").swap_record as Row).state + ", " + itemOf("no").status + ")");
    await ask("no", { action: "swap_begin", direction: "clear", attempt_id: "no-clear-001" });
    const clear: Row = { action: "winner_undo", attempt_id: "no-clear-001", request_id: newPress() };
    await ask("no", clear); await calm();
    stopped("no", "posted");
    const clearAgain = await ask("no", clear);
    ok(clearAgain.body.already === true && (swOf("no").swap_record as Row).state === "done" && itemOf("no").status === "smm_approval" && partOf("no", "B", "video").rev === 1, "the same for Clear winner (" + why(clearAgain) + ", " + itemOf("no").status + ")");
    trial("np", { A: "done done done", B: "smm smm smm" }, { card: { video_deliverable_id: item(2, "approved"), video_status: "Approved" } });
    await ask("np", { action: "swap_begin", direction: "drop", letter: "A", attempt_id: "np-drop-0001" });
    const dropCard: Row = { action: "swap_finish", attempt_id: "np-drop-0001", request_id: newPress() };
    await ask("np", dropCard); await calm();
    stopped("np", "approved");
    const dropAgain = await ask("np", dropCard);
    ok(dropAgain.body.already === true && (swOf("np").swap_record as Row).state === "done" && itemOf("np").status === "smm_approval" && swOf("np").card_letter === "B", "and for a dropped Version A (" + why(dropAgain) + ", " + itemOf("np").status + ")");
    trial("nq", { A: "done done done", B: "done done done" }, { card: { video_deliverable_id: item(3, "approved"), video_status: "Approved" } });
    await ask("nq", { action: "trial_start" }); await calm();
    const end: Row = { action: "trial_end", request_id: newPress() };
    await ask("nq", end); await calm();
    stopped("nq", "scheduled");
    const endAgain = await ask("nq", end);
    ok(endAgain.body.already === true && itemOf("nq").status === "approved", "and for End trial: the card leaves Scheduled (" + why(endAgain) + ", " + itemOf("nq").status + ")");
    meanwhile.run = null;
  }

  /* 7. WHERE THE CARD STANDS (22 Dec 2026): the caption, and a part without a work item, follow the versions by the same rules as
     a work item; a person's move stands or reaches its version, and is never put back seconds later. */
  {
    const NOW = () => new Date().toISOString();
    const wordOf = (id: string, c: string) => String(cardOf(id)[c + "_status"]);
    // A card save as the Calendar makes it: the column, its time and the card's own, and the history line, which comes after the answer (`late`).
    const save = (id: string, c: string, to: string, role = "smm", late = 0) => {
      const from = wordOf(id, c), at = NOW();
      Object.assign(cardOf(id), { [c + "_status"]: to, [c + "_status_at"]: at, updated_at: at });
      const said = () => tables.calendar_post_events.push({ id: ++eventSeq, client: C, post_id: id, ts: NOW(), actor: role === "client" ? "client" : "Fixture Person", role, action: "status_change", component: c, from_status: from, to_status: to, payload: {} });
      if (late) setTimeout(said, late); else said();
    };
    const work = (n: number, status: string) => { const uuid = "14141414-0000-4000-8000-0000000000" + String(n).padStart(2, "0"); tables.deliverables.push({ id: uuid, status, file_url: null, updated_at: T0 }); return uuid; };
    const itemOf = (id: string) => tables.deliverables.find((d) => d.id === cardOf(id).video_deliverable_id)!;
    const look = async (id: string) => { const r = await ask(id, { action: "read" }); await calm(); return r; };
    const on = (words: string) => { const [video_status, graphic_status, caption_status] = words.split(", "); return { video_status, graphic_status, caption_status, status: video_status }; };

    trial("p7a", { A: "done done client", B: "done done done" }, { card: on("Approved, Approved, Client Approval") });
    await look("p7a");
    save("p7a", "caption", "Approved", "client");
    await look("p7a"); await look("p7a");
    ok(!!partOf("p7a", "A", "caption").client_ok_at && wordOf("p7a", "caption") === "Approved" && lines("p7a", "trial_carried").length === 1, "the client's OK on the caption reaches the card's version and is not put back (" + wordOf("p7a", "caption") + ")");

    // A card with one version shows the card's own pills. On Trial only the client is skipped, but a person who picks their approval there means it.
    trial("p7a2", { A: "kasper kasper kasper" }, { sw: { trial_only: true }, card: on("Kasper Approval, Kasper Approval, Kasper Approval") });
    await look("p7a2");
    save("p7a2", "video", "Client Approval");
    await look("p7a2"); const handed = await look("p7a2");
    ok(word(handed.body, "A", "video") === "Client Approval" && partOf("p7a2", "A", "video").client_asked === true && wordOf("p7a2", "video") === "Client Approval" && word(handed.body, "A", "caption") === "Kasper Approval",
      "Trial only, the client's approval picked on the card's own pill: they are asked, and it is not put back (" + word(handed.body, "A", "video") + ", " + wordOf("p7a2", "video") + ")");

    // N/A is no approval (review of PR 349): a thumbnail task nobody looked at is never pushed to Approved once the N/A is taken off, however it was picked.
    for (const [n, id, pic, menu] of [[91, "p7n1", null, false], [92, "p7n2", "https://e.example/pic.jpg", false], [93, "p7n3", null, true], [94, "p7n4", "https://e.example/pic.jpg", true]] as [number, string, string | null, boolean][]) {
      const task = work(n, "in_progress"), item = () => tables.deliverables.find((d) => d.id === task)!;
      trial(id, { A: "smm smm done" }, { card: { ...on("For SMM Approval, In Progress, Approved"), thumbnail_url: pic, graphic_deliverable_id: task } });
      partOf(id, "A", "thumbnail").held = true;
      await look(id);
      if (menu) await ask(id, { action: "version_status_set", letter: "A", part: "thumbnail", status: "N/A" }); else save(id, "graphic", "N/A");
      await look(id);
      const won = await ask(id, { action: "version_status_set", letter: "A", part: "video", status: "Approved" }); await calm();
      const during = ver(id, "A").status;
      save(id, "graphic", "In Progress");
      await look(id); const after = await look(id);
      ok(won.body.ok === true && during === "approved" && word(after.body, "A", "thumbnail") === "In Progress" && item().status === "in_progress" && wordOf(id, "graphic") === "In Progress",
        "N/A" + (menu ? " from the version's menu" : " on the card's pill") + (pic ? ", with a picture" : "") + ", video approved, N/A off again: the thumbnail is In Progress, its task too (" + [during, word(after.body, "A", "thumbnail"), item().status, wordOf(id, "graphic")].join(", ") + ")");
    }

    trial("p7b", { A: "kasper done smm", B: "smm done smm" }, { card: on("For SMM Approval, Approved, For SMM Approval") });
    await look("p7b");
    save("p7b", "caption", "Kasper Approval");
    for (let i = 0; i < 3; i++) await look("p7b");
    ok(wordOf("p7b", "caption") === "Kasper Approval" && !partOf("p7b", "A", "caption").smm_ok_at, "a caption the SMM moved stays where they put it, and says nothing about one of several versions");
    await ask("p7b", { action: "version_status_set", letter: "A", part: "caption", status: "Kasper Approval" });
    await ask("p7b", { action: "version_status_set", letter: "B", part: "caption", status: "Tweaks Needed" }); await calm();
    ok(wordOf("p7b", "caption") === "Tweaks Needed" && cardOf("p7b").status === "Tweaks Needed" && lines("p7b", "trial_caption_follows").length > 0, "until a version's caption moves: then the card follows, its one status too (" + wordOf("p7b", "caption") + ", " + cardOf("p7b").status + ")");

    trial("p7c", { A: "done done client", B: "done done done" }, { card: on("Approved, Approved, Client Approval") });
    await look("p7c");
    save("p7c", "caption", "Approved", "client", 400);
    await look("p7c");
    ok(!!partOf("p7c", "A", "caption").client_ok_at && wordOf("p7c", "caption") === "Approved", "a look between a save and its history line waits for the line, and does not take the save for nobody's");

    trial("p7d", { A: "done smm done", B: "done smm done" }, { card: on("Approved, For SMM Approval, Approved") });
    await look("p7d");
    ver("p7d", "B").thumbnail_url = null;
    await ask("p7d", { action: "version_status_set", letter: "A", part: "thumbnail", status: "Approved" }); await calm();
    ok(wordOf("p7d", "graphic") === "Approved" && cardOf("p7d").status === "Approved", "a card without a thumbnail work item: its thumbnail word moves too (" + wordOf("p7d", "graphic") + ", " + cardOf("p7d").status + ")");
    Object.assign(cardOf("p7d"), { status: "Client Approval" });
    await look("p7d");
    ok(cardOf("p7d").status === "Approved", "a card whose one status fell behind its parts is put right");
    Object.assign(cardOf("p7d"), { status: "Archived" });
    await look("p7d");
    ok(cardOf("p7d").status === "Archived", "and an archived one stays archived");

    // Somebody saves another field of the card between our read and our write.
    trial("p7e", { A: "done done smm", B: "done done smm" }, { card: on("Approved, Approved, For SMM Approval") });
    await look("p7e");
    meanwhile.table = "calendar_posts"; meanwhile.run = () => Object.assign(cardOf("p7e"), { name: "Renamed meanwhile", updated_at: NOW() });
    await ask("p7e", { action: "version_status_set", all: true, status: "Kasper Approval" }); await calm();
    ok(wordOf("p7e", "caption") === "Kasper Approval" && cardOf("p7e").name === "Renamed meanwhile", "a save of the card at that moment is kept, and the word still lands");
    meanwhile.table = "calendar_posts"; meanwhile.run = () => save("p7e", "caption", "Tweaks Needed");
    await ask("p7e", { action: "version_status_set", all: true, status: "For SMM Approval" }); await calm();
    ok(wordOf("p7e", "caption") === "Tweaks Needed", "somebody who moves the caption itself at that moment wins (" + wordOf("p7e", "caption") + ")");

    trial("p7f", { A: "done done done", B: "done done done" }, { card: on("Approved, N/A, N/A") });
    await look("p7f");
    await ask("p7f", { action: "schedule" }); await calm();
    ok(wordOf("p7f", "video") === "Scheduled" && wordOf("p7f", "graphic") === "N/A" && wordOf("p7f", "caption") === "N/A", "a part marked N/A stays N/A");
    await ask("p7f", { action: "unschedule" }); await calm();
    ok(wordOf("p7f", "video") === "Approved" && cardOf("p7f").status === "Approved", "Unschedule: back to what the versions say");
    save("p7f", "video", "Scheduled"); await look("p7f"); await look("p7f");
    ok(wordOf("p7f", "video") === "Scheduled", "a Scheduled somebody set by hand stands");
    await ask("p7f", { action: "schedule" }); await ask("p7f", { action: "unschedule" }); await calm();
    ok(wordOf("p7f", "video") === "Approved", "and Unschedule takes that back too (" + wordOf("p7f", "video") + ")");

    // One version left: the card is that version. Posted by the clock (calendar_auto_posted_due) stays Posted.
    trial("p7g", { A: "done done done" }, { card: { ...on("Scheduled, Scheduled, Scheduled"), video_deliverable_id: work(1, "scheduled") } });
    await look("p7g");
    Object.assign(itemOf("p7g"), { status: "posted", updated_at: NOW() });
    tables.deliverable_events.push({ id: ++eventSeq, deliverable_id: itemOf("p7g").id, action: "status_change", from_status: "scheduled", to_status: "posted", actor: "Fixture Clock", payload: {} });
    Object.assign(cardOf("p7g"), { video_status: "Posted" });
    const pushedBefore = pushes.length;
    await look("p7g"); await look("p7g");
    ok(itemOf("p7g").status === "posted" && pushes.length === pushedBefore, "a Posted card with one version is never pulled back out of Posted");
    trial("p7h", { A: "smm done done" }, { card: { ...on("For SMM Approval, Approved, Approved"), video_deliverable_id: work(2, "smm_approval") } });
    await look("p7h");
    Object.assign(itemOf("p7h"), { status: "kasper_approval", updated_at: NOW() });
    tables.deliverable_events.push({ id: ++eventSeq, deliverable_id: itemOf("p7h").id, action: "status_change", from_status: "smm_approval", to_status: "kasper_approval", actor: "Fixture Person", payload: {} });
    await look("p7h"); await look("p7h");
    ok(itemOf("p7h").status === "kasper_approval" && !!partOf("p7h", "A", "video").smm_ok_at, "one version: a status moved in Production is that version's (" + itemOf("p7h").status + ")");

    // Whose change it is: the trial bot's own version, on a card with a trial request.
    tables.studio_trial_requests.push({ id: "req-p7", post_id: "p7i" });
    Deno.env.set("CLAUDE_TRIAL_BOT_CLIENTS", C);
    trial("p7i", { A: "done done done", B: "smm done done", C: "smm done done" }, { card: { ...on("For SMM Approval, Approved, Approved"), video_deliverable_id: work(3, "smm_approval") } });
    Object.assign(ver("p7i", "B"), { video: "7", hook: "Fictional hook" });
    await look("p7i");
    const asksBot = await ask("p7i", { action: "answer", stage: "smm", kind: "change", letter: "B", part: "video", note: "Calmer" }); await calm();
    const rowOf = (r: { body: Row }, l: string) => (r.body.versions as Row[]).find((x) => x.letter === l) as Row;
    ok(rowOf(asksBot, "B").bot_fixing === true && (rowOf(asksBot, "B").made_by as Row).bot === true && itemOf("p7i").status === "smm_approval", "a change on the bot's own version does not send the card's video to Tweaks Needed (" + itemOf("p7i").status + ")");
    const asksPerson = await ask("p7i", { action: "answer", stage: "smm", kind: "change", letter: "C", part: "video", note: "Shorter" }); await calm();
    ok(rowOf(asksPerson, "C").bot_fixing === undefined && (rowOf(asksPerson, "C").made_by as Row).bot === false && itemOf("p7i").status === "tweak", "a change on a version a person made does (" + itemOf("p7i").status + ")");
    const cliRow = rowOf(await asClient("p7i", { action: "read" }), "B");
    ok(cliRow.made_by === undefined && cliRow.changes === undefined && cliRow.bot_fixing === undefined && !!cliRow.part_words, "a client link never says who made a version or what the team asked on it");
    Deno.env.delete("CLAUDE_TRIAL_BOT_CLIENTS");

    // Version A dropped: Version C shows A's thumbnail and caption, and can still be answered.
    trial("p7j", { A: "smm smm smm", B: "smm smm smm", C: "smm smm smm" }, { card: on("For SMM Approval, For SMM Approval, For SMM Approval") });
    Object.assign(ver("p7j", "C"), { thumbnail_url: null, caption: null });
    await look("p7j");
    await ask("p7j", { action: "swap_begin", direction: "drop", letter: "A", attempt_id: "p7j-drop-0001" });
    await ask("p7j", { action: "swap_finish", attempt_id: "p7j-drop-0001" }); await calm();
    const allDone = await ask("p7j", { action: "version_status_set", all: true, status: "Approved" }); await calm();
    const sjWords = (allDone.body.versions as Row[]).filter((x) => x.letter !== "A").map((x) => Object.values(x.part_words as Row).join(" "));
    ok(sjWords.every((w) => w === "Approved Approved Approved") && wordOf("p7j", "caption") === "Approved", "after Version A is dropped the versions that showed its thumbnail or caption can still be approved (" + sjWords.join(", ") + ")");

    const partAll = await ask("p7j", { action: "version_status_set", all: true, part: "video", status: "Kasper Approval" });
    ok(partAll.status === 400 && partAll.body.error === "part_invalid" && partOf("p7j", "B", "video").smm_ok_at !== null, "Set all names no part: a press with both is refused, never guessed at");

    // Everybody approved Version A's thumbnail and caption, and Version B shows them: dropping A asks nobody again.
    trial("p7q", { A: "done done done", B: "done done done" }, { card: on("Approved, Approved, Approved") });
    Object.assign(ver("p7q", "B"), { thumbnail_url: null, caption: null, cta: null });
    ver("p7q", "B").parts = { video: (ver("p7q", "B").parts as Row).video };
    await look("p7q");
    await ask("p7q", { action: "swap_begin", direction: "drop", letter: "A", attempt_id: "p7q-drop-0001" });
    const afterA = rowOf(await ask("p7q", { action: "swap_finish", attempt_id: "p7q-drop-0001" }), "B"); await calm();
    const afterWords = Object.values(afterA.part_words as Row).join(", ");
    ok(afterWords === "Approved, Approved, Approved", "Version A dropped: Version B keeps the approvals of the thumbnail and caption it shows (" + afterWords + ")");

    // A scrapped clip goes on trial: it starts again, and so does its card.
    post("p7k", on("N/A, N/A, N/A"));
    await ask("p7k", { action: "switch_set", enabled: true }); await calm();
    await look("p7k");
    ok(["video", "graphic", "caption"].every((c) => wordOf("p7k", c) === "In Progress") && cardOf("p7k").status === "In Progress", "a scrapped clip that goes on trial starts at In Progress, card and version (" + wordOf("p7k", "video") + ")");

    // Trial reels switched on while the caption still waits for the account manager: it goes on waiting (Sidney, 23 Dec 2026).
    post("p7r", on("Approved, Approved, For SMM Approval"));
    await ask("p7r", { action: "switch_set", enabled: true }); await calm();
    await look("p7r"); await look("p7r");
    const unread = await asClient("p7r", { action: "read" });
    ok(wordOf("p7r", "caption") === "For SMM Approval" && wordOf("p7r", "video") === "Approved" && !partOf("p7r", "A", "caption").smm_ok_at && (unread.body.versions as Row[]).every((x) => x.ready === false),
      "trial on: a caption the account manager has not approved does not go to the client with the video (" + wordOf("p7r", "caption") + ")");
    await ask("p7r", { action: "version_status_set", letter: "A", part: "caption", status: "Client Approval" }); await calm();
    const read = await asClient("p7r", { action: "read" });
    ok(wordOf("p7r", "caption") === "Client Approval" && (read.body.versions as Row[]).some((x) => x.ready === true), "once they send it on, the client is asked (" + wordOf("p7r", "caption") + ")");
    // A trial from before that change, whose caption went along with the video: the client keeps it, and can answer it.
    trial("p7t", { A: "done done client", B: "smm smm smm" }, { card: on("Approved, Approved, Client Approval") });
    ver("p7t", "B").status = "dropped";
    Object.assign(partOf("p7t", "A", "caption"), { smm_ok_at: T0, smm_ok_by: "system: carried from the card's send", kasper_ok_at: null, kasper_skipped: true });
    await look("p7t"); await look("p7t");
    const theirs = async () => (((await asClient("p7t", { action: "read" })).body.versions || []) as Row[]).some((x) => x.ready === true);
    const kept = wordOf("p7t", "caption"), canAnswer = await theirs();
    await asClient("p7t", { action: "answer", kind: "approve", letter: "A", part: "caption" }); await calm();
    ok(kept === "Client Approval" && canAnswer && wordOf("p7t", "caption") === "Approved", "a trial from before: a caption already with the client stays there, and their OK lands (" + kept + ", " + wordOf("p7t", "caption") + ")");
    // Nor does one the client has already leave them when the trial is turned on after it.
    post("p7u", on("Approved, Approved, Client Approval"));
    await ask("p7u", { action: "switch_set", enabled: true }); await calm();
    await look("p7u"); await look("p7u");
    const still = await asClient("p7u", { action: "read" });
    ok(wordOf("p7u", "caption") === "Client Approval" && (still.body.versions as Row[]).some((x) => x.ready === true), "trial on while the client has the caption: it stays with them (" + wordOf("p7u", "caption") + ")");
    // A caption that is out already is left alone.
    post("p7s", on("Approved, Approved, Posted"));
    await ask("p7s", { action: "switch_set", enabled: true }); await calm();
    await look("p7s"); await look("p7s");
    ok(wordOf("p7s", "caption") === "Posted", "trial on: a Posted caption stays Posted (" + wordOf("p7s", "caption") + ")");

    // Archiving a trial card parks its tasks in Backlog, and restoring brings them back: no version hears of it (24 Dec 2026).
    const taskMove = (id: string, to: string, action: string, surface = "") => {
      const item = itemOf(id), from = item.status;
      Object.assign(item, { status: to, updated_at: NOW() });
      tables.deliverable_events.push({ id: ++eventSeq, deliverable_id: item.id, action, from_status: from, to_status: to, actor: "Fixture Person", payload: surface ? { surface } : {} });
    };
    const oneOnTrial = async (id: string, n: number) => {
      trial(id, { A: "kasper done done" }, { card: { ...on("Kasper Approval, Approved, Approved"), video_deliverable_id: work(n, "kasper_approval") } });
      await look(id);
    };
    const versionWord = async (id: string) => String((rowOf(await look(id), "A").part_words as Row).video);
    // As the database does it.
    await oneOnTrial("p7v", 5);
    Object.assign(cardOf("p7v"), { status: "Archived" }); taskMove("p7v", "backlog", "card_archived");
    const beforeParked = pushes.length;
    await look("p7v"); await look("p7v");
    ok(itemOf("p7v").status === "backlog" && pushes.length === beforeParked, "an archived trial card's task stays in Backlog (" + itemOf("p7v").status + ")");
    Object.assign(cardOf("p7v"), { status: "Kasper Approval" }); taskMove("p7v", "kasper_approval", "card_restored");
    await look("p7v"); await look("p7v");
    ok(itemOf("p7v").status === "kasper_approval" && await versionWord("p7v") === "Kasper Approval", "restored: the task and its version are where they were (" + itemOf("p7v").status + ")");
    // As an older page did it: parked as a status move from the Calendar, and brought back by the database or by that page.
    for (const [id, n, back, surface] of [["p7w", 6, "card_restored", ""], ["p7x", 7, "status_change", "calendar"]] as [string, number, string, string][]) {
      await oneOnTrial(id, n);
      Object.assign(cardOf(id), { status: "Archived" }); taskMove(id, "backlog", "status_change", "calendar");
      await look(id); await look(id);
      const parked = itemOf(id).status;
      Object.assign(cardOf(id), { status: "Kasper Approval" }); taskMove(id, "kasper_approval", back, surface);
      await look(id); await look(id);
      const word = await versionWord(id);
      ok(parked === "backlog" && itemOf(id).status === "kasper_approval" && word === "Kasper Approval" && !lines(id, "trial_carried").length, "archived from an older page, then restored (" + back + "): nothing goes back to In Progress (" + itemOf(id).status + ", " + word + ")");
    }
    // Archived at the moment of our look: the card was read before, its task after.
    await oneOnTrial("p7y", 8);
    atRead.of = "deliverables?select=id,status,updated_at,file_url&"; atRead.run = () => { Object.assign(cardOf("p7y"), { status: "Archived" }); taskMove("p7y", "backlog", "card_archived"); };
    await look("p7y"); await look("p7y");
    ok(atRead.run === null && itemOf("p7y").status === "backlog" && !pushes.some((p) => (p.body as Row).id === itemOf("p7y").id), "archived while it is being looked at: the task stays in Backlog (" + itemOf("p7y").status + ")");
    // In Progress set by a person in Production is still that person's move.
    await oneOnTrial("p7z", 9);
    taskMove("p7z", "in_progress", "status_change", "production");
    await look("p7z"); await look("p7z");
    ok(itemOf("p7z").status === "in_progress", "a person's own move back to In Progress still stands (" + itemOf("p7z").status + ")");

    // The second copy of a last step while the first is still at it: it waits, and does nothing twice.
    trial("p7l", { A: "done done done", B: "done done done" }, { card: { ...on("Approved, Approved, Approved"), video_deliverable_id: work(4, "approved") } });
    await ask("p7l", { action: "trial_start" });
    await ask("p7l", { action: "swap_begin", direction: "pick", letter: "B", attempt_id: "p7l-pick-0001" });
    const press: Row = { action: "winner_set", attempt_id: "p7l-pick-0001", request_id: newPress() };
    await ask("p7l", press); await calm();
    const done = swOf("p7l").swap_record as Row, posted = pushes.length;
    swOf("p7l").swap_record = { ...done, state: "pending", progress_at: NOW() };
    setTimeout(() => { swOf("p7l").swap_record = done; }, 500);
    const second = await ask("p7l", press); await calm();
    ok(second.body.already === true && (second.body.swap === null || second.body.swap === undefined || (second.body.swap as Row).state !== "pending") && pushes.length === posted, "a pick sent again while the first is still moving the card waits for it and moves nothing twice (" + why(second) + ")");

    // Start trial, then End at once: whatever was still placing the card, it does not stay at Scheduled.
    trial("p7m", { A: "done done done", B: "done done done" }, { card: on("Approved, Approved, Approved") });
    await ask("p7m", { action: "trial_start" });
    await ask("p7m", { action: "trial_end" }); await calm();
    ok(["video", "graphic", "caption"].every((c) => wordOf("p7m", c) === "Approved"), "End trial pressed right after Start: the card leaves Scheduled, every part (" + cardOf("p7m").status + ")");

    // A list that found everything in place does not look at those cards again until something of theirs changes.
    await ask("", { action: "list" }); await calm(); await ask("", { action: "list" }); await calm();
    const listed = async () => { asked.reads = []; asked.on = true; await ask("", { action: "list" }); await calm(); asked.on = false; return asked.reads.length; };
    const quiet = await listed();
    save("p7b", "caption", "Approved");
    const busy = await listed();
    ok(quiet <= 8 && busy > quiet && busy <= quiet + 24, "a list looks again only at the card that changed (" + quiet + " questions to the database, then " + busy + ")");
  }
  await calm();
}

console.log(`trial-reels-function-deno: ${passed} checks passed` + (failures.length ? `, ${failures.length} FAILED` : ""));
// Not db.shutdown(): it waits for connections the function keeps open for its next request, sometimes for good.
Deno.exit(failures.length ? 1 : 0);
