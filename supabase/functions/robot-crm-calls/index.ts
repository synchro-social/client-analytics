// robot-crm-calls: every 15 minutes, marks the sales calls that happened (a Fathom recording in which the lead talks)
// and follows the ones moved or cancelled in iClosed (repairs/2026-12-26-calls-mark-themselves.md).
// Called by pg_cron through pg_net (supabase/migrations/20261226050000_crm_call_check.sql). Rules: ../_shared/crm-call-marks.mjs.
// It reads Fathom and iClosed (GET only), writes only through crm_apply_change, never marks a no-show, and sends nothing to anyone.
//
// Keys: MONITORING_WATCHDOG_KEY (signs the timer's call) and ICLOSED_API, both already in use, and the Fathom key, kept in
// Vault and read with crm_call_check_key(). Without the Fathom key calls are still followed; nobody is marked.
//   {"action":"run","dry_run":true} answers the counts and writes nothing.
import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { timingSafeEqual } from "../_shared/staff-role-auth.ts";
import { buildRobotHandler, KEY_HEADER } from "../_shared/robot-timer.mjs";
import { ACTOR, runCallCheck } from "../_shared/crm-call-marks.mjs";

const env = (k: string) => (Deno.env.get(k) || "").trim();
const TIMEOUT_MS = 20000;
const PERSON = "id,display_name,email,stage,call_at,call_showed,timezone,tags,state_version,external_ids";

async function getJson(url: string, headers: Record<string, string>, what: string) {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!r.ok) throw new Error(`${what} HTTP ${r.status}`);
  return await r.json();
}
// deno-lint-ignore no-explicit-any
function rows(r: { data: any; error: unknown }, what: string): any[] {
  if (r.error) throw new Error(what + "_failed");
  return r.data || [];
}

async function run(body: Record<string, unknown>) {
  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
  const { data: key } = await db.rpc("crm_call_check_key");
  const fathom = { "X-Api-Key": String(key || "") };
  const io = {
    people: async (from: string) => rows(await db.from("crm_people").select(PERSON).eq("stage", "call1_booked")
      .not("tags", "cs", "{not-a-lead}").gte("call_at", from).order("call_at").limit(60), "people"),
    events: async (ids: string[]) => {
      const out = [];
      for (let i = 0; i < ids.length; i += 10) {
        out.push(...rows(await db.from("crm_events").select("person_id,kind,occurred_at,detail").in("person_id", ids.slice(i, i + 10))
          .in("kind", ["booked", "call", "call_at_set", "call_outcome"]).order("occurred_at", { ascending: false }).limit(1000), "events"));
      }
      return out;
    },
    team: async () => rows(await db.from("team_members").select("name").limit(500), "team").map((t) => String(t.name || "")),
    booking: async (email: string) => {
      const d = await getJson("https://public.api.iclosed.io/v1/eventCalls?limit=100&search=" + encodeURIComponent(email), { Authorization: "Bearer " + env("ICLOSED_API") }, "iClosed");
      return d && d.data && Array.isArray(d.data.eventCalls) ? d.data.eventCalls : [];
    },
    meetings: async (from: string) => {
      const out = [];
      let cursor = "";
      for (let page = 0; page < 20; page++) {
        const q = new URLSearchParams({ created_after: from, limit: "50" });
        if (cursor) q.set("cursor", cursor);
        const d = await getJson("https://api.fathom.ai/external/v1/meetings?" + q, fathom, "Fathom");
        out.push(...(Array.isArray(d.items) ? d.items : []));
        cursor = String(d.next_cursor || "");
        if (!cursor) break;
      }
      return out;
    },
    transcript: async (id: number) => (await getJson(`https://api.fathom.ai/external/v1/recordings/${Number(id)}/transcript`, fathom, "Fathom transcript")).transcript || [],
    // deno-lint-ignore no-explicit-any
    apply: async (person: any, patch: unknown, events: unknown[]) => {
      const { data, error } = await db.rpc("crm_apply_change", { p_id: person.id, p_expected_version: person.state_version, p_patch: patch, p_actor: ACTOR, p_events: events });
      if (error) throw new Error("write_failed");
      return Array.isArray(data) && data.length ? data[0] : null;
    },
  };
  return await runCallCheck(io, { dryRun: body.dry_run === true, recordings: !!key });
}

Deno.serve(buildRobotHandler({
  name: "robot-crm-calls",
  keyOk: (req: Request) => {
    const secret = env("MONITORING_WATCHDOG_KEY");
    const given = (req.headers.get(KEY_HEADER) || "").trim();
    return secret.length >= 32 && !!given && timingSafeEqual(given, secret);
  },
  ready: () => ["MONITORING_WATCHDOG_KEY", "ICLOSED_API"].filter((k) => !env(k)),
  run,
}));
