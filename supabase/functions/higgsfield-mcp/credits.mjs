// ElevenLabs is a prepaid monthly credit plan, not pay per use, so its work
// never counts toward the monthly dollar cap (HF_MONTHLY_CAP_USD). The old
// dollar estimates in transcribe.mjs, isolate.mjs and music.mjs are only used
// to work out an estimate in credits; the row keeps est_cost_usd = 0 and the
// estimate sits in params.est_credits. The conversion is an estimate: ElevenLabs
// publishes no per-call credit figure for these tools.
export const USD_PER_1K_CREDITS = 0.3;

export function creditsFor(usd) {
  const n = Number(usd);
  if (!(n > 0)) return 0;
  return Math.ceil((n / USD_PER_1K_CREDITS) * 1000);
}

export const fmt = (n) => Math.round(Number(n) || 0).toLocaleString("en-US");

// "about 3,200 ElevenLabs credits (included in your monthly plan, not counted in the dollar budget)"
export function creditsText(credits) {
  return `about ${fmt(credits)} ElevenLabs credits (included in the monthly plan, not counted in the dollar budget)`;
}

// What ElevenLabs itself says (GET /v1/user/subscription): character_count is the credits used so far
// and character_limit is the total available, rollover included. Never our own sum, never a fixed 300,000.
export const SUBSCRIPTION_URL = "https://api.elevenlabs.io/v1/user/subscription";

export function parseSubscription(body) {
  const limit = Number(body && body.character_limit);
  const used = Number(body && body.character_count);
  if (!(limit > 0) || !(used >= 0)) return null;
  return { used, limit, remaining: Math.max(0, limit - used), tier: String((body && body.tier) || "") };
}

// Live plan numbers, or null when ElevenLabs cannot be asked (no key, key not allowed to read the plan, network).
export async function fetchPlanCredits(fetchFn, key, timeout) {
  if (!key) return null;
  try {
    const res = await fetchFn(SUBSCRIPTION_URL, { headers: { "xi-api-key": key, Accept: "application/json" }, signal: timeout ? timeout(8000) : undefined });
    if (!res || !res.ok) return null;
    return parseSubscription(await res.json());
  } catch (_e) {
    return null;
  }
}

// The one line for the price cards, the budget and team_usage. Credits are only a problem when the
// credits ElevenLabs reports are really fewer than the job needs, so the line never warns by percentage.
export function creditsLine(plan, ownUsed) {
  if (plan) {
    const low = plan.remaining < plan.limit * 0.05 ? " Running low: tell the account owner." : "";
    return `ElevenLabs credits (live from ElevenLabs): ${fmt(plan.remaining)} left of ${fmt(plan.limit)} (${fmt(plan.used)} used).${low} Credits are not a reason to hold work back unless a job needs more than are left.`;
  }
  return `ElevenLabs credits: could not read the live count from ElevenLabs right now, so the amount left is unknown. Do not hold work back or warn about credits because of that. (This tool's own jobs this month: about ${fmt(ownUsed)} credits, a rough estimate.)`;
}

// A job is only refused for credits when the live count is known and really is below what the job needs.
export function notEnoughCredits(plan, needed) {
  if (!plan) return null;
  const n = Number(needed) || 0;
  if (n > 0 && plan.remaining < n) {
    return `ElevenLabs reports ${fmt(plan.remaining)} credits left and this needs about ${fmt(n)}, so it would run out. The account owner needs to top it up.`;
  }
  return null;
}

export const creditsOfRow = (row) => Number((row && row.params && row.params.est_credits) || 0);

// ElevenLabs is not dollar money: its reserves are checked against this ceiling, never the team's dollar cap.
export const NO_DOLLAR_CAP = 1e9;
