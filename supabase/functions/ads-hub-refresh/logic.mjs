// ads-hub-refresh: pulls ad numbers from the Meta Marketing API and hands rows to injected writers.
// Pure of Deno and of Supabase so Node tests can drive it with a fake fetchJson.

export const REPULL_DAYS = 8; // late-attributed results land in the trailing days
export const WINDOW_DAYS = 30; // wide ranges can return zeros, so always pull in windows
export const INSIGHT_FIELDS = 'date_start,ad_id,adset_id,campaign_id,spend,impressions,reach,inline_link_clicks,actions,conversions,video_play_actions,video_thruplay_watched_actions';

export class TokenError extends Error {}

export const num = (v) => {
  const x = Number(v && typeof v === 'object' ? v.value : v);
  return Number.isFinite(x) ? x : 0;
};

export function actionValue(actions, types) {
  const by = {};
  for (const a of actions || []) by[a.action_type] = num(a.value);
  for (const t of types) if (t in by) return by[t];
  return 0;
}

// What an ad set is optimised for: [label, [action types to read, first present wins]].
export function resultSpec(adset) {
  const goal = adset.optimization_goal || '';
  const po = adset.promoted_object || {};
  if (goal === 'LANDING_PAGE_VIEWS') return ['Landing page views', ['landing_page_view', 'omni_landing_page_view']];
  if (po.custom_conversion_id) return ['Custom conversion', ['offsite_conversion.custom.' + po.custom_conversion_id]];
  const ev = String(po.custom_event_type || '').toLowerCase();
  if (ev) return [ev.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) + ' events', [ev + '_website', 'offsite_conversion.fb_pixel_' + ev, 'omni_' + ev]];
  if (goal === 'LEAD_GENERATION' || goal === 'QUALITY_LEAD') return ['Leads', ['lead', 'onsite_conversion.lead_grouped', 'offsite_conversion.fb_pixel_lead']];
  if (goal === 'LINK_CLICKS') return ['Link clicks', ['link_click']];
  return ['Results', ['link_click']];
}

export function dailyRow(r, typesByAdset) {
  return {
    date: r.date_start, ad_id: r.ad_id, adset_id: r.adset_id, campaign_id: r.campaign_id,
    spend: Math.round(num(r.spend) * 100) / 100,
    impressions: Math.round(num(r.impressions)), reach: Math.round(num(r.reach)),
    link_clicks: Math.round(num(r.inline_link_clicks)),
    results: Math.round(actionValue((r.actions || []).concat(r.conversions || []), typesByAdset[r.adset_id] || ['link_click'])),
    landing_page_views: Math.round(actionValue(r.actions, ['landing_page_view'])),
    video_plays: Math.round(actionValue(r.video_play_actions, ['video_view'])),
    thruplays: Math.round(actionValue(r.video_thruplay_watched_actions, ['video_view'])),
  };
}

export const iso = (d) => d.toISOString().slice(0, 10);
export const addDays = (d, k) => new Date(d.getTime() + k * 864e5);

export function windows(start, end, days = WINDOW_DAYS) {
  const out = [];
  for (let s = start; s <= end; s = addDays(s, days)) {
    const e = addDays(s, days - 1);
    out.push([s, e > end ? end : e]);
  }
  return out;
}

// Remove any access token from text before it is stored or shown.
export function scrub(msg, token) {
  let s = String(msg == null ? '' : msg).replace(/access_token=[^&\s"']*/gi, 'access_token=[removed]').replace(/Bearer\s+[A-Za-z0-9._-]+/g, 'Bearer [removed]');
  if (token) s = s.split(String(token)).join('[removed]');
  return s;
}

// deps: { token, account, version, fetchJson(url, headers)->{status,body}, now(), backfillDays?, haveThumb:Set, thumbB64(url)->string|null,
//         writeDaily(rows), writeEntities(rows), writeWeekly(rows) }
export async function refresh(deps) {
  const base = `https://graph.facebook.com/${deps.version || 'v21.0'}`;
  const act = `/act_${deps.account}`;
  async function get(path, params) {
    // The token travels in a header, never in the address, so no error text can carry it.
    let url = base + path + '?' + new URLSearchParams(params).toString();
    const out = [];
    while (url) {
      const { status, body } = await deps.fetchJson(url, { Authorization: 'Bearer ' + deps.token });
      if (status >= 400) {
        const err = (body && body.error) || {};
        if (err.code === 190 || err.code === 102 || status === 401) throw new TokenError(err.message || 'token refused');
        throw new Error(`Meta API ${status} on ${path}: ${String(err.message || '').slice(0, 200)}`);
      }
      out.push(...(body.data || []));
      url = body.paging && body.paging.next;
    }
    return out;
  }
  const tr = (a, b) => JSON.stringify({ since: iso(a), until: iso(b) });

  const today = deps.now();
  const dateTo = addDays(new Date(iso(today)), -1);
  const days = deps.backfillDays || REPULL_DAYS;
  const start = addDays(dateTo, -(days - 1));

  const [camps, adsets, ads] = await Promise.all([
    get(act + '/campaigns', { fields: 'id,name,effective_status,objective,daily_budget,created_time', limit: '200' }),
    get(act + '/adsets', { fields: 'id,name,campaign_id,optimization_goal,promoted_object', limit: '500' }),
    get(act + '/ads', { fields: 'id,name,campaign_id,adset_id,effective_status,created_time,creative.thumbnail_width(240).thumbnail_height(240){thumbnail_url,image_url}', limit: '500' }),
  ]);
  const specs = {}; const typesByAdset = {}; const labelByCampaign = {};
  for (const a of adsets) {
    specs[a.id] = resultSpec(a);
    typesByAdset[a.id] = specs[a.id][1];
    if (!labelByCampaign[a.campaign_id]) labelByCampaign[a.campaign_id] = specs[a.id][0];
  }

  const rows = [];
  for (const [a, b] of windows(start, dateTo)) {
    for (const r of await get(act + '/insights', { level: 'ad', time_increment: '1', time_range: tr(a, b), fields: INSIGHT_FIELDS, limit: '500' })) {
      const row = dailyRow(r, typesByAdset);
      if (row.spend > 0 || row.impressions > 0) rows.push(row);
    }
  }

  const freq = {};
  for (const r of await get(act + '/insights', { level: 'ad', time_range: tr(addDays(dateTo, -6), dateTo), fields: 'ad_id,frequency', limit: '500' })) freq[r.ad_id] = num(r.frequency);

  // Weekly reach, 26 Monday to Sunday weeks ending with the last full week.
  const dow = (dateTo.getUTCDay() + 6) % 7; // 0 = Monday
  const lastSunday = dow === 6 ? dateTo : addDays(dateTo, -(dow + 1));
  const firstMonday = addDays(lastSunday, -(26 * 7 - 1));
  const wargs = { time_increment: '7', time_range: tr(firstMonday, lastSunday), limit: '500' };
  const weekly = [];
  for (const r of await get(act + '/insights', { ...wargs, level: 'account', fields: 'reach,spend' })) weekly.push({ week_start: r.date_start, level: 'account', entity_id: 'account', reach: Math.round(num(r.reach)), spend: Math.round(num(r.spend) * 100) / 100 });
  for (const r of await get(act + '/insights', { ...wargs, level: 'campaign', fields: 'campaign_id,reach,spend' })) weekly.push({ week_start: r.date_start, level: 'campaign', entity_id: r.campaign_id, reach: Math.round(num(r.reach)), spend: Math.round(num(r.spend) * 100) / 100 });

  const ents = [];
  for (const c of camps) ents.push({ kind: 'campaign', id: c.id, name: String(c.name).replace(/\s+/g, ' ').trim(), campaign_id: c.id, effective_status: c.effective_status, objective: c.objective || null, daily_budget: c.daily_budget ? Number(c.daily_budget) / 100 : null, created_time: c.created_time || null, result_label: labelByCampaign[c.id] || 'Results' });
  for (const a of adsets) ents.push({ kind: 'adset', id: a.id, name: String(a.name).replace(/\s+/g, ' ').trim(), campaign_id: a.campaign_id });
  let thumbsLeft = 12, attemptsLeft = 24; // keep one run short; the rest follow on the next runs. A picture that will not fetch must not use up the whole budget, or the ads behind it never get one.
  for (const a of ads) {
    const e = { kind: 'ad', id: a.id, name: String(a.name).replace(/\s+/g, ' ').trim(), campaign_id: a.campaign_id, adset_id: a.adset_id, effective_status: a.effective_status, created_time: a.created_time || null, frequency_7d: a.id in freq ? Math.round(freq[a.id] * 100) / 100 : null };
    const urls = a.creative ? [a.creative.thumbnail_url, a.creative.image_url].filter(Boolean) : [];
    if (urls.length && !deps.haveThumb.has(a.id) && thumbsLeft > 0) {
      for (const url of urls) {
        if (attemptsLeft <= 0) break;
        attemptsLeft--;
        const b64 = await deps.thumbB64(url);
        if (b64) { e.thumb = b64; thumbsLeft--; break; } // only set when we have one, so an old picture is never wiped
      }
    }
    ents.push(e);
  }

  await deps.writeDaily(rows);
  await deps.writeEntities(ents);
  await deps.writeWeekly(weekly);
  return { rows: rows.length, entities: ents.length, weekly: weekly.length, from: iso(start), to: iso(dateTo) };
}
