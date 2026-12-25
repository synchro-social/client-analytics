// Supabase Edge Function: projects-hub-read
//
// Admin-only read API for the Projects Hub page (Kasper tab > More > Pipeline & Admin > Projects Hub).
// Reads the three locked projects_hub_* tables with the service role (none has anon or
// authenticated access) and returns projects, their latest updates and the tasks. Same gate as
// ads-hub-read: only the admin role key opens it. Logs counts only. Request handling lives in
// logic.mjs so Node tests can drive it. It never writes; the owner's agent writes the tables.
//
// Deploys on merge (docs/ops/EF_AUTO_DEPLOY.md). The migration
// 20261124170000_projects_hub.sql must be applied first.

import { createClient } from "npm:@supabase/supabase-js@2";
import { authorizeStaffKey, staffAuthFailureStatus } from "../_shared/staff-role-auth.ts";
import { handle } from "./logic.mjs";
import { withStaffPass } from "../_shared/staff-pass.ts";

const PAGE = 1000;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-syncview-key, x-syncview-actor, x-syncview-role",
  "Cache-Control": "no-store",
};

// deno-lint-ignore no-explicit-any
async function fetchAll(supabase: any, table: string, order: string, ascending: boolean, filter?: (q: any) => any) {
  const out: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = supabase.from(table).select("*").order(order, { ascending }).order("id", { ascending: true }).range(from, from + PAGE - 1);
    if (filter) q = filter(q);
    const { data, error } = await q;
    if (error) throw new Error(table + ": " + error.message);
    out.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

Deno.serve(withStaffPass((req: Request) =>
  handle(req, {
    cors: CORS_HEADERS,
    // Authenticate first; the service-role client is only built inside load().
    authorize: (key: string) => authorizeStaffKey(key, ["admin"]),
    failureStatus: staffAuthFailureStatus,
    load: async () => {
      const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      const since = new Date(Date.now() - 400 * 864e5).toISOString();
      const [projects, updates, tasks] = await Promise.all([
        fetchAll(supabase, "projects_hub_projects", "sort_order", true),
        fetchAll(supabase, "projects_hub_updates", "created_at", false, (q) => q.gte("created_at", since)),
        fetchAll(supabase, "projects_hub_tasks", "created_at", false, (q) => q.or("done_at.is.null,done_at.gte." + since)),
      ]);
      console.log(JSON.stringify({ fn: "projects-hub-read", projects: projects.length, updates: updates.length, tasks: tasks.length }));
      return { projects, updates, tasks };
    },
  })
));
