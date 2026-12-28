// Supabase Edge Function: crm-leads
//
// The Leads page (/leads, docs/features/CRM_LEADS.md). Staff-key gated like
// quiz-leads-list and hiring-applications: the role comes only from the
// secret that matches X-Syncview-Key; the actor header is attribution. The
// rows hold contact details, so this function is the only reader: the tables
// have no browser privileges at all.
//
// POST JSON { action }. Staff key (Leads access):
//   list    { filters? }                         -> { people: card[] }
//   get     { id }                               -> { person, source, events, enrolments }
//   update  { id, expected_version, patch, note? } -> { person } | 409 { current }
//   note    { id, note }                         -> { person }
//   today   {}                                   -> { due_people, calls_passed, calls_coming, calls_cancelled, sends_today }
//   find    { q } -> { people: [{ id, email, phone }] }   (search by email or phone; at most 20)
//   call_outcome { id, expected_version, outcome: showed|no_show } -> { person, enrolment? }
//   sequences {}                                 -> { sequences (with steps and people in it now), n8n (read-only n8n sequences) }
//   n8n_changes {}                               -> { changed: { key: time }, unread: [key] } (n8n sequences changed after they were copied)
//   report {}                                    -> { sources, rows, periods: { month, quarter: { from, rows } }, undated }
//   step_edit { step_id, fields }                -> { step } (a new draft version)
//   step_approve { step_id }                     -> { step }      (admin role only)
//   sequence_toggle { sequence_id, active }      -> { sequence }
//   enrol { person_id, sequence_id }             -> { enrolment }
//   enrolment { enrolment_id, op: pause|resume|skip|stop } -> { enrolment }
//   systems {}                                   -> { automations, sequences }
//   clients {}                                   -> { current, past, unlinked_won } (the Clients tab; leads_clients_v1)
//   hub {}                                       -> { hub } (the client timeline and lead paths at /crm; only for whom leads_hub_v1 names;
//                                                   it also reads new payments from Stripe and Commas when the kept ones are hours old)
// Server key only (the future n8n sender; never the browser):
//   due { dry_run?, limit? }                     -> { send[], held[], stopped[], completed[] }
//   log_send { enrolment_id, step_id, result: sent|failed|skipped, provider_id?, error? }
//   ingest  { event, person, match_only?, source?, occurred_at?, call_at?, channel?, actor?, detail?, idempotency_key }
//           -> { person_id, created, duplicate?, stage, stopped_enrolments }
//           (n8n logs a form, booking, send or reply; docs/features/CRM_LEADS.md "Ingest")
// Nothing here sends a message. Every change writes crm_events in the same
// transaction (crm_apply_change, crm_enrol, crm_enrolment_apply).
//
// Server key: X-Crm-Sender-Key equal to the CRM_SENDER_KEY secret (unset =
// no server access), or Authorization: Bearer <service role key>.
//
// Deploy: by the merge lane once its migration is applied
// (docs/ops/EF_AUTO_DEPLOY.md). verify_jwt = false (supabase/config.toml).

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.49.8";
import { authorizeStaffKey, matchingRoleForKey, staffAuthFailureStatus, timingSafeEqual } from "../_shared/staff-role-auth.ts";
import {
  altEmailPatch, altEmails, bookingVerdict, onboardingVerdict, returningVerdict, buildClients, cardOf, changeEvents, contactQuery, lastCancelled, effectivePatch, ingestPlan, isUuid, leadsAllowedAsync, LIST_MAX, mergeAltEmails, mergeForImport,
  normalizeEmail, normalizeHandle, normalizePhone, parseListFilters, validateIngest, validateNote, validatePatch,
  isTestPerson,
} from "../_shared/crm-leads-core.mjs";
import { managerRows } from "../_shared/roster-native.mjs";
import { buildHub, clientSpans, houseDay, hubAllowed } from "../_shared/crm-hub-core.mjs";
import { commasPayments, paymentRows, paymentsStale, stripePayments } from "../_shared/crm-payments-core.mjs";
import { adRows, ingestBodyFor, syncKey, SYNC_KEY_PREFIX, tabRows } from "../_shared/ads-leads-core.mjs";
import {
  ENROLMENT_ACTIONS, evaluateEnrolment, sendEventKind, validateSendLog, validateStepEdit,
} from "../_shared/crm-sequences-core.mjs";
import { N8N_AUTOMATIONS, sequenceSystemRows } from "../_shared/crm-automations.mjs";
import { buildReport } from "../_shared/crm-report-core.mjs";
import { changedSince, readChangedAt, workflowsFor } from "../_shared/crm-n8n-core.mjs";
import { ASK_AFTER_MS } from "../_shared/crm-call-marks.mjs";
import { withStaffPass } from "../_shared/staff-pass.ts";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "https://syncview.synchrosocial.com",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-syncview-key, x-syncview-actor, x-syncview-role",
  "Access-Control-Max-Age": "7200",   // the browser asks its permission question once, not before every read
  "Cache-Control": "no-store",
};
const PERSON_COLUMNS =
  "id,display_name,email,phone,instagram_handle,lead_type,niche,source_id,stage,owner,next_step,next_step_due,lost_reason,tags,timezone,call_at,source_ad,call_showed,call_outcome,cash_collected,deal_value,client_slug,contract_signed_at,first_paid_at,onboarding_sent_at,funnel,opted_out_at,state_version,created_at,updated_at";
const STEP_COLUMNS =
  "id,sequence_id,step_key,position,day_offset,hour_offset,send_hour,channel,audience,subject,template,version,is_current,approval_state,approved_by,approved_at,edited_by,created_at";
const SEQ_COLUMNS = "id,key,name,description,lead_type,stay_stages,active,toggled_by,updated_at";
const ENROL_COLUMNS =
  "id,person_id,sequence_id,status,paused,trigger_stage,sent_step_keys,skipped_step_keys,stop_reason,enrolled_by,enrolled_at,updated_at";
const SERVER_ACTIONS = ["due", "log_send", "ingest", "booking_check", "onboarding_check", "returning_check"];
const STOP_KINDS = ["reply", "booked", "opted_out"];

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}
function today(): string {
  return new Date().toISOString().slice(0, 10);
}

async function readPerson(db: SupabaseClient, id: string) {
  const { data, error } = await db.from("crm_people").select(PERSON_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error("read_failed");
  return data;
}

async function apply(db: SupabaseClient, id: string, expected: number, patch: Record<string, unknown>, actor: string, events: unknown[]) {
  const { data, error } = await db.rpc("crm_apply_change", {
    p_id: id, p_expected_version: expected, p_patch: patch, p_actor: actor, p_events: events,
  });
  if (error) {
    // Two people linking the same client at once: the unique index refuses the second.
    if ((error as { code?: string }).code === "23505" && "client_slug" in patch) throw new Error("client_already_linked");
    throw new Error("write_failed");
  }
  return Array.isArray(data) && data.length ? data[0] : null;
}

/** How long after a failed try the same words from the same person are taken as that one again. */
const NOTE_RETRY_MS = 60 * 60000;

function errCode(e: unknown): string {
  return e instanceof Error && /^(read|write)_failed$/.test(e.message) ? e.message : "server_error";
}
function must<T>(r: { data: T; error: unknown }): T {
  if (r.error) throw new Error("read_failed");
  return r.data;
}

/** The sender's key: the CRM_SENDER_KEY secret, or a service-role key. n8n's
 *  Supabase credential may hold the newer secret key, which never equals the
 *  legacy SUPABASE_SERVICE_ROLE_KEY, so a non-matching bearer is checked by
 *  asking the database (b4_service_role_probe, executable by service_role only),
 *  as _shared/b4-write.ts does. */
async function serverKeyOk(req: Request): Promise<boolean> {
  const sender = (Deno.env.get("CRM_SENDER_KEY") || "").trim();
  const given = (req.headers.get("x-crm-sender-key") || "").trim();
  if (sender.length >= 24 && given && timingSafeEqual(given, sender)) return true;
  const service = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
  const bearer = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!bearer) return false;
  if (service && timingSafeEqual(bearer, service)) return true;
  const url = (Deno.env.get("SUPABASE_URL") || "").trim();
  if (!url) return false;
  try {
    const r = await fetch(`${url}/rest/v1/rpc/b4_service_role_probe`, {
      method: "POST",
      headers: { authorization: `Bearer ${bearer}`, apikey: bearer, "content-type": "application/json" },
      body: "{}",
    });
    if (!r.ok) return false;
    return (await r.json()) === true;
  } catch (_e) {
    return false;
  }
}

async function enrolmentRpc(db: SupabaseClient, id: string, patch: Record<string, unknown>, actor: string, event: unknown, requireActive: boolean) {
  const { data, error } = await db.rpc("crm_enrolment_apply", {
    p_id: id, p_patch: patch, p_actor: actor, p_event: event, p_require_active: requireActive,
  });
  if (error) throw new Error("write_failed");
  return Array.isArray(data) && data.length ? data[0] : null;
}
async function enrolRpc(db: SupabaseClient, personId: string, sequenceId: string, actor: string) {
  const { data, error } = await db.rpc("crm_enrol", { p_person: personId, p_sequence: sequenceId, p_actor: actor });
  if (error) throw new Error("write_failed");
  return Array.isArray(data) && data.length ? data[0] : null;
}

/** Everything the rules need for a set of active enrolments. */
async function loadEngine(db: SupabaseClient) {
  const [enrolments, sequences, steps] = (await Promise.all([
    db.from("crm_enrolments").select(ENROL_COLUMNS).eq("status", "active").limit(2000),
    db.from("crm_sequences").select(SEQ_COLUMNS),
    db.from("crm_sequence_steps").select(STEP_COLUMNS).eq("is_current", true),
  ])).map((x) => must(x as { data: any; error: unknown }) || []);
  const ids = Array.from(new Set(enrolments.map((e: any) => e.person_id)));
  const people: any[] = [];
  const events: any[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    const [who, what] = await Promise.all([
      db.from("crm_people").select(PERSON_COLUMNS).in("id", chunk),
      db.from("crm_events").select("person_id,kind,detail,occurred_at").in("person_id", chunk).in("kind", STOP_KINDS),
    ]);
    people.push(...(must(who) || []));
    events.push(...(must(what) || []));
  }
  return { enrolments, sequences, steps, people, events };
}
function evaluateAll(eng: any, now: number) {
  const seqById = new Map(eng.sequences.map((s: any) => [s.id, s]));
  const personById = new Map(eng.people.map((p: any) => [p.id, p]));
  return eng.enrolments.map((en: any) => {
    const person: any = personById.get(en.person_id);
    const sequence: any = seqById.get(en.sequence_id);
    const r = evaluateEnrolment({
      sequence, steps: eng.steps, enrolment: en, person,
      events: eng.events.filter((e: any) => e.person_id === en.person_id), now,
    });
    return { enrolment: en, person, sequence, r };
  });
}

async function due(db: SupabaseClient, body: Record<string, unknown>) {
  const dryRun = body.dry_run !== false;   // a dry run unless the sender says false
  const limit = Math.min(Math.max(Number(body.limit) || 100, 1), 500);
  const now = Date.now();
  const rows = evaluateAll(await loadEngine(db), now);
  const send: unknown[] = [];
  const held: unknown[] = [];
  const stopped: unknown[] = [];
  const completed: unknown[] = [];
  for (const { enrolment, person, sequence, r } of rows) {
    const ref = { enrolment_id: enrolment.id, person_id: enrolment.person_id, sequence: sequence ? sequence.key : null };
    if (r.state === "send" && send.length < limit) {
      send.push(Object.assign(ref, {
        step_id: r.step.id, step_key: r.step.step_key, step_version: r.step.version, channel: r.channel, to: r.to,
        subject: r.subject, body: r.body, needs: r.needs, due_at: r.due_at, timezone: r.timezone,
        display_name: person ? person.display_name : "",
      }));
    } else if (r.state === "hold") {
      held.push(Object.assign(ref, { step_key: r.step.step_key, reason: r.reason, due_at: r.due_at }));
    } else if (r.state === "stop") {
      stopped.push(Object.assign(ref, { reason: r.reason }));
      if (!dryRun) await enrolmentRpc(db, enrolment.id, { status: "stopped", stop_reason: r.reason }, "sequence rules", { kind: "enrolment_stopped", channel: "system", detail: { reason: r.reason } }, true);
    } else if (r.state === "complete") {
      completed.push(ref);
      if (!dryRun) await enrolmentRpc(db, enrolment.id, { status: "completed" }, "sequence rules", { kind: "enrolment_completed", channel: "system", detail: {} }, true);
    }
  }
  return json({ ok: true, dry_run: dryRun, now: new Date(now).toISOString(), send, held, stopped, completed });
}

async function logSend(db: SupabaseClient, body: Record<string, unknown>) {
  const enrolmentId = String(body.enrolment_id || "");
  const stepId = String(body.step_id || "");
  if (!isUuid(enrolmentId) || !isUuid(stepId)) return json({ ok: false, error: "bad_id" }, 400);
  const v = validateSendLog(body);
  if (!v.ok) return json({ ok: false, error: v.error }, 400);
  const step = must(await db.from("crm_sequence_steps").select(STEP_COLUMNS).eq("id", stepId).maybeSingle());
  if (!step) return json({ ok: false, error: "step_not_found" }, 404);
  const patch: Record<string, unknown> = v.result === "sent" ? { add_sent: step.step_key } : {};
  const event = { kind: sendEventKind(v.result), channel: step.channel, step_id: step.id, detail: Object.assign({ step_key: step.step_key, version: step.version }, v.detail) };
  const row = await enrolmentRpc(db, enrolmentId, patch, "n8n sender", event, false);
  if (!row) return json({ ok: false, error: "enrolment_not_found" }, 404);
  return json({ ok: true, enrolment: row });
}

/** Finds a person by normalised email, then phone, then handle. */
async function findPerson(db: SupabaseClient, p: Record<string, any>) {
  const keys: [string, string | null][] = [
    ["email_norm", normalizeEmail(p.email)], ["phone_norm", normalizePhone(p.phone)], ["handle_norm", normalizeHandle(p.instagram_handle)],
  ];
  const found: Record<string, any> = {};
  let first: any = null;
  for (const [col, val] of keys) {
    if (!val) continue;
    let row = must(await db.from("crm_people").select(PERSON_COLUMNS).eq(col, val).maybeSingle());
    if (!row && col === "email_norm") {   // another spelling this person used before
      const alt = must(await db.from("crm_people").select(PERSON_COLUMNS).contains("external_ids", { alt_emails: [val] }).limit(1));
      row = alt && alt.length ? alt[0] : null;
    }
    found[col] = row ? row.id : null;
    if (row && !first) first = row;
  }
  return { person: first, owners: found };
}

/* Booking Recovery Dispatch's "did they already book?" (see bookingVerdict). Read
   only. A read error throws, so the dispatcher's request fails and it sends
   nothing (its node stops the run): never "not found" on an error. */
async function bookingCheck(db: SupabaseClient, body: Record<string, unknown>) {
  const email = typeof body.email === "string" ? body.email.trim() : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  if (!normalizeEmail(email) && !normalizePhone(phone)) return json({ ok: true, found: false });
  // Wider than findPerson on purpose: a miss here means a message goes out to
  // someone who booked. Every alt-email owner, and phones matched on their last
  // 9 digits (the dispatcher pairs on the same), so "+1 ..." finds "555...".
  const found = await findPerson(db, { email, phone });
  const ids = new Set(Object.values(found.owners).filter(Boolean) as string[]);
  const emailNorm = normalizeEmail(email);
  if (emailNorm) {
    const alts = must(await db.from("crm_people").select("id").contains("external_ids", { alt_emails: [emailNorm] }).limit(50)) || [];
    for (const r of alts as any[]) ids.add(r.id);
  }
  const phoneNorm = normalizePhone(phone);
  if (phoneNorm && phoneNorm.length >= 9) {
    const tail = must(await db.from("crm_people").select("id").like("phone_norm", "%" + phoneNorm.slice(-9)).limit(50)) || [];
    for (const r of tail as any[]) ids.add(r.id);
  }
  const idList = Array.from(ids);
  const people = idList.length ? (must(await db.from("crm_people").select(PERSON_COLUMNS).in("id", idList)) || []) as any[] : [];
  const booked = idList.length ? (must(await db.from("crm_events").select("person_id").in("person_id", idList).eq("kind", "booked")) || []) as any[] : [];
  const verdict = bookingVerdict({ email, phone, people, bookedIds: booked.map((e) => e.person_id) });
  return json(Object.assign({ ok: true }, verdict));
}

/* The contract and payment workflows' "what is already true?" (see onboardingVerdict).
   Read only. The email decides who it is; the phone only when the email finds nobody.
   A read error throws (500): the workflows then go on with HubSpot's answer alone. */
async function onboardingCheck(db: SupabaseClient, body: Record<string, unknown>) {
  const email = typeof body.email === "string" ? body.email.trim() : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  if (!normalizeEmail(email) && !normalizePhone(phone)) return json({ ok: true, found: false });
  const found = await findPerson(db, { email, phone });
  const first = (found.owners.email_norm || found.owners.phone_norm) as string | null;
  const ids = new Set<string>(Object.values(found.owners).filter(Boolean) as string[]);
  const emailNorm = normalizeEmail(email);
  if (emailNorm) {
    const alts = must(await db.from("crm_people").select("id").contains("external_ids", { alt_emails: [emailNorm] }).limit(50)) || [];
    for (const r of alts as any[]) ids.add(r.id);
  }
  const idList = Array.from(ids);
  const rows = idList.length ? (must(await db.from("crm_people").select(PERSON_COLUMNS).in("id", idList)) || []) as any[] : [];
  rows.sort((a, b) => (a.id === first ? -1 : b.id === first ? 1 : 0));
  const ai = idList.length ? (must(await db.from("crm_events").select("person_id").in("person_id", idList).eq("kind", "booked").eq("detail->>calendar", "ai-intro-call")) || []) as any[] : [];
  const factsTrusted = !emailNorm || !!found.owners.email_norm;
  const verdict = onboardingVerdict({ people: rows, aiIds: ai.map((e) => e.person_id), factsTrusted });
  return json(Object.assign({ ok: true }, verdict));
}

/* The booking workflows' "has this caller been here before?" (see returningVerdict).
   Read only. The email and its alt-email owners; the phone (last 9 digits) only
   when the email finds nobody. A read error throws (500): the workflows then go on with
   HubSpot's answer alone. */
async function returningCheck(db: SupabaseClient, body: Record<string, unknown>) {
  const email = typeof body.email === "string" ? body.email.trim() : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  if (!normalizeEmail(email) && !normalizePhone(phone)) return json({ ok: true, found: false, returning: false });
  const found = await findPerson(db, { email, phone });
  const ids = new Set<string>();
  const emailNorm = normalizeEmail(email);
  if (found.owners.email_norm) ids.add(found.owners.email_norm as string);
  if (emailNorm) {
    const alts = must(await db.from("crm_people").select("id").contains("external_ids", { alt_emails: [emailNorm] }).limit(50)) || [];
    for (const r of alts as any[]) ids.add(r.id);
  }
  // The phone counts only when the email finds nobody: a shared or family number
  // must not make a new caller "returning".
  const phoneNorm = normalizePhone(phone);
  if (!ids.size && phoneNorm && phoneNorm.length >= 9) {
    if (found.owners.phone_norm) ids.add(found.owners.phone_norm as string);
    const tail = must(await db.from("crm_people").select("id").like("phone_norm", "%" + phoneNorm.slice(-9)).limit(50)) || [];
    for (const r of tail as any[]) ids.add(r.id);
  }
  const idList = Array.from(ids);
  const people = idList.length ? (must(await db.from("crm_people").select(PERSON_COLUMNS + ",external_ids").in("id", idList)) || []) as any[] : [];
  const booked = idList.length ? (must(await db.from("crm_events").select("occurred_at").in("person_id", idList).eq("kind", "booked")) || []) as any[] : [];
  const verdict = returningVerdict({ people, bookedAt: booked.map((e) => e.occurred_at) });
  return json(Object.assign({ ok: true }, verdict));
}

async function readExternalIds(db: SupabaseClient, id: string): Promise<Record<string, unknown>> {
  const row = must(await db.from("crm_people").select("external_ids").eq("id", id).maybeSingle());
  return (row && row.external_ids) || {};
}

async function sourceId(db: SupabaseClient, src: { name: string; kind: string } | null): Promise<string | null> {
  if (!src) return null;
  const read = async () => must(await db.from("crm_sources").select("id").eq("name", src.name).maybeSingle());
  const have = await read();
  if (have) return String(have.id);
  const { data, error } = await db.from("crm_sources").insert({ name: src.name, kind: src.kind }).select("id");
  if (!error && data && data.length) return String(data[0].id);
  const again = await read();   // a parallel ingest created it first
  if (again) return String(again.id);
  throw new Error("write_failed");
}

/** n8n logs one fact about a lead. Deduped on idempotency_key: the key is
 *  checked after reading the person's state_version, and the event is written
 *  by crm_apply_change on that version, so a parallel retry loses the
 *  compare-and-swap, re-reads and finds the key. Never logs contact details. */
async function ingest(db: SupabaseClient, body: Record<string, unknown>) {
  const v = validateIngest(body) as any;
  if (!v.ok) return json({ ok: false, error: v.error }, 400);
  if (v.matchOnly) {
    const pre = await findPerson(db, v.person);
    if (!pre.person) return json({ ok: true, matched: false });
  }
  const srcId = await sourceId(db, v.source);
  let created = false;
  for (let attempt = 0; attempt < 4; attempt++) {
    const found = await findPerson(db, v.person);
    const owners = found.owners;
    let person = found.person;
    if (!person) {
      const row: Record<string, unknown> = {
        display_name: v.person.display_name, email: v.person.email, phone: v.person.phone,
        instagram_handle: v.person.instagram_handle, timezone: v.person.timezone, lead_type: "ad_lead",
        source_id: srcId, tags: v.isTest ? ["test"] : [],
      };
      const { data, error } = await db.from("crm_people").insert(row).select(PERSON_COLUMNS);
      if (error || !data || !data.length) continue;   // lost a race on a unique key: look again
      person = data[0];
      created = true;
    } else {
      // Fill blanks only, and never with a value another person already holds.
      const fill: Record<string, unknown> = Object.assign({} as Record<string, unknown>, mergeForImport(person, { display_name: v.person.display_name, email: v.person.email, phone: v.person.phone, instagram_handle: v.person.instagram_handle, tags: [] }));
      delete fill.tags;
      if (fill.email && owners.email_norm && owners.email_norm !== person.id) delete fill.email;
      if (fill.phone && owners.phone_norm && owners.phone_norm !== person.id) delete fill.phone;
      if (fill.instagram_handle && owners.handle_norm && owners.handle_norm !== person.id) delete fill.instagram_handle;
      if (!person.source_id && srcId) fill.source_id = srcId;
      if (v.person.email) {
        const ext = await readExternalIds(db, person.id);
        const alt = altEmailPatch(person, ext, v.person.email, owners.email_norm);
        if (alt) fill.external_ids = alt;
      }
      if (Object.keys(fill).length) {
        // Contact fill, compare-and-swap like scripts/crm-import.js; crm_apply_change
        // does not take contact columns. The ingest row below goes through it.
        const { data, error } = await db.from("crm_people")
          .update(Object.assign(fill, { state_version: person.state_version + 1, updated_at: new Date().toISOString() }))
          .eq("id", person.id).eq("state_version", person.state_version).select(PERSON_COLUMNS);
        if (error || !data || !data.length) continue;
        person = data[0];
      }
    }
    const dup = must(await db.from("crm_events").select("id").eq("person_id", person.id).eq("detail->>idempotency_key", v.key).limit(1));
    if (dup && dup.length) return json({ ok: true, duplicate: true, person_id: person.id, created: false, stage: person.stage, stopped_enrolments: 0 });
    const plan = ingestPlan(person, v);
    const events = created && person.state_version === 1
      ? [{ kind: "created", channel: "system", detail: { via: "ingest", event: v.event, source: v.source ? v.source.name : null } }, ...plan.events]
      : plan.events;
    const after = await apply(db, person.id, person.state_version, plan.patch, v.actor, events);
    if (!after) continue;
    let stopped = 0;
    if (plan.stopEnrolments) {
      const active = must(await db.from("crm_enrolments").select("id").eq("person_id", person.id).eq("status", "active")) || [];
      for (const en of active as any[]) {
        const r = await enrolmentRpc(db, en.id, { status: "stopped", stop_reason: "replied" }, "sequence rules", { kind: "enrolment_stopped", channel: "system", detail: { reason: "replied" } }, true);
        if (r) stopped++;
      }
    }
    console.log(JSON.stringify({ fn: "crm-leads", action: "ingest", event: v.event, created, stage_changed: "stage" in plan.patch, stopped }));
    return json({ ok: true, person_id: person.id, created, stage: after.stage, stopped_enrolments: stopped, test: v.isTest });
  }
  return json({ ok: false, error: "conflict" }, 409);
}

async function todayView(db: SupabaseClient) {
  const t = today();
  // Not during the call: robot-crm-calls marks it by itself once its recording is in; Today asks about the rest.
  const askFrom = new Date(Date.now() - ASK_AFTER_MS).toISOString();
  // Asked side by side: one after the other these were eight trips to the database.
  const engine = loadEngine(db);
  engine.catch(() => {});   // a failure is thrown where it is awaited below
  const [dueRead, callsRead, comingRead, cancelledRead] = await Promise.all([
    db.from("crm_people").select(PERSON_COLUMNS).not("tags", "cs", "{not-a-lead}").lte("next_step_due", t).not("stage", "in", "(won,lost)")
    .order("next_step_due", { ascending: true }).limit(LIST_MAX),
    db.from("crm_people").select(PERSON_COLUMNS).not("tags", "cs", "{not-a-lead}").eq("stage", "call1_booked").lt("call_at", askFrom)
    .order("call_at", { ascending: true }).limit(200),
    // Calls still to come or on now (90 minutes from the start, then they are asked about), and first calls that were cancelled with no new time (and no follow-up date yet).
    db.from("crm_people").select(PERSON_COLUMNS).not("tags", "cs", "{not-a-lead}").neq("stage", "won").gte("call_at", askFrom)
    .order("call_at", { ascending: true }).limit(50),
    db.from("crm_people").select(PERSON_COLUMNS).not("tags", "cs", "{not-a-lead}").eq("stage", "call1_booked").is("call_at", null).is("next_step_due", null)
    .order("updated_at", { ascending: false }).limit(200),
  ]);
  const duePeople = must(dueRead) || [], calls = must(callsRead) || [], coming = must(comingRead) || [], cancelled = must(cancelledRead) || [];
  const cancelEvents: any[] = [];
  for (let i = 0; i < cancelled.length; i += 100) {
    cancelEvents.push(...(must(await db.from("crm_events").select("person_id,occurred_at,detail").eq("kind", "call").eq("detail->>event", "cancelled")
      .in("person_id", cancelled.slice(i, i + 100).map((r: any) => r.id)).limit(1000)) || []));
  }
  const cancelledAt = lastCancelled(cancelEvents) as Record<string, string>;
  const now = Date.now();
  const horizon = now + 86400000;
  const sends = evaluateAll(await engine, now)
    .filter(({ person }: any) => !(person && Array.isArray(person.tags) && person.tags.includes("not-a-lead")))
    .filter(({ r }: any) => (r.state === "send" || r.state === "hold" || r.state === "wait") && r.due_at && Date.parse(r.due_at) <= horizon)
    .map(({ enrolment, person, sequence, r }: any) => ({
      enrolment_id: enrolment.id, person_id: enrolment.person_id, display_name: person ? person.display_name : "",
      sequence: sequence ? sequence.name : "", step_key: r.step.step_key, channel: r.step.channel, due_at: r.due_at,
      state: r.state, reason: r.reason || "",
    }))
    .sort((a: any, b: any) => a.due_at.localeCompare(b.due_at));
  return json({
    ok: true,
    due_people: duePeople.map((r: any) => cardOf(r, t)),
    calls_passed: calls.map((r: any) => cardOf(r, t)),
    calls_coming: coming.map((r: any) => cardOf(r, t)),
    calls_cancelled: cancelled.map((r: any) => Object.assign(cardOf(r, t), { cancelled_at: cancelledAt[r.id] || null })),
    sends_today: sends,
  });
}

/** Our sequences, their current steps and how many people are in each. */
async function sequenceRows(db: SupabaseClient) {
  const [sequences, steps, active] = (await Promise.all([
    db.from("crm_sequences").select(SEQ_COLUMNS).order("created_at", { ascending: true }),
    db.from("crm_sequence_steps").select(STEP_COLUMNS).eq("is_current", true),
    db.from("crm_enrolments").select("sequence_id").eq("status", "active").limit(5000),
  ])).map((x) => must(x as { data: any; error: unknown }) || []);
  const counts: Record<string, number> = {};
  for (const e of active as any[]) counts[e.sequence_id] = (counts[e.sequence_id] || 0) + 1;
  return { sequences, steps, counts };
}

async function sequencesView(db: SupabaseClient) {
  const n8nRead = n8nSequences(db);   // never throws
  const { sequences, steps, counts } = await sequenceRows(db);
  return json({
    ok: true,
    sequences: (sequences as any[]).map((s) => Object.assign({}, s, {
      people_now: counts[s.id] || 0,
      steps: (steps as any[]).filter((st) => st.sequence_id === s.id).sort((a, b) => a.position - b.position || a.step_key.localeCompare(b.step_key)),
    })),
    n8n: await n8nRead,
  });
}

/* The n8n automations that message a lead, as read-only sequences with
   their exact wording (crm_n8n_sequences, a snapshot read from n8n). A
   missing table or a failed read gives an empty list, never an error. */
async function n8nSequences(db: SupabaseClient) {
  try {
    const { data, error } = await db.from("crm_n8n_sequences")
      .select("key,name,description,audience,stops_when,workflow_name,position,active,messages,synced_at")
      .order("position", { ascending: true });
    if (error || !Array.isArray(data)) return [];
    return data;
  } catch (_e) {
    return [];
  }
}

/* Did n8n change an automation after we copied its wording? Asked apart from
   `sequences`, so a slow n8n never holds the page up. Only reads n8n (GET),
   with the key the quota watchdog already uses, at most every ten minutes. */
let n8nChangedAt: { at: number; times: Record<string, string> } = { at: 0, times: {} };
async function n8nChangesView(db: SupabaseClient) {
  const rows = must(await db.from("crm_n8n_sequences").select("key,synced_at")) || [];
  const key = (Deno.env.get("N8N_API_KEY") || "").trim();
  if (key && Date.now() - n8nChangedAt.at > 600000) {
    const base = (Deno.env.get("N8N_BASE_URL") || "https://synchrosocial.app.n8n.cloud").trim().replace(/\/+$/, "");
    const ids = Array.from(new Set((rows as any[]).flatMap((r) => workflowsFor(r.key))));
    const times = await readChangedAt(ids, { base, key }) as Record<string, string>;
    if (Object.keys(times).length) n8nChangedAt = { at: Date.now(), times };
  }
  return json({ ok: true, ...changedSince(rows, n8nChangedAt.times) });
}

async function systemsView(db: SupabaseClient) {
  const { sequences, steps, counts } = await sequenceRows(db);
  return json({ ok: true, automations: N8N_AUTOMATIONS, sequences: sequenceSystemRows(sequences, steps, counts) });
}

async function stepEdit(db: SupabaseClient, body: Record<string, unknown>, actor: string) {
  const stepId = String(body.step_id || "");
  if (!isUuid(stepId)) return json({ ok: false, error: "bad_id" }, 400);
  const step = must(await db.from("crm_sequence_steps").select(STEP_COLUMNS).eq("id", stepId).maybeSingle());
  if (!step) return json({ ok: false, error: "not_found" }, 404);
  const v = validateStepEdit(body.fields, step.channel);
  if (!v.ok) return json({ ok: false, error: v.error }, 400);
  const { data, error } = await db.rpc("crm_step_new_version", { p_step_id: stepId, p_fields: v.fields, p_actor: actor });
  if (error) throw new Error("write_failed");
  const row = Array.isArray(data) && data.length ? data[0] : null;
  if (!row) {
    const current = must(await db.from("crm_sequence_steps").select(STEP_COLUMNS).eq("sequence_id", step.sequence_id).eq("step_key", step.step_key).eq("is_current", true).maybeSingle());
    return json({ ok: false, error: "conflict", current }, 409);
  }
  return json({ ok: true, step: row });
}

async function stepApprove(db: SupabaseClient, body: Record<string, unknown>, actor: string) {
  const stepId = String(body.step_id || "");
  if (!isUuid(stepId)) return json({ ok: false, error: "bad_id" }, 400);
  const { data, error } = await db.from("crm_sequence_steps")
    .update({ approval_state: "approved", approved_by: actor || null, approved_at: new Date().toISOString() })
    .eq("id", stepId).eq("is_current", true).eq("approval_state", "draft").select(STEP_COLUMNS);
  if (error) throw new Error("write_failed");
  if (!data || !data.length) {
    const row = must(await db.from("crm_sequence_steps").select(STEP_COLUMNS).eq("id", stepId).maybeSingle());
    if (!row) return json({ ok: false, error: "not_found" }, 404);
    if (row.approval_state === "approved" && row.is_current) return json({ ok: true, step: row, unchanged: true });
    return json({ ok: false, error: "conflict", current: row }, 409);
  }
  return json({ ok: true, step: data[0] });
}

async function sequenceToggle(db: SupabaseClient, body: Record<string, unknown>, actor: string) {
  const id = String(body.sequence_id || "");
  if (!isUuid(id)) return json({ ok: false, error: "bad_id" }, 400);
  if (typeof body.active !== "boolean") return json({ ok: false, error: "bad_active" }, 400);
  const { data, error } = await db.from("crm_sequences").update({ active: body.active, toggled_by: actor || null, updated_at: new Date().toISOString() })
    .eq("id", id).select(SEQ_COLUMNS);
  if (error) throw new Error("write_failed");
  if (!data || !data.length) return json({ ok: false, error: "not_found" }, 404);
  return json({ ok: true, sequence: data[0] });
}

async function enrol(db: SupabaseClient, body: Record<string, unknown>, actor: string) {
  const personId = String(body.person_id || "");
  const sequenceId = String(body.sequence_id || "");
  if (!isUuid(personId) || !isUuid(sequenceId)) return json({ ok: false, error: "bad_id" }, 400);
  const row = await enrolRpc(db, personId, sequenceId, actor);
  if (!row) return json({ ok: false, error: "already_enrolled_or_missing" }, 409);
  return json({ ok: true, enrolment: row });
}

async function enrolmentOp(db: SupabaseClient, body: Record<string, unknown>, actor: string) {
  const id = String(body.enrolment_id || "");
  const op = String(body.op || "");
  if (!isUuid(id)) return json({ ok: false, error: "bad_id" }, 400);
  if (!ENROLMENT_ACTIONS.includes(op)) return json({ ok: false, error: "bad_op" }, 400);
  let patch: Record<string, unknown> = {};
  let event: Record<string, unknown> = {};
  if (op === "pause") { patch = { paused: true }; event = { kind: "enrolment_paused", channel: "system", detail: {} }; }
  if (op === "resume") { patch = { paused: false }; event = { kind: "enrolment_resumed", channel: "system", detail: {} }; }
  if (op === "stop") { patch = { status: "stopped", stop_reason: "stopped_by_staff" }; event = { kind: "enrolment_stopped", channel: "system", detail: { reason: "stopped_by_staff" } }; }
  if (op === "skip") {
    const stepKey = String(body.step_key || "");
    if (!/^[a-z0-9_]{1,60}$/.test(stepKey)) return json({ ok: false, error: "bad_step_key" }, 400);
    patch = { add_skipped: stepKey };
    event = { kind: "step_skipped", channel: "system", detail: { step_key: stepKey } };
  }
  const row = await enrolmentRpc(db, id, patch, actor, event, true);
  if (!row) return json({ ok: false, error: "not_active" }, 409);
  return json({ ok: true, enrolment: row });
}

/** Showed / No-show on a call whose slot has passed: one stage change with a
 *  call_outcome event; a no-show is also enrolled in the No-show sequence
 *  (enrolment only: the sequence sends nothing while it is off or a draft). */
async function callOutcome(db: SupabaseClient, id: string, body: Record<string, unknown>, actor: string) {
  const outcome = String(body.outcome || "");
  if (outcome !== "showed" && outcome !== "no_show") return json({ ok: false, error: "bad_outcome" }, 400);
  const expected = Number(body.expected_version);
  if (!Number.isInteger(expected) || expected < 1) return json({ ok: false, error: "bad_expected_version" }, 400);
  const before = await readPerson(db, id);
  if (!before) return json({ ok: false, error: "not_found" }, 404);
  if (before.state_version !== expected) return json({ ok: false, error: "conflict", current: before }, 409);
  const stage = outcome === "showed" ? "call1_done" : "no_show";
  const events = [{ kind: "call_outcome", channel: "call", detail: { outcome, call_at: before.call_at || null } },
    ...changeEvents(before, effectivePatch(before, { stage }), "")];
  // The answer is kept on the person too, so an earlier opposite one can't stay on screen.
  const after = await apply(db, id, expected, { stage, call_showed: outcome === "showed" }, actor, events);
  if (!after) {
    const current = await readPerson(db, id);
    return current ? json({ ok: false, error: "conflict", current }, 409) : json({ ok: false, error: "not_found" }, 404);
  }
  let enrolment = null;
  if (outcome === "no_show") {
    const seq = must(await db.from("crm_sequences").select("id").eq("key", "no_show").maybeSingle());
    if (seq) enrolment = await enrolRpc(db, id, seq.id, actor);
  }
  return json({ ok: true, person: after, enrolment });
}

/* Report: one row per source with how many people came in, filled in the
   form (an ad lead, or a form event from n8n), booked a call, showed up and
   signed: for all time, this month and the last three (crm-report-core.mjs). */
async function reportView(db: SupabaseClient) {
  const people: any[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    const page = must(await db.from("crm_people").select("id,display_name,client_slug,source_id,lead_type,stage,call_at,call_showed,tags,email,created_at").not("tags", "cs", "{not-a-lead}").order("id").range(from, from + 999)) || [];
    people.push(...page.filter((p: any) => !isTestPerson(p)));   // our own test people are not leads
    if (page.length < 1000) break;
  }
  const events: any[] = [];
  for (let from = 0; from < 100000; from += 1000) {
    const page = must(await db.from("crm_events").select("person_id,kind,detail").in("kind", ["stage_changed", "booked", "call_outcome", "imported"])
      .order("id").range(from, from + 999)) || [];
    events.push(...(page as any[]));
    if (page.length < 1000) break;
  }
  let values: Record<string, number> = {};
  try {
    const { data, error } = await db.from("crm_people").select("id,deal_value").not("tags", "cs", "{not-a-lead}").not("deal_value", "is", null).limit(5000);
    if (!error) for (const r of (data || []) as any[]) values[r.id] = Number(r.deal_value) || 0;
  } catch { values = {}; }
  const facts = new Map<string, any>();
  for (let from = 0; from < 20000; from += 1000) {
    const page = must(await db.from("crm_hub_facts").select("key,data").eq("kind", "lead").order("key").range(from, from + 999)) || [];
    for (const f of page as any[]) facts.set(f.key, f.data || {});
    if (page.length < 1000) break;
  }
  const sources = must(await db.from("crm_sources").select("id,name,kind").limit(500)) || [];
  return json({ ok: true, sources, ...buildReport({ people, events, values, facts, today: houseDay(Date.now()) }) });
}

/* Possible duplicates: people with the same name once case, accents and
   punctuation are ignored. Email, phone and handle are already unique. */
function nameKey(v: unknown) {
  return String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
async function duplicatesView(db: SupabaseClient) {
  const people: any[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    const page = must(await db.from("crm_people").select(PERSON_COLUMNS).not("tags", "cs", "{not-a-lead}").order("created_at").range(from, from + 999)) || [];
    people.push(...page.filter((p: any) => !isTestPerson(p)));
    if (page.length < 1000) break;
  }
  const groups = new Map<string, any[]>();
  for (const p of people) {
    const k = nameKey(p.display_name);
    if (k.length < 4 || !k.includes(" ")) continue;   // a first name alone is not enough to call two people the same
    const g = groups.get(k) || [];
    g.push(p);
    groups.set(k, g);
  }
  const t = today();
  const out = Array.from(groups.values()).filter((g) => g.length > 1).map((g) => g.map((r) => cardOf(r, t)));
  return json({ ok: true, groups: out });
}

async function mergePeople(db: SupabaseClient, body: Record<string, unknown>, actor: string) {
  const keep = String(body.keep || ""), drop = String(body.drop || "");
  if (!isUuid(keep) || !isUuid(drop) || keep === drop) return json({ ok: false, error: "bad_id" }, 400);
  // The merge frees the duplicate's email and its alternates are overwritten by
  // the kept person's; read both first, then save the union on the kept person.
  const dropRow = must(await db.from("crm_people").select("email,external_ids").eq("id", drop).maybeSingle());
  const { data, error } = await db.rpc("crm_merge_people", { p_keep: keep, p_drop: drop, p_actor: actor });
  if (!error && dropRow) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const kept = must(await db.from("crm_people").select("id,email,state_version,external_ids").eq("id", keep).maybeSingle());
      if (!kept) break;
      const alt = mergeAltEmails(kept, kept.external_ids || {}, dropRow, dropRow.external_ids || {});
      if (!alt) break;
      // Same contact-style compare-and-swap as the ingest fill; apply() does not take external_ids.
      const res = await db.from("crm_people")
        .update({ external_ids: alt, state_version: kept.state_version + 1, updated_at: new Date().toISOString() })
        .eq("id", keep).eq("state_version", kept.state_version).select("id");
      if (!res.error && res.data && res.data.length) break;
      if (attempt === 3) console.log(JSON.stringify({ fn: "crm-leads", action: "merge", alt_emails: "not_saved" }));
    }
  }
  if (error) return json({ ok: false, error: /not found/i.test(error.message || "") ? "not_found" : "merge_failed" }, error.message && /not found/i.test(error.message) ? 404 : 500);
  const person = Array.isArray(data) ? data[0] : data;
  return json({ ok: true, person: person || null });
}


// Ads tab. The data lives in Supabase: each open first brings in any iClosed
// strategy call (or status change) not stored yet, through the same idempotent
// ingest n8n uses, then reads the ad leads back from crm_people / crm_events.
// iClosed is read with GET only (edge secret ICLOSED_API). Logs counts only.
async function syncIclosed(db: SupabaseClient) {
  const key = Deno.env.get("ICLOSED_API");
  if (!key) return { ok: false, error: "iclosed_not_configured" };
  const calls: unknown[] = [];
  for (let page = 0; page < 20; page++) {
    const r = await fetch("https://public.api.iclosed.io/v1/eventCalls?limit=100&page=" + page, { headers: { Authorization: "Bearer " + key } });
    if (!r.ok) return { ok: false, error: "iclosed_" + r.status };
    const d = await r.json().catch(() => null);
    const list = d && d.data && Array.isArray(d.data.eventCalls) ? d.data.eventCalls : [];
    calls.push(...list);
    if (list.length < 100) break;
  }
  const have = new Set(((must(await db.from("crm_events").select("detail->>idempotency_key").like("detail->>idempotency_key", SYNC_KEY_PREFIX + "%").limit(5000)) || []) as any[]).map(x => x.idempotency_key));
  let added = 0, failed = 0;
  for (const row of adRows(calls)) {
    if (have.has(syncKey(row)) || !row.email) continue;
    const res = await ingest(db, ingestBodyFor(row) as Record<string, unknown>);
    if (res.ok) added++; else failed++;
  }
  return { ok: true, added, failed };
}

// iClosed's contact list (GET only): exact first and last name and the day each contact was created.
async function iclosedContacts() {
  const out: Record<string, { firstName: string; lastName: string; createdAt: string }> = {};
  const key = Deno.env.get("ICLOSED_API");
  if (!key) return out;
  try {
    for (let page = 0; page < 30; page++) {
      const read = () => fetch("https://public.api.iclosed.io/v1/contacts?limit=100&page=" + page, { headers: { Authorization: "Bearer " + key } });
      let r = await read();
      // Too many reads at once: wait and ask again, or the people on the later pages would show another "Came in" day until the next open.
      for (let wait = 1500; r.status === 429 && wait <= 3000; wait *= 2) { await new Promise((go) => setTimeout(go, wait)); r = await read(); }
      if (!r.ok) break;
      const d = await r.json().catch(() => null);
      const list = d && d.data && Array.isArray(d.data.contacts) ? d.data.contacts : [];
      for (const c of list) if (c && c.email) out[String(c.email).trim().toLowerCase()] = { firstName: String(c.firstName || "").trim(), lastName: String(c.lastName || "").trim(), createdAt: String(c.createdAt || "") };
      if (list.length < 100) break;
    }
  } catch { /* the page still works from what we stored */ }
  return out;
}

async function adsView(db: SupabaseClient) {
  const sync = await syncIclosed(db);
  const iclosedEvents = (must(await db.from("crm_events").select("person_id").like("detail->>idempotency_key", SYNC_KEY_PREFIX + "%").limit(5000)) || []) as any[];
  const adPeople = (must(await db.from("crm_people").select(PERSON_COLUMNS).eq("lead_type", "ad_lead").order("created_at", { ascending: false }).limit(LIST_MAX)) || []) as any[];
  const seen = new Set(adPeople.map(p => p.id));
  const missing = Array.from(new Set(iclosedEvents.map(e => e.person_id))).filter(id => !seen.has(id));
  const extra = missing.length ? ((must(await db.from("crm_people").select(PERSON_COLUMNS).in("id", missing.slice(0, 500))) || []) as any[]) : [];
  const people = adPeople.concat(extra);
  // Every event of these people (form started, booked, cancelled, emails), a few people at a time so no read hits the row cap.
  const events: any[] = [];
  for (let i = 0; i < people.length; i += 25) {
    const ids = people.slice(i, i + 25).map(p => p.id);
    events.push(...((must(await db.from("crm_events").select("person_id,kind,occurred_at,detail").in("person_id", ids).order("occurred_at", { ascending: true }).limit(5000)) || []) as any[]));
  }
  const sources = (must(await db.from("crm_sources").select("id,name").limit(1000)) || []) as any[];
  const contacts = await iclosedContacts();
  console.log(JSON.stringify({ fn: "crm-leads", action: "ads", people: people.length, events: events.length, sync }));
  return json({ ok: true, rows: tabRows(people, events, sources, contacts), sync: sync.ok ? { added: sync.added, failed: sync.failed } : { error: sync.error } });
}

/* Clients tab: SyncView's own client list (kind "client" only, so test and
   internal rows stay out), split by active, with the sales side from the lead
   linked by crm_people.client_slug, and the SMM from the roster managers. */
async function clientsView(db: SupabaseClient) {
  // Asked side by side; only the past clients' posts below need an answer first.
  const factsRead = allRows((a, b) => db.from("crm_hub_facts").select("kind,key,data").order("kind").order("key").range(a, b));
  factsRead.catch(() => {});   // a failure is thrown where it is awaited below
  const [clientsRead, managersRead, linkedRead, wonRead, sourcesRead] = await Promise.all([
    db.from("clients").select("slug,display_name,active,kind,created_at,updated_at").eq("kind", "client").limit(2000),
    db.from("social_media_managers").select("name,active,source_clients").eq("active", true).then((r) => r, () => ({ data: null, error: "failed" })),
    db.from("crm_people").select(PERSON_COLUMNS).not("client_slug", "is", null).limit(5000),
    db.from("crm_people").select(PERSON_COLUMNS).eq("stage", "won").is("client_slug", null).not("tags", "cs", "{not-a-lead}").limit(5000),
    db.from("crm_sources").select("id,name").limit(1000),
  ]);
  const clients = must(clientsRead) || [], linked = must(linkedRead) || [], won = must(wonRead) || [];
  const managers: any[] = !managersRead.error && Array.isArray(managersRead.data) ? managersRead.data : [];   // without them only the manager's name is missing
  const sources = new Map<string, string>();
  for (const s of (must(sourcesRead) || []) as any[]) sources.set(String(s.id), String(s.name || ""));
  // Start and leaving days are the client timeline's own (/crm). A guessed leaving day looks at the last posted video, so past clients' posts are read too.
  const gone = (clients as any[]).filter((c) => c.active !== true).map((c) => String(c.slug));
  const [facts, posts] = await Promise.all([
    factsRead,
    gone.length ? allRows((a, b) => db.from("calendar_posts").select("client,name,scheduled_date,video_status").eq("status", "Posted").in("client", gone).order("client").order("id").range(a, b)) : [],
  ]);
  const spans = clientSpans({ clients, facts, posts, people: linked, today: houseDay(Date.now()) });
  const view = buildClients({ clients, smmRows: managerRows(managers), people: [...linked, ...won], sources, spans, now: Date.now() });
  console.log(JSON.stringify({ fn: "crm-leads", action: "clients", current: view.current.length, past: view.past.length, unlinked_won: view.unlinked_won.length }));
  return json({ ok: true, ...view });
}

/** Every row of a read, a page at a time: the database answers 1,000 rows at most. */
async function allRows(page: (from: number, to: number) => PromiseLike<{ data: any; error: unknown }>) {
  const out: any[] = [];
  for (let from = 0; from < 50000; from += 1000) {
    const rows = must(await page(from, from + 999)) || [];
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

/* The client timeline and the lead paths (/crm). Read only. It carries what each
   client paid, so the switch is checked here too, not only in the page. */
// ── payments for the client timeline: reads Stripe and Commas, never writes to them ──
type Facts = Array<{ kind: string; key: string; data: Record<string, unknown> }>;
async function payGet(url: string, headers: Record<string, string>) {
  const r = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "SyncView", ...headers }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error("http_" + r.status);
  return await r.json();
}
async function stripeAll(path: string, key: string) {
  const out: Array<Record<string, unknown>> = [];
  for (let page = 0, after = ""; page < 50; page++) {
    const d = await payGet("https://api.stripe.com/v1/" + path + "&limit=100" + (after ? "&starting_after=" + after : ""), { Authorization: "Bearer " + key });
    out.push(...d.data);
    if (!d.has_more) return out;
    after = String(d.data[d.data.length - 1].id);
  }
  throw new Error("too_many_pages");
}
async function commasAll(key: string) {
  const out: Array<Record<string, unknown>> = [];
  for (let page = 1; page <= 50; page++) {
    const d = await payGet("https://www.fanbasis.com/public-api/transactions/all?per_page=100&page=" + page, { "x-api-key": key });
    const rows = Array.isArray(d.data) ? d.data : d.data && (d.data.transactions || d.data.data);
    if (!Array.isArray(rows)) throw new Error("unexpected_answer");
    out.push(...rows);
    if (!(d.data.pagination ? d.data.pagination.has_more : rows.length === 100)) return out;
  }
  throw new Error("too_many_pages");
}
const payReason = (e: unknown) => (e instanceof Error && /^(http_\d+|no_key|too_many_pages|unexpected_answer)$/.test(e.message) ? e.message : "failed");
let paymentsRunning = false;
/** Reads both in full (a refund can change an old payment) and saves what is new. Either one works without the other. */
async function readPayments(db: SupabaseClient, facts: Facts, people: unknown[], clients: unknown[]) {
  if (paymentsRunning) return;
  paymentsRunning = true;
  try {
    const meta = facts.find((f) => f.kind === "meta" && f.key === "hub"), started = new Date().toISOString();
    const mark = async (more: Record<string, unknown>) => { must(await db.from("crm_hub_facts").upsert({ kind: "meta", key: "hub", data: { ...(meta ? meta.data : {}), payments_tried_at: started, ...more }, updated_at: started }, { onConflict: "kind,key" })); };
    await mark({});
    const stripe = Deno.env.get("STRIPE_READ_KEY") || "", commas = Deno.env.get("COMMAS_API_KEY") || "";
    const since = Math.floor(Date.now() / 1000) - 60 * 86400;
    const got = await Promise.allSettled([
      stripe ? Promise.all([stripeAll("charges?expand[]=data.customer", stripe), stripeAll("invoices?status=paid&created[gte]=" + since, stripe)]).then(([c, i]) => stripePayments(c, i)) : Promise.reject(new Error("no_key")),
      commas ? commasAll(commas).then(commasPayments) : Promise.reject(new Error("no_key")),
    ]);
    const payments = got.flatMap((g) => (g.status === "fulfilled" ? g.value : []));
    const rows = paymentRows({ payments, facts, people, clients }), at = new Date().toISOString();
    for (let i = 0; i < rows.length; i += 200) must(await db.from("crm_hub_facts").upsert(rows.slice(i, i + 200).map((r) => ({ ...r, updated_at: at })), { onConflict: "kind,key" }));
    // Each source has its own "read up to": one without a key (or that failed) stays behind, and the page says so.
    const done: Record<string, unknown> = {};
    if (got[0].status === "fulfilled") done.stripe_to = at.slice(0, 10);
    if (got[1].status === "fulfilled") done.commas_to = at.slice(0, 10);
    if (got.some((g) => g.status === "fulfilled")) await mark(got.every((g) => g.status === "fulfilled" || payReason(g.reason) === "no_key") ? { ...done, payments_synced_at: at } : done);
    console.log(JSON.stringify({ fn: "crm-leads", action: "payments", stripe: got[0].status === "fulfilled" ? "ok" : payReason(got[0].reason), commas: got[1].status === "fulfilled" ? "ok" : payReason(got[1].reason), read: payments.length, saved: rows.length }));
  } catch (e) {
    console.error(JSON.stringify({ fn: "crm-leads", action: "payments", error: errCode(e) }));
  } finally { paymentsRunning = false; }
}

async function hubView(db: SupabaseClient, actor: string) {
  const [flagRead, adminsRead] = await Promise.all([
    db.from("syncview_runtime_flags").select("value").eq("key", "leads_hub_v1").maybeSingle(),
    db.from("team_members").select("id,name").eq("active", true).limit(500),
  ]);
  const flag = must(flagRead), admins = must(adminsRead) || [];
  if (!hubAllowed(flag && flag.value, admins, actor)) return json({ ok: false, error: "forbidden" }, 403);
  const [clients, managers, sources, facts, posts, followers, people, events, accountEdits] = await Promise.all([
    allRows((a, b) => db.from("clients").select("slug,display_name,active,kind,created_at,updated_at").eq("kind", "client").order("slug").range(a, b)),
    allRows((a, b) => db.from("social_media_managers").select("name,active,source_clients").eq("active", true).order("slug").range(a, b)),
    allRows((a, b) => db.from("crm_sources").select("id,name").order("id").range(a, b)),
    allRows((a, b) => db.from("crm_hub_facts").select("kind,key,data").order("kind").order("key").range(a, b)),
    allRows((a, b) => db.from("calendar_posts").select("client,name,scheduled_date,video_status").eq("status", "Posted").order("client").order("id").range(a, b)),
    allRows((a, b) => db.from("analytics_weekly_snapshot").select("client_slug,week_of,followers,recorded_at").eq("platform", "instagram").eq("status", "ok").order("client_slug").order("week_of").range(a, b)),
    allRows((a, b) => db.from("crm_people").select(PERSON_COLUMNS).order("id").range(a, b)),
    allRows((a, b) => db.from("crm_events").select("person_id,kind,occurred_at,detail").in("kind", ["message_sent", "booked", "reply", "note", "call", "stage_changed", "call_outcome"]).order("id").range(a, b)),
    allRows((a, b) => db.from("client_profile_edits").select("slug,field,old_value,new_value,edited_at").eq("field", "instagram_handle").order("id").range(a, b)),
  ]);
  // Payments older than a few hours: read them after this answer. The page asks again shortly after.
  const meta = (facts as Facts).find((f) => f.kind === "meta" && f.key === "hub");
  const reading = !!(Deno.env.get("STRIPE_READ_KEY") || Deno.env.get("COMMAS_API_KEY")) && paymentsStale(meta && meta.data, Date.now());
  if (reading) {
    const edge = (globalThis as unknown as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
    const work = readPayments(db, facts as Facts, people, clients);
    if (edge && typeof edge.waitUntil === "function") edge.waitUntil(work);
  }
  const hub = buildHub({ clients, managers: managerRows(managers), sources, facts, posts, followers, people, events, accountEdits, today: houseDay(Date.now()) });
  console.log(JSON.stringify({ fn: "crm-leads", action: "hub", clients: hub.clients.length, leads: hub.leads.length }));
  return json({ ok: true, hub, reading_payments: reading });
}

Deno.serve(withStaffPass(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }
  const action = String(body.action || "");

  // The sender's server actions take only the server key; everything else
  // takes only a staff role key with Leads access.
  if (SERVER_ACTIONS.includes(action)) {
    if (!(await serverKeyOk(req))) return json({ ok: false, error: "unauthorized" }, 401);
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    try {
      if (action === "ingest") return await ingest(db, body);
      if (action === "booking_check") return await bookingCheck(db, body);
      if (action === "onboarding_check") return await onboardingCheck(db, body);
      if (action === "returning_check") return await returningCheck(db, body);
      return action === "due" ? await due(db, body) : await logSend(db, body);
    } catch (e) {
      return json({ ok: false, error: errCode(e) }, 500);
    }
  }

  const key = (req.headers.get("x-syncview-key") || "").trim();
  const actor = (req.headers.get("x-syncview-actor") || "").trim().slice(0, 80);
  // Any recognised role key authenticates; leadsAllowed decides (role matrix
  // plus the per-person grants documented in crm-leads-core.mjs).
  const auth = authorizeStaffKey(key, ["admin", "smm", "creative"]);
  if (!auth.ok || auth.via !== "role") return json({ ok: false, error: "unauthorized" }, staffAuthFailureStatus(auth));
  const role = matchingRoleForKey(key);
  if (!(await leadsAllowedAsync(role, actor))) return json({ ok: false, error: "forbidden" }, 403);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  try {
    if (action === "list") {
      const f = parseListFilters(body.filters) as Record<string, any>;
      let q = db.from("crm_people").select(PERSON_COLUMNS).not("tags", "cs", "{not-a-lead}").order("next_step_due", { ascending: true, nullsFirst: false })
        .order("updated_at", { ascending: false }).limit(LIST_MAX);
      for (const k of ["lead_type", "stage", "niche", "owner", "source_id"]) if (f[k]) q = q.eq(k, f[k]);
      if (f.due) q = q.gte("next_step_due", f.due.from).lte("next_step_due", f.due.to);
      const { data, error } = await q;
      if (error) return json({ ok: false, error: "read_failed" }, 500);
      const { data: sources } = await db.from("crm_sources").select("id,name,kind").order("created_at", { ascending: false }).limit(200);
      const t = today();
      const people = (data || []).map((r) => cardOf(r, t));
      return json({ ok: true, count: people.length, truncated: people.length === LIST_MAX, people, sources: sources || [] });
    }

    if (action === "find") {   // the page's search by email or phone, which the list does not carry
      const q = contactQuery(body.q);
      if (!q) return json({ ok: true, people: [] });
      const rows = must(await db.from("crm_people").select("id,email,phone").not("tags", "cs", "{not-a-lead}").not(q.field, "is", null).ilike(q.field, q.pattern).limit(500)) || [];
      return json({ ok: true, people: (rows as any[]).filter(q.fits).slice(0, 20) });
    }
    if (action === "today") return await todayView(db);
    if (action === "sequences") return await sequencesView(db);
    if (action === "n8n_changes") return await n8nChangesView(db);
    if (action === "systems") return await systemsView(db);
    if (action === "report") return await reportView(db);
    if (action === "ads") return await adsView(db);
    if (action === "duplicates") return await duplicatesView(db);
    if (action === "clients") return await clientsView(db);
    if (action === "hub") return await hubView(db, actor);
    if (action === "merge") return await mergePeople(db, body, actor);
    if (action === "step_edit") return await stepEdit(db, body, actor);
    if (action === "step_approve") {
      if (role !== "admin") return json({ ok: false, error: "admin_only" }, 403);
      return await stepApprove(db, body, actor);
    }
    if (action === "sequence_toggle") return await sequenceToggle(db, body, actor);
    if (action === "enrol") return await enrol(db, body, actor);
    if (action === "enrolment") return await enrolmentOp(db, body, actor);

    const id = String(body.id || "");
    if (!isUuid(id)) return json({ ok: false, error: "bad_id" }, 400);

    if (action === "call_outcome") return await callOutcome(db, id, body, actor);

    if (action === "get") {
      const person = await readPerson(db, id);
      if (!person) return json({ ok: false, error: "not_found" }, 404);
      const [{ data: events }, { data: source }, { data: enrolments }] = await Promise.all([
        db.from("crm_events").select("id,kind,channel,actor,detail,occurred_at").eq("person_id", id)
          .order("occurred_at", { ascending: false }).order("id", { ascending: false }).limit(200),
        person.source_id
          ? db.from("crm_sources").select("id,name,kind,link").eq("id", person.source_id).maybeSingle()
          : Promise.resolve({ data: null }),
        db.from("crm_enrolments").select(ENROL_COLUMNS).eq("person_id", id).order("enrolled_at", { ascending: false }).limit(20),
      ]);
      return json({ ok: true, person, source: source || null, events: events || [], enrolments: enrolments || [] });
    }

    if (action === "update") {
      const expected = Number(body.expected_version);
      if (!Number.isInteger(expected) || expected < 1) return json({ ok: false, error: "bad_expected_version" }, 400);
      const v = validatePatch(body.patch);
      if (!v.ok) return json({ ok: false, error: v.error }, 400);
      let note = "";
      if (body.note != null && body.note !== "") {
        const n = validateNote(body.note);
        if (!n.ok) return json({ ok: false, error: n.error }, 400);
        note = n.note as string;
      }
      const before = await readPerson(db, id);
      if (!before) return json({ ok: false, error: "not_found" }, 404);
      if (before.state_version !== expected) return json({ ok: false, error: "conflict", current: before }, 409);
      if (v.patch!.client_slug) {
        const hit = must(await db.from("clients").select("slug").eq("slug", v.patch!.client_slug).eq("kind", "client").limit(1));
        if (!hit || !hit.length) return json({ ok: false, error: "bad_client_slug" }, 400);
        const taken = must(await db.from("crm_people").select("id").eq("client_slug", v.patch!.client_slug).neq("id", id).limit(1));
        if (taken && taken.length) return json({ ok: false, error: "client_already_linked" }, 409);
      }
      const patch = effectivePatch(before, v.patch);
      const events = changeEvents(before, patch, note);
      if (!events.length) return json({ ok: true, person: before, unchanged: true });
      let after;
      try { after = await apply(db, id, expected, patch, actor, events); }
      catch (e) { if (e instanceof Error && e.message === "client_already_linked") return json({ ok: false, error: "client_already_linked" }, 409); throw e; }
      if (!after) {
        const current = await readPerson(db, id);
        return current ? json({ ok: false, error: "conflict", current }, 409) : json({ ok: false, error: "not_found" }, 404);
      }
      return json({ ok: true, person: after });
    }

    if (action === "note") {
      const n = validateNote(body.note);
      if (!n.ok) return json({ ok: false, error: n.error }, 400);
      // A second try after an answer that never arrived: the first one may have been saved, and then it is not saved again.
      if (body.retry === true) {
        const same = must(await db.from("crm_events").select("id").eq("person_id", id).eq("kind", "note").eq("actor", actor)
          .eq("detail->>text", n.note as string).gte("occurred_at", new Date(Date.now() - NOTE_RETRY_MS).toISOString()).limit(1));
        if (same && same.length) {
          const person = await readPerson(db, id);
          return person ? json({ ok: true, person, already: true }) : json({ ok: false, error: "not_found" }, 404);
        }
      }
      // A note never conflicts with someone else's edit: it is applied on the
      // version just read, retried once if a save slipped in between.
      for (let attempt = 0; attempt < 2; attempt++) {
        const before = await readPerson(db, id);
        if (!before) return json({ ok: false, error: "not_found" }, 404);
        const after = await apply(db, id, before.state_version, {}, actor, changeEvents(before, {}, n.note as string));
        if (after) return json({ ok: true, person: after });
      }
      return json({ ok: false, error: "conflict" }, 409);
    }

    return json({ ok: false, error: "unknown_action" }, 400);
  } catch (e) {
    return json({ ok: false, error: errCode(e) }, 500);
  }
}));
