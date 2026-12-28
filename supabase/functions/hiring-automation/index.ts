// Supabase Edge Function: hiring-automation
//
// Private bridge for the isolated n8n hiring workflows. It accepts only a
// dedicated server-to-server key, owns the service-role database calls, and
// never accepts a recipient, event URL, or delivery status from a browser.
// iClosed payload normalization and Gmail/Slack/Telegram provider work stay in
// n8n; this function enforces the narrow database contracts on their boundary.

import {
  createClient,
  type SupabaseClient,
} from "npm:@supabase/supabase-js@2.49.8";

const MAX_BODY_BYTES = 128 * 1024;
const MAX_TEXT_LENGTH = 8_000;
const APPLICATION_EVENT_SLUG = "client-success-content-manager-application";
const INTERVIEW_EVENT_SLUG = "client-success-content-manager-interview";
const APPLICATION_EVENT_SLUG_VIDEO_EDITOR = "video-editor-application";
const INTERVIEW_EVENT_SLUG_VIDEO_EDITOR = "video-editor-interview";
const APPLICATION_EVENT_SLUG_COMMUNITY_MANAGER = "community-manager-application";
const INTERVIEW_EVENT_SLUG_COMMUNITY_MANAGER = "community-manager-interview";
const DISPATCHER_WORKER_ID = "hiring-invite-dispatch-v1";
const PRACTICAL_TEST_DISPATCHER_WORKER_ID = "hiring-practical-test-dispatch-v1";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FAILURE_CODES = new Set([
  "pre_send_provider_unavailable",
  "pre_send_configuration",
  "provider_timeout",
  "provider_ambiguous",
]);

type JsonMap = Record<string, unknown>;

class AutomationError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function clean(value: unknown): string {
  return String(value == null ? "" : value).trim();
}

function isMap(value: unknown): value is JsonMap {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let different = 0;
  for (let index = 0; index < left.length; index++) {
    different |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return different === 0;
}

function requireAutomationKey(req: Request): void {
  const expected = clean(Deno.env.get("HIRING_AUTOMATION_KEY"));
  const supplied = clean(req.headers.get("x-hiring-automation-key"));
  if (!expected || !supplied || !constantTimeEqual(supplied, expected)) {
    throw new AutomationError(401, "not_authorized");
  }
}

async function bodyOf(req: Request): Promise<JsonMap> {
  const declaredBytes = Number(req.headers.get("content-length"));
  if (Number.isFinite(declaredBytes) && declaredBytes > MAX_BODY_BYTES) {
    throw new AutomationError(400, "invalid_body");
  }
  const raw = await req.text();
  if (!raw || new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
    throw new AutomationError(400, "invalid_body");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (_error) {
    throw new AutomationError(400, "invalid_json");
  }
  if (!isMap(parsed)) throw new AutomationError(400, "invalid_body");
  return parsed;
}

function requiredText(body: JsonMap, key: string, maxLength = MAX_TEXT_LENGTH): string {
  const value = clean(body[key]);
  if (!value || value.length > maxLength) {
    throw new AutomationError(400, `invalid_${key}`);
  }
  return value;
}

function optionalText(body: JsonMap, key: string, maxLength = MAX_TEXT_LENGTH): string | null {
  const value = clean(body[key]);
  if (!value) return null;
  if (value.length > maxLength) throw new AutomationError(400, `invalid_${key}`);
  return value;
}

function requiredTimestamp(body: JsonMap, key: string): string {
  const value = requiredText(body, key, 128);
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) throw new AutomationError(400, `invalid_${key}`);
  return new Date(parsed).toISOString();
}

function optionalTimestamp(body: JsonMap, key: string): string | null {
  const value = optionalText(body, key, 128);
  if (!value) return null;
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) throw new AutomationError(400, `invalid_${key}`);
  return new Date(parsed).toISOString();
}

function requiredUrl(body: JsonMap, key: string): string {
  const value = requiredText(body, key, 4_000);
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") throw new Error("protocol");
    return url.href;
  } catch (_error) {
    throw new AutomationError(400, `invalid_${key}`);
  }
}

function optionalUrl(body: JsonMap, key: string): string | null {
  const value = optionalText(body, key, 4_000);
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") throw new Error("protocol");
    return url.href;
  } catch (_error) {
    throw new AutomationError(400, `invalid_${key}`);
  }
}

// The applicant video is optional (Sidney, 17 Nov): an application reaches
// Kasper even without one. A bare link ("loom.com/...", "www....") or an
// http:// link is made https, the same way the n8n gate does; anything else
// that is not a usable https link ("-", "no", empty) is stored as null and
// never refuses the application.
function optionalVideoUrl(body: JsonMap, key: string): string | null {
  const raw = clean(body[key]);
  if (!raw || raw.length > 4_000) return null;
  const value = /^https:\/\//i.test(raw)
    ? raw
    : /^http:\/\/[^\s]+$/i.test(raw)
    ? "https://" + raw.slice(7)
    : (!/^[a-z][a-z0-9+.-]*:/i.test(raw) && /^[^\s\/]+\.[^\s\/]+(\/[^\s]*)?$/.test(raw))
    ? "https://" + raw
    : raw;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !url.hostname.includes(".") || /\s/.test(value)) return null;
    return url.href;
  } catch (_error) {
    return null;
  }
}

// Minimum answers per role (Sidney, 16 Nov): the Account Manager and Community
// Manager forms were shortened to about 6 or 7 answers; Video Editor keeps 10.
function minimumAnswersFor(body: JsonMap): number {
  return clean(body.role).toLowerCase() === "video-editor" ? 10 : 5;
}

function requiredEmail(body: JsonMap, key: string): string {
  const email = requiredText(body, key, 320).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AutomationError(400, `invalid_${key}`);
  }
  return email;
}

function requiredUuid(body: JsonMap, key: string): string {
  const value = requiredText(body, key, 64);
  if (!UUID.test(value)) throw new AutomationError(400, `invalid_${key}`);
  return value;
}

function normalizedAnswers(value: unknown, minimum = 10): Array<{ question: string; answer: string }> {
  if (!Array.isArray(value) || value.length < minimum || value.length > 20) {
    throw new AutomationError(400, "invalid_answers");
  }
  return value.map((entry) => {
    if (!isMap(entry)) throw new AutomationError(400, "invalid_answers");
    const question = clean(entry.question);
    const answer = clean(entry.answer);
    if (!question || !answer || question.length > 2_000 || answer.length > 8_000) {
      throw new AutomationError(400, "invalid_answers");
    }
    return { question, answer };
  });
}

function serviceClient(): SupabaseClient {
  const url = clean(Deno.env.get("SUPABASE_URL"));
  const key = clean(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  if (!url || !key) throw new AutomationError(503, "service_unavailable");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function safeRpcCode(error: unknown): string {
  const message = clean((error as { message?: unknown } | null)?.message).toLowerCase();
  const allowed = [
    "invalid_event", "invalid_source_contact", "invalid_applicant", "invalid_source_timestamp",
    "invalid_answers", "application_not_found", "application_closed", "state_conflict", "recipient_conflict",
    "invalid_booking", "booking_conflict", "invite_not_found", "claim_conflict",
    "send_already_authorized", "send_not_authorized", "feature_disabled", "invalid_result", "missing_provider_receipt",
    "invalid_failure_code", "invalid_provider_receipt", "wrong_role", "invalid_invite",
    "terminal_status", "invalid_worker",
  ];
  return allowed.find((code) => message.includes(code)) || "automation_unavailable";
}

async function rpc<T>(client: SupabaseClient, name: string, args: JsonMap): Promise<T> {
  const { data, error } = await client.rpc(name, args);
  if (error) throw new AutomationError(422, safeRpcCode(error));
  return data as T;
}

function firstRow(value: unknown): JsonMap | null {
  if (Array.isArray(value)) return isMap(value[0]) ? value[0] : null;
  return isMap(value) ? value : null;
}

function applicationEventSlugFor(body: JsonMap): string {
  const role = clean(body.role).toLowerCase();
  if (role === "video-editor") return APPLICATION_EVENT_SLUG_VIDEO_EDITOR;
  if (role === "community-manager") return APPLICATION_EVENT_SLUG_COMMUNITY_MANAGER;
  // Default preserves exact current behavior for the one role that existed
  // before video-editor was added, so an n8n workflow that never sends
  // `role` keeps capturing Account Manager (formerly Client Success & Content
  // Manager) applications.
  return APPLICATION_EVENT_SLUG;
}

function interviewEventSlugFor(body: JsonMap): string {
  const role = clean(body.role).toLowerCase();
  if (role === "video-editor") return INTERVIEW_EVENT_SLUG_VIDEO_EDITOR;
  if (role === "community-manager") return INTERVIEW_EVENT_SLUG_COMMUNITY_MANAGER;
  return INTERVIEW_EVENT_SLUG;
}

async function captureApplication(client: SupabaseClient, body: JsonMap): Promise<Response> {
  const rows = await rpc<unknown>(client, "hiring_capture_application_v1", {
    p_source_event_slug: applicationEventSlugFor(body),
    p_source_contact_id: requiredText(body, "sourceContactId", 512),
    p_source_submission_key: requiredText(body, "sourceSubmissionKey", 1_024),
    p_name: requiredText(body, "name", 512),
    p_email: requiredEmail(body, "email"),
    p_location: optionalText(body, "location", 2_000),
    p_when_can_start: optionalText(body, "whenCanStart", 2_000),
    p_answers: normalizedAnswers(body.answers, minimumAnswersFor(body)),
    p_video_url: optionalVideoUrl(body, "videoUrl"),
    p_iclosed_preview_url: optionalUrl(body, "previewUrl"),
    p_submitted_at: requiredTimestamp(body, "submittedAt"),
    p_source_updated_at: requiredTimestamp(body, "sourceUpdatedAt"),
  });
  const row = firstRow(rows);
  if (!row || !requiredText(row, "application_id", 64)) {
    throw new AutomationError(502, "automation_unavailable");
  }
  return json({
    ok: true,
    applicationId: clean(row.application_id),
    created: row.created === true,
    status: clean(row.application_status),
  });
}

async function claimInvite(client: SupabaseClient): Promise<Response> {
  const row = firstRow(await rpc<unknown>(client, "hiring_claim_next_invite_v1", {
    p_worker_id: DISPATCHER_WORKER_ID,
  }));
  if (!row) return json({ ok: true, job: null });
  const jobId = requiredText(row, "job_id", 64);
  const claimToken = requiredText(row, "claim_token", 64);
  if (!UUID.test(jobId) || !UUID.test(claimToken)) {
    throw new AutomationError(502, "automation_unavailable");
  }
  return json({
    ok: true,
    job: {
      id: jobId,
      claimToken,
    },
  });
}

async function authorizeInviteSend(client: SupabaseClient, body: JsonMap): Promise<Response> {
  const row = firstRow(await rpc<unknown>(client, "hiring_authorize_invite_send_v1", {
    p_job_id: requiredUuid(body, "jobId"),
    p_claim_token: requiredUuid(body, "claimToken"),
  }));
  if (!row) throw new AutomationError(502, "automation_unavailable");
  if (row.authorized !== true) return json({ ok: true, authorized: false, job: null });
  return json({
    ok: true,
    authorized: true,
    job: {
      applicationId: requiredText(row, "application_id", 64),
      recipient: requiredEmail(row, "recipient_email"),
      subject: requiredText(row, "subject", 512),
      body: requiredText(row, "body", 16_000),
      interviewEventUrl: requiredUrl(row, "interview_event_url"),
    },
  });
}

async function recordInvite(client: SupabaseClient, body: JsonMap): Promise<Response> {
  const result = requiredText(body, "result", 64).toLowerCase();
  if (!["sent", "failed", "delivery_uncertain"].includes(result)) {
    throw new AutomationError(400, "invalid_result");
  }
  const providerMessageId = optionalText(body, "providerMessageId", 1_024);
  const failureCode = optionalText(body, "failureCode", 128);
  if (failureCode && !FAILURE_CODES.has(failureCode)) {
    throw new AutomationError(400, "invalid_failureCode");
  }
  const row = firstRow(await rpc<unknown>(client, "hiring_record_invite_result_v1", {
    p_job_id: requiredUuid(body, "jobId"),
    p_claim_token: requiredUuid(body, "claimToken"),
    p_result: result,
    p_provider_message_id: providerMessageId,
    p_failure_code: failureCode,
  }));
  if (!row) throw new AutomationError(502, "automation_unavailable");
  return json({
    ok: true,
    applicationId: clean(row.application_id),
    jobState: clean(row.job_state),
    applicationStatus: clean(row.application_status),
  });
}

async function recordBooking(client: SupabaseClient, body: JsonMap): Promise<Response> {
  const booking = {
    p_source_event_slug: interviewEventSlugFor(body),
    p_source_contact_id: requiredText(body, "sourceContactId", 512),
    p_booking_id: requiredText(body, "bookingId", 512),
    p_booked_at: optionalTimestamp(body, "bookedAt"),
  };
  // With an email, v2 also finds website applications and invites sent by hand.
  const email = optionalText(body, "applicantEmail", 320);
  const row = firstRow(
    email
      ? await rpc<unknown>(client, "hiring_record_interview_booking_v2", { ...booking, p_applicant_email: email })
      : await rpc<unknown>(client, "hiring_record_interview_booking_v1", booking),
  );
  if (!row) throw new AutomationError(502, "automation_unavailable");
  return json({
    ok: true,
    applicationId: clean(row.application_id),
    status: clean(row.status),
    stateVersion: row.state_version,
  });
}

// Video Editor round-2 practical-test dispatch. Same claim/authorize/record
// shape as the interview-invite trio above, against the dedicated practical-
// test outbox and its own independent kill switch and worker identity.
async function claimPracticalTest(client: SupabaseClient): Promise<Response> {
  const row = firstRow(await rpc<unknown>(client, "hiring_claim_next_practical_test_v1", {
    p_worker_id: PRACTICAL_TEST_DISPATCHER_WORKER_ID,
  }));
  if (!row) return json({ ok: true, job: null });
  const jobId = requiredText(row, "job_id", 64);
  const claimToken = requiredText(row, "claim_token", 64);
  if (!UUID.test(jobId) || !UUID.test(claimToken)) {
    throw new AutomationError(502, "automation_unavailable");
  }
  return json({
    ok: true,
    job: {
      id: jobId,
      claimToken,
    },
  });
}

async function authorizePracticalTestSend(client: SupabaseClient, body: JsonMap): Promise<Response> {
  const row = firstRow(await rpc<unknown>(client, "hiring_authorize_practical_test_send_v1", {
    p_job_id: requiredUuid(body, "jobId"),
    p_claim_token: requiredUuid(body, "claimToken"),
  }));
  if (!row) throw new AutomationError(502, "automation_unavailable");
  if (row.authorized !== true) return json({ ok: true, authorized: false, job: null });
  return json({
    ok: true,
    authorized: true,
    job: {
      applicationId: requiredText(row, "application_id", 64),
      recipient: requiredEmail(row, "recipient_email"),
      subject: requiredText(row, "subject", 512),
      body: requiredText(row, "body", 16_000),
      rawFootageUrl: requiredUrl(row, "raw_footage_url"),
      referenceEditUrl: requiredUrl(row, "reference_edit_url"),
    },
  });
}

async function recordPracticalTest(client: SupabaseClient, body: JsonMap): Promise<Response> {
  const result = requiredText(body, "result", 64).toLowerCase();
  if (!["sent", "failed", "delivery_uncertain"].includes(result)) {
    throw new AutomationError(400, "invalid_result");
  }
  const providerMessageId = optionalText(body, "providerMessageId", 1_024);
  const failureCode = optionalText(body, "failureCode", 128);
  if (failureCode && !FAILURE_CODES.has(failureCode)) {
    throw new AutomationError(400, "invalid_failureCode");
  }
  const row = firstRow(await rpc<unknown>(client, "hiring_record_practical_test_result_v1", {
    p_job_id: requiredUuid(body, "jobId"),
    p_claim_token: requiredUuid(body, "claimToken"),
    p_result: result,
    p_provider_message_id: providerMessageId,
    p_failure_code: failureCode,
  }));
  if (!row) throw new AutomationError(502, "automation_unavailable");
  return json({
    ok: true,
    applicationId: clean(row.application_id),
    jobState: clean(row.job_state),
    applicationStatus: clean(row.application_status),
  });
}

Deno.serve(async (req) => {
  try {
    if (req.method !== "POST") return json({ ok: false, code: "method_not_allowed" }, 405);
    requireAutomationKey(req);
    const body = await bodyOf(req);
    const action = requiredText(body, "action", 64).toLowerCase();
    const client = serviceClient();
    if (action === "capture_application") return await captureApplication(client, body);
    if (action === "claim_invite") return await claimInvite(client);
    if (action === "authorize_invite_send") return await authorizeInviteSend(client, body);
    if (action === "record_invite") return await recordInvite(client, body);
    if (action === "record_booking") return await recordBooking(client, body);
    if (action === "claim_practical_test") return await claimPracticalTest(client);
    if (action === "authorize_practical_test_send") return await authorizePracticalTestSend(client, body);
    if (action === "record_practical_test") return await recordPracticalTest(client, body);
    throw new AutomationError(400, "unsupported_action");
  } catch (error) {
    if (error instanceof AutomationError) {
      return json({ ok: false, code: error.code }, error.status);
    }
    return json({ ok: false, code: "automation_unavailable" }, 503);
  }
});
