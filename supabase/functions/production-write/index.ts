import { captureRefusalContext, captureVerifiedPrincipal, reportGatewayRefusal } from "../_shared/write-refusal-diagnostics.mjs";
// Supabase Edge Function: production-write
//
// The single browser-callable write gateway for native Production mutations.
// It authenticates either a staff role key plus one exact active roster actor,
// or a client review token scoped to the target client. Caller-supplied role,
// member id, author text, and Linear identifiers never authorize a write.

/* MAX_ARTIFACT_URL_LENGTH was used by handleBatchAssetWrite since 9c2ae4fe and
   never imported: exported from policy.mjs, referenced here, declared nowhere.
   In Deno that is a ReferenceError, so the first folder write to get past the
   team check would have thrown. It never surfaced because the team check
   refused earlier -- the round-3 tester entity_scope_unavailable was standing
   in front of it, and with that fixed this would have been next.
   Found by test/gateway-no-undeclared-identifiers.js, once Codex made its
   allowlist stop trusting every sibling export rather than only the imported
   ones. The guard earned itself on its first run. */
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2.49.8";
import { projectBriefMedia } from "../_shared/native-brief-media.mjs";
import { linkCardsToCreatedDeliverables } from "./card-link.mjs";
import { cleanName as titleCleanName, renameTitle } from "../_shared/title-name-rule.mjs";
import {
  matchingRoleForKey,
  timingSafeEqual,
  type StaffRoleKey,
} from "../_shared/staff-role-auth.ts";
import {
  DELIVERABLE_STATUSES,
  assetTypeAllowed,
  assetProbeUrl,
  assetUrlType,
  attributionProjectIds,
  assigneeEligibility,
  batchAssetColumn,
  assigneeEligibilityPolicy,
  assigneeLaneFor,
  assigneeLanePolicy,
  nativeIntakePool,
  browserCredentialTestOverride,
  canonicalLinearUserId,
  eligibleAssigneeProjection,
  canonicalArtifactUrl,
  canonicalDescription,
  canonicalLabelIds,
  clean,
  clientCommentFrontDoorTargetAllowed,
  clientCommentTargetAllowed,
  clientFrontDoorDeleteWithoutVersion,
  clientOperationAllowed,
  clientScopeAllowed,
  commentAddFingerprint,
  commentLifecycleCapabilities,
  commentLifecycleAllowed,
  componentFillTitle,
  credentialMode,
  deterministicNativeId,
  INTAKE_NAME_MAX,
  intakeChildName,
  intakeChildTitle,
  intentFingerprint,
  legacyParityAllowed,
  lower,
  normalizeActor,
  normalizeCommentAction,
  normalizeCommentRound,
  normalizeOperation,
  normalizeTeam,
  overdueStatusBumpDate,
  overdueStatusBumpEnabled as overdueStatusBumpPolicyEnabled,
  parentIdsForTeam,
  parentOwnerTeamFor,
  planAppendIntakeItems,
  projectIdsForTeam,
  roleCompatible,
  isCanonicalActiveTestClient,
  serviceTestOverrideAllowed,
  signedAssetExpired,
  sourceTimestamp,
  staffAssetReadAllowed,
  staffOperationAllowed,
  staffReconcileAllowed,
  validDateOrNull,
  validRequestId,
  MAX_ARTIFACT_URL_LENGTH,
} from "./policy.mjs";
import {
  collectCompleteSelectedLabels,
  SelectedLabelPageError,
} from "./selected-label-pages.mjs";
import {
  deterministicLinearCreateId,
} from "../_shared/linear-create-id.mjs";
import { withStaffPass } from "../_shared/staff-pass.ts";
import { deliverableTakeBackRefusal } from "../_shared/client-take-back.mjs";

type JsonMap = Record<string, unknown>;
type Entity = "deliverable" | "batch";
type StaffMember = JsonMap & {
  id: string;
  name: string;
  role: string;
  team?: string | null;
  active: boolean;
};
type ClientRow = JsonMap & {
  slug: string;
  display_name: string;
  active: boolean;
  kind: string;
  linear_project_ids?: unknown;
  // A reviewed, SyncView-owned route for an already-native intake epoch. It is
  // intentionally distinct from Linear project IDs and never authorizes a
  // provider-era create.
  native_project_ids?: unknown;
};
type Principal = {
  kind: "staff" | "client" | "test" | "public";
  keyRole: StaffRoleKey | "client" | "test" | "public";
  actorName: string;
  actorKey: string;
  actorRole: string;
  memberId: string | null;
  memberTeam: string;
  clientSlug: string;
  client: ClientRow | null;
  testOnly: boolean;
};

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Max-Age": "7200",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": [
    "accept",
    "authorization",
    "apikey",
    "content-type",
    "x-syncview-key",
    "x-syncview-actor",
    "x-syncview-role",
    "x-syncview-client-token",
    "x-syncview-source",
  ].join(", "),
  "Cache-Control": "no-store",
};
const SURFACES = new Set(["production", "workload", "calendar", "sxr", "submission"]);
/* Teams whose canonical artifact this system knows how to project onto a card.
   The database is the authority (production_artifact_write), and it learned
   video on 2026-08-30; this Set exists so the two attachment guards below
   cannot drift apart from each other, which is how the graphics-only rule came
   to be written twice in the first place. */
const ARTIFACT_TEAMS = new Set(["graphics", "video"]);
const MAX_COMMENT_BODY = 20_000;
const MAX_INTAKE_ITEMS = 100;
/*
 * PUBLIC INTAKE (owner decision 2026-08-24). The Submit link is used by clients
 * and videographers, who are not staff and never will be, so `intake_create` on
 * the `submission` surface may be made without credentials. Nothing else on this
 * gateway becomes public: the allowance is checked for exactly one operation on
 * exactly one surface, and every other path still reaches `credentials_required`.
 *
 * Four controls make that safe enough to run, and all four are deliberate:
 *   1. A default-OFF runtime flag, so the capability can be withdrawn in one
 *      SQL statement without a deploy. Merging this changes nothing by itself.
 *   2. A LOWER item cap than an authenticated caller gets — a public submission
 *      is one person's shoot, not a season plan.
 *   3. A rate limit per client and overall, counted from a durable log rather
 *      than memory, because edge instances are not shared and an in-process
 *      counter would reset on every cold start.
 *   4. Server-marked ownership: rows arrive as `public-intake`, so anything
 *      submitted this way is identifiable and reversible in one query. The
 *      caller cannot dress a submission up as staff work.
 *
 * What this deliberately does NOT do is verify WHICH client the submitter
 * names. The owner chose one open link over per-client tokens; the client is
 * therefore caller-asserted, exactly as it already was on the legacy lane this
 * replaces. The rate limit is what bounds the blast radius of that choice.
 */
/*
 * WORK THAT HAS JUST BEEN CREATED HAS NOT BEEN STARTED.
 *
 * PR #1073 (2026-08-17) established this after an editor reported sub-issues
 * arriving already "In Progress" that he had never touched. It replaced
 * `'in_progress'` at four BROWSER call sites — and stopped there. Its own
 * comment said the gateway's matching default "is corrected in the gateway on
 * the next deploy"; three deploys later it had not been, and on 2026-08-24 a
 * second person reported the identical symptom: 30 rows born started, from a
 * browser tab holding pre-#1073 code (OPEN_REPAIRS item 35).
 *
 * A client-side default is a suggestion. This app is one 4.6 MB index.html that
 * people leave open for days, so "every UI path sends it explicitly" is only
 * true of UI paths that have been RELOADED. The invariant has to live where it
 * cannot be out of date.
 *
 * NORMALISE rather than refuse (owner decision 2026-08-24). A submission is
 * often someone's whole shoot; refusing it mid-flight to punish a stale tab
 * costs the person real work to fix something they cannot see. The write
 * succeeds with the correct status and the correction is COUNTED in the
 * response, so a stale client is visible rather than silently accommodated.
 *
 * The TEST drill is exempt: it creates started work deliberately, and its path
 * already demands a service-role override plus the canonical TEST client, so
 * the exemption is not reachable by an ordinary caller.
 */
const INTAKE_CREATED_STATUS = "todo";
const STARTED_STATUSES_AT_CREATE = new Set(["in_progress"]);

/*
 * Video work still on an editor's plate, for the auto-assign balancer only.
 *
 * Stated as what COUNTS rather than what does not, so a status added to the
 * vocabulary later is excluded until someone decides it is live work — the
 * safe direction for a list whose other form would silently start counting
 * anything new.
 *
 * `scheduled` and `posted` are past approval, `approved` is signed off, the
 * three approval columns are waiting on somebody else, and backlog/triage were
 * never started; terminal states speak for themselves. A row that bounces back
 * out of an approval column into `tweak` re-enters the count, which is right —
 * the editor owes that work again.
 *
 * The counting itself moved into `production_native_intake_open_load`, so this
 * list no longer filters a query here. It stays as the declared contract the
 * SQL must match: test/production-write-gateway.js compares the two and fails
 * on any drift between them.
 */
const INTAKE_LOAD_LIVE_STATUSES = Object.freeze(["todo", "in_progress", "tweak"]);
void INTAKE_LOAD_LIVE_STATUSES;

function intakeCreateStatus(
  raw: unknown,
  testOnly: boolean,
  counter: { normalized: number },
): string {
  const status = lower(raw || INTAKE_CREATED_STATUS);
  if (testOnly || !STARTED_STATUSES_AT_CREATE.has(status)) return status;
  counter.normalized += 1;
  return INTAKE_CREATED_STATUS;
}

const PUBLIC_INTAKE_FLAG = "public_intake_enabled";
const PUBLIC_INTAKE_SURFACE = "submission";
/*
 * 25 items meant TWELVE videos in the mode most shoots use, because
 * video+thumbnail sends two deliverables per video. That is not a real shoot
 * size: on 2026-08-26 a videographer with a normal week's filming was refused
 * eleven times in 45 minutes, and the number he hit was an anti-abuse ceiling
 * nobody had converted into videos. Raised to 50 on the owner's instruction
 * ("there is no limit... he should be able to do 16 sub-issues if he wants"),
 * which is 25 videos in video+thumbnail mode and 50 in a single-team one.
 *
 * Still HALF the authenticated cap, and the surrounding limits are unchanged:
 * a client is capped at PUBLIC_INTAKE_MAX_PER_CLIENT requests an hour and the
 * estate at PUBLIC_INTAKE_MAX_TOTAL, every row is stamped `public-intake`, and
 * the ledger row is written before the work. Worst case moves from 1,500 rows
 * an hour to 3,000, all of them reversible in one query.
 */
const MAX_PUBLIC_INTAKE_ITEMS = 50;
const PUBLIC_INTAKE_WINDOW_MINUTES = 60;
const PUBLIC_INTAKE_MAX_PER_CLIENT = 12;
const PUBLIC_INTAKE_MAX_TOTAL = 60;
const OVERDUE_STATUS_BUMP_FLAG = "write_ui_overdue_due_bump";
const ASSET_PROBE_TIMEOUT_MS = 8_000;
const MAX_ASSET_REDIRECTS = 3;
/* Enough rows to hold a whole post: the parent and every sub-issue. A post is
   tens of rows, not thousands -- the owner's largest measured 2026-09-05 is 33
   (one parent, 32 sub-issues) -- and an unbounded read here would scale with
   the client. The roster query is ORDERED, so a post that ever exceeded this
   truncates to the SAME rows from every seat: an incomplete answer that is at
   least a CONSISTENT one, rather than two panels disagreeing for a new reason. */
const POST_ROW_LOOKUP_LIMIT = 200;
/* Byte-identical to the character class the browser view applies to
   `raw_issue_parent_id` and the other Linear ids it derives
   (2026-08-23-attribution-slug-guard-widening.sql:92-94). The post key is read
   out of `linear_raw` in JS rather than queried as a column, so this guard is
   what keeps the two derivations from drifting; test/post-asset-resolution.js
   pins them against each other. */
const LINEAR_UUID_SHAPE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;
const ASSET_EVIDENCE_MAX_AGE_MS = 5 * 60 * 1_000;
const INTAKE_FILMING_PLAN_MISSING_MARKER =
  "[SyncView] FILMING PLAN MISSING - submission accepted; SMM follow-up required.";
const ASSET_SLOTS = Object.freeze([
  { key: "filming_plan", field: "filming_doc_url" },
  { key: "raw_footage", field: "footage_folder_url" },
  { key: "delivery_folder", field: "delivery_folder_url" },
  { key: "deliverable_file", field: "file_url" },
]);
const PRODUCTION_CREATE_FIELDS = new Set([
  "operation",
  "surface",
  "client_slug",
  "team",
  "parent_id",
  "title",
  "description",
  "status",
  "due_date",
  "assignee_id",
  "label_ids",
  "request_id",
  "idempotency_key",
  "source_edited_at",
  "test_override",
  "confirm",
]);

class GatewayError extends Error {
  status: number;
  code: string;
  detail?: JsonMap;

  constructor(status: number, code: string, detail?: JsonMap) {
    super(code);
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

function commentRoundOrRefuse(value: unknown): number | null {
  const round = normalizeCommentRound(value);
  if (round === undefined) throw new GatewayError(400, "invalid_comment_round");
  return round;
}

function json(body: JsonMap, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

function parseJson(value: unknown): JsonMap {
  if (!value) return {};
  if (typeof value === "object" && !Array.isArray(value)) return value as JsonMap;
  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as JsonMap : {};
  } catch (_error) {
    return {};
  }
}

function signedLinearUpload(value: string): boolean {
  try {
    const url = new URL(value);
    return [...url.searchParams.keys()].some(key =>
      /^(?:signature|sig|token|expires|x-goog-signature|x-goog-expires)$/i.test(key)
    );
  } catch (_error) {
    return false;
  }
}

function assetGuidance(state: string): string {
  if (state === "missing") {
    return "This card has no deliverable link. Add the finished work to the card's Thumbnail "
      + "link (or attach it in the Production tab) before requesting SMM approval.";
  }
  if (state === "invalid") {
    return "That link isn't supported. Use a Google Drive file or folder, a Frame.io link, "
      + "or a Dropbox file or folder — a Google Doc is a brief, not a deliverable.";
  }
  if (state === "expired") return "Replace the expired asset with a current canonical link.";
  if (state === "permission_denied") return "Share the asset with the review team or replace it with an accessible link.";
  return "The asset could not be verified. Retry the access check or attach a different link.";
}

async function boundedBodySample(response: Response, maxBytes = 8_192): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (size < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || !value.length) continue;
      const take = value.slice(0, Math.max(0, maxBytes - size));
      chunks.push(take);
      size += take.length;
      if (take.length < value.length || size >= maxBytes) break;
    }
  } finally {
    await reader.cancel().catch(() => null);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

// `assetProbeUrl` now lives in policy.mjs beside `assetUrlType`. The two must
// agree — every URL the former constructs has to pass the latter — and that
// property is only testable when both are exported from one module. They
// disagreed silently until 2026-08-05, when every Google Drive and Google Docs
// artifact turned out to be unprobeable.
function assetProbeRedirectAllowed(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch (_error) {
    return false;
  }
  const host = lower(url.hostname).replace(/\.$/, "");
  if (url.protocol !== "https:" || url.username || url.password) return false;
  if (assetUrlType(value) !== "invalid") return true;
  return host === "drive.usercontent.google.com"
    || host === "dl.dropboxusercontent.com"
    || host === "storage.googleapis.com"
    || host.endsWith(".googleusercontent.com");
}

async function boundedAssetFetch(rawUrl: string): Promise<{ response: Response; sample: string }> {
  if (assetUrlType(rawUrl) === "invalid") throw new Error("asset_redirect_invalid");
  let current = assetProbeUrl(rawUrl);
  for (let redirect = 0; redirect <= MAX_ASSET_REDIRECTS; redirect++) {
    if (!assetProbeRedirectAllowed(current)) throw new Error("asset_redirect_invalid");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ASSET_PROBE_TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetch(current, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: { accept: "*/*", range: "bytes=0-8191" },
      });
      if (response.status < 300 || response.status >= 400) {
        return {
          response,
          sample: response.ok ? await boundedBodySample(response) : "",
        };
      }
      const location = clean(response.headers.get("location"));
      await response.body?.cancel().catch(() => null);
      if (!location || redirect === MAX_ASSET_REDIRECTS) {
        throw new Error("asset_redirect_unverified");
      }
      const next = new URL(location, current).toString();
      if (!assetProbeRedirectAllowed(next)) throw new Error("asset_redirect_unapproved");
      current = next;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error("asset_redirect_unverified");
}

function providerEvidenceState(
  rawUrl: string,
  response: Response,
  sample: string,
): "available" | "permission_denied" | "unavailable" {
  if (!response.ok) return "unavailable";
  const disposition = lower(response.headers.get("content-disposition"));
  const contentType = lower(response.headers.get("content-type")).split(";")[0];
  if (disposition.includes("attachment")
      || /^(?:image|video|audio)\//.test(contentType)
      || /^(?:application\/(?:pdf|octet-stream|zip|vnd[.]))/.test(contentType)) {
    return "available";
  }
  if (contentType !== "text/html" && contentType !== "application/xhtml+xml") {
    return "unavailable";
  }
  const body = lower(sample);
  if (!body) return "unavailable";
  if (/accounts[.]google[.]com|servicelogin|request access|access denied|permission denied|not authorized|(?:sign|log)[ -]?in|type\s*=\s*["']password["']/i.test(body)) {
    return "permission_denied";
  }
  /*
   * A LIVE PROVIDER PAGE IS ENOUGH FOR THE GRAPHICS ARTIFACT (owner ruling
   * 2026-08-16). Frame.io never serves asset bytes at a share URL and a Drive
   * or Dropbox FOLDER has no single file to fetch, so the byte-level test
   * above can never pass for the two shapes the team actually delivers. The
   * old rule therefore refused real work: 1,972 of 2,009 active graphics
   * deliverables had no link that could satisfy it.
   *
   * What this accepts is bounded and stated plainly: the provider page is
   * live, on an allowlisted host, and is NOT a login or request-access wall —
   * that check runs first and still wins. What it does not prove is that a
   * finished asset sits inside. The reviewer opening the link sees that in a
   * second, and that is the trade the owner made deliberately.
   *
   * Everything off the allowlist still fails closed here, so a random HTML
   * page can never masquerade as an artifact.
   */
  // `assetUrlType` is the allowlist: it already rejects a non-HTTPS URL, an
  // unlisted host, an embedded credential and a credential-bearing query, so
  // anything it types is one of our own providers.
  if (assetUrlType(rawUrl) !== "invalid") return "available";
  // A branded landing page from anywhere else does not prove the requested
  // resource exists or is reviewable; all other HTML fails closed.
  return "unavailable";
}

async function probeAssetUrl(
  slot: string,
  value: unknown,
  held?: JsonMap | null,
  linksFirst = false,
): Promise<JsonMap> {
  const raw = clean(value);
  const checkedAt = new Date().toISOString();
  if (!raw) {
    return { slot, state: "missing", url_type: null, checked_at: checkedAt, guidance: assetGuidance("missing") };
  }
  const urlType = assetUrlType(raw);
  if (urlType === "invalid"
      || (urlType !== "linear_upload" && !assetTypeAllowed(slot, raw))
      || (urlType === "linear_upload" && slot !== "deliverable_file")) {
    return { slot, state: "invalid", url_type: urlType, checked_at: checkedAt, guidance: assetGuidance("invalid") };
  }
  if (signedAssetExpired(raw)) {
    return { slot, state: "expired", url_type: urlType, checked_at: checkedAt, guidance: assetGuidance("expired") };
  }
  // Unsigned Linear uploads are private and require a Linear bearer token.
  // They remain historical rescue candidates, never browser-resolvable proof.
  if (urlType === "linear_upload" && !signedLinearUpload(raw)) {
    return {
      slot,
      state: "permission_denied",
      url_type: urlType,
      checked_at: checkedAt,
      guidance: assetGuidance("permission_denied"),
    };
  }
  /*
   * A VERDICT THIS GATEWAY ALREADY HOLDS FOR THIS EXACT URL (2026-09-05).
   *
   * Every read used to probe every slot live -- up to ASSET_PROBE_TIMEOUT_MS
   * per URL, redirects included -- so opening a sub-issue seconds after its
   * parent paid four provider round trips to learn what the parent's read had
   * just recorded. Owner: "99% of the time the asset links are not gonna
   * change ... it's weird to always have to wait for the asset to load."
   *
   * The caller looks the ledger up by (slot, url_sha256) and passes a fresh
   * row here. The checks ABOVE still run first, because they are the ones that
   * depend on the clock (a signed URL that was live at the recorded probe may
   * have expired since) or on the slot (one URL can be a valid folder for one
   * slot and invalid for another). Only the part that needed the network is
   * reused. `checked_at` is the ORIGINAL probe's, deliberately: stamping it
   * forward under a new clock would let one verdict live forever, and the
   * approval gate re-probes on its own regardless (assertGraphicsApprovalArtifact).
   */
  if (held) {
    const heldState = clean(held.state);
    const heldStatus = held.http_status == null ? NaN : Number(held.http_status);
    const heldCode = clean(held.result_code);
    const failurePrefix = `asset_${heldState}_`;
    return {
      slot,
      state: heldState,
      url_type: urlType,
      checked_at: clean(held.checked_at),
      ...(Number.isInteger(heldStatus) && heldStatus >= 100 && heldStatus <= 599 ? { http_status: heldStatus } : {}),
      ...(heldCode.startsWith(failurePrefix) ? { failure: heldCode.slice(failurePrefix.length) } : {}),
      guidance: heldState === "available" ? null : assetGuidance(heldState),
      reused: true,
    };
  }
  // Nobody has looked at this link lately and the page wants the links now: say so. It asks again for the verdict.
  if (linksFirst) return { slot, state: "checking", url_type: urlType, checked_at: null, guidance: null };
  try {
    const { response, sample } = await boundedAssetFetch(raw);
    const state = response.status === 401 || response.status === 403
      ? "permission_denied"
      : response.status === 404 || response.status === 410
        ? "expired"
        : providerEvidenceState(raw, response, sample);
    return {
      slot,
      state,
      url_type: urlType,
      checked_at: checkedAt,
      http_status: response.status,
      guidance: state === "available" ? null : assetGuidance(state),
    };
  } catch (error) {
    /*
     * WHY THE PROBE THREW, from a fixed vocabulary.
     *
     * Everything that throws in `boundedAssetFetch` landed here as an
     * indistinguishable `unavailable` with no `http_status`. On 2026-08-05 that
     * was the whole diagnosis: the deployed probe refused an artifact that the
     * same committed logic resolves from a developer network, and the record
     * could not say whether the redirect chain was refused, the request timed
     * out, or the host was unreachable — three different fixes.
     *
     * `unavailable` with a status means the fetch completed and the content was
     * not media. `unavailable` WITHOUT one means one of these. Public-safe: a
     * fixed word, never the error text, which can carry a URL.
     */
    return {
      slot,
      state: "unavailable",
      url_type: urlType,
      checked_at: checkedAt,
      failure: assetProbeFailure(error),
      guidance: assetGuidance("unavailable"),
    };
  }
}

const ASSET_PROBE_FAILURES = new Set([
  "redirect_invalid",
  "redirect_unapproved",
  "redirect_unverified",
  "timeout",
  "network_error",
]);

function assetProbeFailure(error: unknown): string {
  const name = clean((error as { name?: string })?.name);
  if (name === "AbortError" || name === "TimeoutError") return "timeout";
  const message = clean((error as { message?: string })?.message);
  const mapped = message.startsWith("asset_")
    ? message.slice("asset_".length)
    : "";
  return ASSET_PROBE_FAILURES.has(mapped) ? mapped : "network_error";
}

async function sha256Hex(value: string): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
  );
  return [...digest].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

async function recordAssetEvidence(
  supabase: SupabaseClient,
  deliverableId: string,
  slot: string,
  value: unknown,
  evidence: JsonMap,
): Promise<JsonMap> {
  const checkedAt = clean(evidence.checked_at);
  const state = clean(evidence.state);
  const urlHash = await sha256Hex(clean(value));
  const httpStatus = Number(evidence.http_status);
  const row = {
    deliverable_id: deliverableId,
    slot,
    url_sha256: urlHash,
    state,
    http_status: Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599
      ? httpStatus
      : null,
    // `asset_<state>`, plus the probe's failure word when it threw. The column
    // is constrained to ^[a-z][a-z0-9_]{1,63}$; every value here is a fixed
    // vocabulary term, so the composite always satisfies it.
    result_code: ASSET_PROBE_FAILURES.has(clean(evidence.failure))
      ? `asset_${state}_${clean(evidence.failure)}`
      : `asset_${state}`,
    checked_at: checkedAt,
    checker: "production-write",
    updated_at: new Date().toISOString(),
  };
  const { data, error } = await supabase.from("production_asset_access_checks")
    .upsert(row, { onConflict: "deliverable_id,slot,url_sha256" })
    .select("deliverable_id,slot,url_sha256,state,http_status,result_code,checked_at,checker")
    .maybeSingle();
  if (error || !data) throw new GatewayError(503, "asset_evidence_unavailable");
  return data as JsonMap;
}

/*
 * States a recorded probe may stand in for. `missing` and `invalid` are decided
 * before the network and never reach the lookup. `unavailable` is reusable only
 * WITH an http_status: one without is a probe that threw (timeout, network,
 * redirect refusal), which is the transient case and the one a re-ask exists
 * for.
 */
const REUSABLE_ASSET_STATES = new Set(["available", "permission_denied", "expired", "unavailable"]);

async function heldAssetEvidence(
  supabase: SupabaseClient,
  slot: string,
  value: unknown,
): Promise<JsonMap | null> {
  const raw = clean(value);
  if (!raw) return null;
  const urlHash = await sha256Hex(raw);
  /*
   * Any deliverable's row will do. The probe is an unauthenticated fetch of
   * the URL itself, so its verdict does not depend on which row names it, and
   * a post's parent and every sub-issue name the same two folders -- which is
   * exactly the sequence a person opens them in. Newest first, because the
   * ledger is keyed per deliverable and several rows can hold the same URL.
   *
   * Fails OPEN to a live probe, on purpose: an unreadable ledger costs one
   * network round trip, never a wrong answer, and recordAssetEvidence still
   * fails closed on the write that follows.
   */
  const { data, error } = await supabase.from("production_asset_access_checks")
    .select("state,http_status,result_code,checked_at,checker,url_sha256")
    .eq("slot", slot)
    .eq("url_sha256", urlHash)
    .eq("checker", "production-write")
    .order("checked_at", { ascending: false })
    .limit(1);
  if (error || !Array.isArray(data) || !data.length) return null;
  const row = data[0] as JsonMap;
  const state = clean(row.state);
  if (!REUSABLE_ASSET_STATES.has(state)) return null;
  if (clean(row.url_sha256) !== urlHash) return null;
  // `Number(null)` is 0, which isInteger accepts: the null has to be named.
  const httpStatus = row.http_status == null ? NaN : Number(row.http_status);
  if (state === "unavailable" && !(Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599)) {
    return null;
  }
  const checkedAt = Date.parse(clean(row.checked_at));
  if (!Number.isFinite(checkedAt)
      || Date.now() - checkedAt > ASSET_EVIDENCE_MAX_AGE_MS
      || checkedAt > Date.now() + 30_000) {
    return null;
  }
  return row;
}

async function requireFreshAssetEvidence(
  supabase: SupabaseClient,
  deliverableId: string,
  slot: string,
  value: unknown,
): Promise<JsonMap> {
  const urlHash = await sha256Hex(clean(value));
  const { data, error } = await supabase.from("production_asset_access_checks")
    .select("deliverable_id,slot,url_sha256,state,http_status,result_code,checked_at,checker")
    .eq("deliverable_id", deliverableId)
    .eq("slot", slot)
    .eq("url_sha256", urlHash)
    .maybeSingle();
  if (error || !data) throw new GatewayError(503, "asset_evidence_unavailable");
  const row = data as JsonMap;
  const checkedAt = Date.parse(clean(row.checked_at));
  if (clean(row.state) !== "available"
      || clean(row.checker) !== "production-write"
      || clean(row.url_sha256) !== urlHash
      || !Number.isFinite(checkedAt)
      || Date.now() - checkedAt > ASSET_EVIDENCE_MAX_AGE_MS
      || checkedAt > Date.now() + 30_000) {
    throw new GatewayError(409, "artifact_not_resolvable", {
      asset_state: clean(row.state) || "unavailable",
      checked_at: clean(row.checked_at) || null,
      guidance: assetGuidance(clean(row.state) || "unavailable"),
    });
  }
  return row;
}

function labelNodes(value: unknown): JsonMap[] {
  if (Array.isArray(value)) {
    return value.filter(item => item && typeof item === "object" && !Array.isArray(item)) as JsonMap[];
  }
  const connection = parseJson(value);
  return Array.isArray(connection.nodes)
    ? connection.nodes.filter(item => item && typeof item === "object" && !Array.isArray(item)) as JsonMap[]
    : [];
}

function sanitizedLabel(value: unknown, strictLinear = false): JsonMap | null {
  const row = parseJson(value);
  const id = clean(row.id);
  const name = clean(row.name);
  if (!canonicalLabelIds([id]) || !name) return null;
  const rawColor = clean(row.color);
  if (strictLinear && !/^#[0-9a-f]{6}$/i.test(rawColor)) return null;
  return {
    id,
    name,
    color: /^#[0-9a-f]{6}$/i.test(rawColor) ? rawColor : "#5e6ad2",
    description: clean(row.description) || null,
  };
}

function sortedLabels(value: unknown): JsonMap[] {
  const byId = new Map<string, JsonMap>();
  for (const node of labelNodes(value)) {
    const label = sanitizedLabel(node);
    if (label) byId.set(clean(label.id), label);
  }
  return [...byId.values()].sort((a, b) => clean(a.id).localeCompare(clean(b.id)));
}

function nativeLabelSnapshot(row: JsonMap): { labels: JsonMap[]; ids: string[] } | null {
  const raw = parseJson(row.linear_raw);
  const issue = parseJson(raw.issue);
  const connection = parseJson(issue.labels);
  const nodes = Array.isArray(connection.nodes) ? connection.nodes : null;
  const pageInfo = parseJson(connection.pageInfo);
  if (!nodes || pageInfo.hasNextPage !== false) return null;
  const labels = sortedLabels(connection);
  if (labels.length !== nodes.length) return null;
  const nodeIds = labels.map(label => clean(label.id));
  if (Object.prototype.hasOwnProperty.call(issue, "labelIds")) {
    const rawIds = issue.labelIds;
    const issueIds = canonicalLabelIds(rawIds);
    if (!Array.isArray(rawIds)
        || !issueIds
        || issueIds.length !== rawIds.length
        || rawIds.some(value => typeof value !== "string" || clean(value) !== value)
        || JSON.stringify(issueIds) !== JSON.stringify(nodeIds)) {
      return null;
    }
  }
  return { labels, ids: nodeIds };
}

function mergeLabelCatalog(catalog: JsonMap[], selected: JsonMap[]): JsonMap[] {
  const byId = new Map<string, JsonMap>();
  // Current active-catalog metadata wins for labels that remain selectable;
  // selected-only archived/arbitrary labels are retained as additional rows.
  for (const label of [...selected, ...catalog]) byId.set(clean(label.id), label);
  return [...byId.values()].sort((a, b) => {
    const byName = lower(a.name).localeCompare(lower(b.name));
    return byName || clean(a.id).localeCompare(clean(b.id));
  });
}

function selectedLabelReceipt(row: JsonMap): JsonMap {
  const snapshot = nativeLabelSnapshot(row);
  if (!snapshot) throw new GatewayError(500, "idempotent_result_missing");
  return {
    selected_label_ids: snapshot.ids,
    selected_labels: snapshot.labels,
  };
}

const NATIVE_LABEL_CATALOG_FLAG = "production_native_label_catalog";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function nativeLabelCatalogConfig(
  supabase: SupabaseClient,
  team: string,
): Promise<JsonMap> {
  const reply = await supabase.rpc("production_label_catalog_capability", {});
  if (!reply || typeof reply !== "object" || Array.isArray(reply)) {
    throw new GatewayError(503, "native_label_catalog_config_unavailable");
  }
  if (reply.error !== null) {
    const error = parseJson(reply.error);
    if (["42883", "PGRST202"].includes(clean(error.code))
        && clean(error.message).includes("production_label_catalog_capability")) {
      const flag = await supabase.from("syncview_runtime_flags").select("value").eq("key", NATIVE_LABEL_CATALOG_FLAG).maybeSingle();
      // Pre-install compatibility requires BOTH an absent RPC and an exact
      // absent flag row. An installed/read-failed capability cannot fall back.
      if (flag && typeof flag === "object" && !Array.isArray(flag) && flag.error === null && flag.data === null) {
        return { mode: "provider", version_id: null };
      }
    }
    throw new GatewayError(503, "native_label_catalog_config_unavailable");
  }
  const value = reply.data;
  if (!value || typeof value !== "object" || Array.isArray(value)
      || (value as JsonMap).schema_version !== 1
      || typeof (value as JsonMap).mode !== "string"
      || !["provider", "native", "hold"].includes(String((value as JsonMap).mode))) {
    throw new GatewayError(503, "native_label_catalog_config_invalid");
  }
  const config = value as JsonMap;
  if (config.mode === "native" ? typeof config.version_id !== "string" || !UUID_RE.test(config.version_id)
      : config.version_id !== null) throw new GatewayError(503, "native_label_catalog_config_invalid");
  if (!['video', 'graphics'].includes(normalizeTeam(team))) {
    throw new GatewayError(409, "entity_scope_unavailable");
  }
  return config;
}

function verifiedNativeCatalog(value: unknown, version: string, team: string): JsonMap {
  const read = parseJson(value);
  const catalog = read.catalog;
  if (!value || typeof value !== "object" || Array.isArray(value)
      || read.ok !== true || read.structure_complete !== true || read.operator_attested !== true
      || read.verification_state !== "operator_attested"
      || read.version_id !== version || read.schema_version !== 1 || read.team !== normalizeTeam(team)
      || typeof read.manifest_sha256 !== "string" || !/^[0-9a-f]{64}$/.test(read.manifest_sha256)
      || typeof read.attestation_sha256 !== "string" || !/^[0-9a-f]{64}$/.test(read.attestation_sha256)
      || !Array.isArray(catalog) || catalog.length > 5000) {
    throw new GatewayError(503, "native_label_catalog_unverified", { complete: false });
  }
  const normalized = catalog.map(label => {
    if (!label || typeof label !== "object" || Array.isArray(label)
        || typeof label.id !== "string" || !UUID_RE.test(label.id)
        || typeof label.name !== "string" || typeof label.color !== "string"
        || !(label.description === null || typeof label.description === "string")) return null;
    return sanitizedLabel(label, true);
  });
  if (normalized.some(label => !label)
      || new Set(normalized.map(label => clean(label?.id))).size !== normalized.length) {
    throw new GatewayError(503, "native_label_catalog_malformed", { complete: false });
  }
  return { ...read, catalog: normalized };
}

async function readNativeLabelCatalog(
  supabase: SupabaseClient,
  version: string,
  team: string,
): Promise<JsonMap> {
  const reply = await supabase.rpc("production_label_catalog_read_attested", {
    p_version_id: version, p_team: normalizeTeam(team),
  });
  if (!reply || typeof reply !== "object" || Array.isArray(reply) || reply.error !== null) {
    throw new GatewayError(503, "native_label_catalog_unavailable", { complete: false });
  }
  return verifiedNativeCatalog(reply.data, version, team);
}

/*
 * B2 Slice 8: the label catalog is native-only. There is no Linear fallback;
 * a team whose native catalog is not installed is refused as held.
 */
async function nativeCatalogOrHeld(supabase: SupabaseClient, team: string): Promise<JsonMap[]> {
  const config = await nativeLabelCatalogConfig(supabase, team);
  if (config.mode !== "native") throw new GatewayError(503, "native_label_catalog_held");
  const read = await readNativeLabelCatalog(supabase, String(config.version_id), team);
  return read.catalog as JsonMap[];
}

function bearer(req: Request): string {
  return clean(req.headers.get("authorization")).replace(/^Bearer\s+/i, "");
}

async function serviceRoleRequest(req: Request): Promise<boolean> {
  const supplied = bearer(req);
  const expected = clean(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  if (!supplied) return false;
  if (expected && timingSafeEqual(supplied, expected)) return true;

  const url = clean(Deno.env.get("SUPABASE_URL"));
  if (!url) return false;
  try {
    const response = await fetch(`${url}/rest/v1/rpc/b4_service_role_probe`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${supplied}`,
        apikey: supplied,
        "content-type": "application/json",
      },
      body: "{}",
    });
    if (!response.ok) return false;
    return await response.json() === true;
  } catch (_error) {
    return false;
  }
}

async function clientBySlug(supabase: SupabaseClient, slug: string): Promise<ClientRow | null> {
  const { data, error } = await supabase.from("clients")
    .select("slug,display_name,active,kind,linear_project_ids,native_project_ids")
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw new GatewayError(503, "client_lookup_unavailable");
  return data as ClientRow | null;
}

// This is intentionally a service-side lookup. Filming plans contain internal
// Doc URLs and remain unreadable to anonymous intake browsers -- and to the
// staff browser key too, which is why the asset panel cannot resolve this slot
// for itself and has to be answered here.
//
// Named for the CLIENT, not for intake, since 2026-09-01: the intake create
// path copies this onto the new batch, and assetSnapshot now falls back to it
// for every batch whose own column is empty. Both want the same one fact.
// Returns "" for every failure -- no row, more than one row, or a lookup error
// -- because a filming plan that cannot be established is not a filming plan
// that is absent, and each caller decides what to do with the blank.
async function clientFilmingPlanUrl(supabase: SupabaseClient, clientSlug: string): Promise<string> {
  try {
    const { data, error } = await supabase.from("filming_plans")
      .select("doc_url")
      .eq("client_slug", clientSlug)
      .maybeSingle();
    if (error) {
      console.warn("client filming-plan lookup failed");
      return "";
    }
    return clean(parseJson(data).doc_url);
  } catch (_error) {
    console.warn("client filming-plan lookup failed");
    return "";
  }
}

function intakeDescriptionWithFilmingPlan(
  sourceDescription: unknown,
  serverPlanUrl: string,
  submittedPlanUrl: string,
): { description: string; planUrl: string; status: string; alert: string | null } {
  const notes = clean(sourceDescription)
    .split(/\r?\n/)
    .filter(line => !/^\s*Filming Plan:\s*/i.test(line))
    .filter(line => line.trim() !== INTAKE_FILMING_PLAN_MISSING_MARKER)
    .join("\n")
    .trim();
  if (serverPlanUrl && submittedPlanUrl && serverPlanUrl !== submittedPlanUrl) {
    return {
      description: [
        `Filming Plan: ${serverPlanUrl}`,
        `[SyncView] FILMING PLAN LINK MISMATCH - server mapping used; submitted link retained for SMM review: ${submittedPlanUrl}`,
        notes,
      ].filter(Boolean).join("\n\n"),
      planUrl: serverPlanUrl,
      status: "server_mapping_mismatch",
      alert: "Filming plan mapping differed from the submitted link; review the created work.",
    };
  }
  if (serverPlanUrl) {
    return {
      description: [`Filming Plan: ${serverPlanUrl}`, notes].filter(Boolean).join("\n\n"),
      planUrl: serverPlanUrl,
      status: "resolved_server",
      alert: null,
    };
  }
  if (submittedPlanUrl) {
    return {
      description: [
        `Filming Plan: ${submittedPlanUrl}`,
        `[SyncView] FILMING PLAN MAPPING MISSING - submitted link retained; SMM verify: ${submittedPlanUrl}`,
        notes,
      ].filter(Boolean).join("\n\n"),
      planUrl: submittedPlanUrl,
      status: "submitted_unverified",
      alert: "No protected filming-plan mapping was found; the submitted link was retained for review.",
    };
  }
  return {
    description: [INTAKE_FILMING_PLAN_MISSING_MARKER, notes].filter(Boolean).join("\n\n"),
    planUrl: "",
    status: "missing",
    alert: "Submission was created without a filming plan. Add or repair the protected mapping.",
  };
}

async function uniqueActiveTestClient(supabase: SupabaseClient): Promise<ClientRow> {
  const { data, error } = await supabase.from("clients")
    .select("slug,display_name,active,kind,linear_project_ids,native_project_ids")
    .eq("active", true)
    .eq("kind", "test");
  if (error) throw new GatewayError(503, "client_lookup_unavailable");
  if (!Array.isArray(data) || data.length !== 1) {
    throw new GatewayError(409, "test_client_scope_ambiguous");
  }
  return data[0] as ClientRow;
}

async function authenticate(
  supabase: SupabaseClient,
  req: Request,
  body: JsonMap,
  targetClientSlug: string,
): Promise<Principal> {
  const key = clean(req.headers.get("x-syncview-key"));
  const token = clean(req.headers.get("x-syncview-client-token"));
  const credentials = credentialMode(key, token);
  if (credentials === "ambiguous") throw new GatewayError(401, "ambiguous_credentials");

  if (body.test_override === true) {
    if (browserCredentialTestOverride(body.test_override, key, token)) {
      throw new GatewayError(401, "invalid_test_override");
    }
    if (!serviceTestOverrideAllowed(key, token, body.confirm, await serviceRoleRequest(req))) {
      throw new GatewayError(401, "invalid_test_override");
    }
    const client = await clientBySlug(supabase, targetClientSlug);
    if (!client || !isCanonicalActiveTestClient(client.active, client.kind)) {
      throw new GatewayError(403, "test_client_scope_required");
    }
    const testPrincipal: Principal = {
      kind: "test",
      keyRole: "test",
      actorName: "SyncView TEST write drill",
      actorKey: "test:production-write",
      actorRole: "admin",
      memberId: null,
      memberTeam: "",
      clientSlug: client.slug,
      client,
      testOnly: true,
    };
    captureVerifiedPrincipal(req, testPrincipal);
    return testPrincipal;
  }

  if (credentials === "staff") {
    const keyRole = matchingRoleForKey(key);
    if (!keyRole) throw new GatewayError(401, "invalid_staff_key");
    const requestedActor = normalizeActor(req.headers.get("x-syncview-actor"));
    if (!requestedActor) throw new GatewayError(403, "roster_actor_required");

    const { data, error } = await supabase.from("team_members")
      .select("id,name,role,team,active")
      .eq("active", true);
    if (error) throw new GatewayError(503, "roster_lookup_unavailable");
    const matches = ((data || []) as StaffMember[]).filter(member =>
      normalizeActor(member.name) === requestedActor && roleCompatible(keyRole, member.role)
    );
    if (matches.length !== 1) throw new GatewayError(403, "roster_actor_not_unique");
    const member = matches[0];
    const principal: Principal = {
      kind: "staff",
      keyRole,
      actorName: clean(member.name),
      actorKey: `member:${clean(member.id)}`,
      actorRole: lower(member.role),
      memberId: clean(member.id),
      memberTeam: normalizeTeam(member.team),
      clientSlug: targetClientSlug,
      client: null,
      testOnly: false,
    };
    captureVerifiedPrincipal(req, principal);
    return principal;
  }

  if (credentials === "client") {
    const { data, error } = await supabase.from("client_access")
      .select("slug,review_token");
    if (error) throw new GatewayError(503, "client_auth_unavailable");
    const matches = ((data || []) as JsonMap[]).filter(row => {
      const stored = clean(row.review_token);
      return !!stored && timingSafeEqual(token, stored);
    });
    if (matches.length === 0) throw new GatewayError(401, "invalid_client_token");
    if (matches.length !== 1) throw new GatewayError(403, "ambiguous_client_token");
    const matchedSlug = clean(matches[0].slug);
    if (!clientScopeAllowed(matchedSlug, targetClientSlug)) {
      throw new GatewayError(403, "client_scope_mismatch");
    }
    const client = await clientBySlug(supabase, matchedSlug);
    if (!client || client.active !== true) throw new GatewayError(403, "client_inactive");
    const principal: Principal = {
      kind: "client",
      keyRole: "client",
      actorName: clean(client.display_name),
      actorKey: `client:${client.slug}`,
      actorRole: "client",
      memberId: null,
      memberTeam: "",
      clientSlug: client.slug,
      client,
      testOnly: false,
    };
    captureVerifiedPrincipal(req, principal);
    return principal;
  }

  throw new GatewayError(401, "credentials_required");
}

/*
 * Fails CLOSED in every uncertain case: a missing row, an unreadable row, a
 * malformed value or any error all mean "not enabled". A public write path must
 * never be opened by a database hiccup.
 */
async function publicIntakeEnabled(supabase: SupabaseClient): Promise<boolean> {
  try {
    const { data, error } = await supabase.from("syncview_runtime_flags")
      .select("value")
      .eq("key", PUBLIC_INTAKE_FLAG)
      .maybeSingle();
    if (error || !data) return false;
    return parseJson((data as JsonMap).value).enabled === true;
  } catch (_error) {
    return false;
  }
}

/*
 * Counted from `public_intake_log`, not from memory. Edge instances do not
 * share state and are recycled constantly, so an in-process counter would be a
 * rate limit in name only — it would reset to zero under exactly the load it
 * exists to stop.
 *
 * A read failure REFUSES the submission rather than allowing it. That is the
 * unusual direction for this gateway, which normally protects a durable write
 * from a failed side read, but here the read IS the control.
 */
async function assertPublicIntakeWithinRate(
  supabase: SupabaseClient,
  clientSlug: string,
): Promise<void> {
  const since = new Date(Date.now() - PUBLIC_INTAKE_WINDOW_MINUTES * 60_000).toISOString();
  const { data, error } = await supabase.from("public_intake_log")
    .select("client_slug")
    .gte("created_at", since);
  if (error || !Array.isArray(data)) throw new GatewayError(503, "public_intake_rate_unavailable");
  const rows = data as JsonMap[];
  if (rows.length >= PUBLIC_INTAKE_MAX_TOTAL) {
    throw new GatewayError(429, "public_intake_rate_limited");
  }
  const forClient = rows.filter(row => clean(row.client_slug) === clientSlug).length;
  if (forClient >= PUBLIC_INTAKE_MAX_PER_CLIENT) {
    throw new GatewayError(429, "public_intake_rate_limited");
  }
}

function publicIntakePrincipal(client: ClientRow): Principal {
  return {
    kind: "public",
    keyRole: "public",
    // Deliberately not a person's name. Nothing about the submitter is verified,
    // so recording one would put an unearned identity on the row.
    actorName: "Client submission",
    actorKey: "public-intake",
    actorRole: "public",
    memberId: null,
    memberTeam: "",
    clientSlug: client.slug,
    client,
    testOnly: false,
  };
}

// B2 Slice 8: Linear is never an authority here. The live `prod_authority`
// flag is still read so the gateway fails closed (read-only) unless the
// team's value is exactly "syncview": a rollback to "linear" refuses with 409
// team_is_linear_authoritative, a missing or malformed value with 503.
async function authorityFor(supabase: SupabaseClient, team: string): Promise<"syncview"> {
  const normalizedTeam = normalizeTeam(team);
  if (!normalizedTeam) throw new GatewayError(409, "team_authority_unknown");
  const { data, error } = await supabase.from("syncview_runtime_flags")
    .select("value")
    .eq("key", "prod_authority")
    .maybeSingle();
  if (error || !data) throw new GatewayError(503, "authority_unavailable");
  const value = parseJson((data as JsonMap).value);
  const authority = lower(value[normalizedTeam]);
  if (authority === "syncview") return "syncview";
  if (authority === "linear") throw new GatewayError(409, "team_is_linear_authoritative");
  throw new GatewayError(503, "authority_unavailable");
}

async function f27WriteAuthorizationGeneration(
  supabase: SupabaseClient,
  team: string,
): Promise<number> {
  const normalizedTeam = normalizeTeam(team);
  if (!normalizedTeam) throw new GatewayError(503, "authority_unavailable");
  const { data, error } = await supabase.rpc("track_b_f27_write_authorization", {
    p_team: normalizedTeam,
  });
  const authorization = parseJson(data);
  const generation = authorization.generation;
  if (error
      || authorization.ok !== true
      || clean(authorization.type) !== "f27_write_authorization"
      || clean(authorization.team) !== normalizedTeam
      || !["linear", "syncview"].includes(clean(authorization.authority))
      || typeof generation !== "number"
      || !Number.isSafeInteger(generation)
      || generation < 0) {
    throw new GatewayError(503, "authority_unavailable");
  }
  return generation;
}

async function overdueStatusBumpEnabled(supabase: SupabaseClient): Promise<boolean> {
  try {
    const { data, error } = await supabase.from("syncview_runtime_flags")
      .select("value")
      .eq("key", OVERDUE_STATUS_BUMP_FLAG)
      .maybeSingle();
    if (error || !data) return true;
    return overdueStatusBumpPolicyEnabled((data as JsonMap).value);
  } catch (_error) {
    return true;
  }
}

function surfaceFor(body: JsonMap): string {
  const surface = lower(body.surface);
  if (!SURFACES.has(surface)) throw new GatewayError(400, "invalid_surface");
  return surface;
}

function assertSurfaceOperation(surface: string, operation: string): void {
  if (operation === "create") {
    if (surface !== "production") throw new GatewayError(400, "invalid_surface_operation");
    return;
  }
  if (operation === "intake_create") {
    // `sxr` joins submission and calendar here (owner task: "samples should
    // have their own batches", 2026-08-18). Samples run the SAME intake
    // pipeline as the Calendar create flow; what differs is the batch they
    // land in, which carries purpose='samples', and the row origin.
    //
    // Note what is deliberately NOT widened alongside this:
    // `legacyParityAllowed` still answers false for sxr + intake_create, so a
    // samples intake writes the native leg only and never mirrors a parity
    // copy into a Linear-authoritative team. Samples are native-born; there is
    // no pre-existing Linear history for them to stay in step with.
    if (surface !== "submission" && surface !== "calendar" && surface !== "sxr") {
      throw new GatewayError(400, "invalid_surface_operation");
    }
    return;
  }
  if (surface === "workload") {
    if (operation !== "due") throw new GatewayError(400, "invalid_surface_operation");
    return;
  }
  if (operation === "component_fill") {
    /*
     * The mirror image of batch_asset, and named just as explicitly.
     *
     * A fill completes a card that carries half a post, and the owner's ruling
     * 2026-08-31 is that nothing may be created from SyncLinear that would not
     * appear on the calendar. So this is allowed from the two CARD surfaces and
     * refused from `production` -- not because Production could not host the
     * button, but because a component created there could be born without one.
     * `_prodCreateGateText` keeps refusing creation in the browser for the same
     * reason; this is the half of that ruling the gateway can actually enforce.
     */
    if (surface !== "calendar" && surface !== "sxr") {
      throw new GatewayError(400, "invalid_surface_operation");
    }
    return;
  }
  if (operation === "title") {
    // A sub-issue is renamed in SyncLinear only. The calendar renames the CARD,
    // and the database carries that to the sub-issues (rename propagation).
    if (surface !== "production") throw new GatewayError(400, "invalid_surface_operation");
    return;
  }
  if (operation === "batch_asset") {
    // Batch assets are edited in SyncLinear and nowhere else. Naming the
    // surface explicitly rather than letting it fall through the tail of this
    // function, so widening it later is a decision someone has to write down.
    if (surface !== "production") throw new GatewayError(400, "invalid_surface_operation");
    return;
  }
  if (surface === "submission") throw new GatewayError(400, "invalid_surface_operation");
  if ((surface === "calendar" || surface === "sxr") && !["status", "comment"].includes(operation)) {
    throw new GatewayError(400, "invalid_surface_operation");
  }
}

// Every team is SyncView-authoritative (B2 Slice 8), so there is no legacy
// parity lane left: a request asking for one is refused, never honoured.
function authorityLane(
  _authority: "syncview",
  _principal: Principal,
  _surface: string,
  _operation: string,
  requestedParity: boolean,
): boolean {
  if (requestedParity) throw new GatewayError(409, "legacy_parity_not_allowed");
  return false;
}

function requestIdFor(body: JsonMap): string {
  const id = validRequestId(body.request_id || body.idempotency_key);
  if (!id) throw new GatewayError(400, "valid_request_id_required");
  return id;
}

function dedupKey(operation: string, entity: string, id: string, requestId: string): string {
  return `write-ui:${operation}:${entity}:${id}:${requestId}`;
}

function f27FencedPayload(
  payload: JsonMap,
  generation: number,
  legacyParity: boolean,
): JsonMap {
  return {
    ...payload,
    _f27_authority_generation: generation,
    _f27_legacy_parity: legacyParity,
  };
}

function eventFor(
  operation: string,
  principal: Principal,
  sourceEditedAt: string,
  surface: string,
  // Nullable: an operation with no Linear mirror passes null and the event is
  // built without the `outbound` key entirely. See the note on it below.
  outbound: JsonMap | null,
  existing: JsonMap | null = null,
  nextStatus = "",
): JsonMap {
  return {
    source: "ui",
    /* component_fill joins the create list because the row it writes IS a
       create -- a new deliverable with a new outbox intent. The RPC requires
       `action = 'create'` for exactly that reason, and a `component_fill_change`
       event would describe a mutation of something that did not exist. */
    action: operation === "create" || operation === "intake_create" || operation === "component_fill"
      ? "create"
      : `${operation}_change`,
    actor: principal.actorName,
    actor_key: principal.actorKey,
    role: principal.actorRole,
    auth_kind: principal.kind,
    surface,
    // A live status change belongs to the write transaction. A caller clock
    // in `ts` marks a historical import to the event-assignee owner and would
    // suppress its native notification intent. The outbound receipt retains
    // source_edited_at for exact retries; other event clocks stay unchanged.
    ...(operation === "status" ? {} : { ts: sourceEditedAt }),
    from_status: clean(existing && existing.status) || null,
    to_status: clean(nextStatus || (existing && existing.status)) || null,
    /*
     * OMITTED ENTIRELY for an operation with no Linear mirror, because this
     * key is not a description -- it is the ENQUEUE SIGNAL.
     * track_b_enqueue_outbound_intent fires on every deliverable_events insert
     * and skips only when `source <> 'ui' OR outbound is not an object`. An
     * event that carries one gets a mirror_outbox row whether or not anything
     * can drain it.
     */
    ...(outbound ? { outbound } : {}),
  };
}

async function rpc(supabase: SupabaseClient, name: string, args: JsonMap): Promise<unknown> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) {
    if (name === "production_labels_write") {
      const labelCode = clean(error.message).match(/^(native_label_catalog_(?:held|changed|unverified|config_invalid)|native_label_scope_forbidden|native_label_state_incomplete|invalid_label_ids|label_not_applicable)$/)?.[0];
      if (labelCode) throw new GatewayError(labelCode === "native_label_scope_forbidden" ? 403
        : ["invalid_label_ids", "label_not_applicable"].includes(labelCode) ? 400
        : ["native_label_catalog_changed", "native_label_state_incomplete"].includes(labelCode) ? 409 : 503, labelCode);
    }
    if (String(error.code || "") === "23505" || /idempotency_conflict/i.test(clean(error.message))) {
      throw new GatewayError(409, "idempotency_conflict");
    }
    if (/write_conflict/i.test(clean(error.message))) throw new GatewayError(409, "write_conflict");
    if (/assignment_scope_forbidden|assignee_out_of_scope|assignee_role_incompatible/i.test(clean(error.message))) {
      const code = clean(error.message).match(/assignment_scope_forbidden|assignee_out_of_scope|assignee_role_incompatible/i)![0].toLowerCase();
      throw new GatewayError(403, code);
    }
    if (/authority_unavailable/i.test(clean(error.message))) throw new GatewayError(503, "authority_unavailable");
    if (/legacy_parity_gate_unavailable/i.test(clean(error.message))) {
      throw new GatewayError(503, "legacy_parity_gate_unavailable");
    }
    if (/team_is_linear_authoritative|legacy_parity_not_allowed/i.test(clean(error.message))) {
      throw new GatewayError(409, /legacy_parity/i.test(clean(error.message))
        ? "legacy_parity_not_allowed"
        : "team_is_linear_authoritative");
    }
    if (/test_client_scope_required/i.test(clean(error.message))) {
      throw new GatewayError(403, "test_client_scope_required");
    }
    if (/calendar_feedback_recovery_forbidden/i.test(clean(error.message))) {
      throw new GatewayError(403, "calendar_feedback_recovery_forbidden");
    }
    if (/calendar_feedback_recovery_invalid_(scope|comment|source|status|actor)/i.test(clean(error.message))) {
      throw new GatewayError(400, clean(error.message)
        .match(/calendar_feedback_recovery_invalid_(scope|comment|source|status|actor)/i)?.[0]
        .toLowerCase() || "calendar_feedback_recovery_invalid_scope");
    }
    if (/batch_not_found|batch_not_active|batch_team_mismatch|batch_parent_mapping_(missing|ambiguous)/i.test(clean(error.message))) {
      const code = /batch_not_found/i.test(clean(error.message))
        ? "batch_not_found"
        : /batch_not_active/i.test(clean(error.message))
        ? "batch_not_active"
        : /batch_team_mismatch/i.test(clean(error.message))
          ? "batch_team_mismatch"
          : /ambiguous/i.test(clean(error.message))
            ? "batch_parent_mapping_ambiguous"
            : "batch_parent_mapping_missing";
      throw new GatewayError(409, code);
    }
    if (/invalid_intake_append_(payload|pair|order|route)/i.test(clean(error.message))) {
      throw new GatewayError(400, clean(error.message).match(/invalid_intake_append_(payload|pair|order|route)/i)?.[0].toLowerCase()
        || "invalid_intake_append_payload");
    }
    if (/component_fill_(sibling_missing|card_mismatch|card_missing|card_archived|team_occupied|sort_mismatch)/i.test(clean(error.message))) {
      const code = clean(error.message)
        .match(/component_fill_(sibling_missing|card_mismatch|card_missing|card_archived|team_occupied|sort_mismatch)/i)?.[0]
        .toLowerCase() || "component_fill_card_mismatch";
      throw new GatewayError(409, code);
    }
    if (/invalid_component_fill_(payload|route)/i.test(clean(error.message))) {
      throw new GatewayError(400, clean(error.message)
        .match(/invalid_component_fill_(payload|route)/i)?.[0].toLowerCase()
        || "invalid_component_fill_payload");
    }
    if (/invalid_production_create_payload/i.test(clean(error.message))) {
      throw new GatewayError(400, "invalid_production_create_payload");
    }
    if (/production_create_(id_conflict|parent_scope|parent_nested|parent_route|batch_scope)/i.test(clean(error.message))) {
      const code = clean(error.message)
        .match(/production_create_(id_conflict|parent_scope|parent_nested|parent_route|batch_scope)/i)?.[0]
        .toLowerCase() || "production_create_id_conflict";
      throw new GatewayError(409, code);
    }
    if (/artifact_card_projection_(scope_invalid|failed)/i.test(clean(error.message))) {
      const code = clean(error.message)
        .match(/artifact_card_projection_(scope_invalid|failed)/i)?.[0]
        .toLowerCase() || "artifact_card_projection_failed";
      throw new GatewayError(409, code);
    }
    console.error("production-write RPC failed", name, error.code || "unknown");
    throw new GatewayError(500, "native_write_failed");
  }
  return data;
}

function identityRepair(value: unknown): JsonMap {
  return parseJson(parseJson(parseJson(value).linear_raw).identity_repair);
}

function publicRow(value: unknown): JsonMap {
  const row = parseJson(value);
  const repair = identityRepair(row);
  return {
    id: clean(row.id),
    identifier: clean(row.identifier) || null,
    batch_id: clean(row.batch_id) || null,
    client_slug: clean(row.client_slug),
    team: normalizeTeam(row.team) || null,
    kind: clean(row.kind) || null,
    title: clean(row.title || row.name),
    status: clean(row.status) || null,
    status_at: clean(row.status_at) || null,
    due_date: clean(row.due_date) || null,
    assignee_id: clean(row.assignee_id) || null,
    origin: clean(row.origin) || null,
    card_id: clean(row.card_id) || null,
    sync_state: clean(row.sync_state) || null,
    identity_repair_state: clean(repair.state) || null,
    identity_repair_reason: clean(repair.reason) || null,
    linear_identifier: clean(row.linear_identifier) || null,
    linear_issue_url: clean(row.linear_issue_url) || null,
    updated_at: clean(row.updated_at) || null,
  };
}

function publicArtifactRow(value: unknown): JsonMap {
  const row = parseJson(value);
  return {
    ...publicRow(row),
    file_url: clean(row.file_url) || null,
    artifact_revision: Number(row.artifact_revision || 0),
  };
}

async function assertDeliverableIdentityWritable(
  supabase: SupabaseClient,
  row: JsonMap,
): Promise<void> {
  const repair = identityRepair(row);
  const repairState = lower(repair.state);
  const currentLinearIssueId = clean(
    row.linear_issue_uuid || parseJson(parseJson(row.linear_raw).issue).id,
  );
  if (repairState === "resolved"
      && clean(repair.resolved_linear_issue_id)
      && clean(repair.resolved_linear_issue_id) === currentLinearIssueId) {
    return;
  }
  const blocked = (): never => {
    throw new GatewayError(409, "identity_repair_required", {
      read_only: true,
      row: {
        ...publicRow(row),
        sync_state: "error",
        identity_repair_state: "required",
        identity_repair_reason: "linear_create_idempotency_conflict",
      },
    });
  };
  if (repairState) blocked();

  const { data, error } = await supabase.from("mirror_outbox")
    .select("id,status,entity,entity_id,operation,client_slug,team,payload,linear_result")
    .eq("entity", "deliverable")
    .eq("entity_id", clean(row.id))
    .eq("operation", "create");
  if (error) throw new GatewayError(503, "identity_guard_unavailable");
  const conflicts = ((data || []) as JsonMap[]).filter(candidate => {
    const payload = parseJson(candidate.payload);
    const conflict = parseJson(parseJson(candidate.linear_result).conflict);
    return clean(candidate.client_slug) === clean(row.client_slug)
      && normalizeTeam(candidate.team) === normalizeTeam(row.team)
      && clean(payload.planned_linear_issue_id)
      && clean(payload.planned_linear_issue_id) === currentLinearIssueId
      && lower(conflict.decision) === "idempotency_conflict";
  });
  if (conflicts.length) blocked();
}

function publicDescriptionRow(value: unknown): JsonMap {
  const row = parseJson(value);
  return {
    ...publicRow(row),
    brief: typeof row.brief === "string" ? row.brief : null,
  };
}

function publicComment(value: unknown, principal?: Principal): JsonMap {
  const row = parseJson(value);
  const deleted = !!clean(row.deleted_at);
  const attachments = (deleted ? [] : Array.isArray(row.attachments) ? row.attachments : [])
    .slice(0, 20)
    .map(value => parseJson(value))
    .map(item => {
      const rawUrl = clean(item.url || item.href || item.file_url);
      let url = "";
      try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol === "https:") url = parsed.href;
      } catch (_error) {
        url = "";
      }
      if (!url) return null;
      return {
        url,
        name: clean(item.name || item.title || item.filename).slice(0, 240) || "Attachment",
        ...(clean(item.mime_type || item.content_type)
          ? { mime_type: clean(item.mime_type || item.content_type).slice(0, 120) }
          : {}),
      };
    })
    .filter(Boolean);
  return {
    id: clean(row.id),
    // This bounded native identity is the only receipt field Calendar/Samples
    // need to adopt an already-committed write after a lost HTTP response.
    native_comment_id: clean(row.native_comment_id).slice(0, 160) || null,
    parent_id: clean(row.parent_id) || null,
    author_name: clean(row.author_name) || "Unknown author",
    role: clean(row.role) || null,
    body: deleted ? "Comment deleted." : row.body == null ? "" : String(row.body),
    body_format: clean(row.body_format) || "markdown",
    attachments,
    audience: lower(row.audience) === "client" ? "client" : "internal",
    component: clean(row.component) || null,
    is_tweak: row.is_tweak === true,
    // Number(null) is 0: a comment with no round must read back as null, or
    // the page stores 0 and a reply under it sends 0 (OPEN_REPAIRS 382).
    round: normalizeCommentRound(row.round) ?? null,
    source_created_at: clean(row.source_created_at) || null,
    source_updated_at: clean(row.source_updated_at) || null,
    edited_at: clean(row.edited_at) || null,
    deleted_at: clean(row.deleted_at) || null,
    resolved_at: clean(row.resolved_at) || null,
    version: Number.isInteger(Number(row.version)) ? Number(row.version) : 1,
    created_at: clean(row.created_at) || null,
    updated_at: clean(row.updated_at) || null,
    ...commentLifecycleCapabilities(principal, row),
  };
}

function assertCas(body: JsonMap, existing: JsonMap, answerRow: (value: unknown) => JsonMap = publicRow): void {
  const row = answerRow(existing);
  if (body.expected_status !== undefined
      && clean(existing.status) !== clean(body.expected_status)) {
    throw new GatewayError(409, "write_conflict", { conflict: true, row });
  }
  if (body.expected_updated_at !== undefined
      && clean(existing.updated_at) !== clean(body.expected_updated_at)) {
    throw new GatewayError(409, "write_conflict", { conflict: true, row });
  }
}

/*
 * B2 Slice 8: production-write never calls the `linear-outbound` Edge Function
 * (it is being deleted). mirror_outbox rows are still created by the write RPCs
 * as idempotency / reconcile receipts, but nothing here drains them, so every
 * mirror leg reports the static not-applicable result.
 */
function notApplicableMirror(): JsonMap {
  return { attempted: false, acknowledged: true, not_applicable: true };
}

async function findOutboxId(supabase: SupabaseClient, dedup: string): Promise<number> {
  const { data, error } = await supabase.from("mirror_outbox")
    .select("id")
    .eq("dedup_key", dedup)
    .maybeSingle();
  if (error || !data || !Number((data as JsonMap).id)) {
    throw new GatewayError(500, "outbox_checkpoint_missing");
  }
  return Number((data as JsonMap).id);
}

async function nativeOrdinaryReceipt(supabase: SupabaseClient, dedup: string): Promise<boolean> {
  const { data, error } = await supabase.from("mirror_outbox")
    .select("status,payload,linear_result,entity,entity_id,operation,dedup_key")
    .eq("dedup_key", dedup).maybeSingle();
  if (error) throw new GatewayError(503, "idempotency_lookup_unavailable");
  const row = data as JsonMap | null;
  if (!row) return false; // provider no-outbox lifecycle completion remains valid.
  const payload = parseJson(row.payload);
  if (!("_native_ordinary_receipt" in payload)) return false;
  const marker = parseJson(payload._native_ordinary_receipt);
  const result = parseJson(row.linear_result);
  const owner = clean(marker.owner);
  const nativeOperation = clean(marker.operation);
  const ownerOperation = owner === "deliverable"
    ? clean(row.entity) === "deliverable" && clean(row.operation) === nativeOperation
      && ["status", "due", "title", "priority", "archive", "restore", "parent", "description", "attachment"].includes(nativeOperation)
    : owner === "comment" && clean(row.entity) === "comment"
      && ["comment", "edit", "delete", "resolve", "unresolve"].includes(nativeOperation)
      && clean(row.operation) === "comment";
  const token = clean(marker.token);
  const valid = Number(marker.schema) === 1 && String(marker.schema) === "1"
    && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(clean(marker.epoch))
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(token)
    && ownerOperation && clean(row.dedup_key) === dedup && clean(row.status) === "skipped"
    && result.native_ordinary === true && clean(result.epoch) === clean(marker.epoch)
    && clean(result.owner) === owner && clean(result.operation) === nativeOperation;
  if (!valid) throw new GatewayError(503, "native_ordinary_receipt_invalid");
  return true;
}

async function assertDedupIntent(
  supabase: SupabaseClient,
  dedup: string,
  expected: JsonMap,
): Promise<boolean> {
  const { data, error } = await supabase.from("mirror_outbox")
    .select("id,entity,entity_id,operation,client_slug,team,actor,role,source_edited_at,payload,legacy_parity,test_only")
    .eq("dedup_key", dedup)
    .maybeSingle();
  if (error) throw new GatewayError(503, "idempotency_lookup_unavailable");
  if (!data) return false;
  const row = data as JsonMap;
  const payload = parseJson(row.payload);
  const matches = clean(row.entity) === clean(expected.entity)
    && clean(row.entity_id) === clean(expected.entity_id)
    && clean(row.operation) === clean(expected.operation)
    && clean(row.client_slug) === clean(expected.client_slug)
    && normalizeTeam(row.team) === normalizeTeam(expected.team)
    && clean(row.actor) === clean(expected.actor)
    && clean(row.role) === clean(expected.role)
    && row.legacy_parity === expected.legacy_parity
    && row.test_only === expected.test_only
    && clean(payload._intent_fingerprint) === clean(expected.intent_fingerprint);
  if (!matches) throw new GatewayError(409, "idempotency_conflict");
  return true;
}

function dedupExpectation(
  principal: Principal,
  team: string,
  sourceEditedAt: string,
  outbound: JsonMap,
  fingerprint: string,
): JsonMap {
  return {
    entity: outbound.entity,
    entity_id: outbound.entity_id,
    operation: outbound.operation,
    client_slug: principal.clientSlug,
    team,
    actor: principal.actorName,
    role: principal.actorRole,
    actor_key: principal.actorKey,
    source_edited_at: sourceEditedAt,
    legacy_parity: outbound.legacy_parity === true,
    test_only: outbound.test_only === true,
    intent_fingerprint: fingerprint,
    payload: parseJson(outbound.payload),
  };
}

// Exact lifecycle receipt replay, mirroring production_comment_lifecycle_write's
// own receipt guard. An existing receipt for this dedup identity is a committed
// prior attempt whose HTTP response was lost; adopt its result rather than
// letting the pre-RPC CAS observe the already-advanced row and 409.
async function readLifecycleReceipt(
  supabase: SupabaseClient,
  dedup: string,
  commentId: string,
  action: string,
  fingerprint: string,
): Promise<JsonMap | null> {
  const { data, error } = await supabase.from("production_comment_mutation_receipts")
    .select("dedup_key,comment_id,action,intent_fingerprint,result_version")
    .eq("dedup_key", dedup)
    .maybeSingle();
  if (error) throw new GatewayError(503, "comment_receipt_lookup_unavailable");
  if (!data) return null;
  const receipt = data as JsonMap;
  if (clean(receipt.comment_id) !== clean(commentId)
      || clean(receipt.action) !== clean(action)
      || clean(receipt.intent_fingerprint) !== clean(fingerprint)) {
    throw new GatewayError(409, "idempotency_conflict");
  }
  const { data: committed, error: committedError } = await supabase.from("production_comments")
    .select("*")
    .eq("id", receipt.comment_id)
    .maybeSingle();
  if (committedError || !committed) throw new GatewayError(500, "idempotent_result_missing");
  return committed as JsonMap;
}

type ReceiptOutcome = "committed_exact" | "absent" | "conflict";
type OutboxReceipt = {
  outcome: ReceiptOutcome;
  row: JsonMap | null;
};

async function readOutboxReceipt(
  supabase: SupabaseClient,
  dedup: string,
  expected: JsonMap,
): Promise<OutboxReceipt> {
  const { data, error } = await supabase.from("mirror_outbox")
    .select("id,status,entity,entity_id,comment_id,operation,client_slug,team,source_edited_at,payload,legacy_parity,test_only,attempts,next_retry_at,last_error,processed_at")
    .eq("dedup_key", dedup)
    .maybeSingle();
  if (error) throw new GatewayError(503, "reconcile_receipt_unavailable");
  if (!data) return { outcome: "absent", row: null };
  const row = data as JsonMap;
  const payload = parseJson(row.payload);
  const expectedPayload = parseJson(expected.payload);
  const operation = clean(expected.operation);
  const operationPayloadMatches = operation === "status"
    ? clean(expectedPayload.status) !== "" && lower(payload.status) === lower(expectedPayload.status)
    : operation === "description"
      ? typeof payload.description === "string"
        && typeof expectedPayload.description === "string"
        && payload.description === expectedPayload.description
      : operation === "comment"
        ? typeof payload.body === "string"
          && typeof expectedPayload.body === "string"
          && payload.body === expectedPayload.body
        : operation === "attachment"
          ? typeof payload.url === "string"
            && typeof expectedPayload.url === "string"
            && payload.url === expectedPayload.url
        : false;
  const storedSourceAt = Date.parse(clean(row.source_edited_at));
  const expectedSourceAt = Date.parse(clean(expected.source_edited_at));
  const sourceClockMatches = Number.isFinite(storedSourceAt)
    && Number.isFinite(expectedSourceAt)
    && storedSourceAt === expectedSourceAt;
  // The intent fingerprint is reconstructed from the stable actorKey. Outbox
  // actor/role columns are mutable display snapshots and are not receipt identity.
  const stableActorBound = clean(expected.actor_key) !== ""
    && clean(expected.intent_fingerprint) !== "";
  const matches = clean(row.entity) === clean(expected.entity)
    && clean(row.entity_id) === clean(expected.entity_id)
    && clean(row.operation) === clean(expected.operation)
    && clean(row.client_slug) === clean(expected.client_slug)
    && normalizeTeam(row.team) === normalizeTeam(expected.team)
    && sourceClockMatches
    && row.legacy_parity === expected.legacy_parity
    && row.test_only === expected.test_only
    && stableActorBound
    && operationPayloadMatches
    && clean(payload._intent_fingerprint) === clean(expected.intent_fingerprint);
  return { outcome: matches ? "committed_exact" : "conflict", row };
}

async function currentEntityRow(
  supabase: SupabaseClient,
  table: string,
  id: string,
): Promise<JsonMap> {
  const { data, error } = await supabase.from(table).select("*").eq("id", id).maybeSingle();
  if (error || !data) throw new GatewayError(503, "reconcile_current_row_unavailable");
  return data as JsonMap;
}

async function findReceiptComment(
  supabase: SupabaseClient,
  dedup: string,
  productionCommentId: string,
  nativeCommentId: string,
): Promise<JsonMap | null> {
  const lookups: Array<[string, string]> = [["idempotency_key", dedup], ["id", productionCommentId]];
  if (nativeCommentId) lookups.push(["native_comment_id", nativeCommentId]);
  for (const [column, value] of lookups) {
    const { data, error } = await supabase.from("production_comments")
      .select("*")
      .eq(column, value)
      .maybeSingle();
    if (error) throw new GatewayError(503, "reconcile_comment_unavailable");
    if (data) return data as JsonMap;
  }
  return null;
}

/* One honest answer to "which production_comments row does this identifier
   name?", shared by the three lookup sites below (the reconcile parent, the
   live add parent, and the comment lifecycle lane). Each of them used to run
   `.or(id.eq.X,native_comment_id.eq.X).limit(2)` and then test `length !== 1`,
   which cannot tell "no such row" from "two rows" -- so a missing parent was
   reported as an ambiguity the caller could never resolve.

   `id` is the primary key and `native_comment_id` carries a partial UNIQUE
   index (migrations/2026-07-12-production-comments.sql:115-117), so at most one
   row can match on each side and a two-row result requires one row's
   native_comment_id to equal a DIFFERENT row's id. That is reachable because
   the gateway only shape-checks the identifier a caller supplies. Resolve it
   the way production_comment_upsert already resolves the same question in the
   same migration (:272-300): an ORDERED fallback, first hit wins, with the
   exact primary key ranked first -- a native_comment_id hit never outranks an
   id hit. Only a result that is still not one row after that tie-break is
   genuinely ambiguous.

   The states are returned rather than thrown because the three callers answer
   them differently: the parent lookups distinguish 404-shaped from ambiguous,
   and the lifecycle lane deliberately collapses every non-match into one
   non-enumerating 403. */
type CommentRefResolution =
  | { state: "found"; row: JsonMap }
  | { state: "missing" }
  | { state: "ambiguous" }
  | { state: "unavailable" };

async function resolveCommentByRef(
  supabase: SupabaseClient,
  ref: string,
  select: string,
): Promise<CommentRefResolution> {
  const { data, error } = await supabase.from("production_comments")
    .select(select)
    .or(`id.eq.${ref},native_comment_id.eq.${ref}`)
    .limit(2);
  if (error) return { state: "unavailable" };
  const rows = (Array.isArray(data) ? data : []) as JsonMap[];
  if (rows.length === 1) return { state: "found", row: rows[0] };
  if (rows.length === 0) return { state: "missing" };
  const primaryKeyHits = rows.filter(row => clean(row.id) === ref);
  if (primaryKeyHits.length === 1) return { state: "found", row: primaryKeyHits[0] };
  return { state: "ambiguous" };
}

function canonicalCommentMatchesReceipt(
  value: unknown,
  expected: JsonMap,
  outboxCommentId: unknown,
): boolean {
  const comment = parseJson(value);
  const canonicalId = clean(comment.id);
  return canonicalId !== ""
    && clean(outboxCommentId) === canonicalId
    && clean(comment.idempotency_key) === clean(expected.idempotency_key)
    && clean(comment.deliverable_id) === clean(expected.deliverable_id)
    && clean(comment.batch_id) === clean(expected.batch_id)
    && clean(comment.client_slug) === clean(expected.client_slug)
    && normalizeTeam(comment.team) === normalizeTeam(expected.team)
    && clean(comment.author_key) === clean(expected.author_key)
    && clean(comment.native_comment_id) === clean(expected.native_comment_id);
}

type CommentAddIntent = {
  dedup: string;
  fingerprint: string;
  productionCommentId: string;
  nativeCommentId: string;
  suppliedNativeId: string;
  commentBody: string;
  audience: string;
  parentId: string;
  component: string;
  isTweak: boolean;
  round: number | null;
  expectedOperationPayload: JsonMap;
  expectedComment: JsonMap;
};

// Rebuilds the identity, dedup key and fingerprint an accepted comment add
// carried, from the same request bytes. Shared by the reconcile reader and the
// Calendar feedback recovery lane so neither can drift from the write path.
async function reconstructCommentAdd(
  supabase: SupabaseClient,
  body: JsonMap,
  surface: string,
  requestId: string,
  entity: Entity,
  id: string,
  targetClientSlug: string,
  team: string,
  principal: Principal,
  historicalLegacyParity: boolean,
): Promise<CommentAddIntent> {
  const commentInput = parseJson(body.comment);
  // This reader reconstructs add receipts only. Never certify a lifecycle
  // request by silently treating its action/CAS as the earlier add.
  if (normalizeCommentAction(commentInput.action || "add") !== "add") {
    throw new GatewayError(400, "reconcile_operation_unsupported");
  }
  const commentBody = String(commentInput.body == null ? body.body || "" : commentInput.body).trim();
  if (!commentBody || commentBody.length > MAX_COMMENT_BODY) {
    throw new GatewayError(400, "invalid_comment_body");
  }
  let audience = principal.kind === "client" ? "client" : lower(commentInput.audience || "internal");
  if (!["internal", "client"].includes(audience)) throw new GatewayError(400, "invalid_comment_audience");
  const suppliedNativeId = clean(commentInput.native_comment_id);
  if (suppliedNativeId
      && (!(surface === "calendar" || surface === "sxr")
        || !/^[a-zA-Z0-9][a-zA-Z0-9:_-]{1,199}$/.test(suppliedNativeId))) {
    throw new GatewayError(400, "invalid_native_comment_id");
  }
  const dedup = suppliedNativeId
    ? dedupKey("comment", entity, id, `native:${suppliedNativeId}`)
    : dedupKey("comment", entity, id, requestId);
  const rawParentId = clean(commentInput.parent_id);
  let parentId = rawParentId;
  if (rawParentId) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9:_-]{1,199}$/.test(rawParentId)) {
      throw new GatewayError(400, "invalid_comment_parent");
    }
    // Resolve the parent honestly: "no such row" and "two rows" are not the
    // same answer and must not share a code. See resolveCommentByRef.
    const parentMatch = await resolveCommentByRef(
      supabase, rawParentId, "id,native_comment_id,deliverable_id,batch_id,client_slug,audience",
    );
    if (parentMatch.state === "unavailable") {
      throw new GatewayError(503, "comment_parent_lookup_unavailable");
    }
    if (parentMatch.state === "missing") {
      // The thread this reply names does not exist here. Deterministic: no
      // reload and no retry can conjure it, so it gets its own code rather
      // than borrowing the ambiguity one.
      throw new GatewayError(409, "comment_parent_not_found");
    }
    if (parentMatch.state === "ambiguous") {
      throw new GatewayError(409, "comment_parent_ambiguous");
    }
    const parent = parentMatch.row;
    if (clean(parent.client_slug) !== targetClientSlug
        || clean(parent.deliverable_id) !== (entity === "deliverable" ? id : "")
        || clean(parent.batch_id) !== (entity === "batch" ? id : "")
        || (principal.kind === "client" && clean(parent.audience) !== "client")) {
      throw new GatewayError(403, "comment_parent_forbidden");
    }
    parentId = clean(parent.id);
    // A reply is part of the resolved canonical thread. Its visibility is
    // inherited server-side and cannot be widened or hidden by caller input.
    audience = lower(parent.audience) === "client" ? "client" : "internal";
  }
  const productionCommentId = suppliedNativeId
    ? await deterministicNativeId("pc", `${entity}:${id}`, suppliedNativeId)
    : await deterministicNativeId("pc", requestId, `${entity}:${id}:production`);
  const nativeCommentId = suppliedNativeId || productionCommentId;
  const round = commentRoundOrRefuse(commentInput.round);
  const fingerprint = await commentAddFingerprint({
    operation: "comment", entity, id,
    ...(suppliedNativeId ? {} : { requestId, surface, legacyParity: historicalLegacyParity }),
    actorKey: principal.actorKey,
    comment: {
      body: commentBody,
      audience,
      native_comment_id: nativeCommentId,
      parent_id: parentId || null,
      component: clean(commentInput.component) || null,
      is_tweak: commentInput.is_tweak === true,
      round,
    },
  });
  const expectedOperationPayload = { body: commentBody };
  const expectedComment = {
    id: productionCommentId,
    idempotency_key: dedup,
    deliverable_id: entity === "deliverable" ? id : null,
    batch_id: entity === "batch" ? id : null,
    client_slug: targetClientSlug,
    team,
    author_key: principal.actorKey,
    native_comment_id: nativeCommentId,
  };
  return {
    dedup,
    fingerprint,
    productionCommentId,
    nativeCommentId,
    suppliedNativeId,
    commentBody,
    audience,
    parentId,
    component: clean(commentInput.component) || "",
    isTweak: commentInput.is_tweak === true,
    round,
    expectedOperationPayload,
    expectedComment,
  };
}

async function reconcileEntityOperation(
  supabase: SupabaseClient,
  body: JsonMap,
  operation: string,
  surface: string,
  requestId: string,
  sourceEditedAt: string,
  entity: Entity,
  id: string,
  table: string,
  targetClientSlug: string,
  team: string,
  principal: Principal,
): Promise<Response> {
  if (operation !== "status"
      && operation !== "description"
      && operation !== "comment"
      && operation !== "attachment") {
    throw new GatewayError(400, "reconcile_operation_unsupported");
  }
  const historicalLegacyParity = body.legacy_parity === true;
  const authority = principal.testOnly ? "syncview" : await authorityFor(supabase, team);
  const authorityReadAt = new Date().toISOString();
  let dedup = dedupKey(operation, entity, id, requestId);
  let fingerprint = "";
  let canonicalComment: JsonMap | null = null;
  let productionCommentId = "";
  let nativeCommentId = "";
  let expectedOperationPayload: JsonMap = {};
  let expectedComment: JsonMap | null = null;

  if (operation === "status") {
    if (entity !== "deliverable") throw new GatewayError(400, "unsupported_batch_operation");
    const nextStatus = lower(body.status || parseJson(body.patch).status);
    if (!DELIVERABLE_STATUSES.includes(nextStatus)) throw new GatewayError(400, "invalid_status");
    if (principal.kind === "client"
        && !clientOperationAllowed("status", "client_approval", nextStatus)) {
      throw new GatewayError(403, "operation_forbidden");
    }
    fingerprint = await intentFingerprint({
      operation, entity, id, requestId, surface, legacyParity: historicalLegacyParity,
      actorKey: principal.actorKey,
      patch: { status: nextStatus, status_at: sourceEditedAt },
    });
    expectedOperationPayload = { status: nextStatus };
  } else if (operation === "description") {
    if (entity !== "deliverable") throw new GatewayError(400, "unsupported_batch_operation");
    if (principal.kind === "client") throw new GatewayError(403, "operation_forbidden");
    const descriptionValue = body.description !== undefined
      ? body.description
      : parseJson(body.patch).description;
    const description = canonicalDescription(descriptionValue);
    if (description == null) throw new GatewayError(400, "invalid_description");
    fingerprint = await intentFingerprint({
      operation, entity, id, requestId, surface, legacyParity: historicalLegacyParity,
      actorKey: principal.actorKey,
      patch: { brief: description },
    });
    expectedOperationPayload = { description };
  } else if (operation === "attachment") {
    if (entity !== "deliverable") throw new GatewayError(400, "unsupported_batch_operation");
    // A client never attaches. The team check is now "a team this system can
    // project an artifact for" rather than graphics alone: the database learned
    // the video projection in 2026-08-30-artifact-video-projection.sql, which
    // must be applied before this function is deployed.
    if (principal.kind === "client" || !ARTIFACT_TEAMS.has(team)) {
      throw new GatewayError(403, "operation_forbidden");
    }
    const fileUrl = canonicalArtifactUrl(
      body.file_url !== undefined ? body.file_url : parseJson(body.patch).file_url,
    );
    if (!fileUrl) throw new GatewayError(400, "invalid_artifact_url");
    fingerprint = await intentFingerprint({
      operation, entity, id, requestId, surface, legacyParity: historicalLegacyParity,
      actorKey: principal.actorKey,
      patch: { file_url: fileUrl },
    });
    expectedOperationPayload = { url: fileUrl };
  } else {
    const intent = await reconstructCommentAdd(
      supabase, body, surface, requestId, entity, id, targetClientSlug, team, principal, historicalLegacyParity,
    );
    dedup = intent.dedup;
    fingerprint = intent.fingerprint;
    productionCommentId = intent.productionCommentId;
    nativeCommentId = intent.nativeCommentId;
    expectedOperationPayload = intent.expectedOperationPayload;
    expectedComment = intent.expectedComment;
  }

  const outbound: JsonMap = {
    entity: operation === "comment" ? "comment" : entity,
    entity_id: id,
    operation,
    legacy_parity: historicalLegacyParity,
    test_only: principal.testOnly,
    payload: { ...expectedOperationPayload, _intent_fingerprint: fingerprint },
  };
  const receipt = await readOutboxReceipt(
    supabase,
    dedup,
    dedupExpectation(principal, team, sourceEditedAt, outbound, fingerprint),
  );

  if (operation === "comment") {
    canonicalComment = await findReceiptComment(supabase, dedup, productionCommentId, nativeCommentId);
    if (receipt.outcome === "committed_exact") {
      if (!canonicalComment || !expectedComment
          || !canonicalCommentMatchesReceipt(
            canonicalComment,
            expectedComment,
            receipt.row?.comment_id,
          )) {
        receipt.outcome = "conflict";
      }
    } else if (canonicalComment) {
      // Comment/outbox creation is one transaction. A row without its exact
      // receipt is either a native-id collision or inconsistent durable state.
      receipt.outcome = "conflict";
    }
  }

  const current = await currentEntityRow(supabase, table, id);
  const receiptPublic = receipt.row ? {
    id: Number(receipt.row.id) || null,
    dedup_key: dedup,
    status: clean(receipt.row.status) || null,
    source_edited_at: clean(receipt.row.source_edited_at) || null,
    legacy_parity: receipt.row.legacy_parity === true,
    test_only: receipt.row.test_only === true,
    attempts: Number(receipt.row.attempts || 0),
    processed_at: clean(receipt.row.processed_at) || null,
  } : null;
  const response: JsonMap = {
    ok: receipt.outcome !== "conflict",
    reconcile_only: true,
    outcome: receipt.outcome,
    authority,
    authority_read_at: authorityReadAt,
    historical_legacy_parity: historicalLegacyParity,
    row: operation === "description"
      ? publicDescriptionRow(current)
      : operation === "attachment"
        ? publicArtifactRow(current)
        : publicRow(current),
    receipt: receiptPublic,
    comment: receipt.outcome === "committed_exact" && canonicalComment
      ? publicComment(canonicalComment, principal)
      : null,
  };
  return json(
    receipt.outcome === "conflict" ? { ...response, error: "intent_conflict" } : response,
    receipt.outcome === "conflict" ? 409 : 200,
  );
}

function configuredTestProjectIds(): Set<string> {
  return new Set(clean(Deno.env.get("B4_TEST_PROJECT_IDS"))
    .split(",")
    .map(clean)
    .filter(Boolean));
}

function configuredTestProjectForTeam(team: string): string {
  const raw = clean(Deno.env.get("B4_TEST_PROJECT_BY_TEAM"));
  const configured = parseJson(raw || "{}");
  const normalizedTeam = normalizeTeam(team);
  const jsonValue = clean(configured[normalizedTeam]);
  if (jsonValue) return jsonValue;
  for (const entry of raw.split(",")) {
    const separator = entry.indexOf(":");
    if (separator < 1) continue;
    if (normalizeTeam(entry.slice(0, separator)) === normalizedTeam) {
      return clean(entry.slice(separator + 1));
    }
  }
  return "";
}

async function parentRouteForAppend(
  supabase: SupabaseClient,
  batch: JsonMap,
  clientSlug: string,
  team: string,
  projectId: string,
  principal: Principal,
  legacyParity: boolean,
  validateExternal = true,
  nativeEpoch = "",
): Promise<JsonMap> {
  if (nativeEpoch) return { parent_linear_issue_id: null, depends_on_id: null, dependency_dedup_key: null };
  const directIds = parentIdsForTeam(batch.linear_parent_ids, team);
  if (directIds.length > 1) throw new GatewayError(409, "batch_parent_mapping_ambiguous");
  const { data, error } = await supabase.from("mirror_outbox")
    .select("id,dedup_key,status,entity,entity_id,operation,client_slug,team,payload,linear_result,test_only,legacy_parity")
    .eq("entity", "batch")
    .eq("entity_id", clean(batch.id))
    .eq("operation", "create")
    .eq("client_slug", clientSlug)
    .eq("team", normalizeTeam(team))
    .eq("test_only", principal.testOnly)
    .eq("legacy_parity", legacyParity);
  if (error) throw new GatewayError(503, "batch_parent_lookup_unavailable");
  const candidates = ((data || []) as JsonMap[]).filter(row => {
    const payload = parseJson(row.payload);
    if (clean(payload._native_intake_epoch)) return false;
    const eligibleStatuses = validateExternal
      ? ["pending", "failed", "shadow_ok", "written"]
      : ["pending", "failed", "shadow_ok", "written", "skipped", "stale"];
    return clean(payload.project_id) === projectId
      && row.test_only === principal.testOnly
      && row.legacy_parity === legacyParity
      && eligibleStatuses.includes(lower(row.status));
  });
  if (candidates.length > 1) throw new GatewayError(409, "batch_parent_mapping_ambiguous");
  if (candidates.length === 1) {
    const parent = candidates[0];
    const dependencyId = Number(parent.id);
    const dependencyDedup = clean(parent.dedup_key);
    if (!Number.isSafeInteger(dependencyId) || dependencyId < 1 || !dependencyDedup) {
      throw new GatewayError(409, "batch_parent_mapping_missing");
    }
    const result = parseJson(parent.linear_result);
    const writtenParentId = clean(
      result.issue_id || result.linear_issue_id || parseJson(result.issue).id,
    );
    if (directIds.length === 1 && writtenParentId !== directIds[0]) {
      throw new GatewayError(409, "batch_parent_mapping_ambiguous");
    }
    if (validateExternal && lower(parent.status) === "written") {
      if (!writtenParentId) throw new GatewayError(409, "batch_parent_mapping_missing");
      // Validating a written Linear parent needed a Linear read, which this
      // function no longer makes (B2 Slice 8). Fail closed instead.
      throw new GatewayError(409, "legacy_intake_native_epoch_required");
    }
    // A native batch keeps its original team-parent dependency forever. This
    // is stable across pending -> written/linkage and therefore keeps an exact
    // child retry's route and intent fingerprint unchanged.
    return {
      parent_linear_issue_id: null,
      depends_on_id: dependencyId,
      dependency_dedup_key: dependencyDedup,
    };
  }
  if (directIds.length === 1) {
    // Validate against the team that OWNS the parent issue, not the team
    // asking for it. One Linear issue serves every team a card has, recorded
    // under each team key with owner_team stamped -- so a thumbnail appended
    // to a batch whose only parent is a video issue was being refused for the
    // sole reason that a video issue is not a graphics issue. An unstamped
    // (older) map yields "" and validates exactly as it did before.
    if (validateExternal) {
      // No Linear read is available to validate the parent (B2 Slice 8).
      throw new GatewayError(409, "legacy_intake_native_epoch_required");
    }
    return { parent_linear_issue_id: directIds[0], depends_on_id: null, dependency_dedup_key: null };
  }
  throw new GatewayError(409, "batch_parent_mapping_missing");
}

/*
 * The attribution stamp for an intake-created row.
 *
 * WHY IT IS WRITTEN HERE, with no Linear issue yet.
 * `intake_create` builds a purely native row; the Linear issue is created later
 * by `linear-outbound`, which links it with
 *
 *   linear_raw: { ...raw, issue: completeIssue }        linear-outbound:770
 *
 * That SPREADS whatever `linear_raw` already holds. So a stamp written at
 * intake survives the drain untouched, and `linear-outbound` — the flip-night
 * lane — needs no change at all. Writing it there instead would have meant
 * porting the roster lookup into the drain, which is the riskiest function in
 * the estate to touch before a cutover.
 *
 * WHY IT MIRRORS f200 RATHER THAN ALWAYS CLAIMING `resolved`.
 * `projectForIntake` returns an env-configured project for TEST principals,
 * which need not appear in any client's `linear_project_ids`. Stamping
 * `resolved` off that would assert an ownership the roster cannot confirm —
 * the same over-claim that produces `attribution_repair_sentinel_mismatch`. So
 * the claim is only `resolved` when the roster actually maps the project, and
 * otherwise records the honest `direct_project_unmapped` state that the
 * reconciler independently computes.
 *
 * `mapping_revision` stays empty on purpose: it is a hash over the entire
 * roster, so a writer that stamped the live value would go stale estate-wide
 * on the next onboarding. Nothing gates on it — see
 * docs/audits/2026-08-05-attribution-stamp-soak-signal.md.
 */
function nativeIntakeProjectIdsForTeam(client: ClientRow, team: string): string[] {
  // Native ownership is an explicit reviewed per-team map. A malformed value
  // is not a compatibility fallback: it leaves admission at the normal
  // project_mapping_missing/ambiguous boundary.
  return projectIdsForTeam(client.native_project_ids, team)
    .filter(id => /^svproj_[a-z0-9_-]+$/i.test(id));
}

function intakeAttribution(client: ClientRow, team: string, projectId: string, nativeEpoch = ""): JsonMap {
  /*
   * The RECONCILER's rule, not intake's. `attributionProjectIds` is team-blind,
   * matching `buildProjectIndex`; `projectIdsForTeam` is team-aware and is
   * correct for ROUTING a new item, not for deciding what the roster maps.
   * Using the stricter one here stamped `needs_attribution` on rows the
   * reconciler resolved, guaranteeing a permanent diff.
   */
  const nativeMapped = nativeIntakeProjectIdsForTeam(client, team).includes(projectId);
  const mapped = attributionProjectIds(client.linear_project_ids).includes(projectId);
  const base: JsonMap = {
    schema: "syncview_attribution_v1",
    state: "needs_attribution",
    client_slug: null,
    owner_kind: null,
    source: "none",
    project_id: null,
    direct_project_id: projectId || null,
    ancestor_issue_id: null,
    ancestor_distance: null,
    mapping_revision: "",
    repair_required: true,
    reason: projectId ? "direct_project_unmapped" : "no_mapped_project_or_explicit_classification",
  };
  // f200 attaches this whenever a direct project resolves to no owner
  // (`f200-attribution.js:342`, surfaced at `:406`). Without it the stamp and
  // the recomputation differ by exactly one key on every unmapped row.
  if (!mapped && !nativeMapped && projectId) base.unmapped_project_ids = [projectId];
  if (!mapped && !nativeMapped) return base;
  if (nativeMapped) {
    return {
      ...base,
      state: "resolved",
      client_slug: clean(client.slug),
      owner_kind: lower(client.kind || "client"),
      // This project identity is native; never label it as a Linear direct
      // project or make the legacy attribution reconciler repair it as one.
      source: "native_intake_project",
      project_id: projectId,
      // A persisted native source is tied to the accepted epoch, not a later
      // runtime flag read. The browser uses this only with the exact reviewed
      // native mapping; it is never provider evidence.
      native_epoch: clean(nativeEpoch),
      repair_required: false,
      reason: "native_intake_project_mapped",
    };
  }
  if (nativeEpoch) {
    return {
      ...base,
      state: "resolved",
      client_slug: clean(client.slug),
      owner_kind: lower(client.kind || "client"),
      // Existing clients keep their reviewed per-team Linear project id as a
      // stable routing identity after native admission. The accepted epoch is
      // the proof that no provider lookup or later Linear mirror is required.
      source: "native_intake_legacy_project",
      project_id: projectId,
      native_epoch: clean(nativeEpoch),
      repair_required: false,
      reason: "native_intake_legacy_project_mapped",
    };
  }
  return {
    ...base,
    state: "resolved",
    client_slug: clean(client.slug),
    owner_kind: lower(client.kind || "client"),
    source: "direct_project",
    project_id: projectId,
    repair_required: false,
    reason: "direct_project_mapped",
  };
}

// Server-only admission. An unreadable flag or receipt is not provider fallback.
// Existing manifests/receipts choose their original epoch before provider reads.
async function intakeEpochs(
  supabase: SupabaseClient, principal: Principal, requestId: string,
  rootBatchId: string, teams: string[], dedups: string[],
): Promise<Record<string, string>> {
  const result = parseJson(await rpc(supabase, "production_intake_epoch_read", {
    p_request_id: requestId, p_batch_id: rootBatchId,
    p_client_slug: principal.clientSlug, p_actor_key: principal.actorKey,
    p_role: principal.actorRole, p_auth_kind: principal.kind,
    p_teams: teams, p_dedups: dedups,
  }));
  if (teams.some(team => typeof result[team] !== "string")) {
    throw new GatewayError(503, "authority_unavailable");
  }
  return result as Record<string, string>;
}

function intakeEpochPayload(epoch: string, requestId: string): JsonMap {
  // Empty is also persisted: a later flag flip cannot convert provider work.
  return { _native_intake_epoch: epoch, _native_intake_request: requestId };
}

async function providerDrainPlans(supabase: SupabaseClient, plans: JsonMap[]): Promise<JsonMap[]> {
  if (!plans.length) return plans;
  const { data, error } = await supabase.from("mirror_outbox")
    .select("dedup_key,payload").in("dedup_key", plans.map(plan => clean(plan.dedup_key)));
  if (error || !data) throw new GatewayError(503, "idempotency_lookup_unavailable");
  const receipts = new Map((data as JsonMap[]).map(row => [clean(row.dedup_key), row]));
  return plans.filter(plan => {
    const receipt = receipts.get(clean(plan.dedup_key));
    if (!receipt) throw new GatewayError(500, "outbox_checkpoint_missing");
    return !clean(parseJson(receipt.payload)._native_intake_epoch);
  });
}

async function projectForIntake(client: ClientRow, team: string, principal: Principal, nativeEpoch = ""): Promise<string> {
  if (principal.testOnly) {
    const projectId = configuredTestProjectForTeam(team);
    const allowlist = configuredTestProjectIds();
    if (!projectId) {
      throw new GatewayError(503, "test_project_mapping_unavailable");
    }
    if (!allowlist.has(projectId)) throw new GatewayError(403, "test_project_scope_required");
    if (nativeEpoch) return projectId;
    // A non-native route could only be proven by reading the Linear project;
    // production-write makes no Linear reads (B2 Slice 8).
    throw new GatewayError(409, "legacy_intake_native_epoch_required");
  }
  const tagged = projectIdsForTeam(client.linear_project_ids, team);
  if (tagged.length > 1) throw new GatewayError(409, "project_mapping_ambiguous");
  if (tagged.length === 1) {
    if (nativeEpoch) return tagged[0];
    throw new GatewayError(409, "legacy_intake_native_epoch_required");
  }
  if (nativeEpoch) {
    // A native route is eligible only after there are zero explicit legacy
    // routes for this team. This preserves every accepted provider-era or
    // legacy-retry identity and prevents an onboarding edit from silently
    // swapping a Linear project for an existing request.
    const native = nativeIntakeProjectIdsForTeam(client, team);
    if (native.length > 1) throw new GatewayError(409, "project_mapping_ambiguous");
    if (native.length === 1) return native[0];
  }
  // Real-client intake never guesses from a display name or an untagged list.
  // The read-only census may propose exact-name candidates to the owner, but
  // production create remains blocked until the reviewed per-team mapping is
  // persisted on the client row.
  throw new GatewayError(409, "project_mapping_missing");
}

function teamIdFor(team: string): string {
  return clean(Deno.env.get(normalizeTeam(team) === "graphics"
    ? "LINEAR_GRAPHICS_TEAM_ID"
    : "LINEAR_VIDEO_TEAM_ID"));
}

// F94 — the eligible-assignee projection. B2 Slice 8 retired the provider
// (Linear) half: no Linear read is made, no eligibility flag is consulted, and
// every lane is the native lane.
async function assigneeEligibilityContext(
  _supabase: SupabaseClient,
  _needsProvider: boolean,
  _nativeEpoch = "",
): Promise<{ providerMappingRequired: boolean; providerActiveFor: (id: string) => boolean | null }> {
  // Forced native lane (B2 Slice 8): no provider mapping is required and no
  // provider (Linear) read is ever made, whatever the eligibility flag says.
  return { providerMappingRequired: false, providerActiveFor: () => null };
}

async function assigneeRosterRow(
  supabase: SupabaseClient,
  assigneeId: string,
): Promise<JsonMap | null> {
  const { data, error } = await supabase.from("team_members")
    .select("id,name,role,team,active,linear_user_id")
    .eq("id", assigneeId)
    .maybeSingle();
  if (error) throw new GatewayError(503, "assignee_lookup_unavailable");
  return (data || null) as JsonMap | null;
}

// The one enforcement point every assignment lane shares. It runs before the
// native state write and before any outbox row exists, so an ineligible or
// unmirrorable target can no longer be committed and then fail asynchronously.
async function assertEligibleAssignee(
  supabase: SupabaseClient,
  assigneeId: string,
  team: string,
  nativeEpoch = "",
): Promise<{ id: string; linearUserId: string } | null> {
  // Null unassignment is not a candidate: no roster, policy or provider read.
  if (!assigneeId) return null;
  const member = await assigneeRosterRow(supabase, assigneeId);
  const context = await assigneeEligibilityContext(supabase, !!member, nativeEpoch);
  const verdict = assigneeEligibility(member, team, {
    providerMappingRequired: context.providerMappingRequired,
    providerActive: context.providerActiveFor(canonicalLinearUserId(member && member.linear_user_id)),
  });
  if (!verdict.eligible) {
    // Missing, inactive, cross-team, and role-incompatible targets share a 403
    // so the picker cannot be used to enumerate the roster; unmirrorable ones
    // keep the existing 409 conflict shape.
    throw verdict.reason === "assignee_mapping_unavailable"
        || verdict.reason === "assignee_provider_inactive"
        || verdict.reason === "assignee_provider_unverified"
      ? new GatewayError(409, verdict.reason)
      : new GatewayError(403, verdict.reason === "assignee_role_incompatible"
        ? "assignee_role_incompatible"
        : "assignee_out_of_scope");
  }
  return { id: clean(member!.id), linearUserId: verdict.linear_user_id };
}

async function validateAssignee(
  supabase: SupabaseClient,
  assigneeId: string,
  team: string,
): Promise<void> {
  await assertEligibleAssignee(supabase, assigneeId, team);
}

async function mappedCreateAssignees(
  supabase: SupabaseClient,
  team: string,
  nativeEpoch = "",
): Promise<JsonMap[]> {
  const normalizedTeam = normalizeTeam(team);
  if (!normalizedTeam) throw new GatewayError(400, "invalid_team");
  const { data, error } = await supabase.from("team_members")
    .select("id,name,role,team,active,linear_user_id")
    .eq("active", true)
    .eq("team", normalizedTeam);
  if (error) throw new GatewayError(503, "assignee_lookup_unavailable");
  const rows = (data || []) as JsonMap[];
  const context = await assigneeEligibilityContext(supabase, rows.length > 0, nativeEpoch);
  return eligibleAssigneeProjection(rows, normalizedTeam, {
    providerMappingRequired: context.providerMappingRequired,
    providerActiveFor: context.providerActiveFor,
  }) as unknown as JsonMap[];
}

// Existing work has its own receipt/capability; intake admission never decides
// whether an assignee change still owes a provider mirror.
async function existingAssignmentContext(supabase: SupabaseClient, expected: JsonMap): Promise<JsonMap> {
  const { data, error } = await supabase.rpc("production_assignment_context", { p_expected: expected });
  if (error) {
    // Pre-install compatibility requires BOTH an exact missing RPC and a
    // successful absent flag read. A stale schema cache with an installed
    // capability, malformed result or transport failure cannot select Linear.
    if (["PGRST202", "42883"].includes(String(error.code || ""))
        && /production_assignment_context/.test(String(error.message || ""))) {
      const flag = await supabase.from("syncview_runtime_flags").select("value")
        .eq("key", "native_assignment_epochs").maybeSingle();
      if (flag && typeof flag === "object" && !Array.isArray(flag)
          && flag.error === null && flag.data === null) {
        return { epoch: "", replay: false, preinstall: true };
      }
    }
    if (/idempotency_conflict/.test(String(error.message || ""))) throw new GatewayError(409, "idempotency_conflict");
    if (/assignment_scope_forbidden/.test(String(error.message || ""))) throw new GatewayError(403, "assignment_scope_forbidden");
    throw new GatewayError(503, "authority_unavailable");
  }
  const context = parseJson(data);
  if (context.contract !== "existing-assignment-v1" || typeof context.epoch !== "string"
      || typeof context.replay !== "boolean"
      || (context.epoch !== "" && !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(context.epoch))) {
    throw new GatewayError(503, "authority_unavailable");
  }
  return context;
}

async function existingAssignmentOptions(supabase: SupabaseClient, team: string, epoch: string): Promise<JsonMap[]> {
  if (!epoch) return await mappedCreateAssignees(supabase, team);
  const result = await supabase.from("team_members")
    .select("id,name,role,team,active,linear_user_id", { count: "exact" })
    .eq("active", true).eq("team", team).order("id", { ascending: true }).limit(5000);
  if (result.error || !Array.isArray(result.data) || !Number.isSafeInteger(result.count)
      || result.count !== result.data.length) throw new GatewayError(503, "assignee_lookup_unavailable");
  return eligibleAssigneeProjection(result.data, team, { providerMappingRequired: false }) as unknown as JsonMap[];
}

/*
 * THE INTAKE POOL, PER LANE.
 *
 * Native lane (a non-empty server-resolved epoch): the SAME contract the
 * explicit path enforces through assertEligibleAssignee, applied to the
 * automatic choice -- active, exact team, exact creative role
 * (CREATIVE_ROLE_BY_TEAM), mapping optional. The first draft of this pool
 * admitted every active same-team role natively, so an active unmapped SMM
 * marked as the sole graphics default was assigned (caught by the independent
 * 2026-09-05 review; PR1302 refused it). The eligibility flag is not read here
 * either: nothing on a native lane depends on it.
 *
 * Provider lane: the ORIGINAL automatic contract, unchanged from before this
 * draft -- every active same-team row with a stored linear_user_id, no flag
 * read, role decided by the caller exactly as it always was (video picks
 * editors, graphics picks the single default_for_team row among mapped
 * members). The first draft routed this filter through the eligibility flag,
 * which under the exact retired value admitted unmapped automatic candidates
 * the base always excluded; that widening is withdrawn. The flag's retirement
 * value keeps its pre-existing meaning on the explicit path only.
 *
 * Ordering (name, then id) is the same on both lanes.
 */
async function intakeAssigneePool(
  supabase: SupabaseClient,
  team: string,
  nativeEpoch = "",
): Promise<JsonMap[]> {
  const { data, error } = await supabase.from("team_members")
    .select("id,name,role,team,linear_user_id,default_for_team,active,auto_assign_opt_out")
    .eq("active", true)
    .eq("team", team);
  if (error) throw new GatewayError(503, "assignee_lookup_unavailable");
  const rows = (data || []) as JsonMap[];
  // nativeIntakePool is also what nativeAssigneeCatalogReadiness counts, so the
  // dry-run and the gateway answer from one pool.
  if (assigneeLaneFor(nativeEpoch) === "native") return nativeIntakePool(rows, team) as JsonMap[];
  return rows.filter(member => clean(member.linear_user_id))
    .sort((left, right) => clean(left.name).localeCompare(clean(right.name)) || clean(left.id).localeCompare(clean(right.id)));
}

async function autoAssigneeForIntake(supabase: SupabaseClient, team: string, nativeEpoch = ""): Promise<string> {
  const normalizedTeam = normalizeTeam(team);
  const members = await intakeAssigneePool(supabase, normalizedTeam, nativeEpoch);
  if (normalizedTeam === "graphics") {
    const defaults = members.filter(member => member.default_for_team === true);
    if (defaults.length !== 1) throw new GatewayError(409, "graphics_default_assignee_unavailable");
    return clean(defaults[0].id);
  }

  const allEditors = members.filter(member => lower(member.role) === "editor");
  /*
   * Opt-out is about AUTOMATIC picks only (owner request 2026-09-14: an
   * outsourced editor should not receive work nobody deliberately gave them).
   * An explicit override still goes through assertEligibleAssignee, which does
   * not consult this flag, so the person stays fully assignable by hand.
   *
   * If the flag would empty the pool we ignore it and use everyone: a roster
   * where every editor opted out must not turn every submission into a 409.
   */
  const available = allEditors.filter(member => member.auto_assign_opt_out !== true);
  const editors = available.length ? available : allEditors;
  if (!editors.length) throw new GatewayError(409, "video_assignee_pool_unavailable");
  /*
   * "Freest" has to mean free NOW.
   *
   * This counted every video row that was not a duplicate — including work
   * finished, approved and posted months ago. So the load never fell, and the
   * pick drifted permanently toward whoever joined the roster most recently
   * rather than whoever actually has room this week. It read as a balancer and
   * behaved as a seniority ranking.
   *
   * Counting only work that is still on someone's plate is also what the owner
   * asked the Create Post picker to show (2026-08-24: "by default it should be
   * the one that's the freest"). The UI names the person it is about to assign,
   * so this number is now visible to whoever creates a post — which is the
   * other reason it had to stop being a lifetime tally.
   */
  const counted = await intakeOpenLoad(supabase, "video", "assignee_load_unavailable");
  /*
   * A BATCH PARENT IS NOT ON ANYONE'S PLATE.
   *
   * Measured 2026-08-27: 75 of 535 open deliverable rows are batch parent
   * issues — the container that titles a batch and carries its brief — about
   * 30 of them assigned to a person. Counting them here charged an editor for
   * a row nobody can complete, so the "freest" pick drifted toward whoever
   * happened to hold fewer briefs, not fewer videos. A row is a parent when
   * some other row names its issue as `raw_issue_parent_id`; children may sit
   * in any status, so the parent set is read over the whole team rather than
   * derived from the open rows alone.
   *
   * The exclusion now happens inside the same SQL aggregate as the count, so
   * the two populations can no longer disagree and there is no second read to
   * degrade. It also ends this path's older hazard in the other direction: the
   * open-work read here had no completeness check, so once the live population
   * passed PostgREST's 1,000-row cap it had been balancing on a silently
   * truncated count. One aggregate, or a refusal.
   */
  const load = new Map(editors.map(member =>
    [clean(member.id), Number(counted.get(clean(member.id)) || 0)]));
  editors.sort((left, right) =>
    Number(load.get(clean(left.id)) || 0) - Number(load.get(clean(right.id)) || 0)
    || clean(left.name).localeCompare(clean(right.name))
    || clean(left.id).localeCompare(clean(right.id))
  );
  return clean(editors[0].id);
}

/*
 * SUBMIT-TAB THUMBNAIL TEXT. Restored 2026-08-20 under the owner's ruling:
 * "I want to keep it as before... I just don't want that to affect a parent
 * issue or a video issue. I just want it to work when someone submits it
 * through the submit tab."
 *
 * HISTORY. A generator wrote the graphics child's brief from the client's
 * filming plan (ported from n8n in #810). The owner retired it on 2026-08-17
 * (#1079) after one of his own test posts produced an invented art-direction
 * brief about a real client -- "center frame, confident direct gaze, clean
 * gradient background in deep navy and gold tones" -- wording that appears in
 * no filming plan. The measured cause was NOT the model. The two clients with
 * real plans that day received grounded, plan-quoting text; both failures had
 * an effectively EMPTY plan (the TEST client's exports 7 bytes; another
 * exported 374 bytes of unfilled template) and the old code called the model
 * anyway with nothing to work from, then shipped whatever came back.
 *
 * Every hole that made the retirement necessary is closed here:
 *  1. SUBMIT TAB ONLY -- surface must be "submission". Every invented brief on
 *     2026-08-17 came from surface "calendar" (the create-thumbnail dialog), so
 *     the owner's own constraint excludes the exact surface that failed.
 *  2. NEW BATCHES ONLY -- appends belong to the calendar/samples dialogs.
 *  3. GRAPHICS CHILDREN ONLY, and only where no brief already exists from a
 *     PRIOR ATTEMPT (a resumed submission is never regenerated or reworded).
 *     A caller-supplied NOTE no longer excludes an item (2026-09-08): the note
 *     and the generated line are additive, combined by the caller of this
 *     function rather than filtered here. The result is consumed inside the
 *     existing `team === "graphics"` branch. The batch row is built afterwards
 *     from intakePlan alone and never reads an item brief, and the video
 *     item's brief expression is untouched -- so the parent issue and the
 *     video issue are unreachable from here by construction.
 *  4. A REAL, SERVER-RESOLVED PLAN -- planStatus must be "resolved_server": a
 *     protected server mapping matched, not a link somebody pasted.
 *  5. A SUBSTANTIVE PLAN -- the exported text must clear MIN_PLAN_CHARS. This
 *     is the single condition whose absence caused the incident.
 *  6. GROUNDED OUTPUT -- every significant word the model returns must already
 *     appear in the plan. "gradient", "navy" and "tones" appear in no plan, so
 *     the exact text that caused the retirement cannot survive this check even
 *     if a model produced it again.
 *  7. SHORT AND SINGLE-LINE -- the target is the text ON the thumbnail, so
 *     anything longer than MAX_THUMBNAIL_TEXT_CHARS is dropped, and so is a
 *     line containing \r or \n. The retired output was a paragraph of art
 *     direction; the length cap is the mechanical floor under that drift, and
 *     the line-break check (added for #1361) closes a gap it left: a second
 *     physical line would ride under THUMBNAIL_TEXT_AI_LABEL unlabelled,
 *     indistinguishable from a human note once it landed in a description.
 *  8. NEVER FAILS A SUBMISSION -- a missing secret, transport error, bad JSON,
 *     over-long or ungrounded line yields NO text for that item and the intake
 *     proceeds exactly as it does today, with an honestly empty brief. The
 *     retired version threw 502/503 and refused the whole intake; that
 *     behaviour must not come back.
 *
 * The instruction lives HERE rather than in the old GRAPHIC_TITLE_PROMPT
 * secret. The retired generator's output had silently drifted from the n8n
 * original's short thumbnail titles to art-direction sentences and nobody could
 * see it, because the prompt was invisible to review. It carries no client
 * data, so a public repo is the right place for it.
 */
const MIN_PLAN_CHARS = 500;
const MAX_THUMBNAIL_TEXT_CHARS = 120;
const DEFAULT_THUMBNAIL_TEXT_MODEL = "claude-sonnet-5";
/*
 * Labelled so a generated line can never be mistaken for a brief a person
 * wrote (owner 2026-09-08). Before this, a Submit-tab note meant only for the
 * video editor and a real generated thumbnail title looked identical once
 * either landed in the graphics child's description -- indistinguishable to
 * anyone reading the Linear sub-issue. Applied only where thumbnailText
 * actually produced a line; the empty case stays honestly empty, unlabelled.
 */
const THUMBNAIL_TEXT_AI_LABEL = "Thumbnail title (generated by AI): ";
const THUMBNAIL_TEXT_SYSTEM_PROMPT = [
  "You write the short line of text that appears ON a social-media thumbnail.",
  "You are given one client's filming plan and a list of video numbers.",
  "For each video number requested, return the thumbnail text for that video,",
  "drawn from what the filming plan actually says about that video.",
  "",
  "Rules:",
  "- Use only wording and subject matter the filming plan states. Never introduce a",
  "  fact, name, place, colour, wardrobe detail, camera direction or any art",
  "  direction the plan does not contain.",
  "- Two to six words. It is a headline that goes on the image, not a sentence and",
  "  not a description of what the image should look like.",
  "- If the plan does not clearly cover a requested video number, omit that number.",
  "- Omitting is always correct when you are unsure. A missing line costs nothing;",
  "  an invented one is a defect.",
  "",
  'Return ONLY a JSON array of {"videoNumber": <integer>, "title": <string>}.',
].join("\n");
const THUMBNAIL_TEXT_STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "can", "for", "from",
  "has", "have", "how", "in", "into", "is", "it", "its", "of", "on", "or", "that",
  "the", "their", "them", "then", "they", "this", "to", "was", "were", "what",
  "when", "which", "why", "will", "with", "you", "your",
]);

function normalizedPlanText(value: string): string {
  return lower(value).replace(/[^a-z0-9\s]+/g, " ").replace(/\s+/g, " ");
}

/*
 * Grounding: every SIGNIFICANT word must already appear in the plan. Substring
 * containment rather than whole-word equality is deliberate, so ordinary
 * inflection ("hairstyle" inside "hairstyles") passes while a word the plan
 * never uses cannot. A line with no significant words at all fails -- that
 * prevents a vacuous pass on something like "The Best Of It".
 */
function thumbnailTextGrounded(text: string, plan: string): boolean {
  const significant = normalizedPlanText(text).split(" ")
    .filter(word => word.length >= 4 && !THUMBNAIL_TEXT_STOPWORDS.has(word));
  if (!significant.length) return false;
  return significant.every(word => plan.includes(word));
}

async function submissionThumbnailText(
  supabase: SupabaseClient,
  client: ClientRow,
  batchInput: JsonMap,
  items: JsonMap[],
  existingById: Map<string, JsonMap>,
  deliverableIds: string[],
  gate: {
    surface: string;
    appendToBatch: boolean;
    planStatus: string;
    skipGeneration: boolean;
  },
): Promise<Map<number, string>> {
  const empty = new Map<number, string>();
  // Gates 1, 2, 4 and the test-principal skip. Each returns the empty map, so
  // every downstream brief stays exactly what it is today.
  if (gate.skipGeneration) return empty;
  if (lower(gate.surface) !== "submission") return empty;
  if (gate.appendToBatch === true) return empty;
  if (clean(gate.planStatus) !== "resolved_server") return empty;

  // Gate 3: graphics children with no brief from a PRIOR attempt. A row this
  // request already committed a brief to (a resumed submission) is never
  // regenerated or reworded -- the server does not overwrite its own earlier
  // output. A caller-supplied NOTE no longer excludes an item here (owner
  // ruling 2026-09-08): the note is a baseline the designer always sees, not
  // a signal to skip generation, so it is combined with the generated line
  // by the caller of this function rather than filtered out here.
  const needed = items.map((item, index) => ({ item, index }))
    .filter(({ item }) => normalizeTeam(item.team) === "graphics")
    .filter(({ index }) => !clean(existingById.get(deliverableIds[index])?.brief));
  if (!needed.length) return empty;

  const apiKey = clean(Deno.env.get("GRAPHIC_TITLE_API_KEY"));
  if (!apiKey) return empty;
  const model = clean(Deno.env.get("GRAPHIC_TITLE_MODEL")) || DEFAULT_THUMBNAIL_TEXT_MODEL;

  // Gate 5: the plan must exist and be substantive. Read server-side by slug --
  // filming plans hold internal Doc URLs and stay unreadable to the browser.
  let planText = "";
  try {
    const { data: plan, error } = await supabase.from("filming_plans")
      .select("doc_id")
      .eq("client_slug", client.slug)
      .maybeSingle();
    if (error) return empty;
    const docId = clean(plan && (plan as JsonMap).doc_id);
    if (!docId) return empty;
    const planResponse = await fetch(
      `https://docs.google.com/document/d/${encodeURIComponent(docId)}/export?format=txt`,
    );
    if (!planResponse.ok) return empty;
    planText = (await planResponse.text()).slice(0, 20_000);
  } catch (_error) {
    return empty;
  }
  if (clean(planText).length < MIN_PLAN_CHARS) return empty;
  const plan = normalizedPlanText(planText);

  let providerBody: JsonMap | null = null;
  try {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model,
        max_tokens: 1_000,
        system: THUMBNAIL_TEXT_SYSTEM_PROMPT,
        messages: [{
          role: "user",
          content: JSON.stringify({
            client: client.display_name,
            submissionTitle: clean(batchInput.name),
            notes: clean(batchInput.notes),
            filmingPlan: planText,
            videos: needed.map(({ item, index }) => ({
              videoNumber: Number(item.videoNumber ?? item.number ?? index + 1),
            })),
          }),
        }],
      }),
    });
    if (!response.ok) return empty;
    providerBody = await response.json().catch(() => null) as JsonMap | null;
  } catch (_error) {
    return empty;
  }
  // Gate 8: no provider failure may reach the caller. Every path from here
  // returns a map -- possibly an empty one -- and never throws.
  if (!providerBody || !Array.isArray(providerBody.content)) return empty;

  const text = providerBody.content.map(part => parseJson(part))
    .filter(part => lower(part.type) === "text")
    .map(part => String(part.text || ""))
    .join("\n")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
  } catch (_error) {
    const arrayStart = text.indexOf("[");
    const arrayEnd = text.lastIndexOf("]");
    if (arrayStart < 0 || arrayEnd <= arrayStart) return empty;
    try {
      parsed = JSON.parse(text.slice(arrayStart, arrayEnd + 1));
    } catch (_nestedError) {
      return empty;
    }
  }
  if (!Array.isArray(parsed)) return empty;

  const requestedNumbers = new Set(needed.map(({ item, index }) =>
    Number(item.videoNumber ?? item.number ?? index + 1)
  ));
  const firstByNumber = new Map<number, string>();
  for (const raw of parsed) {
    const row = parseJson(raw);
    const number = row.videoNumber;
    const title = typeof row.title === "string" ? clean(row.title) : "";
    if (typeof number !== "number"
        || !Number.isInteger(number)
        || !requestedNumbers.has(number)
        || !title
        // Gate 7: thumbnail TEXT, not an art-direction paragraph -- one line,
        // never several. clean() only trims the ends, so an embedded
        // newline would survive into generatedLine with only its FIRST
        // physical line carrying THUMBNAIL_TEXT_AI_LABEL; every line after
        // it would land in the description looking like an unlabelled human
        // note (Codex finding on #1361).
        || title.length > MAX_THUMBNAIL_TEXT_CHARS
        || /[\r\n]/.test(title)
        // Gate 6: nothing the plan does not already say.
        || !thumbnailTextGrounded(title, plan)) continue;
    // The first valid line for a requested number wins, so a retry of the same
    // provider response resolves identically.
    if (!firstByNumber.has(number)) firstByNumber.set(number, title);
  }

  const resolved = new Map<number, string>();
  for (const { item, index } of needed) {
    const number = Number(item.videoNumber ?? item.number ?? index + 1);
    const title = firstByNumber.get(number);
    // No fallback text. An item the model skipped, or whose line failed a gate,
    // keeps the empty brief it has today -- honestly empty beats confidently
    // wrong, which is the ruling that retired the previous generator.
    if (title) resolved.set(index, title);
  }
  return resolved;
}

type ProductionCreateScope = {
  principal: Principal;
  client: ClientRow;
  clientSlug: string;
  team: string;
  projectId: string;
  teamId: string;
  authority: "linear" | "syncview";
};

type ProductionCreatePrincipalScope = {
  principal: Principal;
  client: ClientRow;
  clientSlug: string;
  team: string;
};

type ProductionCreateParentRoute = {
  parent: JsonMap;
  batch: JsonMap;
  parentLinearIssueId: string;
  dependsOnId: number | null;
  dependencyDedupKey: string | null;
};

async function productionCreatePrincipalScope(
  supabase: SupabaseClient,
  req: Request,
  body: JsonMap,
): Promise<ProductionCreatePrincipalScope> {
  const clientSlug = clean(body.client_slug);
  const team = normalizeTeam(body.team);
  if (!clientSlug || !team) throw new GatewayError(400, "invalid_production_create_scope");
  const principal = await authenticate(supabase, req, body, clientSlug);
  if (principal.kind === "client"
      || (principal.kind === "staff"
        && !staffOperationAllowed(principal.keyRole, "create", principal.memberTeam, team))) {
    throw new GatewayError(403, "operation_forbidden");
  }
  const client = principal.client || await clientBySlug(supabase, clientSlug);
  if (!client || client.active !== true) throw new GatewayError(403, "client_inactive");
  if (lower(client.kind) === "test" && !principal.testOnly) {
    throw new GatewayError(403, "test_scope_service_only");
  }
  return { principal, client, clientSlug, team };
}

async function productionCreateScope(
  supabase: SupabaseClient,
  req: Request,
  body: JsonMap,
  authenticated: ProductionCreatePrincipalScope | null = null,
): Promise<ProductionCreateScope> {
  const base = authenticated || await productionCreatePrincipalScope(supabase, req, body);
  const { principal, client, clientSlug, team } = base;
  const projectId = await projectForIntake(client, team, principal);
  const authority = principal.testOnly ? "syncview" : await authorityFor(supabase, team);
  authorityLane(authority, principal, "production", "create", false);
  const teamId = teamIdFor(team);
  if (!teamId) throw new GatewayError(503, "linear_team_mapping_unavailable");
  return { principal, client, clientSlug, team, projectId, teamId, authority };
}

function sameInstant(left: unknown, right: unknown): boolean {
  const leftMs = Date.parse(clean(left));
  const rightMs = Date.parse(clean(right));
  return Number.isFinite(leftMs) && Number.isFinite(rightMs) && leftMs === rightMs;
}

async function productionCreateReplay(
  supabase: SupabaseClient,
  scope: ProductionCreatePrincipalScope,
  intent: {
    deliverableId: string;
    rootBatchId: string;
    dedup: string;
    plannedLinearIssueId: string;
    parentId: string;
    title: string;
    description: string;
    status: string;
    dueDate: string | null;
    assigneeId: string;
    labelIds: string[];
    sourceEditedAt: string;
  },
): Promise<Response | null> {
  const { data: outboxData, error: outboxError } = await supabase.from("mirror_outbox")
    .select("*")
    .eq("dedup_key", intent.dedup)
    .maybeSingle();
  if (outboxError) throw new GatewayError(503, "create_replay_lookup_unavailable");
  if (!outboxData) return null;

  const outbox = outboxData as JsonMap;
  const payload = parseJson(outbox.payload);
  const fingerprint = clean(payload._intent_fingerprint);
  const payloadLabelIds = canonicalLabelIds(payload.label_ids);
  const expectedAssigneeId = intent.assigneeId || "";
  const expectedDueDate = intent.dueDate || "";
  if (clean(outbox.entity) !== "deliverable"
      || clean(outbox.entity_id) !== intent.deliverableId
      || clean(outbox.operation) !== "create"
      || clean(outbox.client_slug) !== scope.clientSlug
      || normalizeTeam(outbox.team) !== scope.team
      || clean(outbox.role) !== scope.principal.actorRole
      || outbox.test_only !== scope.principal.testOnly
      || outbox.legacy_parity !== false
      || !sameInstant(outbox.source_edited_at, intent.sourceEditedAt)
      || !fingerprint
      || clean(payload.planned_linear_issue_id) !== intent.plannedLinearIssueId
      || clean(payload.title) !== intent.title
      || typeof payload.description !== "string"
      || payload.description !== intent.description
      || clean(payload.status) !== intent.status
      || (clean(payload.due_date) || "") !== expectedDueDate
      || (clean(payload.assignee_id) || "") !== expectedAssigneeId
      || (expectedAssigneeId ? !clean(payload.linear_user_id) : !!clean(payload.linear_user_id))
      || !payloadLabelIds
      || JSON.stringify(payloadLabelIds) !== JSON.stringify(intent.labelIds)
      || JSON.stringify(payload.label_ids) !== JSON.stringify(intent.labelIds)
      || !clean(payload.project_id)
      || !clean(payload.team_id)
      || !clean(payload.state_id)
      || !Number.isSafeInteger(Number(payload._f27_authority_generation))
      || payload._f27_legacy_parity !== false) {
    throw new GatewayError(409, "idempotency_conflict");
  }

  const { data: rowData, error: rowError } = await supabase.from("deliverables")
    .select("*")
    .eq("id", intent.deliverableId)
    .maybeSingle();
  if (rowError) throw new GatewayError(503, "create_replay_lookup_unavailable");
  if (!rowData) throw new GatewayError(500, "idempotent_result_missing");
  const row = rowData as JsonMap;
  const batchId = clean(row.batch_id);
  if (!batchId
      || clean(row.id) !== intent.deliverableId
      || clean(row.client_slug) !== scope.clientSlug
      || normalizeTeam(row.team) !== scope.team
      || clean(row.kind) !== "other"
      || clean(row.origin) !== "manual"
      || clean(row.card_id)
      || clean(row.created_by) !== scope.principal.actorKey
      || !sameInstant(row.created_at, intent.sourceEditedAt)
      || clean(row.linear_issue_uuid) !== intent.plannedLinearIssueId
      || (!intent.parentId && batchId !== intent.rootBatchId)) {
    throw new GatewayError(500, "idempotent_result_missing");
  }

  const [batchResult, eventResult] = await Promise.all([
    supabase.from("batches").select("*").eq("id", batchId).maybeSingle(),
    supabase.from("deliverable_events").select("*")
      .eq("deliverable_id", intent.deliverableId)
      .eq("action", "create")
      .eq("source", "ui"),
  ]);
  if (batchResult.error || eventResult.error) {
    throw new GatewayError(503, "create_replay_lookup_unavailable");
  }
  if (!batchResult.data) throw new GatewayError(500, "idempotent_result_missing");
  const batch = batchResult.data as JsonMap;
  const events = (eventResult.data || []) as JsonMap[];
  const receiptEvents = events.filter(event => {
    const eventPayload = parseJson(event.payload);
    const redacted = parseJson(eventPayload.outbound_redacted);
    return clean(event.batch_id) === batchId
      && clean(event.client_slug) === scope.clientSlug
      && clean(event.actor) === clean(outbox.actor)
      && clean(event.role) === scope.principal.actorRole
      && clean(event.to_status) === intent.status
      && sameInstant(event.ts, intent.sourceEditedAt)
      && eventPayload.surface === "production"
      && clean(eventPayload.actor_key) === scope.principal.actorKey
      && clean(eventPayload.auth_kind) === scope.principal.kind
      && !Object.prototype.hasOwnProperty.call(eventPayload, "outbound")
      && clean(redacted.operation) === "create"
      && clean(redacted.dedup_key) === intent.dedup
      && clean(redacted.intent_fingerprint) === fingerprint;
  });
  if (receiptEvents.length !== 1
      || clean(batch.id) !== batchId
      || clean(batch.client_slug) !== scope.clientSlug
      || (normalizeTeam(batch.team) && normalizeTeam(batch.team) !== scope.team)) {
    throw new GatewayError(500, "idempotent_result_missing");
  }
  const receiptPayload = parseJson(receiptEvents[0].payload);
  if ((clean(receiptPayload.parent_deliverable_id) || "") !== (intent.parentId || "")) {
    throw new GatewayError(409, "idempotency_conflict");
  }

  const batchParentIds = parentIdsForTeam(batch.linear_parent_ids, scope.team);
  if (!intent.parentId) {
    if (currentLinearParentIssueId(row)
        || clean(payload.parent_linear_issue_id)
        || (Number.isSafeInteger(Number(outbox.depends_on_id))
          && Number(outbox.depends_on_id) > 0)) {
      throw new GatewayError(500, "idempotent_result_missing");
    }
    const { data: structuralEvents, error: structuralError } = await supabase
      .from("deliverable_events")
      .select("*")
      .eq("batch_id", batchId)
      .eq("action", "production_issue_container_create")
      .eq("source", "system");
    if (structuralError) throw new GatewayError(503, "create_replay_lookup_unavailable");
    const exactStructuralEvents = ((structuralEvents || []) as JsonMap[]).filter(event => {
      const eventPayload = parseJson(event.payload);
      return !clean(event.deliverable_id)
        && clean(event.client_slug) === scope.clientSlug
        && clean(event.actor) === clean(outbox.actor)
        && clean(event.role) === scope.principal.actorRole
        && sameInstant(event.ts, intent.sourceEditedAt)
        && eventPayload.surface === "production"
        && clean(eventPayload.deliverable_id) === intent.deliverableId
        && eventPayload.structural_only === true;
    });
    if (batchParentIds.length !== 1
        || batchParentIds[0] !== intent.plannedLinearIssueId
        || exactStructuralEvents.length !== 1) {
      throw new GatewayError(500, "idempotent_result_missing");
    }
  } else {
    const { data: parentData, error: parentError } = await supabase.from("deliverables")
      .select("*")
      .eq("id", intent.parentId)
      .maybeSingle();
    if (parentError) throw new GatewayError(503, "create_replay_lookup_unavailable");
    if (!parentData) throw new GatewayError(500, "idempotent_result_missing");
    const parent = parentData as JsonMap;
    const parentLinearId = parentLinearIssueId(parent);
    const rowParentLinearId = currentLinearParentIssueId(row);
    const directParentId = clean(payload.parent_linear_issue_id);
    const dependencyId = Number(outbox.depends_on_id || 0);
    if (clean(parent.batch_id) !== batchId
        || clean(parent.client_slug) !== scope.clientSlug
        || normalizeTeam(parent.team) !== scope.team
        || !parentLinearId
        || currentLinearParentIssueId(parent)
        || rowParentLinearId !== parentLinearId
        || batchParentIds.length !== 1
        || batchParentIds[0] !== parentLinearId
        || (!!directParentId === (Number.isSafeInteger(dependencyId) && dependencyId > 0))
        || (directParentId && directParentId !== parentLinearId)) {
      throw new GatewayError(500, "idempotent_result_missing");
    }
    if (Number.isSafeInteger(dependencyId) && dependencyId > 0) {
      const { data: dependency, error: dependencyError } = await supabase.from("mirror_outbox")
        .select("id,entity,entity_id,operation,client_slug,team")
        .eq("id", dependencyId)
        .maybeSingle();
      if (dependencyError) throw new GatewayError(503, "create_replay_lookup_unavailable");
      if (!dependency
          || clean(dependency.entity) !== "deliverable"
          || clean(dependency.entity_id) !== intent.parentId
          || clean(dependency.operation) !== "create"
          || clean(dependency.client_slug) !== scope.clientSlug
          || normalizeTeam(dependency.team) !== scope.team) {
        throw new GatewayError(500, "idempotent_result_missing");
      }
    }
  }

  const targetStatus = lower(outbox.status);
  const conflict = parseJson(parseJson(outbox.linear_result).conflict);
  if (targetStatus === "skipped" && lower(conflict.decision) === "idempotency_conflict") {
    throw new GatewayError(409, "idempotency_conflict", {
      native_committed: true,
      row: {
        ...publicDescriptionRow(row),
        ...selectedLabelReceipt(row),
      },
      batch: publicRow(batch),
      mirror_pending: false,
      mirror: [{
        dedup_key: intent.dedup,
        attempted: false,
        acknowledged: false,
        replay: true,
        terminal_conflict: true,
        target_status: targetStatus,
      }],
    });
  }
  const acknowledged = targetStatus === "written"
    || (targetStatus === "skipped"
      && ["already_applied", "already_exists"].includes(lower(conflict.decision)));
  return json({
    ok: true,
    native_committed: true,
    authority: "syncview",
    row: {
      ...publicDescriptionRow(row),
      ...selectedLabelReceipt(row),
    },
    batch: publicRow(batch),
    mirror_pending: !acknowledged,
    mirror: [{
      dedup_key: intent.dedup,
      attempted: false,
      acknowledged,
      replay: true,
      target_status: targetStatus || null,
    }],
  }, 200);
}

// A successful native picker read must contain the entire bounded result. A
// PostgREST row cap, null body or duplicate identity is an unavailable read,
// never evidence that an editor or their work is absent.
function completeIntakeEditorRows(result: { data: unknown; error: unknown; count: unknown }): JsonMap[] {
  if (result.error || !Array.isArray(result.data)
      || !Number.isSafeInteger(result.count) || Number(result.count) !== result.data.length
      || result.data.some(row => !row || typeof row !== "object" || Array.isArray(row) || !clean(row.id))
      || new Set(result.data.map(row => clean(row.id))).size !== result.data.length) {
    throw new GatewayError(503, "intake_editor_options_unavailable");
  }
  return result.data as JsonMap[];
}

/*
 * OPEN WORK IS COUNTED BY THE DATABASE, NEVER DOWNLOADED.
 *
 * Both native paths used to build this number in TypeScript out of two full
 * reads: every live video deliverable, and every browser-view row carrying a
 * parent id so batch parents could be excluded. The second population reached
 * 3,232 rows. PostgREST caps a request at 1,000 and `limit` cannot raise it,
 * so the picker's completeness check refused (correctly -- a truncated read is
 * an unavailable count, not evidence that an editor is free) and the browser
 * greyed the Video editor dropdown out. The auto-assign path had no such check
 * and had therefore been balancing on a silently truncated population.
 *
 * `production_native_intake_open_load` returns one number per editor, so there
 * is no row limit to reach and no second read to keep consistent with the
 * first. Statuses and the parent exclusion live in the SQL and are pinned
 * against INTAKE_LOAD_LIVE_STATUSES by test/production-write-gateway.js.
 *
 * It refuses rather than degrades. The previous parent-correction degraded to
 * an empty set on failure, which is how a wrong column sat undetected for
 * weeks; a count that cannot be established must not be reported as a load.
 * The migration is therefore a PREREQUISITE of this deploy, not a follow-up.
 */
async function intakeOpenLoad(
  supabase: SupabaseClient,
  team: string,
  failCode: string,
): Promise<Map<string, number>> {
  const { data, error } = await supabase.rpc("production_native_intake_open_load", { p_team: team });
  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    throw new GatewayError(503, failCode);
  }
  const load = new Map<string, number>();
  for (const [id, count] of Object.entries(data as JsonMap)) {
    const total = Number(count);
    if (!clean(id) || !Number.isSafeInteger(total) || total < 0) throw new GatewayError(503, failCode);
    load.set(clean(id), total);
  }
  return load;
}

async function handleIntakeEditorOptions(
  supabase: SupabaseClient,
  req: Request,
  body: JsonMap,
): Promise<Response> {
  const surface = surfaceFor(body);
  const clientSlug = clean(body.client_slug);
  if (!["calendar", "sxr"].includes(surface) || !clientSlug) {
    throw new GatewayError(400, "invalid_surface_operation");
  }
  // Exactly the existing staff Create Post roles. Public Submit's deliberate
  // intake exception grants no read access here, nor does a client share link.
  const principal = await authenticate(supabase, req, body, clientSlug);
  if (principal.kind !== "staff" || !["admin", "smm"].includes(principal.keyRole)) {
    throw new GatewayError(403, "operation_forbidden");
  }
  const client = principal.client || await clientBySlug(supabase, clientSlug);
  if (!client || client.active !== true) throw new GatewayError(403, "client_inactive");
  // This is a NEW-admission preview, not a reservation or an accepted-request
  // replay. Submission still resolves its own immutable epoch through intakeEpochs.
  const epochs = parseJson(await rpc(supabase, "production_native_intake_epochs", {}));
  if (typeof epochs.video !== "string" || typeof epochs.graphics !== "string") {
    throw new GatewayError(503, "authority_unavailable");
  }
  const responseScope = { ok: true, complete: true, contract: "intake-editor-options-v1", surface, client_slug: clientSlug, team: "video" };
  if (!epochs.video) return json({ ...responseScope, lane: "provider" });
  if (await authorityFor(supabase, "video") !== "syncview") {
    throw new GatewayError(409, "team_is_linear_authoritative");
  }
  const members = completeIntakeEditorRows(await supabase.from("team_members")
    .select("id,name,role,team,linear_user_id,default_for_team,active", { count: "exact" })
    .eq("active", true).eq("team", "video").limit(10000));
  const editors = nativeIntakePool(members, "video");
  if (!editors.length) throw new GatewayError(409, "video_assignee_pool_unavailable");
  const counted = await intakeOpenLoad(supabase, "video", "intake_editor_options_unavailable");
  const load = new Map(editors.map(member =>
    [clean(member.id), Number(counted.get(clean(member.id)) || 0)]));
  // Same eligibility, work population and tie order as autoAssigneeForIntake.
  // Only minimal display fields leave the authenticated gateway.
  editors.sort((left, right) => Number(load.get(clean(left.id)) || 0) - Number(load.get(clean(right.id)) || 0)
    || clean(left.name).localeCompare(clean(right.name)) || clean(left.id).localeCompare(clean(right.id)));
  const projection = editors.map(member => ({
    id: clean(member.id), name: clean(member.name) || "Editor", openCount: Number(load.get(clean(member.id)) || 0),
  }));
  return json({ ...responseScope, lane: "native", editors: projection });
}

// Native urgent admission: preserve gateway-owned exact editor checks, then
// commit a notification intent. Delivery is handled later by the manual notify
// sender; this action never calls n8n or Slack and never reports "sent".
function urgentText(value: unknown, cap = 160): string {
  if (typeof value !== "string" || !value || value !== value.trim()
      || value.length > cap || /[\x00-\x1f\x7f]/.test(value)) {
    throw new GatewayError(409, "urgent_context_unavailable");
  }
  return value;
}
function urgentRound(value: unknown): string {
  try {
    urgentText(value, 40);
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(String(value))) throw new Error();
    return new Date(sourceTimestamp(value)).toISOString();
  }
  catch { throw new GatewayError(409, "urgent_round_unavailable"); }
}
function urgentMarkerTruthy(value: unknown): boolean {
  // Composite marker values are malformed lifecycle evidence, never false-like.
  if (value !== null && typeof value === "object") return true;
  const marker = String(value == null ? "" : value).trim().toLowerCase();
  return !!marker && marker !== "false" && marker !== "0" && marker !== "null";
}
function urgentDeliverableLive(row: JsonMap): boolean {
  // Base-table equivalent of the browser's projected lifecycle markers.
  // Canceled remains visible; there is no deleted_at column on these owners.
  let raw = row.linear_raw;
  if (typeof raw === "string") {
    try { raw = JSON.parse(raw); } catch { return false; }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  }
  if (raw != null && (typeof raw !== "object" || Array.isArray(raw))) return false;
  const markers = raw == null ? {} : raw as JsonMap;
  const issue = markers.issue && typeof markers.issue === "object" && !Array.isArray(markers.issue) ? markers.issue as JsonMap : {};
  return lower(row.status) !== "archived"
    && !urgentMarkerTruthy(issue.archivedAt)
    && !["webhook_delete", "deleted", "delete", "removed", "archived"].some(key => urgentMarkerTruthy(markers[key]));
}
async function urgentSnapshot(supabase: SupabaseClient, req: Request, body: JsonMap) {
  const clientSlug = urgentText(body.client_slug);
  const id = urgentText(body.deliverable_id), cardId = urgentText(body.card_id);
  const surface = body.surface;
  if (surface !== "calendar" && surface !== "samples") throw new GatewayError(400, "invalid_surface");
  const principal = await authenticate(supabase, req, body, clientSlug);
  if (principal.kind !== "staff" || !["admin", "smm"].includes(principal.keyRole)) {
    throw new GatewayError(403, "operation_forbidden");
  }
  const client = await clientBySlug(supabase, clientSlug);
  if (!client || client.active !== true) throw new GatewayError(403, "client_inactive");
  if (await authorityFor(supabase, "video") !== "syncview") throw new GatewayError(409, "team_is_linear_authoritative");
  const one = async (table: string, key: string, value: string, cardScope = false): Promise<JsonMap> => {
    let query = supabase.from(table).select("*").eq(key, value);
    if (cardScope) query = query.eq("client", clientSlug);
    const { data, error } = await query.maybeSingle();
    if (error) throw new GatewayError(503, "urgent_lookup_unavailable");
    if (!data) throw new GatewayError(409, "urgent_context_unavailable");
    return data as JsonMap;
  };
  const row = await one("deliverables", "id", id);
  if (row.client_slug !== clientSlug || row.team !== "video" || row.kind !== "video"
      || row.origin !== surface || row.card_id !== cardId || row.status !== "tweak" || !urgentDeliverableLive(row)) {
    throw new GatewayError(409, "urgent_target_changed");
  }
  const assignment = await existingAssignmentContext(supabase, {
    entity: "deliverable", entity_id: id, operation: "assignee", client_slug: clientSlug, team: "video",
    actor: principal.actorName, role: principal.actorRole, test_only: false, legacy_parity: false,
  });
  if (!clean(assignment.epoch) || assignment.replay !== false) throw new GatewayError(409, "urgent_assignment_unavailable");
  const batch = await one("batches", "id", urgentText(row.batch_id));
  if (batch.client_slug !== clientSlug || batch.status !== "active"
      || (batch.purpose || "calendar") !== surface) {
    throw new GatewayError(409, "urgent_target_changed");
  }
  const card = await one(surface === "calendar" ? "calendar_posts" : "sample_reviews", "id", cardId, true);
  const round = urgentRound(body.video_status_at);
  if (card.client !== clientSlug || card.video_deliverable_id !== id
      || card.video_status !== "Tweaks Needed" || urgentRound(card.video_status_at) !== round || lower(card.status) === "archived") {
    throw new GatewayError(409, "urgent_target_changed");
  }
  const editor = await one("team_members", "id", urgentText(row.assignee_id));
  if (editor.active !== true || editor.team !== "video" || editor.role !== "editor"
      || !/^U[A-Z0-9]{8,}$/.test(clean(editor.slack_user_id))) {
    throw new GatewayError(409, "urgent_editor_unavailable");
  }
  return { clientSlug, id, cardId, surface, round, roundExact: urgentText(card.video_status_at, 40), actorMemberId: urgentText(principal.memberId), intendedMemberId: urgentText(editor.id) };
}
// Work that must not hold the answer up: kept alive past the response by the
// Edge runtime when it offers waitUntil, otherwise left to finish on its own.
function afterResponse(p: Promise<unknown>): void {
  const edge = (globalThis as unknown as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  const settled = p.catch(() => null);
  try {
    if (edge && typeof edge.waitUntil === "function") edge.waitUntil(settled);
  } catch { /* the promise above already runs and cannot reject */ }
}
async function wakeNotificationSender(): Promise<void> {
  // Deliberately post-commit and best-effort: the durable SQL intent remains
  // pending if the sender is absent, unhealthy, or intentionally unconfigured.
  if (Deno.env.get("NOTIFY_WAKE_ENABLED") !== "true") return;
  const url = clean(Deno.env.get("SUPABASE_URL"));
  const key = clean(Deno.env.get("NOTIFY_RUNNER_KEY"));
  if (!url || !key) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    await fetch(`${url}/functions/v1/notify`, { method: "POST", redirect: "error", signal: controller.signal,
      headers: { "content-type": "application/json", "x-notify-runner-key": key }, body: '{"limit":1}' });
  } catch { /* monitor_v1 retains the pending intent; never change gateway receipt */ }
  finally { clearTimeout(timer); }
}

async function handleNativeUrgentStatus(supabase: SupabaseClient, req: Request, body: JsonMap): Promise<Response> {
  const fields = ["action", "client_slug", "deliverable_id", "card_id", "surface", "video_status_at"];
  if (Object.keys(body).some(k => !fields.includes(k))) throw new GatewayError(400, "invalid_urgent_request");
  const snapshot = await urgentSnapshot(supabase, req, body);
  const { data, error } = await supabase.rpc("production_notification_urgent_status", {
    p_client_slug: snapshot.clientSlug, p_deliverable_id: snapshot.id, p_video_status_at: snapshot.roundExact,
  });
  if (error || !data || typeof data !== "object" || Array.isArray(data)
      || !["absent", "pending", "sending", "sent", "retryable", "unknown", "blocked"].includes(clean((data as JsonMap).state))) {
    throw new GatewayError(503, "urgent_notification_unavailable");
  }
  return json({ ok: true, delivery: clean((data as JsonMap).state), sent: (data as JsonMap).sent === true });
}

async function handleNativeUrgentDispatch(supabase: SupabaseClient, req: Request, body: JsonMap): Promise<Response> {
  try {
    const fields = ["action", "client_slug", "deliverable_id", "card_id", "surface", "video_status_at"];
    if (Object.keys(body).some(k => !fields.includes(k))) throw new GatewayError(400, "invalid_urgent_request");
    const snapshot = await urgentSnapshot(supabase, req, body);
    const dispatchId = crypto.randomUUID();
    const { data, error } = await supabase.rpc("production_notification_enqueue_urgent", {
      p_dispatch_id: dispatchId, p_client_slug: snapshot.clientSlug, p_deliverable_id: snapshot.id,
      p_card_id: snapshot.cardId, p_surface: snapshot.surface, p_video_status_at: snapshot.roundExact,
      p_actor_member_id: snapshot.actorMemberId, p_intended_member_id: snapshot.intendedMemberId,
    });
    if (error || !data || typeof data !== "object" || Array.isArray(data)) {
      const message = clean(error?.message);
      if (/notification_urgent_(target_changed|editor_unavailable|authority_unavailable|destination_unconfigured|actor_invalid|client_invalid)/.test(message)) {
        const code = message.match(/notification_urgent_(target_changed|editor_unavailable|authority_unavailable|destination_unconfigured|actor_invalid|client_invalid)/)?.[0] || "notification_urgent_target_changed";
        throw new GatewayError(code === "notification_urgent_authority_unavailable" ? 503 : 409, code);
      }
      throw new GatewayError(503, "urgent_notification_unavailable");
    }
    // `pending` is a committed handoff only. The browser must not render it as
    // delivered; the eventual provider receipt is the only sent evidence.
    await wakeNotificationSender();
    return json({ ok: true, delivery: "pending", dispatch_id: dispatchId, retry_safe: false }, 202);
  } catch (error) {
    if (error instanceof GatewayError) return json({ ok: false, error: error.code, delivery: "not_sent", retry_safe: true }, error.status);
    return json({ ok: false, error: "urgent_lookup_unavailable", delivery: "not_sent", retry_safe: true }, 503);
  }
}

async function handleCreateOptions(
  supabase: SupabaseClient,
  req: Request,
  body: JsonMap,
): Promise<Response> {
  if (surfaceFor(body) !== "production") {
    throw new GatewayError(400, "invalid_surface_operation");
  }
  const scope = await productionCreateScope(supabase, req, body);
  const [catalog, assignees] = await Promise.all([
    nativeCatalogOrHeld(supabase, scope.team),
    mappedCreateAssignees(supabase, scope.team),
  ]);
  return json({
    ok: true,
    complete: true,
    authority: scope.authority,
    catalog,
    assignees,
  });
}

// F94 — the picker's source of truth. It resolves the target deliverable's own
// team and returns exactly the projection the commit will accept, so a stale
// or hand-built picker can no longer offer a candidate the gateway refuses.
// Only callers who may actually perform the assignee operation may read it.
async function handleAssigneeOptions(
  supabase: SupabaseClient,
  req: Request,
  body: JsonMap,
): Promise<Response> {
  if (surfaceFor(body) !== "production") {
    throw new GatewayError(400, "invalid_surface_operation");
  }
  const id = clean(body.id);
  if (!id) throw new GatewayError(400, "entity_id_required");
  const requestedClientSlug = clean(body.client_slug);
  if (!requestedClientSlug) throw new GatewayError(400, "client_slug_required");
  // Same anti-enumeration ordering as the other protected reads: authenticate
  // against the declared roster scope before the id is resolved, and collapse
  // every miss into one 403.
  const principal = await authenticate(supabase, req, body, requestedClientSlug);
  if (principal.kind === "client") throw new GatewayError(403, "assignee_scope_forbidden");
  const client = principal.client || await clientBySlug(supabase, requestedClientSlug);
  if (!client || client.active !== true) throw new GatewayError(403, "assignee_scope_forbidden");
  const { data, error } = await supabase.from("deliverables")
    .select("id,client_slug,team,status,assignee_id")
    .eq("id", id)
    .eq("client_slug", requestedClientSlug)
    .maybeSingle();
  if (error) throw new GatewayError(503, "entity_lookup_unavailable");
  if (!data) throw new GatewayError(403, "assignee_scope_forbidden");
  const existing = data as JsonMap;
  const team = normalizeTeam(existing.team);
  if (!team) throw new GatewayError(403, "assignee_scope_forbidden");
  if (principal.kind === "staff"
      && !staffOperationAllowed(principal.keyRole, "assignee", principal.memberTeam, team, "", {
        currentStatus: lower(existing.status),
        targetAssigneeId: clean(existing.assignee_id),
        actorMemberId: clean(principal.memberId),
      })) {
    throw new GatewayError(403, "assignee_scope_forbidden");
  }
  const assignment = await existingAssignmentContext(supabase, {
    entity: "deliverable", entity_id: id, operation: "assignee", client_slug: requestedClientSlug, team,
    actor: principal.actorName, role: principal.actorRole, test_only: principal.testOnly, legacy_parity: false,
  });
  return json({
    ok: true,
    complete: true,
    id,
    client_slug: clean(existing.client_slug),
    team,
    current_assignee_id: clean(existing.assignee_id) || null,
    assignees: await existingAssignmentOptions(supabase, team, clean(assignment.epoch)),
  });
}

function parentLinearIssueId(value: JsonMap): string {
  return clean(value.linear_issue_uuid || parseJson(parseJson(value.linear_raw).issue).id);
}

function currentLinearParentIssueId(value: JsonMap): string {
  const issue = parseJson(parseJson(value.linear_raw).issue);
  return clean(parseJson(issue.parent).id || issue.parentId);
}

async function handleProductionCreate(
  supabase: SupabaseClient,
  req: Request,
  body: JsonMap,
  surface: string,
  requestId: string,
  sourceEditedAt: string,
): Promise<Response> {
  if (surface !== "production"
      || Object.keys(body).some(key => !PRODUCTION_CREATE_FIELDS.has(key))) {
    throw new GatewayError(400, "unsupported_create_field");
  }
  const title = typeof body.title === "string" ? clean(body.title) : "";
  const description = canonicalDescription(body.description);
  const status = lower(body.status);
  const dueDate = body.due_date == null || body.due_date === "" ? null : clean(body.due_date);
  const assigneeId = body.assignee_id == null || body.assignee_id === ""
    ? ""
    : typeof body.assignee_id === "string"
      ? clean(body.assignee_id)
      : "";
  const labelIds = canonicalLabelIds(body.label_ids);
  const parentId = body.parent_id == null || body.parent_id === ""
    ? ""
    : typeof body.parent_id === "string"
      ? clean(body.parent_id)
      : "";
  if (!title || title.length > 500
      || description == null
      || !DELIVERABLE_STATUSES.includes(status)
      || !validDateOrNull(dueDate)
      || !Array.isArray(body.label_ids)
      || !labelIds
      || (body.assignee_id != null && body.assignee_id !== "" && !assigneeId)
      || (body.parent_id != null && body.parent_id !== "" && !parentId)) {
    throw new GatewayError(400, "invalid_production_create_payload");
  }

  const principalScope = await productionCreatePrincipalScope(supabase, req, body);
  const deliverableId = await deterministicNativeId("del", requestId, "production-issue");
  const rootBatchId = await deterministicNativeId("bat", requestId, "production-root");
  const dedup = dedupKey("create", "deliverable", deliverableId, requestId);
  const plannedLinearIssueId = await deterministicLinearCreateId(dedup);
  const replay = await productionCreateReplay(supabase, principalScope, {
    deliverableId,
    rootBatchId,
    dedup,
    plannedLinearIssueId,
    parentId,
    title,
    description,
    status,
    dueDate,
    assigneeId,
    labelIds,
    sourceEditedAt,
  });
  if (replay) return replay;

  /*
   * Owner ruling 2026-08-23: nothing is created from the Production tab.
   *
   * Placed HERE, after productionCreateReplay, on purpose. A browser draft
   * marked `ambiguous` means its create may already have committed; the replay
   * above is the only path that ever hands that row back to its author.
   * Refusing before the replay would strand a committed row with no card and
   * no owner -- manufacturing the exact orphan this closure exists to prevent.
   * After the replay, every request that reaches this line is a NEW create.
   */
  throw new GatewayError(403, "production_create_closed");
}

function linearIssueIdForLabels(row: JsonMap): string {
  const raw = parseJson(row.linear_raw);
  return clean(row.linear_issue_uuid || parseJson(raw.issue).id);
}

/*
 * THE CALENDAR SIDE OF THE SAME FIELD (2026-08-31).
 *
 * Owner: "each sub issue has a deliverable file which is a frame link and this
 * is the exact same link that there is on the social media manager calendar,
 * the thing that says video URL... So if a video editor puts a deliverable
 * file it should appear as the video URL on the content calendar, and vice
 * versa."
 *
 * The editor-to-calendar direction is a database projection inside
 * production_artifact_write. The reverse direction has no writer, and giving it
 * one would mean the save path of the calendar writing a deliverable while the
 * artifact path writes a card -- two transactions locking the same two rows in
 * opposite orders, which is a deadlock waiting for the first afternoon both
 * happen at once.
 *
 * It does not need a writer. What the owner asked for is that the link APPEAR
 * in both places, and the copy held by the calendar is already the same link. So when the
 * deliverable carries no canonical file of its own, the panel shows the one on
 * the card BOUND to it, and says where it came from. The first time an editor
 * edits that row it is promoted to canonical through the ordinary attach path,
 * which then projects it straight back onto the card it came from -- the same
 * value, so the write is idempotent.
 *
 * Only the bound card may speak. `graphicsApprovalArtifactCandidate` tolerates
 * a card whose deliverable id is blank, because it is answering "does an
 * artifact exist for this approval" and a blank binding is old data rather than
 * a contradiction. This is answering "what file does this deliverable have", where
 * an unbound card is not evidence at all -- so the binding is required, in both
 * directions, and a mismatch means the binding moved and the card no longer
 * speaks for this row.
 */
/* Announced by asset_access_read so a page that is newer than this deploy can
   tell what it may ask for. Add a name here in the same commit that adds the
   handler, never before it. */
const ASSET_READ_CAPABILITIES = Object.freeze(["batch_files_read"]);

const CARD_SURFACE_TABLES: Record<string, string> = Object.freeze({
  calendar: "calendar_posts",
  samples: "sample_reviews",
});


async function boundCardArtifact(
  supabase: SupabaseClient,
  deliverable: JsonMap,
): Promise<{ url: string; surface: string } | null> {
  const surface = lower(deliverable.origin);
  const table = CARD_SURFACE_TABLES[surface];
  const cardId = clean(deliverable.card_id);
  const deliverableId = clean(deliverable.id);
  const clientSlug = clean(deliverable.client_slug);
  const team = normalizeTeam(deliverable.team);
  if (!table || !cardId || !deliverableId || !clientSlug || !team) return null;
  // Video carries the finished video in asset_url; graphics carries the
  // thumbnail. Same pairing the projection writes, read back the other way.
  const urlColumn = team === "video" ? "asset_url" : "thumbnail_url";
  const linkColumn = team === "video" ? "video_deliverable_id" : "graphic_deliverable_id";
  const { data, error } = await supabase.from(table)
    .select(`id,client,${urlColumn},${linkColumn}`)
    .eq("id", cardId)
    .eq("client", clientSlug)
    .maybeSingle();
  // A lookup failure must not collapse into "no artifact": that would turn a
  // transient blip into an empty row the reader cannot explain.
  if (error) throw new GatewayError(503, "entity_lookup_unavailable");
  const card = (data || {}) as JsonMap;
  if (clean(card.id) !== cardId) return null;
  if (clean(card[linkColumn]) !== deliverableId) return null;
  const url = clean(card[urlColumn]);
  return url ? { url, surface } : null;
}

async function assetSnapshot(
  supabase: SupabaseClient,
  deliverable: JsonMap,
  recheck = false,
  linksFirst = false,
): Promise<JsonMap> {
  const BATCH_ASSET_COLUMNS =
    "id,client_slug,team,updated_at,filming_doc_url,footage_folder_url,delivery_folder_url";
  let batch: JsonMap = {};
  const batchId = clean(deliverable.batch_id);
  if (batchId) {
    const { data, error } = await supabase.from("batches").select(BATCH_ASSET_COLUMNS)
      .eq("id", batchId).maybeSingle();
    if (error) throw new GatewayError(503, "asset_context_unavailable");
    batch = parseJson(data);
  }
  /* THE POST OWNS THE THREE SHARED SLOTS. A BATCH ROW ONLY STORES THEM (2026-09-05).

     Owner, 2026-09-05: "if someone uploads the frame folder from anywhere, sub
     issue or parent issue, it should appear everywhere, and same for the raw
     footage."

     It did not, because `filming_doc_url`, `footage_folder_url` and
     `delivery_folder_url` are columns on ONE `batches` row, and the rows of one
     post routinely sit on more than one of them. Measured live 2026-09-05
     across all 6,332 browser-visible deliverables: of 1,138 posts (a key
     carrying at least one child), 44 span more than one batch row, stranding
     141 rows off the bucket their post resolves first. On the post the owner
     reported, the parent is a B1 row on the mirror batch `b1_b_...` while all
     32 sub-issues are native rows on `bat_...` -- so the Frame folder he saved
     from the parent landed on a row no child reads, and the Raw footage on the
     children's row is not on a row the parent reads.

     THE 2026-09-01 BORROW AIMED AT HALF OF THIS AND COULD NOT CLOSE IT, for two
     independent reasons, both load-bearing here:
       - It ran only DOWNWARD. Its key was `raw_issue_parent_id = THIS row's
         linear_issue_uuid`, i.e. "rows whose parent is me", so a sub-issue
         never reached the parent's batch under any condition.
       - It was ALL-OR-NOTHING, gated on the reader's own batch carrying NONE of
         the three. So the owner's own Frame-folder save flipped that gate and
         took the children's Raw footage off the parent with it -- the one thing
         the borrow had been getting right.

     So the read resolves the POST. Every row of a post maps to one key: the
     parent's Linear uuid, which a child carries at `linear_raw -> issue ->
     parent -> id` and a parent carries as its own `linear_issue_uuid`. That is
     the same pair the browser view derives `raw_issue_parent_id` from
     (2026-08-23-attribution-slug-guard-widening.sql:92-94) and the same pair the
     browser already draws the sub-issue tree with, so nothing new is being
     asserted about the data.

     THE ORDER IS DETERMINISTIC, AND THAT IS THE WHOLE CORRECTNESS ARGUMENT.
     Correctness does not need the tie-break to pick the "right" row -- only
     every seat to pick the SAME row. Native (`bat_`) first, then id ascending:
     the rule already codified for competing parent claims in index.html's
     projection, so two people reading two files find one rule rather than two.
     Today's `.find()` over an unordered `.in()` result had no such guarantee and
     could silently drop one row's links when children straddled two batches.

     RESOLUTION IS PER SLOT, not per row. A post whose raw footage sits on one
     batch row and whose frame folder sits on another shows BOTH from every
     seat, which is exactly the shape the owner has.

     THE READER'S OWN BATCH IS ALWAYS A CANDIDATE, and is the whole answer when
     the post cannot be resolved -- no uuid, a roster read that failed, a row
     with neither parent nor children. A resolution that fails must never turn a
     link the row already displayed into `Missing`; it degrades to exactly what
     this row answered before any of this existed.

     STILL STRICTLY A READ, and strictly the three POST-level slots.
     `deliverable_file` is per-row and is never resolved across the post. */
  const deliverableClient = clean(deliverable.client_slug) || clean(batch.client_slug);
  const ownUuid = clean(deliverable.linear_issue_uuid);
  /* Read off the row's own `linear_raw` rather than queried back out of the
     view. handleAssetAccessRead already loaded the row with `select("*")`, and
     the view's `raw_issue_parent_id` is exactly this JSON path under exactly
     LINEAR_UUID_SHAPE -- so resolving the post key costs no query at all. The
     guard is what stops the JS and SQL derivations drifting, which is the scar
     autoAssigneeForIntake and the B1 lane were each cut by; the JSON path and
     the class are pinned against the migration by test/post-asset-resolution.js
     so there is no third. */
  const rawParentUuid = clean(
    parseJson(parseJson(parseJson(deliverable.linear_raw).issue).parent).id,
  );
  const postUuid = LINEAR_UUID_SHAPE.test(rawParentUuid)
    ? rawParentUuid
    : LINEAR_UUID_SHAPE.test(ownUuid)
    ? ownUuid
    : "";
  let postBatches: JsonMap[] = clean(batch.id) ? [batch] : [];
  if (postUuid && deliverableClient) {
    /* THE VIEW, NOT THE TABLE. `raw_issue_parent_id` is derived by
       production_deliverables_browser_v1 and does not exist on `deliverables`;
       asking the table answers 42703, and because a failed read here degrades
       by design that would be invisible. test/deliverables-view-only-columns.js
       fails any base-table query naming a view-derived column.
       Both legs of the `.or()` carry the SAME guarded uuid, and the client pin
       sits OUTSIDE the group as a top-level filter, so it is ANDed with it and
       no row of another client can be reached through the group. */
    const { data: roster, error: rosterError } = await supabase
      .from("production_deliverables_browser_v1")
      .select("batch_id")
      .or(`linear_issue_uuid.eq.${postUuid},raw_issue_parent_id.eq.${postUuid}`)
      .eq("client_slug", deliverableClient)
      .not("batch_id", "is", null)
      .order("id", { ascending: true })
      .limit(POST_ROW_LOOKUP_LIMIT);
    // A failed roster read must not 503 a question this row's own batch already
    // answered. The fallback is exactly what this row showed before.
    if (!rosterError) {
      const siblingBatchIds = [...new Set(((roster || []) as JsonMap[])
        .map(row => clean(row.batch_id)).filter(Boolean))]
        .filter(id => id !== batchId);
      if (siblingBatchIds.length) {
        const { data: siblingBatches, error: siblingError } = await supabase.from("batches")
          .select(BATCH_ASSET_COLUMNS)
          .in("id", siblingBatchIds)
          .eq("client_slug", deliverableClient);
        if (!siblingError) {
          postBatches = postBatches.concat((siblingBatches || []) as JsonMap[]);
        }
      }
    }
  }
  const orderedBatches = [...postBatches].sort((a, b) => {
    const aNative = /^bat_/.test(clean(a.id)) ? 0 : 1;
    const bNative = /^bat_/.test(clean(b.id)) ? 0 : 1;
    return aNative - bNative || clean(a.id).localeCompare(clean(b.id));
  });
  /* Where a NEW value for a post-level slot should be written, so that every
     row of the post reads it back. Announced to the browser beside the values;
     a page that does not read it keeps writing its own batch row, which is
     exactly today's behaviour. */
  const postValue = (field: string) => {
    for (const row of orderedBatches) {
      const value = clean(row[field]);
      if (value) return { value, from: clean(row.id) };
    }
    return { value: "", from: "" };
  };
  const postFilmingPlan = postValue("filming_doc_url");
  const postRawFootage = postValue("footage_folder_url");
  const postDeliveryFolder = postValue("delivery_folder_url");
  /* WHICH CANDIDATE BATCHES CARRY WORK FOR OTHER POSTS TOO.
     A `batches` row is a bucket, and 43 of the 1,567 buckets measured
     2026-09-05 hold more than one post: one holds ten. Naming such a row as
     a write target would let a link saved on THIS post appear on posts nobody
     was looking at -- while the editor says "shared by the whole post". So a
     bucket is only offered as a target when every row in it belongs to this
     post. Asked only when the post spans more than one bucket (44 of 1,138),
     and a failed read leaves exclusivity UNKNOWN, which offers no target at
     all rather than guessing one. */
  let exclusiveBatchIds: Set<string> | null = null;
  if (orderedBatches.length > 1 && postUuid && deliverableClient) {
    const candidateIds = orderedBatches.map(row => clean(row.id)).filter(Boolean);
    const occupantLimit = POST_ROW_LOOKUP_LIMIT * 4;
    const { data: occupants, error: occupantsError } = await supabase
      .from("production_deliverables_browser_v1")
      .select("batch_id,linear_issue_uuid,raw_issue_parent_id")
      .in("batch_id", candidateIds)
      .eq("client_slug", deliverableClient)
      .limit(occupantLimit);
    const occupantRows = (occupants || []) as JsonMap[];
    /* A TRUNCATED ANSWER IS NOT AN ANSWER. Exclusivity is decided by ABSENCE
       -- a bucket is exclusive when no foreign row was seen -- so a page cut
       off at the limit could hide the very row that makes a bucket shared, and
       this function would then ASSERT an exclusivity it has not established.
       A full page is therefore UNKNOWN, and an unknown exclusivity names no
       target.

       WHAT THAT DOES AND DOES NOT BUY, stated precisely because the first
       version of this comment claimed more than it delivers (Codex, #1294 P2,
       and the correction is the finding's).

       Naming no target does NOT make the write fail closed end to end: the
       browser then writes the row the reader is already on. If the reader is
       sitting on a shared bucket, that write reaches the other posts in it.
       So the guard prevents this function from asserting something false; it
       does not prevent the outcome.

       It is still right not to extend it into a refusal. Falling back to the
       reader's own bucket is exactly what every batch_asset write did before
       2026-09-05, so it is the status quo rather than an exposure this change
       introduces -- and AGENTS.md's standing owner directive (2026-08-27, "I
       prefer things to be not strict than strict") says a client must not
       encode a guess about state it cannot see as a refusal. A refusal here
       would be a dead end on a save that has always worked, to avert a
       cross-post write in a branch that cannot currently be reached. There is
       also no server-side proof to fail closed ON: the bucket the browser
       names is one the reader genuinely occupies, which is a legitimate target
       by the same rule that has always allowed it.

       The one real cost is the narrow case Codex names: a response that is
       exactly full AND complete is discarded, so a genuinely known exclusive
       alternate is passed over in favour of the fallback. That is a
       pessimisation, not an exposure, and it is unreachable on today's data --
       measured 2026-09-05, the largest bucket holds 60 rows and the largest
       split post's candidate buckets hold 33 between them, against a limit of
       800. The residual is recorded in the ledger rather than left implied. */
    if (!occupantsError && occupantRows.length < occupantLimit) {
      const shared = new Set<string>();
      for (const row of occupantRows) {
        // The same post key the roster is built from: a child names its parent,
        // a parent names itself. Anything else in the bucket is another post.
        const key = clean(row.raw_issue_parent_id) || clean(row.linear_issue_uuid);
        if (key && key !== postUuid) shared.add(clean(row.batch_id));
      }
      exclusiveBatchIds = new Set(candidateIds.filter(id => !shared.has(id)));
    }
  }
  /* WHERE A POST-LEVEL WRITE SHOULD LAND, PER SLOT.
     Per slot, because the post's slots can live on DIFFERENT rows: on the post
     the owner reported, the raw footage is on the native batch and the frame
     folder on the mirror. A single panel-wide target would aim the Frame
     folder editor at a row whose column is empty -- so clearing the link the
     panel is showing would write a blank over a blank and the value would
     simply reappear, and replacing it would leave a stale duplicate behind
     that resurfaces the moment the new one is cleared. Raised by review on
     #1287 before this reached a deploy.
     A slot that HAS a value is written where that value already is: that row
     is what every seat displays, and it is already shared with whatever else
     sits in that bucket, so writing there exposes nothing new. A slot that is
     empty across the whole post has nothing to follow, so it takes the first
     bucket in canonical order that belongs to this post alone -- and when no
     bucket qualifies, or exclusivity could not be determined, it offers
     nothing and the browser writes the row it is already on, which is exactly
     what shipped before any of this. */
  const batchClocks = new Map(orderedBatches.map(row => [clean(row.id), clean(row.updated_at)]));
  let exclusiveFallbackId = "";
  if (orderedBatches.length === 1) {
    exclusiveFallbackId = clean(orderedBatches[0].id);
  } else if (exclusiveBatchIds) {
    const row = orderedBatches.find(candidate => exclusiveBatchIds!.has(clean(candidate.id)));
    exclusiveFallbackId = row ? clean(row.id) : "";
  }
  const writeTargetFor = (resolved: { from: string }) => {
    const id = resolved.from || exclusiveFallbackId;
    return id ? { id, updated_at: batchClocks.get(id) || "" } : null;
  };
  const postWriteTargets: Record<string, { id: string; updated_at: string } | null> = {
    raw_footage: writeTargetFor(postRawFootage),
    delivery_folder: writeTargetFor(postDeliveryFolder),
  };
  // The canonical file if the deliverable has one; otherwise the link on the
  // card bound to it, which for the team that pastes it IS this file. See
  // boundCardArtifact for why the binding is required.
  let deliverableFile = clean(deliverable.file_url);
  let deliverableFileSource = deliverableFile ? "deliverable" : "";
  if (!deliverableFile) {
    const bound = await boundCardArtifact(supabase, deliverable);
    if (bound) {
      deliverableFile = bound.url;
      deliverableFileSource = bound.surface === "samples" ? "samples_card" : "calendar_card";
    }
  }
  /* THE FILMING PLAN IS THE CLIENT'S, NOT THE BATCH'S (2026-09-01).
     Owner: "I thought the asset ... for the filming plan takes the filming
     plan from that client from Supabase, which she does have one, so isn't
     that how it's working?" It was not. `batches.filming_doc_url` is written
     in exactly ONE place -- the intake create path, which copies the client's
     plan onto the new batch at creation -- and is never re-read after that. A
     batch made any other way (the calendar, the samples tab, a backfill, or
     anything predating the intake path) carries an empty column forever, so
     the panel printed `Missing` for a plan the client demonstrably has and
     whose URL is often sitting in the batch description a few lines below.
     Measured 2026-08-30 (item 30 of WIRED-PARITY): 1,340 live deliverables
     are in a batch whose own description carries the filming-plan URL the row
     called Missing.

     So the row resolves the way the owner already believed it did: the batch
     column if it has one, otherwise the client's plan. This is a READ-side
     derivation and adds NO write path -- the filming plan stays unwritable
     through every operation (absent from BATCH_ASSET_SLOTS, no `write` key in
     PROD_ASSET_SPECS, refused by production_batch_asset_write), which is the
     owner's standing exception and is exactly why deriving it is safe: there
     is no seat that could have typed a different answer here.

     The batch column still WINS when set, and is not back-filled from this. A
     batch that names its own plan was told to, and one client can run more
     than one shoot; overwriting the specific with the general would lose that
     and is a write besides. `source` reports which one answered, the same way
     `deliverable_file` already reports a bound card -- a derived value says so
     rather than passing as the row's own. */
  let filmingPlan = postFilmingPlan.value;
  // Only the DERIVED case is reported. Adding a "batch" source to the ordinary
  // case would relabel every row in the estate to say what it has always meant.
  let filmingPlanFromClient = false;
  const batchClient = clean(batch.client_slug);
  if (!filmingPlan && batchClient) {
    const clientPlan = await clientFilmingPlanUrl(supabase, batchClient);
    if (clientPlan) {
      filmingPlan = clientPlan;
      filmingPlanFromClient = true;
    }
  }
  const values: Record<string, unknown> = {
    filming_plan: filmingPlan,
    raw_footage: postRawFootage.value,
    delivery_folder: postDeliveryFolder.value,
    deliverable_file: deliverableFile,
  };
  /* A value the POST holds on some other batch row than this one's. Reported
     for the same reason a bound card and a client filming plan are: a row must
     say when it is showing something it does not itself store, rather than
     passing a derived value off as its own. `filming_plan` keeps reporting
     `client_plan` where that fired, because "the client's plan" is the more
     specific and more useful of the two answers. */
  const postSourced: Record<string, boolean> = {
    filming_plan: !!postFilmingPlan.from && postFilmingPlan.from !== batchId,
    raw_footage: !!postRawFootage.from && postRawFootage.from !== batchId,
    delivery_folder: !!postDeliveryFolder.from && postDeliveryFolder.from !== batchId,
  };
  const deliverableId = clean(deliverable.id);
  /* Refresh access is the one caller that wants the network. It is the button
     a person presses AFTER fixing sharing on a folder, and a verdict held from
     before the fix is precisely what they are pressing it to get past. Every
     other read takes a fresh recorded verdict for the same URL over a probe;
     see heldAssetEvidence for what counts as fresh and reusable. */
  const assets = await Promise.all(ASSET_SLOTS.map(async slot => {
    const held = recheck ? null : await heldAssetEvidence(supabase, slot.key, values[slot.key]);
    const evidence = await probeAssetUrl(slot.key, values[slot.key], held, linksFirst);
    // "checking" is not a verdict, so it is never written down as one.
    if (evidence.state !== "checking") {
      await recordAssetEvidence(supabase, deliverableId, slot.key, values[slot.key], evidence);
    }
    // Typed asset columns are not browser-readable. Return the exact value only
    // inside this already-authorized, no-store response.
    return {
      ...evidence,
      url: clean(values[slot.key]) || null,
      ...(slot.key === "deliverable_file" && deliverableFileSource
        ? { source: deliverableFileSource }
        : {}),
      ...(slot.key === "filming_plan" && filmingPlanFromClient
        ? { source: "client_plan" }
        : {}),
      ...(slot.key !== "deliverable_file" && postSourced[slot.key]
        && !(slot.key === "filming_plan" && filmingPlanFromClient)
        ? { source: "post" }
        : {}),
      /* The row THIS slot should be written to, and its clock. Carried per
         slot because a post's slots can sit on different rows; absent when
         nothing may be offered, and a page that reads no target writes the row
         it is already on -- exactly what shipped before this. The clock rides
         with the target because a CAS against another row's updated_at fails
         forever, which is the trap batch_description was retargeted to avoid. */
      ...(postWriteTargets[slot.key]
        ? {
          write_batch_id: postWriteTargets[slot.key]!.id,
          write_batch_updated_at: postWriteTargets[slot.key]!.updated_at || null,
        }
        : {}),
    };
  }));
  return {
    checked_at: new Date().toISOString(),
    assets,
  };
}

/*
 * WHERE THE GRAPHICS ARTIFACT ACTUALLY LIVES (2026-08-16, post-flip).
 *
 * `deliverables.file_url` is the canonical artifact, and it is settable in
 * exactly two ways: the Production tab's attach box, and the B1 delivery-link
 * sweep, which harvests links out of LINEAR COMMENTS. The graphics flip retired
 * that second source on the very day it made this gate load-bearing — designers
 * work in SyncView now, so nothing posts delivery links in Linear any more.
 *
 * Measured the same day: 1,972 of 2,009 active graphics deliverables had no
 * canonical link at all. Thirty had one. Meanwhile the link the team DOES
 * paste — the calendar card's Thumbnail — was invisible to this gate: 6,431
 * cards carry one. The owner's own drill card held a perfectly canonical Drive
 * file link in that field and approval was still refused, with a dialog telling
 * him to reload the page.
 *
 * So when the canonical field is empty, fall back to the BOUND card's
 * thumbnail and hold it to the identical standard: canonical shape, live
 * probe, fresh recorded evidence, same slot. This widens WHERE the gate looks,
 * never WHAT it accepts. Only the card bound to this deliverable may speak
 * for it.
 *
 * It also does not widen what a CLIENT can influence, which is the first
 * question this fallback invites. `calendar_posts.thumbnail_url` is written by
 * `calendar-upsert`, which has no client-principal path at all (it reads a
 * staff key/actor; `x-syncview-client-token` appears only in its CORS header
 * list and is never consulted), and `clientOperationAllowed` admits a client to
 * comments plus one narrow status transition and nothing else. The link this
 * gate now reads is staff-written on every path.
 */
async function graphicsApprovalArtifactCandidate(
  supabase: SupabaseClient,
  deliverable: JsonMap,
): Promise<{ url: string; source: "deliverable" | "card" } | null> {
  const own = clean(deliverable.file_url);
  if (canonicalArtifactUrl(own)) return { url: own, source: "deliverable" };
  const cardId = clean(deliverable.card_id);
  const deliverableId = clean(deliverable.id);
  if (!cardId || !deliverableId) return null;
  const { data, error } = await supabase.from("calendar_posts")
    .select("id,thumbnail_url,graphic_deliverable_id")
    .eq("id", cardId)
    .maybeSingle();
  // A lookup failure must never collapse into "no artifact": that would turn a
  // transient database blip into a refusal the designer cannot explain or fix.
  if (error) throw new GatewayError(503, "entity_lookup_unavailable");
  const card = (data || {}) as JsonMap;
  if (clean(card.id) !== cardId) return null;
  // When the card names its graphic deliverable, that name must be this one. A
  // mismatch means the binding moved and the card no longer speaks for it.
  const bound = clean(card.graphic_deliverable_id);
  if (bound && bound !== deliverableId) return null;
  const thumb = clean(card.thumbnail_url);
  return canonicalArtifactUrl(thumb) ? { url: thumb, source: "card" } : null;
}

async function assertGraphicsApprovalArtifact(
  supabase: SupabaseClient,
  deliverable: JsonMap,
): Promise<void> {
  if (normalizeTeam(deliverable.team) !== "graphics") return;
  const candidate = await graphicsApprovalArtifactCandidate(supabase, deliverable);
  if (!candidate) {
    const state = clean(deliverable.file_url) ? "invalid" : "missing";
    throw new GatewayError(409, "artifact_not_resolvable", {
      asset_state: state,
      checked_at: new Date().toISOString(),
      guidance: assetGuidance(state),
    });
  }
  const evidence = await probeAssetUrl("deliverable_file", candidate.url);
  await recordAssetEvidence(
    supabase,
    clean(deliverable.id),
    "deliverable_file",
    candidate.url,
    evidence,
  );
  if (clean(evidence.state) !== "available") {
    throw new GatewayError(409, "artifact_not_resolvable", {
      asset_state: clean(evidence.state) || "unavailable",
      checked_at: clean(evidence.checked_at) || new Date().toISOString(),
      guidance: clean(evidence.guidance) || assetGuidance("unavailable"),
      artifact_source: candidate.source,
    });
  }
  await requireFreshAssetEvidence(
    supabase,
    clean(deliverable.id),
    "deliverable_file",
    candidate.url,
  );
}

async function handleAssetAccessRead(
  supabase: SupabaseClient,
  req: Request,
  body: JsonMap,
): Promise<Response> {
  if (surfaceFor(body) !== "production") {
    throw new GatewayError(400, "invalid_surface_operation");
  }
  const id = clean(body.id);
  if (!id) throw new GatewayError(400, "entity_id_required");
  const requestedClientSlug = clean(body.client_slug);
  if (!requestedClientSlug) throw new GatewayError(400, "client_slug_required");
  // Authenticate against the caller-declared scope before resolving the id.
  // Missing, cross-client and cross-team targets all collapse to the same 403,
  // so this protected read cannot be used to enumerate deliverable ids.
  const principal = await authenticate(supabase, req, body, requestedClientSlug);
  if (principal.kind === "client") throw new GatewayError(403, "asset_scope_forbidden");
  const client = principal.client || await clientBySlug(supabase, requestedClientSlug);
  if (!client || client.active !== true) throw new GatewayError(403, "asset_scope_forbidden");
  const { data, error } = await supabase.from("deliverables")
    .select("*")
    .eq("id", id)
    .eq("client_slug", requestedClientSlug)
    .maybeSingle();
  if (error) throw new GatewayError(503, "entity_lookup_unavailable");
  if (!data) throw new GatewayError(403, "asset_scope_forbidden");
  const existing = data as JsonMap;
  const targetClientSlug = clean(existing.client_slug);
  const team = normalizeTeam(existing.team);
  if (!targetClientSlug || !team) throw new GatewayError(403, "asset_scope_forbidden");
  if (principal.kind === "staff"
      && !staffAssetReadAllowed(principal.keyRole, principal.memberTeam, team)) {
    throw new GatewayError(403, "asset_scope_forbidden");
  }
  return json({
    ok: true,
    complete: true,
    id,
    client_slug: targetClientSlug,
    team,
    /* WHAT THIS DEPLOY CAN ANSWER.
     *
     * The browser reaches main through GitHub Pages the moment a PR merges,
     * and this function is deployed afterwards by hand -- so there is always a
     * window where the page is newer than the gateway. For a WRITE that window
     * is harmless: every layer fails closed, and the control is refused with a
     * reason. For a READ it is not. A page asking for an action this deploy has
     * never heard of gets a 400 unsupported_action on every attempt, which is a
     * failed request in the console, in the network panel, and in the live
     * polish lane -- for a feature that is merely not deployed yet.
     *
     * So the reads that arrived after this one are announced here rather than
     * assumed. The browser already calls this on every detail open, so feature
     * detection costs nothing extra, and a page older than this deploy simply
     * ignores a field it does not read. */
    capabilities: ASSET_READ_CAPABILITIES,
    /* LINKS FIRST (2026-12-27). Asking Drive or Frame.io about a link nobody opened lately takes 2 to 8 seconds, and
     * the page showed nothing until every answer was in. With `links_first` it gets the links at once, "checking" where
     * nothing fresh is known, and asks again without it for the verdicts. The same people, after the same checks above,
     * get the same links as before. Refresh access always looks. */
    ...(await assetSnapshot(supabase, existing, body.recheck === true, body.links_first === true && body.recheck !== true)),
  });
}

/*
 * RAW FOOTAGE AND THE FRAME FOLDER BECOME EDITABLE (2026-08-31).
 *
 * Owner: "anyone should be able to change the link of the raw footage, or the
 * frame folder, or the deliverable file, just not the filming plan."
 *
 * These two live on the BATCH, not the deliverable, which is why they had no
 * write path at all: handleEntityOperation refuses every batch-entity mutation
 * except `comment`, and nothing else in the estate writes them after intake.
 *
 * This is a separate handler rather than a branch inside handleEntityOperation
 * for one reason: that function's first act is to resolve a DELIVERABLE by id
 * and everything after it -- CAS against a deliverable row, status transitions,
 * the assignee binding, the Linear mirror leg, the artifact gate -- is written
 * for a deliverable. A batch folder link shares none of it. Threading a second
 * entity kind through that path would mean guarding each of those steps, which
 * is precisely how a rule ends up written twice and drifting.
 *
 * The permission question is answered once, by staffOperationAllowed, and the
 * slot whitelist is answered twice on purpose: here for a fast, specific
 * refusal, and again inside production_batch_asset_write, so the filming plan
 * stays unreachable even for a caller that is not this function.
 */
async function handleBatchAssetWrite(
  supabase: SupabaseClient,
  req: Request,
  body: JsonMap,
  surface: string,
  sourceEditedAt: string,
): Promise<Response> {
  const batchId = clean(body.id);
  if (!batchId) throw new GatewayError(400, "entity_id_required");
  const slot = lower(body.slot);
  const column = batchAssetColumn(slot);
  if (!column) throw new GatewayError(400, "batch_asset_slot_unsupported");
  const requestedClientSlug = clean(body.client_slug);
  if (!requestedClientSlug) throw new GatewayError(400, "client_slug_required");
  // Same anti-enumeration ordering the protected asset reader uses: authenticate
  // the caller-declared scope BEFORE resolving the id, so a missing batch and a
  // cross-client batch are one indistinguishable refusal.
  const principal = await authenticate(supabase, req, body, requestedClientSlug);
  if (principal.kind === "client") throw new GatewayError(403, "operation_forbidden");
  const client = principal.client || await clientBySlug(supabase, requestedClientSlug);
  if (!client || client.active !== true) throw new GatewayError(403, "operation_forbidden");
  const { data, error } = await supabase.from("batches")
    .select("*")
    .eq("id", batchId)
    .eq("client_slug", requestedClientSlug)
    .maybeSingle();
  if (error) throw new GatewayError(503, "entity_lookup_unavailable");
  if (!data) throw new GatewayError(403, "operation_forbidden");
  const existing = data as JsonMap;
  /* `batches.team` is NOT reliably populated, and refusing on that made both
     editable asset slots unwritable by everyone, on every post, from the day
     they shipped. Measured 2026-08-31: 303 of 1,644 batches carry a null team,
     including one created ninety seconds before the round-3 tester hit it
     (PR #1186). Some creation paths set it and some do not; that intake gap is
     real and is tracked separately, but it must not be what decides whether a
     folder link can be saved.

     So the team is DERIVED from the batch's own deliverables when the column is
     empty. That is not a guess: a batch's team is the team of the work in it,
     and the deliverables carry it reliably. It is not written back: this read
     must not mutate, and guessing a column into the row is how a wrong value
     becomes permanent.

     EVERY TEAM THE BATCH SERVES IS CHECKED, not the first one found. These
     slots are batch-level -- one raw-footage folder and one frame folder for
     the whole post, read by every sibling on every team -- so a mixed batch
     that authorized on whichever child sorted first would make the answer
     depend on row order. Under the current flag that is invisible; under a
     per-team rollback it is the difference between accepting a write that also
     serves a rolled-back team and refusing one that was fine. Raised by Codex
     on PR 1187. The SQL half asserts authority per team for the same reason;
     the two must agree or the gateway becomes a lie about what will happen.

     If there are no teams at all, the refusal stands -- that batch genuinely
     has no scope to authorize against. */
  const teams = new Set<string>();
  const ownTeam = normalizeTeam(existing.team);
  if (ownTeam) teams.add(ownTeam);
  const { data: kids, error: kidsError } = await supabase.from("deliverables")
    .select("team")
    .eq("batch_id", batchId)
    .eq("client_slug", requestedClientSlug)
    .limit(200);
  if (kidsError) throw new GatewayError(503, "entity_lookup_unavailable");
  for (const kid of (kids || []) as JsonMap[]) {
    const kidTeam = normalizeTeam(kid.team);
    if (kidTeam) teams.add(kidTeam);
  }
  if (!teams.size) throw new GatewayError(409, "entity_scope_unavailable");
  if (principal.kind === "staff") {
    for (const scopeTeam of teams) {
      if (!staffOperationAllowed(principal.keyRole, "batch_asset", principal.memberTeam, scopeTeam)) {
        throw new GatewayError(403, "operation_forbidden");
      }
    }
  }
  /* The event still needs a SCALAR team, and the first version of the
     multi-team check forgot it: replacing `let team` with a Set left a bare
     `team` in the event payload below -- an undeclared identifier that would
     have failed every batch_asset write, which is the exact operation the whole
     change exists to unbreak. Caught by Codex on PR 1188, after merge and
     before deploy.
     The event is a RECORD, not a gate, so it keeps a deterministic scalar for
     readers that expect one -- the batch own stamp when it has one, else the
     lowest-sorted derived team so two identical writes cannot disagree -- and
     carries the full set beside it, because on a mixed batch a single team
     misdescribes what the write actually touched. */
  const scopeTeams = [...teams].sort();
  const eventTeam = ownTeam || scopeTeams[0];
  const requested = body.url !== undefined ? body.url : parseJson(body.patch).url;
  const url = clean(requested);
  if (url.length > MAX_ARTIFACT_URL_LENGTH) throw new GatewayError(400, "invalid_artifact_url");
  // An empty value CLEARS the slot, deliberately. A wrong folder link was
  // unfixable from every seat in the product until now; refusing the erase
  // would leave half of that problem in place.
  if (url && (assetUrlType(url) === "invalid" || !assetTypeAllowed(slot, url))) {
    throw new GatewayError(400, "invalid_artifact_url");
  }
  // Optimistic concurrency against the batch row, not a deliverable. Two people
  // pasting different folders within the same minute is the exact case, and the
  // loser gets the winner's value back rather than a silent overwrite.
  if (body.expected_updated_at !== undefined
      && clean(existing.updated_at) !== clean(body.expected_updated_at)) {
    throw new GatewayError(409, "write_conflict", {
      conflict: true,
      batch: publicRow(existing),
      url: clean(existing[column]) || null,
    });
  }
  // The probe is a report, never a gate. A folder that is not shared yet is the
  // normal state of a frame folder someone just created, and refusing the link
  // for it would recreate the dead end this whole change exists to remove. The
  // panel shows the state the next read measures.
  /*
   * NO `outbound`, AND THAT IS THE WHOLE FIX.
   *
   * A batch folder link has no Linear counterpart. ROLLBACK.md has said so
   * since this shipped -- "no outbox leg and no Linear mirror, so there is no
   * queue to drain and nothing in-flight to reconcile" -- but the event was
   * built WITH an outbound object anyway, purely to carry the descriptive slot
   * and team fields. That object is the enqueue signal, so every batch asset
   * write requested a mirror intent for an operation that has no mirror. With
   * no `payload` inside it, mirror_outbox_enqueue found no
   * `_f27_authority_generation` and stored coalesce(null, -1);
   * track_b_f27_hold_guard compared -1 against the live team fence and raised
   *
   *     f27_authority_generation_stale:<team>
   *
   * A raw PL/pgSQL exception is not a GatewayError, so the outer catch turned
   * it into 500 write_failed -- a `wait`-class code telling three separate
   * people, over two days, that a service had not answered and to try again in
   * a moment. It never would.
   *
   * THE SECOND OF TWO BLOCKERS ON ONE CALL STACK, and the first hid it: the
   * missing client_slug (#1194) raised 23502 inside batch_write's upsert,
   * several statements before the audit row this trigger hangs off, so nothing
   * ever got far enough to reach it. Measured after that fix shipped:
   * `deliverable_events where action = 'batch_asset_change'` was still 0, for
   * all time.
   *
   * NOTHING IS LOST FROM THE AUDIT ROW. batch_write writes the whole event
   * into deliverable_events.payload, so slot, team and teams sit in the event
   * body where they were always describing something rather than requesting
   * something. entity/entity_id/operation are dropped: they addressed the
   * outbox row, and the audit row already carries batch_id and its own action.
   *
   * Do NOT "fix" this by fencing the payload instead. That makes the outbox
   * row valid and hands linear-outbound a `batch_asset` operation it has no
   * handler for, inventing a mirror leg for something with nothing to mirror.
   */
  const event = {
    ...eventFor("batch_asset", principal, sourceEditedAt, surface, null),
    slot,
    source_edited_at: sourceEditedAt,
    test_only: principal.testOnly,
    legacy_parity: false,
    team: eventTeam,
    teams: scopeTeams,
  };
  const written = parseJson(await rpc(supabase, "production_batch_asset_write", {
    p_batch_id: batchId,
    p_client_slug: requestedClientSlug,
    p_slot: slot,
    p_url: url || null,
    p_event: event,
  }));
  if (!clean(written.id)) throw new GatewayError(500, "native_response_refresh_failed");
  return json({
    ok: true,
    native_committed: true,
    slot,
    batch: publicRow(written),
    url: clean(written[column]) || null,
  });
}

/*
 * A POST'S OWN DESCRIPTION (2026-09-01).
 *
 * Owner, 2026-08-31: "I need to be able to edit the description and it says
 * that the post batch parent cannot ... any parent issue should be able to ...
 * the description should be editable". On what shape he wanted: "I want it like
 * linear, so there's a description for the parent issue, and then there is the
 * description for all of the sub-issues."
 *
 * That is already the data model -- a sub-issue has its own `brief`, the batch
 * parent has `batches.description`, and neither is shared into the other. The
 * only missing piece was a way to write the parent half, because the ordinary
 * `description` operation refuses a batch entity outright
 * (unsupported_batch_operation) and nothing else could reach the column.
 *
 * DELIBERATELY ITS OWN OPERATION rather than `description` with entity=batch.
 * The deliverable description has a Linear mirror leg and rides the outbox and
 * fingerprint machinery; a post description has no counterpart in Linear and
 * must not touch any of it. Widening the existing branch would have meant a
 * mode flag threaded through the mirror path -- the same structure that made
 * the batch_asset outbound bug possible. A separate operation cannot
 * accidentally enqueue anything.
 *
 * NO `outbound` ON THE EVENT, for exactly the reason written at length in
 * handleBatchAssetWrite above: the presence of that key IS the enqueue signal
 * for track_b_enqueue_outbound_intent, and a batch write with no mirror leg
 * that requests one dies in the F27 authority fence as
 * f27_authority_generation_stale -> 500 write_failed, a `wait`-class code that
 * tells the user to try again in a moment forever. Nothing is lost: batch_write
 * records the whole event body in deliverable_events.payload.
 */
async function handleBatchDescriptionWrite(
  supabase: SupabaseClient,
  req: Request,
  body: JsonMap,
  surface: string,
  sourceEditedAt: string,
): Promise<Response> {
  const batchId = clean(body.id);
  if (!batchId) throw new GatewayError(400, "entity_id_required");
  const requestedClientSlug = clean(body.client_slug);
  if (!requestedClientSlug) throw new GatewayError(400, "client_slug_required");
  // Same anti-enumeration ordering the asset writer uses: authenticate the
  // caller-declared scope BEFORE resolving the id, so a missing batch and a
  // cross-client batch are one indistinguishable refusal.
  const principal = await authenticate(supabase, req, body, requestedClientSlug);
  if (principal.kind === "client") throw new GatewayError(403, "operation_forbidden");
  const client = principal.client || await clientBySlug(supabase, requestedClientSlug);
  if (!client || client.active !== true) throw new GatewayError(403, "operation_forbidden");
  const { data, error } = await supabase.from("batches")
    .select("*")
    .eq("id", batchId)
    .eq("client_slug", requestedClientSlug)
    .maybeSingle();
  if (error) throw new GatewayError(503, "entity_lookup_unavailable");
  if (!data) throw new GatewayError(403, "operation_forbidden");
  const existing = data as JsonMap;
  /* Team derivation is identical to the asset writer and identical to the SQL
     half, and it has to be all three: `batches.team` is null on 303 of 1,644
     batches, a description is read by every sibling on every team, and a mixed
     batch that authorized on whichever team happened to be recorded would make
     the answer depend on row order. */
  const teams = new Set<string>();
  const ownTeam = normalizeTeam(existing.team);
  if (ownTeam) teams.add(ownTeam);
  const { data: kids, error: kidsError } = await supabase.from("deliverables")
    .select("team")
    .eq("batch_id", batchId)
    .eq("client_slug", requestedClientSlug)
    .limit(200);
  if (kidsError) throw new GatewayError(503, "entity_lookup_unavailable");
  for (const kid of (kids || []) as JsonMap[]) {
    const kidTeam = normalizeTeam(kid.team);
    if (kidTeam) teams.add(kidTeam);
  }
  if (!teams.size) throw new GatewayError(409, "entity_scope_unavailable");
  if (principal.kind === "staff") {
    for (const scopeTeam of teams) {
      if (!staffOperationAllowed(principal.keyRole, "batch_description", principal.memberTeam, scopeTeam)) {
        throw new GatewayError(403, "operation_forbidden");
      }
    }
  }
  const scopeTeams = [...teams].sort();
  const eventTeam = ownTeam || scopeTeams[0];
  const descriptionValue = body.description !== undefined
    ? body.description
    : parseJson(body.patch).description;
  const description = canonicalDescription(descriptionValue);
  // An empty string CLEARS the description, deliberately, and is not the same
  // as an absent/oversized/NUL-bearing value, which is refused.
  if (description == null) throw new GatewayError(400, "invalid_description");
  // Optimistic concurrency against the batch row. Two people rewriting the same
  // post description within a minute is the case; the loser gets the winner's
  // text back rather than a silent overwrite.
  if (body.expected_updated_at !== undefined
      && clean(existing.updated_at) !== clean(body.expected_updated_at)) {
    throw new GatewayError(409, "write_conflict", {
      conflict: true,
      batch: publicRow(existing),
      description: existing.description == null ? "" : String(existing.description),
    });
  }
  const event = {
    ...eventFor("batch_description", principal, sourceEditedAt, surface, null),
    source_edited_at: sourceEditedAt,
    test_only: principal.testOnly,
    legacy_parity: false,
    team: eventTeam,
    teams: scopeTeams,
  };
  /* The expectation goes THROUGH to the RPC, which re-checks it under its row
     lock. The comparison above is a fast refusal that saves a round trip; it
     cannot be the only one, because two saves that start together both read
     this row unlocked, both see the same clock, and both pass a check made
     before either transaction exists. Raised by review on #1203. */
  const written = parseJson(await rpc(supabase, "production_batch_description_write", {
    p_batch_id: batchId,
    p_client_slug: requestedClientSlug,
    p_description: description,
    p_expected_updated_at: body.expected_updated_at === undefined
      ? null
      : clean(body.expected_updated_at),
    p_event: event,
  }));
  if (!clean(written.id)) throw new GatewayError(500, "native_response_refresh_failed");
  /* `description` is a TOP-LEVEL field because publicRow does not carry one --
     it is the shared deliverable projection, and widening it would put a
     description on every row that answers any write. The browser reads this
     field; review on #1203 caught it reading `batch.description`, which is
     always undefined and turned every successful save into an empty string
     written back over the text just typed. */
  return json({
    ok: true,
    native_committed: true,
    batch: publicRow(written),
    description: written.description == null ? "" : String(written.description),
  });
}

/*
 * ONE READ FOR EVERY FILE IN A BATCH (2026-08-31).
 *
 * Owner: "this is a link that people should be able to click on when they are
 * viewing the parent issue and they see the list of sub-issues and there is the
 * pill for the due date and the project and there should be a pill to open that
 * file."
 *
 * The browser cannot answer this on its own: production_deliverables_browser_v1
 * does not expose file_url, and exposing it would publish the deliverable link
 * of every client under the public anon key. The alternative -- running the
 * ordinary asset read once per child -- would be one authenticated request and
 * four outbound probes per sub-issue just to draw a row of pills. On the
 * fourteen-child posts the owner works with, that is fifty-six probes to render
 * a list.
 *
 * So this answers the narrow question the list actually asks: which children of
 * this batch have a file, and where does it point. No probing -- a pill opens a
 * link, it does not certify one, and the panel of the sub-issue still probes
 * when someone opens it. Per-team read permission is applied per row and a
 * refused row is simply absent, because a list is not the place to explain a
 * permission the reader was never offered.
 */
async function handleBatchFilesRead(
  supabase: SupabaseClient,
  req: Request,
  body: JsonMap,
): Promise<Response> {
  if (surfaceFor(body) !== "production") {
    throw new GatewayError(400, "invalid_surface_operation");
  }
  const batchId = clean(body.batch_id);
  if (!batchId) throw new GatewayError(400, "entity_id_required");
  const requestedClientSlug = clean(body.client_slug);
  if (!requestedClientSlug) throw new GatewayError(400, "client_slug_required");
  // Same anti-enumeration ordering as the protected asset reader: the declared
  // scope authenticates before any id is resolved.
  const principal = await authenticate(supabase, req, body, requestedClientSlug);
  if (principal.kind === "client") throw new GatewayError(403, "asset_scope_forbidden");
  const client = principal.client || await clientBySlug(supabase, requestedClientSlug);
  if (!client || client.active !== true) throw new GatewayError(403, "asset_scope_forbidden");
  const { data, error } = await supabase.from("deliverables")
    .select("id,team,origin,card_id,client_slug,file_url,batch_id")
    .eq("batch_id", batchId)
    .eq("client_slug", requestedClientSlug)
    .limit(500);
  if (error) throw new GatewayError(503, "entity_lookup_unavailable");
  const rows = (data || []) as JsonMap[];
  const files: JsonMap[] = [];
  const pendingCards: JsonMap[] = [];
  for (const row of rows) {
    const team = normalizeTeam(row.team);
    if (!team) continue;
    if (principal.kind === "staff"
        && !staffAssetReadAllowed(principal.keyRole, principal.memberTeam, team)) {
      continue;
    }
    const url = clean(row.file_url);
    if (url) {
      files.push({ id: clean(row.id), url, source: "deliverable" });
      continue;
    }
    // No canonical file: this row may still be answered by the card bound to
    // it. Collected here and resolved in ONE query per surface below.
    pendingCards.push(row);
  }
  /* ONE QUERY PER SURFACE, not one per row.
     The first version called boundCardArtifact per fileless child, and awaited
     each in turn -- on a fourteen-child post that is fourteen sequential
     round-trips to answer a list of pills, on a surface that made no request at
     all a day ago. The read is meant to be the cheap alternative to probing
     every child; a serial fan-out gave that back. Cards are fetched by id set
     and matched in memory against the SAME binding rule boundCardArtifact
     applies, so the semantics are unchanged and only the number of queries
     moves. */
  for (const [surface, table] of Object.entries(CARD_SURFACE_TABLES)) {
    const rowsForSurface = pendingCards.filter(row => lower(row.origin) === surface);
    if (!rowsForSurface.length) continue;
    const cardIds = [...new Set(rowsForSurface.map(row => clean(row.card_id)).filter(Boolean))];
    if (!cardIds.length) continue;
    const { data: cardData, error: cardError } = await supabase.from(table)
      .select("id,client,asset_url,thumbnail_url,video_deliverable_id,graphic_deliverable_id")
      .eq("client", requestedClientSlug)
      .in("id", cardIds);
    // A lookup failure raises rather than collapsing into "no file", so a blip
    // cannot read as a batch whose children have nothing attached.
    if (cardError) throw new GatewayError(503, "entity_lookup_unavailable");
    const cardById = new Map(
      ((cardData || []) as JsonMap[]).map(card => [clean(card.id), card]),
    );
    for (const row of rowsForSurface) {
      const card = cardById.get(clean(row.card_id));
      if (!card) continue;
      const team = normalizeTeam(row.team);
      const urlColumn = team === "video" ? "asset_url" : "thumbnail_url";
      const linkColumn = team === "video" ? "video_deliverable_id" : "graphic_deliverable_id";
      // The identical binding requirement boundCardArtifact enforces: only the
      // card bound to THIS deliverable may speak for it, in both directions.
      if (clean(card[linkColumn]) !== clean(row.id)) continue;
      const cardUrl = clean(card[urlColumn]);
      if (!cardUrl) continue;
      files.push({
        id: clean(row.id),
        url: cardUrl,
        source: surface === "samples" ? "samples_card" : "calendar_card",
      });
    }
  }
  return json({
    ok: true,
    complete: true,
    batch_id: batchId,
    client_slug: requestedClientSlug,
    files,
  });
}

async function handleDescriptionRead(
  supabase: SupabaseClient,
  req: Request,
  body: JsonMap,
): Promise<Response> {
  if (surfaceFor(body) !== "production") {
    throw new GatewayError(400, "invalid_surface_operation");
  }
  const id = clean(body.id);
  if (!id) throw new GatewayError(400, "entity_id_required");
  const requestedClientSlug = clean(body.client_slug);
  if (!requestedClientSlug) throw new GatewayError(400, "client_slug_required");
  // Resolve authentication against the declared roster scope before the id,
  // matching the protected asset-reader anti-enumeration boundary.
  const principal = await authenticate(supabase, req, body, requestedClientSlug);
  if (principal.kind === "client") throw new GatewayError(403, "description_scope_forbidden");
  const client = principal.client || await clientBySlug(supabase, requestedClientSlug);
  if (!client || client.active !== true) {
    throw new GatewayError(403, "description_scope_forbidden");
  }
  const { data, error } = await supabase.from("deliverables")
    .select("*")
    .eq("id", id)
    .eq("client_slug", requestedClientSlug)
    .maybeSingle();
  if (error) throw new GatewayError(503, "entity_lookup_unavailable");
  if (!data) throw new GatewayError(403, "description_scope_forbidden");
  const existing = data as JsonMap;
  const targetClientSlug = clean(existing.client_slug);
  const team = normalizeTeam(existing.team);
  if (!targetClientSlug
      || !team
      || (principal.kind === "staff"
        && !staffAssetReadAllowed(principal.keyRole, principal.memberTeam, team))) {
    throw new GatewayError(403, "description_scope_forbidden");
  }
  return json({
    ok: true,
    complete: true,
    row: publicDescriptionRow(existing),
    media: await projectBriefMedia(supabase, existing, Deno.env.get("SUPABASE_URL")),
  });
}

async function handleLabelsRead(
  supabase: SupabaseClient,
  req: Request,
  body: JsonMap,
): Promise<Response> {
  if (surfaceFor(body) !== "production") {
    throw new GatewayError(400, "invalid_surface_operation");
  }
  const id = clean(body.id);
  if (!id) throw new GatewayError(400, "entity_id_required");
  const { data, error } = await supabase.from("deliverables").select("*").eq("id", id).maybeSingle();
  if (error) throw new GatewayError(503, "entity_lookup_unavailable");
  if (!data) throw new GatewayError(404, "entity_not_found");
  const existing = data as JsonMap;
  const targetClientSlug = clean(existing.client_slug);
  const team = normalizeTeam(existing.team);
  if (!targetClientSlug || !team) throw new GatewayError(409, "entity_scope_unavailable");
  const principal = await authenticate(supabase, req, body, targetClientSlug);
  if (principal.kind === "client") throw new GatewayError(403, "operation_forbidden");
  const authority = principal.testOnly ? "syncview" : await authorityFor(supabase, team);
  // Native catalog only (B2 Slice 8): anything but an installed native
  // catalog is refused as held; there is no Linear fallback.
  const config = await nativeLabelCatalogConfig(supabase, team);
  if (config.mode !== "native") throw new GatewayError(503, "native_label_catalog_held");
  const nativeVersion = String(config.version_id);
  const native = nativeLabelSnapshot(existing);
  if (!native) throw new GatewayError(409, "native_label_state_incomplete", { complete: false });
  const read = await readNativeLabelCatalog(supabase, nativeVersion, team);
  return json({
    ok: true, complete: true, authority, catalog_version: nativeVersion,
    catalog: mergeLabelCatalog(read.catalog as JsonMap[], native.labels),
    selected_label_ids: native.ids, selected_labels: native.labels,
  });
}

const RECOVERY_OWNED_FIELDS = [
  "video_status", "graphic_status", "status", "client_video_approved_at", "client_graphic_approved_at",
  "client_caption_approved_at", "client_title_approved_at", "kasper_approved_at",
];

function recoveryFieldMap(value: unknown, code: string): JsonMap {
  const map = parseJson(value);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new GatewayError(400, code);
  const out: JsonMap = {};
  for (const [key, raw] of Object.entries(map)) {
    if (!RECOVERY_OWNED_FIELDS.includes(key) || typeof raw !== "string") throw new GatewayError(400, code);
    out[key] = raw;
  }
  return out;
}

// Calendar feedback recovery. The browser re-sends the exact original comment
// request plus `recover_source`; the gateway rebuilds the add identity with the
// shared reconstruction, rebuilds the reserved companion status identity from
// the exact status request bytes, validates the owned field allowlist, and
// hands one request to calendar_feedback_recovery_apply_v1. Every write, lock,
// CAS and hold decision lives in that RPC.
async function recoverCalendarFeedback(
  supabase: SupabaseClient,
  body: JsonMap,
  operation: string,
  surface: string,
  requestId: string,
  sourceEditedAt: string,
  entity: Entity,
  id: string,
  existing: JsonMap,
  targetClientSlug: string,
  team: string,
  principal: Principal,
): Promise<Response> {
  if (principal.kind !== "client") throw new GatewayError(403, "operation_forbidden");
  if (surface !== "calendar" || entity !== "deliverable" || operation !== "comment") {
    throw new GatewayError(400, "recover_source_unsupported");
  }
  const recover = parseJson(body.recover_source);
  if (!body.recover_source || typeof body.recover_source !== "object" || Array.isArray(body.recover_source)) {
    throw new GatewayError(400, "invalid_recover_source");
  }
  const component = lower(recover.component);
  if (component !== "video" && component !== "graphic") throw new GatewayError(400, "invalid_recover_source");
  const commentInput = parseJson(body.comment);
  const requestedCardId = clean(body.card_id || commentInput.card_id);
  if (!requestedCardId || clean(recover.card_id) !== requestedCardId) throw new GatewayError(400, "invalid_recover_source");
  // The same front-door binding the accepted add satisfied, plus an actual
  // card binding: recovery writes the card row, so an unbound target is out.
  if (!clientCommentFrontDoorTargetAllowed(surface, existing, component, requestedCardId, principal.clientSlug)
      || clean(existing.card_id) !== requestedCardId) {
    throw new GatewayError(403, "comment_forbidden");
  }
  const intent = await reconstructCommentAdd(
    supabase, body, surface, requestId, entity, id, targetClientSlug, team, principal, body.legacy_parity === true,
  );
  const kind = lower(recover.kind);
  if (!intent.suppliedNativeId || intent.parentId || intent.audience !== "client"
      || intent.component !== component
      || (kind !== "note" && kind !== "tweak")
      || intent.isTweak !== (kind === "tweak")
      || (kind === "tweak" && (intent.round == null || intent.round < 1))) {
    throw new GatewayError(400, "invalid_recover_source");
  }
  const expectedUpdatedAt = clean(recover.expected_updated_at);
  if (!expectedUpdatedAt) throw new GatewayError(400, "invalid_recover_source");
  const fields = recoveryFieldMap(recover.fields, "invalid_recover_source");
  const previous = recoveryFieldMap(recover.previous, "invalid_recover_source");
  if (Object.keys(previous).sort().join("|") !== Object.keys(fields).sort().join("|")
      || (kind === "note" && Object.keys(fields).length)
      || (kind === "tweak" && (fields[`${component}_status`] !== "Tweaks Needed"
        || Object.entries(fields).some(([key, value]) =>
          key === `${component}_status` || key === "status" ? value !== "Tweaks Needed"
            : key.endsWith("_approved_at") ? value !== "" : true)))) {
    throw new GatewayError(400, "invalid_recover_source");
  }

  let status: JsonMap | null = null;
  if (kind === "tweak") {
    const reservation = parseJson(recover.status);
    if (!recover.status || typeof recover.status !== "object" || typeof reservation.payload !== "string") {
      throw new GatewayError(409, "companion_status_unreserved");
    }
    let statusPayload: JsonMap;
    try { statusPayload = JSON.parse(reservation.payload); } catch { throw new GatewayError(400, "invalid_recover_source"); }
    if (!statusPayload || typeof statusPayload !== "object" || Array.isArray(statusPayload)) {
      throw new GatewayError(400, "invalid_recover_source");
    }
    const statusRequestId = validRequestId(statusPayload.request_id);
    const nextStatus = lower(statusPayload.status);
    if (lower(statusPayload.operation) !== "status" || lower(statusPayload.surface) !== "calendar"
        || lower(statusPayload.entity || "deliverable") !== "deliverable" || clean(statusPayload.id) !== id
        || !statusRequestId || nextStatus !== "tweak"
        || !clientOperationAllowed("status", "client_approval", nextStatus)) {
      throw new GatewayError(400, "invalid_recover_source");
    }
    // Bind the reserved status to this exact accepted comment, independently
    // of the browser's claim of ownership. Existing unbound status receipts
    // retain their identities and stay held; recovery never re-sends a status.
    const expectedStatusRequestId = "calendar:feedback-status:" + await sha256Hex(
      `calendar-feedback-status-v1\n${id}\n${intent.nativeCommentId}`,
    );
    if (statusRequestId !== expectedStatusRequestId) throw new GatewayError(409, "companion_status_unbound");
    const statusSourceEditedAt = sourceTimestamp(statusPayload.source_edited_at);
    const statusLegacyParity = statusPayload.legacy_parity === true;
    const statusFingerprint = await intentFingerprint({
      operation: "status", entity, id, requestId: statusRequestId, surface, legacyParity: statusLegacyParity,
      actorKey: principal.actorKey,
      patch: { status: nextStatus, status_at: statusSourceEditedAt },
    });
    status = {
      dedup_key: dedupKey("status", entity, id, statusRequestId),
      intent_fingerprint: statusFingerprint,
      native_status: nextStatus,
      reported_result: clean(reservation.result) || null,
    };
  }

  const request: JsonMap = {
    client: principal.clientSlug,
    card_id: requestedCardId,
    component,
    deliverable_id: id,
    actor: { name: principal.actorName, role: principal.actorRole, key: principal.actorKey },
    comment: {
      native_comment_id: intent.nativeCommentId,
      canonical_id: intent.productionCommentId,
      dedup_key: intent.dedup,
      intent_fingerprint: intent.fingerprint,
      body: intent.commentBody,
      is_tweak: intent.isTweak,
      round: intent.round,
      entry_created_at: sourceEditedAt,
    },
    status,
    source: { expected_updated_at: expectedUpdatedAt, fields, previous },
  };
  const result = parseJson(await rpc(supabase, "calendar_feedback_recovery_apply_v1", { p_request: request }));
  const outcome = clean(result.outcome);
  const canonical = await findReceiptComment(supabase, intent.dedup, intent.productionCommentId, intent.nativeCommentId);
  const materialization = parseJson(result.materialization);
  const response: JsonMap = {
    ok: outcome !== "held",
    recover_source: true,
    outcome,
    reason: clean(result.reason) || null,
    row: result.row && typeof result.row === "object" ? result.row : null,
    materialization: materialization.attempt_key ? {
      attempt_key: materialization.attempt_key,
      outcome: materialization.outcome,
      applied: materialization.applied,
      source_updated_at_before: materialization.source_updated_at_before,
      source_updated_at_after: materialization.source_updated_at_after,
      created_at: materialization.created_at,
    } : null,
    comment: canonical ? publicComment(canonical, principal) : null,
  };
  if (outcome === "held") return json({ ...response, error: "recovery_held" }, 409);
  if (!["materialized", "already_present", "already_materialized"].includes(outcome)) {
    throw new GatewayError(500, "recovery_result_invalid");
  }
  return json(response, 200);
}

/* A client's link may put its OWN approval back to client_approval for ten minutes, while nothing else happened to the part
   (_shared/client-take-back.mjs). Everything it is judged by is read here, from the ledger and the card. */
async function assertClientTakeBack(supabase: SupabaseClient, existing: JsonMap): Promise<void> {
  const cardId = clean(existing.card_id);
  const [events, card] = await Promise.all([
    supabase.from("deliverable_events").select("action, role, from_status, to_status, ts")
      .eq("deliverable_id", clean(existing.id)).order("ts", { ascending: false }).order("id", { ascending: false }).limit(50),
    supabase.from("calendar_posts")
      .select("id, status, posted_at, video_status, graphic_status, caption_status, title_status, video_deliverable_id, graphic_deliverable_id")
      .eq("client", clean(existing.client_slug)).eq("id", cardId).maybeSingle(),
  ]);
  if (events.error || card.error) throw new GatewayError(503, "entity_lookup_unavailable");
  const reason = deliverableTakeBackRefusal(existing, events.data as JsonMap[], card.data as JsonMap | null, Date.now());
  if (reason) throw new GatewayError(409, "take_back_refused", { reason });
}

async function handleEntityOperation(
  supabase: SupabaseClient,
  req: Request,
  body: JsonMap,
  operation: string,
  surface: string,
  requestId: string,
  sourceEditedAt: string,
): Promise<Response> {
  const entity = lower(body.entity || "deliverable") as Entity;
  if (!(["deliverable", "batch"] as string[]).includes(entity)) {
    throw new GatewayError(400, "invalid_entity");
  }
  if (entity === "batch" && operation !== "comment") {
    throw new GatewayError(400, "unsupported_batch_operation");
  }
  let preauthenticatedPrincipal: Principal | null = null;
  let attachmentClientSlug = "";
  if (operation === "attachment") {
    attachmentClientSlug = clean(body.client_slug);
    if (!attachmentClientSlug) throw new GatewayError(400, "client_slug_required");
    preauthenticatedPrincipal = await authenticate(
      supabase, req, body, attachmentClientSlug,
    );
    if (preauthenticatedPrincipal.kind === "client") {
      throw new GatewayError(403, "asset_scope_forbidden");
    }
    const client = preauthenticatedPrincipal.client
      || await clientBySlug(supabase, attachmentClientSlug);
    if (!client || client.active !== true) {
      throw new GatewayError(403, "asset_scope_forbidden");
    }
  }
  let id = clean(body.id);
  let resolvedData: JsonMap | null = null;
  if (!id
      && entity === "deliverable"
      && body.legacy_parity === true
      && (surface === "calendar" || surface === "sxr")
      && (operation === "status" || operation === "comment")) {
    const issue = clean(body.issue || body.linear_issue);
    if (!issue) throw new GatewayError(400, "entity_id_required");
    const candidates = new Map<string, JsonMap>();
    const columns = /^https?:\/\//i.test(issue)
      ? ["linear_issue_url"]
      : ["linear_issue_uuid", "linear_identifier"];
    for (const column of columns) {
      const { data: rows, error: lookupError } = await supabase.from("deliverables")
        .select("*")
        .eq(column, issue)
        .limit(2);
      if (lookupError) throw new GatewayError(503, "entity_lookup_unavailable");
      for (const row of (rows || []) as JsonMap[]) candidates.set(clean(row.id), row);
    }
    if (candidates.size === 0) throw new GatewayError(404, "entity_not_found");
    if (candidates.size !== 1) throw new GatewayError(409, "legacy_link_ambiguous");
    resolvedData = [...candidates.values()][0];
    id = clean(resolvedData.id);
  }
  if (!id) throw new GatewayError(400, "entity_id_required");
  const table = entity === "batch" ? "batches" : "deliverables";
  const lookup = resolvedData
    ? { data: resolvedData, error: null }
    : operation === "attachment"
      ? await supabase.from(table).select("*")
        .eq("id", id)
        .eq("client_slug", attachmentClientSlug)
        .maybeSingle()
      : await supabase.from(table).select("*").eq("id", id).maybeSingle();
  const { data, error } = lookup;
  if (error) throw new GatewayError(503, "entity_lookup_unavailable");
  if (!data) {
    throw operation === "attachment"
      ? new GatewayError(403, "asset_scope_forbidden")
      : new GatewayError(404, "entity_not_found");
  }
  const existing = data as JsonMap;
  const targetClientSlug = clean(existing.client_slug);
  const team = normalizeTeam(existing.team);
  if (!targetClientSlug || !team) throw new GatewayError(409, "entity_scope_unavailable");

  const principal = preauthenticatedPrincipal
    || await authenticate(supabase, req, body, targetClientSlug);
  if (operation === "attachment"
      && principal.kind === "staff"
      && !staffAssetReadAllowed(principal.keyRole, principal.memberTeam, team)) {
    // Missing, cross-client, and same-client cross-team ids share the exact
    // pre-mutation denial so a Creative cannot enumerate another team's work.
    throw new GatewayError(403, "asset_scope_forbidden");
  }
  if (entity === "deliverable") {
    // This single guard covers status, description, labels, due, assignee,
    // comments, and any future entity mutation before it can enqueue an
    // outbound write against a quarantined deterministic create UUID.
    await assertDeliverableIdentityWritable(supabase, existing);
  }
  const nextStatus = lower(body.status || parseJson(body.patch).status);
  if (surface === "production" && operation !== "comment") {
    if (!clean(body.expected_updated_at)
        || (operation === "status" && !clean(body.expected_status))) {
      throw new GatewayError(400, "cas_required");
    }
  }
  if (surface === "workload" && operation === "due" && !clean(body.expected_updated_at)) {
    throw new GatewayError(400, "cas_required");
  }
  // F136: the creative decision now reads the row's current status and current
  // assignee, not just the requested next status. CAS still guards concurrency;
  // this guards legality. A reconcile-only request writes nothing, so it is not
  // judged against where the row sits now (staffReconcileAllowed below does
  // it; the client half follows). Live 2026-12-22: one designer's page asked
  // about a change that had landed four days earlier, 150 times in one morning.
  if (principal.kind === "staff"
      && body.reconcile_only !== true
      && !staffOperationAllowed(principal.keyRole, operation, principal.memberTeam, team, nextStatus, {
        currentStatus: lower(existing.status),
        targetAssigneeId: clean(existing.assignee_id),
        actorMemberId: clean(principal.memberId),
      })) {
    throw new GatewayError(403, "operation_forbidden");
  }
  if ((operation === "labels" || operation === "description" || operation === "attachment")
      && principal.kind === "client") {
    throw new GatewayError(403, "operation_forbidden");
  }
  // Client transition policy is resolved before any provider probe. A
  // forbidden status request must not gain an artifact-existence oracle.
  // A reconcile-only request is exempt from the CURRENT-status half: it writes
  // nothing, it only asks whether this principal's own earlier request landed,
  // so judging it against where the card sits NOW refuses the question once
  // the card has moved on. Live 2026-09-23: one client's approve committed on
  // 2026-08-15, the card went to Posted on 2026-08-21, and the client's browser
  // repair journal re-asked "did my approve land?" on every calendar refresh,
  // drawing 46 silent 403 operation_forbidden refusals in one day.
  // reconcileEntityOperation still refuses any client status outside
  // approved/tweak, and a client never reaches the smm_approval probe below.
  // The one exception: a client takes back their own approval. It is judged below, once this is known not to be the same
  // request sent again after its answer was lost (then the part is back at client_approval already).
  const clientTakesBack = operation === "status" && principal.kind === "client" && entity === "deliverable"
    && surface === "calendar" && body.reconcile_only !== true && nextStatus === "client_approval"
    && ["approved", "client_approval"].includes(lower(existing.status));
  if (operation === "status"
      && principal.kind === "client"
      && body.reconcile_only !== true
      && !clientTakesBack
      && !clientOperationAllowed(operation, existing.status, nextStatus)) {
    throw new GatewayError(403, "operation_forbidden");
  }
  if (body.reconcile_only === true) {
    if (principal.kind === "staff"
        && !staffReconcileAllowed(
          principal.keyRole, operation, principal.memberTeam, team, nextStatus, clean(principal.memberId),
        )) {
      throw new GatewayError(403, "operation_forbidden");
    }
    // Reconcile resolves its own historical authority inside
    // reconcileEntityOperation and is permitted for still-Linear-authoritative
    // teams, so the approval-artifact gate stays here before delegating.
    if (operation === "status" && nextStatus === "smm_approval") {
      await assertGraphicsApprovalArtifact(supabase, existing);
    }
    return await reconcileEntityOperation(
      supabase,
      body,
      operation,
      surface,
      requestId,
      sourceEditedAt,
      entity,
      id,
      table,
      targetClientSlug,
      team,
      principal,
    );
  }
  if (body.recover_source !== undefined) {
    // Calendar feedback recovery: finish an owned client note/tweak whose
    // native add was accepted but whose source-card save failed. Read-only at
    // the gateway; the single service RPC owns every write and every hold.
    return await recoverCalendarFeedback(
      supabase, body, operation, surface, requestId, sourceEditedAt, entity, id, existing, targetClientSlug, team, principal,
    );
  }
  // An exact accepted native label receipt is a read-only result adoption,
  // not renewed admission. Current caller/scope/operation checks above still
  // apply; a later authority outage or flip must not erase accepted work.
  if (operation === "labels" && entity === "deliverable" && surface === "production"
      && principal.kind === "staff" && !principal.testOnly && body.legacy_parity !== true) {
    const acceptedDedup = dedupKey(operation, entity, id, requestId);
    const { data: accepted, error: acceptedError } = await supabase.from("mirror_outbox")
      .select("payload,status,linear_result").eq("dedup_key", acceptedDedup).maybeSingle();
    if (acceptedError) throw new GatewayError(503, "idempotency_lookup_unavailable");
    if (accepted && Object.prototype.hasOwnProperty.call(parseJson(accepted.payload), "_native_label_catalog_version")) {
      const acceptedVersion = clean(parseJson(accepted.payload)._native_label_catalog_version);
      if (!UUID_RE.test(acceptedVersion) || accepted.status !== "skipped"
          || parseJson(accepted.linear_result).native_labels !== true
          || parseJson(accepted.linear_result).catalog_version !== acceptedVersion) {
        throw new GatewayError(409, "idempotency_conflict");
      }
      const labelIds = canonicalLabelIds(body.label_ids);
      if (!labelIds) throw new GatewayError(400, "invalid_label_ids");
      const fingerprint = await intentFingerprint({
        operation, entity, id, requestId, surface, legacyParity: false,
        actorKey: principal.actorKey, patch: { label_ids: labelIds },
      });
      const matched = await assertDedupIntent(supabase, acceptedDedup,
        dedupExpectation(principal, team, sourceEditedAt, {
          entity, entity_id: id, operation, legacy_parity: false, test_only: false,
        }, fingerprint));
      if (!matched) throw new GatewayError(503, "idempotency_lookup_unavailable");
      const current = parseJson(await currentEntityRow(supabase, table, id));
      if (clean(current.client_slug) !== targetClientSlug || normalizeTeam(current.team) !== team) {
        throw new GatewayError(409, "idempotent_result_missing");
      }
      return json({ ok: true, native_committed: true, replayed: true, read_only: true,
        authority: "syncview", authority_source: "accepted_native_receipt", legacy_parity: false,
        mirror_pending: false, mirror: { attempted: false, acknowledged: true, not_applicable: true },
        row: publicRow(current), ...selectedLabelReceipt(current), catalog_version: acceptedVersion });
    }
  }
  // Resolve the full write-authority chain — team authority, lane eligibility,
  // legacy-parity, and the F27 generation fence — BEFORE any provider probe. A
  // write-ineligible request (a Linear-authoritative team, an unreadable
  // authority flag, or a failed generation fence) must be rejected before
  // assertGraphicsApprovalArtifact performs an external access and upserts
  // production_asset_access_checks.
  const authority = principal.testOnly ? "syncview" : await authorityFor(supabase, team);
  const legacyParity = authorityLane(
    authority,
    principal,
    surface,
    operation,
    body.legacy_parity === true,
  );
  const authorityGeneration = await f27WriteAuthorizationGeneration(supabase, team);
  if (operation === "status" && nextStatus === "smm_approval") {
    await assertGraphicsApprovalArtifact(supabase, existing);
  }
  // F2 controls draining, not whether an intent exists. F32 has not installed
  // an owner-controlled retired epoch, so applicable comment mutations keep
  // queuing while F2 is off, missing, or unreadable like every native writer.
  const commentMirrorEnabled = operation === "comment";
  let dedup = dedupKey(operation, entity, id, requestId);
  const outboundBase: JsonMap = {
    entity: operation === "comment" ? "comment" : entity,
    entity_id: id,
    operation,
    dedup_key: dedup,
    source_edited_at: sourceEditedAt,
    test_only: principal.testOnly,
    legacy_parity: legacyParity,
  };

  let result: unknown;
  let labelsReceipt: JsonMap | null = null;
  let nativeLabels = false;
  let nativeOrdinary = false;
  let suppressLabelDrain = false;
  let labelCatalogVersion = "";
  let projectionReceipt: JsonMap | null = null;
  let nativeAssignment = false;
  let commentMirrorApplicable = operation !== "comment" || commentMirrorEnabled;
  if (operation === "comment") {
    const commentInput = parseJson(body.comment);
    const action = normalizeCommentAction(commentInput.action || "add");
    if (!action) throw new GatewayError(400, "invalid_comment_action");
    // The card the client presents it is authorized for. It must exactly match
    // the target deliverable's card binding (clientCommentTargetAllowed), the
    // same card the protected reader gates on — never merely "some card id".
    const requestedCardId = clean(body.card_id || commentInput.card_id);
    let lifecycleRow: JsonMap | null = null;
    let commentBody = String(commentInput.body == null ? body.body || "" : commentInput.body).trim();
    let audience = principal.kind === "client" ? "client" : lower(commentInput.audience || "internal");
    let suppliedNativeId = clean(commentInput.native_comment_id);
    let productionCommentId = "";
    let nativeCommentId = "";
    let parentId = "";
    let commentDependsOnId: number | null = null;
    let expectedCommentVersion: number | null = null;
    let expectedCommentUpdatedAt = "";
    let frontDoorDelete = false;

    if (action === "add") {
      if (!commentBody || commentBody.length > MAX_COMMENT_BODY) {
        throw new GatewayError(400, "invalid_comment_body");
      }
      if (!["internal", "client"].includes(audience)) {
        throw new GatewayError(400, "invalid_comment_audience");
      }
      // A client add is bound to the exact SXR card/component/deliverable
      // crosswalk the reader authorizes, not merely the client slug — the
      // presented card must equal the target deliverable's card binding.
      // FRONT DOOR (2026-08-14): the calendar surface and the unlinked samples
      // thread can never present that card binding, so those two populations
      // are admitted by the slug/origin/team-bound
      // clientCommentFrontDoorTargetAllowed instead. principal.clientSlug is
      // the server-resolved token match (authenticate()), never request input;
      // card-bound SXR rows remain governed solely by the strict predicate.
      if (principal.kind === "client"
          && !clientCommentTargetAllowed(surface, existing, commentInput.component, requestedCardId)
          && !clientCommentFrontDoorTargetAllowed(
            surface, existing, commentInput.component, requestedCardId, principal.clientSlug,
          )) {
        throw new GatewayError(403, "comment_forbidden");
      }
    } else {
      const commentRef = clean(commentInput.id || commentInput.comment_id || commentInput.native_comment_id);
      if (!/^[a-zA-Z0-9][a-zA-Z0-9:_-]{1,199}$/.test(commentRef)) {
        throw new GatewayError(400, "valid_comment_id_required");
      }
      const lifecycleMatch = await resolveCommentByRef(supabase, commentRef, "*");
      if (lifecycleMatch.state === "unavailable") {
        throw new GatewayError(503, "comment_lookup_unavailable");
      }
      if (lifecycleMatch.state !== "found") {
        // Missing and out-of-thread identifiers share the same non-enumerating
        // response once the target thread itself has been authorized. That is
        // DELIBERATE and stays: the status must not disclose whether a row
        // exists, so a residual ambiguity is answered here too rather than
        // split off into its own code. The repair is upstream in
        // resolveCommentByRef -- an identifier that matches one row by primary
        // key and another by native_comment_id now resolves to the primary-key
        // row instead of arriving here as a fake permissions failure.
        throw new GatewayError(403, "comment_forbidden");
      }
      lifecycleRow = lifecycleMatch.row;
      if (clean(lifecycleRow.client_slug) !== targetClientSlug
          || clean(lifecycleRow.deliverable_id) !== (entity === "deliverable" ? id : "")
          || clean(lifecycleRow.batch_id) !== (entity === "batch" ? id : "")
          || normalizeTeam(lifecycleRow.team) !== team
          || (principal.kind === "client" && lower(lifecycleRow.audience) !== "client")
          // A client edit/delete is bound to the same exact SXR
          // card/component/deliverable crosswalk as the reader and the add path,
          // including the presented card matching the target's card binding.
          // FRONT DOOR (2026-08-14): widened with the identical alternative the
          // add path accepts, so a comment a client was authorized to CREATE on
          // the calendar surface or an unlinked samples thread can be edited and
          // deleted by that same client under the same binding — never a wider one.
          || (principal.kind === "client"
            && !clientCommentTargetAllowed(surface, existing, lifecycleRow.component, requestedCardId)
            && !clientCommentFrontDoorTargetAllowed(
              surface, existing, lifecycleRow.component, requestedCardId, principal.clientSlug,
            ))
          || !commentLifecycleAllowed(principal, action, lifecycleRow)) {
        throw new GatewayError(403, "comment_forbidden");
      }
      if ((action === "resolve" || action === "unresolve") && clean(lifecycleRow.parent_id)) {
        throw new GatewayError(400, "comment_root_required");
      }
      // OPEN_REPAIRS 690: a client deleting its own front-door note by its card
      // note id never holds the canonical version (it cannot read the thread),
      // so for that one case the current row supplies the check. A request that
      // sends either version field, and every other case, is checked as before.
      frontDoorDelete = commentInput.expected_version == null
        && commentInput.expected_updated_at == null
        && clientFrontDoorDeleteWithoutVersion(
          principal, action, surface, existing, lifecycleRow, commentRef, requestedCardId,
        );
      expectedCommentVersion = frontDoorDelete ? Number(lifecycleRow.version) : Number(commentInput.expected_version);
      expectedCommentUpdatedAt = frontDoorDelete ? clean(lifecycleRow.updated_at) : clean(commentInput.expected_updated_at);
      if (!Number.isInteger(expectedCommentVersion) || Number(expectedCommentVersion) < 1
          || !expectedCommentUpdatedAt) {
        throw new GatewayError(400, "comment_cas_required");
      }
      // The CAS comparison is deferred until after exact receipt replay (see the
      // lifecycle dispatch below). Comparing here would 409 a committed
      // response-loss retry before its receipt could be adopted.
      if (action === "edit" && (!commentBody || commentBody.length > MAX_COMMENT_BODY)) {
        throw new GatewayError(400, "invalid_comment_body");
      }
      if (action !== "edit") commentBody = clean(lifecycleRow.body);
      audience = lower(lifecycleRow.audience);
      suppliedNativeId = "";
      productionCommentId = clean(lifecycleRow.id);
      nativeCommentId = clean(lifecycleRow.native_comment_id) || productionCommentId;
      parentId = clean(lifecycleRow.parent_id);
      commentMirrorApplicable = commentMirrorEnabled
        && (action === "edit" || action === "delete");
    }

    if (suppliedNativeId
        && (!(surface === "calendar" || surface === "sxr")
          || !/^[a-zA-Z0-9][a-zA-Z0-9:_-]{1,199}$/.test(suppliedNativeId))) {
      throw new GatewayError(400, "invalid_native_comment_id");
    }
    if (action === "add" && suppliedNativeId) {
      // Calendar/SXR queue entries carry a stable native id. Make that id,
      // rather than a retry's request id, own the one durable/outbound intent.
      dedup = dedupKey("comment", entity, id, `native:${suppliedNativeId}`);
      outboundBase.dedup_key = dedup;
    }
    const rawParentId = action === "add" ? clean(commentInput.parent_id) : "";
    parentId = action === "add" ? rawParentId : parentId;
    if (action === "add" && rawParentId) {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9:_-]{1,199}$/.test(rawParentId)) {
        throw new GatewayError(400, "invalid_comment_parent");
      }
      // Resolve the parent honestly: "no such row" and "two rows" are not the
      // same answer and must not share a code. See resolveCommentByRef.
      const parentMatch = await resolveCommentByRef(
        supabase, rawParentId, "id,native_comment_id,deliverable_id,batch_id,client_slug,audience",
      );
      if (parentMatch.state === "unavailable") {
        throw new GatewayError(503, "comment_parent_lookup_unavailable");
      }
      if (parentMatch.state === "missing") {
        // The thread this reply names does not exist here. Deterministic: no
        // reload and no retry can conjure it, so it gets its own code rather
        // than borrowing the ambiguity one.
        throw new GatewayError(409, "comment_parent_not_found");
      }
      if (parentMatch.state === "ambiguous") {
        throw new GatewayError(409, "comment_parent_ambiguous");
      }
      const parent = parentMatch.row;
      if (clean(parent.client_slug) !== targetClientSlug
          || clean(parent.deliverable_id) !== (entity === "deliverable" ? id : "")
          || clean(parent.batch_id) !== (entity === "batch" ? id : "")
          || (principal.kind === "client" && clean(parent.audience) !== "client")) {
        throw new GatewayError(403, "comment_parent_forbidden");
      }
      parentId = clean(parent.id);
      // Reply visibility is a canonical-thread property. Ignore any
      // caller-supplied audience and inherit the resolved parent audience.
      audience = lower(parent.audience) === "client" ? "client" : "internal";
    }
    if (action === "add") {
      productionCommentId = suppliedNativeId
        ? await deterministicNativeId("pc", `${entity}:${id}`, suppliedNativeId)
        : await deterministicNativeId("pc", requestId, `${entity}:${id}:production`);
      nativeCommentId = suppliedNativeId || productionCommentId;
    }
    const round = commentRoundOrRefuse(commentInput.round);
    const fingerprint = await (action === "add" ? commentAddFingerprint : intentFingerprint)({
      operation, action, entity, id,
      ...(suppliedNativeId ? {} : { requestId, surface, legacyParity }),
      actorKey: principal.actorKey,
      comment: {
        body: commentBody,
        audience,
        native_comment_id: nativeCommentId,
        parent_id: parentId || null,
        component: clean(commentInput.component) || null,
        is_tweak: commentInput.is_tweak === true,
        round,
        // A front-door delete is fingerprinted as it was sent, with no version:
        // the version it is checked against comes from the row, which a
        // committed delete advances, so a retry after a lost answer must still
        // match its first receipt (OPEN_REPAIRS 690).
        expected_version: frontDoorDelete ? null : expectedCommentVersion,
        expected_updated_at: frontDoorDelete ? null : expectedCommentUpdatedAt || null,
      },
    });
    if (commentMirrorApplicable && action !== "add") {
      const { data: dependency, error: dependencyError } = await supabase.from("mirror_outbox")
        .select("id")
        .eq("entity", "comment")
        .eq("operation", "comment")
        .eq("comment_id", productionCommentId)
        .neq("dedup_key", dedup)
        .in("status", ["pending", "failed", "shadow_ok", "written", "skipped"])
        .order("id", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (dependencyError) throw new GatewayError(503, "comment_dependency_lookup_unavailable");
      const dependencyId = Number(parseJson(dependency).id || 0);
      commentDependsOnId = Number.isSafeInteger(dependencyId) && dependencyId > 0
        ? dependencyId
        : null;
    }
    const outbound = {
      ...outboundBase,
      comment_id: productionCommentId,
      ...(commentDependsOnId ? { depends_on_id: commentDependsOnId } : {}),
      payload: f27FencedPayload(
        {
          action,
          body: commentBody,
          linear_comment_id: clean(lifecycleRow && lifecycleRow.linear_comment_id) || null,
          _intent_fingerprint: fingerprint,
        },
        authorityGeneration,
        legacyParity,
      ),
    };
    const event = eventFor(operation, principal, sourceEditedAt, surface, outbound, existing);
    event.comment_action = action;
    event.comment_id = productionCommentId;
    if (body.expected_status !== undefined) event.expected_status = clean(body.expected_status);
    if (body.expected_updated_at !== undefined) event.expected_updated_at = clean(body.expected_updated_at);
    const comment: JsonMap = {
      id: productionCommentId,
      native_comment_id: nativeCommentId,
      idempotency_key: dedup,
      deliverable_id: entity === "deliverable" ? id : null,
      batch_id: entity === "batch" ? id : null,
      team,
      operation: action,
      transport_actor: "production-write",
      transport_role: "gateway",
      source_updated_at: sourceEditedAt,
      provenance: { surface, action },
    };
    if (action === "add") {
      Object.assign(comment, {
        author_key: principal.actorKey,
        author_member_id: principal.memberId,
        author_name: principal.actorName,
        role: principal.actorRole,
        body: commentBody,
        body_format: "markdown",
        audience,
        parent_id: parentId || null,
        component: clean(commentInput.component) || null,
        is_tweak: commentInput.is_tweak === true,
        round,
        origin: "native",
        source: "ui",
        source_created_at: sourceEditedAt,
      });
      const replay = await assertDedupIntent(
        supabase,
        dedup,
        dedupExpectation(principal, team, sourceEditedAt, outbound, fingerprint),
      );
      if (replay) {
        const { data: committed, error: committedError } = await supabase.from("production_comments")
          .select("*")
          .eq("id", productionCommentId)
          .maybeSingle();
        if (committedError || !committed) throw new GatewayError(500, "idempotent_result_missing");
        result = committed;
      } else {
        if (principal.kind === "client"
            && !clientOperationAllowed(operation, existing.status, nextStatus)) {
          throw new GatewayError(403, "operation_forbidden");
        }
        assertCas(body, existing);
        result = await rpc(supabase, "production_comment_write", { p_comment: comment, p_event: event });
      }
    } else {
      const currentRow = lifecycleRow as JsonMap;
      if (action === "edit") comment.body = commentBody;
      if (action === "delete") {
        comment.deleted_by_key = principal.actorKey;
        comment.deleted_by_name = principal.actorName;
      }
      if (action === "resolve") {
        comment.resolved_by_key = principal.actorKey;
        comment.resolved_by_name = principal.actorName;
      }
      // Replay an exact prior receipt BEFORE the stale CAS. A response-loss
      // retry of a committed edit/delete/resolve/reopen carries the original
      // version/timestamp, so comparing them here would observe the
      // already-advanced row and 409 before the lifecycle RPC could adopt the
      // receipt — making the UI mint a second canonical mutation and mirror
      // intent. Adopt the first committed result instead.
      const lifecycleReplay = await readLifecycleReceipt(
        supabase, dedup, productionCommentId, action, fingerprint,
      );
      if (lifecycleReplay) {
        result = lifecycleReplay;
      } else if (frontDoorDelete && clean(currentRow.deleted_at)) {
        // A second front-door delete of a note already deleted changes nothing.
        result = currentRow;
      } else {
        if (Number(currentRow.version) !== expectedCommentVersion
            || clean(currentRow.updated_at) !== expectedCommentUpdatedAt) {
          throw new GatewayError(409, "write_conflict", {
            conflict: true,
            comment: publicComment(currentRow, principal),
          });
        }
        result = await rpc(supabase, "production_comment_lifecycle_write", {
          p_comment: comment,
          p_event: event,
          p_expected_version: expectedCommentVersion,
          p_expected_updated_at: expectedCommentUpdatedAt,
        });
      }
    }
  } else if (operation === "labels") {
    const labelIds = canonicalLabelIds(body.label_ids);
    if (!labelIds) throw new GatewayError(400, "invalid_label_ids");
    const fingerprint = await intentFingerprint({
      operation, entity, id, requestId, surface, legacyParity,
      actorKey: principal.actorKey,
      patch: { label_ids: labelIds },
    });
    const outbound = {
      ...outboundBase,
      payload: f27FencedPayload(
        { label_ids: labelIds, _intent_fingerprint: fingerprint },
        authorityGeneration,
        legacyParity,
      ),
    };
    const replay = await assertDedupIntent(
      supabase,
      dedup,
      dedupExpectation(principal, team, sourceEditedAt, outbound, fingerprint),
    );
    if (replay) {
      const { data: stored, error: receiptError } = await supabase.from("mirror_outbox")
        .select("payload,status,linear_result").eq("dedup_key", dedup).maybeSingle();
      if (receiptError || !stored) throw new GatewayError(503, "idempotency_lookup_unavailable");
      labelCatalogVersion = clean(parseJson(stored.payload)._native_label_catalog_version);
      if (labelCatalogVersion) {
        if (!UUID_RE.test(labelCatalogVersion) || stored.status !== "skipped"
            || parseJson(stored.linear_result).native_labels !== true
            || parseJson(stored.linear_result).catalog_version !== labelCatalogVersion) {
          throw new GatewayError(409, "idempotency_conflict");
        }
        nativeLabels = true;
        result = await currentEntityRow(supabase, table, id);
        if (clean(parseJson(result).client_slug) !== targetClientSlug || normalizeTeam(parseJson(result).team) !== team) {
          throw new GatewayError(409, "idempotent_result_missing");
        }
      } else {
        // Existing provider debt stays provider debt. A newly held/native
        // capability must not restart its drainer merely because of replay.
        const config = await nativeLabelCatalogConfig(supabase, team);
        suppressLabelDrain = config.mode !== "provider";
        result = existing;
      }
    } else {
      assertCas(body, existing);
      const config = await nativeLabelCatalogConfig(supabase, team);
      if (config.mode === "hold") throw new GatewayError(503, "native_label_catalog_held");
      if (config.mode === "native") {
        // `principal.testOnly` used to be refused here alongside legacy parity.
        // It is not the same kind of thing: legacy parity is a route this lane
        // must never serve, while a TEST write is an ordinary write by the one
        // client that exists to exercise it. Refusing it meant the first native
        // label write that could ever succeed was on a real client, and step 27
        // had no rehearsal at all. The SQL now records and compares `test_only`
        // rather than refusing it (2026-09-18-native-label-test-client-parity.sql),
        // and production_assert_authority still requires an active kind='test'
        // client for it -- so a TEST write is validated AS a test write here
        // rather than waved through.
        // Both halves matter, and dropping only the first left the lane exactly
        // as unreachable: the TEST principal's `kind` is "test", not "staff"
        // (index.ts:1206), so `kind !== "staff"` refused every TEST request on
        // its own. eventFor then emits `auth_kind: principal.kind`, which the
        // SQL binds to test_only in both directions, so a TEST request is
        // validated AS a test request end to end rather than waved through.
        if (!["staff", "test"].includes(principal.kind) || legacyParity) {
          throw new GatewayError(403, "native_label_scope_forbidden");
        }
        labelCatalogVersion = String(config.version_id);
        if (body.catalog_version !== labelCatalogVersion) throw new GatewayError(409, "native_label_catalog_changed");
        if (!nativeLabelSnapshot(existing)) throw new GatewayError(409, "native_label_state_incomplete", { complete: false });
        await readNativeLabelCatalog(supabase, labelCatalogVersion, team);
        const nativeOutbound = { ...outbound, payload: { ...parseJson(outbound.payload), _native_label_catalog_version: labelCatalogVersion } };
        const event = eventFor(operation, principal, sourceEditedAt, surface, nativeOutbound, existing, clean(existing.status));
        event.expected_updated_at = clean(body.expected_updated_at);
        result = await rpc(supabase, "production_labels_write", { p_row: existing, p_event: event });
        nativeLabels = true;
      } else {
        // A provider-mode catalog would need a Linear read; production-write
        // makes none (B2 Slice 8), so the write is refused as held.
        throw new GatewayError(503, "native_label_catalog_held");
      }
    }
    labelsReceipt = selectedLabelReceipt(parseJson(result));
  } else if (operation === "attachment") {
    if (!ARTIFACT_TEAMS.has(team)) throw new GatewayError(403, "operation_forbidden");
    const fileUrl = canonicalArtifactUrl(
      body.file_url !== undefined ? body.file_url : parseJson(body.patch).file_url,
    );
    if (!fileUrl) throw new GatewayError(400, "invalid_artifact_url");
    const fingerprint = await intentFingerprint({
      operation, entity, id, requestId, surface, legacyParity,
      actorKey: principal.actorKey,
      patch: { file_url: fileUrl },
    });
    const outbound = {
      ...outboundBase,
      payload: f27FencedPayload({
        url: fileUrl,
        // The mirrored attachment is named for the team it belongs to. Left as
        // a literal "Graphics", a video attach would label the editor's own
        // finished video as a graphics deliverable in Linear.
        title: `SyncView canonical ${team === "video" ? "Video" : "Graphics"} deliverable`,
        subtitle: "Current canonical deliverable",
        metadata: {
          syncviewDeliverableId: id,
          revisionAt: sourceEditedAt,
        },
        _intent_fingerprint: fingerprint,
      }, authorityGeneration, legacyParity),
    };
    const row: JsonMap = { ...existing, file_url: fileUrl };
    const event = eventFor(
      operation,
      principal,
      sourceEditedAt,
      surface,
      outbound,
      existing,
      clean(existing.status),
    );
    event.expected_updated_at = clean(body.expected_updated_at);
    event.from_file_url = clean(existing.file_url) || null;
    event.to_file_url = fileUrl;
    const replay = await assertDedupIntent(
      supabase,
      dedup,
      dedupExpectation(principal, team, sourceEditedAt, outbound, fingerprint),
    );
    if (replay) {
      // The initial entity lookup can precede a racing winner's commit while
      // the dedup lookup observes its outbox row under READ COMMITTED. Re-read
      // the exact scoped row after replay proof so the receipt never returns
      // the stale pre-winner URL/revision snapshot.
      const { data: replayCurrent, error: replayError } = await supabase
        .from("deliverables")
        .select("*")
        .eq("id", id)
        .eq("client_slug", attachmentClientSlug)
        .maybeSingle();
      if (replayError || !replayCurrent) {
        throw new GatewayError(500, "idempotent_result_missing");
      }
      result = replayCurrent as JsonMap;
    } else {
      // The refusal names the link the row holds, so the page can tell "somebody else changed another field" from
      // "somebody else changed this link".
      assertCas(body, existing, publicArtifactRow);
      const evidence = await probeAssetUrl("deliverable_file", fileUrl);
      await recordAssetEvidence(supabase, id, "deliverable_file", fileUrl, evidence);
      if (clean(evidence.state) !== "available") {
        throw new GatewayError(409, "artifact_not_resolvable", {
          asset_state: clean(evidence.state) || "unavailable",
          checked_at: clean(evidence.checked_at) || new Date().toISOString(),
          guidance: clean(evidence.guidance) || assetGuidance("unavailable"),
        });
      }
      try {
        const written = parseJson(await rpc(supabase, "production_artifact_write", {
          p_row: row,
          p_event: event,
        }));
        result = parseJson(written.row);
        projectionReceipt = parseJson(written.projection);
        if (!clean(parseJson(result).id)) {
          throw new GatewayError(500, "native_response_refresh_failed");
        }
      } catch (error) {
        if (error instanceof GatewayError && error.code === "write_conflict") {
          const { data: current } = await supabase.from("deliverables").select("*").eq("id", id).maybeSingle();
          throw new GatewayError(409, "write_conflict", {
            conflict: true,
            row: publicArtifactRow(current || existing),
          });
        }
        throw error;
      }
    }
  } else {
    let patch: JsonMap;
    let payload: JsonMap;
    let fingerprintPatch: JsonMap;
    if (operation === "status") {
      if (!DELIVERABLE_STATUSES.includes(nextStatus)) throw new GatewayError(400, "invalid_status");
      patch = { status: nextStatus, status_at: sourceEditedAt };
      payload = { status: nextStatus };
      // The idempotency fingerprint represents the caller's status intent.
      // The due bump is server-derived from the first locked row and stays in
      // the durable outbox payload without making retries state-dependent.
      fingerprintPatch = { ...patch };
      /* A client re-sending the status the row already holds is admitted by
         clientOperationAllowed as the no-op it is (see policy.mjs), and a
         no-op must not carry a side effect the client is separately DENIED.
         The overdue bump is default-on -- overdueStatusBumpEnabled returns
         true when the flag is missing, malformed or unreadable -- so without
         this a client whose retry exists only to repair a stale calendar_posts
         row would move the canonical due date, and the outbox would carry that
         move on to Linear. `due` is refused to a client at the operation
         level; it must not arrive through the back of an idempotent status
         write. Staff no-ops keep the legacy bump: their status write is a
         real operator action on a row they may also set the due date on. */
      const clientStatusNoop = principal.kind === "client"
        && nextStatus === lower(existing.status);
      const bumpedDueDate = clientStatusNoop ? "" : overdueStatusBumpDate(existing.due_date);
      if (bumpedDueDate && !clientTakesBack && await overdueStatusBumpEnabled(supabase)) {
        patch.due_date = bumpedDueDate;
        payload.due_date = bumpedDueDate;
      }
    } else if (operation === "due") {
      const dueDate = body.due_date == null ? parseJson(body.patch).due_date : body.due_date;
      if (!validDateOrNull(dueDate)) throw new GatewayError(400, "invalid_due_date");
      patch = { due_date: clean(dueDate) || null };
      payload = { due_date: clean(dueDate) || null };
      fingerprintPatch = patch;
    } else if (operation === "description") {
      const descriptionValue = body.description !== undefined
        ? body.description
        : parseJson(body.patch).description;
      const description = canonicalDescription(descriptionValue);
      if (description == null) throw new GatewayError(400, "invalid_description");
      patch = { brief: description };
      payload = { description };
      fingerprintPatch = patch;
    } else if (operation === "title") {
      /* Rename a sub-issue (docs/ops/RENAME_PLAN.md, OPEN_REPAIRS 242). Only
         the NAME is edited: the `Video N` prefix carries the ordinal the next
         append reads back, so the title is recomposed around it by the one
         shared rule (_shared/title-name-rule.mjs). A title with no number takes
         the name whole, but never one that would look numbered (that would
         invent an ordinal). The card follows through the database outbox
         (rename_propagation_record / drain), never from here, so a failed
         card update can never fail this write.
         The fingerprint is the cleaned NAME, not the composed title: a retry of
         the same request must replay even if something else renamed the row
         in between (the composed title would then differ). */
      if (entity !== "deliverable") throw new GatewayError(400, "unsupported_batch_operation");
      const nameValue = body.name !== undefined ? body.name : parseJson(body.patch).name;
      if (typeof nameValue !== "string") throw new GatewayError(400, "invalid_intake_item_name", { reason: "name_required" });
      const renamed = renameTitle(existing.title, nameValue);
      if (!renamed.ok) throw new GatewayError(400, "invalid_intake_item_name", { reason: renamed.reason });
      patch = { title: renamed.title };
      payload = { title: renamed.title };
      fingerprintPatch = { name: titleCleanName(nameValue) };
    } else {
      const assigneeId = clean(body.assignee_id == null ? parseJson(body.patch).assignee_id : body.assignee_id);
      patch = { assignee_id: assigneeId || null };
      payload = { assignee_id: assigneeId || null };
      fingerprintPatch = patch;
    }
    const fingerprint = await intentFingerprint({
      operation, entity, id, requestId, surface, legacyParity,
      actorKey: principal.actorKey,
      patch: fingerprintPatch,
    });
    payload._intent_fingerprint = fingerprint;
    if (operation === "assignee") {
      const assignment = await existingAssignmentContext(supabase, {
        ...dedupExpectation(principal, team, sourceEditedAt, outboundBase, fingerprint), dedup_key: dedup,
      });
      const epoch = clean(assignment.epoch);
      nativeAssignment = !!epoch;
      if (epoch) {
        payload._native_assignment_epoch = epoch;
        if (!assignment.replay) await assertEligibleAssignee(supabase, clean(patch.assignee_id), team, epoch);
      } else {
        // The provider branch deliberately keeps its original validation,
        // including accepted provider retries and the existing retirement flag.
        await validateAssignee(supabase, clean(patch.assignee_id), team);
      }
    }
    const outbound = {
      ...outboundBase,
      payload: f27FencedPayload(payload, authorityGeneration, legacyParity),
    };
    const row = { ...existing, ...patch };
    const event = eventFor(operation, principal, sourceEditedAt, surface, outbound, existing, clean(row.status));
    if (body.expected_status !== undefined) event.expected_status = clean(body.expected_status);
    if (body.expected_updated_at !== undefined) event.expected_updated_at = clean(body.expected_updated_at);
    const replay = await assertDedupIntent(
      supabase,
      dedup,
      dedupExpectation(principal, team, sourceEditedAt, outbound, fingerprint),
    );
    if (!replay && clientTakesBack) {
      await assertClientTakeBack(supabase, existing);
      // Judged on this very row: the write itself refuses if anything touched it since.
      event.expected_status = clean(existing.status);
      event.expected_updated_at = clean(existing.updated_at);
    }
    if (!replay) {
      if (principal.kind === "client"
          && !clientTakesBack
          && !clientOperationAllowed(operation, existing.status, nextStatus)) {
        throw new GatewayError(403, "operation_forbidden");
      }
      assertCas(body, existing, operation === "description" ? publicDescriptionRow : publicRow);
    }
    if (replay) {
      if (nativeAssignment) {
        // The entity read may predate a concurrent winner. Return current
        // scoped state, never repaint that stale row or reapply the old intent.
        const refreshed = await supabase.from("deliverables").select("*")
          .eq("id", id).eq("client_slug", targetClientSlug).eq("team", team).maybeSingle();
        if (refreshed.error || !refreshed.data) throw new GatewayError(503, "entity_lookup_unavailable");
        result = refreshed.data;
      } else result = existing;
    } else {
      try {
        result = await rpc(supabase, nativeAssignment ? "production_assignee_write" : "production_deliverable_write", { p_row: row, p_event: event });
      } catch (error) {
        if (error instanceof GatewayError && error.code === "write_conflict") {
          const { data: current } = await supabase.from("deliverables").select("*").eq("id", id).maybeSingle();
          throw new GatewayError(409, "write_conflict", {
            conflict: true,
            row: operation === "description"
              ? publicDescriptionRow(current || existing)
              : publicRow(current || existing),
          });
        }
        throw error;
      }
    }
  }

  // A typed terminal native receipt proves the SQL transaction committed. It
  // has no provider work, including on exact response-loss replay.
  if (!nativeAssignment && !nativeLabels) nativeOrdinary = await nativeOrdinaryReceipt(supabase, dedup);
  // No provider drain exists any more (B2 Slice 8); the outbox row, when one
  // was written, is a receipt only.
  const mirror = notApplicableMirror();
  const mirrorPending = false;
  // The SQL event/comment observer has committed before this point. Wake the
  // manual sender best-effort for ordinary native status/comment writes too;
  // failure cannot roll back this accepted production mutation.
  // Not awaited (2026-10-15, measured 270 to 330 ms per note): the wake runs
  // after the answer is sent, so an alert never holds a save up.
  if ((operation === "status" || operation === "comment") && authority === "syncview"
      && !principal.testOnly && !legacyParity) afterResponse(wakeNotificationSender());
  return json({
    ok: true,
    native_committed: true,
    authority,
    legacy_parity: legacyParity,
    mirror_pending: mirrorPending,
    mirror,
    // Keep `row` entity-shaped for every operation so a composer success
    // cannot replace the caller's deliverable/CAS cursor with a comment id.
    row: operation === "description"
      ? publicDescriptionRow(result)
      : operation === "comment"
        ? publicRow(existing)
        : operation === "attachment"
          ? publicArtifactRow(result)
          : publicRow(result),
    ...(operation === "comment" ? { comment: publicComment(result, principal) } : {}),
    ...(labelsReceipt || {}),
    ...(nativeLabels ? { catalog_version: labelCatalogVersion } : {}),
    ...(projectionReceipt ? { projection: projectionReceipt } : {}),
  }, 200);
}

async function ensureBatch(
  supabase: SupabaseClient,
  row: JsonMap,
  event: JsonMap,
  dedup: string,
  replay: boolean,
  rootManifest?: JsonMap,
): Promise<{ row: JsonMap; outboxId: number; expectedItems?: JsonMap[]; sourceEditedAt?: string }> {
  const { data, error } = await supabase.from("batches").select("*").eq("id", clean(row.id)).maybeSingle();
  if (error) throw new GatewayError(503, "batch_lookup_unavailable");
  if (data && (
    clean(data.client_slug) !== clean(row.client_slug)
    || normalizeTeam(data.team) !== normalizeTeam(row.team)
    || clean(data.name) !== clean(row.name)
    || clean(data.description) !== clean(row.description)
    || clean(data.filming_doc_url) !== clean(row.filming_doc_url)
    || clean(data.footage_folder_url) !== clean(row.footage_folder_url)
    || clean(data.delivery_folder_url) !== clean(row.delivery_folder_url)
    || clean(data.color) !== clean(row.color)
  )) throw new GatewayError(409, "intake_id_conflict");
  if (replay && !data) throw new GatewayError(500, "idempotent_result_missing");
  // Check root intent even on receipt replay; the wrapper calls the original
  // writer, preserving parent identity, authority checks and receipt keys.
  const written = rootManifest
    ? await rpc(supabase, "production_intake_root_begin", { p_row: data || row, p_event: event, p_manifest: rootManifest })
    : replay ? data : await rpc(supabase, "production_batch_write", { p_row: data || row, p_event: event });
  const result = parseJson(written);
  return {
    row: rootManifest ? parseJson(result.batch) : result,
    outboxId: await findOutboxId(supabase, dedup),
    ...(rootManifest ? { expectedItems: result.expected_items as JsonMap[], sourceEditedAt: clean(result.source_edited_at) } : {}),
  };
}

/* The planning-loop twin of ensureDeliverable's identity check. A row found
   under this request's deterministic id IS this request's row; the question
   is only whether its stored state can be resumed. For a row the gateway
   itself wrote, any drift from the plan is a hard conflict -- a prior attempt
   cannot disagree with itself. For a row the B1 mirror materialized from
   Linear (created_by linear-backfill) the drift IS the resume case: the
   mirror stamps its own batch and origin=manual, writes no sort_key, and
   copies status, assignee and due date from Linear, all of which may
   legitimately have moved while the submission sat interrupted. Only true
   identity -- client, team, title, card linkage -- stays load-bearing there;
   ensureDeliverable then adopts the row and repoints the plan-owned fields. */
function intakeExistingRowConflict(existing: JsonMap | undefined, row: JsonMap): boolean {
  if (!existing) return false;
  if (clean(existing.client_slug) !== clean(row.client_slug)
    || normalizeTeam(existing.team) !== normalizeTeam(row.team)
    || clean(existing.title) !== clean(row.title)
    || clean(existing.card_id) !== clean(row.card_id)) return true;
  if (clean(existing.created_by) === "linear-backfill") return false;
  return clean(existing.batch_id) !== clean(row.batch_id)
    || clean(existing.status) !== clean(row.status)
    || clean(existing.assignee_id) !== clean(row.assignee_id)
    || clean(existing.due_date) !== clean(row.due_date)
    || clean(existing.origin) !== clean(row.origin)
    || Number(existing.sort_key) !== Number(row.sort_key)
    || Number(existing.priority == null ? 0 : existing.priority) !== Number(row.priority == null ? 0 : row.priority);
}

async function ensureDeliverable(
  supabase: SupabaseClient,
  row: JsonMap,
  event: JsonMap,
  dedup: string,
  replay: boolean,
  displacedBatchIds?: Set<string>,
): Promise<JsonMap> {
  const { data, error } = await supabase.from("deliverables").select("*").eq("id", clean(row.id)).maybeSingle();
  if (error) throw new GatewayError(503, "deliverable_lookup_unavailable");
  if (data && (
    clean(data.client_slug) !== clean(row.client_slug)
    || normalizeTeam(data.team) !== normalizeTeam(row.team)
    || clean(data.title) !== clean(row.title)
    || clean(data.card_id) !== clean(row.card_id)
  )) throw new GatewayError(409, "intake_id_conflict");
  /* batch_id and origin are NOT identity. The deterministic id already proves
     the row belongs to this request, and both fields legitimately drift when
     the B1 mirror wins the race against an interrupted submission: on
     2026-08-21 a 16-video intake died mid-write after 21 of 32 child rows,
     the queued outbox drains still built every Linear issue, and the mirror
     then materialized the missing rows FROM Linear -- reusing the
     deterministic ids per b1-native-row-id-reuse, but stamping its own batch
     and origin=manual. Every retry refused those rows as conflicts until the
     browser gave up and discarded the job. Converge instead: adopt the
     mirror's row and repoint it into the batch this request planned. Rows the
     mirror did not create keep the strict refusal -- batch or origin drift on
     a row this gateway wrote itself has no innocent explanation. */
  const mirrorDrift = !!data && clean(data.created_by) === "linear-backfill"
    && (clean(data.batch_id) !== clean(row.batch_id)
      || clean(data.origin) !== clean(row.origin)
      || Number(data.sort_key == null ? -1 : data.sort_key) !== Number(row.sort_key == null ? -1 : row.sort_key));
  if (data && !mirrorDrift && (
    clean(data.batch_id) !== clean(row.batch_id)
    || clean(data.origin) !== clean(row.origin)
  )) throw new GatewayError(409, "intake_id_conflict");
  if (replay && !data) throw new GatewayError(500, "idempotent_result_missing");
  /* Plan-owned fields only: batch_id, origin and sort_key belong to the
     intake that minted the deterministic id. Status, assignee and due date
     stay the mirror's values -- they were copied from Linear, which is the
     authority that moved them while the submission sat interrupted. */
  const adopted = mirrorDrift
    ? { ...(data as JsonMap), batch_id: clean(row.batch_id), origin: clean(row.origin), sort_key: row.sort_key }
    : (data || row);
  if (mirrorDrift && displacedBatchIds && clean(data.batch_id) !== clean(row.batch_id)) {
    displacedBatchIds.add(clean(data.batch_id));
  }
  if (replay) {
    if (!mirrorDrift) return parseJson(data);
    /* Replay suppresses the duplicate CREATE, not the filing repair. The
       outbox intent is recorded independently of the row write -- that is
       exactly how the 2026-08-21 drains built Linear issues for rows the
       crashed attempt never wrote -- so the incident's own retry arrives
       here with replay=true and the mirror's row still filed in its shell.
       Repair the plan-owned fields with a narrow direct update: no event,
       no outbox, no Linear side effects, nothing that could double-create. */
    const { error: repairError } = await supabase.from("deliverables")
      .update({ batch_id: clean(row.batch_id), origin: clean(row.origin), sort_key: row.sort_key })
      .eq("id", clean(row.id));
    if (repairError) throw new GatewayError(503, "deliverable_repair_unavailable");
    return parseJson(adopted);
  }
  return parseJson(await rpc(supabase, "production_deliverable_write", { p_row: adopted, p_event: event }));
}

/* After a mirror-drift convergence the mirror's own batch is left behind --
   typically holding nothing but the parent issue's mirror row, plus a
   linear_parent_ids map that points at a parent whose children now live in
   the deterministic batch. Leaving that shell active recreates the
   2026-08-20 duplicate-batch picker trap: an append against it would file
   new work under a parent the intake batch already owns. Adopt the parent's
   mirror row into the intake batch and archive the emptied shell. Best-effort
   by design -- the submission itself has already converged, so nothing here
   may fail the request. */
async function reclaimMirrorBatches(
  supabase: SupabaseClient,
  displaced: Set<string>,
  keepBatchId: string,
  clientSlug: string,
): Promise<void> {
  for (const staleId of displaced) {
    try {
      if (!staleId || staleId === keepBatchId) continue;
      const { data: stale } = await supabase.from("batches")
        .select("id,client_slug,created_by").eq("id", staleId).maybeSingle();
      if (!stale) continue;
      if (clean((stale as JsonMap).created_by) !== "linear-backfill") continue;
      if (clean((stale as JsonMap).client_slug) !== clientSlug) continue;
      const { data: keep } = await supabase.from("batches")
        .select("linear_parent_ids").eq("id", keepBatchId).maybeSingle();
      const parentUuids = Object.values(parseJson(keep && (keep as JsonMap).linear_parent_ids))
        .map(value => clean(parseJson(value).uuid))
        .filter(Boolean);
      if (parentUuids.length) {
        await supabase.from("deliverables")
          .update({ batch_id: keepBatchId })
          .eq("batch_id", staleId)
          .eq("created_by", "linear-backfill")
          .in("linear_issue_uuid", parentUuids);
      }
      const { count, error: countError } = await supabase.from("deliverables")
        .select("id", { count: "exact", head: true })
        .eq("batch_id", staleId);
      if (countError || count !== 0) continue;
      await supabase.from("batches")
        .update({ status: "archived", linear_parent_ids: {} })
        .eq("id", staleId);
    } catch (_error) {
      console.error("reclaimMirrorBatches: cleanup skipped for one displaced batch");
    }
  }
}

/*
 * COMPONENT FILL -- complete a card that carries only half a post.
 *
 * Measured live 2026-08-31 across non-archived calendar cards: 459 have both
 * components, 67 only a video, 60 only a graphic, 102 neither. The 127 in the
 * middle had no way to be completed from anywhere in the product.
 *
 * THIS IS NOT AN INTAKE, and the distinction is the whole design. Intake
 * ALLOCATES: production_intake_append numbers a batch's children densely and
 * refuses any title that is not `Video ${ordinal}`. A fill INHERITS: it takes
 * the sibling's batch, its Linear parent route, its sort position, its due
 * date, and a title composed from the sibling's own. Riding the append path
 * would have refused 61 of the 126 live siblings outright -- the human-titled
 * Linear-era ones -- and given the rest the next free number, so a card would
 * read 'Video 9' beside 'Thumbnail 12'.
 *
 * Everything read here is read AGAIN by public.production_component_fill under
 * the batch lock. This half exists to BUILD the request; that half decides.
 * The duplicate guard in particular has to be down there: two tabs pressing
 * the button at once both pass a check made up here, and serialize on the lock
 * down there.
 */
async function handleComponentFill(
  supabase: SupabaseClient,
  req: Request,
  body: JsonMap,
  surface: string,
  requestId: string,
  sourceEditedAt: string,
): Promise<Response> {
  const clientSlug = clean(body.client_slug);
  const cardId = clean(body.card_id);
  const siblingId = clean(body.sibling_id);
  const team = normalizeTeam(body.team);
  if (!clientSlug || !cardId || !siblingId || (team !== "video" && team !== "graphics")) {
    throw new GatewayError(400, "invalid_component_fill_payload");
  }

  const principal = await authenticate(supabase, req, body, clientSlug);
  // The same roles intake allows. A creative may not conjure work for a team.
  if (principal.kind === "client"
      || (principal.kind === "staff" && !["admin", "smm"].includes(principal.keyRole))) {
    throw new GatewayError(403, "operation_forbidden");
  }
  const client = principal.client || await clientBySlug(supabase, clientSlug);
  if (!client || client.active !== true) throw new GatewayError(403, "client_inactive");

  const { data: siblingData, error: siblingError } = await supabase.from("deliverables")
    .select("id,team,kind,title,card_id,batch_id,client_slug,sort_key,due_date")
    .eq("id", siblingId)
    .eq("client_slug", clientSlug)
    .maybeSingle();
  if (siblingError) throw new GatewayError(503, "entity_lookup_unavailable");
  if (!siblingData) throw new GatewayError(409, "component_fill_sibling_missing");
  const sibling = siblingData as JsonMap;
  // Refused here as well as in the RPC so a stale tab gets a specific answer
  // rather than a generic one, and so nothing is built from a bad pairing.
  if (clean(sibling.card_id) !== cardId) throw new GatewayError(409, "component_fill_card_mismatch");
  if (normalizeTeam(sibling.team) === team) throw new GatewayError(409, "component_fill_team_occupied");

  const batchId = clean(sibling.batch_id);
  if (!batchId) throw new GatewayError(409, "component_fill_sibling_missing");
  const { data: batchData, error: batchError } = await supabase.from("batches")
    .select("*").eq("id", batchId).maybeSingle();
  if (batchError) throw new GatewayError(503, "batch_lookup_unavailable");
  if (!batchData) throw new GatewayError(409, "batch_not_found");
  const batch = batchData as JsonMap;
  if (clean(batch.client_slug) !== clientSlug) {
    throw new GatewayError(409, "component_fill_sibling_missing");
  }

  /*
   * NATIVE-BORN, WITH NO PARITY LANE. Intake mirrors a parity copy into a team
   * that is still Linear-authoritative, because that team's history lives
   * there. A fill has no such history to stay in step with -- the component
   * does not exist yet -- and the card affordance is only offered where the
   * team is SyncView-authoritative. Refused here rather than silently taking
   * the parity path, and the RPC asserts the same thing again.
   */
  const authority = principal.testOnly ? "syncview" : await authorityFor(supabase, team);
  if (authority !== "syncview") throw new GatewayError(409, "team_is_linear_authoritative");
  const deliverableId = await deterministicNativeId("del", requestId, `${team}:fill:${cardId}`);
  const epochs = await intakeEpochs(supabase, principal, requestId, "", [team],
    [dedupKey("create", "deliverable", deliverableId, requestId)]);
  const nativeEpoch = epochs[team];
  const projectId = await projectForIntake(client, team, principal, nativeEpoch);
  const generation = await f27WriteAuthorizationGeneration(supabase, team);

  const purpose = clean(batch.purpose) === "samples" ? "samples" : "calendar";
  const title = componentFillTitle(sibling.title, team, purpose);
  if (!title || title.length > 500) throw new GatewayError(400, "invalid_component_fill_payload");

  // Deterministic in the CARD rather than an index: a retry of this fill, from
  // any tab, is the same write. The card can only ever gain one component of
  // this team, so there is nothing else for the id to distinguish.

  /*
   * THE ROUTE IS RESOLVED FROM WHICHEVER TEAM OWNS THE PARENT, which on a
   * single-team batch is the sibling's and not the one being filled.
   *
   * Raised by Codex on PR 1195. Measured across the 47 distinct batches behind
   * the 127 half-complete cards: 25 carry a parent entry for the team being
   * filled, 22 do not. A Video-only or Thumbnail-only post records a parent
   * only for the team it was created with, so asking parentRouteForAppend for
   * the MISSING team's parent finds neither a map entry nor a batch-create
   * outbox row for it and throws batch_parent_mapping_missing -- on the
   * freshest, most likely thing anyone would press this button on.
   *
   * This is the same resolution the append path makes with `appendParentTeam`:
   * one route for the team that has the parent, reused by the other. The RPC
   * performs the identical fallback under the batch lock, so a stale answer
   * here is caught rather than trusted.
   */
  const ownParentIds = parentIdsForTeam(batch.linear_parent_ids, team);
  const routeTeam = ownParentIds.length === 1 ? team : normalizeTeam(sibling.team);
  const route = await parentRouteForAppend(
    supabase, batch, clientSlug, routeTeam, projectId, principal, false, true, nativeEpoch,
  );
  const routeFingerprint = {
    parent_linear_issue_id: clean(route.parent_linear_issue_id) || null,
    depends_on_id: Number(route.depends_on_id) || null,
    dependency_dedup_key: clean(route.dependency_dedup_key) || null,
  };

  const row: JsonMap = {
    id: deliverableId,
    identifier: null,
    batch_id: batchId,
    client_slug: clientSlug,
    team,
    kind: team === "graphics" ? "thumbnail" : "video",
    title,
    brief: null,
    status: INTAKE_CREATED_STATUS,
    status_at: sourceEditedAt,
    assignee_id: null,
    // Inherited, like the sort key: the two halves of one post are due together.
    due_date: clean(sibling.due_date) || null,
    priority: null,
    origin: purpose,
    card_id: cardId,
    // EXACTLY the sibling's, null included. The RPC refuses anything else --
    // 21 of the 65 conforming siblings measured carry no sort key at all.
    sort_key: sibling.sort_key == null ? null : Number(sibling.sort_key),
    created_by: principal.actorKey,
    created_at: sourceEditedAt,
    linear_raw: {
      attribution: intakeAttribution(client, team, projectId, nativeEpoch),
      // A newly created native component has a known empty label selection.
      // Do not apply this to existing or provider-era rows with unknown state.
      ...(nativeEpoch ? { issue: { labelIds: [], labels: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } } } : {}),
    },
  };

  const dedup = dedupKey("create", "deliverable", deliverableId, requestId);
  const fingerprint = await intentFingerprint({
    operation: "component_fill", requestId, surface,
    legacyParity: false, actorKey: principal.actorKey,
    clientSlug, team, projectId, batchId, cardId, siblingId,
    parentRoute: routeFingerprint,
    row: {
      id: row.id, title: row.title, status: row.status,
      due_date: row.due_date, card_id: row.card_id, sort_key: row.sort_key,
    },
  });
  const outbound: JsonMap = {
    entity: "deliverable",
    entity_id: deliverableId,
    team,
    operation: "create",
    dedup_key: dedup,
    source_edited_at: sourceEditedAt,
    test_only: principal.testOnly,
    legacy_parity: false,
    ...(routeFingerprint.depends_on_id ? { depends_on_id: routeFingerprint.depends_on_id } : {}),
    payload: f27FencedPayload({
      team_id: teamIdFor(team) || undefined,
      project_id: projectId,
      ...(routeFingerprint.parent_linear_issue_id
        ? { parent_linear_issue_id: routeFingerprint.parent_linear_issue_id }
        : {}),
      title: row.title,
      status: row.status,
      due_date: row.due_date || undefined,
      _intent_fingerprint: fingerprint,
      ...intakeEpochPayload(nativeEpoch, requestId),
      ...(nativeEpoch ? { _native_parent_batch_id: batchId } : {}),
    }, generation, false),
  };
  const event = eventFor("component_fill", principal, sourceEditedAt, surface, outbound, null, clean(row.status));

  const replay = await assertDedupIntent(
    supabase, dedup, dedupExpectation(principal, team, sourceEditedAt, outbound, fingerprint),
  );
  if (!replay) {
    await rpc(supabase, "production_component_fill", {
      p_batch_id: batchId,
      p_expected_updated_at: clean(batch.updated_at),
      p_sibling_id: siblingId,
      p_row: row,
      p_event: event,
    });
  }

  const drainKeys = nativeEpoch ? [] : [
    ...(routeFingerprint.dependency_dedup_key ? [clean(routeFingerprint.dependency_dedup_key)] : []),
    dedup,
  ];
  const mirrorResults: JsonMap[] = drainKeys.map(key => ({ dedup_key: key, ...notApplicableMirror() }));

  // Re-read after any drain: a targeted create checkpoints Linear linkage
  // through the ledger RPCs and advances updated_at, so returning the
  // pre-drain row would hand the caller a cursor its own success invalidated.
  const [batchAfter, itemAfter] = await Promise.all([
    supabase.from("batches").select("*").eq("id", batchId).maybeSingle(),
    supabase.from("deliverables").select("*").eq("id", deliverableId).maybeSingle(),
  ]);
  if (batchAfter.error || itemAfter.error || !batchAfter.data || !itemAfter.data) {
    throw new GatewayError(500, "native_response_refresh_failed");
  }
  const cardLink = await linkCardsToCreatedDeliverables(supabase, [publicRow(itemAfter.data)]);

  return json({
    ok: true,
    native_committed: true,
    card_link: cardLink,
    authority: { [team]: authority },
    legacy_parity: { [team]: false },
    mirror_pending: false,
    mirror: mirrorResults,
    card_id: cardId,
    team,
    replay,
    batch: publicRow(batchAfter.data),
    item: publicRow(itemAfter.data),
  });
}

/*
 * THE RAW COPY, STORED FIRST (owner goal 2026-10-18: an upload must never be
 * lost). Everything else on this path derives rows from the request: if a later
 * step refuses it, half-applies it or is rolled back, the words the person typed
 * must still exist somewhere staff can read. So the request body is written to
 * `intake_raw_submissions` as received, keyed by its request id, as soon as the
 * caller is accepted (a public caller only after the rate-limit ledger took the
 * slot) and before any row is built from it. A retry of the same request id
 * counts as another attempt on the same row, so the copy stays one per upload.
 *
 * BEST EFFORT BY DESIGN: this never throws and never refuses a submission. The
 * table is created by a migration the gateway may deploy ahead of; a missing
 * table must not stop uploads, because the browser still holds the draft and
 * the created rows are themselves a record.
 */
const INTAKE_RAW_MAX_CHARS = 600000;

function intakeRawBody(body: JsonMap): JsonMap {
  // Credentials travel in headers; strip anything secret-shaped from the body anyway.
  const kept: JsonMap = {};
  for (const [key, value] of Object.entries(body)) {
    if (/token|secret|password|authorization|apikey|api_key|x-syncview-key/i.test(key)) continue;
    kept[key] = value;
  }
  const text = JSON.stringify(kept);
  if (text.length <= INTAKE_RAW_MAX_CHARS) return kept;
  return { truncated: true, original_chars: text.length, head: text.slice(0, INTAKE_RAW_MAX_CHARS) };
}

async function recordIntakeRaw(
  supabase: SupabaseClient,
  requestId: string,
  clientSlug: string,
  surface: string,
  receivedAs: string,
  body: JsonMap,
  itemCount: number,
): Promise<void> {
  try {
    const { error } = await supabase.from("intake_raw_submissions").insert({
      request_id: requestId, client_slug: clientSlug, surface, received_as: receivedAs,
      item_count: itemCount, raw_body: intakeRawBody(body),
    });
    if (!error) return;
    if (error.code === "23505") {
      const { data } = await supabase.from("intake_raw_submissions")
        .select("attempts").eq("request_id", requestId).maybeSingle();
      await supabase.from("intake_raw_submissions").update({
        attempts: Number(data && data.attempts || 1) + 1, last_received_at: new Date().toISOString(),
      }).eq("request_id", requestId);
      return;
    }
    // A body the database cannot hold as JSON (a NUL character in typed text is the known case)
    // is kept as its escaped text instead of not being kept at all. A missing table is not retried.
    if (error.code !== "42P01" && error.code !== "PGRST205") {
      const { error: retryError } = await supabase.from("intake_raw_submissions").insert({
        request_id: requestId, client_slug: clientSlug, surface, received_as: receivedAs,
        item_count: itemCount, raw_body: { stored_as_text: true, text: JSON.stringify(intakeRawBody(body)) },
      });
      if (!retryError) return;
    }
    console.error("intake raw copy not stored", clean(error.code));
  } catch (_error) {
    console.error("intake raw copy not stored");
  }
}

async function recordIntakeOutcome(supabase: SupabaseClient, requestId: string, outcome: string, detail: string): Promise<void> {
  try {
    // A later refused retry of an upload that was already created must not turn the row to "refused".
    await supabase.from("intake_raw_submissions").update({
      outcome, outcome_detail: detail.slice(0, 200), outcome_at: new Date().toISOString(),
    }).eq("request_id", requestId).neq("outcome", "created");
  } catch (_error) {
    // Best effort, as above.
  }
}

async function intakeOutcomeFromResponse(supabase: SupabaseClient, requestId: string, response: Response): Promise<void> {
  let result: JsonMap = {};
  try { result = parseJson(await response.clone().json()); } catch (_error) { /* not JSON */ }
  if (response.ok && result.native_committed === true) {
    await recordIntakeOutcome(supabase, requestId, "created", "");
  } else if (response.ok) {
    await recordIntakeOutcome(supabase, requestId, "accepted_not_committed", String(response.status));
  } else {
    await recordIntakeOutcome(supabase, requestId, "refused", clean(result.error) || String(response.status));
  }
}

/* Staff read of the raw copies: newest first, no body unless one request id is asked for. */
async function handleIntakeRawList(supabase: SupabaseClient, req: Request, body: JsonMap): Promise<Response> {
  const principal = await authenticate(supabase, req, body, "");
  if (principal.kind !== "staff" || !["admin", "smm"].includes(principal.keyRole)) {
    throw new GatewayError(403, "operation_forbidden");
  }
  const requestId = clean(body.request_id);
  const columns = requestId
    ? "request_id,client_slug,surface,received_as,item_count,attempts,outcome,outcome_detail,first_received_at,last_received_at,outcome_at,raw_body"
    : "request_id,client_slug,surface,received_as,item_count,attempts,outcome,outcome_detail,first_received_at,last_received_at,outcome_at";
  let query = supabase.from("intake_raw_submissions").select(columns);
  if (requestId) query = query.eq("request_id", requestId);
  const limit = Math.min(Math.max(Number(body.limit) || 50, 1), 200);
  const { data, error } = await query.order("first_received_at", { ascending: false }).limit(limit);
  if (error) throw new GatewayError(503, "intake_raw_unavailable");
  return json({ ok: true, contract: "intake-raw-list-v1", rows: data || [] });
}

/*
 * "ME, WITH CLAUDE" (owner 2026-12-23). An account manager who edits a video or
 * makes a thumbnail with Claude says so in Create Post, and the work is put on
 * them instead of on an editor, the edit bot or nobody. Spelled exactly
 * `self_edit: true`, on all of a team's items or none, never beside another
 * choice. The person is the verified sign-in, never an id from the request, so
 * this cannot put work on anybody else; that is why the editing-team rule of
 * assertEligibleAssignee is not asked.
 */
function intakeSelfEditTeams(items: JsonMap[], principal: Principal): Record<string, string> {
  const selfByTeam: Record<string, string> = {};
  items.forEach((item, index) => {
    if (item.self_edit === undefined) return;
    const team = normalizeTeam(item.team);
    const memberId = principal.kind === "staff" ? clean(principal.memberId) : "";
    if (item.self_edit !== true || !team || !memberId) {
      throw new GatewayError(400, "intake_assignee_override_not_allowed", { item_index: index });
    }
    selfByTeam[team] = memberId;
  });
  items.forEach((item, index) => {
    if (!selfByTeam[normalizeTeam(item.team)]) return;
    if (item.self_edit !== true || item.unassigned !== undefined || clean(item.assignee_id)) {
      throw new GatewayError(400, "intake_assignee_override_conflict", { item_index: index });
    }
  });
  return selfByTeam;
}

async function handleIntakeCreate(
  supabase: SupabaseClient,
  req: Request,
  body: JsonMap,
  surface: string,
  requestId: string,
  sourceEditedAt: string,
  requireNativeCompletion = false,
): Promise<Response> {
  /*
   * One value drives BOTH the batch's `purpose` and every row's `origin`
   * (owner task 2026-08-18: "samples should have their own batches").
   *
   * They are separate columns with the same two-word vocabulary, and deriving
   * them from a single expression is the point: it makes "a samples row only
   * ever lands in a samples batch" true by construction here, rather than an
   * invariant the RPC has to catch after the fact. The RPC still checks it --
   * defence in depth for anything that writes those tables without going
   * through this function -- but this is why the check should never fire.
   *
   * Surface is the only input, so a caller cannot ask for a samples batch from
   * the calendar lane or vice versa; assertSurfaceOperation has already
   * established that the surface is one this operation is allowed on.
   */
  const intakePurpose = surface === "sxr" ? "samples" : "calendar";
  let clientSlug = clean(body.client_slug);
  if (!clientSlug
      && body.test_override === true
      && !clean(req.headers.get("x-syncview-key"))
      && !clean(req.headers.get("x-syncview-client-token"))
      && await serviceRoleRequest(req)) {
    clientSlug = (await uniqueActiveTestClient(supabase)).slug;
  }
  const batchInput = parseJson(body.batch);
  const requestedBatchId = clean(body.batch_id);
  const hasNewBatchInput = body.batch != null && Object.keys(batchInput).length > 0;
  const appendToBatch = !!requestedBatchId;
  let items = Array.isArray(body.items) ? body.items.map(parseJson) : [];
  if (!clientSlug || items.length < 1 || items.length > MAX_INTAKE_ITEMS
      || (appendToBatch && hasNewBatchInput)
      || (!appendToBatch && !clean(batchInput.name))) {
    throw new GatewayError(400, "invalid_intake_payload");
  }
  if (appendToBatch && !clean(body.expected_batch_updated_at)) {
    throw new GatewayError(400, "cas_required");
  }
  const teams = new Set(items.map(item => normalizeTeam(item.team)).filter(Boolean));
  if (teams.size < 1 || teams.size > 2 || items.some(item => !normalizeTeam(item.team))) {
    throw new GatewayError(400, "invalid_intake_teams");
  }
  // Validate every caller-owned item field before any external generator call.
  // The provider response is matched by these already-validated video numbers.
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    const videoNumber = appendToBatch ? index + 1 : Number(item.videoNumber ?? item.number ?? index + 1);
    const priority = item.priority == null || item.priority === "" ? null : Number(item.priority);
    const sortKey = appendToBatch ? index : (item.sort_key == null ? index : Number(item.sort_key));
    // Validation only — this loop runs before the principal is known. The
    // real normalisation happens where the row is built, below.
    const status = lower(item.status || INTAKE_CREATED_STATUS);
    const videoTitle = normalizeTeam(item.team) === "video" ? clean(item.title) : "";
    if (!Number.isInteger(videoNumber) || videoNumber < 1) {
      throw new GatewayError(400, "invalid_intake_video_number", { item_index: index });
    }
    // A VIDEO assignee may be chosen; graphics may not, and eligibility is
    // asserted once per team where the plan is built. Shape only here.
    if (clean(item.assignee_id) && normalizeTeam(item.team) !== "video") {
      throw new GatewayError(400, "intake_assignee_override_not_allowed", { item_index: index });
    }
    // "Not assigned" (owner 2026-10-23): a VIDEO item may ask for nobody,
    // spelled exactly `unassigned: true`, and never beside a named editor.
    // Graphics may too (30 Nov 2026), so a new batch can leave the designer open.
    if (item.unassigned !== undefined
        && (item.unassigned !== true
            || (normalizeTeam(item.team) !== "video" && normalizeTeam(item.team) !== "graphics"))) {
      throw new GatewayError(400, "intake_assignee_override_not_allowed", { item_index: index });
    }
    if (item.unassigned === true && clean(item.assignee_id)) {
      throw new GatewayError(400, "intake_assignee_override_conflict", { item_index: index });
    }
    /* The optional post name (owner 2026-09-07). Refused rather than
       truncated when it is too long: the name becomes a title people read and
       search by, and a silently shortened one is a lie about what was asked
       for. The dialog caps the field at the same number. */
    if (intakeChildName(item.name).length > INTAKE_NAME_MAX) {
      throw new GatewayError(400, "invalid_intake_item_name", { item_index: index });
    }
    if ((!appendToBatch && videoTitle && videoTitle.length > 500)
        || !validDateOrNull(item.due_date)
        || (priority != null && (!Number.isInteger(priority) || priority < 0 || priority > 4))
        || !Number.isFinite(sortKey) || sortKey < 0
        || !DELIVERABLE_STATUSES.includes(status)) {
      throw new GatewayError(400, "invalid_intake_item", { item_index: index });
    }
  }
  const teamList = ["video", "graphics"].filter(team => teams.has(team));
  // Counts rows this request tried to create already started. Non-zero means a
  // caller sent a status only a pre-#1073 client sends, which is the signal
  // that someone is on a stale tab — reported rather than swallowed.
  const startedAtCreate = { normalized: 0 };
  /*
   * The public allowance is attempted ONLY after `authenticate` has refused for
   * want of credentials, and only on the submission surface. Ordering matters:
   * a caller who DID present a credential is judged on that credential and can
   * never fall through to the public path — so a `creative` key or a client
   * review token is still refused below rather than quietly upgraded.
   */
  let principal: Principal;
  let publicIntake = false;
  try {
    principal = await authenticate(supabase, req, body, clientSlug);
  } catch (error) {
    const credentialless = error instanceof GatewayError
      && error.status === 401
      && error.code === "credentials_required";
    if (!credentialless || surface !== PUBLIC_INTAKE_SURFACE) throw error;
    if (!await publicIntakeEnabled(supabase)) throw error;
    if (items.length > MAX_PUBLIC_INTAKE_ITEMS) {
      throw new GatewayError(413, "public_intake_too_large");
    }
    const publicClient = await clientBySlug(supabase, clientSlug);
    if (!publicClient || publicClient.active !== true) throw new GatewayError(403, "client_inactive");
    await assertPublicIntakeWithinRate(supabase, publicClient.slug);
    principal = publicIntakePrincipal(publicClient);
    publicIntake = true;
  }
  if (principal.kind === "client" || (principal.kind === "staff" && !["admin", "smm"].includes(principal.keyRole))) {
    throw new GatewayError(403, "operation_forbidden");
  }
  const client = principal.client || await clientBySlug(supabase, clientSlug);
  if (!client || client.active !== true) throw new GatewayError(403, "client_inactive");
  if (publicIntake) {
    /*
     * Logged BEFORE the work is created. If the insert below fails the caller
     * has still consumed a slot, which is the safe direction: a retry storm is
     * exactly the shape this limit exists to stop, and an unlogged failure
     * would let one refuse itself into an unbounded loop.
     */
    const { error: logError } = await supabase.from("public_intake_log").insert({
      client_slug: client.slug,
      request_id: requestId,
      item_count: items.length,
    });
    if (logError) throw new GatewayError(503, "public_intake_rate_unavailable");
  }
  await recordIntakeRaw(supabase, requestId, client.slug, surface, publicIntake ? "public-intake" : "staff", body, items.length);
  const epochDedups = await Promise.all(items.map(async (item, index) =>
    dedupKey("create", "deliverable", await deterministicNativeId("del", requestId, `${normalizeTeam(item.team)}:${index}`), requestId)));
  const nativeEpochByTeam = await intakeEpochs(supabase, principal, requestId,
    appendToBatch ? "" : await deterministicNativeId("bat", requestId, "submission"), teamList, epochDedups);
  // Server-owned legacy triage may NEVER fall back to provider preparation.
  // The existing epoch RPC binds prior acceptance and fails closed on drift.
  if (requireNativeCompletion && teamList.some(team => !nativeEpochByTeam[team])) {
    throw new GatewayError(409, "legacy_intake_native_epoch_required");
  }
  // This read-only validation happens before the first native row write.
  const projectByTeam: Record<string, string> = {};
  const authorityByTeam: Record<string, "linear" | "syncview"> = {};
  const parityByTeam: Record<string, boolean> = {};
  const generationByTeam: Record<string, number> = {};
  for (const team of teamList) {
    projectByTeam[team] = await projectForIntake(client, team, principal, nativeEpochByTeam[team]);
    authorityByTeam[team] = principal.testOnly ? "syncview" : await authorityFor(supabase, team);
    // Every team is SyncView-authoritative (B2 Slice 8): no parity lane.
    parityByTeam[team] = false;
    generationByTeam[team] = await f27WriteAuthorizationGeneration(supabase, team);
  }

  let appendBatch: JsonMap | null = null;
  let appendBatchRows: JsonMap[] = [];
  if (appendToBatch) {
    const [{ data: batchData, error: batchError }, { data: batchDeliverables, error: batchDeliverablesError }] = await Promise.all([
      supabase.from("batches").select("*").eq("id", requestedBatchId).maybeSingle(),
      supabase.from("deliverables").select("*").eq("batch_id", requestedBatchId),
    ]);
    if (batchError || batchDeliverablesError) throw new GatewayError(503, "batch_lookup_unavailable");
    if (!batchData) throw new GatewayError(404, "batch_not_found");
    appendBatch = batchData as JsonMap;
    appendBatchRows = (batchDeliverables || []) as JsonMap[];
    if (clean(appendBatch.client_slug) !== clientSlug) throw new GatewayError(403, "batch_client_mismatch");
    if (lower(appendBatch.status) !== "active") throw new GatewayError(409, "batch_not_active");
    /*
     * THE `team` COLUMN IS NOT EVIDENCE ABOUT PARENTS, so it no longer decides
     * whether a batch may take this append (2026-08-26).
     *
     * It used to: `batchTeam && teamList.some(team => team !== batchTeam)` threw
     * `batch_team_mismatch` here. But the column describes the batch's EXISTING
     * CHILDREN -- the B1 import derives it as "the one team all my children
     * share, or null when they span both" (b1-linear-backfill.js:760) while the
     * parent map keys come from each child's PARENT's team, and the importer
     * states at :848-865 that the two "legitimately disagree -- a graphics child
     * can hang off a video batch card". So this refused appends whose parents
     * resolve perfectly, for the sole reason that the batch had not held that
     * kind of work before. Measured 2026-08-26: 143 of 397 active batches carry
     * a stamp and every one of them was refused a mixed post; two SMMs reported
     * it the same day as batches "not appearing in the list", and the by-hand
     * workaround is undone by the next import.
     *
     * What decides it instead is what always should have: whether a parent can
     * be resolved for each team. That happens a few lines below -- the shared
     * route and `ownsDistinctParent`. (The Linear parent read that used to
     * compare the parent issue's PROJECT was removed in B2 Slice 8; a route
     * that would need it now fails closed.) A batch that genuinely cannot
     * file a team is still refused, by `batch_parent_mapping_missing`, which
     * names the real reason.
     *
     * The SQL side of this guard is removed by
     * migrations/2026-08-26-production-intake-append-v7.sql, which must be
     * applied BEFORE this function is deployed.
     */
    if (!Number.isFinite(Date.parse(clean(body.expected_batch_updated_at)))) {
      throw new GatewayError(400, "invalid_expected_batch_updated_at");
    }
  }

  const batchId = appendToBatch
    ? requestedBatchId
    : await deterministicNativeId("bat", requestId, "submission");
  let intakePlan = { description: "", planUrl: "", status: "not_applicable", alert: null as string | null };
  if (!appendToBatch) {
    // Resolve once before the first write. An exact replay preserves its first
    // server-attached link/marker instead of changing the deterministic batch
    // fingerprint when a plan is edited later.
    const { data: existingBatch, error: existingBatchError } = await supabase.from("batches")
      .select("id,description,filming_doc_url")
      .eq("id", batchId)
      .maybeSingle();
    if (existingBatchError) throw new GatewayError(503, "batch_lookup_unavailable");
    if (existingBatch) {
      const existingPlanUrl = clean(existingBatch.filming_doc_url);
      intakePlan = {
        description: clean(existingBatch.description),
        planUrl: existingPlanUrl,
        status: existingPlanUrl ? "existing" : "missing",
        alert: existingPlanUrl ? null : "This existing submission has no filming plan; add or repair the protected mapping.",
      };
    } else {
      intakePlan = intakeDescriptionWithFilmingPlan(
        batchInput.description,
        await clientFilmingPlanUrl(supabase, clientSlug),
        clean(batchInput.filming_doc_url),
      );
    }
  }
  const deliverableIds = await Promise.all(items.map((_item, index) =>
    deterministicNativeId("del", requestId, `${normalizeTeam(items[index].team)}:${index}`)
  ));
  const { data: existingDeliverables, error: existingError } = await supabase.from("deliverables")
    .select("*")
    .in("id", deliverableIds);
  if (existingError) throw new GatewayError(503, "deliverable_lookup_unavailable");
  const existingById = new Map(((existingDeliverables || []) as JsonMap[]).map(row => [clean(row.id), row]));
  if (appendToBatch) {
    try {
      // The BATCH's purpose flavours append titles, not the surface -- the two
      // already agree (the RPC refuses a row whose origin disagrees with the
      // batch), and the batch is the thing whose numbering must stay coherent.
      items = planAppendIntakeItems(appendBatchRows, items, deliverableIds,
        clean(appendBatch && (appendBatch as JsonMap).purpose)).map(parseJson);
    } catch (error) {
      const code = error instanceof Error ? error.message : "invalid_intake_append_plan";
      throw new GatewayError(code === "intake_id_conflict" ? 409 : 400, code);
    }
  }
  const skipGraphicGeneration = body.skip_graphic_generation === true;
  if (skipGraphicGeneration && principal.kind !== "test") {
    throw new GatewayError(403, "skip_graphic_generation_forbidden");
  }
  /*
   * `graphics_brief_server_owned` refused a caller-supplied graphics brief,
   * because the server owned that field and filled it with generated text. The
   * owner retired the generator (2026-08-17), so the only thing this guard now
   * protects is an empty field against the person best placed to fill it --
   * which is how an SMM ends up writing the real brief in Linear instead, the
   * exact detour that produced today's duplicate thumbnails.
   *
   * It stays retired. The 2026-08-20 restore below never overwrote a
   * caller-supplied brief outright -- it only filled one that was empty, and
   * only on the Submit tab.
   *
   * 2026-09-08: a caller-supplied NOTE no longer excludes an item from
   * generation either. The note used to make the whole field the note alone
   * (which is what silently disabled generation whenever a per-video Submit
   * Tab note existed), and the owner does not want the note dropped to make
   * room for a generated title -- he wants both: the note as a baseline the
   * designer always sees, with a generated line appended below it when one
   * exists. See the brief expression below and the comment on it.
   */
  const graphicBatchContext = appendToBatch && appendBatch
    ? { name: appendBatch.name, notes: appendBatch.description }
    : { ...batchInput, notes: clean(batchInput.notes || body.notes) };
  // Submit-tab thumbnail text. Every gate lives in submissionThumbnailText and
  // every failure mode returns an empty map, so this call cannot change any
  // brief it is not entitled to and cannot fail the submission. See the block
  // comment on that function for the eight conditions and why each exists.
  const thumbnailText = await submissionThumbnailText(
    supabase,
    client,
    graphicBatchContext as JsonMap,
    items,
    existingById,
    deliverableIds,
    {
      surface,
      appendToBatch,
      planStatus: clean(intakePlan.status),
      skipGeneration: skipGraphicGeneration,
    },
  );
  /*
   * A caller MAY now choose the video editor (owner request 2026-08-24: the
   * Create Post dialog gets an editor dropdown, defaulting to the freest and
   * overridable). Graphics is unchanged and still refuses an override — that
   * team assigns by its single `default_for_team` designer, so there is nothing
   * to choose between.
   *
   * The choice is validated exactly like every other assignee write, through
   * assertEligibleAssignee: active, on the right team, role-compatible, and
   * mirrorable. So this widens WHO may be picked, never HOW the pick is
   * checked, and a picker still cannot enumerate the roster (missing,
   * inactive, cross-team and role-incompatible all share one 403).
   *
   * One choice per team per request. Two items disagreeing is a malformed
   * submission, not a partial one, and it is refused before anything is
   * written rather than letting item order silently decide.
   */
  const requestedByTeam: Record<string, string> = {};
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    const team = normalizeTeam(item.team);
    const requested = clean(item.assignee_id);
    if (!requested) continue;
    if (team !== "video") {
      throw new GatewayError(400, "intake_assignee_override_not_allowed", { item_index: index });
    }
    if (requestedByTeam[team] && requestedByTeam[team] !== requested) {
      throw new GatewayError(400, "intake_assignee_override_conflict", { item_index: index });
    }
    requestedByTeam[team] = requested;
  }
  /*
   * NOBODY IS A CHOICE TOO (owner 2026-10-23): the Create Post picker offers
   * "Not assigned", and the post is then created with no video editor, so it
   * lands in Workload's "Needs assignment" instead of on whoever is freest.
   * All of a request's video items must say so, or none: half "nobody" and
   * half "automatic" is a malformed submission, refused like two editors.
   */
  const unassignedByTeam: Record<string, boolean> = {};
  for (let index = 0; index < items.length; index++) {
    if (items[index].unassigned === true) unassignedByTeam[normalizeTeam(items[index].team)] = true;
  }
  for (const team of Object.keys(unassignedByTeam)) {
    const mixed = items.findIndex(item => normalizeTeam(item.team) === team && item.unassigned !== true);
    if (requestedByTeam[team] || mixed >= 0) {
      throw new GatewayError(400, "intake_assignee_override_conflict", { item_index: Math.max(mixed, 0) });
    }
  }
  // The lane is the one resolved above for this request: an accepted native
  // manifest/receipt keeps its epoch on replay whatever the flags say now.
  for (const team of Object.keys(requestedByTeam)) {
    await assertEligibleAssignee(supabase, requestedByTeam[team], team, nativeEpochByTeam[team]);
  }

  const selfByTeam = intakeSelfEditTeams(items, principal);
  const assigneeByTeam: Record<string, string> = {};
  for (const team of teamList) {
    const teamRows = [...existingById.values()].filter(row => normalizeTeam(row.team) === team);
    /* Only rows a prior ATTEMPT wrote may constrain the plan. Assignees on
       rows the mirror materialized are observations copied from Linear, not
       choices this request made, and two of them disagreeing must not
       dead-end the resume; they still win as a fallback so a resumed
       submission does not churn assignees for no reason. */
    const gatewayAssignees = new Set(teamRows
      .filter(row => clean(row.created_by) !== "linear-backfill")
      .map(row => clean(row.assignee_id))
      .filter(Boolean));
    if (gatewayAssignees.size > 1) throw new GatewayError(409, "intake_id_conflict");
    const mirrorAssignees = new Set(teamRows
      .filter(row => clean(row.created_by) === "linear-backfill")
      .map(row => clean(row.assignee_id))
      .filter(Boolean));
    /*
     * A prior attempt's assignee still wins over a fresh request. A retry of
     * the SAME submission must land on the same rows it already created — the
     * request id is what makes it a retry — and re-pointing those rows at a
     * newly-picked editor would silently move work someone may already have
     * started. A different choice is a different submission, and gets its own
     * request id.
     */
    assigneeByTeam[team] = gatewayAssignees.size === 1
      ? [...gatewayAssignees][0]
      : unassignedByTeam[team]
        ? ""
      : selfByTeam[team]
        ? selfByTeam[team]
      : requestedByTeam[team]
        ? requestedByTeam[team]
        : mirrorAssignees.size === 1
          ? [...mirrorAssignees][0]
          : await autoAssigneeForIntake(supabase, team, nativeEpochByTeam[team]);
  }

  /*
   * ONE NAME PER CARD (owner 2026-09-07), resolved before the loop.
   *
   * A post is one card and two sub-issues, and a name that landed on only one
   * of them would read as two unrelated pieces of work -- the same complaint
   * the 2026-08-17 title ruling came from. The dialog already sends the name
   * on both halves; taking the first non-empty one per card_id makes that a
   * property of the gateway rather than a habit of one caller, and matches
   * what planAppendIntakeItems does on the append path.
   */
  const intakeNameByCard = new Map<string, string>();
  for (const item of items) {
    const cardKey = clean(item.card_id);
    const named = intakeChildName(item.name);
    if (!named) continue;
    if (!intakeNameByCard.has(cardKey)) intakeNameByCard.set(cardKey, named);
  }

  const plannedItems: JsonMap[] = [];
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    const team = normalizeTeam(item.team);
    const assigneeId = assigneeByTeam[team];
    const videoNumber = Number(item.videoNumber ?? item.number ?? index + 1);
    if (!Number.isInteger(videoNumber) || videoNumber < 1) {
      throw new GatewayError(400, "invalid_intake_item", { item_index: index });
    }
    /*
     * OWNER RULING 2026-08-17, both parts.
     *
     * TITLE: the graphics child was called `Video N`, exactly like its video
     * sibling, so the two were indistinguishable in Linear -- the owner read
     * his own test post as "two video sub-issues". It is a thumbnail; it says
     * Thumbnail.
     *
     * BRIEF: it was written by a generator. On the owner's test post that
     * produced "Sidney Laruel center frame, confident direct gaze, bold text
     * overlay with name and date, clean gradient background in deep navy and
     * gold tones" -- invented, about a real client, landing on the designer's
     * card as if it were instructions. In the owner's words: "there should
     * never be a description done by AI". So no brief is generated; a graphics
     * brief is written by the person who knows what the thumbnail is for, and
     * an empty one is honestly empty rather than confidently wrong.
     */
    // Samples children are titled 'Sample Video N' / 'Sample Thumbnail N'
    // (owner ruling 2026-08-19). The prefix rides intakePurpose, the same
    // value that stamps the batch purpose and row origin, so a title can
    // never disagree with the batch it lands in.
    const intakeTitlePrefix = intakePurpose === "samples" ? "Sample " : "";
    const fallbackTitle = `${intakeTitlePrefix}Video ${videoNumber}`;
    /*
     * v8 (2026-09-07): a NAMED post composes both halves here, from the one
     * composer, so 'Video 4 — Launch hook' and 'Thumbnail 4 — Launch hook'
     * cannot come out in two different shapes.
     *
     * An UNNAMED post takes the byte-identical path it always did, including
     * the caller-supplied video title the Submit tab has always sent. That is
     * deliberate rather than tidy: this file ships to production by hand while
     * index.html ships on merge, and an unnamed submission from either surface
     * must behave exactly as it did before this change.
     */
    const intakeName = intakeNameByCard.get(clean(item.card_id)) || "";
    const title = appendToBatch
      /* On an append the title is already composed, by planAppendIntakeItems,
         against the ordinal IT allocated and the BATCH's purpose -- which is
         also exactly what production_intake_append re-derives and compares.
         Recomposing it here from `intakePurpose` would be a second opinion on
         a question the batch has already answered. */
      ? clean(item.title)
      : intakeName
        ? intakeChildTitle(intakePurpose, team, videoNumber, intakeName)
        : (team === "graphics" ? `${intakeTitlePrefix}Thumbnail ${videoNumber}` : clean(item.title) || fallbackTitle);
    const sourceBrief = clean(item.brief);
    const existingBrief = clean(existingById.get(deliverableIds[index])?.brief);
    /*
     * A prior attempt's brief always wins outright (existingBrief) -- a
     * resumed submission must not regenerate or reword what it already
     * committed. Short of that, the note and the generated line are
     * ADDITIVE rather than a precedence order (owner ruling 2026-09-08): the
     * note is a baseline the designer always sees even when generation is
     * skipped or produces nothing, and a generated line, when one exists,
     * is appended below it on its own line -- never substituted for it and
     * never blocked by it. generatedThumbnailTitle is empty for every item
     * on every path except a Submit-tab graphics child whose plan cleared
     * all eight gates in submissionThumbnailText, which is why the video
     * child and the batch parent -- neither of which reads this expression
     * -- cannot be reached from here.
     */
    const generatedThumbnailTitle = team === "graphics" ? clean(thumbnailText.get(index)) : "";
    const generatedLine = generatedThumbnailTitle ? `${THUMBNAIL_TEXT_AI_LABEL}${generatedThumbnailTitle}` : "";
    const brief = existingBrief || [sourceBrief, generatedLine].filter(Boolean).join("\n");
    const priority = item.priority == null || item.priority === "" ? null : Number(item.priority);
    const sortKey = item.sort_key == null ? index : Number(item.sort_key);
    const plannedStatus = intakeCreateStatus(item.status, principal.testOnly, startedAtCreate);
    /*
     * ACROSS THE ROLLOUT, A RETRY IS STILL THE SAME ROW.
     *
     * A submission that committed under the PREVIOUS gateway stored
     * `in_progress`. Retried after this deploy — the ordinary case where a
     * response was lost — the plan now says `todo`, and
     * `intakeExistingRowConflict` compares status, so an idempotent retry would
     * come back `409 intake_id_conflict`: a failed submission reported for work
     * that already exists. That is a worse failure than the one the guard is
     * fixing, and it lands on whoever is unlucky enough to retry across the
     * deploy boundary.
     *
     * So when a row is already here and already started, the retry ADOPTS the
     * stored status instead of planning over it. Adopting rather than
     * correcting is deliberate: the plan is written to the row, so "correcting"
     * would drag a deliverable an editor has genuinely started back to To Do on
     * any retry. Repairing rows created before the guard is a separate,
     * deliberate act — not a side effect of someone pressing submit twice.
     *
     * Narrow on purpose: only when THIS plan is the created-status default, and
     * only toward a status the guard itself recognises as started. Every other
     * status difference still conflicts exactly as before.
     */
    const existingForStatus = existingById.get(deliverableIds[index]);
    const status = existingForStatus
      && plannedStatus === INTAKE_CREATED_STATUS
      && STARTED_STATUSES_AT_CREATE.has(clean(existingForStatus.status))
      ? clean(existingForStatus.status)
      : plannedStatus;
    if (clean(item.assignee_id) && normalizeTeam(item.team) !== "video") {
      throw new GatewayError(400, "intake_assignee_override_not_allowed", { item_index: index });
    }
    if (!title || title.length > 500
        || !validDateOrNull(item.due_date)
        || (priority != null && (!Number.isInteger(priority) || priority < 0 || priority > 4))
        || !Number.isFinite(sortKey) || sortKey < 0
        || !DELIVERABLE_STATUSES.includes(status)) {
      throw new GatewayError(400, "invalid_intake_item", { item_index: index });
    }
    const row: JsonMap = {
      id: deliverableIds[index],
      identifier: null,
      batch_id: batchId,
      client_slug: clientSlug,
      team,
      kind: team === "graphics" ? "thumbnail" : "video",
      title,
      brief: brief || null,
      status,
      status_at: sourceEditedAt,
      assignee_id: assigneeId || null,
      due_date: clean(item.due_date) || null,
      priority,
      origin: intakePurpose,
      card_id: clean(item.card_id) || null,
      sort_key: sortKey,
      ...(appendToBatch ? { _intake_ordinal: Number(item._intake_ordinal) } : {}),
      created_by: principal.actorKey,
      created_at: sourceEditedAt,
      // No Linear issue exists yet; `linear-outbound` adds `issue` alongside
      // this on drain via a spread, so the stamp survives. Without it the row
      // reaches the reconciler unstamped and diffs until B1's next pass.
      linear_raw: {
        attribution: intakeAttribution(client, team, projectByTeam[team] || "", nativeEpochByTeam[team] || ""),
        ...(nativeEpochByTeam[team] ? { issue: { labelIds: [], labels: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } } } : {}),
      },
    };
    const existing = existingById.get(deliverableIds[index]);
    if (intakeExistingRowConflict(existing, row)) {
      throw new GatewayError(409, "intake_id_conflict", { item_index: index });
    }
    plannedItems.push({ item_index: index, video_number: videoNumber, source_brief: sourceBrief, row });
  }

  // Intake has no canonical-artifact input. A new Graphics item therefore
  // cannot begin at SMM Approval; an exact retry may do so only when its
  // already-persisted canonical file independently passes the same fresh
  // server evidence gate as an ordinary status transition. This runs before
  // either the append or new-batch path performs its first native write.
  for (const planned of plannedItems) {
    const row = planned.row as JsonMap;
    if (normalizeTeam(row.team) !== "graphics" || lower(row.status) !== "smm_approval") continue;
    const existing = existingById.get(clean(row.id));
    if (!existing) {
      throw new GatewayError(409, "artifact_not_resolvable", {
        asset_state: "missing",
        checked_at: new Date().toISOString(),
        guidance: assetGuidance("missing"),
      });
    }
    await assertGraphicsApprovalArtifact(supabase, existing);
  }

  if (appendToBatch) {
    if (!appendBatch) throw new GatewayError(500, "batch_lookup_unavailable");
    const exactRowRetry = existingById.size === deliverableIds.length;
    /*
     * One parent per card applies to an append too: a post added to an
     * existing batch hangs under the SAME parent as the rest of it. The route
     * is therefore resolved once, for the parent team, and reused.
     *
     * A batch created before 2026-08-18 has a real, distinct parent for each
     * team. Those keep theirs -- rerouting their new thumbnails under the
     * video parent would leave an existing GRA parent recorded on the batch
     * while its newest child hung somewhere else, which is worse than either
     * shape on its own. `ownsDistinctParent` is exactly that test: a parent
     * recorded for this team that is NOT the shared issue.
     */
    const appendParentTeam = teamList.includes("video") ? "video" : teamList[0];
    const sharedAppendRoute = await parentRouteForAppend(
      supabase,
      appendBatch,
      clientSlug,
      appendParentTeam,
      projectByTeam[appendParentTeam],
      principal,
      parityByTeam[appendParentTeam],
      !exactRowRetry,
      nativeEpochByTeam[appendParentTeam],
    );
    const sharedParentIds = parentIdsForTeam(appendBatch.linear_parent_ids, appendParentTeam);
    const parentRouteByTeam: Record<string, JsonMap> = {};
    for (const team of teamList) {
      if (team === appendParentTeam) {
        parentRouteByTeam[team] = sharedAppendRoute;
        continue;
      }
      const ownIds = parentIdsForTeam(appendBatch.linear_parent_ids, team);
      const ownsDistinctParent = ownIds.length === 1 && !sharedParentIds.includes(ownIds[0]);
      parentRouteByTeam[team] = nativeEpochByTeam[team]
        ? { parent_linear_issue_id: null, depends_on_id: null, dependency_dedup_key: null }
        : ownsDistinctParent || !!nativeEpochByTeam[appendParentTeam]
        ? await parentRouteForAppend(
          supabase,
          appendBatch,
          clientSlug,
          team,
          projectByTeam[team],
          principal,
          parityByTeam[team],
          !exactRowRetry,
          nativeEpochByTeam[team],
        )
        : sharedAppendRoute;
    }

    const appendEvents: JsonMap[] = [];
    for (const planned of plannedItems) {
      const index = Number(planned.item_index);
      const row = planned.row as JsonMap;
      const team = normalizeTeam(row.team);
      const projectId = projectByTeam[team];
      const legacyParity = parityByTeam[team];
      const parentRoute = parentRouteByTeam[team];
      const childDedup = dedupKey("create", "deliverable", clean(row.id), requestId);
      const routeFingerprint = {
        parent_linear_issue_id: clean(parentRoute.parent_linear_issue_id) || null,
        depends_on_id: Number(parentRoute.depends_on_id) || null,
        dependency_dedup_key: clean(parentRoute.dependency_dedup_key) || null,
      };
      const childFingerprint = await intentFingerprint({
        operation: "intake_create", mode: "append", requestId, surface, legacyParity,
        actorKey: principal.actorKey, clientSlug, team, projectId, batchId,
        expectedBatchUpdatedAt: clean(body.expected_batch_updated_at),
        parentRoute: routeFingerprint,
        item_index: index,
        row: {
          id: row.id, title: row.title, source_brief: planned.source_brief,
          video_number: planned.video_number, status: row.status,
          assignee_id: row.assignee_id, due_date: row.due_date, priority: row.priority,
          card_id: row.card_id, sort_key: row.sort_key,
        },
      });
      const childOutbound: JsonMap = {
        entity: "deliverable",
        entity_id: row.id,
        team,
        operation: "create",
        dedup_key: childDedup,
        source_edited_at: sourceEditedAt,
        test_only: principal.testOnly,
        legacy_parity: legacyParity,
        ...(routeFingerprint.depends_on_id ? { depends_on_id: routeFingerprint.depends_on_id } : {}),
        payload: f27FencedPayload({
          team_id: teamIdFor(team) || undefined,
          project_id: projectId,
          ...(routeFingerprint.parent_linear_issue_id
            ? { parent_linear_issue_id: routeFingerprint.parent_linear_issue_id }
            : {}),
          title: row.title,
          description: row.brief || undefined,
          status: row.status,
          assignee_id: row.assignee_id,
          due_date: row.due_date || undefined,
          priority: row.priority == null ? undefined : row.priority,
          _intent_fingerprint: childFingerprint,
          ...intakeEpochPayload(nativeEpochByTeam[team], requestId),
          ...(appendToBatch && nativeEpochByTeam[team] ? { _native_parent_batch_id: batchId } : {}),
        }, generationByTeam[team], legacyParity),
      };
      const childEvent = eventFor(
        "intake_create", principal, sourceEditedAt, surface, childOutbound, null, clean(row.status),
      );
      planned.child_dedup = childDedup;
      planned.child_outbound = childOutbound;
      planned.child_event = childEvent;
      planned.child_replay = await assertDedupIntent(
        supabase,
        childDedup,
        dedupExpectation(principal, team, sourceEditedAt, childOutbound, childFingerprint),
      );
      appendEvents.push(childEvent);
    }

    const replayCount = plannedItems.filter(item => item.child_replay === true).length;
    if (replayCount > 0 && replayCount !== plannedItems.length) {
      throw new GatewayError(409, "idempotency_conflict");
    }
    const exactReplay = replayCount === plannedItems.length;
    if (exactReplay && deliverableIds.some(id => !existingById.has(id))) {
      throw new GatewayError(500, "idempotent_result_missing");
    }
    if (!exactReplay) {
      const expectedAt = Date.parse(clean(body.expected_batch_updated_at));
      const currentAt = Date.parse(clean(appendBatch.updated_at));
      if (!Number.isFinite(currentAt) || currentAt !== expectedAt) {
        throw new GatewayError(409, "write_conflict", {
          conflict: true,
          batch: publicRow(appendBatch),
        });
      }
      await rpc(supabase, "production_intake_append", {
        p_batch_id: batchId,
        p_expected_updated_at: clean(body.expected_batch_updated_at),
        p_rows: plannedItems.map(item => item.row),
        p_events: appendEvents,
      });
    }

    let drainPlans: JsonMap[] = [];
    const seenDrainDedups = new Set<string>();
    for (const team of teamList) {
      const route = parentRouteByTeam[team];
      const dependencyDedup = clean(route.dependency_dedup_key);
      if (dependencyDedup && !seenDrainDedups.has(dependencyDedup)) {
        seenDrainDedups.add(dependencyDedup);
        drainPlans.push({
          dedup_key: dependencyDedup,
          team,
          targeted: principal.testOnly || parityByTeam[team] === true,
        });
      }
    }
    for (const planned of plannedItems) {
      const childDedup = clean(planned.child_dedup);
      if (!seenDrainDedups.has(childDedup)) {
        seenDrainDedups.add(childDedup);
        drainPlans.push({
          dedup_key: childDedup,
          team: normalizeTeam((planned.row as JsonMap).team),
          targeted: principal.testOnly || (planned.child_outbound as JsonMap).legacy_parity === true,
        });
      }
    }

    drainPlans = await providerDrainPlans(supabase, drainPlans);
    const mirrorResults: JsonMap[] = drainPlans.map(plan => ({
      dedup_key: plan.dedup_key,
      ...notApplicableMirror(),
    }));
    const mirrorPending = false;
    const [currentBatchResult, currentItemsResult] = await Promise.all([
      supabase.from("batches").select("*").eq("id", batchId).maybeSingle(),
      supabase.from("deliverables").select("*").in("id", deliverableIds),
    ]);
    if (currentBatchResult.error || currentItemsResult.error || !currentBatchResult.data) {
      throw new GatewayError(500, "native_response_refresh_failed");
    }
    const currentItemsById = new Map(
      ((currentItemsResult.data || []) as JsonMap[]).map(row => [clean(row.id), row]),
    );
    const responseItems = plannedItems.map(planned => {
      const row = currentItemsById.get(clean((planned.row as JsonMap).id));
      if (!row) throw new GatewayError(500, "idempotent_result_missing");
      return {
        item_index: planned.item_index,
        video_number: Number(planned.video_number),
        ...publicRow(row),
      };
    });
    const cardLink = await linkCardsToCreatedDeliverables(supabase, responseItems);
    return json({
      ok: true,
      native_committed: true,
      card_link: cardLink,
      authority: authorityByTeam,
      legacy_parity: parityByTeam,
      mirror_pending: mirrorPending,
      mirror: mirrorResults,
      batch_mode: "existing",
      batch: publicRow(currentBatchResult.data),
      items: responseItems,
      started_at_create_normalized: startedAtCreate.normalized,
    }, exactReplay ? 200 : 201);
  }

  const batchRow: JsonMap = {
    id: batchId,
    client_slug: clientSlug,
    team: teamList.length === 1 ? teamList[0] : null,
    name: clean(batchInput.name).slice(0, 500),
    description: intakePlan.description || null,
    filming_doc_url: intakePlan.planUrl || null,
    footage_folder_url: clean(batchInput.footage_folder_url) || null,
    delivery_folder_url: clean(batchInput.delivery_folder_url) || null,
    color: clean(batchInput.color) || null,
    status: "active",
    purpose: intakePurpose,
    created_by: principal.actorKey,
    created_at: sourceEditedAt,
  };
  /*
   * ONE PARENT PER CARD -- owner ruling 2026-08-18.
   *
   * A card is one post. It now mints ONE Linear parent issue and hangs both
   * the video and the thumbnail under it, instead of one parent per team.
   * 32 of the 36 active clients already point both teams at the SAME Linear
   * project, so a shared parent is the shape their boards were already in;
   * two parents was the exception dressed as the rule.
   *
   * The parent is owned by the PRIMARY team -- video when the card has one,
   * otherwise the card's only team -- and it is created in that team, in that
   * team's project. `parentTeams` travels on the payload so the drain can
   * record the resulting issue for EVERY team the card serves; anything that
   * later asks "what is the graphics parent of this batch" must get an
   * answer, or appending a post to an existing batch, archive parking and the
   * reconcilers all resolve nothing.
   *
   * This is the DELIBERATE version of a shape the estate was already
   * producing by accident. Until 2026-08-18 a graphics parent create whose
   * batch held only a video entry silently adopted that video issue, so the
   * same card came out with one parent or two depending on whether the two
   * drains happened to share a sweep. The resolver no longer guesses (see
   * batchParentId in linear-outbound); the planner states the shape here.
   */
  const parentTeam = teamList.includes("video") ? "video" : teamList[0];
  if (nativeEpochByTeam[parentTeam] && teamList.some(team => !nativeEpochByTeam[team])) {
    throw new GatewayError(409, "batch_parent_mapping_missing");
  }
  const parentPlans: JsonMap[] = [];
  for (const team of [parentTeam]) {
    const parentDedup = dedupKey("create", "batch", batchId, `${requestId}:${team}`);
    const parentFingerprint = await intentFingerprint({
      operation: "intake_create", requestId, surface, team,
      parentTeams: teamList,
      legacyParity: parityByTeam[team], actorKey: principal.actorKey,
      clientSlug, projectId: projectByTeam[team],
      batch: {
        name: batchRow.name,
        description: batchRow.description,
        filming_doc_url: batchRow.filming_doc_url,
        footage_folder_url: batchRow.footage_folder_url,
        delivery_folder_url: batchRow.delivery_folder_url,
        color: batchRow.color,
      },
      items: plannedItems.map(item => {
        const row = item.row as JsonMap;
        return {
          id: row.id, title: row.title, source_brief: item.source_brief,
          video_number: item.video_number, status: row.status,
          assignee_id: row.assignee_id, due_date: row.due_date, priority: row.priority,
          card_id: row.card_id, sort_key: row.sort_key,
        };
      }),
    });
    const parentOutbound: JsonMap = {
      entity: "batch", entity_id: batchId, team, operation: "create",
      dedup_key: parentDedup, source_edited_at: sourceEditedAt,
      test_only: principal.testOnly, legacy_parity: parityByTeam[team],
      payload: f27FencedPayload({
        team_id: teamIdFor(team) || undefined,
        project_id: projectByTeam[team],
        title: clean(batchInput.name),
        description: clean(batchRow.description) || undefined,
        /*
         * A batch parent must declare its own state, because Linear applies
         * the TEAM DEFAULT to any create that does not.
         *
         * Video has triage enabled and Graphics does not, so the same code
         * path produced two different results: every Video batch parent landed
         * in Triage — a queue the studio has never used and does not watch —
         * while Graphics parents looked correct. The child items were never
         * affected; they have always carried `status` (see the items map
         * above), which is what resolves `context.state_id` in
         * linear-outbound's resolveContext.
         *
         * "todo" is the deliberate choice, not the Linear default: a freshly
         * created batch is work that exists and has not started. Both teams
         * expose a state named exactly "Todo", so stateIdForSlug resolves it
         * for each; a team that ever loses that state fails the create closed
         * ("outbound state mapping missing") rather than silently landing
         * somewhere unwatched again.
         *
         * Declaring it also arms the post-create check: createIntentMismatches
         * only verifies state when the payload carries `status` or `state_id`,
         * so until now nothing compared where the parent actually landed.
         */
        status: "todo",
        // Every team this one parent serves. linear-outbound records the
        // created issue under each of them, so a later append, an archive
        // park, or a reconciler asking for the graphics parent of this batch
        // resolves the shared issue instead of nothing.
        _parent_teams: teamList,
        _intent_fingerprint: parentFingerprint,
          ...intakeEpochPayload(nativeEpochByTeam[team], requestId),
      }, generationByTeam[team], parityByTeam[team]),
    };
    const parentEvent = eventFor("intake_create", principal, sourceEditedAt, surface, parentOutbound, null);
    const parentReplay = await assertDedupIntent(
      supabase, parentDedup,
      dedupExpectation(principal, team, sourceEditedAt, parentOutbound, parentFingerprint),
    );
    parentPlans.push({ team, dedup: parentDedup, outbound: parentOutbound, event: parentEvent, replay: parentReplay });
  }

  for (const planned of plannedItems) {
    const index = Number(planned.item_index);
    const row = planned.row as JsonMap;
    const team = normalizeTeam(row.team);
    const projectId = projectByTeam[team];
    const legacyParity = parityByTeam[team];
    const childDedup = dedupKey("create", "deliverable", clean(row.id), requestId);
    const childFingerprint = await intentFingerprint({
      operation: "intake_create", requestId, surface, legacyParity,
      actorKey: principal.actorKey, clientSlug, team, projectId, item_index: index,
      row: {
        id: row.id, title: row.title, source_brief: planned.source_brief,
        video_number: planned.video_number, status: row.status,
        assignee_id: row.assignee_id, due_date: row.due_date, priority: row.priority,
        card_id: row.card_id, sort_key: row.sort_key,
      },
    });
    const childOutbound: JsonMap = {
      entity: "deliverable",
      entity_id: row.id,
      team,
      operation: "create",
      dedup_key: childDedup,
      source_edited_at: sourceEditedAt,
      test_only: principal.testOnly,
      legacy_parity: legacyParity,
      payload: f27FencedPayload({
        team_id: teamIdFor(team) || undefined,
        project_id: projectId,
        title: row.title,
        description: row.brief || undefined,
        status: row.status,
        assignee_id: row.assignee_id,
        due_date: row.due_date || undefined,
        priority: row.priority == null ? undefined : row.priority,
        _intent_fingerprint: childFingerprint,
          ...intakeEpochPayload(nativeEpochByTeam[team], requestId),
          ...(appendToBatch && nativeEpochByTeam[team] ? { _native_parent_batch_id: batchId } : {}),
      }, generationByTeam[team], legacyParity),
    };
    planned.child_dedup = childDedup;
    planned.child_fingerprint = childFingerprint;
    planned.child_outbound = childOutbound;
    planned.child_replay = await assertDedupIntent(
      supabase,
      childDedup,
      dedupExpectation(principal, team, sourceEditedAt, childOutbound, childFingerprint),
    );
  }

  // Every item, mapping, assignee, existing deterministic row, and dedup
  // fingerprint is validated above before the first native RPC commits.
  const firstParent = parentPlans[0];
  // Private first-accepted intent, never returned to the browser. Whitelist
  // caller-owned fields so credentials and unrelated properties are excluded.
  // Resolved rows preserve content for a LATER reconstruction design only.
  const intakeFields = (input: JsonMap, keys: string[]): JsonMap => Object.fromEntries(
    keys.filter(key => Object.prototype.hasOwnProperty.call(input, key)).map(key => [key, input[key]]),
  );
  const rootManifest: JsonMap = {
    request_id: requestId,
    native_epochs: nativeEpochByTeam,
    authority_generations: generationByTeam,
    request_intent: {
      source_timestamp_supplied: !!clean(body.source_edited_at),
      batch: intakeFields(batchInput, ["name", "description", "notes", "filming_doc_url", "footage_folder_url", "delivery_folder_url", "color"]),
      items: items.map(item => intakeFields(item, ["team", "title", "name", "brief", "videoNumber", "number", "status", "assignee_id", "due_date", "priority", "card_id", "sort_key"])),
    },
    expected_items: plannedItems.map(item => ({
      item_index: item.item_index, video_number: item.video_number,
      source_brief: item.source_brief, row: item.row,
      child_dedup: item.child_dedup, child_fingerprint: item.child_fingerprint,
    })),
  };
  const batch = await ensureBatch(
    supabase,
    batchRow,
    firstParent.event as JsonMap,
    clean(firstParent.dedup),
    firstParent.replay === true,
    rootManifest,
  );
  // An explicit identical resend may regenerate a different brief/attribution.
  // The immutable first plan governs those fields; original receipt semantics,
  // current authorization and F27 fences stay unchanged. This is not a recovery
  // endpoint: the full original caller request was required and validated above.
  if (!Array.isArray(batch.expectedItems) || batch.expectedItems.length !== plannedItems.length
      || !Number.isFinite(Date.parse(clean(batch.sourceEditedAt)))) {
    throw new GatewayError(500, "idempotent_result_missing");
  }
  // An omitted timestamp is a supported request shape. Its first server clock
  // governs later explicit retries too; do not turn that default into a gate.
  sourceEditedAt = clean(batch.sourceEditedAt);
  for (let index = 0; index < plannedItems.length; index++) {
    const planned = plannedItems[index];
    const accepted = batch.expectedItems[index];
    const acceptedRow = parseJson(accepted.row);
    if (clean(acceptedRow.id) !== clean((planned.row as JsonMap).id)
        || clean(accepted.child_fingerprint) !== clean(planned.child_fingerprint)) {
      throw new GatewayError(500, "idempotent_result_missing");
    }
    (planned.row as JsonMap).brief = acceptedRow.brief;
    (planned.row as JsonMap).linear_raw = acceptedRow.linear_raw;
    (planned.row as JsonMap).created_at = acceptedRow.created_at;
    (planned.row as JsonMap).status_at = acceptedRow.status_at;
    (planned.child_outbound as JsonMap).source_edited_at = sourceEditedAt;
    ((planned.child_outbound as JsonMap).payload as JsonMap).description = acceptedRow.brief || undefined;
  }
  // One parent, so every child depends on the same outbox row whatever team
  // it belongs to. The map is kept rather than collapsed to a scalar because
  // the append path still routes per team through linear_parent_ids, and a
  // single lookup key here would hide which team actually owns the parent.
  const sharedParentOutboxId = batch.outboxId;
  const parentOutboxByTeam: Record<string, number> = {};
  for (const team of teamList) parentOutboxByTeam[team] = sharedParentOutboxId;
  const responseItems: JsonMap[] = [];
  const displacedBatchIds = new Set<string>();
  let drainPlans: JsonMap[] = parentPlans.map(parent => ({
    dedup_key: parent.dedup,
    team: parent.team,
    targeted: principal.testOnly || (parent.outbound as JsonMap).legacy_parity === true,
  }));
  for (const planned of plannedItems) {
    const index = Number(planned.item_index);
    const row = planned.row as JsonMap;
    const childDedup = clean(planned.child_dedup);
    const childOutbound = planned.child_outbound as JsonMap;
    const itemTeam = normalizeTeam(row.team);
    childOutbound.depends_on_id = parentOutboxByTeam[itemTeam];
    const childEvent = eventFor(
      "intake_create", principal, sourceEditedAt, surface, childOutbound, null, clean(row.status),
    );
    const written = await ensureDeliverable(
      supabase, row, childEvent, childDedup, planned.child_replay === true, displacedBatchIds,
    );
    responseItems.push({ item_index: index, video_number: Number(planned.video_number), ...publicRow(written) });
    drainPlans.push({
      dedup_key: childDedup,
      team: itemTeam,
      targeted: principal.testOnly || childOutbound.legacy_parity === true,
    });
  }

  drainPlans = await providerDrainPlans(supabase, drainPlans);
  const mirrorResults: JsonMap[] = drainPlans.map(plan => ({
    dedup_key: plan.dedup_key,
    ...notApplicableMirror(),
  }));
  if (displacedBatchIds.size) {
    // Runs after the targeted drains so the deterministic batch's
    // linear_parent_ids already carries the parent linkage the reclaim needs.
    await reclaimMirrorBatches(supabase, displacedBatchIds, batchId, clientSlug);
  }
  const mirrorPending = false;
  // A targeted create drain checkpoints Linear linkage through the ledger RPCs,
  // which deliberately advances updated_at. Return that post-linkage version so
  // the caller's first scalar CAS cannot reject its own successful create.
  const [currentBatchResult, currentItemsResult] = await Promise.all([
    supabase.from("batches").select("*").eq("id", batchId).maybeSingle(),
    supabase.from("deliverables").select("*").in("id", deliverableIds),
  ]);
  if (currentBatchResult.error || currentItemsResult.error || !currentBatchResult.data) {
    throw new GatewayError(500, "native_response_refresh_failed");
  }
  const currentItemsById = new Map(
    ((currentItemsResult.data || []) as JsonMap[]).map(row => [clean(row.id), row]),
  );
  const currentResponseItems = responseItems.map(item => {
    const current = currentItemsById.get(clean(item.id));
    return current
      ? { item_index: item.item_index, video_number: Number(item.video_number), ...publicRow(current) }
      : item;
  });
  // Browser routing metadata only. The epoch was resolved server-side from
  // the accepted manifest/receipt before any provider read; absent metadata
  // intentionally leaves existing provider-era browser jobs unchanged.
  const cardMaterialization = teamList.length > 0
    && currentResponseItems.length === plannedItems.length
    && teamList.every(team => !!clean(nativeEpochByTeam[team]))
    && currentResponseItems.every(item => !!clean(nativeEpochByTeam[normalizeTeam(item.team)]))
    ? { version: 1, native_epochs: Object.fromEntries(teamList.map(team => [team, nativeEpochByTeam[team]])) }
    : null;
  const cardLink = await linkCardsToCreatedDeliverables(supabase, currentResponseItems);
  return json({
    ok: true,
    native_committed: true,
    card_link: cardLink,
    ...(cardMaterialization ? { card_materialization: cardMaterialization } : {}),
    authority: authorityByTeam,
    legacy_parity: parityByTeam,
    mirror_pending: mirrorPending,
    mirror: mirrorResults,
    filming_plan_status: intakePlan.status,
    filming_plan_missing: intakePlan.status === "missing",
    filming_plan_alert: intakePlan.alert,
    batch: publicRow(currentBatchResult.data),
    items: currentResponseItems,
    started_at_create_normalized: startedAtCreate.normalized,
  }, 201);
}

function legacyIntakeStableJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(legacyIntakeStableJson).join(",")}]`;
  const row = value as JsonMap;
  return `{${Object.keys(row).sort().map(key => `${JSON.stringify(key)}:${legacyIntakeStableJson(row[key])}`).join(",")}}`;
}

async function legacyIntakeStaff(supabase: SupabaseClient, req: Request, body: JsonMap): Promise<JsonMap> {
  // No client/public/test override principal can read this inbox or confirm intent.
  const principal = await authenticate(supabase, req, { ...body, test_override: false }, "");
  if (principal.kind !== "staff" || !["admin", "smm"].includes(principal.keyRole)
      || !["admin", "smm"].includes(principal.actorRole)) throw new GatewayError(403, "operation_forbidden");
  return { kind: "staff", key: principal.actorKey, role: principal.actorRole, name: principal.actorName };
}

async function legacyIntakeRpc(supabase: SupabaseClient, name: string, args: JsonMap): Promise<JsonMap> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) {
    const code = String(error.message || "").match(/\blegacy_intake_[a-z_]+\b/)?.[0];
    throw new GatewayError(code ? 409 : 503, code || "legacy_intake_storage_unavailable");
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new GatewayError(503, "legacy_intake_storage_unavailable");
  return data as JsonMap;
}

async function handleLegacyIntake(supabase: SupabaseClient, req: Request, body: JsonMap, raw: string): Promise<Response> {
  if (body.action === "legacy_intake_receive") {
    if (new TextEncoder().encode(raw).byteLength > 1048576) throw new GatewayError(413, "legacy_intake_too_large");
    const allowed = ["action", "clientName", "filmingPlans", "notes", "title", "videos", "team", "payload_hash", "receipt_key", "idempotency_key"];
    if (Object.keys(body).some(key => !allowed.includes(key)) || !["video", "graphics"].includes(String(body.team))
      || !Array.isArray(body.videos) || !body.videos.length || body.videos.length > MAX_PUBLIC_INTAKE_ITEMS
      || ["clientName", "filmingPlans", "notes", "title"].some(key => typeof body[key] !== "string")) {
      throw new GatewayError(400, "legacy_intake_payload_conflict");
    }
    // This exact public intake capability already exists. Invalid supplied
    // credentials are refused; the old credentialless F44 shape remains valid.
    const { data: clients, error } = await supabase.from("clients").select("*")
      .eq("display_name", clean(body.clientName)).eq("active", true);
    if (error) throw new GatewayError(503, "client_lookup_unavailable");
    if (!Array.isArray(clients) || clients.length !== 1) throw new GatewayError(409, "legacy_intake_client_not_unique");
    const client = clients[0] as ClientRow;
    if (clean(req.headers.get("x-syncview-key")) || clean(req.headers.get("x-syncview-client-token"))) {
      await authenticate(supabase, req, {}, client.slug);
    }
    if (!await publicIntakeEnabled(supabase)) throw new GatewayError(403, "public_intake_disabled");
    await assertPublicIntakeWithinRate(supabase, client.slug);
    const payload = Object.fromEntries(["clientName", "filmingPlans", "notes", "title", "videos"].map(key => [key, body[key]]));
    const { error: logError } = await supabase.from("public_intake_log").insert({
      client_slug: client.slug, request_id: clean(body.receipt_key), item_count: body.videos.length,
    });
    if (logError) throw new GatewayError(503, "public_intake_rate_unavailable");
    const receipt = await legacyIntakeRpc(supabase, "legacy_intake_native_receive", {
      p_payload: legacyIntakeStableJson(payload), p_team: body.team, p_raw: raw, p_client: client.slug,
    });
    return json(receipt, receipt.status === "created" ? 200 : 202);
  }
  const actor = await legacyIntakeStaff(supabase, req, body);
  if (body.action === "legacy_intake_triage_list") {
    // Keyset pagination includes holds and completions; never silently call a
    // truncated first page the complete backlog.
    const after = clean(body.after);
    if (after && !/^[a-f0-9]{64}$/.test(after)) throw new GatewayError(400, "invalid_cursor");
    return json(await legacyIntakeRpc(supabase, "legacy_intake_native_inbox", { p_after: after }));
  }
  if (body.action !== "legacy_intake_triage_complete") throw new GatewayError(400, "unsupported_action");
  const hash = clean(body.payload_hash);
  const teams = body.intended_teams;
  if (!/^[a-f0-9]{64}$/.test(hash) || !Number.isSafeInteger(body.revision) || !Array.isArray(teams)
    || !["[\"video\"]", "[\"graphics\"]", "[\"video\",\"graphics\"]"].includes(JSON.stringify(teams))
    || body.confirm !== "CONFIRM_ORIGINAL_SUBMISSION_TEAMS") throw new GatewayError(400, "legacy_intake_confirmation_required");
  const { data: stored, error } = await supabase.from("legacy_intake_native_triage").select("*").eq("payload_hash", hash).maybeSingle();
  if (error) throw new GatewayError(503, "legacy_intake_inbox_unavailable");
  if (!stored) throw new GatewayError(404, "legacy_intake_missing");
  const original = JSON.parse(stored.payload_json) as JsonMap;
  const requestId = `submission:${crypto.randomUUID()}`;
  const items: JsonMap[] = [];
  for (const [index, value] of (original.videos as JsonMap[]).entries()) {
    const number = Number(value.number);
    // The complete immutable original is also kept on the parent. No attempt
    // to reverse-parse aggregate legacy notes into invented per-video notes.
    const brief = [`Original submission notes:\n${original.notes}`, `Video ${number}`,
      `Main camera: ${value.main_cam}`, `Side camera: ${value.side_cam}`, `Audio: ${value.audio}`].join("\n\n");
    for (const team of teams) items.push({ team, videoNumber: number,
      ...(team === "video" ? { title: `Video ${number}` } : {}), brief,
      due_date: value.dueDate || null, status: INTAKE_CREATED_STATUS,
      card_id: `p_native_${requestId.replace(/[^a-z0-9]/gi, "").toLowerCase().slice(-28)}_${number}`, sort_key: index });
  }
  const plan = { operation: "intake_create", surface: "submission", client_slug: stored.client_slug,
    request_id: requestId, source_edited_at: new Date().toISOString(),
    batch: { name: original.title, description: stored.payload_json, notes: original.notes,
      filming_doc_url: original.filmingPlans || null }, items };
  const prepared = await legacyIntakeRpc(supabase, "legacy_intake_native_prepare", {
    p_hash: hash, p_revision: body.revision, p_teams: teams, p_request: plan, p_actor: actor,
  });
  const acceptedRequest = parseJson(prepared.native_request);
  const { data: manifest, error: manifestError } = await supabase.from("production_intake_manifests")
    .select("request_id").eq("request_id", acceptedRequest.request_id).maybeSingle();
  if (manifestError) throw new GatewayError(503, "legacy_intake_acceptance_unavailable");
  if (!manifest) {
    if (parseJson(prepared.completion_actor).key !== actor.key) throw new GatewayError(409, "legacy_intake_original_staff_required");
    const response = await handleIntakeCreate(supabase, req, acceptedRequest, "submission",
      requestIdFor(acceptedRequest), sourceTimestamp(acceptedRequest.source_edited_at), true);
    await intakeOutcomeFromResponse(supabase, requestIdFor(acceptedRequest), response);
    const result = await response.json();
    if (!response.ok || result.native_committed !== true) return json(result, response.status);
  }
  const finished = await legacyIntakeRpc(supabase, "legacy_intake_native_finish", { p_hash: hash, p_actor: actor });
  return json(finished, finished.ok === true ? 200 : 409);
}

Deno.serve(withStaffPass(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

  const url = clean(Deno.env.get("SUPABASE_URL"));
  const key = clean(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  if (!url || !key) return json({ ok: false, error: "service_unavailable" }, 503);
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  let intakeRequestId = "";
  try {
    const rawRequest = req.clone();
    const body = await req.json().catch(() => null) as JsonMap | null;
    if (!body || Array.isArray(body)) throw new GatewayError(400, "invalid_json");
    captureRefusalContext(req, body);
    // Reviewed F44 forwarders can preserve the original request bytes exactly.
    // The query selects a protocol only; public admission remains below.
    if (new URL(req.url).searchParams.get("action") === "legacy_intake_receive") {
      if (body.action !== undefined && body.action !== "legacy_intake_receive") throw new GatewayError(400, "unsupported_action");
      body.action = "legacy_intake_receive";
    }
    if (["legacy_intake_receive", "legacy_intake_triage_list", "legacy_intake_triage_complete"].includes(String(body.action))) {
      let raw: string;
      try { raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await rawRequest.arrayBuffer()); }
      catch { throw new GatewayError(400, "legacy_intake_invalid_utf8"); }
      return await handleLegacyIntake(supabase, req, body, raw);
    }
    if (lower(body.action) === "labels_read") {
      return await handleLabelsRead(supabase, req, body);
    }
    if (lower(body.action) === "asset_access_read") {
      return await handleAssetAccessRead(supabase, req, body);
    }
    if (lower(body.action) === "batch_files_read") {
      return await handleBatchFilesRead(supabase, req, body);
    }
    if (lower(body.action) === "description_read") {
      return await handleDescriptionRead(supabase, req, body);
    }
    if (lower(body.action) === "intake_editor_options") {
      return await handleIntakeEditorOptions(supabase, req, body);
    }
    if (lower(body.action) === "intake_raw_list") {
      return await handleIntakeRawList(supabase, req, body);
    }
    if (lower(body.action) === "create_options") {
      return await handleCreateOptions(supabase, req, body);
    }
    if (lower(body.action) === "assignee_options") {
      return await handleAssigneeOptions(supabase, req, body);
    }
    if (lower(body.action) === "native_urgent_dispatch") {
      return await handleNativeUrgentDispatch(supabase, req, body);
    }
    if (lower(body.action) === "native_urgent_status") {
      return await handleNativeUrgentStatus(supabase, req, body);
    }
    if (body.action !== undefined) throw new GatewayError(400, "unsupported_action");
    const operation = normalizeOperation(body.operation);
    if (!operation) throw new GatewayError(400, "unsupported_operation");
    const surface = surfaceFor(body);
    assertSurfaceOperation(surface, operation);
    const requestId = requestIdFor(body);
    let sourceEditedAt: string;
    try {
      sourceEditedAt = sourceTimestamp(body.source_edited_at);
    } catch (_error) {
      throw new GatewayError(400, "invalid_source_edited_at");
    }
    if (operation === "create") {
      return await handleProductionCreate(
        supabase, req, body, surface, requestId, sourceEditedAt,
      );
    }
    if (operation === "batch_description") {
      return await handleBatchDescriptionWrite(supabase, req, body, surface, sourceEditedAt);
    }
    if (operation === "batch_asset") {
      return await handleBatchAssetWrite(supabase, req, body, surface, sourceEditedAt);
    }
    if (operation === "component_fill") {
      return await handleComponentFill(supabase, req, body, surface, requestId, sourceEditedAt);
    }
    if (operation === "intake_create") {
      intakeRequestId = requestId;
      const response = await handleIntakeCreate(supabase, req, body, surface, requestId, sourceEditedAt);
      await intakeOutcomeFromResponse(supabase, requestId, response);
      return response;
    }
    return await handleEntityOperation(supabase, req, body, operation, surface, requestId, sourceEditedAt);
  } catch (error) {
    if (intakeRequestId) {
      await recordIntakeOutcome(supabase, intakeRequestId, "refused",
        error instanceof GatewayError ? error.code : "write_failed");
    }
    if (error instanceof GatewayError) {
      return await reportGatewayRefusal(supabase, req, error, json({ ok: false, error: error.code, ...(error.detail || {}) }, error.status));
    }
    console.error("production-write failed", error instanceof Error ? error.message : "unknown");
    return json({ ok: false, error: "write_failed" }, 500);
  }
}));
