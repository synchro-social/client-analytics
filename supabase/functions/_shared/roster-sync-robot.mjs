// roster-sync-robot.mjs: keeps public.clients.active in step with the "Clients Info" tab, once a
// day (owner rule 2026-09-27: a client is current only if it is on that tab). The rule and its
// guards live in migrations/2026-09-28-clients-roster-sync.sql; this only reads the tab and calls
// clients_roster_sync_v1. Moved from GitHub Actions (clients-roster-sync.yml) on 2026-12-14; same
// logic as the old scripts/clients-roster-sync.js. DRY RUN unless apply is true: the Edge Function
// secret CLIENTS_ROSTER_SYNC_APPLY='true' plays the part of the old repository variable.
// Returns counts only, never client names or slugs; the names are in public.clients_roster_sync_log.
import { parseCsv, clientSlug } from './sheets-mirror.mjs';

const sleepDefault = ms => new Promise(res => setTimeout(res, ms));

async function download(sheetId, sheet, fetchImpl, sleepImpl) {
  const url = `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheet)}`;
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetchImpl(url);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const text = await r.text();
      // gviz answers an unknown tab with the FIRST tab; the header proves it is Clients Info.
      if (!/^"?client_name"?,/.test(text)) throw new Error('unexpected header');
      return text;
    } catch (e) {
      if (attempt >= 4) throw new Error(`download of "${sheet}" failed: ${e.message}`);
      await sleepImpl(2000 * attempt);
    }
  }
}

export async function runRosterSync({ sheetId, supabaseUrl, serviceKey, apply, now = new Date(), fetchImpl = fetch, sleepImpl = sleepDefault }) {
  if (!sheetId) throw new Error('CLIENTS_INFO_SHEET_ID is not set');
  if (!serviceKey) throw new Error('SUPABASE_SERVICE_ROLE_KEY is required');
  const rows = parseCsv(await download(sheetId, 'Clients Info', fetchImpl, sleepImpl));
  const slugs = [...new Set(rows.map(r => clientSlug(r.client_name)).filter(Boolean))];
  const runId = 'roster-' + now.toISOString();
  const r = await fetchImpl(`${supabaseUrl}/rest/v1/rpc/clients_roster_sync_v1`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: serviceKey, authorization: 'Bearer ' + serviceKey },
    body: JSON.stringify({ p_current_slugs: slugs, p_run_id: runId, p_apply: !!apply }),
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`clients_roster_sync_v1 refused (${r.status}): ${out.message || out.code || 'unknown'}`);
  if (out.refused) throw new Error(`clients_roster_sync_v1 REFUSED: ${out.refused} (nothing changed; see clients_roster_sync_log)`);
  return {
    ok: true,
    run_id: runId,
    mode: apply ? 'APPLY' : 'DRY RUN (nothing changed)',
    on_clients_info: out.sheet_count,
    switched_off: (out.deactivated || []).length,
    switched_back_on: (out.reactivated || []).length,
    on_tab_not_in_syncview: (out.not_in_clients || []).length,
    applied: !!out.applied,
  };
}
