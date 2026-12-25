// Supabase Edge Function: workload-plan
//
// Staff-readable projection and Admin/SMM-only writer for internal Workload
// plan days. The versioned native/explicit-legacy snapshot and alias adapter
// keep historical storage keys intact. Only the workload_plan sidecar is
// written; current team authority is read and never changed here.

import {
  createClient,
  type SupabaseClient,
} from "npm:@supabase/supabase-js@2.49.8";
import {
  authorizeBrowserWrite,
  browserWriteAuthResponse,
  normalizeBrowserWriteClient,
  type BrowserWritePrincipal,
} from "../_shared/browser-write-auth.ts";
import {
  authorizeStaffKey,
  staffAuthFailureStatus,
  type StaffRoleKey,
} from "../_shared/staff-role-auth.ts";
import { projectNativeSnapshot, legacyPlanAliases, boardSnapshot } from "./native-snapshot.mjs";
import { withStaffPass } from "../_shared/staff-pass.ts";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  // Browsers may reuse a preflight answer for 2 hours (Chrome's cap) instead of re-asking every 5 s.
  "Access-Control-Max-Age": "7200",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-syncview-key, x-syncview-actor, x-syncview-role, x-syncview-source, x-syncview-client-token",
  "Cache-Control": "no-store",
};

const WORKLOAD_PLAN_READ_ROLES: readonly StaffRoleKey[] = [
  "admin",
  "smm",
  "creative",
];
const WORKLOAD_PLAN_WRITE_ROLES: readonly StaffRoleKey[] = [
  "admin",
  "smm",
];
const SAFE_ISSUE_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const LIST_PAGE_SIZE = 1000;
const MAX_LIST_PAGES = 50;
// How long `action:'list'` will wait for the enriched snapshot before answering
// from the bounded read instead. Deliberately well inside the compatibility
// client's 8s abort (WL_PLAN_READ_TIMEOUT_MS, index.html) so the direct read
// still has room to finish and reach the browser.
const LIST_ENRICH_BUDGET_MS = 3000;

type JsonMap = Record<string, unknown>;
type PlanRow = {
  issue_id: string;
  client: string;
  plan_date: string | null;
  updated_at: string;
};

class WorkloadPlanError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(code);
    this.name = "WorkloadPlanError";
    this.status = status;
    this.code = code;
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

function clean(value: unknown): string {
  return String(value == null ? "" : value).trim();
}

function isWorkloadPlanWriteRole(role: string): role is StaffRoleKey {
  return (WORKLOAD_PLAN_WRITE_ROLES as readonly string[]).includes(role);
}

function serviceClient(): SupabaseClient {
  const url = clean(Deno.env.get("SUPABASE_URL"));
  const key = clean(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  if (!url || !key) throw new WorkloadPlanError(503, "service_unavailable");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function requestBody(req: Request): Promise<JsonMap> {
  let parsed: unknown;
  try {
    parsed = await req.json();
  } catch (_error) {
    throw new WorkloadPlanError(400, "invalid_json");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new WorkloadPlanError(400, "invalid_body");
  }
  return parsed as JsonMap;
}

function parsePlanDate(value: unknown): string | null {
  if (value === null) return null;
  const date = clean(value);
  if (!ISO_DATE.test(date)) {
    throw new WorkloadPlanError(400, "invalid_plan_date");
  }
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new WorkloadPlanError(400, "invalid_plan_date");
  }
  return date;
}

function planRow(row: JsonMap): PlanRow {
  return {
    issue_id: clean(row.issue_id),
    client: clean(row.client),
    plan_date: row.plan_date == null ? null : clean(row.plan_date),
    updated_at: clean(row.updated_at),
  };
}

function requireListStaff(req: Request): StaffRoleKey {
  const key = clean(req.headers.get("x-syncview-key"));
  const auth = authorizeStaffKey(key, WORKLOAD_PLAN_READ_ROLES);
  if (!auth.ok || !auth.role) {
    throw new WorkloadPlanError(
      staffAuthFailureStatus(auth),
      auth.role ? "forbidden" : "unauthorized",
    );
  }
  return auth.role;
}

async function listPlans(db: SupabaseClient): Promise<PlanRow[]> {
  const plans: PlanRow[] = [];
  let afterIssueId = "";
  for (let page = 0; page < MAX_LIST_PAGES; page++) {
    let query = db
      .from("workload_plan")
      .select("issue_id,client,plan_date,updated_at")
      .not("plan_date", "is", null)
      .order("issue_id", { ascending: true })
      .limit(LIST_PAGE_SIZE);
    if (afterIssueId) query = query.gt("issue_id", afterIssueId);
    const { data, error } = await query;
    if (error) throw new WorkloadPlanError(500, "plan_list_failed");
    if (!Array.isArray(data)) throw new WorkloadPlanError(500, "plan_list_failed");
    plans.push(...data.map((row) => planRow(row as JsonMap)));
    if (data.length < LIST_PAGE_SIZE) return plans;
    const nextAfter = clean((data[data.length - 1] as JsonMap).issue_id);
    if (!nextAfter || nextAfter === afterIssueId) {
      throw new WorkloadPlanError(500, "plan_list_failed");
    }
    afterIssueId = nextAfter;
  }
  // Returning a partial list would make existing overrides appear to vanish.
  throw new WorkloadPlanError(503, "plan_list_limit");
}

async function nativeSnapshot(db: SupabaseClient): Promise<JsonMap> {
  const {data,error}=await db.rpc("workload_native_snapshot_v1");
  if (error) throw new WorkloadPlanError(503,"workload_snapshot_unavailable");
  try { return projectNativeSnapshot(data,normalizeBrowserWriteClient); }
  catch { throw new WorkloadPlanError(503,"workload_snapshot_incomplete"); }
}

/* The cached, slimmed snapshot (migrations/2026-09-23-workload-native-snapshot-cache.sql).
 * The SQL decides validity: it serves its prebuilt copy only while no committed
 * write to a source table postdates it, and rebuilds otherwise. A browser that
 * sends the version it holds gets `unchanged` and no body when nothing moved.
 * Before that migration is applied the RPC does not exist; that answers 501 so
 * the browser falls back to `native_snapshot`, never a blank board. */
async function nativeSnapshotCached(db: SupabaseClient, ifVersion: string, steps: Record<string, number> = {}): Promise<JsonMap> {
  const rpcStarted=Date.now();
  const {data,error}=await db.rpc("workload_native_snapshot_cached_v1",{p_if_version:ifVersion||null});
  steps.db_ms=Date.now()-rpcStarted;
  if (error) {
    if (error.code==="PGRST202") throw new WorkloadPlanError(501,"snapshot_cache_unavailable");
    throw new WorkloadPlanError(503,"workload_snapshot_unavailable");
  }
  if (data && data.unchanged===true) {
    if (!ifVersion || data.version!==ifVersion || data.contract!=="workload-native-snapshot-v2") {
      throw new WorkloadPlanError(503,"workload_snapshot_incomplete");
    }
    return {ok:true,unchanged:true,version:data.version,contract:data.contract};
  }
  if (!data || data.contract!=="workload-native-snapshot-v2") throw new WorkloadPlanError(503,"workload_snapshot_incomplete");
  const projectStarted=Date.now();
  // Validate the whole snapshot, then send only what the board draws.
  try { return boardSnapshot(projectNativeSnapshot(data,normalizeBrowserWriteClient)); }
  catch { throw new WorkloadPlanError(503,"workload_snapshot_incomplete"); }
  finally { steps.project_ms=Date.now()-projectStarted; }
}

/* Background rebuild (migrations/2026-09-23-workload-native-snapshot-warm.sql).
 * Called by a staff browser shortly after it saves, and on a short timer, so
 * the rebuild a change forces is paid here instead of by the next reader. It
 * returns no snapshot data: only whether it rebuilt ('fresh' / 'busy' mean
 * there was nothing to do, or another rebuild is already producing it). */
async function warmNativeSnapshot(db: SupabaseClient): Promise<JsonMap> {
  const {data,error}=await db.rpc("workload_native_snapshot_warm_v1");
  if (error) {
    if (error.code==="PGRST202") throw new WorkloadPlanError(501,"snapshot_cache_unavailable");
    throw new WorkloadPlanError(503,"workload_snapshot_unavailable");
  }
  if (!data || data.ok!==true || typeof data.rebuilt!=="boolean") throw new WorkloadPlanError(503,"workload_snapshot_incomplete");
  return {ok:true,rebuilt:data.rebuilt,reason:typeof data.reason==="string"?data.reason:""};
}

async function nativePlanTarget(db: SupabaseClient,issueId:string): Promise<JsonMap|null> {
  const {data,error}=await db.rpc("workload_native_plan_target_v1",{p_issue_id:issueId});
  if (error) throw new WorkloadPlanError(503,"workload_plan_target_unavailable");
  if (data===null) return null;
  if (!data || typeof data!=="object" || Array.isArray(data) || !clean(data.id)
      || !clean(data.client_slug) || typeof data.active!=="boolean") {
    throw new WorkloadPlanError(503,"workload_plan_target_incomplete");
  }
  return data as JsonMap;
}

async function requireWritableIssue(
  db: SupabaseClient,
  issueId: string,
  client: string,
): Promise<void> {
  const { data, error } = await db
    .from("workload_issues")
    .select("id,client_name,is_sub_issue,active,team_key")
    .eq("id", issueId)
    .maybeSingle();
  if (error) throw new WorkloadPlanError(500, "issue_lookup_failed");

  const target = data as JsonMap | null;
  if (target && ["VID","GRA"].includes(clean(target.team_key))) {
    const {data: flag,error: flagError}=await db.from("syncview_runtime_flags")
      .select("value").eq("key","prod_authority").maybeSingle();
    const team=target.team_key==="VID"?"video":"graphics";
    const value=flag && flag.value;
    if (flagError || !value || typeof value!=="object"
        || !["linear","syncview"].includes(value[team])) {
      throw new WorkloadPlanError(503,"workload_authority_unavailable");
    }
    if (value[team]!=="linear") throw new WorkloadPlanError(409,"native_issue_unavailable");
  }
  if (
    !target ||
    target.active !== true ||
    target.is_sub_issue !== true ||
    normalizeBrowserWriteClient(target.client_name) !== client
  ) {
    // Keep missing, inactive, parent, and cross-client targets indistinguishable.
    throw new WorkloadPlanError(409, "issue_not_writable");
  }
}

async function setPlan(
  db: SupabaseClient,
  principal: BrowserWritePrincipal,
  issueId: string,
  client: string,
  planDate: string | null,
): Promise<{ updated: number; plan: PlanRow | null }> {
  const now = new Date().toISOString();
  const { data, error } = await db
    .from("workload_plan")
    .upsert({
      issue_id: issueId,
      client,
      plan_date: planDate,
      updated_by: principal.actor,
      updated_at: now,
    }, { onConflict: "issue_id" })
    .select("issue_id,client,plan_date,updated_at");
  if (error) throw new WorkloadPlanError(500, "plan_write_failed");

  // F141 invariant: report rows actually returned by the write, never the
  // requested count or a literal success count.
  const updated = Array.isArray(data) ? data.length : 0;
  return {
    updated,
    plan: updated === 1 ? planRow(data[0] as JsonMap) : null,
  };
}

Deno.serve(withStaffPass(async (req: Request): Promise<Response> => {
  const started = Date.now();
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS });
  }
  if (req.method !== "POST") {
    return json({ ok: false, error: "method_not_allowed" }, 405);
  }

  let action = "invalid";
  let outcome = "error";
  let writeCount = 0;
  // Per-step timing for the snapshot actions (aggregate numbers only).
  const steps: Record<string, number> = {};

  try {
    const body = await requestBody(req);
    const requestedAction = clean(body.action).toLowerCase();
    if (!["list","set","native_snapshot","native_snapshot_v2","warm_snapshot"].includes(requestedAction)) {
      throw new WorkloadPlanError(400, "invalid_action");
    }
    action = requestedAction;

    if (action === "warm_snapshot") {
      requireListStaff(req);
      const warmed = await warmNativeSnapshot(serviceClient());
      outcome = warmed.rebuilt ? "rebuilt" : (clean(warmed.reason) || "fresh");
      return json(warmed);
    }

    if (action === "native_snapshot_v2") {
      requireListStaff(req);
      const ifVersion = clean(body.if_version);
      if (ifVersion && !/^[0-9a-f]{32}$/.test(ifVersion)) throw new WorkloadPlanError(400, "invalid_version");
      let mark = Date.now();
      const snapshot = await nativeSnapshotCached(serviceClient(), ifVersion, steps);
      steps.rpc_ms = Date.now() - mark;
      outcome = snapshot.unchanged === true ? "unchanged" : "ok";
      mark = Date.now();
      const text = JSON.stringify(snapshot);
      steps.serialize_ms = Date.now() - mark;
      steps.bytes = text.length;
      return new Response(text, { status: 200, headers: { ...CORS, "Content-Type": "application/json" } });
    }

    if (action === "native_snapshot") {
      requireListStaff(req);
      const snapshot = await nativeSnapshot(serviceClient());
      outcome = "ok";
      return json(snapshot);
    }

    /* THE COMPATIBILITY ACTION MUST NOT DEPEND ON SNAPSHOT VALIDATION.
     *
     * `list` is what an OLD or still-open browser bundle calls. Routing it
     * through nativeSnapshot() made an otherwise readable plan list fail 503 on
     * ANY of the validator's all-or-nothing refusals -- a count mismatch, a
     * duplicate row, a missing authority, one `linear_id` claimed twice. On a
     * cold load that browser then paints every pill at its raw deadline with
     * saved-day editing disabled.
     *
     * That is OPEN_REPAIRS 177 exactly, through a different door. Item 177
     * relaxed the ONE drift check that caused the live outage; it did not make
     * the other refusals survivable, and `list` runs through all of them.
     *
     * So the enriched answer is attempted and the bounded read is the floor.
     * The healthy path is byte-identical to before -- same aliases, same shape
     * -- and a validation failure now costs the aliases rather than the board.
     * `listPlans` is a paged direct read of `workload_plan` with no validator
     * in it, and it still refuses (503) if IT cannot complete, so a partial
     * list can never masquerade as a whole one.
     */
    if (action === "list") {
      requireListStaff(req);
      const db = serviceClient();
      /* Both reads start together, and the BOUNDED one is the answer unless the
       * enriched one arrives in time.
       *
       * A try/catch around the snapshot was not enough, and the reason is worth
       * keeping: the failure that matters is "unavailable", and its commonest
       * form is SLOW, not thrown. A `workload_native_snapshot_v1()` that hangs
       * on one of its joined relations never rejects, so a catch never fires --
       * and the compatibility client aborts at WL_PLAN_READ_TIMEOUT_MS (8s,
       * index.html), losing every saved day and disabling editing exactly as if
       * we had refused it. Racing a deadline covers both shapes with one
       * mechanism.
       *
       * The budget leaves the bounded read most of the client's window. Its
       * rejection is captured rather than left floating: an unawaited rejected
       * promise takes the isolate down, and the enriched path routinely leaves
       * one behind. */
      const bounded = listPlans(db).then(
        (plans) => ({ plans, error: null as unknown }),
        (error) => ({ plans: null, error }),
      );
      const enriched = nativeSnapshot(db).then(
        (snapshot) => snapshot,
        () => null,
      );
      let timer: ReturnType<typeof setTimeout> | undefined;
      const budget = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), LIST_ENRICH_BUDGET_MS);
      });
      let snapshot = await Promise.race([enriched, budget]);
      if (timer !== undefined) clearTimeout(timer);
      if (!snapshot) {
        /* The budget is spent, but that does NOT mean the fallback is the best
         * answer yet. If enrichment lands at 3.1s while the paged read is still
         * going at 5s, committing to the fallback here would strip the provider
         * aliases from a response we were about to be able to enrich -- and an
         * old bundle cannot match a native-keyed override without them, so real
         * saved work days would vanish under nothing worse than transient
         * latency. Race what is left: whichever finishes first is the answer,
         * and the deadline above still guarantees we never wait past it for
         * enrichment ALONE. */
        snapshot = await Promise.race([enriched, bounded.then(() => null)]);
      }
      if (snapshot) {
        outcome = "ok";
        return json({ok:true,complete:true,plans:legacyPlanAliases(snapshot)});
      }
      // Degraded, not refused: every stored work day, keyed as stored. A row
      // saved under a native id loses its provider alias here, so an old
      // browser may not find that one -- losing some plans is strictly better
      // than losing all of them plus the ability to edit any.
      const settled = await bounded;
      if (settled.error) throw settled.error;
      outcome = "ok_unaliased";
      return json({ok:true,complete:true,plans:settled.plans});
    }

    const client = normalizeBrowserWriteClient(body.client);
    if (!client) throw new WorkloadPlanError(400, "invalid_client");
    const issueId = clean(body.issue_id);
    if (!SAFE_ISSUE_ID.test(issueId)) {
      throw new WorkloadPlanError(400, "invalid_issue_id");
    }
    if (!Object.prototype.hasOwnProperty.call(body, "plan_date")) {
      throw new WorkloadPlanError(400, "invalid_plan_date");
    }
    const planDate = parsePlanDate(body.plan_date);

    const db = serviceClient();
    const principal = await authorizeBrowserWrite(
      db,
      req,
      client,
      "workload-plan",
    );
    if (
      principal.kind !== "staff" ||
      !isWorkloadPlanWriteRole(principal.role)
    ) {
      throw new WorkloadPlanError(403, "staff_required");
    }

    const nativeTarget=await nativePlanTarget(db,issueId);
    let result: {updated:number;plan:PlanRow|null};
    if (nativeTarget) {
      // The page sends the client's name. A renamed client keeps their id, so
      // the name spells something else: either one names the card's own client,
      // and the day is always stored under the id (a later rename keeps it).
      const owner=clean(nativeTarget.client_slug);
      const theirs=[owner,normalizeBrowserWriteClient(nativeTarget.client_name)];
      if (nativeTarget.active!==true || nativeTarget.is_sub_issue!==true
          || !theirs.includes(client)
          || !["linear","syncview"].includes(clean(nativeTarget.authority))
          || (nativeTarget.authority==="linear"
            && !theirs.includes(normalizeBrowserWriteClient(nativeTarget.provider_client_name)))) {
        throw new WorkloadPlanError(409,"issue_not_writable");
      }
      const {data,error}=await db.rpc("workload_native_plan_set_v1",{
        p_native_id:clean(nativeTarget.id),p_client_slug:owner,
        p_client:owner,p_plan_date:planDate,p_actor:principal.actor,
        p_provider_client_name:nativeTarget.provider_client_name || null,
      });
      if (error) throw new WorkloadPlanError(409,"native_plan_write_refused");
      if (!data || data.ok!==true || data.updated!==1 || !data.plan
          || data.plan.issue_id!==nativeTarget.id || data.plan.client!==owner
          || data.plan.plan_date!==planDate) {
        throw new WorkloadPlanError(409,"short_write");
      }
      // An older bundle sent the retained UUID. Echo its requested identity,
      // while SQL owns the exact canonical target and historical storage key.
      result={updated:data.updated,plan:{...planRow(data.plan),issue_id:issueId}};
    } else {
      // Explicit remaining legacy teams/provider-authority path. Failure to
      // read native ownership above never reaches this compatibility branch.
      await requireWritableIssue(db, issueId, client);
      result=await setPlan(db, principal, issueId, client, planDate);
    }
    writeCount = result.updated;
    if (result.updated !== 1 || !result.plan) {
      outcome = "short_write";
      return json({
        ok: false,
        error: "short_write",
        updated: result.updated,
      }, 409);
    }

    outcome = "ok";
    return json({
      ok: true,
      updated: result.updated,
      plan: result.plan,
    });
  } catch (error) {
    const browserAuth = browserWriteAuthResponse(error);
    if (browserAuth) {
      outcome = "denied";
      return json({
        ok: false,
        error: browserAuth.code,
      }, browserAuth.status);
    }
    if (error instanceof WorkloadPlanError) {
      outcome = error.status === 401 || error.status === 403 ? "denied" : "error";
      return json({ ok: false, error: error.code }, error.status);
    }
    return json({ ok: false, error: "request_failed" }, 500);
  } finally {
    // Aggregate-only operational metadata: never log client, issue, date, or
    // caller-supplied identity values.
    console.log(JSON.stringify({
      fn: "workload-plan",
      action,
      outcome,
      updated: writeCount,
      ms: Date.now() - started,
      region: Deno.env.get("SB_REGION") || "",
      ...steps,
    }));
  }
}));
