'use strict';
// Ads Hub backend: the admin-only reader, the refresh logic and the locked-down migration.
// Everything here is made-up numbers; no real ad data belongs in this public repo.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let passed = 0;
const ok = (c, m) => { assert.ok(c, m); passed++; console.log('  ok  ' + m); };

(async () => {
  const R = await import('../supabase/functions/ads-hub-read/logic.mjs');
  const F = await import('../supabase/functions/ads-hub-refresh/logic.mjs');

  // ---- reader: gate and shape
  const raw = {
    daily: [
      { date: '2026-01-05', ad_id: 'a1', campaign_id: 'c1', adset_id: 's1', spend: '10.50', impressions: '100', reach: '90', link_clicks: '3', results: '1', landing_page_views: null, video_plays: '0', thruplays: '0' },
      { date: '2026-01-06', ad_id: 'a1', campaign_id: 'c1', adset_id: 's1', spend: '0', impressions: '0', reach: '0', link_clicks: '0', results: '0', landing_page_views: '0', video_plays: '0', thruplays: '0' },
    ],
    entities: [
      { kind: 'campaign', id: 'c1', name: 'Camp', effective_status: 'ACTIVE', objective: 'OUTCOME_LEADS', daily_budget: null, created_time: '2026-01-01T00:00:00Z', result_label: null },
      { kind: 'adset', id: 's1', name: 'Set', campaign_id: 'c1' },
      { kind: 'ad', id: 'a1', name: 'Ad', campaign_id: 'c1', adset_id: 's1', effective_status: 'PAUSED', created_time: null, thumb: null, frequency_7d: null },
    ],
    weekly: [
      { week_start: '2026-01-05', level: 'account', entity_id: 'account', reach: '90', spend: '10.50' },
      { week_start: '2026-01-05', level: 'campaign', entity_id: 'c1', reach: '90', spend: '10.50' },
    ],
    log: [{ finished_at: '2026-01-07T01:00:00Z', ok: true, source: 'test', error: null }],
  };
  let loads = 0;
  const deps = {
    authorize: (k) => (k === 'ADMIN' ? { ok: true, role: 'admin' } : k === 'SMM' ? { ok: false, role: 'smm' } : { ok: false, role: null }),
    failureStatus: (a) => (a.role ? 403 : 401),
    load: async () => { loads++; return raw; },
  };
  const get = (key, method = 'GET') => R.handle(new Request('https://x.test/ads-hub-read', { method, headers: key ? { 'x-syncview-key': key } : {} }), deps);
  ok((await get('')).status === 401, 'no key is refused with 401');
  ok((await get('nope')).status === 401, 'an unknown key is refused with 401');
  ok((await get('SMM')).status === 403, 'a non-admin role key is refused with 403');
  ok(loads === 0, 'nothing is read from the database before the key is accepted');
  for (const m of ['POST', 'PUT', 'DELETE']) ok((await get('ADMIN', m)).status === 405, m + ' is refused');
  const res = await get('ADMIN');
  const body = await res.json();
  ok(res.status === 200 && body.ok === true, 'admin key gets the data');
  ok(res.headers.get('cache-control') === 'no-store', 'reply is never cached');
  ok(body.daily[0].spend === 10.5 && body.daily[0].landing_page_views === 0, 'numbers come back as numbers, nulls as zero');
  ok(body.entities.campaigns[0].result_label === 'Results' && body.entities.ads.length === 1, 'entities are split by kind with a default result label');
  ok(body.weekly.weeks.length === 1 && body.weekly.account.reach[0] === 90 && body.weekly.campaigns.c1['2026-01-05'] === 90, 'weekly reach has account and campaign shapes');
  ok(body.meta.generated_at === '2026-01-07T01:00:00Z' && body.meta.refresh_failed === false, 'stamp is the newest ok refresh');
  const failedMeta = R.metaOut([], [{ ok: false, finished_at: 'x', error: 'boom', source: 's' }, raw.log[0]]);
  ok(failedMeta.refresh_failed === true && failedMeta.generated_at === '2026-01-07T01:00:00Z', 'a newer failed run is flagged while the stamp stays on the last good run');
  ok(R.metaOut([], []).generated_at === null, 'an empty log gives no stamp');
  const failing = await R.handle(new Request('https://x.test/', { headers: { 'x-syncview-key': 'ADMIN' } }), { ...deps, load: async () => { throw new Error('db down'); } });
  ok(failing.status === 500 && (await failing.json()).error === 'read_failed', 'a database failure is a clean 500 without details');

  // ---- source rules for the reader
  const src = read('supabase/functions/ads-hub-read/index.ts');
  ok(src.includes('../_shared/staff-role-auth.ts') && /authorizeStaffKey\(key, \["admin"\]\)/.test(src), 'reader allows only the admin role key');
  ok(!/\.(insert|update|upsert|delete)\(/.test(src), 'reader never writes');
  ok(src.indexOf('createClient(') > src.indexOf('authorize:'), 'the service-role client is built after the gate');
  ok(!/x-syncview-role/.test(src.replace(/Access-Control[^\n]*/g, '')), 'a role header is never trusted');

  // ---- refresh logic with a fake Meta
  ok(F.resultSpec({ optimization_goal: 'LANDING_PAGE_VIEWS' })[0] === 'Landing page views', 'landing page view goal');
  ok(F.resultSpec({ optimization_goal: 'OFFSITE_CONVERSIONS', promoted_object: { custom_event_type: 'SCHEDULE' } })[1].includes('offsite_conversion.fb_pixel_schedule'), 'standard event goal');
  ok(F.resultSpec({ optimization_goal: 'X', promoted_object: { custom_conversion_id: '77' } })[1][0] === 'offsite_conversion.custom.77', 'custom conversion goal');
  const row = F.dailyRow({ date_start: '2026-02-01', ad_id: 'a', adset_id: 's', campaign_id: 'c', spend: '3.456', impressions: '10', reach: '9', inline_link_clicks: '2', actions: [{ action_type: 'lead', value: '4' }, { action_type: 'landing_page_view', value: '5' }], video_play_actions: [{ action_type: 'video_view', value: '6' }] }, { s: ['lead'] });
  ok(row.spend === 3.46 && row.results === 4 && row.landing_page_views === 5 && row.video_plays === 6 && row.thruplays === 0, 'an insights row becomes a daily row');
  const rowSch = F.dailyRow({ date_start: '2026-11-20', ad_id: 'a', adset_id: 's', campaign_id: 'c', spend: '9', impressions: '10', reach: '9', inline_link_clicks: '2', actions: [{ action_type: 'link_click', value: '2' }], conversions: [{ action_type: 'schedule_website', value: '2' }] }, { s: F.resultSpec({ optimization_goal: 'OFFSITE_CONVERSIONS', promoted_object: { custom_event_type: 'SCHEDULE' } })[1] });
  ok(rowSch.results === 2, 'a Schedule result that Meta only reports in the conversions list is counted');
  ok(F.INSIGHT_FIELDS.split(',').includes('conversions'), 'the insights pull asks for the conversions list');
  ok(!/last = AH\.weekStart\(D\.lastDate\)/.test(require('fs').readFileSync(require('path').join(__dirname, '../hub/hub-ads.js'), 'utf8')), 'Insights never promotes the current part week to Last week');
  const w = F.windows(new Date('2026-01-01'), new Date('2026-03-15'));
  ok(w.length === 3 && F.iso(w[0][1]) === '2026-01-30' && F.iso(w[2][1]) === '2026-03-15', 'long ranges are pulled in 30 day windows');

  const written = { daily: [], ents: [], weekly: [] };
  const calls = [], heads = [];
  const fakeFetch = async (url, headers) => {
    calls.push(url); heads.push(headers);
    const u = new URL(url);
    const p = u.pathname;
    if (p.endsWith('/campaigns')) return { status: 200, body: { data: [{ id: 'c1', name: 'C  one', effective_status: 'ACTIVE', objective: 'OUTCOME_LEADS', daily_budget: '5000', created_time: '2026-01-01' }] } };
    if (p.endsWith('/adsets')) return { status: 200, body: { data: [{ id: 's1', name: 'S1', campaign_id: 'c1', optimization_goal: 'OFFSITE_CONVERSIONS', promoted_object: { custom_event_type: 'SCHEDULE' } }] } };
    if (p.endsWith('/ads')) return { status: 200, body: { data: [{ id: 'a1', name: 'A1', campaign_id: 'c1', adset_id: 's1', effective_status: 'ACTIVE', created_time: '2026-01-02', creative: { thumbnail_url: 'https://img.test/a1.jpg' } }] } };
    if (u.searchParams.get('level') === 'ad' && u.searchParams.get('time_increment')) return { status: 200, body: { data: [
      { date_start: '2026-02-10', ad_id: 'a1', adset_id: 's1', campaign_id: 'c1', spend: '5', impressions: '50', reach: '40', inline_link_clicks: '2', actions: [{ action_type: 'offsite_conversion.fb_pixel_schedule', value: '1' }] },
      { date_start: '2026-02-11', ad_id: 'a1', adset_id: 's1', campaign_id: 'c1', spend: '0', impressions: '0', reach: '0' },
    ] } };
    if (u.searchParams.get('level') === 'ad') return { status: 200, body: { data: [{ ad_id: 'a1', frequency: '1.234' }] } };
    if (u.searchParams.get('level') === 'account') return { status: 200, body: { data: [{ date_start: '2026-02-02', reach: '40', spend: '5' }] } };
    return { status: 200, body: { data: [{ date_start: '2026-02-02', campaign_id: 'c1', reach: '40', spend: '5' }] } };
  };
  const base = { token: 'T', account: '1', now: () => new Date('2026-02-12T12:00:00Z'), fetchJson: fakeFetch, haveThumb: new Set(), thumbB64: async () => 'data:image/jpeg;base64,AA==',
    writeDaily: async (r) => written.daily.push(...r), writeEntities: async (r) => written.ents.push(...r), writeWeekly: async (r) => written.weekly.push(...r) };
  const out = await F.refresh(base);
  ok(out.rows === 1 && written.daily.length === 1, 'empty days are not stored');
  ok(written.daily[0].results === 1, 'results come from the ad set\'s own goal');
  ok(out.from === '2026-02-04' && out.to === '2026-02-11', 'a normal run re-reads the trailing 8 days up to yesterday');
  ok(written.ents.find((e) => e.kind === 'ad').thumb.startsWith('data:image/jpeg;base64,') && written.ents.find((e) => e.kind === 'campaign').daily_budget === 50, 'entities carry a stored picture and a budget in dollars');
  ok(written.ents.find((e) => e.kind === 'campaign').result_label === 'Schedule events' && written.ents.find((e) => e.kind === 'ad').frequency_7d === 1.23, 'result label and 7 day frequency are filled');
  ok(written.weekly.some((r) => r.level === 'account') && written.weekly.some((r) => r.level === 'campaign'), 'weekly reach is written for account and campaign');
  ok(calls.every((u) => !/access_token/i.test(u)) && heads.every((h) => h && h.Authorization === 'Bearer T'), 'the token goes in a header, never in the address');
  ok(!F.scrub('GET https://x/y?a=1&access_token=SECRET123&b=2 failed', 'SECRET123').includes('SECRET123') && !F.scrub('token SECRET123 bad', 'SECRET123').includes('SECRET123') && !F.scrub('Authorization: Bearer abc.def-1', null).includes('abc.def'), 'any token is scrubbed from error text before it is stored');
  const kept = { ...base, haveThumb: new Set(['a1']), thumbB64: async () => { throw new Error('must not refetch'); }, writeDaily: async () => {}, writeEntities: async (r) => { written.again = r; }, writeWeekly: async () => {} };
  await F.refresh(kept);
  ok(!('thumb' in written.again.find((e) => e.kind === 'ad')), 'an existing picture is never wiped or refetched');
  let tokenErr = null;
  try { await F.refresh({ ...base, fetchJson: async () => ({ status: 400, body: { error: { code: 190, message: 'expired' } } }) }); } catch (e) { tokenErr = e; }
  ok(tokenErr instanceof F.TokenError, 'a refused token is reported as a token error');
  let apiErr = null;
  try { await F.refresh({ ...base, fetchJson: async () => ({ status: 500, body: { error: { message: 'x' } } }) }); } catch (e) { apiErr = e; }
  ok(apiErr && !(apiErr instanceof F.TokenError), 'another Meta failure is a plain error');
  let wrote = 0;
  try { await F.refresh({ ...base, fetchJson: async () => ({ status: 400, body: { error: { code: 190 } } }), writeDaily: async () => { wrote++; } }); } catch (e) { /* expected */ }
  ok(wrote === 0, 'a failed run writes nothing, so the old data stays');

  const rsrc = read('supabase/functions/ads-hub-refresh/index.ts');
  ok(/timingSafeEqual\(cronGiven, cron\)/.test(rsrc) && /authorizeStaffKey\(.*\["admin"\]\)/.test(rsrc), 'refresh opens only to the cron secret or the admin key');
  ok(rsrc.indexOf('createClient(') > rsrc.indexOf('authorizeStaffKey('), 'refresh builds the service-role client after the gate');
  ok(!/console\.log\([^)]*token/i.test(rsrc), 'the token is never logged');

  // ---- migration
  const mig = read('supabase/migrations/20261123230000_ads_hub.sql');
  const tables = ['ads_hub_daily', 'ads_hub_entities', 'ads_hub_weekly_reach', 'ads_hub_refresh_log'];
  for (const t of tables) {
    ok(new RegExp('alter table public\\.' + t + ' enable row level security').test(mig), t + ' has row level security on');
    ok(new RegExp('revoke all on table public\\.' + t + ' from public, anon, authenticated, service_role;').test(mig), t + ' revokes all four roles');
    ok(new RegExp('grant select, insert, update on table public\\.' + t + ' to service_role;').test(mig), t + ' gives service_role only select, insert, update');
  }
  ok(/revoke all on sequence public\.ads_hub_refresh_log_id_seq from public, anon, authenticated, service_role;/.test(mig), 'the log sequence revokes all four roles');
  ok(!/to anon|to authenticated|to public/i.test(mig.replace(/^\s*--.*$/gm, '')), 'nothing is granted to a browser role');
  ok(!/(real|Kasper|iclosed)/i.test(mig.replace(/^\s*--.*$/gm, '')), 'no names in the migration code');

  console.log(`ads-hub-backend: ${passed} checks passed`);
})().catch((e) => { console.error('FAIL ' + (e && e.stack || e)); process.exit(1); });
