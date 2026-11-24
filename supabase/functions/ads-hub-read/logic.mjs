// ads-hub-read: pure request handling, separated from Deno so Node tests can drive it.
// The page gets daily rows, weekly reach, entities and the refresh stamp in one JSON reply.

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-syncview-key, x-syncview-actor, x-syncview-role',
  'Cache-Control': 'no-store',
};

export const KEEP_DAYS = 400;

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

const n = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v));

export function dailyOut(r) {
  return {
    date: r.date, campaign_id: r.campaign_id, adset_id: r.adset_id, ad_id: r.ad_id,
    spend: n(r.spend), impressions: n(r.impressions), reach: n(r.reach), link_clicks: n(r.link_clicks),
    results: n(r.results), landing_page_views: n(r.landing_page_views), video_plays: n(r.video_plays), thruplays: n(r.thruplays),
  };
}

// Weekly reach in the shape the page wants: account arrays aligned to `weeks`, campaigns keyed by id then week.
export function weeklyOut(rows) {
  const weeks = [...new Set(rows.map((r) => r.week_start))].sort();
  const account = { reach: weeks.map(() => 0), spend: weeks.map(() => 0) };
  const campaigns = {};
  for (const r of rows) {
    if (r.level === 'account') {
      const i = weeks.indexOf(r.week_start);
      account.reach[i] = n(r.reach);
      account.spend[i] = n(r.spend);
    } else {
      (campaigns[r.entity_id] = campaigns[r.entity_id] || {})[r.week_start] = n(r.reach);
    }
  }
  return { weeks, account, campaigns };
}

export function entitiesOut(rows) {
  const out = { campaigns: [], adsets: [], ads: [] };
  for (const r of rows) {
    const base = { id: r.id, name: r.name, campaign_id: r.campaign_id };
    if (r.kind === 'campaign') {
      out.campaigns.push({ id: r.id, name: r.name, effective_status: r.effective_status, objective: r.objective,
        daily_budget: r.daily_budget === null ? null : n(r.daily_budget), created_time: r.created_time, result_label: r.result_label || 'Results' });
    } else if (r.kind === 'adset') {
      out.adsets.push(base);
    } else if (r.kind === 'ad') {
      out.ads.push({ ...base, adset_id: r.adset_id, effective_status: r.effective_status, created_time: r.created_time,
        thumb: r.thumb || null, frequency_7d: r.frequency_7d === null || r.frequency_7d === undefined ? null : n(r.frequency_7d) });
    }
  }
  return out;
}

export function metaOut(daily, logRows) {
  const lastOk = logRows.find((l) => l.ok === true && l.finished_at);
  const newest = logRows[0];
  const dates = daily.map((r) => r.date);
  return {
    generated_at: lastOk ? lastOk.finished_at : null,
    source: lastOk ? lastOk.source : null,
    date_from: dates.length ? dates.reduce((a, b) => (a < b ? a : b)) : null,
    date_to: dates.length ? dates.reduce((a, b) => (a > b ? a : b)) : null,
    currency: 'USD',
    refresh_failed: !!(newest && newest.ok === false),
    refresh_error: newest && newest.ok === false ? String(newest.error || '').slice(0, 300) : null,
  };
}

// deps: { authorize(key) -> {ok, role}, failureStatus(auth) -> 401|403, load() -> {daily, entities, weekly, log} }
export async function handle(req, deps) {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'GET') return json({ ok: false, error: 'method_not_allowed' }, 405);
  const key = (req.headers.get('x-syncview-key') || '').trim();
  const auth = deps.authorize(key);
  if (!auth.ok) return json({ ok: false, error: auth.role ? 'forbidden' : 'unauthorized' }, deps.failureStatus(auth));
  let raw;
  try {
    raw = await deps.load();
  } catch (e) {
    return json({ ok: false, error: 'read_failed' }, 500);
  }
  const daily = raw.daily.map(dailyOut);
  return json({ ok: true, meta: metaOut(daily, raw.log), daily, entities: entitiesOut(raw.entities), weekly: weeklyOut(raw.weekly) });
}
