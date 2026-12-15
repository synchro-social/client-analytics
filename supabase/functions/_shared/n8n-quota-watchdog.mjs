// n8n-quota-watchdog.mjs: counts this month's production executions on the n8n
// plan through n8n's own Insights API and pages the owner (through the same
// alert relay everything else uses) at 80 and 90 percent of the monthly cap.
// Moved off GitHub Actions on 2026-12-14 (GitHub's terms allow Actions only to
// build, test or deploy this repository's code, not to run business checks).
// It now runs as the Edge Function robot-n8n-quota, called once a day by
// Supabase's own timer (pg_cron through pg_net). The logic is the same as the
// old scripts/n8n-execution-quota-watchdog.js; the two things GitHub kept for
// it, the month's count checkpoint and the "already told them at 80/90" markers,
// now live in the table public.robot_state instead of the Actions cache.
// Pure: every outside effect comes in through `io`, so it is tested in Node.


export const DEFAULT_BASE_URL = 'https://synchrosocial.app.n8n.cloud';
const DEFAULT_TIME_ZONE = 'America/Guatemala';
export const DEFAULT_THRESHOLDS = Object.freeze([80, 90]);
const DEFAULT_ALERT_WORKFLOW_ID = 'Tfhc3vebZyG6obOg';
const DEFAULT_MAX_HISTORY_DAYS = 14;
// Two local days minus a two-hour daylight-saving allowance in either zone.
const MIN_QUERY_SPAN_MS = 46 * 3600 * 1000;

export function clean(value) {
  return String(value == null ? '' : value).trim();
}

export function parseBoolean(value) {
  return /^(1|true|yes|on)$/i.test(clean(value));
}

function positiveNumber(value, label) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`${label} must be a positive number`);
  return parsed;
}

export function parseThresholds(value) {
  const raw = clean(value);
  const thresholds = (raw ? raw.split(',') : DEFAULT_THRESHOLDS)
    .map(part => positiveNumber(part, 'threshold'))
    .sort((a, b) => a - b);
  if (!thresholds.length || thresholds.some(value => value >= 100)) {
    throw new Error('thresholds must contain percentages greater than 0 and less than 100');
  }
  return [...new Set(thresholds)];
}

function zonedParts(date, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = Object.fromEntries(formatter.formatToParts(date)
    .filter(part => part.type !== 'literal')
    .map(part => [part.type, Number(part.value)]));
  return parts;
}

function zonedLocalToUtc(fields, timeZone) {
  const desired = Date.UTC(fields.year, fields.month - 1, fields.day, fields.hour || 0, fields.minute || 0, fields.second || 0);
  let guess = desired;
  for (let attempt = 0; attempt < 4; attempt++) {
    const rendered = zonedParts(new Date(guess), timeZone);
    const represented = Date.UTC(rendered.year, rendered.month - 1, rendered.day, rendered.hour, rendered.minute, rendered.second);
    const delta = desired - represented;
    guess += delta;
    if (delta === 0) break;
  }
  return new Date(guess);
}

export function monthWindow(now = new Date(), timeZone = DEFAULT_TIME_ZONE) {
  // Constructing a formatter validates the IANA time zone before any network call.
  const current = zonedParts(now, timeZone);
  const nextMonth = current.month === 12
    ? { year: current.year + 1, month: 1 }
    : { year: current.year, month: current.month + 1 };
  const start = zonedLocalToUtc({ year: current.year, month: current.month, day: 1 }, timeZone);
  const end = zonedLocalToUtc({ ...nextMonth, day: 1 }, timeZone);
  return {
    key: `${current.year}-${String(current.month).padStart(2, '0')}`,
    start,
    end,
    timeZone,
  };
}

export function isRetryableStatus(status) {
  return status === 429 || status >= 500;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function fetchJson(url, options, { fetchImpl = fetch, sleepImpl = sleep, attempts = 3 } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await fetchImpl(url, options);
      const text = await response.text();
      let parsed = null;
      try { parsed = text ? JSON.parse(text) : null; } catch (_error) { parsed = null; }
      if (response.ok) return parsed;
      const detail = clean(parsed && (parsed.message || parsed.error) || text).slice(0, 180);
      const error = new Error(`HTTP ${response.status}${detail ? `: ${detail}` : ''}`);
      error.status = response.status;
      if (!isRetryableStatus(response.status) || attempt === attempts) throw error;
      lastError = error;
    } catch (error) {
      if (error && error.status && !isRetryableStatus(error.status)) throw error;
      lastError = error;
      if (attempt === attempts) throw error;
    }
    await sleepImpl(500 * (2 ** (attempt - 1)));
  }
  throw lastError || new Error('request failed');
}

export async function readMonthlyExecutionCount({
  baseUrl,
  apiKey,
  now = new Date(),
  timeZone = DEFAULT_TIME_ZONE,
  fetchImpl = fetch,
  sleepImpl = sleep,
  checkpoint = null,
  maxHistoryDays = DEFAULT_MAX_HISTORY_DAYS,
} = {}) {
  if (!clean(apiKey)) throw new Error('N8N_API_KEY is required');
  const window = monthWindow(now, timeZone);
  const root = clean(baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const effectiveEnd = new Date(Math.min(now.getTime(), window.end.getTime()));
  const historyDays = positiveNumber(maxHistoryDays, 'licensed Insights history days');
  if (!Number.isInteger(historyDays)) throw new Error('licensed Insights history days must be an integer');
  const today = zonedParts(now, timeZone);
  const todayStart = zonedLocalToUtc({ year: today.year, month: today.month, day: today.day }, timeZone);
  const localDayStart = offset => zonedLocalToUtc({ year: today.year, month: today.month, day: today.day + offset }, timeZone);
  const twoDaysAgoStart = localDayStart(-2);
  const openEnd = localDayStart(2);
  const safeStart = zonedLocalToUtc({ year: today.year, month: today.month, day: today.day - historyDays }, timeZone);

  async function count(start, end) {
    // n8n picks hourly mode when its own server clock (default America/New_York,
    // not the timeZone parameter) sees the range as shorter than one day, and the
    // license refuses hourly data. A 24-hour range that ends on a US fall-back
    // night (2026-10-31 to 2026-11-01) is only 23 wall-clock hours there, so every
    // range sent must span at least two local days (OPEN_REPAIRS 616).
    if (end.getTime() - start.getTime() < MIN_QUERY_SPAN_MS) {
      throw new Error(`n8n Insights range ${start.toISOString()} to ${end.toISOString()} is shorter than two days and could fall into hourly mode`);
    }
    if (start < safeStart) throw new Error(`n8n quota coverage unavailable: ${start.toISOString()} is older than the configured ${historyDays}-day Insights history; a complete monthly checkpoint is required`);
    const url = new URL(`${root}/api/v1/insights/summary`);
    url.searchParams.set('startDate', start.toISOString());
    url.searchParams.set('endDate', end.toISOString());
    url.searchParams.set('timeZone', timeZone);
    const payload = await fetchJson(url, {
      method: 'GET',
      headers: { 'X-N8N-API-KEY': apiKey, accept: 'application/json' },
    }, { fetchImpl, sleepImpl });
    const total = Number(payload?.total?.value);
    const failed = Number(payload?.failed?.value);
    if (!payload?.total || !Number.isSafeInteger(total) || total < 0 || payload.total.unit !== 'count') {
      throw new Error('n8n Insights response did not contain a valid production execution total');
    }
    return { total, failed: payload?.failed && Number.isSafeInteger(failed) && failed >= 0 && payload.failed.unit === 'count' ? failed : null };
  }

  // A past end date includes that whole local day in n8n. Save only complete days;
  // the current day is read again on every run, so late events cannot disappear.
  let completeDays = { total: 0, failed: 0 };
  let start = window.start;
  if (checkpoint) {
    if (checkpoint.month !== window.key || checkpoint.time_zone !== timeZone ||
        !Number.isSafeInteger(checkpoint.execution_count) || checkpoint.execution_count < 0 ||
        (checkpoint.failed_count !== null && (!Number.isSafeInteger(checkpoint.failed_count) || checkpoint.failed_count < 0)) ||
        !Number.isFinite(Date.parse(checkpoint.through)) ||
        checkpoint.through < window.start.toISOString() || checkpoint.through > todayStart.toISOString() ||
        checkpoint.through !== zonedLocalToUtc({
          year: zonedParts(new Date(checkpoint.through), timeZone).year,
          month: zonedParts(new Date(checkpoint.through), timeZone).month,
          day: zonedParts(new Date(checkpoint.through), timeZone).day,
        }, timeZone).toISOString()) {
      throw new Error('n8n quota checkpoint is invalid for this month or time zone');
    }
    start = new Date(checkpoint.through);
    completeDays = { total: checkpoint.execution_count, failed: checkpoint.failed_count };
  }
  // Closed days are read on their own only when there are at least two of them.
  // A single closed day (the usual daily case) stays open: it is read again,
  // together with today, and enters the checkpoint on the next run.
  if (start <= twoDaysAgoStart) {
    const next = await count(start, todayStart);
    completeDays = { total: completeDays.total + next.total, failed: next.failed === null ? null : completeDays.failed === null ? null : completeDays.failed + next.failed };
    start = todayStart;
  }
  if (start.getTime() !== todayStart.getTime() && start.getTime() !== localDayStart(-1).getTime()) {
    throw new Error('n8n quota checkpoint did not reach the current local day');
  }
  // The open range runs from the first uncounted day to two local days past
  // today, so it never falls into hourly mode. No future executions exist, so
  // this is exactly the uncounted closed day (if any) plus today.
  const current = await count(start, openEnd);
  const total = completeDays.total + current.total;
  const failed = completeDays.failed === null || current.failed === null ? null : completeDays.failed + current.failed;

  return {
    month: window.key,
    month_start: window.start.toISOString(),
    counted_through: effectiveEnd.toISOString(),
    time_zone: window.timeZone,
    execution_count: total,
    failed_count: Number.isFinite(failed) && failed >= 0 ? failed : null,
    source: 'n8n_insights_summary',
    complete: true,
    checkpoint: { month: window.key, time_zone: timeZone, through: start.toISOString(), execution_count: completeDays.total, failed_count: completeDays.failed },
  };
}

export function evaluateThresholds({ count, cap, thresholds = DEFAULT_THRESHOLDS, alreadyAlerted = [] }) {
  const numericCap = positiveNumber(cap, 'monthly cap');
  const used = Number(count);
  if (!Number.isFinite(used) || used < 0) throw new Error('execution count must be zero or greater');
  const alerted = new Set(alreadyAlerted.map(Number));
  const percent = (used / numericCap) * 100;
  const due = thresholds.filter(threshold => percent >= threshold && !alerted.has(Number(threshold)));
  return {
    count: used,
    cap: numericCap,
    percent,
    remaining: Math.max(0, numericCap - used),
    overage: Math.max(0, used - numericCap),
    due,
  };
}

export function alertPayload({ month, threshold, assessment, dryRun = false, runId = '' }) {
  const percent = assessment.percent.toFixed(1);
  return {
    type: `n8n_quota_${dryRun ? 'dry_run_' : ''}${threshold}`,
    issue_identifier: `month_${month}_used_${assessment.count}_cap_${assessment.cap}_remaining_${assessment.remaining}_pct_${percent}`,
    team: 'account',
    count: assessment.count,
    details: { run_id: clean(runId || 'local') },
  };
}

export async function postAlert(webhookUrl, payload, options = {}) {
  if (!clean(webhookUrl)) throw new Error('N8N_QUOTA_ALERT_WEBHOOK is required when an alert is due');
  await fetchJson(webhookUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(payload),
  }, options);
}

function relayBody(execution) {
  try {
    return execution.data.resultData.runData['Receive Edge Alert'][0].data.main[0][0].json.body || null;
  } catch (_error) {
    return null;
  }
}

export function findRelayExecution(executions, { runId, type }) {
  return (Array.isArray(executions) ? executions : []).find(execution => {
    const body = relayBody(execution);
    return body && body.type === type && body.details && body.details.run_id === runId;
  }) || null;
}

export async function confirmAlertDelivery({
  baseUrl,
  apiKey,
  workflowId = DEFAULT_ALERT_WORKFLOW_ID,
  runId,
  type,
  fetchImpl = fetch,
  sleepImpl = sleep,
  attempts = 12,
} = {}) {
  if (!clean(apiKey)) throw new Error('N8N_API_KEY is required to confirm alert delivery');
  if (!clean(workflowId)) throw new Error('N8N_QUOTA_ALERT_WORKFLOW_ID is required');
  const root = clean(baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const url = new URL(`${root}/api/v1/executions`);
  url.searchParams.set('workflowId', workflowId);
  url.searchParams.set('limit', '20');
  url.searchParams.set('includeData', 'true');

  for (let attempt = 1; attempt <= attempts; attempt++) {
    const payload = await fetchJson(url, {
      method: 'GET',
      headers: { 'X-N8N-API-KEY': apiKey, accept: 'application/json' },
    }, { fetchImpl, sleepImpl });
    const execution = findRelayExecution(payload && payload.data, { runId, type });
    if (execution) {
      if (execution.status === 'success') return { id: String(execution.id), status: execution.status };
      if (['error', 'crashed', 'canceled'].includes(execution.status)) {
        throw new Error(`owner alert relay execution ${execution.id} ended with ${execution.status}`);
      }
    }
    if (attempt < attempts) await sleepImpl(1000);
  }
  throw new Error('owner alert relay did not confirm delivery before timeout');
}



/* One run. `io` supplies everything outside the logic:
 *   env        { N8N_API_KEY, N8N_BASE_URL, N8N_MONTHLY_EXECUTION_CAP, N8N_QUOTA_TIMEZONE,
 *                N8N_QUOTA_MAX_HISTORY_DAYS, N8N_QUOTA_ALERT_WEBHOOK, N8N_QUOTA_ALERT_WORKFLOW_ID }
 *   options    { dryRun, capOverride, thresholdsOverride, sendDryRunAlert }  (manual calls only)
 *   now        Date
 *   runId      string, makes the alert's delivery findable in the relay
 *   loadState(month) -> { checkpoint, alerted: [80, 90] } | null
 *   saveState(month, { checkpoint, alerted })
 *   fetchImpl, sleepImpl  optional
 * Returns the same facts the old script printed. Counts and percentages only. */
export async function runQuotaCheck(io) {
  const env = io.env || {};
  const options = io.options || {};
  const now = io.now || new Date();
  const timeZone = clean(env.N8N_QUOTA_TIMEZONE || DEFAULT_TIME_ZONE);
  const dryRun = parseBoolean(options.dryRun);
  const sendDryRunAlert = dryRun && parseBoolean(options.sendDryRunAlert);
  const capValue = dryRun && clean(options.capOverride) ? options.capOverride : env.N8N_MONTHLY_EXECUTION_CAP;
  const thresholds = parseThresholds(dryRun && clean(options.thresholdsOverride) ? options.thresholdsOverride : '');
  if (!dryRun && !clean(capValue)) throw new Error('N8N_MONTHLY_EXECUTION_CAP is not set');
  if (!clean(env.N8N_API_KEY)) throw new Error('N8N_API_KEY is not set');
  const month = monthWindow(now, timeZone).key;
  const saved = (await io.loadState(month)) || {};
  const alreadyAlerted = (saved.alerted || []).map(Number);
  const usage = await readMonthlyExecutionCount({
    baseUrl: env.N8N_BASE_URL,
    apiKey: env.N8N_API_KEY,
    now,
    timeZone,
    fetchImpl: io.fetchImpl || fetch,
    sleepImpl: io.sleepImpl || sleep,
    checkpoint: saved.checkpoint || null,
    maxHistoryDays: env.N8N_QUOTA_MAX_HISTORY_DAYS || DEFAULT_MAX_HISTORY_DAYS,
  });
  const assessment = evaluateThresholds({ count: usage.execution_count, cap: capValue, thresholds, alreadyAlerted });

  const shouldSend = !dryRun || sendDryRunAlert;
  const sent = [];
  const deliveries = [];
  for (const threshold of assessment.due) {
    if (!shouldSend) continue;
    const alertRunId = [clean(io.runId || 'local'), threshold].join('-');
    const payload = alertPayload({ month: usage.month, threshold, assessment, dryRun, runId: alertRunId });
    await postAlert(env.N8N_QUOTA_ALERT_WEBHOOK, payload, { fetchImpl: io.fetchImpl || fetch, sleepImpl: io.sleepImpl || sleep });
    const delivery = await confirmAlertDelivery({
      baseUrl: env.N8N_BASE_URL,
      apiKey: env.N8N_API_KEY,
      workflowId: env.N8N_QUOTA_ALERT_WORKFLOW_ID || DEFAULT_ALERT_WORKFLOW_ID,
      runId: alertRunId,
      type: payload.type,
      fetchImpl: io.fetchImpl || fetch,
      sleepImpl: io.sleepImpl || sleep,
    });
    sent.push(threshold);
    deliveries.push({ threshold, execution_id: delivery.id });
    // Saved one threshold at a time: a failure on the 90 must never forget an 80 already delivered.
    if (!dryRun) {
      alreadyAlerted.push(threshold);
      await io.saveState(usage.month, { checkpoint: saved.checkpoint || null, alerted: [...new Set(alreadyAlerted)] });
    }
  }
  // Saved after the alerts, as before: a failure here must never skip the markers of an alert already delivered.
  if (!dryRun) await io.saveState(usage.month, { checkpoint: usage.checkpoint, alerted: [...new Set(alreadyAlerted)] });

  return {
    ok: true,
    dry_run: dryRun,
    month: usage.month,
    execution_count: usage.execution_count,
    cap: assessment.cap,
    percent: Number(assessment.percent.toFixed(4)),
    remaining: assessment.remaining,
    overage: assessment.overage,
    due_thresholds: assessment.due,
    sent_thresholds: sent,
    confirmed_alert_executions: deliveries,
  };
}
